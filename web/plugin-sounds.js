// Optional entries in a normal format-1 song or tracks archive. Earlier readers
// verify their CRCs but use only the recordings listed in bloodline.json.
import { renameClips } from './wasm.js'

const INDEX = 'plugins/index.json'
const MAX_BYTES = 512 * 1024 ** 2
const MAX_TRACKS = 1024
// For the question before packing: what a stereo frame takes in 24-bit FLAC, and how many are packed in a second.
const PACKED_FRAME = 4.2
const PACKED_FRAMES_S = 3e6
const filename = (i) => `plugins/${i + 1}.flac`

// Adding tracks to another song assigns new ids. Preserve the order of all
// inputs and their content digests, not the local numbers assigned to them.
export function portablePlan(plan) {
  const ids = new Map()
  const sample = (id) => {
    if (!id || id >= 2 ** 30) return id === 2 ** 30 ? id : 0
    if (!ids.has(id)) ids.set(id, ids.size + 1)
    return ids.get(id)
  }
  const words = renameClips(plan, sample)
  let at = 20
  for (let i = 0; i < plan[8] + plan[9]; i++, at += 6) words[at] = i + 1
  at += plan[10]
  for (let i = 0; i < plan[11]; i++, at++) words[at] = sample(plan[at])
  for (let i = 0; i < plan[12]; i++, at += 4) words[at] = i + 1
  return words
}

// Keep headroom above full scale. FLAC takes integer PCM, so retain 24 bits
// relative to the peak and multiply by the same gain when reading it back.
async function compressSound(key, sound, flac) {
  const { rate, seconds, channels } = sound
  const frames = Math.ceil(seconds * rate)
  if (channels.some((c) => c.length < frames)) throw Error('The plugin audio is not complete.')
  let peak = 1
  for (const channel of channels) for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(channel[i]))
  const gain = 2 ** Math.ceil(Math.log2(peak))
  if (!Number.isFinite(gain) || gain > 65536) throw Error('Invalid plugin audio level.')
  const pcm = channels.map((channel) => channel.subarray(0, frames).map((x) =>
    (Math.min(8388607, Math.round(x / gain * 8388608)) || 0) / 8388608))
  const packed = await flac.compress({ rate, channels: pcm })
  if (!packed) throw Error('Could not compress the plugin audio.')
  const { bits, scale, data } = packed
  return { key, seconds, gain, rate, frames, bits, scale, data }
}

/**
 * Packs the rows that fit, one at a time. A row has its packed `data`, its `sound`, or a `cache` key for `get`. The sizes are
 * added up before packing: `most` is for the sound as it plays, which the reader limits, and `room` for the packed bytes.
 * Never fails: `left` counts the tracks that do not fit and `failed` those that could not be packed, with `why`.
 */
export async function compressSounds(rows, flac, { most = MAX_BYTES, room = most, get } = {}) {
  const result = { records: [], total: 0, left: 0, failed: 0, why: '' }
  let [bytes, packed] = [0, 0]
  for (const row of rows) {
    try {
      const sound = row.data ? row : row.sound ?? await get(row.cache)
      const size = sound ? Math.ceil(sound.seconds * sound.rate) * 8 : 0
      // The browser may have cleared it.
      if (!size) continue
      result.total++
      if (bytes + size > most || packed + (row.data?.length ?? size) > room || result.records.length >= MAX_TRACKS) {
        result.left++
        continue
      }
      const record = row.data ? row : await compressSound(row.key, sound, flac)
      result.records.push(record)
      bytes += size
      packed += record.data.length
    } catch (error) {
      console.warn('Plugin audio could not be packed', error)
      result.failed++
      result.why = error.message.replace(/\.$/, '')
    }
  }
  return result
}

/** What the rows that fit into `most` bytes will take once packed, without packing them: `{ bytes, seconds, left }`. */
function estimateSounds(rows, most) {
  let [frames, count, left] = [0, 0, 0]
  for (const { sound } of rows) {
    const more = Math.ceil(sound.seconds * sound.rate)
    if ((frames + more) * 8 > most || count >= MAX_TRACKS) left++
    else [frames, count] = [frames + more, count + 1]
  }
  return { bytes: Math.ceil(frames * PACKED_FRAME), seconds: Math.ceil(frames / PACKED_FRAMES_S), left }
}

const aboutSize = ({ bytes, seconds }) =>
  `${bytes < 1e6 ? 'under 1 MB' : `about ${Math.round(bytes / 1e6)} MB`} more, packed in about ${seconds === 1 ? '1 second' : `${seconds} seconds`}`

