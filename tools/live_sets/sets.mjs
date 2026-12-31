// Made-up Live sets for tools/live_sets.mjs, in the forms that Live 9, 10, 11 and 12 save. They hold what sets of people
// hold, written down from scratch: no part of anybody's set is in here. Everything a person would name is called `SECRET`,
// so that a test can look for it in the report.

export const SECRET = 'Zanzibar'

const v = (tag, value) => `<${tag} Value="${value}" />`
const all = (list, make) => list.map(make).join('')
const range = (n) => Array.from({ length: n }, (_, i) => i)
const hex = (text) => Buffer.from(`${text}\0`, 'utf16le').toString('hex').toUpperCase()

/** Writes sets in the form of one version. */
class Live {
  #ids = 100

  constructor(version) {
    this.version = version
    this.old = version < 11
  }

  id() {
    return ++this.#ids
  }

  /** A setting with a value, and with `points` of automation: inside it in Live 9, and otherwise in `this.curves`. */
  setting(tag, value, { min, max, points } = {}) {
    const id = this.id()
    const events = points && `<Events>${all([[-63072000, points[0][1]], ...points], ([time, x, bend = '']) => `<FloatEvent${this.version > 9 ? ` Id="${this.id()}"` : ''} Time="${time}" Value="${x}"${bend} />`)}</Events>`
    if (events && this.version > 9) this.curves += `<AutomationEnvelope Id="${this.id()}"><EnvelopeTarget>${v('PointeeId', id)}</EnvelopeTarget><Automation>${events}</Automation></AutomationEnvelope>`
    const inside = events && this.version === 9 ? `<ArrangerAutomation>${events}</ArrangerAutomation>` : ''
    const reach = min === undefined ? '' : `<MidiControllerRange>${v('Min', min)}${v('Max', max)}</MidiControllerRange>`
    return `<${tag}>${v('LomId', 0)}${inside}${v('Manual', value)}${reach}<AutomationTarget Id="${id}">${v('LockEnvelope', 0)}</AutomationTarget><ModulationTarget Id="${this.id()}">${v('LockEnvelope', 0)}</ModulationTarget></${tag}>`
  }

  file(name, seconds, rate = 44100) {
    const path = `D:/${SECRET}/Samples/${name}`
    const where = this.old
      ? `<FileRef>${v('HasRelativePath', true)}${v('RelativePathType', 3)}<RelativePath><RelativePathElement Id="1" Dir="${SECRET}" /><RelativePathElement Id="2" Dir="Samples" /></RelativePath>${v('Name', name)}${v('Type', 2)}<Data>\r\n\t${hex(path.replaceAll('/', '\\')).replace(/.{80}/g, '$&\r\n\t')}\r\n</Data><SearchHint>${v('FileSize', 4711)}${v('Crc', 0)}</SearchHint></FileRef>`
      : `<FileRef>${v('RelativePathType', 3)}${v('RelativePath', `Samples/${name}`)}${v('Path', path)}${v('Type', 1)}${v('OriginalFileSize', 4711)}${v('OriginalCrc', 0)}</FileRef>`
    return `<SampleRef>${where}${v('LastModDate', 0)}${v('DefaultDuration', Math.round(seconds * rate))}${v('DefaultSampleRate', rate)}</SampleRef>`
  }

  /** What clips of both kinds have. A `[start, end]` in beats, and the `loop` `[from, to, ahead]` or the content without one. */
  clip(tag, [start, end], [from, to, ahead = 0], more, { looped = true, off = false, envelopes = '' } = {}) {
    return `<${tag} Id="${this.id()}" Time="${start}">${v('LomId', 0)}${v('CurrentStart', start)}${v('CurrentEnd', end)}<Loop>${v('LoopStart', from)}${v('LoopEnd', to)}${v('StartRelative', ahead)}${v('LoopOn', looped)}${v('OutMarker', to)}${v('HiddenLoopStart', from)}${v('HiddenLoopEnd', to)}</Loop>${v('Name', `${SECRET} &amp; clip`)}${v('Annotation', SECRET)}${v(this.old ? 'ColorIndex' : 'Color', 12)}${v('LaunchMode', 0)}${v('LaunchQuantisation', 0)}<Envelopes><Envelopes>${envelopes}</Envelopes></Envelopes>${v('Legato', false)}${v('Disabled', off)}<FollowAction>${v('FollowActionEnabled', false)}</FollowAction>${more}</${tag}>`
  }

