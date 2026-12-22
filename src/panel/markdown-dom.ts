import { h } from './dom.ts'
import { say } from './language.ts'
import { parseInline, parseMarkdown, siteOf, type Block, type Inline } from './markdown.ts'

/** What a letter's ids stand for; null when nothing here knows them. */
type Lookup = {
  readonly chat: (id: string) => (() => Promise<void>) | null
  readonly bot: (id: string) => string | null
}

/**
 * Shows only the part of `text` from `start` to `end`. The rest stays in the page at no size, so
 * selecting and copying gives the original; what CSS adds around it is never copied.
 */
function shortened(text: string, start = 0, end = start): Node[] {
  const hidden = (part: string): Node[] => (part === '' ? [] : [h('span', { class: 'cut' }, part)])
  return [...hidden(text.slice(0, start)), document.createTextNode(text.slice(start, end)), ...hidden(text.slice(end))]
}

function chatRef(id: string, text: string, open: (() => Promise<void>) | null): HTMLElement {
  const lead = say('chat')
  if (!open) return h('span', { class: 'ref', 'data-lead': lead, title: text }, ...shortened(text))
  const label = say('openChat', { id: id.slice(0, 8) })
  const link = h('a', { class: 'ref', href: '#', role: 'button', 'data-lead': lead, 'aria-label': label, title: text }, ...shortened(text))
  let busy = false
  link.addEventListener('click', (event) => {
    event.preventDefault()
    if (busy) return
    busy = true
    link.dataset['lead'] = say('chatOpening')
    void open()
      .then(
        () => (link.dataset['lead'] = lead),
        () => (link.dataset['lead'] = say('chatNotOpened'))
      )
      .finally(() => (busy = false))
  })
  return link
}

function inline(parts: readonly Inline[], lookup: Lookup): Node[] {
  return parts.map((part) => {
    switch (part.type) {
      case 'text':
        return document.createTextNode(part.text)
      case 'code':
        return h('code', {}, part.text)
      case 'chat':
        return chatRef(part.id, part.text, lookup.chat(part.id))
      case 'bot':
        return h('span', { class: 'alias', 'data-lead': lookup.bot(part.id) ?? 'Bot', title: part.text }, ...shortened(part.text))
      case 'item':
      case 'name':
      case 'path':
        return h(
          'span',
          { class: part.type === 'path' ? 'ref path' : 'alias', 'data-lead': part.lead, title: part.text },
          ...shortened(part.text, part.start, part.end)
        )
      case 'link': {
        const [only] = part.children
        const text = part.children.length === 1 && only?.type === 'text' ? only.text : ''
        const site = siteOf(part.href, text)
        const link = h(
          'a',
          { class: site ? 'site' : undefined, href: part.href, title: part.href },
          ...(site ? shortened(text, text.indexOf(site), text.indexOf(site) + site.length) : inline(part.children, lookup))
        )
        link.addEventListener('click', (event) => {
          event.preventDefault()
          void orca.shell?.openExternal(part.href).catch(() => undefined)
        })
        return link
      }
      default:
        return h(part.type, {}, ...inline(part.children, lookup))
    }
  })
}

function drawer(lookup: Lookup): (one: Block) => Node {
  const rich = (text: string): Node[] => inline(parseInline(text), lookup)
  const block = (one: Block): Node => {
    switch (one.type) {
      case 'paragraph':
        return h('p', {}, ...rich(one.text))
      case 'heading':
        return h(one.level <= 2 ? 'h3' : 'h4', {}, ...rich(one.text))
      case 'code':
        return h('pre', { tabindex: '0' }, h('code', {}, one.text))
      case 'quote':
        return h('blockquote', {}, ...one.blocks.map(block))
      case 'rule':
        return h('hr')
      case 'list': {
        const items = one.items.map((item) => {
          const box =
            item.done === null
              ? null
              : h('span', { class: 'task', role: 'img', 'aria-label': say(item.done ? 'done' : 'notDone'), 'data-done': item.done })
          return h('li', { class: box ? 'has-task' : undefined }, box, ...item.blocks.map(block))
        })
        return one.start === null ? h('ul', {}, ...items) : h('ol', { start: String(one.start) }, ...items)
      }
      case 'table':
        return h(
          'div',
          { class: 'table', tabindex: '0' },
          h(
            'table',
            {},
            h('thead', {}, h('tr', {}, ...one.head.map((cell) => h('th', {}, ...rich(cell))))),
            h('tbody', {}, ...one.rows.map((row) => h('tr', {}, ...row.map((cell) => h('td', {}, ...rich(cell))))))
          )
        )
    }
  }
  return block
}

export function renderMarkdown(source: string, lookup: Lookup): Node[] {
  return parseMarkdown(source).map(drawer(lookup))
}

/** Copies the letter's own text; rich copies would carry the invisible sizes along. */
export function copyOriginal(event: ClipboardEvent): void {
  const text = getSelection()?.toString() ?? ''
  if (text === '' || !event.clipboardData) return
  event.clipboardData.setData('text/plain', text)
  event.preventDefault()
}
