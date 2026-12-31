import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkMicrophone, openMicCheck } from './mic-check.js'
import { testSound } from './recorder.js'

const rate = 16000
const input = (gain = 0.3, room = () => 0) => Float32Array.from({ length: rate * 10 }, (_, i) =>
  i < rate * 4 ? room(i / rate) : gain * Math.sin(2 * Math.PI * 440 * i / rate))
const check = (channels, settings = {}) => checkMicrophone({ channels, settings, rate }).findings

test('the microphone check separates quiet, loud, one-sided and clear inputs', () => {
  const good = input()
  assert.deepEqual(check([good]), [])
  assert.match(check([input(0.01)])[0][0], /Too quiet/)
  assert.match(check([input(1)])[0][0], /Too loud/)
  assert.equal(check([input(0), good])[0][1], 'Record the right input in mono')
  assert.equal(check([good, input(0)])[0][1], 'Record the left input in mono')
})

test('room noise, mains hum, leaking headphones and browser processing have different advice', () => {
  for (const hz of [50, 60]) {
    const hum = input(0.3, t => 0.03 * Math.sin(2 * Math.PI * hz * t))
    assert.equal(check([hum])[0][1], 'Cut below 80 Hz on the armed track')
  }
  const noise = input(0.3, t => 0.04 * Math.sin(43711 * t * t))
  assert.match(check([noise])[0][0], /noisy/)
  const leak = input()
  leak.set(testSound(rate).map(x => x * 0.1), 512)
  assert.match(check([leak])[0][0], /headphones/)
  const processed = check([input()], { echoCancellation: true, noiseSuppression: true })
  assert.match(processed[0][0], /Echo cancellation/)
  assert.match(processed[1][0], /Noise suppression/)
})

test('a refused microphone gives permission advice and a way to try again without starting capture', t => {
  const pieces = {}
  const node = () => ({ append(child) { this.child = child } })
  const panel = { setAttribute() {}, querySelector(key) { return pieces[key] ??= node() }, showModal() {}, close() {}, remove() {} }
  const document = { getElementById() {}, createElement: tag => tag === 'dialog' ? panel : node(), body: node() }
  Object.assign(globalThis, { document, addEventListener() {}, removeEventListener() {} })
  t.after(() => { delete globalThis.document; delete globalThis.addEventListener; delete globalThis.removeEventListener })
  const commands = []
  openMicCheck({}, { opened: () => false }, 1, { channels: [0] }, '', name => commands.push(name))
  assert.match(pieces.p.textContent, /Allow microphone access/)
  pieces.footer.child.onclick()
  assert.deepEqual(commands, ['Try opening the microphone again'])
})
