// Run from the repository root. By default, measure ten first-parent revisions from the last two days.
// node tools/speed_history.mjs [--ref origin/main] [--count 10] [--rounds 3] [--bisect]
// For archived builds: --builds DIR reads DIR/<full Git tree ID>/dist, or DIR/<8-digit-commit>/dist.
// Use the tree of the actual CI checkout (git rev-parse HEAD^{tree}). For a pull request the checkout
// can be a test merge, so the branch head shown on the artifact is not enough to identify the build.
// Narrow an investigation with --only footprint, --only bench or --only large --actions dragging,scrolling.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, statSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, platform, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import { compare } from './bench.mjs'

function run(command, args, cwd, extra = {}) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'], ...extra })
}

// Use the revision's own harness. The plan layout and the browser's selectors have changed over time.
// Each process exits before the next revision starts, so a large song never lives on through another run.
function measure(folder, dist, only, actions) {
  const metrics = {}
  for (const name of ['app', 'engine']) metrics[name + '.wasm (bytes)'] = statSync(join(dist, name + '.wasm')).size
  if (only !== 'large') {
    const program = `
      import { readFileSync } from 'node:fs'
      import { prepare } from './tools/bench.mjs'
      import { Engine } from './web/engine.js'
      import { instantiate } from './web/wasm.js'
      const dir = process.argv[1]
      const metrics = process.argv[2] === 'footprint' ? {} : prepare(dir)()
      if (process.argv[2] === 'footprint') {
        const app = instantiate(new WebAssembly.Module(readFileSync(dir + '/app.wasm')))
        if (!app.open_surface(1440, 900, 0)) throw Error('Could not open the app')
        metrics['App memory at startup (bytes)'] = app.memory.buffer.byteLength
      }
      const engine = new Engine(new WebAssembly.Module(readFileSync(dir + '/engine.wasm')), 48000)
      metrics['Engine memory at 48 kHz, idle (bytes)'] = engine.x.memory.buffer.byteLength
      console.log(JSON.stringify(metrics))
    `
    Object.assign(metrics, JSON.parse(run(process.execPath, ['--input-type=module', '-e', program, dist, only ?? 'all'], folder)))
  }
  if (!only || only === 'large') {
    const args = ['tools/large_song.mjs', '--dist', dist]
    if (actions) args.push('--only', actions)
    const table = run(process.execPath, args, folder)
    let columns
    for (const line of table.split('\n')) {
      if (!line.startsWith('|') || line.startsWith('|---')) continue
      const [name, ...values] = line.slice(1, -1).split('|').map(x => x.trim())
      if (name === 'Action' || name === 'Once') {
        columns = values
        continue
      }
      if (!columns || columns.length !== values.length) throw Error('Unknown large song row: ' + line)
      values.forEach((value, i) => {
        if (!Number.isFinite(Number(value))) throw Error('Bad measurement: ' + line)
        metrics['Large song · ' + name + ' · ' + columns[i]] = Number(value)
      })
    }
    if (!columns) throw Error('No large song results')
  }
  return metrics
}

export function spread(items, count) {
  if (items.length <= count) return items
  return Array.from({ length: count }, (_, i) => items[Math.round(i * (items.length - 1) / (count - 1))])
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return (sorted[mid] + sorted[sorted.length - 1 - mid]) / 2
}

// Missing metrics stay blank. For example, an old large_song had no separate column for the first frame.
export function summary(runs) {
  const keys = Object.keys(runs[0])
  return Object.fromEntries(keys.filter(k => runs.every(r => Number.isFinite(r[k]))).map(k => [k, median(runs.map(r => r[k]))]))
}

export function jumps(before, after) {
  return Object.keys(before).filter(k => before[k] > 0 && after[k] / before[k] > 1.1)
}

// Match rounds just as bench --compare does. Zero is common for actions without a grab or release.
// Only fixed byte counts can be compared after a single run.
export function repeated(before, after, key) {
  if (key.endsWith('(bytes)')) return true
  if (before.length < 3 || ![...before, ...after].every(run => run[key] > 0 && Number.isFinite(run[key]))) return false
  const column = runs => runs.map(run => ({ [key]: run[key] }))
  return compare(column(before), column(after)).some(row => 1 + row.change > 1.1)
}

function table(samples, results) {
  const keys = new Set(samples.flatMap(id => Object.keys(results.get(id))))
  const row = cells => console.log('| ' + cells.join(' | ') + ' |')
  row(['Measurement', ...samples.map(id => id.slice(0, 8))])
  row(['---', ...samples.map(() => '---:')])
  for (const key of keys) {
    row([key, ...samples.map(id => {
      const value = results.get(id)[key]
      return value == null ? '—' : value.toFixed(key.endsWith('(bytes)') ? 0 : 2)
    })])
  }
}

