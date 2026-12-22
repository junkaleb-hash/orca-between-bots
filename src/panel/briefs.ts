import type { Conversation, Message } from '../protocol.ts'

/** How many conversations the list asks about at the same time. */
const AT_ONCE = 2

type Fetch = (conversation: string, messages: readonly string[], signal?: AbortSignal) => Promise<{ readonly messages: readonly Message[] }>

/** The lines that are only on a paired computer: fetched once by themselves, then kept for list and bubbles. */
export type Briefs = {
  /** The message with its line, if that had to be fetched and has been. */
  fill(message: Message): Message
  /** Which of these have no line yet; without the ones already tried, unless `again`. */
  missing(messages: readonly Message[], again: boolean): string[]
  fetch(conversation: string, messages: readonly string[], signal?: AbortSignal): Promise<void>
  /** Fetches the last lines of a list in the background, until `signal` aborts; those cut off get another try. */
  fetchLast(conversations: readonly Conversation[], signal: AbortSignal): void
}

export function createBriefs(request: Fetch, onFound: () => void): Briefs {
  // By message: one that is in a topic is in its own conversation too, and has the same line there.
  const found = new Map<string, Pick<Message, 'brief' | 'text'>>()
  const tried = new Set<string>()
  let waiting: { readonly id: string; readonly last: Message }[] = []
  let running = 0
  let until: AbortSignal | null = null

  const lacks = (message: Message): boolean => message.brief === null && message.text === 'remote' && !found.has(message.id)

  const missing: Briefs['missing'] = (messages, again) =>
    messages.filter((one) => lacks(one) && (again || !tried.has(one.id))).map((one) => one.id)

  const fetch: Briefs['fetch'] = async (conversation, messages, signal) => {
    for (const message of messages) tried.add(message)
    try {
      const answer = await request(conversation, messages, signal)
      for (const { id, brief, text } of answer.messages) {
        if (brief !== null || text !== 'remote') found.set(id, { brief, text })
      }
    } catch (error) {
      if (signal?.aborted) for (const message of messages) tried.delete(message)
      throw error
    }
    onFound()
  }

  function pump(): void {
    while (running < AT_ONCE && until && !until.aborted) {
      const next = waiting.shift()
      if (!next) return
      const keys = missing([next.last], false)
      if (keys.length === 0) continue
      running += 1
      void fetch(next.id, keys, until)
        // The list goes on saying what was answered; opening the conversation offers another try.
        .catch(() => undefined)
        .then(() => {
          running -= 1
          pump()
        })
    }
  }

  return {
    fill(message) {
      const line = message.brief === null && message.text === 'remote' ? found.get(message.id) : undefined
      return line ? { ...message, ...line } : message
    },
    missing,
    fetch,
    fetchLast(conversations, signal) {
      waiting = conversations.map(({ id, last }) => ({ id, last }))
      until = signal
      pump()
    }
  }
}
