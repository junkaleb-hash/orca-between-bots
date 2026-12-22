import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { ConversationList } from '../protocol.ts'
import { HOST, minute, told, World, type Chat, type CloudBot, type Person, type Worker } from './fixture.ts'
import { fetchBots, parseBots, sshArguments } from './ssh.ts'

const chatId = (n: number) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`
const from = (n: number) => `orca_session_id:${chatId(n)}`
const called = (name: string): Person => ({ id: 'only the paired computer knows', name })
const PNG = new Uint8Array([1, 2, 3])
const hour = 60 * 60_000
const VISIT = ['environments', `ssh ${HOST}`, `homes ${HOST}`]
const visit = (ssh: boolean) => (ssh ? VISIT : ['environments', `list ${HOST}`, `homes ${HOST}`])

/** What does not depend on pictures works the same without `ssh`. */
function eitherWay(title: string, run: (t: TestContext, ssh: boolean) => Promise<void>): void {
  for (const ssh of [true, false]) test(`${title}, ${ssh ? 'with' : 'without'} ssh`, (t) => run(t, ssh))
}

type Scene = { w: World; here: Chat; worker: Worker }
function scene(t: TestContext, bots: readonly CloudBot[], ssh = true): Scene {
  const w = new World()
  w.ssh = ssh
  t.after(() => w.close())
  w.clouds.set(HOST, bots)
  return { w, here: w.chat(w.bot('青石')), worker: w.open({ waitMs: 60 }) }
}
const list = (worker: Worker): Promise<ConversationList> => worker.request('conversations.list', {})
/** Looks, waits as an open panel does, and looks again. */
async function watch(worker: Worker): Promise<{ changed: boolean; answer: ConversationList }> {
  const { revision } = await list(worker)
  const next = await worker.request('conversations.wait', { since: revision })
  return { changed: next.revision !== revision, answer: await list(worker) }
}
const away = ({ bots }: ConversationList) => Object.entries(bots).filter(([, bot]) => bot.host !== null)
/** Name, picture and tile of every bot on a paired computer. */
async function faces(worker: Worker): Promise<[string, string | null, string | null][]> {
  const found = await Promise.all(
    away(await list(worker)).map(async ([key, { name, avatarVersion }]): Promise<[string, string | null, string | null]> => {
      const picture = await worker.request('avatar.get', { bot: key })
      assert.equal(picture?.version ?? null, avatarVersion)
      return [name, picture?.dataUrl.slice(0, 27) ?? null, picture?.tile ?? null]
    })
  )
  return found.sort(([a], [b]) => (a < b ? -1 : 1))
}
const MASCOT = 'data:image/webp;base64,UklG'
const UPLOAD = 'data:image/png;base64,AQID'

test('every bot on a paired computer gets its picture', async (t) => {
  const { w, here, worker } = scene(t, [
    { id: '1', name: 'a（上传）', avatar: 'upload:x', png: PNG },
    { id: '2', name: 'b（形象）', avatar: 'mascot:A1', avatarColor: '#1f2126' },
    { id: '3', name: 'c', avatar: 'mascot:B1', avatarColor: 'url(evil)' },
    { id: '4', name: 'd', avatar: null },
    { id: '5', name: 'e', avatar: 'mascot:../../bots' },
    { id: '6', name: 'g', avatar: 'mascot:B1' }
  ])
  // The parenthetical may have changed since, and nobody is called f any more.
  w.clock = minute(10)
  for (const [i, name] of ['a（旧）', 'b（形象）', 'c', 'd', 'e', 'f'].entries()) w.letterFromCloud(called(name), from(i + 1), here, i, `信${i}`)
  assert.deepEqual((await faces(worker)).map(([, picture]) => picture), [null, null, null, null, null, null])
  assert.equal((await watch(worker)).changed, true)
  assert.deepEqual(await faces(worker), [['a', UPLOAD, null], ['b', MASCOT, '#1f2126'], ['c', MASCOT, '#b3dbf4'], ['d', null, null], ['e', null, null]])
  assert.deepEqual(w.visits.slice(0, 3), VISIT)
  assert.deepEqual(w.visits.slice(3).sort(), ['a（上传）', 'b（形象）', 'c', 'd', 'e', 'g'].map((name) => `chats ${name}`), 'f is looked for in every chat, once')

  // Nobody asks about f again, and nothing is fetched twice within the hour.
  const { length } = w.visits
  w.clock += hour - 1
  assert.equal((await watch(worker)).changed, false)
  assert.equal(w.visits.length, length)

  // Another colour is another version.
  const before = (await list(worker)).bots
  w.clouds.set(HOST, (w.clouds.get(HOST) ?? []).map((bot) => (bot.name === 'c' ? { ...bot, avatarColor: '#ffffff' } : bot)))
  w.clock += 1
  const { changed, answer } = await watch(worker)
  assert.equal(changed, true)
  assert.deepEqual(Object.keys(before).filter((key) => before[key]?.avatarVersion !== answer.bots[key]?.avatarVersion), ['c@cloud-lab'])
  assert.deepEqual(w.visits.slice(length), VISIT)
})

test('a bot here can have a mascot too', async (t) => {
  const { w, here, worker } = scene(t, [])
  const other = w.bot('小满')
  w.letter({ from: here, to: w.chat(other), at: 0, title: '一封信' })
  const look = async (record: object) => {
    w.rename(other, record)
    const picture = await worker.request('avatar.get', { bot: other.id })
    assert.equal((await list(worker)).bots[other.id]?.avatarVersion, picture?.version ?? null)
    return picture
  }
  const plain = await look({ avatar: 'mascot:T1' })
  const dark = await look({ avatar: 'mascot:T1', avatarColor: '#3a3f4b' })
  assert.deepEqual([plain?.tile, dark?.tile], ['#b3dbf4', '#3a3f4b'])
  assert.notEqual(plain?.version, dark?.version)
  assert.equal(await look({ avatar: 'mascot:nobody' }), null)
  assert.equal(await look({ avatar: 'upload:x' }), null)
  writeFileSync(join(w.botsDir, other.id, 'avatar.png'), PNG)
  assert.deepEqual([(await look({ avatar: 'upload:x' }))?.tile, (await look({ avatar: 'mascot:T1' }))?.tile, await look({ avatar: null })], [null, '#b3dbf4', null])
})

test('a new name that no letter has is found through the chats', async (t) => {
  const { w, here, worker } = scene(t, [
    { id: '1', name: '今名（New）', avatar: 'upload:x', png: PNG, chats: [chatId(7), chatId(1), chatId(2)] },
    { id: '2', name: '旁人', avatar: 'mascot:A1', chats: [chatId(8)] }
  ])
  // Two former names from two chats, which only the paired computer can tell are one bot.
  w.letterFromCloud(called('初名'), from(1), here, 0, '第一封')
  w.letterFromCloud(called('二名'), from(2), here, 1, '第二封')
  const before = await list(worker)
  assert.equal(before.conversations.length, 2)
  const { answer } = await watch(worker)
  assert.deepEqual(away(answer).map(([key, { name }]) => [key, name]), [[`初名@${HOST}`, '今名']], 'the first name still makes the key')
  assert.deepEqual(answer.conversations.map(({ id, count }) => [id, count]), [[before.conversations[1]?.id, 2]])
  assert.deepEqual(await faces(worker), [['今名', UPLOAD, null]])

  // Renamed once more, and a new bot takes the name it had: what is known of its chats decides.
  w.clouds.set(HOST, [
    { id: '1', name: '又改名', avatar: 'upload:x', png: PNG },
    { id: '9', name: '初名', avatar: 'mascot:A1' }
  ])
  w.clock += hour
  const { length } = w.visits
  assert.deepEqual(away((await watch(worker)).answer).map(([key, { name }]) => [key, name]), [[`初名@${HOST}`, '又改名']])
  assert.deepEqual(w.visits.slice(length), VISIT, 'nothing left to ask')
  assert.doesNotMatch(readFileSync(join(w.cacheDir, 'bots.json'), 'utf8'), /机密|封/)
})

eitherWay('a new unknown name is looked up at once', async (t, ssh) => {
  const { w, here, worker } = scene(t, [{ id: '1', name: '今名', avatar: 'mascot:A1', chats: [chatId(2)] }], ssh)
  w.letterFromCloud(called('今名'), from(1), here, 0, '第一封')
  await watch(worker)
  const { length } = w.visits
  assert.equal(length, 3)
  w.letterFromCloud(called('旧名'), from(2), here, 1, '第二封')
  await watch(worker)
  assert.deepEqual(w.visits.slice(length), [...visit(ssh), 'chats 今名'])
  assert.equal(away(await list(worker)).length, 1)
})

test('pictures outlast the connection and the worker', async (t) => {
  const bots: CloudBot[] = [{ id: '1', name: '远山', avatar: 'upload:x', png: PNG }]
  const { w, here, worker } = scene(t, bots)
  w.letterFromCloud(called('远山'), from(1), here, 0, '一封信')
  w.clouds.delete(HOST)
  assert.equal((await watch(worker)).changed, false)
  assert.deepEqual(await faces(worker), [['远山', null, null]])
  w.clouds.set(HOST, bots)
  w.clock += 10 * 60_000 - 1
  assert.equal((await watch(worker)).changed, false)
  assert.equal(w.visits.length, 3, 'not again within ten minutes')
  w.clock += 1
  assert.equal((await watch(worker)).changed, true)

  w.clouds.delete(HOST)
  w.clock += 5 * hour
  await watch(worker)
  assert.equal(w.visits.length, 9)
  assert.deepEqual(await faces(worker), [['远山', UPLOAD, null]])
  const again = w.open({ waitMs: 60 })
  assert.deepEqual(await faces(again), [['远山', UPLOAD, null]])
  assert.equal(w.visits.length, 9, 'known without asking')
  if (process.platform !== 'win32') assert.equal(statSync(w.cacheDir).mode & 0o777, 0o700)
  assert.deepEqual(readdirSync(w.cacheDir).map((name) => name.replace(/^.*\./, '')).sort(), ['json', 'json', 'png'], 'nothing temporary is left')
})

test('damaged files are fetched again', async (t) => {
  const { w, here, worker } = scene(t, [{ id: '1', name: '远山', avatar: 'upload:x', png: PNG }])
  w.letterFromCloud(called('远山'), from(1), here, 0, '一封信')
  await watch(worker)
  const picture = readdirSync(w.cacheDir).find((name) => name.endsWith('.png')) ?? assert.fail()
  const index = readFileSync(join(w.cacheDir, 'bots.json'), 'utf8')
  const damages: [file: string, content: string][] = [
    [picture, 'x'],
    ['bots.json', index.slice(0, -5)],
    ['bots.json', index.replace('"format":2', '"format":1')],
    ['bots.json', index.replace('"names":[', '"names":[7,')],
    ['bots.json', 'null']
  ]
  for (const [file, content] of damages) {
    writeFileSync(join(w.cacheDir, file), content)
    const fresh = w.open({ waitMs: 60 })
    const { length } = w.visits
    assert.deepEqual(await faces(fresh), [['远山', null, null]])
    assert.equal((await watch(fresh)).changed, true)
    assert.equal(w.visits.length, length + 3)
    assert.deepEqual(await faces(fresh), [['远山', UPLOAD, null]])
  }
})

test('without a waiting panel nothing is started', async (t) => {
  const { w, here, worker } = scene(t, [{ id: '1', name: '远山', avatar: 'mascot:A1' }])
  w.letterFromCloud(called('远山'), from(1), here, 0, '一封信')
  const { conversations } = await list(worker)
  await worker.request('conversation.read', { id: conversations[0]?.id ?? '', before: null, limit: 9 })
  await faces(worker)
  assert.deepEqual([w.visits, w.commands], [[], []])
})

test('one computer is asked once at a time', async (t) => {
  const { w, here, worker } = scene(t, [{ id: '1', name: '远山', avatar: 'mascot:A1' }])
  w.letterFromCloud(called('远山'), from(1), here, 0, '一封信')
  const arrived = w.onVisit
  let arrive = () => {}
  w.onVisit = async (host, signal) => {
    await new Promise<void>((resolve) => (arrive = resolve))
    return arrived(host, signal)
  }
  await Promise.all([watch(worker), watch(worker)])
  assert.equal((await watch(worker)).changed, false, 'the list does not wait for it')
  assert.deepEqual(w.visits, VISIT)
  arrive()
  assert.deepEqual((await watch(worker)).answer.bots[`远山@${HOST}`]?.avatarVersion === null, false)
})

eitherWay('only computers this one is paired with are visited', async (t, ssh) => {
  const { w, here, worker } = scene(t, [], ssh)
  for (const [i, host] of ['stranger', '-oProxyCommand=x', 'me@cloud-lab', 'cloud lab'].entries()) {
    w.clouds.set(host, [{ id: '1', name: '远山', avatar: 'mascot:A1' }])
    w.letterFromCloud(called('远山'), from(i + 1), here, i, '一封信', host)
  }
  w.paired = [HOST, '-oProxyCommand=x', 'me@cloud-lab', 'cloud lab']
  assert.equal((await watch(worker)).changed, false)
  assert.deepEqual(w.visits, ['environments'], 'for the stranger, whose name at least is a possible one')
})

eitherWay('a hidden bot is hidden by the name it has now, and its chats are never listed', async (t, ssh) => {
  const { w, here, worker } = scene(t, [
    { id: '1', name: '影子（Shadow）', avatar: 'mascot:A1', chats: [chatId(5)] },
    { id: '2', name: '今名', avatar: 'mascot:B1', chats: [chatId(1)] }
  ], ssh)
  w.letterFromCloud(called('旧名'), from(1), here, 0, '改名前的信')
  w.letterFromCloud(called('影子'), from(5), here, 1, '机密')
  worker.hide('影子')
  await watch(worker)
  assert.deepEqual(w.visits.slice(3), ['chats 今名'])
  assert.deepEqual((await faces(worker)).map(([name]) => name), ['今名'])

  worker.hide('影子，今名')
  const answer = await list(worker)
  assert.deepEqual([answer.conversations, answer.bots], [[], {}], 'the letter only has the former name')
  assert.equal(await worker.request('avatar.get', { bot: `旧名@${HOST}` }), null)

  // Looked up again while hidden, it comes back as the bot it was.
  w.letterFromCloud(called('路人'), from(7), here, 2, '第三封')
  w.clock += hour
  await watch(worker)
  worker.hide('影子')
  assert.ok((await list(worker)).bots[`旧名@${HOST}`])
})

test('an unfinished or garbled answer changes nothing', async (t) => {
  const bots: CloudBot[] = [{ id: '1', name: '远山', avatar: 'upload:x', png: new Uint8Array(500).fill(7) }]
  const { w, here, worker } = scene(t, bots)
  w.letterFromCloud(called('远山'), from(1), here, 0, '一封信')
  await watch(worker)
  const before = (await list(worker)).revision
  const whole = told([{ id: '1', name: '远山', avatar: 'mascot:A1' }, ...bots])
  const bad = ['', whole.slice(0, -10), whole.replace('@png 500', '@png 501'), whole.replace('\n@png', '\nwarning: 磁盘快满了\n@png'), whole.replace(' begin', '')]
  for (const output of bad) {
    assert.throws(() => parseBots(output))
    w.onVisit = () => Promise.resolve(output)
    w.clock += hour
    assert.equal((await watch(worker)).answer.revision, before)
  }
  const { bots: found, isWhole } = parseBots(`motd\r\n${whole.replaceAll('\n', '\r\n')}bye`)
  assert.deepEqual([found.length, isWhole], [2, true])
  assert.deepEqual(parseBots(told([{ id: '1', name: ' ' }])), { bots: [], isWhole: false })
})

test('the script reads the two files of each bot and nothing else', { skip: process.platform === 'win32' }, (t) => {
  const w = new World()
  t.after(() => w.close())
  const home = join(w.root, "it's home")
  const folder = (name: string) => {
    const dir = join(home, '.orca', 'bots', name)
    mkdirSync(dir, { recursive: true })
    return dir
  }
  const record = (id: string) => JSON.stringify({ id, name: `名字 ${id}`, avatar: 'upload:x' })
  const pictures = { a: new Uint8Array(400).fill(255), '-b c': new Uint8Array(760_000).fill(1), 'too big': new Uint8Array(760_001) }
  for (const [id, png] of Object.entries(pictures)) {
    writeFileSync(join(folder(id), 'bot.json'), record(id))
    writeFileSync(join(folder(id), 'avatar.png'), png)
    writeFileSync(join(folder(id), 'secret.txt'), 'secret')
  }
  writeFileSync(join(folder('linked'), 'bot.json'), record('linked'))
  symlinkSync(join(folder('a'), 'secret.txt'), join(folder('linked'), 'avatar.png'))
  symlinkSync(folder('a'), join(home, '.orca', 'bots', 'z-link'))
  folder('group home')
  const [, , , , , host, script] = sshArguments('some-host')
  assert.equal(host, 'some-host')
  const run = () => execFileSync('sh', ['-c', script ?? ''], { env: { ...process.env, HOME: home }, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] })
  const found = Object.fromEntries(parseBots(run()).bots.map(({ id, name, png }) => [id, [name, png && new Uint8Array(png)]]))
  assert.deepEqual(found, { a: ['名字 a', pictures.a], '-b c': ['名字 -b c', pictures['-b c']], 'too big': ['名字 too big', null], linked: ['名字 linked', null] })
  assert.equal(parseBots(run()).isWhole, false, 'a bot behind a link is there, though not read')
  const bots = join(home, '.orca', 'bots')
  rmSync(join(bots, 'z-link'))
  symlinkSync(folder('group home'), join(bots, 'z-link'))
  assert.equal(parseBots(run()).isWhole, true)
  if (process.getuid?.() !== 0) {
    chmodSync(folder('linked'), 0)
    assert.equal(parseBots(run()).isWhole, false)
    chmodSync(join(bots, 'linked'), 0o700)
    chmodSync(join(folder('a'), 'avatar.png'), 0)
    assert.throws(run, 'half an answer is none')
    chmodSync(bots, 0o300)
    assert.throws(run, 'not an empty list')
    chmodSync(bots, 0o700)
  }
  rmSync(bots, { recursive: true })
  mkdirSync(bots)
  assert.deepEqual(parseBots(run()), { bots: [], isWhole: true })
  rmSync(home, { recursive: true })
  assert.throws(run)
})

test('each workspace that is a bot\'s home says whose, here', async (t) => {
  const { w, here, worker } = scene(t, [])
  const [quiet, shadow] = [w.bot('没写过信（Quiet）'), w.bot('影子')]
  const home = (id: string) => join(w.botsDir, id)
  let calls = 0
  w.onWorkspaces = () => Promise.reject(new Error('Orca is busy'))
  w.letter({ from: here, to: w.chat(w.bot('小满')), at: 0, title: '一封信' })
  worker.hide('影子')
  const before = await list(worker)
  assert.deepEqual([before.homes, before.conversations.length], [{}, 1], 'the letters do not depend on it')

  w.onWorkspaces = () => {
    calls += 1
    return Promise.resolve([
      { id: 'folder:q', path: home(quiet.id), hostId: null },
      { id: 'folder:s', path: `${home(shadow.id)}/`, hostId: 'local' },
      { id: 'folder:inside', path: join(home(quiet.id), 'work'), hostId: null },
      { id: 'folder:elsewhere', path: home(quiet.id), hostId: 'ssh:other' },
      { id: 'folder:h', path: home(here.bot.id), hostId: null },
      { id: 'folder:x', path: '/tmp', hostId: null }
    ])
  }
  assert.deepEqual((await list(worker)).homes, {}, 'not asked again at once')
  w.clock += 5_000
  const { changed, answer } = await watch(worker)
  assert.equal(changed, false, 'the list had it already')
  assert.notEqual(answer.revision, before.revision)
  assert.deepEqual(answer.homes, { 'folder:q': quiet.id, 'folder:s': null, 'folder:h': here.bot.id })
  assert.deepEqual(answer.bots[quiet.id], { name: '没写过信', host: null, avatarVersion: null })
  assert.equal(answer.bots[shadow.id], undefined)
  assert.equal(calls, 1)

  // What is known stays when Orca stops answering, and a deleted bot has no home.
  w.onWorkspaces = () => Promise.reject(new Error('Orca is busy'))
  w.clock += hour
  w.remove(quiet)
  assert.deepEqual((await list(worker)).homes, { 'folder:s': null, 'folder:h': here.bot.id })
  worker.hide('')
  assert.equal((await list(worker)).homes['folder:s'], shadow.id)
})

eitherWay("each workspace that is a bot's home says whose, on a paired computer", async (t, ssh) => {
  const bots: CloudBot[] = [
    { id: '1', name: '今名', avatar: 'mascot:A1', chats: [chatId(1), chatId(2)], home: 'folder:1' },
    // It took a name that another had, and its folder is no hint of who it is.
    { id: '2', name: '没写过信', avatar: 'mascot:B1', dir: 'jin-ming', home: 'folder:2' },
    { id: '3', name: '影子', avatar: null, home: 'folder:3' },
    { id: '4', name: '没有家', avatar: null }
  ]
  const { w, here, worker } = scene(t, bots, ssh)
  w.letterFromCloud(called('初名'), from(1), here, 0, '第一封')
  w.letterFromCloud(called('二名'), from(2), here, 1, '第二封')
  worker.hide('影子')
  assert.deepEqual((await list(worker)).homes, {})
  const { answer } = await watch(worker)
  const quiet = answer.homes['folder:2'] ?? assert.fail()
  assert.deepEqual(answer.homes, { 'folder:1': `初名@${HOST}`, 'folder:2': quiet, 'folder:3': null })
  assert.deepEqual([answer.bots[`初名@${HOST}`]?.name, answer.bots[quiet]?.name, answer.bots[quiet]?.host], ['今名', '没写过信', HOST])
  assert.deepEqual(Object.values(answer.bots).map(({ name }) => name).sort(), ['今名', '没写过信', '青石'].sort())
  assert.equal((await worker.request('avatar.get', { bot: quiet }))?.tile, ssh ? '#b3dbf4' : undefined)

  // Renamed before its first letter, it is still the same.
  w.clouds.set(HOST, bots.map((bot) => (bot.id === '2' ? { ...bot, name: '开口了' } : bot)))
  w.clock += hour
  await watch(worker)
  w.letterFromCloud(called('开口了'), from(6), here, 2, '第三封')
  const spoke = await list(worker)
  assert.equal(spoke.homes['folder:2'], quiet)
  assert.equal(spoke.bots[quiet]?.name, '开口了')
  assert.ok(spoke.conversations[0]?.members.includes(quiet))

  // A computer that is off, or lists no workspaces, takes nothing back.
  w.listsHomes = false
  w.clock += hour
  assert.equal((await watch(worker)).changed, false)
  w.clouds.delete(HOST)
  const again = w.open({ waitMs: 60 })
  again.hide('影子')
  assert.deepEqual((await list(again)).homes, spoke.homes)
  assert.doesNotMatch(w.logs.join(), /机密/)
})

/** Two letters from the cloud: one from a bot that is there, and one from a bot that may not be. */
function pair(t: TestContext, bots: readonly CloudBot[], ssh: boolean): Scene & { shown: () => Promise<string[]> } {
  const made = scene(t, bots, ssh)
  const { w, here, worker } = made
  w.letterFromCloud(called('远山'), from(1), here, 0, '远山的信')
  w.letterFromCloud(called('旧友'), from(2), here, 1, '旧友的信')
  w.clock = minute(5)
  return { ...made, shown: async () => away((await watch(worker)).answer).map(([, { name }]) => name).sort() }
}
const FAR: CloudBot = { id: '1', name: '远山', chats: [chatId(1)] }
const FRIEND: CloudBot = { id: '2', name: '旧友', chats: [chatId(2)] }
const both = ['旧友', '远山'].sort()

eitherWay('a bot deleted on its computer is gone, with all of its conversations', async (t, ssh) => {
  const { w, worker, shown } = pair(t, [FAR], ssh)
  const before = await list(worker)
  assert.deepEqual(away(before).map(([, { name }]) => name).sort(), both, 'shown until the list is there')
  const { answer, changed } = await watch(worker)
  assert.equal(changed, true)
  assert.deepEqual(away(answer).map(([, { name }]) => name), ['远山'])
  assert.deepEqual(answer.conversations.map(({ last }) => last.brief), ['远山的信'])
  const lost = before.conversations.find(({ last }) => last.brief === '旧友的信') ?? assert.fail()
  await assert.rejects(worker.request('conversation.read', { id: lost.id, before: null, limit: 9 }), { code: 'not_found' })
  await assert.rejects(worker.request('message.read', { conversation: lost.id, message: lost.last.id }), { code: 'not_found' })

  // The computer is off, also for a worker that has just started, or its list is not whole.
  w.clouds.delete(HOST)
  w.clock += hour
  assert.deepEqual(await shown(), ['远山'])
  const again = w.open({ waitMs: 60 })
  assert.deepEqual(away((await watch(again)).answer).map(([, { name }]) => name), ['远山'])
  w.clouds.set(HOST, [FAR, { id: '3', name: '别人', isHalf: true }])
  w.clock += hour
  assert.deepEqual(await shown(), ['远山'])
  w.clouds.set(HOST, [FAR])
  w.listsHomes = false
  w.clock += hour
  const { length } = w.visits
  assert.deepEqual(await shown(), ['远山'])
  assert.deepEqual(w.visits.slice(length), visit(ssh), 'no chat is listed again for it')

  // Restored, under a name that only its chats connect with the letters.
  w.clouds.set(HOST, [FAR, { ...FRIEND, name: '新友' }])
  w.clock += hour
  const back = (await watch(worker)).answer
  assert.deepEqual(back.conversations.map(({ id }) => id), before.conversations.map(({ id }) => id))
  assert.deepEqual(away(back).map(([, { name }]) => name).sort(), ['新友', '远山'].sort())
})

eitherWay('a bot is only deleted when a whole list says so', async (t, ssh) => {
  const { w, shown } = pair(t, [], ssh)
  const steps: [string, readonly CloudBot[] | null][] = [
    ['never reached', null],
    ['one record is half written', [FAR, { ...FRIEND, isHalf: true }]],
    ['one list of chats is missing', [FAR, { id: '3', name: '别人', chats: null }]]
  ]
  for (const [why, bots] of steps) {
    if (bots) w.clouds.set(HOST, bots)
    else w.clouds.delete(HOST)
    w.clock += hour
    assert.deepEqual(await shown(), both, why)
  }
  // Known until then, it stays while a record cannot be read.
  w.clouds.set(HOST, [FAR, FRIEND])
  w.clock += hour
  assert.deepEqual(await shown(), both)
  w.clouds.set(HOST, [FAR, { ...FRIEND, isHalf: true }])
  w.clock += hour
  assert.deepEqual(await shown(), both)
  w.clouds.delete(HOST)
  w.clock += hour
  assert.deepEqual(await shown(), both, 'off, with a list from before')
  w.clouds.set(HOST, [FAR])
  w.clock += hour
  assert.deepEqual(await shown(), ['远山'])
})

eitherWay('a new name, or one that could be several, is not deleted', async (t, ssh) => {
  const { w, here, shown } = pair(t, [FAR, { ...FRIEND, name: '新友' }], ssh)
  assert.deepEqual(await shown(), ['新友', '远山'].sort())
  w.letterFromCloud(called('双子'), from(8), here, 2, '是哪一个')
  w.clouds.set(HOST, [FAR, FRIEND, { id: '5', name: '双子（一）' }, { id: '6', name: '双子（二）' }])
  w.clock += hour
  assert.equal((await shown()).filter((name) => name.startsWith('双子')).length > 0, true)
  const { length } = w.visits
  await shown()
  assert.equal(w.visits.length, length, 'nor asked about again and again')
})

eitherWay('without a chat, only a bot that was known by its id can be found deleted', async (t, ssh) => {
  const { w, here, shown } = pair(t, [FAR, FRIEND, { id: '4', name: '跑者' }], ssh)
  w.letterFromCloud(called('跑者'), 'run:run_1', here, 2, '用 Run 写的')
  w.letterFromCloud(called('过客'), 'run:run_2', here, 3, '也用 Run 写的')
  assert.deepEqual(await shown(), [...both, '跑者', '过客'].sort())
  w.clouds.set(HOST, [FAR, FRIEND, { id: '4', name: '改名的跑者' }])
  w.clock += hour
  assert.deepEqual(await shown(), [...both, '改名的跑者', '过客'].sort())
  w.clouds.set(HOST, [FAR, FRIEND, { id: '4', name: '改名的跑者', isHalf: true }])
  w.clock += hour
  assert.deepEqual(await shown(), [...both, '改名的跑者', '过客'].sort(), 'not forgotten while its record is being written')
  w.clouds.set(HOST, [FAR, FRIEND])
  w.clock += hour
  assert.deepEqual(await shown(), [...both, '过客'].sort())
  w.clock += hour
  assert.deepEqual(await shown(), [...both, '过客'].sort(), 'still, though its id is long forgotten')
})

eitherWay('a first letter that is newer than the list is shown, and the list fetched again', async (t, ssh) => {
  const { w, here, worker, shown } = pair(t, [FAR], ssh)
  assert.deepEqual(await shown(), ['远山'])
  const { length } = w.visits
  w.letterFromCloud(called('新来的'), from(3), here, 6, '第一封')
  // The one that was deleted writes again as well, so it cannot be.
  w.letterFromCloud(called('旧友'), from(2), here, 6, '我回来了')
  w.clock = minute(7)
  w.clouds.set(HOST, [FAR, FRIEND, { id: '3', name: '新来的', avatar: 'mascot:A1' }])
  assert.deepEqual(away(await list(worker)).map(([, { name }]) => name).sort(), [...both, '新来的'].sort())
  assert.deepEqual(await shown(), [...both, '新来的'].sort())
  assert.deepEqual(w.visits.slice(length), visit(ssh))

  // A letter dated later than the list proves that its bot was there after it.
  w.letterFromCloud(called('来自明天'), from(4), here, 24 * 60, '时钟不准')
  assert.ok((await shown()).includes('来自明天'))
  const after = w.visits.length
  assert.ok((await shown()).includes('来自明天'))
  assert.equal(w.visits.length, after)
  w.clock = minute(24 * 60 + 1)
  assert.equal((await shown()).includes('来自明天'), false)
})

eitherWay('the last bot of a computer can be deleted too, but not before its last letter', async (t, ssh) => {
  const { w, here, shown } = pair(t, [], ssh)
  w.letterFromCloud(called('旧友'), from(2), here, 10, '更晚的信')
  assert.deepEqual(await shown(), ['旧友'])
  w.clock += hour
  assert.deepEqual(await shown(), [])
})

eitherWay('a hidden bot, whose chats stay unlisted, keeps no deleted one in sight', async (t, ssh) => {
  const { w, worker, shown } = pair(t, [FAR, { id: '3', name: '影子', chats: [chatId(2)] }], ssh)
  worker.hide('影子')
  assert.deepEqual(await shown(), ['远山'])
  assert.deepEqual(w.visits.slice(3), ['chats 远山'])
  // No longer hidden, it turns out to be the one that wrote.
  worker.hide('')
  w.clock += hour
  assert.deepEqual(await shown(), ['影子', '远山'].sort())
})

eitherWay('a deleted bot from a paired computer leaves the group but not its words', async (t, ssh) => {
  const { w, here, worker, shown } = pair(t, [FAR], ssh)
  const member = (name: string, n: number) => ({ environmentId: 'env', botId: name, chatSessionId: chatId(n), computer: HOST, joinedAfter: 0, name, avatar: null, agent: 'claude' })
  const other = w.bot('小满')
  const group = w.group([w.seat(here.bot), w.seat(other)], { remoteMembers: [member('远山', 1), member('旧友', 2)] })
  w.said(group, 2, '都说一下。', [], { remoteAsks: [{ ...member('旧友', 2), requestId: 'msg_ask', state: 'sent', reply: { kind: 'answer', text: '旧友说的话。' } }] })
  assert.deepEqual(await shown(), both, 'it still has a name to show')
  const { conversations, bots } = await list(worker)
  const room = conversations.find(({ members }) => members.length > 2) ?? assert.fail()
  assert.deepEqual(room.members.map((key) => bots[key]?.name).sort(), ['小满', '远山', '青石'].sort())
  const { messages } = await worker.request('conversation.read', { id: room.id, before: null, limit: 9 })
  assert.deepEqual(messages.map(({ from: key, brief }) => [key && bots[key]?.name, brief]), [[null, '都说一下。'], ['旧友', '旧友说的话。']])
  assert.equal(conversations.length, 2)
})

const shipped = JSON.parse(readFileSync(new URL('../../orca-plugin.json', import.meta.url), 'utf8')) as { contributes: { settings: { key: string; type: string; default: unknown }[] } }
const saved = (w: World) => JSON.parse(readFileSync(join(w.cacheDir, 'bots.json'), 'utf8')) as { hosts: Record<string, { fetchedAt: number; pictures?: boolean }> }

test('as it is shipped, it never starts ssh', async (t) => {
  const setting = shipped.contributes.settings.find(({ key }) => key === 'fetchPairedBotAvatarsViaSsh') ?? assert.fail()
  assert.deepEqual([setting.type, setting.default], ['boolean', false])
  const bots: CloudBot[] = [{ id: '1', name: '今名', avatar: 'upload:x', png: PNG, chats: [chatId(1), chatId(2)] }]
  const { w, here, worker } = scene(t, bots, setting.default === true)
  const started = () => w.visits.filter((one) => one.startsWith('ssh'))
  w.letterFromCloud(called('今名'), from(1), here, 0, '第一封')

  await watch(worker)
  assert.deepEqual(w.visits, visit(false), 'the first time it is opened')
  assert.deepEqual(await faces(worker), [['今名', null, null]], 'a letter in place of the picture')
  w.letterFromCloud(called('旧名'), from(2), here, 1, '第二封')
  await watch(worker)
  assert.deepEqual(w.visits.slice(3), [...visit(false), 'chats 今名'], 'a new name')
  w.clouds.delete(HOST)
  w.clock += hour
  await watch(worker)
  w.clouds.set(HOST, bots)
  w.clock += 10 * 60_000
  await watch(worker)
  assert.deepEqual(w.visits.slice(7), [...visit(false), ...visit(false)], 'a second try')
  worker.hide('旁人')
  await watch(worker)
  worker.allowSsh(false)
  await watch(worker)
  assert.deepEqual(started(), [], 'other settings')

  // As version 1.0.1 left it, also when it is too old, or damaged.
  const { fetchedAt, pictures: _pictures, ...rest } = saved(w).hosts[HOST] ?? assert.fail()
  for (const content of [{ ...rest, fetchedAt }, { ...rest, fetchedAt: 0 }, {}]) {
    writeFileSync(join(w.cacheDir, 'bots.json'), JSON.stringify({ format: 2, hosts: { [HOST]: content } }))
    await watch(w.open({ waitMs: 60 }))
  }
  // A setting that cannot be read allows nothing.
  w.ssh = undefined
  w.clock += hour
  const { length } = w.visits
  await watch(worker)
  assert.deepEqual(w.visits.slice(length), visit(false))
  assert.deepEqual(started(), [])
})

test('ssh itself is behind the setting', { skip: process.platform === 'win32' }, async (t) => {
  const bin = mkdtempSync(join(tmpdir(), 'between-bots-ssh-'))
  const path = process.env['PATH']
  t.after(() => {
    process.env['PATH'] = path
    rmSync(bin, { recursive: true, force: true })
  })
  writeFileSync(join(bin, 'ssh'), `#!/bin/sh\necho started >> '${join(bin, 'log')}'\necho answer\n`, { mode: 0o755 })
  process.env['PATH'] = `${bin}:${path}`
  const starts = () => (existsSync(join(bin, 'log')) ? readFileSync(join(bin, 'log'), 'utf8').split('\n').length - 1 : 0)
  const { signal } = new AbortController()
  await assert.rejects(fetchBots(HOST, () => Promise.resolve(false), signal), /switched off/)
  await assert.rejects(fetchBots(HOST, () => Promise.reject(new Error('no settings')), signal), /no settings/)
  await assert.rejects(fetchBots(HOST, () => Promise.resolve(true), AbortSignal.abort()))
  assert.equal(starts(), 0)
  assert.equal(await fetchBots(HOST, () => Promise.resolve(true), signal), 'answer\n')
  assert.equal(starts(), 1)
})

