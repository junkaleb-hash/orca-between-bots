import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Conversation, ConversationList, Message } from './protocol.ts'
import { handleOf, HOST, inChinese, minute, World, type Chat, type Person, type Worker } from './data/fixture.ts'
import { findOrca } from './data/orca-cli.ts'

const CLOUD_CHAT = 'orca_session_id:11111111-1111-4111-8111-111111111111'
const CLOUD_CHAT_2 = 'orca_session_id:22222222-2222-4222-8222-222222222222'
const CLOUD_CHAT_3 = 'orca_session_id:33333333-3333-4333-8333-333333333333'
const CLOUD_RUN = 'run:run_c10d'
const CLOUD_BOT: Person = { id: 'cloud-1', name: '远山（Far）' }
const DAY = 24 * 60

function world(t: TestContext): World {
  const made = new World()
  t.after(() => made.close())
  return made
}
const list = (worker: Worker): Promise<ConversationList> => worker.request('conversations.list', {})
async function only(worker: Worker): Promise<Conversation> {
  const { conversations } = await list(worker)
  assert.equal(conversations.length, 1)
  assert.ok(conversations[0])
  return conversations[0]
}
const read = (worker: Worker, id: string, before: string | null = null, limit = 400) => worker.request('conversation.read', { id, before, limit })
const messagesOf = async (worker: Worker, id: string): Promise<readonly Message[]> => (await read(worker, id)).messages
/** Every message of a conversation, read from the newest page back to the oldest. */
async function leaf(worker: Worker, id: string, limit: number): Promise<Message[]> {
  const all: Message[] = []
  for (let before: string | null = null; ; ) {
    const page: { messages: readonly Message[]; hasOlder: boolean } = await read(worker, id, before, limit)
    all.unshift(...page.messages)
    if (!page.hasOlder) return all
    before = page.messages[0]?.id ?? null
    assert.ok(before)
  }
}
const names = ({ bots }: ConversationList, { members }: Conversation) => members.map((key) => bots[key]?.name)
const code = (expected: string) => (error: unknown) => (error as { code?: unknown }).code === expected
const isWatching = () => process.getActiveResourcesInfo().some((name) => name === 'FSEventWrap')
const activeTimers = () => process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length
/** The same numbers every run. */
function dice(seed: number): (below: number) => number {
  let state = seed
  return (below) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor((state / 2 ** 32) * below)
  }
}

test('two bots have one conversation, across chats, days, titles and who asked', async (t) => {
  const w = world(t)
  const [amu, qing] = [w.bot('阿木（Amu）', new Uint8Array([1, 2, 3])), w.bot('青石')]
  const [a1, a2, a3, q1, q2] = [w.chat(amu, 'Home'), w.chat(amu), w.chat(amu), w.chat(qing, 'Home'), w.chat(qing)]
  const first = w.letter({ from: a1, to: q1, at: 0, title: '查一下雨量' })
  const reply = w.answer(first, q1, a1, 5, '**结论**：一共 42 毫米。\n\n别的都没有变。')
  const back = w.letter({ from: q2, to: a2, at: 2 * DAY, title: '查一下雨量', kind: 'handoff' })
  const third = w.letter({ from: a3, to: q2, at: 5 * DAY, title: '再查一次' })
  const worker = w.open()

  const answer = await list(worker)
  const avatarVersion = answer.bots[amu.id]?.avatarVersion
  assert.ok(avatarVersion)
  assert.deepEqual(answer.bots, {
    [amu.id]: { name: '阿木', host: null, avatarVersion },
    [qing.id]: { name: '青石', host: null, avatarVersion: null }
  })
  assert.equal(answer.problem, null)
  const [one] = answer.conversations
  assert.ok(one)
  const base = { replyTo: null, pending: null, card: null, text: 'here' }
  const expected = [
    // The two of one title have different senders.
    { ...base, id: first, from: amu.id, to: qing.id, kind: 'question', brief: '查一下雨量', at: minute(0) },
    { ...base, id: reply, from: qing.id, to: amu.id, kind: 'reply', brief: '一共 42 毫米。', at: minute(5), replyTo: { id: first, brief: '查一下雨量' } },
    { ...base, id: back, from: qing.id, to: amu.id, kind: 'handoff', brief: '查一下雨量', at: minute(2 * DAY) },
    { ...base, id: third, from: amu.id, to: qing.id, kind: 'question', brief: '再查一次', at: minute(5 * DAY), pending: 'waiting' }
  ]
  assert.deepEqual(answer.conversations, [{ id: one.id, members: [amu.id, qing.id].sort(), last: expected[3], count: 4, waitingFor: [qing.id], asking: [], host: null }])
  assert.deepEqual(await read(worker, one.id), { messages: expected, hasOlder: false })

  const text = (message: string) => worker.request('message.read', { conversation: one.id, message })
  assert.deepEqual(await text(first), { body: '查一下雨量的正文', chats: [{ id: q1.id, bot: qing.id }, { id: a1.id, bot: amu.id }] })
  assert.deepEqual(await text(reply), { body: '**结论**：一共 42 毫米。\n\n别的都没有变。', chats: [{ id: q1.id, bot: qing.id }, { id: a1.id, bot: amu.id }] })
  assert.deepEqual((await text(back)).chats, [{ id: a2.id, bot: amu.id }, { id: q2.id, bot: qing.id }])
  assert.deepEqual(await worker.request('avatar.get', { bot: amu.id }), { version: avatarVersion, dataUrl: 'data:image/png;base64,AQID', tile: null })
  assert.equal(await worker.request('avatar.get', { bot: qing.id }), null)

  await assert.rejects(text('msg_none'), code('not_found'))
  await assert.rejects(worker.request('message.read', { conversation: 'none', message: first }), code('not_found'))
  await assert.rejects(read(worker, 'none'), code('not_found'))
  await assert.rejects(read(worker, one.id, 'msg_none'), code('not_found'))
  for (const limit of [0, 401, 1.5]) await assert.rejects(read(worker, one.id, null, limit), code('invalid_params'))
})

test("the last message of a list is a reply's first sentence", async (t) => {
  const w = world(t)
  const [a, q] = [w.chat(w.bot('阿木')), w.chat(w.bot('青石'))]
  w.answer(w.letter({ from: a, to: q, at: 0, title: '问' }), q, a, 1, `${'```\n代码。\n```\n'.repeat(3)}都查完了，没有问题。后面不重要。`)
  assert.equal((await only(w.open())).last.brief, '都查完了，没有问题。')
})

test('what a question without an answer waits for', async (t) => {
  const w = world(t)
  const [a, q] = [w.chat(w.bot('阿木')), w.chat(w.bot('青石'))]
  const expected: Record<string, string | null> = {}
  const send = (title: string, pending: string | null, kind: 'question' | 'handoff' = 'question') => {
    expected[title] = pending
    return w.letter({ from: a, to: q, at: Object.keys(expected).length, title, kind })
  }
  send('还没回', 'waiting')
  w.outcome(send('没回就结束', 'unanswered'), 'unanswered')
  w.outcome(send('没送到', 'unanswered'), 'dropped')
  send('交活', null, 'handoff')
  w.outcome(send('交活后结束', null, 'handoff'), 'unanswered')
  w.answer(send('回了', null), q, a, 60)
  const lost = send('回信丢了', null)
  w.outcome(lost, 'posted', 90)
  const worker = w.open()
  const { id, count } = await only(worker)
  const messages = await messagesOf(worker, id)
  assert.deepEqual(Object.fromEntries(messages.filter((m) => m.kind !== 'reply').map((m) => [m.brief, m.pending])), expected)
  assert.equal(messages.length, count)
  assert.deepEqual(messages.at(-1), {
    id: `${lost}:answer`,
    from: q.bot.id,
    kind: 'reply',
    brief: null,
    at: minute(90),
    replyTo: { id: lost, brief: '回信丢了' },
    to: a.bot.id,
    card: null,
    pending: null,
    text: 'lost'
  })
  assert.equal((await worker.request('message.read', { conversation: id, message: `${lost}:answer` })).body, null)
})

test('one letter to several bots goes to each conversation', async (t) => {
  const w = world(t)
  const from = w.chat(w.bot('阿木'), 'Home')
  const others = ['青石', '小满', '十五'].map((name) => w.chat(w.bot(name)))
  const ids = others.map((to, i) => w.letter({ from, to, at: i, title: '报一下进度', body: '各位报一下' }))
  const worker = w.open()
  const { conversations } = await list(worker)
  assert.deepEqual(conversations.map((one) => [one.members, one.count, one.last.id]), others.map(({ bot }, i) => [[from.bot.id, bot.id].sort(), 1, ids[i]]).reverse())
})

