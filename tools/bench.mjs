// Run after building, optionally with --compare path/to/main/dist.
import assert from 'node:assert/strict'
import { appendFileSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Engine } from '../web/engine.js'
import { alloc, instantiate, lend, pull } from '../web/wasm.js'

const BLOCK = 128
const ROUNDS = 5
const encode = (value) => new TextEncoder().encode(JSON.stringify(value))
function quantile(values, q) {
  const sorted = [...values].sort((a, b) => a - b)
  const i = (sorted.length - 1) * q
  return sorted[Math.floor(i)] + (i % 1) * (sorted[Math.ceil(i)] - sorted[Math.floor(i)])
}
const median = (values) => quantile(values, 0.5)
const mad = (values, center) => median(values.map((value) => Math.abs(value - center)))

/** Compare matched runs. One pause or one unusually quick baseline cannot trigger a warning. */
export function compare(base, current) {
  assert.equal(base.length, current.length)
  assert.ok(base.length >= 3)
  const changes = []
  for (const name of Object.keys(base[0])) {
    const before = base.map((run) => run[name])
    const after = current.map((run) => run[name])
    const ratios = after.map((value, i) => value / before[i] - 1)
    assert.ok(ratios.every(Number.isFinite), name)
    const change = median(ratios)
    // A wildly varying baseline can make even five improvements look consistent. Include the
    // scatter of each build as well as that of the ratios, all relative to the typical cost.
    const a = median(before), b = median(after)
    const noise = 4 * Math.max(mad(ratios, change), mad(before, a) / a, mad(after, b) / b)
    if (Math.abs(change) <= Math.max(0.05, noise)) continue
    if (!ratios.every((r) => r * Math.sign(change) > 0.03)) continue
    const failed = change >= 0.25 && ratios.every((r) => r >= 0.15)
    changes.push({ name, before: a, after: b, change, noise, failed })
  }
  return changes
}

function timed(action) {
  const start = performance.now()
  action()
  return performance.now() - start
}

// Always ask this build's own app for a complete plan. In v2 material 0 means nothing is cached.
export function plan(x, handle) {
  return pull(x, Float64Array, (p, n) =>
    x.app_plan.length === 4 ? x.app_plan(handle, 0, p, n) : x.app_plan(handle, p, n))
}

function surface(x) {
  const h = x.open_surface(1440, 900, 0)
  assert(h)
  const header = alloc(x, 32 * 4)
  let now = 0n
  function step(kind = 0, mods = 0, a = 0, b = 0) {
    now += 16_666_667n
    assert(x.step_surface(h, now, kind, mods, a, b, header, 32))
  }
  const load = (data) => lend(x, [data], (p, n) => assert(x.app_load(h, p, n), 'Project refused'))
  const save = () => pull(x, Uint8Array, (p, n) => x.app_save(h, p, n))
  step()
  return { x, h, step, load, save }
}

// Build the real demo arrangement using inexpensive waveforms of the proper lengths.
function demo({ x, h, save }) {
  const wave = Float32Array.from({ length: 16384 }, (_, i) => 0.2 * Math.sin(i * 0.03))
  const ids = ['Drums', 'Bass', 'Chords', 'Lead'].map((name, index) => {
    const frames = Math.round((index ? 16 : 8) * 60 / 112 * 48000)
    const id = lend(x, [new TextEncoder().encode(name)], (p, n) => x.app_import_begin(h, p, n, 48000, 2, frames))
    assert(id)
    for (let i = 0; i < frames; i += wave.length) {
      lend(x, [wave.subarray(0, frames - i)], (p, n) => assert(x.app_import_feed(h, id, p, n, p, n)))
    }
    return id
  })
  lend(x, [Uint32Array.from(ids)], (p, n) => assert(x.app_demo(h, p, n)))
  return JSON.parse(new TextDecoder().decode(save()))
}

function project(song, tracks) {
  const p = song.project
  const rows = Array.from({ length: tracks }, (_, i) => ({ ...p.tracks[i % 4], id: i + 1 }))
  const clips = Array.from({ length: 5000 }, (_, i) => ({
    ...p.clips[0], id: tracks + i + 1, track: 1 + i % tracks, start: 2 * Math.floor(i / tracks), dur: 1,
  }))
  return { ...song, project: { ...p, bpm: 120, tracks: rows, clips, next_id: tracks + 5001,
    loop_on: true, loop_start: 0, loop_end: 0.25 } }
}