export function pluginEntries(records = []) {
  if (!records.length) return []
  const index = new TextEncoder().encode(JSON.stringify(records.map(({ data, ...meta }) => meta)))
  return [[INDEX, index], ...records.map(({ data }, i) => [filename(i), data])]
}

export function extraBytes(records) {
  return pluginEntries(records).reduce((n, [name, data]) => n + 76 + 2 * name.length + data.length, 0)
}

/** `read(entry, bytes)` reads an entry, or only its first `bytes`. With `glance` the audio itself is left unread. */
export async function readSounds(entries, read, glance = false) {
  const index = entries.get(INDEX)
  if (!index) return
  const bad = () => Error('The plugin audio in this file is damaged.')
  if (index.size > 1024 * 1024) throw bad()
  let rows
  try { rows = JSON.parse(new TextDecoder().decode(await read(index))) } catch { throw bad() }
  if (!Array.isArray(rows) || rows.length > MAX_TRACKS) throw bad()
  const records = []
  let bytes = 0
  for (const [i, row] of rows.entries()) {
    const { key, seconds, gain, rate, frames, bits, scale } = row ?? {}
    const entry = entries.get(filename(i))
    if (!entry || entry.size < 42 || entry.size > frames * 8 ||
        typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key) ||
        !Number.isInteger(rate) || rate < 8000 || rate > 192000 ||
        !Number.isSafeInteger(frames) || frames < 1 || (bytes += frames * 8) > MAX_BYTES ||
        !Number.isFinite(seconds) || seconds <= 0 || Math.ceil(seconds * rate) !== frames ||
        !Number.isFinite(gain) || gain < 1 || gain > 65536 ||
        ![16, 24].includes(bits) || (scale !== 'pow2' && !(bits === 16 && scale === 'asym'))) throw bad()
    const data = new Uint8Array(await read(entry, glance ? 4 : entry.size))
    if (String.fromCharCode(...data.subarray(0, 4)) !== 'fLaC') throw bad()
    records.push({ key, seconds, gain, rate, frames, bits, scale, data })
  }
  return records
}

export async function restoreSound(row, flac) {
  const { seconds, gain, rate, frames, bits, scale, data } = row
  // The decoder transfers its input. Keep the original for reopening or sending again.
  const sound = await flac.decode({ format: 'flac', count: 2, rate, frames, bits, scale, data: data.slice() })
  if (gain !== 1) for (const channel of sound.channels) for (let i = 0; i < frames; i++) channel[i] *= gain
  return { ...sound, seconds, portable: true }
}

// Offer the added size: `size` in words, or else the exact `bytes`. No dialogue for songs
// without a finished plugin track, and Escape abandons the download.
export function chooseSounds(title, bytes, note = '', size = `+${bytes.toLocaleString()} bytes, FLAC`) {
  if (!bytes) return Promise.resolve(false)
  return new Promise((resolve) => {
    const panel = document.createElement('dialog')
    panel.style.cssText = 'color:var(--text);background:var(--field);border:1px solid var(--button-edge);padding:18px;font:13px system-ui'
    const heading = document.createElement('h2')
    heading.textContent = title
    heading.id = 'sound-copy-title'
    heading.style.cssText = 'margin:0 0 14px;font-size:16px'
    panel.setAttribute('aria-labelledby', heading.id)
    const label = document.createElement('label')
    const box = Object.assign(document.createElement('input'), { type: 'checkbox' })
    label.append(box, ` With the sound of plugins (${size})`)
    const left = document.createElement('p')
    left.textContent = note
    left.style.cssText = 'max-width:460px;margin:10px 0 0'
    left.hidden = !note
    const buttons = document.createElement('div')
    buttons.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:16px'
    for (const text of ['Cancel', 'Continue']) {
      const button = document.createElement('button')
      button.textContent = text
      button.onclick = () => panel.close(text)
      button.style.cssText = 'padding:6px 12px;color:inherit;background:var(--button);border:1px solid var(--button-edge)'
      buttons.append(button)
    }
    panel.append(heading, label, left, buttons)
    panel.onclose = () => {
      panel.remove()
      resolve(panel.returnValue === 'Continue' ? box.checked : null)
    }
    document.body.append(panel)
    panel.showModal()
  })
}

