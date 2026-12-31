// Usage: node tools/speed.mjs [--only engine|app|large|browser|export] [--compare ../other/dist]
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { compare } from './bench.mjs'
import { app, engine, large, mix } from './speed/cases.mjs'
import { browser } from './speed/browser.mjs'

const tasks = { engine, app, large, browser, export: mix }

/** Measure each tool separately. Only compare pairs that finished all the same work. */
export async function report({ dist, compare: other, only }, tools = tasks) {
  if (only && !Object.hasOwn(tools, only)) throw Error('Choose --only ' + Object.keys(tools).join(', '))
  const rows = [], errors = []
  for (const [tool, run] of Object.entries(tools)) {
    if (only && only !== tool) continue
    const aims = new Map()
    const base = [], current = []
    const cache = new Map()
    let folder
    async function measure(dir, runs) {
      folder = dir
      const values = {}
      const add = (name, value, aim) => {
        assert(Number.isFinite(value) && value > 0 && !Object.hasOwn(values, name), name)
        if (base.length || current.length) assert.equal(aims.get(name), aim, name)
        else aims.set(name, aim)
        values[name] = value
      }
      await run(dir, add, cache)
      assert(aims.size > 0 && Object.keys(values).length === aims.size, 'Missing measurements')
      runs.push(values)
    }
    try {
      if (other) {
        for (let i = 0; i < 5; i++) {
          if (i % 2 === 0) await measure(other, base)
          await measure(dist, current)
          if (i % 2 !== 0) await measure(other, base)
        }
      } else await measure(dist, current)
      const results = other ? compare(base, current) : Object.entries(current[0]).map(([name, after]) => ({ name, after }))
      for (const result of results) rows.push({ tool, ...result, aim: aims.get(result.name) })
    } catch (error) {
      errors.push(tool + ' (' + folder + '): ' + error.message)
    }
  }
  rows.sort((a, b) => b.after / b.aim - a.after / a.aim)
  return { rows, errors }
}

export function table(rows, comparison) {
  if (!rows.length) return comparison ? 'No differences above noise in completed measurements.' : 'No measurements.'
  const lines = [['Tool', 'What', ...(comparison ? ['Before', 'Now', 'Change', 'Noise'] : ['Time']), 'Aim', 'Of aim']]
  const percent = n => (n * 100).toFixed(1) + '%'
  for (const { tool, name, before, after, change, noise, aim } of rows) {
    const unit = tool === 'engine' ? '%' : ' ms'
    const time = n => n.toFixed(2) + unit
    const times = comparison ? [time(before), time(after), percent(change), percent(noise)] : [time(after)]
    lines.push([tool, name, ...times, aim + unit, percent(after / aim)])
  }
  const widths = lines[0].map((_, i) => Math.max(...lines.map(line => line[i].length)))
  return lines.map(line => line.map((cell, i) => i < 2 ? cell.padEnd(widths[i]) : cell.padStart(widths[i])).join('  ')).join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const { values } = parseArgs({ options: {
      only: { type: 'string' }, compare: { type: 'string' },
      dist: { type: 'string', default: fileURLToPath(new URL('../dist', import.meta.url)) },
    } })
    const { rows, errors } = await report(values)
    console.log(table(rows, values.compare))
    for (const message of errors) console.error(message)
    if (errors.length) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
