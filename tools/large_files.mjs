// Opens large made-up files of other programs in Chrome and says how long that takes. Run node tools/build.mjs first.
//
//   node tools/large_files.mjs                 all of them
//   node tools/large_files.mjs reaper,midi     only some
//   --build ../other/dist                      another build
//
// "Reading" lasts from the drop until the panel of the import is there, and "adding" from its button until the song is saved.
// "Longest pause" is the longest time in which the page could not answer.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import { zipFiles } from '../web/export-zip.js'
import { open } from './browser.mjs'
import { largeSet } from './live_sets/large.mjs'
import { serve } from './serve.mjs'

const TRACKS = 200, CLIPS = 25, NOTES = 20 // 200 tracks with 5,000 clips and 100,000 notes in all
const list = (count, make) => Array.from({ length: count }, (_, i) => make(i))
const key = (i) => 36 + (i * 7) % 48

function reaper() {
  const item = (t, c) => `<ITEM\nPOSITION ${c * 8}\nLENGTH 8\nNAME "Part ${c}"\n<SOURCE MIDI\nHASDATA 1 960 QN\n${
    list(NOTES, (n) => `E 0 90 ${key(t + n).toString(16)} 60\nE 480 80 ${key(t + n).toString(16)} 00`).join('\n')}\n>\n>`
  return `<REAPER_PROJECT 0.1 "7.0" 0\nTEMPO 120 4 4\n${list(TRACKS, (t) => `<TRACK\nNAME "Track ${t}"\n${list(CLIPS, (c) => item(t, c)).join('\n')}\n>`).join('\n')}\n>\n`
}

function dawproject() {
  const notes = (t) => list(NOTES, (n) => `<Note time="${n / 2}" duration="0.5" channel="0" key="${key(t + n)}" vel="0.75"/>`).join('')
  const xml = `<?xml version="1.0" encoding="UTF-8"?><Project version="1.0"><Application name="Made up" version="1.0"/><Transport><Tempo id="tempo" value="120" unit="bpm"/></Transport><Structure><Channel id="main" role="master" audioChannels="2"/>${
    list(TRACKS, (t) => `<Track id="t${t}" name="Track ${t}" contentType="notes" loaded="true"><Channel id="c${t}" role="regular" audioChannels="2" destination="main"/></Track>`).join('')}</Structure><Arrangement id="a"><Lanes timeUnit="beats">${
    list(TRACKS, (t) => `<Clips track="t${t}">${list(CLIPS, (c) => `<Clip name="Part ${c}" time="${c * 16}" duration="16"><Notes>${notes(t + c)}</Notes></Clip>`).join('')}</Clips>`).join('')}</Lanes></Arrangement></Project>`
  return zipFiles([{ name: 'project.xml', blob: new Blob([xml]) }, { name: 'metadata.xml', blob: new Blob(['<MetaData/>']) }]).then((zip) => zip.arrayBuffer())
}

function score() {
  const parts = 20, bars = 1250
  const chord = (i) => `<Chord><durationType>quarter</durationType><Note><pitch>${key(i)}</pitch></Note></Chord>`
  return `<?xml version="1.0" encoding="UTF-8"?><museScore version="4.20"><Score><Division>480</Division>${
    list(parts, (p) => `<Part id="${p + 1}"><Staff id="${p + 1}"/><trackName>Part ${p}</trackName><Instrument id="violin"><longName>Part ${p}</longName><Channel><program value="40"/></Channel></Instrument></Part>`).join('')}${
    list(parts, (p) => `<Staff id="${p + 1}">${list(bars, (b) => `<Measure><voice>${b ? '' : '<TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>'}${list(4, (n) => chord(p + b + n)).join('')}</voice></Measure>`).join('')}</Staff>`).join('')}</Score></museScore>`
}

function midi() {
  const long = (n) => [n >> 24, n >> 16, n >> 8, n].map((x) => x & 255)
  const chunk = (name, bytes) => [...Buffer.from(name), ...long(bytes.length), ...bytes]
  const track = (t) => chunk('MTrk', [
    ...list(CLIPS * NOTES, (n) => [0, 0x90, key(t + n), 90, 0x60, 0x80, key(t + n), 0]).flat(), 0, 0xff, 0x2f, 0,
  ])
  return Buffer.from([...chunk('MThd', [0, 1, 0, TRACKS, 0, 96]), ...list(TRACKS, track).flat()])
}

