// The panel is one bot's own messenger: that of the bot selected in Orca's sidebar.
import type { BotKey, ConversationList } from '../protocol.ts'

export type Owner = {
  /** The workspace that said so; null when it had to be guessed. */
  readonly home: string | null
  /** Null with a home: a bot the settings keep out. Null without one: there is nobody to be. */
  readonly bot: BotKey | null
}

export const NOBODY: Owner = { home: null, bot: null }

type Known = Pick<ConversationList, 'bots' | 'homes' | 'conversations'>

/**
 * Worked out anew from the latest selection and the latest list, whichever of them changed, so that
 * neither can arrive too late. A workspace that is no bot's leaves things as they were; with
 * nothing to leave, it is the bot of last time, then the one that wrote last.
 */
export function ownerOf({ bots, homes, conversations }: Known, selected: string | null, before: Owner, remembered: BotKey | null): Owner {
  for (const home of [selected, before.home]) {
    if (home !== null && Object.hasOwn(homes, home)) return { home, bot: homes[home] ?? null }
  }
  const candidates = [before.bot, remembered, ...conversations.flatMap(({ last, members }) => [last.from, ...members])]
  const known = candidates.filter((key) => key !== null && Object.hasOwn(bots, key))
  // Only a bot that still has a workspace can be selected; a deleted one has letters but no home.
  const owned = new Set(Object.values(homes))
  return { home: null, bot: known.find((key) => owned.has(key)) ?? known[0] ?? null }
}

/** A bot made a moment ago has a workspace that the list does not know yet. */
export const mayBeNew = ({ homes }: Known, selected: string | null): selected is string =>
  selected !== null && selected.startsWith('folder:') && !Object.hasOwn(homes, selected)

const STORE = 'between-bots.me'

/** localStorage may be off in a sandboxed frame. */
export function recall(): BotKey | null {
  try {
    return localStorage.getItem(STORE)
  } catch {
    return null
  }
}

export function remember(bot: BotKey): void {
  try {
    localStorage.setItem(STORE, bot)
  } catch {
    // The next panel starts from the bot that wrote last.
  }
}
