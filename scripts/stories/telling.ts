// What a language has to tell so that the preview can speak it. Who wrote when, and what became of
// it, is the same in all of them and stands in fixtures.ts.

/** A letter has a subject and a text; an answer or a post only has its text. */
export type Said = string | readonly [subject: string, body: string]

export const JUNIPER = 'd3a7f5c2-19e4-4b68-8d0a-6c2f7e91b345'
/** Chats on this computer, by bot. */
export const CHATS = {
  qinghe: '67161b20-3c4d-4e8f-9a01-b2c3d4e5f607',
  shiliu: '1f0a7c52-88d1-4b36-a4f7-0c9e2d6b5a13',
  modou: 'c4e29d83-5b7a-4f10-8e62-91d3f7a0b4c8',
  yunque: '9b3d6e14-02fa-47c9-b58d-6a7e1c0f2d35',
  [JUNIPER]: 'e85c0f47-a1b6-4d92-83ce-2f4b9d7a6015',
  haita: '30d7b9a6-6e4f-4c21-97b8-d5a1e3f08c7b',
  moss: '5e91c3d7-4a0b-4862-ad5f-b3f6809e7c21',
  fern: 'a26f4b08-9d3c-4e75-b160-7c8d5e2f1a94',
  lead: 'f1c80e52-7b36-4d19-9ea4-08d5b7c2a361'
} as const
/** A chat that nobody here has any more. */
export const OLD_CHAT = '7d20e6f1-58c3-4b9a-8f04-e1a6c2d97b30'

export type BotId =
  | 'qinghe' | 'shiliu' | 'yunque' | 'modou' | typeof JUNIPER | 'haita' | 'captain' | 'yantai' | 'lead' | 'moss' | 'fern' | 'huanpen'
  | 'xiaoman1' | 'xiaoman2' | 'dengta' | 'xinge' | 'longest' | 'xinmiao' | 'dukou' | 'fengling'
export type CardId = 'startup' | 'release' | 'soil' | 'push' | 'database' | 'cert' | 'probe' | 'disk' | 'thumbs' | 'skipped' | 'letters' | 'icon' | 'extreme'
export type StoryId =
  | 'main' | 'sketch' | 'watch' | 'wording' | 'store' | 'support' | 'library' | 'server' | 'migration' | 'crash' | 'moss' | 'fern' | 'cert'
  | 'refund' | 'letters' | 'names' | 'icons' | 'repot' | 'retention' | 'leaf' | 'disk' | 'three' | 'five'

/** The latest words on a card, and what it asks; one with questions but without words asks without words. */
type Standing = { readonly note: string | null; readonly questions: readonly string[] }

export type Telling = {
  readonly bots: Readonly<Record<BotId, string>>
  readonly cards: Readonly<Record<CardId, string>>
  readonly standing: Readonly<Record<Exclude<CardId, 'soil' | 'letters'>, Standing>>
  /** What a card says once the owner has answered it. */
  readonly answered: string
  /** One line for each that fixtures.ts has for the story, in the same order. */
  readonly stories: Readonly<Record<StoryId, readonly Said[]>>
  /** Five weeks of daily work: what is asked about a part of the app, and the answer. */
  readonly routine: {
    readonly parts: readonly string[]
    readonly exchanges: readonly (readonly [subject: (part: string) => string, answer: string])[]
    readonly context: string
    /** The one of them that is about the card `icon`. */
    readonly icon: string
  }
  /** Ten bots on one card. */
  readonly crowd: { readonly ask: Said; readonly done: string; readonly promise: string }
  /** Letters that arrive one after another in the preview's `live` mode. */
  readonly incoming: readonly [closing: string, leaf: Said, opened: Said]
}
