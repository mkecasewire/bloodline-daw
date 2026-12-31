// The mixes of a song: how loud two of them are, and a file of every one.
import { fileName } from './stems.js'

/**
 * Does what `app_mix_job` asks for. The song itself plays every mix in turn, so that plugins are heard with the settings of
 * each. `host` has the page's own ways to do that. Anything the person does in the app ends the job.
 */
export async function runMixJob(host) {
  const text = host.job()
  if (!text) return
  const { export: exporting, song, places, names, start_s: startSec, end_s: endSec } = JSON.parse(text)
  const goesOn = () => host.job() === text
  const loud = []
  const files = []
  try {
    for (const [i, place] of places.entries()) {
      host.status(exporting ? `Exporting mix ${i + 1} of ${places.length}…` : 'Measuring how loud both mixes are…')
      if (!goesOn()) return
      if (!host.show(place)) {
        if (exporting) host.note(`“${names[place - 1]}” does not fit into the song: it has too many effects now.`)
        return
      }
      const plan = await host.plan()
      // Without this the plan could be that of the song after the job was stopped.
      if (!goesOn()) return
      const { wav, peak } = await host.bounce(plan, exporting ? host.span() : { startSec, endSec })
      if (exporting) files.push({ name: `${String(place).padStart(2, '0')} ${fileName(names[place - 1])}.wav`, blob: wav })
      // The file was turned down as far as it would clip, but what plays is not.
      else loud.push((await host.loudness(wav)) + 20 * Math.log10(Math.max(1, peak)))
    }
    if (!exporting || !goesOn()) return
    host.status('Putting the files into a ZIP…')
    host.download(await host.zip(files), `${fileName(song)} mixes.zip`)
    host.note(`${files.length} ${files.length === 1 ? 'mix' : 'mixes'} in one ZIP.`)
  } finally {
    host.status('')
    if (goesOn()) host.done(loud.length === places.length ? loud : [])
  }
}
