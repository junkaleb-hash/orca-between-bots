import type { Bot, BotKey } from '../protocol.ts'
import { h, icon } from './dom.ts'
import { say } from './language.ts'
import { appear } from './motion.ts'
import { botOf, teammatesOf, type People } from './names.ts'

const SIZE = 96
const STORE = 'between-bots.avatar:'
// Far enough apart to tell neighbours in a list, none of them alarm red.
const HUES = [48, 72, 100, 135, 160, 185, 210, 235, 262, 290, 318, 345]

/** The same name always gets the same colour, on every computer. */
function hueOf(name: string): number {
  let hash = 0x811c9dc5
  for (const char of name) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0
  return HUES[hash % HUES.length] ?? 210
}

function monogram(name: string): string {
  const first = [...name.trim()].find((char) => /[\p{L}\p{N}]/u.test(char)) ?? '?'
  return first.toUpperCase()
}

type Thumb = { readonly version: string; readonly url: string }
const thumbs = new Map<BotKey, Thumb>()
const asked = new Set<string>()

/** localStorage may be off in a sandboxed frame or full; the picture is then asked for again. */
function stored(bot: BotKey): Thumb | null {
  try {
    const value = JSON.parse(localStorage.getItem(STORE + bot) ?? 'null') as Partial<Thumb> | null
    return typeof value?.version === 'string' && value.url?.startsWith('data:image/') ? (value as Thumb) : null
  } catch {
    return null
  }
}

function store(bot: BotKey, thumb: Thumb): void {
  thumbs.set(bot, thumb)
  try {
    localStorage.setItem(STORE + bot, JSON.stringify(thumb))
  } catch {
    // Kept in memory for this session.
  }
}

/** A mascot is see-through, so its tile goes under it, into the same small picture. */
async function shrink(dataUrl: string, tile: string | null): Promise<string> {
  const image = new Image()
  image.src = dataUrl
  await image.decode()
  const canvas = h('canvas', { width: String(SIZE), height: String(SIZE) })
  const context = canvas.getContext('2d')
  if (!context) throw new Error('no 2d canvas')
  const side = Math.min(image.naturalWidth, image.naturalHeight)
  const left = (image.naturalWidth - side) / 2
  const top = (image.naturalHeight - side) / 2
  if (tile !== null) {
    context.fillStyle = tile
    context.fillRect(0, 0, SIZE, SIZE)
  }
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, left, top, side, side, 0, 0, SIZE, SIZE)
  return canvas.toDataURL('image/webp', 0.92)
}

function thumbOf(key: BotKey, bot: Bot): Thumb | null {
  if (bot.avatarVersion === null) return null
  const thumb = thumbs.get(key) ?? stored(key)
  if (thumb) thumbs.set(key, thumb)
  return thumb
}

function face(url: string): HTMLImageElement {
  return h('img', { src: url, alt: '', draggable: 'false' })
}

/** The picture comes up over the monogram, or over an older picture, which leaves once it is covered. */
function reveal(element: Element, picture: HTMLImageElement): void {
  element.append(picture)
  void appear(picture).finished.then(
    () => element.replaceChildren(picture),
    () => undefined
  )
}

export function avatar(key: BotKey, bot: Bot): HTMLElement {
  const thumb = thumbOf(key, bot)
  const element = h('span', { class: 'avatar', 'data-bot': key, 'aria-hidden': 'true' }, thumb ? face(thumb.url) : monogram(bot.name))
  element.style.setProperty('--hue', String(hueOf(bot.name)))
  return element
}

/** The owner of the computer has no picture in Orca, and for good: a tile as bright as the pictures. */
export function ownerFace(name: string): HTMLElement {
  const element = h('span', { class: 'avatar owner', 'aria-hidden': 'true' }, monogram(name))
  element.style.setProperty('--hue', String(hueOf(name)))
  return element
}

/** A group in one picture: three stand in a triangle, four in a square. "Me" comes last, if there is room. */
export function groupFace(members: readonly BotKey[], me: BotKey, people: People): HTMLElement {
  const shown = [...teammatesOf(members, me), me].slice(0, 4)
  return h('span', { class: 'faces' }, ...shown.map((key) => avatar(key, botOf(people, key))))
}

const CLOUD = 'M4.6 12.5a2.9 2.9 0 0 1-.3-5.8 3.9 3.9 0 0 1 7.5.9 2.5 2.5 0 0 1-.3 4.9z'

/** Behind the name of a bot that lives on a paired computer, or the number of a card there. */
export const hostMark = ({ host }: Pick<Bot, 'host'>): HTMLElement | false =>
  host !== null && h('span', { class: 'host', title: say('onHost', { host }) }, icon('', CLOUD), h('span', {}, host))

/** Fetches pictures this computer has not shrunk yet, one at a time and `first` first: each answer is ~650 KB. */
export async function loadAvatars(people: People, first: readonly BotKey[]): Promise<void> {
  for (const key of new Set([...first, ...Object.keys(people.bots)])) {
    const bot = botOf(people, key)
    const version = bot.avatarVersion
    if (version === null || thumbOf(key, bot)?.version === version) continue
    const ticket = `${key} ${version}`
    if (asked.has(ticket)) continue
    asked.add(ticket)
    try {
      const picture = await orca.plugin.request('avatar.get', { bot: key })
      if (!picture) continue
      const url = await shrink(picture.dataUrl, picture.tile)
      store(key, { version: picture.version, url })
      for (const element of document.querySelectorAll(`[data-bot="${CSS.escape(key)}"]`)) reveal(element, face(url))
    } catch {
      // The monogram stays; the next refresh asks again.
      asked.delete(ticket)
    }
  }
}
