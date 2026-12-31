// What a long evening leaves behind: 100 edits a minute while the song plays, with panels, recordings and other songs.
// node tools/long_evening.mjs [--dist dist] [--minutes 20] > evening.jsonl     Prints one line of JSON a minute.
// Memory is in bytes, after a forced garbage collection. Times are in ms and mean little on a busy computer.
// `edit` is one step of the app for a key or the pointer, `picture` one frame with what it draws, and `block` the part of
// its time that a block of sound needs, on average. `held` is how many recordings the audio thread has, and their bytes.
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { observe, sessionServer } from './long_session.mjs'
import { ALT, CTRL, hands, SHIFT } from './restless/hands.mjs'

const EDITS = 100
// Those without a key to close them are closed by the command that opens them.
const PANELS = ['Mixer or arrangement', 'Undo steps…', 'Preferences: Audio', 'Notes', 'What is heavy?', 'Meters']
const TOGGLES = ['Mixer or arrangement', 'Notes', 'Meters']
const { values } = parseArgs({ options: { dist: { type: 'string', default: 'dist' }, minutes: { type: 'string', default: '20' } } })
const minutes = Number(values.minutes)
if (!(minutes >= 1 && Number.isFinite(minutes))) throw Error('Give --minutes of at least 1')

/** Some seconds of a stereo tone that no other recording has, as a WAV file. */
function tone(number, seconds) {
  const frames = seconds * 48000
  const file = Buffer.alloc(44 + 4 * frames)
  file.write('RIFF', 0); file.writeUInt32LE(36 + 4 * frames, 4); file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(2, 22); file.writeUInt32LE(48000, 24)
  file.writeUInt32LE(192000, 28); file.writeUInt16LE(4, 32); file.writeUInt16LE(16, 34); file.write('data', 36); file.writeUInt32LE(4 * frames, 40)
  for (let i = 0; i < 2 * frames; i++) file.writeInt16LE(Math.round(6000 * Math.sin((i >> 1) * (0.02 + number * 0.0003))), 44 + 2 * i)
  return file
}

/** Runs in the page: times each step of the app that has input, and each frame that draws. */
function clocks() {
  const times = (window.eveningTimes = { edits: [], pictures: [], blocks: [] })
  setInterval(() => window.sessionAudio?.load >= 0 && times.blocks.push(window.sessionAudio.load), 1000)
  const step = robot.app.step_surface
  let steps = 0
  robot.app.step_surface = (...args) => {
    steps++
    const start = performance.now()
    try { return step(...args) } finally { if (args[2]) times.edits.push(performance.now() - start) }
  }
  // What the audio thread was given and did not have to drop. A new song drops all.
  const held = (window.eveningHeld = new Map())
  const post = MessagePort.prototype.postMessage
  MessagePort.prototype.postMessage = function (message, ...rest) {
    if (message?.type === 'begin') held.set(message.id, message.channels * message.frames * 4)
    if (message?.type === 'drop') held.delete(message.id)
    return post.call(this, message, ...rest)
  }
  const ask = window.requestAnimationFrame
  window.requestAnimationFrame = (action) => ask.call(window, (now) => {
    const before = steps, start = performance.now()
    try { return action(now) } finally { if (steps > before) times.pictures.push(performance.now() - start) }
  })
}

const median = (list) => (list.length ? list.sort((a, b) => a - b)[list.length >> 1] : null)

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null)

