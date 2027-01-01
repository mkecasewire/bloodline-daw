// Stem Fission for our page: fetches its files once, checks them, and has them calculate in a process of its own.
// See docs/design/ai-stems.md. The page sends numbers, never an address or a path.
const { createHash } = require('node:crypto')
const { createReadStream, existsSync } = require('node:fs')
const fs = require('node:fs/promises')
const { join } = require('node:path')
const { probe, matches, reference } = require('./unmix-probe.cjs')
const runtime = require('onnxruntime-node/package.json').version

/** One fixed state of the files, by Hugging Face's own list of sizes and SHA-256. Without a sum nothing is fetched. */
const MODEL = {
  address: 'https://huggingface.co/johannhartmann/stem-fission-onnx/resolve/3618a311068537e2f158dd112db80fee1873e01f/v1-small-fp16/',
  files: [
    { name: 'encoder.onnx', bytes: 616954, sha256: '69e866719a56271c86ae28b917261903b7332b97dc9861a053ea8ba22d687278' },
    { name: 'encoder.onnx.data', bytes: 807012864, sha256: '42abbabca7f230ea12e134e99a25bf2ece0c181d95420d20c7b24bdf2c62d6c8' },
    { name: 'separator.onnx', bytes: 673782, sha256: '777961ba61fae54f5f525bd3e532528fe99d12fe0189467a5cf46a6ca25902c7' },
    { name: 'separator.onnx.data', bytes: 81019648, sha256: '8fa790a0259fd3973f42fe80ab046c9eb8a0e92a14dfbb35a002943db8445ccc' },
  ],
}
const MEL = 800 * 128
const SPECTRUM = 4 * 801 * 1025
const MASKS = 16 * 801 * 1025
// What to try on each system, best first. The processor is always the last.
const WAYS = { win32: ['dml', 'cpu'], darwin: ['coreml', 'cpu'], linux: ['webgpu', 'cpu'] }
// How a process ends that the system stopped for want of memory: a killed one on Linux and macOS, two codes of Windows.
const NO_MEMORY = new Set([9, 137, 0xc0000017, 0xe0000008])
// The model fills some gigabytes. Between the pieces of a song there is no pause as long as this.
const IDLE = 60_000
// Bump when the provider options or the reference check change.
const SETTINGS = 1
const CARD_LIMIT = 120_000

class Refused extends Error {}

function words(error) {
  if (error instanceof Refused) return error.message
  if (['ENOSPC', 'EDQUOT'].includes(error.code)) return 'The disk is full. Make room and start the download again: it goes on where it stopped.'
  if (['EACCES', 'EPERM', 'EBUSY', 'EROFS', 'EIO'].includes(error.code)) return 'Bloodline could not write the model to the disk.'
  return 'The download of Stem Fission was interrupted. Start it again: it goes on where it stopped.'
}

const sizeOf = (path) => fs.stat(path).then((info) => (info.isFile() ? info.size : 0), () => 0)

async function sumOf(path, signal) {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(path, { highWaterMark: 1 << 20, signal })) hash.update(bytes)
  return hash.digest('hex')
}

