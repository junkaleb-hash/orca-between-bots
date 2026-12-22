import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { Environment } from './environment.ts'
import { HOST, minute, World, type CloudBot, type Worker } from './fixture.ts'
import * as cli from './orca-cli.ts'

const CHAT = '11111111-0000-4000-8000-000000000000'
const WORK = '22222222-0000-4000-8000-000000000000'
const FAR: CloudBot = { id: 'far-1', name: '远山（Far）', home: 'folder:far', cards: [{ number: 312, title: '一张卡', at: 0, chat: WORK }, { number: 313, title: '在主聊里', at: 0, chat: CHAT, kind: 'home' }] }
const OWN = `312@${HOST}`
const IN_HOME = `313@${HOST}`
const SHOW = ['bot', 'chats', 'open', WORK, '--bot', '远山（Far）', '--focus', '--environment', HOST, '--json']
const code = (expected: string) => (error: unknown) => (error as { code?: unknown }).code === expected

type Scene = {
  w: World
  worker: Worker
  open: (card: string) => Promise<{ ok: true }>
  canOpen: (card: string) => Promise<boolean>
  /** Everything that was done to show something, in order. */
  steps: string[]
  look: () => Promise<void>
}
/** Two cards on a paired computer that letters are about, one of them with a chat of its own. */
async function scene(t: TestContext, bots: readonly CloudBot[] = [FAR], options: Partial<Environment> = {}): Promise<Scene> {
  const w = new World()
  t.after(() => w.close())
  const here = w.chat(w.bot('阿木'))
  w.clouds.set(HOST, bots)
  for (const title of ['312 进度', '313 进度']) w.letterFromCloud(FAR, `orca_session_id:${CHAT}`, here, 1, title)
  w.clock = minute(5)
  const worker = w.open({ waitMs: 60, ...options })
  const look = async () => {
    for (let i = 0; i < 3; i++) {
      const { revision } = await worker.request('conversations.list', {})
      await worker.request('conversations.wait', { since: revision })
    }
  }
  await look()
  const steps: string[] = []
  const doing = (act: () => Promise<string>) => (args: readonly string[]) => {
    if (args[2] === 'show') return Promise.resolve(JSON.stringify({ result: { item: { number: 312, question: null }, events: [] } }))
    steps.push('chat')
    return act()
  }
  w.onCommand = doing(() => Promise.resolve('{}'))
  w.onOpen = (workspace) => {
    steps.push(workspace)
    return Promise.resolve()
  }
  return {
    w,
    worker,
    steps,
    look,
    open: (card) => worker.request('card.open', { card }),
    canOpen: async (card) => (await worker.request('card.read', { card })).canOpen
  }
}

test("a paired computer's card opens there first, and then its bot here", async (t) => {
  const { w, steps, open, canOpen } = await scene(t)
  assert.equal(await canOpen(OWN), true)
  assert.deepEqual(steps, [])
  let arrive = () => {}
  const answer = w.onCommand
  w.onCommand = async (args) => {
    await new Promise<void>((resolve) => (arrive = resolve))
    return answer(args)
  }
  const opening = open(OWN)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(w.opened, [], 'not before the chat is there')
  arrive()
  assert.deepEqual(await opening, { ok: true })
  assert.deepEqual(w.commands.at(-1), SHOW)
  assert.deepEqual(steps, ['chat', 'folder:far'])
  assert.deepEqual(w.logs, [])
})

test('a card without a chat of its own leads to its bot', async (t) => {
  const { steps, open, canOpen } = await scene(t)
  assert.equal(await canOpen(IN_HOME), true)
  assert.deepEqual(await open(IN_HOME), { ok: true })
  assert.deepEqual(steps, ['folder:far'])
})

test('a chat that cannot be shown does not keep its bot from being shown', async (t) => {
  const { w, open } = await scene(t)
  for (const error of [new Error('chat is gone'), new cli.OrcaError('not_found', 'no such chat'), new cli.OrcaError('runtime_timeout', 'timed out')]) {
    w.onCommand = () => Promise.reject(error)
    w.opened.length = w.logs.length = 0
    assert.deepEqual(await open(OWN), { ok: true })
    assert.deepEqual(w.opened, ['folder:far'])
    assert.deepEqual(w.logs, [`chat on ${HOST} not shown: ${error.message}`])
  }
})

test('a chat that takes too long is not waited for', async (t) => {
  const { w, open } = await scene(t, [FAR], { showMs: 40 })
  let stopped = false
  w.onCommand = (_args, signal) =>
    new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => {
        stopped = true
        reject(new Error('killed'))
      })
    })
  const began = performance.now()
  // The time limit keeps no process alive, and this test has nothing else that would.
  const alive = setTimeout(() => {}, 2_000)
  assert.deepEqual(await open(OWN), { ok: true })
  clearTimeout(alive)
  assert.ok(performance.now() - began < 1_000)
  assert.deepEqual([stopped, w.opened], [true, ['folder:far']])
  assert.deepEqual(w.logs, [`chat on ${HOST} not shown: no answer in time`])
})

test('a computer that cannot be reached is said to be so, and nothing is shown', async (t) => {
  const { w, open } = await scene(t)
  w.onCommand = () => Promise.reject(new cli.OrcaError('remote_runtime_unavailable', 'Remote Orca runtime closed the connection.'))
  await assert.rejects(open(OWN), code('remote_unreachable'))
  assert.deepEqual(w.opened, [])
})

