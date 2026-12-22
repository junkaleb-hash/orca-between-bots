// Keeps the one current picture of all conversations and decides when it is out of date.
import type { DatabaseSync } from 'node:sqlite'
import type { Bot, BotKey, CardRef, ConversationList, Line } from '../protocol.ts'
import { openAccess } from './access.ts'
import type { AwayBoard } from './away-board.ts'
import type { Asking, Board, BoardCard } from './board.ts'
import { botOfDirectory, createRegistry, parseHidden, type Hidden, type Registry } from './bots.ts'
import { BRIEF_SOURCE_CHARS, briefOf } from './brief.ts'
import { buildThreads, buildTopics, type Item, type Thread, type TopicThread } from './conversations.ts'
import { digest } from './digest.ts'
import type { Environment } from './environment.ts'
import { messageOf, StoreProblem } from './errors.ts'
import { readPosts, type Mailed, type Post, type Room } from './groups.ts'
import type { Homes } from './homes.ts'
import type { RemoteBot } from './identity.ts'
import { hasNewMail, readLetters, readMark, type Letter, type Mark } from './letters.ts'
import { createMatcher } from './matching.ts'
import { displayName } from './names.ts'
import type { Roster } from './roster.ts'
import { readMail, readSessions, rows } from './store.ts'

/** By `messages.sequence`. */
export type Briefs = ReadonlyMap<number, Line>

export type Snapshot = {
  readonly revision: string
  readonly threads: readonly Thread[]
  readonly topics: readonly TopicThread[]
  /** Those that the newest message of each conversation and topic needs. */
  readonly briefs: Briefs
  /** Null for a hidden bot's. */
  readonly homes: ReadonlyMap<string, BotKey | null>
  readonly bots: ReadonlyMap<BotKey, Bot>
  /** Those of `bots` that live on paired computers, and deleted ones, which may come back. */
  readonly remotes: ReadonlyMap<BotKey, RemoteBot>
  /** Those that some message has, by id. */
  readonly cards: ReadonlyMap<string, BoardCard>
  /** All cards on this computer's board that wait for its owner, by id. `revision` leaves them out. */
  readonly asking: ReadonlyMap<string, Asking>
  readonly registry: Registry
  readonly hidden: Hidden
  /** Whether the bot with this id, on that computer, has to stay out; also when nobody can say who it is. */
  isHiddenBot(host: string | null, id: string): boolean
  readonly problem: ConversationList['problem']
}

export type Mailroom = {
  current(): Promise<Snapshot>
  /** Null when nothing about the mail or the cards here changed since `seen`. */
  currentIfNewMail(seen: Snapshot | null): Promise<Snapshot | null>
  /** Reads the beginning of each of these messages whose text says what it is about. */
  briefs(items: readonly Item[]): Briefs
  /** The whole text; null when Orca has cleared it. */
  text(seq: number): string | null
}

function readBriefs(db: DatabaseSync, items: readonly Item[]): Briefs {
  const wanted = items.flatMap(({ subject, isNamesake, source }) => ((subject === null || isNamesake) && source.in === 'mail' ? [source.seq] : []))
  if (wanted.length === 0) return new Map()
  const found = rows<{ seq: number; text: string }>(
    db,
    `SELECT sequence AS seq, substr(body, 1, ${BRIEF_SOURCE_CHARS}) AS text FROM messages WHERE sequence IN (SELECT value FROM json_each(?))`,
    JSON.stringify(wanted)
  )
  return new Map(found.map(({ seq, text }) => [seq, briefOf(text)]))
}

/** Null leaves out what Orca has cleared. */
function readTexts(db: DatabaseSync, sequences: readonly number[]): Map<number, string> {
  const found = rows<{ seq: number; body: string }>(
    db,
    'SELECT sequence AS seq, body FROM messages WHERE sequence IN (SELECT value FROM json_each(?))',
    JSON.stringify(sequences)
  )
  return new Map(found.map(({ seq, body }) => [seq, body]))
}

function readMailed(db: DatabaseSync, room: Room, letters: readonly Letter[]): Mailed[] {
  const text = db.prepare('SELECT body FROM messages WHERE sequence = ?')
  return letters.flatMap(({ id, room: place, to, replies }) =>
    place === room ? replies.map(({ seq }) => ({ letter: id, bot: to.bot, body: (text.get(seq) as { body: string }).body })) : []
  )
}

/** What local bots were called when they spoke in a group. */
function namesInGroups(said: readonly { readonly posts: readonly Post[] }[]): Map<BotKey, string> {
  return new Map(said.flatMap(({ posts }) => posts).flatMap(({ from, name }) => (from !== null && name ? [[from, name] as const] : [])))
}

