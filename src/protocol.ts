// The panel <-> worker contract, declared once: src/panel/ and src/worker.ts both read it.
// Times are epoch milliseconds. Everything here is plain JSON. The worker knows no language: whatever
// it hands over as text was written by somebody, and the panel says the rest in the reader's own.

/** What stands where there are no words to show. */
export type Wordless =
  /** A letter without a subject, a message without a text, or one that is nothing but pasted code or a patch. */
  | { readonly type: 'untitled' | 'empty' | 'code' | 'patch' }
  /** A post of pictures and nothing else; a picture without a name has an empty one. */
  | { readonly type: 'images'; readonly names: readonly string[] }

/** One plain-text line as it was written, or what there is instead. */
export type Line = string | Wordless

/** Two letters of one sender with the same subject: how each begins tells them apart. */
export type Titled = { readonly type: 'titled'; readonly subject: Line; readonly words: Line }

/** What a bot passes on from the computer's owner; `by` is what it says about how that came to it. */
export type Relayed = { readonly type: 'relayed'; readonly by: string | null; readonly words: string }

/** One bot for good, through every rename. `<bot id>` for a bot on this computer, otherwise opaque. */
export type BotKey = string

export type Bot = {
  /**
   * Current display name without a trailing parenthetical: "Fern (Alpha)" is "Fern". Where several bots
   * would read the same, the only one that exists on this computer keeps the short name and the
   * others get their whole names; all of them do when there is no such one.
   */
  readonly name: string
  /** Name of the paired computer the bot lives on; null for this computer. */
  readonly host: string | null
  /**
   * Changes when the picture changes. Null only for a bot that has none or is gone, or whose
   * computer never answered yet; the panel then draws a monogram.
   */
  readonly avatarVersion: string | null
}

/** A card on the board of work ("Items") of this computer or a paired one. */
export type CardRef = {
  /** Opaque. The number is not enough: each computer counts its own cards. */
  readonly id: string
  readonly number: number
  /** Name of the paired computer whose card it is; null for this computer's. */
  readonly host: string | null
  /** One plain-text line. */
  readonly title: string
}

export type Card = {
  /** The first sentence of the latest thing a bot said on it. Null before that. */
  readonly note: Line | Relayed | null
  /** What it is asking the computer's owner right now, one plain-text line each; empty when it asks nothing. */
  readonly questions: readonly string[]
  /** Whether `card.open` can lead to it, on whichever computer it is. */
  readonly canOpen: boolean
}

export type Message = {
  /** Unique across all conversations and stable across refreshes. */
  readonly id: string
  /** Null for the computer's owner, who speaks only in group chats. */
  readonly from: BotKey | null
  /** Null for a `post`, which is for everyone in the group chat. */
  readonly to: BotKey | null
  /** `post` is anything said in a group chat. */
  readonly kind: 'question' | 'handoff' | 'reply' | 'post'
  /**
   * A letter's subject, or the first sentence of a reply or post. Null while the text is only on a
   * paired computer, or gone.
   */
  readonly brief: Line | Titled | null
  readonly at: number
  /** What a `reply` answers. */
  readonly replyTo: { readonly id: string; readonly brief: Line } | null
  /**
   * The card it is about; a letter and its replies always have the same one. Null when that is not
   * certain, as a wrong card is worse than none.
   */
  readonly card: CardRef | null
  /** Only on a `question` without an answer: its recipient is still at it, or finished without one. */
  readonly pending: 'waiting' | 'unanswered' | null
  /** Where the whole text is. `remote`: on `Conversation.host`. `lost`: no computer has it any more. */
  readonly text: 'here' | 'remote' | 'lost'
}

/**
 * Who takes part is what makes a conversation: one set of bots has exactly one, whatever the
 * chats, the subjects and who wrote first. A group chat's set is all of its bots.
 */
export type Conversation = {
  /** Made from the set of members alone; a topic's, from its card alone. */
  readonly id: string
  /** Sorted, so that the order says nothing. */
  readonly members: readonly BotKey[]
  readonly last: Message
  readonly count: number
  /** Members who are still at a question somebody asked them here, however long ago that was. */
  readonly waitingFor: readonly BotKey[]
  /** Those of `ConversationList.asking` that any of its messages is about, the one that asked last first. */
  readonly asking: readonly string[]
  /** The paired computer that has this conversation's `remote` texts; null when there is none. */
  readonly host: string | null
}

/**
 * What three or more bots wrote about one card: a group chat that nobody had to set up. Its messages
 * are all in their own conversations too. Members are those who wrote or were written to.
 */
export type Topic = Conversation & { readonly card: CardRef }

