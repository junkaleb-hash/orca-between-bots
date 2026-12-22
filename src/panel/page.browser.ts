// The real panel in a headless Chrome, in front of the made-up team of the preview: what it says,
// and whether it fits. Without a Chrome these tests are skipped; `CHROME` says where one is. They run
// after the others, as they keep the whole computer busy.
import assert from 'node:assert/strict'
import { describe, test, type TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { findChrome, openPage, type Page } from '../../scripts/chrome.ts'
import { serve } from '../../scripts/harness.mjs'
import { LANGUAGES, WORDS, type Language } from './words.ts'

const skip = findChrome() === null && 'there is no Chrome here'
const BOTS = ['qinghe', 'longest', 'fern', 'captain', 'dengta', 'dukou', 'fengling', 'hidden'] as const
const WIDTHS = [880, 448, 260] as const
const PROBLEMS = ['empty', 'not_found', 'format_changed', 'read_failed', 'timeout'] as const

/** What the tests ask of the page; it runs in there, so it must not use anything from out here. */
function inPage() {
  const all = (selector: string, root: ParentNode = document): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)]
  const { preview } = window as unknown as { preview: { rested(): Promise<void> } }
  const chat = (): HTMLElement | undefined => all('.chat:not(.behind)').at(-1)

  /** Everything that can be read or is read out. */
  function said(): string[] {
    const found = new Set([document.title])
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const { data, parentElement } = walker.currentNode as Text
      if (!parentElement?.closest('script, style')) found.add(data.trim())
    }
    for (const name of ['aria-label', 'title', 'data-lead', 'placeholder', 'alt']) for (const one of all(`[${name}]`, document.body)) found.add((one.getAttribute(name) ?? '').trim())
    found.delete('')
    return [...found]
  }

  const press = async (element: HTMLElement | undefined): Promise<void> => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    await preview.rested()
  }

  /** What does not fit, in words; none when all is well. */
  function misfits(): string[] {
    const found: string[] = []
    const wrong = (what: string, element: Element): void => void found.push(`${what} in ${innerWidth}: .${element.className} "${(element.textContent ?? '').slice(0, 40)}", ${element.clientWidth} of ${element.scrollWidth} px`)
    const isShown = (element: Element): boolean => element.getClientRects().length > 0 && element.closest('.sr, .behind, [hidden]') === null
    for (const pane of all('#list, .chat:not(.behind)')) {
      const edge = pane.getBoundingClientRect()
      for (const one of all('*', pane)) {
        if (!isShown(one) || one.closest('.table, pre, svg')) continue
        const { left, right } = one.getBoundingClientRect()
        // Text that ends in three dots goes on behind them.
        const isCut = one.parentElement !== null && getComputedStyle(one.parentElement).overflowX !== 'visible' && !one.parentElement.matches('.pane, .teammates, .stream, .chat')
        if (!isCut && (left < edge.left - 0.5 || right > edge.right + 0.5)) wrong('sticks out', one)
      }
      for (const scroller of all('.teammates, .stream, .card', pane)) if (scroller.scrollWidth > scroller.clientWidth) wrong('scrolls sideways', scroller)
      for (const whole of all('time, .stamp, .recent, .waiting .digits, .number .digits, .pill, .total', pane)) if (isShown(whole) && whole.scrollWidth > whole.clientWidth + 1 && getComputedStyle(whole).display !== 'inline') wrong('is cut off', whole)
    }
    for (const face of all('.row > .slot > *')) if (face.offsetWidth !== 40 || face.offsetHeight !== 40) wrong('is squeezed', face)
    for (const face of all('.message > .slot > .avatar')) if (face.offsetWidth !== 30 || face.offsetHeight !== 30) wrong('is squeezed', face)
    for (const names of all('.row .names')) if (names.scrollWidth > names.clientWidth && names.clientWidth < 60) wrong('leaves no room for the name', names)
    for (const bubble of all('.chat:not(.behind) .bubble')) {
      const height = bubble.offsetHeight
      // Two lines or more: then it is as wide as it may be.
      if (height > 50 && bubble.offsetWidth < 130 && bubble.querySelector('.line')?.scrollHeight !== 22) wrong('is a strip', bubble)
    }
    for (const message of all('.message', chat())) {
      const number = message.querySelector('.number:not([hidden]) .digits') ?? chat()?.querySelector('.topic .digits')
      if (!number) continue
      for (const line of all('.line > :last-child, .quote:not([hidden]) > :last-child', message)) if (new RegExp(`^\\W*${number.textContent}(?!\\d)`).test(line.textContent ?? '')) wrong('says its number again', line)
    }
    const [head, recent] = [chat()?.querySelector('.bar'), chat()?.querySelector('.recent')]
    if (head && recent) {
      const line = document.createRange()
      line.selectNodeContents(recent)
      const [own, bar] = [line.getBoundingClientRect(), head.getBoundingClientRect()]
      if (own.width === 0 || own.top < bar.top || own.bottom > bar.bottom) wrong('is not all there', recent)
      for (const other of all('.waiting .digits, .who, .crew, .back .icon', head)) {
        const { left, right, top, bottom, width } = other.getBoundingClientRect()
        if (width > 0 && left < own.right - 0.5 && right > own.left + 0.5 && top < own.bottom - 1 && bottom > own.top + 1) wrong('runs into the line of the week', other)
      }
    }
    return found
  }

  Object.assign(window, {
    look: {
      said,
      misfits,
      rooms: () => all('#rooms .row').length,
      tab: (at: number) => press(all('.tab')[at]),
      enter: (at: number) => press(all('#rooms .row')[at]),
      unfold: async () => {
        for (const toggle of all('.message:not(.open) .toggle', chat())) toggle.click()
        await preview.rested()
      },
      /** How many numbers there are that lead to cards that differ. */
      cards: () => new Set(all('.message .number:not([hidden])', chat()).map((one) => one.textContent)).size,
      card: async (at: number) => {
        const numbers = all('.message .number:not([hidden])', chat())
        const first = [...new Map(numbers.map((one): [string, HTMLElement] => [one.textContent ?? '', one]).reverse()).values()]
        await press(first[at])
        return [said(), misfits()]
      }
    }
  })
}

