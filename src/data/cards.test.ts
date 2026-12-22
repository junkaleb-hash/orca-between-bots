import assert from 'node:assert/strict'
import { renameSync } from 'node:fs'
import { test, type TestContext } from 'node:test'
import type { ConversationList, Message } from '../protocol.ts'
import { HOST, inChinese, minute, World, type Chat, type CloudBot, type Person, type Worker } from './fixture.ts'

const HOUR = 60
const chatId = (n: number) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`
const from = (n: number) => `orca_session_id:${chatId(n)}`
const FAR: Person = { id: 'far-1', name: '远山（Far）' }
const code = (expected: string) => (error: unknown) => (error as { code?: unknown }).code === expected

const list = (worker: Worker): Promise<ConversationList> => worker.request('conversations.list', {})
async function messages(worker: Worker): Promise<Message[]> {
  const { conversations } = await list(worker)
  return (await Promise.all(conversations.map(({ id }) => worker.request('conversation.read', { id, before: null, limit: 400 })))).flatMap((page) => page.messages)
}
/** The number that a letter has, and all of its replies with it; with the computer when that is a paired one. */
async function about(worker: Worker, letter: string): Promise<number | string | null> {
  const [first, ...rest] = (await messages(worker)).filter(({ id, replyTo }) => id === letter || replyTo?.id === letter)
  assert.ok(first)
  for (const { card } of rest) assert.deepEqual(card, first.card)
  return first.card && (first.card.host === null ? first.card.number : `${first.card.number} on ${first.card.host}`)
}
/** Looks, waits as an open panel does, and looks again. */
async function watch(worker: Worker): Promise<ConversationList> {
  const { revision } = await list(worker)
  await worker.request('conversations.wait', { since: revision })
  return list(worker)
}

type Scene = { w: World; worker: Worker; amu: Person; qing: Person; man: Person; a: Chat; q: Chat; m: Chat }
function scene(t: TestContext): Scene {
  const w = new World()
  t.after(() => w.close())
  const [amu, qing, man] = [w.bot('阿木（Amu）'), w.bot('青石'), w.bot('小满')]
  return { w, worker: w.open({ waitMs: 60 }), amu, qing, man, a: w.chat(amu, 'Home'), q: w.chat(qing, 'Home'), m: w.chat(man, 'Home') }
}

test('1: a bare number that starts the title', async (t) => {
  const { w, worker, amu, a, q } = scene(t)
  w.card({ number: 312, owner: amu, at: 0, closedAt: 100 * HOUR })
  w.card({ number: 31, owner: amu })
  const at = 10 * HOUR
  const cases: [title: string, at: number, number: number | null][] = [
    ['312 进度', at, 312],
    ['团队 312：谁来做', at, 312],
    ['312续 第二轮', at, 312],
    ['312', at, null],
    ['31 太短了', at, null],
    ['312个问题', at, null],
    ['第 312 次', at, null],
    ['3120 不是它', at, null],
    ['312 写在建卡前不久', -59, 312],
    ['312 写在建卡前很久', -61, null],
    ['312 刚结束', 172 * HOUR, 312],
    ['312 早就结束', 172 * HOUR + 1, null]
  ]
  for (const [title, when, number] of cases) assert.equal(await about(worker, w.letter({ from: a, to: q, at: when, title })), number, title)
})

test('2: a number that the title mentions', async (t) => {
  const { w, worker, amu, qing, a, q } = scene(t)
  for (const number of [1, 5, 12]) w.card({ number, owner: amu })
  w.card({ number: 14, owner: qing })
  const cases: [title: string, number: number | null][] = [
    ['看一下 #12 的结果', 12],
    ['item 12 可以收了', 12],
    ['Items: #12', 12],
    ['原卡「12」续做', 12],
    ['讨论卡12，也就是 #12', 12],
    ['#12 和 #14 一起看', null],
    ['#12 和不存在的 #99', 12],
    ['一共 3 张', null],
    ['卡 12 张', null],
    ['#5 月的报表', null],
    ['#1.2 版本', null],
    ['1.2 版本', null],
    ['#12-3 号楼', null],
    ['链接 a/b#12', null],
    ['12 点见', null]
  ]
  for (const [title, number] of cases) assert.equal(await about(worker, w.letter({ from: a, to: q, at: 5, title })), number, title)
  w.card({ number: 20, owner: amu, at: 100, closedAt: 200 })
  const at = async (minutes: number) => about(worker, w.letter({ from: a, to: q, at: minutes, title: '看 #20' }))
  assert.deepEqual([await at(39), await at(40), await at(200 + 72 * HOUR), await at(201 + 72 * HOUR)], [null, 20, 20, null])
})

test('1 and 2: titles in English and Japanese', async (t) => {
  const { w, worker, amu, qing, a, q } = scene(t)
  for (const number of [12, 312, 500]) w.card({ number, owner: amu })
  w.card({ number: 14, owner: qing })
  const cases: [title: string, number: number | null][] = [
    ['312 progress', 312],
    ['312: who takes it?', 312],
    ['500 errors since noon', null],
    ['500 new messages overnight', null],
    ['500 件のエラーが出ています', null],
    ['312 の進捗を教えてください', 312],
    ['Question on item 12.', 12],
    ['Item 12: can we close it?', 12],
    ['Is item #12 done?', 12],
    ['アイテム 12 を閉じますか？', 12],
    ['アイテム12の件です', 12],
    ['Items 12 and 14 together', null],
    ['item 12 and item 14 together', null],
    ['アイテム 12 と アイテム 14 をまとめます', null],
    ['Action item 12 from the meeting', null],
    ['Item 12 of 40 on my list', null],
    ['PR #12 is ready', null],
    ['Please review pull request #12', null],
    ['アイテム 12 個を追加しました', null],
    ['item 12.5 is no number', null]
  ]
  for (const [title, number] of cases) assert.equal(await about(worker, w.letter({ from: a, to: q, at: 5, title })), number, title)
})

test('4 and 5: texts in English and Japanese', async (t) => {
  const { w, worker } = scene(t)
  const [clover, pomelo] = [w.bot('Clover (Lead)'), w.bot('ざくろ')]
  const [a, q] = [w.chat(clover, 'Home'), w.chat(pomelo, 'Home')]
  w.card({ number: 12, owner: clover })
  w.card({ number: 14, owner: pomelo })
  const letters: [body: string, number: number | null][] = [
    ['Tracked in item 12.', 12],
    ['I am working on item 12: the fix is nearly there.', 12],
    ['This is part of Clover’s item 12, please answer there.', 12],
    ['Your item 14 has the details.', 14],
    ['Continuing item #12 from yesterday.', 12],
    ['We are blocked on item 12 for now.', null],
    ['This depends on item 12.', null],
    ['Not on item 12, that is something else.', null],
    ['See item 12 for how we did it then.', null],
    ['On items 12 and 14 there is no news.', null],
    ['Filed under item 12, and your item 14 is separate.', null],
    ['アイテム 12 で進めています。', 12],
    ['アイテム 12 で、続きをお願いします。', 12],
    ['アイテム12の続きです。', 12],
    ['元のアイテム 12 に戻します。', 12],
    ['これはアイテム 14 です。', 14],
    ['アイテム 12 でブロックされています。', null],
    ['アイテム 12 で決まった方針どおりです。', null],
    ['この件はアイテム 12 ではなく別の話です。', null],
    ['アイテム 12 を参考にしてください。', null]
  ]
  for (const [body, number] of letters) assert.equal(await about(worker, w.letter({ from: a, to: q, at: 5, title: 'Rain', body })), number, body)
  // Whoever answers reports on a card of their own.
  const answers: [body: string, number: number | null][] = [
    ['Done, it is all in item 14.', 14],
    ['アイテム 14 に記録しました。', 14],
    ['Done, see PR #14.', null],
    ['Done, it is all in item 12.', null]
  ]
  for (const [body, number] of answers) {
    const letter = w.letter({ from: a, to: q, at: 5, title: 'Rain', body: 'How much was it?' })
    w.answer(letter, q, a, 6, body)
    assert.equal(await about(worker, letter), number, body)
  }
})

test('3: the only card of the chat it was written in or for', async (t) => {
  const { w, worker, amu, qing, a, q } = scene(t)
  const [work, desk] = [w.chat(amu), w.chat(qing)]
  w.card({ number: 7, owner: amu, chat: work, at: 24 * HOUR, closedAt: 30 * HOUR })
  w.card({ number: 8, owner: qing, chat: desk, at: 0 })
  const send = (sender: Chat, to: Chat, at: number, kind: 'question' | 'handoff' = 'question') => w.letter({ from: sender, to, at, title: '一封信', kind })
  assert.equal(await about(worker, send(work, q, 0)), 7, 'a day before the card')
  assert.equal(await about(worker, send(work, q, -1)), null)
  assert.equal(await about(worker, send(work, q, 102 * HOUR)), 7)
  assert.equal(await about(worker, send(work, q, 102 * HOUR + 1)), null)
  // Who asks knows what about; who is handed something works on it.
  assert.equal(await about(worker, send(work, desk, 25 * HOUR)), 7)
  assert.equal(await about(worker, send(work, desk, 25 * HOUR, 'handoff')), 8)
  assert.equal(await about(worker, send(work, desk, 200 * HOUR)), 8, 'the other side, when the first has no answer')
  assert.equal(await about(worker, send(a, desk, 1)), 8)

  // Everything is talked about in a Home Chat.
  w.card({ number: 9, owner: amu, chat: a })
  assert.equal(await about(worker, send(a, q, 1)), null)

  // To a bot and not to a chat: which one took it, only the answer tells.
  const late = w.letter({ from: a, to: desk, at: 3, title: '写给 Bot', toHandle: `bot:${qing.id}` })
  assert.equal(await about(worker, late), null)
  w.answer(late, desk, a, 4, '好。')
  assert.equal(await about(worker, late), 8)

  // A Run was in this chat when the letter came, and went on to another.
  const [then, later] = [w.chat(qing), w.chat(qing)]
  w.card({ number: 20, owner: qing, chat: then })
  w.card({ number: 21, owner: qing, chat: later })
  w.bindRun('run_a1', then, 0)
  w.bindRun('run_a1', later, 60)
  const toRun = (at: number) => w.letter({ from: a, to: then, at, title: '写给 Run', toHandle: 'run:run_a1' })
  assert.deepEqual([await about(worker, toRun(30)), await about(worker, toRun(90))], [20, 21])
})

test('3: of several cards of a chat, the one of that time, or that the texts mention', async (t) => {
  const { w, worker, amu, q } = scene(t)
  const work = w.chat(amu)
  w.card({ number: 40, owner: amu, chat: work, at: 0, closedAt: 10 * HOUR })
  w.card({ number: 41, owner: amu, chat: work, at: 20 * HOUR, closedAt: 30 * HOUR })
  w.card({ number: 42, owner: amu, chat: work, at: 25 * HOUR })
  const send = (at: number, body = '没提编号') => w.letter({ from: work, to: q, at, title: '一封信', body })
  assert.equal(await about(worker, send(5 * HOUR)), 40)
  assert.equal(await about(worker, send(12 * HOUR)), 40)
  assert.equal(await about(worker, send(15 * HOUR)), null, 'between two')
  assert.equal(await about(worker, send(19 * HOUR + 1)), 41, 'a card made a little after its letter')
  assert.equal(await about(worker, send(26 * HOUR)), null)
  assert.equal(await about(worker, send(26 * HOUR, '这是 #42 的事')), 42)
  assert.equal(await about(worker, send(26 * HOUR, '#41 和 #42')), null)
  assert.equal(await about(worker, send(26 * HOUR, '#40 早就结束了')), null)
  const answered = send(26 * HOUR)
  w.answer(answered, q, work, 26 * HOUR + 1, '卡 41 我看过了')
  assert.equal(await about(worker, answered), 41)
})

test('4: the card that the recipient reports in its answer', async (t) => {
  const { w, worker, amu, qing, a, q } = scene(t)
  const first = w.letter({ from: a, to: q, at: 0, title: '交给你' })
  w.card({ number: 50, owner: qing, at: 100, closedAt: 200 })
  w.answer(first, q, a, 110, '收到，已建卡 #50。')
  assert.equal(await about(worker, first), 50)
  w.card({ number: 51, owner: amu })
  w.card({ number: 52, owner: qing })
  const answered = (at: number, ...bodies: string[]) => {
    const id = w.letter({ from: a, to: q, at, title: '交给你', body: '参考 #52' })
    for (const body of bodies) w.answer(id, q, a, at + 1, body)
    return id
  }
  assert.equal(await about(worker, answered(100)), null, 'what the letter itself mentions is no answer')
  assert.equal(await about(worker, answered(90, '收到，已建卡 #50。')), 50)
  assert.equal(await about(worker, answered(-20, '收到，已建卡 #50。')), 50, 'made two hours later')
  assert.equal(await about(worker, answered(-21, '收到，已建卡 #50。')), null)
  assert.equal(await about(worker, answered(90, '你的 #51 我看了。')), null, "the sender's")
  assert.equal(await about(worker, answered(90, '#50 开工。', '#52 也开工。')), null)
  assert.equal(await about(worker, answered(90, '#50 开工。', '#50 做完了。')), 50)
  assert.equal(await about(worker, answered(90, `${'话'.repeat(1_197)}#50`)), 50)
  assert.equal(await about(worker, answered(90, `${'话'.repeat(1_198)}#50`)), null, 'too far down, and #5 is not said either')
})

