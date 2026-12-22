import type { Bot, BotKey, Card, ConversationList, Line, Message, Relayed, Titled } from '../protocol.ts'
import { aroundName, language, say } from './language.ts'
import { isGroup, owes, topicCard, type Needs, type Room } from './rooms.ts'
import { shorten } from './tokens.ts'

/** Everybody who has a name: the bots, and the owner of the computer. */
export type People = Pick<ConversationList, 'bots' | 'owner'>

export const botOf = ({ bots }: People, key: BotKey): Bot => bots[key] ?? { name: say('deletedBot'), host: null, avatarVersion: null }

export const ownerOf = ({ owner }: People): string => owner ?? say('owner')

/** Null is the owner of the computer. To the bot whose messenger this is, that is somebody else. */
export const speakerOf = (from: BotKey | null, people: People): string => (from === null ? ownerOf(people) : botOf(people, from).name)

/** Everybody but the bot whose messenger this is. */
export const teammatesOf = (members: readonly BotKey[], me: BotKey): BotKey[] => members.filter((key) => key !== me)

/** A topic is named by its card. Any other group says how many it has: "me" and the owner included. */
export function titleOf(room: Room, me: BotKey, people: People): { readonly names: string; readonly total: string } {
  const card = topicCard(room)
  if (card) return { names: shortLine(card.title, people), total: '' }
  const names = teammatesOf(room.members, me).map((key) => botOf(people, key).name)
  return { names: names.join(say('comma')), total: isGroup(room) ? say('total', { count: room.members.length + 1 }) : '' }
}

/** As long as the worker lets a line get. */
const MAX_CHARS = 140
/** Text after one of these needs no space. */
const WIDE = /[，。！？：；、」』”）】…]$/

export const imagesOf = (names: readonly string[], between: string): string => names.map((name) => say('image', { name }).trim()).join(between)

/** The one line that something is shown as, in the words of whoever wrote it or else in the panel's. */
export function lineOf(line: Line | Titled | Relayed, people: People): string {
  if (typeof line === 'string') return line
  switch (line.type) {
    case 'images': {
      const chars = Array.from(imagesOf(line.names, ' '))
      return chars.length > MAX_CHARS ? `${chars.slice(0, MAX_CHARS - 1).join('').trimEnd()}…` : chars.join('')
    }
    case 'titled': {
      const [subject, words] = [lineOf(line.subject, people), lineOf(line.words, people)]
      if (/\p{P}$/u.test(subject)) return WIDE.test(subject) ? subject + words : `${subject} ${words}`
      return say('titled', { subject, words })
    }
    case 'relayed': {
      const { by, words } = line
      const who = ownerOf(people)
      return by === null ? say('relayed', { who, words }) : say('relayedBy', { who, by, words })
    }
    default:
      return say(line.type)
  }
}

/** A line as it is shown, without what only machines read in it. */
export const shortLine = (line: Line | Titled | Relayed, people: People): string => shorten(lineOf(line, people), (bot) => people.bots[bot]?.name ?? null)

/** The one line a message is shown as; says where the text is when there is none to show. */
export function wordsOf(message: Message, host: string | null, people: People): string {
  if (message.brief !== null) return shortLine(message.brief, people)
  const isReply = message.kind === 'reply'
  if (message.text !== 'remote') return say(isReply ? 'repliedGone' : 'textGone')
  return say(isReply ? 'repliedOnHost' : 'textOnHost', { host: host ?? say('otherComputer') })
}

/** The line under a teammate's name. What that teammate said stands alone; anybody else needs a name. */
export function previewOf(room: Room, me: BotKey, people: People): string {
  const { last, host } = room
  const words = last.brief === null && last.replyTo ? say('repliedTo', { line: shortLine(last.replyTo.brief, people) }) : wordsOf(last, host, people)
  if (last.from === me) return say('says', { who: say('me'), words })
  return isGroup(room) || last.from === null ? say('says', { who: speakerOf(last.from, people), words }) : words
}

/** What a card asks the owner, as far as the list knows; a card that asks without words still asks. */
export const askedBy = (id: string, needs: Needs, people: People): string | null =>
  Object.hasOwn(needs, id) ? shortLine(needs[id] ?? say('needsYou'), people) : null

/** While the list says that a card asks, it does, even if the card itself has no words for it. */
export const questionsOn = (asks: string | null, questions: readonly string[]): readonly string[] =>
  questions.length === 0 && asks !== null ? [asks] : questions

/** How far a small card is: not read yet, read, gone for good, or out of reach. */
export type Reading = 'first' | 'read' | 'gone' | 'away'

/** Where a small card leads: the label of its button, or else why there is none, if that needs saying. */
export function wayOn(reading: Reading, { questions, canOpen }: Card, host: string | null): { readonly go: string | null; readonly why: string } {
  const asked = questions.length > 0
  if (reading === 'away') return { go: null, why: host === null ? '' : say('hostAway', { host }) }
  if (reading !== 'read') return { go: null, why: '' }
  if (canOpen) return { go: say(asked ? 'toAnswer' : 'toItem'), why: '' }
  if (!asked) return { go: null, why: '' }
  return { go: null, why: host === null ? say('itemHasNoChat') : say('botNotFound', { host }) }
}

/** Whether the only teammate's name has already said which computer that is. */
export const isTeammatesHost = (host: string | null, { members }: Room, me: BotKey, people: People): boolean =>
  host !== null && !isGroup({ members }) && teammatesOf(members, me).some((key) => botOf(people, key).host === host)

/** The second line of a row with a card that waits for the owner: what the one that asked last asks, else its title. */
export function neededIn(room: Room, needs: Needs, people: People): string | null {
  const [id] = room.asking
  if (id === undefined) return null
  const words = needs[id] ?? [topicCard(room), room.last.card].find((card) => card?.id === id)?.title
  return words === undefined ? say('needsYou') : say('needsYouFor', { words: shortLine(words, people) })
}

/** Three parts where there is a name, which is the only one that may be cut short. */
export type Pending = string | readonly [before: string, name: string, after: string]

/** Who owes whom an answer. Between two others it takes a name to say so. */
export function pendingOf({ from, to, pending }: Message, me: BotKey, people: People): Pending | null {
  if (pending === null || to === null) return null
  const waiting = pending === 'waiting'
  if (to === me) return say(waiting ? 'iOwe' : 'iNeverReplied')
  if (from === me) return say(waiting ? 'noReplyYet' : 'noReply')
  const { name } = botOf(people, to)
  const [before, after] = aroundName(waiting ? 'waitingFor' : 'neverReplied')
  return [before, name, after]
}

/** What a row says about it: that "I" owe an answer, else what the last message waits for. */
export const pendingIn = (room: Room, me: BotKey, people: People): Pending | null =>
  owes(room, me) ? say('iOwe') : pendingOf(room.last, me, people)

/** In Chinese "乙的聊天", but "Dr. 甲 的聊天": a name with Latin letters in it stands apart from what comes after it. */
export const chatOf = (name: string): string => say('chatOf', { name: language() === 'zh' && /[A-Za-z0-9]/.test(name) ? `${name} ` : name })
