// One song in a fresh Chromium profile. One JSON row per minute, including a partial final minute.
// node tools/long_session.mjs [--dist dist] [--short | --minutes 120] > session.jsonl
// --short is ten minutes. Memory is in bytes. A gap is a run of silent worklet blocks
// during the loop. silentSeconds sums their duration, including gaps spanning rows.
// Neither measures the output at the speakers.
import { once } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { ALT, CTRL, hands } from './restless/hands.mjs'
import { serve } from './serve.mjs'

// Instrument the copies served on localhost only. Weak references let unused modules go.
function watchModules() {
  if (typeof AudioWorkletProcessor !== 'undefined') return
  const modules = []
  globalThis.rememberModule = (x) => {
    if (x.memory) modules.push([x.bl_open ? 'engine' : x.app_save ? 'app' : 'other', new WeakRef(x.memory)])
  }
  globalThis.moduleSizes = () => {
    const result = []
    for (let i = modules.length - 1; i >= 0; i--) {
      const [name, ref] = modules[i]
      const memory = ref.deref()
      if (memory) result.push({ name, bytes: memory.buffer.byteLength })
      else modules.splice(i, 1)
    }
    return result
  }
  if (typeof document === 'undefined') {
    const channel = new BroadcastChannel('long-session')
    channel.onmessage = ({ data }) => {
      if (typeof data === 'number') channel.postMessage({ id: data, url: location.pathname, modules: moduleSizes() })
    }
  }
}

// Worklet reports can arrive after the next command. Decide which blocks belong to the
// continuous tone while rendering them.
export function countLoop(player, left, right) {
  if (!player.loopOn || !player.engine.x.bl_playing(player.engine.handle)) {
    player.wasQuiet = false
    return
  }
  player.playFrames = (player.playFrames ?? 0) + left.length
  let quiet = true
  for (let i = 0; i < left.length; i++) if (left[i] || right[i]) { quiet = false; break }
  if (quiet) {
    if (!player.wasQuiet) player.gaps = (player.gaps ?? 0) + 1
    player.silentFrames = (player.silentFrames ?? 0) + left.length
  }
  player.wasQuiet = quiet
}

// The old counts belong to one audio node. Keep the prior report on that node so a
// replacement starts at zero and a late report from the retired node can be ignored.
export function countReport(page, node, port, report) {
  if (node.port !== port || !report) return
  const old = node.lastSession
  page.loopGaps += report.gaps - (old?.gaps ?? 0)
  page.loopSeconds += report.seconds - (old?.seconds ?? 0)
  page.silentSeconds += report.silent - (old?.silent ?? 0)
  node.lastSession = report
  page.sessionAudio = report
}

export async function sessionServer(dist) {
  const files = new Map()
  async function instrument(name, marker, addition) {
    const text = files.get('/' + name) ?? await readFile(join(dist, name), 'utf8')
    if (!text.includes(marker)) throw Error('Update the long session probe for ' + name)
    files.set('/' + name, text.replace(marker, () => marker + '\n' + addition))
  }
  await instrument('wasm.js', 'x.__wasm_call_ctors()', '  globalThis.rememberModule?.(x)')
  files.set('/wasm.js', `(${watchModules})();\n` + files.get('/wasm.js'))
  // Word 4 is loop_on in both plan versions. Recording runs with the loop off.
  await instrument('worklet.js', 'const code = this.engine.plan(message.words, true)', `
        if (!code) this.loopOn = message.words[4] === 1`)
  // What the engine holds, for who wants to look into it.
  await instrument('worklet.js', 'receive(message) {', "    if (message.type === 'copy') return this.port.postMessage({ copy: this.engine.x.memory.buffer.slice() })")
  await instrument('worklet.js', 'right.set(this.engine.right)', '      countLoop(this, left, right)')
  await instrument('worklet.js', "const state = { type: 'state',", `
      session: {
        gaps: this.gaps ?? 0, seconds: (this.playFrames ?? 0) / sampleRate,
        silent: (this.silentFrames ?? 0) / sampleRate, engine: x.memory.buffer.byteLength,
        load: this.load.last, families: globalThis.familyBytes?.(x) ?? 0,
      },`)
  // The instruments of blood-sound have a memory of their own beside the engine's.
  await instrument('families.js', 'other.__wasm_call_ctors()', `
  const own = (globalThis.familyMemories ??= new WeakMap())
  own.set(x, other.memory)
  globalThis.familyBytes = (x) => own.get(x)?.buffer.byteLength ?? 0
  globalThis.rememberModule?.(other)`)
  files.set('/worklet.js', countLoop + '\n' + files.get('/worklet.js'))
  await instrument('audio.js', 'node.port.onmessage = ({ data }) => {', `      if (data.copy) return window.sessionCopy?.(data.copy)
      countReport(window, node, port, data.session)
      window.sessionPort = node.port`)
  files.set('/audio.js', countReport + '\n' + files.get('/audio.js'))

  const app = serve(dist)
  return createServer((request, response) => {
    // Chrome only reports memory attributed to workers in an isolated page.
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
    if (!files.has(request.url)) return app.emit('request', request, response)
    response.writeHead(200, { 'content-type': 'text/javascript' })
    response.end(files.get(request.url))
  })
}

