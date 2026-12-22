// Reads the cards on this computer's board of work ("Items"). Whatever is wrong there only means no cards.
import type { DatabaseSync } from 'node:sqlite'
import type { BotKey, CardRef, Line } from '../protocol.ts'
import { questionIn } from './card.ts'
import { StoreProblem } from './errors.ts'
import { missingColumns, QUESTION_COLUMNS, readItems, rows } from './store.ts'

export type BoardCard = CardRef & {
  readonly owner: BotKey
  /** Its own chat, on the computer it is on. */
  readonly chat: string | null
  readonly createdAt: number
  readonly closedAt: number | null
}

/** A card that waits for the computer's owner. */
export type Asking = {
  /** Null when it asks without words. */
  readonly question: Line | null
  /** When it asked, to tell which one did last. */
  readonly at: number
}
type Cards = {
  readonly mark: number | null
  readonly cards: readonly BoardCard[]
  /** By `CardRef.id`. */
  readonly asking: ReadonlyMap<string, Asking>
}

export type Board = {
  /** Another number whenever something happened to a card; null without a board. */
  mark(): number | null
  /** Not even the title of a hidden bot's card is read, nor what it asks. */
  read(isHidden: (bot: BotKey) => boolean): Cards
}

type CardRow = { uid: string; number: number; owner: string; chat: string | null; title: string; created_at: number; closed_at: number | null }

export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** Needs `owner_hidden`. */
function readAsking(db: DatabaseSync): Map<string, Asking> {
  if (missingColumns(db, QUESTION_COLUMNS).length > 0) return new Map()
  const found = rows<{ uid: string; data: string | null; at: number | null }>(
    db,
    `SELECT i.uid, e.data, e.created_at AS at FROM items i LEFT JOIN item_events e ON e.id = i.question_event
     WHERE i.status = 'needs_you' AND NOT owner_hidden(i.owner_bot_id)`
  )
  return new Map(found.map(({ uid, data, at }) => [uid, { question: data === null ? null : questionIn(data), at: at ?? 0 }]))
}

export function createBoard(path: string): Board {
  const none: Cards = { mark: null, cards: [], asking: new Map() }
  let last = none
  /** What cannot be read just now is as it was. */
  const attempt = <T>(read: () => T, before: T, none: T): T => {
    try {
      return read()
    } catch (error) {
      return error instanceof StoreProblem && error.code === 'read_failed' ? before : none
    }
  }
  const MARK = 'SELECT ifnull(max(id), 0) AS mark FROM item_events'
  return {
    mark: () => attempt(() => readItems(path, (db) => rows<{ mark: number }>(db, MARK)[0]?.mark ?? 0), last.mark, null),
    read(isHidden) {
      const cards = last.cards.filter(({ owner }) => !isHidden(owner))
      const ids = new Set(cards.map(({ id }) => id))
      const visible = { mark: last.mark, cards, asking: new Map([...last.asking].filter(([id]) => ids.has(id))) }
      last = attempt(
        () =>
          readItems(path, (db) => {
            db.function('owner_hidden', { deterministic: true }, (id) => Number(isHidden(String(id))))
            const cards = rows<CardRow>(
              db,
              `SELECT uid, number, owner_bot_id AS owner, chat_id AS chat, title, created_at, closed_at
               FROM items WHERE NOT owner_hidden(owner_bot_id) ORDER BY number`
            ).map(
              ({ uid, number, owner, chat, title, created_at: createdAt, closed_at: closedAt }): BoardCard => ({
                id: uid,
                number,
                host: null,
                title: oneLine(title),
                owner,
                chat,
                createdAt,
                closedAt
              })
            )
            return { mark: rows<{ mark: number }>(db, MARK)[0]?.mark ?? 0, cards, asking: readAsking(db) }
          }),
        visible,
        none
      )
      return last
    }
  }
}
