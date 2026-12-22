// What bots write for machines inside their letters: chat and bot ids, card numbers, paths.
// The panel shows them short; `text` always keeps what the letter says.
import { say } from './language.ts'

export type Token =
  | { readonly type: 'chat' | 'bot'; readonly id: string; readonly text: string }
  /** `lead` is drawn by CSS, then the part of `text` from `start` to `end`; the rest is hidden. */
  | { readonly type: 'item' | 'name' | 'path'; readonly text: string; readonly lead: string; readonly start: number; readonly end: number }

const UUID = '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}'
const HAN = '\\u3400-\\u9fff'
// A space or a bracket belongs to a path only when escaped; Chinese punctuation never does.
const PATH_CHAR = '(?:\\\\[ !-/:-@[-`{-~]|[^\\s\\\\/:,;?"\'`<>|，。；：、！？（）「」『』《》〈〉【】〔〕“”‘’…—～·])'

/** Regular expression source with the groups `chat`, `item`, `bot` and `path`. */
export const TOKEN = [
  // Part of a path, a file name or another kind of id is not a chat.
  `(?<![\\w/:.=@-])(?<chat>(?:chat:|orca_session_id:)?${UUID})(?![\\w/-]|\\.\\w)`,
  '(?<![\\w/:.=@-])(?<item>item[: ]\\d+)(?![\\w/-]|\\.\\d)',
  `(?<![\\w/:.=@-])(?<bot>bot:(?:${UUID}(?![\\w-])|[\\w${HAN}][\\w${HAN}.-]*(?:@[\\w.-]+)?))`,
  // Not the middle of a relative path or an address. After a Chinese character a slash often
  // means "or", so there the first folder has to look like one.
  `(?<![\\w/.~@$%*)\\]}>\\\\-])(?<![${HAN}](?=/[^\\w.]))(?<path>(?:file://[\\w.-]*|~)?(?:/${PATH_CHAR}+)+/?(?::\\d+(?:[:-]\\d+)?(?!\\w))?)`
].join('|')

const SHORT_ENOUGH = 24

/** The path at the start of `raw`, without what the sentence around it added at the end. */
export function trimPath(raw: string): string {
  // "notes.md里写了", "notes.md(see below)": prose goes on right after a file name.
  let path = raw.replace(new RegExp(`(\\.[A-Za-z0-9]{1,8})[${HAN}([{][^/.]*$`), '$1')
  for (;;) {
    const last = path.at(-1) ?? ''
    const opener = { ')': '(', ']': '[', '}': '{' }[last]
    const loose = opener ? path.split(last).length > path.split(opener).length : '.!*'.includes(last)
    if (last === '' || path.at(-2) === '\\' || !loose) return path
    path = path.slice(0, -1)
  }
}

function pathToken(text: string): Token | null {
  if ([...text].length < SHORT_ENOUGH) return null
  const from = /^file:\/\/[^/]*/.exec(text)?.[0].length ?? 0
  const levels = [...text.slice(from).matchAll(/[^/]+/g)]
  const last = levels.at(-1)
  if (!last || levels.length < 2) return null
  const start = from + last.index
  const end = start + last[0].length
  let name = last[0].replace(/\\(.)/g, '$1')
  if (from > 0) {
    try {
      name = decodeURIComponent(name)
    } catch {
      // A stray % is part of the name.
    }
  }
  // A name that reads differently from how it is written cannot be a piece of the text.
  return name === last[0] ? { type: 'path', text, lead: '', start, end } : { type: 'path', text, lead: name, start: 0, end: 0 }
}

/**
 * Reads a match of `TOKEN`. `length` is how much of the text it used, `token` is null when that
 * much stays as written.
 */
export function readToken(groups: Readonly<Record<string, string | undefined>>): { token: Token | null; length: number } | null {
  const { chat, item, bot, path } = groups
  if (chat !== undefined) return { token: { type: 'chat', id: chat.slice(-36).toLowerCase(), text: chat }, length: chat.length }
  if (item !== undefined) return { token: { type: 'item', text: item, lead: say('itemLead'), start: 5, end: item.length }, length: item.length }
  if (bot !== undefined) {
    const name = bot.slice(4)
    const token: Token = new RegExp(`^${UUID}$`).test(name)
      ? { type: 'bot', id: name.toLowerCase(), text: bot }
      : { type: 'name', text: bot, lead: '', start: 4, end: bot.length }
    return { token, length: bot.length }
  }
  if (path !== undefined) {
    const text = trimPath(path)
    return { token: pathToken(text), length: text.length }
  }
  return null
}

const ONLY = new RegExp(`^(?:${TOKEN})$`)

