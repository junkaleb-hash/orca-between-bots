import type { BotKey, CardRef, Message, MessagePage } from '../protocol.ts'
import { hostMark } from './avatar.ts'
import type { Briefs } from './briefs.ts'
import { createBubble, type Asking, type Bubble } from './bubble.ts'
import { createCard, drawNumber, stand, type Memory, type SmallCard } from './card.ts'
import { h, icon, reconcile, setText } from './dom.ts'
import { say } from './language.ts'
import { appear, glide, grow, pointOut, pushUp, shift, travel, vanish } from './motion.ts'
import { askedBy, botOf, chatOf, teammatesOf, isTeammatesHost, shortLine, titleOf, type People } from './names.ts'
import { createPopup, placeFor, type Holder } from './popup.ts'
import { ask } from './request.ts'
import { topicCard, type Needs, type Room } from './rooms.ts'
import { arrivals, layOut, mergeNewest, mergeOlder, type Item } from './stream.ts'
import { weekStart } from './time.ts'

const PAGE = 60
/** The most one read can give. */
const MOST = 400
const NEAR = 24
/** Room left above a message that was gone to. */
const EDGE = 12
/** Between a message and the small card of its number. */
const GAP = 6

const BACK = 'M10 3 5 8l5 5'
const DOWN = 'M8 3.5v9M4 8.5l4 4 4-4'

export type Chat = {
  readonly id: string
  readonly element: HTMLElement
  /** Settles once there is something to look at. */
  readonly ready: Promise<void>
  update(room: Room, people: People, needs: Needs): void
  /** "Today" and "Yesterday" move on at midnight. */
  relabel(): void
  /** The panel speaks another language now. */
  respeak(): void
  /** Lines from a paired computer have come in. */
  refill(): void
  /** Puts away the small card, else folds the bubble the reader is in or the one opened last; false when there is nothing to. */
  fold(): boolean
  /** Moves the focus along the bubbles; from outside, to the newest one. */
  step(by: 1 | -1): void
  /** Back from the group its small card led to: the focus is where it was. */
  resume(): void
  dispose(): void
}

/** Where the reader is: at the end, or at some message a little below the top edge. */
type Place = { readonly end: boolean; readonly message: HTMLElement | null; readonly top: number }

type Hooks = {
  readonly briefs: Briefs
  readonly back: (animate: boolean) => void
  /** The group about a card, unless it is this one. */
  readonly groupFor: (card: CardRef, here: Room) => Room | null
  readonly enter: (group: Room, animate: boolean) => void
  /** Of the cards that were looked at; another one once these are to be forgotten. */
  readonly memory: () => Memory
}

