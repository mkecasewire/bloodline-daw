// Offline Faust effects. The collection supplies the trusted entry separately from the file.
// Only a checked handle can reach the runner. Never accept a module from a project.
const checked = new WeakMap()
const maxBytes = 4 * 1024 * 1024
const maxSettings = 128

// No access to memory, clocks, randomness or host objects through these calls.
const math = Object.create(null)
for (const name of ['abs', 'acos', 'asin', 'atan', 'atan2', 'ceil', 'cos', 'exp', 'floor', 'log', 'log10',
  'max', 'min', 'pow', 'sin', 'sqrt', 'tan', 'tanh']) {
  const c = ['abs', 'min', 'max'].includes(name) ? 'f' + name : name
  for (const spelling of [c, c + 'f', '_' + c, '_' + c + 'f']) math[spelling] = Math[name]
}
export const pluginMath = Object.freeze(math)

function label(value, field, empty = false) {
  if (typeof value !== 'string' || (!empty && !value.trim()) || value.length > 128 || /[\x00-\x1f\x7f]/.test(value)) {
    throw Error('Invalid plugin ' + field)
  }
  return value
}

function controls(settings) {
  if (!Array.isArray(settings) || settings.length > maxSettings) throw Error('Invalid plugin settings list')
  const names = new Set()
  const indices = new Set()
  return Object.freeze(Array.from(settings, (item) => {
    const { name, unit = '', min, max, default: initial, index } = item ?? {}
    label(name, 'setting name')
    label(unit, 'setting unit', true)
    if (names.has(name) || indices.has(index) || !Number.isInteger(index) || index < 0 || index > 65535 ||
        ![min, max, initial].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e9) ||
        min > initial || initial > max) throw Error('Invalid or duplicate plugin setting')
    names.add(name)
    indices.add(index)
    return Object.freeze({ name, unit, min, max, default: initial, index })
  }))
}

// Only labels, units and numeric controls are read from an optional Faust UI description.
// It cannot choose the binary, provide the trusted digest or instruct the page to fetch a resource.
export function faustSettings(text) {
  if (typeof text !== 'string' || text.length > 65536) throw Error('Invalid or oversized Faust description')
  let doc
  try { doc = JSON.parse(text) } catch { throw Error('Cannot read the Faust description') }
  const settings = []
  let count = 0
  function visit(items, depth) {
    if (!Array.isArray(items) || depth > 16) throw Error('Invalid Faust group or too many levels')
    for (const item of items) {
      if (!item || ++count > 512) throw Error('Invalid Faust control list')
      if (['vgroup', 'hgroup', 'tgroup'].includes(item.type)) {
        visit(item.items, depth + 1)
      } else if (['hslider', 'vslider', 'nentry', 'checkbox', 'button'].includes(item.type)) {
        const toggle = item.type === 'checkbox' || item.type === 'button'
        const unit = Array.isArray(item.meta) ? item.meta.find((m) => m?.unit !== undefined)?.unit : ''
        settings.push({ name: item.label, unit, index: item.index, min: toggle ? 0 : item.min,
          max: toggle ? 1 : item.max, default: toggle ? 0 : item.init })
      } else if (!['vbargraph', 'hbargraph'].includes(item.type)) throw Error('Unsupported Faust control')
    }
  }
  visit(doc?.ui, 0)
  return controls(settings)
}

function collectionEntry(source) {
  const { name, author, licence, version, sha256, bytes, channels, tail, settings } = source ?? {}
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(sha256)) throw Error('Invalid SHA-256 hash')
  if (channels !== 1 && channels !== 2) throw Error('The plugin needs one or two channels')
  if (!Number.isFinite(tail) || tail < 0 || tail > 10) throw Error('The plugin tail must be between 0 and 10 seconds')
  if (bytes !== undefined && (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > maxBytes)) {
    throw Error('Invalid plugin file size')
  }
  return Object.freeze({ name: label(name, 'name'), author: label(author, 'author'), licence: label(licence, 'licence'),
    version: label(version, 'version'), sha256: sha256.toLowerCase(), bytes, channels, tail, settings: controls(settings) })
}

