// Remembers the cards on paired computers' boards, also while those are off.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { oneLine, type BoardCard } from './board.ts'
import { writeWhole } from './cache.ts'
import { digest } from './digest.ts'
import type { Environment } from './environment.ts'
import { messageOf } from './errors.ts'
import type { KnownBot, RemoteBot } from './identity.ts'
import { resultOf } from './orca-cli.ts'
import type { Roster } from './roster.ts'

const FILE = 'cards.json'
const FORMAT = 1
const FRESH_MS = 60 * 60 * 1000
const RETRY_MS = 10 * 60 * 1000
/** New mail is a reason to look before the hour is over, but not at every letter. */
const EARLY_MS = 5 * 60 * 1000
const MAX_RUNNING = 4
const MAX_PAGES = 100

/** As kept on disk. */
type SavedCard = {
  readonly number: number
  readonly title: string
  /** A bot's id over there. */
  readonly owner: string
  /** Null for a card that has none, or only its bot's Home Chat. */
  readonly chat: string | null
  readonly createdAt: number
  readonly closedAt: number | null
}
type Host = {
  readonly triedAt: number
  /** Whether every bot's cards were listed then. */
  readonly isWhole: boolean
  /** When a bot from there had last been seen in the mail by then. */
  readonly seenAt: number
  /** By the id of the bot that was asked about. */
  readonly bots: Readonly<Record<string, readonly SavedCard[]>>
}

export type AwayBoard = {
  /** Without the cards of bots that are gone, or that `isHidden` picks. */
  cards(isHidden: (host: string, bot: string) => boolean): BoardCard[]
  /** Changes whenever `cards` would. */
  revision(): string
  /** Starts looking in the background wherever it is time to. Hidden bots are not asked about. */
  refresh(bots: readonly RemoteBot[], isHidden: (host: string, bot: string) => boolean): void
}

const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string'
const isTimeOrNull = (value: unknown): value is number | null => value === null || typeof value === 'number'

function isSavedCard(value: unknown): value is SavedCard {
  const card = (value ?? {}) as Partial<Record<keyof SavedCard, unknown>>
  return (
    Number.isInteger(card.number) &&
    typeof card.title === 'string' &&
    typeof card.owner === 'string' &&
    isTextOrNull(card.chat) &&
    typeof card.createdAt === 'number' &&
    isTimeOrNull(card.closedAt)
  )
}

function isHost(value: unknown): value is Host {
  const host = (value ?? {}) as Partial<Record<keyof Host, unknown>>
  return (
    typeof host.triedAt === 'number' &&
    typeof host.isWhole === 'boolean' &&
    typeof host.seenAt === 'number' &&
    typeof host.bots === 'object' &&
    host.bots !== null &&
    Object.values(host.bots).every((cards) => Array.isArray(cards) && cards.every(isSavedCard))
  )
}

/** Null for a row that is no card. */
function toSaved(row: unknown): SavedCard | null {
  const { number, title, owner, createdAt, closedAt, chat } = (row ?? {}) as Record<string, unknown>
  const { id, kind } = (chat ?? {}) as Record<string, unknown>
  const card = {
    number,
    title: typeof title === 'string' ? oneLine(title) : null,
    owner: ((owner ?? {}) as Record<string, unknown>)['botId'],
    // A Home Chat is about everything, so it says nothing about a card.
    chat: typeof id === 'string' && kind !== 'home' ? id : null,
    createdAt,
    closedAt: closedAt ?? null
  }
  return isSavedCard(card) ? card : null
}

