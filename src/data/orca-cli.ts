import { execFile } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'

/** Runs the `orca` command and resolves with its stdout; rejects when it fails or takes too long. */
export type RunOrca = (args: readonly string[], signal?: AbortSignal) => Promise<string>

const TIMEOUT_MS = 12_000
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** A desktop app starts with a minimal PATH, hence the fixed places after it. */
export function findOrca(env: NodeJS.ProcessEnv, usable: (path: string) => boolean = isExecutable): string | null {
  const onPath = (name: string) => (env['PATH'] ?? '').split(delimiter).filter(isAbsolute).map((dir) => join(dir, name))
  const chosen = env['ORCA_CLI_COMMAND']
  const candidates = [
    ...(chosen ? (isAbsolute(chosen) ? [chosen] : onPath(chosen)) : []),
    ...onPath('orca'),
    '/Applications/Orca.app/Contents/Resources/bin/orca',
    '/opt/homebrew/bin/orca',
    '/usr/local/bin/orca'
  ]
  return candidates.find(usable) ?? null
}

/** What the command itself says went wrong. */
export class OrcaError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}
/** The paired computer could not be reached, or hung up. */
export const UNREACHABLE = 'remote_runtime_unavailable'

/** With `--json` a failure is told where the answer would have been; null when it is not. */
function failureIn(output: string): OrcaError | null {
  try {
    const { code, message } = (JSON.parse(output) as { error: Record<string, unknown> }).error
    return typeof code === 'string' && typeof message === 'string' ? new OrcaError(code, message) : null
  } catch {
    return null
  }
}

export const runOrca: RunOrca = (args, signal) =>
  new Promise((resolve, reject) => {
    const command = findOrca(process.env)
    if (!command) return reject(new Error('the orca command was not found'))
    execFile(
      command,
      [...args],
      { timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES, ...(signal ? { signal } : {}) },
      (error, stdout, stderr) => (error ? reject(failureIn(stdout) ?? new Error(stderr.trim() || error.message)) : resolve(stdout))
    )
  })

/** The `result` of an `orca` command. Its text stays out of the error, which ends up in a log. */
export function resultOf(output: string): Record<string, unknown> {
  try {
    const { result } = JSON.parse(output) as { result: Record<string, unknown> }
    if (typeof result === 'object' && result !== null) return result
  } catch {
    // Said below.
  }
  throw new Error('orca answered with something else than JSON')
}
