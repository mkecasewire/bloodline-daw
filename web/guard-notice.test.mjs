import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guardNotice } from './guard-notice.js'

test('dismiss and song changes keep Go on available until explicit release', () => {
  let resumed = 0, visible
  const offers = new Map()
  const lines = new Set(['Other message'])
  let update = 'Update available'
  const draw = () => { visible = notice.visible(lines, update) }
  const notice = guardNotice(offers, draw, () => resumed++)
  notice.show('Muted')
  lines.clear()
  update = ''
  draw()
  assert.deepEqual(visible, ['Muted'])
  lines.add('Previous song')
  lines.clear()
  draw()
  assert.deepEqual(visible, ['Muted'])
  assert.equal(resumed, 0)
  const [label, release] = offers.get(visible[0])
  assert.equal(label, 'Go on')
  release()
  assert.equal(resumed, 1)
  assert.deepEqual(visible, [])
  notice.show('Muted again')
  notice.clear()
  assert.equal(offers.size, 0)
  assert.equal(resumed, 1)
})