test('switching ssh on or off counts at once', async (t) => {
  const bots: CloudBot[] = [{ id: '1', name: '远山', avatar: 'upload:x', png: PNG }]
  const { w, here, worker } = scene(t, bots, false)
  w.letterFromCloud(called('远山'), from(1), here, 0, '一封信')
  await watch(worker)
  assert.deepEqual(await faces(worker), [['远山', null, null]])

  // While the panel waits, and without another reason to look.
  const during = async (isAllowed: boolean) => {
    const { length } = w.visits
    const { revision } = await list(worker)
    const waiting = worker.request('conversations.wait', { since: revision })
    worker.allowSsh(isAllowed)
    await waiting
    return w.visits.slice(length)
  }
  assert.deepEqual(await during(true), VISIT)
  assert.deepEqual(await faces(worker), [['远山', UPLOAD, null]])

  // What was fetched stays as it was, and only the name is kept up to date.
  w.clouds.set(HOST, [{ id: '1', name: '高山', avatar: 'mascot:A1' }])
  assert.deepEqual(await during(false), [], 'the list is fresh')
  w.clock += hour
  await watch(worker)
  assert.deepEqual(await faces(worker), [['高山', UPLOAD, null]])
  assert.deepEqual(await faces(w.open()), [['高山', UPLOAD, null]])
  assert.equal(saved(w).hosts[HOST]?.pictures, false)
  assert.deepEqual(await during(true), VISIT)
  assert.deepEqual(await faces(worker), [['高山', MASCOT, '#b3dbf4']])

  // A failure is no reason to wait after switching.
  w.onVisit = () => Promise.reject(new Error('Could not resolve hostname'))
  w.clock += hour
  await watch(worker)
  assert.deepEqual(await during(false), visit(false))
})

