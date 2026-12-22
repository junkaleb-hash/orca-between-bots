import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CardRef, Conversation, Message, MessagePage, Topic } from '../protocol.ts'
import { createBriefs } from './briefs.ts'
import { contrast } from './contrast.ts'
import { reconcile } from './dom.ts'
import { speak } from './language.ts'
import { parseInline, parseMarkdown, siteOf } from './markdown.ts'
import { mayBeNew, NOBODY, ownerOf } from './me.ts'
import { askedBy, chatOf, isTeammatesHost, neededIn, pendingIn, pendingOf, previewOf, questionsOn, titleOf, wayOn, wordsOf } from './names.ts'
import { createPopup, placeFor } from './popup.ts'
import { opening, SAID } from './press.ts'
import { awayOf, codeOf } from './request.ts'
import { asks, groupFor, isGroup, roomsOf, tabOf, type Room } from './rooms.ts'
import { arrivals, layOut, mergeNewest, mergeOlder, numberBeside } from './stream.ts'
import { shorten, trimPath, withoutNumber } from './tokens.ts'
import { listTime, needsStamp, stampTime, untilRelabel } from './time.ts'

// What these say is Chinese; language.test.ts has the others.
speak('zh', 'zh-CN')

const at = (day: number, hour = 12, minute = 0): number => new Date(2026, 2, day, hour, minute).getTime()
const now = at(18, 17, 20)

const message = (id: string, when: number, more: Partial<Message> = {}): Message => ({
  id,
  from: 'a',
  kind: 'question',
  brief: id,
  at: when,
  to: 'b',
  card: null,
  replyTo: null,
  pending: null,
  text: 'here',
  ...more
})
const reply = (id: string, to: string, when: number, more: Partial<Message> = {}): Message =>
  message(id, when, { from: 'b', to: 'a', kind: 'reply', replyTo: { id: to, brief: to }, ...more })
const bots = Object.fromEntries(['a', 'b', 'c', 'd'].map((key) => [key, { name: key.toUpperCase(), host: null, avatarVersion: null }]))
const people = { bots, owner: 'Rowan' }
const roomOf = (id: string, members: string[], last: Message = message('last', now)): Conversation => ({ id, members, last, count: 1, waitingFor: [], asking: [], host: 'harbor' })
const card: CardRef = { id: 'x', number: 31, host: null, title: '3.9 封版，见 item:67' }
const topicOf = (id: string, members: string[], last?: Message): Topic => ({ ...roomOf(id, members, last), card })
const pair = roomOf('pair', ['a', 'b'])
const pageOf = (messages: readonly Message[], hasOlder = false): MessagePage => ({ messages, hasOlder })
const idsOf = (page: MessagePage): string => page.messages.map((one) => one.id).join('')

test('the list says when in as few characters as the day allows', () => {
  assert.equal(listTime(now - 59_000, now), '刚刚')
  assert.equal(listTime(now + 5_000, now), '刚刚')
  assert.equal(listTime(now - 60_000, now), '17:19')
  assert.equal(listTime(at(18, 0, 1), now), '00:01')
  assert.equal(listTime(at(17, 23, 59), now), '昨天')
  assert.equal(listTime(at(16, 23, 59), now), '3月16日')
  assert.equal(listTime(new Date(2025, 11, 14).getTime(), now), '2025年12月14日')
})

test('a time in a conversation names its day', () => {
  assert.equal(stampTime(at(18, 9, 14), now), '今天 09:14')
  assert.equal(stampTime(at(17, 14, 2), now), '昨天 14:02')
  assert.equal(stampTime(at(2, 10, 7), now), '3月2日 10:07')
})

test('a new time is written after half an hour, or on another day', () => {
  assert.equal(needsStamp(at(18, 9, 0), at(18, 9, 30)), false)
  assert.equal(needsStamp(at(18, 9, 0), at(18, 9, 31)), true)
  assert.equal(needsStamp(at(17, 23, 58), at(18, 0, 1)), true)
})

test('labels are written again when the first of them turns wrong', () => {
  assert.equal(untilRelabel([at(18, 9), now - 20_000, now - 50_000], now), 10_000)
  assert.equal(untilRelabel([at(18, 9)], at(18, 23, 59)), 60_000)
})

test('an answer quotes its letter only when something stands between them', () => {
  const quotes = (messages: Message[]): unknown[] => layOut(pageOf(messages), pair, 'a', people, now).map((item) => item.quote)
  const [one, two] = [message('1', at(18, 9)), message('2', at(18, 9, 1))]
  assert.deepEqual(quotes([one, reply('x', '1', at(18, 9, 2))]), [null, null])
  assert.deepEqual(quotes([one, two, reply('x', '1', at(18, 9, 2)), reply('y', '2', at(18, 9, 3))]), [null, null, '1', '2'])
  // A second answer reads on from the first, until a time comes between.
  assert.deepEqual(quotes([one, reply('x', '1', at(18, 9, 2)), reply('y', '1', at(18, 9, 3))]), [null, null, null])
  assert.deepEqual(quotes([one, reply('x', '1', at(18, 9, 2)), reply('y', '1', at(18, 11))]), [null, null, '1'])
  // Its letter is on an older page.
  assert.deepEqual(quotes([reply('x', '1', at(18, 9, 2))]), ['1'])
})

test('"me" is on the right whatever the order of the members; the owner is somebody else', () => {
  const said = [message('1', at(18, 9)), message('2', at(18, 9, 5)), message('3', at(18, 9, 6), { from: 'b' })]
  const shape = (messages: Message[], members: string[], me: string): unknown[] =>
    layOut(pageOf(messages), roomOf('x', members), me, people, now).map((item) => [item.side, item.run, item.named])
  assert.deepEqual(shape(said, ['a', 'b'], 'a'), [['right', false, false], ['right', true, false], ['left', false, false]])
  assert.deepEqual(shape(said, ['a', 'b'], 'b'), [['left', false, false], ['left', true, false], ['right', false, false]])

  const posts = [message('1', at(18, 9)), message('2', at(18, 9, 5), { from: null }), message('3', at(18, 9, 6), { from: null }), message('4', at(18, 9, 7), { from: 'b' })]
  assert.deepEqual(shape(posts, ['a', 'b', 'c'], 'b'), [['left', false, true], ['left', false, true], ['left', true, false], ['right', false, false]])
  // A group chat of two bots is part of what the two say to each other.
  assert.deepEqual(shape(posts, ['a', 'b'], 'b'), [['left', false, false], ['left', false, true], ['left', true, false], ['right', false, false]])
})

