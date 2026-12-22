// Knows which workspace on this computer is which bot's home.
import { relative } from 'node:path'
import type { Registry } from './bots.ts'
import { messageOf } from './errors.ts'

export type Workspace = { readonly id: string; readonly path: string; readonly hostId: string | null }
/** Bot ids by workspace id. */
export type Homes = ReadonlyMap<string, string>

const AGAIN_MS = 5_000

/** Asks Orca only while a bot has no home yet, as homes neither move nor change hands. */
export function createHomes(listWorkspaces: () => Promise<readonly Workspace[]>, now: () => number, log: (message: string) => void) {
  let known = new Map<string, string>()
  let askedAt = -Infinity
  let asking: Promise<void> | null = null

  async function ask({ bots }: Registry): Promise<void> {
    try {
      const rows = (await listWorkspaces()).filter(({ hostId }) => hostId === null || hostId === 'local')
      known = new Map(rows.flatMap(({ id, path }) => bots.filter((bot) => relative(bot.dir, path) === '').map((bot) => [id, bot.id] as const)))
    } catch (error) {
      log(`workspaces not listed: ${messageOf(error)}`)
    }
  }

  return async (registry: Registry): Promise<Homes> => {
    const settled = new Set(known.values())
    if (!asking && registry.bots.some(({ id }) => !settled.has(id)) && Math.abs(now() - askedAt) >= AGAIN_MS) {
      askedAt = now()
      asking = ask(registry).finally(() => (asking = null))
    }
    if (asking) await asking
    return new Map([...known].filter(([, id]) => registry.byId.has(id)))
  }
}
