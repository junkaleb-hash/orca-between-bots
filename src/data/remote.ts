// Gets texts that only a paired computer has. They stay in memory and are never written down.
import type { Line } from '../protocol.ts'
import { briefOf } from './brief.ts'
import type { RemoteRef } from './conversations.ts'
import { digest } from './digest.ts'
import { messageOf, RequestError } from './errors.ts'
import type { Mailbox } from './letters.ts'
import type { RunOrca } from './orca-cli.ts'
import { parseTime } from './time.ts'

type RemoteText = { readonly body: string; readonly brief: Line }
type Mail = { readonly id: string; readonly body: string; readonly at: number; readonly requestId: unknown }

const MAX_RUNNING = 4
/** A new answer may still be on its way to the paired computer, so its absence proves nothing yet. */
const DELIVERY_MS = 10 * 60 * 1000
// The name goes to a command as one argument, so all it must not be is an option or a selector.
const HOST = /^[\p{L}\p{N}][\p{L}\p{N} ._'’()-]{0,99}$/u

function requestIdOf(payload: unknown): unknown {
  try {
    const parsed: unknown = typeof payload === 'string' ? JSON.parse(payload) : payload
    return (parsed as { requestId?: unknown } | null)?.requestId
  } catch {
    return undefined
  }
}

function parseInbox(output: string): Mail[] {
  const { result } = JSON.parse(output) as { result: { messages: Record<string, unknown>[] } }
  return result.messages
    .flatMap(({ id, body, created_at: at, payload }) =>
      typeof id === 'string' && typeof body === 'string' && typeof at === 'string' ? [{ id, body, at: parseTime(at), requestId: requestIdOf(payload) }] : []
    )
    .sort((a, b) => a.at - b.at)
}

/** Lets `MAX_RUNNING` commands run at once and the rest wait their turn, or leave when aborted. */
function createQueue(): <T>(run: () => Promise<T>, signal: AbortSignal) => Promise<T> {
  let running = 0
  const waiting = new Set<() => void>()
  return async (run, signal) => {
    if (running < MAX_RUNNING) running += 1
    else {
      await new Promise<void>((resolve, reject) => {
        const leave = () => {
          waiting.delete(enter)
          reject(new Error('cancelled'))
        }
        const enter = () => {
          signal.removeEventListener('abort', leave)
          resolve()
        }
        signal.addEventListener('abort', leave, { once: true })
        waiting.add(enter)
      })
    }
    try {
      return await run()
    } finally {
      const [next] = waiting
      if (next) {
        waiting.delete(next)
        next()
      } else running -= 1
    }
  }
}

export const mailboxKey = ({ host, handle }: Mailbox): string => JSON.stringify([host, handle])

export type RemoteTexts = {
  /** Undefined while unknown, and null when the paired computer no longer has it. */
  get(ref: RemoteRef): RemoteText | null | undefined
  /** Rejects with `remote_unreachable` only when nothing could be asked. */
  fetch(refs: readonly RemoteRef[], signal: AbortSignal): Promise<void>
  /** Changes whenever `get` would. */
  revision(): string
}

export function createRemoteTexts(runOrca: RunOrca): RemoteTexts {
  const known = new Map<string, { readonly version: number; readonly text: RemoteText | null }>()
  const inboxes = new Map<string, { readonly mails: Promise<Mail[]>; readonly stop: AbortController; callers: number }>()
  const queued = createQueue()
  let revision = ''

  const keyOf = (ref: RemoteRef) => `${ref.what}:${ref.letter}`
  const get = (ref: RemoteRef) => {
    const entry = known.get(keyOf(ref))
    return entry && (entry.text !== null || entry.version === ref.version) ? entry.text : undefined
  }
  const learn = (ref: RemoteRef, body: string | null) => {
    if (get(ref) !== undefined) return
    known.set(keyOf(ref), { version: ref.version, text: body === null ? null : { body, brief: briefOf(body) } })
    revision = digest([revision, keyOf(ref), ref.version, body === null])
  }

  async function open({ host, handle }: { host: string; handle: string }, signal: AbortSignal): Promise<Mail[]> {
    signal.throwIfAborted()
    if (!HOST.test(host)) throw new Error('not a name a computer can have')
    const key = mailboxKey({ host, handle })
    let inbox = inboxes.get(key)
    if (!inbox) {
      const stop = new AbortController()
      const command = ['orchestration', 'inbox', '--environment', host, '--terminal', handle, '--full', '--json']
      inbox = { mails: queued(() => runOrca(command, stop.signal), stop.signal).then(parseInbox), stop, callers: 0 }
      inboxes.set(key, inbox)
    }
    const current = inbox
    const close = () => {
      if (inboxes.get(key) === current) inboxes.delete(key)
    }
    current.callers += 1
    // Two panels may want the same mailbox; the command stops once neither does.
    const leave = () => {
      current.callers -= 1
      if (current.callers > 0) return
      close()
      current.stop.abort()
    }
    signal.addEventListener('abort', leave, { once: true })
    try {
      return await current.mails
    } finally {
      close()
      signal.removeEventListener('abort', leave)
    }
  }

  return {
    get,
    revision: () => revision,
    async fetch(refs, signal) {
      const boxes = new Map<string, { host: string; handle: string; refs: RemoteRef[] }>()
      for (const ref of refs) {
        if (get(ref) !== undefined) continue
        const { host, handle } = ref.mailbox
        if (!handle) {
          learn(ref, null)
          continue
        }
        const key = mailboxKey(ref.mailbox)
        const box = boxes.get(key) ?? { host, handle, refs: [] }
        box.refs.push(ref)
        boxes.set(key, box)
      }
      const failures: string[] = []
      await Promise.all(
        [...boxes.values()].map(async (box) => {
          try {
            const mails = await open(box, signal)
            for (const ref of box.refs) {
              const texts = mails.filter((mail) => (ref.what === 'letter' ? mail.id === ref.letter : mail.requestId === ref.letter)).map((mail) => mail.body)
              if (texts.length > 0) learn(ref, texts.join('\n\n'))
              else if (ref.what === 'letter' || Date.now() - ref.at > DELIVERY_MS) learn(ref, null)
            }
          } catch (error) {
            failures.push(`${box.host}: ${messageOf(error)}`)
          }
        })
      )
      if (failures.length > 0 && failures.length === boxes.size) throw new RequestError('remote_unreachable', failures[0] ?? '')
    }
  }
}