  /** `markers` are pairs of second and beat; without them the clip is not warped. */
  audio(place, content, { name = 'loop.wav', seconds = 8, rate, markers, mode = 4, pitch = 0, cents = 0, gain = 1, fades = [0, 0], ...rest } = {}) {
    const warp = `<WarpMarkers>${all(markers ?? [[0, 0], [seconds, seconds * 2]], ([sec, beat]) => `<WarpMarker${this.version > 9 ? ` Id="${this.id()}"` : ''} SecTime="${sec}" BeatTime="${beat}" />`)}</WarpMarkers>`
    return this.clip('AudioClip', place, content, `${v('IsWarped', !!markers)}${v('TakeId', 0)}${this.file(name, seconds, rate)}${v('WarpMode', mode)}<Fades>${v('FadeInLength', fades[0])}${v('FadeOutLength', fades[1])}</Fades>${v('PitchCoarse', pitch)}${v('PitchFine', cents)}${v('SampleVolume', gain)}${warp}`, rest)
  }

  /** `notes` are lists of key, beat, length and velocity. */
  notes(place, content, notes, rest) {
    const keys = [...new Set(notes.map(([key]) => key))]
    const chance = this.version > 10 ? ' Probability="1"' : ''
    return this.clip('MidiClip', place, content, `<Notes><KeyTracks>${all(keys, (key) => `<KeyTrack Id="${this.id()}"><Notes>${all(notes.filter(([own]) => own === key), ([, beat, length, velocity = 100, more = '']) => `<MidiNoteEvent Time="${beat}" Duration="${length}" Velocity="${velocity}" OffVelocity="64"${chance} IsEnabled="true"${more} />`)}</Notes>${v('MidiKey', key)}</KeyTrack>`)}</KeyTracks></Notes>`, rest)
  }

  slot(clip = '', stops = true) {
    return `<ClipSlot Id="${this.id()}"><ClipSlot><Value>${clip}</Value></ClipSlot>${v('HasStop', stops)}</ClipSlot>`
  }

  /** `make` gets the strip's own settings to call before the envelopes are written. */
  strip(tag, { id = this.id(), group = -1, clips = '', slots = '', devices = '', volume = 0.8, volumePoints, pan = 0, panPoints, sends = [], sendPoints, on = true, more = '', out = 'Main', targets = '' } = {}) {
    this.curves ??= ''
    const mixer = `<Mixer>${this.setting('Volume', volume, { min: 0.0003162277571, max: 1.99526238, points: volumePoints })}${this.setting('Pan', pan, { min: -1, max: 1, points: panPoints })}${this.setting('Speaker', on)}${v('SoloSink', false)}<Sends>${all(sends, (level, i) => `<TrackSendHolder Id="${i}">${this.setting('Send', level, { min: 0.0003162277571, max: 1, points: i ? undefined : sendPoints })}</TrackSendHolder>`)}</Sends>${more}</Mixer>`
    const events = `<ArrangerAutomation><Events>${clips}</Events></ArrangerAutomation>`
    const sequencer = tag === 'AudioTrack' ? `<Sample>${events}</Sample>` : tag === 'MidiTrack' ? `<ClipTimeable>${events}</ClipTimeable>` : ''
    const curves = this.curves
    this.curves = ''
    const main = this.version < 12 && out === 'Main' ? 'Master' : out
    return `<${tag} Id="${id}">${v('LomId', 0)}<Name>${v('EffectiveName', `3-${SECRET}`)}${v('UserName', SECRET)}${v('Annotation', SECRET)}${v('MemorizedFirstClipName', SECRET)}</Name>${this.old ? v('ColorIndex', 154) : v('Color', 14)}${v('TrackGroupId', group)}<AutomationEnvelopes><Envelopes>${curves}</Envelopes></AutomationEnvelopes><DeviceChain><AudioOutputRouting>${v('Target', `AudioOut/${main}`)}</AudioOutputRouting>${mixer}<MainSequencer><ClipSlotList>${slots}</ClipSlotList>${targets}${sequencer}</MainSequencer><DeviceChain><Devices>${devices}</Devices></DeviceChain></DeviceChain></${tag}>`
  }

