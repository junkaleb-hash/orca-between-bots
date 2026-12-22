// Everything the panel itself says, in every language it speaks. Write each line as people write in
// a chat app in that language: short, and not word for word after the English one.
//
// `pnpm typecheck` refuses a line without one of the languages, or with other {slots} than its
// English one. To add a language, put it into `LANGUAGES` and `FORMS`, and go where that leads.

export const LANGUAGES = ['en', 'ja', 'zh'] as const
export type Language = (typeof LANGUAGES)[number]

/** The plural forms that `Intl.PluralRules` tells apart in each language. */
const FORMS = { en: ['one', 'other'], ja: ['other'], zh: ['other'] } as const satisfies Record<Language, readonly Intl.LDMLPluralRule[]>
type Forms<L extends Language> = Readonly<Record<(typeof FORMS)[L][number], string>>

/** One line, or one that depends on its `{count}`. */
type Entry = Readonly<Record<Language, string>> | { readonly [L in Language]: Forms<L> }

/** The names in braces in a line, or in any form of it. */
export type SlotsOf<Text> = Text extends `${string}{${infer Slot}}${infer Rest}` ? Slot | SlotsOf<Rest> : Text extends string ? never : SlotsOf<Text[keyof Text]>

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
type Checked<Table> = {
  readonly [Key in keyof Table]: {
    readonly [L in keyof Table[Key]]: L extends Language
      ? Same<SlotsOf<Table[Key][L]>, SlotsOf<Table[Key]['en' & keyof Table[Key]]>> extends true
        ? Table[Key][L]
        : { readonly 'needs the slots of the English line': SlotsOf<Table[Key]['en' & keyof Table[Key]]> }
      : never
  }
}
export const inAll = <const Table extends Readonly<Record<string, Entry>>>(table: Table & Checked<Table>): Table => table