function ableton() {
  const value = (name, x) => `<${name} Value="${x}" />`
  const notes = (t) => list(NOTES, (n) => `<KeyTrack><Notes><MidiNoteEvent Time="${n / 2}" Duration="0.5" Velocity="90" OffVelocity="64" /></Notes>${value('MidiKey', key(t + n))}</KeyTrack>`).join('')
  const clip = (t, c) => `<MidiClip Id="${c}" Time="${c * 16}">${value('CurrentStart', c * 16)}${value('CurrentEnd', c * 16 + 16)}<Loop>${value('LoopStart', 0)}${value('LoopEnd', 16)}${value('LoopOn', false)}</Loop>${value('Name', `Part ${c}`)}<Notes><KeyTracks>${notes(t + c)}</KeyTracks></Notes></MidiClip>`
  return gzipSync(`<Ableton><LiveSet><Tracks>${list(TRACKS, (t) => `<MidiTrack Id="${t}"><Name>${value('EffectiveName', `Track ${t}`)}</Name><DeviceChain><MainSequencer><ClipTimeable><ArrangerAutomation><Events>${
    list(CLIPS, (c) => clip(t, c)).join('')}</Events></ArrangerAutomation></ClipTimeable></MainSequencer></DeviceChain></MidiTrack>`).join('')}</Tracks></LiveSet></Ableton>`)
}

export const FILES = {
  ableton: ['Large.als', ableton],
  devices: ['Devices.als', () => gzipSync(largeSet(15 * 2 ** 20, TRACKS))], // the devices, racks and recordings of a real set
  reaper: ['Large.rpp', reaper],
  dawproject: ['Large.dawproject', async () => new Uint8Array(await dawproject())],
  score: ['Large.mscx', score],
  midi: ['Large.mid', midi],
}

// Notes the gaps between the turns of the page. `performance` has long tasks too, but those of Chrome only.
const WATCH = `(() => {
  const pauses = window.pauses = []
  let last = performance.now()
  const channel = new MessageChannel()
  channel.port1.onmessage = () => { const now = performance.now(); if (now - last > 50) pauses.push([last, now - last]); last = now; setTimeout(() => channel.port2.postMessage(0), 4) }
  channel.port2.postMessage(0)
})()`
// Keeps hold of the app's memory, which never shrinks, so its size at the end is the most that was needed.
const HOLD = `(() => {
  const { instantiate } = WebAssembly
  WebAssembly.instantiate = async (...args) => {
    const made = await instantiate.apply(WebAssembly, args)
    const { exports } = made.instance ?? made
    if (exports.app_notice) window.appMemory ??= exports.memory
    return made
  }
})()`
const panel = `[...document.querySelectorAll('#access-overlay button')].find((x) => /^Import( without .*)?$/.test(x.getAttribute('aria-label')))`
const ready = `!!document.querySelector('#access button[aria-label="Import audio"]') && !document.querySelector('#access-overlay button')`

async function measure(url, path) {
  const page = await open(url)
  try {
    const until = async (expression, seconds = 120) => {
      for (const end = Date.now() + seconds * 1000; Date.now() < end; await delay(50)) {
        // While the page reloads there is nothing to ask.
        if (await page.run(expression).catch(() => false)) return
      }
      throw Error(`Nothing after ${seconds} seconds: ${expression}. ${await page.run(`document.querySelector('#notice')?.innerText`)} ${page.log.slice(-3).join(' ')}`)
    }
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: HOLD })
    await page.reload()
    await delay(500)
    await until(`!!window.appMemory && ${ready}`)
    await delay(500)
    await page.run(WATCH)
    const part = async (act, done) => {
      const from = await page.run('performance.now()')
      await act()
      await until(done)
      const to = await page.run('performance.now()')
      await delay(300)
      const pauses = await page.run(`pauses.filter(([at]) => at >= ${from - 5}).map(([, long]) => long)`)
      return { all: to - from, pause: Math.max(0, ...pauses) }
    }
    // MIDI files have no panel: their tracks are there at once.
    const reading = await part(() => page.drop(path, 700, 400), `!!${panel} || !!document.querySelector('#access button[aria-label^="Mute"]')`)
    const adding = await page.run(`!${panel}`) ? undefined : await part(() => page.run(`${panel}.click()`), `!!document.querySelector('#access button[aria-label^="Mute"]') || !!document.querySelector('#access-overlay button[aria-label="Copy as text"]')`)
    return { reading, adding, memory: await page.run('appMemory.buffer.byteLength') }
  } finally {
    await page.close()
  }
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { build: { type: 'string' } } })
  const names = positionals[0]?.split(',') ?? Object.keys(FILES)
  const folder = await mkdtemp(join(tmpdir(), 'large-files-'))
  const server = serve(values.build ? resolve(values.build) : fileURLToPath(new URL('../dist', import.meta.url)))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    console.log('| File | Reading | Longest pause | Adding | Longest pause | Memory of the app |\n|---|---:|---:|---:|---:|---:|')
    for (const name of names) {
      const [file, make] = FILES[name]
      const bytes = await make()
      await writeFile(join(folder, file), bytes)
      const { reading, adding, memory } = await measure(`http://127.0.0.1:${server.address().port}/`, join(folder, file))
      console.log(`| ${name}, ${(bytes.length / 2 ** 20).toFixed(1)} MB | ${[reading, adding].flatMap((part) => part ? [part.all, part.pause] : [NaN, NaN]).map((ms) => ms >= 0 ? `${(ms / 1000).toFixed(2)} s` : '')
        .join(' | ')} | ${Math.round(memory / 2 ** 20)} MB |`)
    }
  } finally {
    server.close()
    await rm(folder, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
