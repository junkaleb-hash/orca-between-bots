// Draws the pictures of the plugin's page in Orca's directory, through headless Chrome:
//   node listing/build.mjs                          from docs/images/ into listing/, and names them in orca-plugin.json
//   node listing/build.mjs --from <dir> --out <dir> from other pictures, to look at the layout
//   node listing/build.mjs --icon                   only the icon
// It stops when a picture is missing; nothing takes its place.
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { openPage } from '../scripts/chrome.ts'
import { cover, screenshots } from './pictures.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const ROOT = resolve(HERE, '..')
const [WIDTH, HEIGHT] = [1600, 1000]
const KB = 1024
/** What Orca allows, for one file and for all of them together. */
const MOST = { icon: 256 * KB, cover: 1024 * KB, screenshot: 1536 * KB, all: 8192 * KB }
const INK = '#26304a'

const { values: options } = parseArgs({ options: { from: { type: 'string' }, out: { type: 'string' }, icon: { type: 'boolean' } } })
const from = resolve(options.from ?? join(ROOT, 'docs/images'))
const out = resolve(options.out ?? HERE)
const isReal = from === join(ROOT, 'docs/images')
if (!isReal && out === resolve(HERE)) throw new Error('Only pictures from docs/images/ may end up in listing/; name another folder with --out')

const all = options.icon ? [] : [cover, ...screenshots]
const missing = [...new Set(all.flatMap(({ placed }) => placed.map((one) => join(from, `${one.from}.png`))))].filter((file) => !existsSync(file))
if (missing.length > 0) {
  console.error(`These pictures are missing:\n${missing.map((file) => `  ${file}`).join('\n')}`)
  process.exit(1)
}

const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')

/** The start of the tag: a part is moved into its frame, which is as high as that part. */
const pictureOf = (part, width, skip) =>
  part
    ? `<img data-part="${part.height}" style="width:${width / part.width}px;margin-left:${(-part.x / part.width) * width}px;--from:${part.y}"`
    : `<img style="margin-top:${-skip * width}px"`

async function pageOf({ title, line, ground, placed }) {
  const pictures = await Promise.all(placed.map(async (one) => ({ ...one, data: await readFile(join(from, `${one.from}.png`), 'base64') })))
  // Beside one tall picture the words stand on the left; otherwise above.
  const isBeside = placed.length === 1
  return `<style>
    * { margin: 0; box-sizing: border-box }
    body { position: relative; width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; background: ${ground}; color: ${INK}; font-family: Inter, 'Noto Sans', sans-serif }
    header { position: absolute; z-index: 1; ${isBeside ? 'left: 90px; top: 0; bottom: 0; width: 500px; display: flex; flex-direction: column; justify-content: center' : 'left: 90px; right: 90px; top: 70px'} }
    h1 { font-size: ${isBeside ? 76 : 80}px; line-height: 1.08; font-weight: 700; letter-spacing: -0.03em; text-wrap: balance }
    p { margin-top: ${isBeside ? 28 : 18}px; font-size: ${isBeside ? 34 : 32}px; line-height: 1.35; font-weight: 500; text-wrap: pretty }
    figure { position: absolute; overflow: hidden; border-radius: 28px; background: #0f0f10; box-shadow: 0 2px 6px rgb(38 48 74 / .18), 0 24px 60px rgb(38 48 74 / .28) }
    /* Dark pictures lie over dark ones. */
    figure::after { content: ''; position: absolute; inset: 0; border: 2px solid rgb(255 255 255 / .14); border-bottom: 0; border-radius: inherit }
    figure img { display: block; width: 100%; max-width: none }
    figcaption { position: absolute; font-size: 30px; font-weight: 600 }
  </style><header><h1>${escape(title)}</h1>${line ? `<p>${escape(line)}</p>` : ''}</header>${pictures
    .map(({ data, width, x, y, skip = 0, part, label }) => `${label ? `<figcaption style="left:${x}px;top:${y - 54}px">${escape(label)}</figcaption>` : ''}<figure style="left:${x}px;top:${y}px;width:${width}px">${pictureOf(part, width, skip)} src="data:image/png;base64,${data}"></figure>`)
    .join('')}`
}

const page = await openPage()
/** Draws it, as small as it has to be for `most`. */
async function draw(file, html, width, height, most) {
  await page.size(width, height)
  await page.run(`document.body.innerHTML = ${JSON.stringify(html)}; Promise.all([document.fonts.ready, ...[...document.images].map((one) => one.decode())]).then(() => {
    for (const one of document.querySelectorAll('[data-part]')) {
      const { height } = one.getBoundingClientRect()
      one.style.marginTop = -one.style.getPropertyValue('--from') * height + 'px'
      one.parentElement.style.height = one.dataset.part * height + 'px'
    }
  })`)
  const isPng = file.endsWith('.png')
  for (const quality of isPng ? [null] : [92, 86, 80, 70]) {
    const { data } = await page.send('Page.captureScreenshot', isPng ? { format: 'png' } : { format: 'webp', quality })
    const bytes = Buffer.from(data, 'base64')
    if (bytes.length > most) continue
    await writeFile(join(out, file), bytes)
    console.log(`${file}: ${width}×${height}, ${Math.ceil(bytes.length / KB)} KB`)
    return bytes.length
  }
  throw new Error(`${file} stays over ${most / KB} KB`)
}

try {
  await mkdir(out, { recursive: true })
  await page.run('document.documentElement.style.margin = document.body.style.margin = 0')
  const icon = await readFile(join(HERE, 'icon.svg'), 'utf8')
  let sum = await draw('icon.png', icon.replace('<svg', '<svg style="display:block" width="512" height="512"'), 512, 512, MOST.icon)
  for (const picture of all) sum += await draw(picture.file, await pageOf(picture), WIDTH, HEIGHT, picture === cover ? MOST.cover : MOST.screenshot)
  if (sum > MOST.all) throw new Error(`All pictures together are over ${MOST.all / KB} KB`)
  if (isReal && all.length > 0) await nameThem()
} finally {
  await page.close()
}

/** The manifest gets what pictures.mjs says, so that the two never differ. */
async function nameThem() {
  const file = join(ROOT, 'orca-plugin.json')
  const text = await readFile(file, 'utf8')
  const entry = ({ file: name, alt }) => `{ "path": "listing/${name}", "alt": ${JSON.stringify(alt)} }`
  const lines = `  "cover": ${entry(cover)},\n  "screenshots": [\n${screenshots.map((one) => `    ${entry(one)}`).join(',\n')}\n  ],\n`
  const without = text.replace(/^ {2}"cover": .*\n/m, '').replace(/^ {2}"screenshots": \[\n[^]*?^ {2}\],\n/m, '')
  await writeFile(file, without.replace(/^ {2}"icon": .*\n/m, (icon) => icon + lines))
}
