import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const tool = fileURLToPath(new URL('./tool_speed.mjs', import.meta.url))
const dist = fileURLToPath(new URL('../dist', import.meta.url))

test('every tool finds something in the made-up music, or says why not', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'tool-speed-'))
  try {
    execFileSync(process.execPath, [tool, '--dist', dist, '--seconds', '11', '--save', join(folder, 'all.json')])
    const all = Object.entries(JSON.parse(await readFile(join(folder, 'all.json'))))
    assert(all.length > 10)
    for (const [name, { error, took, result }] of all) {
      if (error) assert.match(error, /^No mains hum was found/, name)
      else assert(took > 0 && result, name)
    }
  } finally {
    await rm(folder, { recursive: true })
  }
})

test('an unknown tool is refused with the names there are', () => {
  const { status, stderr } = spawnSync(process.execPath, [tool, '--only', 'polish'], { encoding: 'utf8' })
  assert.equal(status, 1)
  assert.match(stderr, /No tool "polish".*melody/)
})
