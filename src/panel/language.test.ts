import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { Conversation, Message } from '../protocol.ts'
import { choose, language, say, speak } from './language.ts'
import { chatOf, lineOf, neededIn, pendingOf, previewOf, titleOf, wayOn } from './names.ts'
import { listTime, stampTime, weekStart } from './time.ts'
import { shorten } from './tokens.ts'
import { inAll, LANGUAGES, WORDS, type Language } from './words.ts'

afterEach(() => void speak('en', 'en-US'))

const at = (day: number, hour = 12, minute = 0): number => new Date(2026, 2, day, hour, minute).getTime()
const now = at(18, 17, 20)
/** What this says in each language, in the order of `LANGUAGES`. */
const inEach = (read: () => unknown, locale?: string): unknown[] =>
  LANGUAGES.map((one) => {
    speak(one, locale ?? one)
    return read()
  })

test('the setting decides on the language, and "automatic" goes by that of Orca', () => {
  const automatic: Record<string, Language> = { 'ja': 'ja', 'ja-JP': 'ja', 'JA-jp': 'ja', 'zh': 'zh', 'zh-CN': 'zh', 'zh-Hant-TW': 'zh', 'en-GB': 'en', 'fr-FR': 'en', 'jam': 'en', '': 'en' }
  for (const [locale, expected] of Object.entries(automatic)) assert.equal(choose('automatic', locale), expected, locale)
  for (const one of LANGUAGES) assert.equal(choose(one, 'fr'), one)
  // A setting that was never read, or that a newer version wrote.
  for (const odd of [undefined, null, 'fr', 3]) assert.equal(choose(odd, 'ja-JP'), 'ja')
})

test('speaking tells whether there is anything to write again', () => {
  assert.deepEqual([speak('ja', 'en-US'), speak('ja', 'en-US'), language()], [true, false, 'ja'])
  assert.deepEqual([speak('en', 'en-US'), speak('en', 'en-GB'), speak('en', 'en-GB')], [true, true, false])
})

test('every line is there in every language, with the same slots', () => {
  const slots = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map(([, slot = '']) => slot).sort()
  for (const [key, line] of Object.entries(WORDS)) {
    assert.deepEqual(Object.keys(line).sort(), [...LANGUAGES].sort(), key)
    const forms = Object.entries<string | Readonly<Record<string, string>>>(line).flatMap(([one, text]) => (typeof text === 'string' ? [text] : Object.values(text)).map((form) => [one, form] as const))
    for (const [one, form] of forms) {
      assert.ok(form !== '', `${key} in ${one}`)
      assert.deepEqual(slots(form), slots(forms[0]?.[1] ?? ''), `${key} in ${one}`)
      // Kana is in every Japanese line but the shortest; none, and no Han either, in an English one.
      if (one === 'en') assert.doesNotMatch(form, /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}：，。、（）「」]/u, key)
      if (one === 'zh') assert.doesNotMatch(form, /[\p{Script=Hiragana}\p{Script=Katakana}]|好友/u, key)
    }
  }
})

test('the types refuse a line that lacks a language or a slot, or has one too many', () => {
  inAll({ fine: { en: 'On {host}', ja: '{host} 上', zh: '在 {host} 上' } })
  // @ts-expect-error a language is missing
  inAll({ line: { en: 'Back', ja: '戻る' } })
  // @ts-expect-error a slot is missing
  inAll({ line: { en: 'On {host}', ja: '{host} 上', zh: '在上' } })
  // @ts-expect-error a slot too many
  inAll({ line: { en: 'Back', ja: '{host} 戻る', zh: '返回' } })
  // @ts-expect-error a slot by another name
  inAll({ line: { en: 'On {host}', ja: '{host} 上', zh: '在 {name} 上' } })
  // @ts-expect-error English tells one from many
  inAll({ line: { en: { other: '{count} bots' }, ja: { other: '{count} 体' }, zh: { other: '{count} 个' } } })
  // @ts-expect-error nothing said about the host
  say('onHost')
  // @ts-expect-error nothing to say it about
  say('back', { host: 'harbor' })
})

test('one is not many, in the languages that tell', () => {
  const counts = [0, 1, 2, 21, 1204]
  assert.deepEqual(
    inEach(() => counts.map((count) => say('lastWeek', { count }))),
    [
      ['0 messages in the last 7 days', '1 message in the last 7 days', '2 messages in the last 7 days', '21 messages in the last 7 days', '1204 messages in the last 7 days'],
      ['直近7日間 0件', '直近7日間 1件', '直近7日間 2件', '直近7日間 21件', '直近7日間 1204件'],
      ['近 7 天 0 次', '近 7 天 1 次', '近 7 天 2 次', '近 7 天 21 次', '近 7 天 1204 次']
    ]
  )
})

test('what fills a slot is never read as a slot itself', () => {
  speak('en', 'en')
  assert.equal(say('says', { who: '{words}', words: '$& {who}' }), '{words}: $& {who}')
})

/** `Intl` puts a narrow space before AM and PM. */
const plainSpaces = (text: string): string => text.replace(/[\u202f\u00a0]/g, ' ')

test('times and days are written the way each language does', () => {
  const list = (): string[] => [now - 5_000, at(18, 9, 5), at(18, 0, 1), at(17, 23, 59), at(16), new Date(2025, 11, 14).getTime()].map((when) => plainSpaces(listTime(when, now)))
  assert.deepEqual(inEach(list), [
    ['Just now', '9:05 AM', '12:01 AM', 'Yesterday', 'Mar 16', 'Dec 14, 2025'],
    ['たった今', '09:05', '00:01', '昨日', '3月16日', '2025年12月14日'],
    ['刚刚', '09:05', '00:01', '昨天', '3月16日', '2025年12月14日']
  ])
  const stamps = (): string[] => [at(18, 14, 2), at(17, 14, 2), at(2, 9, 7)].map((when) => plainSpaces(stampTime(when, now)))
  assert.deepEqual(inEach(stamps), [
    ['Today 2:02 PM', 'Yesterday 2:02 PM', 'Mar 2 9:07 AM'],
    ['今日 14:02', '昨日 14:02', '3月2日 09:07'],
    ['今天 14:02', '昨天 14:02', '3月2日 09:07']
  ])
})

