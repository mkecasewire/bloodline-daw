// A made-up song in the form that Live 11 saves, for trying the import of a whole song: "Harbour", 16 bars with 21 tracks.
//
//   node tools/live_song.mjs folder     writes "folder/Harbour Project" with the set and its recordings
//
// Everything is written down from scratch. No part of anybody's set or recordings is in here.
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const RATE = 44100
const v = (tag, value) => `<${tag} Value="${value}" />`
const all = (list, make) => list.map(make).join('')
const range = (n) => Array.from({ length: n }, (_, i) => i)

// ---- Recordings

/** A mono recording from a function of seconds. */
function record(seconds, sound) {
  const frames = Math.round(seconds * RATE)
  const wav = Buffer.alloc(44 + 2 * frames)
  wav.write('RIFF', 0, 'latin1')
  wav.writeUInt32LE(36 + 2 * frames, 4)
  wav.write('WAVEfmt ', 8, 'latin1')
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(RATE, 24)
  wav.writeUInt32LE(2 * RATE, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36, 'latin1')
  wav.writeUInt32LE(2 * frames, 40)
  for (let i = 0; i < frames; i++) wav.writeInt16LE(Math.round(32000 * Math.max(-1, Math.min(1, sound(i / RATE, i)))), 44 + 2 * i)
  return wav
}

const tone = (hz, t) => Math.sin(2 * Math.PI * hz * t)
// Noise that is the same every time.
const hiss = (i) => (Math.imul(i ^ (i >>> 7), 1103515245) >> 8) / 2 ** 23
const fall = (t, seconds) => (t < 0 ? 0 : Math.exp(-t / seconds))
/** One hit after the other, at these beats of a tempo. */
const beats = (list, bpm, hit) => (t, i) => list.reduce((sum, beat) => sum + (t >= beat * 60 / bpm ? hit(t - beat * 60 / bpm, i) : 0), 0)

const FILES = {
  'kick.wav': () => record(0.4, (t) => 0.9 * tone(50 + 90 * fall(t, 0.03), t) * fall(t, 0.12)),
  'snare.wav': () => record(0.35, (t, i) => (0.5 * hiss(i) + 0.4 * tone(190, t)) * fall(t, 0.07)),
  'hat.wav': () => record(0.12, (t, i) => 0.4 * hiss(i) * fall(t, 0.02)),
  'open hat.wav': () => record(0.5, (t, i) => 0.35 * hiss(i) * fall(t, 0.15)),
  'rim.wav': () => record(0.1, (t) => 0.6 * tone(1700, t) * fall(t, 0.01)),
  'tom.wav': () => record(0.5, (t) => 0.8 * tone(110 + 40 * fall(t, 0.05), t) * fall(t, 0.15)),
  'clap.wav': () => record(0.3, (t, i) => 0.6 * hiss(i) * (fall(t, 0.01) + fall(t - 0.02, 0.06))),
  'top loop.wav': () => record(4 * 60 / 126, beats(range(16).map((k) => k / 4), 126, (t, i) => 0.3 * hiss(i) * fall(t, 0.02))),
  // Played by hand: the second beat comes late.
  'congas.wav': () => record(2.4, (t) => [0, 0.55, 1.2, 1.5, 1.8].reduce((sum, at, k) => sum + 0.5 * tone(220 + 60 * (k % 2), t) * fall(t - at, 0.08), 0)),
  'shaker.wav': () => record(2, beats([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], 120, (t, i) => 0.25 * hiss(i) * fall(t, 0.04))),
  'pluck C3.wav': () => record(1.2, (t) => 0.5 * (tone(261.63, t) + 0.4 * tone(523.25, t)) * fall(t, 0.25)),
  'strings C2.wav': () => record(3, (t) => 0.25 * (tone(130.81, t) + tone(131.3, t) + 0.5 * tone(261.63, t)) * Math.min(1, t / 0.3)),
  'strings C4.wav': () => record(3, (t) => 0.25 * (tone(523.25, t) + tone(524.6, t)) * Math.min(1, t / 0.2)),
  'verse.wav': () => record(9, (t) => 0.4 * tone(330 + 5 * tone(5, t), t) * (0.5 + 0.5 * tone(0.5, t))),
  'hook.wav': () => record(4 * 60 / 118, (t) => 0.4 * tone([440, 494, 523, 392][Math.min(3, Math.floor(t * 118 / 60))], t)),
  'chops.wav': () => record(2, (t) => 0.5 * tone([300, 400, 500, 600][Math.min(3, Math.floor(t * 2))], t) * fall(t % 0.5, 0.2)),
  'piano.wav': () => record(8, beats([0, 2, 4, 6, 8, 10, 12, 14], 120, (t) => 0.3 * (tone(196, t) + tone(247, t) + tone(294, t)) * fall(t, 0.6))),
  'riser.wav': () => record(4, (t, i) => 0.3 * (t / 4) * hiss(i)),
}