test('a conversation says where it begins once there is nothing older', () => {
  const stamps = (hasOlder: boolean): unknown[] =>
    layOut(pageOf([message('1', at(18, 9)), message('2', at(18, 9, 5))], hasOlder), pair, 'a', people, now).map((item) => item.stamp)
  assert.deepEqual(stamps(false), ['从这里开始 · 今天 09:00', null])
  assert.deepEqual(stamps(true), ['今天 09:00', null])
})

test('pages join without gaps or doubles', () => {
  const [a, b, c, d, e] = [...'abcde'].map((id, index) => message(id, at(18, 9, index))) as [Message, Message, Message, Message, Message]
  const known = pageOf([b, c], true)
  assert.equal(idsOf(mergeOlder(known, pageOf([a, b]), 'b')), 'abc')
  assert.equal(mergeOlder(known, pageOf([a]), 'b').hasOlder, false)
  assert.equal(mergeOlder(known, pageOf([a]), 'c'), known)
  const answered = { ...c, pending: 'waiting' } as const
  const next = mergeNewest(pageOf([a, b, c]), pageOf([answered, d], true))
  assert.deepEqual([idsOf(next), next.messages[2], next.hasOlder], ['abcd', answered, false])
  assert.deepEqual(mergeNewest(known, pageOf([d, e], true)), pageOf([d, e], true))
  assert.equal(idsOf(mergeNewest(known, pageOf([a, b, c, d]))), 'abcd')
  assert.equal(idsOf(mergeNewest(pageOf([]), pageOf([a]))), 'a')
  assert.deepEqual(arrivals([a, b], [a, c, b, d, e]).map((one) => one.id), ['d', 'e'])
  assert.deepEqual(arrivals([b], [a, b]), [])
})


test('a conversation is named by who is in it besides "me"; a group counts everybody, the owner too', () => {
  assert.deepEqual(titleOf(roomOf('x', ['a', 'b']), 'a', people), { names: 'B', total: '' })
  assert.deepEqual(titleOf(roomOf('x', ['a', 'b']), 'b', people), { names: 'A', total: '' })
  assert.deepEqual(titleOf(roomOf('x', ['a', 'x']), 'a', people), { names: '已删除的 Bot', total: '' })
  assert.deepEqual(titleOf(roomOf('x', ['a', 'b', 'c']), 'b', people), { names: 'A、C', total: '（4）' })
})

test('the last line says 我 for "me", nothing for the teammate, and names in a group', () => {
  const preview = (last: Message, members = ['a', 'b'], me = 'a'): string => previewOf(roomOf('x', members, last), me, people)
  const [mine, group] = [message('做完了', now), ['a', 'b', 'c']]
  assert.equal(preview(mine), '我：做完了')
  assert.equal(preview(mine, ['a', 'b'], 'b'), '做完了')
  assert.equal(preview(mine, group), '我：做完了')
  assert.equal(preview(mine, group, 'c'), 'A：做完了')
  assert.equal(preview(message('不做', now, { from: null }), group), 'Rowan：不做')
  assert.equal(preview(message('不做', now, { from: null })), 'Rowan：不做')
  const remote = reply('r', '证书怎么续', now, { brief: null, text: 'remote' })
  assert.equal(preview(remote), '回了「证书怎么续」')
  assert.equal(wordsOf(remote, 'harbor', people), '回了，原文在 harbor')
  assert.equal(wordsOf(message('q', now, { brief: null, text: 'lost' }), null, people), '原文已经不在了')
  assert.deepEqual(['乙', 'Dr. 甲', 'Juniper', '小满（数据）'].map(chatOf), ['乙的聊天', 'Dr. 甲 的聊天', 'Juniper 的聊天', '小满（数据）的聊天'])
})

test('an answer is owed by "me", by the teammate, or by somebody who is neither', () => {
  const owed = (from: string, to: string, pending: Message['pending'], members = ['a', 'b']): unknown => {
    const one = message('q', now, { from, to, pending })
    const said = pendingOf(one, 'a', people)
    assert.deepEqual(layOut(pageOf([one]), roomOf('x', members), 'a', people, now)[0]?.pending, said)
    return said && [said].flat().join('')
  }
  assert.equal(owed('b', 'a', null), null)
  assert.deepEqual([owed('b', 'a', 'waiting'), owed('a', 'b', 'waiting')], ['我还没回', '等对方回'])
  assert.deepEqual([owed('b', 'a', 'unanswered'), owed('a', 'b', 'unanswered')], ['我没回', '对方没回'])
  const group = ['a', 'b', 'c']
  assert.deepEqual([owed('b', 'a', 'waiting', group), owed('a', 'c', 'waiting', group)], ['我还没回', '等对方回'])
  assert.deepEqual([owed('b', 'c', 'waiting', group), owed('b', 'c', 'unanswered', group)], ['等 C 回', 'C 没回'])
})

test('every message about a card shows its number, faintly when the one right above has the same', () => {
  const other: CardRef = { ...card, id: 'y', host: 'harbor' }
  assert.equal(numberBeside(message('1', now), undefined, pair), null)
  const numbers = (cards: readonly (CardRef | null)[], room: Room = pair, apart = 1): unknown =>
    layOut(pageOf(cards.map((one, index) => message(String(index), at(18, 9 + index * apart), { card: one }))), room, 'a', people, now).map(({ number }) => number && (number.again ? 'again' : 'first'))
  assert.deepEqual(numbers([card, card, card]), ['first', 'again', 'again'])
  // Another computer's card of the same number is another card, and so is none.
  assert.deepEqual(numbers([card, other, card, card]), ['first', 'first', 'first', 'again'])
  assert.deepEqual(numbers([card, null, card]), ['first', null, 'first'])
  // The hours between them, and the times written there, do not count.
  assert.deepEqual(numbers([card, card], pair, 5), ['first', 'again'])
  assert.deepEqual(numbers([card, card], roomOf('x', ['a', 'b', 'c'])), ['first', 'again'])
  assert.deepEqual(numbers([card, card], topicOf('t', ['a', 'b', 'c'])), [null, null])
})