test('5: the card that a text says it belongs to', async (t) => {
  const { w, worker, amu, man, a, q } = scene(t)
  w.card({ number: 60, owner: amu })
  w.card({ number: 61, owner: man })
  const cases: [body: string, number: number | null][] = [
    ['沿用原卡 60，不另开。', 60],
    ['挂在阿木（Amu） item 60 下面', 60],
    ['挂在 阿木 #60', 60],
    ['原事项：\n\n60', 60],
    [`原卡${' \n'.repeat(5_000)}没有编号`, null],
    ['挂在小满 #60', null],
    ['只是提到 #60', null],
    ['沿用原卡 61', null],
    ['原卡 60.5 分', null]
  ]
  for (const [body, number] of cases) assert.equal(await about(worker, w.letter({ from: a, to: q, at: 5, title: '接着做', body })), number, body.slice(0, 20))
  const answered = w.letter({ from: a, to: q, at: 6, title: '接着做' })
  assert.equal(await about(worker, answered), null)
  w.answer(answered, q, a, 7, '好，沿用你的卡 60。')
  assert.equal(await about(worker, answered), 60)
})

test('the first rule that has an answer wins', async (t) => {
  const { w, worker, amu, qing, q } = scene(t)
  const work = w.chat(amu)
  w.card({ number: 100, owner: amu })
  w.card({ number: 101, owner: amu })
  w.card({ number: 102, owner: amu, chat: work })
  w.card({ number: 103, owner: qing })
  w.card({ number: 104, owner: amu })
  const send = (title: string, sender: Chat = work) => {
    const id = w.letter({ from: sender, to: q, at: 1, title, body: '沿用原卡 104' })
    w.answer(id, q, sender, 2, '已建卡 #103')
    return id
  }
  assert.equal(await about(worker, send('100 接着 #101')), 100)
  assert.equal(await about(worker, send('999 接着 #101')), 101)
  assert.equal(await about(worker, send('接着做')), 102)
  assert.equal(await about(worker, send('接着做', w.chat(amu))), 103)
  const plain = w.letter({ from: w.chat(amu), to: q, at: 1, title: '接着做', body: '沿用原卡 104' })
  assert.equal(await about(worker, plain), 104)
})

