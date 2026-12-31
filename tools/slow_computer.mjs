// node tools/slow_computer.mjs [dist] [--song third] [--compare ../main/dist] [--step changeSet]
// One pass through song_check's largest song, or three pairs, main first.
// --step runs setup at ordinary speed. Use --step changeSet..sameSet to
// measure editing, recording and exporting without repeating setup.
// Use a quiet Linux host. taskset confines Chrome and its workers to two CPUs.
// Low-end mode and a small JS heap approximate memory pressure. For a hard
// 4 GiB limit run this command inside a 4 GiB cgroup. The 6x throttle is CDP's
// page throttle, not a slowdown of the OS or of the audio device.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

export const switches = ['--enable-low-end-device-mode', '--js-flags=--max-old-space-size=512']
const folder = process.env.BLOODLINE_SLOW
const rows = []

// Include startup so a first-paint check need not make a whole song.
function selectedSteps(steps, selection) {
  const names = ['openPage', ...steps.map(step => step.name)]
  if (!selection) return names
  const [first, last = first] = selection.split('..')
  const start = names.indexOf(first)
  const end = names.indexOf(last)
  if (start < 0 || end < start) throw Error('Expected a step or range in song order: ' + names.join(', '))
  return names.slice(start, end + 1)
}

let selected

// Run before the page scripts, including on reload. Read the audio device's
// own underrun counter: a late meter update need not mean a gap in the sound.
function observe() {
  const pauses = []
  const collect = entries => {
    for (const { startTime, duration } of entries) pauses.push({ at: performance.timeOrigin + startTime, duration })
  }
  const observer = new PerformanceObserver(list => collect(list.getEntries()))
  observer.observe({ type: 'longtask' })

  const contexts = new Map()
  window.AudioContext = class extends AudioContext {
    constructor(...args) {
      super(...args)
      contexts.set(this, 0)
    }
  }
  window.readSlowStep = () => {
    collect(observer.takeRecords())
    const saved = JSON.parse(sessionStorage.getItem('slow-step')) ?? { pauses: [], gaps: 0 }
    sessionStorage.removeItem('slow-step')
    saved.pauses.push(...pauses.splice(0))
    for (const [context, before] of contexts) {
      const events = context.playbackStats?.underrunEvents ?? context.playoutStats?.fallbackFramesEvents
      if (events == null) saved.gaps = null
      else if (saved.gaps !== null) saved.gaps += events - before
      contexts.set(context, events)
    }
    return { ...saved, origin: performance.timeOrigin }
  }
  addEventListener('pagehide', () => sessionStorage.setItem('slow-step', JSON.stringify(window.readSlowStep())))
}

export async function prepare(page, url, ready, steps) {
  selected = selectedSteps(steps, process.env.BLOODLINE_SLOW_STEP)
  await page.send('Emulation.setHardwareConcurrencyOverride', { hardwareConcurrency: 2 })
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + observe + ')()' })
  await page.send('Performance.enable')
  await page.send('Profiler.enable')
  await measure(page, async function openPage() {
    const { errorText } = await page.send('Page.navigate', { url })
    if (errorText) throw Error(errorText)
    await ready()
  })
  return steps.slice(0, steps.findIndex(step => step.name === selected.at(-1)) + 1)
}

// The test makes its input files and waits deliberately to record or play.
// Do not charge that time to the user. Still count pauses and underruns.
let excluded
export async function outside(work) {
  const start = performance.now()
  try { return await work() }
  finally { excluded += performance.now() - start }
}

// A CPU profile and Performance.getMetrics use the same monotonic clock.
// Name the most sampled leaf in each pause and its nearest JS caller, so a
// stripped Wasm function still points to the operation that called it.
function explain(profile, pauses) {
  const nodes = new Map(profile.nodes.map(node => [node.id, node.callFrame]))
  const parents = new Map()
  for (const node of profile.nodes) for (const child of node.children ?? []) parents.set(child, node.id)
  function label(id) {
    const { functionName, url, lineNumber } = nodes.get(id)
    const where = url.startsWith('http') ? ' ' + url.split('/').at(-1) + ':' + (lineNumber + 1) : ''
    return (functionName || '(anonymous)') + where
  }

  let stamp = profile.startTime
  const samples = profile.samples.map((id, i) => ({ id, at: (stamp += profile.timeDeltas[i]) / 1000 }))
  return pauses.filter(p => p.duration > 200).map(({ at, duration }) => {
    const counts = new Map()
    for (const sample of samples) {
      if (sample.at >= at && sample.at < at + duration) counts.set(sample.id, (counts.get(sample.id) ?? 0) + 1)
    }
    const [leaf] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? []
    let cause = leaf ? label(leaf) : 'No sample'
    for (let id = parents.get(leaf); id; id = parents.get(id)) {
      if (nodes.get(id).url.startsWith('http')) {
        cause += ' from ' + label(id)
        break
      }
    }
    return { duration, cause, profileMs: Math.round(at - profile.startTime / 1000) }
  })
}

