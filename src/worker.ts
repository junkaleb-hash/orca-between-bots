// The plugin's worker: answers the panel's requests in protocol.ts from Orca's own data, read-only.
import type { OrcaWorkerApi } from 'orca/worker'
import type { Line, MessageText } from './protocol.ts'
import { createAwayAsking, type Holder } from './data/away-asking.ts'
import { createAwayBoard } from './data/away-board.ts'
import { createBoard, type BoardCard } from './data/board.ts'
import { readCard } from './data/card.ts'
import type { Item, Thread } from './data/conversations.ts'
import { digest } from './data/digest.ts'
import { realEnvironment, type Environment } from './data/environment.ts'
import { messageOf, RequestError } from './data/errors.ts'
import { createHomes } from './data/homes.ts'
import { createMailroom, type Snapshot } from './data/mailroom.ts'
import { awaited, toConversation, toMessage } from './data/messages.ts'
import { ownerName } from './data/names.ts'
import { readPicture } from './data/pictures.ts'
import { OrcaError, UNREACHABLE } from './data/orca-cli.ts'
import { createRemoteTexts, mailboxKey } from './data/remote.ts'
import { createRoster } from './data/roster.ts'
import { createWaiters } from './data/watch.ts'

const MAX_PAGE = 400
const MAX_BRIEFS = 100

