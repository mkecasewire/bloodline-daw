import assert from 'node:assert/strict'
import { test } from 'node:test'
import { acceptedState, presetPlugin, readPreset, soundOf, writePreset } from './plugin-presets.js'

const plugin = { id: '56535441424344' + '01'.repeat(9), name: 'Organ' }
const state = Uint8Array.of(0, 255, 10, 42)

function old(bank) {
  const start = bank ? 160 : 60
  const bytes = new Uint8Array(start + state.length)
  const view = new DataView(bytes.buffer)
  bytes.set(Buffer.from('CcnK'))
  view.setUint32(4, bytes.length - 8)
  bytes.set(Buffer.from(bank ? 'FBCh' : 'FPCh'), 8)
  view.setUint32(12, 1)
  bytes.set(Buffer.from('ABCD'), 16)
  view.setUint32(24, 1)
  if (!bank) bytes.set(Buffer.from('Swells'), 28)
  view.setUint32(start - 4, state.length)
  bytes.set(state, start)
  return bytes
}

test('VST3 saves one component and restores its exact bytes and class', () => {
  const bytes = writePreset(plugin.id, state)
  assert.equal(Buffer.from(bytes.slice(52, 56)).toString(), 'List')
  assert.deepEqual(readPreset(bytes, 'Bright.vstpreset'), { id: plugin.id, name: 'Bright', state })
  assert.equal(presetPlugin(plugin.id, [plugin]), plugin)
})

test('VST2 program and bank deliver the chunk and old id to the right companion instance', async () => {
  for (const bank of [true, false]) {
    const preset = readPreset(old(bank), bank ? 'All.fxb' : 'One.fxp')
    assert.deepEqual(preset, { id: '41424344', name: bank ? 'All' : 'Swells', state })
    const calls = []
    const companion = {
      open: async (...args) => { calls.push(args); return { plugin: 7 } },
      setState: async (...args) => calls.push(args),
      state: async () => Uint8Array.of(8),
      close: async id => calls.push(id),
    }
    assert.deepEqual(await acceptedState(companion, plugin, preset, 48000), Uint8Array.of(8))
    assert.deepEqual(calls, [[plugin.id, 48000], [7, state, 0x41424344], 7])
  }
})

test('wrong and ambiguous plugins never open, damaged sizes never yield state', async () => {
  const other = { id: 'F'.repeat(32), name: plugin.name }
  const sound = readPreset(old(false), 'One.fxp')
  let opened = false
  await assert.rejects(acceptedState({ open() { opened = true } }, other, sound, 48000), /Missing/)
  assert.equal(opened, false)
  assert.throws(() => presetPlugin(sound.id, [plugin, { id: plugin.id.slice(0, -1) + '3' }]), /Several/)
  assert.throws(() => presetPlugin(plugin.id, [other]), /Missing/)
  const vst = writePreset(plugin.id, state)
  vst[68] = 255
  assert.throws(() => readPreset(vst, 'Bad.vstpreset'), /damaged/)
  for (const bank of [true, false]) {
    const bytes = old(bank)
    bytes[bank ? 159 : 59]++
    assert.throws(() => readPreset(bytes, bank ? 'Bad.fxb' : 'Bad.fxp'), /damaged/)
  }
})

test('messages name the plugin of a sound and never show its code', () => {
  const saved = writePreset(plugin.id, state)
  const info = Buffer.from('<?xml version="1.0"?><MetaInfo><Attr id="PlugInName" value="Keys &amp; Pipes" type="string"></Attr></MetaInfo>')
  const list = 52
  const bytes = new Uint8Array(saved.length + info.length + 20)
  bytes.set(saved.subarray(0, list))
  bytes.set(info, list)
  bytes.set(saved.subarray(list), list + info.length)
  const view = new DataView(bytes.buffer)
  view.setBigUint64(40, BigInt(list + info.length), true)
  view.setUint32(list + info.length + 4, 2, true)
  const row = saved.length + info.length
  bytes.set(Buffer.from('Info'), row)
  view.setBigUint64(row + 4, BigInt(list), true)
  view.setBigUint64(row + 12, BigInt(info.length), true)

  const preset = readPreset(bytes, 'Bright.vstpreset')
  assert.equal(soundOf(preset), '“Bright” from the plugin Keys & Pipes')
  const old2 = readPreset(old(false), 'One.fxp')
  assert.equal(soundOf(old2, [plugin]), '“Swells” from the plugin Organ')
  assert.equal(soundOf(old2), '“Swells”')
  assert.throws(() => presetPlugin(preset.id, [], soundOf(preset)), { message: 'Missing VST3 plugin for “Bright” from the plugin Keys & Pipes. Install it and scan again in Preferences.' })
  const twin = { id: plugin.id.slice(0, -1) + '3', name: 'Organ 2' }
  assert.throws(() => presetPlugin(old2.id, [plugin, twin], soundOf(old2)), { message: 'Several plugins match “Swells”: Organ, Organ 2. Use a .vstpreset for the exact plugin.' })
})