/** `get` is a `fetch`, `launch` starts the process that calculates, `tell` hears each new state. */
function createUnmix({
  folder, model = MODEL, get, launch, tell, ways = WAYS[process.platform], idle = IDLE,
  cardLimit = CARD_LIMIT, expected = reference, makeProbe = probe,
}) {
  const pathOf = (file) => join(folder, file.name)
  const memo = join(folder, 'way.txt')
  const sum = createHash('sha256').update(model.files.map(file => file.sha256).join(':')).digest('hex')
  const record = way => JSON.stringify({ way, runtime, sum, settings: expected ? SETTINGS : 0 })
  // The files that were whole when this program last read them.
  let sure = false
  let download, piece, worker, timer

  async function state() {
    let bytes = 0
    let have = 0
    let whole = 0
    for (const file of model.files) {
      bytes += file.bytes
      if (await sizeOf(pathOf(file)) === file.bytes) {
        have += file.bytes
        whole++
      } else have += Math.min(file.bytes, await sizeOf(pathOf(file) + '.part'))
    }
    await fs.mkdir(folder, { recursive: true })
    const disk = await fs.statfs(folder)
    const room = Math.min(Number.MAX_SAFE_INTEGER, disk.bavail * disk.bsize)
    return { state: whole === model.files.length ? 'ready' : have ? 'partial' : 'none', bytes, have, room }
  }

  async function news() {
    const now = await state()
    tell(now)
    return now
  }

  /** Goes on with a file, and gives it its name only when its sum is right. */
  async function load(file, signal, moved) {
    const path = pathOf(file)
    if (await sizeOf(path) === file.bytes) return
    if (!/^[0-9a-f]{64}$/.test(file.sha256)) throw new Refused('This version of Bloodline cannot check Stem Fission, so it does not download it.')
    const part = path + '.part'
    let have = await sizeOf(part)
    if (have > file.bytes) have = 0
    if (have < file.bytes) {
      const response = await get(model.address + file.name, {
        headers: have ? { Range: `bytes=${have}-` } : {}, signal, credentials: 'omit', cache: 'no-store',
      })
      // A server that knows no ranges sends the file from its beginning.
      if (response.status === 200) have = 0
      else if (response.status !== 206 || !response.headers.get('content-range')?.startsWith(`bytes ${have}-`)) {
        await response.body?.cancel()
        throw new Refused(`Hugging Face did not give the model (${response.status}). Try again later.`)
      }
      const out = await fs.open(part, have ? 'a' : 'w', 0o600)
      try {
        for await (const chunk of response.body) {
          have += chunk.length
          if (have > file.bytes) break
          await out.appendFile(chunk)
          moved()
        }
        await out.sync()
      } finally {
        await out.close()
      }
      if (have < file.bytes) throw Error('Ended early')
    }
    if (have > file.bytes || await sumOf(part, signal) !== file.sha256) {
      await fs.rm(part, { force: true })
      throw new Refused('What was downloaded is not Stem Fission as Bloodline knows it, so it was deleted. Try again later.')
    }
    await fs.rename(part, path)
  }

  async function fetchAll(signal) {
    try {
      const { bytes, have, room } = await state()
      if (room < bytes - have) throw new Refused('There is not enough room on the disk for Stem Fission.')
      let last = 0
      const moved = () => {
        if (Date.now() - last < 250) return
        last = Date.now()
        news().catch(() => {})
      }
      for (const file of model.files) await load(file, signal, moved)
      signal.throwIfAborted()
    } catch (error) {
      await news().catch(() => {})
      return signal.aborted ? 'stopped' : { error: words(error) }
    }
    return news()
  }

  async function fetch() {
    while (download?.control.signal.aborted) await download.done
    if (!download) {
      const control = new AbortController()
      const done = fetchAll(control.signal).finally(() => { download = undefined })
      download = { control, done }
    }
    return download.done
  }

  /** Ends the process and waits until it has let go of the files. */
  async function end() {
    clearTimeout(timer)
    if (!worker) return
    const { child, gone } = worker
    child.kill()
    await gone
  }

  function begin(way) {
    const child = launch()
    const mine = worker = { way, child, settle() {} }
    mine.gone = new Promise((resolve) => child.once('exit', (code) => {
      if (worker === mine) worker = undefined
      mine.settle({ error: NO_MEMORY.has(code >>> 0) ? 'memory' : 'broken' })
      resolve()
    }))
    // An exit follows.
    child.on('error', () => {})
    child.on('message', (answer) => mine.settle(answer))
    child.postMessage({ way, encoder: join(folder, 'encoder.onnx'), separator: join(folder, 'separator.onnx') })
  }

  async function calculate(way, mel, spectrum, signal) {
    if (worker?.way !== way) await end()
    if (signal.aborted) return {}
    if (!worker) {
      try { begin(way) } catch {
        await end()
        return { error: 'broken' }
      }
    }
    const mine = worker
    let deadline
    const abort = () => mine.settle({})
    const answer = await new Promise((resolve) => {
      mine.settle = resolve
      signal.addEventListener('abort', abort, { once: true })
      // This also covers opening the sessions on the first piece. A slow processor has no deadline.
      if (way !== 'cpu') deadline = setTimeout(() => resolve({}), cardLimit)
      mine.child.postMessage({ mel, spectrum })
    }).catch(() => ({})).finally(() => {
      clearTimeout(deadline)
      signal.removeEventListener('abort', abort)
    })
    if (!signal.aborted && answer?.masks instanceof Float32Array && answer.masks.length === MASKS) return answer
    // After an error the process may hold broken things or much memory.
    await end()
    return { error: answer?.error === 'memory' ? 'memory' : 'broken' }
  }

  /** The files can have changed on the disk since they were fetched, so each start of the program reads them once. */
  async function whole(signal) {
    if ((await state()).state !== 'ready') return false
    if (sure) return true
    for (const file of model.files) {
      if (await sumOf(pathOf(file), signal) === file.sha256) continue
      await fs.rm(pathOf(file), { force: true })
      await news()
      return false
    }
    return sure = true
  }

  async function answerPiece(mel, spectrum, signal) {
    try {
      if (!await whole(signal)) return 'broken'
      const saved = await fs.readFile(memo, 'utf8').catch(() => '')
      // A build without CPU reference data must not trust or cache a card decision.
      const candidates = expected ? ways : ['cpu']
      const known = candidates.find(way => record(way) === saved)
      let error
      for (const way of candidates.slice(Math.max(0, candidates.indexOf(known)))) {
        if (way !== 'cpu' && way !== known) {
          // A provider can return plausible, finite numbers while putting drums into the bass.
          const sample = await makeProbe().catch(() => null)
          if (!sample) continue
          const check = await calculate(way, sample.mel, sample.spectrum, signal)
          if (signal.aborted) return 'stopped'
          if (!check.masks || !matches(check.masks, expected)) {
            await end()
            continue
          }
        }
        const answer = await calculate(way, mel, spectrum, signal)
        if (signal.aborted) return 'stopped'
        if (answer.masks) {
          if (way !== known) await fs.writeFile(memo, record(way)).catch(() => {})
          return answer.masks
        }
        error = answer.error
      }
      return error
    } catch {
      return signal.aborted ? 'stopped' : 'broken'
    }
  }

  async function run(mel, spectrum) {
    if (!(mel instanceof Float32Array) || mel.length !== MEL || !(spectrum instanceof Float32Array) || spectrum.length !== SPECTRUM) return 'broken'
    // The page asks for one at a time. One that is still there belongs to a page that was loaded again.
    while (piece) await stopPiece()
    clearTimeout(timer)
    const control = new AbortController()
    const done = answerPiece(mel, spectrum, control.signal)
    const mine = piece = { control, done }
    try {
      return await done
    } finally {
      if (piece === mine) {
        piece = undefined
        timer = setTimeout(end, idle)
      }
    }
  }

  async function stopPiece() {
    const mine = piece
    mine?.control.abort()
    await mine?.done
    if (piece === mine) piece = undefined
  }

  async function stop() {
    download?.control.abort()
    await Promise.all([download?.done, stopPiece()])
  }

  async function remove() {
    await stop()
    await end()
    sure = false
    await fs.rm(folder, { recursive: true, force: true, maxRetries: 3 })
    return news()
  }

  return { state, fetch, stop, run, remove, end }
}

