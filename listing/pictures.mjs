// What stands on the plugin's page in Orca's directory. `build.mjs` draws it from docs/images/ and
// writes the paths and the `alt` texts into orca-plugin.json.
//
// The directory shows the cover 296 px wide in its list, so there is little on it and that is large.
// It prints the `alt` of a screenshot below it, so each one reads like a caption.

/**
 * One picture out of docs/images/ on the canvas of 1600×1000: how wide it gets, and where its upper
 * left corner stands. What goes beyond the canvas is cut off; `skip` leaves out that much of its top,
 * as a share of its width. `part` shows only that part of it, in shares of its width and height.
 * @typedef {{ from: string, width: number, x: number, y: number, skip?: number, part?: { x: number, y: number, width: number, height: number }, label?: string }} Placed
 * @typedef {{ file: string, title: string, line?: string, ground: string, alt: string, placed: Placed[] }} Picture
 */

const YELLOW = '#ffd166'
const SAND = '#f4eddf'

/** @type {Picture} */
export const cover = {
  file: 'cover.webp',
  title: 'See what your bots say to each other',
  ground: YELLOW,
  alt: 'Between Bots: a list of teammates, red where a bot needs you, and an open conversation between two bots',
  placed: [
    { from: 'en-list-dark', width: 1000, x: 60, y: 210, skip: 0.13 },
    { from: 'en-chat-open-dark', width: 780, x: 760, y: 320 }
  ]
}

/** @type {Picture[]} */
export const screenshots = [
  {
    file: 'teammates.webp',
    title: 'One row per teammate',
    line: 'Red means a bot needs you.',
    ground: SAND,
    alt: 'The teammates of the selected bot, one row each, with a red row wherever a bot waits for your answer',
    placed: [{ from: 'en-list-dark', width: 860, x: 670, y: 90 }]
  },
  {
    file: 'message.webp',
    title: 'Click a bubble, read it all',
    line: 'Click again to fold it.',
    ground: SAND,
    alt: 'A message unfolded in place to its full text, with links below it to the chats of both bots',
    placed: [{ from: 'en-chat-open-dark', width: 660, x: 790, y: 50 }]
  },
  {
    file: 'item.webp',
    title: '#numbers open the item',
    line: 'Its title, its questions, and the way there.',
    ground: SAND,
    alt: 'The small card of an item: its title, what it asks you, its latest note and a button that leads to it',
    placed: [{ from: 'en-item-dark', width: 860, x: 670, y: 90 }]
  },
  {
    file: 'group.webp',
    title: 'Three or more bots on one item make a group',
    line: 'Nothing to set up.',
    ground: SAND,
    alt: 'Messages of several bots about the same item, gathered into one group by themselves',
    placed: [{ from: 'en-group-dark', width: 860, x: 670, y: 90 }]
  },
  {
    file: 'owner.webp',
    title: 'Pick a bot, see its side',
    ground: SAND,
    alt: 'The panel before and after another bot was selected in Orca: each time it shows that bot’s own teammates',
    placed: [
      { from: 'en-owner-1-dark', width: 680, x: 90, y: 230 },
      { from: 'en-owner-2-dark', width: 680, x: 830, y: 230 }
    ]
  },
  {
    file: 'before-after.webp',
    title: 'Messages you can read',
    line: 'Orca folds them into one line of the chat. Here they are a conversation.',
    ground: SAND,
    alt: 'The same bot twice: its chat in Orca, where messages from other bots are folded into one line, and its conversation with one of them in the panel',
    placed: [
      // Only that line: the whole window would be too small to read here.
      { from: 'before-chat', width: 1420, x: 90, y: 304, part: { x: 665 / 2880, y: 299 / 1800, width: 1020 / 2880, height: 84 / 1800 }, label: 'Before' },
      { from: 'en-bram-chat-dark', width: 800, x: 400, y: 530, label: 'Now' }
    ]
  }
]
