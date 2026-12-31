// Optional entries in a normal format-1 song or tracks archive. Earlier readers
// verify their CRCs but use only the recordings listed in bloodline.json.
import { renameClips } from './wasm.js'

const INDEX = 'plugins/index.json'
const MAX_BYTES = 512 * 1024 ** 2
const MAX_TRACKS = 1024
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
export async function compressSounds(rows, flac) {
  const records = []
  let bytes = 0
  for (const { key, sound } of rows) {
    const { rate, seconds, channels } = sound
    const frames = Math.ceil(seconds * rate)
    if (!frames || channels.some((c) => c.length < frames)) continue
    bytes += frames * 8
    if (bytes > MAX_BYTES || records.length >= MAX_TRACKS) throw Error('There is too much plugin audio for one file.')
    let peak = 1
    for (const channel of channels) for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(channel[i]))
    const gain = 2 ** Math.ceil(Math.log2(peak))
    if (!Number.isFinite(gain) || gain > 65536) throw Error('Invalid plugin audio level.')
    const pcm = channels.map((channel) => channel.subarray(0, frames).map((x) =>
      (Math.min(8388607, Math.round(x / gain * 8388608)) || 0) / 8388608))
    const packed = await flac.compress({ rate, channels: pcm })
    if (!packed) throw Error('Could not compress the plugin audio.')
    const { bits, scale, data } = packed
    records.push({ key, seconds, gain, rate, frames, bits, scale, data })
  }
  return records
}

export function pluginEntries(records = []) {
  if (!records.length) return []
  const index = new TextEncoder().encode(JSON.stringify(records.map(({ data, ...meta }) => meta)))
  return [[INDEX, index], ...records.map(({ data }, i) => [filename(i), data])]
}

export function extraBytes(records) {
  return pluginEntries(records).reduce((n, [name, data]) => n + 76 + 2 * name.length + data.length, 0)
}

export async function readSounds(entries, read) {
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
    const data = new Uint8Array(await read(entry))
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

// Offer the exact added ZIP size after compression. No dialogue for songs
// without a finished plugin track, and Escape abandons the download.
export function chooseSounds(title, bytes) {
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
    label.append(box, ` With the sound of plugins (+${bytes.toLocaleString()} bytes, FLAC)`)
    const buttons = document.createElement('div')
    buttons.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:16px'
    for (const text of ['Cancel', 'Continue']) {
      const button = document.createElement('button')
      button.textContent = text
      button.onclick = () => panel.close(text)
      button.style.cssText = 'padding:6px 12px;color:inherit;background:var(--button);border:1px solid var(--button-edge)'
      buttons.append(button)
    }
    panel.append(heading, label, buttons)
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
export function pluginCopies({ store, renders, flac, convert, show }) {
  let loaded, song
  const hash = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).join('.')
  async function prepare(tracks, ids) {
    const rows = await tracks.portableSounds(ids)
    return compressSounds(rows, flac)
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
    async choose(tracks, title, ids) {
      let records
      try { records = await prepare(tracks, ids) } catch (error) {
        show(`Saving without plugin audio. ${error.message}`)
        return []
      }
      const include = await chooseSounds(title, extraBytes(records))
      return include === null ? null : include ? records : []
    },
    async backup(tracks, songs, signal) {
      const files = new Map()
      let bytes = 0
      for (const { id } of songs) {
        signal.throwIfAborted()
        let records
        if (id === store.song()) records = await prepare(tracks)
        else {
          const saved = await store.pluginSounds(id)
          if (!saved?.length) continue
          const json = await store.readSong(id)
          if (!json) continue
          const version = await hash(json)
          records = saved.filter((r) => r.data)
          for (const row of saved) {
            if (!row.cache || row.version !== version || records.some((r) => r.key === row.key)) continue
            const sound = await renders.get(row.cache)
            if (sound) records.push(...await compressSounds([{ key: row.key, sound }], flac))
          }
        }
        if (!records.length) continue
        bytes += extraBytes(records)
        if (bytes > MAX_BYTES) throw Error('There is too much plugin audio for a single backup.')
        files.set(id, records)
      }
      const include = await chooseSounds('Back up all songs', bytes)
      return include === null ? null : include ? files : new Map()
    },
  }
}