test('a row says that "I" owe an answer however long ago it was asked, else what its last message waits for', () => {
  const said = (last: Partial<Message>, waitingFor: string[]): unknown => {
    const pending = pendingIn({ ...roomOf('x', ['a', 'b', 'c'], message('q', now, last)), waitingFor }, 'a', people)
    return pending && [pending].flat().join('')
  }
  assert.deepEqual(said({}, ['a']), '我还没回')
  assert.deepEqual(said({ from: 'b', to: 'c', pending: 'waiting' }, ['c', 'a']), '我还没回')
  assert.deepEqual(said({ from: 'b', to: 'c', pending: 'waiting' }, ['c']), '等 C 回')
  assert.deepEqual(said({ from: 'a', to: 'c', pending: 'waiting' }, ['c']), '等对方回')
  assert.deepEqual(said({ from: 'b', to: 'a', pending: 'unanswered' }, []), '我没回')
  assert.equal(said({}, ['c']), null)
})

const late: CardRef = { ...card, id: 'y', number: 205, title: '提醒晚到' }
const waits = (room: Room, asking: string[], last?: Partial<Message>): Room => ({ ...room, asking, ...(last ? { last: message('q', now, last) } : {}) })

test('a row is red while a card in it waits for the owner, and says what that asks', () => {
  const needs = { x: '补发说明吗，见 item:67', y: null, z: null }
  const said = (room: Room): string | null => neededIn(room, needs, people)
  assert.equal(said(pair), null)
  assert.equal(said(waits(pair, ['x'])), '等你定：补发说明吗，见 卡 67')
  assert.equal(said(waits(topicOf('t', ['a', 'b', 'c']), ['x'])), '等你定：补发说明吗，见 卡 67')
  // Of two, the one that asked last, which comes first.
  assert.equal(said(waits(pair, ['y', 'x'], { card: late })), '等你定：提醒晚到')
  // Without words it is the title, where that is at hand.
  assert.equal(said(waits(pair, ['z', 'x'], { card: late })), '等你定')
  assert.equal(neededIn(waits(topicOf('t', ['a', 'b', 'c']), ['x']), { x: null }, people), '等你定：3.9 封版，见 卡 67')
  // That "I" owe an answer as well makes no difference.
  assert.equal(said({ ...waits(pair, ['x']), waitingFor: ['a'] }), '等你定：补发说明吗，见 卡 67')
})

test('a tab has its dot only while one of my rooms in it waits for the owner', () => {
  const list = (teammate: string[], other: string[], group: string[]) => ({
    conversations: [waits(pair, teammate), waits(roomOf('bc', ['b', 'c']), other)],
    topics: [{ ...topicOf('t', ['a', 'b', 'c']), asking: group }]
  })
  const dots = (...all: Parameters<typeof list>): boolean[] => {
    const { teammates, groups } = roomsOf(list(...all), 'a')
    return [teammates.some(asks), groups.some(asks)]
  }
  assert.deepEqual([dots(['x'], [], []), dots([], [], ['x']), dots(['x'], [], ['x'])], [[true, false], [false, true], [true, true]])
  assert.deepEqual([dots([], ['x'], []), dots([], [], [])], [[false, false], [false, false]])
  // What "I" owe is not the owner's to answer.
  assert.equal(asks({ ...pair, waitingFor: ['a'] }), false)
})

test('the number of a card that waits is red wherever it stands, and no longer once that is answered', () => {
  const page = pageOf([card, card, late, null].map((one, index) => message(String(index), at(18, 9, index), { card: one })))
  const red = (asking: string[]): unknown => layOut(page, waits(pair, asking), 'a', people, now).map(({ number }) => number && [number.asks, number.again])
  assert.deepEqual(red(['x']), [[true, false], [true, true], [false, false], null])
  assert.deepEqual(red(['y', 'x']), [[true, false], [true, true], [true, false], null])
  assert.deepEqual(red([]), [[false, false], [false, true], [false, false], null])
})

test('once answered, a row is as it was before', () => {
  const before = { ...roomOf('ab', ['a', 'b'], message('结了', now, { from: 'b', to: 'a', card, pending: 'waiting' })), waitingFor: ['a'] }
  const line = (room: Room, needs: Record<string, string | null>): unknown => [neededIn(room, needs, people), previewOf(room, 'a', people), pendingIn(room, 'a', people), asks(room)]
  const calm = [null, '结了', '我还没回', false]
  assert.deepEqual(line(before, {}), calm)
  assert.deepEqual(line({ ...before, asking: ['x'] }, { x: '补发吗' }), ['等你定：补发吗', '结了', '我还没回', true])
  assert.deepEqual(line({ ...before, asking: [] }, {}), calm)
})

test('a small card has its question at once, and keeps one as long as the list says that it asks', () => {
  assert.deepEqual([askedBy('x', { x: '补发吗' }, people), askedBy('x', { x: null }, people), askedBy('x', {}, people)], ['补发吗', '等你定', null])
  assert.equal(askedBy('constructor', {}, people), null)
  assert.deepEqual(questionsOn('补发吗', []), ['补发吗'])
  assert.deepEqual(questionsOn('补发吗', ['补发吗', '几点发']), ['补发吗', '几点发'])
  assert.deepEqual(questionsOn('等你定', ['补发吗']), ['补发吗'])
  // A computer that the list has not heard from yet may still say so itself.
  assert.deepEqual([questionsOn(null, ['补发吗']), questionsOn(null, [])], [['补发吗'], []])
})

