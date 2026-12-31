// A robot that uses the built app for as long as it is told, and finds what breaks.
// Usage: node tools/restless.mjs [--seed n] [--minutes n] [--steps n] [--only] [--folder dist]
//        node tools/restless.mjs out/restless/<saved case>.json      repeats a failure
// Needs Chrome or Chromium, as tools/page_check.mjs does. --only stops after the first seed.
import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { Random } from './fuzz/damage.mjs'
import { describe, Fault, hands, withCompanion } from './restless/hands.mjs'
import { shorten } from './restless/shorten.mjs'
import { Whims } from './restless/whims.mjs'
import { serve } from './serve.mjs'

const OUT = resolve('out/restless')
// A look changes nothing. A check closes what is open, so it comes seldom enough to get deep.
const LOOK_EVERY = 6
const CHECK_EVERY = 30
// How long to look for a shorter list of steps, in milliseconds.
const SHORTEN_FOR = 240_000

/** Faults that have an issue. As { kind, issue }. They are counted, but do not stop a run. Remove a line when its issue is closed. */
export const KNOWN = []

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    seed: { type: 'string', default: '1' }, minutes: { type: 'string', default: '1' }, steps: { type: 'string', default: '200' },
    folder: { type: 'string', default: 'dist' }, only: { type: 'boolean', default: false },
  },
})

const server = withCompanion(serve(values.folder))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const address = `http://127.0.0.1:${server.address().port}/`
let robot
let opened = false
// What the app told the user, for a person to judge.
const messages = new Map()

/** An empty song in a new browser, so that nothing is left of the song before. */
async function fresh() {
  await robot?.close().catch(() => {})
  robot = await hands(address)
  opened = true
}

/** Runs `work` and returns the fault it meets, if any. */
async function meet(work) {
  try {
    await work()
  } catch (error) {
    // Without a browser no seed can find anything.
    if (!opened) throw error
    if (error instanceof Fault) return error
    // The browser itself is at a loss: a call without an answer means that the page hangs.
    if (/Timed out waiting for Chrome|Browser exited|closed the debugging pipe/.test(error.message)) return new Fault('The page does not answer any more', error.message)
    throw error
  }
}

/** Does all steps in an empty song. */
async function repeat(steps) {
  return meet(async () => {
    await fresh()
    for (const step of steps) await robot.act(step)
  })
}

/** Uses the app for a number of steps. Returns the steps, and the fault that ended them. */
async function wander(seed, count, end) {
  const random = new Random(seed)
  const whims = new Whims(random)
  const steps = []
  const act = (step) => {
    steps.push(step)
    return robot.act(step)
  }
  const fault = await meet(async () => {
    await fresh()
    for (const step of whims.opening()) await act(step)
    let [looked, checked] = [0, 0]
    while (steps.length < count && Date.now() < end) {
      const [controls, { view }, song] = [await robot.controls(), await robot.look(), await robot.song()]
      for (const step of whims.next({ controls, view, song, size: robot.size(), lanes: robot.lanes })) await act(step)
      if (steps.length - looked < LOOK_EVERY) continue
      const whole = steps.length - checked >= CHECK_EVERY
      await act({ do: whole ? 'check' : 'look' })
      looked = steps.length
      if (whole) checked = looked
    }
    await act({ do: 'check' })
  })
  const { project } = (await robot?.song().catch(() => null)) ?? {}
  const size = project ? `${project.tracks.length} tracks, ${project.clips.length} clips, ${project.tracks.reduce((sum, track) => sum + track.effects.length, 0)} effects` : ''
  for (const [line, count] of robot?.said ?? []) messages.set(line, (messages.get(line) ?? 0) + count)
  return { steps, fault, size }
}

const known = (fault) => KNOWN.find(({ kind }) => fault.message.includes(kind))

async function report(seed, steps, fault) {
  const name = `${fault.kind.replace(/[^a-z]+/gi, '-').slice(0, 60)}-${seed}`
  const list = steps.map((step, i) => `${i + 1}. ${describe(step)}`).join('\n')
  const file = join(OUT, name + '.json')
  await mkdir(OUT, { recursive: true })
  await writeFile(file, JSON.stringify({ seed, fault: fault.message, steps }, null, 1))
  await writeFile(join(OUT, name + '.md'), `${fault.message}\n\n${list}\n\n${fault.detail}\n`)
  if (robot) await writeFile(join(OUT, name + '.png'), await robot.page.picture()).catch(() => {})
  console.error(`\n${fault.message}\n${list}\nRepeat it with: node tools/restless.mjs ${relative('.', file)}`)
}

try {
  if (positionals.length) {
    const { steps } = JSON.parse(await readFile(positionals[0], 'utf8'))
    const fault = await repeat(steps)
    console.log(fault ? `${fault.message}\n${fault.detail}` : 'The fault does not show any more.')
    process.exitCode = fault ? 1 : 0
  } else {
    const end = Date.now() + Number(values.minutes) * 60_000
    const found = new Set()
    let [seed, done] = [Number(values.seed), 0]
    do {
      const { steps, fault, size } = await wander(seed, Number(values.steps), end)
      done += steps.length
      if (!fault) console.log(`Seed ${seed}: ${steps.length} steps, nothing wrong (${size})`)
      else if (known(fault)) console.log(`Seed ${seed}: known fault, issue ${known(fault).issue}`)
      else if (found.has(fault.kind)) console.log(`Seed ${seed}: again “${fault.kind}”`)
      else {
        found.add(fault.kind)
        console.log(`Seed ${seed}: ${fault.message}. Looking for a shorter way there…`)
        const same = async (list) => (await repeat(list))?.kind === fault.kind
        // Looks change nothing, so they only take time.
        const acts = steps.filter((step, i) => step.do !== 'look' || i === steps.length - 1)
        const from = (await same(acts)) ? acts : (await same(steps)) ? steps : null
        const short = from && (await shorten(from, same, Date.now() + SHORTEN_FOR))
        await report(seed, short ?? steps, short ? (await repeat(short)) ?? fault : fault)
        if (!short) console.error('It did not show again when the same steps were repeated, so it depends on timing.')
        process.exitCode = 1
      }
      seed++
    } while (!values.only && Date.now() < end)
    console.log(`${done} steps in ${seed - Number(values.seed)} songs, ${found.size} different faults`)
    if (messages.size) console.log(`The app said:\n${[...messages.keys()].map((line) => '  ' + line.slice(0, 200)).join('\n')}`)
  }
} finally {
  await robot?.close()
  server.close()
  server.closeAllConnections()
}