const server = await sessionServer(values.dist)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
let robot
try {
  robot = await hands(`http://127.0.0.1:${server.address().port}/`)
  const { page, act, controls, song } = robot
  const key = (name, mods) => act({ do: 'key', key: name, mods })
  const names = async () => (await controls()).map(({ name }) => name)
  async function until(what, check, ms = 20_000) {
    for (const end = Date.now() + ms; Date.now() < end; await delay(50)) if (await check()) return
    throw Error(`Waited in vain for ${what}. ${(await robot.look()).notice} On the screen: ${(await names()).slice(0, 40).join(', ')}`)
  }
  const clips = async () => (await song()).project.clips
  const revision = async () => (await robot.look()).revision
  const play = async (on) => {
    if ((await names()).includes('Pause (Space)') === on) return
    await key(' ')
    await until(on ? 'playing' : 'stopping', async () => (await names()).includes('Pause (Space)') === on)
  }
  const first = () => act({ do: 'click', x: 228, y: 105 })
  const stored = async () => {
    const now = JSON.stringify((await clips()).map((clip) => clip.start))
    await until('the autosave', () => page.run(`robot.stored().then((s) => !!s && JSON.stringify(s.project.clips.map((c) => c.start)) === '${now}')`).catch(() => false))
  }
  let tones = 0
  async function bring(x, y, seconds) {
    const count = (await clips()).length
    const name = `tone-${++tones}`
    const file = join(page.profile, name + '.wav')
    await writeFile(file, tone(tones, seconds))
    const data = { items: [], files: [file], dragOperationsMask: 1 }
    for (const type of ['dragEnter', 'dragOver', 'drop']) await page.send('Input.dispatchDragEvent', { type, x, y, data })
    await until('the recording', async () => (await clips()).length > count)
    return name
  }

  await page.run(`(${observe})()`)
  await page.send('Performance.enable')
  await page.send('HeapProfiler.enable')
  await page.run(`(${clocks})()`)

  // Two songs of one recording each. It plays in a loop, so the view stays at its place.
  async function begin() {
    await bring(209, 135, 4)
    await first()
    await key('l', CTRL)
    await act({ do: 'click', on: 'Follow tempo' })
    await stored()
  }
  await begin()
  await act({ do: 'find', name: 'New project' })
  await until('an empty song', async () => !(await clips()).length)
  await begin()

  async function other() {
    await play(false)
    await stored()
    await act({ do: 'find', name: 'Songs…' })
    await until('the other song', async () => (await names()).includes('Open'))
    const before = JSON.stringify((await song()).project.samples ?? (await song()).project.clips)
    await act({ do: 'click', on: 'Open' })
    await until('the change of songs', async () => JSON.stringify((await song()).project.samples ?? (await song()).project.clips) !== before && !(await names()).includes('Open'))
  }

  let done = 0, panel = 0
  /** Five edits: a copy, two moves, a fade, and away again. */
  async function edits(round) {
    const before = await revision()
    await first()
    await key('d', CTRL)
    await key('ArrowRight', CTRL)
    await key('ArrowRight', CTRL | SHIFT)
    await key('ArrowUp', round % 2 ? ALT : ALT | SHIFT)
    if (await revision() === before) throw Error('The edits do nothing')
    await key('Delete')
    done += 5
    if (round % 5 === 0) {
      await key('z', CTRL)
      await key('z', CTRL | SHIFT)
      done += 2
    }
  }

  const start = performance.now()
  for (let minute = 1; minute <= minutes; minute++) {
    const from = done
    // Not at the end of a minute, as a change of songs lets go of all recordings.
    if (minute % 5 === 1 && minute > 1) await other()
    await play(true)
    for (let round = 0; done - from < EDITS; round++) {
      await edits(round)
      if (round % 4 === 2) {
        const name = PANELS[panel++ % PANELS.length]
        await act({ do: 'find', name })
        await delay(100)
        if (TOGGLES.includes(name)) await act({ do: 'find', name })
        await key('Escape')
      }
      if (round === 4) {
        // The recording follows the tempo, so a new one means new sound.
        await act({ do: 'click', on: 'Tempo, beats per minute' })
        await act({ do: 'type', text: String(100 + minute) })
        done++
      }
      if (round === 8) {
        // A recording comes from a file, on a track of its own that is deleted again.
        const tracks = async () => String((await song()).project.tracks.map((track) => track.id))
        const before = await tracks()
        const name = await bring(700, 400, 20)
        // The first control with this name is in the list of files.
        await act({ do: 'click', on: name, nth: 1 })
        await act({ do: 'find', name: 'Delete track' })
        await until('the recording to go', async () => await tracks() === before)
      }
      // The edits are spread over the minute.
      await delay(Math.max(0, start + 60_000 * (minute - 1 + 0.85 * (done - from) / EDITS) - performance.now()))
    }
    await delay(Math.max(0, start + 60_000 * minute - performance.now()))
    await robot.healthy()
    await page.send('HeapProfiler.collectGarbage')
    const { usedSize } = await page.send('Runtime.getHeapUsage')
    const { metrics } = await page.send('Performance.getMetrics')
    const metric = (name) => metrics.find((m) => m.name === name)?.value
    const { targetInfos } = await page.send('Target.getTargets')
    const now = await page.run('sampleSession()')
    const times = await page.run('Object.fromEntries(Object.entries(eveningTimes).map(([name, list]) => [name, list.splice(0)]))')
    console.log(JSON.stringify({
      minute, late: Math.round((performance.now() - start) / 1000 - 60 * minute), edits: done, heap: usedSize, nodes: metric('Nodes'), listeners: metric('JSEventListeners'),
      elements: await page.run('document.querySelectorAll("*").length'),
      workers: targetInfos.filter((t) => t.type === 'worker').length, app: now.pageWasm, engine: now.audioWasm, held: await page.run('[eveningHeld.size, [...eveningHeld.values()].reduce((a, b) => a + b, 0)]'),
      total: now.total, edit: median(times.edits), picture: median(times.pictures), block: mean(times.blocks),
      stored: await page.run('navigator.storage.estimate().then((e) => e.usage)'),
    }))
  }
} finally {
  server.close()
  await robot?.close()
}
