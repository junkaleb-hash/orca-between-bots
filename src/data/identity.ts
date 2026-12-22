// Tells who is who among the bots on paired computers.
import type { BotKey } from '../protocol.ts'
import { displayName } from './names.ts'
import type { Picture } from './pictures.ts'
import type { Roster } from './roster.ts'

/** A name seen on another computer, and the chat it was seen in when that is known. */
export type Sighting = {
  readonly name: string
  readonly host: string
  readonly chat: string | null
  readonly at: number
  readonly seq: number
}
/** A bot that exists on a paired computer, as that computer last said. */
export type KnownBot = {
  readonly id: string
  /** Stays the same through every new name. */
  readonly key: BotKey
  readonly name: string
  /** The id of its workspace, as Orca's sidebar here has it. */
  readonly home: string | null
  readonly picture: Picture | null
  /** Names it is known to have written under. */
  readonly names: readonly string[]
  readonly chats: readonly string[]
}
/** One bot as the letters show it. */
type Seen = {
  /** The name it used last. */
  readonly name: string
  readonly names: ReadonlySet<string>
  readonly chats: ReadonlySet<string>
}
export type RemoteBot = Seen & {
  readonly key: BotKey
  readonly host: string
  readonly home: string | null
  readonly picture: Picture | null
  /** When it was last seen in the mail; 0 for a bot that never was. */
  readonly at: number
  readonly isGone: boolean
}
export type RemoteBots = { readonly all: readonly RemoteBot[]; of(name: string, host: string): RemoteBot | null }

/** Which of a computer's bots this is; null when it is none of them, or could be several. */
export function matchBot<Known extends Pick<KnownBot, 'name' | 'names' | 'chats'>>({ name, names, chats }: Seen, bots: readonly Known[]): Known | null {
  const only = (fits: (bot: Known) => boolean): Known | null => {
    const [first, second] = bots.filter(fits)
    return first && !second ? first : null
  }
  const called = (wanted: Iterable<string>, spell: (text: string) => string) => {
    const spelled = new Set([...wanted].map(spell))
    return only((bot) => spelled.has(spell(bot.name)))
  }
  const whole = (text: string) => text.trim()
  return (
    // A chat never changes hands, while a name that was given up can be taken by a new bot.
    only((bot) => bot.chats.some((chat) => chats.has(chat))) ??
    called([name], whole) ??
    called([name], displayName) ??
    called(names, whole) ??
    called(names, displayName) ??
    only((bot) => bot.names.some((one) => names.has(one)))
  )
}

/** Whether nothing at all speaks for its being one of these bots, not even for several of them. */
export function isNoneOf({ name, names, chats }: Seen, bots: readonly Pick<KnownBot, 'name' | 'names' | 'chats'>[]): boolean {
  const spelled = new Set([name, ...names].map(displayName))
  return !bots.some((bot) => spelled.has(displayName(bot.name)) || bot.names.some((one) => names.has(one)) || bot.chats.some((chat) => chats.has(chat)))
}

const node = (kind: 'name' | 'chat', id: string, host: string): string => JSON.stringify([kind, id, host])

/**
 * Letters carry no id for these bots, only a name that may change. A chat belongs to one bot for
 * good, so names seen in the same chat are one bot, and so on through every chat they share. What
 * a paired computer said about its bots links the names that no letter does.
 */
export function linkRemoteBots(sightings: readonly Sighting[], roster: Pick<Roster, 'hosts' | 'botsOn' | 'isGone'>): RemoteBots {
  const parents = new Map<string, string>()
  const rootOf = (start: string): string => {
    let root = start
    for (let up = parents.get(root); up !== undefined; up = parents.get(root)) root = up
    for (let at = start; at !== root; ) {
      const up = parents.get(at) ?? root
      parents.set(at, root)
      at = up
    }
    return root
  }
  for (const { name, host, chat } of sightings) {
    if (!chat) continue
    const [a, b] = [rootOf(node('name', name, host)), rootOf(node('chat', chat, host))]
    if (a !== b) parents.set(a, b)
  }
  const seen = new Map<string, { key: BotKey; name: string; host: string; names: Set<string>; chats: Set<string>; at: number }>()
  for (const { name, host, chat, at } of [...sightings].sort((a, b) => a.at - b.at || a.seq - b.seq)) {
    const root = rootOf(node('name', name, host))
    // The first name ever seen makes the key, so that later letters and names leave it alone.
    const bot = seen.get(root) ?? { key: `${name}@${host}`, name, host, names: new Set(), chats: new Set(), at }
    bot.names.add(name)
    bot.name = name
    bot.at = at
    if (chat) bot.chats.add(chat)
    seen.set(root, bot)
  }

  const byRoot = new Map<string, string>()
  const bots = new Map<string, RemoteBot>()
  const idOf = (host: string, bot: KnownBot): string => JSON.stringify([host, bot.id])
  for (const [root, bot] of seen) {
    const match = matchBot(bot, roster.botsOn(bot.host))
    const id = match ? idOf(bot.host, match) : root
    const first = bots.get(id)
    byRoot.set(root, id)
    bots.set(id, {
      key: match?.key ?? bot.key,
      host: bot.host,
      home: match?.home ?? null,
      name: match?.name ?? bot.name,
      names: new Set([...(first?.names ?? []), ...bot.names, ...(match ? [match.name, ...match.names] : [])]),
      chats: new Set([...(first?.chats ?? []), ...bot.chats]),
      picture: match?.picture ?? null,
      at: Math.max(first?.at ?? 0, bot.at),
      isGone: !match && roster.isGone(bot)
    })
  }
  // Those that never wrote here still have a workspace to select.
  for (const host of roster.hosts()) {
    for (const bot of roster.botsOn(host)) {
      const { key, name, home, picture, names, chats } = bot
      const id = idOf(host, bot)
      if (!bots.has(id)) bots.set(id, { key, host, name, home, picture, names: new Set([name, ...names]), chats: new Set(chats), at: 0, isGone: false })
    }
  }
  return { all: [...bots.values()], of: (name, host) => bots.get(byRoot.get(rootOf(node('name', name, host))) ?? '') ?? null }
}
