// Keep the measured responses in the module, outside its linear memory. A
// passive Wasm data segment is available to memory.init without a JS import.
import { readFileSync } from 'node:fs'

const BLOCK = 513

// The same saved order as bloodsound.room_frames. Keep the original signed
// stereo samples and the shared exponent, dropping only the Base64 transport.
function recordings() {
  const rows = []
  for (const room of ['maida_vale_5', 'guildhall', 'st_margarets', 'heslington']) {
    const source = readFileSync(new URL(`../bloodsound/dsp/data/ir_${room}.blood`, import.meta.url), 'utf8')
    const frames = Number(source.match(/_FRAMES: u64 = (\d+)/)?.[1])
    const blocks = [...source.matchAll(/^\s*"([A-Za-z0-9+/]{684})",?\s*$/gm)]
    if (!frames || blocks.length * 128 !== frames) throw Error(`Incomplete measured response: ${room}`)
    for (const [, data] of blocks) rows.push(Buffer.from(data, 'base64'))
  }
  return Buffer.concat(rows)
}

function leb(n) {
  const out = []
  while (n >= 128) {
    out.push((n & 127) | 128)
    n >>>= 7
  }
  return Buffer.from([...out, n])
}

function reader(bytes) {
  let at = 0
  function uint() {
    let n = 0
    for (let shift = 0; shift <= 28 && at < bytes.length; shift += 7) {
      const b = bytes[at++]
      n |= (b & 127) << shift
      if (b < 128) return n >>> 0
    }
    throw Error('Bad integer in Wasm module')
  }
  const take = n => bytes.subarray(at, at += n)
  const part = () => take(uint())
  return { uint, part, name: () => part().toString(), rest: () => bytes.subarray(at), more: () => at < bytes.length }
}

function roomFunction(names) {
  const found = []
  names.name()
  while (names.more()) {
    const id = names.uint()
    const r = reader(names.part())
    if (id !== 1) continue
    for (let n = r.uint(); n > 0; n--) {
      const index = r.uint()
      if (r.name().includes('_bloodsound.read_passive_room$')) found.push(index)
    }
  }
  if (found.length !== 1) throw Error(`Expected one measured room reader, found ${found.length}`)
  return found[0]
}

// Blood 0.0.28 has no primitive for reading a passive segment. Replace only
// the private block reader. Check its ABI before emitting the one copy.
export function linkRooms(bytes, { keepNames = false } = {}) {
  const parts = []
  const input = reader(bytes.subarray(8))
  while (input.more()) {
    const id = input.uint(), data = input.part()
    parts.push({ id, data, name: id === 0 ? reader(data).name() : '' })
  }
  const section = id => parts.find(p => p.id === id)
  const names = parts.find(p => p.name === 'name')
  if (!names) throw Error('The measured rooms need a build with --symbols')
  const imports = WebAssembly.Module.imports(new WebAssembly.Module(bytes)).filter(i => i.kind === 'function')
  const index = roomFunction(reader(names.data)) - imports.length
  const funcs = reader(section(3).data)
  const types = Array.from({ length: funcs.uint() }, () => funcs.uint())
  const sig = reader(section(1).data)
  const signatures = Array.from({ length: sig.uint() }, () => {
    if (sig.uint() !== 0x60) throw Error('Expected a Wasm function type')
    return [sig.part().toString('hex'), sig.part().toString('hex')]
  })
  const [params, results] = signatures[types[index]] ?? []
  if (params !== '7f7e' || (results !== '' && results !== '7f')) throw Error(`Unexpected room reader type: ${params} -> ${results}`)

  const data = section(11)
  const segments = reader(data.data)
  const next = segments.uint()
  const samples = recordings()
  data.data = Buffer.concat([leb(next + 1), segments.rest(), Buffer.of(1), leb(samples.length), samples])
  const code = section(10)
  if (section(12)) section(12).data = leb(next + 1)
  else parts.splice(parts.indexOf(code), 0, { id: 12, data: leb(next + 1) })

  // local.get destination, local.get byte offset, i32.wrap_i64,
  // i32.const 513, memory.init <segment> 0. Blood may leave an unused
  // i32 result from the last call in the stand-in. Supply zero in that case.
  const result = results ? [0x41, 0] : []
  const copy = Buffer.from([0, 0x20, 0, 0x20, 1, 0xa7, 0x41, ...leb(BLOCK), 0xfc, 8, ...leb(next), 0, ...result, 0x0b])
  const bodies = reader(code.data)
  const count = bodies.uint()
  const out = [leb(count)]
  for (let i = 0; i < count; i++) {
    const body = bodies.part()
    const use = i === index ? copy : body
    out.push(leb(use.length), use)
  }
  code.data = Buffer.concat(out)
  return Buffer.concat([bytes.subarray(0, 8), ...parts.filter(p => keepNames || p !== names)
    .flatMap(p => [Buffer.of(p.id), leb(p.data.length), p.data])])
}
