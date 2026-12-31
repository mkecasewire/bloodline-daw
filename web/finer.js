// How long a finer export takes, from a short trial.
import { Engine } from './engine.js'
import { breathe, chunks, mixPlan } from './wasm.js'
import { bringDown, convertChannels, encodeWav, measureAudio } from './wav.js'

const BLOCK = 4096
// Seconds of the song that are calculated, after as many in which its effects begin to sound.
export const TRIAL_S = 1

/** Where in the song from `start` to `end` seconds the trial begins: a little before its middle, where most play. */
export const trialAt = (start, end) => start + Math.max(0, 0.4 * (end - start) - TRIAL_S)

/**
 * Calculates two seconds of the song at the rate and at twice the rate. `samples` holds the recordings heard there, and `seconds`
 * how much there is to bring up in all, each channel by itself. Resolves to the time of the whole export both ways, in seconds.
 */
export async function tryFiner({ module, plan, samples, projectRate, start, end, seconds, clock = () => performance.now() }) {
  const times = []
  let up = 0
  let down = 0
  let file = 0
  for (const times2 of [1, 2]) {
    const rate = projectRate * times2
    const engine = new Engine(module, rate)
    try {
      for (const [id, sample] of samples) {
        const once = await convertChannels(engine.x, sample.channels, sample.rate, projectRate)
        // How it sounds doesn't matter here, only that there is as much of it.
        const channels = times2 === 1 ? once : once.map((data) => Float32Array.from({ length: 2 * data.length }, (_, i) => data[i >> 1]))
        if (!engine.begin(id, channels.length, channels[0].length)) throw Error('The project holds too much audio for a finer export')
        for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
        await breathe()
      }
      if (engine.plan(mixPlan(plan)) || !engine.x.bl_play(engine.handle, trialAt(start, end))) throw Error('The engine refused the arrangement')
      const blocks = Math.ceil((TRIAL_S * rate) / BLOCK)
      for (let i = 0; i < blocks; i++) engine.render(BLOCK)
      await breathe()
      const began = clock()
      for (let i = 0; i < blocks; i++) engine.render(BLOCK)
      times.push((clock() - began) / 1000 / ((blocks * BLOCK) / rate))
      if (times2 === 2) {
        const second = new Float32Array(projectRate)
        let from = clock()
        await convertChannels(engine.x, [second], projectRate, rate)
        up = (clock() - from) / 1000
        from = clock()
        const mix = await bringDown(engine.x, { blocks: [[new Float32Array(rate), new Float32Array(rate)]], frames: rate }, rate, projectRate, projectRate)
        down = (clock() - from) / 1000
        // Both exports measure and write their file.
        from = clock()
        measureAudio(mix, projectRate)
        await encodeWav(mix, projectRate)
        file = (clock() - from) / 1000
      }
    } finally {
      engine.x.bl_close(engine.handle)
    }
  }
  const length = end - start
  return { plain: (times[0] + file) * length, finer: (times[1] + down + file) * length + up * seconds }
}

const long = (seconds) => (seconds < 90 ? `${Math.max(1, Math.round(seconds))} s` : `${Math.round(seconds / 60)} min`)

/** What the panel says about it. */
export const finerNote = ({ plain, finer }) => `About ${long(finer)} instead of ${long(plain)}`
