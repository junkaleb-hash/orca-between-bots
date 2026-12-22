import type { MessageText } from '../protocol.ts'
import { avatar, ownerFace } from './avatar.ts'
import { drawNumber } from './card.ts'
import { drawPending, h, icon, reconcile, setText } from './dom.ts'
import { language, say } from './language.ts'
import { renderMarkdown } from './markdown-dom.ts'
import { botOf, chatOf, imagesOf, lineOf, ownerOf, shortLine, speakerOf, wordsOf, type People } from './names.ts'
import { openButton, SAID } from './press.ts'
import type { Item } from './stream.ts'
import { withoutNumber } from './tokens.ts'

/** A second click this soon selects a word, so the first one must not have folded the text away. */
const DOUBLE_CLICK = 240
/** The words are here at once unless they come from another computer. */
const PATIENCE = 120

const CHEVRON = 'm4.5 10 3.5-3.5L11.5 10'
const ARROW = 'M6 4h6v6M12 4 4.5 11.5'

/** What came of asking the paired computer for the one-line versions, when the reader asked. */
export type Asking = 'busy' | 'failed' | null

type Hooks = {
  /** Runs `change` with the bubble's size and the scroll position carried along. */
  readonly resize: (bubble: Bubble, change: () => void, animate: boolean) => void
  readonly read: (message: string) => Promise<MessageText>
  readonly askAgain: () => void
  readonly openChat: (message: string, chat: string) => Promise<unknown>
  /** Shows the letter an answer is about; false when it cannot be reached. */
  readonly goTo: (message: string, animate: boolean) => Promise<boolean>
  /** Shows or puts away the small card of the number that was pressed. */
  readonly pressNumber: () => void
}

export type Bubble = {
  readonly element: HTMLLIElement
  readonly box: HTMLElement
  readonly inner: HTMLElement
  readonly toggle: HTMLButtonElement
  /** The bubble with its name and what stands under it; the small card goes in here. */
  readonly column: HTMLElement
  readonly number: HTMLButtonElement
  readonly isOpen: () => boolean
  update(item: Item, people: People, host: string | null, asking: Asking): void
  /** Says what it says by itself in another language. */
  relabel(): void
  close(animate: boolean): void
}

type Body = 'waiting' | 'failed' | MessageText