test('nothing said in a group chat has a card', async (t) => {
  const { w, worker, amu, qing, man } = scene(t)
  const seats = [amu, qing, man].map((bot) => w.seat(bot)) as [Chat, Chat, Chat]
  w.card({ number: 312, owner: amu, chat: seats[0] })
  const group = w.group(seats)
  w.said(group, 0, '312 说一下 #312', [w.turn(seats[0], { reply: '#312 过半了。' })])
  w.letter({ from: seats[0], to: seats[1], at: 1, title: '312 进度' })
  const all = await messages(worker)
  assert.deepEqual(all.map(({ kind, card, to }) => [kind, card, to]), [['post', null, null], ['post', null, null], ['question', null, qing.id]])
})

test('cards of hidden bots are not known at all', async (t) => {
  const { w, worker, amu, qing, man, a, q } = scene(t)
  w.card({ number: 312, owner: man, title: '机密卡' })
  const id = w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  assert.equal(await about(worker, id), 312)
  const { card } = (await messages(worker))[0] ?? assert.fail()
  worker.hide('小满')
  assert.equal(await about(worker, id), null)
  await assert.rejects(worker.request('card.read', { card: card?.id ?? '' }), code('not_found'))
  assert.doesNotMatch(JSON.stringify([await list(worker), await messages(worker)]), /机密/)

  // Nobody can say whose this is, while some hidden name is nobody's.
  w.card({ number: 400, owner: { id: 'bot-unknown', name: '' }, title: '不知道是谁的' })
  const other = w.letter({ from: a, to: q, at: 1, title: '400 进度' })
  assert.equal(await about(worker, other), 400)
  worker.hide('很久以前的谁')
  assert.equal(await about(worker, other), null)
  // A deleted bot that wrote under a name is known not to be the one.
  w.letter({ from: w.chat(man), to: q, at: 2, title: '小满来过' })
  w.remove(man)
  assert.equal(await about(worker, id), 312)
  assert.deepEqual([amu, qing].map(({ id: bot }) => bot).sort(), Object.keys((await list(worker)).bots).sort())
})

test('without a board, or with another kind of one, everything else is as before', async (t) => {
  const { w, worker, amu, a, q } = scene(t)
  const id = w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  const before = await list(worker)
  assert.deepEqual([before.problem, await about(worker, id)], [null, null])
  w.card({ number: 312, owner: amu })
  assert.equal(await about(worker, id), 312)
  w.items.exec('ALTER TABLE items RENAME COLUMN chat_id TO room_id')
  w.event('x')
  assert.deepEqual(await list(worker), before)
  w.items.exec('ALTER TABLE items RENAME COLUMN room_id TO chat_id')
  assert.equal(await about(worker, id), 312)
  w.items.close()
  renameSync(w.itemsDb, `${w.itemsDb}.gone`)
  assert.deepEqual(await list(worker), before)
})

