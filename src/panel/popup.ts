import type { CardRef } from '../protocol.ts'

/** A number that can have the one small card under it. */
export type Holder = {
  /** What it is the number of at this moment: a message may get its card, or another one, long after it came. */
  readonly card: () => CardRef | null
  /** Puts the card there and returns what takes it away again. */
  readonly show: (card: CardRef) => () => void
  readonly focus: () => void
}

export type Popup = {
  /** Shows the card, instead of the one that is there; a second press puts it away. */
  press(holder: Holder): void
  /** False when there was none. The focus goes back to where the card came from, if asked to. */
  close(refocus: boolean): boolean
  /** To be called when messages have changed: a card that is no longer its number's goes away. */
  check(): void
}

/** At most one small card at a time, whoever asks for it. */
export function createPopup(): Popup {
  let current: { readonly holder: Holder; readonly id: string; readonly hide: () => void } | null = null

  const close: Popup['close'] = (refocus) => {
    if (!current) return false
    const { holder, hide } = current
    current = null
    hide()
    if (refocus) holder.focus()
    return true
  }

  return {
    press(holder) {
      if (current?.holder === holder) return void close(true)
      close(false)
      const card = holder.card()
      if (card) current = { holder, id: card.id, hide: holder.show(card) }
    },
    close,
    check() {
      if (current && current.holder.card()?.id !== current.id) close(false)
    }
  }
}

type Span = { readonly top: number; readonly bottom: number }
export type Place = { readonly side: 'below' | 'above' | 'over'; readonly room: number }

/** As tall as a card usually gets once everything on it has come in. */
const USUAL = 190

/**
 * Where a card has room: under the message, else above it, else over a message too tall for
 * either, right under the number. Decided before the card is complete, so that it never jumps.
 */
export function placeFor(view: Span, message: Span, number: Span, gap: number): Place {
  const below: Place = { side: 'below', room: view.bottom - message.bottom - 2 * gap }
  const above: Place = { side: 'above', room: message.top - view.top - 2 * gap }
  if (below.room >= USUAL) return below
  if (above.room >= USUAL) return above
  if (message.bottom - message.top >= USUAL) return { side: 'over', room: view.bottom - number.bottom - 2 * gap }
  return below.room >= above.room ? below : above
}