function mixedProject(song, tracks, groups, returns) {
  const p = song.project
  const base = p.tracks[0]
  let id = 1
  const rows = []
  const groupIds = Array.from({ length: groups }, () => {
    const gid = id++
    rows.push({ ...base, id: gid, name: 'G' + gid, kind: 1, group: 0, sends: [], effects: [], lanes: [] })
    return gid
  })
  const returnIds = Array.from({ length: returns }, (_, i) => id + tracks + i)
  const clips = []
  for (let i = 0; i < tracks; i++) {
    const tid = id++
    rows.push({
      ...base, id: tid, name: 'T' + i, kind: 0, group: groupIds[i % groups], gain: 0.05,
      sends: [{ id: 0, to: returnIds[i % returns], gain: 0.25, before: false }],
      effects: [
        { id: 0, kind: 13, on: true, params: [100, 0, 0, 0, 0] },
        { id: 0, kind: 10, on: true, params: [12, 12000, 100] },
      ],
      lanes: [{ target: 0, param: 0, points: [{ beat: 0, value: 0.04 }, { beat: 0.5, value: 0.06 }] }],
    })
    clips.push({ ...p.clips[0], id: 0, track: tid, start: 0, dur: 1 })
  }
  for (let i = 0; i < returns; i++) {
    const rid = id++
    rows.push({ ...base, id: rid, name: 'R' + i, kind: 2, group: 0, sends: [], effects: [], lanes: [] })
  }
  for (const row of rows) {
    for (const s of row.sends) s.id = id++
    for (const d of row.effects) d.id = id++
  }
  for (const c of clips) c.id = id++
  return { ...song, project: { ...p, bpm: 120, tracks: rows, clips, next_id: id,
    loop_on: true, loop_start: 0, loop_end: 0.25 } }
}

function audioCase(module, rate, sample, plans) {
  const engine = new Engine(module, rate)
  const { x, handle } = engine
  assert(engine.begin(sample, 2, rate))
  const wave = Float32Array.from({ length: 16384 }, (_, i) => 0.1 * Math.sin(i * 0.02))
  for (let at = 0; at < rate; at += wave.length) {
    const part = wave.subarray(0, rate - at)
    assert(engine.write(sample, at, [part, part]))
  }
  const render = () => {
    const frames = x.bl_render(handle, engine.leftPtr, BLOCK, engine.rightPtr, BLOCK)
    assert.equal(frames, BLOCK)
  }
  assert.equal(engine.plan(plans[1]), 0)
  assert(x.bl_play(handle, 0))
  for (let i = 0; i < 32; i++) render()
  assert.ok(engine.meters()[0] > 0, 'The engine must be mixing audible clips')
  return (record, label) => {
    const percent = rate / (10 * BLOCK)
    const edits = []
    for (let i = 0; i < 24; i++) {
      assert.equal(engine.plan(plans[i % 2]), 0)
      edits.push(timed(render) * percent)
      // Let the 3 ms plan transition settle, even at 96 kHz.
      render()
      render()
    }
    record(label + ' · first block (% of budget)', edits)
    // 128 consecutive blocks cross the 125 ms loop at least once, even at 96 kHz.
    const loop = Array.from({ length: 128 }, () => timed(render) * percent)
    assert.ok(x.bl_position(handle) < 0.125)
    record(label + ' · looping (% of budget)', loop)
  }
}

function draw({ x, h, step, load }, data, large, record) {
  load(data)
  const label = large ? '100 tracks / 5,000 clips' : 'Demo'
  const meters = new Float32Array(2 + 2 * (large ? 100 : 4))
  const play = (i) => {
    x.app_transport(h, i / 60, 1)
    lend(x, [meters.fill((i % 10) / 10)], (p, n) => x.app_meters(h, p, n))
  }
  for (let i = 0; i < 4; i++) { play(i); step() }
  const frames = (name, action) => {
    const times = Array.from({ length: 20 }, (_, i) => {
      play(i + 4)
      return timed(() => action(i))
    })
    record(label + ' · ' + name + ' (ms)', times)
  }
  frames('playing', () => step())
  frames('scrolling', (i) => {
    assert(x.app_wheel(h, 600, 300, i % 2 ? -40 : 40, 0, 0))
    step()
  })
  // Grab a clip header on the first track. Pointer coordinates are in sixteenths of a pixel.
  const pointer = (kind, dx) => step(kind, 0, ((large ? 217 : 395) + dx) * 16, 105 * 16)
  const revision = x.app_revision(h)
  pointer(3, 0)
  pointer(4, 0)
  frames('dragging', (i) => pointer(3, 12 + 4 * i))
  pointer(5, 88)
  assert.notEqual(x.app_revision(h), revision, label + ' drag did not edit a clip')
}

function memory(app, data) {
  const { x, h, step, load } = app
  load(data)
  step()
  for (let i = 0; i < 100; i++) {
    const before = x.app_revision(h)
    step(7, 4, 116) // Alt+T adds a track.
    const edited = x.app_revision(h)
    assert.notEqual(edited, before)
    step(7, 1, 122) // Ctrl+Z
    assert.notEqual(x.app_revision(h), edited)
  }
  return x.memory.buffer.byteLength
}