export function checkAudio(entry, { channels, rate, offset, dur, settings }) {
  const frames = channels?.[0]?.length
  if (!Array.isArray(channels) || channels.length !== entry.channels ||
      !Number.isInteger(rate) || rate < 8000 || rate > 192000 || !frames ||
      frames + Math.round(rate * entry.tail) > 28800000 ||
      !Number.isFinite(offset) || offset < 0 || !Number.isFinite(dur) || dur < 0.001 || offset + dur > frames / rate) {
    throw Error('Invalid recording length, sample rate or channel count')
  }
  for (const c of channels) {
    if (!(c instanceof Float32Array) || c.length !== frames || !(c.buffer instanceof ArrayBuffer)) {
      throw Error('Expected matching channels of unshared audio')
    }
  }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw Error('Invalid plugin settings')
  for (const [name, value] of Object.entries(settings)) {
    const control = entry.settings.find((s) => s.name === name)
    if (!control || !Number.isFinite(value) || value < control.min || value > control.max) {
      throw Error('Unknown plugin setting or value out of range')
    }
  }
}

// The same watchdog covers checking, compilation, initialisation, processing and the tail.
function job(message, options, compiling) {
  const { signal, progress, timeoutMs = 5000, Worker: WorkerCtor = globalThis.Worker } = options
  return new Promise((resolve, reject) => {
    if (signal?.aborted) throw Error('Plugin job stopped')
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 60000) throw Error('Invalid plugin timeout')
    if (!WorkerCtor) throw Error('This browser cannot start a plugin worker')
    const worker = new WorkerCtor(new URL('./web-effects-worker.js', import.meta.url), { type: 'module' })
    let timer
    let done = false
    function finish(error, result) {
      if (done) return
      done = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      worker.terminate()
      if (error) reject(Error(error))
      else resolve(result)
    }
    function stop() { finish('Plugin job stopped') }
    function watch() {
      clearTimeout(timer)
      timer = setTimeout(() => finish('The plugin stopped responding'), timeoutMs)
    }
    worker.onerror = () => finish('The plugin worker failed')
    worker.onmessageerror = () => finish('Could not read the plugin result')
    worker.onmessage = ({ data }) => {
      if (done) return
      if (data?.error) return finish(data.error)
      if (compiling) {
        if (!(data?.module instanceof WebAssembly.Module)) return finish('Cannot compile this plugin')
        return finish(null, data.module)
      }
      if (Number.isFinite(data?.progress) && data.progress >= 0 && data.progress < 1) {
        watch()
        try { progress?.(data.progress) } catch { finish('Cannot report plugin progress') }
        return
      }
      if (!data?.channels) return finish('The plugin did not return audio')
      try { progress?.(1) } catch { finish('Cannot report plugin progress'); return }
      finish(null, data)
    }
    signal?.addEventListener('abort', stop, { once: true })
    watch()
    // Structured cloning protects the original samples for Before, cancellation and undo.
    try { worker.postMessage(message) } catch { finish('Could not send data to the plugin worker') }
  })
}

/** Check the exact bytes that will be compiled. The caller must supply an independent collection entry. */
export async function checkPlugin(bytes, source, options = {}) {
  const entry = collectionEntry(source)
  if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes)
  if (!(bytes instanceof Uint8Array) || !(bytes.buffer instanceof ArrayBuffer) ||
      !bytes.length || bytes.length > maxBytes) throw Error('Invalid plugin file size. The limit is 4 MiB')
  const copy = new Uint8Array(bytes)
  const hash = await crypto.subtle.digest('SHA-256', copy)
  const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
  if (hex !== entry.sha256) throw Error('The SHA-256 hash does not match the collection')
  if (entry.bytes !== undefined && copy.length !== entry.bytes) throw Error('Plugin size differs from the collection')
  const module = options.Worker || globalThis.Worker
    ? await job({ bytes: copy, entry }, options, true)
    : await compilePlugin(copy, entry)
  const handle = Object.freeze({ entry })
  checked.set(handle, module)
  return handle
}

/** Render a private copy and return the same channels, offset and duration fields as a clip job. */
export async function runPlugin(handle, audio, options = {}) {
  const module = checked.get(handle)
  if (!module) throw Error('Check the plugin before running it')
  const { entry } = handle
  const { channels, rate, offset, dur, settings = {} } = audio ?? {}
  checkAudio(entry, { channels, rate, offset, dur, settings })
  const values = Object.fromEntries(entry.settings.map((s) =>
    [s.name, Object.hasOwn(settings, s.name) ? settings[s.name] : s.default]))
  return job({ module, entry, channels, rate, offset, dur, settings: values }, options, false)
}

// Called in the checker worker. Compiling does not instantiate the module or execute its code.
export async function compilePlugin(bytes, entry) {
  inspectPlugin(bytes, entry.settings.length > 0)
  try { return await WebAssembly.compile(bytes) } catch { throw Error('Cannot read this WebAssembly plugin') }
}

