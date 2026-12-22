// A headless Chrome with one page in it, for screenshots and for tests that look at the real panel.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

const NAMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome.exe']
const PLACES = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe']

/** Where Chrome is, or null: `CHROME`, then the `PATH`, then where it usually gets installed. */
export function findChrome(): string | null {
  const inPath = (process.env['PATH'] ?? '').split(delimiter).flatMap((folder) => NAMES.map((name) => join(folder, name)))
  return process.env['CHROME'] ?? [...inPath, ...PLACES].find((file) => existsSync(file)) ?? null
}

type Result = Record<string, unknown>
export type Page = {
  send(method: string, params?: object): Promise<Result>
  /** The value of an expression in the page, once it has settled. */
  run<T>(expression: string): Promise<T>
  size(width: number, height: number, scale?: number): Promise<unknown>
  /** Whatever went wrong in the page without being caught, since the last time somebody asked. */
  errors(): string[]
  close(): Promise<void>
}

/** Pages behind others draw no frames, so nothing would settle there: each has a Chrome of its own. */
export async function openPage(): Promise<Page> {
  const file = findChrome()
  if (file === null) throw new Error('Chrome was not found; set CHROME to where it is')
  const profile = await mkdtemp(join(tmpdir(), 'between-bots-chrome-'))
  const chrome = spawn(file, ['--headless=new', '--hide-scrollbars', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`])
  const gone = new Promise((resolve) => chrome.once('exit', resolve))
  const port = await new Promise<string>((resolve, reject) => {
    let said = ''
    chrome.once('error', reject)
    chrome.stderr.on('data', (data) => {
      said += String(data)
      const found = /ws:\/\/[^:]+:(\d+)/.exec(said)?.[1]
      if (found) resolve(found)
    })
  })
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()) as { webSocketDebuggerUrl: string }
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }))
  const waiting = new Map<number, { resolve: (result: Result) => void; reject: (error: Error) => void }>()
  let errors: string[] = []
  let count = 0
  socket.addEventListener('message', ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(String(data)) as { id?: number; result: Result; error?: { message: string }; method?: string; params?: { exceptionDetails?: { text: string; exception?: { description?: string } } } }
    if (method === 'Runtime.exceptionThrown') errors.push(params?.exceptionDetails?.exception?.description ?? params?.exceptionDetails?.text ?? '')
    const call = id === undefined ? undefined : waiting.get(id)
    if (!call || id === undefined) return
    waiting.delete(id)
    if (error) call.reject(new Error(error.message))
    else call.resolve(result)
  })
  const send: Page['send'] = (method, params = {}) =>
    new Promise((resolve, reject) => {
      count += 1
      waiting.set(count, { resolve, reject })
      socket.send(JSON.stringify({ id: count, method, params }))
    })
  await send('Page.enable')
  await send('Runtime.enable')
  return {
    send,
    async run<T>(expression: string) {
      const { result, exceptionDetails } = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })) as { result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return result.value
    },
    size: (width, height, scale = 1) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false }),
    errors() {
      const found = errors
      errors = []
      return found
    },
    async close() {
      chrome.kill()
      await gone
      await rm(profile, { recursive: true, force: true, maxRetries: 5 })
    }
  }
}
