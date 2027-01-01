// Run after `node tools/build.mjs app`: node --test web/sheet.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { openWindow } from './blood-ui/window.js'
import { drainEffects, instantiate, lend, pull } from './wasm.js'

const appModule = new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url)))
const encode = (text) => new TextEncoder().encode(text)
const decode = (bytes) => new TextDecoder().decode(bytes)

/** Drives dist/app.wasm with keyboard and text events. */
function openApp() {
  const x = instantiate(appModule)
  const h = x.open_surface(1440, 900, 0)
  assert.ok(h, 'open_surface failed')
  const header = new Uint32Array(32)
  let now = 0n
  const step = (kind = 0, mods = 0, a = 0, b = 0) => {
    now += 16_666_667n
    const ok = lend(x, [header], (ptr, len) => {
      const res = x.step_surface(h, now, kind, mods, a, b, ptr, len)
      header.set(new Uint32Array(x.memory.buffer, ptr, len))
      return res
    })
    assert.ok(ok, 'step_surface failed')
  }
  const runCommand = (query) => {
    step(7, 1, 107, 0) // Ctrl+K
    step()
    const view = new DataView(header.buffer)
    const id = view.getBigUint64(56, true)
    const basis = view.getBigUint64(88, true)
    assert.ok(id !== 0n, 'command search field was not focused')
    const ok = lend(x, [encode(query)], (ptr, len) => x.edit_surface(h, id, (now += 16_666_667n), basis, 1, 0, 0, ptr, len))
    assert.ok(ok, 'edit_surface failed')
    step()
    step(7, 0, 13, 0) // Enter
    step()
  }
  const load = (project) => lend(x, [encode(JSON.stringify(project))], (ptr, len) => x.app_load(h, ptr, len))
  const save = () => JSON.parse(decode(pull(x, Uint8Array, (ptr, len) => x.app_save(h, ptr, len))))
  const sheet = () => decode(pull(x, Uint8Array, (ptr, len) => x.app_sheet_file(h, ptr, len)))
  const close = () => assert.ok(x.close_surface(h))
  step()
  return { x, h, step, runCommand, load, save, sheet, close }
}

/** Strict XML 1.0 well-formedness check for MusicXML output. */
function assertWellFormedXml(xml) {
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n'), 'missing XML declaration')
  let i = xml.indexOf('\n') + 1
  const space = (ch) => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r'
  const nameChar = (ch) => /[A-Za-z0-9_.:-]/.test(ch)
  const checkText = (text) => {
    for (let k = 0; k < text.length; k++) {
      const code = text.charCodeAt(k)
      assert.ok(code >= 32 || code === 9 || code === 10 || code === 13, `control character ${code}`)
      assert.notEqual(text[k], '<', 'unescaped < in text')
      if (text[k] === '&') {
        const end = text.indexOf(';', k)
        assert.ok(end > k && end - k <= 8, 'unterminated entity')
        assert.match(text.slice(k, end + 1), /^&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);$/)
        k = end
      }
    }
  }
  while (i < xml.length && space(xml[i])) i++
  if (xml.startsWith('<!DOCTYPE', i)) {
    const end = xml.indexOf('>', i)
    assert.ok(end > i, 'unclosed DOCTYPE')
    i = end + 1
  }
  const stack = []
  let roots = 0
  while (i < xml.length) {
    const next = xml.indexOf('<', i)
    const text = next === -1 ? xml.slice(i) : xml.slice(i, next)
    checkText(text)
    if (!stack.length) assert.equal(text.trim(), '', 'text outside root element')
    if (next === -1) break
    i = next
    if (xml[i + 1] === '/') {
      const end = xml.indexOf('>', i + 2)
      assert.ok(end > i + 2, 'unclosed closing tag')
      const name = xml.slice(i + 2, end)
      assert.equal(stack.pop(), name, `mismatched closing tag </${name}>`)
      i = end + 1
    } else {
      let j = i + 1
      while (j < xml.length && nameChar(xml[j])) j++
      const name = xml.slice(i + 1, j)
      assert.ok(name.length > 0, 'empty tag name')
      if (!stack.length) {
        roots++
        assert.equal(name, 'score-partwise')
      }
      while (j < xml.length && xml[j] !== '>' && !(xml[j] === '/' && xml[j + 1] === '>')) {
        assert.ok(space(xml[j]), `expected whitespace before attribute in <${name}>`)
        while (j < xml.length && space(xml[j])) j++
        if (xml[j] === '>' || xml[j] === '/') break
        const aStart = j
        while (j < xml.length && nameChar(xml[j])) j++
        assert.ok(j > aStart && xml[j] === '=', `invalid attribute in <${name}>`)
        j++
        const quote = xml[j]
        assert.ok(quote === '"' || quote === "'", `unquoted attribute in <${name}>`)
        const vEnd = xml.indexOf(quote, j + 1)
        assert.ok(vEnd > j, `unterminated attribute in <${name}>`)
        checkText(xml.slice(j + 1, vEnd))
        j = vEnd + 1
      }
      if (xml[j] === '/') {
        assert.equal(xml[j + 1], '>')
        i = j + 2
      } else {
        assert.equal(xml[j], '>')
        stack.push(name)
        i = j + 1
      }
    }
  }
  assert.equal(roots, 1, 'expected one root element')
  assert.deepEqual(stack, [], 'unclosed elements')
}

