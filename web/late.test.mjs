import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchPart, late, tool, workerFault } from './late.js'

test('a late script is loaded with the first call, and its functions answer with promises', async () => {
  let loads = 0
  const { double, fail } = late(async () => (loads++, { double: (x) => 2 * x, fail() { throw Error('No room.') } }))
  assert.equal(loads, 0)
  assert.equal(await double(4), 8)
  await assert.rejects(fail(), /^Error: No room\.$/)
})

test('a script that cannot be loaded gives a sentence with what to do', async () => {
  const { open } = late(async () => { throw TypeError('Failed to fetch dynamically imported module') })
  await assert.rejects(open(), /could not be loaded\. Check the connection/)
})

test('a tool is made once, by the first call that needs it, and keeps the order of the calls', async () => {
  const calls = []
  let makes = 0
  const it = tool(assert.fail, async () => (makes++, { play: (x) => calls.push('play ' + x), stop: () => calls.push('stop') }), 'stop')
  it.stop()
  assert.equal(makes, 0, 'nothing runs yet that could be stopped')
  const first = it.play(1)
  it.stop()
  const second = it.play(2)
  await Promise.all([first, second])
  assert.deepEqual(calls, ['play 1', 'stop', 'play 2'])
  it.play(3)
  assert.deepEqual(calls.at(-1), 'play 3', 'at once when it is there')
  assert.equal(makes, 1)
})

test('a tool may be a function, and is tried again after a failure', async () => {
  const said = []
  let works = false
  const add = tool((text) => said.push(text), async () => {
    if (!works) throw Error('offline')
    return (a, b) => a + b
  })
  assert.equal(await add(1, 2), undefined)
  assert.equal(said.length, 1)
  assert.match(said[0], /could not be loaded/)
  works = true
  assert.equal(await add(1, 2), 3)
})

test('a file that fails once, or ends on the way, gives a sentence and arrives at the next try', async (t) => {
  const answers = [
    () => { throw TypeError('Failed to fetch') },
    () => new Response(new ReadableStream({ start: (stream) => stream.error(TypeError('network error')) })),
    () => new Response('all of it'),
  ]
  t.mock.method(globalThis, 'fetch', async () => answers.shift()())
  await assert.rejects(fetchPart('./tune.wasm'), /could not be loaded\. Check the connection/)
  await assert.rejects(fetchPart('./tune.wasm'), /could not be loaded\. Check the connection/)
  const response = await fetchPart('./tune.wasm')
  assert.equal(new TextDecoder().decode(await response.arrayBuffer()), 'all of it')
})

test('a worker whose script did not arrive is told apart from one that failed', () => {
  assert.match(workerFault(new Event('error')), /could not be loaded\. Check the connection/)
  assert.equal(workerFault({ message: 'Uncaught Error: This file is damaged.' }), 'This file is damaged.')
})