test('no message: letters to oneself, status mail, cleared letters', async (t) => {
  const w = world(t)
  const [amu, qing] = [w.bot('阿木'), w.bot('青石')]
  const [a, q] = [w.chat(amu), w.chat(qing)]
  w.letter({ from: a, to: w.chat(amu), at: 0, title: '给自己' })
  w.letter({ from: a, to: q, at: 1, title: '状态', kind: 'status' })
  const cleared = w.letter({ from: a, to: q, at: 2, title: '已清掉' })
  w.mail.prepare('DELETE FROM messages WHERE id = ?').run(cleared)
  assert.deepEqual((await list(w.open())).conversations, [])
})

test('as many conversations as pairs, each with exactly its messages', async (t) => {
  for (const seed of [1, 2, 3, 4]) {
    const w = world(t)
    const roll = dice(seed)
    const chats: Chat[] = Array.from({ length: 6 }, (_, i) => w.bot(`第${i}号`)).flatMap((bot) => [w.chat(bot, 'Home'), w.chat(bot), w.chat(bot)])
    const pick = (): Chat => chats[roll(chats.length)] ?? assert.fail()
    // The slow way to say the same: look at every message once for every pair.
    const sent: { id: string; pair: string; at: number }[] = []
    for (let i = 0; i < 150; i++) {
      const [from, to, at] = [pick(), pick(), roll(20 * DAY)]
      const pair = [from.bot.id, to.bot.id].sort().join(' ')
      const id = w.letter({ from, to, at, title: `标题${roll(3)}`, kind: roll(2) ? 'question' : 'handoff' })
      sent.push({ id, pair, at })
      for (let n = roll(3); n > 0; n--) sent.push({ id: w.answer(id, to, from, at + n), pair, at: at + n })
      if (from.bot === to.bot) while (sent.at(-1)?.pair === pair) sent.pop()
    }
    const worker = w.open()
    const { conversations } = await list(worker)
    const pairs = [...new Set(sent.map(({ pair }) => pair))]
    assert.equal(conversations.length, pairs.length)
    assert.equal(new Set(conversations.map(({ id }) => id)).size, pairs.length)
    for (const pair of pairs) {
      const mine = sent.filter((one) => one.pair === pair)
      const found = conversations.find(({ members }) => [...members].sort().join(' ') === pair)
      assert.ok(found)
      const pages = await leaf(worker, found.id, 1 + roll(7))
      assert.equal(found.count, mine.length)
      assert.deepEqual(pages.map(({ id }) => id).sort(), mine.map(({ id }) => id).sort())
      assert.deepEqual(pages.map(({ at }) => at), mine.map(({ at }) => minute(at)).sort((a, b) => a - b))
      assert.deepEqual(pages.at(-1), found.last)
      for (const [i, { replyTo }] of pages.entries()) if (replyTo) assert.ok(pages.findIndex(({ id }) => id === replyTo.id) < i)
    }
    for (const { members } of conversations) assert.deepEqual(members, [...members].sort())
    const newest = conversations.map(({ last }) => last.at)
    assert.deepEqual(newest, [...newest].sort((a, b) => b - a))
  }
})

test('new mail while leafing back neither repeats nor skips anything', async (t) => {
  const w = world(t)
  const [a, q] = [w.chat(w.bot('阿木')), w.chat(w.bot('青石'))]
  const ids = Array.from({ length: 25 }, (_, i) => w.letter({ from: i % 2 ? a : q, to: i % 2 ? q : a, at: Math.floor(i / 5), title: `第 ${i} 封` }))
  const worker = w.open()
  const { id } = await only(worker)
  const seen: string[] = []
  let before: string | null = null
  for (let more = true; more; ) {
    const page: { messages: readonly Message[]; hasOlder: boolean } = await read(worker, id, before, 10)
    seen.unshift(...page.messages.map((message) => message.id))
    before = seen[0] ?? null
    more = page.hasOlder
    w.answer(ids[24] ?? '', q, a, 100 + seen.length)
  }
  assert.deepEqual(seen, ids)
  assert.equal((await only(worker)).count, 28)
})

test('all messages since some time are counted, however many pages that is', async (t) => {
  const w = world(t)
  const [amu, qing, man] = [w.bot('阿木'), w.bot('青石'), w.bot('小满')]
  const [a, q] = [w.chat(amu), w.chat(qing)]
  for (let i = 0; i < 90; i++) w.answer(w.letter({ from: a, to: q, at: i * 10, title: `第 ${i} 封` }), q, a, i * 10 + 5)
  // Its text is gone, and it still is one of them.
  w.outcome(w.letter({ from: a, to: q, at: 900, title: '回信丢了' }), 'posted', 905)
  const group = w.group([w.seat(amu), w.seat(qing), w.seat(man)])
  w.said(group, 10, '说一下进度。', [w.turn(w.seat(man), { reply: '小满的进度过半了。' })])
  const worker = w.open()
  const { conversations } = await list(worker)
  const [pair, three] = [2, 3].map((size) => conversations.find(({ members }) => members.length === size)?.id ?? assert.fail())
  const since = async (id: string | undefined, at: number) => (await worker.request('conversation.count', { id: id ?? '', since: at })).count
  const all = await messagesOf(worker, pair ?? '')
  assert.deepEqual([all.length, await since(pair, 0)], [182, 182])
  // The first moment counts, the one before it does not.
  for (const [from, count] of [[minute(100), 162], [minute(100) + 1, 161], [minute(905), 1], [minute(906), 0]] as const) {
    assert.equal(await since(pair, from), count)
    assert.equal(all.filter(({ at }) => at >= from).length, count)
  }
  assert.equal(await since(three, 0), 2)
  w.letter({ from: q, to: a, at: 910, title: '又来一封' })
  assert.equal(await since(pair, minute(905)), 2)
  await assert.rejects(since('none', 0), code('not_found'))
})

test('names come from bot.json', async (t) => {
  const w = world(t)
  const [amu, qing] = [w.bot('旧名'), w.bot('青石（Qing）')]
  const [a, q] = [w.chat(amu), w.chat(qing)]
  w.letter({ from: a, to: q, at: 0, title: '改名' })
  w.rename({ id: amu.id, name: '新名(New)' })
  const worker = w.open()
  const { bots } = await list(worker)
  assert.deepEqual([bots[amu.id]?.name, bots[qing.id]?.name], ['新名', '青石'])
})

/** Three bots here, of which the third wrote to both others. */
function three(t: TestContext) {
  const w = world(t)
  const [amu, qing, man] = [w.bot('阿木'), w.bot('青石'), w.bot('小满（Man）')]
  const [a, q, m] = [w.chat(amu), w.chat(qing), w.chat(man)]
  w.letter({ from: a, to: q, at: 0, title: '留下的' })
  w.letter({ from: m, to: a, at: 1, title: '小满写的' })
  w.letter({ from: q, to: m, at: 2, title: '写给小满' })
  const worker = w.open()
  const briefs = async () => (await list(worker)).conversations.map(({ last }) => last.brief)
  return { w, amu, qing, man, worker, briefs }
}
const ALL = ['写给小满', '小满写的', '留下的']

test('a deleted bot is gone, with all of its conversations, until it is restored', async (t) => {
  const { w, amu, qing, man, worker, briefs } = three(t)
  const before = await list(worker)
  assert.deepEqual(before.conversations.map(({ last }) => last.brief), ALL)
  w.remove(man)
  const after = await list(worker)
  assert.notEqual(after.revision, before.revision)
  assert.deepEqual(after.conversations.map(({ last }) => last.brief), ['留下的'])
  assert.deepEqual(Object.keys(after.bots).sort(), [amu.id, qing.id].sort())
  const { id, last } = before.conversations[0] ?? assert.fail()
  await assert.rejects(read(worker, id), code('not_found'))
  await assert.rejects(worker.request('message.read', { conversation: id, message: last.id }), code('not_found'))
  await assert.rejects(worker.request('conversation.fetchBriefs', { id, messages: [last.id] }), code('not_found'))

  // A folder without a record is no bot's.
  mkdirSync(join(w.botsDir, man.id))
  assert.deepEqual(await briefs(), ['留下的'])
  w.rename({ id: man.id, name: '小满回来了' })
  const back = await list(worker)
  assert.deepEqual(back.conversations, before.conversations)
  assert.equal(back.bots[man.id]?.name, '小满回来了')
})

