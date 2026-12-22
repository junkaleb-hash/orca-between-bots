import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { test } from 'node:test'
import { realEnvironment } from './data/environment.ts'

const read = (file: string): string => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

test('the plugin has one name, in every language and wherever it is written', () => {
  const { id, name, contributes } = JSON.parse(read('orca-plugin.json'))
  assert.deepEqual([contributes.panels[0].id, contributes.panels[0].title, JSON.parse(read('package.json')).name], [id, name, id])
  assert.equal(/<title>(.*)<\/title>/.exec(read('src/panel/index.html'))?.[1], name)
  for (const file of ['README.md', 'README.ja.md', 'README.zh-CN.md']) {
    const text = read(file)
    assert.equal(/^# (.*)$/m.exec(text)?.[1], name, file)
    for (const path of [`~/.cache/orca-${id}/`, `~/Library/Caches/orca-${id}/`, `\`${id}.me\``, `\`${id}.avatar:<bot>\``]) assert.ok(text.includes(path), `${file}: ${path}`)
  }
  assert.equal(basename(realEnvironment().cacheDir), `orca-${id}`)
  for (const [file, key] of [['me', 'me'], ['avatar', 'avatar:']]) assert.ok(read(`src/panel/${file}.ts`).includes(`'${id}.${key}'`), file)
})
