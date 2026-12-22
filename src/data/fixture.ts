// A made-up Orca for tests: its real table definitions, invented bots, and a fake `orca` object.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { PluginRequests } from 'orca'
import type { OrcaWorkerApi } from 'orca/worker'
import { speak } from '../panel/language.ts'
import { lineOf } from '../panel/names.ts'
import type { Card, Message } from '../protocol.ts'
import { start } from '../worker.ts'
import type { Environment } from './environment.ts'
import type { Workspace } from './homes.ts'

const MAIL_SCHEMA = `
CREATE TABLE messages (
  id            TEXT NOT NULL,
  run_id        TEXT NOT NULL DEFAULT 'run_legacy_local',
  delivery_contract TEXT NOT NULL DEFAULT 'current_delivery'
    CHECK(delivery_contract IN ('legacy_direct', 'current_delivery', 'audit_only')),
  from_handle   TEXT NOT NULL,
  to_handle     TEXT NOT NULL,
  subject       TEXT NOT NULL,
  body          TEXT NOT NULL DEFAULT '',
  type          TEXT NOT NULL DEFAULT 'status'
    CHECK(type IN (
      'status', 'dispatch', 'worker_done', 'merge_ready',
      'escalation', 'handoff', 'decision_gate', 'question', 'heartbeat'
    )),
  priority      TEXT NOT NULL DEFAULT 'normal'
    CHECK(priority IN ('normal', 'high', 'urgent')),
  thread_id     TEXT,
  payload       TEXT,
  read          INTEGER NOT NULL DEFAULT 0,
  sequence      INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  delivered_at  TEXT,
  sender_pane_key TEXT,
  pointer_enter_pending INTEGER NOT NULL DEFAULT 0,
  pointer_pty_id TEXT,
  pointer_process_incarnation TEXT
, answer_sender_snapshot TEXT, reply_to TEXT, whole_offer_operation_id TEXT);
CREATE UNIQUE INDEX idx_messages_id ON messages(id);
CREATE INDEX idx_inbox ON messages(to_handle, read);
CREATE INDEX idx_thread ON messages(thread_id);
CREATE TABLE run_coordinator_handles (
  run_id          TEXT NOT NULL,
  terminal_handle TEXT NOT NULL,
  first_bound_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (run_id, terminal_handle)
);
CREATE TABLE peer_mail_messages (
  message_id      TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  sender_label    TEXT NOT NULL,
  remote_party    TEXT
);
CREATE TABLE bot_requests (
  message_id  TEXT PRIMARY KEY,
  root_key    TEXT NOT NULL,
  from_bot_id TEXT,
  to_bot_id   TEXT NOT NULL,
  purpose     TEXT NOT NULL CHECK(purpose IN ('status', 'handoff', 'question')),
  depth       INTEGER NOT NULL,
  record      TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  send_key    TEXT
, taken_by TEXT, awaiting INTEGER);
CREATE TABLE bot_request_outcomes (
  message_id  TEXT PRIMARY KEY,
  outcome     TEXT NOT NULL CHECK(outcome IN ('answered', 'posted', 'unanswered', 'dropped')),
  recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
, ended_at TEXT);`

const GROUP_SCHEMA = `
CREATE TABLE bot_groups (id TEXT PRIMARY KEY, record TEXT NOT NULL);
CREATE TABLE bot_group_messages (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
      group_id TEXT NOT NULL, record TEXT NOT NULL);
CREATE TABLE bot_group_operations (operation_id TEXT PRIMARY KEY, message_id TEXT NOT NULL);
CREATE TABLE bot_group_remote_asks (request_id TEXT PRIMARY KEY, message_id TEXT NOT NULL);
CREATE TABLE bot_group_peer_mail_operations (message_id TEXT PRIMARY KEY, operation_id TEXT NOT NULL);
CREATE TABLE bot_group_reply_intents (
      reply_order INTEGER PRIMARY KEY, session_id TEXT NOT NULL, turn_id TEXT NOT NULL,
      group_id TEXT NOT NULL, thread_id TEXT, after_sequence INTEGER NOT NULL, ended_at INTEGER NOT NULL,
      UNIQUE(session_id, turn_id));
CREATE TABLE bot_group_posted_replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT, operation_id TEXT NOT NULL UNIQUE,
      message_id TEXT NOT NULL UNIQUE,
      group_id TEXT NOT NULL, thread_id TEXT NOT NULL, after_sequence INTEGER NOT NULL,
      reply_order INTEGER NOT NULL, turn_excerpt TEXT, reply_tie INTEGER);`

