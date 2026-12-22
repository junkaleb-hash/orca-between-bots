// A bot's picture: one it was given, or one of Orca's own mascots, which come with this plugin.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { digest } from './digest.ts'

export type Picture = {
  readonly version: string
  readonly file: string
  readonly type: 'image/png' | 'image/webp'
  /** The colour a see-through mascot stands on; null for an uploaded picture. */
  readonly tile: string | null
}
/** What `bot.json` says about it. */
export type Look = { readonly avatar?: unknown; readonly avatarColor?: unknown }

/** An answer to a panel may be 1 MiB, and base64 adds a third. */
export const MAX_AVATAR_BYTES = 760_000
const DEFAULT_TILE = '#b3dbf4'
const MASCOTS_DIR = fileURLToPath(new URL('./mascots/', import.meta.url))

const mascots: ReadonlySet<string> = new Set(readdirSync(MASCOTS_DIR).flatMap((name) => /^(.+)\.webp$/.exec(name)?.[1] ?? []))

/** `upload` is the bot's `avatar.png` where it has one, with an id that changes along with it. */
export function pictureOf({ avatar, avatarColor }: Look, upload: { readonly file: string; readonly id: string } | null): Picture | null {
  const mascot = typeof avatar === 'string' ? /^mascot:(.*)$/s.exec(avatar)?.[1] : undefined
  if (mascot !== undefined) {
    if (!mascots.has(mascot)) return null
    const tile = typeof avatarColor === 'string' && /^#[0-9a-f]{6}$/i.test(avatarColor) ? avatarColor : DEFAULT_TILE
    return { version: digest([avatar, tile]), file: join(MASCOTS_DIR, `${mascot}.webp`), type: 'image/webp', tile }
  }
  // A picture may stay behind in the folder of a bot that no longer has one.
  if (avatar === null || !upload) return null
  return { version: digest([avatar, avatarColor, upload.id]), file: upload.file, type: 'image/png', tile: null }
}

export function readPicture({ version, file, type, tile }: Picture): { version: string; dataUrl: string; tile: string | null } | null {
  try {
    return { version, dataUrl: `data:${type};base64,${readFileSync(file).toString('base64')}`, tile }
  } catch {
    return null
  }
}