test('app_sheet_file handles empty state, bad handle and undersized buffer without trapping', () => {
  const app = openApp()
  try {
    assert.equal(app.x.app_sheet_file(app.h, 0, 0), 0)
    assert.equal(app.x.app_sheet_file(0n, 0, 0), 0)
    // Song without notes fires no effect 168.
    app.runCommand('Export sheet music of the song')
    assert.deepEqual(drainEffects(app.x, app.h), [])
    assert.equal(app.x.app_sheet_file(app.h, 0, 0), 0)
  } finally {
    app.close()
  }
})

test('app.wasm exports MusicXML on effect 168 for song, track and clips with pickup, triplets, drums and escaping', () => {
  const app = openApp()
  try {
    // Let app.wasm create authentic Synth and Drum machine tracks with valid device settings.
    app.runCommand('Add instrument track')
    app.runCommand('Add instrument track')
    app.runCommand('Add audio track')
    app.runCommand('Use instrument: Drum machine')
    const saved = app.save()
    assert.equal(saved.project.tracks[2].instrument.kind, 103)
    const third = 1 / 3
    saved.notes = [
      // Lead: 1-beat pickup on beat 2 of 3/4 bar 1, downbeat bar 2, triplets in bar 3.
      { id: 1, notes: [2, 1, 67, 0.8, 0, 3, 2, 72, 0.8, 0, 5, 1, 71, 0.7, 0, 6, third, 60, 0.8, 0, 6 + third, third, 62, 0.8, 0, 6 + 2 * third, third, 64, 0.8, 0] },
      // Bass enters on bar 2 (beat 3).
      { id: 2, notes: [0, 3, 48, 0.75, 0] },
      // Drums on bar 2.
      { id: 3, notes: [0, 0.25, 36, 0.9, 0, 1, 0.25, 38, 0.8, 0, 2, 0.25, 42, 0.7, 0] },
    ]
    saved.project.name = 'Café & Noël <1> "Live" \'26\''
    saved.project.bpm = 108
    saved.project.beats_per_bar = 3
    saved.project.tracks[0].name = 'Lead <1>'
    saved.project.tracks[1].name = 'Bass & "Low"'
    saved.project.tracks[2].name = 'Kit'
    const ids = saved.project.tracks.map((t) => t.id)
    const next = saved.project.next_id
    saved.project.clips = [
      { id: next, track: ids[0], sample: 1, name: 'Lead', start: 0, offset: 0, dur: 9, gain: 1, fade_in: 0, fade_out: 0, tempo: 60, pitch: 0, cross_in: 0, cross_out: 0 },
      { id: next + 1, track: ids[1], sample: 2, name: 'Bass', start: 3, offset: 0, dur: 3, gain: 1, fade_in: 0, fade_out: 0, tempo: 60, pitch: 0, cross_in: 0, cross_out: 0 },
      { id: next + 2, track: ids[2], sample: 3, name: 'Kit', start: 3, offset: 0, dur: 3, gain: 1, fade_in: 0, fade_out: 0, tempo: 60, pitch: 0, cross_in: 0, cross_out: 0 },
    ]
    saved.project.next_id = next + 10
    assert.ok(app.load(saved), 'app_load refused project with notes')
    app.step()
    // The new instruments have asked for their windows.
    drainEffects(app.x, app.h)

    // Whole song export -> effect 168 with arg 0.
    app.runCommand('Export sheet music of the song')
    assert.deepEqual(drainEffects(app.x, app.h), [[168, 0]])
    const need = app.x.app_sheet_file(app.h, 0, 0) >>> 0
    assert.ok(need > 200)
    // Undersized buffer returns required byte count without trapping.
    const tiny = new Uint8Array(8)
    assert.equal(lend(app.x, [tiny], (ptr, len) => app.x.app_sheet_file(app.h, ptr, len)) >>> 0, need)

    const xml = app.sheet()
    assert.equal(encode(xml).length, need)
    assertWellFormedXml(xml)
    assert.ok(xml.includes('<work-title>Café &amp; Noël &lt;1&gt; &quot;Live&quot; \'26\'</work-title>'))
    assert.ok(xml.includes('<part-name>Lead &lt;1&gt;</part-name>'))
    assert.ok(xml.includes('<part-name>Bass &amp; &quot;Low&quot;</part-name>'))
    assert.ok(xml.includes('<part-name>Kit</part-name>'))
    assert.ok(xml.includes('<beats>3</beats><beat-type>4</beat-type>'))
    assert.ok(xml.includes('<per-minute>108</per-minute>'))
    assert.ok(xml.includes('<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>'))
    assert.ok(xml.includes('<sign>percussion</sign>'))
    assert.ok(xml.includes('<unpitched>'))

    // Single track export via command search -> effect 168 with arg 1.
    app.runCommand('Kit Track')
    app.runCommand('Export sheet music of the track')
    assert.deepEqual(drainEffects(app.x, app.h), [[168, 1]])
    const trackXml = app.sheet()
    assertWellFormedXml(trackXml)
    assert.ok(trackXml.includes('<part-name>Kit</part-name>'))
    assert.ok(!trackXml.includes('<part-name>Lead &lt;1&gt;</part-name>'))

    // Selected clip export via command search -> effect 168 with arg 2.
    app.runCommand('Bass Clip')
    app.runCommand('Export sheet music of the selected clips')
    assert.deepEqual(drainEffects(app.x, app.h), [[168, 2]])
    const clipXml = app.sheet()
    assertWellFormedXml(clipXml)
    assert.ok(clipXml.includes('<part-name>Bass &amp; &quot;Low&quot;</part-name>'))
    assert.ok(!clipXml.includes('<part-name>Kit</part-name>'))
  } finally {
    app.close()
  }
})

