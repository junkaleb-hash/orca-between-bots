import type { Pending } from './names.ts'
type Child = Node | string | null | undefined | false

/** Creates an element. `class` and `aria-*` are attributes; text always becomes text nodes. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Readonly<Record<string, string | boolean | undefined>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) {
    if (value === true) element.setAttribute(name, '')
    else if (typeof value === 'string') element.setAttribute(name, value)
  }
  for (const child of children) if (child) element.append(child)
  return element
}

const SVG = 'http://www.w3.org/2000/svg'

/** A stroked 16-unit icon; colour and size come from CSS. */
export function icon(name: string, path: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('class', `icon ${name}`)
  svg.setAttribute('aria-hidden', 'true')
  const line = document.createElementNS(SVG, 'path')
  line.setAttribute('d', path)
  svg.append(line)
  return svg
}

type Parent<N> = {
  readonly firstChild: N | null
  insertBefore(node: N, before: N | null): unknown
  removeChild(node: N): unknown
}

/**
 * Makes `wanted` the exact children of `parent`. Nodes already in place are not touched, so
 * focus, selection and running animations in them survive.
 */
export function reconcile<N extends { readonly nextSibling: N | null }>(parent: Parent<N>, wanted: readonly N[]): void {
  const keep = new Set(wanted)
  let cursor = parent.firstChild
  while (cursor) {
    const next = cursor.nextSibling
    if (!keep.has(cursor)) parent.removeChild(cursor)
    cursor = next
  }
  cursor = parent.firstChild
  for (const node of wanted) {
    if (node === cursor) cursor = cursor.nextSibling
    else parent.insertBefore(node, cursor)
  }
}

/** Who owes an answer, in the same words in the list and under a bubble. */
export function drawPending(element: HTMLElement, pending: Pending | null): void {
  const words = pending ?? ''
  if (typeof words === 'string') setText(element, words)
  else if (element.textContent !== words.join('')) element.replaceChildren(words[0], h('span', {}, words[1]), words[2])
}

/** Leaves the text node alone when nothing changed, and with it any selection in it. */
export function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text
}
