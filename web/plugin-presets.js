// Steinberg VST3 Preset File Format (vstpresetfile.h) and VST2 persistence
// (vst2persistence.cpp). Only the plugin interprets its component state.
const MAX_STATE = 16 * 1024 * 1024
const CLASS = /^[0-9a-f]{32}$/i
const encode = text => new TextEncoder().encode(text)
const text = bytes => new TextDecoder('latin1').decode(bytes)

function check(ok) {
  if (!ok) throw Error('The plugin preset is damaged or uses an unknown format.')
}

function validState(bytes) {
  check(bytes.length > 0)
  if (bytes.length > MAX_STATE) throw Error('These settings exceed the companion’s 16 MB limit.')
  return bytes
}

// What the information in a .vstpreset calls its plugin.
function pluginName(xml) {
  const row = xml.match(/<\w+\s[^>]*\bid="PlugInName"[^>]*>/)?.[0]
  const plain = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' }
  return (row?.match(/\bvalue="([^"]*)"/)?.[1] ?? '').replace(/&(quot|apos|lt|gt|amp);/g, (_, key) => plain[key]).trim().slice(0, 200)
}

export function readPreset(bytes, filename) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const tag = at => text(bytes.subarray(at, at + 4))
  const name = filename.replace(/\.(?:vstpreset|fxp|fxb)$/i, '')
  if (/\.vstpreset$/i.test(filename)) {
    const long = at => Number(view.getBigUint64(at, true))
    check(bytes.length >= 56 && tag(0) === 'VST3' && view.getUint32(4, true) === 1)
    const id = text(bytes.subarray(8, 40)).toUpperCase()
    const list = long(40)
    check(CLASS.test(id) && list >= 48 && list <= bytes.length - 8 && tag(list) === 'List')
    const count = view.getUint32(list + 4, true)
    check(count <= 128 && list + 8 + count * 20 === bytes.length)
    const chunks = new Map()
    for (let i = 0; i < count; i++) {
      const at = list + 8 + i * 20
      const key = tag(at)
      const start = long(at + 4)
      const end = start + long(at + 12)
      check(start >= 48 && end <= list && !chunks.has(key))
      for (const other of chunks.values()) check(end <= other.start || start >= other.end)
      chunks.set(key, { start, end })
    }
    const component = chunks.get('Comp')
    check(component)
    const info = chunks.get('Info')
    const plugin = info && pluginName(new TextDecoder().decode(bytes.subarray(info.start, info.end)))
    return { id, name, state: validState(bytes.subarray(component.start, component.end)), ...(plugin && { plugin }) }
  }
  const bank = /\.fxb$/i.test(filename)
  const offset = bank ? 160 : 60
  check(/\.fx[bp]$/i.test(filename) && bytes.length >= 24 && tag(0) === 'CcnK' && view.getUint32(4) === bytes.length - 8)
  const kind = tag(8)
  if (kind === 'FxCk' || kind === 'FxBk') throw Error('This VST2 file lists individual parameters. Only files with a plugin state chunk can be converted.')
  check(kind === (bank ? 'FBCh' : 'FPCh') && bytes.length >= offset && view.getUint32(offset - 4) === bytes.length - offset)
  const id = view.getUint32(16).toString(16).padStart(8, '0').toUpperCase()
  const title = bank ? '' : text(bytes.subarray(28, 56)).split('\0')[0].trim()
  return { id, name: title || name, state: validState(bytes.subarray(offset)) }
}

export function writePreset(id, state) {
  check(CLASS.test(id) && !/^434c4150/i.test(id))
  const list = 48 + validState(state).length
  const bytes = new Uint8Array(list + 28)
  const view = new DataView(bytes.buffer)
  bytes.set(encode('VST3'))
  view.setUint32(4, 1, true)
  bytes.set(encode(id.toUpperCase()), 8)
  view.setBigUint64(40, BigInt(list), true)
  bytes.set(state, 48)
  bytes.set(encode('List'), list)
  view.setUint32(list + 4, 1, true)
  bytes.set(encode('Comp'), list + 8)
  view.setBigUint64(list + 12, 48n, true)
  view.setBigUint64(list + 20, BigInt(state.length), true)
  return bytes
}

// Same embedded VST2 id as Vst.replacement.
const matching = (id, plugins) => plugins.filter(p => {
  const key = p.id.toUpperCase()
  return CLASS.test(key) && !key.startsWith('434C4150') && (id.length === 8 ? key.startsWith('565354' + id) : key === id)
})

/** The sound in quotes and, if `known` plugins or the file name it, its plugin. A preset title is not a plugin name. */
export function soundOf({ id, name, plugin }, known = []) {
  const made = matching(id, known)[0]?.name || plugin
  return `“${name}”` + (made ? ' from the plugin ' + made : '')
}

/** The installed plugin of an id. Messages call the sound `sound`; see `soundOf`. */
export function presetPlugin(id, installed, sound = 'this sound') {
  const found = matching(id, installed)
  if (!found.length) throw Error('Missing VST3 plugin for ' + sound + '. Install it and scan again in Preferences.')
  if (found.length > 1) throw Error(`Several plugins match ${sound}: ${found.map(p => p.name).join(', ')}. Use a .vstpreset for the exact plugin.`)
  return found[0]
}

// Try a new instance before adding it to the song. A VST2 state always
// takes this route so the project only ever receives native VST3 settings.
export async function acceptedState(companion, plugin, preset, rate) {
  const old = preset.id.length === 8
  presetPlugin(preset.id, [plugin], soundOf(preset))
  const opened = await companion.open(plugin.id, rate)
  try {
    await companion.setState(opened.plugin, preset.state, old ? parseInt(preset.id, 16) : undefined)
    return validState(await companion.state(opened.plugin))
  } finally {
    await companion.close(opened.plugin)
  }
}
