// Reads Orca's group chats. Whatever is missing or damaged here only means that much less of them.
import type { DatabaseSync } from 'node:sqlite'
import type { BotKey, Line, MessageText } from '../protocol.ts'
import { briefOf } from './brief.ts'
import { chatHandle, parseHandle } from './handles.ts'
import type { RemoteBots, Sighting } from './identity.ts'
import { rows } from './store.ts'
import { parseTime } from './time.ts'

/** One group with all of its threads. */
export type Room = {
  readonly id: string
  /** Without those that were deleted since. */
  readonly members: ReadonlySet<BotKey>
  /** The chats that are or were some member's in it. */
  readonly chats: ReadonlySet<string>
}
export type Rooms = {
  readonly shown: readonly Room[]
  /** The group in which a chat wrote to another; `hidden` when nothing of that group may be shown. */
  between(fromHandle: string, toHandle: string): Room | 'hidden' | null
}
/** A whole text, and what a bubble shows of it. */
export type Spoken = { readonly body: NonNullable<MessageText['body']>; readonly brief: Line }
/** Something said in a group, by the owner when `from` is null. */
export type Post = {
  readonly id: string
  readonly seq: number
  readonly at: number
  readonly from: BotKey | null
  /** A paired bot's answer is shortened here, and its mail has the whole of it. */
  readonly text: Spoken | { readonly mail: number }
  readonly chat: string | null
  /** The name a bot had when it said this. */
  readonly name: string | null
}

type Json = Readonly<Record<string, unknown>>
const objectOf = (value: unknown): Json | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null)
const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])
const objectsOf = (value: unknown): Json[] => listOf(value).map(objectOf).filter((one) => one !== null)
const stringOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null)
const numberOf = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

function attempt<T>(read: () => T, otherwise: T): T {
  try {
    return read()
  } catch {
    // Older Orcas lack these tables, and one bad record must not take the letters down with it.
    return otherwise
  }
}

const RECORD = `CASE WHEN json_valid(record) THEN record ELSE '{}' END`
const each = (field: 'turns' | 'remoteAsks', where = 'true') =>
  `SELECT x.record, e.value AS one FROM (SELECT ${RECORD} AS record FROM bot_group_messages WHERE ${where}) x, json_each(x.record, '$.${field}') e WHERE e.type = 'object'`
const get = (field: string) => `json_extract(one, '$.${field}')`

/** The ids of bots that a turn names with one of the names no bot here has. */
export const unresolvedInGroups = (db: DatabaseSync): string[] =>
  attempt(() => rows<{ id: string }>(db, `SELECT DISTINCT ${get('botId')} AS id FROM (${each('turns')}) WHERE name_unresolved(${get('botName')})`).map((row) => row.id), [])

/** The paired bots that are or were asked in groups, by the name and Home Chat they joined with. */
export function groupSightings(db: DatabaseSync): Sighting[] {
  return attempt(() => {
    const members = `SELECT e.value AS one, json_extract(g.record, '$.createdAt') AS created
      FROM (SELECT ${RECORD} AS record FROM bot_groups) g, json_each(g.record, '$.remoteMembers') e WHERE e.type = 'object'
      UNION ALL SELECT one, json_extract(record, '$.createdAt') FROM (${each('remoteAsks')})`
    const found = rows<{ name: unknown; host: unknown; chat: unknown; at: unknown }>(
      db,
      // Nothing says when a bot joined except the newest post of that time.
      `SELECT DISTINCT ${get('name')} AS name, ${get('computer')} AS host, ${get('chatSessionId')} AS chat,
         ifnull((SELECT json_extract(${RECORD}, '$.createdAt') FROM bot_group_messages WHERE sequence = ${get('joinedAfter')}), created) AS at
       FROM (${members})`
    )
    return found.flatMap(({ name, host, chat, at }) => {
      const [called, computer] = [stringOf(name), stringOf(host)]
      return called && computer ? [{ name: called, host: computer, chat: stringOf(chat), at: numberOf(at) ?? 0, seq: 0 }] : []
    })
  }, [])
}