test('no bot counts as deleted while the records cannot all be read', async (t) => {
  const { w, amu, qing, man, worker, briefs } = three(t)
  const { revision } = await list(worker)
  const record = join(w.botsDir, man.id, 'bot.json')
  const elsewhere = `${w.botsDir}-moved`
  // Half written, it is still who it was, and so are the others when the whole folder is away.
  for (const half of ['', '{"id":"bot', '{}', 'null']) {
    writeFileSync(record, half)
    assert.equal((await list(worker)).revision, revision, half)
  }
  renameSync(w.botsDir, elsewhere)
  assert.equal((await list(worker)).revision, revision)
  const fresh = w.open()
  assert.deepEqual((await list(fresh)).conversations.map(({ last }) => last.brief), ALL, 'nothing is known from before')
  renameSync(elsewhere, w.botsDir)

  // What was found deleted stays so, and a second one is not found deleted yet.
  w.remove(man)
  assert.deepEqual(await briefs(), ['留下的'])
  writeFileSync(join(w.botsDir, amu.id, 'bot.json'), '{')
  w.remove(qing)
  assert.deepEqual(await briefs(), ['留下的'])
  renameSync(w.botsDir, elsewhere)
  assert.deepEqual(await briefs(), ['留下的'])
  renameSync(elsewhere, w.botsDir)
  w.rename(amu)
  assert.deepEqual(await briefs(), [])

  // The same bots as before, only that now they are known to be all.
  const odd = join(w.botsDir, 'odd')
  mkdirSync(odd)
  writeFileSync(join(odd, 'bot.json'), '{')
  const late = w.open()
  assert.equal((await list(late)).conversations.length, 3)
  rmSync(odd, { recursive: true })
  assert.equal((await list(late)).conversations.length, 0)
})

test('a hidden bot stays hidden while its record is being written', async (t) => {
  const { w, man, worker, briefs } = three(t)
  w.rename({ id: man.id, name: '影子' })
  worker.hide('影子')
  assert.deepEqual(await briefs(), ['留下的'])
  writeFileSync(join(w.botsDir, man.id, 'bot.json'), '{')
  assert.deepEqual(await briefs(), ['留下的'])
})

test('a deleted bot leaves its groups but not its words, and a group of one is none', async (t) => {
  const w = world(t)
  const [amu, qing, man] = [w.bot('阿木'), w.bot('青石'), w.bot('小满（Man）')]
  const [a, q, m] = [w.seat(amu), w.seat(qing), w.seat(man)]
  const group = w.group([a, q, m])
  w.said(group, 0, '说一下进度。', [w.turn(m, { reply: '小满的进度过半了。' })])
  w.letter({ from: m, to: a, at: 1, title: '群里问阿木' })
  const small = w.group([w.seat(amu), w.seat(man)])
  w.said(small, 2, '两个人的群。')
  const worker = w.open()
  assert.deepEqual((await list(worker)).conversations.map(({ members }) => members.length), [2, 3])
  w.remove(man)
  const { bots } = await list(worker)
  const one = await only(worker)
  assert.deepEqual([...one.members].sort(), [amu.id, qing.id].sort())
  assert.deepEqual((await messagesOf(worker, one.id)).map(({ from, brief }) => [from && bots[from]?.name, brief]), [
    [null, '说一下进度。'],
    ['小满', '小满的进度过半了。'],
    ['小满', '群里问阿木']
  ])
  const letter = one.last.id
  assert.deepEqual((await worker.request('message.read', { conversation: one.id, message: letter })).chats, [{ id: a.id, bot: amu.id }], 'a deleted bot has no chat to open')
  w.remove(qing)
  assert.deepEqual((await list(worker)).conversations, [])
})

test('of bots that would read the same, only the one that is here keeps its short name', async (t) => {
  const w = world(t)
  const hub = w.chat(w.bot('乙（Beta）'))
  const shown = async () => Object.values((await list(worker)).bots).map((bot) => bot.name).filter((name) => name !== '乙').sort()
  const worker = w.open()
  const [alpha, far]: Person[] = [w.bot('甲（Alpha）'), { id: 'x', name: '甲（Alpha .11）' }]
  assert.ok(alpha && far)
  w.letter({ from: hub, to: w.chat(alpha), at: 0, title: '本机' })
  assert.deepEqual(await shown(), ['甲'])
  w.letterFromCloud(far, CLOUD_CHAT, hub, 1, '云端')
  assert.deepEqual(await shown(), ['甲', '甲（Alpha .11）'])

  // Deleted, it no longer takes the short name from anyone.
  w.remove(alpha)
  assert.deepEqual(await shown(), ['甲'])
  w.rename(alpha)
  assert.deepEqual(await shown(), ['甲', '甲（Alpha .11）'])

  // Two that are here cannot both have it.
  w.letter({ from: hub, to: w.chat(w.bot('甲（Gamma）')), at: 2, title: '也在本机' })
  assert.deepEqual(await shown(), ['甲（Alpha）', '甲（Alpha .11）', '甲（Gamma）'].sort())
})

test('a conversation says who still owes an answer, whatever was said since', async (t) => {
  const w = world(t)
  const [amu, qing, man] = [w.bot('阿木'), w.bot('青石'), w.bot('小满')]
  const [a, q, m] = [w.chat(amu), w.chat(qing), w.chat(man)]
  const waiting = async () => (await list(worker)).conversations.map(({ members, waitingFor }) => [members.length, waitingFor])
  const first = w.letter({ from: a, to: q, at: 0, title: '第一问' })
  const second = w.letter({ from: a, to: q, at: 1, title: '第二问' })
  w.letter({ from: q, to: a, at: 2, title: '反过来问' })
  w.letter({ from: a, to: q, at: 3, title: '交给你', kind: 'handoff' })
  const worker = w.open()
  assert.deepEqual(await waiting(), [[2, [amu.id, qing.id].sort()]])
  w.answer(first, q, a, 4)
  assert.deepEqual(await waiting(), [[2, [amu.id, qing.id].sort()]])
  w.outcome(second, 'unanswered')
  assert.deepEqual(await waiting(), [[2, [amu.id]]])

  // In a group, others go on talking.
  const seats = [amu, qing, man].map((bot) => w.seat(bot)) as [Chat, Chat, Chat]
  const group = w.group(seats)
  const asked = w.letter({ from: seats[0], to: seats[2], at: 10, title: '群里问小满' })
  w.said(group, 11, '你们继续。', [w.turn(seats[1], { reply: '我这边先继续做。' })])
  assert.deepEqual(await waiting(), [[3, [man.id]], [2, [amu.id]]])
  w.answer(asked, seats[2], seats[0], 12)
  assert.deepEqual(await waiting(), [[3, []], [2, [amu.id]]])

  // A deleted one is no member any more, so nobody waits for it.
  w.letter({ from: seats[0], to: seats[2], at: 13, title: '再问小满' })
  w.letter({ from: a, to: m, at: 14, title: '私下问' })
  w.remove(man)
  assert.deepEqual(await waiting(), [[2, [amu.id]]])
})

test('letters of one sender with the same title are told apart by their text', async (t) => {
  const w = world(t)
  const [a, q, m] = [w.chat(w.bot('阿木')), w.chat(w.bot('青石')), w.chat(w.bot('小满'))]
  const worker = w.open()
  const brief = async (id: string) => {
    const { conversations } = await list(worker)
    const all = (await Promise.all(conversations.map((one) => messagesOf(worker, one.id)))).flat()
    return inChinese(all.find((message) => message.id === id)?.brief)
  }
  const send = (title: string, body: string, from = a, to = q) => w.letter({ from, to, at: 0, title, body })
  const first = send('请看 一下', '雨量表在哪里可以找到？后面不重要。')
  assert.equal(await brief(first), '请看 一下')
  const { revision } = await list(worker)
  const second = send(' 请看\n一下 ', '**结论**：风速表也不见了。')
  assert.notEqual((await list(worker)).revision, revision)
  assert.deepEqual([await brief(first), await brief(second)], ['请看 一下：雨量表在哪里可以找到？', '请看 一下：风速表也不见了。'])
  assert.deepEqual((await list(worker)).conversations[0]?.last.brief, { type: 'titled', subject: '请看 一下', words: '风速表也不见了。' }, 'in the list as well')
  w.answer(first, q, a, 1)
  assert.equal((await messagesOf(worker, (await only(worker)).id)).find(({ kind }) => kind === 'reply')?.replyTo?.brief, '请看 一下')

  // Neither another sender's, nor one in another conversation, nor a title that is only alike.
  const others = [send('请看 一下', '别的话都写在这里。', q, a), send('请看 一下', '别的话都写在这里。', a, m)]
  assert.deepEqual(await Promise.all(others.map(brief)), ['请看 一下', '请看 一下'])
  const near = send('请看一下', '别的话都写在这里。')
  assert.equal(await brief(near), '请看一下')

  const [asks, empty] = [send('在吗？', '雨量表在哪里可以找到？'), send('在吗？', '')]
  assert.deepEqual([await brief(asks), await brief(empty)], ['在吗？雨量表在哪里可以找到？', '在吗？'])
  const [bare] = [send('没有正文', ''), send('没有正文', '')]
  assert.equal(await brief(bare ?? ''), '没有正文')

  // The text of these is only there, until it is read.
  for (const id of ['msg_far_1', 'msg_far_2']) w.answerFromCloud(id, CLOUD_BOT, CLOUD_CHAT, handleOf(a), 5, '问云端')
  assert.equal(await brief('msg_far_1'), '问云端')
  w.onInbox({ [CLOUD_CHAT]: [{ id: 'msg_far_1', body: '云端的雨量表在哪里？', at: 4 }] })
  const conversation = (await list(worker)).conversations.find(({ host }) => host !== null)?.id ?? assert.fail()
  await worker.request('message.read', { conversation, message: 'msg_far_1' })
  assert.deepEqual([await brief('msg_far_1'), await brief('msg_far_2')], ['问云端：云端的雨量表在哪里？', '问云端'])
})

