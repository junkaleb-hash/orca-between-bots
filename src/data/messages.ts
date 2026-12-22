// Says what the panel is told about a message, from its item and whatever is known of its text.
import type { Conversation, Line, Message, Titled } from '../protocol.ts'
import type { Item, RemoteRef, Thread } from './conversations.ts'
import type { Briefs } from './mailroom.ts'
import type { RemoteTexts } from './remote.ts'

/** The text's place on a paired computer, as long as it is only there. */
export function awaited(item: Item, remote: RemoteTexts): RemoteRef | null {
  return item.source.in === 'remote' && remote.get(item.source.ref) === undefined ? item.source.ref : null
}

/** What tells a letter from another with the same subject is how its text begins. */
const withWords = (subject: Line, words: Line): Line | Titled => (words === '' || words === subject ? subject : { type: 'titled', subject, words })

function textOf({ subject, isNamesake, source }: Item, briefs: Briefs, remote: RemoteTexts): Pick<Message, 'brief' | 'text'> {
  const here = (words: Line) => ({ brief: subject === null ? words || { type: 'empty' } : isNamesake ? withWords(subject, words) : subject, text: 'here' }) as const
  if (source.in === 'memory') return here(source.brief)
  if (source.in === 'nowhere') return { brief: subject, text: 'lost' }
  if (source.in === 'remote') {
    const text = remote.get(source.ref)
    return text ? here(text.brief) : { brief: subject, text: text === null ? 'lost' : 'remote' }
  }
  const brief = briefs.get(source.seq)
  if (subject !== null) return here(brief ?? '')
  // Orca clears old mail now and then, so a text may be gone although its message was just listed.
  return brief === undefined ? { brief: null, text: 'lost' } : here(brief)
}

export function toMessage(item: Item, briefs: Briefs, remote: RemoteTexts): Message {
  const { id, from, to, kind, at, replyTo, pending, card } = item
  return { id, from, to, kind, at, replyTo, pending, card, ...textOf(item, briefs, remote) }
}

/** `asking` has the ids of all cards that ask, the one that asked last first. */
export function toConversation({ id, members, items, waitingFor, cards, away }: Thread, briefs: Briefs, remote: RemoteTexts, asking: readonly string[]): Conversation {
  const last = items.at(-1) ?? items[0]
  const missing = away.filter((ref) => remote.get(ref) === undefined)
  return {
    id,
    members,
    last: toMessage(last, briefs, remote),
    count: items.length,
    waitingFor,
    asking: asking.filter((card) => cards.has(card)),
    host: missing.at(-1)?.mailbox.host ?? null
  }
}
