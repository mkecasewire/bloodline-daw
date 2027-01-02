// Files are structured-cloned as blobs in a library separate from projects and backups.
// Only the current file is decoded. Marks and profiles are small enough to keep for all eight.
export async function library(songs) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('bloodline-references', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('songs')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('songs', songs ? 'readwrite' : 'readonly')
      const store = tx.objectStore('songs')
      const result = songs ? store.put(songs, 'list') : store.get('list')
      tx.oncomplete = () => resolve(result.result ?? [])
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

function stamp(seconds) {
  if (seconds == null) return '–'
  return Math.floor(seconds / 60) + ':' + (Math.floor(seconds * 10) % 600 / 10).toFixed(1).padStart(4, '0')
}

const ROUNDS = 5
const NAMES = ['A', 'B']
const when = (date) => new Date(date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times')

/**
 * Host request 259. Only names, marks and listening settings go to the panel. After the own songs come the `kept` exports
 * of the open song, with an `id`, and `kept.tempo()` is its tempo now. `random` gives numbers from 0 to 1 for the blind test.
 */
export function createReferences({ pickFile, decode, measure, monitor, position, show, match, store = library,
  kept = { list: () => [] }, random = Math.random }) {
  let songs
  let earlier = []
  // Those that were made at another tempo, so that their places no longer match.
  let moved = new Set()
  let stale = true
  // The blind test: which of A and B is the export, for each round, and what was chosen.
  let blind = null
  let chosen = 0
  let active = null
  let hearing = false
  let bar = false
  let band = 0
  let looped = false
  let busy = false
  let generation = 0

  const all = () => [...(songs ?? []), ...earlier]

  let message = ''
  let pendingMark
  function display(note = '', detail = {}) {
    message = note
    const song = all()[chosen]
    const marks = song && !song.id ? stamp(song.start) + ' – ' + stamp(song.end) : ''
    const names = all().map(s => s.id ? s.name + ', ' + when(s.date) + (moved.has(s) ? ', at another tempo' : '') : s.file.name)
    // In a blind test nothing here may differ between the two.
    const secret = blind && { blind: blind.over ? 'end' : NAMES[blind.side], round: Math.min(ROUNDS, blind.picked.length + 1), rounds: blind.over ?? [] }
    show({ names, exports: earlier.length, chosen, hearing: hearing && !blind, bar, band, looped, marks, note, ...secret,
      ...(!blind && song && !song.id ? { seconds: song.seconds, start: song.start ?? 0, end: song.end ?? song.seconds } : {}),
      ...detail })
  }

  /** The exports of the song that is open now. Those that are known stay the same objects. */
  async function look() {
    const song = all()[chosen]
    const request = generation
    const rows = await Promise.resolve(kept.list()).catch(() => [])
    if (request !== generation) return
    earlier = rows.map(row => earlier.find(old => old.id === row.id) ?? row)
    const tempo = kept.tempo?.()
    moved = new Set(earlier.filter(row => row.tempo && tempo && row.tempo !== tempo))
    stale = false
    chosen = Math.max(0, all().indexOf(song))
    if (active?.id && !earlier.includes(active)) stop()
  }

  function listen(channels, delay = 0) {
    monitor({ channels, lufs: active.profile?.[4], once: !!active.id, hearing, band, looped, start: active.start, end: active.end, delay })
  }

  function side(at, delay = 0) {
    blind.side = at
    hearing = blind.exports[blind.picked.length] === at
    listen(undefined, delay)
    display()
  }

  function judge(at) {
    blind.picked.push(at)
    if (blind.picked.length < ROUNDS) return side(0)
    const older = blind.picked.filter((x, i) => x === blind.exports[i]).length
    blind.over = blind.picked.map((x, i) => (i + 1) + '. You chose ' + NAMES[x] + ', and that was ' + (x === blind.exports[i] ? 'the export.' : 'the mix now.'))
    hearing = false
    listen()
    const most = Math.max(older, ROUNDS - older)
    display((older * 2 > ROUNDS ? 'You liked the export better ' : 'You liked the mix now better ') + times(most) + ' in five. '
      + (most === ROUNDS ? 'Guessing gives that only once in 16 tests.' : 'That can still be chance.'))
  }

  function stop() {
    generation++
    if (active) monitor(null)
    active = blind = null
    hearing = bar = looped = false
    band = 0
  }

  function reset() {
    stop()
    if (songs) display()
  }

  /** Another song may be open: its own exports are looked up when they are asked for. */
  function leave() {
    earlier = []
    stale = true
    chosen = Math.max(0, Math.min(chosen, (songs?.length ?? 0) - 1))
    reset()
  }

  async function perform(arg, dropped) {
    if (arg === 9) return reset()
    const handle = arg >= 50 && arg <= 51 || arg >= 52 && arg <= 53
    if (busy && handle) { pendingMark = arg; return }
    if (busy) return display('Wait for the song to load.')
    if (blind) {
      if (arg === 45) {
        // Back to the list, with what was exported since.
        blind = null
        hearing = false
        listen()
        arg = 0
      } else if (arg === 40) blind = null
      else if (blind.over) return
      else if (arg === 2 || arg >= 1000) return side(1 - blind.side, arg >= 1000 ? (arg - 1000) / 1000 : 0)
      else if (arg === 41 || arg === 42) return side(arg - 41)
      else if (arg === 43 || arg === 44) return judge(arg - 43)
      if (blind) return display()
    }
    if (!handle && arg > 40 && arg < 1000) return display()
    let request = generation
    busy = true
    let note = ''
    try {
      // Open the picker during the gesture, before waiting for storage.
      const files = arg === 1 ? dropped ?? await pickFile(true) : null
      songs ??= await store().catch(() => [])
      if (request !== generation) return
      if (stale || arg === 0) {
        await look()
        if (stale) return
        request = generation
      }
      if (arg === 0) return display()
      let dirty = false
      let decoded
      let index = chosen
      if (arg === 1) {
        if (!files?.length) return display()
        for (const file of files) {
          if (request !== generation) return
          if (songs.length >= 8) { note = 'Only eight songs fit. Remove one to add another.'; break }
          display('Reading ' + file.name + '…')
          decoded = null
          try {
            const audio = await decode(file)
            const profile = await measure(audio)
            if (request !== generation) return
            songs.push({ file, profile, seconds: audio.channels[0].length / audio.rate })
            index = songs.length - 1
            decoded = audio
            dirty = true
          } catch (error) {
            note = 'Could not add ' + file.name + '. ' + error.message
          }
        }
        if (!dirty) return display(note)
      } else if (arg === 8) {
        const song = all()[chosen]
        if (!song) return display()
        if (song.id) earlier = earlier.filter(x => x !== song)
        else songs.splice(chosen, 1)
        chosen = Math.max(0, Math.min(chosen, all().length - 1))
        reset()
        if (song.id) {
          await kept.remove(song.id)
          return display(note)
        }
        await store(songs).catch(() => { note = 'No room to keep this change after you close Bloodline.' })
        return display(note)
      } else if (arg >= 20 && arg < 31) index = arg - 20

      const song = all()[index]
      if (!song) return display('Add a reference song first.')
      // An export is measured while it plays, and loops with the song. The blind test needs one, and nothing else.
      if (song.id ? handle || arg >= 4 && arg <= 7 : arg === 40) return display()
      if (arg === 7) {
        reset()
        return match(song.file.name, song.profile)
      }
      if (arg === 3) {
        bar = !bar
        return display()
      }
      if (song !== active) {
        if (!decoded) {
          display('Reading ' + song.file.name + '…')
          decoded = await decode(song.file)
          if (request !== generation) return
        }
        chosen = index
        looped = false
        active = song
      }
      if (arg === 2 || arg >= 1000) hearing = !hearing
      if (arg >= 10 && arg <= 13) band = arg - 10
      if (arg === 4 || arg === 5) {
        const at = Math.max(0, position())
        const place = looped ? song.start + at % (song.end - song.start) : at % song.seconds
        if (arg === 4) {
          song.start = place
          if (song.end <= place + 0.02) song.end = null
        } else if (place > (song.start ?? 0) + 0.02) {
          song.start ??= 0
          song.end = place
        } else note = 'Mark the end after the start.'
        dirty = !note
        if (dirty) looped = false
      }
      if (handle && song.seconds > 0.02) {
        song.start ??= 0
        song.end ??= song.seconds
        if (arg <= 51) song.start = Math.max(0, Math.min(song.end - 0.02, (arg - 50) * song.seconds))
        else song.end = Math.min(song.seconds, Math.max(song.start + 0.02, (arg - 52) * song.seconds))
        dirty = true
      }
      if (arg === 6) {
        if (song.end > song.start) looped = !looped
        else note = 'Mark the start and end first.'
      }
      if (arg === 40) {
        blind = { exports: Array.from({ length: ROUNDS }, () => random() < 0.5 ? 0 : 1), picked: [], side: 0 }
        hearing = blind.exports[0] === 0
        bar = false
        band = 0
      }
      listen(decoded?.channels, arg >= 1000 ? (arg - 1000) / 1000 : 0)
      if (dirty) await store(songs).catch(() => { note = 'No room to keep this change after you close Bloodline.' })
      display(note)
    } catch (error) {
      display('Could not use the reference song. ' + error.message)
    } finally {
      busy = false
      if (pendingMark != null) {
        const mark = pendingMark
        pendingMark = undefined
        if (request === generation) await perform(mark)
      }
    }
  }

  function compare(frame) {
    if (!blind && !busy && active && active === all()[chosen] && Number.isFinite(frame.offset)) {
      display(message, { mine: referenceStats(frame, 0), other: referenceStats(frame, 2), offset: frame.offset })
    }
  }

  return { perform, reset: leave, compare }
}

// Short-time crest factor, side energy share and a log-frequency spectrum.
// Keep the frequency analysis on the page, away from the audio callback.
export function referenceStats({ samples, rate, mix, offset }, channel) {
  const n = samples.length / 4
  let energy = 0, sides = 0, peak = 0
  const window = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const l = samples[i * 4 + channel], r = samples[i * 4 + channel + 1]
    peak = Math.max(peak, Math.abs(l), Math.abs(r))
    energy += l * l + r * r
    sides += (l - r) ** 2
    window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n)
  }
  const bins = Array.from({ length: 32 }, (_, i) => {
    const hz = 50 * (Math.min(rate * 0.45, 16000) / 50) ** (i / 31)
    const c = 2 * Math.cos(2 * Math.PI * hz / rate)
    let power = 0
    for (const side of [channel, channel + 1]) {
      let a = 0, b = 0
      for (let j = 0; j < n; j++) {
        const value = window[j] * samples[4 * j + side] + c * a - b
        b = a
        a = value
      }
      power += a * a + b * b - c * a * b
    }
    return Math.max(0, Math.min(1, 1 + 10 * Math.log10(Math.max(1e-10, 8 * power / (n * n))) / 80))
  })
  return [channel ? mix - offset : mix, energy ? 10 * Math.log10(peak ** 2 * 2 * n / energy) : 0,
    energy ? 50 * sides / energy : 0, ...bins]
}
