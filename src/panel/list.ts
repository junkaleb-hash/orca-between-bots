import type { Bot, BotKey } from '../protocol.ts'
import { avatar, groupFace, hostMark } from './avatar.ts'
import { drawPending, h, reconcile, setText } from './dom.ts'
import { language, say } from './language.ts'
import { appear, slide } from './motion.ts'
import { botOf, teammatesOf, neededIn, pendingIn, previewOf, titleOf, type People } from './names.ts'
import { asks, isGroup, topicCard, type Needs, type Room, type Rooms, type Tab } from './rooms.ts'
import { listTime } from './time.ts'

type Row = {
  readonly element: HTMLLIElement
  readonly button: HTMLButtonElement
  /** The newest message drawn, to tell a conversation that moved from one that was pushed down. */
  last: string
  update(room: Room, people: People, needs: Needs): void
}

function createRow(me: BotKey, onPress: (animate: boolean) => void): Row {
  const face = h('span', { class: 'slot' })
  const names = h('span', { class: 'names' })
  const total = h('span', { class: 'total' })
  const last = h('span', { class: 'last' })
  const time = h('time')
  const pending = h('span', { class: 'pending' })
  // Both second lines are always there, one over the other, so that one can fade into the other.
  const need = h('span', { class: 'need' })
  const flag = h('span', { class: 'flag' })
  const button = h('button', { class: 'row', type: 'button' }, face, flag, h('span', { class: 'top' }, h('b', { class: 'title' }, names, total), time), last, pending, need)
  // A key press reports no pointer detail; what the keyboard does is instant.
  button.addEventListener('click', (event) => onPress(event.detail > 0))
  let drawn = ''
  return {
    element: h('li', {}, button),
    button,
    last: '',
    update(room, people, needs) {
      const { members } = room
      const who = JSON.stringify([language(), topicCard(room), members, members.map((key) => botOf(people, key))])
      if (who !== drawn) {
        const title = titleOf(room, me, people)
        const [teammate] = teammatesOf(members, me)
        if (teammate !== undefined) face.replaceChildren(isGroup(room) ? groupFace(members, me, people) : avatar(teammate, botOf(people, teammate)))
        names.textContent = title.names
        total.textContent = title.total
        button.title = title.names
        drawn = who
      }
      setText(last, previewOf(room, me, people))
      drawPending(pending, pendingIn(room, me, people))
      const asked = neededIn(room, needs, people)
      button.classList.toggle('needed', asked !== null)
      // What was asked last stays there while it fades.
      if (asked !== null) setText(need, asked)
      setText(time, listTime(room.last.at, Date.now()))
      this.last = room.last.id
    }
  }
}

/** One bot's messenger. `me` is null for a bot that the settings keep out. */
export type Mine = { readonly me: BotKey | null; readonly people: People; readonly needs: Needs; readonly rooms: Rooms; readonly tab: Tab }

export type List = {
  update(mine: Mine): void
  /** Placeholders, for a first list that takes long. */
  expect(): void
  /** The conversation that is on screen beside or over the list. */
  mark(id: string | null): void
  focus(id: string): void
  step(by: 1 | -1): void
  /** Turns to the tab on that side; false when there are no tabs, or none there. */
  turn(by: 1 | -1): boolean
}

const TABS: readonly Tab[] = ['teammates', 'groups']

/** What is said under the teammates, or in their place. */
function noteOf(bot: Bot | null, tab: Tab, { teammates, groups }: Rooms): string[] {
  if (!bot) return [say('hidden')]
  const { name, host } = bot
  return [
    ...(tab === 'teammates' && teammates.length === 0 ? [say(groups.length === 0 ? 'neverTalked' : 'neverAlone', { name })] : []),
    ...(host === null ? [] : [say('onlyHere', { host })])
  ]
}

