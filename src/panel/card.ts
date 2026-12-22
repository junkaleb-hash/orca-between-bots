import type { Card, CardRef, Line, Relayed } from '../protocol.ts'
import { hostMark } from './avatar.ts'
import { h, reconcile, setText } from './dom.ts'
import { say } from './language.ts'
import { appear, swell } from './motion.ts'
import { questionsOn, wayOn, type Reading } from './names.ts'
import type { Place } from './popup.ts'
import { openButton } from './press.ts'
import { awayOf, codeOf } from './request.ts'

/** Read out whole: two computers may both have a card of that number. */
const nameOf = ({ number, host }: CardRef, asks: boolean): string => say('itemNumber', { number }) + placeOf(host) + (asks ? say('andNeedsYou') : '')
const placeOf = (host: string | null): string => (host === null ? '' : say('andOnHost', { host }))

/** Makes `button` the number of a card, in red while the card waits for the owner. Its computer is always read out, and written unless `isPlain`. */
export function drawNumber(button: HTMLButtonElement, card: CardRef, asks: boolean, isPlain = false): void {
  button.replaceChildren(h('span', { class: 'digits' }, `#${card.number}`), (!isPlain && hostMark(card)) || '')
  button.setAttribute('aria-label', nameOf(card, asks))
  button.classList.toggle('needed', asks)
}

/** How cards stood when they were last read, by `CardRef.id`, and what the list said then that they ask. */
export type Memory = Map<string, { readonly standing: Card; readonly asks: string | null }>

const UNREAD: Card = { note: null, questions: [], canOpen: false }

type Hooks = {
  readonly memory: Memory
  readonly read: () => Promise<Card>
  readonly open: () => Promise<unknown>
  /** The group that talks about it; null when there is none, or it is the one on screen. */
  readonly group: { readonly size: number; readonly enter: (animate: boolean) => void } | null
  /** A line without what only machines read in it. */
  readonly short: (line: Line | Relayed) => string
}

export type SmallCard = {
  readonly element: HTMLElement
  /** What the list says it asks by now; null when it no longer waits for the owner. */
  update(asks: string | null): void
  /** Says all of it again, in another language. */
  relabel(asks: string | null): void
}

/**
 * The small card: its title and what it asks at once, and how it stands as soon as that is known.
 * One that was read before stands as it did then, until it has been read again.
 */
export function createCard(card: CardRef, asks: string | null, { memory, read, open, group, short }: Hooks): SmallCard {
  const { host } = card
  const heading = h('p', { class: 'heading' })
  const questions = h('div', { class: 'questions' })
  const note = h('p', { class: 'note-line' })
  const why = h('p', { class: 'why' })
  // What it asks stands above the rest: that is known first, and must not move when the rest comes.
  const more = h('div', { class: 'more', 'aria-live': 'polite' }, questions, note, why)
  const go = openButton('pill', '', open, { away: (error) => awayOf(error, host) })
  const enter = group && h('button', { class: 'pill', type: 'button' })
  enter?.addEventListener('click', (event) => group?.enter(event.detail > 0))
  const pills = h('div', { class: 'pills' })
  const element = h('div', { class: 'card', role: 'dialog', tabindex: '-1' }, heading, more, pills)

  const last = memory.get(card.id)
  /** As it was read; what the list says that it asks fills in for what is not known yet, or was answered since. */
  let standing = last ? (last.asks === asks ? last.standing : { ...last.standing, questions: [] }) : UNREAD
  let reading: Reading = last ? 'read' : 'first'
  /** Whether that is only from memory. */
  let isOld = last !== undefined
  let ticket = 0

  function write(line: HTMLElement, words: string): void {
    const isNew = line.textContent === '' && words !== ''
    setText(line, words)
    line.title = words
    if (isNew && element.isConnected) appear(line)
  }

  function draw(): void {
    const asked = questionsOn(asks, standing.questions.map(short))
    const title = short(card.title)
    setText(heading, title)
    heading.title = title
    element.setAttribute('aria-label', nameOf(card, asks !== null))
    element.classList.toggle('needed', asks !== null)
    const lines = asked.map((_, index) => questions.children[index] ?? h('p'))
    reconcile<ChildNode>(questions, lines)
    for (const [index, line] of lines.entries()) write(line as HTMLElement, asked[index] ?? '')
    write(note, standing.note === null ? '' : short(standing.note))
    const way = wayOn(reading, { ...standing, questions: asked }, host)
    write(why, way.why)
    if (way.go !== null) go.rename(way.go, placeOf(host))
    if (enter && group) setText(enter, say('toGroup', { count: group.size }))
    const buttons = [...(way.go === null ? [] : [go.element]), ...(enter ? [enter] : [])]
    for (const button of buttons) if (element.isConnected && !button.isConnected) appear(button)
    const held = pills.contains(document.activeElement)
    reconcile<ChildNode>(pills, buttons)
    // The button that had the focus is gone: the card keeps it, so that the keyboard goes on from here.
    if (held && !pills.contains(document.activeElement)) element.focus({ preventScroll: true })
  }

  async function load(): Promise<void> {
    ticket += 1
    const mine = ticket
    try {
      const next = await read()
      if (mine !== ticket) return
      standing = next
      reading = 'read'
      memory.set(card.id, { standing, asks })
    } catch (error) {
      if (mine !== ticket) return
      // A card that is gone has nothing more to say than its title.
      reading = codeOf(error) === 'not_found' ? 'gone' : 'away'
      memory.delete(card.id)
      if (isOld) standing = UNREAD
    }
    isOld = false
    if (element.isConnected) swell(element, draw)
  }

  draw()
  void load()
  return {
    element,
    update(next) {
      if (next === asks) return
      asks = next
      standing = { ...standing, questions: [] }
      swell(element, draw)
      void load()
    },
    relabel(next) {
      asks = next
      draw()
    }
  }
}

/** Stands the card where there is room for it, growing out of the number it belongs to. */
export function stand(element: HTMLElement, { side, room }: Place, number: HTMLElement, column: HTMLElement): void {
  element.dataset['place'] = side
  element.style.setProperty('--room', `${Math.floor(room)}px`)
  const from = number.getBoundingClientRect()
  if (side === 'over') element.style.setProperty('--under', `${from.bottom - column.getBoundingClientRect().top}px`)
  const { left, width } = element.getBoundingClientRect()
  const x = Math.max(12, Math.min(width - 12, from.left + from.width / 2 - left))
  element.style.transformOrigin = `${x}px ${side === 'above' ? '100%' : '0'}`
}
