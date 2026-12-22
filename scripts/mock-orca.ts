// Runs in the preview frame before the panel does: a `window.orca` that answers src/protocol.ts
// from fixtures. The query string picks what goes wrong and what is opened.
import type { BotKey, CardRef, ConversationList } from '../src/protocol.ts'
import { answerCard, arrive, asking, avatarOf, bots, cardOf, conversations, countSince, fetchBriefs, firstOf, homes, homesBefore, incoming, isRemote, LOCALE, NOW, OWNER, read, relate, rowsOf, textOf, topics, UNOPENABLE } from './fixtures.ts'

const query = new URLSearchParams(location.search)
let state = query.get('state') ?? 'ok'
const born = performance.now()
const [hours = 0, minutes = 0, seconds = 0] = (query.get('clock') ?? '').split(':').map(Number)
const began = query.has('clock') ? new Date(NOW).setHours(hours, minutes, seconds, 0) : NOW
Date.now = () => began + Math.floor(performance.now() - born)

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
/** As in Orca: a code the worker throws survives only at the start of the message. */
const refuse = (code: string): never => {
  throw Object.assign(new Error(`${code}: preview`), { code: code === 'timeout' ? code : 'action_failed' })
}

/** What a person sets in Orca's settings; `setting=` is what the language is set to at first. */
const settings: Record<string, string> = { language: query.get('setting') ?? 'automatic', hiddenBots: '' }
const readers = new Set<(change: { key: string }) => void>()
function set(key: string, value: string): void {
  settings[key] = value
  for (const reader of readers) reader({ key })
}

type Context = { readonly workspaceId: string; readonly branch: string; readonly displayName: string; readonly terminals: readonly never[] }
const contextOf = (workspaceId: string): Context => ({ workspaceId, branch: '', displayName: '', terminals: [] })

const open = query.get('open')
/** Whose workspace is selected at first: `me`, or somebody who is in the conversation to open. */
const me: BotKey = query.get('me') ?? firstOf(open) ?? 'qinghe'
let context = contextOf(`folder:${me}`)
const watchers = new Set<(change: { context: Context }) => void>()

/** What a click in Orca's sidebar does. */
function select(workspace: string): void {
  context = contextOf(workspace)
  for (const watcher of watchers) watcher({ context })
}

let revision = 1
let lists = 0
/** What was asked of the paired computer, and which cards were opened, for checks from outside. */
const calls: string[] = []
let wake: () => void = () => undefined

function push(index: number): void {
  const next = incoming[index]
  if (!next) return
  arrive(next)
  revision += 1
  wake()
}

function change(message: string, card: CardRef | null): void {
  relate(message, card)
  revision += 1
  wake()
}

/** What the owner does in Orca: answers the card, or has it ask again. */
function answerFor(card: string): void {
  answerCard(card)
  revision += 1
  wake()
}

/** Has something go wrong from now on, or go well again. */
function be(next: string): void {
  state = next
  revision += 1
  wake()
}

/** Before the paired computers have answered, nobody knows the pictures of their bots. */
const faceless = Object.fromEntries(Object.entries(bots).map(([key, bot]) => [key, bot.host === null ? bot : { ...bot, avatarVersion: null }]))

function list(): ConversationList {
  const all = { revision: String(revision), bots: state === 'late' && revision === 1 ? faceless : bots, homes: lists > 1 ? homes : homesBefore, owner: OWNER, conversations: conversations(), topics: topics(), asking: asking(), problem: null }
  if (state === 'empty') return { ...all, bots: {}, homes: {}, conversations: [], topics: [], asking: {} }
  if (state !== 'not_found' && state !== 'format_changed' && state !== 'read_failed') return all
  const detail = { not_found: '', format_changed: 'letters.v3: no column "reply_to"', read_failed: 'database is locked' }[state]
  return { ...all, homes: {}, conversations: [], topics: [], asking: {}, problem: { code: state, detail } }
}

const aborted = (signal?: AbortSignal): Promise<never> =>
  new Promise((_, reject) => signal?.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { code: 'cancelled' }))))

async function answer(name: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  const id = String(input['id'] ?? input['conversation'] ?? '')
  const message = String(input['message'] ?? '')
  const lag = Number(query.get('lag') ?? 12)
  const farLag = state === 'fetching' ? 1e6 : Number(query.get('farlag') ?? 700)
  switch (name) {
    case 'conversations.list':
      if (state === 'slow') return new Promise(() => undefined)
      if (state === 'timeout' || (state === 'dropped' && lists > 0)) return refuse('timeout')
      lists += 1
      await delay(20)
      return list()
    case 'conversations.wait':
      return new Promise((resolve, reject) => {
        if (state === 'dropped') return resolve({ revision: 'other' })
        const done = (): void => resolve({ revision: String(revision) })
        if (input['since'] !== String(revision)) return done()
        wake = done
        void aborted(signal).catch(reject)
      })
    case 'conversation.read':
      await delay(lag)
      if (state === 'unreadable') return refuse('not_found')
      return read(id, input['before'] as string | null, Number(input['limit'])) ?? refuse('not_found')
    case 'conversation.count':
      await delay(lag)
      if (state === 'uncounted') return refuse('read_failed')
      return { count: countSince(id, Number(input['since'])) ?? refuse('not_found') }
    case 'conversation.fetchBriefs':
      calls.push(`${id}: ${String(input['messages'])}`)
      await Promise.race([delay(farLag), aborted(signal)])
      return { messages: fetchBriefs(id, input['messages'] as string[]) ?? refuse('remote_unreachable') }
    case 'message.read': {
      const text = textOf(id, message)
      await delay(text?.remote ? farLag : lag)
      if (!text) return refuse('not_found')
      return text.remote && !text.reachable ? refuse('remote_unreachable') : { body: text.body, chats: text.chats }
    }
    case 'avatar.get':
      await delay(5)
      return avatarOf(String(input['bot']))
    case 'card.read': {
      const card = cardOf(String(input['card']))
      // Long enough to see the card grow; a paired computer takes longer.
      await delay(card === 'unreachable' ? 700 : Number(query.get('cardlag') ?? 120))
      return card === null ? refuse('not_found') : card === 'unreachable' ? refuse('remote_unreachable') : card
    }
    case 'card.open': {
      const card = String(input['card'])
      calls.push(`open ${card}`)
      await delay(isRemote(card) ? Number(query.get('openlag') ?? 1500) : 400)
      if (UNOPENABLE.has(card)) return refuse('remote_unreachable')
      return state === 'open_failed' ? refuse('open_failed') : { ok: true }
    }
    case 'chat.open':
      await delay(400)
      return state === 'open_failed' ? refuse('open_failed') : { ok: true }
    default:
      return refuse('unknown_method')
  }
}