function main() {
  const { values } = parseArgs({ options: {
    ref: { type: 'string', default: 'origin/main' }, count: { type: 'string', default: '10' },
    rounds: { type: 'string' }, builds: { type: 'string' }, only: { type: 'string' },
    actions: { type: 'string' }, bisect: { type: 'boolean' },
  } })
  const count = Number(values.count), rounds = values.only === 'footprint' ? 1 : Number(values.rounds ?? 3)
  if (!Number.isSafeInteger(count) || count < 2 || !Number.isSafeInteger(rounds) || rounds < 1 ||
      ![undefined, 'bench', 'large', 'footprint'].includes(values.only)) throw Error('Expected count >= 2, rounds >= 1 and only bench, large or footprint')
  const ref = run('git', ['rev-parse', '--verify', '--end-of-options', values.ref + '^{commit}']).trim()
  // Anchor the window at the tip, so a saved revision can be investigated again on another day.
  const tip = Number(run('git', ['show', '-s', '--format=%ct', ref]))
  const commits = run('git', ['log', '--first-parent', '--since=@' + (tip - 2 * 86400), '--format=%H %T', ref])
  const trees = new Map(commits.trim().split('\n').reverse().map(line => line.split(' ')))
  const history = [...trees.keys()]
  const archives = new Map()
  const usable = history.filter(id => {
    if (values.builds) {
      const dist = [trees.get(id), id.slice(0, 8)].map(key => resolve(values.builds, key, 'dist'))
        .find(dir => ['app', 'engine'].every(name => existsSync(join(dir, name + '.wasm'))))
      if (!dist) return false
      archives.set(id, dist)
    }
    const tools = ['tools/bench.mjs', 'tools/large_song.mjs']
    return run('git', ['ls-tree', '--name-only', id, ...tools]).trim().split('\n').length === tools.length
  })
  const samples = spread(usable, count)
  if (samples.length < 2) throw Error('Need at least two builds with both benchmark tools')
  const root = mkdtempSync(join(tmpdir(), 'bloodline-history-'))
  const folders = new Map(), results = new Map()
  const started = new Date().toISOString()
  const out = resolve('out', 'speed-history', values.only ?? 'all', started.replaceAll(':', '-'))
  mkdirSync(out, { recursive: true })

  function prepare(id) {
    if (folders.has(id)) return
    const folder = join(root, id)
    mkdirSync(folder)
    const files = run('git', ['archive', id, ...(values.builds ? ['tools', 'web'] : [])], undefined,
      { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 })
    run('tar', ['-xf', '-'], folder, { input: files })
    if (!values.builds) {
      console.error('Building', id.slice(0, 8))
      for (const name of ['engine', 'app']) run(process.execPath, ['tools/build.mjs', name], folder)
    }
    folders.set(id, { folder, dist: archives.get(id) ?? join(folder, 'dist'), runs: [] })
  }

  function record(id) {
    const { folder, dist, runs } = folders.get(id)
    console.error(id.slice(0, 8), 'run', runs.length + 1, 'of', rounds)
    runs.push(measure(folder, dist, values.only, values.actions))
    results.set(id, summary(runs))
    writeFileSync(join(out, id + '.json'), JSON.stringify({
      id, tree: trees.get(id), archive: archives.get(id), machine, started, options: { ...values, ref, rounds }, runs,
    }, null, 2))
  }

  const range = (a, b) => a.slice(0, 8) + '..' + b.slice(0, 8)
  const confirmed = (a, b, key) => repeated(folders.get(a).runs, folders.get(b).runs, key)

  // Halve the available builds. A missing middle build need not hide closer ones on either side.
  function locate(left, right, key) {
    const threshold = results.get(left)[key] * 1.1
    let a = usable.indexOf(left), b = usable.indexOf(right)
    while (b - a > 1) {
      const mid = Math.floor((a + b) / 2), id = usable[mid]
      prepare(id)
      while (folders.get(id).runs.length < rounds) record(id)
      const value = results.get(id)[key]
      if (value == null) break
      if (value > threshold) b = mid
      else a = mid
    }
    const from = usable[a], to = usable[b]
    // A series of small increases can cross the original threshold without any single merge costing 10%.
    if (results.get(to)[key] / results.get(from)[key] <= 1.1 || !confirmed(from, to, key)) return 'no single jump confirmed'
    return history.indexOf(to) === history.indexOf(from) + 1 ? to.slice(0, 8) : range(from, to)
  }

  const machine = cpus()[0].model + ', ' + platform() + ', Node ' + process.version
  try {
    console.log(machine, '·', rounds, 'round(s) ·', started)
    console.error('Raw runs:', out)
    for (const id of samples) prepare(id)
    for (let i = 0; i < rounds; i++) for (const id of i % 2 ? [...samples].reverse() : samples) record(id)
    table(samples, results)
    console.log('\nIncreases over 10% (check noise before attributing a regression)')
    for (let i = 1; i < samples.length; i++) {
      const left = samples[i - 1], right = samples[i]
      const before = results.get(left), after = results.get(right)
      for (const key of jumps(before, after)) {
        const note = !confirmed(left, right, key) ? 'unconfirmed: noisy or too few rounds'
          : values.bisect ? locate(left, right, key) : ''
        const change = ((after[key] / before[key] - 1) * 100).toFixed(1)
        console.log('- ' + range(left, right) + ' ' + key + ' +' + change + '%' + (note ? ' (' + note + ')' : ''))
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