test('whatever can be opened has a button, on any computer; why there is none is said only when it asks', () => {
  const [asked, calm] = [['补发吗'], []]
  const way = (questions: string[], canOpen: boolean, host: string | null): unknown => {
    const { go, why } = wayOn('read', { note: null, questions, canOpen }, host)
    return go ?? `(${why})`
  }
  for (const host of [null, 'harbor']) assert.deepEqual([way(asked, true, host), way(calm, true, host), way(calm, false, host)], ['去回答', '去这个事项', '()'])
  assert.deepEqual([way(asked, false, 'harbor'), way(asked, false, null)], ['(暂时找不到 harbor 上的这只 Bot)', '(这个事项没有能打开的聊天)'])
})

test('a card that was not read says so only when its computer is out of reach, and has no button', () => {
  // As it was read the last time, when it could be opened.
  const known = { note: null, questions: ['补发吗'], canOpen: true }
  assert.deepEqual(wayOn('away', known, 'harbor'), { go: null, why: 'harbor 现在连不上' })
  for (const [reading, host] of [['away', null], ['gone', 'harbor'], ['first', 'harbor']] as const) assert.deepEqual(wayOn(reading, known, host), { go: null, why: '' })
  assert.equal(awayOf(new Error('remote_unreachable: preview'), 'harbor'), 'harbor 现在连不上')
  assert.deepEqual([awayOf(new Error('open_failed'), 'harbor'), awayOf(new Error('remote_unreachable'), null)], [null, null])
})

test('a button opens once however often it is pressed, says what came of it, and can be pressed again', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  const said: string[] = []
  let opened = 0
  let settle: (error?: Error) => void = () => undefined
  const press = opening(
    () => new Promise<void>((resolve, reject) => {
      opened += 1
      settle = (error) => (error ? reject(error) : resolve())
    }),
    (error) => awayOf(error, 'harbor'),
    (words, busy) => said.push(`${words ?? 'label'}${busy ? '' : '!'}`)
  )
  const pressed = async (error?: Error): Promise<string[]> => {
    said.length = 0
    const done = press()
    void press()
    settle(error)
    await done
    void press()
    return [...said]
  }
  assert.deepEqual(await pressed(), ['正在打开…', '已打开'])
  context.mock.timers.tick(SAID)
  assert.deepEqual([said.at(-1), opened], ['label!', 1])
  assert.deepEqual(await pressed(new Error('remote_unreachable: preview')), ['正在打开…', 'harbor 现在连不上'])
  context.mock.timers.tick(SAID)
  assert.deepEqual([said.at(-1), opened], ['label!', 2])
  // This one is worth another try at once.
  said.length = 0
  const failing = press()
  settle(new Error('open_failed: preview'))
  await failing
  assert.deepEqual([said, opened], [['正在打开…', '没能打开，再试一次!'], 3])
  void press()
  assert.equal(opened, 4)
})

test('a number does not repeat the computer that the only teammate lives on', () => {
  const far = { bots: { ...bots, b: { name: 'B', host: 'harbor', avatarVersion: null } }, owner: 'Rowan' }
  const same = (host: string | null, members = ['a', 'b'], me = 'a'): boolean => isTeammatesHost(host, roomOf('x', members), me, far)
  assert.deepEqual([same('harbor'), same('attic'), same(null)], [true, false, false])
  // Seen from there, the teammate is on this computer.
  assert.equal(same('harbor', ['a', 'b'], 'b'), false)
  assert.equal(same('harbor', ['a', 'b', 'c']), false)
  assert.equal(isTeammatesHost(null, pair, 'a', people), false)
})

test('in a group a message says whom it is for, also when that is "me"; between two it does not', () => {
  const page = pageOf([message('1', now, { from: 'b', to: 'a' }), message('2', now, { to: 'c' }), message('3', now, { from: 'c', to: null, kind: 'post' })])
  const to = (room: Room): unknown => layOut(page, room, 'a', people, now).map((item) => item.to)
  assert.deepEqual(to(topicOf('t', ['a', 'b', 'c'])), ['a', 'c', null])
  assert.deepEqual(to(pair), [null, null, null])
})

test('pairs are teammates; topics and group chats are groups, newest first, and only mine', () => {
  const last = (minute: number): Message => message(`m${minute}`, at(18, 9, minute))
  const list = {
    conversations: [roomOf('ab', ['a', 'b'], last(5)), roomOf('bc', ['b', 'c'], last(4)), roomOf('abc', ['a', 'b', 'c'], last(3)), roomOf('ad', ['a', 'd'], last(1))],
    topics: [topicOf('t1', ['a', 'c', 'd'], last(6)), topicOf('t2', ['b', 'c', 'd'], last(5)), topicOf('t3', ['a', 'b', 'd'], last(2))]
  }
  const rooms = roomsOf(list, 'a')
  const ids = (some: readonly Room[]): string[] => some.map((room) => room.id)
  assert.deepEqual([ids(rooms.teammates), ids(rooms.groups)], [['ab', 'ad'], ['t1', 'abc', 't3']])
  assert.ok(rooms.groups.every(isGroup))
  const none = roomsOf({ conversations: [], topics: [] }, 'a')
  assert.deepEqual([tabOf(rooms, undefined), tabOf(rooms, 'groups'), tabOf(none, 'groups')], ['teammates', 'groups', 'groups'])
  // The tab that was left on has become empty.
  assert.equal(tabOf({ ...rooms, groups: [] }, 'groups'), 'teammates')
  assert.equal(tabOf({ ...rooms, teammates: [] }, undefined), 'groups')
})

test('a card leads to its group if "I" am in it, and not from inside that group', () => {
  const topic = topicOf('t', ['a', 'b', 'c'])
  const rooms = roomsOf({ conversations: [pair], topics: [topic, topicOf('far', ['b', 'c', 'd'])] }, 'a')
  assert.equal(groupFor(rooms, card, pair), topic)
  assert.equal(groupFor(rooms, card, topic), null)
  assert.equal(groupFor(rooms, { ...card, id: 'y' }, pair), null)
  assert.equal(groupFor(roomsOf({ conversations: [pair], topics: [topic] }, 'd'), card, pair), null)
  assert.deepEqual(titleOf(topic, 'a', people), { names: '3.9 封版，见 卡 67', total: '' })
})

