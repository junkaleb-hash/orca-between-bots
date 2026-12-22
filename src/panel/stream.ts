// What a conversation looks like, as plain data: which messages, and what stands around each.
import type { BotKey, CardRef, Line, Message, MessagePage } from '../protocol.ts'
import { say } from './language.ts'
import { pendingOf, type Pending, type People } from './names.ts'
import { isGroup, topicCard, type Room } from './rooms.ts'
import { needsStamp, stampTime } from './time.ts'

/** The number of a card beside a bubble; `again` when the message right above has the same one, `asks` while the card waits for the owner. */
export type Numbered = { readonly card: CardRef; readonly again: boolean; readonly asks: boolean }

export type Item = {
  readonly message: Message
  readonly side: 'left' | 'right'
  /** Written in the middle above the message; null when the time before it still holds. */
  readonly stamp: string | null
  /** Follows a message of the same speaker: stands closer to it, and needs no name. */
  readonly run: boolean
  /** Whether the bubble says whose it is. The sides do between two bots, until the owner joins in. */
  readonly named: boolean
  /** What a reply answers, when that is not plain from the message right above. */
  readonly quote: Line | null
  readonly pending: Pending | null
  readonly number: Numbered | null
  /** Whom it is for, where that is not plain from there being only two. */
  readonly to: BotKey | null
}

/** Every message about a card shows its number, the first of several in a row as the one to notice; in a topic the title does. */
export const numberBeside = ({ card }: Message, above: Message | undefined, room: Room): Numbered | null =>
  card && !topicCard(room) ? { card, again: above?.card?.id === card.id, asks: room.asking.includes(card.id) } : null

export function layOut({ messages, hasOlder }: MessagePage, room: Room, me: BotKey, people: People, now: number): Item[] {
  const group = isGroup(room)
  const items: Item[] = []
  for (const message of messages) {
    const above = items.at(-1)
    const before = above?.message
    const time = !before || needsStamp(before.at, message.at) ? stampTime(message.at, now) : null
    const stamp = !before && !hasOlder ? say('startsHere', { time: stampTime(message.at, now) }) : time
    const run = before?.from === message.from && stamp === null
    const { replyTo } = message
    // A second answer to the same letter reads on from the first.
    const plain = !replyTo || before?.id === replyTo.id || (run && before?.replyTo?.id === replyTo.id)
    items.push({
      message,
      side: message.from === me ? 'right' : 'left',
      stamp,
      run,
      named: !run && message.from !== me && (group || message.from === null),
      quote: plain ? null : replyTo.brief,
      pending: pendingOf(message, me, people),
      number: numberBeside(message, before, room),
      to: group ? message.to : null
    })
  }
  return items
}

/**
 * A fresh read of the newest messages over what is already here. Older pages stay, unless so much
 * is new that a gap would open between the two.
 */
export function mergeNewest(known: MessagePage, page: MessagePage): MessagePage {
  const first = page.messages[0]
  const at = known.messages.findIndex((message) => message.id === first?.id)
  return at > 0 ? { messages: [...known.messages.slice(0, at), ...page.messages], hasOlder: known.hasOlder } : page
}

/** The page before the message `before`; the answer is out of date when that is no longer the first. */
export function mergeOlder(known: MessagePage, page: MessagePage, before: string): MessagePage {
  if (known.messages[0]?.id !== before) return known
  const here = new Set(known.messages.map((message) => message.id))
  return { messages: [...page.messages.filter((message) => !here.has(message.id)), ...known.messages], hasOlder: page.hasOlder }
}

/** Messages after the last one that was here before. */
export function arrivals(before: readonly Message[], after: readonly Message[]): Message[] {
  const known = new Set(before.map((message) => message.id))
  let from = after.length
  while (from > 0 && !known.has(after[from - 1]?.id ?? '')) from -= 1
  return after.slice(from)
}