/** For code between backticks: a token when it is nothing else, null when it is real code. */
export function onlyToken(code: string): Token | null {
  const read = readToken(ONLY.exec(code)?.groups ?? {})
  return read?.length === code.length ? read.token : null
}

/** An id that is a full one, or was when the line around it was cut off. */
const FULL_ID = new RegExp(`(?<![\\w/.=-])([0-9a-fA-F]{8})(?:(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}(?![\\w/-]|\\.\\w)|-[0-9a-fA-F-]{0,26}(?=…$))`, 'g')
/** "甲 聊 chat:…" and "专聊 chat:…" say which chat without the id, also when that was cut off. */
const CHAT_ID = `(?:(?:chat:|orca_session_id:)?${UUID}(?![\\w/-]|\\.\\w)|(?:chat:|orca_session_id:)[0-9a-fA-F-]*(?=…$))`
const NAMED_CHAT = new RegExp(`(专聊|(?<=([^\\s，。；：、！？（(「『《【]))\\s+聊)[\\s:：]*(?:[（(]${CHAT_ID}[）)]|${CHAT_ID})(?:\\s+(?=[${HAN}]))?`, 'g')
/** The word already stands there; what may come between it and the number stays. */
const AFTER_CARD = /(?:卡|アイテム)[\s:：（(「`]*$/
const ADDRESS_OR_TOKEN = new RegExp(`(?<address>https?://[^\\s<>]+)|${TOKEN}`, 'g')

/**
 * The same shortening for a line that is shown as plain text: ids by their first eight characters,
 * paths by their last name. `nameOf` knows the bots; addresses stay as they are.
 */
export function shorten(written: string, nameOf: (bot: string) => string | null): string {
  const line = written.replace(NAMED_CHAT, (_, label: string, before = '') =>
    label === '专聊' ? label : `${/[A-Za-z0-9]/.test(before) ? ' ' : ''}的聊天`
  )
  let result = ''
  let done = 0
  const scan = new RegExp(ADDRESS_OR_TOKEN)
  const keep = (text: string): string => text.replace(FULL_ID, '$1')
  for (let match = scan.exec(line); match; match = scan.exec(line)) {
    result += keep(line.slice(done, match.index))
    const read = readToken(match.groups ?? {})
    const length = read?.length ?? match[0].length
    const text = match[0].slice(0, length)
    const token = read?.token
    if (!token) result += text
    else if ('id' in token) result += (token.type === 'bot' ? nameOf(token.id) : null) ?? token.id.slice(0, 8)
    else if (token.type === 'item' && AFTER_CARD.test(result)) result += (/(?:卡|アイテム)$/.test(result) ? ' ' : '') + token.text.slice(token.start, token.end)
    else result += token.lead + token.text.slice(token.start, token.end)
    done = match.index + length
    scan.lastIndex = done
  }
  return result + keep(line.slice(done))
}

/** After a number and nothing but a space, this goes on with a sentence that needs its number: "#4 is done". */
const GOES_ON = new RegExp(
  '^(?:[/&+~～]|(?:is|isn[\'’]t|was|wasn[\'’]t|are|has|hasn[\'’]t|had|and|or|to|needs|will|can|can[\'’]t|should|does|doesn[\'’]t|did|didn[\'’]t|still|now|also|got)(?![\\w-])' +
    '|的|和|与|及|或|跟(?!进)|是(?!否)|の|を|と|が|は(?!み|じ)|も(?!う)|に|へ|で(?!き|す)|や(?!り|め)|から|まで)'
)

/**
 * A line without the number of its card in front, for where that number is on screen anyway. Any
 * other number stays, and so does this one where the rest would say nothing or not read by itself.
 */
export function withoutNumber(line: string, number: number | null): string {
  if (number === null) return line
  const own = `[#＃]${number}`
  const found = new RegExp(`^\\s*(?:(?<bare>${own}(?!\\d|[.．]\\d))|[【［[（(〔]\\s*${own}\\s*[】］\\])）〕])(?<between>[\\s:：、，,.。·|｜–—-]*)`).exec(line)
  if (!found) return line
  const { bare, between = '' } = found.groups ?? {}
  const rest = line.slice(found[0].length)
  if (!/[\p{L}\p{N}]/u.test(rest) || /^[【［[（(〔]?\s*[#＃]\d/.test(rest)) return line
  // "#4-5" and "#4的图" are one word; "#4 is done" is one sentence.
  if (bare !== undefined && (between === '' || (/^[–—-]$/.test(between) && /^\d/.test(rest)) || (between.trim() === '' && GOES_ON.test(rest)))) return line
  return rest
}