/** Questions that have no answer yet, other than the one that waits for news. */
let unanswered = 0
async function counted(name: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  if (name === 'conversations.wait') return answer(name, input, signal)
  unanswered += 1
  return answer(name, input, signal).finally(() => (unanswered -= 1))
}

/** Settles once nothing has been asked for a moment. */
async function rested(): Promise<void> {
  for (let calm = 0; calm < 3; calm = unanswered === 0 ? calm + 1 : 0) await new Promise((resolve) => requestAnimationFrame(resolve))
}

let played = false
/** Everything the query string asked for has been done, and every picture there is has been drawn. */
function isReady(): boolean {
  const faces = [...document.querySelectorAll<HTMLElement>('.avatar[data-bot]')]
  return played && faces.every((face) => face.querySelector('img') !== null || !bots[face.dataset['bot'] ?? '']?.avatarVersion)
}

Object.assign(window, {
  orca: {
    locale: LOCALE,
    on: (event: string, handler: (change: { context: Context }) => void) => {
      if (event === 'workspace.changed') {
        watchers.add(handler)
        setTimeout(() => handler({ context }))
      }
      return { dispose: () => watchers.delete(handler) }
    },
    settings: {
      get: async (key?: string) => (key === undefined ? settings : settings[key]),
      set: async (key: string, value: string) => set(key, value),
      onDidChange: (reader: (change: { key: string }) => void) => {
        readers.add(reader)
        return { dispose: () => readers.delete(reader) }
      }
    },
    host: { call: async (method: string) => (method === 'workspace.readContext' ? context : refuse('unknown_method')) },
    plugin: {
      request: (name: string, input: Record<string, unknown>, options?: { signal?: AbortSignal }) => counted(name, input, options?.signal)
    },
    shell: {
      openExternal: (url: string) => {
        console.info('openExternal', url)
        return Promise.resolve({ opened: true })
      }
    }
  },
  // For the buttons of the preview page, a person in the console, scripts/shoot.mjs and src/panel/page.browser.ts.
  preview: { push, change, select, set, be, answerFor, calls, isReady, rested }
})

async function settled(selector: string): Promise<HTMLElement | null> {
  for (let tries = 0; tries < 60; tries += 1) {
    const element = document.querySelector<HTMLElement>(selector)
    if (element) return element
    await delay(25)
  }
  return null
}

if (state === 'late') {
  setTimeout(() => {
    revision += 1
    wake()
  }, 3000)
}
if (open) {
  await settled('.row')
  const inGroups = !rowsOf(me, false).some((one) => one.id === open)
  if (inGroups) document.getElementById('tab-groups')?.click()
  const at = rowsOf(me, inGroups).findIndex((one) => one.id === open)
  document.querySelectorAll<HTMLElement>('.row')[at]?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
  await delay(400)
}
for (const message of query.getAll('expand')) {
  // The panel begins with the newest sixty.
  const at = read(open ?? '', null, 60)?.messages.findIndex(({ id }) => id === message) ?? -1
  document.querySelectorAll<HTMLElement>('.toggle')[at]?.click()
  await delay(300)
}
if (query.has('quote')) (await settled('.quote:not([hidden])'))?.click()
if (query.has('groups')) {
  await settled('.row')
  document.getElementById('tab-groups')?.click()
}
const number = query.get('card')
if (number) {
  const beside = [...document.querySelectorAll<HTMLElement>('.number')].filter((one) => one.textContent?.startsWith(`#${number}`))
  const inHead = beside.filter((one) => one.closest('.bar') !== null)
  const pool = query.has('head') || inHead.length === beside.length ? inHead : beside.filter((one) => !inHead.includes(one))
  pool.at(query.has('first') ? 0 : -1)?.click()
}
if (query.has('go')) {
  await delay(400)
  document.querySelector<HTMLElement>('.pill')?.click()
}
if (query.has('enter')) {
  await delay(300)
  ;[...document.querySelectorAll<HTMLElement>('.pill')].at(-1)?.click()
}
for (const card of query.getAll('answered')) {
  await delay(400)
  answerFor(card)
}
const next = query.get('switch')
if (next) {
  await delay(200)
  select(`folder:${next}`)
}
const speak = query.get('speak')
if (speak) {
  await delay(200)
  set('language', speak)
}
const scroll = query.get('scroll')
if (scroll !== null) {
  await delay(200)
  document.querySelector('.stream')?.scrollTo(0, Number(scroll))
}
if (query.has('live')) {
  for (const index of incoming.keys()) {
    await delay(2500)
    push(index)
  }
}
// The slowest answer from a paired computer, or the placeholders of a panel that gets none.
await delay(1200)
played = true
