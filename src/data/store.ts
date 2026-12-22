// Opens Orca's databases without ever writing to its folder. Nothing stays open between calls.
import { existsSync } from 'node:fs'
import { basename } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { messageOf, StoreProblem } from './errors.ts'

const MAIL_COLUMNS = {
  bot_requests: ['message_id', 'from_bot_id', 'to_bot_id', 'purpose', 'record', 'created_at'],
  bot_request_outcomes: ['message_id', 'outcome', 'recorded_at'],
  messages: ['id', 'from_handle', 'to_handle', 'subject', 'body', 'type', 'payload', 'reply_to', 'thread_id', 'sequence', 'created_at'],
  peer_mail_messages: ['message_id'],
  run_coordinator_handles: ['run_id', 'terminal_handle', 'first_bound_at']
}
/** Without these, cards are known but not which of them wait for the owner. */
export const QUESTION_COLUMNS = { items: ['status', 'question_event'], item_events: ['data', 'created_at'] }
const ITEM_COLUMNS = { items: ['uid', 'number', 'owner_bot_id', 'chat_id', 'title', 'created_at', 'closed_at'], item_events: ['id'] }
const SESSION_COLUMNS = { agent_session_records: ['session_id', 'record_json'] }

export function rows<Row>(db: DatabaseSync, sql: string, ...params: SQLInputValue[]): Row[] {
  return db.prepare(sql).all(...params) as Row[]
}

export function missingColumns(db: DatabaseSync, expected: Record<string, readonly string[]>): string[] {
  return Object.entries(expected).flatMap(([table, columns]) => {
    const found = new Set(rows<{ name: string }>(db, 'SELECT name FROM pragma_table_info(?)', table).map((row) => row.name))
    if (found.size === 0) return [table]
    return columns.filter((column) => !found.has(column)).map((column) => `${table}.${column}`)
  })
}

function checkColumns(db: DatabaseSync, file: string, expected: Record<string, readonly string[]>): void {
  const missing = missingColumns(db, expected)
  if (missing.length > 0) throw new StoreProblem('format_changed', `${file}: no ${missing.join(', ')}`)
}

function open(path: string, expected: Record<string, readonly string[]>): DatabaseSync {
  if (!existsSync(path)) throw new StoreProblem('not_found', basename(path))
  // A plain read-only open still creates a missing `-shm`; `readonly_shm` forbids that. Without a
  // write-ahead log nobody is writing, and `immutable` then needs no side files at all.
  const mode = existsSync(`${path}-wal`) ? 'mode=ro&readonly_shm=1' : 'mode=ro&immutable=1'
  const db = new DatabaseSync(`${pathToFileURL(path).href}?${mode}`, { readOnly: true, timeout: 1_000 })
  try {
    checkColumns(db, basename(path), expected)
    // One snapshot for everything a caller reads; `close` ends it.
    db.exec('BEGIN')
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

function using<T>(path: string, expected: Record<string, readonly string[]>, read: (db: DatabaseSync) => T): T {
  const attempt = () => {
    const db = open(path, expected)
    try {
      return read(db)
    } finally {
      db.close()
    }
  }
  try {
    return attempt()
  } catch (error) {
    if (error instanceof StoreProblem) throw error
    try {
      // Orca starting or quitting adds or removes the side files under a reader's feet.
      return attempt()
    } catch (again) {
      if (again instanceof StoreProblem) throw again
      throw new StoreProblem('read_failed', `${basename(path)}: ${messageOf(again)}`)
    }
  }
}

export const readMail = <T>(path: string, read: (db: DatabaseSync) => T): T => using(path, MAIL_COLUMNS, read)
export const readItems = <T>(path: string, read: (db: DatabaseSync) => T): T => using(path, ITEM_COLUMNS, read)
export const readSessions = <T>(path: string, read: (db: DatabaseSync) => T): T => using(path, SESSION_COLUMNS, read)
