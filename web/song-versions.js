// The versions of a song: complete, instrumental, voices and so on, and a video with the words. See `app/song_versions.blood`.
import { fileName } from './stems.js'

const stopped = () => new DOMException('Export stopped.', 'AbortError')

/** Settings that a version takes from the export dialog, with its own name, its range and what makes it fit the others. */
export function versionSettings(settings, title, { name, start_s, end_s, film }, { peak, frames }) {
  const part = end_s > start_s
  const full = `${title} (${name})`
  // Another version is another recording, with an ISRC of its own and maybe without the words that offend.
  const other = name !== 'Complete' && { isrc: '', lyrics: '', explicit: '' }
  return {
    ...settings, ...other, name: full, title: full, range: part ? 'selection' : 'song', start_s, end_s, parts: [], stems: false, fold_tail: false, goal: '',
    film: '', ...(film && { format: film, also: [], place: false }), least_peak: peak, least_frames: part ? 0 : frames,
  }
}

/**
 * Makes the versions that `app_versions_job` asks for and downloads them in one ZIP, or a single one as it is. All get the same
 * gain and, but for a part of the song, the same length. Those follow from the loudest and the longest, so a version is made
 * again if a later one needs more of either. The song itself has the mutes of each in turn, so that plugins on groups and Main are
 * heard with it, and `host.done` gives it its own back whatever happens. Throws an
 * `AbortError` once the app has stopped it. `host.render` gives `{ files, peak, frames, missing }`.
 */
export async function exportVersions(host, settings) {
  const text = host.job()
  if (!text) return
  const { title, versions, words } = JSON.parse(text)
  const made = versions.map(() => null)
  const most = { peak: 0, frames: 0 }
  const gain = (peak) => (settings.normalize ? peak : Math.max(1, peak))
  const isPart = ({ start_s, end_s }) => end_s > start_s
  const fits = (i) => made[i] && gain(made[i].peak) >= gain(most.peak) && (isPart(versions[i]) || made[i].frames >= most.frames)
  let result
  try {
    // A plugin that never sounds the same twice must not keep this going for ever.
    for (let turn = 0; turn < 3 * versions.length; turn++) {
      const i = versions.findIndex((_, i) => !fits(i))
      if (i < 0) break
      const { name } = versions[i]
      const report = (p) => host.progress((made.filter((_, k) => fits(k)).length + p) / (versions.length + 0.2), `${name}…`)
      report(0)
      if (!host.show(i + 1)) throw stopped()
      const plan = await host.plan()
      // Without this the plan could be that of the song after the export was stopped.
      if (host.job() !== text) throw stopped()
      const answer = await host.render(plan, versionSettings(settings, title, versions[i], most), report)
      if (host.job() !== text) throw stopped()
      most.peak = Math.max(most.peak, answer.peak)
      if (!isPart(versions[i])) most.frames = Math.max(most.frames, answer.frames)
      made[i] = answer
      if (i === 0) result = answer
    }
  } finally {
    host.done()
  }
  const files = []
  const notes = []
  const taken = new Map()
  for (const [i, version] of versions.entries()) {
    // Two parts of a song may have one name.
    const base = `${title} (${version.name})`
    const again = (taken.get(base) ?? 0) + 1
    taken.set(base, again)
    const name = fileName(again > 1 ? `${base} ${again}` : base)
    for (const { blob, extension } of made[i].files) {
      if (!version.film) {
        files.push({ name: `${name}.${extension}`, blob })
        continue
      }
      try {
        const report = (p) => host.progress((versions.length + 0.2 * p) / (versions.length + 0.2), 'Drawing the words…')
        files.push({ name: `${name}.${version.film === 'aac' ? 'mp4' : 'mov'}`, blob: await host.film({ sound: blob, words, title, seconds: made[i].seconds }, report) })
      } catch (error) {
        if (error?.name === 'AbortError' || !files.length && versions.length === 1) throw error
        notes.push(error.message)
      }
    }
  }
  if (!files.length) throw Error(notes[0] ?? 'Export failed')
  const [{ blob, name }] = files
  const file = files.length > 1 ? await host.zip(files) : blob
  host.download(file, files.length > 1 ? `${fileName(title)} (Versions).zip` : name)
  host.finished(result, file.size, [files.length > 1 ? `${files.length} files in one ZIP.` : `Check your downloads for ${name}.`, ...notes].join(' '), most.peak)
}
