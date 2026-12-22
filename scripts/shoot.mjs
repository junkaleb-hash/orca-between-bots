// Screenshots through headless Chrome, 2x.
//   node scripts/shoot.mjs                  the published set, into docs/screenshots/
//   node scripts/shoot.mjs <folder>         every state and width, for looking at while working
//   node scripts/shoot.mjs <folder> card    only those whose name starts like that
//   node scripts/shoot.mjs <folder> card ja the same in another language
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { openPage } from './chrome.ts'
import { serve } from './harness.mjs'

const SCALE = 2
const LANG = process.argv[4] ?? 'zh'
/** Longer than any motion in the panel. */
const SETTLED = 400

const published = [
  ['side-by-side-dark', { theme: 'dark', width: 880 }],
  ['side-by-side-light', { theme: 'light', width: 880 }],
  // Beside `side-by-side-dark`: the same panel after another bot was selected.
  ['switched-dark', { theme: 'dark', width: 880, switch: 'shiliu' }],
  ['list-dark', { theme: 'dark' }],
  ['list-light', { theme: 'light' }],
  ['chat-dark', { theme: 'dark', open: 'main' }],
  ['open-dark', { theme: 'dark', open: 'main', expand: 'soil-answer' }],
  ['waiting-dark', { theme: 'dark', width: 880, open: 'moss' }],
  ['card-dark', { theme: 'dark', open: 'library', card: 1204, first: '' }],
  ['card-light', { theme: 'light', open: 'library', card: 1204, first: '' }],
  // On a paired computer: it can be opened too, unless that does not answer.
  ['card-cloud-dark', { theme: 'dark', me: 'modou', open: 'cert', card: 31, first: '' }],
  ['card-cloud-light', { theme: 'light', me: 'modou', open: 'cert', card: 31, first: '' }],
  ['card-away-dark', { theme: 'dark', open: 'disk', card: 61, go: '', openlag: 900 }],
  ['groups-dark', { theme: 'dark', groups: '' }],
  ['topic-dark', { theme: 'dark', open: 'topic:release' }],
  ['topic-light', { theme: 'light', width: 880, open: 'topic:release' }],
  ['group-dark', { theme: 'dark', open: 'three' }],
  ['cloud-dark', { theme: 'dark', me: 'dengta' }]
]

