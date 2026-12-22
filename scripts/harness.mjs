// Preview of the panel without Orca: `node scripts/harness.mjs [port]`, then open the printed URL.
//
//   width=448 height=900   frame size; from 700 on the list and the conversation stand side by side
//   lang=zh|en|ja          the language Orca is in, and the team writes in
//   setting=automatic|en|ja|zh   what the plugin's own language is set to
//   speak=en|ja|zh         set it to that while the panel is open
//   theme=dark|light|black|forest|sand|navy
//   me=<bot>               whose messenger it is at first; the buttons above the frame select another
//                          `longest` and `fern` have the longest names and titles, and ten bots in a group
//   switch=<bot>           select another one after that
//   open=<conversation>    main sketch watch wording store support library server migration crash cert refund letters names icons repot retention leaf disk moss three five
//   expand=<message>       unfold this one: soil-answer freeze-answer push move moved cactus sorted; may be repeated
//                          groups: three five crowd topic:release topic:database topic:extreme
//   groups                 the tab of the groups
//   enter                  the group that the card leads to
//   card=<number>          click the last such number there is; first: the first one
//   head                   with `card`: the number in the head instead
//   go                     with `card`: press its button; openlag=<ms> is how long a paired computer takes
//   answered=<card>        the owner answers a card after that: push startup database extreme icon cert thumbs disk skipped
//   quote                  click the first quote there is
//   state=empty|not_found|format_changed|read_failed|timeout|dropped|late|slow|unreadable|uncounted|fetching|open_failed
//   scroll=<px>            of the conversation
//   clock=23:59:55         the time of day it starts at; lag, farlag, cardlag=<ms>: how long answers take
//   live                   letters arrive every 2.5 s
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { stripTypeScriptTypes } from 'node:module'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { en } from './stories/en.ts'
import { ja } from './stories/ja.ts'
import { zh } from './stories/zh.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
// A Latin font first: the quotes and dashes of a Chinese one are as wide as its characters.
const SANS = "Geist, Inter, 'Noto Sans', 'PingFang SC', 'Noto Sans CJK SC', system-ui, sans-serif"
// Orca follows the language of the system here, and so does this.
const SANS_JA = "Geist, Inter, 'Noto Sans', 'Hiragino Sans', 'Noto Sans CJK JP', system-ui, sans-serif"
const MONO = "'Geist Mono', 'JetBrains Mono', 'Noto Sans Mono', ui-monospace, monospace"

const THEMES = {
  dark: { mode: 'dark', background: '#0f0f10', foreground: '#ededee', card: '#171718', popover: '#1c1c1e', primary: '#ededee', muted: '#232325', 'muted-foreground': '#9b9ba1', accent: '#262628', border: '#2a2a2d', ring: '#7d8590', destructive: '#f0716b' },
  light: { mode: 'light', background: '#ffffff', foreground: '#1b1b1d', card: '#ffffff', popover: '#ffffff', primary: '#1b1b1d', muted: '#f4f4f5', 'muted-foreground': '#71717a', accent: '#f0f0f1', border: '#e4e4e7', ring: '#8b93a1', destructive: '#d6403a' },
  black: { mode: 'dark', background: '#000000', foreground: '#f2f2f2', card: '#0a0a0a', popover: '#111111', primary: '#f2f2f2', muted: '#161616', 'muted-foreground': '#8f8f94', accent: '#1c1c1c', border: '#222222', ring: '#7d8590', destructive: '#f0716b' },
  // Two tinted themes, to catch a colour that only works on grey.
  forest: { mode: 'dark', background: '#1f2a28', foreground: '#dfe6d8', card: '#273432', popover: '#2b3937', primary: '#a7c080', muted: '#2f3d3a', 'muted-foreground': '#94a59a', accent: '#344541', border: '#3b4c48', ring: '#a7c080', destructive: '#e67e80' },
  sand: { mode: 'light', background: '#fbf6ea', foreground: '#4a4234', card: '#fffaf0', popover: '#fffaf0', primary: '#a0602c', muted: '#f1e9d6', 'muted-foreground': '#81755f', accent: '#efe5cf', border: '#e3d8bf', ring: '#a0602c', destructive: '#c4452f' },
  // Deep blue with a monospaced Chinese font, which has no medium weight and runs wide.
  navy: { mode: 'dark', background: '#080f1a', foreground: '#dfe4ee', card: '#0e1726', popover: '#121d2e', primary: '#dfe4ee', muted: '#152033', 'muted-foreground': '#9aa7bd', accent: '#1a2740', border: '#1e2b42', ring: '#6f8fc7', destructive: '#ef7a76' }
}
const FONTS = { navy: "'LXGW WenKai Mono', 'Noto Sans Mono CJK SC', monospace" }

function themeStyle(name, lang) {
  const { mode, ...colors } = THEMES[name] ?? THEMES.dark
  const lines = Object.entries(colors).map(([key, value]) => `--orca-${key}:${value}`)
  return { mode, css: `:root{${lines.join(';')};--orca-radius:8px;--orca-font-sans:${FONTS[name] ?? (lang === 'ja' ? SANS_JA : SANS)};--orca-font-mono:${MONO};color-scheme:${mode}}` }
}

