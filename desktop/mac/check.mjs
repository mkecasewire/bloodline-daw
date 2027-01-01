// Starts the installed Bloodline.app as a person does and looks into its page. Needs a Mac, Node 22 and a song with sound in it.
// Usage: node desktop/mac/check.mjs /Applications/Bloodline.app song.bloodline
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'

const [app, song] = process.argv.slice(2)
const PORT = 47899
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
async function until(what, name, seconds = 120) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await pause(500)) {
    const found = await Promise.resolve().then(what).catch(() => null)
    if (found) return found
  }
  throw Error(`Waited too long: ${name}`)
}
const running = () => { try { return execFileSync('pgrep', ['-f', app + '/Contents/']).toString().trim() } catch { return '' } }

// The packed program takes no inspector of Node, only the one of its page.
execFileSync('open', ['-a', app, '--args', `--remote-debugging-port=${PORT}`])
const { webSocketDebuggerUrl } = await until(async () =>
  (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((page) => page.url.startsWith('bloodline://app')), 'the page')
const socket = new WebSocket(webSocketDebuggerUrl)
await new Promise((done, failed) => Object.assign(socket, { onopen: done, onerror: failed }))
let last = 0
const waiting = new Map()
socket.onmessage = ({ data }) => { const { id, result } = JSON.parse(data); waiting.get(id)?.(result) }
const send = (method, params) => new Promise((done) => {
  waiting.set(++last, done)
  socket.send(JSON.stringify({ id: last, method, params }))
})
/** The value of `code` in the page, or what went wrong. */
async function run(code, seconds = 60) {
  const answer = send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true })
  const got = await Promise.race([answer, pause(seconds * 1000)])
  return got ? got.exceptionDetails?.exception?.description ?? got.result?.value : 'no answer'
}
await until(async () => await run('document.readyState') === 'complete', 'the site')

let failed = 0
function tell(good, name) {
  if (good !== true) failed++
  console.log(good === true ? 'ok  ' : 'FAIL', name, good === true ? '' : good)
}

// The looks of check.cjs, which itself is not packed. What only holds for a development build is left out.
// So is the model: check.cjs puts a tiny one in its place, and the packed program would fetch the real one of 890 MB.
const source = readFileSync(new URL('../check.cjs', import.meta.url), 'utf8')
const looks = Function(`return ${source.match(/^const looks = (\{[\s\S]*?^\})/m)[1]}`)()
for (const [name, code] of Object.entries(looks)) if (!/development|model/.test(name)) tell(await run(code), name)
tell(await run(`fetch('./licences/index.json').then((x) => x.json()).then((x) => x.some(({ name }) => name.startsWith('Companion')))`), 'names the licences of the companion')
tell(await run(`(async () => {
  const inner = await bloodlineDesktop.ask('companion')
  const { connectCompanion } = await import('bloodline://app/companion.js')
  const companion = await connectCompanion(inner)
  return !!companion?.paired && Array.isArray((await companion.list()).plugins)
})()`), 'is paired with the companion inside')

// Without "-a": macOS itself has to know whose file this is.
const shown = (label) => `[...document.querySelectorAll('[aria-label]')].some((x) => x.ariaLabel.includes('${label}'))`
await until(async () => await run(shown('Load the demo song')) === true, 'the empty song')
execFileSync('open', [song])
tell(await until(async () => await run(shown(', audio clip on ')) === true, 'the song').catch((error) => error.message), `opens ${basename(song)} with a double click`)

// While something is still being done, closing would ask a question. This asks the page the same and closes nothing.
// Pieces of work follow each other, above all on a slow Mac, so the page has to be at rest for two seconds.
let calm = 0
await until(async () => {
  calm = await run(`dispatchEvent(new Event('beforeunload', { cancelable: true }))`) === true ? calm + 1 : 0
  return calm > 4
}, 'the song to be stored')
// Closing the window like a person does also ends the program and the companion.
send('Page.close')
tell(await until(() => !running(), 'the end', 60).catch(async () => `still running: ${running()}, at rest: ${await run(`dispatchEvent(new Event('beforeunload', { cancelable: true }))`, 5)}`), 'ends with its window, and the companion with it')
if (failed) process.exitCode = 1
process.exit()
