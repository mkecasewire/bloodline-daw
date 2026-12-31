import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import {
  isSafeArchivePath,
  parseProjectXml,
  readDawproject,
  serializeDawprojectXml,
  serializeMetadataXml,
  writeDawproject,
} from './dawproject.js'

const enc = new TextEncoder()

const CRC_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[i] = c >>> 0
}
function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Builds a minimal custom ZIP (method 0 or 8) for testing deflate and hostile cases. */
function makeCustomZip(entries) {
  const parts = []
  const cdParts = []
  let offset = 0
  for (const e of entries) {
    const nameBytes = enc.encode(e.name)
    const raw = typeof e.data === 'string' ? enc.encode(e.data) : e.data
    const method = e.method ?? 0
    const payload = method === 8 ? new Uint8Array(deflateRawSync(raw)) : raw
    const crc = e.crc ?? crc32(raw)
    const compSize = e.compSize ?? payload.length
    const uncompSize = e.uncompSize ?? raw.length
    const flags = (e.flags ?? 0) | 0x0800

    const local = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, flags, true)
    lv.setUint16(8, method, true)
    lv.setUint32(14, (flags & 0x08) ? 0 : crc, true)
    lv.setUint32(18, (flags & 0x08) ? 0 : compSize, true)
    lv.setUint32(22, (flags & 0x08) ? 0 : uncompSize, true)
    lv.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)

    parts.push(local, payload)
    let ddLen = 0
    if (flags & 0x08) {
      const dd = new Uint8Array(16)
      const dv = new DataView(dd.buffer)
      dv.setUint32(0, 0x08074b50, true)
      dv.setUint32(4, crc, true)
      dv.setUint32(8, compSize, true)
      dv.setUint32(12, uncompSize, true)
      parts.push(dd)
      ddLen = 16
    }

    const cd = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(cd.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, flags, true)
    cv.setUint16(10, method, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, compSize, true)
    cv.setUint32(24, uncompSize, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    cd.set(nameBytes, 46)
    cdParts.push(cd)
    offset += local.length + payload.length + ddLen
  }
  const cdSize = cdParts.reduce((s, c) => s + c.length, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)
  return new Blob([...parts, ...cdParts, eocd], { type: 'application/zip' })
}

function makePcm16Wav(frames = 64, rate = 48000) {
  const bytes = new Uint8Array(44 + frames * 2)
  const v = new DataView(bytes.buffer)
  const write = (at, s) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  write(0, 'RIFF')
  v.setUint32(4, 36 + frames * 2, true)
  write(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true) // PCM, not IEEE float
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  write(36, 'data')
  v.setUint32(40, frames * 2, true)
  return bytes
}

function makeSampleSong() {
  const left = new Float32Array([0, 0.25, -0.5, 0.75, -1, 0.12345679])
  const right = new Float32Array([0.5, -0.25, 0.1, -0.2, 0.3, -0.9])
  const mono = new Float32Array([0.1, -0.2, 0.3, -0.4])
  const project = {
    appName: 'Bloodline',
    appVersion: '1.0',
    title: 'Sunset & Rain <Mix>',
    bpm: 120,
    numerator: 3,
    denominator: 4,
    tempos: [
      { beat: 0, bpm: 120, ramp: false },
      { beat: 8, bpm: 132, ramp: true },
    ],
    signatures: [
      { beat: 0, numerator: 3, denominator: 4 },
      { beat: 12, numerator: 4, denominator: 4 },
    ],
    tracks: [
      { id: 'g0', name: 'Drums', colour: '#ff6600', kind: 'group', parent: null, gain: 0.85, pan: -0.2, mute: false, solo: false, sends: [], audioClips: [], noteClips: [] },
      {
        id: 't1', name: 'Kick', colour: '#00aa88', kind: 'track', parent: 0, gain: 0.75, pan: 0.5, mute: true, solo: true,
        sends: [{ to: 3, gain: 0.4, pre: true }],
        audioClips: [
          { name: 'Kick Loop', file: 'audio/kick.wav', start: 4, offset: 0.00001, dur: 0.0001, gain: 0.5, fadeIn: 0.00001, fadeOut: 0.00002, sampleRate: 48000, channels: 2, fileDur: 0.000125 },
          { name: 'Clap', file: 'audio/clap.wav', start: 8, offset: 0, dur: 0.00009, gain: 1, fadeIn: 0, fadeOut: 0, sampleRate: 44100, channels: 1, fileDur: 0.00009 },
        ],
        noteClips: [],
      },
      {
        id: 't2', name: 'Keys', colour: '#2457a6', kind: 'track', parent: null, gain: 1, pan: 0, mute: false, solo: false, sends: [], audioClips: [],
        noteClips: [
          { name: 'Chords', start: 0, offset: 0, dur: 4, notes: [{ time: 0, duration: 2, channel: 0, key: 60, vel: 0.75 }, { time: 0, duration: 2, channel: 0, key: 64, vel: 0.65 }] },
        ],
      },
      { id: 'r3', name: 'Reverb', colour: '#8844cc', kind: 'return', parent: null, gain: 0.6, pan: 0, mute: false, solo: false, sends: [], audioClips: [], noteClips: [] },
    ],
    markers: [
      { beat: 0, name: 'Intro', colour: '#aaaaaa' },
      { beat: 16, name: 'Chorus & Drop', colour: '#ff0000' },
    ],
  }
  const audio = new Map([
    ['audio/kick.wav', { rate: 48000, channels: [left, right] }],
    ['audio/clap.wav', { rate: 44100, channels: [mono] }],
  ])
  return { project, audio }
}

