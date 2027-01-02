// A small, replaceable index beside the song in IndexedDB. No sample data or plugin settings.
import { beatSeconds, clipEnd, isTempo } from './tempo.js'

function arrangement({ tracks, clips, bpm }) {
  const lanes = new Map(tracks.map((t, i) => [t.id, Math.floor(i * 6 / Math.max(6, tracks.length))]))
  const spans = []
  let seconds = 0
  for (const c of clips) {
    const start = beatSeconds(c.start, bpm)
    const end = clipEnd(c, bpm)
    if (!(start >= 0 && end > start && end < 1e12)) throw Error('Invalid clip')
    seconds = Math.max(seconds, end)
    spans.push([start, end, lanes.get(c.track)])
  }
  // One six-bit column for each slice of time.
  const picture = Array(32).fill(0)
  for (const [start, end, lane] of spans) {
    for (let i = Math.floor(start / seconds * 32); i < end / seconds * 32; i++) picture[i] |= 1 << lane
  }
  const colours = Array(6).fill(0)
  const seen = Array(6).fill(false)
  tracks.forEach((t, i) => {
    const lane = lanes.get(t.id)
    if (seen[lane]) return
    seen[lane] = true
    colours[lane] = Number.isInteger(t.colour) && t.colour >= 0 && t.colour < 12 ? t.colour : i % 12
  })
  return { seconds, picture, colours }
}

/** Uses the already parsed save. MIDI lyrics are in the song notepad. */
export function indexSong({ project, samples, notepad = '' }) {
  try {
    const bpm = Array.isArray(project.bpm) ? project.bpm[0]?.bpm : project.bpm
    if (!isTempo(project.bpm) || bpm < 20 || bpm > 400 || !Array.isArray(samples)) return { unreadable: true }
    const { key } = project
    const code = (n) => Number.isInteger(n) && n >= 0 && n < 2 ** 32
    if (key && (!code(key.tonic) || key.tonic >= 12 || !code(key.scale) || key.scale >= 12)) return { unreadable: true }
    const names = new Set([notepad])
    const kinds = new Set()
    const plugins = new Set()
    function device(d) {
      if (!d) return
      if (d.plugin) plugins.add(d.plugin.name)
      else if (code(d.kind)) kinds.add(d.kind)
    }
    for (const t of project.tracks) {
      names.add(t.name)
      device(t.instrument)
      t.effects?.forEach(device)
    }
    project.main_effects?.forEach(device)
    for (const rows of [project.clips, project.markers, project.rows, samples]) {
      for (const x of rows ?? []) names.add(x.name)
    }
    for (const cell of project.cells ?? []) names.add(cell.clip?.name)
    return {
      bpm, tracks: project.tracks.length, key, ...arrangement(project),
      text: [...names].join(' ').toLowerCase(), plugins: [...plugins].join(' ').toLowerCase(), kinds: [...kinds],
    }
  } catch {
    return { unreadable: true }
  }
}

const key = (id) => `song-search:${id}`

/** Save the index in the very same transaction as the project, outside the list read at every autosave. */
export function keepIndex(projects, id, saved) {
  const search = indexSong(saved)
  projects.put(search, key(id))
  return search
}

export function forgetIndex(projects, id) {
  projects.delete(key(id))
}

/**
 * For a song from before search, read its JSON alone. Walk one at a time to bound memory. A song that could not be read is
 * tried once more by each `build` of the app, which may have learnt to.
 */
export function indexRows(projects, rows, projectKey, build) {
  let at = 0
  function next() {
    const row = rows[at++]
    if (!row) return
    projects.get(key(row.id)).onsuccess = ({ target }) => {
      const known = target.result
      if (known && (!known.unreadable || known.build === build) && (known.unreadable || (known.picture && known.colours))) {
        row.search = known.unreadable ? { unreadable: true } : known
        return next()
      }
      projects.get(projectKey(row.id)).onsuccess = ({ target }) => {
        try {
          row.search = indexSong(JSON.parse(new TextDecoder().decode(target.result)))
        } catch {
          row.search = { unreadable: true }
        }
        projects.put(row.search.unreadable ? { unreadable: true, build } : row.search, key(row.id))
        next()
      }
    }
  }
  next()
}