// ---- The set

let ids = 1000
let curves = ''
const id = () => ++ids
const BEFORE = -63072000

/** A setting, with `points` of automation that go to the track it is on. */
function setting(tag, value, { min, max, points, macro } = {}) {
  const target = id()
  if (points) {
    const events = all([[BEFORE, points[0][1]], ...points], ([time, x]) => `<FloatEvent Id="${id()}" Time="${time}" Value="${x}" />`)
    curves += `<AutomationEnvelope Id="${id()}"><EnvelopeTarget>${v('PointeeId', target)}</EnvelopeTarget><Automation><Events>${events}</Events></Automation></AutomationEnvelope>`
  }
  const key = macro === undefined ? '' : `<KeyMidi>${v('PersistentKeyString', '')}${v('IsNote', false)}${v('Channel', 16)}${v('NoteOrController', macro)}</KeyMidi>`
  const reach = min === undefined ? '' : `<MidiControllerRange>${v('Min', min)}${v('Max', max)}</MidiControllerRange>`
  return `<${tag}>${v('LomId', 0)}${key}${v('Manual', value)}${reach}<AutomationTarget Id="${target}">${v('LockEnvelope', 0)}</AutomationTarget><ModulationTarget Id="${id()}">${v('LockEnvelope', 0)}</ModulationTarget></${tag}>`
}

const sizes = new Map(Object.entries(FILES).map(([name, make]) => [name, make().length]))

function file(name) {
  const frames = (sizes.get(name) - 44) / 2
  return `<SampleRef><FileRef>${v('RelativePathType', 3)}${v('RelativePath', `Samples/Imported/${name}`)}${v('Path', `D:/Music/Harbour Project/Samples/Imported/${name}`)}${v('Type', 1)}${v('OriginalFileSize', sizes.get(name))}${v('OriginalCrc', 0)}</FileRef>${v('LastModDate', 0)}${v('DefaultDuration', frames)}${v('DefaultSampleRate', RATE)}</SampleRef>`
}

function clip(tag, name, [start, end], [from, to, ahead = 0], more, { looped = true, color = 'as its track', envelopes = '' } = {}) {
  return `<${tag} Id="${id()}" Time="${start}">${v('LomId', 0)}${v('CurrentStart', start)}${v('CurrentEnd', end)}<Loop>${v('LoopStart', from)}${v('LoopEnd', to)}${v('StartRelative', ahead)}${v('LoopOn', looped)}${v('OutMarker', to)}${v('HiddenLoopStart', from)}${v('HiddenLoopEnd', to)}</Loop>${v('Name', name)}${v('Color', color)}<Envelopes><Envelopes>${envelopes}</Envelopes></Envelopes>${v('Disabled', false)}${more}</${tag}>`
}

/** `markers` are pairs of second and beat. Without them the clip is not warped, and its content is in seconds. */
function audio(name, source, place, content, { markers, mode = 4, pitch = 0, gain = 1, fades = [0, 0], ...rest } = {}) {
  const warp = all(markers ?? [[0, 0], [1, 2]], ([sec, beat], i) => `<WarpMarker Id="${i}" SecTime="${sec}" BeatTime="${beat}" />`)
  return clip('AudioClip', name, place, content, `${v('IsWarped', !!markers)}${file(source)}${v('WarpMode', mode)}<Fades>${v('FadeInLength', fades[0])}${v('FadeOutLength', fades[1])}</Fades>${v('PitchCoarse', pitch)}${v('PitchFine', 0)}${v('SampleVolume', gain)}<WarpMarkers>${warp}</WarpMarkers>`, rest)
}