export async function measure(page, step) {
  if (!selected.includes(step.name)) return step()
  if (step.name === selected[0]) {
    // The observer does not exist until the first navigation.
    if (step.name !== 'openPage') await page.run('readSlowStep()')
    await page.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  }
  await page.send('Profiler.start')
  excluded = 0
  const start = performance.now()
  let complete = false
  try {
    await step()
    complete = true
  } finally {
    const wait = Math.round(performance.now() - start - excluded)
    const { profile } = await page.send('Profiler.stop')
    const { pauses, gaps, origin } = await page.run('readSlowStep()')
    const { metrics } = await page.send('Performance.getMetrics')
    const navigation = metrics.find(m => m.name === 'NavigationStart').value * 1000
    for (const p of pauses) p.at = p.at - origin + navigation
    await writeFile(join(folder, step.name + '.cpuprofile'), JSON.stringify(profile))
    const longest = Math.max(0, ...pauses.map(p => p.duration))
    rows.push({ step: step.name, complete, wait, longest, gaps, pauses: explain(profile, pauses) })
    // A later timeout must not cost the measurements already made.
    await writeFile(join(folder, 'steps.tmp'), JSON.stringify(rows, null, 2))
    await rename(join(folder, 'steps.tmp'), join(folder, 'steps.json'))
  }
}

async function cores() {
  const status = await readFile('/proc/self/status', 'utf8')
  const ranges = status.match(/Cpus_allowed_list:\s*(\S+)/)[1].split(',')
  const [first, end] = ranges[0].split('-').map(Number)
  const second = end > first ? first + 1 : ranges[1]?.split('-')[0]
  if (second == null) throw Error('Need at least two CPUs')
  return first + ',' + second
}

async function run(site, song, name, mask, step) {
  const folder = resolve('out/slow-computer', song, step ? name + '-' + step : name)
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'steps.json'), '[]')
  console.log(name, site)
  const child = spawn('taskset', ['-c', mask, process.execPath, fileURLToPath(new URL('song_check.mjs', import.meta.url)), site, '--song', song], {
    stdio: 'inherit', env: { ...process.env, BLOODLINE_SLOW: folder, BLOODLINE_SLOW_STEP: step },
  })
  const [code] = await once(child, 'close')
  const rows = JSON.parse(await readFile(join(folder, 'steps.json'), 'utf8'))
  const pauses = rows.flatMap(row => row.pauses.map(p => ({ step: row.step, ...p })))
  console.table(rows.map(({ step, complete, wait, longest, gaps }) => ({ step, complete, wait, longest: longest || '<50', gaps: gaps ?? 'n/a' })))
  console.log('Pauses over 200 ms, with the busiest stack. Profiles in', folder)
  console.table(pauses.sort((a, b) => b.duration - a.duration))
  if (code !== 0) throw Error('Song check failed in ' + name)
  return rows
}

async function main() {
  const { values: { song, compare, step }, positionals: [site = 'dist'] } = parseArgs({
    allowPositionals: true, options: { song: { type: 'string', default: 'third' }, compare: { type: 'string' }, step: { type: 'string' } },
  })
  if (!['first', 'second', 'third'].includes(song)) throw Error('Expected --song first, second or third')
  if (step != null && !/^[a-zA-Z]+(?:\.\.[a-zA-Z]+)?$/.test(step)) throw Error('Expected a song step or first..last')
  const mask = await cores()
  console.log(cpus()[0].model, 'CPUs', mask, '6x slower page, low-end mode, 512 MiB JS old space')
  console.log('Wait and longest main-thread task in ms. Gaps are audio underruns (n/a if unavailable).')
  if (!compare) return run(site, song, 'single', mask, step)
  const before = [], after = []
  for (let n = 1; n <= 3; n++) {
    before.push(await run(compare, song, 'before-' + n, mask, step))
    after.push(await run(site, song, 'after-' + n, mask, step))
  }
  const median = (runs, i, key) => {
    const values = runs.map(rows => rows[i][key])
    if (values.includes(null)) return 'n/a'
    return values.sort((a, b) => a - b)[1] || (key === 'longest' ? '<50' : 0)
  }
  console.log('Medians of three runs each')
  console.table(before[0].map(({ step }, i) => ({
    step, waitBefore: median(before, i, 'wait'), waitAfter: median(after, i, 'wait'),
    longestBefore: median(before, i, 'longest'), longestAfter: median(after, i, 'longest'),
    gapsBefore: median(before, i, 'gaps'), gapsAfter: median(after, i, 'gaps'),
  })))
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main()
