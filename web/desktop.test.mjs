import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coverOverlays, desktop, followWindow, inputProblem, openMicrophone } from './desktop.js'

test('daily checks respect the saved preference and only a manual check reports a network failure', async t => {
  const calls = [], messages = [], prefs = []
  globalThis.bloodlineDesktop = {
    async ask(name) {
      calls.push(name)
      if (name === 'about') return { version: '0.1.0' }
      throw Error('offline')
    },
  }
  t.after(() => { delete globalThis.bloodlineDesktop })
  const { desktopUpdates } = await import('./desktop.js?daily')
  let daily
  t.mock.method(globalThis, 'setInterval', (work, period) => {
    assert.equal(period, 86_400_000)
    daily = work
  })
  const settings = new Map()
  const actions = desktopUpdates({
    settings, inform: text => messages.push(text),
    preferences: (version, on) => prefs.push([version, on]),
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls, ['about', 'checkUpdate'])
  await daily()
  assert.deepEqual(messages, [])
  actions.toggle()
  await daily()
  assert.equal(calls.length, 3)
  assert.equal(settings.get('lookForUpdates'), false)
  assert.deepEqual(prefs.at(-1), ['0.1.0', false])
  await actions.check()
  assert.equal(calls.length, 4)
  assert.match(messages.at(-1), /connection/)
})

test('a browser keeps its own input advice and needs no window host', () => {
  assert.equal(desktop, null)
  followWindow(() => assert.fail('read window state'), () => assert.fail('saved'))
  assert.equal(inputProblem({ message: 'Browser advice', cause: { name: 'NotAllowedError' } }), 'Browser advice')
})

test('a Linux package requiring manual updates offers the release page only on request', async t => {
  let opened = 0, button
  const messages = []
  globalThis.bloodlineDesktop = {
    async ask(name) {
      if (name === 'about') return { version: '0.1.0', packaged: true }
      if (name === 'checkUpdate') return { version: '0.1.1', page: 'deb' }
      if (name === 'downloadUpdate') { opened++; return { page: 'deb' } }
      assert.fail(name)
    },
  }
  t.after(() => { delete globalThis.bloodlineDesktop })
  t.mock.method(globalThis, 'setInterval', () => {})
  const { desktopUpdates } = await import('./desktop.js?deb')
  desktopUpdates({
    settings: new Map(), preferences() {}, withdraw() {}, inform: text => messages.push(text),
    offer(text, label, act) { button = { text, label, act } },
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(opened, 0)
  assert.equal(button.label, 'Open release page')
  await button.act()
  assert.equal(opened, 1)
  assert.deepEqual(messages, [])
})

test('too little room for an update is said with what to free, and the button tries again', async t => {
  let button, full = 190
  const messages = [], prefs = []
  globalThis.bloodlineDesktop = {
    async ask(name) {
      if (name === 'about') return { version: '0.1.0', packaged: true, missing: ['sound server', 'MIDI sequencer'] }
      if (name === 'checkUpdate') return { version: '0.1.1' }
      if (name === 'downloadUpdate') return full ? { full } : undefined
      assert.fail(name)
    },
  }
  t.after(() => { delete globalThis.bloodlineDesktop })
  t.mock.method(globalThis, 'setInterval', () => {})
  const { desktopUpdates } = await import('./desktop.js?full')
  desktopUpdates({
    settings: new Map(), preferences: (...words) => prefs.push(words), withdraw() {}, inform: text => messages.push(text),
    offer(text, label, act) { button = { text, label, act } },
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(prefs, [['0.1.0', true, 'sound server, MIDI sequencer']])
  assert.doesNotMatch(button.text, /room/)
  await button.act()
  assert.match(button.text, /too little room.*190 MB.*this version stays/)
  assert.equal(button.label, 'Download')
  full = 0
  await button.act()
  assert.match(messages.at(-1), /0\.1\.1 is ready/)
})

test('a Mac is told what to do with the new version, and a broken release only on request', async t => {
  let release = { unpublished: true }, daily, button
  const messages = [], asked = []
  globalThis.bloodlineDesktop = {
    async ask(name, version) {
      if (name === 'about') return { version: '0.1.0', packaged: true }
      if (name === 'downloadUpdate') { asked.push(version); return { page: 'mac' } }
      if (release) return release
      throw Error('Incomplete release')
    },
  }
  t.after(() => { delete globalThis.bloodlineDesktop })
  t.mock.method(globalThis, 'setInterval', work => { daily = work })
  const { desktopUpdates } = await import('./desktop.js?mac')
  const actions = desktopUpdates({
    settings: new Map(), preferences() {}, withdraw() {}, inform: text => messages.push(text),
    offer(text, label, act) { button = { text, label, act } },
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(messages, [])
  await actions.check()
  assert.match(messages.at(-1), /No newer version.*published/)
  messages.length = 0
  release = null
  await daily()
  assert.equal(button, undefined)
  assert.deepEqual(messages, [])
  release = { version: '0.1.1', page: 'mac' }
  await daily()
  assert.equal(button.label, 'Open release page')
  const steps = /close Bloodline.*Applications.*Replace.*Open Anyway.*songs stay/
  assert.match(button.text, /^Bloodline 0\.1\.1 is available\./)
  assert.match(button.text, steps)
  assert.deepEqual(asked, [])
  const { act } = button
  button = undefined
  await act()
  assert.deepEqual(asked, ['0.1.1'])
  assert.match(button.text, steps)
  assert.deepEqual(messages, [])
})

test('on a Mac the menu bar runs commands of the page, and a refused microphone is not blamed on a browser', async t => {
  let menu
  globalThis.bloodlineDesktop = { system: 'darwin', on: (name, work) => { assert.equal(name, 'menu'); menu = work } }
  t.after(() => delete globalThis.bloodlineDesktop)
  const mac = await import('./desktop.js?menu')
  const run = []
  mac.followMenu(name => run.push(name))
  menu('Undo')
  assert.deepEqual(run, ['Undo'])
  assert.equal(mac.inputProblem({ message: 'Browser advice', cause: { name: 'NotAllowedError' } }), 'macOS does not let Bloodline use the microphone.')
  assert.equal(mac.inputProblem({ message: 'No input' }), 'No input')
})

test('an open song panel keeps its buttons clear of both the message and video, then restores them', () => {
  const message = { hidden: false, textContent: 'Song needs attention' }
  const video = { covers(value) { this.hidden = value } }
  coverOverlays(true, message, video)
  assert.ok(message.hidden && video.hidden)
  coverOverlays(false, message, video)
  assert.ok(!message.hidden && !video.hidden)
  assert.equal(message.textContent, 'Song needs attention')
})

test('on Mac capture waits for the main program and never starts on refusal', async () => {
  const seen = []
  let answer
  const host = { system: 'darwin', ask(name) {
    assert.equal(name, 'microphone')
    return new Promise(resolve => { answer = resolve })
  } }
  const media = { getUserMedia(settings) { seen.push(settings); return 'stream' } }
  const first = openMicrophone(media, { audio: true }, host)
  assert.deepEqual(seen, [])
  answer(false)
  await assert.rejects(first, { name: 'NotAllowedError' })
  const next = openMicrophone(media, { audio: { channelCount: 2 } }, host)
  assert.deepEqual(seen, [])
  answer(true)
  assert.equal(await next, 'stream')
  assert.deepEqual(seen, [{ audio: { channelCount: 2 } }])
})