export type ConversationList = {
  /** Opaque; changes whenever any conversation, topic, message, bot or asking card would. */
  readonly revision: string
  /** Every member of `conversations`, and every bot in `homes` even if it never wrote to anyone. */
  readonly bots: Readonly<Record<BotKey, Bot>>
  /**
   * Whose workspace is whose: the ids Orca gives for the workspace selected in its sidebar. The
   * panel is always one bot's own messenger, and this is how it knows whose. Null for a bot that
   * the `hiddenBots` setting keeps out. No entry for a workspace that is not a bot's.
   */
  readonly homes: Readonly<Record<string, BotKey | null>>
  /** What to call the computer's owner, whose messages have `from: null`; null when their name is not known. */
  readonly owner: string | null
  /** Everyone's, the one with the newest message first; a panel shows those its bot is a member of. */
  readonly conversations: readonly Conversation[]
  /** The one with the newest message first; a panel shows those its bot is a member of. */
  readonly topics: readonly Topic[]
  /**
   * The cards of these messages that wait for the computer's owner now ("Needs you"), by
   * `CardRef.id`, with the first thing each asks; null when it asks without words. One on a paired
   * computer is only here while that computer has just said so: not knowing is the same as not asking.
   */
  readonly asking: Readonly<Record<string, Line | null>>
  /**
   * Set when Orca's data cannot be read; there are then no conversations, topics or cards. `detail`
   * is for whoever looks into it: the file, and what is wrong there.
   */
  readonly problem: { readonly code: 'not_found' | 'format_changed' | 'read_failed'; readonly detail: string } | null
}

export type MessagePage = {
  /** Oldest first. */
  readonly messages: readonly Message[]
  readonly hasOlder: boolean
}

export type MessageText = {
  /** Markdown as it was written, or the pictures that are all there is; null when no computer has it any more. */
  readonly body: string | Extract<Wordless, { type: 'images' }> | null
  /** Chats on this computer that can be opened, the one where the work happened first. */
  readonly chats: readonly { readonly id: string; readonly bot: BotKey }[]
}

declare module 'orca' {
  /** Wherever a conversation's id goes in, a topic's does too. */
  interface PluginRequests {
    'conversations.list': { input: Record<string, never>; output: ConversationList }
    /**
     * Resolves when the revision is no longer `since`, or after about 110 s with the same one.
     * Pending calls are the worker's only reason to watch: no open panel, no work at all.
     */
    'conversations.wait': { input: { since: string }; output: { revision: string } }
    /**
     * The newest `limit` (1..400) messages, or those just before the message `before`. Local data
     * only, so it answers at once. Rejects with `not_found` for an unknown conversation or `before`.
     */
    'conversation.read': { input: { id: string; before: string | null; limit: number }; output: MessagePage }
    /**
     * How many messages there are since then, on pages that were never read too. The panel says since
     * when, as its days are the ones the reader sees. Rejects with `not_found`.
     */
    'conversation.count': { input: { id: string; since: number }; output: { count: number } }
    /**
     * Gets the briefs that `conversation.read` left null because the text is `remote`, for up to
     * 100 messages. Answers with those messages as they are now. Rejects with `remote_unreachable`.
     */
    'conversation.fetchBriefs': { input: { id: string; messages: readonly string[] }; output: { messages: readonly Message[] } }
    /**
     * One message's whole text. At once for a text that is here; a `remote` one is fetched from the
     * paired computer first. Rejects with `not_found` or `remote_unreachable`.
     */
    'message.read': { input: { conversation: string; message: string }; output: MessageText }
    /**
     * The bot's picture as Orca has it, up to 512 px; null when it has none. A built-in mascot is
     * see-through and stands on `tile`, a CSS colour; `tile` is null for an uploaded picture.
     */
    'avatar.get': { input: { bot: BotKey }; output: { version: string; dataUrl: string; tile: string | null } | null }
    /**
     * How a card that some message has stands now, by `CardRef.id`. Rejects with `not_found`, or
     * `remote_unreachable` for a paired computer's.
     */
    'card.read': { input: { card: string }; output: Card }
    /**
     * Shows the card's own chat in Orca, where its question can be answered. For a paired computer's
     * card that is at least its bot, as clicking it in the sidebar does. Rejects with `open_failed`,
     * or `remote_unreachable` when that computer does not answer.
     */
    'card.open': { input: { card: string }; output: { ok: true } }
    /** Shows a chat from that message's `MessageText.chats` in Orca. Rejects with `open_failed`. */
    'chat.open': { input: { conversation: string; message: string; chat: string }; output: { ok: true } }
  }
}