/** `list` has key, beat, length and velocity. */
function notes(name, place, content, list, rest) {
  const keys = [...new Set(list.map(([key]) => key))]
  const tracks = all(keys, (key) => `<KeyTrack Id="${id()}"><Notes>${all(list.filter(([own]) => own === key), ([, beat, length, velocity = 100]) => `<MidiNoteEvent Time="${beat}" Duration="${length}" Velocity="${velocity}" OffVelocity="64" Probability="1" IsEnabled="true" />`)}</Notes>${v('MidiKey', key)}</KeyTrack>`)
  return clip('MidiClip', name, place, content, `<Notes><KeyTracks>${tracks}</KeyTracks></Notes>`, rest)
}

const slot = (held = '') => `<ClipSlot Id="${id()}"><ClipSlot><Value>${held}</Value></ClipSlot>${v('HasStop', true)}</ClipSlot>`

function strip(tag, name, { number = id(), group = -1, color = 14, clips = '', slots = [], devices = '', volume = 0.8, volumePoints, pan = 0, panPoints, sends = [0, 0], sendPoints, mute = false, more = '', out = group < 0 ? 'Main' : 'GroupTrack', targets = '' } = {}) {
  const silent = 0.0003162277571
  const mixer = `<Mixer>${setting('Volume', volume, { min: silent, max: 1.99526238, points: volumePoints })}${setting('Pan', pan, { min: -1, max: 1, points: panPoints })}${setting('Speaker', !mute)}${v('SoloSink', false)}<Sends>${tag.startsWith('Ma') || tag === 'ReturnTrack' ? '' : all(sends, (level, i) => `<TrackSendHolder Id="${i}">${setting('Send', level || silent, { min: silent, max: 1, points: i ? undefined : sendPoints })}${v('Active', true)}</TrackSendHolder>`)}</Sends>${more}</Mixer>`
  const events = `<ArrangerAutomation><Events>${clips}</Events></ArrangerAutomation>`
  const list = tag === 'AudioTrack' || tag === 'MidiTrack' ? `<ClipSlotList>${all(range(SCENES.length), (i) => slot(slots[i]))}</ClipSlotList>` : ''
  const sequencer = tag === 'AudioTrack' ? `<Sample>${events}</Sample>` : tag === 'MidiTrack' ? `<ClipTimeable>${events}</ClipTimeable>` : ''
  const envelopes = curves
  curves = ''
  return `<${tag} Id="${number}">${v('LomId', 0)}<Name>${v('EffectiveName', name)}${v('UserName', name)}</Name>${v('Color', color)}<AutomationEnvelopes><Envelopes>${envelopes}</Envelopes></AutomationEnvelopes>${v('TrackGroupId', group)}<DeviceChain><AudioOutputRouting>${v('Target', `AudioOut/${out}`)}</AudioOutputRouting>${mixer}<MainSequencer>${targets}${list}${sequencer}</MainSequencer><DeviceChain><Devices>${devices}</Devices></DeviceChain></DeviceChain></${tag}>`.replaceAll('"as its track"', `"${color}"`)
}

/** A device whose settings are values, or a value with what `setting` takes. */
function device(tag, settings = {}, more = '', name = '') {
  return `<${tag} Id="${id()}">${setting('On', true)}${v('UserName', name)}${all(Object.entries(settings), ([key, x]) => (Array.isArray(x) ? setting(key, ...x) : setting(key, x)))}${more}</${tag}>`
}

const part = (name, low, high, root, more = '') => `<MultiSamplePart Id="${id()}">${v('Name', name)}${v('IsActive', true)}<KeyRange>${v('Min', low)}${v('Max', high)}</KeyRange><VelocityRange>${v('Min', 1)}${v('Max', 127)}</VelocityRange>${file(name)}${v('RootKey', root)}${v('SampleStart', 0)}${v('SampleEnd', (sizes.get(name) - 44) / 2)}${v('Volume', 1)}${more}</MultiSamplePart>`