const TYPES = { '.html': 'text/html', '.ts': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' }
// What Orca gives a panel: its own scripts, inline styles, data: images, and no network.
const CSP = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"

/** None in the public repository, which is without that folder. */
async function faces() {
  const folder = join(ROOT, 'scripts/faces')
  const files = (existsSync(folder) ? await readdir(folder) : []).filter((file) => file.endsWith('.webp'))
  const read = async (file) => [file.slice(0, -5), `data:image/webp;base64,${await readFile(join(folder, file), 'base64')}`]
  return `<script type="application/json" id="faces">${JSON.stringify(Object.fromEntries(await Promise.all(files.map(read))))}</script>`
}

async function panelFile(path, query) {
  const file = normalize(join(ROOT, path))
  if (!['src', 'scripts'].some((folder) => file.startsWith(join(ROOT, folder) + sep))) return null
  const text = await readFile(file, 'utf8')
  if (extname(file) === '.ts') return stripTypeScriptTypes(text)
  if (!path.endsWith('panel/index.html')) return text
  const { mode, css } = themeStyle(query.get('theme') ?? 'dark', query.get('lang'))
  return text
    .replace('<html', `<html class="${mode}"`)
    .replace('<meta charset="utf-8" />', `<meta charset="utf-8" /><style>${css}</style>${await faces()}<script type="module" src="/scripts/mock-orca.ts"></script>`)
}

/** What can be selected in Orca's sidebar. */
const workspaces = ({ bots }) => ({
  [bots.qinghe]: 'folder:qinghe',
  [bots.shiliu]: 'folder:shiliu',
  [`${bots.dengta} (paired computer)`]: 'folder:dengta',
  [`${bots.xinmiao} (no teammates)`]: 'folder:xinmiao',
  [`${bots.dukou} (paired, no teammates)`]: 'folder:dukou',
  [`${bots.fengling} (just made)`]: 'folder:fengling',
  'A hidden one': 'folder:hidden',
  'Not a bot': 'garden::/projects/leaf'
})
const TELLINGS = { en, ja, zh }
const LANGUAGES = { Automatic: 'automatic', English: 'en', 日本語: 'ja', 简体中文: 'zh' }

/** Cards that wait for the owner; a second click has them ask again. */
const CARDS = { '#205': 'push', '#118': 'icon', '#7': 'startup', '#1204': 'database', '#31 (paired)': 'cert' }

function stage(query) {
  const width = Number(query.get('width') ?? 448)
  const height = Number(query.get('height') ?? 900)
  const { mode, css } = themeStyle(query.get('theme') ?? 'dark', query.get('lang'))
  const buttons = (title, all, act) =>
    `<nav aria-label="${title}"><b>${title}</b>${Object.entries(all).map(([name, value]) => `<button onclick="document.querySelector('iframe').contentWindow.preview.${act(value)}">${name}</button>`).join('')}</nav>`
  const inner = new URLSearchParams(query)
  for (const key of ['width', 'height']) inner.delete(key)
  const ground = mode === 'dark' ? 'color-mix(in oklab, var(--orca-background), #fff 9%)' : 'color-mix(in oklab, var(--orca-background), #000 7%)'
  return `<!doctype html><html lang="${query.get('lang') ?? 'zh'}"><meta charset="utf-8"><title>Between Bots · Preview</title><style>${css}
    body{margin:0;padding:32px;width:max-content;background:${ground}}
    b{flex-basis:100%;color:var(--orca-muted-foreground);font:500 12px/18px var(--orca-font-sans)}
    nav{display:flex;flex-wrap:wrap;gap:8px;max-width:${Math.max(width, 448)}px;margin-bottom:20px}
    button{padding:5px 12px;border:1px solid var(--orca-border);border-radius:8px;background:var(--orca-card);color:var(--orca-foreground);font:13px/20px var(--orca-font-sans);cursor:pointer}
    button:hover{background:var(--orca-accent)}
    iframe{border:0;border-radius:14px;background:var(--orca-background);box-shadow:0 0 0 1px var(--orca-border),0 18px 50px rgb(0 0 0/.18)}
  </style>${buttons('Select in Orca', workspaces(TELLINGS[query.get('lang')] ?? zh), (id) => `select('${id}')`)}${buttons('Answer an item as the owner', CARDS, (id) => `answerFor('${id}')`)}${buttons('Language setting', LANGUAGES, (one) => `set('language', '${one}')`)}<iframe title="Between Bots" width="${width}" height="${height}" src="/src/panel/index.html?${inner}"></iframe>`
}

export function serve(port = 0) {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    try {
      const body = url.pathname === '/' ? stage(url.searchParams) : await panelFile(url.pathname, url.searchParams)
      if (body === null) throw new Error('outside the panel')
      const type = TYPES[url.pathname === '/' ? '.html' : extname(url.pathname)] ?? 'text/plain'
      response.writeHead(200, {
        'content-type': `${type}; charset=utf-8`,
        'cache-control': 'no-store',
        ...(url.pathname === '/' ? {} : { 'content-security-policy': CSP })
      })
      response.end(body)
    } catch (error) {
      response.writeHead(404, { 'content-type': 'text/plain' }).end(String(error))
    }
  })
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() }))
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { url } = await serve(Number(process.argv[2] ?? 4173))
  console.log(`${url}?theme=dark&width=880`)
}
