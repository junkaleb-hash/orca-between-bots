// Reads letters and answers, metadata only, into one shape for all three directions of mail.
import type { DatabaseSync } from 'node:sqlite'
import type { BotKey } from '../protocol.ts'
import { BOT_ANSWER, field, type Access } from './access.ts'
import { groupMark, type Room } from './groups.ts'
import { homeHandle, parseHandle, type Handle } from './handles.ts'
import { rows } from './store.ts'
import { parseTime } from './time.ts'

/** `host` is the paired computer that the bot and its chat are on, null for this one. */
export type Side = { readonly bot: BotKey; readonly host: string | null; readonly chat: string | null }
type Reply = { readonly id: string; readonly seq: number; readonly at: number }
/** The mailbox on a paired computer that has a text this computer lacks. */
export type Mailbox = { readonly host: string; readonly handle: string | null }

export type Letter = {
  readonly id: string
  /** `messages.sequence`; for a letter kept elsewhere, just before its first answer. */
  readonly seq: number
  readonly kind: 'question' | 'handoff'
  readonly subject: string
  /** For a letter kept elsewhere, when its first answer came. */
  readonly at: number
  readonly from: Side
  readonly to: Side
  /** The group chat it was written in, from one member to another. */
  readonly room: Room | null
  readonly replies: readonly Reply[]
  /** The recipient's turn ended without an answer. */
  readonly closed: boolean
  /** What exists but not here, and since when; no mailbox means that no computer has it any more. */
  readonly missing: { readonly what: 'letter' | 'answer'; readonly at: number; readonly mailbox: Mailbox | null } | null
}

/** `named` has the last name of each local bot in them, which a deleted one has nowhere else. */
type Mail = { readonly letters: readonly Letter[]; readonly named: ReadonlyMap<BotKey, string> }

// CASE for the reason given with `BOT_ANSWER`. The letter or answer itself is `m`.
const VISIBLE = `CASE WHEN r.purpose NOT IN ('question', 'handoff') OR NOT json_valid(r.record) THEN 0
  ELSE r.from_bot_id IS NOT r.to_bot_id AND NOT room_hidden(m.from_handle, m.to_handle)
    AND NOT bot_hidden(r.from_bot_id, ${field('fromBotName')}, ${field('fromPairedComputer')})
    AND NOT bot_hidden(r.to_bot_id, ${field('toBotName')}, NULL) END`

type LetterRow = {
  id: string
  seq: number
  kind: Letter['kind']
  subject: string
  created_at: string
  from_bot_id: string | null
  to_bot_id: string
  from_name: string | null
  to_name: string | null
  host: string | null
  from_handle: string
  to_handle: string
  outcome: 'answered' | 'posted' | 'unanswered' | 'dropped' | null
  recorded_at: string | null
}
type ReplyRow = { id: string; seq: number; reply_to: string; from_handle: string; created_at: string }
type AwayRow = ReplyRow & { to_handle: string; from_name: string; answers: string | null }

function group<Row extends { reply_to: string }>(all: readonly Row[]): Map<string, [Row, ...Row[]]> {
  const groups = new Map<string, [Row, ...Row[]]>()
  for (const row of all) {
    const known = groups.get(row.reply_to)
    if (known) known.push(row)
    else groups.set(row.reply_to, [row])
  }
  return groups
}

const toReply = (row: ReplyRow): Reply => ({ id: row.id, seq: row.seq, at: parseTime(row.created_at) })