export function createAwayBoard(env: Pick<Environment, 'cacheDir' | 'runOrca' | 'now'>, roster: Roster, changed: () => void, log: (message: string) => void): AwayBoard {
  const running = new Set<string>()
  let hosts: ReadonlyMap<string, Host> | null = null
  let revision = ''

  function use(next: ReadonlyMap<string, Host>): void {
    hosts = next
    revision = digest([...next].map(([host, { bots }]) => [host, bots]))
  }

  /** What is damaged or in another format counts as never fetched. */
  function load(): ReadonlyMap<string, Host> {
    if (hosts) return hosts
    const found = new Map<string, Host>()
    try {
      const saved = JSON.parse(readFileSync(join(env.cacheDir, FILE), 'utf8')) as { format?: unknown; hosts?: Record<string, unknown> }
      for (const [name, host] of saved.format === FORMAT ? Object.entries(saved.hosts ?? {}) : []) if (isHost(host)) found.set(name, host)
    } catch {
      // Nothing fetched yet.
    }
    use(found)
    return found
  }

  async function cardsOf(bot: string, host: string): Promise<SavedCard[]> {
    const cards: SavedCard[] = []
    let cursor: string | null = null
    for (let page = 0; page < MAX_PAGES; page++) {
      const command = ['bot', 'item', 'list', '--bot', bot, '--all', '--limit', '100', '--environment', host, ...(cursor === null ? [] : ['--cursor', cursor]), '--json']
      const { items, nextCursor } = resultOf(await env.runOrca(command))
      if (!Array.isArray(items)) throw new Error('not a list of items')
      cards.push(...items.flatMap((row) => toSaved(row) ?? []))
      if (typeof nextCursor !== 'string' || !nextCursor) return cards
      cursor = nextCursor
    }
    throw new Error('the list of items has no end')
  }

  async function look(host: string, asked: readonly KnownBot[], seenAt: number): Promise<void> {
    const triedAt = env.now()
    const before = load().get(host)?.bots ?? {}
    const found = new Map<string, readonly SavedCard[]>()
    for (let i = 0; i < asked.length; i += MAX_RUNNING) {
      const batch = asked.slice(i, i + MAX_RUNNING)
      const failures: string[] = []
      await Promise.all(
        batch.map(async ({ id, name }) => {
          try {
            found.set(id, await cardsOf(name, host))
          } catch (error) {
            failures.push(messageOf(error))
          }
        })
      )
      if (failures[0] !== undefined) log(`cards on ${host} not listed: ${failures[0]}`)
      // It is off, so there is no use in waiting for every other bot as well.
      if (failures.length === batch.length) break
    }
    const bots = Object.fromEntries(asked.map(({ id }) => [id, found.get(id) ?? before[id] ?? []]))
    const next = new Map(load()).set(host, { triedAt, isWhole: found.size === asked.length, seenAt, bots })
    use(next)
    writeWhole(env.cacheDir, FILE, JSON.stringify({ format: FORMAT, hosts: Object.fromEntries(next) }))
  }

  function isDue(host: string, asked: readonly KnownBot[], seenAt: number): boolean {
    if (running.has(host) || asked.length === 0) return false
    const last = load().get(host)
    const age = last ? env.now() - last.triedAt : Infinity
    if (!last || age < 0 || age >= (last.isWhole ? FRESH_MS : RETRY_MS)) return true
    return age >= EARLY_MS && (seenAt > last.seenAt || asked.some(({ id }) => !last.bots[id]))
  }

  return {
    cards(isHidden) {
      return [...load()].flatMap(([host, { bots }]) => {
        const owners = new Map(roster.botsOn(host).map((bot) => [bot.id, bot]))
        const cards = new Map<number, BoardCard>()
        for (const { number, title, owner: id, chat, createdAt, closedAt } of Object.values(bots).flat()) {
          const owner = owners.get(id)
          if (owner && !isHidden(host, id)) cards.set(number, { id: `${number}@${host}`, number, host, title, owner: owner.key, chat, createdAt, closedAt })
        }
        return [...cards.values()]
      })
    },
    revision() {
      load()
      return revision
    },
    refresh(bots, isHidden) {
      for (const host of roster.hosts()) {
        const asked = roster.botsOn(host).filter((bot) => !bot.name.startsWith('-') && !isHidden(host, bot.id))
        const seenAt = Math.max(0, ...bots.filter((bot) => bot.host === host).map(({ at }) => at))
        if (!isDue(host, asked, seenAt)) continue
        const before = revision
        running.add(host)
        look(host, asked, seenAt)
          .catch((error: unknown) => log(`cards on ${host} not kept: ${messageOf(error)}`))
          .finally(() => {
            running.delete(host)
            if (revision !== before) changed()
          })
      }
    }
  }
}