export function createBubble(id: string, hooks: Hooks): Bubble {
  const face = h('span', { class: 'slot' })
  const name = h('span', { class: 'speaker' })
  const speaker = h('span', { class: 'sr' })
  const address = h('span', { class: 'to' })
  const says = h('span', {})
  const line = h('span', { class: 'line' }, address, says)
  const toggle = h('button', { class: 'toggle', type: 'button' }, speaker, line)
  const cited = h('span', {})
  const leads = h('span', { class: 'sr' })
  const quote = h('button', { class: 'quote', type: 'button', hidden: true }, leads, cited)
  // For the pointer only: it follows the reader down a long letter. The keyboard has the toggle and Esc.
  const fold = h('button', { class: 'fold', type: 'button', tabindex: '-1', 'aria-hidden': 'true' }, icon('', CHEVRON))
  const rail = h('div', { class: 'rail' }, fold)
  const inner = h('div', { class: 'inner' }, quote, toggle)
  const box = h('div', { class: 'bubble' }, inner)
  const pending = h('span', { class: 'pending' })
  const number = h('button', { class: 'number', type: 'button', hidden: true, 'aria-expanded': 'false', 'aria-haspopup': 'dialog' })
  number.addEventListener('click', hooks.pressNumber)
  const column = h('div', { class: 'column' }, name, h('div', { class: 'beside' }, box, number), pending)
  const element = h('li', { class: 'message' }, face, column)

  let item: Item | null = null
  let people: People = { bots: {}, owner: null }
  let host: string | null = null
  let drawn = ''
  let owner = ''
  let opened = false
  let loading = false
  /** The whole text, once it has been fetched. */
  let body: Body = 'waiting'

  /** Without its line there is nothing to open yet: a click asks for the line again. */
  const isMissing = (): boolean => item?.message.brief === null && item.message.text === 'remote'
  const addressee = (): string => (item && item.to !== null ? `@${botOf(people, item.to).name}` : '')
  /** The number of the card is beside the bubble, or in the title of a topic. A reply is about the same one as its letter. */
  const spare = (line: string): string => withoutNumber(line, item?.message.card?.number ?? null)
  const cite = (): string => (item?.quote ? spare(shortLine(item.quote, people)) : '')

  function actions(chats: MessageText['chats']): HTMLElement {
    const buttons = chats.map((chat) => {
      const label = chatOf(botOf(people, chat.bot).name)
      const button = openButton('action', label, () => hooks.openChat(id, chat.id), { sign: icon('go', ARROW) }).element
      button.title = say('openThat', { chat: label })
      return button
    })
    return h('footer', {}, ...(buttons.length > 0 ? buttons : [h('span', { class: 'aside' }, say('chatElsewhere'))]))
  }

  /** Clicking the first lines of an answer folds it, as its one line did open it. */
  function foldOnClick(words: HTMLElement): void {
    let timer = 0
    let selecting = false
    const selected = (): boolean => getSelection()?.isCollapsed === false
    words.addEventListener('pointerdown', () => {
      selecting = selected()
    })
    words.addEventListener('click', (event) => {
      clearTimeout(timer)
      const { target } = event
      if (event.detail !== 1 || selecting || !(target instanceof Element)) return
      if (!words.firstElementChild?.contains(target) || target.closest('a, button, pre')) return
      timer = window.setTimeout(() => {
        if (opened && !selected()) close(true)
      }, DOUBLE_CLICK)
    })
  }

  function written(source: string, chats: MessageText['chats']): HTMLElement {
    const words = h(
      'div',
      { class: 'text' },
      ...renderMarkdown(source, {
        chat: (chat) => (chats.some((one) => one.id === chat) ? () => hooks.openChat(id, chat).then(() => undefined) : null),
        bot: (bot) => people.bots[bot]?.name ?? null
      })
    )
    if (item?.message.kind === 'reply' || item?.message.kind === 'post') {
      foldOnClick(words)
      // The line that said whom it is for has given way to this text.
      const first = words.firstElementChild
      const to = addressee()
      if (to !== '') (first instanceof HTMLParagraphElement ? first : words).prepend(h('span', { class: 'to' }, to))
    }
    return words
  }

  function content(): Node[] {
    if (body === 'waiting') return [h('p', { class: 'aside' }, host !== null && item?.message.text === 'remote' ? say('gettingTextFrom', { host }) : say('gettingText'))]
    if (body === 'failed') {
      const again = h('button', { class: 'again', type: 'button' }, say('tryAgain'))
      again.addEventListener('click', () => {
        body = 'waiting'
        toggle.focus({ preventScroll: true })
        render(true)
        void load(true)
      })
      const what = item?.message.text === 'remote' ? say('hostAway', { host: host ?? say('otherComputer') }) : say('textNotRead')
      return [h('p', { class: 'aside' }, what, again)]
    }
    if (body.body === null) return [h('p', { class: 'aside' }, say('thisTextGone')), ...(body.chats.length > 0 ? [actions(body.chats)] : [])]
    const source = typeof body.body === 'string' ? body.body : imagesOf(body.body.names, '\n')
    return [written(source, body.chats), actions(body.chats)]
  }

  function render(animate: boolean): void {
    hooks.resize(
      self,
      () => {
        element.classList.toggle('open', opened)
        toggle.setAttribute('aria-expanded', String(opened))
        const kind = item?.message.kind
        // The line of an answer is the start of its text, which now says it itself.
        const said = opened && typeof body === 'object' && body.body !== null && (kind === 'reply' || kind === 'post')
        element.classList.toggle('said', said)
        // Taking the buttons out of the page, even for a moment, would drop the focus on them.
        reconcile<ChildNode>(inner, [quote, toggle, ...(opened ? [h('div', { class: 'full' }, ...content()), rail] : [])])
      },
      animate
    )
  }

  async function load(animate: boolean): Promise<void> {
    if (typeof body === 'object' || loading) return render(animate)
    body = 'waiting'
    loading = true
    const slow = setTimeout(() => opened && render(animate), PATIENCE)
    body = await hooks.read(id).catch(() => 'failed' as const)
    clearTimeout(slow)
    loading = false
    if (opened) render(animate)
  }

  function close(animate: boolean): void {
    opened = false
    // What was gone or out of reach may be there the next time.
    if (typeof body !== 'object' || body.body === null) body = 'waiting'
    render(animate)
  }

  toggle.addEventListener('click', (event) => {
    if (isMissing() && !opened) return hooks.askAgain()
    if (opened) return close(event.detail > 0)
    opened = true
    void load(event.detail > 0)
  })
  fold.addEventListener('click', () => {
    close(true)
    toggle.focus({ preventScroll: true })
  })
  quote.addEventListener('click', async (event) => {
    const letter = item?.message.replyTo?.id
    if (letter === undefined || quote.ariaBusy === 'true') return
    quote.ariaBusy = 'true'
    const found = await hooks.goTo(letter, event.detail > 0)
    if (!found) {
      setText(cited, say('letterNotFound'))
      await new Promise((resolve) => setTimeout(resolve, SAID))
      setText(cited, cite())
    }
    quote.ariaBusy = null
  })

  const self: Bubble = {
    element,
    box,
    inner,
    toggle,
    column,
    number,
    isOpen: () => opened,
    update(next, nextPeople, nextHost, asking) {
      const { message } = next
      const bot = message.from === null ? null : botOf(nextPeople, message.from)
      item = next
      people = nextPeople
      host = nextHost
      const words = spare(wordsOf(message, host, people))
      const signature = JSON.stringify([language(), next, bot, people.owner, nextHost, message.text === 'remote' && asking, words, cite(), addressee()])
      if (signature === drawn) return
      const nextOwner = JSON.stringify([message.from, bot ?? ownerOf(people)])
      if (nextOwner !== owner) {
        face.replaceChildren(message.from === null || !bot ? ownerFace(ownerOf(people)) : avatar(message.from, bot))
        owner = nextOwner
      }
      const who = speakerOf(message.from, people)
      element.dataset['side'] = next.side
      element.classList.toggle('run', next.run)
      element.classList.toggle('missing', isMissing())
      setText(speaker, say('speaker', { who }))
      setText(leads, say('toLetter'))
      setText(name, next.named ? who : '')
      setText(cited, cite())
      quote.hidden = next.quote === null
      const answer = asking === 'busy' ? say('gettingFrom', { host: host ?? say('otherComputer') }) : say('lineAway', { line: words })
      setText(says, isMissing() && asking ? answer : words)
      setText(address, addressee())
      // What was left out of the line can still be read by resting on it.
      const whole = message.brief === null ? words : lineOf(message.brief, people)
      line.title = whole === words ? '' : whole
      drawPending(pending, next.pending)
      number.hidden = next.number === null
      number.classList.toggle('repeated', next.number?.again ?? false)
      if (next.number) drawNumber(number, next.number.card, next.number.asks)
      if (!isMissing()) toggle.setAttribute('aria-expanded', String(opened))
      drawn = signature
    },
    relabel: () => {
      if (opened) render(false)
    },
    close
  }
  return self
}