const ITEM_SCHEMA = `
CREATE TABLE items (uid TEXT PRIMARY KEY, number INTEGER NOT NULL UNIQUE, owner_bot_id TEXT NOT NULL, chat_id TEXT, title TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, closed_at INTEGER, last_event_id INTEGER, question_event INTEGER);
CREATE TABLE item_events (id INTEGER PRIMARY KEY AUTOINCREMENT, item_uid TEXT NOT NULL, kind TEXT NOT NULL, actor TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);
`

export const HOST = 'cloud-lab'
const DAY_ONE = Date.UTC(2026, 0, 5, 9)
/** Minutes after the fixture's first morning. */
export const minute = (minutes: number): number => DAY_ONE + minutes * 60_000
const sqlTime = (minutes: number) => new Date(minute(minutes)).toISOString().slice(0, 19).replace('T', ' ')

export type Person = { readonly id: string; readonly name: string }
/** A card there; `owner` is a bot's id, its own bot's by default, and the times are in minutes. */
type CloudCard = { number: number; title: string; at: number; closedAt?: number; chat?: string; kind?: 'home' | 'chat'; owner?: string }
/** A bot on a paired computer, as that computer would tell. */
export type CloudBot = Person & { avatar?: string | null; avatarColor?: string; png?: Uint8Array; dir?: string; home?: string } & {
  /** Null when they cannot be listed. */
  chats?: readonly string[] | null
  /** Null when they cannot be listed. */
  cards?: readonly CloudCard[] | null
  /** What its cards that need the owner ask, as `orca` tells it; null when that cannot be listed. */
  asks?: readonly { number: number; question: object | null; at?: number }[] | null
  /** Its record is being written right now. */
  isHalf?: boolean
}
export type Chat = { readonly id: string; readonly bot: Person }
type LetterOptions = {
  from: Chat
  to: Chat
  at: number
  title: string
  kind?: 'question' | 'handoff' | 'status'
  body?: string
  toHandle?: string
}

