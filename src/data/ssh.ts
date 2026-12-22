// Asks a paired computer for its bots' records and pictures, which no `orca` command gives. Only
// when the owner switched it on: this is the one place that starts `ssh`, and it looks for itself.
import { execFile } from 'node:child_process'
import { MAX_AVATAR_BYTES, type Look } from './pictures.ts'

/** Resolves with what the script below printed on that computer; `isAllowed` reads the setting. */
export type FetchBots = (host: string, isAllowed: () => Promise<boolean>, signal: AbortSignal) => Promise<string>
export type FoundBot = {
  readonly id: string
  readonly name: string
  readonly look: Look
  /** The name of its folder. */
  readonly dir: string
  readonly png: Buffer | null
}

const TIMEOUT_MS = 60_000
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024
const BEGIN = '@orca-between-bots 1 begin'
const END = '@orca-between-bots 1 end'

// Never holds anything that varies. It only reads these two files, and never through a link. The
// inner `sh` is for people whose login shell is another one, so no single quote may appear within.
const SCRIPT = [
  // Without the right to list it, it would look empty.
  "sh -c 'cd \"$HOME/.orca/bots\" && [ -r . ] || exit 1",
  'size() { echo $(($(wc -c < "$1"))); }',
  `echo "${BEGIN}"`,
  'for d in ./*/; do',
  '  b="${d}bot.json"; p="${d}avatar.png"',
  '  if [ ! -d "$d" ]; then continue; fi',
  '  if [ -L "${d%/}" ] || [ -L "$b" ] || [ ! -x "$d" ]; then [ -x "$d" ] && [ ! -e "$b" ] || echo "@unread 0"; continue; fi',
  '  if [ ! -f "$b" ]; then continue; fi',
  '  f="${d%/}"; f="${f#./}"',
  '  echo "@dir $(($(printf %s "$f" | wc -c)))"; printf %s "$f" | base64 || exit 1; echo',
  '  n=$(size "$b") || exit 1',
  '  echo "@bot $n"; base64 < "$b" || exit 1; echo',
  '  if [ -L "$p" ] || [ ! -f "$p" ]; then continue; fi',
  '  n=$(size "$p") || exit 1',
  `  if [ "$n" -le ${MAX_AVATAR_BYTES} ]; then echo "@png $n"; base64 < "$p" || exit 1; echo; fi`,
  'done',
  `echo "${END}"'`
].join('\n')

export const sshArguments = (host: string): string[] => ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', '--', host, SCRIPT]

export const fetchBots: FetchBots = async (host, isAllowed, signal) => {
  if (!(await isAllowed())) throw new Error('ssh is switched off in the settings')
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = execFile('ssh', sshArguments(host), { timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES, signal }, (error, stdout, stderr) =>
      // The error's own message would repeat the whole script.
      error ? reject(new Error(stderr.trim().split('\n').at(-1) || `ssh failed (${String(error.code ?? error.signal)})`)) : resolve(stdout)
    )
    child.stdin?.end()
  })
}

/**
 * Throws unless all of it arrived; a login message before it does no harm. `isWhole` is false when
 * there are more bots than these, whose records cannot be read or are being written.
 */
export function parseBots(output: string): { bots: FoundBot[]; isWhole: boolean } {
  const lines = output.split(/\r?\n/)
  const start = lines.indexOf(BEGIN)
  const end = lines.indexOf(END, start)
  if (start < 0 || end < 0) throw new Error('the list of bots is cut short')
  const files: { kind: string; size: number; base64: string[] }[] = []
  for (const line of lines.slice(start + 1, end)) {
    const header = /^@(dir|bot|png|unread) (\d+)$/.exec(line)
    if (header) files.push({ kind: header[1] ?? '', size: Number(header[2]), base64: [] })
    else if (/^[A-Za-z0-9+/]*={0,2}$/.test(line) && (files.length > 0 || line === '')) files.at(-1)?.base64.push(line)
    else throw new Error('the list of bots has other output in it')
  }
  const folders: { dir: string; record: unknown; png: Buffer | null }[] = []
  let isWhole = true
  for (const { kind, size, base64 } of files) {
    const bytes = Buffer.from(base64.join(''), 'base64')
    if (bytes.length !== size) throw new Error('a file in the list of bots is cut short')
    const last = folders.at(-1)
    if (kind === 'unread') isWhole = false
    else if (kind === 'dir') folders.push({ dir: bytes.toString('utf8'), record: null, png: null })
    else if (!last) throw new Error('the list of bots is out of order')
    else if (kind === 'bot') last.record = parseRecord(bytes)
    else last.png = bytes
  }
  const bots = folders.flatMap(({ dir, record, png }) => {
    const { id, name, avatar, avatarColor } = (record ?? {}) as Record<string, unknown>
    return typeof id === 'string' && typeof name === 'string' && name.trim() ? [{ id, name: name.trim(), look: { avatar, avatarColor }, dir, png }] : []
  })
  return { bots, isWhole: isWhole && bots.length === folders.length }
}

function parseRecord(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch {
    return null
  }
}
