import test from 'node:test'
import assert from 'node:assert/strict'
import { desktop, followWindow, inputProblem } from './desktop.js'

test('a browser keeps its own input advice and needs no window host', () => {
  assert.equal(desktop, null)
  followWindow(() => assert.fail('read window state'), () => assert.fail('saved'))
  assert.equal(inputProblem({ message: 'Browser advice', cause: { name: 'NotAllowedError' } }), 'Browser advice')
})
