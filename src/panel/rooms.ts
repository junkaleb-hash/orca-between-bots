// What "I" can open: the teammates I write with, and the groups I am in.
import type { BotKey, CardRef, Conversation, ConversationList, Topic } from '../protocol.ts'

export type Room = Conversation | Topic
export type Tab = 'teammates' | 'groups'
export type Rooms = Readonly<Record<Tab, readonly Room[]>>

export const NO_ROOMS: Rooms = { teammates: [], groups: [] }

/** The card a group came together over; null for a pair, and for a group chat somebody set up. */
export const topicCard = (room: Room): CardRef | null => ('card' in room ? room.card : null)

/** What the cards that wait for the computer's owner ask, by card; null for one that asks without words. */
export type Needs = ConversationList['asking']

/** Whether a card that somebody in there talked about waits for the owner. */
export const asks = ({ asking }: Room): boolean => asking.length > 0

export const isGroup = ({ members }: Pick<Room, 'members'>): boolean => members.length > 2

/** Whether somebody still waits for my answer there, however much has been said since. */
export const owes = ({ waitingFor }: Room, me: BotKey): boolean => waitingFor.includes(me)

/** Each with the newest message first. A group chat of Orca's own is one like any other. */
export function roomsOf({ conversations, topics }: Pick<ConversationList, 'conversations' | 'topics'>, me: BotKey): Rooms {
  const mine = [...conversations, ...topics].filter(({ members }) => members.includes(me)).sort((a, b) => b.last.at - a.last.at)
  return { teammates: mine.filter((room) => !isGroup(room)), groups: mine.filter(isGroup) }
}

/** The tab a list opens on: the one looked at last, unless there is nothing in it. */
export function tabOf(rooms: Rooms, last: Tab | undefined): Tab {
  const wanted = last ?? 'teammates'
  const other = wanted === 'teammates' ? 'groups' : 'teammates'
  return rooms[wanted].length === 0 && rooms[other].length > 0 ? other : wanted
}

/** The group that the small card of `card` leads to, unless the reader is in it already. */
export const groupFor = (rooms: Rooms, card: CardRef, here: Room): Room | null =>
  topicCard(here)?.id === card.id ? null : (rooms.groups.find((room) => topicCard(room)?.id === card.id) ?? null)
