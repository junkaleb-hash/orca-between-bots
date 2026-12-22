import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import { runOrca, type RunOrca } from './orca-cli.ts'
import { fetchBots, type FetchBots } from './ssh.ts'

/** Everything outside this plugin that it touches, so tests can stand in for all of it. */
export type Environment = {
  readonly mailDb: string
  readonly sessionDb: string
  readonly itemsDb: string
  readonly botsDir: string
  readonly runOrca: RunOrca
  readonly fetchBots: FetchBots
  /** This plugin's own folder, for what it fetched about bots on paired computers. */
  readonly cacheDir: string
  readonly now: () => number
  /** The login name of the computer's owner; may throw. */
  readonly username: () => string
  /** How long `conversations.wait` holds before it answers with the same revision. */
  readonly waitMs: number
  /** Orca must be quiet this long before a write is looked at, but never longer than `maxDelayMs`. */
  readonly quietMs: number
  readonly maxDelayMs: number
  /** How often to ask paired computers which cards wait for the owner while a panel waits. */
  readonly askEveryMs: number
  /** How long a paired computer may take to show a chat before its bot is shown without. */
  readonly showMs: number
  /** How often to look for a write-ahead log that is missing while a panel waits. */
  readonly reattachMs: number
}

function orcaDataDir(): string {
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'orca')
  if (process.platform === 'win32') return join(process.env['APPDATA'] ?? join(homedir(), 'AppData', 'Roaming'), 'orca')
  return join(process.env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config'), 'orca')
}

function cacheDir(): string {
  const name = 'orca-between-bots'
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Caches', name)
  if (process.platform === 'win32') return join(process.env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local'), name)
  return join(process.env['XDG_CACHE_HOME'] || join(homedir(), '.cache'), name)
}

export function realEnvironment(): Environment {
  const data = orcaDataDir()
  return {
    mailDb: join(data, 'orchestration.db'),
    sessionDb: join(data, 'agent-session-domain.db'),
    itemsDb: join(data, 'bot-items.sqlite'),
    botsDir: join(homedir(), '.orca', 'bots'),
    runOrca,
    fetchBots,
    cacheDir: cacheDir(),
    now: Date.now,
    username: () => userInfo().username,
    waitMs: 110_000,
    quietMs: 150,
    maxDelayMs: 1_000,
    askEveryMs: 60_000,
    showMs: 5_000,
    reattachMs: 2_000
  }
}
