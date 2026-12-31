import test from 'node:test'
import assert from 'node:assert/strict'
import { desktop, followWindow, inputProblem } from './desktop.js'

test('a browser keeps its own input advice and needs no window host', () => {
  assert.equal(desktop, null)
  followWindow(() => assert.fail('read window state'), () => assert.fail('saved'))
  assert.equal(inputProblem({ message: 'Browser advice', cause: { name: 'NotAllowedError' } }), 'Browser advice')
})

test('on a Mac the menu bar runs commands of the page, and a refused microphone is not blamed on a browser', async t => {
  let menu
  globalThis.bloodlineDesktop = { system: 'darwin', on: (name, work) => { assert.equal(name, 'menu'); menu = work } }
  t.after(() => delete globalThis.bloodlineDesktop)
  const mac = await import('./desktop.js?mac')
  const run = []
  mac.followMenu(name => run.push(name))
  menu('Undo')
  assert.deepEqual(run, ['Undo'])
  assert.equal(mac.inputProblem({ message: 'Browser advice', cause: { name: 'NotAllowedError' } }), 'macOS does not let Bloodline use the microphone.')
  assert.equal(mac.inputProblem({ message: 'No input' }), 'No input')
})