async function panel(context: TestContext, query: Record<string, string>, width: number = WIDTHS[0]): Promise<Page> {
  const [{ url, close }, page] = await Promise.all([serve(), openPage()])
  context.after(() => Promise.all([page.close(), close()]))
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await page.size(width, 900)
  await page.send('Page.navigate', { url: `${url}src/panel/index.html?${new URLSearchParams({ lag: '0', farlag: '0', cardlag: '0', ...query })}` })
  // Many Chromes start at once here, which takes a busy computer long.
  for (let tries = 0; !(await page.run('window.preview?.isReady() ?? false')); tries += 1) {
    assert.ok(tries < 1200, `never got ready ${page.errors().join()}`)
    await pause(50)
  }
  await page.run(`(${inPage.toString()})()`)
  return page
}

/** The lines of these languages, whatever stands in their slots; not those that say nothing without them. */
function linesOf(languages: readonly Language[]): RegExp {
  const forms = Object.values(WORDS).flatMap((line) => languages.flatMap((one) => (typeof line[one] === 'string' ? [line[one]] : Object.values(line[one]))))
  const patterns = forms.filter((form) => /\p{L}/u.test(form.replace(/\{\w+\}/g, ''))).map((form) => form.split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+'))
  // Two can stand together: a number, and where its item is.
  return new RegExp(`^(?:${patterns.join('|')}){1,2}$`, 'u')
}

/** What the panel says in a language that is not this one. */
function foreign(language: Language, said: readonly string[]): string[] {
  const [own, others] = [linesOf([language]), linesOf(LANGUAGES.filter((one) => one !== language))]
  // "On it" is no "On {host}".
  return said.filter((text) => others.test(text) && !own.test(text) && !/^On .* .* /.test(text))
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}：，。、（）「」]/u
/** Simplified characters that no Japanese text has. */
const SIMPLIFIED = /[这们吗说还给让么个为时开关过发请问题样从边实现应该轮对测试运动仅没读类组]/