test('English goes by the region that Orca is set to, and Chinese is that of simplified characters', () => {
  speak('en', 'en-GB')
  assert.deepEqual([listTime(at(18, 9, 5), now), listTime(at(18, 14, 2), now), listTime(at(16), now)], ['09:05', '14:02', '16 Mar'])
  speak('zh', 'zh-TW')
  assert.equal(listTime(at(18, 14, 2), now), '14:02')
})

test('the last seven days begin with the first minute of a day, today being one of them', () => {
  assert.equal(weekStart(now), at(12, 0))
  assert.equal(weekStart(at(18, 23, 59)), at(12, 0))
  assert.equal(weekStart(at(19, 0, 0)), at(13, 0))
  assert.equal(weekStart(new Date(2026, 0, 3, 8).getTime()), new Date(2025, 11, 28).getTime())
})

const bots = Object.fromEntries(['a', 'b', 'c'].map((key) => [key, { name: key.toUpperCase(), host: null, avatarVersion: null }]))
const people = { bots, owner: 'Rowan' }
const message = (more: Partial<Message> = {}): Message => ({ id: 'm', from: 'b', to: 'a', kind: 'question', brief: 'Ship it?', at: now, card: null, replyTo: null, pending: null, text: 'here', ...more })
const room = (last: Message, members = ['a', 'b'], asking: string[] = []): Conversation => ({ id: 'x', members, last, count: 1, waitingFor: [], asking, host: 'harbor' })

test('a row says who wrote and what is still open', () => {
  assert.deepEqual(inEach(() => previewOf(room(message({ from: 'a', to: 'b' })), 'a', people)), ['Me: Ship it?', '自分：Ship it?', '我：Ship it?'])
  assert.deepEqual(inEach(() => neededIn(room(message(), ['a', 'b'], ['x']), { x: 'Send it?' }, people)), ['Needs you: Send it?', '要対応：Send it?', '等你定：Send it?'])
  const between = (pending: Message['pending']) => (): unknown => [pendingOf(message({ from: 'b', to: 'c', pending }), 'a', people)].flat().join('')
  assert.deepEqual(inEach(between('waiting')), ['Waiting for C', 'Cの返信待ち', '等 C 回'])
  assert.deepEqual(inEach(between('unanswered')), ['C didn’t reply', 'Cは返信なし', 'C 没回'])
  assert.deepEqual(inEach(() => titleOf(room(message(), ['a', 'b', 'c']), 'a', people)), [
    { names: 'B, C', total: '\u00a0(4)' },
    { names: 'B、C', total: '（4）' },
    { names: 'B、C', total: '（4）' }
  ])
  assert.deepEqual(inEach(() => chatOf('Dr. Fern')), ['Dr. Fern’s chat', 'Dr. Fernのチャット', 'Dr. Fern 的聊天'])
  assert.deepEqual(inEach(() => wayOn('read', { note: null, questions: ['Send it?'], canOpen: false }, 'harbor').why), ['Can’t find this bot on harbor right now', '今は harbor にこの Bot が見つかりません', '暂时找不到 harbor 上的这只 Bot'])
})

test('what has no words of its own is said in the language of the panel', () => {
  const nameless = { bots, owner: null }
  const lines = (): string[] => [
    ...(['untitled', 'empty', 'code', 'patch'] as const).map((type) => lineOf({ type }, people)),
    lineOf({ type: 'images', names: ['a.png', ''] }, people),
    lineOf({ type: 'titled', subject: 'Release', words: { type: 'code' } }, people),
    lineOf({ type: 'titled', subject: 'Release?', words: 'Now.' }, people),
    lineOf({ type: 'titled', subject: { type: 'untitled' }, words: 'Now.' }, people),
    lineOf({ type: 'relayed', by: null, words: 'Fine.' }, people),
    lineOf({ type: 'relayed', by: 'via Fern', words: 'Fine.' }, nameless)
  ]
  assert.deepEqual(inEach(lines), [
    ['(no subject)', '(no text)', 'Pasted some code', 'Pasted a diff', '[Image] a.png [Image]', 'Release: Pasted some code', 'Release? Now.', '(no subject) Now.', 'Rowan said: Fine.', 'Owner said (via Fern): Fine.'],
    ['（件名なし）', '（本文なし）', 'コードを貼りました', '差分を貼りました', '[画像] a.png [画像]', 'Release：コードを貼りました', 'Release? Now.', '（件名なし）Now.', 'Rowanの発言：Fine.', 'オーナーの発言（via Fern）：Fine.'],
    ['（无标题）', '（没有文字）', '贴了一段代码', '贴了一段改动', '[图片] a.png [图片]', 'Release：贴了一段代码', 'Release? Now.', '（无标题）Now.', 'Rowan 说：Fine.', '主人 说（via Fern）：Fine.']
  ])
})

test('the number of an item stands after its word, once', () => {
  const short = (line: string) => (): string => shorten(line, () => null)
  assert.deepEqual(inEach(short('see item:67')), ['see item 67', 'see アイテム 67', 'see 卡 67'])
  assert.deepEqual(inEach(short('アイテムitem:67 で')).slice(1, 2), ['アイテム 67 で'])
})