test('only a bot that cannot be shown makes it fail', async (t) => {
  const { w, open } = await scene(t)
  w.onOpen = () => Promise.reject(new Error('no such workspace'))
  for (const card of [OWN, IN_HOME]) await assert.rejects(open(card), code('open_failed'))
  assert.deepEqual(w.opened, ['folder:far', 'folder:far'])
})

test('a bot whose workspace is not known, or whose name is an option, leads nowhere', async (t) => {
  const { home: _home, ...homeless } = FAR
  const { w, look, open, canOpen } = await scene(t, [homeless])
  const leadsNowhere = async () => {
    w.commands.length = 0
    for (const card of [OWN, IN_HOME]) {
      assert.equal(await canOpen(card), false)
      await assert.rejects(open(card), code('open_failed'))
    }
    assert.deepEqual([w.opened, w.commands.filter((args) => args[2] === 'open')], [[], []])
  }
  await leadsNowhere()
  w.clouds.set(HOST, [{ ...FAR, name: '--far' }])
  w.clock += 60 * 60_000
  await look()
  await leadsNowhere()
  w.clouds.set(HOST, [FAR])
  w.clock += 60 * 60_000
  await look()
  assert.equal(await canOpen(OWN), true)
  assert.deepEqual(await open(OWN), { ok: true })
})

test('a card that went to a hidden bot is not opened, not even halfway', async (t) => {
  const shadow: CloudBot = { id: 'far-2', name: '影子', home: 'folder:shadow', cards: [] }
  const { w, worker, steps, look, open } = await scene(t, [FAR, shadow])
  assert.deepEqual(await open(OWN), { ok: true })
  steps.length = 0
  // It is hidden while its chat is being shown.
  const answer = w.onCommand
  w.onCommand = (args) => {
    worker.hide('远山')
    return answer(args)
  }
  await assert.rejects(open(OWN), code('open_failed'))
  assert.deepEqual(steps, ['chat'])
  await assert.rejects(open(OWN), code('open_failed'))
  assert.deepEqual(steps, ['chat'], 'and by now not even that')

  // Handed on, as the next list of cards says.
  w.onCommand = answer
  worker.hide('影子')
  const [own, ...others] = FAR.cards ?? []
  assert.ok(own)
  w.clouds.set(HOST, [{ ...FAR, cards: others }, { ...shadow, cards: [own] }])
  w.clock += 60 * 60_000
  await look()
  steps.length = 0
  await assert.rejects(open(OWN), code('open_failed'))
  assert.deepEqual(steps, [])
  worker.hide('')
  w.clock += 60 * 60_000
  await look()
  assert.deepEqual(await open(OWN), { ok: true })
  assert.deepEqual(steps, ['chat', 'folder:shadow'])
  assert.equal(w.commands.at(-1)?.[5], '影子')

  // Its new owner is hidden meanwhile, while the letters about it stay in sight.
  w.onCommand = (args) => {
    worker.hide('影子')
    return answer(args)
  }
  steps.length = 0
  await assert.rejects(open(OWN), code('open_failed'))
  assert.deepEqual(steps, ['chat'])
  await assert.rejects(open(OWN), code('open_failed'))
  assert.deepEqual(steps, ['chat'])
})

test('a card here still opens its chat here and nothing else', async (t) => {
  const { w, open } = await scene(t)
  const [bot, other] = [w.bot('青石'), w.bot('小满')]
  const chat = w.chat(bot)
  const card = w.card({ number: 700, owner: bot, chat })
  w.letter({ from: w.chat(bot, 'Home'), to: w.chat(other, 'Home'), at: 2, title: '700 进度' })
  assert.deepEqual(await open(card), { ok: true })
  assert.deepEqual(w.commands, [['bot', 'chats', 'open', chat.id, '--bot', '青石', '--focus', '--json']])
  assert.deepEqual(w.opened, [])
  assert.deepEqual(await open(OWN), { ok: true })
  assert.deepEqual(w.opened, ['folder:far'], 'as one on a paired computer does')
})

test('what the command says went wrong is known by its code', { skip: process.platform === 'win32' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'between-bots-cli-'))
  const before = process.env['ORCA_CLI_COMMAND']
  t.after(() => {
    if (before === undefined) delete process.env['ORCA_CLI_COMMAND']
    else process.env['ORCA_CLI_COMMAND'] = before
    rmSync(dir, { recursive: true })
  })
  const failing = (output: string, stderr = '') => {
    const file = join(dir, 'orca')
    writeFileSync(file, `#!/bin/sh\ncat <<'END'\n${output}\nEND\necho '${stderr}' >&2\nexit 1\n`, { mode: 0o700 })
    process.env['ORCA_CLI_COMMAND'] = file
    return cli.runOrca(['x']).then(
      () => assert.fail(),
      (error: Error & { code?: unknown }) => [error.code, error.message]
    )
  }
  assert.deepEqual(await failing(JSON.stringify({ ok: false, error: { code: 'remote_runtime_unavailable', message: 'closed' } }, null, 2)), ['remote_runtime_unavailable', 'closed'])
  assert.deepEqual(await failing('not JSON', 'told otherwise'), [undefined, 'told otherwise'])
  assert.deepEqual(await failing('{"error":null}', 'told otherwise'), [undefined, 'told otherwise'])
})