function leaks(language: Language, said: readonly string[]): string[] {
  const strange = new Set(foreign(language, said))
  const letters = { en: CJK, ja: null, zh: /[\p{Script=Hiragana}\p{Script=Katakana}]|好友/u }[language]
  return said.filter((text) => strange.has(text) || letters?.test(text) || (language === 'ja' && [...text].some((one) => SIMPLIFIED.test(one) && !JAPANESE_TOO.has(one))))
}
/** Of those, the ones that Japanese writes the same way. */
const JAPANESE_TOO = new Set('請問題様従対運動応該')

describe('in a browser', { concurrency: true }, () => {
for (const language of LANGUAGES) for (const bots of [BOTS.slice(0, 1), BOTS.slice(1)]) {
  test(`all that the panel shows is in one language and fits: ${language}, ${bots.join(', ')}`, { skip }, async (context) => {
    const page = await panel(context, { lang: language })
    const said = new Set<string>()
    /** Each once, with the first place it was seen in. */
    const misfits = new Map<string, string>()
    const hear = (texts: readonly string[]): void => texts.forEach((text) => said.add(text))
    const fit = (where: string, found: readonly string[]): void => found.forEach((one) => misfits.has(one) || misfits.set(one, where))
    for (const bot of bots) {
      await page.run(`preview.select('folder:${bot}'); preview.rested()`)
      hear(await page.run('look.said()'))
      for (const tab of [0, 1]) {
        await page.run(`look.tab(${tab})`)
        const rooms = await page.run<number>('look.rooms()')
        // Ten chats that differ in nothing but the name of the other one.
        for (let room = 0; room < (bot === 'longest' ? Math.min(rooms, 2) : rooms); room += 1) {
          await page.run(`look.enter(${room})`)
          for (const isOpen of [false, true]) {
            if (isOpen) await page.run('look.unfold()')
            for (const width of WIDTHS) {
              await page.size(width, 900)
              await page.run('preview.rested()')
              fit(`${bot} ${tab}/${room} at ${width}${isOpen ? ', unfolded' : ''}`, await page.run('look.misfits()'))
            }
            hear(await page.run('look.said()'))
          }
          for (let card = await page.run<number>('look.cards()'); card > 0; card -= 1) {
            const [texts, found] = await page.run<[string[], string[]]>(`look.card(${card - 1})`)
            hear(texts)
            fit(`${bot} ${tab}/${room}, card ${card}`, found)
          }
          await page.size(WIDTHS[0], 900)
        }
      }
    }
    for (const problem of PROBLEMS) {
      await page.run(`preview.be('${problem}')`)
      // It asks for the list again a moment after there was news.
      await pause(450)
      await page.run('preview.rested()')
      hear(await page.run('look.said()'))
    }
    assert.ok(said.size > 100, `only ${said.size} texts`)
    assert.deepEqual(leaks(language, [...said]), [])
    assert.deepEqual([...misfits], [])
    assert.deepEqual(page.errors(), [])
  })
}

const TEAMMATES = ['Teammates', '同僚', '同事'] as const

test('another language needs no reload, and leaves everything where it was', { skip }, async (context) => {
  const page = await panel(context, { lang: 'en', open: 'main', expand: 'soil-answer', card: '205' })
  const state = `(() => { const { scrollTop } = document.querySelector('.stream'); return [document.querySelectorAll('.message.open').length, document.querySelectorAll('.card').length, Math.round(scrollTop)] })()`
  const [first, before] = [await page.run<string[]>('look.said()'), await page.run(state)]
  await page.run('window.untouched = true')
  for (const [index, [setting, lang]] of ([['ja', 'ja'], ['zh', 'zh-CN'], ['automatic', 'en']] as const).entries()) {
    await page.run(`preview.set('language', '${setting}'); preview.rested()`)
    const now = await page.run<string[]>('look.said()')
    assert.equal(await page.run('document.documentElement.lang'), lang)
    assert.ok(now.includes(TEAMMATES[(index + 1) % 3] ?? ''), lang)
    // The team goes on in English; whatever else is English was left behind.
    assert.deepEqual(foreign(LANGUAGES[(index + 1) % 3] ?? 'en', now), [], lang)
    assert.deepEqual(await page.run('look.misfits()'), [], lang)
    if (setting === 'automatic') assert.deepEqual([now, await page.run(state)], [first, before])
  }
  assert.equal(await page.run('window.untouched'), true)
  assert.deepEqual(page.errors(), [])
})

test('a number that stands beside a bubble is not said again in it, nor in a quote of it', { skip }, async (context) => {
  const page = await panel(context, { lang: 'en', open: 'main' })
  const lines = await page.run<string[][]>(`[...document.querySelectorAll('.chat .message')].map((one) => [one.querySelector('.digits')?.textContent ?? '', one.querySelector('.quote:not([hidden]) > :last-child')?.textContent ?? '', one.querySelector('.line > :last-child').textContent])`)
  const subject = 'Find out why reminders arrive late, before the freeze'
  assert.ok(lines.some(([number, , line]) => number === '#205' && line === subject))
  assert.ok(lines.some(([number, quote]) => number === '#205' && quote === subject))
  assert.ok(lines.some(([number, , line]) => number === '#31' && line === '3.9 freezes Friday at 8 pm, please wrap up'))
  // In a topic the number is in its title.
  await page.run(`look.tab(1)`)
  await page.run(`look.enter([...document.querySelectorAll('#rooms .row')].findIndex((one) => one.textContent.includes('3.9 freeze')))`)
  assert.equal(await page.run(`document.querySelector('.chat:not(.behind) .topic .digits').textContent`), '#31')
  assert.ok((await page.run<string[]>(`[...document.querySelectorAll('.chat:not(.behind) .line > :last-child')].map((one) => one.textContent)`)).includes('3.9 freezes Friday at 8 pm, please wrap up'))
  // Nothing beside a row of the list says it, and an open letter keeps its text.
  await page.run(`preview.select('folder:modou'); preview.rested()`)
  await page.run('look.tab(0)')
  assert.ok((await page.run<string[]>(`[...document.querySelectorAll('.row .last')].map((one) => one.textContent)`)).some((line) => line.startsWith('[#31] Does the server')))
})

/** In the page: opens the card of a number, and has each different state it was in on screen until it had been read. */
const WATCH = `async (number) => {
  const button = [...document.querySelectorAll('.chat:not(.behind) .message .number:not([hidden])')].findLast((one) => one.textContent.startsWith(number))
  const press = () => button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
  const states = []
  const before = window.reads
  press()
  const look = () => {
    const card = document.querySelector('.chat .card')
    const state = [card.offsetHeight, card.innerText].join()
    if (states.at(-1) !== state) states.push(state)
  }
  const until = performance.now() + 550
  while (performance.now() < until) {
    look()
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
  press()
  return { states, reads: window.reads - before }
}`
type Watched = { readonly states: readonly string[]; readonly reads: number }

test('a card that is opened again stands as it was read, and moves only for what is new', { skip }, async (context) => {
  const page = await panel(context, { lang: 'en', open: 'main', cardlag: '250' })
  // With all that moves, as a height that jumps is what this is about.
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
  await page.run(`{
    const { request } = orca.plugin
    window.reads = 0
    window.refusal = null
    orca.plugin.request = async (name, ...rest) => {
      if (name !== 'card.read') return request(name, ...rest)
      window.reads += 1
      const card = await request(name, ...rest)
      if (window.refusal) throw new Error(window.refusal)
      return card
    }
  }`)
  const watch = (): Promise<Watched> => page.run(`(${WATCH})('#205')`)
  const news = async (change: string): Promise<void> => {
    await page.run(change)
    // It asks for the list again a moment after there was news.
    await pause(450)
    await page.run('preview.rested()')
  }
  const isWhole = (state: string | undefined): boolean => /The fix is merged/.test(state ?? '') && /Open item|Answer/.test(state ?? '')

  const first = await watch()
  assert.ok(first.states.length > 1 && !isWhole(first.states[0]) && isWhole(first.states.at(-1)), first.states.join('\n--\n'))
  assert.deepEqual(await watch(), { states: [first.states.at(-1)], reads: 1 })

  // The owner answered it meanwhile.
  await news(`preview.answerFor('push')`)
  const answered = await watch()
  assert.match(answered.states[0] ?? '', /The fix is merged/)
  assert.doesNotMatch(answered.states[0] ?? '', /214 affected/)
  assert.match(answered.states.at(-1) ?? '', /Got the answer/)
  assert.doesNotMatch(answered.states.at(-1) ?? '', /The fix is merged/)
  assert.deepEqual(await watch(), { states: [answered.states.at(-1)], reads: 1 })
  await news(`preview.answerFor('push')`)

  // A card that is gone, or cannot be read, looks as if it had never been.
  for (const refusal of ['not_found', 'remote_unreachable']) {
    await watch()
    await page.run(`window.refusal = '${refusal}'`)
    const [known, unknown] = [await watch(), await watch()]
    assert.ok(isWhole(known.states[0]) && !isWhole(unknown.states[0]), refusal)
    assert.equal(known.states.at(-1), unknown.states.at(-1), refusal)
    await page.run('window.refusal = null')
  }

  // Nothing is left of it once another bot is hidden, or was looked at.
  const forgets: readonly (readonly [string, () => Promise<unknown>])[] = [
    ['hidden', () => page.run(`preview.set('hiddenBots', 'somebody')`)],
    ['another bot', async () => {
      await page.run(`preview.select('folder:fern'); preview.rested()`)
      await page.run(`preview.select('folder:qinghe'); preview.rested()`)
      await page.run('look.enter(0)')
    }]
  ]
  for (const [why, forget] of forgets) {
    await watch()
    assert.ok(isWhole((await watch()).states[0]), why)
    await forget()
    assert.ok(!isWhole((await watch()).states[0]), why)
  }
  assert.deepEqual(page.errors(), [])
})

test('at midnight the days move on, and with them the week that is counted', { skip }, async (context) => {
  const page = await panel(context, { lang: 'en', open: 'main', clock: '23:59:54' })
  const read = `[document.querySelector('.recent').textContent, [...document.querySelectorAll('.chat .stamp')].at(-1).textContent]`
  const [week = '', day = ''] = await page.run<string[]>(read)
  assert.match(day, /^Today/)
  for (let tries = 0; (await page.run<string[]>(read))[1] === day; tries += 1) {
    assert.ok(tries < 200, 'it is still today')
    await pause(50)
  }
  await page.run('preview.rested()')
  const [then = '', last] = await page.run<string[]>(read)
  assert.equal(last, day.replace('Today', 'Yesterday'))
  // The first of the seven days had messages in it.
  assert.ok(Number.parseInt(then, 10) < Number.parseInt(week, 10), `${week}, then ${then}`)
})

test('a count that fails leaves its line empty, and the messages where they are', { skip }, async (context) => {
  const page = await panel(context, { lang: 'en', open: 'main', state: 'uncounted' })
  assert.deepEqual(await page.run(`[document.querySelector('.recent').textContent, document.querySelectorAll('.chat .message').length > 10, document.querySelector('.edge').textContent]`), ['', true, ''])
})

test('Japanese is drawn with a Japanese font, whatever fonts Orca has', { skip }, async (context) => {
  const page = await panel(context, { lang: 'zh', setting: 'ja', open: 'main' })
  await page.send('DOM.enable')
  await page.send('CSS.enable')
  const { root } = (await page.send('DOM.getDocument')) as { root: { nodeId: number } }
  const fontsOf = async (selector: string): Promise<string[]> => {
    const { nodeId } = (await page.send('DOM.querySelector', { nodeId: root.nodeId, selector })) as { nodeId: number }
    const { fonts } = (await page.send('CSS.getPlatformFontsForNode', { nodeId })) as { fonts: { familyName: string }[] }
    return fonts.map(({ familyName }) => familyName)
  }
  for (const selector of ['#tab-teammates', '.recent']) {
    // Digits and spaces are drawn with whichever font has them, so they are taken out first.
    const text = await page.run<string>(`{
      const element = document.querySelector('${selector}')
      element.textContent = element.textContent.replace(/[^\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}]/gu, '')
    }; preview.rested().then(() => document.querySelector('${selector}').textContent)`)
    assert.notEqual(text, '', selector)
    const fonts = await fontsOf(selector)
    assert.ok(fonts.length > 0 && fonts.every((name) => /JP|Hiragino(?! Sans GB)|Yu Gothic/.test(name)), `${selector}, ${text}: ${fonts.join()}`)
  }
})
})