test('switching ssh off ends one that is running', async (t) => {
  const { w, here, worker } = scene(t, [{ id: '1', name: '今名', avatar: 'mascot:A1', chats: [chatId(1)] }])
  w.letterFromCloud(called('旧名'), from(1), here, 0, '一封信')
  let ended = false
  w.onVisit = (_host, signal) =>
    new Promise((_resolve, reject) =>
      signal.addEventListener('abort', () => {
        ended = true
        reject(new Error('aborted'))
      })
    )
  await watch(worker)
  const { revision } = await list(worker)
  const waiting = worker.request('conversations.wait', { since: revision })
  worker.allowSsh(false)
  await waiting
  assert.equal(ended, true)
  assert.deepEqual(w.visits, [...VISIT, ...visit(false), 'chats 今名'])
  assert.deepEqual(await faces(worker), [['今名', null, null]])
  assert.deepEqual(w.logs, [])
})

test('without ssh, a home is found by the name of its bot', async (t) => {
  const { w, here, worker } = scene(t, [{ id: '1', name: '甲', home: 'folder:1', dir: 'x' }, { id: '2', name: '乙', home: 'folder:2', dir: 'y' }], false)
  w.letterFromCloud(called('甲'), from(1), here, 0, '一封信')
  const homes = async () => {
    w.clock += hour
    const { answer } = await watch(worker)
    return Object.entries(answer.homes).map(([home, key]) => [home, key && answer.bots[key]?.name]).sort()
  }
  assert.deepEqual(await homes(), [['folder:1', '甲'], ['folder:2', '乙']])
  // Two of one name keep the homes that are known, and a third is not guessed.
  w.clouds.set(HOST, [{ id: '1', name: '甲', home: 'folder:1' }, { id: '2', name: '甲', home: 'folder:2' }, { id: '3', name: '甲', home: 'folder:3' }])
  assert.deepEqual(await homes(), [['folder:1', '甲'], ['folder:2', '甲']])
})
