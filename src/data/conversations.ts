// Sorts letters and posts into conversations, one for each set of participants. Pure.
import type { BotKey, CardRef, Line, Message } from '../protocol.ts'
import { digest } from './digest.ts'
import type { Post, Room, Spoken } from './groups.ts'
import type { Letter, Mailbox, Side } from './letters.ts'

/** A text that only a paired computer has. */
export type RemoteRef = {
  readonly letter: string
  readonly what: 'letter' | 'answer'
  readonly mailbox: Mailbox
  readonly at: number
  /** Another number means that a text the paired computer did not have may be there by now. */
  readonly version: number
}
type Source =
  | { readonly in: 'mail'; readonly seq: number }
  | ({ readonly in: 'memory' } & Spoken)
  | { readonly in: 'remote'; readonly ref: RemoteRef }
  | { readonly in: 'nowhere' }

/** A message with everything about it except what has to be read from its text. */
export type Item = Pick<Message, 'id' | 'from' | 'to' | 'kind' | 'at' | 'replyTo' | 'pending' | 'card'> & {
  /** Orders messages of the same second. */
  readonly seq: number
  /** A letter's subject; null for what has none. */
  readonly subject: Line | null
  /** Another letter of this sender in the same conversation has the same subject. */
  readonly isNamesake: boolean
  readonly source: Source
  /** Chats on this computer, the one where the work happened first. */
  readonly chats: readonly { readonly id: string; readonly bot: BotKey }[]
}
export type Thread = {
  readonly id: string
  readonly members: readonly BotKey[]
  readonly items: readonly [Item, ...Item[]]
  readonly waitingFor: readonly BotKey[]
  /** The ids of all cards that its items are about. */
  readonly cards: ReadonlySet<string>
  /** The texts of its items that are not here. */
  readonly away: readonly RemoteRef[]
}
export type TopicThread = Thread & { readonly card: CardRef }

const idOf = (members: readonly BotKey[]): string => digest([...members].sort())

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
const compareItems = (a: Item, b: Item): number => a.at - b.at || a.seq - b.seq || compareText(a.id, b.id)

function itemsOf(letter: Letter, card: CardRef | null): Item[] {
  const { missing, from, to, replies } = letter
  const subject = letter.subject.replace(/\s+/g, ' ').trim() || ({ type: 'untitled' } as const)
  const chats = [to, from].flatMap(({ bot, host, chat }: Side) => (chat !== null && host === null ? [{ id: chat, bot }] : []))
  const absent = (what: 'letter' | 'answer'): Source | null => {
    if (missing?.what !== what) return null
    if (!missing.mailbox) return { in: 'nowhere' }
    return { in: 'remote', ref: { letter: letter.id, what, mailbox: missing.mailbox, at: missing.at, version: replies.length } }
  }
  const unanswered = letter.kind === 'question' && replies.length === 0 && missing?.what !== 'answer'
  const reply = { from: to.bot, to: from.bot, card, kind: 'reply', replyTo: { id: letter.id, brief: subject }, pending: null, subject: null, isNamesake: false, chats } as const
  const missingAnswer = absent('answer')
  return [
    {
      id: letter.id,
      from: from.bot,
      to: to.bot,
      card,
      kind: letter.kind,
      at: letter.at,
      seq: letter.seq,
      replyTo: null,
      pending: unanswered ? (letter.closed ? 'unanswered' : 'waiting') : null,
      subject,
      isNamesake: false,
      source: absent('letter') ?? { in: 'mail', seq: letter.seq },
      chats
    },
    // A letter always precedes its answers, whatever the clocks said.
    ...replies.map(({ id, seq, at }): Item => ({ ...reply, id, seq, at: Math.max(at, letter.at), source: { in: 'mail', seq } })),
    ...(missingAnswer && missing
      ? [{ ...reply, id: `${letter.id}:answer`, seq: letter.seq + 0.5, at: Math.max(missing.at, letter.at), source: missingAnswer }]
      : [])
  ]
}

