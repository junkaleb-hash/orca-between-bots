type Rgb = readonly [number, number, number]

/** WCAG contrast ratio of two opaque colours. */
export function contrast(a: Rgb, b: Rgb): number {
  const light = (color: Rgb): number => {
    const [red, green, blue] = color.map((value) => {
      const part = value / 255
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
    }) as [number, number, number]
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue
  }
  const [low, high] = [light(a), light(b)].sort((one, other) => one - other) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

const READABLE = 4.5
/** For a mark without words. */
const VISIBLE = 3
/** For what has a fainter step below it, which must still be readable. */
const CLEAR = 5.6
/** From dimmest to plainest: the theme's secondary text mixed into the page, then towards its ink. */
const STEPS = [
  ...[84, 88, 92, 96].map((share) => `color-mix(in oklab, var(--orca-muted-foreground) ${share}%, var(--bg))`),
  ...[100, 94, 88, 82, 76, 70, 60, 50, 40, 30, 20, 10].map((share) => `color-mix(in oklab, var(--orca-muted-foreground) ${share}%, var(--ink))`)
]
/** The theme's own tint, quietened, then towards the ink. */
const TINTS = [95, 85, 75, 65, 55, 45, 35, 25, 15].map((share) => `color-mix(in oklab, var(--tint) ${share}%, var(--ink))`)

/** A colour with some of it gone, from the page towards the ink. */
const faint = (color: string, gone: number): string[] => {
  const less = `color-mix(in oklab, ${color}, var(--orca-muted-foreground) ${gone}%)`
  return [
    ...[64, 70, 76, 82, 88, 94].map((share) => `color-mix(in oklab, ${less} ${share}%, var(--bg))`),
    ...[100, 90, 80, 70, 60, 50, 40, 30, 20].map((share) => `color-mix(in oklab, ${less} ${share}%, var(--ink))`)
  ]
}

/** A red for a dark page, then ever deeper ones for a light page. */
const reds = (bright: string, lightness: number, chroma: number): string[] => [
  bright,
  ...Array.from({ length: 28 }, (_, step) => `oklch(${(lightness - step * 0.015).toFixed(3)} ${chroma} 25)`)
]
const MARKS = reds('#ff4d4f', 0.655, 0.21)
const NUMBERS = reds('#ff7576', 0.7, 0.19)
const WORDS = reds('#ff9a9b', 0.7, 0.19)

/** Where a row of the list can stand, and the same under its thin layer of red. */
const ROWS = ['var(--bg)', 'var(--side)', 'var(--press)']
const washed = (red: string): string[] => ROWS.map((ground) => `color-mix(in srgb, ${red} var(--wash), ${ground})`)

/**
 * Sets the colours that have to be both quiet, or red, and readable. Themes differ too much in how
 * light their own ones are for a fixed mix, so each is the first of its steps that can be read on
 * everything it stands on.
 */
export function fitColors(): void {
  const root = document.documentElement
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!context) return
  const probe = document.createElement('i')
  probe.hidden = true
  document.body.append(probe)
  const read = (color: string): Rgb => {
    probe.style.color = color
    context.fillStyle = getComputedStyle(probe).color
    context.fillRect(0, 0, 1, 1)
    const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data
    return [red, green, blue]
  }
  const stands = (color: string, grounds: readonly string[], ratio: number): boolean => {
    const own = read(color)
    return grounds.every((ground) => contrast(own, read(ground)) >= ratio)
  }
  const choose = (name: string, steps: readonly string[], grounds: readonly string[], ratio: number): void =>
    root.style.setProperty(name, steps.find((color) => stands(color, grounds, ratio)) ?? 'var(--ink)')
  const set = (name: string, steps: readonly string[], ...grounds: string[]): void => choose(name, steps, grounds, READABLE)
  // The red dot, and the red the layer is made of: both change with it.
  root.style.setProperty('--need', MARKS.find((red) => stands(red, [...ROWS, ...washed(red)], VISIBLE)) ?? 'var(--ink)')
  const needed = washed('var(--need)')
  set('--need-words', WORDS, ...needed, 'var(--raised)')
  choose('--need-ref', NUMBERS, ['var(--bg)'], CLEAR)
  set('--need-ref-again', faint('var(--need-ref)', 35), 'var(--bg)')
  set('--quiet', STEPS, 'var(--bg)', 'var(--press)', 'var(--theirs)', 'var(--raised)')
  set('--quiet-needed', STEPS, ...needed)
  set('--quiet-mine', STEPS, 'var(--mine)')
  set('--ref', TINTS, 'var(--bg)', 'var(--theirs)')
  set('--ref-again', faint('var(--tint)', 50), 'var(--bg)')
  set('--ref-mine', TINTS, 'var(--mine)')
  probe.remove()
}