test('from the paired computer: the answer is there, and is fetched once', async (t) => {
  const w = world(t)
  const q = w.chat(w.bot('青石'))
  const id = w.letterFromCloud(CLOUD_BOT, CLOUD_CHAT, q, 0, '云端来问')
  const worker = w.open()
  assert.equal((await only(worker)).last.pending, 'waiting')
  w.outcome(id, 'answered', 9)
  const before = await list(worker)
  const [one] = before.conversations
  const key = one?.members.find((member) => member !== q.bot.id)
  assert.ok(one && key)
  assert.deepEqual(before.bots[key], { name: '远山', host: HOST, avatarVersion: null })
  const answer = { id: `${id}:answer`, from: q.bot.id, to: key, card: null, kind: 'reply', brief: null, at: minute(9), replyTo: { id, brief: '云端来问' }, pending: null, text: 'remote' }
  assert.deepEqual([one.count, one.host, one.last], [2, HOST, answer])
  assert.deepEqual((await messagesOf(worker, one.id))[1], answer)

  w.onInbox({ [CLOUD_CHAT]: [{ id: 'msg_far', body: '本机写的回信。后面还有。', at: 7, requestId: id }, { id: 'msg_noise', body: '别的事', at: 8 }] })
  const ask = () => worker.request('message.read', { conversation: one.id, message: answer.id })
  const [text] = await Promise.all([ask(), ask()])
  assert.deepEqual(text, { body: '本机写的回信。后面还有。', chats: [{ id: q.id, bot: q.bot.id }] })
  await ask()
  assert.deepEqual(w.commands, [['orchestration', 'inbox', '--environment', HOST, '--terminal', CLOUD_CHAT, '--full', '--json']])
  const after = await list(worker)
  assert.notEqual(after.revision, before.revision)
  assert.deepEqual([after.conversations[0]?.host, after.conversations[0]?.last], [null, { ...answer, brief: '本机写的回信。', text: 'here' }])
})

test('to the paired computer: the letter is there, only its answers are here', async (t) => {
  const w = world(t)
  const a = w.chat(w.bot('阿木'))
  w.bindRun('run_a0', a, 0)
  const id = 'msg_sent_away'
  const replies = [30, 40].map((at) => w.answerFromCloud(id, CLOUD_BOT, CLOUD_RUN, 'run:run_a0', at, '请云端看看', 'your handoff'))
  const worker = w.open()
  const one = await only(worker)
  assert.deepEqual([one.count, one.host], [3, HOST])
  const messages = await messagesOf(worker, one.id)
  assert.deepEqual(messages.map((m) => [m.id, m.kind, m.brief, m.text, m.at]), [
    [id, 'handoff', '请云端看看', 'remote', minute(30)],
    [replies[0], 'reply', '云端回信正文', 'here', minute(30)],
    [replies[1], 'reply', '云端回信正文', 'here', minute(40)]
  ])
  const ask = () => worker.request('message.read', { conversation: one.id, message: id })
  w.onCommand = () => Promise.reject(new Error('no route'))
  await assert.rejects(ask(), code('remote_unreachable'))
  w.onCommand = () => Promise.resolve('not json')
  await assert.rejects(ask(), code('remote_unreachable'))
  assert.equal((await messagesOf(worker, one.id))[0]?.text, 'remote', 'a failure is no loss')

  w.onInbox({ [CLOUD_RUN]: [{ id, body: '原信', at: 3 }] })
  assert.deepEqual(await ask(), { body: '原信', chats: [{ id: a.id, bot: a.bot.id }] })
  assert.deepEqual(await messagesOf(worker, one.id), messages.map((m) => ({ ...m, text: 'here' })), 'neither the time nor the order changes')
  assert.equal((await only(worker)).host, null)
})

test('a text the paired computer no longer has is lost, unless there is news', async (t) => {
  const w = world(t)
  const a = w.chat(w.bot('阿木'))
  const id = 'msg_gone'
  w.answerFromCloud(id, CLOUD_BOT, CLOUD_CHAT, handleOf(a), 1, '找不到的信')
  w.onInbox({ [CLOUD_CHAT]: [] })
  const worker = w.open()
  const conversation = (await only(worker)).id
  const ask = () => worker.request('message.read', { conversation, message: id })
  assert.equal((await ask()).body, null)
  assert.equal((await messagesOf(worker, conversation))[0]?.text, 'lost')
  await ask()
  assert.equal(w.commands.length, 1)
  w.answerFromCloud(id, CLOUD_BOT, CLOUD_CHAT, handleOf(a), 2, '找不到的信')
  assert.equal((await messagesOf(worker, conversation))[0]?.text, 'remote')
})

test('an answer still on its way to the paired computer is not lost', async (t) => {
  const w = world(t)
  const q = w.chat(w.bot('青石'))
  const id = w.letterFromCloud(CLOUD_BOT, CLOUD_CHAT, q, 0, '刚刚才回')
  w.mail.prepare("INSERT INTO bot_request_outcomes (message_id, outcome) VALUES (?, 'answered')").run(id)
  w.onInbox({ [CLOUD_CHAT]: [] })
  const worker = w.open()
  const conversation = (await only(worker)).id
  const ask = () => worker.request('message.read', { conversation, message: `${id}:answer` })
  await assert.rejects(ask(), code('remote_unreachable'))
  assert.equal((await only(worker)).last.text, 'remote')
  w.onInbox({ [CLOUD_CHAT]: [{ id: 'msg_far', body: '现在到了', at: 1, requestId: id }] })
  assert.equal((await ask()).body, '现在到了')
})

test('briefs are fetched mailbox by mailbox, each once', async (t) => {
  const w = world(t)
  const q = w.chat(w.bot('青石'))
  // One bot with seven chats, two letters from each, all answered here.
  const chats = Array.from({ length: 7 }, (_, i) => `orca_session_id:${String(i).repeat(8)}-0000-4000-8000-000000000000`)
  const letters = [0, 1].flatMap((round) => chats.map((chat, i) => ({ chat, id: w.letterFromCloud(CLOUD_BOT, chat, q, round * 10 + i, `第 ${round * 10 + i} 问`) })))
  for (const [i, { id }] of letters.entries()) w.outcome(id, 'answered', 100 + i)
  const inbox = Object.fromEntries(
    chats.map((chat) => [chat, letters.filter((one) => one.chat === chat).map(({ id }) => ({ id: `far_${id}`, body: `${id} 的回信写在这里。`, at: 100, requestId: id }))])
  )
  delete inbox[chats[3] ?? '']
  w.onInbox(inbox)
  const answer = w.onCommand
  let [running, most] = [0, 0]
  w.onCommand = async (args, signal) => {
    most = Math.max(most, ++running)
    await sleep(5)
    running -= 1
    return answer(args, signal)
  }
  const worker = w.open()
  const { revision, conversations } = await list(worker)
  const id = conversations[0]?.id ?? assert.fail()
  const missing = async () => (await messagesOf(worker, id)).filter((m) => m.brief === null).map((m) => m.id)
  const ids = await missing()
  assert.equal(ids.length, 14)
  const waiting = worker.request('conversations.wait', { since: revision })

  // Asking for one answer brings the other one from the same mailbox too.
  const [first] = ids
  const { messages } = await worker.request('conversation.fetchBriefs', { id, messages: [first ?? ''] })
  assert.deepEqual(messages.map((m) => [m.id, m.brief, m.text]), [[first, `${letters[0]?.id} 的回信写在这里。`, 'here']])
  assert.equal((await missing()).length, 12)
  assert.notEqual((await waiting).revision, revision, 'the list shows the new brief')

  const rest = await worker.request('conversation.fetchBriefs', { id, messages: ids })
  assert.equal(most, 4)
  assert.equal(w.commands.length, 7, 'one command for each mailbox')
  assert.deepEqual(rest.messages.map((m) => m.id), ids)
  const unreachable = rest.messages.filter((m) => m.brief === null)
  assert.deepEqual(unreachable.map((m) => m.text), ['remote', 'remote'])
  assert.deepEqual(await missing(), unreachable.map((m) => m.id))

  // Only the one that failed is asked again, and nothing else is left to hide its failure.
  await assert.rejects(worker.request('conversation.fetchBriefs', { id, messages: ids }), code('remote_unreachable'))
  assert.deepEqual(w.commands.slice(7).map((args) => args[5]), [chats[3]])
  assert.deepEqual((await worker.request('conversation.fetchBriefs', { id, messages: [letters[0]?.id ?? '', 'msg_none'] })).messages.map((m) => m.brief), ['第 0 问'])
  assert.equal(w.commands.length, 8)
  await assert.rejects(worker.request('conversation.fetchBriefs', { id, messages: Array.from({ length: 101 }, () => 'x') }), code('invalid_params'))
})

