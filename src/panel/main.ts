import type { BotKey, ConversationList } from '../protocol.ts'
import { loadAvatars } from './avatar.ts'
import { createBriefs } from './briefs.ts'
import type { Memory } from './card.ts'
import { createChat, type Chat } from './chat.ts'
import { fitColors } from './contrast.ts'
import { h } from './dom.ts'
import { choose, language, say, speak } from './language.ts'
import { createList } from './list.ts'
import { copyOriginal } from './markdown-dom.ts'
import { mayBeNew, NOBODY, ownerOf, recall, remember, type Owner } from './me.ts'
import { appear } from './motion.ts'
import { teammatesOf } from './names.ts'
import { ask, pause } from './request.ts'
import { groupFor, NO_ROOMS, roomsOf, tabOf, type Room, type Rooms, type Tab } from './rooms.ts'
import { untilRelabel } from './time.ts'

/** The first list may have to wait for Orca to start the worker again, which takes about half a second. */
const COLD_START = 900
/** A conversation that takes longer than this to read is shown before its messages are. */
const PATIENCE = 120
/** Orca says at once which workspace is selected, and in which language to speak; should it not, the bot of last time and Orca's own language will do. */
const TELLING = 500

/** Chinese is written in simplified characters here, wherever its reader is. */
const LANG = { en: 'en', ja: 'ja', zh: 'zh-CN' } as const

const find = (selector: string): HTMLElement => document.querySelector(selector) as HTMLElement
const [listPane, chatPane, cover, notice] = [find('#list'), find('#chat'), find('#cover'), find('#notice')]
const wide = matchMedia('(min-width: 700px)')

const list = createList(
  listPane,
  (id, animate) => void enter(id, animate),
  (tab) => turn(tab)
)
const briefs = createBriefs(
  (id, messages, signal) => ask('conversation.fetchBriefs', { id, messages }, { timeoutMs: 60_000, ...(signal ? { signal } : {}) }),
  () => {
    drawList()
    chat?.refill()
  }
)

let data: ConversationList | null = null
/** The workspace selected in Orca, whether it is a bot's or not. */
let selected: string | null = null
/** Whose messenger this is. */
let owner: Owner = NOBODY
let chat: Chat | null = null
/** For a card that is opened again; it lasts no longer than the panel stays open with one bot. */
let memory: Memory = new Map()
/** Where the reader was when a small card led to a group: that chat waits behind it, as it was left. */
let origin: { readonly chat: Chat; readonly tab: Tab } | null = null
/** The tab each bot's list was left on. */
const tabs = new Map<BotKey, Tab>()
/** What a narrow panel shows; a wide one shows both. */
let view: 'list' | 'chat' = wide.matches ? 'chat' : 'list'
let session: AbortController | null = null

// --- Moving between the list and a conversation ---------------------------------------------

function go(next: 'list' | 'chat', animate: boolean): void {
  view = next
  document.body.toggleAttribute('data-push', animate)
  document.body.dataset['view'] = next
  listPane.inert = !wide.matches && next === 'chat'
  chatPane.inert = !wide.matches && next === 'list'
}
chatPane.addEventListener('transitionend', (event) => {
  if (event.target === chatPane) document.body.removeAttribute('data-push')
})

/** Not emptied, as a card that is still being read would come back into it. */
function forget(): void {
  memory = new Map()
}

function drop(): void {
  chat?.dispose()
  origin?.chat.dispose()
  chat = origin = null
  forget()
  // Also the one before it, which waits there until the next has something to show.
  chatPane.replaceChildren()
  list.mark(null)
}

