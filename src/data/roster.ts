// Remembers which bots live on paired computers and what they look like, also while those are off.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { writeWhole } from './cache.ts'
import { digest } from './digest.ts'
import type { Environment } from './environment.ts'
import { messageOf } from './errors.ts'
import { isNoneOf, matchBot, type KnownBot, type RemoteBot } from './identity.ts'
import { resultOf } from './orca-cli.ts'
import { pictureOf } from './pictures.ts'
import { parseBots, type FoundBot } from './ssh.ts'

const FILE = 'bots.json'
const FORMAT = 2
const FRESH_MS = 60 * 60 * 1000
const RETRY_MS = 10 * 60 * 1000
const MAX_RUNNING = 4
// The mail tells the time in whole seconds.
const SECOND_MS = 1_000
const MAX_WORKSPACES = 2_000
// It becomes an argument of `ssh`, which would read an option, a user or an address into other names.
const HOST = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,99}$/u
const PICTURE_FILE = /^([0-9a-f]{64})\.png$/

/** As kept on disk. No title and no text of any chat is ever part of it. */
type SavedBot = {
  readonly id: string
  readonly key: string
  readonly name: string
  readonly home: string | null
  readonly avatar: string | null
  readonly avatarColor: string | null
  /** The content hash of its uploaded picture. */
  readonly upload: string | null
  /** Names it wrote under, and its chats. */
  readonly names: readonly string[]
  readonly chats: readonly string[]
  /** When its chats were last listed; 0 for never. */
  readonly chatsAt: number
}
/** A name that was none of the bots there. */
type Stray = {
  readonly name: string
  /** When its bot had last been seen in the mail by then. */
  readonly at: number
  /** Certain, and not only not found. */
  readonly isGone: boolean
}
/** A bot as `orca` lists it, or with all that `ssh` finds out. */
type Listed = Pick<FoundBot, 'id' | 'name'> & { readonly record: FoundBot | null }
type Home = { readonly id: string; readonly folder: string; readonly bot: string | null }
type Host = {
  readonly fetchedAt: number
  /** Whether pictures were asked for too. Version 1.0.1 always did, without saying so. */
  readonly pictures?: boolean
  readonly bots: readonly SavedBot[]
  readonly strays: readonly Stray[]
}

export type Roster = {
  hosts(): readonly string[]
  botsOn(host: string): readonly KnownBot[]
  /** Whether a bot that is none of `botsOn` was deleted there, and not seen in the mail since. */
  isGone(bot: Pick<RemoteBot, 'host' | 'names' | 'at'>): boolean
  /** Changes whenever `botsOn` or `isGone` would. */
  revision(): string
  /**
   * Starts looking in the background wherever it is time to, or a name is new or wrote again.
   * `isHidden` says whose chats must not even be listed.
   */
  refresh(bots: readonly RemoteBot[], isHidden: (name: string) => boolean): void
  /** `ssh` was switched on or off: ends the lookups that run, and forgets which ones failed. */
  restart(): void
}

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const union = (...lists: readonly Iterable<string>[]): string[] => [...new Set(lists.flatMap((list) => [...list]))]
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((one) => typeof one === 'string')
const isStringOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string'

function isSavedBot(value: unknown): value is SavedBot {
  const bot = (value ?? {}) as Partial<Record<keyof SavedBot, unknown>>
  return (
    typeof bot.id === 'string' &&
    typeof bot.key === 'string' &&
    typeof bot.name === 'string' &&
    [bot.home, bot.avatar, bot.avatarColor].every(isStringOrNull) &&
    (bot.upload === null || (typeof bot.upload === 'string' && PICTURE_FILE.test(`${bot.upload}.png`))) &&
    isStrings(bot.names) &&
    isStrings(bot.chats) &&
    typeof bot.chatsAt === 'number'
  )
}

function isStray(value: unknown): value is Stray {
  const stray = (value ?? {}) as Partial<Record<keyof Stray, unknown>>
  return typeof stray.name === 'string' && typeof stray.at === 'number' && typeof stray.isGone === 'boolean'
}

function isHost(value: unknown): value is Host {
  const host = (value ?? {}) as Partial<Record<keyof Host, unknown>>
  return typeof host.fetchedAt === 'number' && ['undefined', 'boolean'].includes(typeof host.pictures) && Array.isArray(host.bots) && host.bots.every(isSavedBot) && Array.isArray(host.strays) && host.strays.every(isStray)
}