export function createList(pane: HTMLElement, onOpen: (id: string, animate: boolean) => void, onTurn: (tab: Tab) => void): List {
  const head = h('header', { class: 'bar me' })
  const tabs = TABS.map((tab) => {
    const name = h('span')
    const alarm = h('span', { class: 'sr' })
    const dot = h('span', { class: 'dot' }, alarm)
    const button = h('button', { class: 'tab', type: 'button', role: 'tab', id: `tab-${tab}`, 'aria-controls': 'rooms' }, name, dot)
    button.addEventListener('click', (event) => turnTo(tab, event.detail > 0))
    return { tab, name, alarm, dot, button }
  })
  const strip = h('div', { class: 'tabs', role: 'tablist', hidden: true }, ...tabs.map(({ button }) => button))
  const scroller = h('div', { class: 'teammates', id: 'rooms' })
  pane.append(head, strip, scroller)
  const rows = new Map<string, Row>()
  const element = h('ol', { class: 'rows' })
  const note = h('div', { class: 'note' })
  /** Whose list is drawn; undefined before the first. */
  let drawn: BotKey | null | undefined
  let shown: Tab = 'teammates'
  /** Where each tab was scrolled to. */
  const tops: Record<Tab, number> = { teammates: 0, groups: 0 }
  /** Turned by the pointer; what the keyboard does is instant. */
  let gently = false
  let drawnHead = ''
  let marked: string | null = null

  const topOf = (row: Row): number => row.element.getBoundingClientRect().top

  function mark(id: string | null): void {
    marked = id
    for (const [key, { button }] of rows) {
      if (key === id) button.setAttribute('aria-current', 'true')
      else button.removeAttribute('aria-current')
    }
  }

  function label(): void {
    strip.setAttribute('aria-label', say('tabs'))
    for (const { tab, name, alarm } of tabs) {
      setText(name, say(tab))
      setText(alarm, say('dot'))
    }
  }

  function turnTo(tab: Tab, animate: boolean): void {
    if (tab === shown) return
    gently = animate
    onTurn(tab)
    gently = false
  }

  return {
    mark,
    focus: (id) => rows.get(id)?.button.focus({ preventScroll: true }),
    step(by) {
      const buttons = [...element.querySelectorAll('button')]
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
      buttons[at < 0 ? 0 : at + by]?.focus()
    },
    turn(by) {
      const next = TABS[TABS.indexOf(shown) + by]
      if (strip.hidden || !next) return false
      const onTab = strip.contains(document.activeElement)
      const onRow = element.contains(document.activeElement)
      turnTo(next, false)
      if (onTab) document.getElementById(`tab-${next}`)?.focus()
      else if (onRow) element.querySelector('button')?.focus()
      return true
    },
    expect() {
      const line = (): HTMLElement => h('li', { class: 'ghost' }, h('i'), h('span', {}, h('i'), h('i')))
      head.replaceChildren(h('i'), h('i'))
      scroller.replaceChildren(h('ol', { role: 'status', 'aria-label': say('loading') }, ...Array.from({ length: 8 }, line)))
    },
    update({ me, people, needs, rooms: all, tab }) {
      const conversations = all[tab]
      const bot = me === null ? null : botOf(people, me)
      const nextHead = JSON.stringify([language(), me, bot])
      if (nextHead !== drawnHead) {
        label()
        head.replaceChildren(...(me === null || !bot ? [] : [avatar(me, bot), h('h1', { class: 'who' }, h('span', { class: 'names' }, bot.name), hostMark(bot) || '')]))
        pane.setAttribute('aria-label', bot ? say('teammatesOf', { name: bot.name }) : say('teammates'))
        drawnHead = nextHead
      }

      // Another bot's list is another list: nothing of the last one stays or moves.
      const another = me !== drawn
      const other = another || tab !== shown
      if (other) {
        if (another) tops.teammates = tops.groups = 0
        else tops[shown] = scroller.scrollTop
        rows.clear()
        element.replaceChildren()
        scroller.replaceChildren(element, note)
        const parts = drawn === undefined ? [] : another ? [head, strip, scroller] : gently ? [scroller] : []
        drawn = me
        shown = tab
        for (const part of parts) appear(part)
      }
      strip.hidden = all.groups.length === 0
      if (strip.hidden) scroller.removeAttribute('role')
      else scroller.setAttribute('role', 'tabpanel')
      for (const { tab: one, dot, button } of tabs) {
        dot.classList.toggle('on', all[one].some(asks))
        button.setAttribute('aria-selected', String(one === tab))
        button.setAttribute('tabindex', one === tab ? '0' : '-1')
      }
      scroller.setAttribute('aria-labelledby', `tab-${tab}`)
      note.classList.toggle('alone', conversations.length === 0)
      const lines = noteOf(bot, tab, all)
      if (lines.join('') !== note.textContent) note.replaceChildren(...lines.map((line) => h('p', {}, line)))
      if (me === null) return

      const view = scroller.getBoundingClientRect()
      const inView = (top: number): boolean => top > view.top - 60 && top < view.bottom
      const before = new Map([...rows].map(([id, row]) => [id, topOf(row)]))
      const risen = new Set(conversations.filter(({ id, last }) => rows.get(id)?.last !== last.id).map(({ id }) => id))
      const anchor =
        scroller.scrollTop > 0 ? conversations.find(({ id }) => !risen.has(id) && inView(before.get(id) ?? -Infinity)) : undefined
      const focused = document.activeElement

      const alive = new Set(conversations.map(({ id }) => id))
      for (const id of rows.keys()) if (!alive.has(id)) rows.delete(id)
      const wanted = conversations.map((conversation) => {
        const { id } = conversation
        let row = rows.get(id)
        if (!row) {
          row = createRow(me, (animate) => onOpen(id, animate))
          rows.set(id, row)
        }
        row.update(conversation, people, needs)
        return row.element
      })
      reconcile<ChildNode>(element, wanted)
      mark(marked)
      // Moving a node in the document drops its focus.
      if (focused !== document.activeElement && focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true })

      const kept = anchor && rows.get(anchor.id)
      if (kept) scroller.scrollTop += topOf(kept) - (before.get(anchor.id) ?? topOf(kept))
      if (other) {
        scroller.scrollTop = tops[tab]
        return
      }
      for (const [id, row] of rows) {
        const from = before.get(id)
        row.element.classList.toggle('risen', risen.has(id))
        if (from === undefined) appear(row.element)
        else if (inView(from) || inView(topOf(row))) slide(row.element, from, view.height)
      }
    }
  }
}