test('there is one small card at a time, and the focus goes back to its number', () => {
  const log: string[] = []
  const holder = (name: string) => ({
    card: () => ({ id: name, number: 1, host: null, title: name }),
    show: () => {
      log.push(`show ${name}`)
      return () => void log.push(`hide ${name}`)
    },
    focus: () => void log.push(`focus ${name}`)
  })
  const [a, b] = [holder('a'), holder('b')]
  const popup = createPopup()
  const said = (act: () => unknown): string => {
    log.length = 0
    act()
    return log.join(', ')
  }
  assert.equal(popup.close(true), false)
  assert.equal(said(() => popup.press(a)), 'show a')
  assert.equal(said(() => popup.press(b)), 'hide a, show b')
  assert.equal(said(() => popup.press(b)), 'hide b, focus b')
  assert.equal(said(() => popup.press(b)), 'show b')
  assert.equal(said(() => assert.equal(popup.close(true), true)), 'hide b, focus b')
  popup.press(a)
  assert.equal(said(() => popup.close(false)), 'hide a')
  assert.equal(said(() => popup.close(false)), '')
})

test('a number shows the card its message has when it is pressed, not the one it came with', () => {
  const shown: string[] = []
  const about = (id: string, title: string): CardRef => ({ id, number: 31, host: null, title })
  let card: CardRef | null = null
  const number = {
    card: () => card,
    show: ({ title }: CardRef) => {
      shown.push(title)
      return () => void shown.push('gone')
    },
    focus: () => undefined
  }
  const popup = createPopup()
  popup.press(number)
  assert.deepEqual([shown, popup.close(false)], [[], false])
  card = about('x', '封版')
  popup.press(number)
  assert.deepEqual(shown.splice(0), ['封版'])
  // The same card under a new title stays; the next press says it.
  card = about('x', '3.9 封版')
  popup.check()
  assert.deepEqual(shown, [])
  popup.press(number)
  popup.press(number)
  assert.deepEqual(shown.splice(0), ['gone', '3.9 封版'])
  card = about('y', '搬库')
  popup.check()
  assert.deepEqual(shown.splice(0), ['gone'])
  popup.press(number)
  card = null
  popup.check()
  popup.check()
  assert.deepEqual(shown, ['搬库', 'gone'])
})

test('a small card goes under its message, else above it, else under the number of a very tall one', () => {
  const view = { top: 50, bottom: 850 }
  const side = (top: number, bottom: number, within = view): string => placeFor(within, { top, bottom }, { top, bottom: top + 28 }, 6).side
  assert.equal(side(100, 140), 'below')
  assert.equal(side(700, 740), 'above')
  assert.equal(side(60, 4000), 'over')
  // Nowhere is there enough: where there is most.
  const low = { top: 50, bottom: 300 }
  assert.equal(side(200, 240, low), 'above')
  assert.equal(side(100, 140, low), 'below')
})

test('what the worker refused with is the first word of the message', () => {
  assert.deepEqual([new Error('not_found: preview'), new Error('remote_unreachable'), 'odd', undefined].map(codeOf), ['not_found', 'remote_unreachable', '', ''])
})

const world = {
  bots,
  homes: { 'folder:a': 'a', 'folder:b': 'b', 'folder:secret': null },
  conversations: [{ id: 'cb', members: ['b', 'c'], last: message('1', now, { from: 'c' }), count: 1, waitingFor: [], asking: [], host: null }]
}

test('the selected workspace says who "me" is; one that is no bot\'s changes nothing', () => {
  const a = ownerOf(world, 'folder:a', NOBODY, 'b')
  assert.deepEqual(a, { home: 'folder:a', bot: 'a' })
  assert.deepEqual(ownerOf(world, 'folder:b', a, null), { home: 'folder:b', bot: 'b' })
  for (const other of ['garden::/leaf', 'folder:new', 'constructor', null]) assert.deepEqual(ownerOf(world, other, a, 'b'), a)
  const hidden = ownerOf(world, 'folder:secret', a, 'a')
  assert.deepEqual(hidden, { home: 'folder:secret', bot: null })
  assert.deepEqual(ownerOf(world, 'garden::/leaf', hidden, 'a'), hidden)
})

test('with no bot selected yet it is the one of last time, else the last to write that can be selected', () => {
  const guess = (remembered: string | null, known = world): unknown => ownerOf(known, 'garden::/leaf', NOBODY, remembered).bot
  assert.equal(guess('a'), 'a')
  assert.equal(guess(null), 'b')
  assert.equal(guess('deleted'), 'b')
  assert.equal(guess(null, { ...world, conversations: [] }), null)
  // Without any homes at all there are still letters to show.
  assert.equal(ownerOf({ ...world, homes: {} }, null, NOBODY, null).bot, 'c')
  // The guess does not wander off when others write.
  assert.equal(ownerOf(world, null, { home: null, bot: 'a' }, 'b').bot, 'a')
})

test('a list that comes later says again who "me" is', () => {
  const a = ownerOf(world, 'folder:a', NOBODY, null)
  assert.equal(ownerOf({ ...world, homes: { ...world.homes, 'folder:a': null } }, 'folder:a', a, 'a').bot, null)
  assert.ok(mayBeNew(world, 'folder:c'))
  assert.ok(![null, 'folder:a', 'folder:secret', 'garden::/leaf'].some((home) => mayBeNew(world, home)))
  assert.equal(ownerOf({ ...world, homes: { ...world.homes, 'folder:c': 'c' } }, 'folder:c', a, null).bot, 'c')
})

test('of several quick selections the last one counts, whenever the list comes', () => {
  const quick = ['folder:b', 'folder:secret', 'garden::/leaf', 'folder:a']
  let owner = NOBODY
  for (const home of quick) owner = ownerOf(world, home, owner, null)
  assert.equal(owner.bot, 'a')
  assert.deepEqual(ownerOf(world, quick.at(-1) ?? null, NOBODY, 'b'), owner)
})