/** Puts a conversation in its pane, over the previous one until there is something to see. */
async function open(id: string, visit = false): Promise<Chat | null> {
  const room = roomBy(id)
  if (!room || !data || owner.bot === null) return null
  const before = chat
  const next = createChat(room, owner.bot, data, data.asking, {
    briefs,
    back,
    groupFor: (card, here) => groupFor(mine(), card, here),
    enter: (group, animate) => void enterGroup(group.id, animate),
    memory: () => memory
  })
  const kept = visit ? before : null
  const left = [visit ? null : before, origin?.chat]
  origin = kept && { chat: kept, tab: tab() }
  chat = next
  list.mark(id)
  // A wide panel has nothing else to show there, so it can wait for the whole of it.
  next.element.classList.toggle('behind', before !== null || wide.matches)
  next.element.classList.toggle('visit', visit)
  chatPane.append(next.element)
  await Promise.race([next.ready, pause(PATIENCE)])
  next.element.classList.remove('behind')
  for (const one of left) one?.dispose()
  if (chat !== next) return null
  kept?.element.classList.add('behind')
  if (!before && wide.matches) appear(next.element)
  return next
}

/** From the small card of a number to the group that talks about it. */
async function enterGroup(id: string, animate: boolean): Promise<void> {
  const opening = open(id, true)
  turn('groups')
  const opened = await opening
  if (!opened) return
  if (animate) appear(opened.element)
  else opened.step(1)
}

function leaveGroup(): boolean {
  if (!origin) return false
  const { chat: before, tab: last } = origin
  chat?.dispose()
  chat = before
  origin = null
  before.element.classList.remove('behind')
  turn(last)
  list.mark(before.id)
  const room = roomBy(before.id)
  if (room && data) before.update(room, data, data.asking)
  before.resume()
  return true
}

async function enter(id: string, animate: boolean): Promise<void> {
  if (wide.matches && chat?.id === id) {
    if (!animate) chat.step(1)
    return
  }
  const opened = await open(id)
  if (!opened) return
  go('chat', animate && !wide.matches)
  if (!animate) opened.step(1)
}

function back(animate: boolean): void {
  if (leaveGroup()) return
  go('list', animate && !wide.matches)
  if (chat) list.focus(chat.id)
}

wide.addEventListener('change', () => {
  go(view, false)
  fillPane()
})

/** A wide panel always has a conversation beside the list. */
function fillPane(): void {
  const [newest] = mine()[tab()]
  if (wide.matches && !chat && newest) void open(newest.id)
}