let counter = 0
const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`
export const handleOf = (chat: Chat): string => `orca_session_id:${chat.id}`

/** What the script prints on a computer with these bots. */
export function told(bots: readonly CloudBot[]): string {
  const file = (kind: string, bytes: Uint8Array) => `@${kind} ${bytes.length}\n${Buffer.from(bytes).toString('base64').replace(/.{76}/g, '$&\n')}\n`
  const files = bots.map(({ png, chats: _chats, cards: _cards, asks: _asks, home: _home, dir, isHalf, ...record }) => file('dir', Buffer.from(dir ?? record.id)) + file('bot', Buffer.from(JSON.stringify(record).slice(0, isHalf ? 9 : undefined))) + (png ? file('png', png) : ''))
  return `@orca-between-bots 1 begin\n${files.join('')}@orca-between-bots 1 end\n`
}

export class World {
  readonly root = mkdtempSync(join(tmpdir(), 'between-bots-'))
  readonly dataDir = join(this.root, 'orca')
  readonly botsDir = join(this.root, 'bots')
  readonly itemsDb = join(this.dataDir, 'bot-items.sqlite')
  #items: DatabaseSync | null = null
  readonly mailDb = join(this.dataDir, 'orchestration.db')
  readonly sessionDb = join(this.dataDir, 'agent-session-domain.db')
  readonly mail: DatabaseSync
  readonly sessions: DatabaseSync
  readonly cacheDir = join(this.root, 'cache')
  readonly commands: (readonly string[])[] = []
  /** What was started to learn about bots on paired computers. */
  readonly visits: string[] = []
  /** What was asked about cards on paired computers. */
  readonly boards: string[] = []
  /** Whose cards that need the owner were asked for. */
  readonly asked: string[] = []
  /** Holds up that answer. */
  onAsk: (name: string) => Promise<void> = () => Promise.resolve()
  readonly logs: string[] = []
  readonly clouds = new Map<string, readonly CloudBot[]>()
  paired: readonly string[] = [HOST]
  clock = minute(0)
  username = (): string => 'lin'
  /** Whether paired computers list their workspaces. */
  listsHomes = true
  /** What Orca here says when asked for its workspaces. */
  onWorkspaces: () => Promise<readonly Workspace[]> = () => Promise.resolve([])
  /** The setting that lets it use `ssh`, which is off for whoever never touched it. */
  ssh: boolean | undefined = false
  onVisit = (host: string, _signal: AbortSignal): Promise<string> => {
    const bots = this.clouds.get(host)
    return bots ? Promise.resolve(`欢迎登录\n${told(bots)}`) : Promise.reject(new Error('Connection timed out'))
  }
  /** The workspaces that were shown, as by a click in the sidebar. */
  readonly opened: string[] = []
  onOpen: (workspace: string) => Promise<void> = () => Promise.resolve()
  /** What the fake `orca` command does. */
  onCommand: (args: readonly string[], signal?: AbortSignal) => Promise<string> = () => Promise.reject(new Error('unexpected command'))

  constructor() {
    mkdirSync(this.dataDir)
    mkdirSync(this.botsDir)
    this.mail = new DatabaseSync(this.mailDb)
    this.mail.exec(`PRAGMA journal_mode = WAL; ${MAIL_SCHEMA}; ${GROUP_SCHEMA}`)
    this.sessions = new DatabaseSync(this.sessionDb)
    this.sessions.exec('PRAGMA journal_mode = WAL; CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL)')
  }

  /** The board of this computer, which is not there before its first card. */
  get items(): DatabaseSync {
    if (!this.#items) {
      this.#items = new DatabaseSync(this.itemsDb)
      this.#items.exec(`PRAGMA journal_mode = WAL; ${ITEM_SCHEMA}`)
    }
    return this.#items
  }

  /** Something happens to a card. */
  event(uid: string, kind = 'commented', data = '{}', at = 0): number | bigint {
    return this.items.prepare("INSERT INTO item_events (item_uid, kind, actor, data, created_at) VALUES (?, ?, '{}', ?, ?)").run(uid, kind, data, minute(at)).lastInsertRowid
  }

  /** A card needs the owner; `data` is what the event with its question holds. */
  ask(uid: string, data: object | string, at = 0): void {
    this.items.exec('BEGIN')
    const event = this.event(uid, 'commented', typeof data === 'string' ? data : JSON.stringify(data), at)
    this.items.prepare("UPDATE items SET status = 'needs_you', question_event = ? WHERE uid = ?").run(event, uid)
    this.items.exec('COMMIT')
  }

  /** It no longer does. */
  settle(uid: string, status: 'in_progress' | 'done' = 'in_progress', at = 0): void {
    this.items.exec('BEGIN')
    this.items.prepare('UPDATE items SET status = ?, question_event = NULL, closed_at = ? WHERE uid = ?').run(status, status === 'done' ? minute(at) : null, uid)
    this.event(uid, 'status')
    this.items.exec('COMMIT')
  }

  card({ number, owner, title = `卡 ${number}`, chat = null, at = 0, closedAt }: { number: number; owner: Person; title?: string; chat?: Chat | null; at?: number; closedAt?: number }): string {
    const uid = `card-${++counter}`
    this.items
      .prepare('INSERT INTO items (uid, number, owner_bot_id, chat_id, title, status, created_at, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(uid, number, owner.id, chat?.id ?? null, title, closedAt === undefined ? 'in_progress' : 'done', minute(at), closedAt === undefined ? null : minute(closedAt))
    this.event(uid, 'created')
    return uid
  }

  bot(name: string, avatar?: Uint8Array): Person {
    const id = `bot-${++counter}`
    this.rename({ id, name })
    if (avatar) writeFileSync(join(this.botsDir, id, 'avatar.png'), avatar)
    return { id, name }
  }

  rename({ id, name }: Person, look: object = {}): void {
    mkdirSync(join(this.botsDir, id), { recursive: true })
    writeFileSync(join(this.botsDir, id, 'bot.json'), JSON.stringify({ id, name, ...look }))
  }

  remove(bot: Person): void {
    rmSync(join(this.botsDir, bot.id), { recursive: true })
  }

  chat(bot: Person, name = '临时聊天'): Chat {
    const id = uuid()
    this.sessions
      .prepare('INSERT INTO agent_session_records VALUES (?, ?)')
      .run(id, JSON.stringify({ launchDirectory: join(this.botsDir, bot.id), conversationName: name }))
    return { id, bot }
  }

  /** A member's own chat inside a group chat. */
  seat(bot: Person): Chat {
    return { id: `bot-group-member-${this.chat(bot).id}`, bot }
  }

  group(seats: readonly Chat[], more: Record<string, unknown> = {}): string {
    const id = `group-${++counter}`
    const members = seats.map((seat) => ({ botId: seat.bot.id, sessionId: seat.id }))
    const record = { id, name: '一个群', hostId: 'local', revision: 1, createdAt: minute(0), members, remoteMembers: [], replyMode: { kind: 'all' }, ...more }
    this.mail.prepare('INSERT INTO bot_groups VALUES (?, ?)').run(id, JSON.stringify(record))
    return id
  }

  /** One line of a group chat, by the owner unless `more` has another author. */
  said(groupId: string, at: number, text: string, turns: readonly object[] = [], more: { id?: string } & Record<string, unknown> = {}): string {
    const id = more.id ?? `line-${++counter}`
    const record = { id, groupId, author: { kind: 'owner' }, text, createdAt: minute(at), turns, ...more }
    this.mail.prepare('INSERT INTO bot_group_messages (id, group_id, record) VALUES (?, ?, ?)').run(id, groupId, JSON.stringify(record))
    return id
  }

  /** What one bot did about such a line; without `reply` it is still at it. */
  turn(seat: Chat, more: Record<string, unknown> = {}): { operationId: string } {
    return { operationId: `op-${++counter}`, botId: seat.bot.id, botName: seat.bot.name, avatar: null, agent: 'claude', sessionId: seat.id, ...more } as { operationId: string }
  }

  message(values: Record<string, SQLInputValue>): string {
    const row: Record<string, SQLInputValue> = { id: `msg_${++counter}`, ...values }
    const names = Object.keys(row)
    this.mail.prepare(`INSERT INTO messages (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...Object.values(row))
    return String(row['id'])
  }

  #request(id: string, fromId: string | null, to: Person, kind: string, record: object, at: number): void {
    this.mail
      .prepare('INSERT INTO bot_requests (message_id, root_key, from_bot_id, to_bot_id, purpose, depth, record, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)')
      .run(id, id, fromId, to.id, kind, JSON.stringify(record), sqlTime(at))
  }

  letter({ from, to, at, title, kind = 'question', body = `${title}的正文`, toHandle = handleOf(to) }: LetterOptions): string {
    const id = `msg_${++counter}`
    this.message({ id, thread_id: id, from_handle: handleOf(from), to_handle: toHandle, subject: title, body, type: kind, created_at: sqlTime(at) })
    this.#request(id, from.bot.id, to.bot, kind, { fromBotId: from.bot.id, fromBotName: from.bot.name, toBotId: to.bot.id, toBotName: to.bot.name }, at)
    return id
  }

  answer(letterId: string, from: Chat, to: Chat, at: number, body = '回信正文'): string {
    return this.message({
      thread_id: letterId,
      reply_to: letterId,
      from_handle: handleOf(from),
      to_handle: handleOf(to),
      subject: 'Re: 回信标题',
      body,
      payload: JSON.stringify({ requestId: letterId, botAnswer: { from: from.bot.name } }),
      created_at: sqlTime(at)
    })
  }

  outcome(letterId: string, outcome: 'answered' | 'posted' | 'unanswered' | 'dropped', at = 24 * 60): void {
    this.mail.prepare('INSERT INTO bot_request_outcomes (message_id, outcome, recorded_at) VALUES (?, ?, ?)').run(letterId, outcome, sqlTime(at))
  }

  /** From the paired computer to a chat here. */
  letterFromCloud(from: Person, fromChat: string, to: Chat, at: number, title: string, host = HOST): string {
    const id = `msg_${++counter}`
    this.message({ id, thread_id: id, from_handle: `${fromChat} on ${host}`, to_handle: handleOf(to), subject: title, body: `${title}的正文`, type: 'question', created_at: sqlTime(at) })
    this.#request(id, null, to.bot, 'question', { fromBotId: null, fromBotName: from.name, fromPairedComputer: host, toBotId: to.bot.id, toBotName: to.bot.name }, at)
    this.#peer(id)
    return id
  }

  /** An answer from the paired computer to a letter that was sent there. */
  answerFromCloud(letterId: string, from: Person, fromChat: string, toHandle: string, at: number, title: string, answers = 'your question', body = '云端回信正文'): string {
    const id = this.message({
      thread_id: letterId,
      reply_to: letterId,
      from_handle: `${fromChat} on ${HOST}`,
      to_handle: toHandle,
      subject: `Re: ${title}`,
      body,
      payload: JSON.stringify({ requestId: letterId, botAnswer: { from: from.name, answers } }),
      created_at: sqlTime(at)
    })
    this.#peer(id)
    return id
  }

  #peer(id: string): void {
    this.mail.prepare('INSERT INTO peer_mail_messages (message_id, conversation_id, sender_label) VALUES (?, ?, ?)').run(id, 'peer_1', 'peer')
  }

  /** What `orca orchestration inbox` finds, by mailbox; one that is not listed cannot be reached. */
  onInbox(mailboxes: Record<string, { id: string; body: string; at: number; requestId?: string }[]>): void {
    this.onCommand = (args) => {
      const mails = mailboxes[args[args.indexOf('--terminal') + 1] ?? '']
      if (!mails) return Promise.reject(new Error('no route'))
      const messages = mails.map(({ id, body, at, requestId }) => ({
        id,
        body,
        created_at: new Date(minute(at)).toISOString(),
        payload: requestId ? JSON.stringify({ requestId }) : null
      }))
      return Promise.resolve(JSON.stringify({ result: { messages } }))
    }
  }

  bindRun(run: string, chat: Chat, at: number): void {
    this.mail.prepare('INSERT INTO run_coordinator_handles VALUES (?, ?, ?)').run(run, handleOf(chat), sqlTime(at))
  }

  /** The worker, as a panel sees it. */
  open(options: Partial<Environment> = {}): Worker {
    const handlers = new Map<string, (input: unknown, context: { signal: AbortSignal }) => unknown>()
    const listeners = new Set<(change: { key: string }) => void>()
    let hiddenBots = ''
    const changed = (key: string) => {
      for (const listener of listeners) listener({ key })
    }
    const orca = {
      panels: { handle: (name: string, handler: (input: unknown, context: { signal: AbortSignal }) => unknown) => handlers.set(name, handler) },
      settings: {
        get: (key: string) => Promise.resolve(key === 'hiddenBots' ? hiddenBots : key === 'fetchPairedBotAvatarsViaSsh' ? this.ssh : undefined),
        onDidChange: (listener: (change: { key: string }) => void) => listeners.add(listener)
      },
      host: {
        call: async (method: string, params?: { workspaceId: string }) => {
          if (method === 'workspace.list') return { workspaces: await this.onWorkspaces(), truncated: false }
          if (method !== 'workspace.open' || !params) throw new Error(`unknown method ${method}`)
          this.opened.push(params.workspaceId)
          await this.onOpen(params.workspaceId)
          return { opened: true }
        }
      },
      log: (message: string) => this.logs.push(message)
    }
    start(orca as unknown as OrcaWorkerApi, {
      mailDb: this.mailDb,
      sessionDb: this.sessionDb,
      itemsDb: this.itemsDb,
      botsDir: this.botsDir,
      cacheDir: this.cacheDir,
      now: () => this.clock,
      username: () => this.username(),
      fetchBots: (host, _isAllowed, signal) => {
        this.visits.push(`ssh ${host}`)
        return this.onVisit(host, signal)
      },
      runOrca: (args, signal) => {
        const answer = (result: object) => Promise.resolve(JSON.stringify({ result }))
        if (args[0] === 'environment') {
          this.visits.push('environments')
          return answer({ environments: this.paired.map((name) => ({ name })) })
        }
        if (args[1] === 'list') {
          this.visits.push(`list ${args[3]}`)
          const rows = this.clouds.get(args[3] ?? '')?.map(({ id, name, isHalf }) => ({ id, ...(isHalf ? {} : { name }), agent: 'claude', paused: false, specialty: '机密的话', linked: [] }))
          const server = { name: 'third', on: 'third' }
          return rows ? answer({ bots: [...rows, { id: 'elsewhere', name: '别处的', agent: 'claude', paused: false, specialty: null, linked: [], server }] }) : Promise.reject(new Error('timed out'))
        }
        if (args[0] === 'worktree') {
          this.visits.push(`homes ${args[3]}`)
          const bots = this.listsHomes ? this.clouds.get(args[3] ?? '') : undefined
          const rows = (bots ?? []).flatMap(({ id, name, dir, home }) => [
            { worktreeId: `folder:other-${id}`, bot: name, path: `/home/x/.orca/bots/${dir ?? id}/work`, lastSaid: '机密的话' },
            ...(home ? [{ worktreeId: home, bot: name, botHome: true, path: `/home/x/.orca/bots/${dir ?? id}` }] : [])
          ])
          return bots ? answer({ worktrees: rows }) : Promise.reject(new Error('timed out'))
        }
        if (args[1] === 'chats' && args[2] !== 'open') {
          const [name, host] = [args[3], args[5]]
          this.visits.push(`chats ${name}`)
          const bot = this.clouds.get(host ?? '')?.find((one) => one.name === name)
          return bot && bot.chats !== null ? answer({ bot: name, chats: (bot.chats ?? []).map((id) => ({ id, title: '机密标题', lastSaid: '机密的话' })) }) : Promise.reject(new Error('no such bot'))
        }
        if (args[1] === 'item' && args[2] === 'list' && args.includes('--status')) {
          const [name = '', host] = [args[4], args[args.indexOf('--environment') + 1]]
          this.asked.push(name)
          return this.onAsk(name).then(() => {
            const bot = this.clouds.get(host ?? '')?.find((one) => one.name === name)
            if (!bot || bot.asks === null) throw new Error('timed out')
            return answer({ items: (bot.asks ?? []).map(({ number, question, at = 0 }) => ({ number, status: 'needs_you', question, updatedAt: minute(at) })) })
          })
        }
        if (args[1] === 'item' && args[2] === 'list') {
          const [name, host, cursor] = [args[4], args[args.indexOf('--environment') + 1], args.includes('--cursor') ? Number(args[args.indexOf('--cursor') + 1]?.slice(1)) : 0]
          this.boards.push(`${name}${cursor ? ` from ${cursor}` : ''}`)
          const bot = this.clouds.get(host ?? '')?.find((one) => one.name === name)
          if (!bot || bot.cards === null) return Promise.reject(new Error('timed out'))
          const cards = bot.cards ?? []
          const items = cards.slice(cursor, cursor + Number(args[args.indexOf('--limit') + 1])).map(({ number, title, at, closedAt, chat, kind = 'chat', owner = bot.id }) => ({
            number,
            title,
            owner: { botId: owner },
            createdAt: minute(at),
            closedAt: closedAt === undefined ? null : minute(closedAt),
            chat: chat ? { id: chat, kind } : null
          }))
          const next = cursor + items.length
          return answer({ items, nextCursor: next < cards.length ? `c${next}` : null })
        }
        this.commands.push(args)
        return this.onCommand(args, signal)
      },
      waitMs: 5_000,
      quietMs: 20,
      maxDelayMs: 100,
      askEveryMs: 60_000,
      showMs: 5_000,
      reattachMs: 20,
      ...options
    })
    return {
      request: async (name, input, signal = new AbortController().signal) => {
        const handler = handlers.get(name)
        if (!handler) throw new Error(`no handler for ${name}`)
        // As on the wire: only what survives JSON.
        return JSON.parse(JSON.stringify(await handler(input, { signal }))) as never
      },
      hide: (names) => {
        hiddenBots = names
        changed('hiddenBots')
      },
      allowSsh: (isAllowed) => {
        this.ssh = isAllowed
        changed('fetchPairedBotAvatarsViaSsh')
      }
    }
  }

  close(): void {
    if (this.mail.isOpen) this.mail.close()
    if (this.sessions.isOpen) this.sessions.close()
    if (this.#items?.isOpen) this.#items.close()
    rmSync(this.root, { recursive: true, force: true })
  }
}

/** A line as a panel in Chinese writes it, for tests that say what a reader sees. */
export function inChinese(line: Card['note'] | Message['brief'] | undefined, owner: string | null = 'Lin'): string | null {
  speak('zh', 'zh-CN')
  return line === null || line === undefined ? null : lineOf(line, { bots: {}, owner })
}

export type Worker = {
  request<K extends keyof PluginRequests>(name: K, input: PluginRequests[K]['input'], signal?: AbortSignal): Promise<PluginRequests[K]['output']>
  hide(names: string): void
  allowSsh(isAllowed: boolean): void
}