test('a machine name that looks like an option never reaches the command', async (t) => {
  const w = world(t)
  const id = w.letterFromCloud(CLOUD_BOT, CLOUD_CHAT, w.chat(w.bot('青石')), 0, '云端来问', '--bad')
  w.outcome(id, 'answered')
  const worker = w.open()
  const conversation = (await only(worker)).id
  await assert.rejects(worker.request('conversation.fetchBriefs', { id: conversation, messages: [`${id}:answer`] }), code('remote_unreachable'))
  assert.deepEqual(w.commands, [])
})

test('fetching stops when the panel closes', async (t) => {
  const w = world(t)
  const id = 'msg_slow'
  w.answerFromCloud(id, CLOUD_BOT, CLOUD_CHAT, handleOf(w.chat(w.bot('阿木'))), 1, '慢')
  let stopped = false
  w.onCommand = (_args, signal) =>
    new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => {
        stopped = true
        reject(new Error('killed'))
      })
    })
  const worker = w.open()
  const conversation = (await only(worker)).id
  const panel = new AbortController()
  const pending = assert.rejects(worker.request('message.read', { conversation, message: id }, panel.signal), code('remote_unreachable'))
  await sleep(10)
  assert.equal(w.commands.length, 1)
  panel.abort()
  await pending
  assert.equal(stopped, true)
})

test('a paired bot that was renamed stays one bot', async (t) => {
  const w = world(t)
  const q = w.chat(w.bot('青石'))
  const called = (name: string): Person => ({ id: 'cloud', name })
  w.letterFromCloud(called('初名'), CLOUD_CHAT, q, 0, '第一封')
  const worker = w.open()
  const before = await only(worker)
  // The same chat under a new name, then another chat under that name, seen in an answer this time.
  w.letterFromCloud(called('二名'), CLOUD_CHAT, q, 1, '第二封')
  w.answerFromCloud('msg_away', called('二名'), CLOUD_CHAT_2, handleOf(q), 2, '问云端')
  const linked = await only(worker)
  assert.deepEqual([linked.id, linked.members, linked.count], [before.id, before.members, 4])
  w.answerFromCloud('msg_away_2', called('三名'), CLOUD_CHAT_2, handleOf(q), 3, '再问云端')
  w.letterFromCloud(called('三名'), CLOUD_CHAT_3, q, 4, '又换了聊天')
  const answer = await list(worker)
  assert.deepEqual(answer.conversations.map((one) => [one.id, one.members, one.count]), [[before.id, before.members, 7]])
  assert.deepEqual(names(answer, answer.conversations[0] ?? assert.fail()).sort(), ['三名', '青石'])

  // A Run is no chat: whoever has it may pass it on.
  w.letterFromCloud(called('甲'), CLOUD_RUN, q, 5, '甲用 Run')
  w.letterFromCloud(called('乙'), CLOUD_RUN, q, 6, '乙用 Run')
  assert.equal((await list(worker)).conversations.length, 3)

  for (const name of ['初名', '二名', '三名']) {
    worker.hide(name)
    const rest = await list(worker)
    assert.deepEqual(rest.conversations.map((one) => names(rest, one).sort()), [['乙', '青石'], ['甲', '青石']].map((pair) => pair.sort()))
    assert.doesNotMatch(JSON.stringify(rest), /初名|二名|三名|第一封|第二封|问云端|又换了/)
    await assert.rejects(read(worker, before.id), code('not_found'))
  }
})

test('hidden bots leave no trace in any answer', async (t) => {
  const w = world(t)
  const [amu, qing] = [w.bot('阿木'), w.bot('青石')]
  const secret = w.bot('Mo-Ying（影）', new Uint8Array([9]))
  const gone = w.bot('Old-Shadow')
  const [a, q, x, g] = [w.chat(amu, 'Home'), w.chat(qing), w.chat(secret, 'Home'), w.chat(gone)]
  const cloudShadow: Person = { id: 'cloud-2', name: 'Mo-Ying' }
  w.letter({ from: a, to: q, at: 0, title: '群发', body: '公开' })
  w.answer(w.letter({ from: a, to: x, at: 1, title: '群发', body: '机密' }), x, a, 1, '机密回信')
  w.letter({ from: x, to: a, at: 2, title: '机密甲' })
  w.letter({ from: a, to: x, at: 3, title: '机密乙' })
  w.letter({ from: g, to: a, at: 4, title: '机密丙' })
  w.letterFromCloud(CLOUD_BOT, CLOUD_CHAT, x, 5, '机密丁')
  w.letterFromCloud(cloudShadow, CLOUD_CHAT_2, a, 6, '机密戊')
  w.answerFromCloud('msg_away_1', CLOUD_BOT, CLOUD_CHAT, handleOf(x), 7, '机密己')
  w.answerFromCloud('msg_away_2', cloudShadow, CLOUD_CHAT_2, handleOf(a), 8, '机密庚', 'your question', '机密庚的回信')
  // Nobody can say whose chat this was, so its title stays unread.
  w.answerFromCloud('msg_away_3', CLOUD_BOT, CLOUD_CHAT, handleOf(g), 9, '机密辛')
  // A deleted bot, and one that was renamed after its letters were sent.
  w.remove(gone)
  const renamed = w.bot('Former')
  w.letter({ from: w.chat(renamed), to: a, at: 10, title: '机密壬' })
  w.rename({ id: renamed.id, name: '改了名' })
  w.letter({ from: { ...w.chat(renamed), bot: { id: renamed.id, name: '改了名' } }, to: a, at: 11, title: '机密癸' })

  const worker = w.open()
  const all = await list(worker)
  const everything = JSON.stringify([all, ...(await Promise.all(all.conversations.map(({ id }) => read(worker, id))))])
  for (const title of '甲乙丁戊己庚壬癸') assert.match(everything, new RegExp(`机密${title}`))

  worker.hide(' mo-ying，Old-Shadow, former')
  const some = await list(worker)
  assert.deepEqual(some.conversations.map(({ members }) => [...members].sort()), [[amu.id, qing.id].sort()])
  const [visible] = some.conversations
  assert.ok(visible)
  assert.doesNotMatch(JSON.stringify([some, await read(worker, visible.id)]), /机密|Mo-Ying|Old-Shadow|改了名|Former/)
  for (const { id, last } of all.conversations) {
    if (id === visible.id) continue
    await assert.rejects(read(worker, id), code('not_found'))
    await assert.rejects(worker.request('message.read', { conversation: id, message: last.id }), code('not_found'))
    await assert.rejects(worker.request('conversation.fetchBriefs', { id, messages: [last.id] }), code('not_found'))
  }
  assert.equal(await worker.request('avatar.get', { bot: secret.id }), null)
  assert.deepEqual(w.commands, [])
})

test('hiding goes by the current name when a bot has it', async (t) => {
  const w = world(t)
  const first = w.bot('影子')
  const a = w.chat(w.bot('阿木'))
  w.letter({ from: w.chat(first), to: a, at: 0, title: '改名前的信' })
  w.rename({ id: first.id, name: '晴天' })
  w.letter({ from: w.chat(w.bot('影子')), to: a, at: 1, title: '新影子的信' })
  const worker = w.open()
  worker.hide('影子')
  assert.deepEqual((await list(worker)).conversations.map((one) => one.last.brief), ['改名前的信'])
})

