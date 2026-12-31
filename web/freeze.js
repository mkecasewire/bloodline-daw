// Turns tracks and clips into audio for freezing and bouncing. See "Freezing and bouncing" in docs/architecture.md.
import { planSamples } from './wasm.js'

const DRAG_MS = 200

/**
 * `app` calls the `app_render_*` functions, `make(job, transfer)` runs `render-worker.js` and `ready()` resolves once every
 * track with plugins is processed. `importSample` gives the app audio and `store` keeps it.
 */
export function createFreezer({ app, audio, make, ready, prepareHardware, importSample, store, status, report, later = setTimeout }) {
  async function render(place, start, end, gain) {
    const plan = app.input(place)
    // The app has said why.
    if (!plan.length) return
    const rate = audio.sampleRate()
    const samples = []
    for (const id of planSamples(plan)) {
      const sample = await audio.load(id)
      if (!sample) throw Error('some of its audio is missing from storage')
      // The page keeps the original.
      samples.push([id, sample.channels.map((data) => data.slice())])
    }
    // `Session.bounce` counts on the last whole frame before the part.
    const first = Math.floor(start * rate)
    const { channels, error } = await make({ rate, plan, samples, first, end, gain }, samples.flatMap(([, sides]) => sides.map((data) => data.buffer)))
    if (error) throw Error(error)
    return { rate, channels }
  }

  return {
    /** Makes what the app asks for. Either all of it goes into the project or none. */
    async run() {
      const rows = app.request()
      if (!rows.length) return
      const made = new Map()
      let used = 0, returns
      try {
        const synths = rows.filter(row => row.hardware)
        if (synths.length) returns = await prepareHardware(synths)
        await ready()
        for (const [i, { name, start, end, gain }] of rows.entries()) {
          status(`Turning ${name} into audio${rows.length > 1 ? ` (${i + 1} of ${rows.length})` : ''}…`)
          returns?.signal.throwIfAborted()
          const sample = rows[i].hardware ? await returns.record(rows[i]) : await render(i, start, end, gain)
          returns?.signal.throwIfAborted()
          if (!sample) return
          const id = await importSample(`${name} (audio)`, sample)
          made.set(id, sample)
          store.putSample(id, sample)
          // The engine gets it before the plan needs it, so that nothing is silent in between.
          await audio.provide(id)
        }
        status('')
        do {
          returns?.signal.throwIfAborted()
          used = app.done([...made.keys()])
          if (used === 2) await new Promise((resolve) => later(resolve, DRAG_MS))
        } while (used === 2)
      } catch (error) {
        status('')
        if (error.name !== 'AbortError') report(`The audio could not be made: ${error.message}.`)
      } finally {
        returns?.close()
        if (used !== 1) {
          app.done([])
          for (const id of made.keys()) {
            audio.dropSample(id)
            app.cancel(id)
          }
        }
      }
    },
  }
}
