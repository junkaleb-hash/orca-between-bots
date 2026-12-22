// Finds out which card a letter is about. No letter says so, hence the rules: the first that has an
// answer wins, and a wrong card is worse than none. Pure, apart from what it remembers.
import type { BotKey } from '../protocol.ts'
import { oneLine, type BoardCard } from './board.ts'
import { digest } from './digest.ts'
import type { Letter, Side } from './letters.ts'
import { writingOf } from './writing.ts'

const HOUR_MS = 60 * 60 * 1000
const REPORT_CHARS = 1_200

const LEADING = /^(?:团队\s*)?(\d{3,4})(?=\s|[：:·｜|]|续|第)/
const MENTION =
  /(?:\bitems?\s*[:：#]?\s*|(?:原卡|事项卡|讨论卡|旧卡|新卡|卡)\s*(?:item\s*)?[:：#「]?\s*#?|(?<![\w/#&])#)(\d{1,4})(?![\d.\-:%]|\s*(?:个|张|条|步|点|项|月|日|号机))/gi

// Outside Chinese. A number may end its sentence here, and "item" has other uses: a point on a list,
// one of several, a count.
const AFTER = String.raw`(?!\d|[.:\-/]\d|%|\s+(?:of|to|and|or|through)\s+\d|\s*(?:個|件|つ|人|回|点|枚|行|本|月|日|年|時|分|秒|番目|種類))`
const LISTED = String.raw`(?<!\b(?:action|line|menu|agenda|list|checklist|backlog|to-?do|first|next|last)\s)`
const NUMBERED = String.raw`(?<![\w/#&])(?<!\b(?:PRs?|MRs?|pull requests?|merge requests?|issues?|builds?|tickets?|versions?|steps?|pages?|runs?|jobs?|commits?|comments?|discussions?|no\.?)\s)#`
const MENTION_ELSE = new RegExp(String.raw`(?:${LISTED}\bitem\s*(?:[:：]\s*#?|#)?\s*|アイテム\s*[:：#]?\s*|${NUMBERED})(\d{1,4})${AFTER}`, 'gi')
/** "500 errors since noon" and "500件のエラー" begin with a count. */
const COUNT =
  /^\d+\s*(?:(?:new |more |open |failed |failing |broken )?(?:errors?|users?|people|bots?|letters?|messages?|mails?|items?|tests?|checks?|files?|lines?|times|requests?|plants?|photos?|images?|entries|records?|rows?|tickets?|issues?|bugs?|crashes|days?|weeks?|months?|years?|hours?|minutes?|seconds?|ms|px|[kmg]b|percent)\b|(?:件|人|回|行|個|円|年|月|日|時|分|秒|枚|本|通|点|つ|鉢|ページ|名))/i

const escaped = (names: readonly string[]): string[] =>
  [...new Set(names)].sort((a, b) => b.length - a.length).map((name) => name.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&'))

/**
 * How a letter says that it is itself about a card. "Blocked on item 12" and "アイテム 12 でブロック"
 * name another one, so what follows or comes before has to be one of these.
 */
function originElse(names: readonly string[]): RegExp {
  const whose = `(?:(?:the|this|my|your|our|same|original|${escaped(names).join('|')})(?:['’]s)?\\s+)*`
  const other = String.raw`(?<!\b(?:depend(?:s|ed|ing)?|block(?:s|ed|ing)?|wait(?:s|ed|ing)?|based?|rel(?:y|ies|ied)|not|build(?:s|ing)?|built|hold|stuck|decided|agreed|as|nor|or)\s+)`
  const english = String.raw`(?:${other}\bon|\b(?:tracked|filed|logged|recorded|kept|handled|listed)\s+(?:in|on|under|as|by|at)|\b(?:belongs|belonging)\s+to|\bpart\s+of|\bcontinu(?:es|ing)|\b(?:this|it)\s+is|\bthis\s+chat\s+is\s+for)\s+${whose}item\s*(?:[:：]\s*#?|#)?\s*(\d{1,4})${AFTER}`
  const owned = String.raw`\b(?:your|my|our|original|home)\s+item\s*(?:[:：]\s*#?|#)?\s*(\d{1,4})${AFTER}`
  const before = String.raw`(?:元の|もとの|同じ|この|本|今の|そちらの|こちらの|お持ちの|(?:これ|本件|この件)は)\s*アイテム\s*[:：#]?\s*(\d{1,4})(?!\d|[.:\-/]\d|%)(?!\s*(?:個|件|つ|で(?:は|も)(?:な|あ)))`
  const after = String.raw`アイテム\s*[:：#]?\s*(\d{1,4})\s*(?:で(?:進|対応|管理|作業|追|続け|扱|記録|受け|見て|やっ|やり|行[いっ]|お願い|[、。]|$)|の(?:件|続き|作業|進捗|対応|報告)|に(?:まとめ|記録|紐|ひも|入れ))`
  return new RegExp([english, owned, before, after].join('|'), 'gim')
}

function originOf(names: readonly string[]): RegExp {
  const known = escaped(names)
  return new RegExp(
    `(?:原卡|沿(?:用|本|同|着)?\\s*(?:原)?卡|原事项|同属(?:原)?卡?|本卡|你的卡|挂在)\\s*(?:是|为|：|:)?\\s*(?:(?:${['Mac', '云端', '同机', ...known].join('|')})\\s*)*(?:原卡\\s*)?(?:item\\s*[:：]?\\s*|#)?\\s*(\\d{1,4})(?![\\d.\\-:%])`,
    'gi'
  )
}

/** A pattern for texts in Chinese, and one for all others. */
type Patterns = { readonly zh: RegExp; readonly others: RegExp }
const MENTIONS: Patterns = { zh: MENTION, others: MENTION_ELSE }

/** The numbers a pattern finds within the first `limit` characters. How the text is written decides which pattern. */
function numbersIn(text: string, { zh, others }: Patterns, limit = Infinity): number[] {
  const numbers: number[] = []
  for (const match of text.matchAll(writingOf(text) === 'zh' ? zh : others)) {
    if (match.index + match[0].length <= limit) numbers.push(Number(match.slice(1).find((group) => group !== undefined)))
  }
  return numbers
}

/** The number that a title begins with. */
function leadingIn(title: string): number[] {
  const number = LEADING.exec(title)?.[1]
  return number === undefined || (writingOf(title) !== 'zh' && COUNT.test(title)) ? [] : [Number(number)]
}

const isAlive = ({ createdAt, closedAt }: BoardCard, at: number, before: number, after: number): boolean =>
  createdAt - before * HOUR_MS <= at && at <= (closedAt ?? Infinity) + after * HOUR_MS

/** The card, when they all are one. */
function only(cards: readonly BoardCard[]): BoardCard | null {
  const [first] = cards
  return first && cards.every(({ id }) => id === first.id) ? first : null
}

/** Without wide gaps, in which the patterns would try every way to divide them. */
type Text = { readonly line: string; /** Where the beginning ends that a reply reports in. */ readonly head: number }
type Texts = { readonly letter: string; readonly replies: readonly string[] }
const narrow = (text: string): string => text.replace(/\s{2,}/g, ' ')
const toText = (body: string): Text => ({ line: narrow(body), head: narrow(body.slice(0, REPORT_CHARS)).length })

function groupBy<Key>(cards: readonly BoardCard[], keyOf: (card: BoardCard) => Key): Map<Key, BoardCard[]> {
  const groups = new Map<Key, BoardCard[]>()
  for (const card of cards) {
    const key = keyOf(card)
    const group = groups.get(key)
    if (group) group.push(card)
    else groups.set(key, [card])
  }
  return groups
}

export type Circumstances = {
  /** Whether this chat on this computer is a bot's Home Chat, where everything is talked about. */
  isHome(chat: string): boolean
  /** All that a bot is called, in full and for short. */
  names: ReadonlyMap<BotKey, readonly string[]>
  /** Whole texts by `messages.sequence`. */
  textsOf(sequences: readonly number[]): ReadonlyMap<number, string>
}

const isInGroup = ({ chat }: Side): boolean => chat?.startsWith('bot-group-member-') ?? false

export function createMatcher(): (letters: readonly Letter[], cards: readonly BoardCard[], circumstances: Circumstances) => ReadonlyMap<string, BoardCard> {
  let known = new Map<string, { readonly replies: number; readonly card: BoardCard | null }>()
  let revision = ''

  return (letters, cards, { isHome, names, textsOf }) => {
    const now = digest([cards, [...names]])
    if (now !== revision) known = new Map()
    revision = now

    const byNumber = groupBy(cards, ({ number }) => number)
    const byChat = groupBy(cards, ({ host, chat }) => JSON.stringify([host, chat]))
    const byOwner = groupBy(cards, ({ owner }) => owner)
    const origins = new Map<string, Patterns>()
    const originFor = (pair: readonly BotKey[]): Patterns => {
      const key = JSON.stringify([...pair].sort())
      const known = pair.flatMap((bot) => names.get(bot) ?? [])
      const origin = origins.get(key) ?? { zh: originOf(known), others: originElse(known) }
      origins.set(key, origin)
      return origin
    }

    /** Asks for the texts only when nothing else can tell. */
    function* decide({ kind, subject, at, from, to }: Letter): Generator<undefined, BoardCard | null, Texts> {
      let texts: Texts | null = null
      const title = oneLine(subject)
      const numbered = (numbers: readonly number[]) =>
        numbers.flatMap((number) => byNumber.get(number) ?? []).filter(({ host }) => host === null || host === from.host || host === to.host)

      const titled =
        only(numbered(leadingIn(title)).filter((card) => isAlive(card, at, 1, 72))) ??
        only(numbered(numbersIn(title, MENTIONS)).filter((card) => isAlive(card, at, 1, 72)))
      if (titled) return titled

      for (const { host, chat } of kind === 'handoff' ? [to, from] : [from, to]) {
        const there = chat === null ? [] : (byChat.get(JSON.stringify([host, chat])) ?? [])
        const alive = there.filter((card) => (there.length === 1 ? isAlive(card, at, 24, 72) : isAlive(card, at, 1, 2)))
        if (chat === null || alive.length === 0 || (host === null && isHome(chat))) continue
        let card = only(alive)
        if (alive.length > 1) {
          texts ??= yield
          const mentioned = new Set([texts.letter, ...texts.replies].flatMap((body) => numbersIn(narrow(body), MENTIONS)))
          card = only(alive.filter(({ number }) => mentioned.has(number)))
        }
        if (card) return card
      }

      const pair = [from.bot, to.bot]
      // No text can name a card that neither of them has.
      const held = pair.flatMap((bot) => byOwner.get(bot) ?? []).filter((card) => isAlive(card, at, 2, 72))
      if (held.length === 0) return null
      texts ??= yield
      const bodies = [texts.letter, ...texts.replies]
      // Far cheaper than the patterns, and mostly the end of it.
      if (!held.some(({ number }) => bodies.some((body) => body.includes(String(number))))) return null
      const [letter, ...replies] = bodies.map(toText)
      const origin = originFor(pair)
      const reported = replies.flatMap(({ line, head }) => numbersIn(line, MENTIONS, head))
      return (
        only(numbered(reported).filter((card) => card.owner === to.bot && isAlive(card, at + HOUR_MS, 1, 72))) ??
        only(
          numbered([letter, ...replies].flatMap((text) => (text ? numbersIn(text.line, origin) : []))).filter(
            (card) => pair.includes(card.owner) && isAlive(card, at, 1, 72)
          )
        )
      )
    }

    const next: typeof known = new Map()
    const undecided: { readonly letter: Letter; readonly decision: ReturnType<typeof decide> }[] = []
    for (const letter of letters) {
      const { id, replies, room, from, to } = letter
      const before = known.get(id)
      if (before?.replies === replies.length) {
        next.set(id, before)
        continue
      }
      const isOutside = room === null && !(isInGroup(from) && isInGroup(to))
      if (cards.length === 0 || !isOutside) continue
      const decision = decide(letter)
      const { done, value } = decision.next()
      if (done) next.set(id, { replies: replies.length, card: value })
      else undecided.push({ letter, decision })
    }
    if (undecided.length > 0) {
      const texts = textsOf(undecided.flatMap(({ letter: { seq, replies } }) => [seq, ...replies.map((reply) => reply.seq)]))
      const textOf = (seq: number): string => texts.get(seq) ?? ''
      for (const { letter, decision } of undecided) {
        const { id, seq, replies } = letter
        const { value } = decision.next({ letter: textOf(seq), replies: replies.map((reply) => textOf(reply.seq)) })
        next.set(id, { replies: replies.length, card: value ?? null })
      }
    }
    known = next
    return new Map([...next].flatMap(([id, { card }]) => (card ? [[id, card] as const] : [])))
  }
}