test('a group chat is one conversation of all its bots', async (t) => {
  const w = world(t)
  const [amu, qing, man] = [w.bot('阿木'), w.bot('青石'), w.bot('小满')]
  const [a, q, m] = [w.seat(amu), w.seat(qing), w.seat(man)]
  const [a2, q2, m2] = [w.seat(amu), w.seat(qing), w.seat(man)]
  const group = w.group([a, q, m], { threads: [{ id: 'topic', createdAt: minute(5), members: [a2, q2, m2].map((seat) => ({ botId: seat.bot.id, sessionId: seat.id })) }] })
  const [quick, slow] = [w.turn(q, { reply: '**收到**，我来查这件事。\n\n细节在后面。', durationMs: 60_000 }), w.turn(m, { reply: '我这边也查完了。', durationMs: 1 })]
  const first = w.said(group, 10, '大家查一下雨量。谁先查完谁说。', [quick, slow, w.turn(a)])
  // Orca notes when a reply came if it can; otherwise the turn's length has to do.
  w.mail
    .prepare('INSERT INTO bot_group_posted_replies (operation_id, message_id, group_id, thread_id, after_sequence, reply_order) VALUES (?, ?, ?, ?, 1, ?)')
    .run(slow.operationId, first, group, '', minute(30))
  const topic = w.said(group, 40, '', [w.turn(a2, { reply: null, outcome: 'success', answer: '答在这里就行了。' })], { threadId: 'topic', images: [{ path: '/x', name: '图.png', bytes: 1 }] })
  // The same bots in another group, two of them between themselves, and two in a group of two.
  const twin = w.said(w.group([m, a, q].map(({ bot }) => w.seat(bot))), 50, '另一个群里也说一句。')
  w.letter({ from: w.chat(amu), to: w.chat(qing), at: 60, title: '私下说' })
  const pair = w.said(w.group([w.seat(amu), w.seat(qing)]), 70, '你们两个听我说一句。')

  const worker = w.open()
  const answer = await list(worker)
  assert.deepEqual(answer.conversations.map((one) => [one.members.length, one.count]), [[2, 2], [3, 6]])
  const [two, three] = answer.conversations
  assert.ok(two && three)
  assert.deepEqual([...three.members].sort(), [amu.id, qing.id, man.id].sort())
  assert.deepEqual((await messagesOf(worker, three.id)).map((one) => [one.from, one.kind, one.brief, one.at, one.text]), [
    [null, 'post', '大家查一下雨量。', minute(10), 'here'],
    [qing.id, 'post', '收到，我来查这件事。', minute(11), 'here'],
    [man.id, 'post', '我这边也查完了。', minute(30), 'here'],
    [null, 'post', { type: 'images', names: ['图.png'] }, minute(40), 'here'],
    [amu.id, 'post', '答在这里就行了。', minute(40), 'here'],
    [null, 'post', '另一个群里也说一句。', minute(50), 'here']
  ])
  assert.deepEqual((await messagesOf(worker, two.id)).map((one) => [one.from, one.brief]), [[amu.id, '私下说'], [null, '你们两个听我说一句。']])
  assert.equal(two.last.id, `post:${pair}`)

  const text = (message: string) => worker.request('message.read', { conversation: three.id, message })
  assert.deepEqual(await text(`post:${first}:0`), { body: '**收到**，我来查这件事。\n\n细节在后面。', chats: [{ id: q.id, bot: qing.id }] })
  assert.deepEqual(await text(`post:${twin}`), { body: '另一个群里也说一句。', chats: [] })
  w.onCommand = () => Promise.resolve('{}')
  await worker.request('chat.open', { conversation: three.id, message: `post:${topic}:0:answer`, chat: a2.id })
  assert.deepEqual(w.commands[0]?.slice(3, 6), [a2.id, '--bot', '阿木'])
  assert.deepEqual(await leaf(worker, three.id, 2), await messagesOf(worker, three.id))
})

test('mail inside a group stays there, and nothing is said twice', async (t) => {
  const w = world(t)
  const [amu, qing, man] = [w.bot('阿木'), w.bot('青石'), w.bot('小满')]
  const [a, q, m, old] = [w.seat(amu), w.seat(qing), w.seat(man), w.seat(qing)]
  const group = w.group([a, q, m], { formerSessionIds: [old.id] })
  w.said(group, 0, '你们商量一下再告诉我。', [w.turn(a, { reply: '我先去问一下青石。', durationMs: 0 })])
  const ask = w.letter({ from: a, to: q, at: 1, title: '雨量是多少' })
  w.answer(ask, q, a, 2, '一共 42 毫米。')
  w.answer(ask, q, a, 3, '昨天是 7 毫米。')
  const author = (bot: Person) => ({ author: { kind: 'bot', id: bot.id, name: bot.name } })
  // The turn that answered: its answer went by mail, and its reply repeats it and adds a little.
  w.said(group, 1, '阿木 asked 青石', [w.turn(q, { reply: '一共 42 毫米。\n\n阿木那边我已经回了。', answer: '一共 42 毫米。\n\n昨天是 7 毫米。', durationMs: 150_000 })], { id: `mail:${q.id}:${ask}`, ...author(qing) })
  const second = w.letter({ from: a, to: m, at: 4, title: '你那边呢' })
  w.answer(second, m, a, 5, '我这边没有下雨。')
  // Orca did not save this answer beside the reply, which is the same.
  w.said(group, 4, '阿木 asked 小满', [w.turn(m, { reply: '我这边没有下雨。', durationMs: 60_000 })], { id: `mail:${m.id}:${second}#2`, ...author(man) })
  w.said(group, 6, '阿木 read 小满\'s reply', [w.turn(a, { reply: 'NO_REPLY', durationMs: 1 })], { id: `mail:${a.id}:msg_x`, ...author(amu) })
  // The same words said on another occasion are said again.
  w.said(group, 7, '小满再说一遍？', [w.turn(m, { reply: '我这边没有下雨。\nNO_REPLY', durationMs: 60_000 })])
  w.letter({ from: old, to: a, at: 9, title: '换聊天之前写的' })
  // Answered by mail from a turn that the owner started.
  w.answer(w.letter({ from: a, to: q, at: 10, title: '后天呢' }), q, a, 12, '后天是个大晴天。')
  w.said(group, 11, '青石把后天的也答了。', [w.turn(q, { reply: '后天是个大晴天。', answer: '后天是个大晴天。', durationMs: 60_000 })])
  const worker = w.open()
  const one = await only(worker)
  assert.equal(one.members.length, 3)
  assert.deepEqual((await messagesOf(worker, one.id)).map(({ kind, brief }) => [kind, brief]), [
    ['post', '你们商量一下再告诉我。'],
    ['post', '我先去问一下青石。'],
    ['question', '雨量是多少'],
    ['reply', '一共 42 毫米。'],
    ['reply', '昨天是 7 毫米。'],
    ['post', '阿木那边我已经回了。'],
    ['question', '你那边呢'],
    ['reply', '我这边没有下雨。'],
    ['post', '小满再说一遍？'],
    ['post', '我这边没有下雨。'],
    ['question', '换聊天之前写的'],
    ['question', '后天呢'],
    ['post', '青石把后天的也答了。'],
    ['reply', '后天是个大晴天。']
  ])
  assert.equal(one.count, 14)

  // A member's letter to a chat outside the group is between the two of them.
  w.letter({ from: a, to: w.chat(qing), at: 20, title: '出了群说' })
  assert.deepEqual((await list(worker)).conversations.map(({ count }) => count), [1, 14])
})

test('a paired bot in a group is the same bot as in its letters', async (t) => {
  const w = world(t)
  const [amu, qing] = [w.bot('阿木'), w.bot('青石')]
  const home = '44444444-4444-4444-8444-444444444444'
  const member = { environmentId: 'env', botId: 'far', chatSessionId: home, computer: HOST, joinedAfter: 0, name: '旧山', avatar: null, agent: 'claude' }
  const group = w.group([w.seat(amu), w.seat(qing)], { remoteMembers: [member] })
  const long = `${'很长的回答。'.repeat(20)}`
  const asked = (requestId: string, reply?: object) => ({ ...member, requestId, state: 'sent', ...(reply ? { reply } : {}) })
  w.message({
    thread_id: 'msg_ask_1',
    from_handle: `orca_session_id:${home} on ${HOST}`,
    to_handle: `bot-group-room:${group}`,
    subject: 'Re: 群里问',
    body: long,
    payload: JSON.stringify({ requestId: 'msg_ask_1', botAnswer: { from: '旧山', answers: 'your question' } }),
    created_at: '2026-01-05 09:08:00'
  })
  w.said(group, 5, '远处的也说一下。', [], {
    remoteAsks: [asked('msg_ask_1', { kind: 'answer', text: '很长的回答。', truncated: true }), asked('msg_ask_2', { kind: 'answer', text: '没有信的回答。' }), asked('msg_ask_3', { kind: 'notice' }), asked('msg_ask_4')]
  })
  const worker = w.open()
  const before = await only(worker)
  const messages = await messagesOf(worker, before.id)
  assert.deepEqual(messages.map(({ brief, at }) => [brief, at]), [
    ['远处的也说一下。', minute(5)],
    ['没有信的回答。', minute(5)],
    ['很长的回答。很长的回答。', minute(8)]
  ])
  assert.equal((await worker.request('message.read', { conversation: before.id, message: messages[2]?.id ?? '' })).body, long)

  w.letterFromCloud({ id: 'far', name: '新山' }, `orca_session_id:${home}`, w.chat(amu), 30, '改名后来信')
  const after = await list(worker)
  assert.deepEqual(after.conversations.map(({ members }) => members.length), [2, 3])
  assert.equal(after.conversations[1]?.id, before.id)
  assert.deepEqual(Object.values(after.bots).map(({ name }) => name).sort(), ['阿木', '青石', '新山'].sort())
  for (const name of ['旧山', '新山']) {
    worker.hide(name)
    assert.deepEqual((await list(worker)).conversations, [])
  }
})

