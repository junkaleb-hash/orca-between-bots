import type { PluginRequests } from 'orca'
import { say } from './language.ts'

export function ask<K extends keyof PluginRequests>(
  name: K,
  input: PluginRequests[K]['input'],
  options: { signal?: AbortSignal; timeoutMs?: number } = { timeoutMs: 20_000 }
): Promise<PluginRequests[K]['output']> {
  return orca.plugin.request(name, input as never, options) as Promise<PluginRequests[K]['output']>
}

/** What the worker refused with; Orca passes that on only as the start of the message. */
export const codeOf = (error: unknown): string => /^\w+/.exec(error instanceof Error ? error.message : '')?.[0] ?? ''

/** For what failed only because the paired computer does not answer. */
export const awayOf = (error: unknown, host: string | null): string | null =>
  host !== null && codeOf(error) === 'remote_unreachable' ? say('hostAway', { host }) : null

/** Ends early, without an error, when `signal` aborts. */
export function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}
