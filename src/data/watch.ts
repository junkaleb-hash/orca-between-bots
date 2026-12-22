// Tells waiting panels about new mail. With nobody waiting there is no watcher and no timer.
import { statSync, watch, type FSWatcher } from 'node:fs'
import type { Environment } from './environment.ts'
import { RequestError } from './errors.ts'

type Waiter = { readonly since: string; readonly finish: (revision: string) => void }

export type Waiters = {
  /** Resolves with the first revision that is not `since`, or with `since` when time is up. */
  wait(since: string, signal: AbortSignal): Promise<string>
  /** Asks for the revision again on behalf of whoever waits, if anyone does. */
  recheck(): Promise<void>
  isWaiting(): boolean
}

/** Follows one file through being removed and made anew. */
function createFollower(file: string, reattachMs: number, wrote: () => void) {
  let watcher: FSWatcher | null = null
  let watched: string | null = null
  let reattachTimer: NodeJS.Timeout | null = null

  const identity = (): string | null => {
    const stat = statSync(file, { throwIfNoEntry: false })
    return stat ? `${stat.dev}:${stat.ino}:${stat.birthtimeMs}` : null
  }

  function detach(): void {
    watcher?.close()
    watcher = null
    watched = null
    if (reattachTimer) clearTimeout(reattachTimer)
    reattachTimer = null
  }

  function attach(): void {
    detach()
    const before = identity()
    try {
      if (before === null) throw new Error('missing')
      watcher = watch(file, wrote)
      watcher.on('error', () => {
        attach()
        wrote()
      })
      if (identity() !== before) throw new Error('replaced')
      watched = before
    } catch {
      // Orca removes the file when it quits. Looking for one name is all that is left to do.
      detach()
      reattachTimer = setTimeout(() => {
        attach()
        if (watcher) wrote()
      }, reattachMs)
    }
  }

  return {
    attach,
    detach,
    /** The watcher follows the old file, not its name, and reports its removal like a write. */
    keepUp() {
      if (watcher && identity() !== watched) attach()
    }
  }
}

export function createWaiters(
  env: Pick<Environment, 'mailDb' | 'itemsDb' | 'waitMs' | 'quietMs' | 'maxDelayMs' | 'reattachMs'>,
  current: () => Promise<string>,
  /** Cheap: null when Orca wrote something that is no news. */
  currentIfNews: () => Promise<string | null>,
  /** The last one waiting has left. */
  idle: () => void,
  log: (message: string) => void
): Waiters {
  // Only these files: the folder around them changes every second. A card may change without any mail.
  const followers = [env.mailDb, env.itemsDb].map((db) => createFollower(`${db}-wal`, env.reattachMs, wrote))
  const waiters = new Set<Waiter>()
  let checkTimer: NodeJS.Timeout | null = null
  let firstWrite = 0
  let lastWrite = 0

  const settle = (revision: string | null) => {
    if (revision === null) return
    for (const waiter of waiters) if (waiter.since !== revision) waiter.finish(revision)
  }

  function wrote(): void {
    if (waiters.size === 0) return
    lastWrite = Date.now()
    if (checkTimer) return
    firstWrite = lastWrite
    checkTimer = setTimeout(check, env.quietMs)
  }

  function check(): void {
    checkTimer = null
    const quietFor = Date.now() - lastWrite
    const settled = quietFor >= env.quietMs
    if (!settled && Date.now() - firstWrite < env.maxDelayMs) {
      checkTimer = setTimeout(check, env.quietMs - quietFor)
      return
    }
    for (const { keepUp } of followers) keepUp()
    currentIfNews().then(settle, (error: unknown) => log(`recheck failed: ${String(error)}`))
    // The last of those writes may have been caught halfway.
    if (!settled) {
      firstWrite = Date.now()
      checkTimer = setTimeout(check, env.quietMs)
    }
  }

  function leave(waiter: Waiter): void {
    waiters.delete(waiter)
    if (waiters.size > 0) return
    for (const { detach } of followers) detach()
    if (checkTimer) clearTimeout(checkTimer)
    checkTimer = null
    idle()
  }

  return {
    async wait(since, signal) {
      signal.throwIfAborted()
      let end = () => {}
      try {
        return await new Promise<string>((resolve, reject) => {
          const waiter: Waiter = { since, finish: resolve }
          const timer = setTimeout(() => resolve(since), env.waitMs)
          const abort = () => reject(new RequestError('cancelled', 'the panel was closed'))
          end = () => {
            clearTimeout(timer)
            signal.removeEventListener('abort', abort)
            leave(waiter)
          }
          signal.addEventListener('abort', abort, { once: true })
          waiters.add(waiter)
          // Listen first and look second, so that nothing falls in between.
          if (waiters.size === 1) for (const { attach } of followers) attach()
          current().then(settle, reject)
        })
      } finally {
        end()
      }
    },
    async recheck() {
      if (waiters.size > 0) settle(await current())
    },
    isWaiting: () => waiters.size > 0
  }
}