test('whatever becomes of a card shows, and talk on it changes nothing', async (t) => {
  const { w, worker, amu, qing, a, q } = scene(t)
  const id = w.letter({ from: a, to: q, at: 500 * HOUR, title: '312 进度', body: '沿用原卡 313' })
  const bare = (await list(worker)).revision
  const uid = w.card({ number: 312, owner: amu, title: '旧\n标题' })
  const ref = async () => (await messages(worker))[0]?.card
  const made = await list(worker)
  assert.notEqual(made.revision, bare)
  assert.deepEqual(await ref(), { id: uid, number: 312, host: null, title: '旧 标题' })
  w.event(uid)
  assert.equal((await list(worker)).revision, made.revision)
  const change = (sql: string, ...values: (string | number)[]) => {
    w.items.prepare(`UPDATE items SET ${sql} WHERE uid = ?`).run(...values, uid)
    w.event(uid, 'edited')
  }
  change('title = ?', '新标题')
  assert.equal((await ref())?.title, '新标题')
  const renamed = (await list(worker)).revision
  assert.notEqual(renamed, made.revision)
  w.card({ number: 313, owner: qing, at: 499 * HOUR })
  assert.equal(await about(worker, id), 312)
  change('closed_at = ?', minute(1))
  assert.equal(await about(worker, id), 313)

  // The panel hears of it with whatever Orca writes next to its mail.
  const { revision } = await list(worker)
  let done = false
  const slow = w.open()
  const waiting = slow.request('conversations.wait', { since: revision }).finally(() => (done = true))
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(done, false)
  change('closed_at = ?', minute(499 * HOUR))
  w.message({ from_handle: 'x', to_handle: 'y', subject: '不相干', type: 'heartbeat' })
  assert.notEqual((await waiting).revision, revision)
})

type Event = { id: string } & Record<string, unknown>
const numberOf = ({ id }: Event) => Number(id.slice(1))
/** What the real command prints: the oldest fifty events after the one given. */
function shown(item: object, events: readonly Event[] = [], after = 0): string {
  const sorted = [...events].sort((a, b) => numberOf(a) - numberOf(b))
  const rest = sorted.filter((event) => numberOf(event) > after)
  const page = rest.slice(0, 50)
  const cursor = rest.length > 50 ? { nextCursor: page.at(-1)?.id } : {}
  return JSON.stringify({ result: { item: { number: 312, title: '一张卡', closeNote: null, question: null, chat: null, lastEventId: sorted.at(-1)?.id ?? null, ...item }, events: page, ...cursor } })
}
const showing = (item: object, events: readonly Event[]) => (args: readonly string[]) =>
  Promise.resolve(shown(item, events, args.includes('--after') ? Number(args[args.indexOf('--after') + 1]?.slice(1)) : 0))

test('a card tells its latest words and what it asks', async (t) => {
  const { w, worker, amu, qing, man, a, q } = scene(t)
  w.card({ number: 312, owner: amu })
  w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  const card = (await messages(worker))[0]?.card?.id ?? assert.fail()
  const by = (bot: Person) => ({ actor: { kind: 'bot', botId: bot.id } })
  const said = (at: number, text: string, more: object = {}) => ({ id: `e${at}`, kind: 'commented', ...by(amu), data: { text }, at, ...more })
  const read = (item: object, events: Event[] = []) => {
    w.onCommand = showing(item, events)
    return worker.request('card.read', { card })
  }
  assert.deepEqual(await read({}), { note: null, questions: [], canOpen: false })
  assert.deepEqual(w.commands, [['bot', 'item', 'show', '312', '--json']])
  const asks = said(5, '新版装好了。\n\n定下来吗？\n   - 可以', { data: { text: '新版装好了。\n\n定下来吗？\n   - 可以', ask: { context: '**新版**已经装好了。还有别的。', questions: [{ prompt: '定下来吗？' }] } } })
  const question = { eventId: 'e5', text: '定下来吗？\n   - 可以', gist: '定下来？', decisions: [{ question: '定下来吗？', replies: [] }, { question: '哪天\n发？', replies: [] }] }
  assert.deepEqual(await read({ question }, [said(1, '早先的话说过了。'), asks]), { note: '新版已经装好了。', questions: ['定下来吗？', '哪天 发？'], canOpen: false })
  assert.deepEqual((await read({ question: { ...question, decisions: [] } })).questions, ['定下来？'])
  assert.deepEqual((await read({ question: { ...question, decisions: [], gist: undefined } })).questions, [])
  // Newest by its time, wherever it stands; the owner's words and a question alone are none of a bot's.
  const owner = said(9, '主人说的话在这里。', { actor: { kind: 'owner' } })
  const onlyAsks = said(8, '要不要继续做？', { data: { text: '要不要继续做？', ask: { context: '', questions: [] } } })
  assert.equal((await read({}, [owner, said(7, '后来的话说过了。'), onlyAsks, said(6, '早先的话说过了。')])).note, '后来的话说过了。')
  const status = { id: 'e7', kind: 'status', ...by(amu), data: { status: 'waiting', note: '等对方先回信再继续。' }, at: 7 }
  assert.equal((await read({}, [said(6, '早先的话说过了。'), status, { ...status, id: 'e8', at: 8, data: { status: 'done' } }])).note, '等对方先回信再继续。')
  assert.equal((await read({ closeNote: '全部做完并且验收了。后面不重要。' }, [said(6, '早先的话说过了。')])).note, '全部做完并且验收了。')

  // In other languages too, by the language of what the bot wrote.
  const elsewhere: [text: string, by: string | null, words: string][] = [
    ['You said in chat (via Amu): Fine, send it today. More later.', 'via Amu', 'Fine, send it today.'],
    ['You told me in the chat: "Fine, send it today."', null, '"Fine, send it today."'],
    ['チャットでの発言（アムより）：今日送って大丈夫です。あとは任せます。', 'アムより', '今日送って大丈夫です。'],
    ['チャットで言われたこと：今日送って大丈夫です。', null, '今日送って大丈夫です。']
  ]
  for (const [text, by, words] of elsewhere) assert.deepEqual((await read({}, [said(6, text)])).note, { type: 'relayed', by, words }, text)
  assert.equal((await read({}, [said(6, 'You told me in the chat that it is fine.')])).note, 'You told me in the chat that it is fine.')

  // What a bot only passes on is the owner's.
  const relayed: [text: string, note: string][] = [
    ['You said in chat（阿木转来）：可以，今天就发。', 'Lin 说（阿木转来）：可以，今天就发。'],
    ['you said in chat (阿木（Amu）转来): 可以，今天就发。', 'Lin 说（阿木（Amu）转来）：可以，今天就发。'],
    ['You said in chat:\n\n可以，今天就发。', 'Lin 说：可以，今天就发。'],
    ['You said in chat「可以，今天就发。」', 'Lin 说：「可以，今天就发。」'],
    ['You said in chat that it is fine.', 'You said in chat that it is fine.'],
    ['他说 You said in chat：可以，今天就发。', '他说 You said in chat：可以，今天就发。']
  ]
  for (const [text, note] of relayed) assert.equal(inChinese((await read({}, [said(6, text)])).note), note)
  assert.equal(inChinese((await read({ closeNote: relayed[0]?.[0] })).note), relayed[0]?.[1])
  assert.deepEqual((await read({ closeNote: relayed[0]?.[0] })).note, { type: 'relayed', by: '阿木转来', words: '可以，今天就发。' })

  worker.hide('小满')
  assert.equal((await read({}, [said(6, '早先的话说过了。'), said(7, '机密的话说过了。', by(man))])).note, '早先的话说过了。')
  w.onCommand = () => Promise.resolve('不是 JSON 机密')
  await assert.rejects(worker.request('card.read', { card }), (error: Error) => code('unavailable')(error) && !error.message.includes('机密'))
  w.onCommand = () => Promise.reject(new Error('Orca is busy'))
  await assert.rejects(worker.request('card.read', { card }), code('unavailable'))
  assert.equal((await list(worker)).bots[qing.id]?.name, '青石')
})