const near = (a, b, eps = 1e-4) => Math.abs(a - b) <= eps

test('round-trips a full DAWproject archive with bit-exact 32-bit float audio', async () => {
  const { project, audio } = makeSampleSong()
  const blob = writeDawproject(project, audio, { title: project.title, comment: 'Test export' })
  const opened = await readDawproject(blob)

  assert.equal(opened.leftOut.length, 0)
  assert.equal(opened.project.title, 'Sunset & Rain <Mix>')
  assert.equal(opened.metadata.comment, 'Test export')
  assert.equal(opened.project.bpm, 120)
  assert.equal(opened.project.numerator, 3)
  assert.equal(opened.project.denominator, 4)
  assert.equal(opened.project.tempos.length, 2)
  assert.equal(opened.project.tempos[1].ramp, true)
  assert.equal(opened.project.signatures.length, 2)
  assert.equal(opened.project.markers.length, 2)
  assert.equal(opened.project.markers[1].name, 'Chorus & Drop')

  const kick = opened.project.tracks.find((t) => t.name === 'Kick')
  assert.ok(kick)
  assert.equal(kick.mute, true)
  assert.equal(kick.solo, true)
  assert.ok(near(kick.gain, 0.75))
  assert.ok(near(kick.pan, 0.5))
  assert.equal(kick.sends.length, 1)
  assert.equal(kick.sends[0].pre, true)
  assert.ok(near(kick.sends[0].gain, 0.4))
  assert.equal(opened.project.tracks[kick.parent].kind, 'group')
  assert.equal(opened.project.tracks[kick.parent].name, 'Drums')

  const c0 = kick.audioClips[0]
  assert.equal(c0.start, 4)
  assert.ok(near(c0.gain, 0.5))
  assert.ok(near(c0.offset, 0.00001, 1e-6))
  assert.ok(near(c0.fadeIn, 0.00001, 1e-6))
  assert.ok(near(c0.fadeOut, 0.00002, 1e-6))

  // Bit-for-bit equality of float samples.
  const origKick = audio.get('audio/kick.wav')
  const gotKick = opened.audio.get('audio/kick.wav')
  assert.equal(gotKick.rate, 48000)
  assert.deepEqual(new Uint32Array(gotKick.channels[0].buffer), new Uint32Array(origKick.channels[0].buffer))
  assert.deepEqual(new Uint32Array(gotKick.channels[1].buffer), new Uint32Array(origKick.channels[1].buffer))

  const origClap = audio.get('audio/clap.wav')
  const gotClap = opened.audio.get('audio/clap.wav')
  assert.equal(gotClap.rate, 44100)
  assert.equal(gotClap.channels.length, 1)
  assert.deepEqual(new Uint32Array(gotClap.channels[0].buffer), new Uint32Array(origClap.channels[0].buffer))

  const keys = opened.project.tracks.find((t) => t.name === 'Keys')
  assert.equal(keys.noteClips[0].notes.length, 2)
  assert.equal(keys.noteClips[0].notes[0].key, 60)
})

test('reads deflate-compressed (method 8) archive with data descriptors', async () => {
  const { project, audio } = makeSampleSong()
  const xml = serializeDawprojectXml(project)
  const meta = serializeMetadataXml(project.title, 'Deflated')
  const storedBlob = writeDawproject(project, new Map())
  const kickWavBytes = new Uint8Array(await writeDawproject(project, new Map([['audio/kick.wav', audio.get('audio/kick.wav')]])).arrayBuffer())
  assert.ok(storedBlob.size > 0 && kickWavBytes.length > 0)

  const blob = makeCustomZip([
    { name: 'metadata.xml', data: meta, method: 8, flags: 0x08 },
    { name: 'project.xml', data: xml, method: 8, flags: 0x08 },
  ])
  const opened = await readDawproject(blob)
  assert.equal(opened.project.title, 'Sunset & Rain <Mix>')
  assert.equal(opened.metadata.comment, 'Deflated')
  assert.equal(opened.project.bpm, 120)
  assert.ok(opened.leftOut.some((line) => line.includes('missing')))
})