function describeBots(
  keys: ReadonlySet<BotKey>,
  registry: Registry,
  remotes: ReadonlyMap<BotKey, RemoteBot>,
  /** For bots that were deleted here and still have their words in a group. */
  named: ReadonlyMap<BotKey, string>
): Map<BotKey, Bot> {
  const bots = [...keys].map((key) => {
    const here = registry.byId.get(key)
    const bot = here ?? remotes.get(key)
    const name = bot?.name ?? named.get(key) ?? key
    const host = here ? null : (remotes.get(key)?.host ?? null)
    return { key, name: name.trim(), short: displayName(name), isHere: here !== undefined, host, avatarVersion: bot?.picture?.version ?? null }
  })
  const keepsShortName = ({ key, short, isHere }: (typeof bots)[number]): boolean => {
    const rivals = bots.filter((other) => other.short === short && other.key !== key)
    return rivals.length === 0 || (isHere && !rivals.some((other) => other.isHere))
  }
  return new Map(
    bots.map((bot) => [bot.key, { name: keepsShortName(bot) ? bot.short : bot.name, host: bot.host, avatarVersion: bot.avatarVersion }])
  )
}

export function createMailroom(
  env: Environment,
  roster: Roster,
  board: Board,
  awayBoard: AwayBoard,
  localHomes: (registry: Registry) => Promise<Homes>,
  hiddenBots: () => Promise<string>
): Mailroom {
  /** `mark` is null after a failure, which makes the next look a full one. */
  let last: { readonly key: string; mark: Mark | null; boardMark: number | null; readonly cards: string; snapshot: Snapshot } | null = null
  const match = createMatcher()
  const readRegistry = createRegistry(env.botsDir)
  // A record can be large, and a chat neither moves nor becomes another kind.
  const directories = new Map<string, string>()
  const homeChats = new Map<string, boolean>()

  type Loaded = Omit<Snapshot, 'revision' | 'registry' | 'hidden' | 'problem'> & { readonly boardMark: number | null; readonly boardCards: readonly BoardCard[] }
  function load(db: DatabaseSync, registry: Registry, setting: Hidden, here: Homes): Loaded {
    return readSessions(env.sessionDb, (sessions) => {
      const record = sessions.prepare(`SELECT json_extract(record_json, '$.launchDirectory') AS directory FROM agent_session_records WHERE session_id = ?`)
      const directoryOf = (chatId: string): string | null => {
        const known = directories.get(chatId)
        if (known) return known
        const directory = (record.get(chatId) as { directory: string | null } | undefined)?.directory ?? null
        if (directory) directories.set(chatId, directory)
        return directory
      }
      const conversationName = sessions.prepare(`SELECT json_extract(record_json, '$.conversationName') AS name FROM agent_session_records WHERE session_id = ?`)
      const isHome = (chatId: string): boolean => {
        const found = homeChats.has(chatId) ? undefined : (conversationName.get(chatId) as { name: string | null } | undefined)
        if (found) homeChats.set(chatId, found.name === 'Home')
        return homeChats.get(chatId) ?? false
      }
      const access = openAccess(db, setting, registry, roster)
      const { letters, named: byLetters } = readLetters(db, access, ({ type, id }) => {
        if (type === 'bot') return registry.byId.has(id) ? id : null
        const directory = directoryOf(id)
        return directory ? (botOfDirectory(registry, env.botsDir, directory)?.id ?? null) : null
      })
      const said = access.rooms.shown.map((room) => ({ room, posts: readPosts(db, room, access.remote, readMailed(db, room, letters)) }))
      const remotes = new Map(access.remote.all.map((bot) => [bot.key, bot]))
      const isHidden = ({ names }: RemoteBot): boolean => [...names].some((name) => setting.bot(null, name))
      const isHiddenBot = (host: string | null, id: string): boolean => {
        // Without any name, it may be the hidden one that no bot here is.
        if (host === null) return access.hidden.bot(id, null) || (access.hidden.hasUnresolved && !registry.byId.has(id) && !byLetters.has(id))
        const bot = remotes.get(roster.botsOn(host).find((one) => one.id === id)?.key ?? '')
        return !bot || isHidden(bot)
      }
      const { mark: boardMark, cards: boardCards, asking } = board.read((id) => isHiddenBot(null, id))
      const names = new Map(
        letters
          .flatMap(({ from, to }) => [from.bot, to.bot])
          .map((bot) => [bot, [registry.byId.get(bot)?.name ?? byLetters.get(bot) ?? [], ...(remotes.get(bot)?.names ?? [])].flat().flatMap((name) => [name.trim(), displayName(name)])])
      )
      const about = match(letters, [...boardCards, ...awayBoard.cards(isHiddenBot)], { isHome, names, textsOf: (sequences) => readTexts(db, sequences) })
      const refs = new Map([...about].map(([letter, { id, number, host, title }]): [string, CardRef] => [letter, { id, number, host, title }]))
      const threads = buildThreads(letters, said, access.isGone, refs)
      const topics = buildTopics(threads)
      const present = new Set(threads.flatMap(({ items }) => items.flatMap(({ card }) => card?.id ?? [])))
      const cards = new Map([...about.values()].filter(({ id }) => present.has(id)).map((card) => [card.id, card]))
      const homes = new Map<string, BotKey | null>()
      for (const bot of remotes.values()) if (bot.home !== null) homes.set(bot.home, isHidden(bot) ? null : bot.key)
      for (const [home, id] of here) homes.set(home, setting.bot(id, registry.byId.get(id)?.name ?? null) ? null : id)
      const shown = new Set([
        ...threads.flatMap(({ members, items }) => [...members, ...items.flatMap(({ from }) => from ?? [])]),
        ...[...homes.values()].flatMap((key) => key ?? [])
      ])
      const bots = describeBots(shown, registry, remotes, new Map([...namesInGroups(said), ...byLetters]))
      const newest = [...threads, ...topics].flatMap(({ items }) => items.at(-1) ?? [])
      const known = new Map([...remotes].filter(([key, bot]) => bots.has(key) || (bot.isGone && !isHidden(bot))))
      return { threads, topics, briefs: readBriefs(db, newest), homes, bots, remotes: known, cards, asking, isHiddenBot, boardMark, boardCards }
    })
  }

  /** Most of what happens to cards is talk, or a question; neither changes what the messages are about. */
  function isSameBoard(before: NonNullable<typeof last>): boolean {
    if (board.mark() === before.boardMark) return true
    const { mark, cards, asking } = board.read((id) => before.snapshot.isHiddenBot(null, id))
    if (digest(cards) !== before.cards) return false
    before.boardMark = mark
    if (JSON.stringify([...asking]) !== JSON.stringify([...before.snapshot.asking])) before.snapshot = { ...before.snapshot, asking }
    return true
  }

  async function current(): Promise<Snapshot> {
    const setting = await hiddenBots()
    const registry = readRegistry()
    const hidden = parseHidden(setting, registry)
    const here = await localHomes(registry)
    const key = JSON.stringify([setting, registry.bots, registry.isWhole, roster.revision(), awayBoard.revision(), [...here]])
    try {
      return readMail(env.mailDb, (db) => {
        const mark = readMark(db)
        if (last?.key === key && last.mark && !hasNewMail(db, last.mark, mark) && isSameBoard(last)) {
          last.mark = mark
          return last.snapshot
        }
        const { boardMark, boardCards, ...loaded } = load(db, registry, hidden, here)
        // Topics are made of the threads alone, cards and titles included.
        const snapshot: Snapshot = { ...loaded, revision: digest([loaded.threads, [...loaded.homes], [...loaded.bots]]), registry, hidden, problem: null }
        last = { key, mark, boardMark, cards: digest(boardCards), snapshot }
        return snapshot
      })
    } catch (error) {
      const problem = error instanceof StoreProblem ? { code: error.code, detail: error.message } : { code: 'read_failed' as const, detail: messageOf(error) }
      const snapshot: Snapshot = { revision: digest(problem), threads: [], topics: [], briefs: new Map(), homes: new Map(), bots: new Map(), remotes: new Map(), cards: new Map(), asking: new Map(), registry, hidden, isHiddenBot: () => true, problem }
      last = { key, mark: null, boardMark: null, cards: '', snapshot }
      return snapshot
    }
  }

  return {
    current,
    async currentIfNewMail(seen) {
      const mark = last?.mark
      if (last && mark) {
        try {
          const unchanged = readMail(env.mailDb, (db) => {
            const now = readMark(db)
            return hasNewMail(db, mark, now) ? null : now
          })
          if (unchanged && isSameBoard(last)) {
            last.mark = unchanged
            // Somebody else may have looked in the meantime.
            return last.snapshot === seen ? null : last.snapshot
          }
        } catch {
          // `current` says what is wrong.
        }
      }
      return current()
    },
    briefs: (items) => readMail(env.mailDb, (db) => readBriefs(db, items)),
    text: (seq) => readMail(env.mailDb, (db) => rows<{ body: string }>(db, 'SELECT body FROM messages WHERE sequence = ?', seq)[0]?.body ?? null)
  }
}