export function start(orca: OrcaWorkerApi, env: Environment): void {
  const log = (message: string) => orca.log(message)
  const homes = createHomes(async () => (await orca.host.call('workspace.list')).workspaces, env.now, log)
  const maySsh = async () => (await orca.settings.get('fetchPairedBotAvatarsViaSsh')) === true
  const roster = createRoster(env, maySsh, () => recheck(), log)
  const awayBoard = createAwayBoard(env, roster, () => recheck(), log)
  const mailroom = createMailroom(env, roster, createBoard(env.itemsDb), awayBoard, homes, async () => {
    const names = await orca.settings.get('hiddenBots')
    return typeof names === 'string' ? names : ''
  })
  const remote = createRemoteTexts(env.runOrca)
  const awayAsking = createAwayAsking(env, () => recheck(), log)
  /** The cards of these messages that wait for the owner, the one that asked last first. */
  const askingIn = ({ cards, asking }: Snapshot): (readonly [id: string, question: Line | null])[] =>
    [...asking, ...awayAsking.cards()]
      .filter(([id]) => cards.has(id))
      .sort(([a, one], [b, other]) => other.at - one.at || (a < b ? -1 : 1))
      .map(([id, { question }]) => [id, question])
  const revisionOf = (snapshot: Snapshot): string => digest([snapshot.revision, remote.revision(), ownerName(env.username), askingIn(snapshot)])
  /** Whose cards on paired computers these messages are about. */
  const holdersIn = ({ cards }: Snapshot): Holder[] => {
    const owners = new Map([...cards.values()].flatMap(({ host, owner }) => (host === null ? [] : [[owner, host] as const])))
    return [...owners].flatMap(([owner, host]) => {
      const bot = roster.botsOn(host).find(({ key }) => key === owner)
      return bot && !bot.name.startsWith('-') ? [{ host, id: bot.id, name: bot.name }] : []
    })
  }
  /** What the waiting panels were last told of. */
  let told: { readonly snapshot: Snapshot; readonly revision: string } | null = null
  // Only asked for while a panel waits, which is also the only time to look at other computers.
  const whileWaiting = (snapshot: Snapshot): string => {
    // The panel may have left while this was read.
    if (waiters.isWaiting()) {
      const remotes = [...snapshot.remotes.values()]
      roster.refresh(remotes, (name) => snapshot.hidden.bot(null, name))
      awayBoard.refresh(remotes, snapshot.isHiddenBot)
      awayAsking.follow(holdersIn(snapshot))
    }
    told = { snapshot, revision: revisionOf(snapshot) }
    return told.revision
  }
  const waiters = createWaiters(
    env,
    async () => whileWaiting(await mailroom.current()),
    async () => {
      const snapshot = await mailroom.currentIfNewMail(told?.snapshot ?? null)
      if (snapshot) return whileWaiting(snapshot)
      // What a paired computer said may have become too old, as when this one was asleep.
      return told && revisionOf(told.snapshot) !== told.revision ? whileWaiting(told.snapshot) : null
    },
    () => awayAsking.stop(),
    log
  )
  const recheck = () => {
    waiters.recheck().catch((error: unknown) => orca.log(`recheck failed: ${messageOf(error)}`))
  }

  async function findThread(id: string): Promise<Thread> {
    const { threads, topics, problem } = await mailroom.current()
    if (problem) throw new RequestError('unavailable', problem.detail)
    const thread = threads.find((one) => one.id === id) ?? topics.find((one) => one.id === id)
    if (!thread) throw new RequestError('not_found', 'no such conversation')
    return thread
  }
  async function findItem(conversation: string, message: string): Promise<Item> {
    const item = (await findThread(conversation)).items.find(({ id }) => id === message)
    if (!item) throw new RequestError('not_found', 'no such message')
    return item
  }
  async function findCard(id: string): Promise<{ card: BoardCard; snapshot: Snapshot }> {
    const snapshot = await mailroom.current()
    if (snapshot.problem) throw new RequestError('unavailable', snapshot.problem.detail)
    const card = snapshot.cards.get(id)
    if (!card) throw new RequestError('not_found', 'no message is about that item')
    return { card, snapshot }
  }
  type Place =
    | { readonly host: null; readonly chat: string; readonly bot: string }
    /** `home` is what Orca's sidebar here has for the bot; without a chat of its own, that has to do. */
    | { readonly host: string; readonly chat: string | null; readonly bot: string; readonly home: string }
  /** Where a card can be answered; null when nothing here leads to it. No snapshot has the cards of hidden bots. */
  function placeOf({ host, chat, owner }: BoardCard, { registry }: Snapshot): Place | null {
    if (host === null) {
      const bot = registry.byId.get(owner)
      return chat !== null && bot && !bot.name.startsWith('-') ? { host, chat, bot: bot.name } : null
    }
    const bot = roster.botsOn(host).find(({ key }) => key === owner)
    return bot && bot.home !== null && !bot.name.startsWith('-') ? { host, chat, bot: bot.name, home: bot.home } : null
  }
  async function findPlace(id: string): Promise<Place> {
    const { card, snapshot } = await findCard(id)
    const place = placeOf(card, snapshot)
    if (!place) throw new Error('nothing here leads to that item')
    return place
  }
  const openChat = (chat: string, bot: string, host: string | null = null, signal?: AbortSignal) =>
    env.runOrca(['bot', 'chats', 'open', chat, '--bot', bot, '--focus', ...(host === null ? [] : ['--environment', host]), '--json'], signal)
  /** Makes a chat the current one on its own computer. Without that, its bot can still be shown. */
  async function bringUp(chat: string, bot: string, host: string): Promise<void> {
    const late = AbortSignal.timeout(env.showMs)
    try {
      await openChat(chat, bot, host, late)
    } catch (error) {
      if (error instanceof OrcaError && error.code === UNREACHABLE) throw new RequestError('remote_unreachable', `${host}: ${error.message}`)
      log(`chat on ${host} not shown: ${late.aborted ? 'no answer in time' : messageOf(error)}`)
    }
  }
  function bodyOf({ source }: Item): MessageText['body'] {
    if (source.in === 'mail') return mailroom.text(source.seq)
    if (source.in === 'remote') return remote.get(source.ref)?.body ?? null
    return source.in === 'memory' ? source.body : null
  }
  async function openableChats(item: Item): Promise<MessageText['chats']> {
    const { registry } = await mailroom.current()
    return item.chats.filter(({ bot }) => registry.byId.has(bot))
  }

  orca.settings.onDidChange(({ key }) => {
    if (key === 'fetchPairedBotAvatarsViaSsh') roster.restart()
    if (key === 'fetchPairedBotAvatarsViaSsh' || key === 'hiddenBots') recheck()
  })

  orca.panels.handle('conversations.list', async () => {
    const snapshot = await mailroom.current()
    const asking = askingIn(snapshot)
    const asks = asking.map(([id]) => id)
    return {
      revision: revisionOf(snapshot),
      owner: ownerName(env.username),
      homes: Object.fromEntries(snapshot.homes),
      bots: Object.fromEntries(snapshot.bots),
      conversations: snapshot.threads.map((thread) => toConversation(thread, snapshot.briefs, remote, asks)),
      topics: snapshot.topics.map((topic) => ({ ...toConversation(topic, snapshot.briefs, remote, asks), card: topic.card })),
      asking: Object.fromEntries(asking),
      problem: snapshot.problem
    }
  })

  orca.panels.handle('conversations.wait', async ({ since }, { signal }) => ({ revision: await waiters.wait(since, signal) }))

  orca.panels.handle('conversation.read', async ({ id, before, limit }) => {
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE) throw new RequestError('invalid_params', `limit must be 1 to ${MAX_PAGE}`)
    const { items } = await findThread(id)
    const end = before === null ? items.length : items.findIndex((item) => item.id === before)
    if (end < 0) throw new RequestError('not_found', 'no such message')
    const page = items.slice(Math.max(0, end - limit), end)
    const briefs = mailroom.briefs(page)
    return { messages: page.map((item) => toMessage(item, briefs, remote)), hasOlder: end > limit }
  })

  orca.panels.handle('conversation.count', async ({ id, since }) => ({ count: (await findThread(id)).items.filter(({ at }) => at >= since).length }))

  orca.panels.handle('conversation.fetchBriefs', async ({ id, messages }, { signal }) => {
    if (messages.length > MAX_BRIEFS) throw new RequestError('invalid_params', `at most ${MAX_BRIEFS} messages at once`)
    const wanted = new Set(messages)
    const { items } = await findThread(id)
    const refs = items.flatMap((item) => (item.subject === null ? (awaited(item, remote) ?? []) : []))
    const boxes = new Set(
      items.flatMap((item) => {
        const ref = wanted.has(item.id) && item.subject === null ? awaited(item, remote) : null
        return ref ? [mailboxKey(ref.mailbox)] : []
      })
    )
    if (boxes.size > 0) {
      // One look into a mailbox answers for everything this conversation has in it.
      await remote.fetch(refs.filter((ref) => boxes.has(mailboxKey(ref.mailbox))), signal)
      recheck()
    }
    // Look them up again: the mail or the hidden bots may have changed meanwhile.
    const now = (await findThread(id)).items.filter((item) => wanted.has(item.id))
    const briefs = mailroom.briefs(now)
    return { messages: now.map((item) => toMessage(item, briefs, remote)) }
  })

  orca.panels.handle('message.read', async ({ conversation, message }, { signal }) => {
    let item = await findItem(conversation, message)
    const ref = awaited(item, remote)
    if (ref) {
      await remote.fetch([ref], signal)
      recheck()
      item = await findItem(conversation, message)
      if (awaited(item, remote)) throw new RequestError('remote_unreachable', `${ref.mailbox.host} does not have this one yet`)
    }
    return { body: bodyOf(item), chats: await openableChats(item) }
  })

  orca.panels.handle('avatar.get', async ({ bot }) => {
    const { registry, hidden, remotes } = await mailroom.current()
    const local = registry.byId.get(bot)
    if (local && hidden.bot(local.id, local.name)) return null
    const picture = (local ?? remotes.get(bot))?.picture
    return picture ? readPicture(picture) : null
  })

  orca.panels.handle('card.read', async ({ card: id }, { signal }) => {
    const { card, snapshot: before } = await findCard(id)
    const { host, number } = card
    const failed = (error: unknown) => {
      throw host === null ? new RequestError('unavailable', messageOf(error)) : new RequestError('remote_unreachable', `${host}: ${messageOf(error)}`)
    }
    const show = (after: string | null) =>
      env.runOrca(['bot', 'item', 'show', String(number), ...(after === null ? [] : ['--after', after]), ...(host === null ? [] : ['--environment', host]), '--json'], signal)
    const shown = await readCard(show, ownerName(env.username), (bot) => before.isHiddenBot(host, bot)).catch(failed)
    // Look it up again: it may have gone to a hidden bot meanwhile.
    const { card: now, snapshot } = await findCard(id)
    const { owner, note, questions } = shown((bot) => snapshot.isHiddenBot(host, bot))
    if (owner !== null && snapshot.isHiddenBot(host, owner)) throw new RequestError('not_found', 'no message is about that item')
    return { note, questions, canOpen: placeOf(now, snapshot) !== null }
  })

  orca.panels.handle('card.open', async ({ card: id }) => {
    try {
      const place = await findPlace(id)
      if (place.host === null) {
        await openChat(place.chat, place.bot)
        return { ok: true } as const
      }
      if (place.chat !== null) await bringUp(place.chat, place.bot, place.host)
      // Look it up again: it may have gone to a hidden bot meanwhile.
      const now = await findPlace(id)
      if (now.host === null) throw new Error('that item has moved')
      await orca.host.call('workspace.open', { workspaceId: now.home })
      return { ok: true } as const
    } catch (error) {
      if (error instanceof RequestError && error.code === 'remote_unreachable') throw error
      throw new RequestError('open_failed', messageOf(error))
    }
  })

  orca.panels.handle('chat.open', async ({ conversation, message, chat }) => {
    try {
      const { chats } = await findItem(conversation, message)
      const owner = chats.find(({ id }) => id === chat)?.bot
      if (!owner) throw new Error('that message has no such chat')
      const bot = (await mailroom.current()).registry.byId.get(owner)
      if (!bot) throw new Error('that bot is gone')
      if (bot.name.startsWith('-')) throw new Error(`not a name for a command: ${bot.name}`)
      await openChat(chat, bot.name)
      return { ok: true } as const
    } catch (error) {
      throw new RequestError('open_failed', messageOf(error))
    }
  })
}

export default function activate(orca: OrcaWorkerApi): void {
  start(orca, realEnvironment())
}