/** `me` is the bot whose messenger this is: on the right, and not in the title. */
export function createChat(first: Room, me: BotKey, firstPeople: People, firstNeeds: Needs, { briefs, back: onBack, groupFor, enter, memory }: Hooks): Chat {
  const { id } = first
  let room = first
  let people = firstPeople
  let needs = firstNeeds
  let page: MessagePage = { messages: [], hasOlder: false }
  let drawn = false
  let gone = false
  let ticket = 0
  let asking: Asking = null
  const bubbles = new Map<string, Bubble>()
  const stamps = new Map<string, HTMLElement>()
  /** Open bubbles, the last one opened at the end. */
  const open = new Set<Bubble>()

  const back = h('button', { class: 'back', type: 'button' }, icon('', BACK))
  back.addEventListener('click', (event) => onBack(event.detail > 0))
  const title = h('h2', { class: 'who' })
  const crew = h('p', { class: 'crew' })
  /** How much was said here lately. */
  const recent = h('p', { class: 'recent' })
  const topicNumber = headNumber(() => topicCard(room))
  /** Those of the cards that wait for the owner, unless the title is the number already. */
  const waiting = h('div', { class: 'waiting' })
  const stream = h('ol', { class: 'messages' })
  const top = h('div', { class: 'edge' })
  const scroller = h('div', { class: 'stream' }, top, stream)
  const freshWords = h('span')
  const fresh = h('button', { class: 'fresh', type: 'button' }, freshWords, icon('', DOWN))
  const status = h('div', { class: 'float', role: 'status' })
  const bar = h('header', { class: 'bar' }, back, topicCard(first) ? h('div', { class: 'about topic' }, h('div', { class: 'subject' }, topicNumber, title), crew, recent) : h('div', { class: 'about' }, h('div', { class: 'subject' }, title, waiting), recent))
  const element = h('section', { class: 'chat' }, bar, scroller, status)

  // --- Where the reader is ------------------------------------------------------------------

  let place: Place = { end: true, message: null, top: 0 }

  function look(): void {
    const view = scroller.getBoundingClientRect()
    const nodes = stream.children
    let low = 0
    let high = nodes.length
    while (low < high) {
      const middle = (low + high) >> 1
      if ((nodes[middle] as HTMLElement).getBoundingClientRect().bottom > view.top) high = middle
      else low = middle + 1
    }
    const message = (nodes[low] ?? null) as HTMLElement | null
    place = {
      end: scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < NEAR,
      message,
      top: message ? message.getBoundingClientRect().top - view.top : 0
    }
    if (place.end) fresh.remove()
  }

  function stay(): void {
    if (place.end) scroller.scrollTop = scroller.scrollHeight
    else if (place.message?.isConnected) {
      scroller.scrollTop += place.message.getBoundingClientRect().top - scroller.getBoundingClientRect().top - place.top
    }
  }

  scroller.addEventListener('scroll', look, { passive: true })
  const sizes = new ResizeObserver(stay)
  sizes.observe(scroller)

  fresh.addEventListener('click', (event) => {
    travel(scroller, scroller.scrollHeight, event.detail > 0)
    if (event.detail === 0) [...bubbles.values()].at(-1)?.toggle.focus({ preventScroll: true })
  })

  // --- Drawing ------------------------------------------------------------------------------

  function bubbleFor(message: Message): Bubble {
    const known = bubbles.get(message.id)
    if (known) return known
    const holder: Holder = {
      card: () => page.messages.find((one) => one.id === message.id)?.card ?? null,
      show: (card) => showCard(bubble, card),
      focus: () => bubble.number.focus({ preventScroll: true })
    }
    const bubble = createBubble(message.id, {
      pressNumber: () => popup.press(holder),
      resize: (one, change, animate) => {
        const above = one.element.getBoundingClientRect().top < scroller.getBoundingClientRect().top
        glide({ scroller, anchor: one.element, box: one.box, inner: one.inner, animate, change, done: look })
        open.delete(one)
        if (one.isOpen()) open.add(one)
        // Folded from somewhere down its text: the view has jumped back to the bubble.
        else if (above) pointOut(one.element)
      },
      read: (key) => ask('message.read', { conversation: id, message: key }, { timeoutMs: 60_000 }),
      askAgain: () => void fetchBriefs(true),
      openChat: (key, chat) => ask('chat.open', { conversation: id, message: key, chat }),
      goTo
    })
    bubbles.set(message.id, bubble)
    return bubble
  }

  // --- The small card of a number -----------------------------------------------------------

  const popup = createPopup()

  const cardFor = (card: CardRef, number: HTMLElement): SmallCard => {
    const group = groupFor(card, room)
    return createCard(card, askedBy(card.id, needs, people), {
      memory: memory(),
      read: () => ask('card.read', { card: card.id }, { timeoutMs: 60_000 }),
      open: () => ask('card.open', { card: card.id }),
      group: group && {
        size: group.members.length,
        enter(animate) {
          popup.close(false)
          left = number
          enter(group, animate)
        }
      },
      short: (line) => shortLine(line, people)
    })
  }

  /** The number whose card led away from here. */
  let left: HTMLElement | null = null
  /** The card that is shown, and the number it belongs to. */
  let shown: { readonly id: string; readonly small: SmallCard; readonly number: HTMLElement } | null = null

  /** Inside its message, so that it moves with it, over what comes after it. */
  function showCard(bubble: Bubble, card: CardRef): () => void {
    const { element: message, column, number } = bubble
    const small = cardFor(card, number)
    const place = placeFor(scroller.getBoundingClientRect(), column.getBoundingClientRect(), number.getBoundingClientRect(), GAP)
    column.append(small.element)
    stand(small.element, place, number, column)
    grow(small.element)
    message.classList.add('carded')
    const hide = hold(card, small, number)
    return () => {
      hide()
      message.classList.remove('carded')
    }
  }

  /** The card of a number in the head comes down over the messages. */
  function showHeadCard(number: HTMLElement, card: CardRef): () => void {
    const small = cardFor(card, number)
    const { element } = small
    bar.append(element)
    const { left: edge, width } = bar.getBoundingClientRect()
    const from = number.getBoundingClientRect().left - edge - EDGE
    element.style.left = `${Math.max(EDGE, Math.min(from, width - element.offsetWidth - EDGE))}px`
    stand(element, { side: 'below', room: scroller.clientHeight - 2 * GAP }, number, bar)
    grow(element)
    return hold(card, small, number)
  }

  function hold({ id }: CardRef, small: SmallCard, number: HTMLElement): () => void {
    number.setAttribute('aria-expanded', 'true')
    shown = { id, small, number }
    return () => {
      const inside = small.element.contains(document.activeElement)
      small.element.remove()
      if (inside) number.focus({ preventScroll: true })
      number.setAttribute('aria-expanded', 'false')
      shown = null
      if (!gone) drawWaiting()
    }
  }

  function headNumber(card: () => CardRef | null): HTMLButtonElement {
    const number = h('button', { class: 'number', type: 'button', 'aria-expanded': 'false', 'aria-haspopup': 'dialog' })
    const holder: Holder = { card, show: (one) => showHeadCard(number, one), focus: () => number.focus({ preventScroll: true }) }
    number.addEventListener('click', () => popup.press(holder))
    return number
  }

  /** Every card met here, also on pages that were only looked through. */
  const cards = new Map<string, CardRef>()
  const waitingNumbers = new Map<string, HTMLButtonElement>()

  function meet(messages: readonly Message[]): void {
    for (const { card } of messages) if (card) cards.set(card.id, card)
  }

  function drawWaiting(): void {
    const topic = topicCard(room)
    if (topic) return drawNumber(topicNumber, topic, room.asking.includes(topic.id))
    for (const [key, number] of waitingNumbers) {
      // Not from under its open card.
      if (room.asking.includes(key) || shown?.number === number) continue
      waitingNumbers.delete(key)
      number.inert = true
      vanish(number, () => shift([title, ...waiting.children], () => number.remove()))
    }
    // Those that are there keep their places.
    for (const key of room.asking) {
      if (!cards.has(key) || waitingNumbers.has(key)) continue
      const number = headNumber(() => cards.get(key) ?? null)
      waitingNumbers.set(key, number)
      shift([title, ...waiting.children], () => waiting.append(number))
      if (drawn) appear(number)
    }
    for (const [key, number] of waitingNumbers) {
      const card = cards.get(key)
      if (card) drawNumber(number, card, room.asking.includes(key), isTeammatesHost(card.host, room, me, people))
    }
  }

  let seeking = false
  /** A card that waits may have been talked about long ago: its number is looked up without turning the pages here. */
  async function seek(): Promise<void> {
    if (seeking) return
    seeking = true
    let { messages, hasOlder } = page
    try {
      while (!gone && hasOlder && messages[0] && room.asking.some((key) => !cards.has(key))) {
        ;({ messages, hasOlder } = await ask('conversation.read', { id, before: messages[0].id, limit: MOST }))
        meet(messages)
      }
      if (!gone) drawWaiting()
    } catch {
      // The next change of the list looks again.
    }
    seeking = false
  }

  function pressElsewhere({ target }: PointerEvent): void {
    const number = shown?.number
    if (!number || !(target instanceof Element) || target.closest('.card') || number.contains(target)) return
    popup.close(false)
    // Only now does what was pressed take the focus, if it can.
    setTimeout(() => {
      if (document.activeElement === document.body) number.focus({ preventScroll: true })
    })
  }
  document.addEventListener('pointerdown', pressElsewhere, { capture: true })

  function stampFor({ message, stamp }: Item): HTMLElement[] {
    if (stamp === null) {
      stamps.delete(message.id)
      return []
    }
    const line = stamps.get(message.id) ?? h('li', { class: 'stamp' })
    stamps.set(message.id, line)
    setText(line, stamp)
    return [line]
  }

  function draw(): void {
    const items = layOut(page, room, me, people, Date.now())
    const alive = new Set(items.map((item) => item.message.id))
    for (const [key, bubble] of bubbles) {
      if (alive.has(key)) continue
      bubbles.delete(key)
      stamps.delete(key)
      open.delete(bubble)
    }
    const nodes = items.flatMap((item) => {
      const bubble = bubbleFor(item.message)
      bubble.update(item, people, room.host, asking)
      return [...stampFor(item), bubble.element]
    })
    reconcile<ChildNode>(stream, nodes)
    meet(page.messages)
    drawWaiting()
    popup.check()
  }

  function show(next: MessagePage): void {
    const before = page.messages
    page = { ...next, messages: next.messages.map((message) => briefs.fill(message)) }
    if (!drawn) {
      top.replaceChildren()
      draw()
      drawn = true
      scroller.scrollTop = scroller.scrollHeight
      look()
      watch()
      return
    }
    look()
    const { end } = place
    const height = stream.offsetHeight
    draw()
    stay()
    const added = arrivals(before, page.messages)
    if (added.length > 0) {
      for (const message of added) appear(bubbleFor(message).element)
      if (end) pushUp(stream, Math.min(scroller.clientHeight, stream.offsetHeight - height))
      else status.replaceChildren(fresh)
    }
    look()
  }

  function head(): void {
    const { names, total } = titleOf(room, me, people)
    const teammates = teammatesOf(room.members, me)
    const card = topicCard(room)
    element.setAttribute('aria-label', card ? say('group', { title: names }) : chatOf(names))
    if (card) {
      title.replaceChildren(h('span', { class: 'names', title: names }, names))
      const everyone = [...teammates, me].map((key) => botOf(people, key).name).join(say('comma'))
      setText(crew, everyone)
      crew.title = everyone
      return
    }
    const parts = teammates.flatMap((key, index) => {
      const bot = botOf(people, key)
      return [index > 0 ? say('comma') : '', h('span', {}, bot.name), hostMark(bot)]
    })
    title.replaceChildren(h('span', { class: 'names', title: names }, ...parts), h('span', { class: 'total' }, total))
  }

  let sayTrouble: () => void = () => undefined

  // --- Reading ------------------------------------------------------------------------------

  /** What could not be read, and how to try that again. */
  function trouble(what: 'notRead' | 'olderNotRead', retry: () => void): void {
    const again = h('button', { class: 'again', type: 'button' })
    again.addEventListener('click', () => {
      top.replaceChildren()
      retry()
    })
    const words = h('span')
    sayTrouble = () => {
      setText(words, say(what))
      setText(again, say('tryAgain'))
    }
    sayTrouble()
    top.replaceChildren(h('p', { class: 'aside', role: 'status' }, words, again))
  }

  /** Null while the number is not known; its line is then empty. */
  let week: { readonly since: number; readonly count: number } | null = null
  const drawWeek = (): void => setText(recent, week ? say('lastWeek', { count: week.count }) : '')

  /** By itself, as the messages are there to read with or without it. */
  async function recount(): Promise<void> {
    const mine = ticket
    const since = weekStart(Date.now())
    const found = await ask('conversation.count', { id, since }).catch(() => null)
    if (gone || mine !== ticket) return
    week = found && { since, count: found.count }
    drawWeek()
  }

  async function refresh(): Promise<void> {
    ticket += 1
    const mine = ticket
    const limit = Math.max(PAGE, Math.min(MOST, page.messages.length))
    void recount()
    try {
      const next = await ask('conversation.read', { id, before: null, limit })
      if (gone || mine !== ticket) return
      show(mergeNewest(page, next))
      void fetchBriefs(false)
      await seek()
    } catch {
      if (!gone && mine === ticket && !drawn) trouble('notRead', () => void refresh())
    }
  }

  const edge = new IntersectionObserver(([one]) => one?.isIntersecting && page.hasOlder && void older(), {
    root: scroller,
    rootMargin: '900px 0px 0px'
  })
  /** Observing anew reports once more, so a page too short to push the edge away gets the next one. */
  function watch(): void {
    edge.disconnect()
    if (page.hasOlder && top.childElementCount === 0) edge.observe(top)
  }

  let turning: Promise<boolean> | null = null
  /** One page further back; false when that did not work. Asked for twice, it is still one page. */
  function older(limit = PAGE): Promise<boolean> {
    turning ??= turn(limit).finally(() => {
      turning = null
      if (!gone) watch()
    })
    return turning
  }

  async function turn(limit: number): Promise<boolean> {
    const before = page.messages[0]?.id
    if (before === undefined) return false
    try {
      const next = await ask('conversation.read', { id, before, limit })
      if (gone) return false
      show(mergeOlder(page, next, before))
      void fetchBriefs(false)
      return true
    } catch {
      if (!gone) trouble('olderNotRead', () => void older())
      return false
    }
  }

  /** Turns back as far as the message, then shows it and which one it is. */
  async function goTo(key: string, animate: boolean): Promise<boolean> {
    while (!bubbles.has(key)) if (!page.hasOlder || !(await older(MOST))) return false
    const bubble = bubbles.get(key)
    if (!bubble || gone) return false
    const { top, height } = bubble.element.getBoundingClientRect()
    const view = scroller.getBoundingClientRect()
    const above = Math.max(EDGE, Math.min((view.height - height) / 2, view.height / 3))
    travel(scroller, scroller.scrollTop + top - view.top - above, animate)
    pointOut(bubble.element)
    if (!animate) bubble.toggle.focus({ preventScroll: true })
    return true
  }

  /** Once by itself for each message; again only when the reader clicks one, who then hears how it went. */
  async function fetchBriefs(byReader: boolean): Promise<void> {
    // Nobody is looking: the next refresh, when the panel is back in view, comes here again.
    if (asking === 'busy' || (!byReader && document.visibilityState === 'hidden')) return
    const keys = briefs.missing(page.messages, byReader).slice(-100)
    if (keys.length === 0) return
    if (byReader) {
      asking = 'busy'
      show(page)
    }
    try {
      await briefs.fetch(id, keys)
      asking = byReader && briefs.missing(page.messages, true).length > 0 ? 'failed' : null
    } catch {
      asking = byReader ? 'failed' : asking
    }
    if (!gone) show(page)
  }

  // --- Outside ------------------------------------------------------------------------------

  const headOf = (one: Room, { bots }: People): string => JSON.stringify([topicCard(one), one.members, one.members.map((key) => bots[key])])

  function label(): void {
    back.setAttribute('aria-label', say('back'))
    setText(freshWords, say('newMessages'))
    drawWeek()
    head()
  }

  label()
  drawWaiting()
  return {
    id,
    element,
    ready: refresh(),
    update(next, nextPeople, nextNeeds) {
      const changed = headOf(next, nextPeople) !== headOf(room, people)
      room = next
      people = nextPeople
      needs = nextNeeds
      if (changed) head()
      // What waits for the owner is known already; the messages are read anew only for what else is new.
      if (drawn) show(page)
      shown?.small.update(askedBy(shown.id, needs, people))
      void refresh()
    },
    relabel() {
      if (drawn) show(page)
      if (week?.since !== weekStart(Date.now())) void refresh()
    },
    respeak() {
      label()
      sayTrouble()
      shown?.small.relabel(askedBy(shown.id, needs, people))
      if (drawn) show(page)
      else drawWaiting()
      // Each of them leaves the set and comes back into it.
      const unfolded = [...open]
      for (const bubble of unfolded) bubble.relabel()
    },
    refill: () => {
      if (drawn) show(page)
    },
    fold() {
      if (popup.close(true)) return true
      const bubble = [...open].find((one) => one.element.contains(document.activeElement)) ?? [...open].at(-1)
      bubble?.close(false)
      bubble?.toggle.focus({ preventScroll: true })
      return bubble !== undefined
    },
    step(by) {
      const toggles = [...stream.querySelectorAll<HTMLElement>('.toggle')]
      // A quote or a link counts as the bubble it is in.
      const at = toggles.findIndex((toggle) => toggle.closest('.message')?.contains(document.activeElement))
      toggles[at < 0 ? toggles.length - 1 : at + by]?.focus()
    },
    resume: () => left?.focus({ preventScroll: true }),
    dispose() {
      gone = true
      popup.close(false)
      document.removeEventListener('pointerdown', pressElsewhere, { capture: true })
      sizes.disconnect()
      edge.disconnect()
      element.remove()
    }
  }
}