const away = (id: string): Message => reply(id, 'q', now, { brief: null, text: 'remote' })
const lastOf = (id: string, last: Message): Conversation => roomOf(id, ['a', 'b'], last)
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

test('a fetched line fills its message wherever that is shown, and only while there is none', async () => {
  let found = 0
  const briefs = createBriefs(
    async (_, ids) => ({ messages: ids.map((id) => ({ ...away(id), brief: '好' })) }),
    () => (found += 1)
  )
  await briefs.fetch('one', ['r'])
  assert.equal(found, 1)
  assert.equal(briefs.fill(away('r')).brief, '好')
  assert.equal(briefs.fill(away('s')).brief, null)
  const here = reply('r', 'q', now, { brief: '好的' })
  assert.equal(briefs.fill(here), here)
  assert.deepEqual(briefs.missing([away('r'), away('s'), here], false), ['s'])
})

test('the list asks for two conversations at a time, and for each last line once', async () => {
  const asked: string[] = []
  const answers: (() => void)[] = []
  const briefs = createBriefs(
    (id, ids) =>
      new Promise((resolve, reject) => {
        asked.push(`${id}/${ids.join()}`)
        answers.push(() => (id === '2' ? reject(new Error('remote_unreachable')) : resolve({ messages: ids.map((one) => ({ ...away(one), brief: '好' })) })))
      }),
    () => undefined
  )
  const list = [lastOf('1', away('r1')), lastOf('here', message('m', now)), lastOf('2', away('r2')), lastOf('topic', away('r1')), lastOf('3', away('r3'))]
  const { signal } = new AbortController()
  briefs.fetchLast(list, signal)
  briefs.fetchLast(list, signal)
  assert.deepEqual(asked, ['1/r1', '2/r2'])
  answers.forEach((answer) => answer())
  await settled()
  assert.deepEqual(asked, ['1/r1', '2/r2', '3/r3'])
  answers.at(-1)?.()
  await settled()
  briefs.fetchLast(list, signal)
  assert.equal(asked.length, 3)
  // The one that failed is still there for a reader who asks.
  assert.deepEqual(briefs.missing([away('r2')], true), ['r2'])
  briefs.fetchLast([lastOf('2', away('newer'))], signal)
  assert.equal(asked.at(-1), '2/newer')
})

test('what was cut off when the panel went out of view is asked for again', async () => {
  let asked = 0
  const briefs = createBriefs(
    (_, __, signal) =>
      new Promise((_resolve, reject) => {
        asked += 1
        signal?.addEventListener('abort', () => reject(new Error('cancelled')))
      }),
    () => undefined
  )
  const list = ['1', '2', '3'].map((id) => lastOf(id, away(id)))
  const hidden = new AbortController()
  briefs.fetchLast(list, hidden.signal)
  hidden.abort()
  await settled()
  assert.equal(asked, 2)
  briefs.fetchLast(list, new AbortController().signal)
  assert.equal(asked, 4)
})

test('reconcile moves only what is out of place', () => {
  class Item {
    parent: List | null = null
    readonly name: string
    constructor(name: string) {
      this.name = name
    }
    get nextSibling(): Item | null {
      const all = this.parent?.items ?? []
      return all[all.indexOf(this) + 1] ?? null
    }
  }
  class List {
    items: Item[] = []
    touched: string[] = []
    get firstChild(): Item | null {
      return this.items[0] ?? null
    }
    insertBefore(item: Item, before: Item | null): void {
      this.items = this.items.filter((one) => one !== item)
      this.items.splice(before ? this.items.indexOf(before) : this.items.length, 0, item)
      item.parent = this
      this.touched.push(item.name)
    }
    removeChild(item: Item): void {
      this.items = this.items.filter((one) => one !== item)
      this.touched.push(`-${item.name}`)
    }
  }
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => new Item(name)) as [Item, Item, Item, Item]
  const list = new List()
  reconcile(list, [a, b, c])
  list.touched = []
  reconcile(list, [d, c, a])
  assert.deepEqual(list.items.map((one) => one.name), ['d', 'c', 'a'])
  assert.deepEqual(list.touched, ['-b', 'd', 'c'])
  list.touched = []
  reconcile(list, [d, c, a])
  assert.deepEqual(list.touched, [])
})

test('markdown blocks', () => {
  const source = '# 标题\n第一行\n第二行\n\n- 一\n  续行\n  - 里层\n- [x] 二\n\n3. 三\n4. 四\n\n> 引用\n\n```ts\nconst a = "<b>"\n\n- x\n```\n| a | b |\n|---|:-:|\n| 1 | x \\| y |\n\n---'
  const blocks = parseMarkdown(source)
  assert.deepEqual(blocks.map((block) => block.type), ['heading', 'paragraph', 'list', 'list', 'quote', 'code', 'table', 'rule'])
  assert.deepEqual(blocks[1], { type: 'paragraph', text: '第一行\n第二行' })
  assert.deepEqual(blocks[2], {
    type: 'list',
    start: null,
    items: [
      {
        done: null,
        blocks: [
          { type: 'paragraph', text: '一\n续行' },
          { type: 'list', start: null, items: [{ done: null, blocks: [{ type: 'paragraph', text: '里层' }] }] }
        ]
      },
      { done: true, blocks: [{ type: 'paragraph', text: '二' }] }
    ]
  })
  assert.equal(blocks[3]?.type === 'list' && blocks[3].start, 3)
  assert.deepEqual(blocks[5], { type: 'code', text: 'const a = "<b>"\n\n- x' })
  assert.deepEqual(blocks[6], { type: 'table', head: ['a', 'b'], rows: [['1', 'x | y']] })
})

test('markdown inline: emphasis next to Chinese punctuation, code first, only safe links', () => {
  const text = (value: string): { type: 'text'; text: string } => ({ type: 'text', text: value })
  assert.deepEqual(parseInline('**结论：**可以，`a**b**`'), [
    { type: 'strong', children: [text('结论：')] },
    text('可以，'),
    { type: 'code', text: 'a**b**' }
  ])
  assert.deepEqual(parseInline('看 https://example.com/a?b=1。再说'), [
    text('看 '),
    { type: 'link', href: 'https://example.com/a?b=1', children: [text('https://example.com/a?b=1')] },
    text('。再说')
  ])
  assert.deepEqual(parseInline('[点](javascript:alert(1)) [文件](/tmp/x.md)'), [text('点) 文件')])
  assert.deepEqual(parseInline('snake_case_name 2 * 3 * 4 <img src=x>'), [text('snake_case_name 2 * 3 * 4 <img src=x>')])
})