// Imported audio belongs only to the song that received it. For other songs
// the backup can also use a matching reference into the local render cache.
// `most` is the limit for one file, and `ask` the dialogue.
export function pluginCopies({ store, renders, flac, convert, show, most = MAX_BYTES, ask = chooseSounds }) {
  let loaded, song
  const hash = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).join('.')
  /** The sound of the plugins of a closed song, or of an inactive variant, that is still at hand. */
  async function closedRows(id) {
    const variant = typeof id !== 'number'
    const saved = await store.pluginSounds(variant ? id.song : id)
    if (!saved?.length) return []
    const rows = saved.filter((r) => r.data)
    // What this browser made is known to fit only the song as it is.
    const json = !variant && await store.readSong(id)
    if (!json) return rows
    const version = await hash(json)
    const known = new Set(rows.map((r) => r.key))
    return [...rows, ...saved.filter((r) => r.cache && r.version === version && !known.has(r.key))]
  }
  return {
    sample: (id) => store.sample(id),
    read() {
      if (song !== store.song()) { song = store.song(); loaded = undefined }
      return loaded ??= store.pluginSounds(song)
    },
    async decode(row, rate) {
      const sound = await restoreSound(row, flac)
      return { ...sound, ...await convert(sound, rate) }
    },
    async remember(track, cache, key) {
      const id = store.song()
      const json = await store.readSong(id)
      if (!json) return
      const version = await hash(json)
      await store.keepPluginSounds(id, (rows) => [...rows.filter((r) => r.track !== track), { track, cache, key, version }])
    },
    async receive(records) {
      const id = store.song()
      const keys = new Set(records.map((r) => r.key))
      await store.keepPluginSounds(id, (rows) => [...rows.filter((r) => !keys.has(r.key)), ...records])
      loaded = undefined
    },
    /** Asks before it packs anything. The records to take along, none, or null to stop. */
    async choose(tracks, title, ids) {
      const tooMuch = (left, total) => (left ? `${left} of ${total} plugin tracks do not fit in one file, so their sound stays out.` : '')
      try {
        const offered = await tracks.portableSounds(ids)
        const about = estimateSounds(offered, most)
        const full = tooMuch(about.left, offered.length)
        const include = await ask(title, about.bytes, full, aboutSize(about))
        if (include === null) return null
        if (!include) {
          if (full && !about.bytes) show(full)
          return []
        }
        // A plugin window may have changed a sound while the question was open. A key stands for one sound.
        const keys = new Set(offered.map(({ key }) => key))
        const rows = (await tracks.portableSounds(ids)).filter(({ key }) => keys.has(key))
        const changed = offered.length - rows.length
        const { records, left, failed, total, why } = await compressSounds(rows, flac, { most })
        const note = [
          changed ? `The sound of ${changed} of ${offered.length} plugin tracks changed meanwhile, so it stays out.` : '',
          tooMuch(left, total),
          failed ? `The sound of ${failed} of ${total} plugin tracks could not be saved (${why}).` : '',
        ].filter(Boolean).join(' ')
        if (note) show(note)
        return records
      } catch (error) {
        show(`Saving without plugin audio. ${error.message}`)
        return []
      }
    },
    /** `{ files, note }`: the sound for each song, and what to say about the songs that go without. Null to stop. */
    async backup(tracks, songs, signal, includeAll = false) {
      const files = new Map()
      const full = []
      const broken = []
      let bytes = 0
      for (const { id, name } of songs) {
        signal.throwIfAborted()
        // The songs and recordings must get out whatever happens here.
        try {
          const rows = id === store.song() ? await tracks.portableSounds() : await closedRows(id)
          const { records, total, left, failed, why } = await compressSounds(rows, flac, { most, room: most - bytes, get: renders.get })
          if (left) full.push(`“${name}” (${left} of ${total} tracks)`)
          if (failed) broken.push(`“${name}” (${failed} of ${total} tracks: ${why})`)
          if (!records.length) continue
          bytes += extraBytes(records)
          files.set(id, records)
        } catch (error) {
          console.warn('The plugin audio of a song could not be backed up', error)
          broken.push(`“${name}” (${error.message.replace(/\.$/, '')})`)
        }
      }
      signal.throwIfAborted()
      const note = [
        full.length ? `There is too much plugin audio for one backup. Without it: ${full.join(', ')}.` : '',
        broken.length ? `Plugin audio could not be saved for ${broken.join(', ')}.` : '',
      ].filter(Boolean).join(' ')
      const include = includeAll || await ask('Back up all songs', bytes, note)
      if (include === null) return null
      return include ? { files, note } : { files: new Map(), note: files.size ? '' : note }
    },
  }
}
