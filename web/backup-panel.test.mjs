import assert from 'node:assert/strict'
import { test } from 'node:test'
import { saves } from './backup-panel.js'

test('one song has its recordings, and two have theirs', () => {
  assert.equal(saves(1, 5e6), 'Saves 1 song with its recordings (5 MB)')
  assert.equal(saves(2, 5e6), 'Saves 2 songs with their recordings (5 MB)')
})