/** Prepare each wasm pair once so compilation and project generation are outside the timed regions. */
export function prepare(dir, distributions) {
  const engine = readFileSync(join(dir, 'engine.wasm'))
  const ui = readFileSync(join(dir, 'app.wasm'))
  const module = new WebAssembly.Module(engine)
  const app = surface(instantiate(new WebAssembly.Module(ui)))
  const song = demo(app)
  const small = encode(song), large = encode(project(song, 100))
  const cases = []
  for (const tracks of [8, 40, 128]) {
    const saved = project(song, tracks)
    const plans = [0.8, 1].map((gain) => {
      saved.project.master_gain = gain
      app.load(encode(saved))
      return plan(app.x, app.h)
    })
    for (const rate of [48000, 96000]) {
      const run = audioCase(module, rate, saved.project.clips[0].sample, plans)
      cases.push({ run, label: tracks + ' tracks / 5,000 clips / ' + rate / 1000 + ' kHz' })
    }
  }
  const mixed = mixedProject(song, 128, 16, 8)
  const mixedPlans = [0.8, 1].map((gain) => {
    mixed.project.master_gain = gain
    app.load(encode(mixed))
    return plan(app.x, app.h)
  })
  for (const rate of [48000, 96000]) {
    const run = audioCase(module, rate, mixed.project.clips[0].sample, mixedPlans)
    cases.push({ run, label: '128 tracks / 16 groups / 8 returns / sends + auto + 2 fx / ' + rate / 1000 + ' kHz' })
  }
  const sizes = {
    'engine.wasm (bytes)': engine.length,
    'app.wasm (bytes)': ui.length,
    'Scripts (bytes)': readdirSync(dir, { recursive: true }).filter((file) => file.endsWith('.js')).reduce((sum, file) => sum + statSync(join(dir, file)).size, 0),
    'App memory after 100 edits and undos (bytes)': memory(app, large),
  }
  return () => {
    const metrics = { ...sizes }
    function record(name, times) {
      if (distributions) (distributions[name] ??= []).push(...times)
      metrics[name + ' · median'] = median(times)
      metrics[name + ' · p99'] = quantile(times, 0.99)
      metrics[name + ' · worst'] = Math.max(...times)
    }
    for (const { run, label } of cases) run(record, label)
    metrics['Compile the app and draw its first frame (ms)'] = timed(() => surface(instantiate(new WebAssembly.Module(ui))))
    metrics['Load 5,000 clips (ms)'] = timed(() => app.load(large))
    metrics['Save 5,000 clips (ms)'] = timed(app.save)
    draw(app, small, false, record)
    draw(app, large, true, record)
    return metrics
  }
}

export function measure(current, base) {
  const runs = [], references = []
  for (let i = 0; i < ROUNDS; i++) {
    if (base && i % 2 === 0) references.push(base())
    runs.push(current())
    if (base && i % 2 === 1) references.push(base())
  }
  return { runs, references }
}

function report(dir) {
  const distributions = {}
  const current = prepare(fileURLToPath(new URL('../dist/', import.meta.url)), dir ? null : distributions)
  const base = dir && prepare(dir)
  const { runs, references } = measure(current, base)
  const lines = ['## Bloodline performance', '']
  let failed = false
  if (base) {
    const changes = compare(references, runs)
    lines.push('| Measurement | Main | PR | Change | Noise |', '|---|---:|---:|---:|---:|')
    if (!changes.length) lines.push('| No repeated change above noise | | | | |')
    for (const { name, before, after, change, noise, failed: loss } of changes) {
      lines.push(`| ${name} | ${before.toFixed(2)} | ${after.toFixed(2)} | ${(change * 100).toFixed(1)}% | ${(noise * 100).toFixed(1)}% |`)
      failed ||= loss
    }
  } else {
    lines.push('| Measurement | Median | p99 | Worst |', '|---|---:|---:|---:|')
    for (const [name, values] of Object.entries(distributions)) {
      const stats = [median(values), quantile(values, 0.99), Math.max(...values)]
      lines.push(`| ${name} | ${stats.map((v) => v.toFixed(2)).join(' | ')} |`)
    }
    for (const name of Object.keys(runs[0])) {
      if (name.includes(' · ')) continue
      lines.push(`| ${name} | ${median(runs.map((run) => run[name])).toFixed(2)} | | |`)
    }
  }
  const text = lines.join('\n') + '\n'
  console.log(text)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text)
  if (failed) process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  if (args.length && (args.length !== 2 || args[0] !== '--compare')) throw Error('Usage: node tools/bench.mjs [--compare other/dist]')
  report(args[1])
}
