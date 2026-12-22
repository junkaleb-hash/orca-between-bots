import { locale, say } from './language.ts'

const MINUTE = 60_000
/** A silence longer than this gets a new time above what follows it. */
const SILENCE = 30 * MINUTE

type Writers = Readonly<Record<'clock' | 'day' | 'dayOfYear', Intl.DateTimeFormat>> & { readonly near: Intl.RelativeTimeFormat }
const writers = new Map<string, Writers>()

/** Making these takes far longer than using them. */
function writing(): Writers {
  const place = locale()
  const known = writers.get(place)
  if (known) return known
  // 9:14 AM, but 09:14 where a day has 24 hours.
  const halves = new Intl.DateTimeFormat(place, { hour: 'numeric' }).resolvedOptions().hour12 === true
  const month = place.startsWith('en') ? 'short' : 'long'
  const next: Writers = {
    clock: new Intl.DateTimeFormat(place, { minute: '2-digit', ...(halves ? { hour: 'numeric' } : { hour: '2-digit', hourCycle: 'h23' }) }),
    day: new Intl.DateTimeFormat(place, { month, day: 'numeric' }),
    dayOfYear: new Intl.DateTimeFormat(place, { year: 'numeric', month, day: 'numeric' }),
    near: new Intl.RelativeTimeFormat(place, { numeric: 'auto' })
  }
  writers.set(place, next)
  return next
}

function dayStart(at: number, offset = 0): number {
  const date = new Date(at)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime()
}

const clock = (at: number): string => writing().clock.format(at)

/** "Today" stands alone here, so it starts with a capital, which `Intl` leaves to its reader. */
function near(days: 0 | -1): string {
  const [first = '', ...rest] = writing().near.format(days, 'day')
  return first.toUpperCase() + rest.join('')
}

const isToday = (at: number, now: number): boolean => dayStart(at) === dayStart(now)

function dayLabel(at: number, now: number): string {
  if (isToday(at, now)) return near(0)
  if (dayStart(at) === dayStart(now, -1)) return near(-1)
  const { day, dayOfYear } = writing()
  return (new Date(at).getFullYear() === new Date(now).getFullYear() ? day : dayOfYear).format(at)
}

/** Beside a conversation in the list. A paired computer's clock may run ahead: that is "just now" too. */
export function listTime(at: number, now: number): string {
  if (now - at < MINUTE) return say('justNow')
  return isToday(at, now) ? clock(at) : dayLabel(at, now)
}

/** In the middle of a conversation. */
export const stampTime = (at: number, now: number): string => `${dayLabel(at, now)} ${clock(at)}`

/** Where the last seven days begin, today being one of them. */
export const weekStart = (now: number): number => dayStart(now, -6)

export const needsStamp = (before: number, at: number): boolean => at - before > SILENCE || dayStart(before) !== dayStart(at)

/** How long every label written for these times stays right. */
export function untilRelabel(times: readonly number[], now: number): number {
  const fresh = times.map((at) => at + MINUTE - now).filter((left) => left > 0)
  return Math.min(dayStart(now, 1) - now, ...fresh)
}
