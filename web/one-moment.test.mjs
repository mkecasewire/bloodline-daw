// Whatever somebody changes while a file is made, all in it is the song at one moment.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mainParts } from '../tools/main_parts.mjs'

const PARTS = [
  'finishedPlan', 'exportPlan', 'planNow', 'songReady', 'songAudio', 'takeSong', 'exportAbleton', 'exportDawproject', 'saveReaperProject', 'saveAafSession',
  'saveCopy', 'copyOf', 'saveProjectFile', 'sendTracks', 'renderExport', 'finishFiles', 'settingsNow', 'startVersions', 'startExport',
  'saveMidi', 'saveSheet', 'songTitle', 'projectJson',
]
const encode = (value) => new TextEncoder().encode(JSON.stringify(value))
const nothing = () => {}

/** The page with a song that is another one after everything that the page waits for. What is read of it names its number. */
function page(settings = {}) {
  let rev = 1
  const files = []
  const problems = []
  const open = new Set()
  // The wait comes before and after the edit, so both what is read at once and what is read later could differ.
  const wait = async (value) => { rev++; await null; rev++; return value }
  const song = () => ({ rev, project: { name: `Song ${rev}`, tracks: [{ id: 1, name: 'One' }] } })
  const sound = (at) => ({ rate: 48000, channels: [Float32Array.of(at)] })
  const lent = (answer) => {
    const [at, mine] = [rev, {}]
    open.add(mine)
    return { sample: (id) => answer(id, at), done: () => open.delete(mine) }
  }
  const given = async (...from) => (await Promise.all(from)).map((sample) => ({ rev: sample.channels[0][0] }))
  const made = (parts) => new Blob([JSON.stringify(parts)])
  const activity = { reaper: 0, aaf: 0 }

  class Worker {
    constructor() { rev++ }
    terminate() {}
    async postMessage(data) {
      if (data.type === 'sample') return this.got(data.sample)
      if (data.type) return
      const { plan, saved, settings, picture, samples } = data
      await wait()
      const later = settings.stems && await new Promise((resolve) => { this.got = resolve; this.onmessage({ data: { type: 'need', id: 1 } }) })
      const heard = [...samples, ...(later ? [later] : [])].map((sample) => ({ rev: sample.channels[0][0] }))
      const blob = made([plan, saved && JSON.parse(new TextDecoder().decode(saved)), settings, picture, heard])
      this.onmessage({ data: settings.stems ? { type: 'stems', file: blob, name: 'stems' } : { type: 'done', files: [{ format: 'wav', blob, frames: 1, rate: 1 }], loudest: 1, longest: 1 } })
    }
  }
  const exports = {
    app_revision: () => rev,
    app_save: () => encode(song()),
    app_save_layers: () => encode(song()),
    app_tracks_json: () => encode(song()),
    app_dawproject_export: () => encode({ rev }),
    app_dawproject_export_plan: () => encode({ name: 'x', rev, audio: settings.plain ? [] : [{ stretched: true }], renders: [] }),
    app_export_settings: () => encode({ rev, name: 'x', range: 'song', start_s: rev, end_s: rev, parts: [], also: [], format: 'wav', ...settings }),
    app_reaper_save_plan: () => encode({ rev: (activity.reaper = rev) }),
    app_reaper_save_input: () => ({ rev }),
    app_reaper_save_text: () => encode({ rev: activity.reaper }),
    app_aaf_save_plan: () => encode({ rev: (activity.aaf = rev) }),
    app_aaf_save_input: () => ({ rev }),
    app_midi_file: () => encode({ rev }),
    app_sheet_file: () => encode({ rev }),
    app_credits_leave: () => false,
    app_import_cancel: () => 0,
    app_file_saved: nothing, app_versions_show: () => 1, app_versions_done: nothing, app_versions_job: () => encode('same'),
    app_reaper_save_state: (_, ...rest) => problems.push(rest), app_aaf_save_state: (_, ...rest) => problems.push(rest),
  }
  const modules = {
    './reaper-export.js': {
      savedNote: () => '',
      async saveReaper({ app, sample, load }) {
        const [plan, input] = [app.plan(), app.input(0)]
        await wait()
        return { file: made([plan, input, ...await given(sample(1), load(1)), JSON.parse(new TextDecoder().decode(app.text()))]), name: 'x', missing: [] }
      },
    },
    './aaf-export.js': {
      async saveAaf({ app, load }) {
        const [plan, input] = [app.plan(48000), app.input(0)]
        await wait()
        return { file: made([plan, input, ...await given(load(1))]), name: 'x', missing: [] }
      },
    },
    './dawproject.js': { parseProjectXml: (bytes) => ({ project: JSON.parse(new TextDecoder().decode(bytes)) }) },
    './dawproject-export.js': {
      async exportDawprojectArchive({ plan, exportPlan, project, sample }) {
        await wait()
        return { file: made([plan, exportPlan, project, ...await given(sample(1))]), leftOut: [] }
      },
    },
    './song-versions.js': {
      async exportVersions(host, settings) {
        const { files } = await host.render(await host.plan(), { ...settings, rev: undefined }, nothing)
        host.download(files[0].blob, 'x')
      },
    },
  }
  const scope = {
    ui: { exports, handle: 1, wake: nothing }, appFailed: false, activeExport: null, trialWorker: null, reaperSave: null, aafSave: null,
    get exportPicture() { return { rev } }, songPlaying: false, fewCores: false, STEMS_BYTES: 1, SAVE_COPY: 1, SHEET_NAMES: ['Sheet'], Worker,
    WebAssembly: { compile: () => wait({}) }, copyReminder: undefined,
    load: (name) => wait(modules[name]),
    arrive: (load) => load(),
    pull: (x, Type, read) => read(0, 0), lend: (x, slices, use) => use(...slices.map((bytes) => new TextDecoder().decode(bytes)), 0),
    status: nothing, show: nothing, takeBack: nothing, syncPlugins: nothing,
    sendExportState: (state, ...rest) => { if (state === 3 || state === 0) problems.push([state, ...rest]) },
    problems: { step: nothing, playing: nothing },
    stretches: { sync: nothing, busy: () => false, sample: nothing },
    pluginTracks: {
      settled: wait, flush: wait, unheard: () => [], sample: nothing, borrow: () => lent(nothing),
    },
    store: { sample: async () => { await wait(); return sound(rev) }, borrow: () => lent((id, at) => wait(sound(at))), song: () => 1 },
    audio: { sampleRate: () => 48000, load: async () => { await wait(); return sound(rev) } },
    convert: (sample) => wait(sample),
    savedAudioIds: () => new Set([1]), savedSampleIds: () => new Set([1]),
    readPlan: () => ({ rev }), clicks: () => ({ rev }), secondOutput: { only: () => ({ rev }) },
    withoutClicks: (plan, clicks) => ({ ...plan, clicks }), withoutTracks: (plan, only) => ({ ...plan, only }), exportMix: (plan, only) => ({ ...plan, only }), readInPieces: () => new Set(), isLong: () => false,
    renderPart: nothing, mixPlan: (plan) => plan, planSamples: () => [1], loadEngine: () => wait({}), exportEngine: () => wait({}), workersFor: () => 1,
    readExportSettings: () => exports.app_export_settings(), tracksJson: () => exports.app_tracks_json(), uncovered: () => [], tempoOf: () => '', keepExport: (_, name) => assert.equal(typeof name, 'string'),
    withoutStrays: () => exports.app_save(), withHiddenApp: (use) => use(2), loadInto: () => true,
    exportFilename: (name) => `${name}.wav`, clicksNote: () => '', exportNote: () => '', stemsNote: () => '',
    fileTitle: (name) => name, fileName: () => 'x', files: (count) => count,
    portable: { choose: () => wait([]) }, enqueue: (job) => { scope.last = wait().then(job) },
    packProject: async (json, samples) => { await wait(); return made([JSON.parse(new TextDecoder().decode(json)), ...await given(...samples.values())]) },
    packTracks: async (json, read) => { await wait(); return { file: made([JSON.parse(new TextDecoder().decode(json)), ...await given(read(1))]), missing: [] } },
    abletonArchive: async ({ saved, sample, render }) => { await wait(); return { name: 'x', blob: made([saved, render, ...await given(sample(1))]) } },
    liveStems: ({ plan, saved }) => ({ plan, saved }),
    film: { file: () => ({ rev }), at: () => 0 }, readFilmOnce: () => wait({}), tagsOf: (settings, picture) => ({ settings, picture }),
    download: (blob) => files.push(blob),
  }
  modules['./film-export.js'] = {
    filmFile: async ({ file, sound, tags }) => { await wait(); return made([file, tags.settings, JSON.parse(await sound.text())]) },
  }
  return { page: mainParts(PARTS, scope), scope, files, problems, open }
}