function sampler(tag, parts, { mode = 0, volume = -6, attack = 0.1, release = 50 } = {}) {
  const envelope = `<Envelope>${setting('AttackTime', attack)}${setting('DecayTime', 600)}${setting('SustainLevel', 1)}${setting('ReleaseTime', release)}</Envelope>`
  return device(tag, {}, `<Player><MultiSampleMap><SampleParts>${parts}</SampleParts></MultiSampleMap></Player><Pitch>${setting('TransposeKey', 0)}${setting('TransposeFine', 0)}</Pitch><VolumeAndPan>${setting('Volume', volume)}${setting('VolumeVelScale', 0.35)}${envelope}</VolumeAndPan><Globals>${v('PlaybackMode', mode)}${v('NumVoices', 5)}</Globals>`)
}

function chain(tag, name, devices, { volume = 1, more = '' } = {}) {
  const inside = tag === 'AudioEffectBranch' ? 'AudioToAudioDeviceChain' : 'MidiToAudioDeviceChain'
  return `<${tag} Id="${id()}"><Name>${v('EffectiveName', name)}${v('UserName', name)}</Name><DeviceChain><${inside}><Devices>${devices}</Devices></${inside}></DeviceChain><MixerDevice>${setting('Speaker', true)}${setting('Volume', volume)}${setting('Panorama', 0)}</MixerDevice>${more}</${tag}>`
}

/** `macros` are what `setting` takes, for the first of its knobs. */
const rack = (tag, name, chains, macros = []) => device(tag, Object.fromEntries(macros.map((x, i) => [`MacroControls.${i}`, x])), `<Branches>${chains}</Branches>`, name)

const zone = (low, high) => `<ZoneSettings><KeyRange>${v('Min', low)}${v('Max', high)}</KeyRange><VelocityRange>${v('Min', 1)}${v('Max', 127)}</VelocityRange></ZoneSettings>`

const pad = (name, key, choke = 0, effects = '') => chain('DrumBranch', name, sampler('OriginalSimpler', part(`${name}.wav`, 0, 127, 60), { mode: 1 }) + effects,
  { more: `<BranchInfo>${v('ReceivingNote', 128 - key)}${v('SendingNote', 60)}${v('ChokeGroup', choke)}</BranchInfo>` })

const plugin = (name, parameters = []) => `<PluginDevice Id="${id()}">${setting('On', true)}<ParameterList>${all(parameters, ([title, value], i) => `<PluginFloatParameter Id="${i}">${v('ParameterName', title)}${v('ParameterId', i + 1)}<ParameterValue>${v('Manual', value)}<AutomationTarget Id="${id()}" /></ParameterValue></PluginFloatParameter>`)}</ParameterList><PluginDesc><Vst3PluginInfo Id="0">${v('Name', name)}<Uid>${range(4).map((i) => v(`Fields.${i}`, 7001 + i + name.length)).join('')}</Uid>${v('DeviceType', name.endsWith('Synth') ? 1 : 2)}</Vst3PluginInfo></PluginDesc></PluginDevice>`

const curve = (target, points) => `<ClipEnvelope Id="${id()}"><EnvelopeTarget>${v('PointeeId', target)}</EnvelopeTarget><Automation><Events>${all([[BEFORE, points[0][1]], ...points], ([time, value], i) => `<FloatEvent Id="${i}" Time="${time}" Value="${value}" />`)}</Events></Automation><LoopSlot><Value /></LoopSlot></ClipEnvelope>`

const SCENES = ['Intro', 'Verse', 'Hook', '']
// At the tempo of the recording: seconds and beats of two markers.
const at = (bpm) => [[0, 0], [240 / bpm, 4]]
const [KICK, SNARE, HAT, OPEN, RIM, TOM] = [36, 38, 42, 46, 37, 45]
const BEAT = [...range(4).map((b) => [KICK, b, 0.25, 110]), [SNARE, 1, 0.25, 100], [SNARE, 3, 0.25, 104], ...range(7).map((k) => [HAT, k / 2, 0.2, 60 + 10 * (k % 2)]), [OPEN, 3.5, 0.4, 80]]
const FILL = [...BEAT, [TOM, 3.25, 0.25, 90], [TOM, 3.75, 0.25, 100], [RIM, 2.75, 0.2, 70]]
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 55, 64], [55, 59, 62]]
const chords = (length) => CHORDS.flatMap((keys, bar) => keys.map((key) => [key, 4 * bar, length, 84]))
const ROOTS = [33, 29, 36, 31]
const bass = ROOTS.flatMap((key, bar) => [0, 1.5, 2.5, 3].map((b) => [key, 4 * bar + b, 0.5, 96]))