// The browser validates the code afterwards. Check the limits and call signatures its module API omits.
function inspectPlugin(bytes, hasSettings) {
  const malformed = () => { throw Error('The effect is not a readable WebAssembly module.') }
  let at = 0, end = bytes.length
  function byte() {
    if (at >= end) malformed()
    return bytes[at++]
  }
  function uint() {
    let value = 0
    for (let shift = 0; shift <= 28; shift += 7) {
      const b = byte()
      if (shift === 28 && b > 15) malformed()
      value += (b & 127) * 2 ** shift
      if (b < 128) return value
    }
  }
  const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  function name() {
    const n = uint()
    if (n > end - at) malformed()
    at += n
    try { return utf8.decode(bytes.subarray(at - n, at)) } catch { malformed() }
  }
  function limits(kind, max) {
    if (byte() !== 1) throw Error(`The ${kind} must have a maximum and be private and 32-bit.`)
    const low = uint(), high = uint()
    if (kind === 'memory' && (!low || high <= low)) throw Error('Memory needs one state page and room for an audio page.')
    if (low > high || high > max) throw Error(`The ${kind} limits are invalid or exceed ${max}.`)
  }

  // Keep only the short signatures we can call, one byte per type or function.
  const signatures = ['i:i', 'ii:', 'iiii:', 'f:f', 'ff:f', 'd:d', 'dd:d', 'iif:']
  function values() {
    const n = uint()
    let codes = ''
    for (let i = 0; i < n; i++) {
      const b = byte()
      if (![0x7f, 0x7e, 0x7d, 0x7c, 0x7b, 0x70, 0x6f].includes(b)) malformed()
      if (n <= 4) codes += b === 0x7f ? 'i' : b === 0x7d ? 'f' : b === 0x7c ? 'd' : '-'
    }
    return n <= 4 ? codes : '-'
  }
  const required = new Map([['getNumInputs', 'i:i'], ['getNumOutputs', 'i:i'], ['init', 'ii:'], ['compute', 'iiii:']])
  if (hasSettings) required.set('setParamValue', 'iif:')
  let types = [], functions = [], imports = 0, memory = false
  const seen = new Set()
  for (const b of [0, 97, 115, 109, 1, 0, 0, 0]) if (byte() !== b) malformed()
  while (at < bytes.length) {
    end = bytes.length
    const section = byte(), size = uint()
    if (size > end - at) malformed()
    end = at + size
    if (section && seen.has(section)) malformed()
    seen.add(section)
    if (section === 8) throw Error('The effect must not have a start function.')
    if (section >= 1 && section <= 5 || section === 7) {
      const count = uint()
      if (count > end - at) malformed()
      if (section === 1) types = new Uint8Array(count)
      if (section === 2) imports = count
      if (section === 3) functions = new Uint8Array(count)
      if (section === 4 && count > 1) throw Error('Only one table is allowed.')
      if (section === 5 && count !== 1) throw Error('The effect needs one private memory.')
      for (let i = 0; i < count; i++) {
        if (section === 1) {
          if (byte() !== 0x60) throw Error('The effect uses an unsupported function type.')
          types[i] = signatures.indexOf(values() + ':' + values())
        } else if (section === 2) {
          const module = name(), field = name()
          if (byte() !== 0 || module !== 'env' || !Object.hasOwn(pluginMath, field)) {
            throw Error('Only approved maths functions can be imported. Imported memory is not allowed.')
          }
          const sig = signatures[types[uint()]]
          const n = pluginMath[field].length
          if (sig !== 'f'.repeat(n) + ':f' && sig !== 'd'.repeat(n) + ':d') {
            throw Error('An imported maths function has the wrong signature.')
          }
        } else if (section === 3) {
          const type = uint()
          if (type >= types.length) malformed()
          functions[i] = types[type]
        } else if (section === 4) {
          if (byte() !== 0x70) throw Error('Only a table of function references is allowed.')
          limits('table', 1024)
        } else if (section === 5) {
          limits('memory', 256)
        } else {
          const field = name(), kind = byte(), index = uint()
          if (field === 'memory') memory = kind === 2 && index === 0
          if (required.has(field)) {
            if (kind !== 0 || signatures[functions[index - imports]] !== required.get(field)) {
              throw Error(`The effect must export ${field} with the expected signature.`)
            }
            required.delete(field)
          }
        }
      }
      if (at !== end) malformed()
    }
    at = end
  }
  if (!seen.has(5) || !memory) throw Error('The effect must export one private memory named memory.')
  if (required.size) throw Error(`The effect must export ${[...required.keys()].join(', ')}.`)
}
