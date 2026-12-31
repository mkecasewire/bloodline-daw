import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handOver, ideaName } from './idea.js'

test('an idea is named by day and time', () => {
  assert.equal(ideaName(new Date(2026, 11, 31, 14, 5), 'en-GB'), 'Idea, 31 Dec 2026, 14:05')
})

test('the file goes to the share menu, or is downloaded where that is refused', async () => {
  const run = async (browser) => {
    const downloads = []
    const result = await handOver(new Blob(['song']), 'Idea.bloodline', { browser, download: (_, name) => downloads.push(name) })
    return [result, downloads.length]
  }
  const fails = (name) => ({ canShare: () => true, share: async () => { throw new DOMException('', name) } })
  const shared = []
  assert.deepEqual(await run({ canShare: () => true, share: async ({ files }) => shared.push(files[0].name) }), ['shared', 0])
  assert.deepEqual(shared, ['Idea.bloodline'])
  assert.deepEqual(await run(fails('NotAllowedError')), ['downloaded', 1])
  assert.deepEqual(await run(fails('AbortError')), ['closed', 0])
  assert.deepEqual(await run({}), ['downloaded', 1])
})
