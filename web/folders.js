// Import loose files or the contents of a folder, one batch at a time.
import { AUDIO_NAME, gather, decodeAll } from './gather.js'
import { indexOf } from './live-sets.js'

/** Connects the folder picker and drop target to the page's import queue. */
export function connectFolders({ picker, enqueue, show, status, decode, loading, openOurFile, openLiveSet, openPresets, openFmBanks, openVital, openTracker, openVideo, openTuning, importMidi, importScore, importGuitarPro, importLyrics, importFile, offerSong = () => {} }) {
  const progress = (text) => status('\x1f' + text)
  const pending = new Set()
  picker.addEventListener('change', () => {
    start(picker.files)
    picker.value = ''
  })

  function stop(all = false) {
    for (const batch of pending) {
      batch.abort()
      if (!all) break
    }
  }

  /** `openWhole` opens what is more than its files, such as a REAPER project with its audio, and answers whether it did. */
  function start(source, point, openWhole) {
    const controller = new AbortController()
    const { signal } = controller
    pending.add(controller)
    // Read drop entries now, while the data transfer is available. Queue changes to the project.
    let loaded
    const scan = gather(source, {
      signal,
      // A project folder can take long to look through, and its set comes early in it.
      seen: (path, kind) => {
        if (point && kind === 'live' && path.split('/').length <= 2) loaded ??= loading.start()
      },
    })
    let crash
    enqueue(async () => {
      progress('Looking for audio and video…')
      try {
        const { files, problems, notice } = await scan
        if (signal.aborted) return status('Stopped. Imported 0 files.')
        const folder = !point || files.some((f) => f.path.includes('/'))
        if (!folder) {
          const ours = files.find((f) => f.kind === 'project' || /\.(bloodline|bloodtracks|bloodsounds|bloodbackup|bloodsettings)$/i.test(f.file.name))
          const live = files.find((f) => f.kind === 'live')
          const tracker = files.find((f) => f.kind === 'tracker')
          if (ours || live || tracker) progress('')
          if (ours) return openOurFile(ours.file)
          if (live) return await loading.around(() => openLiveSet(live.file))()
          if (tracker) return await openTracker(tracker.file)
        }
        // A Scala file, alone or with its keyboard map.
        const tuning = files.map((f) => f.file)
        if (!folder && tuning.every((f) => /\.(scl|kbm)$/i.test(f.name)) && tuning.some((f) => /\.scl$/i.test(f.name))) {
          progress('')
          return await openTuning(tuning)
        }
        if (await openWhole?.()) return
        // A single Live clip goes where it was dropped, and brings the names of its recordings.
        if (!folder && files.length === 1 && files[0].kind === 'clip') {
          progress('')
          return await openLiveSet(files[0].file, undefined, point)
        }
        // A dropped project folder of Live: its sets are right inside, and it brings their audio. Sets further down come with sounds.
        const sets = folder && point ? files.filter((f) => f.kind === 'live' && f.path.split('/').length === 2) : []
        if (sets.length) {
          const { file } = sets.reduce((a, b) => (b.file.lastModified > a.file.lastModified ? b : a))
          progress('')
          const index = await indexOf(files.map((f) => ({ folder: f.path.split('/').slice(0, -1).join('/'), name: f.file.name, source: f.file })))
          await loading.around(() => openLiveSet(file, index.search.bind(index)))()
          if (sets.length > 1) show(`${file.name} was saved last of the ${sets.length} Live sets in this folder. To open another, drop its file.`)
          return
        }
        // Packs of sounds often have presets beside them. The sounds come first then.
        const others = folder ? ['audio', 'video'] : ['audio', 'video', 'midi', 'score']
        const presets = point ? files.filter((f) => f.kind === 'preset') : []
        if (presets.length && !files.some((f) => others.includes(f.kind))) {
          progress('')
          return await openPresets(presets, point, signal)
        }
        // Banks of a DX7 have a list of their own. A folder can hold hundreds.
        const banks = point ? files.filter((f) => f.kind === 'sysex') : []
        if (banks.length && !files.some((f) => others.includes(f.kind))) {
          progress('')
          return await openFmBanks(banks.map((f) => f.file), point)
        }
        const vital = point ? files.filter((f) => f.kind === 'vital') : []
        if (vital.length && !files.some((f) => others.includes(f.kind))) return await openVital(vital, point, signal)
        // One the browser cannot show still has its sound.
        if (!folder && files.length === 1 && files[0].kind === 'video' && await openVideo(files[0].file)) return
        const place = !folder && files.length <= 4 ? point : null
        const messages = problems.map((p) => p.message)
        if (notice) messages.push(notice)
        const sounds = []
        const midi = []
        const lyrics = []
        const scores = []
        for (const item of files) {
          const { path, kind } = item
          if (kind === 'audio' || kind === 'video') sounds.push(item)
          else if (!folder && (kind === 'midi' || kind === 'guitarpro')) midi.push(item)
          else if (!folder && kind === 'score') scores.push(item)
          else if (!folder && kind === 'lyrics') lyrics.push(item)
          else {
            const reason = /\.rpp$/i.test(path) ? 'a REAPER project' : { live: 'a Live set', clip: 'a Live clip. Drop it alone', audacity: 'an Audacity project', ardour: 'an Ardour session', aaf: 'an AAF session', lmms: 'an LMMS project', hydrogen: 'a Hydrogen song or kit', project: 'a project', midi: 'a MIDI file', score: 'sheet music', preset: 'a Live preset', vital: 'a sound made for Vital', guitarpro: 'a Guitar Pro file', sysex: 'sounds of a DX7', tracker: 'a tracker module', lyrics: 'a lyrics file' }[kind] || 'not audio or video'
            messages.push(`${path} was skipped: ${reason}.`)
          }
        }
        for (const { path } of scores.splice(1)) messages.push(`${path} was skipped: open sheet music one file at a time.`)
        // Loose MIDI and Guitar Pro files make note clips, with their own import report from the app. Sheet music shows what is in it first. Lyrics replace those of the song.
        for (const { file, path, kind } of [...midi, ...scores, ...lyrics]) {
          if (signal.aborted) break
          try {
            if (kind === 'lyrics') await importLyrics(file)
            else await (kind === 'score' ? importScore : kind === 'midi' ? importMidi : importGuitarPro)(file, ...point)
          } catch (error) {
            if (error instanceof WebAssembly.RuntimeError) throw error
            messages.push(`${path} was not imported: ${error.message}.`)
          }
        }
        if (midi.length + scores.length + lyrics.length && !sounds.length && !messages.length && !signal.aborted) return
        const ids = new Map()
        let duplicates = 0
        let shared = 0
        let keepLoopNotice = false
        const tracks = []
        const result = await decodeAll(sounds, {
          signal, decode,
          progress: ({ finished, total }) => progress(`Importing audio · ${finished} of ${total}`),
          async each(item) {
            const id = await importFile(item, place, ids.get(item.sameAs), signal, () => shared++).catch((error) => {
              // The app stopped, so no other file can come in either.
              if (error instanceof WebAssembly.RuntimeError) {
                crash = error
                controller.abort()
              }
              throw error
            })
            if (id && place && files.length === 1 && item.tags.loopBpm) keepLoopNotice = true
            if (item.sameAs !== undefined) duplicates++
            else if (id) ids.set(item.index, id)
            const one = ids.get(item.sameAs ?? item.index)
            if (one && item.kind === 'audio') tracks.push({ id: one, name: item.file.name.replace(AUDIO_NAME, ''), silent: item.silent, placed: !!place })
          },
        })
        if (crash) throw crash
        // Everything is imported as ever. The app only offers more if these are the tracks of one song.
        if (!result.stopped) offerSong(tracks)
        const count = ids.size
        const summary = `${result.stopped ? 'Stopped. ' : ''}Imported ${count} ${count === 1 ? 'file' : 'files'}.`
        const reused = duplicates ? ` Reused identical audio ${duplicates} ${duplicates === 1 ? 'time' : 'times'}.` : ''
        const there = !shared ? '' : count === 1 ? ' The song already had this recording, so it takes no more space.' : ` The song already had ${shared} of them, which ${shared === 1 ? 'takes' : 'take'} no more space.`
        messages.push(...result.problems.map((p) => p.message))
        if (messages.length) show([summary + reused + there, ...messages].join('\n'))
        // A single loop already has a more useful status with its tempo and key.
        else if (!keepLoopNotice || result.stopped) status(summary + reused + there)
      } finally {
        loaded?.()
        pending.delete(controller)
        progress('')
      }
    })
  }

  return { choose: () => picker.click(), start, stop }
}
