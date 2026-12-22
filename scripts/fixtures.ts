// A made-up team running a made-up plant-care app: who is there, and who wrote when. What they say
// stands in stories/, once for each language; `?lang=` picks one.
import { briefOf } from '../src/data/brief.ts'
import type { Bot, BotKey, Card, CardRef, Conversation, ConversationList, Message, MessagePage, MessageText, Topic } from '../src/protocol.ts'
import { en } from './stories/en.ts'
import { ja } from './stories/ja.ts'
import { CHATS, JUNIPER, type BotId, type CardId, type Said, type StoryId, type Telling } from './stories/telling.ts'
import { zh } from './stories/zh.ts'

const TELLINGS: Readonly<Record<string, Telling>> = { en, ja, zh }
const LOCALES: Readonly<Record<string, string>> = { en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' }

const asked = new URLSearchParams(globalThis.location?.search ?? '').get('lang') ?? 'zh'
const lang = Object.hasOwn(TELLINGS, asked) ? asked : 'zh'
const told = TELLINGS[lang] ?? zh
/** The language that Orca itself is in. */
export const LOCALE = LOCALES[lang] ?? 'zh-CN'

/** Wednesday 18 March 2026, 17:20 local time: the preview's "now". */
export const NOW = new Date(2026, 2, 18, 17, 20, 8).getTime()

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/**
 * The pictures of scripts/faces/ by name. The frame may not load files, so harness.mjs writes them into
 * the page. The public repository is without that folder; every bot then has its letter.
 */
const FACES = JSON.parse(document.querySelector('#faces')?.textContent ?? '{}') as Readonly<Record<string, string>>

/** Which of them a bot has, and the paired computer it lives on. Two that meet never look the same. */
const LOOKS: Readonly<Record<BotId, readonly [face: number | null, host?: string]>> = {
  qinghe: [1],
  shiliu: [2],
  yunque: [3],
  modou: [4],
  [JUNIPER]: [5],
  haita: [6],
  captain: [7],
  yantai: [3],
  lead: [1],
  moss: [8],
  fern: [2],
  huanpen: [null],
  // Two bots of the same short name, so both keep their whole one.
  xiaoman1: [1],
  xiaoman2: [null],
  dengta: [8, 'harbor'],
  xinge: [7, 'attic'],
  // As long as they come; everything about it is in `EXTREME`.
  longest: [4],
  // Nobody has written to these yet.
  xinmiao: [6],
  dukou: [2, 'harbor'],
  fengling: [5]
}

export const bots: Readonly<Record<BotKey, Bot>> = Object.fromEntries(
  Object.entries(LOOKS).map(([key, [face, host = null]]): [BotKey, Bot] => [key, { name: told.bots[key as BotId], host, avatarVersion: Object.hasOwn(FACES, `face-${face}`) ? `face-${face}` : null }])
)

export const OWNER = 'Rowan'

/** What Orca calls the workspaces in its sidebar. One hides a bot; `plain` belongs to none. */
const HIDDEN = 'folder:hidden'
const NEWEST = 'folder:fengling'
export const homes: Readonly<Record<string, BotKey | null>> = {
  ...Object.fromEntries(Object.keys(bots).map((key) => [`folder:${key}`, key])),
  [HIDDEN]: null
}
/** The bot made last is missing from a list that was read before it. */
export const homesBefore = Object.fromEntries(Object.entries(homes).filter(([home]) => home !== NEWEST))

export function avatarOf(key: BotKey): { version: string; dataUrl: string; tile: string | null } | null {
  const version = bots[key]?.avatarVersion
  const dataUrl = version && FACES[version]
  return dataUrl ? { version, dataUrl, tile: null } : null
}

/** Two computers, so two cards number 31. */
const NUMBERS: Readonly<Record<CardId, readonly [number: number, host?: string]>> = {
  startup: [7],
  release: [31],
  soil: [67],
  push: [205],
  database: [1204],
  cert: [31, 'harbor'],
  probe: [29, 'harbor'],
  disk: [58, 'harbor'],
  thumbs: [61, 'harbor'],
  skipped: [90],
  letters: [12, 'attic'],
  icon: [118],
  extreme: [10482]
}
const CARDS = Object.fromEntries(
  Object.entries(NUMBERS).map(([id, [number, host = null]]): [string, CardRef] => [id, { id, number, host, title: told.cards[id as CardId] }])
) as Readonly<Record<CardId, CardRef>>

/**
 * Those that wait for the owner, the one that asked last first. What each asks is the first of its
 * questions; `startup` asks without words.
 */
const NEEDY = ['push', 'startup', 'database', 'extreme', 'icon', 'cert', 'thumbs', 'disk', 'skipped'] as const
/** The bot of `disk` is gone from its computer, and `skipped` has no chat. */
const CLOSED: readonly string[] = ['disk', 'skipped']

const standing = (id: string): Card | null => {
  const card = Object.hasOwn(told.standing, id) ? told.standing[id as keyof Telling['standing']] : null
  return card && { ...card, canOpen: !CLOSED.includes(id) }
}

const answered = new Set<string>()
/** As when the owner answers a card in Orca; a second time, it asks again. */
export function answerCard(id: string): void {
  if (!answered.delete(id)) answered.add(id)
}

/** Null when nobody has the card any more, like `soil`, which has just been deleted; 'unreachable' when its computer does not answer. */
export function cardOf(id: string): Card | 'unreachable' | null {
  if (id === 'letters') return 'unreachable'
  const card = standing(id)
  return card && answered.has(id) ? { ...card, note: told.answered, questions: [] } : card
}

/** Cards that can be read, but whose computer no longer answers when they are to be opened. */
export const UNOPENABLE: ReadonlySet<string> = new Set(['thumbs'])

export const isRemote = (id: string): boolean => Object.values(CARDS).some((card) => card.id === id && card.host !== null)

export const asking = (): ConversationList['asking'] =>
  Object.fromEntries(NEEDY.filter((id) => !answered.has(id)).map((id) => [id, told.standing[id].questions[0] ?? null]))

/** When something was said, by whom, and what became of it. */
type Beat = {
  readonly from: BotKey | null
  readonly at: number
  readonly kind?: Message['kind']
  /** Only for lines the preview or another line points at. */
  readonly id?: string
  /** The letter this answers; the latest one from somebody else when left out. */
  readonly answers?: string
  readonly pending?: Message['pending']
  readonly text?: Message['text']
  /** Of a letter; its answers have the same one. */
  readonly card?: CardId
  /** Only for a letter in a group chat; between two bots it is the other one. */
  readonly to?: BotKey
}
type Line = Beat & { readonly said: Said }

type Story = { readonly id: string; readonly members: readonly BotKey[]; readonly lines: readonly Line[]; readonly host?: string }

const on = (month: number, day: number, hour: number, minute: number): number => new Date(2026, month - 1, day, hour, minute).getTime()
const today = (hour: number, minute: number): number => on(3, 18, hour, minute)
const yesterday = (hour: number, minute: number): number => on(3, 17, hour, minute)
const lastYear = (hour: number, minute: number): number => new Date(2025, 11, 14, hour, minute).getTime()

/** Five weeks of daily work between the same two, long enough to turn many pages. */
function routine(asker: BotKey, answerer: BotKey): Line[] {
  const { parts, exchanges, context, icon } = told.routine
  /** In the languages that do so, what begins with the name of a part begins with a capital. */
  const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
  return Array.from({ length: 112 }, (_, index): Line[] => {
    const which = (index + Math.floor(index / parts.length)) % exchanges.length
    const [write, answer] = exchanges[which] ?? [(part: string) => part, '']
    const [from, to] = index % 5 === 3 ? [answerer, asker] : [asker, answerer]
    const at = on(2, 9, 9, 10) + Math.floor(index / 3) * DAY + (index % 3) * 170 * MINUTE + ((index * 37) % 50) * MINUTE
    // Far up, on a page that is not there at first.
    const isIcon = index === 20
    const subject = isIcon ? icon : capital(write(parts[index % parts.length] ?? ''))
    return [
      { from, at, kind: which === 1 || which === 4 || which === 8 ? 'handoff' : 'question', said: [subject, `${subject}\n\n${context}`], ...(isIcon ? { card: 'icon' } : {}) },
      { from: to, at: at + (2 + ((index * 7) % 19)) * MINUTE, said: answer }
    ]
  }).flat()
}

/** Ten bots on one card, the longest name and the longest title, and a chat of all ten. */
const CROWD: readonly BotKey[] = ['longest', 'fern', 'huanpen', 'captain', 'xiaoman1', 'xiaoman2', 'haita', 'yantai', 'moss', JUNIPER]
const EXTREME: readonly Story[] = [
  ...CROWD.slice(1).map((other, index): Story => {
    const isOpen = index === 1 || index === 8
    return {
      id: `extreme-${index}`,
      members: ['longest', other],
      lines: [
        { card: 'extreme', from: index % 2 || index === 8 ? other : 'longest', at: today(9, index * 5), said: told.crowd.ask, ...(isOpen ? { pending: 'waiting' } : {}) },
        ...(isOpen ? [] : [{ from: index % 2 ? 'longest' : other, at: today(9, index * 5 + 2), said: told.crowd.done }])
      ]
    }
  }),
  { id: 'crowd', members: CROWD, lines: CROWD.map((from, index) => ({ from, at: yesterday(10, index), said: told.crowd.promise })) }
]

const BEATS: Readonly<Record<StoryId, { readonly members: readonly BotKey[]; readonly host?: string; readonly beats: readonly Beat[] }>> = {
  main: {
    members: ['qinghe', 'shiliu'],
    beats: [
      { from: 'shiliu', at: yesterday(19, 58), answers: 'main-4' },
      { card: 'push', from: 'qinghe', at: yesterday(20, 41), kind: 'handoff', id: 'push' },
      { from: 'shiliu', at: yesterday(20, 46) },
      { from: 'shiliu', at: yesterday(21, 32), answers: 'push' },
      { card: 'soil', from: 'qinghe', at: today(14, 52), id: 'soil' },
      { from: 'qinghe', at: today(14, 54), id: 'widget' },
      { from: 'shiliu', at: today(14, 57), answers: 'soil', id: 'soil-answer' },
      { from: 'shiliu', at: today(14, 59), answers: 'widget' },
      { card: 'release', from: 'qinghe', at: today(16, 38), kind: 'handoff', id: 'freeze' },
      { from: 'shiliu', at: today(16, 40), id: 'freeze-answer' },
      { card: 'push', from: 'qinghe', at: today(17, 19), id: 'close', pending: 'waiting' }
    ]
  },
  sketch: {
    members: ['qinghe', 'yunque'],
    beats: [
      { card: 'startup', from: 'yunque', at: today(15, 30) },
      { from: 'qinghe', at: today(15, 36) },
      { card: 'startup', from: 'yunque', at: today(16, 45), pending: 'waiting' }
    ]
  },
  watch: {
    members: ['dengta', 'qinghe'],
    host: 'harbor',
    beats: [
      { card: 'release', from: 'qinghe', at: today(13, 10), kind: 'handoff' },
      { from: 'dengta', at: today(13, 12), text: 'remote' }
    ]
  },
  wording: {
    members: [JUNIPER, 'qinghe'],
    beats: [
      { card: 'release', from: 'qinghe', at: today(10, 20) },
      { card: 'release', from: JUNIPER, at: today(10, 22), pending: 'waiting' },
      { from: JUNIPER, at: today(10, 24) }
    ]
  },
  store: {
    members: ['captain', 'qinghe'],
    beats: [
      { card: 'release', from: 'captain', at: yesterday(18, 12) },
      { from: 'qinghe', at: yesterday(18, 15) }
    ]
  },
  support: {
    members: ['haita', 'qinghe'],
    beats: [
      { from: 'qinghe', at: yesterday(11, 30) },
      { from: 'haita', at: yesterday(11, 41) }
    ]
  },
  library: {
    members: ['modou', 'qinghe'],
    beats: [
      { card: 'database', from: 'modou', at: on(3, 16, 9, 30) },
      { from: 'qinghe', at: on(3, 16, 9, 34) },
      { card: 'database', from: 'modou', at: today(17, 5), pending: 'waiting' }
    ]
  },
  server: { members: ['captain', 'modou'], beats: [{ card: 'release', from: 'captain', at: today(16, 50), pending: 'waiting' }] },
  migration: {
    members: ['modou', JUNIPER],
    beats: [
      { from: JUNIPER, at: on(3, 16, 15, 20) },
      { from: 'modou', at: on(3, 16, 15, 24) },
      { card: 'database', from: 'modou', at: yesterday(18, 4), id: 'move', kind: 'handoff' },
      { from: JUNIPER, at: yesterday(18, 30), id: 'moved' },
      { card: 'database', from: 'modou', at: today(16, 58), id: 'old-app' },
      { from: JUNIPER, at: today(17, 2) }
    ]
  },
  crash: {
    members: ['captain', 'yantai'],
    beats: [
      { from: 'captain', at: yesterday(11, 5), kind: 'handoff' },
      { from: 'yantai', at: yesterday(11, 48) },
      { from: 'captain', at: today(15, 48), id: 'rollout', pending: 'unanswered' }
    ]
  },
  moss: {
    members: ['lead', 'moss'],
    beats: [
      { from: 'lead', at: yesterday(16, 20) },
      { from: 'moss', at: yesterday(16, 26) },
      { from: 'lead', at: today(16, 44), kind: 'handoff' },
      { from: 'moss', at: today(16, 51) },
      { from: 'lead', at: today(16, 53), pending: 'waiting' }
    ]
  },
  fern: {
    members: ['fern', 'yunque'],
    beats: [
      { from: 'fern', at: yesterday(13, 10) },
      { from: 'yunque', at: yesterday(13, 18) }
    ]
  },
  cert: {
    members: ['modou', 'dengta'],
    host: 'harbor',
    beats: [
      { card: 'probe', from: 'modou', at: yesterday(10, 2), id: 'probe' },
      { from: 'dengta', at: yesterday(10, 6), text: 'remote', id: 'probe-answer' },
      { card: 'cert', from: 'dengta', at: today(14, 5), text: 'remote' },
      { from: 'modou', at: today(14, 6) },
      { card: 'release', from: 'modou', at: today(14, 31), kind: 'handoff' },
      { from: 'dengta', at: today(14, 33), text: 'remote', id: 'watching' }
    ]
  },
  refund: {
    members: ['haita', JUNIPER],
    beats: [
      { from: 'haita', at: today(11, 26) },
      { from: JUNIPER, at: today(11, 28) }
    ]
  },
  letters: {
    members: ['shiliu', 'xinge'],
    host: 'attic',
    beats: [
      { card: 'letters', from: 'shiliu', at: today(9, 12), kind: 'handoff' },
      { from: 'xinge', at: today(9, 40), text: 'remote', id: 'sorted' }
    ]
  },
  names: {
    members: ['xiaoman1', 'xiaoman2'],
    beats: [
      { card: 'skipped', from: 'xiaoman1', at: yesterday(17, 40) },
      { from: 'xiaoman2', at: yesterday(17, 44) }
    ]
  },
  icons: {
    members: ['yunque', JUNIPER],
    beats: [
      { from: JUNIPER, at: yesterday(9, 47), text: 'lost', id: 'cactus' },
      { from: 'yunque', at: yesterday(9, 48) }
    ]
  },
  repot: {
    members: ['huanpen', 'captain'],
    beats: [
      { from: 'huanpen', at: on(3, 15, 16, 2) },
      { from: 'captain', at: on(3, 15, 16, 10) }
    ]
  },
  retention: {
    members: ['qinghe', 'xiaoman2'],
    beats: [
      { from: 'xiaoman2', at: on(3, 12, 10, 30), kind: 'handoff' },
      { from: 'qinghe', at: on(3, 12, 10, 52) }
    ]
  },
  leaf: {
    members: ['haita', 'deleted'],
    beats: [
      { from: 'haita', at: on(3, 9, 14, 15) },
      { from: 'deleted', at: on(3, 9, 14, 21) }
    ]
  },
  disk: {
    members: ['yantai', 'dengta'],
    host: 'harbor',
    beats: [
      { card: 'disk', from: 'yantai', at: lastYear(10, 7), kind: 'handoff' },
      { from: 'dengta', at: lastYear(10, 30), text: 'remote' },
      { card: 'thumbs', from: 'yantai', at: lastYear(11, 2) },
      { from: 'dengta', at: lastYear(11, 20), text: 'remote' }
    ]
  },
  three: {
    members: ['qinghe', 'shiliu', 'yunque'],
    beats: [
      { from: null, at: yesterday(15, 2) },
      { from: 'qinghe', at: yesterday(15, 3) },
      { from: 'yunque', at: yesterday(15, 5) },
      { from: 'shiliu', at: yesterday(15, 6) },
      { from: null, at: yesterday(15, 20) },
      { from: 'shiliu', at: yesterday(15, 21) },
      { from: 'yunque', at: yesterday(16, 40) },
      { from: 'yunque', at: yesterday(16, 41) },
      { from: 'qinghe', at: yesterday(16, 48) }
    ]
  },
  five: {
    members: ['qinghe', 'shiliu', 'yunque', 'modou', JUNIPER],
    beats: [
      { from: 'qinghe', at: on(3, 13, 17, 0) },
      { from: 'modou', at: on(3, 13, 17, 2) },
      { from: JUNIPER, at: on(3, 13, 17, 5) },
      { from: 'shiliu', at: on(3, 13, 17, 6) },
      { from: 'yunque', at: on(3, 13, 17, 9) },
      { from: 'yunque', at: on(3, 13, 17, 12), kind: 'question', to: 'modou', pending: 'waiting' }
    ]
  }
}

function storyOf(id: StoryId): Story {
  const { members, host, beats } = BEATS[id]
  const said = told.stories[id]
  if (said.length !== beats.length) throw new Error(`"${id}" has ${beats.length} lines, but ${said.length} in ${lang}`)
  const lines = beats.map((beat, index): Line => ({ ...beat, said: said[index] ?? '' }))
  return { id, members, lines: id === 'main' ? [...routine('qinghe', 'shiliu'), ...lines] : lines, ...(host === undefined ? {} : { host }) }
}

const STORIES: readonly Story[] = [...EXTREME, ...(Object.keys(BEATS) as StoryId[]).map(storyOf)]

type Letter = { readonly message: Message; readonly body: string }

function lettersOf(story: Story): Letter[] {
  const letters: Letter[] = []
  for (const [index, line] of story.lines.entries()) {
    const group = story.members.length > 2
    const kind = line.kind ?? (group ? 'post' : typeof line.said === 'string' ? 'reply' : 'question')
    const answered = letters
      .filter(({ message }) => (line.answers === undefined ? message.kind !== 'reply' && message.from !== line.from : message.id === line.answers))
      .at(-1)?.message
    const text = line.text ?? 'here'
    const [subject, body] = typeof line.said === 'string' ? [null, line.said] : line.said
    letters.push({
      body,
      message: {
        id: line.id ?? `${story.id}-${index}`,
        from: line.from,
        kind,
        brief: subject ?? (text === 'here' ? briefOf(body) : null),
        at: line.at,
        to: kind === 'post' ? null : (line.to ?? story.members.find((member) => member !== line.from) ?? null),
        card: line.card ? CARDS[line.card] : kind === 'reply' ? (answered?.card ?? null) : null,
        replyTo: kind === 'reply' && answered ? { id: answered.id, brief: typeof answered.brief === 'string' ? answered.brief : '' } : null,
        pending: line.pending ?? null,
        text
      }
    })
  }
  return letters
}

/** The preview's whole mailroom. It changes when letters arrive. */
const rooms = new Map(STORIES.map((story) => [story.id, { story, letters: lettersOf(story) }]))

const roomOf = (id: string) => rooms.get(id) ?? null

/** Whose answer is still to come, however long ago the question was. */
const waitingIn = (letters: readonly Letter[]): BotKey[] => [
  ...new Set(letters.flatMap(({ message }) => (message.pending === 'waiting' && message.to !== null ? [message.to] : [])))
]

const askingIn = (letters: readonly Letter[]): string[] => Object.keys(asking()).filter((id) => letters.some(({ message }) => message.card?.id === id))

const newestFirst = (a: Conversation, b: Conversation): number => b.last.at - a.last.at

export function conversations(): Conversation[] {
  return [...rooms.values()]
    .flatMap(({ story, letters }) => {
      const last = letters.at(-1)?.message
      return last ? [{ id: story.id, members: [...story.members].sort(), last, count: letters.length, waitingFor: waitingIn(letters), asking: askingIn(letters), host: story.host ?? null }] : []
    })
    .sort(newestFirst)
}

type Held = Letter & { readonly story: Story }
const TOPIC = 'topic:'

/** A topic's letters come from all over the mailroom; a conversation's from its own room. */
function lettersIn(id: string): Held[] {
  const all = [...rooms.values()].flatMap(({ story, letters }) => letters.map((letter) => ({ ...letter, story })))
  if (!id.startsWith(TOPIC)) return all.filter(({ story }) => story.id === id)
  return all.filter(({ message }) => message.card?.id === id.slice(TOPIC.length)).sort((a, b) => a.message.at - b.message.at)
}

export function topics(): Topic[] {
  return Object.values(CARDS)
    .flatMap((card): Topic[] => {
      const id = TOPIC + card.id
      const letters = lettersIn(id)
      const last = letters.at(-1)?.message
      const members = [...new Set(letters.flatMap(({ message }) => [message.from, message.to]))].filter((key) => key !== null).sort()
      const host = letters.find(({ message }) => message.text === 'remote')?.story.host ?? null
      return last && members.length > 2 ? [{ id, members, last, count: letters.length, waitingFor: waitingIn(letters), asking: askingIn(letters), host, card }] : []
    })
    .sort(newestFirst)
}

/** The rows of a bot's list, in the order the panel has them. */
export const rowsOf = (me: BotKey, groups: boolean): Conversation[] =>
  [...conversations(), ...topics()].filter(({ members }) => members.includes(me) && members.length > 2 === groups).sort(newestFirst)

/** Who a conversation is shown as when nobody is chosen: the one its story names first. */
export const firstOf = (id: string | null): BotKey | null => (id === null ? null : (roomOf(id)?.story.members[0] ?? null))

/** The days are those of whoever looks at the preview. */
export function countSince(id: string, since: number): number | null {
  const letters = lettersIn(id)
  return letters.length === 0 ? null : letters.filter(({ message }) => message.at >= since).length
}

export function read(id: string, before: string | null, limit: number): MessagePage | null {
  const messages = lettersIn(id).map((letter) => letter.message)
  const end = before === null ? messages.length : messages.findIndex((message) => message.id === before)
  if (messages.length === 0 || end < 0) return null
  const start = Math.max(0, end - limit)
  return { messages: messages.slice(start, end), hasOlder: start > 0 }
}

/** Null when the paired computer cannot be reached; only "attic" never can. */
export function fetchBriefs(id: string, wanted: readonly string[]): Message[] | null {
  const letters = lettersIn(id).filter(({ message }) => wanted.includes(message.id))
  if (letters.some(({ story }) => story.host === 'attic')) return null
  return letters.map(({ message, body }) => ({ ...message, brief: message.brief ?? briefOf(body) }))
}

const chats: Readonly<Record<BotKey, string | undefined>> = CHATS

export function textOf(id: string, key: string): (MessageText & { readonly remote: boolean; readonly reachable: boolean }) | null {
  const letter = lettersIn(id).find(({ message }) => message.id === key)
  if (!letter) return null
  const { message, body, story } = letter
  // An answer was worked out in one chat; a letter also shows the one it went to.
  const speakers = [message.from, ...(message.kind === 'question' ? [message.to] : [])]
  return {
    body: message.text === 'lost' ? null : body,
    chats: speakers.flatMap((key) => {
      const chat = key === null ? undefined : chats[key]
      return key !== null && chat ? [{ id: chat, bot: key }] : []
    }),
    remote: message.text === 'remote',
    reachable: story.host !== 'attic'
  }
}

/** As when the card of a letter is made, renamed or found out to be another one, long after it came. */
export function relate(key: string, card: CardRef | null): void {
  for (const [id, { story, letters }] of rooms) {
    rooms.set(id, { story, letters: letters.map(({ message, body }) => ({ body, message: message.id === key ? { ...message, card } : message })) })
  }
}

const [closing, leaf, opened] = told.incoming
/** Letters that arrive one after another in the preview's `live` mode. */
export const incoming: readonly { readonly room: string; readonly line: Line }[] = [
  { room: 'main', line: { from: 'shiliu', at: NOW, said: closing } },
  { room: 'icons', line: { from: 'yunque', at: NOW, said: leaf, pending: 'waiting' } },
  { room: 'main', line: { from: 'qinghe', at: NOW, said: opened, kind: 'handoff' } }
]

export function arrive({ room, line }: (typeof incoming)[number]): void {
  const known = roomOf(room)
  if (!known) return
  const lines = [...known.story.lines, { ...line, at: Date.now() }]
  const story = { ...known.story, lines }
  const letters = lettersOf(story).map(({ message, body }) => ({ message: { ...message, pending: typeof line.said === 'string' ? null : message.pending }, body }))
  rooms.set(room, { story, letters })
}
