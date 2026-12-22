// A small Markdown reader for bot letters. It returns plain data; markdown-dom.ts draws it.
// HTML in a letter is text like any other.
import { onlyToken, readToken, TOKEN, type Token } from './tokens.ts'

export type Inline =
  | { readonly type: 'text' | 'code'; readonly text: string }
  | { readonly type: 'strong' | 'em' | 'del'; readonly children: readonly Inline[] }
  | { readonly type: 'link'; readonly href: string; readonly children: readonly Inline[] }
  | Token

type ListItem = { readonly done: boolean | null; readonly blocks: readonly Block[] }

export type Block =
  | { readonly type: 'paragraph'; readonly text: string }
  | { readonly type: 'heading'; readonly level: number; readonly text: string }
  | { readonly type: 'code'; readonly text: string }
  | { readonly type: 'quote'; readonly blocks: readonly Block[] }
  | { readonly type: 'list'; readonly start: number | null; readonly items: readonly ListItem[] }
  | { readonly type: 'table'; readonly head: readonly string[]; readonly rows: readonly (readonly string[])[] }
  | { readonly type: 'rule' }

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/
const QUOTE = /^\s{0,3}>\s?/
const ITEM = /^(\s*)([-*+]|(\d{1,9})[.)])(?:\s+|$)/
const TASK = /^\[([ xX])\]\s+/
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/
const MAX_DEPTH = 8

const isBlank = (line: string | undefined): boolean => line === undefined || line.trim() === ''
const indentOf = (line: string): number => line.length - line.trimStart().length

function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|'))
}

export function parseMarkdown(source: string): Block[] {
  return parseLines(source.replaceAll('\r\n', '\n').replaceAll('\t', '    ').split('\n'), 0)
}

function parseLines(lines: readonly string[], depth: number): Block[] {
  const blocks: Block[] = []
  let at = 0

  const startsBlock = (index: number): boolean => {
    const line = lines[index] ?? ''
    return (
      FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || ITEM.test(line) || startsTable(index)
    )
  }
  const startsTable = (index: number): boolean => {
    const next = lines[index + 1] ?? ''
    return (lines[index] ?? '').includes('|') && next.includes('-') && next.includes('|') && TABLE_RULE.test(next)
  }

  while (at < lines.length) {
    const line = lines[at] ?? ''
    if (isBlank(line)) {
      at += 1
      continue
    }

    const fence = FENCE.exec(line)?.[1]
    if (fence) {
      const indent = indentOf(line)
      const body: string[] = []
      at += 1
      while (at < lines.length && !(lines[at] ?? '').trim().startsWith(fence)) {
        const inner = lines[at] ?? ''
        body.push(inner.slice(Math.min(indent, indentOf(inner))))
        at += 1
      }
      at += 1
      blocks.push({ type: 'code', text: body.join('\n') })
      continue
    }

    const heading = HEADING.exec(line)
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1]?.length ?? 1, text: heading[2] ?? '' })
      at += 1
      continue
    }

    if (RULE.test(line)) {
      blocks.push({ type: 'rule' })
      at += 1
      continue
    }

    if (QUOTE.test(line) && depth < MAX_DEPTH) {
      const body: string[] = []
      while (at < lines.length && QUOTE.test(lines[at] ?? '')) {
        body.push((lines[at] ?? '').replace(QUOTE, ''))
        at += 1
      }
      blocks.push({ type: 'quote', blocks: parseLines(body, depth + 1) })
      continue
    }

    if (startsTable(at)) {
      const head = cells(line)
      const rows: string[][] = []
      at += 2
      while (at < lines.length && !isBlank(lines[at]) && (lines[at] ?? '').includes('|')) {
        const row = cells(lines[at] ?? '')
        rows.push(head.map((_, column) => row[column] ?? ''))
        at += 1
      }
      blocks.push({ type: 'table', head, rows })
      continue
    }

    const first = ITEM.exec(line)
    if (first && depth < MAX_DEPTH) {
      const ordered = first[3] !== undefined
      const base = (first[1] ?? '').length
      const items: ListItem[] = []
      while (at < lines.length) {
        const marker = ITEM.exec(lines[at] ?? '')
        if (!marker || (marker[3] !== undefined) !== ordered) break
        const indent = (marker[1] ?? '').length
        if (indent < base || indent > base + 1) break
        const inner = [(lines[at] ?? '').slice(marker[0].length)]
        at += 1
        // Deeper lines belong to the item, and so do blank ones when a deeper line follows.
        while (at < lines.length) {
          const next = lines[at] ?? ''
          if (isBlank(next)) {
            const after = lines[at + 1]
            if (after === undefined || isBlank(after) || indentOf(after) <= indent) break
          } else if (indentOf(next) <= indent) {
            if (startsBlock(at)) break
          }
          inner.push(next.slice(Math.min(marker[0].length, indentOf(next))))
          at += 1
        }
        const task = TASK.exec(inner[0] ?? '')
        if (task) inner[0] = (inner[0] ?? '').slice(task[0].length)
        items.push({ done: task ? task[1] !== ' ' : null, blocks: parseLines(inner, depth + 1) })
        // Blank lines between items do not end the list.
        let peek = at
        while (peek < lines.length && isBlank(lines[peek])) peek += 1
        const following = ITEM.exec(lines[peek] ?? '')
        if (following && (following[1] ?? '').length >= base) at = peek
      }
      if (items.length > 0) {
        blocks.push({ type: 'list', start: ordered ? Number(first[3]) : null, items })
        continue
      }
    }

    const text = [line.trim()]
    at += 1
    while (at < lines.length && !isBlank(lines[at]) && !startsBlock(at)) {
      text.push((lines[at] ?? '').trim())
      at += 1
    }
    blocks.push({ type: 'paragraph', text: text.join('\n') })
  }
  return blocks
}