test('markdown never loops or loses text on odd input', () => {
  const odd = ['```\nopen', '- ', '1.', '|', '> > > a', '  - a\n- b', '**', '`', '\\', '-\n\n-', '- a\n\n\n\nb', '| a |\n| - |', '>'.repeat(40)]
  for (const source of odd) assert.ok(Array.isArray(parseMarkdown(source)), source)
  const began = performance.now()
  parseInline('**a `b '.repeat(2500))
  parseMarkdown('- a\n'.repeat(20_000))
  assert.ok(performance.now() - began < 2000)
})

test('machine ids become chat labels and keep what was written; look-alikes stay text', () => {
  const id = '67161b20-3c4d-4e8f-9a01-b2c3d4e5f607'
  const kinds = (text: string): string[] => parseInline(text).map((part) => part.type)
  for (const written of [id, `chat:${id}`, `orca_session_id:${id}`]) {
    assert.deepEqual(parseInline(`见 ${written}。`), [{ type: 'text', text: '见 ' }, { type: 'chat', id, text: written }, { type: 'text', text: '。' }])
    assert.deepEqual(parseInline(`\`${written}\``), [{ type: 'chat', id, text: written }])
  }
  assert.deepEqual(kinds(`在（${id}）`), ['text', 'chat', 'text'])
  for (const other of [`tmp/${id}/a`, `${id}.json`, `run:${id}`, `x-${id}`, `${id}-1`]) assert.deepEqual(kinds(other), ['text'], other)
  assert.deepEqual(kinds(`https://example.com/${id}`), ['link'])
  assert.deepEqual(kinds(`\`open chat:${id}\``), ['code'])
  assert.deepEqual(parseMarkdown(`\`\`\`\nchat:${id}\n\`\`\``), [{ type: 'code', text: `chat:${id}` }])
})

test('only a link whose text is its own address is shortened', () => {
  const href = 'https://example.com/a/b?c=1'
  assert.equal(siteOf(href, href), 'example.com')
  assert.equal(siteOf(href, '设计稿'), null)
  assert.equal(siteOf(href, 'https://example.org/'), null)
})

test('contrast follows WCAG', () => {
  assert.equal(contrast([0, 0, 0], [255, 255, 255]), 21)
  assert.equal(contrast([118, 118, 118], [255, 255, 255]).toFixed(2), '4.54')
})

/** What a reader sees: labels in 〔〕, everything else as it stands. */
function seen(source: string): string {
  return parseInline(source)
    .map((part) => {
      if (part.type === 'chat' || part.type === 'bot') return `〔${part.type}〕`
      if (part.type === 'item' || part.type === 'name' || part.type === 'path') return `〔${part.lead}${part.text.slice(part.start, part.end)}〕`
      return part.type === 'text' || part.type === 'code' ? part.text : `<${part.type}>`
    })
    .join('')
}

/** What copying gives: the hidden parts are still in the text. */
const copied = (source: string): string => parseInline(source).map((part) => ('text' in part ? part.text : '')).join('')

test('cards and bots are shown by number and name', () => {
  const id = '67161b20-3c4d-4e8f-9a01-b2c3d4e5f607'
  assert.equal(seen('见 item:849，还有item 850。'), '见 〔卡 849〕，还有〔卡 850〕。')
  assert.equal(seen('`item:849`'), '〔卡 849〕')
  for (const other of ['items 849', 'item849', 'item: 849', 'item abc', 'lineitem:8', 'item 849px', 'item 8.5', '--item 849', '`gh item:849 x`']) {
    assert.equal(seen(other), other.replaceAll('`', ''), other)
  }
  assert.equal(seen(`交给 bot:${id}。`), '交给 〔bot〕。')
  assert.equal(seen('问 bot:海獭，或 bot:relay@harbor'), '问 〔海獭〕，或 〔relay@harbor〕')
  for (const other of ['robot:海獭', 'bot: 海獭', 'bot:']) assert.equal(seen(other), other)
  assert.equal(copied(`item:849 bot:海獭 bot:${id}`), `item:849 bot:海獭 bot:${id}`)
})

test('long absolute paths shrink to their last name', () => {
  const cases: readonly (readonly [string, string])[] = [
    ['/home/garden/projects/site/index.ts', '〔index.ts〕'],
    ['在 /home/garden/projects/site/index.ts:12，看', '在 〔index.ts:12〕，看'],
    ['~/projects/spring/exports/hero.png。', '〔hero.png〕。'],
    ['（/home/garden/projects/site/）', '（〔site〕）'],
    ['(/home/garden/projects/site/a.md).', '(〔a.md〕).'],
    ['在/home/garden/项目/春季换盆活动/说明.md里写了', '在〔说明.md〕里写了'],
    ['/home/garden/projects/My\\ Notes/第\\ 二\\ 版.md、', '〔第 二 版.md〕、'],
    ['file:///home/garden/My%20Notes/a%20b.md', '〔a b.md〕'],
    ['`/home/garden/projects/site/a.md`', '〔a.md〕'],
    ['**/home/garden/projects/site/a.md**', '<strong>'],
    ['/home/garden/app/(shop)/[slug]/page.tsx', '〔page.tsx〕'],
    ['[/home/garden/projects/site/a.md](/home/garden/projects/site/a.md)', '〔a.md〕']
  ]
  for (const [source, shown] of cases) assert.equal(seen(source.replaceAll('\\\\', '\\')), shown, source)
  const kept = [
    '/home/garden/a.md',
    '/averyveryverylongsinglelevelname',
    'src/panel/components/list/index.ts',
    'example.com/campaigns/2026/spring/boards',
    '可以读/写/执行/删除/移动/复制/改名/归档/恢复/分享',
    '`cat /home/garden/projects/site/a.md`',
    'src/**/panel/components/list/index.ts'
  ]
  for (const source of kept) assert.equal(seen(source), source.replaceAll('`', ''), source)
  assert.equal(seen('https://example.com/home/garden/projects/site/a.md'), '<link>')
  const link = parseInline('[/home/garden/projects/site/a.md](https://example.com/a)')[0]
  assert.deepEqual(link?.type === 'link' && link.children, [{ type: 'text', text: '/home/garden/projects/site/a.md' }])
  const text = '看 /home/garden/projects/My\\ Notes/a.md:12:5，再看 ~/projects/spring/exports/hero.png。'
  assert.equal(copied(text), text)
})

