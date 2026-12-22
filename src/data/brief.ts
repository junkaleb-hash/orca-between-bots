// Turns Markdown into the one plain line that a bubble shows.
import type { Line, Wordless } from '../protocol.ts'
import { writingOf, type Writing } from './writing.ts'

/** As much of a text as is read when only its brief is wanted; pasted code may come first. */
export const BRIEF_SOURCE_CHARS = 20_000
const MAX_CHARS = 140
/** Of one paragraph, markup included: far more than a brief can need. */
const PARAGRAPH_CHARS = 800

const FENCE = /^\s*(`{3,}|~{3,})(.*)$/
const RULE = /^\s*(?:([-*_])(?:\s*\1){2,}|=+)\s*$/
const TABLE_ROW = /^\s*\|.*\|\s*$/
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/
const HEADING = /^\s*#{1,6}(?:\s+|$)/
const LIST_OR_QUOTE = /^\s*(?:>|[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,3}(?:[.)]\s+|、\s*))/
const BULLET = /^\s*・\s*/
const LABEL =
  /^(?:先说|直接|简短|最终|初步|核心|一句话)?(?:结论|结果|总结|小结|摘要|概要|简述|回答|答复|回复|答|TL;?DR|Summary|Conclusion|Answer|Result)(?:[（(][^（()）]{0,12}[）)])?\s*(?:[:：]\s*|$)/i
// A full stop after one of these, or after a single capital, ends no sentence.
const ABBREVIATION = /(?<![A-Za-z0-9])(?:[A-Z]|[Dd]r|[Mm]rs?|[Mm]s|[Pp]rof|[Ss]r|[Jj]r|St|vs|Nos?|e\.g|i\.e|etc|approx|Fig|Inc|Ltd|Co)$/
const PATCH_HEADER =
  /^(?:diff --git |index [0-9a-f]{7,}\.\.|--- (?:"?a\/|\/dev\/null)|\+\+\+ (?:"?b\/|\/dev\/null)|(?:old|new|deleted)(?: file)? mode \d|similarity index |rename (?:from|to) |Binary files )/
const HUNK = /^@@ (?:-\d+(?:,(\d+))? \+\d+(?:,(\d+))? )?.*@@/
// Sentences that only announce what follows them, such as "下面逐条回答：" and "……如下：".
const ANNOUNCES = /^(?:以下|下面|下列|如下|here(?:['’]s| is| are)\b|below (?:is|are)\b|the following\b)/i
const ANNOUNCING_CLAUSE =
  /(?:如下(?:所示)?|见下|as follows|below)$|^(?:逐条|逐项|简短|简要|如实|我的)?(?:回答|答复|回复|汇报|报告|说明|意见|结果|结论|总结)$/i
// A sentence before a colon that has one of these already says how something went.
const RESULT =
  /已(?!知)|完成|完毕|通过|成功|失败|没|未(?!来)|不能|不行|无法|可以|确认|搞定|[修改建做跑查弄办][好完]|\b(?:done|passed|failed|fixed|merged|completed|confirmed|cannot|can['’]t|not|no)\b/i
const CLOSERS = '」』”’）】》)]"\''

/** How a language says that something else is coming, that it went well, or nothing much. */
type Rules = {
  /** Before the first sentence, and none of its words. */
  readonly label: RegExp
  /** A sentence before a colon that only announces the rest, and a clause of one that does. */
  readonly announces: RegExp
  readonly announcing: RegExp
  readonly result: RegExp
  /** A whole sentence that only greets, thanks or announces, colon or not. */
  readonly courtesy: RegExp | null
  /** A whole sentence that says there is something to tell, and not what: "Found it." It takes the next one along. */
  readonly teaser: RegExp | null
  /** How much a text says. */
  readonly size: (text: string) => number
  /** A sentence smaller than this takes the next one; one that lost its "as follows" may be shorter. */
  readonly enough: { readonly whole: number; readonly rest: number }
}

const letterCount = (text: string): number => text.match(/[\p{L}\p{N}]/gu)?.length ?? 0
const wordCount = (text: string): number => text.match(/[\p{L}\p{N}][\p{L}\p{N}'’./_-]*/gu)?.length ?? 0

const RULES: Readonly<Record<Writing, Rules>> = {
  zh: { label: LABEL, announces: ANNOUNCES, announcing: ANNOUNCING_CLAUSE, result: RESULT, courtesy: null, teaser: null, size: letterCount, enough: { whole: 6, rest: 4 } },
  ja: {
    label: /^(?:(?:先に|まず|簡単な|最終)?(?:結論|結果|まとめ|要約|概要|要点|回答|返答|返信|答え|報告)(?:から(?:言うと|いうと)?)?|TL;?DR)(?:[（(][^（()）]{0,12}[）)])?\s*(?:[:：、]\s*|$)/i,
    announces: /^(?:以下|下記|次の)/,
    announcing: /(?:以下|下記|次)(?:の(?:とおり|通り))?$|^(?:簡単に)?(?:回答|返答|返信|報告|説明|結果|結論|まとめ)(?:します|です)?$/,
    result: /(?<!まとめ|書き|並べ|挙げ|整理し|記載し|報告し|説明し)(?:まし|でし)た|(?:でき|終わっ|直っ|通っ|決まっ|落ち)た|ません|できます|できない|済み|完了|失敗|成功|なし|ない/,
    courtesy:
      /^(?:[^。！、]{1,20}(?:さん|さま|様)[、。]?\s*)?(?:(?:いつも)?お疲れ(?:さま|様)(?:です|でした)|(?:いつも)?お世話になって(?:おり|い)ます|おはようございます|こんにちは|こんばんは|[^。！、]{0,16}ありがとうございま(?:す|した)|(?:以上、)?(?:どうぞ)?よろしくお願い(?:いた)?します)?[。！!]*$|^(?:[^。]{0,24}(?:以下|下記|次)の(?:とおり|通り)(?:です|でした|になります|になりました)?|(?:以下|下記)[にで、][^。]{0,24}(?:ます|ました))[。：:]?$/,
    teaser:
      /^[^、。]{0,16}(?:原因|理由|答え|結果|問題|場所|箇所|方法|対処法|経緯|仕組み|状況|違い|犯人)(?:が|は|も|を)?(?:やっと|ようやく|だいたい)?(?:わかり|分かり|判明し|見つかり|見つけ|特定し|特定でき|突き止め|つかめ|出|確認し|調べ)ました[。！!]$/,
    size: letterCount,
    enough: { whole: 9, rest: 4 }
  },
  en: {
    label:
      /^(?:(?:(?:the|my|a|in)\s+)?(?:(?:short|quick|brief|final|direct|overall|one-line)\s+)?(?:answer|version|summary|conclusion|results?|verdict|outcome|status|update|findings?|takeaways?)|in short|in brief|bottom line|TL;?DR)(?:\s*\([^()]{0,24}\))?\s*(?::\s*|$)/i,
    announces: /^(?:here(?:['’]s| is| are)\b|below (?:is|are)\b|the following\b)/i,
    announcing: /(?:as follows|below)$|^(?:(?:my|the|some|a few|quick|short|brief)\s+)*(?:answers?|reply|replies|report|notes?|comments?|results?|findings|summary|conclusions?|details)$/i,
    result: /\b(?:done|passed|passes|failed|fails|fixed|merged|completed|confirmed|shipped|landed|works|broken|ready|blocked|cannot|not|no|none|nothing)\b|n['’]t\b/i,
    courtesy:
      /^(?:(?:[Hh]i|[Hh]ello|[Hh]ey|[Dd]ear|[Gg]ood (?:morning|afternoon|evening))(?:,?\s+(?:all|both|team|there|everyone|folks|again|and|[A-Z][\w.'’-]*)){0,4}|(?:[Mm]any )?[Tt]hanks?(?: you)?(?!\s+to\b)(?:[ ,][^.!?:]{0,60})?|(?:[Gg]reat|[Gg]ood) (?:question|catch|point|idea)(?:,?\s+[A-Z]\w*)?|(?:I['’]m )?[Hh]appy to help(?: with that)?|(?:I )?[Hh]ope (?:this|that) helps)[,.!]*$/,
    teaser:
      /^(?:(?:OK|Okay|Ok|So|I|We|I['’]ve|We['’]ve|I think I|just|finally|now|have|think),?\s+)*(?:(?:found|figured|tracked|pinned|identified|know|understand|see|got|spotted|located)\s+(?:it|this|out|down|why|what|the)?\s*(?:it|this|out|down|why|(?:the\s+)?(?:cause|reason|problem|issue|bug|culprit|answer|source|root cause)|happened|happens|went wrong|now)*|(?:looked into|checked|investigated|reproduced) (?:it|this|that)|(?:took|had) a look(?: at (?:it|this|that))?)[.!]$/i,
    size: wordCount,
    enough: { whole: 3, rest: 2 }
  }
}

/** Ends no sentence before a small letter, but may before a capital: "at 8 p.m. The build is green." */
const MAY_END = /(?<![A-Za-z0-9])(?:[ap]\.m|etc|Inc|Ltd|Co|al|approx|min|max|sec|hrs?)$/
/** What a Japanese quotation goes on with, so that the sentence is not over with it. */
const GOES_ON = /^(?:と|って|という|が|を|は|の|に|で|も|、)/

type Pasted = Extract<Wordless['type'], 'code' | 'patch'>
type Block = { readonly kind: 'text' | 'heading' | 'table'; readonly text: string } | { readonly kind: 'pasted'; readonly what: Pasted }

/** One line without any Markdown. */
export function plain(markdown: string): string {
  // What is inside backticks is literal, so markers are only taken out between them.
  return markdown
    .split(/(`+)(.+?)\1/)
    .map((part, index) => {
      if (index % 3 === 1) return ''
      if (index % 3 === 2) return part
      return part
        .replace(/!?\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g, '$1')
        .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
        .replace(/<((?:https?|mailto):[^>\s]+)>/g, '$1')
        .replace(/\*\*|~~/g, '')
        .replace(/(?<!\w)__(?=\S)(.+?)__(?!\w)/g, '$1')
        .replace(/(?<![\w*])\*(?=\S)([^*]*[^*\s])\*(?![\w*])/g, '$1')
        .replace(/(?<!\w)_(?=\S)([^_]*[^_\s])_(?!\w)/g, '$1')
        .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

const isPatch = (line: string): boolean => PATCH_HEADER.test(line) || HUNK.test(line)

/** The first line after the patch that starts at `start`. */
function endOfPatch(lines: readonly string[], start: number): number {
  // How many lines a hunk still has on each side, where its header says so.
  let left: { before: number; after: number } | null = null
  let i = start
  for (; i < lines.length; i++) {
    const line = lines[i] ?? ''
    if (isPatch(line)) {
      const counts = line.startsWith('@@ -') ? HUNK.exec(line) : null
      left = counts && { before: Number(counts[1] ?? 1), after: Number(counts[2] ?? 1) }
      continue
    }
    const [mark] = line
    if (left && (left.before > 0 || left.after > 0)) {
      if (mark !== undefined && !'+- \\\t'.includes(mark)) break
      if (mark !== '+' && mark !== '\\') left.before -= 1
      if (mark !== '-' && mark !== '\\') left.after -= 1
    } else if (mark === undefined) {
      // A list after a blank line is no longer the patch.
      if (!/^(?:\+| )/.test(lines[i + 1] ?? '') && !isPatch(lines[i + 1] ?? '')) break
    } else if (left ? !/^(?:\+|-\S|\\ )/.test(line) : !/^[+\- \\]/.test(line)) break
  }
  return i
}

function* blocksOf(markdown: string, writing: Writing): Generator<Block> {
  const lines = markdown.split(/\r?\n/)
  let paragraph: string[] = []
  const flush = function* (): Generator<Block> {
    // Japanese has no spaces that a new line could stand for.
    const whole = writing === 'ja' ? paragraph.join('\n').replace(/(?<=\P{ASCII})\n(?=\P{ASCII})/gu, '') : paragraph.join(' ')
    if (paragraph.length > 0) yield { kind: 'text', text: plain(whole.slice(0, PARAGRAPH_CHARS)) }
    paragraph = []
  }
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i] ?? ''
    if (isPatch(line)) {
      yield* flush()
      i = endOfPatch(lines, i) - 1
      yield { kind: 'pasted', what: 'patch' }
      continue
    }
    if (!line.trim() || RULE.test(line)) {
      yield* flush()
      continue
    }
    const bullet = writing === 'ja' ? BULLET.exec(line) : null
    if (bullet) line = line.slice(bullet[0].length)
    let marked = bullet !== null
    for (let mark = LIST_OR_QUOTE.exec(line); mark; mark = LIST_OR_QUOTE.exec(line)) {
      line = line.slice(mark[0].length)
      marked = true
    }
    if (marked) yield* flush()
    const fence = FENCE.exec(line)
    if (fence?.[1] && !fence[2]?.includes('`')) {
      yield* flush()
      const end = new RegExp(`^[\\s>]*${fence[1][0]}{${fence[1].length},}\\s*$`)
      const code: string[] = []
      while (++i < lines.length && !end.test(lines[i] ?? '')) code.push(lines[i] ?? '')
      const patch = /^\s*(?:diff|patch)\b/i.test(fence[2] ?? '') || isPatch(code.find((one) => one.trim()) ?? '')
      yield { kind: 'pasted', what: patch ? 'patch' : 'code' }
      continue
    }
    const headsTable = line.includes('|') && TABLE_DELIMITER.test(lines[i + 1] ?? '')
    if (headsTable || TABLE_ROW.test(line)) {
      yield* flush()
      yield { kind: 'table', text: plain(line.replace(/\|/g, ' ')) }
      while (lines[i + 1]?.includes('|')) i++
      continue
    }
    if (HEADING.test(line)) {
      yield* flush()
      yield { kind: 'heading', text: plain(line.replace(HEADING, '').replace(/\s+#+\s*$/, '')) }
      continue
    }
    paragraph.push(line)
    // What a line announces starts on the next one.
    if (/[:：][*_\s]*$/.test(line)) yield* flush()
  }
  yield* flush()
}

/** Whether a full stop only belongs to the abbreviation before it. */
function isShort(before: string, after: string, writing: Writing): boolean {
  if (writing === 'en' && MAY_END.test(before)) return !/^ \p{Lu}/u.test(after)
  return ABBREVIATION.test(before)
}

function* sentencesOf(text: string, writing: Writing): Generator<string> {
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const wide = '。！？'.includes(text.charAt(i))
    if (!wide && !'.!?'.includes(text.charAt(i))) continue
    let end = i + 1
    while (end < text.length && '。！？.!?'.includes(text.charAt(end))) end++
    const mark = end
    while (end < text.length && CLOSERS.includes(text.charAt(end))) end++
    const quoted = writing === 'ja' && end > mark && GOES_ON.test(text.slice(end, end + 3))
    const over = !quoted && (wide || end === text.length || text.charAt(end) === ' ')
    if (over && !(text.charAt(i) === '.' && isShort(text.slice(start, i), text.slice(end, end + 2), writing))) {
      yield text.slice(start, end).trim()
      start = end
    }
    i = end - 1
  }
  const rest = text.slice(start).trim()
  if (rest) yield rest
}

const join = (before: string, after: string): string => (!before || /[，。！？：；、」』”）】…]$/.test(before) ? before + after : `${before} ${after}`)

function cut(text: string): string {
  const chars = Array.from(text)
  return chars.length > MAX_CHARS ? `${chars.slice(0, MAX_CHARS - 1).join('').trimEnd()}…` : text
}

/** A sentence that ends in a colon without what only announces the rest; empty unless it tells a result itself. */
function withoutAnnouncement(sentence: string, { announces: starts, announcing, result }: Rules): string {
  if (!/[:：]$/.test(sentence)) return sentence
  if (starts.test(sentence)) return ''
  const clauses = sentence.slice(0, -1).split(/([，,；;])/)
  let count = clauses.length
  const announces = (clause = '') => starts.test(clause.trim()) || announcing.test(clause.trim())
  while (count > 0 && announces(clauses[count - 1])) count -= 2
  const rest = clauses.slice(0, Math.max(0, count)).join('').trim()
  return result.test(rest) ? rest : ''
}

/** The first sentence that tells a person something, without any Markdown; empty when there is no text at all. */
export function briefOf(markdown: string): Line {
  const writing = writingOf(markdown)
  const rules = RULES[writing]
  let brief = ''
  const otherwise: { announcement?: string; heading?: string; table?: string; pasted?: Pasted } = {}
  for (const block of blocksOf(markdown, writing)) {
    if (block.kind === 'pasted') {
      otherwise.pasted ??= block.what
      continue
    }
    const { kind, text } = block
    if (kind === 'heading') otherwise.heading ||= text.replace(rules.label, '') || text
    else if (kind === 'table') otherwise.table ||= text
    else {
      const words = brief ? text : text.replace(rules.label, '')
      // Chinese goes without this, as it always did.
      if (!words && writing !== 'zh') otherwise.announcement ||= text
      for (const sentence of sentencesOf(words, writing)) {
        const telling = rules.courtesy?.test(sentence) ? '' : withoutAnnouncement(sentence, rules)
        if (!telling) otherwise.announcement ||= sentence
        brief = join(brief, telling)
        if (rules.teaser?.test(sentence)) continue
        if (rules.size(brief) >= (telling === sentence ? rules.enough.whole : rules.enough.rest)) return cut(brief)
      }
    }
  }
  const words = brief || otherwise.announcement || otherwise.heading || otherwise.table
  return words ? cut(words) : otherwise.pasted ? { type: otherwise.pasted } : ''
}