/** Whether every name of a bot was looked for in vain since the bot was last seen. */
const isStrayOf = (host: Host | undefined, { names, at }: Pick<RemoteBot, 'names' | 'at'>, fits: (stray: Stray) => boolean = () => true): boolean =>
  [...names].every((name) => host?.strays.some((stray) => stray.name === name && stray.at >= at && fits(stray)))
const isGoneBy = (host: Host | undefined, bot: Pick<RemoteBot, 'names' | 'at'>): boolean => isStrayOf(host, bot, ({ isGone }) => isGone)

export function createRoster(
  env: Pick<Environment, 'cacheDir' | 'runOrca' | 'fetchBots' | 'now'>,
  maySsh: () => Promise<boolean>,
  changed: () => void,
  log: (message: string) => void
): Roster {
  const pictureFile = (hash: string) => join(env.cacheDir, `${hash}.png`)
  const isWhole = (hash: string): boolean => {
    try {
      return sha256(readFileSync(pictureFile(hash))) === hash
    } catch {
      return false
    }
  }
  const running = new Map<string, AbortController>()
  const failedAt = new Map<string, number>()
  let hosts: Map<string, Host> | null = null
  let known = new Map<string, readonly KnownBot[]>()
  let revision = ''

  function use(next: Map<string, Host>): void {
    hosts = next
    const toKnown = ({ id, key, name, home, avatar, avatarColor, upload, names, chats }: SavedBot): KnownBot => ({
      id,
      key,
      name,
      home,
      picture: pictureOf({ avatar, avatarColor }, upload === null ? null : { file: pictureFile(upload), id: upload }),
      names,
      chats
    })
    known = new Map([...next].map(([host, { bots }]) => [host, bots.map(toKnown)]))
    revision = digest([[...known], [...next].map(([host, { strays }]) => [host, strays.filter(({ isGone }) => isGone)])])
  }

  /** What is damaged or in another format counts as never fetched. */
  function load(): Map<string, Host> {
    if (hosts) return hosts
    const found = new Map<string, Host>()
    try {
      const saved = JSON.parse(readFileSync(join(env.cacheDir, FILE), 'utf8')) as { format?: unknown; hosts?: Record<string, unknown> }
      for (const [name, host] of saved.format === FORMAT ? Object.entries(saved.hosts ?? {}) : []) {
        if (!isHost(host)) continue
        const bots = host.bots.map((bot) => (bot.upload === null || isWhole(bot.upload) ? bot : { ...bot, upload: null }))
        const whole = bots.every((bot, i) => bot === host.bots[i])
        found.set(name, { ...host, bots, fetchedAt: whole ? host.fetchedAt : 0 })
      }
    } catch {
      // Nothing fetched yet.
    }
    use(found)
    return found
  }

  function save(next: Map<string, Host>): void {
    writeWhole(env.cacheDir, FILE, JSON.stringify({ format: FORMAT, hosts: Object.fromEntries(next) }))
    const used = new Set([...next.values()].flatMap(({ bots }) => bots.map(({ upload }) => upload)))
    for (const name of readdirSync(env.cacheDir)) {
      const hash = PICTURE_FILE.exec(name)?.[1]
      if (hash && !used.has(hash)) rmSync(join(env.cacheDir, name), { force: true })
    }
  }

  function keepPicture(png: Buffer): string {
    const hash = sha256(png)
    if (!isWhole(hash)) writeWhole(env.cacheDir, `${hash}.png`, png)
    return hash
  }

  const lookOf = ({ look: { avatar, avatarColor }, png }: FoundBot): Pick<SavedBot, 'avatar' | 'avatarColor' | 'upload'> => ({
    avatar: typeof avatar === 'string' ? avatar : null,
    avatarColor: typeof avatarColor === 'string' ? avatarColor : null,
    upload: png && typeof avatar === 'string' && !avatar.startsWith('mascot:') ? keepPicture(png) : null
  })

  async function chatsOf(bot: string, host: string): Promise<string[]> {
    // `--all`, because a former name is mostly found in chats that are closed by now.
    const { chats } = resultOf(await env.runOrca(['bot', 'chats', '--bot', bot, '--environment', host, '--all', '--json']))
    if (!Array.isArray(chats)) throw new Error('not a list of chats')
    return chats.flatMap((chat: { id?: unknown } | null) => (typeof chat?.id === 'string' ? [chat.id] : []))
  }

  async function sshOn(host: string, signal: AbortSignal): Promise<{ found: Listed[]; isWhole: boolean }> {
    const { bots, isWhole } = parseBots(await env.fetchBots(host, maySsh, signal))
    signal.throwIfAborted()
    return { found: bots.map((record) => ({ id: record.id, name: record.name, record })), isWhole }
  }

  async function listOn(host: string): Promise<{ found: Listed[]; isWhole: boolean }> {
    const { bots } = resultOf(await env.runOrca(['bot', 'list', '--environment', host, '--json']))
    if (!Array.isArray(bots)) throw new Error('not a list of bots')
    // One with a server is on yet another computer.
    const own = bots.filter((bot: { server?: unknown } | null) => !bot?.server)
    const found = own.flatMap((bot: { id?: unknown; name?: unknown } | null) =>
      typeof bot?.id === 'string' && typeof bot.name === 'string' && bot.name.trim() ? [{ id: bot.id, name: bot.name.trim(), record: null }] : []
    )
    return { found, isWhole: found.length === own.length }
  }

  /** The workspaces that are bots' homes. */
  async function homesOn(host: string): Promise<Home[]> {
    const { worktrees } = resultOf(await env.runOrca(['worktree', 'ps', '--environment', host, '--limit', String(MAX_WORKSPACES), '--json']))
    if (!Array.isArray(worktrees)) throw new Error('not a list of workspaces')
    return worktrees.flatMap((row: { worktreeId?: unknown; path?: unknown; bot?: unknown; botHome?: unknown } | null) => {
      const folder = typeof row?.path === 'string' ? /([^\\/]+)[\\/]*$/.exec(row.path)?.[1] : undefined
      return row?.botHome === true && typeof row.worktreeId === 'string' && folder ? [{ id: row.worktreeId, folder, bot: typeof row.bot === 'string' ? row.bot.trim() : null }] : []
    })
  }

  /** Only `ssh` tells a bot's folder. Its name does as well, unless another has it, or it was renamed just now. */
  function homeOf({ name, record }: Listed, homes: readonly Home[], before: string | null): string | null {
    const [home, other] = homes.filter(({ folder, bot }) => (record ? folder === record.dir : bot === name))
    if (home && !other) return home.id
    return !record && homes.some(({ id }) => id === before) ? before : null
  }

  async function look(host: string, wanted: readonly RemoteBot[], isHidden: (name: string) => boolean, pictures: boolean, signal: AbortSignal): Promise<{ complete: boolean }> {
    if (!HOST.test(host)) throw new Error('not a name a computer can have')
    // Letters say where they are from, and only the pairings say which computers are the owner's.
    const { environments } = resultOf(await env.runOrca(['environment', 'list', '--json']))
    if (!Array.isArray(environments) || !environments.some((one: { name?: unknown } | null) => one?.name === host)) throw new Error('not paired with that computer')
    const startedAt = env.now()
    let complete = true
    const [{ found, isWhole }, homes] = await Promise.all([
      pictures ? sshOn(host, signal) : listOn(host),
      homesOn(host).catch((error: unknown) => {
        complete = false
        log(`homes on ${host} not listed: ${messageOf(error)}`)
        return null
      })
    ])
    if (!isWhole) {
      complete = false
      log(`not every bot on ${host} can be read`)
    }

    const before = load().get(host)
    const knownBefore = known.get(host) ?? []
    let bots = found.map((bot): SavedBot => {
      const { id, name, record } = bot
      const old = before?.bots.find((one) => one.id === id)
      // What was known as this bot so far still is, whatever it is called now.
      const mine = wanted.filter((one) => matchBot(one, knownBefore)?.id === id)
      return {
        id,
        key: old?.key ?? '',
        name,
        home: homes ? homeOf(bot, homes, old?.home ?? null) : (old?.home ?? null),
        // Without `ssh` it keeps the picture that is known.
        ...(record ? lookOf(record) : { avatar: old?.avatar ?? null, avatarColor: old?.avatarColor ?? null, upload: old?.upload ?? null }),
        names: union(old?.names ?? [], ...mine.map((one) => one.names)),
        chats: union(old?.chats ?? [], ...mine.map((one) => one.chats)),
        chatsAt: old?.chatsAt ?? 0
      }
    })
    // The one that cannot be read may be any of those that were there.
    if (!isWhole) bots.push(...(before?.bots ?? []).filter(({ id }) => !found.some((bot) => bot.id === id)))

    const isAfter = (time: number, { at }: RemoteBot) => time >= at + SECOND_MS
    const asked = new Set<string>()
    /** Those whose chats may still tell who somebody is. A chat never moves, so once is enough. */
    const askable = () => {
      const unknown = wanted.filter((one) => one.chats.size > 0 && !matchBot(one, bots))
      return bots.filter(
        ({ id, name, chatsAt }) => !asked.has(id) && !name.startsWith('-') && !isHidden(name) && unknown.some((one) => !isAfter(chatsAt, one))
      )
    }
    for (let next = askable(); next.length > 0; next = askable()) {
      const answers = new Map(
        await Promise.all(
          next.slice(0, MAX_RUNNING).map(async ({ id, name }) => {
            asked.add(id)
            const chatsAt = env.now()
            try {
              return [id, { chats: await chatsOf(name, host), chatsAt }] as const
            } catch {
              complete = false
              return [id, null] as const
            }
          })
        )
      )
      bots = bots.map((bot) => {
        const answer = answers.get(bot.id)
        return answer ? { ...bot, chats: union(bot.chats, answer.chats), chatsAt: answer.chatsAt } : bot
      })
    }
    // Whoever is only found among a hidden bot's chats is hidden as well, so those can stay unasked.
    const chatsTell = (one: RemoteBot) => bots.every(({ name, chatsAt }) => isHidden(name) || isAfter(chatsAt, one))
    // Without a chat, another name could be a new one of the same bot, unless it was known by its id.
    const isSure = (one: RemoteBot) => isWhole && isAfter(startedAt, one) && (one.chats.size > 0 ? chatsTell(one) : matchBot(one, knownBefore) !== null)
    const strays = wanted
      .filter((one) => !matchBot(one, bots))
      .flatMap((one) => {
        const isGone = isSure(one) ? isNoneOf(one, bots) : isGoneBy(before, one)
        return [...one.names].map((name): Stray => ({ name, at: one.at, isGone }))
      })
    const matches = wanted.map((one) => ({ one, id: matchBot(one, bots)?.id }))
    bots = bots.map((bot) => {
      const mine = matches.filter(({ id }) => id === bot.id).map(({ one }) => one)
      // Where it was first shown by a name, that name stays its key; an id is as good for the others.
      const key = bot.key || (mine[0]?.key ?? `${bot.id}@${host}`)
      return { ...bot, key, names: union(bot.names, ...mine.map(({ names }) => names)), chats: union(bot.chats, ...mine.map(({ chats }) => chats)) }
    })
    // Another computer's answer may have come in the meantime.
    const next = new Map(load()).set(host, { fetchedAt: complete ? env.now() : 0, pictures, bots, strays })
    save(next)
    use(next)
    return { complete }
  }

  function isDue(host: string, wanted: readonly RemoteBot[], pictures: boolean): boolean {
    const now = env.now()
    if (running.has(host) || now - (failedAt.get(host) ?? -Infinity) < RETRY_MS) return false
    const last = load().get(host)
    if (!last || now - last.fetchedAt >= FRESH_MS || now < last.fetchedAt || (pictures && last.pictures === false)) return true
    return wanted.some((one) => !matchBot(one, known.get(host) ?? []) && !isStrayOf(last, one))
  }

  return {
    hosts: () => [...load().keys()],
    botsOn(host) {
      load()
      return known.get(host) ?? []
    },
    isGone: (bot) => isGoneBy(load().get(bot.host), bot),
    revision() {
      load()
      return revision
    },
    refresh(bots, isHidden) {
      const start = (pictures: boolean) => {
        for (const host of new Set([...bots.map((bot) => bot.host), ...load().keys()])) {
          const wanted = bots.filter((bot) => bot.host === host)
          if (!isDue(host, wanted, pictures)) continue
          const before = revision
          const controller = new AbortController()
          const { signal } = controller
          running.set(host, controller)
          look(host, wanted, isHidden, pictures, signal)
            .then(
              ({ complete }) => {
                if (complete) failedAt.delete(host)
                else if (!signal.aborted) failedAt.set(host, env.now())
              },
              (error: unknown) => {
                if (signal.aborted) return
                failedAt.set(host, env.now())
                log(`bots on ${host} not fetched: ${messageOf(error)}`)
              }
            )
            .finally(() => {
              running.delete(host)
              // After a restart it is time to look again.
              if (revision !== before || signal.aborted) changed()
            })
        }
      }
      maySsh()
        .catch(() => false)
        .then(start)
        .catch((error: unknown) => log(`paired computers not looked at: ${messageOf(error)}`))
    },
    restart() {
      failedAt.clear()
      for (const controller of running.values()) controller.abort()
    }
  }
}