  set(tracks, { tempo = 124, tempoPoints, signature = 201, signatures = '', scenes = 0, more = '', main = {}, loop = [0, 16] } = {}) {
    const strip = this.strip(this.version < 12 ? 'MasterTrack' : 'MainTrack', { ...main, more: this.setting('Tempo', tempo, { min: 60, max: 200, points: tempoPoints }) + this.setting('TimeSignature', signature) })
      .replace('<AutomationEnvelopes><Envelopes>', `$&${signatures}`)
    const list = this.old
      ? `<SceneNames>${all(range(scenes), (i) => `<Scene Id="${i}" Value="${i === 1 ? 2 : SECRET}" />`)}</SceneNames>`
      : `<Scenes>${all(range(scenes), (i) => `<Scene Id="${i}">${v('Name', i % 2 ? '' : SECRET)}${v('Tempo', 120)}${v('IsTempoEnabled', false)}</Scene>`)}</Scenes>`
    const [major, minor] = { 9: ['4', '9.5_327'], 10: ['5', '10.0_377'], 11: ['5', '11.0_433'], 12: ['5', '12.0_12049'] }[this.version]
    return `<?xml version="1.0" encoding="UTF-8"?>\r\n<Ableton MajorVersion="${major}" MinorVersion="${minor}" Creator="Ableton Live ${this.version}"><LiveSet>${v('OverwriteProtectionNumber', 2816)}<Tracks>${tracks}</Tracks>${strip}<Transport>${v('LoopOn', true)}${v('LoopStart', loop[0])}${v('LoopLength', loop[1])}</Transport>${list}${more}</LiveSet></Ableton>`
  }

  device(tag, settings = {}, more = '') {
    return `<${tag} Id="${this.id()}">${this.setting('On', true)}${v('UserName', '')}${v('Annotation', SECRET)}${all(Object.entries(settings), ([name, value]) => (Array.isArray(value) ? this.setting(name, value[0], { min: value[1], max: value[2], points: value[3] }) : this.setting(name, value)))}${more}</${tag}>`
  }

  part(name, low, high, more = '') {
    return `<MultiSamplePart Id="${this.id()}">${v('Name', SECRET)}${v('IsActive', true)}<KeyRange>${v('Min', low)}${v('Max', high)}</KeyRange><VelocityRange>${v('Min', 1)}${v('Max', 127)}</VelocityRange>${this.file(name, 0.4)}${v('RootKey', 60)}${v('SampleStart', 0)}${v('SampleEnd', 17640)}${v('Volume', 1)}${more}</MultiSamplePart>`
  }

  simpler(tag, parts, mode = 0) {
    return this.device(tag, {}, `<Player><MultiSampleMap><SampleParts>${parts}</SampleParts></MultiSampleMap></Player><Pitch>${this.setting('TransposeKey', 0)}${this.setting('TransposeFine', 0)}</Pitch><VolumeAndPan>${this.setting('Volume', -12)}${this.setting('VolumeVelScale', 0.35)}</VolumeAndPan><Globals>${v('PlaybackMode', mode)}</Globals>`)
  }

  chain(tag, devices, more = '') {
    const kind = { DrumBranch: 'MidiToAudioDeviceChain', InstrumentBranch: 'MidiToAudioDeviceChain', AudioEffectBranch: 'AudioToAudioDeviceChain', MidiEffectBranch: 'MidiToMidiDeviceChain' }[tag]
    return `<${tag} Id="${this.id()}"><Name>${v('EffectiveName', SECRET)}${v('UserName', SECRET)}</Name><DeviceChain><${kind}><Devices>${devices}</Devices></${kind}></DeviceChain><MixerDevice>${this.setting('Speaker', true)}${this.setting('Volume', 0.9)}${this.setting('Panorama', 0)}</MixerDevice>${more}</${tag}>`
  }

  rack(tag, chains) {
    return this.device(tag, {}, `<Branches>${chains}</Branches>`).replace('<UserName Value="" />', v('UserName', `${SECRET} rack`))
  }
}

const four = [[0, 0], [0.5, 1]]
const steady = [[0.1, 0], [0.1 + 60 / 95, 1]]
const uneven = [[0.05, 0], [0.55, 1], [1.2, 2], [1.7, 3], [2.4, 4], [4.6, 8]]
// A 32nd of a note apart, but at one moment of the recording, so that the clip plays nothing.
const stuck = [[4, 8], [4.00000005, 8.03125]]
const beat = [[36, 0, 0.25, 110], [38, 1, 0.25, 90], [42, 0.5, 0.25, 60], [42, 1.5, 0.25, 70], [36, 2.5, 0.25, 100], [38, 3, 0.25, 95]]
const bend = ' CurveControl1X="0.5" CurveControl1Y="0" CurveControl2X="0.5" CurveControl2Y="1"'
const ramp = (low, high) => [[0, low], [8, high, bend], [16, low], [16, high], [24, low]]

const strengths = (soft, fullLow, fullHigh, loud) => `<VelocityRange>${v('Min', soft)}${v('Max', loud)}${v('CrossfadeMin', fullLow)}${v('CrossfadeMax', fullHigh)}</VelocityRange>`