const itemOf = ({ id, seq, at, from, text, chat }: Post): Item => ({
  id,
  from,
  to: null,
  card: null,
  kind: 'post',
  at,
  seq,
  replyTo: null,
  pending: null,
  subject: null,
  isNamesake: false,
  source: 'mail' in text ? { in: 'mail', seq: text.mail } : { in: 'memory', ...text },
  chats: from !== null && chat !== null ? [{ id: chat, bot: from }] : []
})

/** Sorts the messages of each, and puts the one with the newest message first. */
function inOrder<Unsorted extends Pick<Thread, 'id' | 'members'> & { readonly items: Item[] }>(threads: readonly Unsorted[]): (Unsorted & Thread)[] {
  return threads
    .flatMap((thread) => {
      const [first, ...rest] = thread.items.sort(compareItems)
      if (!first) return []
      const items: [Item, ...Item[]] = [first, ...rest]
      const members = [...thread.members].sort(compareText)
      const asked = new Set(items.flatMap(({ pending, to }) => (pending === 'waiting' && to !== null ? [to] : [])))
      const away = items.flatMap(({ source }) => (source.in === 'remote' ? [source.ref] : []))
      const cards = new Set(items.flatMap(({ card }) => card?.id ?? []))
      return [{ last: rest.at(-1) ?? first, thread: { ...thread, members, items, waitingFor: members.filter((bot) => asked.has(bot)), cards, away } }]
    })
    .sort((a, b) => compareItems(b.last, a.last) || compareText(a.thread.id, b.thread.id))
    .map(({ thread }) => thread)
}

function markNamesakes(items: readonly Item[]): Item[] {
  const keyOf = ({ from, subject }: Item): string | null => (subject === null ? null : JSON.stringify([from, subject]))
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const key of items.map(keyOf)) {
    if (key === null) continue
    if (seen.has(key)) repeated.add(key)
    seen.add(key)
  }
  return items.map((item) => (repeated.has(keyOf(item) ?? '') ? { ...item, isNamesake: true } : item))
}

export function buildThreads(
  letters: readonly Letter[],
  said: readonly { readonly room: Room; readonly posts: readonly Post[] }[],
  isGone: (bot: BotKey) => boolean,
  cards: ReadonlyMap<string, CardRef>
): Thread[] {
  const groups = new Map<string, { members: ReadonlySet<BotKey>; items: Item[] }>()
  const add = (members: ReadonlySet<BotKey>, items: readonly Item[]) => {
    const key = [...members].sort().join('\n')
    const group = groups.get(key) ?? { members, items: [] }
    group.items.push(...items)
    groups.set(key, group)
  }
  for (const letter of letters) {
    const pair = new Set([letter.from.bot, letter.to.bot])
    // In a group, what a deleted bot wrote stays, as the others are still there to read it.
    const members = letter.room?.members ?? pair
    if (pair.size < 2 || [...members].some(isGone)) continue
    add(members, itemsOf(letter, cards.get(letter.id) ?? null))
  }
  for (const { room, posts } of said) add(room.members, posts.map(itemOf))

  return inOrder([...groups.values()].map(({ members, items }) => ({ id: idOf([...members]), members: [...members], items: markNamesakes(items) })))
}

/** What at least three bots wrote about one card. The messages are those of the conversations. */
export function buildTopics(threads: readonly Thread[]): TopicThread[] {
  const topics = new Map<string, { id: string; card: CardRef; members: Set<BotKey>; items: Item[] }>()
  for (const item of threads.flatMap(({ items }) => items)) {
    const { card, from, to } = item
    if (!card) continue
    const topic = topics.get(card.id) ?? { id: digest(['topic', card.id]), card, members: new Set(), items: [] }
    for (const bot of [from, to]) if (bot !== null) topic.members.add(bot)
    topic.items.push(item)
    topics.set(card.id, topic)
  }
  return inOrder([...topics.values()].filter(({ members }) => members.size >= 3).map((topic) => ({ ...topic, members: [...topic.members] })))
}