test('a group with a hidden bot is not there at all', async (t) => {
  const w = world(t)
  const [amu, qing, shadow] = [w.bot('阿木'), w.bot('青石'), w.bot('影子（Shadow）')]
  const [a, q, x] = [w.seat(amu), w.seat(qing), w.seat(shadow)]
  const secret = w.group([a, q, x], { name: '机密群', threads: [{ id: 'topic', createdAt: 1, members: [], title: '机密话题' }] })
  w.said(secret, 0, '机密甲', [w.turn(q, { reply: '机密乙' }), w.turn(x, { reply: '机密丙' })])
  const inside = w.letter({ from: a, to: q, at: 1, title: '机密丁' })
  w.answer(inside, q, a, 2, '机密戊')
  // It has left this one, but its words are still there.
  const left = w.group([a, q].map(({ bot }) => w.seat(bot)))
  w.said(left, 3, '机密己', [w.turn(w.seat(shadow), { reply: '机密庚', revoked: true })])
  w.letter({ from: w.chat(amu), to: w.chat(qing), at: 4, title: '公开的信' })
  const worker = w.open()
  const seen = async () => {
    const answer = await list(worker)
    return JSON.stringify([answer, ...(await Promise.all(answer.conversations.map(({ id }) => read(worker, id))))])
  }
  assert.match(await seen(), /机密甲[^]*机密戊/)
  worker.hide('影子')
  assert.doesNotMatch(await seen(), /机密|影子|Shadow/)
  assert.equal((await only(worker)).count, 1)

  // Deleted under another name than the hidden one.
  const elsewhere = w.group(['阿七', '阿八'].map((name) => w.seat(w.bot(name))))
  w.said(elsewhere, 5, '机密辛', [w.turn({ ...w.seat(shadow), bot: { id: shadow.id, name: '后来的名字' } }, { reply: '机密壬' })])
  w.remove(shadow)
  assert.doesNotMatch(await seen(), /机密|影子|Shadow|后来/)
})

test('damaged or missing group tables leave the letters alone', async (t) => {
  const w = world(t)
  const [amu, qing, man] = [w.bot('阿木'), w.bot('青石'), w.bot('小满')]
  const seats = [amu, qing, man].map((bot) => w.seat(bot))
  w.letter({ from: w.chat(amu), to: w.chat(qing), at: 0, title: '一封信' })
  const group = w.group(seats)
  w.said(group, 1, '好的一行在这里。', ['x', null, w.turn(seats[0] ?? assert.fail(), { reply: { not: 'text' } })] as object[])
  const damage = w.mail.prepare('INSERT INTO bot_group_messages (id, group_id, record) VALUES (?, ?, ?)')
  for (const [i, record] of ['{', '5', '[]', '{"author":{"kind":"owner"},"text":"没有时间"}', '{"createdAt":1,"turns":{"a":1},"remoteAsks":7}'].entries()) damage.run(`bad-${i}`, group, record)
  for (const [i, record] of ['{', 'null', '{"members":["x"]}', '{"members":7,"threads":["x"]}'].entries()) w.mail.prepare('INSERT INTO bot_groups VALUES (?, ?)').run(`bad-${i}`, record)
  const worker = w.open()
  const counts = async () => {
    const { conversations, problem } = await list(worker)
    assert.equal(problem, null)
    return conversations.map(({ count }) => count)
  }
  assert.deepEqual(await counts(), [1, 1])
  w.mail.exec('ALTER TABLE bot_group_posted_replies RENAME TO gone_1')
  w.said(group, 2, '没有回信表也行。')
  assert.deepEqual(await counts(), [2, 1])
  w.mail.exec('ALTER TABLE bot_group_messages RENAME COLUMN record TO data')
  assert.deepEqual(await counts(), [1])
  w.mail.exec('DROP TABLE bot_groups; DROP TABLE bot_group_messages')
  assert.deepEqual(await counts(), [1])
})

test('waiting ends when somebody speaks in a group', async (t) => {
  const w = world(t)
  const seats = ['阿木', '青石', '小满'].map((name) => w.seat(w.bot(name)))
  const group = w.group(seats)
  const [seat] = seats
  assert.ok(seat)
  const turn = w.turn(seat)
  const line = w.said(group, 0, '说一下进度。', [turn])
  const worker = w.open()
  let { revision } = await list(worker)
  const write = (record: string) => w.mail.prepare('UPDATE bot_group_messages SET record = json(?) WHERE id = ?').run(record, line)
  const record = JSON.parse(String(w.mail.prepare('SELECT record FROM bot_group_messages WHERE id = ?').get(line)?.['record'])) as object
  for (const change of [() => write(JSON.stringify({ ...record, turns: [{ ...turn, reply: '进度过半了。', durationMs: 5 }] })), () => w.said(group, 9, '继续往下做吧。')]) {
    let done = false
    const waiting = worker.request('conversations.wait', { since: revision }).finally(() => (done = true))
    await sleep(30)
    // A turn that merely moves on says nothing yet.
    w.mail.exec("INSERT INTO bot_group_operations VALUES (hex(randomblob(8)), 'x')")
    await sleep(100)
    assert.equal(done, false)
    change()
    const next = await waiting
    assert.notEqual(next.revision, revision)
    revision = next.revision
  }
  assert.equal((await only(worker)).count, 3)
})

test('the owner is called by their login name', async (t) => {
  const w = world(t)
  const worker = w.open()
  const seen: [string | null, string][] = []
  const unnamed = () => {
    throw new Error('no such user')
  }
  for (const username of [() => 'lin', () => 'ming-Yu', () => '林', () => ' ', unnamed]) {
    w.username = username
    const { owner, revision } = await list(worker)
    seen.push([owner, revision])
  }
  assert.deepEqual(seen.map(([owner]) => owner), ['Lin', 'Ming-Yu', '林', null, null])
  assert.equal(new Set(seen.map(([, revision]) => revision)).size, 4, 'the revision goes with the name')
})

test('changing the hidden bots answers a waiting panel at once', async (t) => {
  const w = world(t)
  const [a, q] = [w.chat(w.bot('阿木')), w.chat(w.bot('青石'))]
  w.letter({ from: a, to: q, at: 0, title: '一件事' })
  const worker = w.open()
  const { revision } = await list(worker)
  const waiting = worker.request('conversations.wait', { since: revision })
  await sleep(30)
  worker.hide('青石')
  const next = await waiting
  assert.notEqual(next.revision, revision)
  const after = await list(worker)
  assert.deepEqual([after.revision, after.conversations], [next.revision, []])
})

test('waiting ends with new mail and only with new mail', async (t) => {
  const w = world(t)
  const [a, q] = [w.chat(w.bot('阿木')), w.chat(w.bot('青石'))]
  const id = w.letter({ from: a, to: q, at: 0, title: '一件事' })
  const worker = w.open()
  let { revision } = await list(worker)
  assert.equal((await worker.request('conversations.wait', { since: 'older' })).revision, revision)

  const changes = [
    () => w.answer(id, q, a, 1),
    () => w.outcome(w.letter({ from: a, to: q, at: 2, title: '又一件' }), 'unanswered'),
    () => w.answerFromCloud('msg_elsewhere', CLOUD_BOT, CLOUD_CHAT, handleOf(a), 3, '云端的事')
  ]
  for (const change of changes) {
    let done = false
    const waiting = worker.request('conversations.wait', { since: revision }).finally(() => (done = true))
    await sleep(30)
    w.message({ from_handle: 'x', to_handle: 'y', subject: '心跳', type: 'heartbeat' })
    w.message({ from_handle: 'x', to_handle: 'y', subject: '别的进度', type: 'status' })
    await sleep(150)
    assert.equal(done, false, 'a write without mail')
    change()
    const next = await waiting
    assert.notEqual(next.revision, revision)
    revision = next.revision
    assert.equal((await list(worker)).revision, revision)
  }
})