/** Each kind of set by its name. `x` writes it in the form of a version. */
const KINDS = {
  'warped loops': (x) => x.set(x.strip('AudioTrack', { clips: x.audio([0, 16], [0, 4], { markers: steady, mode: 0 }) + x.audio([16, 21.5], [0, 4, 3], { markers: steady, pitch: -5, cents: 30, mode: 6, fades: [0.1, 0.2] }) + x.audio([32, 40], [-2, 6], { markers: steady, looped: false, gain: 0.4 }) })
    + x.strip('AudioTrack', { clips: x.audio([1.5, 65.5], [2, 10], { markers: four, seconds: 60, name: 'long.wav' }) })),
  'recordings without warping': (x) => x.set(x.strip('AudioTrack', { clips: x.audio([0, 8], [0.5, 4], { looped: false, rate: 96000 }) + x.audio([8, 9], [0, 0.48], { looped: false, pitch: 7, name: 'hit.wav', seconds: 0.5 }) + x.audio([12, 13], [0, 0.6], { looped: false, pitch: -14, cents: -20, name: 'hit.wav', seconds: 0.5 }) + x.audio([20, 24], [-0.5, 1.5], { looped: false }) })),
  'uneven warping': (x) => x.set(all([0, 1, 2, 3, 4, 6], (mode) => x.strip('AudioTrack', { clips: x.audio([mode, mode + 12], [0, 8], { markers: uneven, mode, pitch: mode, seconds: 6 }) + x.audio([64, 72], [1, 9], { markers: uneven, mode, seconds: 6, name: 'other.wav', looped: false }) })) + x.strip('AudioTrack', { clips: x.audio([0, 16], [0, 16], { markers: stuck, looped: false }) + x.audio([16, 16], [0, 4], { looped: false }) })),
  'note clips': (x) => x.set(x.strip('MidiTrack', { clips: x.notes([0, 32], [0, 4], beat) + x.notes([32, 37], [0, 4, 1.5], beat) + x.notes([40, 48], [2, 10], [[60, 2, 8, 80], [64, 2, 4, 1], [67, 1.5, 4, 127], [0, 6, 0.01], [127, 9.99, 3]], { looped: false }) + x.notes([48, 56], [-4, 4], [[60, -4, 1], [62, 0, 1], [64, 3, 9]], { looped: false }) + x.notes([64, 68], [0, 4], beat, { off: true }) + x.notes([72, 76], [0, 4], []) }), { loop: [8, 24] }),
  'groups, returns and routing': (x) => x.set(x.strip('GroupTrack', { id: 1, sends: [0.5, 0] }) + x.strip('GroupTrack', { id: 2, group: 1, sends: [0, 1], on: false, volume: 0.5 }) + x.strip('MidiTrack', { id: 3, group: 2, sends: [0.3, 0.2], clips: x.notes([0, 8], [0, 4], beat), out: 'GroupTrack' }) + x.strip('AudioTrack', { id: 4, group: 1, sends: [0, 0], clips: x.audio([4, 8], [0, 4], { markers: four }), out: 'GroupTrack' }) + x.strip('AudioTrack', { id: 5, sends: [1, 0.0003162277571], out: 'Track.4/TrackIn' }) + x.strip('ReturnTrack', { id: 6, sends: [0, 0.4], devices: x.device('Reverb') }) + x.strip('ReturnTrack', { id: 7, sends: [0, 0], devices: x.device('Delay') }),
    { more: `<SendsPre><SendPreBool Id="0" Value="true" /><SendPreBool Id="1" Value="false" /></SendsPre>` }),
  'automation': (x) => x.set(x.strip('AudioTrack', { volumePoints: ramp(0.2, 1), panPoints: ramp(-1, 0.5), sends: [0.5], sendPoints: ramp(0.0003162277571, 1), clips: x.audio([0, 24], [0, 4], { markers: four }), devices: x.device('AutoFilter', { Cutoff: [60, 20, 135, ramp(30, 120)] }) + x.device('StereoGain', { Gain: [1, 0.0003162277571, 56, ramp(0.5, 2)] }) }) + x.strip('ReturnTrack'),
    { tempo: 100, main: { volumePoints: [[0, 0.8], [32, 0]] } }),
  'tempo and time signatures': (x) => x.set(x.strip('AudioTrack', { clips: x.audio([0, 32], [0, 8], { markers: steady }) + x.audio([32, 48], [0, 8], { looped: false, seconds: 30, name: 'free.wav' }) + x.audio([48, 60], [0, 4], { markers: uneven, seconds: 6, name: 'uneven.wav' }) }) + x.strip('MidiTrack', { clips: x.notes([0, 64], [0, 4], beat) }),
    { tempo: 90, tempoPoints: [[0, 90], [16, 90], [32, 140], [32, 128], [64, 128]], signature: 200 }),
  'session view': (x) => x.set(x.strip('AudioTrack', { slots: x.slot(x.audio([0, 4], [0, 4], { markers: four })) + x.slot() + x.slot(x.audio([0, 4], [0, 8], { markers: uneven, seconds: 3, looped: false })) + x.slot('', false) }) + x.strip('MidiTrack', { slots: x.slot(x.notes([0, 4], [0, 4], beat)) + x.slot(x.notes([0, 4], [0, 0.25], [[60, 0, 0.25]])) + x.slot() + x.slot(x.notes([0, 4], [1, 3, 0.5], beat, { looped: false })), clips: x.notes([0, 8], [0, 4], beat) }), { scenes: 4 }),
  'drum rack and samplers': (x) => x.set(x.strip('MidiTrack', { clips: x.notes([0, 16], [0, 4], [...beat, [98, 2, 1]]), devices: x.rack('DrumGroupDevice', all(range(20), (i) => x.chain('DrumBranch', x.simpler('OriginalSimpler', x.part(`pad${i}.wav`, 0, 127), i % 3) + (i === 1 ? x.device('Saturator') : ''), `<BranchInfo>${v('ReceivingNote', 92 - i)}${v('SendingNote', 60)}${v('ChokeGroup', i % 2)}</BranchInfo>`))) + x.device('Compressor2') })
    + x.strip('MidiTrack', { clips: x.notes([0, 8], [0, 8], [[48, 0, 2], [72, 2, 2]]), devices: x.device('MidiArpeggiator') + x.simpler('OriginalSimpler', x.part('one.wav', 0, 127)) })
    + x.strip('MidiTrack', { clips: x.notes([0, 8], [0, 8], [[48, 0, 2], [72, 2, 2]]), devices: x.simpler('MultiSampler', x.part('low.wav', 0, 59) + x.part('high.wav', 60, 127)) })
    // A snare whose three chains play at different strengths, and a kick with ten recordings that fade into each other.
    + x.strip('MidiTrack', { clips: x.notes([0, 8], [0, 8], [[38, 0, 1, 20], [38, 1, 1, 60], [38, 2, 1, 120], [36, 3, 1, 90]]), devices: x.rack('DrumGroupDevice',
      x.chain('DrumBranch', x.rack('InstrumentGroupDevice', all([[1, 30], [31, 90], [91, 127]], ([soft, loud], i) => x.chain('InstrumentBranch', x.simpler('OriginalSimpler', x.part(`snare${i}.wav`, 0, 127)), `<ZoneSettings><KeyRange>${v('Min', 0)}${v('Max', 127)}${v('CrossfadeMin', 0)}${v('CrossfadeMax', 127)}</KeyRange>${strengths(soft, soft, loud, loud)}</ZoneSettings>`))), `<BranchInfo>${v('ReceivingNote', 90)}${v('SendingNote', 60)}${v('ChokeGroup', 0)}</BranchInfo>`)
      + x.chain('DrumBranch', x.simpler('MultiSampler', all(range(10), (i) => x.part(`kick${i}.wav`, 0, 127).replace(/<VelocityRange>.*?<\/VelocityRange>/, strengths(1 + 12 * i, (i ? 5 : 1) + 12 * i, i < 9 ? 12 + 12 * i : 127, i < 9 ? 16 + 12 * i : 127)))), `<BranchInfo>${v('ReceivingNote', 92)}${v('SendingNote', 60)}${v('ChokeGroup', 0)}</BranchInfo>`)) })
    // Eight ranges of keys with three strengths, which fade into each other.
    + x.strip('MidiTrack', { clips: x.notes([0, 8], [0, 8], [[30, 0, 2, 20], [60, 2, 2, 60], [84, 4, 2, 127]]), devices: x.simpler('MultiSampler', all(range(24), (i) => x.part(`piano${i}.wav`, 24 + 8 * (i % 8), 33 + 8 * (i % 8))
      .replace(/<VelocityRange>.*?<\/VelocityRange>/, `<VelocityRange>${v('Min', 1 + 40 * (i >> 3))}${v('Max', 47 + 40 * (i >> 3))}${v('CrossfadeMin', (i >> 3 ? 8 : 1) + 40 * (i >> 3))}${v('CrossfadeMax', 40 + 40 * (i >> 3))}</VelocityRange>`))) })),
  'effects, racks and plugins': (x) => x.set(x.strip('AudioTrack', { clips: x.audio([0, 16], [0, 4], { markers: four }), devices: all(['Eq8', 'Compressor2', 'GlueCompressor', 'Delay', 'PingPongDelay', 'MultibandDynamics', 'AutoPan', 'Reverb', 'Limiter', 'Saturator'], (tag) => x.device(tag)) })
    + x.strip('AudioTrack', { devices: all(['AutoFilter', 'Gate', 'Chorus', 'Phaser', 'StereoGain', 'Redux', 'Vocoder', 'Looper', 'Tuner', 'Echo', 'DrumBuss', 'Amp', 'Cabinet', 'Overdrive', 'Resonator', 'BeatRepeat', 'FilterEQ3'], (tag) => x.device(tag)) })
    + x.strip('MidiTrack', { clips: x.notes([0, 16], [0, 4], beat), devices: x.device('MidiScale', { Base: 2 }) + x.device('MidiChord') + x.rack('InstrumentGroupDevice', x.chain('InstrumentBranch', x.device('Operator')) + x.chain('InstrumentBranch', x.device('UltraAnalog') + x.device('Reverb'))) + x.rack('AudioEffectGroupDevice', x.chain('AudioEffectBranch', x.device('Eq8') + x.device('Reverb'))) })
    + x.strip('MidiTrack', { devices: `<PluginDevice Id="${x.id()}">${x.setting('On', true)}<PluginDesc><VstPluginInfo Id="0">${v('PlugName', 'Old Synth')}${v('UniqueId', 1397572658)}${v('Category', 2)}<Preset><VstPreset Id="0"><Buffer>00FF01</Buffer></VstPreset></Preset></VstPluginInfo></PluginDesc></PluginDevice><PluginDevice Id="${x.id()}">${x.setting('On', false)}<PluginDesc><Vst3PluginInfo Id="0">${v('Name', 'New Room')}<Uid>${all(range(4), (i) => v(`Fields.${i}`, i * 1000 - 1500))}</Uid>${v('DeviceType', 2)}</Vst3PluginInfo></PluginDesc></PluginDevice><MxDeviceAudioEffect Id="${x.id()}">${x.setting('On', true)}${v('UserName', '')}</MxDeviceAudioEffect>` })),
  'racks with chains side by side': (x) => {
    const chain = (...tags) => x.chain('AudioEffectBranch', all(tags, (tag) => x.device(tag)))
    const rack = (...chains) => x.rack('AudioEffectGroupDevice', chains.join(''))
    const off = (chains) => chains.replace(/(<Speaker>.*?<Manual Value=)"true"/, '$1"false"')
    const clips = () => x.audio([0, 16], [0, 4], { markers: four })
    return x.set(x.strip('AudioTrack', { clips: clips(), devices: x.device('Eq8') + rack(chain(), chain('Saturator', 'Limiter')) + x.device('Reverb') })
      + x.strip('AudioTrack', { clips: clips(), devices: rack(chain('AutoFilter'), chain('Saturator'), off(chain('Reverb')), chain('Delay').replace('<Name>', `${v('IsSoloed', true)}<Name>`)) })
      + x.strip('AudioTrack', { clips: clips(), devices: rack(...range(5).map(() => chain('Saturator'))) })
      + x.strip('AudioTrack', { clips: clips(), devices: rack(chain(), chain('Reverb').replace('<Devices>', `$&<PluginDevice Id="${x.id()}">${x.setting('On', true)}<PluginDesc><Vst3PluginInfo Id="0">${v('Name', 'New Room')}</Vst3PluginInfo></PluginDesc></PluginDevice>`)) })
      + x.strip('GroupTrack', { devices: rack(chain(), x.chain('AudioEffectBranch', rack(chain('Eq8'), chain('Saturator')))) })
      + x.strip('ReturnTrack', { devices: rack(chain('Reverb'), chain('Delay')) }), { main: { devices: rack(chain('Compressor2'), chain()) } })
  },
  // The names of the settings are guesses: nobody here has seen these instruments in a file.
  'instruments seen only in the manual': (x) => x.set(all([
    () => x.device('Collision', { MalletOn: true, MalletStiffness: [0.6, 0, 1] }, `<Resonator1>${x.setting('Type', 1)}${x.setting('Decay', 1200)}${x.setting('Material', 0.3)}${x.setting('Hit', 0.2)}${x.setting('Tune', 5)}</Resonator1>`),
    () => x.device('StringStudio', { ExciterType: 3, ExciterStiffness: 0.5, ExciterPosition: 0.2, StringDecay: 2000, StringDamping: 0.3, Volume: 0.5 }),
    () => x.device('LoungeLizard', { MalletStiffness: 0.5, PickupDistance: 0.4, Volume: 0.7 }),
    () => x.device('Drift', { Oscillator1_Type: 4, Oscillator2_Type: 1, Mixer_OscillatorGain1: 0.5, Mixer_OscillatorGain2: 0.3, Envelope1_Attack: 0, Envelope1_Decay: 0.6, Envelope1_Sustain: 0.7, Envelope1_Release: 0.6, Filter_Frequency: [900, 20, 20000, ramp(200, 4000)], Filter_Resonance: 0.2, Global_Volume: 0.5 }),
    () => x.device('InstrumentMeld', { MeldVoice_EngineA_Oscillator_OscillatorType: 8, MeldVoice_EngineA_AmpEnvelope_Times_Attack: 0.1, MeldVoice_EngineA_Volume: 0.5, Volume: 0.5 }),
    () => x.device('InstrumentImpulse', {}, `<Slots>${all(range(8), (i) => `<Slot Id="${i}">${i % 3 ? '' : x.file(`slot${i}.wav`, 0.4)}${x.setting('Transpose', i)}${x.setting('Volume', 0.6)}${x.setting('Decay', 400)}</Slot>`)}</Slots>`),
  ], (device) => x.strip('MidiTrack', { clips: x.notes([0, 16], [0, 4], [[60, 0, 1], [65, 1, 1], [71, 2, 1]]), devices: device() }))),
  'envelopes in clips': (x) => {
    const curve = (id, points) => `<ClipEnvelope Id="${x.id()}"><EnvelopeTarget>${v('PointeeId', id)}</EnvelopeTarget><Automation><Events>${all(points, ([time, value]) => `<FloatEvent Id="0" Time="${time}" Value="${value}" />`)}</Events></Automation><LoopSlot><Value /></LoopSlot></ClipEnvelope>`
    return x.set(x.strip('AudioTrack', { targets: '<VolumeModulationTarget Id="7001" /><TranspositionModulationTarget Id="7002" />', clips: x.audio([0, 16], [0, 4], { markers: four, envelopes: curve(7001, [[-63072000, 1], [1, 1], [1, 0], [4, 1]]) + curve(7002, [[-63072000, 3]]) }) + x.audio([16, 20], [0, 4], { markers: four, looped: false, envelopes: curve(7002, [[0, 0], [2, 12]]) }) })
      + x.strip('MidiTrack', { targets: '<MidiControllers><ControllerTargets.0 Id="7003" /><ControllerTargets.3 Id="7004" /><ControllerTargets.66 Id="7005" /></MidiControllers>', clips: x.notes([0, 16], [0, 4], beat, { envelopes: curve(7003, [[0, 0], [2, 8191], [4, 0]]) + curve(7004, [[0, 0], [4, 127]]) }) + x.notes([16, 20], [0, 4], beat, { looped: false, envelopes: curve(7005, [[0, 127], [5, 127], [6, 0]]) }) }))
  },
  // An octave up on an instrument that goes that far, and a single note that bends by half of its 48 semitones.
  'bends': (x) => {
    const curve = `<ClipEnvelope Id="${x.id()}"><EnvelopeTarget>${v('PointeeId', 7006)}</EnvelopeTarget><Automation><Events><FloatEvent Id="0" Time="0" Value="0" /><FloatEvent Id="1" Time="2" Value="8191" /></Events></Automation><LoopSlot><Value /></LoopSlot></ClipEnvelope>`
    const store = `<PerNoteEventStore><EventLists><PerNoteEventList Id="0" NoteId="9" CC="-2"><Events><PerNoteEvent TimeOffset="0" Value="0" /><PerNoteEvent TimeOffset="1" Value="4096" /></Events></PerNoteEventList></EventLists></PerNoteEventStore>`
    return x.set(x.strip('MidiTrack', { targets: '<MidiControllers><ControllerTargets.0 Id="7006" /></MidiControllers>', clips: x.notes([0, 16], [0, 4], beat, { envelopes: curve }), devices: x.simpler('OriginalSimpler', x.part('one.wav', 0, 127)).replace('<Globals>', `<Globals>${v('PitchBendRange', 12)}`) })
      + x.strip('MidiTrack', { clips: x.notes([0, 4], [0, 4], [[60, 0, 1, 100, ' NoteId="8"'], [64, 1, 2, 100, ' NoteId="9"']]).replace('</KeyTracks>', `</KeyTracks>${store}`) }))
  },
  // One note that slides up and down while it is pressed, and the same behind an effect on notes, which cannot pass that on. In Live 11 and 12.
  'slide and pressure': (x) => {
    const list = (note, cc, points) => `<PerNoteEventList Id="${x.id()}" NoteId="${note}" CC="${cc}"><Events>${all(points, ([time, value]) => `<PerNoteEvent TimeOffset="${time}" Value="${value}" />`)}</Events></PerNoteEventList>`
    const store = `<PerNoteEventStore><EventLists>${list(9, 74, [[0, 64], [1, 127], [2, 0]])}${list(9, -1, [[0, 0], [2, 127]])}${list(9, -2, [[0, 0], [1, 2048]])}</EventLists></PerNoteEventStore>`
    const clips = () => x.notes([0, 4], [0, 4], [[60, 0, 1, 100, ' NoteId="8"'], [64, 1, 2, 100, ' NoteId="9"']]).replace('</KeyTracks>', `</KeyTracks>${store}`)
    return x.set(x.strip('MidiTrack', { clips: clips(), devices: x.device('UltraAnalog') }) + x.strip('MidiTrack', { clips: clips(), devices: x.device('MidiChord') + x.device('UltraAnalog') }))
  },
  'a large and odd song': (x) => x.set(all(range(70), (i) => x.strip(i % 2 ? 'MidiTrack' : 'AudioTrack', { clips: i % 2 ? all(range(12), (k) => x.notes([k * 16, k * 16 + 16], [0, 1], [[60, 0, 0.5]])) : all(range(6), (k) => x.audio([k * 16 + 0.001, k * 16 + 8], [0, 8], { markers: steady, name: `take${i}.wav`, looped: false, pitch: k - 3 })), devices: x.device('Eq8') + x.device('Compressor2') })) + x.strip('MidiTrack', { clips: x.notes([4000, 4000.03125], [0, 0.03125], [[60, 0, 0.03125]]) + x.notes([4001, 4009], [0, 0.0625], [[60, 0, 0.03125]]) }),
    { tempo: 480, more: `<Locators><Locators>${all(range(3), (i) => `<Locator Id="${i}">${v('Time', i * 16)}${v('Name', SECRET)}</Locator>`)}</Locators></Locators>` }),
  'extremes': (x) => x.set(x.strip('AudioTrack', { clips: x.audio([0, 0.03125], [0, 0.03125], { markers: four, looped: false }) + x.audio([1, 9], [0, 0.0625], { markers: four }) + x.audio([10, 14], [2, 4, 1.99], { markers: four }) + x.audio([20, 24], [0, 4], { markers: [[0, 0], [0.4, 0.8], [0.4000000001, 0.8], [3, 6]] }) + x.audio([24, 28], [0, 4], { markers: [[0, 0], [0.02, 1]], pitch: 48 }) + x.audio([28, 32], [0, 4], { markers: [[0, 0], [30, 1]], pitch: -48 }) + x.audio([32, 36], [0, 4], { markers: four, rate: 22050, seconds: 0.0005, name: 'dust.wav' }) + x.audio([40, 80], [20, 60], { markers: four }) + x.audio([80, 81], [0, 0], { looped: true }) })
    + x.strip('MidiTrack', { clips: x.notes([0, 4], [0, 0], [[60, 0, 1]]) + x.notes([4, 8], [0, 0], [[60, 0, 1]], { looped: false }) + x.notes([8, 12], [-900, -896], [[60, -899, 1]]) + x.notes([12, 12.000015], [0, 4], beat) + x.notes([12.3333333333333, 12.6666666666667], [0, 1], [[60, 0, 0.0001], [60, 0, 1], [60, 0, 1]]) + x.notes([50000, 50004], [0, 4], beat) })
    + x.strip('MidiTrack', { group: 77, volume: 0, pan: -1 }) + x.strip('GroupTrack', { id: 77 }) + x.strip('MidiTrack').replaceAll(SECRET, `${SECRET} ${'ü🥁&amp;'.repeat(200)}`),
    { tempo: 20, signature: 99 * 4 + 98, loop: [0, 0] }),
  'more than fits': (x) => x.set(all(range(300), (i) => x.strip('AudioTrack', { sends: range(14).map(() => 0.5), clips: all(range(5), (k) => x.audio([k * 4, k * 4 + 4], [0, 4], { name: `${i}-${k}.wav`, seconds: 0.3, markers: four })) }))
    + x.strip('MidiTrack', { clips: x.notes([0, 40000], [0, 1], beat) + x.notes([40000, 40004], [0, 4], beat), devices: all(range(40), () => x.device('Eq8')), volumePoints: range(3000).map((i) => [i, i % 2]) }) + all(range(14), () => x.strip('ReturnTrack')), { tempo: 120 }),
  'an empty song': (x) => x.set(''),
}

// What only newer versions can do, with the first of them.
const SINCE = { 'slide and pressure': 11 }

/** Every kind in the form of every version that has it, as `{ name, xml }`. */
export function* madeUpSets() {
  for (const version of [9, 10, 11, 12]) for (const [kind, make] of Object.entries(KINDS)) if (version >= (SINCE[kind] ?? 0)) yield { name: `Live ${version}, ${kind}`, xml: make(new Live(version)) }
}
