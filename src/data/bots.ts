import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { displayName } from './names.ts'
import { MAX_AVATAR_BYTES, pictureOf, type Look, type Picture } from './pictures.ts'

type LocalBot = {
  readonly id: string
  /** As `bot.json` has it, which is what the `orca` command wants. */
  readonly name: string
  readonly dir: string
  readonly picture: Picture | null
}
export type Registry = {
  readonly bots: readonly LocalBot[]
  readonly byId: ReadonlyMap<string, LocalBot>
  /** Whether every bot's record could be read just now; if not, some of `bots` are from before. */
  readonly isWhole: boolean
  /** Whether a bot was deleted. While the records cannot all be read, what was true before still is. */
  isGone(id: string): boolean
}

function upload(dir: string): { file: string; id: string } | null {
  const file = join(dir, 'avatar.png')
  const stat = statSync(file, { throwIfNoEntry: false })
  return stat?.isFile() && stat.size <= MAX_AVATAR_BYTES ? { file, id: `${Math.trunc(stat.mtimeMs)}-${stat.size}` } : null
}

const isMissing = (error: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes(String((error as { code?: unknown }).code))

function readBots(botsDir: string): { bots: LocalBot[]; isWhole: boolean } {
  const bots: LocalBot[] = []
  let isWhole = true
  let names: string[] = []
  try {
    names = readdirSync(botsDir).sort()
  } catch {
    isWhole = false
  }
  for (const name of names) {
    const dir = join(botsDir, name)
    try {
      const bot = JSON.parse(readFileSync(join(dir, 'bot.json'), 'utf8')) as Look & { id?: unknown; name?: unknown }
      if (typeof bot.id !== 'string' || typeof bot.name !== 'string') throw new Error('not a whole record')
      bots.push({ id: bot.id, name: bot.name, dir, picture: pictureOf(bot, upload(dir)) })
    } catch (error) {
      // A folder without a record is no bot's. Any other record may be one that is being written.
      if (!isMissing(error)) isWhole = false
    }
  }
  return { bots, isWhole }
}

/** Reads who is here, and remembers it for when that cannot be read. */
export function createRegistry(botsDir: string): () => Registry {
  let last: readonly LocalBot[] = []
  const gone = new Set<string>()
  return () => {
    const { bots: found, isWhole } = readBots(botsDir)
    const ids = new Set(found.map(({ id }) => id))
    const bots = isWhole ? found : [...found, ...last.filter(({ id }) => !ids.has(id))]
    const byId = new Map(bots.map((bot) => [bot.id, bot]))
    last = bots
    for (const id of byId.keys()) gone.delete(id)
    return {
      bots,
      byId,
      isWhole,
      isGone(id) {
        if (isWhole && !byId.has(id)) gone.add(id)
        return gone.has(id)
      }
    }
  }
}

/** The bot whose folder a chat was started in. */
export function botOfDirectory(registry: Registry, botsDir: string, directory: string): LocalBot | null {
  const inside = relative(botsDir, directory.replace(/^~(?=[\\/])/, homedir()))
  const folder = inside.split(sep)[0]
  return registry.bots.find((bot) => relative(botsDir, bot.dir) === folder) ?? null
}

/** Says which bots the `hiddenBots` setting keeps out. */
export type Hidden = {
  /** Names no bot here has now; the ids they once belonged to are only in the letters. */
  readonly hasUnresolved: boolean
  /** Whether a name found in a letter is one of the unresolved ones. */
  unresolved(name: string | null): boolean
  /** `id` is null for a bot on another computer, which only its name identifies. */
  bot(id: string | null, name: string | null): boolean
  withIds(ids: Iterable<string>): Hidden
}

const fold = (name: string): string => name.normalize('NFKC').trim().toLowerCase()
const spellings = (name: string): string[] => [fold(name), fold(displayName(name))]

export function parseHidden(setting: string, registry: Registry): Hidden {
  const entries = setting.split(/[,，]/).filter((name) => name.trim())
  const all = new Set(entries.flatMap(spellings))
  const matches = (names: ReadonlySet<string>, name: string | null) => name !== null && spellings(name).some((s) => names.has(s))
  const ids = new Set(registry.bots.filter((bot) => matches(all, bot.name)).map((bot) => bot.id))
  const current = new Set(registry.bots.flatMap((bot) => spellings(bot.name)))
  const missing = new Set(entries.filter((name) => !spellings(name).some((s) => current.has(s))).flatMap(spellings))
  const make = (hiddenIds: ReadonlySet<string>): Hidden => ({
    hasUnresolved: missing.size > 0,
    unresolved: (name) => matches(missing, name),
    // A bot that still exists goes by its current name only, so an old name in a letter that now
    // belongs to someone else hides nobody by accident.
    bot: (id, name) => (id !== null && hiddenIds.has(id)) || (!(id !== null && registry.byId.has(id)) && matches(all, name)),
    withIds: (more) => make(new Set([...hiddenIds, ...more]))
  })
  return make(ids)
}