function unmix(app, answer, page) {
  // ONNX Runtime needs macOS 14 and a Mac with a processor by Apple. Elsewhere the page shows nothing of all this.
  if (process.platform === 'darwin' && parseInt(process.getSystemVersion()) < 14) return
  const native = join(__dirname, 'node_modules/onnxruntime-node/bin/napi-v6', process.platform, process.arch, 'onnxruntime_binding.node')
  if (!existsSync(native)) return
  const { net, utilityProcess } = require('electron')
  const parts = createUnmix({
    folder: join(app.getPath('userData'), 'stem-fission'),
    get: net.fetch,
    // Without this variable ONNX Runtime reports its use to Microsoft.
    launch: () => utilityProcess.fork(join(__dirname, 'unmix-worker.cjs'), [], {
      serviceName: 'Stem Fission', stdio: 'ignore', env: { ...process.env, ORT_DISABLE_TELEMETRY: '1' },
    }),
    tell: (state) => page()?.send('unmix', state),
  })
  answer('unmixState', () => parts.state())
  answer('unmixFetch', () => parts.fetch())
  answer('unmixStop', () => parts.stop())
  answer('unmixRemove', () => parts.remove())
  answer('unmixRun', (mel, spectrum) => parts.run(mel, spectrum))
  app.once('will-quit', () => parts.end())
}

module.exports = { MODEL, createUnmix, unmix }