export function readLetters(
  db: DatabaseSync,
  { hidden, remote, rooms }: Access,
  /** The id of the bot on this computer that a bot or chat handle names, if it still exists. */
  botOf: (handle: { readonly type: 'bot' | 'chat'; readonly id: string }) => string | null
): Mail {
  const named = new Map<BotKey, string>()
  const letters: Letter[] = []

  // A Run moves between chats: the one it was in by then, or else its first.
  const chatOfRun = db.prepare(
    `SELECT terminal_handle AS handle FROM run_coordinator_handles
     WHERE run_id = ?1 AND terminal_handle LIKE 'orca_session_id:%'
     ORDER BY julianday(first_bound_at) > julianday(?2), abs(julianday(first_bound_at) - julianday(?2)), rowid DESC LIMIT 1`
  )
  const localChat = (handle: Handle | null, at: string): string | null => {
    if (!handle || handle.type === 'bot' || handle.host) return null
    if (handle.type === 'chat') return handle.id
    const bound = chatOfRun.get(handle.id, at) as { handle: string } | undefined
    const chat = bound ? parseHandle(bound.handle) : null
    return chat?.type === 'chat' ? localChat(chat, at) : null
  }
  const remoteSide = (name: string, host: string, handle: Handle | null): { side: Side; mailbox: Mailbox } | null => {
    const bot = remote.of(name, host)
    if (!bot) return null
    return { side: { bot: bot.key, host, chat: handle?.type === 'chat' ? handle.id : null }, mailbox: { host, handle: handle && handle.type !== 'bot' ? homeHandle(handle) : null } }
  }
  const localSide = (id: string, name: string | null, chat: string | null): Side => {
    if (name) named.set(id, name)
    return { bot: id, host: null, chat }
  }

  // Letters that arrived here, from this computer or a paired one.
  const arrived = rows<LetterRow>(
    db,
    `SELECT r.message_id AS id, m.sequence AS seq, r.purpose AS kind, m.subject, r.created_at, r.from_bot_id, r.to_bot_id,
       ${field('fromBotName')} AS from_name, ${field('toBotName')} AS to_name, ${field('fromPairedComputer')} AS host,
       m.from_handle, m.to_handle, o.outcome, o.recorded_at
     FROM bot_requests r JOIN messages m ON m.id = r.message_id
     LEFT JOIN bot_request_outcomes o ON o.message_id = r.message_id
     WHERE ${VISIBLE} ORDER BY m.sequence`
  )
  const answers = group(
    rows<ReplyRow>(
      db,
      `SELECT m.id, m.sequence AS seq, m.reply_to, m.from_handle, m.created_at
       FROM json_each(?) letter JOIN messages m ON m.thread_id = letter.value AND m.reply_to = letter.value
       WHERE m.type = 'status' AND NOT bot_hidden(NULL, ${BOT_ANSWER}, NULL) ORDER BY m.sequence`,
      JSON.stringify(arrived.map(({ id }) => id))
    )
  )
  for (const row of arrived) {
    const replies = answers.get(row.id) ?? []
    const from = parseHandle(row.from_handle)
    const away = row.from_bot_id === null && row.from_name && row.host ? remoteSide(row.from_name, row.host, from) : null
    const sender = row.from_bot_id === null ? away?.side : localSide(row.from_bot_id, row.from_name, localChat(from, row.created_at))
    if (!sender) continue
    const chat = replies.reduce((found, reply) => found ?? localChat(parseHandle(reply.from_handle), reply.created_at), localChat(parseHandle(row.to_handle), row.created_at))
    const room = rooms.between(row.from_handle, row.to_handle)
    const answered = row.outcome === 'answered' || row.outcome === 'posted'
    letters.push({
      id: row.id,
      seq: row.seq,
      kind: row.kind,
      subject: row.subject,
      at: parseTime(row.created_at),
      from: sender,
      to: localSide(row.to_bot_id, row.to_name, chat),
      room: room === 'hidden' ? null : room,
      replies: replies.map(toReply),
      closed: row.outcome === 'unanswered' || row.outcome === 'dropped',
      missing: answered && replies.length === 0 ? { what: 'answer', at: parseTime(row.recorded_at ?? row.created_at), mailbox: away?.mailbox ?? null } : null
    })
  }

  // Letters sent to a paired computer leave only their answers here. First who, and only then what.
  const away = group(
    rows<AwayRow>(
      db,
      `SELECT m.id, m.sequence AS seq, m.reply_to, m.from_handle, m.to_handle, m.created_at,
         ${BOT_ANSWER} AS from_name, json_extract(m.payload, '$.botAnswer.answers') AS answers
       FROM peer_mail_messages p JOIN messages m ON m.id = p.message_id
       WHERE m.type = 'status' AND m.reply_to IS NOT NULL AND ${BOT_ANSWER} IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM messages l WHERE l.id = m.reply_to)
         AND NOT EXISTS (SELECT 1 FROM bot_requests r WHERE r.message_id = m.reply_to)
         AND NOT bot_hidden(NULL, ${BOT_ANSWER}, host_of(m.from_handle)) ORDER BY m.sequence`
    )
  )
  const subjectOf = db.prepare('SELECT subject FROM messages WHERE sequence = ?')
  for (const [id, replies] of away) {
    const [first] = replies
    const from = parseHandle(first.from_handle)
    const to = parseHandle(first.to_handle)
    const kind = first.answers === 'your question' ? 'question' : first.answers === 'your handoff' ? 'handoff' : null
    const chat = localChat(to, first.created_at)
    const sender = to?.type === 'bot' ? botOf(to) : chat ? botOf({ type: 'chat', id: chat }) : null
    // An unknown sender may be a hidden bot, so its letter stays unread.
    if (!kind || !from || from.type === 'bot' || !from.host || !sender || hidden.bot(sender, null)) continue
    const recipient = remoteSide(first.from_name, from.host, from)
    if (!recipient) continue
    const chats = replies.map((reply) => parseHandle(reply.from_handle)).flatMap((handle) => (handle?.type === 'chat' ? [handle.id] : []))
    const { subject } = subjectOf.get(first.seq) as { subject: string }
    const at = parseTime(first.created_at)
    letters.push({
      id,
      seq: first.seq - 0.5,
      kind,
      subject: subject.replace(/^Re:\s*/i, ''),
      at,
      from: localSide(sender, null, chat),
      to: { ...recipient.side, chat: chats[0] ?? null },
      room: null,
      replies: replies.map(toReply),
      closed: false,
      missing: { what: 'letter', at, mailbox: recipient.mailbox }
    })
  }
  return { letters, named }
}

