// Reads what `orca bot item show` says about one card, as the little of it that a panel shows.
import type { Card, Line, Relayed } from '../protocol.ts'
import { briefOf, plain } from './brief.ts'
import { resultOf } from './orca-cli.ts'
import { writingOf } from './writing.ts'

type Json = Readonly<Record<string, unknown>>
const objectOf = (value: unknown): Json => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {})
const listOf = (value: unknown): Json[] => (Array.isArray(value) ? value.map(objectOf) : [])
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '')

/** What a bot said in this event, without the question that came with it. */
function saidIn({ kind, data }: Json): string {
  const { text, ask, note } = objectOf(data)
  if (kind === 'status') return textOf(note)
  if (kind !== 'commented') return ''
  return ask ? textOf(objectOf(ask)['context']) : textOf(text)
}

/** How Orca's bots begin when they pass on what the owner told them in a chat. */
const RELAYED = /^\s*You said in chat\s*(?:[（(]((?:[^（()）]|[（(][^（()）]*[）)])*)[）)])?\s*(?:[:：]\s*|(?=「))/i

/** The same in the other languages. Read only where nothing is Chinese, whose rule stands above. */
const RELAYED_ELSE =
  /^\s*(?:You (?:said|told me|wrote|answered|replied|decided) in (?:(?:the|our|this) )?chat|チャットで(?:(?:の)?(?:ご)?(?:発言|指示|返事|回答|連絡)|(?:言われた|言っていた|おっしゃっていた|聞いた)(?:こと|内容)))\s*(?:[（(]((?:[^（()）]|[（(][^（()）]*[）)])*)[）)])?\s*(?:[:：]\s*|(?=「))/i

/**
 * A brief of what a bot says on a card, with the owner's words told apart. In Chinese the lead takes
 * up its room here, as it does on the card: it counts toward how long a brief is, and when it is enough.
 */
function saidOn(text: string, owner: string | null): Line | Relayed {
  const isChinese = writingOf(text) === 'zh'
  const start = (isChinese ? RELAYED : RELAYED_ELSE).exec(text)
  if (!start) return briefOf(text)
  const by = plain(start[1] ?? '') || null
  if (!isChinese) {
    const words = briefOf(text.slice(start[0].length))
    return typeof words === 'string' ? { type: 'relayed', by, words } : words
  }
  const lead = plain(`${owner ?? '主人'} 说${by === null ? '' : `（${by}）`}：`)
  const brief = briefOf(lead + text.slice(start[0].length))
  if (typeof brief !== 'string') return brief
  if (brief.startsWith(lead)) return { type: 'relayed', by, words: brief.slice(lead.length) }
  // Its own words were too far off, or better ones came later.
  return lead.startsWith(brief.replace(/…$/, '')) ? { type: 'relayed', by, words: '' } : brief
}

/** What a card asks, as `orca bot item` has its `question`. */
export function questionsOf(question: unknown): string[] {
  const { decisions, gist } = objectOf(question)
  const asked = listOf(decisions).map((decision) => plain(textOf(decision['question']))).filter(Boolean)
  const short = plain(textOf(gist))
  return asked.length > 0 ? asked : short ? [short] : []
}

/** The first thing asked in the event that a question is kept in; null when it has no words. */
export function questionIn(data: string): Line | null {
  let parsed: unknown = null
  try {
    parsed = JSON.parse(data)
  } catch {
    // Then nobody can say what it asks, only that it does.
  }
  const { text, ask } = objectOf(parsed)
  const [first] = listOf(objectOf(ask)['questions']).map(({ prompt }) => plain(textOf(prompt))).filter(Boolean)
  return first ?? (briefOf(textOf(text)) || null)
}

const MAX_CALLS = 10
/** How far back to look for a bot's words, in events of the whole computer. */
const LOOK_BACK = [200, 2_200]

type Page = { readonly item: Json; readonly events: readonly Json[]; readonly hasMore: boolean }
type Shown = Omit<Card, 'canOpen'> & { readonly owner: string | null }
type IsHidden = (bot: string) => boolean

const numberOf = (event: unknown): number | null => {
  const digits = /^e(\d+)$/.exec(textOf(event))?.[1]
  return digits === undefined ? null : Number(digits)
}

function parsePage(output: string): Page {
  const { item: shown, events, nextCursor } = resultOf(output)
  const item = objectOf(shown)
  if (typeof item['number'] !== 'number') throw new Error('not an item as `orca bot item show` prints it')
  return { item, events: listOf(events), hasMore: Boolean(nextCursor) }
}

/** The first sentence of the latest thing a bot said; empty when none said anything. */
function latestWords(events: readonly Json[], owner: string | null, isHidden: IsHidden): Line | Relayed {
  const said = events
    .filter(({ actor }) => objectOf(actor)['kind'] === 'bot' && !isHidden(textOf(objectOf(actor)['botId'])))
    .sort((a, b) => Number(b['at']) - Number(a['at']))
  let words: Line | Relayed = ''
  for (const event of said) words ||= saidOn(saidIn(event), owner)
  return words
}

/**
 * Reads a card with as few calls as its latest words need, as each call has only the oldest events
 * after the one it is given. `isHidden` says whose words to leave out, by the bot's id; the answer
 * takes it once more, for what changed meanwhile. `owner` is what the computer's owner is called.
 * Rejects unless it is about a card.
 */
export async function readCard(show: (after: string | null) => Promise<string>, owner: string | null, isHidden: IsHidden): Promise<(isHidden: IsHidden) => Shown> {
  const { item, events: oldest, hasMore } = parsePage(await show(null))
  const question = objectOf(item['question'])
  const closing = saidOn(textOf(item['closeNote']), owner)
  const events = [...oldest]
  const endOf = (page: readonly Json[]): number | null => numberOf(page.at(-1)?.['id'])
  const start = endOf(oldest)
  if (hasMore && !closing && start !== null) {
    const [asked, last] = [numberOf(question['eventId']), numberOf(item['lastEventId'])]
    const starts = [asked === null ? null : asked - 1, ...LOOK_BACK.map((back) => (last === null ? null : last - back))]
    let calls = 1
    // Everything from here on is known, and has no words of a bot.
    let end = Infinity
    for (const wanted of [...starts.flatMap((one) => one ?? []), start]) {
      const newer: Json[] = []
      let after = Math.max(wanted, start)
      const from = after
      while (after < end && calls < MAX_CALLS) {
        const page = parsePage(await show(`e${after}`))
        calls += 1
        newer.push(...page.events)
        const next = endOf(page.events)
        if (!page.hasMore || next === null || next <= after) break
        after = next
      }
      events.push(...newer)
      if (latestWords(newer, owner, isHidden) || calls >= MAX_CALLS) break
      end = Math.min(end, from)
    }
  }
  return (isHiddenNow) => ({
    note: closing || latestWords(events, owner, isHiddenNow) || null,
    questions: questionsOf(question),
    owner: textOf(objectOf(item['owner'])['botId']) || null
  })
}