test('a piano chord divides at middle C, a horn reads in G and MusicXML returns both at sounding pitch', async () => {
  const app = openApp()
  const back = await openWindow(appModule, 1440, 900, false)
  const run = (name) => assert.ok(lend(app.x, [encode(name)], (p, n) => app.x.app_run(app.h, p, n)), name)
  try {
    run('Add instrument track')
    run('Add instrument track')
    const saved = app.save(), p = saved.project
    p.tracks[0].name = 'Piano'
    p.tracks[1].name = 'Horn'
    p.key = { tonic: 0, scale: 0 }
    p.markers = [{ id: p.next_id++, beat: 0, name: 'Verse', colour: 0 }]
    saved.notes = [{ id: 1, notes: [0, 4, 59, 0.8, 0, 0, 4, 60, 0.8, 0] }, { id: 2, notes: [0, 4, 60, 0.8, 0] }]
    p.clips = p.tracks.map(({ id, name }, i) => ({
      id: p.next_id++, track: id, name, sample: i + 1, start: 0, offset: 0, dur: 4, gain: 1, fade_in: 0, fade_out: 0, tempo: 60, pitch: 0,
    }))
    assert.ok(app.load(saved))
    run('Show as sheet music')
    const view = JSON.parse(app.sheet())
    assert.deepEqual(view.parts[0].staves.map((s) => [s.clef, s.bars[0][0].heads[0].pitch]), [['treble', 60], ['bass', 59]])
    assert.deepEqual(view.parts[1].keys, [1])
    assert.equal(view.parts[1].staves[0].bars[0][0].heads[0].y, 6) // G4
    assert.equal(view.rehearsals[0].text, 'Verse')
    run('Export sheet music of the song')
    const xml = app.sheet()
    assert.match(xml, /<part-symbol>brace<\/part-symbol>/)
    assert.match(xml, /<rehearsal>Verse<\/rehearsal>/)
    assert.match(xml, /<fifths>1<\/fifths>[\s\S]*<chromatic>-7<\/chromatic>[\s\S]*<step>G<\/step><octave>4<\/octave>/)

    const { exports: x, handle } = back
    back.step(0)
    assert.ok(lend(x, [encode('Parts'), encode(xml)], (...slices) => x.app_score_open(handle, ...slices, -1, -1)))
    const [left, top, w, h] = back.step(20).controls.find((c) => c.name === 'Import').rect
    for (const kind of [3, 4, 5]) back.step(20 + kind * 20, kind, 0, (left + w / 2) * 16, (top + h / 2) * 16)
    const song = JSON.parse(decode(pull(x, Uint8Array, (ptr, len) => x.app_save(handle, ptr, len))))
    const pitches = song.project.clips.map((clip) => {
      const notes = song.notes.find((n) => n.id === clip.sample).notes
      return notes.filter((_, i) => i % 5 === 2).sort()
    })
    assert.deepEqual(pitches, [[59, 60], [60]])

    p.sheet = { concert: true, parts: [{ track: p.tracks[1].id, staff: 'Notes', pitch: 'F', open: [40, 45, 50, 55, 59, 64] }] }
    assert.ok(app.load(saved))
    run('Export sheet music of the song')
    assert.doesNotMatch(app.sheet(), /<transpose>/)
    assert.equal(app.save().project.sheet.parts[0].pitch, 'F')
  } finally {
    back.close()
    app.close()
  }
})
