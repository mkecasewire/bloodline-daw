// Makes the input for tools/fuzz.mjs: hostile numbers, and valid files with damage. The same seed always gives the same.

/** Random numbers that repeat for the same seed (splitmix32). */
export class Random {
  constructor(seed) {
    this.state = seed | 0
  }
  /** A whole number below `n`. */
  below(n) {
    this.state = (this.state + 0x9e3779b9) | 0
    let z = this.state
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad)
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97)
    return Math.floor((((z ^ (z >>> 15)) >>> 0) / 2 ** 32) * n)
  }
  chance(share) {
    return this.below(1e6) < share * 1e6
  }
  pick(list) {
    return list[this.below(list.length)]
  }
}

const EDGES = [0, 1, 2, 127, 128, 255, 256, 4095, 4096, 4097, 65535, 65536, 2 ** 24, 2 ** 30, 536870904, 2 ** 31 - 1, 2 ** 31]
export const HOSTILE_INTS = [...EDGES, 2 ** 32 - 2, 2 ** 32 - 1]
export const HOSTILE_FLOATS = [
  NaN, Infinity, -Infinity, -0, 5e-324, 1e-45, 1e-9, 0.1, 0.5, -0.5, -1, -1e9, 1e6, 1e6 + 1, 2 ** 53, 2 ** 63, 2 ** 64, 3.4e38, -3.4e38, 1.7e308, -1.7e308,
  ...EDGES,
]

const MOST_BYTES = 200_000

function join(...parts) {
  return Uint8Array.from(Buffer.concat(parts))
}

/** Two places in `length`, the first not after the second. */
function range(r, length) {
  const at = r.below(length + 1)
  return [at, Math.min(length, at + 1 + r.below(r.chance(0.5) ? 8 : length + 1))]
}

/** A copy of `bytes` with one to six kinds of damage. `other` is a file to splice in. */
export function damageBytes(r, bytes, other = bytes) {
  let data = bytes.slice()
  for (let left = 1 + r.below(r.chance(0.5) ? 2 : 6); left > 0; left--) {
    const [from, to] = range(r, data.length)
    const [head, piece, tail] = [data.subarray(0, from), data.subarray(from, to), data.subarray(to)]
    const damage = [
      () => piece.length && (data[from] ^= 1 << r.below(8)),
      () => piece.length && (data[from] = r.pick([0, 1, 0x7f, 0x80, 0xff])),
      // A length of 1, 2, 3 or 4 bytes.
      () => {
        const size = 1 + r.below(4)
        const value = r.pick([0, 1, r.below(300), data.length, 2 ** (8 * size - 1), 2 ** (8 * size) - 1])
        for (let i = 0; i < size && from + i < data.length; i++) data[from + i] = Math.floor(value / 256 ** (size - 1 - i))
      },
      () => (data = join(head, tail)),
      () => (data = join(head, piece, piece, tail)),
      () => {
        const next = tail.subarray(0, r.below(tail.length + 1))
        data = join(head, next, piece, tail.subarray(next.length))
      },
      () => (data = data.slice(0, from)),
      () => (data = join(head, other.subarray(...range(r, other.length)), tail)),
    ]
    if (r.chance(0.02) && piece.length) data = join(head, Buffer.alloc(MOST_BYTES, piece), tail)
    else r.pick(damage)()
    data = data.slice(0, 2 * MOST_BYTES)
  }
  return data
}

// Text that stands for itself in the finished JSON, because JSON.stringify cannot write it.
const RAW = ['1e400', '-1e400', '-1', '-0', '0', '0.5', '1e-320', '1.7e308', '16777217', '2147483647', '2147483648', '4294967295',
  '4294967296', '18446744073709551616', '1e6', '100000', '1073741823', '1073741824', 'null', 'true', '""', '"\\u0000"', '"\\ud800"', '[]', '{}', 'NaN',
  '['.repeat(20000), '['.repeat(20000) + ']'.repeat(20000)]