test('prose right after a file name is not part of the path', () => {
  assert.equal(trimPath('/a/b/c.md里写了'), '/a/b/c.md')
  assert.equal(trimPath('/a/b/c.md(见下)'), '/a/b/c.md')
  assert.equal(trimPath('/a/b/报告.v2终稿.pdf'), '/a/b/报告.v2终稿.pdf')
  assert.equal(trimPath('/a/b/c...'), '/a/b/c')
})

test('a line does not say 卡 twice, and names a chat without its id', () => {
  const id = '67161b20-3c4d-4e8f-9a01-b2c3d4e5f607'
  const cases: readonly (readonly [string, string])[] = [
    ['原卡 item:67 已经结了', '原卡 67 已经结了'],
    ['原卡item:67', '原卡 67'],
    ['卡：item 67，另见 item:68', '卡：67，另见 卡 68'],
    ['原卡（item:67）', '原卡（67）'],
    [`青禾 聊 chat:${id}`, '青禾的聊天'],
    [`见 Juniper 聊 chat:${id}，已经定了`, '见 Juniper 的聊天，已经定了'],
    [`小满（数据） 聊 orca_session_id:${id} 里有初稿`, '小满（数据）的聊天里有初稿'],
    [`专聊 chat:${id} 里有初稿`, '专聊里有初稿'],
    [`青禾 专聊（chat:${id}）`, '青禾 专聊'],
    // Cut off by the worker in the middle of the id.
    ['改在 青禾 聊 chat:67161b20-3c4d-4e…', '改在 青禾的聊天…'],
    ['专聊 chat:67…', '专聊…'],
    // Without a name before it, the id is all there is.
    [`聊 chat:${id}`, '聊 67161b20'],
    [`刚聊 chat:${id}`, '刚聊 67161b20']
  ]
  for (const [line, shown] of cases) assert.equal(shorten(line, () => null), shown, line)
  assert.equal(seen(`原卡 item:67，专聊 chat:${id}`), '原卡 〔卡 67〕，专聊 〔chat〕')
})

test('a line shows ids by eight characters and paths by their last name, and is otherwise untouched', () => {
  const id = '67161b20-3c4d-4e8f-9a01-b2c3d4e5f607'
  const short = (line: string): string => shorten(line, (bot) => (bot === id ? '海獭' : null))
  const cases: readonly (readonly [string, string])[] = [
    [`会话 ${id} 已经结了`, '会话 67161b20 已经结了'],
    [`见 chat:${id}，run:${id}。`, '见 67161b20，run:67161b20。'],
    [`交给 bot:${id}`, '交给 海獭'],
    [`交给 bot:${id.replace('6', '7')}`, '交给 77161b20'],
    ['改了 /home/garden/projects/site/index.ts:12，看一下', '改了 index.ts:12，看一下'],
    ['改了 /home/garden/projects/site/index.ts 和 ~/projects/spring/exports/hero.png。', '改了 index.ts 和 hero.png。'],
    // Cut off by the worker in the middle of an id.
    ['会话 67161b20-3c4d-4e8f-9a…', '会话 67161b20…']
  ]
  for (const [line, shown] of cases) assert.equal(short(line), shown)
  const kept = [`https://example.com/${id}?at=/home/garden/projects/site/a.md`, `${id}.json 在 tmp/${id}/a`, '3.9 周五晚 8 点封版，可以读/写/执行', '2026-12-22 的 20261222-1234 号', '**原样** `留着`']
  for (const line of kept) assert.equal(short(line), line)
})

test('the number of the card is taken off the front of a line, however it is written', () => {
  const written = ['#4 Foo', '#4: Foo', '#4：Foo', '#4、Foo', '#4 - Foo', '#4 — Foo', '#4-Foo', '#4. Foo', '#4 · Foo', '【#4】Foo', '【#4】 Foo', '[#4] Foo', '[#4]: Foo', '(#4) Foo', '（#4）Foo', '＃4 Foo', ' #4  Foo']
  for (const line of written) assert.equal(withoutNumber(line, 4), 'Foo', line)
  assert.equal(withoutNumber('#4 Five snacks for the back page', 4), 'Five snacks for the back page')
  assert.equal(withoutNumber('#4 跟进一下换盆', 4), '跟进一下换盆')
  assert.equal(withoutNumber('#4 もう一度見てください', 4), 'もう一度見てください')
  // Only the first of them.
  assert.equal(withoutNumber('#4 Foo, as in #4', 4), 'Foo, as in #4')
})

test('any other number stays, and so does this one where a line needs it', () => {
  const kept = [
    // Another number, or one that only begins like it.
    '#45 Foo', '#5 Foo', '[#45] Foo', '#4.5 Foo', '4 Foo', '#04 Foo',
    // Not in front.
    'Foo #4', 'See #4: Foo',
    // Nothing would be left.
    '#4', '#4 ', '【#4】', '#4:', '#4…',
    // One of several, or part of a word or a sentence.
    '#4、#5 Foo', '#4 #5 Foo', '#4 and #5 are done', '#4 / #5 Foo', '#4-5 Foo', '#4的图好了', '#4 的图好了', '#4 is done', '#4 は終わりました'
  ]
  for (const line of kept) assert.equal(withoutNumber(line, 4), line, line)
  // No number is beside it.
  assert.equal(withoutNumber('#4 Foo', null), '#4 Foo')
})