/** Where the mail stood when it was read. */
export type Mark = { readonly requests: string; readonly sequence: number }

export function readMark(db: DatabaseSync): Mark {
  const [requests] = rows(
    db,
    `SELECT (SELECT count(*) || '/' || ifnull(max(rowid), 0) FROM bot_requests WHERE purpose <> 'status') AS requests,
       (SELECT count(*) || '/' || ifnull(max(recorded_at), '') || '/' || ifnull(sum(outcome = 'answered'), 0) || '/' ||
         ifnull(sum(outcome = 'posted'), 0) || '/' || ifnull(sum(outcome = 'unanswered'), 0) FROM bot_request_outcomes) AS outcomes`
  )
  const [last] = rows<{ sequence: number }>(db, 'SELECT ifnull(max(sequence), 0) AS sequence FROM messages')
  return { requests: JSON.stringify([requests, groupMark(db)]), sequence: last?.sequence ?? 0 }
}

/** Whether a letter, an answer or an outcome came between two marks. */
export function hasNewMail(db: DatabaseSync, before: Mark, now: Mark): boolean {
  if (before.requests !== now.requests) return true
  if (before.sequence === now.sequence) return false
  const answers = rows(
    db,
    `SELECT 1 FROM messages m WHERE m.sequence > ? AND m.type = 'status' AND m.reply_to IS NOT NULL
       AND (EXISTS (SELECT 1 FROM bot_requests r WHERE r.message_id = m.reply_to)
         OR EXISTS (SELECT 1 FROM peer_mail_messages p WHERE p.message_id = m.id)) LIMIT 1`,
    before.sequence
  )
  return answers.length > 0
}
