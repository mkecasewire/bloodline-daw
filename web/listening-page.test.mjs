import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { groupPlan, listeningFile, pageBytes, readNotes, renderListening } from './listening-page.js'

test('a title or part stays text even when it looks like an end tag', async () => {
  const name = '</script><img src=x onerror="alert(1)"> & 💬'
  const html = await listeningFile({ name, parts: [{ name, at: 2.5 }] }).text()
  assert.ok(!html.includes('<img'))
  const data = JSON.parse(html.split('id="song">')[1].split('</script>')[0])
  assert.equal(data.name, name)
  assert.equal(data.parts[0].name, name)
})

test('the sound of an exported file comes into the page whole', async (t) => {
  // Node has no FileReader.
  globalThis.FileReader = class {
    async readAsDataURL(blob) {
      this.result = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`
      this.onload()
    }
  }
  t.after(() => { delete globalThis.FileReader })
  // What `exportFiles` gives, with `encodeFile`.
  const render = async ({ onMix }) => {
    onMix({ frames: 2, blocks: [[new Float32Array([0.5, 1]), new Float32Array(2)]] })
    return { files: [{ format: 'opus', rate: 48000, frames: 96000, mime: 'audio/ogg', parts: [Uint8Array.of(1, 2), Uint8Array.of(3)] }], missing: 0 }
  }
  const settings = { listening: { groups: [], parts: [], name: 'Song' } }
  const page = await renderListening({ settings, plan: new Float64Array(20), signal: new AbortController().signal }, () => {}, render)
  const data = JSON.parse((await page.text()).split('id="song">')[1].split('</script>')[0])
  assert.deepEqual([...Buffer.from(data.tracks[0].sound, 'base64')], [1, 2, 3])
  assert.equal(data.seconds, 2)
})

test('five minutes at 128 kbps fits in about 6.4 MB as text per mix', () => {
  assert.ok(pageBytes(300, 1) > 6400000 && pageBytes(300, 1) < 6500000)
  assert.ok(pageBytes(300, 2) > 12800000 && pageBytes(300, 2) < 12900000)
})

test('a reply preserves names and milliseconds, or fails as a whole', () => {
  const valid = [12346, 'Jo <&>', '"Less" here']
  const reply = rows => 'Bloodline 1 ' + JSON.stringify(rows)
  assert.deepEqual(readNotes(reply([valid]), 13), [{ ms: 12346, name: 'Jo <&>', note: '"Less" here', done: false }])
  for (const bad of [null, [], [-1, 'a', 'b'], [1e12, 'a', 'b'], [12, [], 'b'], [5, 'a', ''], [0, 'x', 'a'.repeat(501)]]) {
    assert.throws(() => readNotes(reply([valid, bad]), 13))
  }
  assert.throws(() => readNotes(reply([valid]).slice(0, -1), 13))
})

test('each group includes its nested tracks once, keeps mutes and shares returns', () => {
  const plan = Float64Array.from([
    ...new Array(20).fill(0),
    10, 1, 0, 1, 1, 6,
    11, 1, 0, 1, 1, 0,
    12, 1, 0, 1, 0, 1,
    13, 1, 0, 0, 0, 1,
    14, 1, 0, 1, 0, 6,
    15, 1, 0, 1, 2, 6,
  ])
  plan[8] = 6
  const audible = words => Array.from({ length: 6 }, (_, i) => words[23 + i * 6])
  assert.deepEqual(audible(groupPlan(plan, 10)), [1, 1, 1, 0, 0, 1])
  assert.deepEqual(audible(groupPlan(plan, 0)), [0, 0, 0, 0, 1, 1])
  assert.deepEqual(audible(plan), [1, 1, 1, 0, 1, 1])
})

test('the fallback copy box stays hidden and out of the tab order until needed', async () => {
  const html = await listeningFile({}).text()
  assert.match(html, /id="manual"[^>]* hidden/)
  assert.match(html, /textarea:not\(\[hidden\]\)\{[^}]*display:block/)
})

test('a greeting, sign-off and quoted brackets leave the complete note intact', () => {
  const note = 'Try "]]" here'
  const text = 'Hi!\nBloodline 1 ' + JSON.stringify([[1700, 'Jo', note]]) + '\nThanks [Jo]'
  assert.deepEqual(readNotes(text, 3), [{ ms: 1700, name: 'Jo', note, done: false }])
})

async function playerWith(decode = () => ({ duration: 300 }), parts = [], lines = []) {
  const song = { tracks: [{ sound: 'one' }, { sound: 'two' }], mix: { sound: 'mix' }, parts, peaks: [], seconds: 300, lines }
  const html = await listeningFile(song).text()
  const nodes = { '#song': { textContent: JSON.stringify(song), remove() {} }, canvas: { getContext: () => ({ clearRect() {}, fillRect() {} }) } }
  let shown = []
  nodes['#words'] = { replaceChildren(...all) { shown = all } }
  const inputs = [], buttons = [], starts = [], decoded = [], connected = []
  const document = {
    querySelector: key => nodes[key] ??= { append() {} },
    createElement: tag => { const el = { children: [], append(...all) { el.children.push(...all) } }; if (tag === 'input') inputs.push(el); if (tag === 'button') buttons.push(el); return el },
  }
  class AudioContext {
    currentTime = 0
    resume() {}
    decodeAudioData(bytes) {
      const sound = String.fromCharCode(...new Uint8Array(bytes))
      decoded.push(sound)
      return decode(sound)
    }
    createGain() { return { gain: {}, connect() { connected.push(this) }, disconnect() {} } }
    createBufferSource() { return { connect() {}, start(at, from) { starts.push(from) }, stop() {} } }
  }
  runInNewContext(html.split('<script>')[1].split('</script>')[0], {
    getComputedStyle: () => ({ getPropertyValue() {} }), matchMedia: () => ({ addEventListener() {} }),
    document, AudioContext, atob: x => x, requestAnimationFrame() {}, cancelAnimationFrame() {},
  })
  const words = () => shown.map((el) => el.children.length ? el.children.map((x) => x.textContent ?? x) : el.textContent)
  return { words, seek: nodes['#seek'], play: nodes['#play'], inputs, buttons, starts, decoded, connected }
}

test('the page shows the line that is sung with its words one after the other', async () => {
  const lines = [{ from: 1, to: 3, text: 'Paper boats', words: [{ at: 0, from: 1 }, { at: 6, from: 2 }] }, { from: 3, to: 5, text: 'Sail' }]
  const { words, seek } = await playerWith(undefined, [], lines)
  const at = (seconds) => { seek.value = seconds; seek.oninput(); return words() }
  assert.deepEqual(at(0), ['Paper boats'])
  assert.deepEqual(at(1.5), [['Paper ', 'boats'], 'Sail'])
  assert.deepEqual(at(2), [['Paper boats', ''], 'Sail'])
  assert.deepEqual(at(4), [['', 'Sail'], ''])
})

test('Play opens only the mix, then only the group left audible after a mute', async () => {
  const { play, inputs, decoded } = await playerWith()
  await play.onclick()
  assert.deepEqual(decoded, ['mix'])
  inputs[0].value = 0
  await inputs[0].oninput()
  assert.deepEqual(decoded, ['mix', 'two'])
})

test('a late group decode cannot keep muted audio or interrupt the newly selected mix', async () => {
  for (const pause of [true, false]) {
    let finish
    const pending = new Promise((resolve, reject) => { finish = pause ? resolve : reject })
    const { play, inputs, decoded, connected } = await playerWith(sound => sound === 'two' ? pending : { duration: 300 })
    inputs[0].value = 0
    inputs[0].oninput()
    const opening = play.onclick()
    await Promise.resolve()
    assert.deepEqual(decoded, ['two'])
    if (pause) play.onclick()
    const slider = inputs[pause ? 1 : 0]
    slider.value = pause ? 0 : 100
    slider.oninput()
    finish(pause ? { duration: 300 } : Error('obsolete'))
    await opening
    assert.equal(connected.length, pause ? 0 : 1)
    assert.deepEqual(decoded, pause ? ['two'] : ['two', 'mix'])
    assert.equal(play.textContent, pause ? 'Play' : 'Pause')
  }
})

test('choosing a part goes on playing from there, and stays silent when nothing plays', async () => {
  const { play, buttons, starts } = await playerWith(undefined, [{ name: 'Chorus', at: 40 }])
  await buttons[0].onclick()
  assert.deepEqual(starts, [])
  await play.onclick()
  await buttons[0].onclick()
  assert.deepEqual(starts, [40, 40])
  assert.equal(play.textContent, 'Pause')
})