test('a card with a long history tells what was said last, in few calls', async (t) => {
  const { w, worker, amu, man, a, q } = scene(t)
  const card = w.card({ number: 312, owner: amu })
  w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  await list(worker)
  const event = (n: number, kind: string, data: object, botId = amu.id) => ({ id: `e${n}`, kind, actor: { kind: 'bot', botId }, data, at: n })
  const said = (n: number) => event(n, 'commented', { text: `第 ${n} 号说的话在这里。` })
  const silent = (n: number) => (n % 2 ? event(n, 'linked', { url: 'x' }) : event(n, 'status', { status: 'waiting' }))
  const range = (from: number, to: number, make: (n: number) => Event, step = 1) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => make(from + i * step))
  const read = async (events: readonly Event[], item: object = {}) => {
    const { length } = w.commands
    w.onCommand = showing(item, events)
    const { note } = await worker.request('card.read', { card })
    const calls = w.commands.slice(length)
    return { note, after: calls.map((args) => (args.includes('--after') ? args[args.indexOf('--after') + 1] : null)) }
  }
  const words = (n: number) => `第 ${n} 号说的话在这里。`

  assert.deepEqual(await read(range(1, 50, said)), { note: words(50), after: [null] })
  // The numbers are shared with every other card.
  assert.deepEqual(await read(range(1000, 1000 + 119 * 30, said, 30)), { note: words(4570), after: [null, 'e4370'] })
  assert.deepEqual(await read(range(1, 120, said)), { note: words(120), after: [null, 'e50', 'e100'] })
  assert.equal((await read(range(1, 467, said))).note, words(467))

  // The last ones only say that something was done.
  const quiet = [...range(1, 700, said, 10), ...range(701, 950, silent)]
  assert.deepEqual(await read(quiet), { note: words(691), after: [null, 'e750', 'e800', 'e850', 'e900', 'e491', 'e730'] })
  const long = [...range(1, 60, said), ...range(3000, 3010, silent)]
  assert.deepEqual(await read(long), { note: words(60), after: [null, 'e2810', 'e810', 'e50'] })
  assert.deepEqual(await read(range(1, 120, silent)), { note: null, after: [null, 'e50', 'e100'] })
  assert.equal((await read([...range(1, 60, said), ...range(3000, 3010, (n) => event(n, 'commented', { text: '机密的话在这里。' }, man.id))])).note, '机密的话在这里。')
  worker.hide('小满')
  assert.equal((await read([...range(1, 60, said), ...range(3000, 3010, (n) => event(n, 'commented', { text: '机密的话在这里。' }, man.id))])).note, words(60))

  // What came with the question, however long ago it was asked.
  const ask = event(400, 'commented', { text: '都写完了，等你定。\n\n发吗？', ask: { context: '都写完了，等你来定。', questions: [{ prompt: '发吗？' }] } })
  const question = { eventId: 'e400', gist: '发吗？', decisions: [] }
  assert.deepEqual(await read([...range(1, 399, said), ask, ...range(900, 960, silent)], { question }), { note: '都写完了，等你来定。', after: [null, 'e399', 'e948'] })
  const bare = { ...ask, data: { text: '发吗？', ask: { context: '', questions: [] } } }
  assert.equal((await read([...range(1, 399, said), bare, ...range(900, 960, silent)], { question })).note, words(399))

  // There is an end to it, and then the latest words so far have to do.
  const endless = await read(range(1, 5000, said), { question: { ...question, eventId: 'e60' } })
  assert.deepEqual([endless.note, endless.after.length], [words(509), 10])
  assert.deepEqual(await read(range(1, 120, said), { closeNote: '全部做完并且验收了。' }), { note: '全部做完并且验收了。', after: [null] })
  w.onCommand = (args) => (args.includes('--after') ? Promise.reject(new Error('timed out')) : showing({}, range(1, 120, said))(args))
  await assert.rejects(worker.request('card.read', { card }), code('unavailable'), 'old words would pass for new ones')
})

test('only a card that some message has can be read or opened', async (t) => {
  const { w, worker, amu, a, q } = scene(t)
  const loose = w.card({ number: 400, owner: amu, chat: w.chat(amu) })
  w.card({ number: 312, owner: amu })
  w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  // Nor does it count that a deleted bot's letter had one.
  const old = w.bot('要走的')
  const former = w.card({ number: 500, owner: amu })
  w.letter({ from: w.chat(old), to: a, at: 1, title: '500 进度' })
  w.remove(old)
  await list(worker)
  for (const card of [loose, former, '400', '312', '', '--help']) {
    await assert.rejects(worker.request('card.read', { card }), code('not_found'))
    await assert.rejects(worker.request('card.open', { card }), code('open_failed'))
  }
  assert.deepEqual(w.commands, [])
})