/** Who is in which group, without any of the words said there. Needs `bot_hidden`. */
export function readRooms(db: DatabaseSync, remote: RemoteBots, isGone: (bot: BotKey) => boolean): Rooms {
  const all = attempt(() => rows<{ id: string }>(db, 'SELECT id FROM bot_groups ORDER BY rowid'), []).flatMap(({ id }) =>
    attempt(() => {
      const [row] = rows<{ hidden: number; members: string; remote: string; rooms: string }>(
        db,
        `SELECT EXISTS (SELECT 1 FROM json_each(g.record, '$.members') WHERE bot_hidden(json_extract(value, '$.botId'), NULL, NULL))
             OR EXISTS (SELECT 1 FROM json_each(g.record, '$.remoteMembers') WHERE bot_hidden(NULL, json_extract(value, '$.name'), json_extract(value, '$.computer')))
             OR EXISTS (SELECT 1 FROM (${each('turns', 'group_id = g.id')}) WHERE bot_hidden(${get('botId')}, ${get('botName')}, NULL))
             OR EXISTS (SELECT 1 FROM (${each('remoteAsks', 'group_id = g.id')}) WHERE bot_hidden(NULL, ${get('name')}, ${get('computer')})) AS hidden,
           json_extract(g.record, '$.members') AS members, json_extract(g.record, '$.remoteMembers') AS remote,
           (SELECT json_group_array(json_object('members', json_extract(value, '$.members'), 'former', json_extract(value, '$.formerSessionIds')))
            FROM (SELECT g.record AS value UNION ALL SELECT value FROM json_each(g.record, '$.threads') WHERE type = 'object')) AS rooms
         FROM bot_groups g WHERE g.id = ?`,
        id
      )
      if (!row) return []
      const members = new Set<BotKey>(objectsOf(JSON.parse(row.members)).flatMap(({ botId }) => stringOf(botId) ?? []))
      for (const { name, computer } of objectsOf(JSON.parse(row.remote ?? '[]'))) {
        const bot = remote.of(String(name), String(computer))
        if (bot) members.add(bot.key)
      }
      for (const member of members) if (isGone(member)) members.delete(member)
      const chats = objectsOf(JSON.parse(row.rooms)).flatMap(({ members: inRoom, former }) => [
        ...objectsOf(inRoom).map(({ sessionId }) => sessionId),
        ...listOf(former)
      ])
      return [{ id, members, chats: new Set(chats.flatMap((chat) => stringOf(chat) ?? [])), hidden: row.hidden === 1 }]
    }, [])
  )
  // What is left of a group that lost its members is between two bots at most.
  const shown = all.filter(({ hidden, members }) => !hidden && members.size > 1)
  const hidden = all.filter((room) => room.hidden)
  const chatOf = (text: string): string | null => {
    const handle = parseHandle(text)
    return handle?.type === 'chat' && !handle.host ? handle.id : null
  }
  return {
    shown,
    between(fromHandle, toHandle) {
      if (all.length === 0) return null
      const [from, to] = [chatOf(fromHandle), chatOf(toHandle)]
      if (!from || !to) return null
      const holds = ({ chats }: Room) => chats.has(from) && chats.has(to)
      return hidden.some(holds) ? 'hidden' : (shown.find(holds) ?? null)
    }
  }
}

// A bot's whole reply, or its first or last lines, can be this word, which means that it says nothing.
const QUIET_LINE = /^\s*[`*_]*NO_REPLY(?:[`*_.!]*|[^\s_]\S{0,15})\s*$/u

function spoken(text: unknown): string {
  const lines = (stringOf(text) ?? '').split('\n')
  const silent = (line: string | undefined) => line !== undefined && (!line.trim() || QUIET_LINE.test(line))
  let [start, end] = [0, lines.length]
  while (start < end && silent(lines[start])) start++
  while (end > start && silent(lines[end - 1])) end--
  return lines.slice(start, end).join('\n').trimEnd()
}

/** An answer that one member sent another by mail, which is a message of its own. */
export type Mailed = { readonly letter: string; readonly bot: BotKey; readonly body: string }

const asParagraphs = (text: string): string => `\n\n${text.trim()}\n\n`
const holds = (text: string, { body }: Mailed): boolean => body.trim() !== '' && asParagraphs(text).includes(asParagraphs(body))
/** Takes out the paragraphs that one of these mails already said. */
const without = (text: string, mails: readonly Mailed[]): string =>
  mails.reduce((rest, mail) => (holds(rest, mail) ? asParagraphs(rest).replace(asParagraphs(mail.body), () => '\n\n').trim() : rest), text)

/** Whether the text says all of the answer, as whole words: `42` is not said by `142 files`. */
function saysAnswer(text: string, answer: string): boolean {
  const word = /[\p{L}\p{N}]/u
  for (let at = text.indexOf(answer); at >= 0; at = text.indexOf(answer, at + 1)) {
    if (!word.test(text.charAt(at - 1)) && !word.test(text.charAt(at + answer.length))) return true
  }
  return false
}

const inMemory = (body: string): Spoken => ({ body, brief: briefOf(body) })