document.addEventListener('keydown', (event) => {
  if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
  const { activeElement } = document
  if (event.key === 'Escape' && chat) {
    if (!wide.matches && view === 'list') return
    event.preventDefault()
    if (!chat.fold()) back(false)
    return
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const inList = activeElement === document.body ? wide.matches || view === 'list' : listPane.contains(activeElement)
    if (inList && list.turn(event.key === 'ArrowRight' ? 1 : -1)) event.preventDefault()
    return
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  // Inside an open letter the arrows scroll, as they do in any text.
  if (activeElement !== document.body && !activeElement?.matches('.row, .tab, .toggle, .quote, .number, .back')) return
  event.preventDefault()
  const by = event.key === 'ArrowDown' ? 1 : -1
  const inChat = activeElement?.matches('.row, .tab') ? false : activeElement !== document.body || (!wide.matches && view === 'chat')
  if (inChat) chat?.step(by)
  else list.step(by)
})

// --- What there is to show ------------------------------------------------------------------

type Screen = { readonly text: NonNullable<ConversationList['problem']>['code'] | 'nothingYet' | 'noAnswer'; readonly detail?: string; readonly retry?: boolean }
/** What the cover says, or said last. */
let covered: Screen = { text: 'nothingYet' }

function drawScreen(): void {
  const { text, detail = '', retry = false } = covered
  cover.replaceChildren(
    h('span', { class: 'motif', 'aria-hidden': 'true' }, h('i'), h('i')),
    h('p', {}, say(text)),
    ...(detail === '' ? [] : [h('p', { class: 'detail' }, detail)]),
    ...(retry ? [againButton('action')] : [])
  )
}

function againButton(kind: string): HTMLButtonElement {
  const again = h('button', { class: kind, type: 'button' }, say('tryAgain'))
  again.addEventListener('click', start)
  return again
}

/** One sentence instead of the whole panel. */
function screen(next: Screen): void {
  covered = next
  drawScreen()
  cover.hidden = false
  notice.hidden = true
  drop()
  if (!wide.matches) go('list', false)
}

/** The teammates and groups "I" have. */
function mine(): Rooms {
  return owner.bot === null || !data ? NO_ROOMS : roomsOf(data, owner.bot)
}

function everyRoom(): Room[] {
  const { teammates, groups } = mine()
  return [...teammates, ...groups]
}

const roomBy = (id: string): Room | undefined => everyRoom().find((one) => one.id === id)

const tab = (): Tab => tabOf(mine(), owner.bot === null ? undefined : tabs.get(owner.bot))

function turn(next: Tab): void {
  if (owner.bot === null) return
  tabs.set(owner.bot, next)
  drawList()
}

function drawList(): void {
  if (!data || data.problem) return
  const { teammates, groups } = mine()
  const filled = (rooms: readonly Room[]): Room[] => rooms.map((one) => ({ ...one, last: briefs.fill(one.last) }))
  list.update({ me: owner.bot, people: data, needs: data.asking, rooms: { teammates: filled(teammates), groups: filled(groups) }, tab: tab() })
}

/** Works out whose messenger this is now; true when that is another bot than before. */
function settle(): boolean {
  if (!data || data.problem) return false
  const before = owner
  owner = ownerOf(data, selected, before, recall())
  if (owner.bot === before.bot && (owner.home === null) === (before.home === null)) return false
  if (owner.bot !== null) remember(owner.bot)
  if (owner.bot !== before.bot) {
    drop()
    if (!wide.matches) go('list', false)
  }
  return true
}

function show(next: ConversationList): void {
  data = next
  if (next.problem) {
    const { code, detail } = next.problem
    return screen({ text: code, detail, retry: code !== 'format_changed' })
  }
  settle()
  draw()
}

function draw(): void {
  if (!data) return
  if (owner.bot === null && owner.home === null) return screen({ text: 'nothingYet' })
  cover.hidden = true
  drawList()
  const rooms = everyRoom()
  if (chat) {
    const room = roomBy(chat.id)
    if (room) chat.update(room, data, data.asking)
    else if (!leaveGroup()) {
      drop()
      if (!wide.matches) go('list', false)
    }
  }
  // Out of view it only keeps up with who is selected; the worker may sleep.
  if (session?.signal.aborted) return
  fillPane()
  // The open conversation asks for its own.
  if (session) briefs.fetchLast(rooms.filter((one) => one.id !== chat?.id), session.signal)
  relabelLater()
  const teammates = rooms.flatMap(({ members }) => teammatesOf(members, owner.bot ?? ''))
  void loadAvatars(data, owner.bot === null ? teammates : [owner.bot, ...teammates])
}

// --- Whose messenger this is ----------------------------------------------------------------

let tell: () => void = () => undefined
const told = new Promise<void>((resolve) => (tell = resolve))
/** Counts what Orca said, so that a slower answer does not undo it. */
let sayings = 0
/** New workspaces the list was asked about; once each. */
const looked = new Set<string>()

function select(context: { readonly workspaceId?: string } | null): void {
  sayings += 1
  tell()
  selected = context?.workspaceId ?? null
  if (settle()) draw()
  void lookAgain()
}

/** Out of view, the panel may have missed a selection. */
async function readSelection(): Promise<void> {
  const before = sayings
  const context = await orca.host.call('workspace.readContext', {}).catch(() => undefined)
  if (context !== undefined && before === sayings) select(context)
}

async function lookAgain(): Promise<void> {
  const signal = session?.signal
  if (!data || data.problem || !signal || signal.aborted || !mayBeNew(data, selected) || looked.has(selected)) return
  looked.add(selected)
  const next = await ask('conversations.list', {}, { signal, timeoutMs: 20_000 }).catch(() => null)
  if (next && !signal.aborted) show(next)
}

let labels = 0
/** "Just now" turns into a time after a minute, "Today" into "Yesterday" at midnight. */
function relabelLater(): void {
  clearTimeout(labels)
  const rooms = everyRoom()
  if (rooms.length === 0 || document.visibilityState === 'hidden') return
  const wait = untilRelabel(
    rooms.map((one) => one.last.at),
    Date.now()
  )
  labels = window.setTimeout(() => {
    drawList()
    chat?.relabel()
    relabelLater()
  }, wait + 500)
}

// --- The language ---------------------------------------------------------------------------

/** Settles once the setting has been read. */
let spoken: Promise<void> = Promise.resolve()
/** Counts the times the setting was read, so that a slower answer does not undo a newer one. */
let readings = 0

/** The setting may have changed while the panel was out of view, and so may Orca's own language. */
async function readLanguage(): Promise<void> {
  readings += 1
  const mine = readings
  const setting = await orca.settings.get('language').catch(() => undefined)
  if (mine === readings) use(setting)
}

function use(setting: unknown): void {
  if (!speak(choose(setting, orca.locale), orca.locale)) return
  signPage()
  if (!cover.hidden) drawScreen()
  if (!notice.hidden) drawNotice()
  drawList()
  chat?.respeak()
  origin?.chat.respeak()
}

/** For the fonts, the line breaks and the voice that go with the language. */
function signPage(): void {
  document.documentElement.lang = LANG[language()]
}

// --- Staying current ------------------------------------------------------------------------

function trouble(): void {
  if (!data || data.problem) return screen({ text: 'noAnswer', retry: true })
  drawNotice()
  notice.hidden = false
}

function drawNotice(): void {
  notice.replaceChildren(say('maybeOld'), againButton('again'))
}

async function follow(signal: AbortSignal): Promise<void> {
  let failures = 0
  let stale = true
  while (!signal.aborted) {
    const began = performance.now()
    try {
      if (stale) {
        const next = await ask('conversations.list', {}, { signal, timeoutMs: 20_000 })
        // Not the wrong bot first and the right one after it.
        await Promise.race([Promise.all([told, spoken]), pause(TELLING)])
        if (signal.aborted) return
        show(next)
        void lookAgain()
        stale = false
        notice.hidden = true
      }
      const { revision } = await ask('conversations.wait', { since: data?.revision ?? '' }, { signal, timeoutMs: 115_000 })
      stale = revision !== data?.revision
      failures = 0
    } catch {
      if (signal.aborted) return
      if (stale) trouble()
      stale = true
      failures += 1
    }
    // Messages often come in bursts, and a worker that answers at once must not spin this loop.
    const rest = failures > 0 ? Math.min(60_000, 1000 * 2 ** failures) : 400 - (performance.now() - began)
    if (rest > 0) await pause(rest, signal)
  }
}

function start(): void {
  forget()
  session?.abort()
  session = new AbortController()
  void readSelection()
  spoken = readLanguage()
  fillPane()
  void follow(session.signal)
  void ghosts(session.signal)
}

async function ghosts(signal: AbortSignal): Promise<void> {
  await pause(COLD_START, signal)
  if (signal.aborted || data || !cover.hidden) return
  list.expect()
  if (!wide.matches) go('list', false)
}

/** Loaded out of sight: draw the list once, so that it is there when the panel comes into view. */
async function prepare(): Promise<void> {
  spoken = readLanguage()
  const next = await ask('conversations.list', {}).catch(() => null)
  await Promise.race([Promise.all([told, spoken]), pause(TELLING)])
  // Once in view, `follow` asks again and is the one to report problems.
  if (next && !next.problem && !session) show(next)
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    session?.abort()
    clearTimeout(labels)
  } else start()
})
document.addEventListener('copy', copyOriginal)
orca.on('theme', fitColors)
orca.on('workspace.changed', ({ context }) => select(context))
orca.settings.onDidChange(({ key }) => {
  if (key === 'language') void readLanguage()
  // A bot that is hidden now may have had some of them.
  else forget()
})

fitColors()
use(undefined)
signPage()
go(view, false)
if (document.visibilityState === 'hidden') void prepare()
else start()
