/** Who a letter's `from_handle` / `to_handle` names. `host` is null for this computer. */
export type Handle =
  | { readonly type: 'chat' | 'run'; readonly id: string; readonly host: string | null }
  | { readonly type: 'bot'; readonly id: string }

// A bot's chat inside a group chat has an id with a prefix of its own.
const CHAT_OR_RUN =
  /^(?:orca_session_id:(?<chat>(?:bot-group-member-)?[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})|run:(?<run>run_[0-9a-f]+))(?: on (?<host>.+))?$/i

export function parseHandle(handle: string): Handle | null {
  const groups = CHAT_OR_RUN.exec(handle)?.groups
  if (groups) {
    const host = groups['host'] ?? null
    if (groups['chat']) return { type: 'chat', id: groups['chat'], host }
    if (groups['run']) return { type: 'run', id: groups['run'], host }
  }
  return handle.startsWith('bot:') ? { type: 'bot', id: handle.slice(4) } : null
}

export const chatHandle = (id: string): string => `orca_session_id:${id}`

/** The handle as the computer it lives on spells it. */
export const homeHandle = (handle: Exclude<Handle, { type: 'bot' }>): string =>
  handle.type === 'chat' ? chatHandle(handle.id) : `run:${handle.id}`