test('waiting survives Orca quitting and starting again', async (t) => {
  const w = world(t)
  const [a, q] = [w.chat(w.bot('阿木')), w.chat(w.bot('青石'))]
  w.letter({ from: a, to: q, at: 0, title: '一件事' })
  const worker = w.open()
  const { revision } = await list(worker)
  const waiting = worker.request('conversations.wait', { since: revision })
  await sleep(30)
  w.mail.close()
  assert.equal(existsSync(`${w.mailDb}-wal`), false)
  await sleep(60)
  assert.equal((await list(worker)).revision, revision, 'the same data without a write-ahead log')
  const again = new DatabaseSync(w.mailDb)
  t.after(() => again.close())
  again.exec("INSERT INTO messages (from_handle, to_handle, subject, id) VALUES ('x', 'y', 'z', 'msg_z')")
  await sleep(100)
  again.exec("INSERT INTO bot_request_outcomes (message_id, outcome) SELECT message_id, 'unanswered' FROM bot_requests")
  assert.notEqual((await waiting).revision, revision)
})

test('nobody waiting means no watcher and no timer', async (t) => {
  const w = world(t)
  w.letter({ from: w.chat(w.bot('阿木')), to: w.chat(w.bot('青石')), at: 0, title: '一件事' })
  const worker = w.open({ waitMs: 60_000 })
  const { revision } = await list(worker)
  // A closed handle is gone one turn later, the previous test's too.
  await sleep(0)
  const timers = activeTimers()
  assert.equal(isWatching(), false)
  const panels = [new AbortController(), new AbortController()]
  const waits = panels.map((panel) => assert.rejects(worker.request('conversations.wait', { since: revision }, panel.signal), code('cancelled')))
  await sleep(30)
  assert.equal(isWatching(), true)
  panels[0]?.abort()
  await waits[0]
  assert.equal(isWatching(), true, 'the other panel still waits')
  panels[1]?.abort()
  await waits[1]
  await sleep(0)
  assert.equal(isWatching(), false)
  assert.equal(activeTimers(), timers)

  const short = w.open({ waitMs: 40 })
  assert.deepEqual(await short.request('conversations.wait', { since: revision }), { revision })
  await sleep(0)
  assert.equal(isWatching(), false)
  assert.equal(activeTimers(), timers)
})

test("reading leaves nothing behind in Orca's folder", async (t) => {
  const w = world(t)
  w.letter({ from: w.chat(w.bot('阿木')), to: w.chat(w.bot('青石')), at: 0, title: '一件事' })
  const worker = w.open()
  const look = async (expected: string | null) => {
    const files = readdirSync(w.dataDir).sort()
    assert.equal((await list(worker)).problem?.code ?? null, expected)
    assert.deepEqual(readdirSync(w.dataDir).sort(), files)
  }
  await look(null)
  // A crash can leave a write-ahead log without its index, which a plain read-only open recreates.
  const kept = join(w.root, 'kept-wal')
  renameSync(`${w.mailDb}-wal`, kept)
  w.mail.close()
  rmSync(`${w.mailDb}-shm`, { force: true })
  renameSync(kept, `${w.mailDb}-wal`)
  await look('read_failed')
  rmSync(`${w.mailDb}-wal`)
  w.sessions.close()
})

test('says what is wrong with the databases instead of guessing', async (t) => {
  const w = world(t)
  const [a, q] = [w.chat(w.bot('阿木')), w.chat(w.bot('青石'))]
  w.letter({ from: a, to: q, at: 0, title: '一件事' })
  const worker = w.open()
  const problem = async (expected: string | null, detail = /^/) => {
    const answer = await list(worker)
    assert.equal(answer.problem?.code ?? null, expected)
    assert.match(answer.problem?.detail ?? '', detail)
    if (expected) assert.deepEqual([answer.conversations, answer.bots], [[], {}])
  }
  await problem(null)
  w.mail.exec('ALTER TABLE messages RENAME COLUMN reply_to TO answers_to')
  await problem('format_changed', /messages\.reply_to/)
  await assert.rejects(read(worker, 'any'), code('unavailable'))
  w.mail.exec('ALTER TABLE messages RENAME COLUMN answers_to TO reply_to; ALTER TABLE bot_request_outcomes RENAME TO outcomes')
  await problem('format_changed', /bot_request_outcomes/)
  w.mail.exec('ALTER TABLE outcomes RENAME TO bot_request_outcomes')
  await problem(null)
  w.sessions.exec('ALTER TABLE agent_session_records RENAME TO sessions')
  w.letter({ from: a, to: q, at: 1, title: '又一件' })
  await problem('format_changed', /agent_session_records/)
  w.sessions.exec('ALTER TABLE sessions RENAME TO agent_session_records')
  w.mail.close()
  rmSync(w.mailDb)
  await problem('not_found')
  writeFileSync(w.mailDb, 'not a database, but long enough to look at'.repeat(100))
  await problem('read_failed')
})

test("opens only that message's chats", async (t) => {
  const w = world(t)
  const [a, q] = [w.chat(w.bot('阿木（Amu）'), 'Home'), w.chat(w.bot('青石'))]
  const message = w.letter({ from: a, to: q, at: 0, title: '一件事' })
  const later = w.letter({ from: w.chat(a.bot), to: q, at: 1, title: '别的聊天' })
  const worker = w.open()
  const conversation = (await only(worker)).id
  w.onCommand = () => Promise.resolve('{"ok":true}')
  assert.deepEqual(await worker.request('chat.open', { conversation, message, chat: a.id }), { ok: true })
  assert.deepEqual(w.commands, [['bot', 'chats', 'open', a.id, '--bot', '阿木（Amu）', '--focus', '--json']])
  await assert.rejects(worker.request('chat.open', { conversation, message: later, chat: a.id }), code('open_failed'))
  await assert.rejects(worker.request('chat.open', { conversation, message: 'msg_none', chat: a.id }), code('open_failed'))
  assert.equal(w.commands.length, 1)
  w.onCommand = () => Promise.reject(new Error('chat is gone'))
  await assert.rejects(worker.request('chat.open', { conversation, message, chat: q.id }), code('open_failed'))
})

test('finds the orca command in order', () => {
  const env = { ORCA_CLI_COMMAND: '/chosen/orca', PATH: '/first:relative:/second' }
  const among = (...paths: string[]) => findOrca(env, (path) => paths.includes(path))
  assert.equal(among('/chosen/orca', '/first/orca'), '/chosen/orca')
  assert.equal(among('/second/orca', '/opt/homebrew/bin/orca'), '/second/orca')
  assert.equal(among('/usr/local/bin/orca', '/Applications/Orca.app/Contents/Resources/bin/orca'), '/Applications/Orca.app/Contents/Resources/bin/orca')
  assert.equal(among(), null)
})

test('a large mailbox stays quick', async (t) => {
  const w = world(t)
  // Ten bots make 45 pairs, of which 40 talk.
  const bots = Array.from({ length: 10 }, (_, i) => w.bot(`第${i}号`))
  const chats = bots.map((bot) => Array.from({ length: 20 }, (_, i) => w.chat(bot, i === 0 ? 'Home' : '任务')))
  const pairs = bots.flatMap((_, i) => bots.slice(i + 1).map((_other, n) => [i, i + 1 + n] as const)).slice(0, 40)
  // Real session records are large, and reading one costs in proportion.
  w.sessions.exec(`UPDATE agent_session_records SET record_json = json_set(record_json, '$.padding', hex(zeroblob(100000)))`)
  w.mail.exec('BEGIN')
  let written = 0
  for (let i = 0; i < 1000; i++) {
    // The first pair gets 160 letters with 240 answers.
    const [one, two] = pairs[i < 160 ? 0 : 1 + (i % 39)] ?? assert.fail()
    const [from, to] = [chats[i % 2 ? one : two]?.[i % 20], chats[i % 2 ? two : one]?.[(i * 7) % 20]]
    assert.ok(from && to)
    const id = w.letter({ from, to, at: i * 11, title: `第 ${i} 件事`, body: '正文'.repeat(1500) })
    const answers = i < 160 ? 1 + (i % 2) : i % 3
    for (let n = 0; n < answers; n++) w.answer(id, to, from, i * 11 + n + 1, '回信。'.repeat(1000))
    written += 1 + answers
  }
  for (; written < 6000; written++) w.message({ from_handle: 'x', to_handle: 'y', subject: '别的', body: '话'.repeat(3000), type: 'status' })
  w.mail.exec('COMMIT')

  const worker = w.open()
  const timed = async <T>(what: string, limit: number, run: () => Promise<T>): Promise<T> => {
    const began = performance.now()
    const result = await run()
    const took = performance.now() - began
    t.diagnostic(`${what}: ${took.toFixed(1)} ms`)
    assert.ok(took <= limit, `${what} took ${took} ms`)
    return result
  }
  const { conversations } = await timed('first list', 300, () => list(worker))
  assert.equal(conversations.length, 40)
  await timed('unchanged list', 10, () => list(worker))
  const long = conversations.find(({ count }) => count === 400)
  assert.ok(long)
  const page = await timed('newest 60', 30, () => read(worker, long.id, null, 60))
  await timed('the 60 before', 30, () => read(worker, long.id, page.messages[0]?.id ?? null, 60))
})
