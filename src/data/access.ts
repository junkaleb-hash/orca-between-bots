// Decides, from ids and names alone, who is who and who stays out, before any title or text is read.
import type { DatabaseSync } from 'node:sqlite'
import type { BotKey } from '../protocol.ts'
import type { Hidden, Registry } from './bots.ts'
import { groupSightings, readRooms, unresolvedInGroups, type Rooms } from './groups.ts'
import { parseHandle } from './handles.ts'
import { linkRemoteBots, type RemoteBots, type Sighting } from './identity.ts'
import type { Roster } from './roster.ts'
import { rows } from './store.ts'
import { parseTime } from './time.ts'

export const field = (name: string): string => `json_extract(r.record, '$.${name}')`
// CASE, because SQLite may evaluate the terms of an AND in any order and json_extract throws.
export const BOT_ANSWER = `CASE WHEN json_valid(m.payload) THEN json_extract(m.payload, '$.botAnswer.from') END`

export type Access = {
  readonly hidden: Hidden
  readonly remote: RemoteBots
  readonly rooms: Rooms
  /** Whether a bot was deleted, wherever it lived. */
  isGone(bot: BotKey): boolean
}

/** The bot ids behind hidden names that no `bot.json` has: deleted bots and former names. */
function resolveHidden(db: DatabaseSync, hidden: Hidden): Hidden {
  if (!hidden.hasUnresolved) return hidden
  db.function('name_unresolved', { deterministic: true }, (name) => Number(hidden.unresolved(name as string | null)))
  const side = (id: string, name: string) =>
    `SELECT r.${id} AS id FROM bot_requests r WHERE r.${id} IS NOT NULL AND CASE WHEN json_valid(r.record) THEN name_unresolved(${field(name)}) END`
  const found = rows<{ id: string }>(db, `${side('from_bot_id', 'fromBotName')} UNION ${side('to_bot_id', 'toBotName')}`)
  return hidden.withIds([...found.map((row) => row.id), ...unresolvedInGroups(db)])
}

/** Every name that a paired computer's bot wrote under. */
function mailSightings(db: DatabaseSync): Sighting[] {
  const seen = rows<{ name: string; host: string | null; handle: string; created_at: string; seq: number }>(
    db,
    `SELECT ${field('fromBotName')} AS name, ${field('fromPairedComputer')} AS host, m.from_handle AS handle, r.created_at, m.sequence AS seq
     FROM bot_requests r JOIN messages m ON m.id = r.message_id
     WHERE r.from_bot_id IS NULL AND CASE WHEN json_valid(r.record) THEN ${field('fromBotName')} IS NOT NULL AND ${field('fromPairedComputer')} IS NOT NULL END
     UNION ALL
     SELECT ${BOT_ANSWER}, NULL, m.from_handle, m.created_at, m.sequence
     FROM peer_mail_messages p JOIN messages m ON m.id = p.message_id
     WHERE m.type = 'status' AND ${BOT_ANSWER} IS NOT NULL`
  )
  return seen.flatMap(({ name, host: recorded, handle: from, created_at: at, seq }) => {
    const handle = parseHandle(from)
    const place = handle && handle.type !== 'bot' ? handle : null
    const host = recorded ?? place?.host
    // A Run moves between chats, so only a chat says whose name it is.
    return host ? [{ name, host, chat: place?.type === 'chat' ? place.id : null, at: parseTime(at), seq }] : []
  })
}

/** Also gives the database `bot_hidden`, `host_of` and `room_hidden` for every query that follows. */
export function openAccess(db: DatabaseSync, setting: Hidden, registry: Registry, roster: Roster): Access {
  const hidden = resolveHidden(db, setting)
  const remote = linkRemoteBots([...mailSightings(db), ...groupSightings(db)], roster)
  const remotes = new Map(remote.all.map((bot) => [bot.key, bot]))
  const isGone = (key: BotKey): boolean => remotes.get(key)?.isGone ?? registry.isGone(key)
  const isHidden = (id: string | null, name: string | null, host: string | null): boolean => {
    const known = id === null && name !== null && host !== null ? remote.of(name, host) : null
    return known ? [...known.names].some((one) => hidden.bot(null, one)) : hidden.bot(id, name)
  }
  db.function('bot_hidden', { deterministic: true }, (id, name, host) =>
    Number(isHidden(id as string | null, name as string | null, host as string | null))
  )
  db.function('host_of', { deterministic: true }, (text) => {
    const handle = parseHandle(String(text))
    return handle && handle.type !== 'bot' ? handle.host : null
  })
  const rooms = readRooms(db, remote, isGone)
  db.function('room_hidden', { deterministic: true }, (from, to) => Number(rooms.between(String(from), String(to)) === 'hidden'))
  return { hidden, remote, rooms, isGone }
}