/** What was said in a group, as far as it is finished, and never what a mail there says already. */
export function readPosts(db: DatabaseSync, room: Room, remote: RemoteBots, mailed: readonly Mailed[]): Post[] {
  const ends = new Map(
    attempt(
      () => rows<{ operation: string; at: number }>(db, 'SELECT operation_id AS operation, reply_order AS at FROM bot_group_posted_replies WHERE group_id = ?', room.id),
      []
    ).map(({ operation, at }) => [operation, at])
  )
  const answerMail = db.prepare(
    `SELECT sequence AS seq, created_at FROM messages WHERE thread_id = ? AND to_handle = ? AND type = 'status'
       AND CASE WHEN json_valid(payload) THEN json_extract(payload, '$.requestId') = thread_id AND json_type(payload, '$.botAnswer') IS NOT NULL END
     ORDER BY sequence LIMIT 1`
  )

  const postsOf = (id: string, sequence: number, record: Json): Post[] => {
    const createdAt = numberOf(record['createdAt'])
    if (createdAt === null) return []
    const posts: Post[] = []
    // A bot's own message is only Orca's note that it was woken; its words are in its turns.
    if (objectOf(record['author'])?.['kind'] === 'owner') {
      const words = stringOf(record['text'])
      const names = objectsOf(record['images']).map(({ name }) => stringOf(name)?.trim() ?? '')
      const images = { type: 'images', names } as const
      const text = words !== null ? inMemory(words) : names.length > 0 ? { body: images, brief: images } : null
      if (text) posts.push({ id: `post:${id}`, seq: sequence, at: createdAt, from: null, text, chat: null, name: null })
    }
    // `mail:<chat>:<mail>,<mail>#<attempt>` is the turn that such letters started.
    const woke = id.startsWith('mail:') ? (id.split(':').at(-1)?.split('#')[0]?.split(',') ?? []) : []
    for (const [index, turn] of objectsOf(record['turns']).entries()) {
      const bot = stringOf(turn['botId'])
      // Without either, the turn still runs.
      if (!bot || (turn['reply'] === undefined && turn['outcome'] === undefined)) continue
      const ended = ends.get(String(turn['operationId']))
      const at = ended !== undefined && ended >= createdAt ? ended : createdAt + Math.max(0, numberOf(turn['durationMs']) ?? 0)
      const reply = spoken(turn['reply'])
      const answer = spoken(turn['answer'])
      // The same words may well be said twice, so only what this turn mailed counts.
      const sent = mailed.filter((mail) => mail.bot === bot && (woke.includes(mail.letter) || holds(answer, mail)))
      const parts = [without(reply, sent), answer && !saysAnswer(reply, answer) ? without(answer, sent) : '']
      for (const [part, body] of parts.entries()) {
        if (!body) continue
        const seq = sequence + (2 * index + part + 1) / 1_000
        const session = parseHandle(chatHandle(String(turn['sessionId'])))
        const chat = session?.type === 'chat' ? session.id : null
        posts.push({ id: `post:${id}:${index}${part ? ':answer' : ''}`, seq, at, from: bot, text: inMemory(body), chat, name: stringOf(turn['botName']) })
      }
    }
    for (const [index, ask] of objectsOf(record['remoteAsks']).entries()) {
      const bot = remote.of(String(ask['name']), String(ask['computer']))
      const reply = objectOf(ask['reply'])
      const body = reply?.['kind'] === 'answer' ? spoken(reply['text']) : ''
      const request = stringOf(ask['requestId'])
      if (!bot || !body || !request) continue
      const mail = answerMail.get(request, `bot-group-room:${room.id}`) as { seq: number; created_at: string } | undefined
      const at = mail ? Math.max(createdAt, parseTime(mail.created_at)) : createdAt
      posts.push({ id: `post:${request}`, seq: sequence + 0.5 + index / 1_000, at, from: bot.key, text: mail ? { mail: mail.seq } : inMemory(body), chat: null, name: null })
    }
    return posts
  }

  return attempt(() => rows<{ id: string; sequence: number; record: string }>(db, 'SELECT id, sequence, record FROM bot_group_messages WHERE group_id = ? ORDER BY sequence', room.id), []).flatMap(
    ({ id, sequence, record }) => attempt(() => postsOf(id, sequence, objectOf(JSON.parse(record)) ?? {}), [])
  )
}

/** Changes with every new post and finished turn. Turns are written into their post, hence the sizes. */
export const groupMark = (db: DatabaseSync): string =>
  attempt(
    () =>
      JSON.stringify(
        rows(
          db,
          `SELECT (SELECT count(*) || '/' || ifnull(max(sequence), 0) || '/' || ifnull(sum(octet_length(record)), 0) FROM bot_group_messages) AS posts,
             (SELECT group_concat(id || '/' || octet_length(record) || '/' || ifnull(CASE WHEN json_valid(record) THEN json_extract(record, '$.revision') END, '')) FROM bot_groups) AS groups`
        )
      ),
    ''
  )