const THEMES = ['dark', 'light']
const review = [
  ...[260, 448, 880].flatMap((width) =>
    THEMES.flatMap((theme) => [
      ...(width < 700 ? [[`w${width}-${theme}-list`, { width, theme }]] : []),
      [`w${width}-${theme}-chat`, { width, theme, open: 'main' }],
      [`w${width}-${theme}-open`, { width, theme, open: 'main', expand: 'soil-answer' }],
      [`w${width}-${theme}-long`, { width, theme, open: 'migration', expand: 'move' }],
      [`w${width}-${theme}-three`, { width, theme, open: 'three' }]
    ])
  ),
  ...['cert', 'crash', 'letters', 'icons', 'names', 'repot', 'five', 'refund'].map((open, index) => [
    `chat-${open}`,
    { open, theme: THEMES[index % 2] }
  ]),
  ...['shiliu', 'dengta', 'xinmiao', 'dukou', 'fengling', 'hidden'].flatMap((me, index) => [
    [`me-${me}`, { me, height: 700, theme: THEMES[index % 2] }],
    [`me-${me}-wide`, { me, width: 880, height: 700, theme: THEMES[(index + 1) % 2] }]
  ]),
  ['switched', { switch: 'shiliu', open: 'main', width: 880 }],
  ...['navy', 'black', 'light', 'sand', 'forest'].flatMap((theme) => [
    [`need-${theme}`, { theme, open: 'sketch', width: 880, height: 700 }],
    [`owner-${theme}`, { theme, open: 'three', width: 880, height: 700 }]
  ]),
  ...['captain', 'yantai'].map((me) => [`unanswered-${me}`, { me, width: 880, height: 600 }]),
  ...[260, 448, 880].flatMap((width) =>
    THEMES.flatMap((theme) => [
      [`card-${width}-${theme}-below`, { width, theme, open: 'migration', card: 1204, first: '' }],
      [`card-${width}-${theme}-above`, { width, theme, open: 'main', card: 205 }],
      [`card-${width}-${theme}-remote`, { width, theme, open: 'cert', card: 31, first: '' }],
      [`card-${width}-${theme}-unreachable`, { width, theme, open: 'letters', card: 12 }]
    ])
  ),
  ...[260, 448, 880].flatMap((width) =>
    THEMES.flatMap((theme) => [
      [`groups-${width}-${theme}`, { width, theme, groups: '' }],
      [`topic-${width}-${theme}`, { width, theme, open: 'topic:release' }],
      [`topic-${width}-${theme}-card`, { width, theme, open: 'topic:database', card: 1204, first: '' }],
      [`topic-${width}-${theme}-visit`, { width, theme, open: 'main', card: 31, enter: '' }]
    ])
  ),
  ...[260, 448].flatMap((width) => [
    ...['longest', 'fern'].flatMap((me) => [
      [`extreme-${width}-${me}-teammates`, { width, me }],
      [`extreme-${width}-${me}-groups`, { width, me, groups: '', theme: 'light' }],
      [`extreme-${width}-${me}-topic`, { width, me, open: 'topic:extreme' }],
      [`extreme-${width}-${me}-card`, { width, me, open: 'topic:extreme', card: 10482, theme: 'light' }],
      [`extreme-${width}-${me}-pair`, { width, me, open: 'extreme-0', card: 10482 }]
    ]),
    [`extreme-${width}-crowd`, { width, me: 'fern', open: 'crowd' }]
  ]),
  ...[260, 448, 880].flatMap((width) =>
    THEMES.flatMap((theme) => [
      [`way-${width}-${theme}-calm`, { width, theme, open: 'cert', card: 29 }],
      [`way-${width}-${theme}-lost`, { width, theme, open: 'disk', card: 58 }],
      [`way-${width}-${theme}-busy`, { width, theme, open: 'cert', card: 31, first: '', go: '', openlag: 9000 }],
      [`way-${width}-${theme}-away`, { width, theme, open: 'disk', card: 61, go: '', openlag: 900 }],
      [`way-${width}-${theme}-local`, { width, theme, open: 'names', card: 90 }],
      [`need-${width}-${theme}-cloud`, { width, theme, me: 'dengta' }],
      [`need-${width}-${theme}-wordless`, { width, theme, open: 'sketch', card: 7 }],
      [`need-${width}-${theme}-head`, { width, theme, open: 'main', card: 118, head: '' }],
      [`need-${width}-${theme}-answered`, { width, theme, open: 'main', card: 205, answered: 'push' }]
    ])
  ),
  ['topic-open', { open: 'topic:release', expand: 'freeze-answer' }],
  ['topic-navy', { theme: 'navy', open: 'topic:release', width: 880 }],
  ['card-gone', { open: 'main', card: 67 }],
  ['card-note', { open: 'watch', card: 31, first: '' }],
  ['card-black', { theme: 'black', open: 'library', card: 1204 }],
  ['card-navy', { theme: 'navy', open: 'library', card: 1204 }],
  ['card-low', { open: 'main', card: 205, height: 330 }],
  ['card-tall', { open: 'migration', expand: 'move', card: 1204, first: '', scroll: 0 }],
  ['quote', { open: 'main', quote: '', width: 880 }],
  ['answer', { open: 'migration', expand: 'moved', width: 880 }],
  ...[260, 700].map((width) => [`moss-${width}`, { open: 'moss', width, theme: 'light' }]),
  ['gone', { open: 'icons', expand: 'cactus' }],
  ['unreachable', { open: 'letters', expand: 'sorted' }],
  ...['empty', 'not_found', 'format_changed', 'read_failed', 'timeout', 'slow', 'unreadable'].map((state, index) => [
    `state-${state}`,
    { state, height: 700, theme: THEMES[index % 2], ...(state === 'unreadable' ? { open: 'main' } : {}) }
  ]),
  ...['forest', 'sand', 'navy'].flatMap((theme) => [
    [`theme-${theme}`, { theme, width: 880 }],
    [`theme-${theme}-open`, { theme, open: 'main', expand: 'soil-answer' }]
  ])
]

const folder = process.argv[2] ?? fileURLToPath(new URL('../docs/screenshots', import.meta.url))
await mkdir(folder, { recursive: true })
const { url, close } = await serve()

async function shoot(page, [name, { width = 448, height = 900, ...options }]) {
  await page.size(width, height, SCALE)
  await page.send('Page.navigate', { url: `${url}src/panel/index.html?${new URLSearchParams({ lang: LANG, ...options })}` })
  for (let tries = 0; !(await page.run('window.preview?.isReady() ?? false')); tries += 1) {
    if (tries > 300) throw new Error(`${name}: the preview never got ready ${page.errors().join()}`)
    await pause(100)
  }
  await pause(SETTLED)
  const { data } = await page.send('Page.captureScreenshot')
  await writeFile(join(folder, `${name}.png`), Buffer.from(data, 'base64'))
}

try {
  const queue = (process.argv[2] ? review : published).filter(([name]) => name.startsWith(process.argv[3] ?? ''))
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      const page = await openPage()
      try {
        for (let next = queue.shift(); next; next = queue.shift()) await shoot(page, next)
      } finally {
        await page.close()
      }
    })
  )
} finally {
  close()
}