export const WORDS = inAll({
  // --- who ---
  me: { en: 'Me', ja: '自分', zh: '我' },
  owner: { en: 'Owner', ja: 'オーナー', zh: '主人' },
  deletedBot: { en: 'Deleted bot', ja: '削除された Bot', zh: '已删除的 Bot' },
  /** Between names. */
  comma: { en: ', ', ja: '、', zh: '、' },
  /** After the names of a group; the space must not collapse. */
  total: { en: '\u00a0({count})', ja: '（{count}）', zh: '（{count}）' },
  onHost: { en: 'On {host}', ja: '{host} 上', zh: '在 {host} 上' },
  otherComputer: { en: 'the other computer', ja: 'もう一台のパソコン', zh: '另一台电脑' },
  /** For the reader of a screen: before what somebody said. */
  speaker: { en: '{who}:', ja: '{who}：', zh: '{who}：' },
  says: { en: '{who}: {words}', ja: '{who}：{words}', zh: '{who}：{words}' },

  // --- the list ---
  teammates: { en: 'Teammates', ja: '同僚', zh: '同事' },
  groups: { en: 'Groups', ja: 'グループ', zh: '群聊' },
  tabs: { en: 'Teammates and groups', ja: '同僚とグループ', zh: '同事和群聊' },
  teammatesOf: { en: '{name}’s teammates', ja: '{name}の同僚', zh: '{name} 的同事' },
  dot: { en: ', needs you', ja: '、要対応あり', zh: '，有等你定的' },
  loading: { en: 'Loading', ja: '読み込み中', zh: '正在读取' },
  hidden: {
    en: 'This bot is set to stay hidden. You can change that in the plugin’s settings.',
    ja: 'この Bot は表示しない設定です。プラグインの設定で変えられます。',
    zh: '这个 Bot 设成了不显示，可以在插件设置里改'
  },
  neverTalked: { en: '{name} hasn’t talked to another bot yet', ja: '{name}はまだ、ほかの Bot と話していません', zh: '{name} 还没有和别的 Bot 说过话' },
  neverAlone: {
    en: '{name} hasn’t talked to another bot one on one yet',
    ja: '{name}はまだ、ほかの Bot と一対一で話していません',
    zh: '{name} 还没有和别的 Bot 单独说过话'
  },
  onlyHere: {
    en: 'These are only its chats with bots on this computer. Its chats with other bots on {host} are over there.',
    ja: 'ここに出るのは、このパソコンの Bot とのやり取りだけです。{host} にいるほかの Bot とのやり取りは、そちらで見られます。',
    zh: '这里只有它和这台电脑上的 Bot 说的话。它和 {host} 上其他 Bot 的往来，要去那台机器上看。'
  },

  // --- what waits ---
  needsYou: { en: 'Needs you', ja: '要対応', zh: '等你定' },
  needsYouFor: { en: 'Needs you: {words}', ja: '要対応：{words}', zh: '等你定：{words}' },
  /** After the number of an item, for the reader of a screen. */
  andNeedsYou: { en: ', needs you', ja: '、要対応', zh: '，等你定' },
  iOwe: { en: 'I owe a reply', ja: '未返信', zh: '我还没回' },
  iNeverReplied: { en: 'I didn’t reply', ja: '返信せず', zh: '我没回' },
  noReplyYet: { en: 'No reply yet', ja: '返信待ち', zh: '等对方回' },
  noReply: { en: 'No reply', ja: '返信なし', zh: '对方没回' },
  waitingFor: { en: 'Waiting for {name}', ja: '{name}の返信待ち', zh: '等 {name} 回' },
  neverReplied: { en: '{name} didn’t reply', ja: '{name}は返信なし', zh: '{name} 没回' },

  // --- a line without words of its own ---
  untitled: { en: '(no subject)', ja: '（件名なし）', zh: '（无标题）' },
  empty: { en: '(no text)', ja: '（本文なし）', zh: '（没有文字）' },
  code: { en: 'Pasted some code', ja: 'コードを貼りました', zh: '贴了一段代码' },
  patch: { en: 'Pasted a diff', ja: '差分を貼りました', zh: '贴了一段改动' },
  image: { en: '[Image] {name}', ja: '[画像] {name}', zh: '[图片] {name}' },
  titled: { en: '{subject}: {words}', ja: '{subject}：{words}', zh: '{subject}：{words}' },
  relayed: { en: '{who} said: {words}', ja: '{who}の発言：{words}', zh: '{who} 说：{words}' },
  relayedBy: { en: '{who} said ({by}): {words}', ja: '{who}の発言（{by}）：{words}', zh: '{who} 说（{by}）：{words}' },
  textOnHost: { en: 'The text is on {host}', ja: '本文は {host} にあります', zh: '原文在 {host}' },
  textGone: { en: 'The text is gone', ja: '本文はもう残っていません', zh: '原文已经不在了' },
  repliedOnHost: { en: 'Replied. The text is on {host}', ja: '返信あり。本文は {host} にあります', zh: '回了，原文在 {host}' },
  repliedGone: { en: 'Replied. The text is gone', ja: '返信あり。本文はもう残っていません', zh: '回了，原文已经不在了' },
  repliedTo: { en: 'Replied to “{line}”', ja: '「{line}」に返信', zh: '回了「{line}」' },

  // --- a conversation ---
  back: { en: 'Back', ja: '戻る', zh: '返回' },
  group: { en: 'Group: {title}', ja: 'グループ：{title}', zh: '群聊：{title}' },
  chatOf: { en: '{name}’s chat', ja: '{name}のチャット', zh: '{name}的聊天' },
  openThat: { en: 'Open {chat}', ja: '{chat}を開く', zh: '打开{chat}' },
  lastWeek: {
    en: { one: '{count} message in the last 7 days', other: '{count} messages in the last 7 days' },
    ja: { other: '直近7日間 {count}件' },
    zh: { other: '近 7 天 {count} 次' }
  },
  startsHere: { en: 'Start of chat · {time}', ja: 'ここから · {time}', zh: '从这里开始 · {time}' },
  justNow: { en: 'Just now', ja: 'たった今', zh: '刚刚' },
  newMessages: { en: 'New messages', ja: '新着あり', zh: '有新往来' },
  notRead: { en: 'Couldn’t load this chat', ja: 'やり取りを読み込めませんでした', zh: '这段往来没读出来' },
  olderNotRead: { en: 'Couldn’t load earlier messages', ja: 'これより前を読み込めませんでした', zh: '更早的没取到' },
  tryAgain: { en: 'Try again', ja: 'もう一度', zh: '再试一次' },
  toLetter: { en: 'Go to the message:', ja: '元のメッセージへ：', zh: '看原信：' },
  letterNotFound: { en: 'Can’t find that message now', ja: 'そのメッセージが見つかりません', zh: '那封信现在找不到' },
  gettingText: { en: 'Getting the text…', ja: '本文を取得しています…', zh: '正在取原文…' },
  gettingTextFrom: { en: 'Getting the text from {host}…', ja: '{host} から本文を取得しています…', zh: '正在从 {host} 取原文…' },
  gettingFrom: { en: 'Getting it from {host}…', ja: '{host} から取得しています…', zh: '正在从 {host} 取…' },
  textNotRead: { en: 'Couldn’t get the text', ja: '本文を取得できませんでした', zh: '原文没取到' },
  thisTextGone: { en: 'The text of this one is gone', ja: 'このメッセージの本文はもう残っていません', zh: '这封的原文已经不在了' },
  chatElsewhere: { en: 'That chat isn’t on this computer', ja: 'そのチャットはこのパソコンにはありません', zh: '那个聊天不在这台电脑上' },
  hostAway: { en: 'Can’t reach {host} right now', ja: '今は {host} につながりません', zh: '{host} 现在连不上' },
  lineAway: { en: '{line}, can’t reach it right now', ja: '{line}。今はつながりません', zh: '{line}，现在连不上' },
  chat: { en: 'Chat', ja: 'チャット', zh: '聊天' },
  openChat: { en: 'Open chat {id}', ja: 'チャット {id} を開く', zh: '打开聊天 {id}' },
  chatOpening: { en: 'Opening', ja: '開いています', zh: '正在打开' },
  chatNotOpened: { en: 'Couldn’t open', ja: '開けませんでした', zh: '没能打开' },
  done: { en: 'Done', ja: '完了', zh: '已完成' },
  notDone: { en: 'Not done', ja: '未完了', zh: '未完成' },

  // --- an item: a card on Orca's board ---
  /** Before a number inside a letter, instead of `item:`. */
  itemLead: { en: 'item ', ja: 'アイテム ', zh: '卡 ' },
  itemNumber: { en: 'Item {number}', ja: 'アイテム {number}', zh: '{number} 号事项' },
  andOnHost: { en: ', on {host}', ja: '、{host} 上', zh: '，在 {host} 上' },
  toItem: { en: 'Open item', ja: 'アイテムを開く', zh: '去这个事项' },
  toAnswer: { en: 'Answer', ja: '回答する', zh: '去回答' },
  toGroup: {
    en: { one: 'Open group, {count} bot', other: 'Open group, {count} bots' },
    ja: { other: 'グループを見る（{count} 体）' },
    zh: { other: '进群看，{count} 个 Bot' }
  },
  itemHasNoChat: { en: 'This item has no chat to open', ja: 'このアイテムには開けるチャットがありません', zh: '这个事项没有能打开的聊天' },
  botNotFound: { en: 'Can’t find this bot on {host} right now', ja: '今は {host} にこの Bot が見つかりません', zh: '暂时找不到 {host} 上的这只 Bot' },
  opening: { en: 'Opening…', ja: '開いています…', zh: '正在打开…' },
  opened: { en: 'Opened', ja: '開きました', zh: '已打开' },
  notOpened: { en: 'Couldn’t open, try again', ja: '開けませんでした。もう一度', zh: '没能打开，再试一次' },

  // --- instead of the whole panel ---
  nothingYet: {
    en: 'No bots have talked to each other yet. When they do, you’ll see it here.',
    ja: 'Bot 同士のやり取りはまだありません。始まるとここに出ます。',
    zh: 'Bot 之间还没有说过话，有了就会出现在这里'
  },
  noAnswer: { en: 'The plugin isn’t answering', ja: 'プラグインが応答しません', zh: '后台没有回应' },
  maybeOld: { en: 'The plugin isn’t answering, so this may be out of date', ja: 'プラグインが応答しません。下の内容は最新ではないかもしれません', zh: '后台没有回应，下面可能不是最新的' },
  not_found: { en: 'Couldn’t find Orca’s chats, so there is nothing to show yet', ja: 'Orca のチャットのデータが見つからず、まだ何も出せません', zh: '没找到 Orca 的聊天数据，暂时没有东西可看' },
  format_changed: { en: 'An Orca update changed how it keeps its data. This panel needs an update too.', ja: 'Orca の更新でデータの形式が変わりました。このパネルも更新が必要です。', zh: 'Orca 更新后换了数据格式，这个面板要跟着改' },
  read_failed: { en: 'Couldn’t read Orca’s data just now', ja: '今は Orca のデータを読めません', zh: 'Orca 的数据这会儿读不出来' }
})
