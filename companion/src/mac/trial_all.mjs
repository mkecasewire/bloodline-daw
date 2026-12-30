// Runs the trial with every VST3 plugin on this Mac, each in a process of its own with a time limit, and counts the results.
// It prints numbers in place of names, so that the report can be shared. With --names it prints the names too.
// Usage: node trial_all.mjs <path of trial> [--window] [--names] [folders to look in instead of the usual ones]
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'

const [trial, ...rest] = process.argv.slice(2)
const flags = rest.filter((word) => word.startsWith('--'))
const given = rest.filter((word) => !word.startsWith('--'))
// As long as the companion waits while scanning.
const LIMIT = 30_000
const AT_ONCE = 4

const find = (folder) =>
  !existsSync(folder) ? [] : readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    if (name.endsWith('.vst3')) return [path]
    return statSync(path, { throwIfNoEntry: false })?.isDirectory() ? find(path) : []
  })

const kinds = (file) => execFileSync('lipo', ['-archs', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(' ')
const kindsOf = (plugin) => {
  try {
    const name = execFileSync('plutil', ['-extract', 'CFBundleExecutable', 'raw', join(plugin, 'Contents/Info.plist')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    return kinds(join(plugin, 'Contents/MacOS', name))
  } catch {
    return []
  }
}

const run = (plugin) =>
  new Promise((done) => {
    const child = spawn(trial, [plugin, ...flags.filter((flag) => flag === '--window')], { stdio: ['ignore', 'pipe', 'ignore'] })
    let text = ''
    let late = false
    child.stdout.on('data', (more) => (text += more))
    const timer = setTimeout(() => { late = true; child.kill('SIGKILL') }, LIMIT)
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      const result = late ? 'hangs' : signal ? (text.includes('sound:') ? 'crashes after the sound' : 'crashes') : text.includes('REFUSED') ? 'does not load' : code ? 'loads with faults' : 'works'
      done({ result, text })
    })
  })

const own = kinds(resolve(trial))
const plugins = (given.length ? given : ['/Library/Audio/Plug-Ins/VST3', join(homedir(), 'Library/Audio/Plug-Ins/VST3')]).flatMap(find)
const counts = {}
const queue = plugins.map((plugin, i) => ({ plugin, number: i + 1 }))
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let next; (next = queue.shift()); ) {
    const { plugin, number } = next
    const has = kindsOf(plugin)
    const { result, text } = has.length && !has.some((kind) => own.includes(kind)) ? { result: `only for ${has.join(' and ')}`, text: '' } : await run(plugin)
    counts[result] = (counts[result] ?? 0) + 1
    // What a refusal says may hold the plugin's name and path.
    const lines = text.trim().split('\n').filter(Boolean).map((line) => (flags.includes('--names') ? line : line.replace(/^REFUSED: The file could not be opened.*/, 'REFUSED: The file could not be opened')))
    console.log([`${number}. ${flags.includes('--names') ? `${basename(plugin)}: ` : ''}${result} (${has.join(' ') || 'kind unknown'})`, ...lines].join('\n   '))
  }
}))
console.log(`\n${plugins.length} plugins`, counts)