test("a card's chat opens as its holder's, whoever that is now", async (t) => {
  const { w, worker, amu, qing, a, q } = scene(t)
  const work = w.chat(amu)
  const card = w.card({ number: 312, owner: amu, chat: work })
  w.letter({ from: a, to: q, at: 1, title: '312 进度' })
  w.onCommand = (args) => Promise.resolve(args[1] === 'item' ? shown({}) : '{}')
  const canOpen = async () => (await worker.request('card.read', { card })).canOpen
  const open = () => worker.request('card.open', { card })
  assert.equal(await canOpen(), true)
  assert.deepEqual(await open(), { ok: true })
  const command = (bot: Person) => ['bot', 'chats', 'open', work.id, '--bot', bot.name, '--focus', '--json']
  assert.deepEqual(w.commands.at(-1), command(amu))
  const change = (sql: string, value: string | null) => {
    w.items.prepare(`UPDATE items SET ${sql} = ? WHERE uid = ?`).run(value, card)
    w.event(card, 'handed')
  }
  change('owner_bot_id', qing.id)
  await open()
  assert.deepEqual(w.commands.at(-1), command(qing))
  w.onCommand = () => Promise.reject(new Error('no such chat'))
  await assert.rejects(open(), code('open_failed'))
  w.onCommand = () => Promise.resolve(shown({}))

  const { length } = w.commands
  const gone = w.bot('要走的')
  change('owner_bot_id', gone.id)
  w.remove(gone)
  assert.equal(await canOpen(), false)
  await assert.rejects(open(), code('open_failed'))
  change('owner_bot_id', amu.id)
  change('chat_id', null)
  assert.equal(await canOpen(), false)
  await assert.rejects(open(), code('open_failed'))
  assert.equal(w.commands.length, length + 2, 'nothing was opened')
})

type Cloud = { w: World; worker: Worker; here: Chat; set: (cards: CloudBot['cards'], more?: readonly CloudBot[]) => void }
function cloud(t: TestContext, cards: CloudBot['cards'], more: readonly CloudBot[] = []): Cloud {
  const { w, worker, a } = scene(t)
  const set: Cloud['set'] = (next, others = more) => w.clouds.set(HOST, [{ ...FAR, chats: [chatId(1)], cards: next }, ...others])
  set(cards)
  w.clock = minute(10)
  return { w, worker, here: a, set }
}

test("a paired computer's cards", async (t) => {
  const many = Array.from({ length: 230 }, (_, i) => ({ number: i + 500, title: `第 ${i} 张`, at: 0 }))
  const { w, worker, here } = cloud(t, [{ number: 312, title: '云端\n的卡', at: 0 }, { number: 313, title: '在聊天里', at: 0, chat: chatId(3) }, { number: 314, title: '在主聊里', at: 0, chat: chatId(4), kind: 'home' }, ...many])
  const send = (title: string, n = 1) => w.letterFromCloud(FAR, from(n), here, 5, title)
  const [titled, last, inChat, inHome] = [send('312 进度'), send('看 #729'), send('没有编号', 3), send('也没有编号', 4)]
  assert.equal(await about(worker, titled), null, 'not known yet')
  assert.deepEqual([w.boards, w.visits], [[], []], 'and not asked without a waiting panel')
  await watch(worker)
  await watch(worker)
  assert.deepEqual(w.boards, ['远山（Far）', '远山（Far） from 100', '远山（Far） from 200'])
  const cloudCard = (number: number) => `${number} on ${HOST}`
  assert.deepEqual([await about(worker, titled), await about(worker, last), await about(worker, inChat), await about(worker, inHome)], [cloudCard(312), cloudCard(729), cloudCard(313), null])
  const ref = (await messages(worker)).find(({ id }) => id === titled)?.card ?? assert.fail()
  assert.equal(ref.title, '云端 的卡')

  // An answer to a letter that was sent there: its own chat counts as well.
  w.answerFromCloud('msg_away', FAR, from(3), `orca_session_id:${here.id}`, 6, '问一下云端')
  assert.equal(await about(worker, 'msg_away'), cloudCard(313))

  w.onCommand = () => Promise.resolve(shown({ question: { gist: '可以吗？' } }))
  assert.deepEqual(await worker.request('card.read', { card: ref.id }), { note: null, questions: ['可以吗？'], canOpen: false })
  assert.deepEqual(w.commands, [['bot', 'item', 'show', '312', '--environment', HOST, '--json']])
  await assert.rejects(worker.request('card.open', { card: ref.id }), code('open_failed'))
  w.onCommand = () => Promise.reject(new Error('timed out'))
  await assert.rejects(worker.request('card.read', { card: ref.id }), code('remote_unreachable'))
  assert.equal(w.commands.length, 2)

  // It is off, and the worker is a new one.
  w.clouds.delete(HOST)
  assert.equal(await about(w.open(), titled), cloudCard(312))
})

test('the same number on both computers is nobody\'s, but for letters between bots here', async (t) => {
  const { w, worker, here } = cloud(t, [{ number: 312, title: '云端的', at: 0 }, { number: 313, title: '只在云端', at: 0 }])
  const [amu, other] = [here.bot, w.bot('阿七')]
  w.card({ number: 312, owner: amu })
  w.card({ number: 314, owner: amu })
  const [both, away, home] = ['312 进度', '313 进度', '314 进度'].map((title) => w.letterFromCloud(FAR, from(1), here, 5, title)) as [string, string, string]
  const within = (title: string) => w.letter({ from: here, to: w.chat(other), at: 5, title })
  const [local, notHere] = [within('312 进度'), within('313 进度')]
  await watch(worker)
  await watch(worker)
  assert.deepEqual([await about(worker, both), await about(worker, away), await about(worker, home)], [null, `313 on ${HOST}`, 314])
  assert.deepEqual([await about(worker, local), await about(worker, notHere)], [312, null])
})

test('a paired computer is asked for cards once an hour, or sooner after new mail', async (t) => {
  const { w, worker, here, set } = cloud(t, [{ number: 312, title: '一张卡', at: 0 }])
  const id = w.letterFromCloud(FAR, from(1), here, 5, '312 进度')
  await watch(worker)
  await watch(worker)
  assert.equal(w.boards.length, 1)
  const later = async (minutes: number) => {
    w.clock += minutes * 60_000
    const { length } = w.boards
    await watch(worker)
    return w.boards.length - length
  }
  assert.equal(await later(59), 0)
  assert.equal(await later(1), 1)
  w.letterFromCloud(FAR, from(1), here, 71, '313 新的')
  set([{ number: 312, title: '一张卡', at: 0 }, { number: 313, title: '新卡', at: 70 }])
  assert.equal(await later(4), 0)
  assert.equal(await later(1), 1)
  assert.equal(await later(5), 0, 'that letter is no longer new')
  assert.deepEqual((await messages(worker)).map(({ card }) => card?.number), [312, 313])

  // What cannot be listed stays as it was, and is asked for again after ten minutes.
  set(null)
  assert.equal(await later(60), 1)
  assert.equal(await about(worker, id), `312 on ${HOST}`)
  assert.equal(await later(9), 0)
  assert.equal(await later(1), 1)
  assert.doesNotMatch(w.logs.join(), /一张卡|新卡/)
})

