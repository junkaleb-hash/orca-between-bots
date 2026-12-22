// Knows which cards on paired computers wait for the owner right now. Nothing of it is ever written
// down, and only what a computer has just said counts.
import { questionsOf } from './card.ts'
import type { Asking } from './board.ts'
import type { Environment } from './environment.ts'
import { messageOf } from './errors.ts'
import { resultOf } from './orca-cli.ts'

const STALE_MS = 150 * 1000
const MAX_RUNNING = 4

/** A bot on a paired computer that has cards which messages are about. */
export type Holder = { readonly host: string; readonly id: string; readonly name: string }

export type AwayAsking = {
  /** By `CardRef.id`; without whatever is too old to go by. */
  cards(): ReadonlyMap<string, Asking>
  /** Asks about these bots at once and then again and again, until `stop` or other bots are given. */
  follow(holders: readonly Holder[]): void
  /** Starts nothing any more. What was answered last still counts for its time. */
  stop(): void
}

type Answer = { readonly at: number; readonly cards: ReadonlyMap<string, Asking> }

function parseAnswer(output: string, host: string, before: ReadonlyMap<string, Asking> | undefined): Map<string, Asking> {
  const { items } = resultOf(output)
  if (!Array.isArray(items)) throw new Error('not a list of items')
  return new Map(
    items.flatMap((row: unknown) => {
      const { number, question: asked, updatedAt } = (row ?? {}) as Record<string, unknown>
      if (!Number.isInteger(number)) return []
      const id = `${String(number)}@${host}`
      const question = questionsOf(asked)[0] ?? null
      const known = before?.get(id)
      // Talk on a card updates it too, but does not ask anew.
      return [[id, known?.question === question ? known : { question, at: typeof updatedAt === 'number' ? updatedAt : 0 }] as const]
    })
  )
}

export function createAwayAsking(env: Pick<Environment, 'runOrca' | 'now' | 'askEveryMs'>, changed: () => void, log: (message: string) => void): AwayAsking {
  const answers = new Map<string, Answer>()
  const askedAt = new Map<string, number>()
  const running = new Set<string>()
  const failing = new Set<string>()
  /** Empty while no panel waits. */
  let wanted = new Map<string, Holder>()
  let timer: NodeJS.Timeout | null = null

  /** How long until this much time has passed since then; nothing when the clock was turned back. */
  const untilAge = (since: number, age: number): number => {
    const left = since + age - env.now()
    return left > age ? 0 : left
  }
  const isCurrent = ({ at }: Answer): boolean => untilAge(at, STALE_MS + 1) > 0

  async function ask(key: string, { host, name }: Holder): Promise<void> {
    running.add(key)
    askedAt.set(key, env.now())
    const before = answers.get(key)
    try {
      const output = await env.runOrca(['bot', 'item', 'list', '--bot', name, '--status', 'needs-you', '--limit', '100', '--environment', host, '--json'])
      answers.set(key, { at: env.now(), cards: parseAnswer(output, host, before?.cards) })
      failing.delete(key)
    } catch (error) {
      answers.delete(key)
      if (!failing.has(key)) log(`waiting cards on ${host} not listed: ${messageOf(error)}`)
      failing.add(key)
    }
    running.delete(key)
    if (JSON.stringify([...(before?.cards ?? [])]) !== JSON.stringify([...(answers.get(key)?.cards ?? [])])) changed()
    pump()
  }

  /** Starts what is due, as far as there is room, and comes back for the rest. */
  function pump(): void {
    if (timer) clearTimeout(timer)
    timer = null
    if (wanted.size === 0) return
    const old = [...answers].filter(([, answer]) => !isCurrent(answer))
    for (const [key] of old) answers.delete(key)
    if (old.length > 0) changed()

    const untilDue = (key: string): number => {
      const last = askedAt.get(key)
      return last === undefined ? 0 : untilAge(last, env.askEveryMs)
    }
    for (const [key, holder] of wanted) {
      if (running.size >= MAX_RUNNING) break
      if (!running.has(key) && untilDue(key) <= 0) void ask(key, holder)
    }
    const waits = [...[...wanted.keys()].filter((key) => !running.has(key)).map(untilDue), ...[...answers.values()].map(({ at }) => untilAge(at, STALE_MS + 1))]
    // Whatever is due by now waits for one that is running, which comes back here by itself.
    const next = Math.min(...waits.filter((wait) => wait > 0))
    if (next < Infinity) timer = setTimeout(pump, next)
  }

  return {
    cards() {
      const cards = new Map<string, Asking>()
      for (const answer of answers.values()) if (isCurrent(answer)) for (const [id, asking] of answer.cards) cards.set(id, asking)
      return cards
    },
    follow(holders) {
      wanted = new Map(holders.map((holder) => [JSON.stringify([holder.host, holder.id]), holder]))
      pump()
    },
    stop() {
      wanted = new Map()
      pump()
    }
  }
}
