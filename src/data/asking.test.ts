import assert from 'node:assert/strict'
import { readdirSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import type { ConversationList } from '../protocol.ts'
import { createBoard } from './board.ts'
import type { Environment } from './environment.ts'
import { HOST, minute, World, type Chat, type CloudBot, type Person, type Worker } from './fixture.ts'

const FAR_CHAT = 'orca_session_id:11111111-0000-4000-8000-000000000000'
const list = (worker: Worker): Promise<ConversationList> => worker.request('conversations.list', {})
const activeTimers = () => process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length
/** What an event with a question holds. */
const asks = (...prompts: string[]) => ({ text: '前情说明。\n\n别的话', ask: { context: '前情说明。', questions: prompts.map((prompt) => ({ prompt, options: [{ label: '可以' }], recommended: 0 })) } })
/** What `orca` prints about such a question. */
const asked = (...questions: string[]) => ({ eventId: 'e1', gist: '问一句', decisions: questions.map((question) => ({ question, replies: [] })) })

type Scene = { w: World; amu: Person; qing: Person; man: Person; a: Chat; q: Chat; m: Chat }
function scene(t: TestContext): Scene {
  const w = new World()
  t.after(() => w.close())
  const [amu, qing, man] = [w.bot('阿木'), w.bot('青石'), w.bot('小满')]
  return { w, amu, qing, man, a: w.chat(amu, 'Home'), q: w.chat(qing, 'Home'), m: w.chat(man, 'Home') }
}
/** A panel that waits; `done` says whether it was told of anything. */
function wait(worker: Worker, since: string) {
  const panel = new AbortController()
  const state = { done: false, revision: since }
  const ended = worker.request('conversations.wait', { since }, panel.signal).then(
    ({ revision }) => Object.assign(state, { done: true, revision }),
    () => state
  )
  return { state, ended, leave: () => (panel.abort(), ended) }
}

/** Waits a second at most, and leaves no timer. */
async function soon(ended: Promise<unknown>): Promise<void> {
  const over = new AbortController()
  await Promise.race([ended, sleep(1_000, null, { signal: over.signal }).catch(() => null)])
  over.abort()
}

test('a card here is marked for as long as it needs the owner', async (t) => {
  const { w, amu, qing, man, a, q } = scene(t)
  const card = w.card({ number: 312, owner: amu })
  w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  w.letter({ from: a, to: q, at: 2, title: '别的事' })
  const loose = w.card({ number: 400, owner: amu })
  w.ask(loose, asks('没有消息带着的卡在问'))
  const worker = w.open()
  const revisions = new Set<string>()
  const now = async () => {
    const { asking, conversations, revision } = await list(worker)
    revisions.add(revision)
    assert.deepEqual(conversations.map((one) => one.asking), conversations.map(() => Object.keys(asking)))
    return asking
  }
  assert.deepEqual(await now(), {})
  w.ask(card, asks('**定**下来\n吗？', '哪天发？'))
  assert.deepEqual(await now(), { [card]: '定下来 吗？' })
  // The small card says the same.
  w.onCommand = () => Promise.resolve(JSON.stringify({ result: { item: { number: 312, question: asked('**定**下来\n吗？', '哪天发？') }, events: [] } }))
  assert.equal((await worker.request('card.read', { card })).questions[0], '定下来 吗？')
  w.ask(card, asks('换一个问题？'))
  assert.deepEqual(await now(), { [card]: '换一个问题？' })
  w.settle(card)
  assert.deepEqual(await now(), {})
  assert.equal(revisions.size, 3, 'and with the answer it is as it was')

  w.ask(card, asks('再问一次？'))
  assert.deepEqual(await now(), { [card]: '再问一次？' })
  w.settle(card, 'done', 5)
  assert.deepEqual(await now(), {})
  w.ask(card, asks('又打开了？'))
  const hand = (to: Person) => {
    w.items.prepare('UPDATE items SET owner_bot_id = ? WHERE uid = ?').run(to.id, card)
    w.event(card, 'handed')
  }
  hand(qing)
  assert.deepEqual(await now(), { [card]: '又打开了？' })
  worker.hide('小满')
  hand(man)
  assert.deepEqual(await now(), {})
  assert.doesNotMatch(JSON.stringify(await list(worker)), /又打开了/)
  worker.hide('')
  assert.deepEqual(await now(), { [card]: '又打开了？' })
})

test("a hidden bot's question never leaves the database", (t) => {
  const { w, amu, man } = scene(t)
  const [open, secret] = [w.card({ number: 312, owner: amu }), w.card({ number: 313, owner: man })]
  w.ask(open, asks('可以吗？'), 1)
  w.ask(secret, asks('机密的问题？'), 2)
  const { asking } = createBoard(w.itemsDb).read((bot) => bot === man.id)
  assert.deepEqual([...asking], [[open, { question: '可以吗？', at: minute(1) }]])
})

test('whatever a question looks like, its card is marked', async (t) => {
  const { w, amu, a, q } = scene(t)
  const card = w.card({ number: 312, owner: amu })
  w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  const worker = w.open()
  const cases: [data: object | string, question: string | null][] = [
    [{ text: '**可以**今天就发出去吗？后面不重要。' }, '可以今天就发出去吗？'],
    [asks('', '第二个才有字？'), '第二个才有字？'],
    [{ text: '只有正文说了这句话。', ask: { questions: [] } }, '只有正文说了这句话。'],
    [{ ask: { questions: 'x' } }, null],
    ['{', null],
    ['null', null]
  ]
  for (const [data, question] of cases) {
    w.ask(card, data)
    assert.deepEqual((await list(worker)).asking, { [card]: question })
  }
  w.items.exec('UPDATE items SET question_event = 9999')
  w.event(card)
  assert.deepEqual((await list(worker)).asking, { [card]: null })

  // A board that keeps no questions still has its numbers.
  w.items.exec('ALTER TABLE items DROP COLUMN question_event')
  w.event(card)
  const { asking, conversations } = await list(worker)
  assert.deepEqual([asking, conversations[0]?.last.card?.number], [{}, 312])
})

test('every conversation and topic of a card is marked, the last question first', async (t) => {
  const { w, amu, qing, a, q, m } = scene(t)
  const [first, second] = [w.card({ number: 312, owner: amu }), w.card({ number: 313, owner: qing })]
  w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  w.letter({ from: q, to: m, at: 2, title: '312 你来算' })
  w.letter({ from: a, to: q, at: 3, title: '313 另一件' })
  // Long after, and more than a page of it.
  for (let i = 0; i < 70; i++) w.letter({ from: a, to: q, at: 10 + i, title: `闲聊 ${i}` })
  const worker = w.open()
  const marks = async () => {
    const { conversations, topics } = await list(worker)
    return { pairs: conversations.map(({ asking }) => asking), topics: topics.map(({ asking }) => asking) }
  }
  assert.deepEqual(await marks(), { pairs: [[], []], topics: [[]] })
  w.ask(first, asks('先问的？'), 20)
  assert.deepEqual(await marks(), { pairs: [[first], [first]], topics: [[first]] })
  w.ask(second, asks('后问的？'), 30)
  assert.deepEqual(await marks(), { pairs: [[second, first], [first]], topics: [[first]] })
  const { revision } = await list(worker)
  w.ask(first, asks('先问的？'), 40)
  assert.deepEqual(await marks(), { pairs: [[first, second], [first]], topics: [[first]] })
  assert.notEqual((await list(worker)).revision, revision, 'the order shows')
})

test('a waiting panel hears of a question without any mail, and not of talk', async (t) => {
  const { w, amu, a, q } = scene(t)
  const card = w.card({ number: 312, owner: amu })
  w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  // As in Orca, where something is written to the mail all the time.
  const worker = w.open({ quietMs: 150, maxDelayMs: 1_000 })
  let { revision } = await list(worker)
  const changes: [() => void, object][] = [
    [() => w.ask(card, asks('可以吗？')), { [card]: '可以吗？' }],
    [() => w.ask(card, asks('那这样呢？')), { [card]: '那这样呢？' }],
    [() => w.settle(card), {}]
  ]
  for (const [change, expected] of changes) {
    const panel = wait(worker, revision)
    await sleep(50)
    w.event(card, 'commented', JSON.stringify({ text: '只是多说了一句。' }))
    await sleep(250)
    assert.equal(panel.state.done, false, 'only talk')
    change()
    const began = performance.now()
    await panel.ended
    assert.ok(performance.now() - began < 1_000)
    assert.notEqual(panel.state.revision, revision)
    const after = await list(worker)
    assert.deepEqual([after.revision, after.asking], [panel.state.revision, expected])
    revision = after.revision
  }
})

test('neither talk nor a question reads the mail again', async (t) => {
  const { w, amu, a, q } = scene(t)
  const card = w.card({ number: 312, owner: amu })
  w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  const worker = w.open()
  await list(worker)
  // Without it, no list can be made.
  w.sessions.close()
  renameSync(w.sessionDb, `${w.sessionDb}.away`)
  w.event(card)
  w.ask(card, asks('可以吗？'))
  const { problem, asking } = await list(worker)
  assert.deepEqual([problem, asking], [null, { [card]: '可以吗？' }])
  w.letter({ from: a, to: q, at: 2, title: '一封新信' })
  assert.equal((await list(worker)).problem?.code, 'not_found')
})

test('what one panel has seen already still reaches the one that waits', async (t) => {
  const { w, amu, a, q } = scene(t)
  const card = w.card({ number: 312, owner: amu })
  w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  const worker = w.open()
  for (const change of [() => w.ask(card, asks('可以吗？')), () => void w.letter({ from: q, to: a, at: 2, title: '一封新信' })]) {
    const { revision } = await list(worker)
    const panel = wait(worker, revision)
    await sleep(40)
    change()
    await list(worker)
    await soon(panel.ended)
    assert.equal(panel.state.done, true)
  }
})

test('a board that only comes into being while a panel waits is followed too', async (t) => {
  const { w, amu, a, q } = scene(t)
  w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  const worker = w.open()
  const panel = wait(worker, (await list(worker)).revision)
  await sleep(50)
  const card = w.card({ number: 312, owner: amu })
  await soon(panel.ended)
  assert.equal(panel.state.done, true)
  const next = wait(worker, (await list(worker)).revision)
  await sleep(50)
  w.ask(card, asks('可以吗？'))
  await soon(next.ended)
  assert.equal(next.state.done, true)
})

type Cloud = Scene & { worker: Worker; card: string; set: (bots: Partial<CloudBot> | null, others?: readonly CloudBot[]) => void; asking: (as?: Worker) => Promise<ConversationList['asking']> }
/** One bot on a paired computer with card 312, which one letter is about, and every board already known. */
async function cloud(t: TestContext, others: readonly CloudBot[] = [], options: Partial<Environment> = {}): Promise<Cloud> {
  const made = scene(t)
  const { w, a } = made
  const far: CloudBot = { id: 'far-1', name: '远山', cards: [{ number: 312, title: '云端的卡', at: 0 }] }
  const set: Cloud['set'] = (more, rest = others) => (more ? w.clouds.set(HOST, [{ ...far, ...more }, ...rest]) : w.clouds.delete(HOST))
  set({})
  w.letterFromCloud(far, FAR_CHAT, a, 1, '312 进度')
  w.clock = minute(5)
  const worker = w.open({ waitMs: 60, ...options })
  // First the bots, then their cards, and only then is there anything to ask about.
  const asking = async (as = worker) => {
    const panel = wait(as, (await list(as)).revision)
    await sleep(40)
    await panel.leave()
    return (await list(as)).asking
  }
  for (let i = 0; i < 4; i++) await asking()
  return { ...made, worker, card: `312@${HOST}`, set, asking }
}
const MINUTE = 60_000

test('a card on a paired computer is marked while that computer says so', async (t) => {
  const { w, worker, card, set, asking } = await cloud(t)
  assert.deepEqual(w.asked, ['远山'])
  assert.deepEqual(await asking(), {})
  assert.equal(w.asked.length, 1, 'not again within the minute')

  set({ asks: [{ number: 312, question: asked('**可以**吗？', '还有？') }, { number: 999, question: asked('没有消息带着') }] })
  w.clock += MINUTE - 1
  assert.deepEqual(await asking(), {})
  w.clock += 1
  assert.deepEqual(await asking(), { [card]: '可以吗？' })
  assert.deepEqual((await list(worker)).conversations.map((one) => one.asking), [[card]])
  set({ asks: [{ number: 312, question: { gist: '只有摘要？', decisions: [] } }] })
  w.clock += MINUTE
  assert.deepEqual(await asking(), { [card]: '只有摘要？' })
  set({ asks: [{ number: 312, question: null }] })
  w.clock += MINUTE
  assert.deepEqual(await asking(), { [card]: null })
  set({ asks: [] })
  w.clock += MINUTE
  assert.deepEqual(await asking(), {})

  // It is off, or says what nobody understands: nothing old is kept.
  for (const broken of [() => set(null), () => set({ asks: null }), () => (w.onAsk = () => Promise.reject(new Error('timed out')))]) {
    set({ asks: [{ number: 312, question: asked('可以吗？') }] })
    w.clock += MINUTE
    assert.deepEqual(await asking(), { [card]: '可以吗？' })
    broken()
    w.clock += MINUTE
    assert.deepEqual(await asking(), {})
    w.onAsk = () => Promise.resolve()
  }
  assert.doesNotMatch(w.logs.join(), /可以吗/)
})

test('what a paired computer said is too old after two and a half minutes', async (t) => {
  const { w, worker, card, set, asking } = await cloud(t)
  set({ asks: [{ number: 312, question: asked('可以吗？') }] })
  w.clock += MINUTE
  assert.deepEqual(await asking(), { [card]: '可以吗？' })
  const { revision } = await list(worker)
  w.clock += 150_000
  assert.deepEqual((await list(worker)).asking, { [card]: '可以吗？' })
  w.clock += 1
  const old = await list(worker)
  assert.deepEqual([old.asking, old.conversations[0]?.asking], [{}, []])
  assert.notEqual(old.revision, revision)
  assert.deepEqual(await asking(), { [card]: '可以吗？' }, 'asked again, it is back')

  // As after a sleep, with a panel that waited all along and a computer that does not answer.
  w.onAsk = () => new Promise(() => {})
  const patient = wait(w.open({ waitMs: 5_000 }), '')
  await patient.ended
  const long = w.open({ waitMs: 5_000 })
  w.onAsk = () => Promise.resolve()
  const first = wait(long, (await list(long)).revision)
  await first.ended
  assert.deepEqual((await list(long)).asking, { [card]: '可以吗？' })
  w.onAsk = () => new Promise(() => {})
  const second = wait(long, first.state.revision)
  await sleep(40)
  assert.equal(second.state.done, false)
  w.clock += 200_000
  w.message({ from_handle: 'x', to_handle: 'y', subject: '心跳', type: 'heartbeat' })
  await soon(second.ended)
  assert.equal(second.state.done, true)
  assert.deepEqual((await list(long)).asking, {})
})

test('of two questions on a paired computer the later one is first, whatever is said since', async (t) => {
  const { w, worker, a, card, set, asking } = await cloud(t, [], {})
  set({ cards: [312, 313].map((number) => ({ number, title: '一张卡', at: 0 })) })
  w.letterFromCloud({ id: 'far-1', name: '远山' }, FAR_CHAT, a, 6, '313 进度')
  const later = `313@${HOST}`
  const order = async () => (await asking(), (await list(worker)).conversations[0]?.asking)
  const say = (first: number, second: number, question = '先问的？') => set({ asks: [{ number: 312, question: asked(question), at: first }, { number: 313, question: asked('后问的？'), at: second }], cards: [312, 313].map((number) => ({ number, title: '一张卡', at: 0 })) })
  say(10, 20)
  w.clock += 5 * MINUTE
  await asking()
  assert.deepEqual(await order(), [later, card])
  say(30, 20)
  w.clock += MINUTE
  assert.deepEqual(await order(), [later, card])
  say(30, 20, '换了一问？')
  w.clock += MINUTE
  assert.deepEqual(await order(), [card, later])

  // With the clock turned back, nobody can say how old this is.
  w.clock -= 30 * MINUTE
  assert.deepEqual((await list(worker)).asking, {})
  assert.deepEqual(await order(), [card, later])
})

test('nothing of it is written down, and a new worker knows nothing', async (t) => {
  const { w, card, set, asking } = await cloud(t)
  set({ asks: [{ number: 312, question: asked('机密的问题？') }] })
  w.clock += MINUTE
  assert.deepEqual(await asking(), { [card]: '机密的问题？' })
  for (const name of readdirSync(w.cacheDir)) assert.doesNotMatch(readFileSync(join(w.cacheDir, name), 'utf8'), /机密/)
  const { length } = w.asked
  const again = w.open({ waitMs: 60 })
  assert.deepEqual((await list(again)).asking, {})
  assert.equal(w.asked.length, length)
  assert.deepEqual(await asking(again), { [card]: '机密的问题？' })
})

test('only bots whose cards are talked about are asked, and never a hidden one', async (t) => {
  const others: CloudBot[] = [
    { id: 'far-2', name: '影子', cards: [{ number: 400, title: '一张卡', at: 0 }], asks: [{ number: 400, question: asked('机密的问题？') }] },
    { id: 'far-3', name: '没人提到', cards: [{ number: 500, title: '一张卡', at: 0 }], asks: [{ number: 500, question: asked('没人提到？') }] }
  ]
  const { w, worker, a, card, set, asking } = await cloud(t, others)
  w.letterFromCloud({ id: 'far-1', name: '远山' }, FAR_CHAT, a, 2, '400 进度')
  worker.hide('影子')
  w.asked.length = 0
  w.clock += MINUTE
  await asking()
  assert.deepEqual(w.asked, ['远山'])
  worker.hide('')
  assert.deepEqual(await asking(), { [`400@${HOST}`]: '机密的问题？' })
  assert.deepEqual(w.asked, ['远山', '影子'])
  worker.hide('影子')
  assert.deepEqual((await list(worker)).asking, {})

  // Handed on since the boards were listed: it is the same card, whoever has it.
  worker.hide('')
  set({ asks: [{ number: 312, question: asked('可以吗？') }, { number: 400, question: asked('换人了？') }] }, others.map((bot) => ({ ...bot, asks: [] })))
  w.clock += MINUTE
  assert.deepEqual(await asking(), { [card]: '可以吗？', [`400@${HOST}`]: '换人了？' })
})

test('without a card on a paired computer nobody is asked', async (t) => {
  const { w, a, q } = scene(t)
  w.clouds.set(HOST, [{ id: 'far-1', name: '远山', cards: [{ number: 312, title: '一张卡', at: 0 }] }])
  w.letterFromCloud({ id: 'far-1', name: '远山' }, FAR_CHAT, a, 1, '没有编号')
  w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  w.clock = minute(5)
  const worker = w.open({ waitMs: 60 })
  for (let i = 0; i < 4; i++) await wait(worker, (await list(worker)).revision).ended
  assert.deepEqual([w.boards, w.asked], [['远山'], []])
  w.letterFromCloud({ id: 'far-1', name: '远山' }, FAR_CHAT, a, 2, '312 进度')
  await wait(worker, (await list(worker)).revision).ended
  assert.deepEqual(w.asked, ['远山'])
})

test('it is asked again and again while a panel waits, and never without one', async (t) => {
  const { w, set, card } = await cloud(t)
  // A worker that finds everything about boards already kept, and has a minute of 50 ms.
  const worker = w.open({ waitMs: 60_000, askEveryMs: 50, now: Date.now })
  const { revision } = await list(worker)
  w.asked.length = 0
  await sleep(120)
  const timers = activeTimers()
  assert.deepEqual(w.asked, [])
  // The clock is the real one, so the boards are looked at as well; that is not what counts here.
  let panel = wait(worker, revision)
  await sleep(280)
  assert.ok(w.asked.length >= 4 && w.asked.length <= 7, `${w.asked.length} times`)
  assert.equal(panel.state.done, false, 'the same answer is no news')
  set({ asks: [{ number: 312, question: asked('可以吗？') }] })
  await soon(panel.ended)
  assert.equal(panel.state.done, true)
  assert.deepEqual((await list(worker)).asking, { [card]: '可以吗？' })

  // Talk on it is no news either.
  panel = wait(worker, panel.state.revision)
  set({ asks: [{ number: 312, question: asked('可以吗？'), at: 99 }] })
  await sleep(150)
  assert.equal(panel.state.done, false)
  await panel.leave()
  await sleep(30)
  const { length } = w.asked
  assert.equal(activeTimers(), timers)
  await sleep(150)
  assert.equal(w.asked.length, length)
})

test('a panel that leaves before the first look is over starts nothing', async (t) => {
  const { w } = await cloud(t)
  const worker = w.open({ waitMs: 60_000 })
  w.asked.length = 0
  await sleep(0)
  const timers = activeTimers()
  await wait(worker, '').leave()
  await sleep(30)
  assert.deepEqual([w.asked, activeTimers()], [[], timers])
  const panel = wait(worker, (await list(worker)).revision)
  await sleep(30)
  assert.deepEqual(w.asked, ['远山'], 'as one that stays does')
  await panel.leave()
})

test('a slow computer holds up neither the list nor the cards here, and four are asked at a time', async (t) => {
  const others = Array.from({ length: 6 }, (_, i): CloudBot => ({ id: `far-${i + 2}`, name: `云${i}`, cards: [{ number: 500 + i, title: '一张卡', at: 0 }] }))
  const { w, amu, a, q, asking } = await cloud(t, others)
  for (let i = 0; i < 6; i++) w.letterFromCloud({ id: 'far-1', name: '远山' }, FAR_CHAT, a, 2, `${500 + i} 进度`)
  const card = w.card({ number: 313, owner: amu })
  w.letter({ from: a, to: q, at: 1, title: '313 进度' })
  await asking()
  const release: (() => void)[] = []
  w.onAsk = () => new Promise((resolve) => release.push(resolve))
  w.asked.length = 0
  w.clock += MINUTE
  const worker = w.open()
  const panel = wait(worker, (await list(worker)).revision)
  await sleep(40)
  assert.equal(w.asked.length, 4)
  w.ask(card, asks('本机的问题？'))
  await soon(panel.ended)
  assert.equal(panel.state.done, true)
  assert.deepEqual((await list(worker)).asking, { [card]: '本机的问题？' })

  // Nobody waits now, so an answer is followed by no further question.
  release.shift()?.()
  await sleep(20)
  assert.equal(w.asked.length, 4)
  const next = wait(worker, panel.state.revision)
  await sleep(20)
  assert.equal(w.asked.length, 5)
  while (w.asked.length < 7) {
    release.shift()?.()
    await sleep(5)
  }
  assert.equal(new Set(w.asked).size, 7)
  await next.leave()
})