const INLINE = new RegExp(
  [
    TOKEN,
    '(?<ticks>`+)(?<code>[^`]|[^`][\\s\\S]*?[^`])\\k<ticks>(?!`)',
    '\\*\\*(?=\\S)(?<strong>[\\s\\S]*?\\S)\\*\\*',
    '~~(?=\\S)(?<del>[^\\n]*?\\S)~~',
    '(?<!\\*)\\*(?=[^\\s*])(?<em>[^*\\n]*[^\\s*]|[^\\s*])\\*(?!\\*)',
    '(?<!\\w)_(?=[^\\s_])(?<under>[^_\\n]*[^\\s_]|[^\\s_])_(?!\\w)',
    '!?\\[(?<label>[^\\]\\n]+)\\]\\(<?(?<target>[^)\\s>]+)>?(?:\\s+"[^"\\n]*")?\\)',
    // Chinese punctuation follows links with no space, so it ends a bare one.
    '(?<bare>https?://[^\\s<>()"\'`，。；：、！？（）「」『』《》【】]+)',
    '\\\\(?<escaped>[!-/:-@[-`{-~])'
  ].join('|'),
  'g'
)

/** Links a reader may follow; anything else (a local path, a script) stays text. */
function safeHref(target: string): string | null {
  return /^(?:https?:\/\/|mailto:)[^\s]+$/i.test(target) ? target : null
}

/** The site a link shows when its text is nothing but the address; null leaves the text alone. */
export function siteOf(href: string, text: string): string | null {
  if (text !== href || !URL.canParse(href)) return null
  const { host } = new URL(href)
  return host !== '' && text.includes(host) ? host : null
}

/** `inLink`: the letter chose this wording for a link, so nothing in it is shortened. */
export function parseInline(text: string, depth = 0, inLink = false): Inline[] {
  if (depth > 4 || text.length > 20_000) return [{ type: 'text', text }]
  const parts: Inline[] = []
  let done = 0
  const plain = (value: string): void => {
    const last = parts.at(-1)
    if (value === '') return
    if (last?.type === 'text') parts[parts.length - 1] = { type: 'text', text: last.text + value }
    else parts.push({ type: 'text', text: value })
  }
  const scan = new RegExp(INLINE)
  for (let match = scan.exec(text); match; match = scan.exec(text)) {
    const found = match.groups ?? {}
    plain(text.slice(done, match.index))
    done = match.index + match[0].length
    const em = found['em'] ?? found['under']
    const read = readToken(found)
    if (read) {
      if (read.token && !inLink) parts.push(read.token)
      else plain(match[0].slice(0, read.length))
      // A path can end earlier than it matched; what follows is read again.
      done = match.index + read.length
      scan.lastIndex = done
    } else if (found['code'] !== undefined) {
      const code = found['code'].trim() || found['code']
      parts.push((inLink ? null : onlyToken(code)) ?? { type: 'code', text: code })
    } else if (found['strong'] !== undefined) parts.push({ type: 'strong', children: parseInline(found['strong'], depth + 1, inLink) })
    else if (found['del'] !== undefined) parts.push({ type: 'del', children: parseInline(found['del'], depth + 1, inLink) })
    else if (em !== undefined) parts.push({ type: 'em', children: parseInline(em, depth + 1, inLink) })
    else if (found['label'] !== undefined) {
      const href = safeHref(found['target'] ?? '')
      if (href) parts.push({ type: 'link', href, children: parseInline(found['label'], depth + 1, true) })
      else {
        for (const part of parseInline(found['label'], depth + 1, inLink)) {
          if (part.type === 'text') plain(part.text)
          else parts.push(part)
        }
      }
    } else if (found['bare'] !== undefined) {
      const href = found['bare'].replace(/[.,;:!?]+$/, '')
      parts.push({ type: 'link', href, children: [{ type: 'text', text: href }] })
      plain(found['bare'].slice(href.length))
    } else plain(found['escaped'] ?? match[0])
  }
  plain(text.slice(done))
  return parts
}
