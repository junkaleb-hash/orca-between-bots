// The language the panel speaks now, and how it says a line in it.
import { LANGUAGES, WORDS, type Language, type SlotsOf } from './words.ts'

type Key = keyof typeof WORDS
type Fill<K extends Key> = { readonly [Slot in SlotsOf<(typeof WORDS)[K]['en']>]: Slot extends 'count' ? number : string | number }
/** The lines with this one slot and no other. */
type Only<Slot extends string> = { [K in Key]: [Slot] extends [keyof Fill<K>] ? ([keyof Fill<K>] extends [Slot] ? K : never) : never }[Key]
type Rest<K extends Key> = [keyof Fill<K>] extends [never] ? [] : [fill: Fill<K>]

/** Where people of a language write dates the usual way, when Orca itself speaks another one. */
const PLACES: Readonly<Record<Language, string>> = { en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' }

let spoken: Language = 'en'
let place = PLACES.en

const languageOf = (locale: string): Language => {
  const [language = ''] = locale.toLowerCase().split('-')
  return LANGUAGES.find((one) => one === language) ?? 'en'
}

/** The `language` setting decides; "automatic", or whatever else is in there, goes by Orca's own language. */
export const choose = (setting: unknown, locale: string): Language => LANGUAGES.find((one) => one === setting) ?? languageOf(locale)

/** True when that is another language, or another way to write dates, than before. */
export function speak(next: Language, locale: string): boolean {
  // Any Chinese gets simplified characters, and dates to go with them.
  const nextPlace = next === 'en' && /^en(?:-|$)/i.test(locale) ? locale : PLACES[next]
  if (next === spoken && nextPlace === place) return false
  spoken = next
  place = nextPlace
  return true
}

export const language = (): Language => spoken
/** For `Intl`. */
export const locale = (): string => place

function written(key: Key, count: unknown): string {
  const line: string | Readonly<Partial<Record<Intl.LDMLPluralRule, string>>> = WORDS[key][spoken]
  if (typeof line === 'string') return line
  return line[new Intl.PluralRules(spoken).select(Number(count))] ?? line.other ?? ''
}

export function say<K extends Key>(key: K, ...[fill]: Rest<K>): string {
  const slots: Readonly<Record<string, string | number>> = fill ?? {}
  return written(key, slots['count']).replace(/\{(\w+)\}/g, (_, slot: string) => String(slots[slot] ?? ''))
}

/** What stands before and after the one slot of a line, for a slot that is drawn by itself. */
export function aroundName(key: Only<'name'>): readonly [before: string, after: string] {
  const [before = '', after = ''] = written(key, 0).split('{name}')
  return [before, after]
}