/** The numbers of the songs that a file was made of. */
const songsIn = async (file) => [...new Set([...(await file.text()).matchAll(/"rev":(\d+)/g)].map(([, n]) => Number(n)))]

const WAYS = {
  'the mix': (page) => page.startExport({ range: 'song', also: [], parts: [] }),
  'the mix under a video': (page) => page.startExport({ range: 'song', also: [], parts: [], film: 'wav' }),
  'the tracks': (page) => page.startExport({ range: 'song', stems: true, also: [], parts: [] }),
  'the versions': (page) => page.startVersions({ format: 'wav' }),
  'Ableton with sound': (page) => page.exportAbleton(true),
  'Ableton without sound': (page) => page.exportAbleton(false),
  'DAWproject as notes': (page) => page.exportDawproject(0),
  'DAWproject with a stretched clip': (page) => page.exportDawproject(0),
  'DAWproject with sound': (page) => page.exportDawproject(1),
  'REAPER': (page) => page.saveReaperProject(),
  'AAF': (page) => page.saveAafSession(),
  'a copy of the song': async (page, scope) => { page.saveCopy(); await scope.last },
  'some tracks for a friend': async (page, scope) => { page.sendTracks(); await scope.last },
  'MIDI': (page) => page.saveMidi('x.mid'),
  'the sheet': (page) => page.saveSheet(0),
}

for (const [name, save] of Object.entries(WAYS)) {
  test(`an edit at every wait does not mix two songs in ${name}`, async () => {
    const settings = name === 'the tracks' ? { stems: true } : name.endsWith('video') ? { film: 'wav' } : { plain: name.endsWith('notes') }
    const { page: it, scope, files, problems, open } = page(settings)
    await save(it, scope)
    assert.deepEqual(problems.filter(([state]) => state === 3 || state === 0), [])
    assert.equal(files.length, 1)
    const songs = await songsIn(files[0])
    assert.equal(songs.length, 1, `it was made of the songs ${songs}`)
    assert.equal(open.size, 0, 'nothing stays borrowed')
  })
}

test('a selection stays the one that was chosen while the plugins finish', () => {
  const { page: it } = page({ range: 'song', bpm: 90 })
  const chosen = { range: 'selection', start_s: 4, end_s: 6, parts: [], bpm: 120, name: 'Old' }
  const now = it.settingsNow(chosen)
  assert.deepEqual([now.range, now.start_s, now.end_s, now.bpm, now.name], ['selection', 4, 6, 120, 'x'])
})