// Chrome may wait until its next collection to report the breakdown. Keep the age with the numbers.
export function observe() {
  const channel = new BroadcastChannel('long-session')
  const frames = []
  let workers = [], id = 0, last, memory, measuring = false
  window.loopGaps = window.loopSeconds = window.silentSeconds = 0
  channel.onmessage = ({ data }) => { if (data.id === id) workers.push(data) }
  function frame(now) {
    if (last !== undefined) frames.push(now - last)
    last = now
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  function measure() {
    if (measuring || !performance.measureUserAgentSpecificMemory) return
    measuring = true
    performance.measureUserAgentSpecificMemory().then(({ bytes, breakdown }) => {
      let workerBytes = 0
      for (const part of breakdown) if (part.attribution.some((a) => a.scope.includes('Worker'))) workerBytes += part.bytes
      memory = { total: bytes, workerBytes, at: performance.now() }
    }).catch(() => {}).finally(() => { measuring = false })
  }
  measure()
  window.sampleSession = async () => {
    workers = []
    channel.postMessage(++id)
    await new Promise((resolve) => setTimeout(resolve, 200))
    const sorted = frames.splice(0).sort((a, b) => a - b)
    const audio = window.sessionAudio
    const { loopSeconds, loopGaps, silentSeconds } = window
    window.loopGaps = window.loopSeconds = window.silentSeconds = 0
    measure()
    return {
      pageWasm: robot.app.memory.buffer.byteLength, modules: moduleSizes(), audioWasm: audio?.engine ?? null, workers,
      total: memory?.total ?? null, workerBytes: memory?.workerBytes ?? null,
      memoryAgeSeconds: memory ? Math.round((performance.now() - memory.at) / 1000) : null,
      loopSeconds, gaps: loopSeconds ? loopGaps : null, silentSeconds: loopSeconds ? silentSeconds : null,
      frameP50: sorted[Math.floor(sorted.length / 2)], frameP95: sorted[Math.floor(sorted.length * 0.95)],
      longestFrame: sorted.at(-1),
    }
  }
}

// Four seconds at 48 kHz. The loop itself has no rest in which to mistake silence for a gap.
function tone() {
  const bytes = 4 * 48000 * 2
  const wav = Buffer.alloc(44 + bytes)
  wav.write('RIFF')
  wav.writeUInt32LE(36 + bytes, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(48000, 24)
  wav.writeUInt32LE(96000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(bytes, 40)
  for (let i = 0; i < bytes / 2; i++) wav.writeInt16LE(Math.round(6000 * Math.sin(i * Math.PI / 100)), 44 + i * 2)
  return wav
}

async function session(robot, minutes) {
  const { page, act, controls, song } = robot
  const key = (key, mods) => act({ do: 'key', key, mods })
  const has = async (label) => (await controls()).some((item) => item.name === label)
  async function until(label, check) {
    for (const end = Date.now() + 15000; Date.now() < end; await delay(100)) if (await check()) return
    const { project } = await song()
    throw Error(`Waiting for ${label}. Tracks ${project.tracks.map(t => t.name)}, clips on ${project.clips.map(c => c.track)}, loop ${project.loop_on}.  ${(await robot.look()).notice}${(await controls()).slice(0, 20).map((item) => item.name).join(', ')}`)
  }
  async function press(on) {
    await until(on, () => has(on))
    await act({ do: 'click', on })
  }
  const undo = () => key('z', CTRL)
  const clipCount = async () => (await song()).project.clips.length
  const saved = async () => {
    const current = await song()
    const starts = JSON.stringify(current.project.clips.map((clip) => clip.start))
    await until('the autosave', () => page.run(`robot.stored().then(s => s &&
      JSON.stringify(s.project.clips.map(c => c.start)) === '${starts}' &&
      s.project.tracks.length === ${current.project.tracks.length})`))
  }
  await page.run(`(${observe})()`)
  await writeFile(join(page.profile, 'tone.wav'), tone())
  await act({ do: 'drop', file: 'tone.wav', x: 209, y: 135 })
  await until('one tone', async () => await clipCount() === 1)
  await saved()
  const original = (await song()).project.clips[0]
  const select = () => act({ do: 'click', x: 228, y: 105 })
  await select()
  await key('l', CTRL)
  await key('Home')
  await key(' ')
  await until('playback', () => has('Pause (Space)'))

  async function cycle() {
    await press('Mixer')
    await press('Mixer')
    await select()
    await key('d', CTRL)
    await until('duplicate', async () => await clipCount() === 2)
    // The first clip stays put so the loop still plays while the duplicate moves.
    const before = (await song()).project.clips.map((clip) => clip.start)
    await act({ do: 'drag', x: 324, y: 105, dx: 48, dy: 0 })
    if ((await song()).project.clips.every((clip, i) => clip.start === before[i])) throw Error('The duplicate did not move')
    await saved()
    await undo()
    await undo()
    await until('one clip after undo', async () => await clipCount() === 1)
    if (await has('Pause (Space)')) await press('Pause (Space)')
    await key('Home')
    // The loop recorder keeps alternative takes. Here we want an ordinary clip.
    if ((await song()).project.loop_on) await press('Loop (Ctrl+L)')
    await key('t', ALT)
    const track = (await song()).project.tracks.at(-1)
    await press('Record')
    await press('Arm ' + track.name)
    // Chrome remembers the input name between takes even while it is reopening.
    await until('the test microphone', () => has('Measure delay'))
    await press('Off')
    await press('Start recording')
    await delay(1700)
    await press('Stop recording')
    await until('a recorded clip', async () => (await song()).project.clips.some((clip) => clip.track === track.id))
    await saved()
    if (await has('Dismiss')) await press('Dismiss')
    await press('Close panel')
    // Take the recording and its track out of the song. Undo history is allowed to keep the audio.
    for (let i = 0; i < 5 && (await song()).project.tracks.length > 1; i++) await undo()
    const { project } = await song()
    if (project.tracks.length !== 1 || project.clips.length !== 1 || project.clips[0].id !== original.id) throw Error('Undo did not restore the loop')
    if (!project.loop_on) {
      await select()
      await key('l', CTRL)
    }
    await saved()
    await key('Home')
    if (await has('Play (Space)')) await key(' ')
    await until('the loop to resume', () => has('Pause (Space)'))
  }

  const start = performance.now()
  for (let i = 1; i <= Math.ceil(minutes); i++) {
    await cycle()
    await delay(Math.max(0, start + Math.min(i, minutes) * 60000 - performance.now()))
    await robot.healthy()
    const { usedSize, backingStorageSize } = await page.send('Runtime.getHeapUsage')
    const { targetInfos } = await page.send('Target.getTargets')
    const metrics = await page.run('sampleSession()')
    console.log(JSON.stringify({
      seconds: Math.round((performance.now() - start) / 1000), cycles: i,
      heap: usedSize, backingStorage: backingStorageSize, workerCount: targetInfos.filter((t) => t.type === 'worker').length,
      ...metrics,
    }))
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({ options: {
    dist: { type: 'string', default: 'dist' }, short: { type: 'boolean' }, minutes: { type: 'string' },
  } })
  const minutes = values.short ? 10 : Number(values.minutes ?? 120)
  if (!(minutes > 0 && Number.isFinite(minutes)) || (values.short && values.minutes)) throw Error('Choose --short or a positive --minutes value')

  const server = await sessionServer(values.dist)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let robot
  try {
    robot = await hands(`http://127.0.0.1:${server.address().port}/`)
    await session(robot, minutes)
  } finally {
    server.close()
    await robot?.close()
  }
}
