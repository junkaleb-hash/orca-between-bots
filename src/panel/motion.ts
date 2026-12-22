const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'
const EASE_IN_OUT = 'cubic-bezier(0.77, 0, 0.175, 1)'
const still = matchMedia('(prefers-reduced-motion: reduce)')

/** Scrolls to `top`. A long way is not worth watching: only the last screen of it moves. */
export function travel(scroller: HTMLElement, top: number, animate: boolean): void {
  const end = Math.max(0, Math.min(top, scroller.scrollHeight - scroller.clientHeight))
  const way = end - scroller.scrollTop
  if (Math.abs(way) > scroller.clientHeight) scroller.scrollTop = end - Math.sign(way) * scroller.clientHeight
  scroller.scrollTo({ top: end, behavior: animate && !still.matches ? 'smooth' : 'instant' })
}

const pointing = new WeakMap<HTMLElement, number>()

/** Shows for a moment which one is meant; how it comes and goes is up to CSS. */
export function pointOut(element: HTMLElement): void {
  clearTimeout(pointing.get(element))
  element.classList.add('meant')
  pointing.set(element, window.setTimeout(() => element.classList.remove('meant'), 1500))
}

/** Something new that takes its place without a fuss. */
export function appear(element: HTMLElement): Animation {
  return element.animate({ opacity: [0, 1] }, { duration: still.matches ? 0 : 200, easing: 'ease' })
}

/** The other way round; `gone` then takes it away. */
export function vanish(element: HTMLElement, gone: () => void): void {
  if (still.matches) return gone()
  element.animate({ opacity: [1, 0] }, { duration: 200, easing: 'ease', fill: 'forwards' }).onfinish = gone
}

/** Lets `change` move these without a jump. */
export function shift(elements: readonly Element[], change: () => void): void {
  const before = elements.map((element) => element.getBoundingClientRect())
  change()
  if (still.matches) return
  for (const [index, element] of elements.entries()) {
    const [from, to] = [before[index], element.getBoundingClientRect()]
    if (!from || (from.x === to.x && from.y === to.y)) continue
    element.animate({ transform: [`translate(${from.x - to.x}px, ${from.y - to.y}px)`, 'none'] }, { duration: 200, easing: EASE_OUT })
  }
}

/** The whole conversation moving up by the height of what was just added below it. */
export function pushUp(element: HTMLElement, by: number): void {
  if (still.matches || by <= 0) return
  element.animate({ transform: [`translateY(${by}px)`, 'none'] }, { duration: 220, easing: EASE_OUT })
}

/** Something small that comes out of what was pressed; its `transform-origin` is there. */
export function grow(element: HTMLElement): void {
  if (still.matches) return
  element.animate({ opacity: [0, 1], transform: ['scale(0.94)', 'none'] }, { duration: 140, easing: EASE_OUT })
}

const swelling = new WeakMap<HTMLElement, Animation>()

/** Lets `change` make an element taller or lower without a jump, also while it still moves from the last time. */
export function swell(element: HTMLElement, change: () => void): void {
  const from = element.offsetHeight
  swelling.get(element)?.cancel()
  change()
  const to = element.offsetHeight
  if (still.matches || from === to) return
  swelling.set(element, element.animate({ height: [`${from}px`, `${to}px`], overflow: ['clip', 'clip'] }, { duration: 180, easing: EASE_OUT }))
}

const sliding = new WeakMap<HTMLElement, Animation>()

/** Lets an element that is somewhere else now start from `from`, where it was on screen. */
export function slide(element: HTMLElement, from: number, reach: number): void {
  sliding.get(element)?.cancel()
  const by = Math.max(-reach, Math.min(reach, from - element.getBoundingClientRect().top))
  if (still.matches || Math.abs(by) < 1) return
  sliding.set(element, element.animate({ transform: [`translateY(${by}px)`, 'none'] }, { duration: 240, easing: EASE_IN_OUT }))
}

type Glide = {
  readonly scroller: HTMLElement
  /** Stays where it is on screen, or as near to it as leaves it in view. */
  readonly anchor: HTMLElement
  /** Changes size; `inner` holds its content, which is laid out once, at the final width. */
  readonly box: HTMLElement
  readonly inner: HTMLElement
  readonly animate: boolean
  readonly change: () => void
  readonly done: () => void
}

const running = new WeakMap<HTMLElement, Animation>()
let release: (() => void) | null = null

const MARGIN = 12

/**
 * Applies `change` and carries size and scroll position to the new layout together, scrolling
 * until the box is in view, or its top is when it is too tall. It starts
 * from what is on screen now, so calling it mid-motion turns smoothly instead of jumping.
 */
export function glide({ scroller, anchor, box, inner, animate, change, done }: Glide): void {
  release?.()
  const view = scroller.getBoundingClientRect()
  const top = anchor.getBoundingClientRect().top - view.top
  const from = box.getBoundingClientRect()
  running.get(box)?.cancel()
  inner.style.width = ''
  change()
  const to = box.getBoundingClientRect()

  const target = Math.max(MARGIN, Math.min(top, view.height - MARGIN - anchor.getBoundingClientRect().height))
  const hold = (progress: number): void => {
    const off = anchor.getBoundingClientRect().top - view.top - (top + (target - top) * progress)
    if (Math.abs(off) >= 0.5) scroller.scrollTop += off
  }

  // Closing something that began above the view flies past thousands of pixels; it just goes back.
  if (!animate || still.matches || from.height - to.height > 2 * view.height) {
    hold(1)
    done()
    return
  }
  // Opening, only what can be seen has to grow; the rest is below the edge.
  const height = Math.min(to.height, from.height + view.height)

  inner.style.width = `${inner.getBoundingClientRect().width}px`
  const motion = box.animate(
    {
      width: [`${from.width}px`, `${to.width}px`],
      height: [`${from.height}px`, `${height}px`],
      maxWidth: ['none', 'none'],
      overflow: ['clip', 'clip']
    },
    { duration: 200, easing: EASE_OUT }
  )
  running.set(box, motion)

  // The browser advances the size before this callback, so both land in the same frame.
  let frame = 0
  const follow = (): void => {
    hold(motion.effect?.getComputedTiming().progress ?? 1)
    if (motion.playState === 'running') frame = requestAnimationFrame(follow)
    else release?.()
  }
  const stop = (): void => {
    cancelAnimationFrame(frame)
    scroller.removeEventListener('wheel', stop)
    scroller.removeEventListener('touchmove', stop)
    if (release === stop) release = null
  }
  motion.onfinish = () => {
    inner.style.width = ''
    done()
  }
  release = stop
  // The reader's own scrolling always wins.
  scroller.addEventListener('wheel', stop, { passive: true })
  scroller.addEventListener('touchmove', stop, { passive: true })
  hold(0)
  frame = requestAnimationFrame(follow)
}