test('nobody asks a paired computer for the cards of a hidden bot', async (t) => {
  const shadow: CloudBot = { id: 'far-2', name: '影子', cards: [{ number: 400, title: '机密卡', at: 0 }] }
  const { w, worker, here } = cloud(t, [{ number: 312, title: '一张卡', at: 0 }], [shadow])
  const [id, other] = ['312 进度', '400 进度'].map((title) => w.letterFromCloud(FAR, from(1), here, 5, title)) as [string, string]
  worker.hide('影子')
  await watch(worker)
  await watch(worker)
  assert.deepEqual(w.boards, ['远山（Far）'])
  assert.deepEqual([await about(worker, id), await about(worker, other)], [`312 on ${HOST}`, null])
  worker.hide('')
  w.clock += 5 * 60_000
  await watch(worker)
  await watch(worker)
  assert.equal(await about(worker, other), `400 on ${HOST}`)
  worker.hide('影子')
  // Handed to it since the last list.
  w.onCommand = () => Promise.resolve(shown({ owner: { botId: 'far-2' }, closeNote: '机密的话都在这里。' }))
  await assert.rejects(worker.request('card.read', { card: (await messages(worker)).find((one) => one.id === id)?.card?.id ?? '' }), code('not_found'))
  assert.equal(await about(worker, other), null, 'though it is still remembered')
  assert.doesNotMatch(JSON.stringify(await messages(worker)), /机密/)
})

test('what three bots wrote about one card is a topic, and stays where it was', async (t) => {
  const { w, worker, amu, qing, man, a, q, m } = scene(t)
  w.letter({ from: a, to: q, at: 0, title: '别的事' })
  const first = w.letter({ from: a, to: q, at: 1, title: '312 查雨量' })
  const second = w.letter({ from: q, to: a, at: 3, title: '看 #312' })
  const before = await list(worker)
  const read = async (id: string, limit = 400, end: string | null = null) => worker.request('conversation.read', { id, before: end, limit })
  assert.deepEqual(before.topics, [])
  const uid = w.card({ number: 312, owner: amu, title: '雨量' })
  assert.deepEqual((await list(worker)).topics, [], 'two bots have a conversation already')

  const handed = w.letter({ from: q, to: m, at: 2, title: '312 你来算', kind: 'handoff' })
  const late = w.answer(first, q, a, 5, '一共是四十二毫米。')
  const done = w.answer(handed, m, q, 4, '已经全部算好了。')
  // The newest of its conversation, though not of the topic.
  w.letter({ from: a, to: q, at: 9, title: '又一件别的事' })
  const { topics, conversations, bots, revision } = await list(worker)
  const [topic] = topics
  assert.ok(topic && topics.length === 1)
  assert.deepEqual([topic.card, topic.members, topic.count, topic.host], [{ id: uid, number: 312, host: null, title: '雨量' }, [amu.id, qing.id, man.id].sort(), 5, null])
  const page = await read(topic.id)
  assert.deepEqual(page.messages.map(({ id }) => id), [first, handed, second, done, late])
  assert.deepEqual([topic.last, topic.last.brief], [page.messages.at(-1), '一共是四十二毫米。'])
  assert.deepEqual([before.conversations[0]?.waitingFor, topic.waitingFor], [[amu.id, qing.id].sort(), [amu.id]])
  assert.deepEqual((await read(topic.id, 2, done)).messages.map(({ id }) => id), [handed, second])

  // Two of one title are told apart here as they are there, and only where they are there.
  const twins = [w.letter({ from: a, to: q, at: 1, title: '312 查雨量', body: '东边的雨量是多少？' }), w.letter({ from: a, to: m, at: 1, title: '312 查雨量', body: '西边的雨量是多少？' })]
  const briefs = (all: readonly Message[]) => twins.map((id) => inChinese(all.find((message) => message.id === id)?.brief))
  assert.deepEqual(briefs((await read(topic.id)).messages), ['312 查雨量：东边的雨量是多少？', '312 查雨量'])
  assert.deepEqual(briefs(await messages(worker)), briefs((await read(topic.id)).messages))
  w.mail.exec(`DELETE FROM bot_requests WHERE message_id IN ('${twins.join("','")}')`)

  // Message for message the same in the conversations, which have everything.
  assert.deepEqual(conversations.map(({ count }) => count), [5, 2])
  const everything = await messages(worker)
  assert.equal(everything.length, 7)
  for (const message of page.messages) assert.deepEqual(everything.filter(({ id }) => id === message.id), [message])
  assert.equal(conversations.some(({ id }) => id === topic.id), false)
  assert.deepEqual(Object.keys(bots).sort(), topic.members)
  assert.deepEqual(before.conversations.map(({ id }) => id), [conversations[0]?.id])
  assert.deepEqual((await worker.request('message.read', { conversation: topic.id, message: late })).body, '一共是四十二毫米。')
  w.onCommand = () => Promise.resolve('{}')
  assert.deepEqual(await worker.request('chat.open', { conversation: topic.id, message: done, chat: m.id }), { ok: true })

  w.items.prepare('UPDATE items SET title = ? WHERE uid = ?').run('雨量和风', uid)
  w.event(uid)
  const renamed = await list(worker)
  assert.notEqual(renamed.revision, revision)
  assert.deepEqual([renamed.topics[0]?.id, renamed.topics[0]?.card.title], [topic.id, '雨量和风'])

  worker.hide('小满')
  assert.deepEqual((await list(worker)).topics, [])
  await assert.rejects(read(topic.id), code('not_found'))
  worker.hide('')
  assert.equal((await list(worker)).topics.length, 1)
  w.remove(man)
  assert.deepEqual((await list(worker)).topics, [])
})

