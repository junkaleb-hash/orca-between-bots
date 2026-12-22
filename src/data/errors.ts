import type { ConversationList } from '../protocol.ts'

/** Orca's data cannot be used; `conversations.list` reports it instead of throwing. */
export class StoreProblem extends Error {
  readonly code: NonNullable<ConversationList['problem']>['code']
  constructor(code: StoreProblem['code'], detail: string) {
    super(detail)
    this.code = code
  }
}

/**
 * A rejected panel request. Orca passes only its own error codes on to a panel and turns the rest
 * into `action_failed`, so the message starts with the code too.
 */
export class RequestError extends Error {
  readonly code: string
  constructor(code: string, detail: string) {
    super(`${code}: ${detail}`)
    this.code = code
  }
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