test('reports plugins, unknown automation, warped audio, video, varying clip gain, and external audio', async () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Project version="1.0">
  <Application name="Bitwig Studio" version="5.1"/>
  <Transport><Tempo unit="bpm" value="100"/><TimeSignature numerator="4" denominator="4"/></Transport>
  <Structure>
    <Channel id="m1" name="Master" role="master" audioChannels="2"><Volume unit="decibel" value="0"/></Channel>
    <Channel id="v1" name="VCA" role="vca"/>
    <Track id="t1" name="Lead" contentType="audio">
      <Channel id="c1" name="Lead" role="regular" destination="m1">
        <Devices><Vst3Plugin deviceName="Synth" deviceRole="instrument"/></Devices>
        <Pan min="-1" max="1" unit="linear" value="-0.5"/>
        <Volume unit="decibel" value="-6.0206"/>
      </Channel>
    </Track>
  </Structure>
  <Arrangement>
    <Lanes timeUnit="beats">
      <Clips track="t1" timeUnit="beats">
        <Clip name="Warped" time="0" duration="4"><Warps contentTimeUnit="seconds"><Audio channels="2" sampleRate="48000" duration="1"><File path="audio/a.wav"/></Audio><Warp time="0" contentTime="0"/></Warps></Clip>
        <Clip name="GainAuto" time="4" duration="2">
          <Lanes timeUnit="seconds">
            <Audio channels="2" sampleRate="48000" duration="1"><File path="audio/b.wav"/></Audio>
            <Points unit="decibel"><Target expression="gain"/><RealPoint time="0" value="-6.0206"/><RealPoint time="1" value="0"/></Points>
            <Points unit="semitones"><Target expression="transpose"/><RealPoint time="0" value="2"/></Points>
          </Lanes>
        </Clip>
        <Clip name="Vid" time="8" duration="4"><Video channels="2" sampleRate="48000" duration="1"><File path="video/c.mp4"/></Video></Clip>
        <Clip name="Ext" time="12" duration="4"><Audio channels="2" sampleRate="48000" duration="1"><File path="/ext.wav" external="true"/></Audio></Clip>
        <Clip name="Off" time="16" duration="4" enable="false"><Audio channels="2" sampleRate="48000" duration="1"><File path="audio/off.wav"/></Audio></Clip>
      </Clips>
    </Lanes>
  </Arrangement>
  <Scenes><Scene id="s1"><Lanes/></Scene></Scenes>
</Project>`
  const opened = await readDawproject(makeCustomZip([{ name: 'project.xml', data: xml, method: 8 }]))
  const report = opened.leftOut.join(' | ')
  assert.match(report, /plugin/i)
  assert.match(report, /warped/i)
  assert.match(report, /varying gain/i)
  assert.match(report, /automation/i)
  assert.match(report, /video/i)
  assert.match(report, /external/i)
  assert.doesNotMatch(report, /disabled/i)
  assert.match(report, /scene/i)
  assert.match(report, /VCA/i)
  assert.ok(near(opened.project.tracks[1].gain, 0.5, 0.01))
  assert.ok(near(opened.project.tracks[1].pan, -0.5))
  assert.ok(near(opened.project.tracks[1].audioClips[1].gain, 0.5, 0.01))
  assert.deepEqual(opened.project.tracks[1].audioClips.map((c) => c.mute), [false, false, true])
})

test('refuses damaged and hostile archives', async () => {
  const validXml = serializeDawprojectXml({ bpm: 120, tracks: [] })
  const deepXml = '<a>'.repeat(150) + '</a>'.repeat(150)
  const badWavXml = `<?xml version="1.0"?><Project version="1.0"><Application name="T" version="1"/><Structure><Track id="t1" name="T"><Channel id="c1"/></Track></Structure><Arrangement><Lanes timeUnit="beats"><Clips track="t1"><Clip time="0" duration="1"><Audio channels="1" sampleRate="48000" duration="1"><File path="audio/bad.wav"/></Audio></Clip></Clips></Lanes></Arrangement></Project>`
  // Create a deflate payload that expands past MAX_XML_BYTES (33 MB of zeros compresses to ~32 KB).
  const bombBytes = new Uint8Array(33 * 1024 * 1024)

  const cases = [
    ['empty blob', new Blob([])],
    ['plain text', new Blob(['hello world'])],
    ['missing project.xml', makeCustomZip([{ name: 'metadata.xml', data: '<MetaData/>' }])],
    ['bad CRC', makeCustomZip([{ name: 'project.xml', data: validXml, crc: 0xdeadbeef }])],
    ['duplicate entries', makeCustomZip([{ name: 'project.xml', data: validXml }, { name: 'project.xml', data: validXml }])],
    ['path traversal ../', makeCustomZip([{ name: '../evil.xml', data: validXml }, { name: 'project.xml', data: validXml }])],
    ['absolute path /', makeCustomZip([{ name: '/etc/passwd', data: 'x' }, { name: 'project.xml', data: validXml }])],
    ['backslash path', makeCustomZip([{ name: 'audio\\a.wav', data: 'x' }, { name: 'project.xml', data: validXml }])],
    ['zip bomb XML', makeCustomZip([{ name: 'project.xml', data: bombBytes, method: 8, uncompSize: 100 }])],
    ['DOCTYPE/XXE', makeCustomZip([{ name: 'project.xml', data: '<!DOCTYPE Project [<!ENTITY x "y">]><Project version="1.0"/>' }])],
    ['CDATA', makeCustomZip([{ name: 'project.xml', data: '<Project version="1.0"><![CDATA[x]]></Project>' }])],
    ['unknown entity', makeCustomZip([{ name: 'project.xml', data: '<Project version="1.0" name="&xxe;"/>' }])],
    ['deep XML nesting', makeCustomZip([{ name: 'project.xml', data: deepXml }])],
    ['mismatched tags', makeCustomZip([{ name: 'project.xml', data: '<Project version="1.0"><Open></Project>' }])],
    ['unsupported version', makeCustomZip([{ name: 'project.xml', data: '<Project version="2.0"/>' }])],
    ['PCM16 WAV instead of float32', makeCustomZip([{ name: 'project.xml', data: badWavXml }, { name: 'audio/bad.wav', data: makePcm16Wav() }])],
    ['truncated WAV', makeCustomZip([{ name: 'project.xml', data: badWavXml }, { name: 'audio/bad.wav', data: new Uint8Array([1, 2, 3]) }])],
    ['invalid safe path', (() => { assert.equal(isSafeArchivePath('audio/ok.wav'), true); assert.equal(isSafeArchivePath('../no.wav'), false); return new Blob(['x']) })()],
  ]

  for (const [label, blob] of cases) {
    await assert.rejects(() => readDawproject(blob), undefined, `Expected refusal for: ${label}`)
  }
})

test('automation and effects go through, also when a track is put in and when the effects are in the sound', () => {
  const xml = `<Project version="1.0"><Structure>
    <Track id="tr_0" name="Bass"><Channel id="ch_0"><Devices>
      <Compressor deviceName="A &amp; B" deviceRole="audioFX"><Threshold id="fx_0_0_1" unit="decibel" value="-20"/></Compressor>
      <Vst3Plugin deviceName="Other" deviceRole="audioFX"/></Devices>
      <Sends><Send destination="ch_1"><Volume id="send_0_0" unit="linear" value="0.5"/></Send></Sends><Volume id="vol_0" unit="linear" value="1"/></Channel></Track>
    <Channel id="ch_1" name="Echo" role="effect"><Volume id="vol_1" unit="linear" value="1"/></Channel>
  </Structure><Arrangement><Lanes timeUnit="beats">
    ${['vol_0', 'send_0_0', 'fx_0_0_1', 'vol_1', 'nobody'].map((id) => `<Points unit="linear"><Target parameter="${id}"/><RealPoint time="1" value="0.25" interpolation="linear"/></Points>`).join('')}
  </Lanes></Arrangement></Project>`
  const { project, leftOut } = parseProjectXml(enc.encode(xml))
  assert.equal(leftOut.length, 2)
  const [bass, echo] = project.tracks
  const again = (tracks) => serializeDawprojectXml({ ...project, tracks })
  const targets = (text) => [...text.matchAll(/<Target parameter="([^"]+)"/g)].map((m) => m[1])

  // The new track has a copy of the send, whose id may stand only once.
  const sound = { ...bass, name: 'Sound', ids: undefined, devices: [], lanes: undefined }
  const beside = again([{ ...bass, sends: [{ ...bass.sends[0], to: 2 }] }, sound, echo])
  assert.deepEqual(targets(beside), ['vol_0', 'send_0_0', 'fx_0_0_1', 'vol_1'])
  for (const id of targets(beside)) assert.equal(beside.split(` id="${id}"`).length, 2, id)
  assert.match(beside, /deviceName="A &amp; B"/)
  assert.match(beside, /<RealPoint time="1" value="0.25" interpolation="linear"\/>/)

  assert.deepEqual(targets(again([{ ...bass, devices: [] }, echo])), ['vol_0', 'send_0_0', 'vol_1'])
})
