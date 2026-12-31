// Saving several files of Project audio at once.
import { zipFiles } from './export-zip.js'
import { floatWav } from './reaper-export.js'
import { fileName } from './stems.js'

/** Puts recordings, each { id, name }, into a ZIP of WAV files. `sample(id)` reads one. Resolves to it and the names of those without audio. */
export async function zipSamples(files, sample) {
  const taken = new Set()
  const missing = []
  const made = []
  for (const { id, name } of files) {
    const found = await sample(id)
    if (!found) { missing.push(name); continue }
    const title = fileName(name)
    let own = title
    // Not every computer tells capitals apart.
    for (let n = 2; taken.has(own.toLowerCase()); n++) own = `${title} (${n})`
    taken.add(own.toLowerCase())
    made.push({ name: `${own}.wav`, blob: floatWav(found) })
  }
  if (!made.length) throw Error('their audio is missing')
  return { file: await zipFiles(made), missing }
}
