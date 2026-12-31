import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLoading } from './loading.js'

globalThis.requestAnimationFrame = (run) => setTimeout(run)

function make() {
  const card = { hidden: true }
  const detail = { textContent: '' }
  const button = { hidden: true }
  return { card, detail, button, loading: createLoading(card, detail, button) }
}

test('the card shows before the work begins and goes when it is done', async () => {
  const { card, loading } = make()
  let shown
  const job = loading.around(() => {
    shown = !card.hidden
    return 7
  })
  assert.equal(card.hidden, false, 'Expected the card while the job still waits for its turn')
  assert.equal(await job(), 7)
  assert.equal(shown, true)
  assert.equal(card.hidden, true)
})

test('the card goes after an error too', async () => {
  const { card, loading } = make()
  await assert.rejects(loading.around(() => { throw Error('damaged') })(), /damaged/)
  assert.equal(card.hidden, true)
})

test('the card stays until the last of several is done', () => {
  const { card, loading } = make()
  const [first, second] = [loading.start(), loading.start()]
  first()
  assert.equal(card.hidden, false)
  second()
  assert.equal(card.hidden, true)
})

test('the last text stays, and a new card starts without it', () => {
  const { detail, loading } = make()
  const end = loading.start()
  loading.tell('Reading a set…')
  loading.tell('')
  assert.equal(detail.textContent, 'Reading a set…')
  end()
  loading.tell('Saving a copy…')
  loading.start()
  assert.equal(detail.textContent, '')
})

test('Cancel stands on the card only while the work can be stopped', () => {
  const { button, loading } = make()
  let stopped = 0
  const end = loading.cancellable(() => stopped++)
  assert.equal(button.hidden, false)
  button.onclick()
  assert.deepEqual([stopped, button.hidden], [1, true])
  loading.cancellable(() => stopped++)()
  assert.equal(button.hidden, true)
  end()
})