/** Every object and list in `value`, with the outermost first. */
function branches(value) {
  if (!value || typeof value !== 'object') return []
  return [value, ...Object.values(value).flatMap(branches)]
}

/** JSON text with values replaced, removed, doubled and swapped, and sometimes with damaged bytes as well. */
export function damageJson(r, text) {
  const root = JSON.parse(text)
  for (let left = 1 + r.below(4); left > 0; left--) {
    const all = branches(root).filter((b) => Object.keys(b).length)
    if (!all.length) break
    const branch = r.pick(all)
    const key = r.pick(Object.keys(branch))
    const value = branch[key]
    const damage = [
      () => (branch[key] = `@@${r.pick(RAW)}@@`),
      () => (branch[key] = `@@${r.pick(RAW)}@@`),
      () => typeof value === 'number' && (branch[key] = value * r.pick([-1, 0.5, 2, 1000]) + r.pick([0, 1, -1])),
      () => (Array.isArray(branch) ? branch.splice(key, 1) : delete branch[key]),
      () => Array.isArray(branch) && branch.push(...Array(r.pick([1, 1, 2, 300])).fill(structuredClone(value))),
      () => {
        const other = r.pick(Object.keys(branch))
        ;[branch[key], branch[other]] = [branch[other], value]
      },
      () => typeof value === 'string' && (branch[key] = r.pick([value + value, value.slice(1), 'é'.repeat(150), 'x'.repeat(201)])),
      () => (branch[r.pick(['extra', 'version', 'id'])] = r.chance(0.5) ? structuredClone(value) : `@@${r.pick(RAW)}@@`),
    ]
    r.pick(damage)()
  }
  // Looks at whole strings: other damage can leave half a mark in one, which would reach into the next.
  const json = JSON.stringify(root).replace(/"[^"\\]*(?:\\.[^"\\]*)*"/g, (string) => (/^"@@.*@@"$/.test(string) ? JSON.parse(string).slice(2, -2) : string))
  const bytes = new TextEncoder().encode(json)
  return r.chance(0.15) ? damageBytes(r, bytes) : bytes
}

/** XML with hostile values and with elements left out, doubled and swapped, and sometimes with damaged bytes as well. */
export function damageXml(r, text) {
  const pieces = text.match(/<[^>]*>|[^<]+/g)
  for (let left = 1 + r.below(5); left > 0 && pieces.length; left--) {
    const at = r.below(pieces.length)
    const value = r.pick([...HOSTILE_FLOATS, '', 'true', 'false', '-1', '1e999', 'x'.repeat(300), '&#0;', '&#xd800;', '&amp', '../..'])
    const damage = [
      () => (pieces[at] = pieces[at].replace(/"[^"]*"/, () => `"${value}"`)),
      () => (pieces[at] = pieces[at][0] === '<' ? pieces[at].replace(/"[^"]*"/, () => `"${value}"`) : `${value}`),
      () => (pieces[at] = pieces[at].replace(/"(-?[\d.]+)"/, (_, x) => `"${x * r.pick([-1, 0.5, 2, 1000]) + r.pick([0, 1, -1])}"`)),
      () => pieces.splice(at, 1 + r.below(3)),
      () => pieces.splice(at, 0, ...pieces.slice(at, at + 1 + r.below(12))),
      () => ([pieces[at], pieces[0]] = [pieces[0], pieces[at]]),
      () => pieces.splice(at, 0, ...Array(r.pick([1, 100, 20000])).fill('<a>')),
    ]
    r.pick(damage)()
  }
  const bytes = new TextEncoder().encode(pieces.join(''))
  return r.chance(0.15) ? damageBytes(r, bytes) : bytes
}

/** The lines of a REAPER project with hostile numbers, and left out, doubled and moved, sometimes with damaged bytes as well. */
export function damageLines(r, text) {
  let lines = text.split('\n')
  for (let left = 1 + r.below(5); left > 0 && lines.length; left--) {
    const at = r.below(lines.length)
    const value = r.pick([...HOSTILE_FLOATS, '', '-', '"', '1e999', '1e11', '1e-11', '4294967296', 'x'.repeat(300), '<', '>'])
    const words = lines[at].split(' ')
    const word = r.below(words.length)
    const damage = [
      () => (lines[at] = words.with(word, value).join(' ')),
      () => (lines[at] = words.with(word, value).join(' ')),
      () => (lines[at] = words.map((w) => (r.chance(0.5) && w !== '' && Number.isFinite(+w) ? w * r.pick([-1, 0.5, 2, 1000]) + r.pick([0, 1, -1]) : w)).join(' ')),
      () => lines.splice(at, 1 + r.below(3)),
      () => lines.splice(at, 0, ...lines.slice(at, at + 1 + r.below(30))),
      () => lines.splice(r.below(lines.length), 0, ...lines.splice(at, 1 + r.below(12))),
      () => (lines = lines.toSpliced(at, 0, ...Array(r.pick([1, 100, 3000])).fill(lines[at]))),
    ]
    r.pick(damage)()
  }
  const bytes = new TextEncoder().encode(lines.join('\n'))
  return r.chance(0.15) ? damageBytes(r, bytes) : bytes
}

/** A MIDI file built from random events with correct lengths, so that damage reaches the events themselves. */
export function randomMidi(r) {
  const number = (n) => [n >>> 21, n >>> 14, n >>> 7, n].map((x, i) => (x & 127) | (i < 3 ? 128 : 0))
  const data = () => r.pick([0, 1, 60, 60, 64, 127, r.below(128)])
  const event = () => {
    const status = r.pick([0x80, 0x90, 0x90, 0xa0, 0xb0, 0xc0, 0xd0, 0xe0, 0xf0, 0xf7, 0xff, 0xff, 0]) + (r.chance(0.7) ? 0 : r.below(16))
    if (status >= 0xf0 || status < 0x80) {
      const size = r.pick([0, 1, 2, 3, 4, 5, 40])
      const kind = r.pick([1, 3, 5, 6, 0x20, 0x51, 0x54, 0x58, 0x59, 0x7f, r.below(256)])
      const body = Array.from({ length: size }, () => r.pick([0, 1, 7, 15, 31, 0xf9, 0xff, r.below(256)]))
      if (status < 0x80) return [data(), data()] // Continues with the status before it.
      return [Math.min(status, 0xff), ...(status >= 0xff ? [kind] : []), ...number(size), ...body]
    }
    return [status, data(), ...(status >= 0xc0 && status < 0xe0 ? [] : [data()])]
  }
  const delta = () => number(r.pick([0, 0, 0, 1, 96, r.below(1000), 2 ** 28 - 1]))
  const word = (n) => [n >>> 24, n >>> 16, n >>> 8, n].map((x) => x & 255)
  const chunk = (id, body) => [...Buffer.from(id), ...word(body.length), ...body]
  const tracks = Array.from({ length: 1 + r.below(4) }, () => {
    const events = Array.from({ length: r.below(60) }, () => [...delta(), ...event()]).flat()
    return chunk('MTrk', [...events, ...(r.chance(0.9) ? [0, 0xff, 0x2f, 0] : [])])
  })
  const division = r.pick([1, 96, 480, 960, 0x7fff])
  const head = [0, r.below(2), 0, r.pick([tracks.length, 0, 255]), division >> 8, division & 255]
  return Uint8Array.from([...chunk('MThd', head), ...tracks.flat()])
}

/** A WAV, RF64 or AIFF file with correct chunk lengths, and tags with hostile numbers. */
export function randomWave(r) {
  const aiff = r.chance(0.4)
  const large = !aiff && r.chance(0.2)
  const bytes = (size, value) => {
    const list = Array.from({ length: size }, (_, i) => Math.floor(value / 256 ** i) % 256)
    return aiff ? list.reverse() : list
  }
  const [two, four] = [(n) => bytes(2, n), (n) => bytes(4, n)]
  const text = (string) => [...Buffer.from(string)]
  const chunk = (id, body) => [...text(id), ...four(body.length), ...body, ...(body.length % 2 ? [0] : [])]
  const channels = r.pick([1, 2, 2, 8])
  const float = r.chance(0.3)
  const bits = float ? r.pick([32, 64]) : r.pick([8, 16, 24, 32])
  const stride = (channels * bits) / 8
  const frames = r.pick([0, 1, 16, 999, 1001])
  const point = () => r.pick([0, 1, frames, frames - 1, frames + 1, 2 ** 32 - 1].filter((n) => n >= 0))
  const count = (real) => (r.chance(0.8) ? real : r.pick([0, 2 ** 15, 2 ** 16 - 1]))
  const audio = Array.from({ length: frames * stride }, () => r.pick([0, 0x7f, 0x80, 0xff, r.below(256)]))
  const points = r.below(4)
  const each = (n, make) => Array.from({ length: n }, (_, i) => make(i)).flat()
  const chunks = aiff
    ? [
        chunk('COMM', [...two(channels), ...four(frames), ...two(bits), 0x40, 14, 0xbb, 0x80, 0, 0, 0, 0, 0, 0, ...text(float ? (bits === 32 ? 'fl32' : 'fl64') : 'NONE'), 0, 0]),
        chunk('SSND', [...four(0), ...four(0), ...audio]),
        chunk('MARK', [...two(count(points)), ...each(points, (i) => [...two(i), ...four(point()), 3, 65, 66, 67])]),
        chunk('INST', [r.below(256), ...Array(7).fill(0), ...each(2, () => [...two(r.below(4)), ...two(r.below(4)), ...two(r.below(4))])]),
      ]
    : [
        chunk('fmt ', [...two(float ? 3 : 1), ...two(channels), ...four(48000), ...four(48000 * stride), ...two(stride), ...two(bits)]),
        chunk('data', audio),
        chunk('cue ', [...four(count(points)), ...each(points, (i) => [...four(i), ...four(0), ...text('data'), ...four(0), ...four(0), ...four(point())])]),
        chunk('smpl', [...Array(12).fill(0), ...four(r.pick([60, 127, 128])), ...Array(12).fill(0), ...four(count(points)), ...four(0),
          ...each(points, () => [...four(0), ...four(r.below(4)), ...four(point()), ...four(point()), ...four(0), ...four(0)])]),
        chunk('LIST', [...text('adtl'), ...each(points, (i) => chunk('labl', [...four(i), 65, 0]))]),
        chunk('acid', [...four(2), ...two(r.pick([60, 128])), ...Array(6).fill(0), ...four(4), ...four(0), ...four(r.pick([0x42f00000, 0, 0x7fc00000, 0x7f800000]))]),
      ]
  // The format and the audio stay in front most of the time; the tags come in any order or not at all.
  const [format, sound, ...tags] = chunks
  const order = [format, sound]
  for (const tag of tags) if (r.chance(0.7)) order.splice(r.chance(0.7) ? order.length : r.below(order.length + 1), 0, tag)
  const sizes = large ? chunk('ds64', [...bytes(8, r.pick([0, 2 ** 40])), ...bytes(8, audio.length), ...bytes(8, frames), ...four(0)]) : []
  const body = [...text(aiff ? 'AIFC' : 'WAVE'), ...sizes, ...order.flat()]
  return Uint8Array.from([...text(aiff ? 'FORM' : large ? 'RF64' : 'RIFF'), ...four(body.length), ...body])
}

/** Writes bit fields, most significant bit first. */
class Bits {
  bytes = []
  used = 0
  put(width, value) {
    const bits = value < 0 ? value + 2 ** width : value
    for (let i = width - 1; i >= 0; i--) {
      if (this.used % 8 === 0) this.bytes.push(0)
      this.bytes[this.bytes.length - 1] |= Math.floor(bits / 2 ** i) % 2 << (7 - (this.used % 8))
      this.used++
    }
  }
}

function crc(bytes, width, polynomial) {
  let sum = 0
  for (const byte of bytes) {
    sum ^= byte << (width - 8)
    for (let i = 0; i < 8; i++) sum = ((sum << 1) ^ (sum >> (width - 1) ? polynomial : 0)) & (2 ** width - 1)
  }
  return sum
}

/** A FLAC file of random blocks with hostile fields. The checksums are right, or damage would never get past them. */
export function randomFlac(r) {
  const bits = r.pick([4, 8, 16, 16, 20, 24, 24])
  const channels = r.pick([1, 2, 2, 2, 8])
  const size = r.pick([16, 16, 16, 17, 17, 64, 192, r.chance(0.1) ? 4096 : 32])
  const file = new Bits()
  file.put(32, 0x664c6143)
  file.put(32, 0x80000022)
  for (const [width, value] of [[16, size], [16, r.pick([size, 65535])], [48, 0], [20, 48000], [3, channels - 1], [5, bits - 1]]) file.put(width, value)
  file.put(36, r.chance(0.8) ? 0 : r.pick([1, size, 2 ** 36 - 1]))
  file.put(64, 0)
  file.put(64, 0)
  const bytes = file.bytes
  for (let number = 0, count = 1 + r.below(3); number < count; number++) {
    const block = new Bits()
    const layout = channels === 2 ? r.pick([1, 8, 9, 10]) : channels - 1
    for (const [width, value] of [[16, 0xfff8], [4, 7], [4, 0], [4, layout], [4, 0], [8, number], [16, size - 1]]) block.put(width, value)
    block.put(8, crc(block.bytes, 8, 7))
    for (let c = 0; c < channels; c++) randomChannel(r, block, size, bits + (layout > 7 && (c === 0) === (layout === 9) ? 1 : 0))
    if (block.used % 8) block.put(8 - (block.used % 8), 0)
    block.put(16, crc(block.bytes, 16, 0x8005))
    for (const byte of block.bytes) bytes.push(byte)
  }
  return Uint8Array.from(bytes)
}

function randomChannel(r, block, size, bits) {
  const kind = r.pick([0, 1, 8, 9, 10, 11, 12, 32, 33, 39, 47, 63, r.below(64)])
  const zeros = r.chance(0.7) ? 0 : 1 + r.below(bits)
  block.put(7, kind)
  block.put(1, zeros ? 1 : 0)
  if (zeros) block.put(zeros, 1)
  const width = Math.max(1, bits - zeros)
  // The loudest values are the ones that could overflow, so whole channels of them are common.
  const loud = r.pick([0, 0.1, 1])
  const sample = () => block.put(width, r.chance(loud) ? r.pick([2 ** (width - 1), 2 ** (width - 1) - 1]) : r.pick([0, 1, -1]))
  if (kind === 0) return sample()
  if (kind === 1) {
    for (let i = 0; i < size; i++) sample()
    return
  }
  const order = kind >= 32 ? kind - 31 : kind - 8
  for (let i = 0; i < order && i < size; i++) sample()
  if (kind >= 32) {
    const precision = 1 + r.below(16)
    block.put(4, precision - 1)
    block.put(5, r.pick([0, 0, 1, 15, 14, -1]))
    for (let i = 0; i < order; i++) block.put(precision, r.pick([0, 1, -1, 2 ** (precision - 1) - 1, 2 ** (precision - 1)]))
  }
  const long = r.below(2)
  const parts = size % 16 === 0 && size / 16 >= order ? r.pick([0, 0, 4]) : 0
  block.put(2, long)
  block.put(4, parts)
  for (let part = 0; part < 2 ** parts; part++) {
    const count = size / 2 ** parts - (part ? 0 : order)
    if (r.chance(0.4)) {
      const wide = r.pick([0, 1, 16, 31])
      block.put(4 + long, long ? 31 : 15)
      block.put(5, wide)
      for (let i = 0; wide && i < count; i++) block.put(wide, r.pick([0, 1, -1, 2 ** (wide - 1), 2 ** (wide - 1) - 1]))
    } else {
      const k = r.below(long ? 31 : 15)
      block.put(4 + long, k)
      for (let i = 0; i < count; i++) {
        block.put(1 + (r.chance(0.9) ? 0 : r.below(200)), 1)
        block.put(k, r.pick([0, 0, 1, 2 ** k - 1]))
      }
    }
  }
}

// What `multisample/sfz.blood` reads, with a number as its value.
const SFZ = `lokey hikey key lovel hivel pitch_keycenter pitch_keytrack tune transpose volume pan amplitude offset end loop_start loop_end amp_veltrack
  ampeg_delay ampeg_attack ampeg_hold ampeg_decay ampeg_sustain ampeg_release fileg_depth fileg_attack fileg_decay fileg_sustain pitcheg_depth
  pitcheg_attack pitcheg_decay pitcheg_sustain pitcheg_release cutoff resonance fil_keytrack fil_keycenter fil_veltrack pitchlfo_freq
  pitchlfo_depth pitchlfo_delay pitchlfo_fade fillfo_freq fillfo_depth amplfo_freq amplfo_depth lfo01_freq lfo01_pitch lfo01_cutoff lfo01_volume
  lfo01_wave lfo02_freq lfo02_pitch lfo02_delay bend_up bend_down rt_decay sw_last sw_lokey sw_hikey sw_default sw_down cutoff_cc1 cutoff_oncc20
  volume_oncc20 amplitude_oncc21 pan_oncc22 pitch_oncc23 pitchlfo_depthcc1 set_cc20 xfin_locc1 xfin_hicc1 xfout_locc20 xfout_hicc20 locc1 hicc1
  lorand hirand seq_length seq_position group off_by fil_gain fil_gain_oncc20 xfin_lovel xfin_hivel xfout_lovel xfout_hivel xfin_lokey xfin_hikey
  xfout_lokey xfout_hikey on_locc64 on_hicc64 on_locc20 on_hicc20 locc64 hicc64 volume_oncc64 cutoff_curvecc20 volume_curvecc20 amplitude_curvecc21
  pan_oncc30 pitch_oncc31 tune_oncc40 set_cc30 set_cc64 v000 v001 v064 v127`.split(/\s+/)
const CHOICES = ['trigger=attack', 'trigger=release', 'trigger=release_key', 'trigger=first', 'trigger=legato', 'loop_mode=loop_continuous',
  'loop_mode=loop_sustain', 'loop_mode=one_shot', 'label_cc20=Air', 'sw_label=Long', ...['lpf_1p', 'lpf_2p', 'lpf_4p', 'lpf_6p', 'hpf_1p', 'hpf_2p',
    'hpf_4p', 'hpf_6p', 'bpf_2p', 'brf_2p', 'bpf_1p', 'brf_1p', 'apf_1p', 'comb', 'comb', 'lsh', 'hsh'].map((x) => `fil_type=${x}`), 'xf_velcurve=gain', 'xf_keycurve=gain',
  'xf_cccurve=power', 'cutoff_curvecc20=7', 'volume_curvecc20=5', 'amplitude_curvecc21=8', '<curve> curve_index=7 v000=1 v127=-1', 'key=-1']

/** An SFZ text or an SF2 file with random settings, of which many are hostile. */
export function randomSampled(r) {
  if (r.chance(0.5)) return randomSf2(r)
  const value = () => (r.chance(0.7) ? r.pick([0, 1, 2, 24, 25, 60, 64, 100, 127, 0.1, -12, 1200, r.below(128)]) : r.pick([...HOSTILE_FLOATS, 1e7, -1e7, 99999, -99999]))
  const line = (most) => Array.from({ length: r.below(most) }, () => (r.chance(0.25) ? r.pick(CHOICES) : `${r.pick(SFZ)}=${value()}`)).join('\n')
  const regions = Array.from({ length: 1 + r.below(6) }, (_, i) => `<region> sample=${i}.wav\n${line(12)}`)
  return new TextEncoder().encode(`<control>\n${line(3)}\n<global>\n${line(12)}\n<curve> curve_index=${r.pick([7, 8, 0, 255])}\n${line(4)}\n${regions.join('\n')}\n`)
}

function randomSf2(r) {
  const u16 = (...x) => [...new Uint8Array(Uint16Array.from(x).buffer)]
  const u32 = (...x) => [...new Uint8Array(Uint32Array.from(x).buffer)]
  const text = (x) => [...Buffer.from(x)]
  const name = (x) => [...text(x), ...Array(20 - x.length).fill(0)]
  const chunk = (id, body) => [...text(id), ...u32(body.length), ...body]
  const amount = () => r.pick([0, 1, 100, 1000, 13500, -1000, -7973, -12000, 32767, -32768, r.below(65536)])
  const FRAMES = 3000
  // Every zone ends with the instrument (41) or the recording (53) it plays.
  const zones = (count, last) => {
    const [bags, settings, moves] = [[], [], []]
    for (let i = 0; i < count; i++) {
      bags.push(settings.length / 4, moves.length / 10)
      for (let k = r.below(10); k > 0; k--) settings.push(...u16(r.below(61) === 41 ? 5 : r.pick([5, 6, 7, 8, 9, 10, 11, 13, 21, 22, 23, 24, 26, 28, 29, 34, 38, 52, 54, 57, 58]), amount()))
      for (let k = r.below(3); k > 0; k--) moves.push(...u16(r.pick([0, 0x81, 2, 13, 0x20e, r.below(65536)]), r.pick([5, 6, 7, 8, 48, 17]), amount(), r.pick([0, 0, 0x10]), 0))
      settings.push(...u16(last, 0))
    }
    bags.push(settings.length / 4, moves.length / 10)
    return [u16(...bags), [...settings, ...u16(0, 0)], [...moves, ...Array(10).fill(0)]]
  }
  // Compressed recordings have their places in bytes. Only the page can decode them, so here they are silent.
  const packed = r.chance(0.3)
  const count = 1 + r.below(4)
  const [pbag, pgen, pmod] = zones(1, 41)
  const [ibag, igen, imod] = zones(count, 53)
  const smpl = u16(...Array.from({ length: FRAMES + 46 }, (_, i) => ((i % 64) * 512) & 65535))
  const pdta = [
    chunk('phdr', [...name('A'), ...u16(0, 0, 0), ...Array(12).fill(0), ...name('EOP'), ...u16(0, 0, 1), ...Array(12).fill(0)]),
    chunk('pbag', pbag), chunk('pmod', pmod), chunk('pgen', pgen), chunk('inst', [...name('A'), ...u16(0), ...name('EOI'), ...u16(count)]),
    chunk('ibag', ibag), chunk('imod', imod), chunk('igen', igen),
    chunk('shdr', [...name('s'), ...u32(0, FRAMES, 640, 2560, r.pick([24000, 48000, 400, 50000])), 60, 0, ...u16(0, packed ? 0x11 : 1), ...name('EOS'), ...Array(26).fill(0)]),
  ].flat()
  return Uint8Array.from(chunk('RIFF', [
    ...text('sfbk'), ...chunk('LIST', [...text('INFO'), ...chunk('ifil', u16(packed ? 3 : 2, 1))]),
    ...chunk('LIST', [...text('sdta'), ...chunk('smpl', smpl)]), ...chunk('LIST', [...text('pdta'), ...pdta]),
  ]))
}