/** The XML of the set. `steady` leaves out the changes of tempo, which the Session View cannot follow. */
export function liveSong({ steady = false } = {}) {
  ids = 1000
  curves = ''
  const [DRUMS, LOW, SYNTHS, VOCALS, SUB] = [1, 2, 3, 4, 20]
  const kit = rack('DrumGroupDevice', 'Harbour Kit', pad('kick', KICK) + pad('snare', SNARE, 0, device('Reverb', { DecayTime: 900, DryWet: 0.2 })) + pad('hat', HAT, 1) + pad('open hat', OPEN, 1) + pad('rim', RIM) + pad('tom', TOM) + pad('clap', 39))
  const wide = rack('InstrumentGroupDevice', 'Two Basses',
    chain('InstrumentBranch', 'Low', device('Operator'), { more: zone(0, 59) }) + chain('InstrumentBranch', 'Bright', device('UltraAnalog') + device('AutoFilter', { Cutoff: [80, { min: 40, max: 120, macro: 0 }], FilterType: 0 }), { volume: 0.7, more: zone(0, 127) }),
    [[63.5, { points: [[0, 20], [32, 110], [64, 60]] }]])
  const parallel = rack('AudioEffectGroupDevice', 'Crush', chain('AudioEffectBranch', 'Dry', '') + chain('AudioEffectBranch', 'Dirt', device('Saturator', { PreDrive: 18 }), { volume: 0.4 }))
  const ducked = device('Compressor2', { Threshold: 0.1, Ratio: 4, Attack: 1, Release: 80 }, `<SideChain>${setting('OnOff', true)}<RoutedInput><Routable>${v('Target', 'AudioIn/Track.10/PostFxOut')}</Routable></RoutedInput></SideChain>`)
  const tracks = [
    strip('GroupTrack', 'Drums', { number: DRUMS, color: 2, devices: device('GlueCompressor', { Threshold: -12, Ratio: 1, Makeup: 2 }) }),
    strip('MidiTrack', 'Kit', { number: 10, group: DRUMS, color: 2, devices: kit, sends: [0.05, 0], clips: notes('Beat', [8, 36], [0, 4], BEAT) + notes('Fill', [36, 40], [0, 4], FILL, { looped: false }) + notes('Beat', [40, 64], [0, 4], BEAT),
      slots: ['', notes('Beat', [0, 4], [0, 4], BEAT), notes('Fill', [0, 4], [0, 4], FILL)] }),
    strip('AudioTrack', 'Top Loop', { group: DRUMS, color: 3, volume: 0.6, clips: audio('Top', 'top loop.wav', [8, 64], [0, 4], { markers: at(126), mode: 0 }), slots: ['', audio('Top', 'top loop.wav', [0, 4], [0, 4], { markers: at(126), mode: 0 }), audio('Top', 'top loop.wav', [0, 4], [0, 4], { markers: at(126), mode: 0 })] }),
    strip('AudioTrack', 'Congas', { group: DRUMS, color: 4, pan: -0.4, volume: 0.7, clips: audio('Congas', 'congas.wav', [24, 56], [0, 4], { markers: [[0, 0], [0.55, 1], [1.2, 2], [1.8, 3], [2.4, 4]], mode: 0 }) }),
    strip('MidiTrack', 'Claps', { group: DRUMS, color: 5, devices: sampler('OriginalSimpler', part('clap.wav', 0, 127, 60), { mode: 1 }), sends: [0.2, 0.1], clips: notes('Claps', [40, 64], [0, 4], [[60, 1, 0.5], [60, 3, 0.5]]) }),
    strip('AudioTrack', 'Shaker', { group: DRUMS, color: 6, pan: 0.5, mute: true, clips: audio('Shaker', 'shaker.wav', [24, 64], [0, 4], { markers: at(120), mode: 0 }) }),
    strip('GroupTrack', 'Low', { number: LOW, color: 20 }),
    strip('MidiTrack', 'Sub', { number: SUB, group: LOW, color: 20, devices: device('Operator') + ducked, clips: notes('Sub', [8, 64], [0, 16], bass), slots: [notes('Sub', [0, 16], [0, 16], bass), notes('Sub', [0, 16], [0, 16], bass)] }),
    strip('MidiTrack', 'Mid Bass', { group: LOW, color: 21, devices: wide, clips: notes('Mid', [24, 64], [0, 16], bass.map(([key, ...rest]) => [key + 24, ...rest])) }),
    strip('GroupTrack', 'Synths', { number: SYNTHS, color: 30, devices: device('Eq8') }),
    strip('MidiTrack', 'Chords', { group: SYNTHS, color: 30, devices: device('InstrumentVector') + device('Chorus2', { DryWet: 0.4 }), sends: [0.25, 0], targets: `<MidiControllers><ControllerTargets.0 Id="901" /><ControllerTargets.1 Id="902" /><ControllerTargets.3 Id="903" /><ControllerTargets.66 Id="904" /></MidiControllers>`,
      clips: notes('Chords', [0, 64], [0, 16], chords(3.5), { envelopes: curve(903, [[0, 0], [14, 0], [16, 90]]) }), slots: [notes('Chords', [0, 16], [0, 16], chords(3.5)), notes('Stabs', [0, 16], [0, 16], chords(0.5)), notes('Chords', [0, 16], [0, 16], chords(3.5))] }),
    strip('MidiTrack', 'Pluck', { group: SYNTHS, color: 31, pan: 0.2, devices: sampler('OriginalSimpler', part('pluck C3.wav', 0, 127, 60)) + device('PingPongDelay', { DryWet: 0.3 }), sends: [0.1, 0.3],
      volumePoints: [[24, 0.1], [40, 0.9], [64, 0.9]], clips: notes('Pluck', [24, 64], [0, 4], [[69, 0, 0.25], [72, 0.75, 0.25], [76, 1.5, 0.25], [72, 2.25, 0.25], [81, 3, 0.25]]) }),
    strip('MidiTrack', 'Arp', { group: SYNTHS, color: 32, devices: device('MidiArpeggiator', { Mode: 0, SyncedRate: 7, TimeLength: 60 }) + device('UltraAnalog') + device('AutoPan'), clips: notes('Arp', [40, 64], [0, 16], chords(4)) }),
    strip('MidiTrack', 'Lead', { group: SYNTHS, color: 33, devices: plugin('Lantern Synth', [['Cutoff', 0.4], ['Glide', 0.1]]) + device('Delay'), sends: [0.2, 0.2], clips: notes('Lead', [40, 64], [0, 8], [[76, 0, 1], [79, 1.5, 0.5], [77, 2, 1.5], [72, 4, 3]]) }),
    strip('MidiTrack', 'Strings', { group: SYNTHS, color: 34, devices: sampler('MultiSampler', part('strings C2.wav', 0, 59, 48) + part('strings C4.wav', 60, 127, 72), { attack: 200, release: 800 }), sends: [0.4, 0], panPoints: [[0, -0.5], [64, 0.5]], clips: notes('Strings', [0, 64], [0, 16], chords(4)) }),
    strip('GroupTrack', 'Vocals', { number: VOCALS, color: 40, sends: [0.15, 0], devices: parallel }),
    strip('AudioTrack', 'Verse', { group: VOCALS, color: 40, sends: [0.3, 0.1], sendPoints: [[8, 0.1], [22, 0.1], [24, 0.8]], clips: audio('Verse 1', 'verse.wav', [8, 24], [0.25, 8.25], { looped: false, fades: [0.05, 0.3], gain: 0.8 }), devices: device('Eq8') + device('Compressor2', { Threshold: 0.2, Ratio: 3 }), slots: ['', audio('Verse', 'verse.wav', [0, 16], [0, 8], { looped: false })] }),
    strip('AudioTrack', 'Hook', { group: VOCALS, color: 41, clips: audio('Hook', 'hook.wav', [40, 56], [0, 4], { markers: at(118) }) + audio('Hook high', 'hook.wav', [56, 64], [0, 4], { markers: at(118), pitch: 5 }), slots: ['', '', audio('Hook', 'hook.wav', [0, 4], [0, 4], { markers: at(118) })] }),
    strip('MidiTrack', 'Chops', { group: VOCALS, color: 42, devices: sampler('OriginalSimpler', part('chops.wav', 0, 127, 60, `${v('SlicingStyle', 3)}<SlicePoints /><ManualSlicePoints>${all(range(4), (k) => `<SlicePoint TimeInSeconds="${k / 2}" Rank="0" />`)}</ManualSlicePoints>`), { mode: 2 }), clips: notes('Chops', [56, 64], [0, 4], [[36, 0, 0.5], [38, 1, 0.5], [37, 2, 0.5], [39, 3, 0.5]]) }),
    strip('AudioTrack', 'Piano', { color: 50, clips: audio('Piano', 'piano.wav', [0, 16], [0, 16], { markers: at(120), looped: false }) + audio('Piano', 'piano.wav', [24, 40], [0, 16], { markers: at(120), looped: false }), devices: device('AutoFilter', { Cutoff: [60, { min: 20, max: 135, points: [[0, 60], [16, 130]] }], FilterType: 0 }) + plugin('Tape Room', [['Mix', 0.3]]) }),
    strip('AudioTrack', 'Riser', { color: 51, clips: audio('Riser', 'riser.wav', [32, 40], [0, 4], { looped: false, fades: [0.5, 0.01] }) }),
    strip('MidiTrack', 'Bells', { color: 52, devices: device('LoungeLizard') + device('Reverb'), clips: notes('Bells', [48, 64], [0, 8], [[88, 0, 2], [84, 4, 2]]) }),
    strip('MidiTrack', 'Ideas', { color: 53, mute: true, devices: device('UltraAnalog'), clips: notes('Old idea', [0, 16], [0, 4], [[60, 0, 1], [63, 2, 1]]) }),
    strip('ReturnTrack', 'A-Hall', { color: 60, devices: device('Reverb', { DecayTime: 2800, DryWet: 1 }) }),
    strip('ReturnTrack', 'B-Echo', { color: 61, devices: device('Delay', { DryWet: 1, Feedback: 0.4 }) }),
  ].join('')
  const main = strip('MasterTrack', 'Main', { volumePoints: steady ? undefined : [[0, 0.85], [60, 0.85], [68, 0.0003162277571]], volume: 0.85, devices: device('Eq8') + device('Limiter'),
    more: setting('Tempo', 120, { min: 60, max: 200, points: steady ? undefined : [[0, 120], [40, 120], [40, 124], [56, 124], [64, 110]] }) + setting('TimeSignature', 201) })
  const scenes = all(SCENES, (name, i) => `<Scene Id="${i}">${v('Name', name)}${v('Tempo', 120)}${v('IsTempoEnabled', false)}</Scene>`)
  const locators = all([['Intro', 0], ['Verse', 8], ['Hook', 40]], ([name, time], i) => `<Locator Id="${i}">${v('Time', time)}${v('Name', name)}</Locator>`)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Ableton MajorVersion="5" MinorVersion="11.0_11300" Creator="Ableton Live 11.3.21"><LiveSet><Tracks>${tracks}</Tracks>${main}<Transport>${v('LoopOn', true)}${v('LoopStart', 40)}${v('LoopLength', 16)}</Transport><Scenes>${scenes}</Scenes><Locators><Locators>${locators}</Locators></Locators></LiveSet></Ableton>`
}

/** Writes the project of Live in `folder` and returns the path of its own folder. */
export async function writeLiveSong(folder, options) {
  const project = join(folder, 'Harbour Project')
  await mkdir(join(project, 'Samples/Imported'), { recursive: true })
  await writeFile(join(project, 'Harbour.als'), gzipSync(liveSong(options)))
  for (const [name, make] of Object.entries(FILES)) await writeFile(join(project, 'Samples/Imported', name), make())
  return project
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(await writeLiveSong(process.argv[2] ?? '.'))
