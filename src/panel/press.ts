import { h, setText } from './dom.ts'
import { say as speak } from './language.ts'

/** How long a button says what came of a click. */
export const SAID = 2000

/** What stands on a button instead of its label, null for the label; `busy` while it takes no press. */
type Say = (words: string | null, busy: boolean) => void

/**
 * What a press does: says at once that it opens, then what came of it, and takes no other press until
 * the button is itself again. `away` has the words for a failure that is not the button's to mend.
 */
export function opening(open: () => Promise<unknown>, away: (error: unknown) => string | null, say: Say): () => Promise<void> {
  let busy = false
  return async () => {
    if (busy) return
    busy = true
    say(speak('opening'), true)
    const words = await open().then(() => speak('opened'), away)
    if (words === null) {
      busy = false
      say(speak('notOpened'), false)
      return
    }
    say(words, true)
    setTimeout(() => {
      busy = false
      say(null, false)
    }, SAID)
  }
}

export type OpenButton = {
  readonly element: HTMLButtonElement
  /** Another label, and what is read out after it, from when it has nothing else to say. */
  rename(label: string, where?: string): void
}

type Options = {
  readonly sign?: Element
  /** Read out after the label. */
  readonly where?: string
  readonly away?: (error: unknown) => string | null
}

/** A button that answers at once, and then says what came of it. */
export function openButton(kind: string, first: string, open: () => Promise<unknown>, { sign, where = '', away = () => null }: Options = {}): OpenButton {
  let label = first
  let own = true
  const words = h('span', { 'aria-live': 'polite' }, label)
  const place = h('span', { class: 'sr' }, where)
  const element = h('button', { class: kind, type: 'button' }, words, place, sign)
  const press = opening(open, away, (said, busy) => {
    own = said === null
    words.textContent = said ?? label
    place.hidden = !own
    // Not `disabled`, which would drop the focus.
    element.ariaDisabled = busy ? 'true' : null
  })
  element.addEventListener('click', () => void press())
  return {
    element,
    rename(next, nextWhere = '') {
      label = next
      setText(place, nextWhere)
      if (own && words.textContent !== next) words.textContent = next
    }
  }
}