test('conversations are the same, message for message, with topics and without', async (t) => {
  const { w, worker, amu, a, q, m } = scene(t)
  const pairs = [[a, q], [q, m], [m, a], [q, a]] as const
  for (let i = 0; i < 40; i++) {
    const [sender, to] = pairs[i % 4] ?? assert.fail()
    // Several of the same minute, some of them answered.
    const id = w.letter({ from: sender, to, at: Math.floor(i / 3), title: `${i % 2 ? 312 : 313} 第 ${i} 封` })
    if (i % 3) w.answer(id, to, sender, Math.floor(i / 3) + (i % 5), `第 ${i} 封的回信在这里。`)
  }
  const all = async () => {
    const { conversations, topics } = await list(worker)
    const lasts = conversations.map(({ last, ...rest }) => ({ ...rest, last: { ...last, card: null } }))
    return { lasts, items: (await messages(worker)).map((message) => ({ ...message, card: null })), topics }
  }
  const before = await all()
  for (const number of [312, 313]) w.card({ number, owner: amu })
  const after = await all()
  assert.deepEqual([before.topics.length, after.topics.length], [0, 2])
  assert.deepEqual([after.lasts, after.items], [before.lasts, before.items])
  assert.equal(after.topics.reduce((sum, { count }) => sum + count, 0), before.items.length)
  for (const { id } of after.topics) {
    const seen = new Set<string | null>()
    for (const { id: message, kind, replyTo } of (await worker.request('conversation.read', { id, before: null, limit: 400 })).messages) {
      if (kind === 'reply') assert.ok(seen.has(replyTo?.id ?? null), 'a letter precedes its answers')
      seen.add(message)
    }
  }
})

test('a topic gets the texts that only the paired computer has', async (t) => {
  const { w, worker, here } = cloud(t, [{ number: 312, title: '云端的卡', at: 0 }])
  const [q, m] = [w.chat(w.bot('阿七')), w.chat(w.bot('阿八'))]
  const [first, second] = [here, q].map((to) => w.letterFromCloud(FAR, from(1), to, 5, '312 进度')) as [string, string]
  w.answerFromCloud('msg_away', FAR, from(2), `orca_session_id:${m.id}`, 6, '312 请看')
  w.outcome(first, 'answered', 7)
  w.outcome(second, 'answered', 8)
  await watch(worker)
  await watch(worker)
  const [topic] = (await list(worker)).topics
  assert.ok(topic)
  assert.deepEqual([topic.host, topic.members.length, topic.card.host, topic.count], [HOST, 4, HOST, 6])
  assert.deepEqual([topic.last.id, topic.last.brief, topic.last.text], [`${second}:answer`, null, 'remote'])
  w.onInbox({
    [from(1)]: [first, second].map((requestId, i) => ({ id: `far-${i}`, body: `第 ${i} 封的回信在这里。`, at: 8, requestId })),
    [from(2)]: [{ id: 'msg_away', body: '云端收到的原文。', at: 5 }]
  })
  const fetched = await worker.request('conversation.fetchBriefs', { id: topic.id, messages: [`${first}:answer`, `${second}:answer`] })
  assert.deepEqual(fetched.messages.map(({ brief }) => brief), ['第 0 封的回信在这里。', '第 1 封的回信在这里。'])
  assert.equal((await worker.request('message.read', { conversation: topic.id, message: 'msg_away' })).body, '云端收到的原文。')
  const after = await list(worker)
  assert.deepEqual([after.topics[0]?.host, after.topics[0]?.last.brief], [null, '第 1 封的回信在这里。'])
  assert.ok(after.conversations.every(({ host }) => host === null))
})

// Four times what a busy computer needs, and still less than ten times the usual.
const SLOW = 2_000

test('six thousand messages and their cards are quick to list', async (t) => {
  const { w, worker } = scene(t)
  const bots = Array.from({ length: 12 }, (_, i) => w.bot(`第${i}号（Bot ${i}）`))
  const chats = bots.map((bot) => Array.from({ length: 30 }, (_, i) => w.chat(bot, i === 0 ? 'Home' : '任务')))
  w.sessions.exec(`UPDATE agent_session_records SET record_json = json_set(record_json, '$.padding', hex(zeroblob(50000)))`)
  w.items.exec('BEGIN')
  for (let i = 0; i < 800; i++) {
    const bot = i % 12
    // Half of them have a chat, and some chats have several.
    w.card({ number: i + 1, owner: bots[bot] ?? assert.fail(), chat: i % 2 ? (chats[bot]?.[(i * 7) % 30] ?? null) : null, at: i * 60, ...(i % 3 ? { closedAt: i * 60 + 3000 } : {}) })
  }
  w.items.exec('COMMIT')
  w.mail.exec('BEGIN')
  for (let i = 0; i < 3000; i++) {
    const [one, two] = [i % 12, (i + 1 + (i % 11)) % 12]
    const [from, to] = [chats[one]?.[i % 30], chats[two]?.[(i * 7) % 30]]
    assert.ok(from && to)
    const card = Math.floor((i * 16) / 60) + 1
    // Most say nothing in the title, so that their texts have to be read.
    const id = w.letter({ from, to, at: i * 16, title: i % 5 ? `第 ${i} 件事` : `看 #${card}`, body: `${'正文 with some words, 卡住了。\n'.repeat(80)}沿用原卡 ${card}` })
    w.answer(id, to, from, i * 16 + 1, `收到 #${card}。${'回信说了一些话。\n'.repeat(120)}`)
  }
  w.mail.exec('COMMIT')

  const time = async <T>(what: string, run: () => Promise<T>): Promise<{ took: number; result: T }> => {
    const began = performance.now()
    const result = await run()
    const took = performance.now() - began
    t.diagnostic(`6000 messages, ${what}: ${took.toFixed(1)} ms`)
    return { took, result }
  }
  const timed = async (what: string, limit: number, run: () => Promise<unknown>): Promise<void> => {
    const { took } = await time(what, run)
    assert.ok(took <= limit, `${what} took ${took} ms`)
  }
  const { took, result: first } = await time('first list', () => list(worker))
  // Other tests run beside this one, so a slow first try is given another by a worker that knows nothing yet.
  if (took > SLOW) await timed('first list, again', SLOW, () => list(w.open()))
  assert.equal(first.conversations.reduce((sum, { count }) => sum + count, 0), 6000)
  await timed('unchanged list', 100, () => list(worker))
  w.event('x')
  await timed('somebody wrote on a card', 100, () => list(worker))
  w.letter({ from: chats[0]?.[1] ?? assert.fail(), to: chats[1]?.[1] ?? assert.fail(), at: 3000 * 16, title: '又一封' })
  await timed('one more letter', SLOW, () => list(worker))
  w.card({ number: 900, owner: bots[0] ?? assert.fail(), at: 3000 * 16 })
  await timed('one more card', SLOW, () => list(worker))
})
