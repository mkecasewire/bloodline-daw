// The process in which Stem Fission calculates, for one way of doing so. unmix.cjs starts it, and another one if it fails.
const { readFileSync } = require('node:fs')
const { Module } = require('node:module')
const { constants, setPriority } = require('node:os')
const { basename } = require('node:path')

const port = process.parentPort
// The song goes on playing meanwhile.
try { setPriority(constants.priority.PRIORITY_BELOW_NORMAL) } catch {}

// ONNX Runtime 1.31.1 reads a Float16Array as empty. Where there is none, it takes and gives the same bits as a Uint16Array.
const { Float16Array } = globalThis
delete globalThis.Float16Array
// Half-size numbers end at 65504. Only sound far beyond full scale comes near.
function half(numbers) {
  const { buffer } = Float16Array.from(numbers, (x) => Math.max(-65504, Math.min(65504, x)))
  return new Uint16Array(buffer)
}
const full = ({ buffer, byteOffset, length }) => Float32Array.from(new Float16Array(buffer, byteOffset, length))

// The inputs [1, 4, 801, 1025] and [1, 800, 25, 1024] of the separator, as its file has them: each number after the bytes 0a, a length and 08.
const SHAPES = ['0a0208010a0208040a0308a1060a03088108', '0a0208010a0308a0060a0208190a03088008']

/**
 * The file of a network without the sizes of these inputs. On the processor ONNX Runtime plans which memory serves twice, by equal sizes, and keeps so
 * much of it that a piece takes over 12 GB. Without the sizes it plans nothing and takes 7. The byte 78 instead of 08 hides a number.
 */
function unplanned(path) {
  const model = readFileSync(path)
  for (const shape of SHAPES) {
    const bytes = Buffer.from(shape, 'hex')
    const at = model.indexOf(bytes)
    if (at < 0) continue
    for (let i = 0; i < bytes.length; i += 2 + bytes[i + 1]) model[at + i + 2] = 0x78
  }
  return model
}

/**
 * On Linux every library in here gets its memory from Electron, which ends the process at a block of more than 1 GiB. The model needs
 * 2 GB. Bound to itself first, the library takes it from the system. It must then open no file by itself: the system answers with
 * memory of Electron there, and the library would give that back to the system.
 */
function bindDeep() {
  const file = require.resolve(`onnxruntime-node/bin/napi-v6/linux/${process.arch}/onnxruntime_binding.node`)
  const native = new Module(file)
  process.dlopen(native, file, constants.dlopen.RTLD_NOW | constants.dlopen.RTLD_DEEPBIND)
  native.loaded = true
  require.cache[file] = native
}

async function open({ way, encoder, separator }) {
  if (process.platform === 'linux' && process.versions.electron) bindDeep()
  const { InferenceSession, Tensor } = require('onnxruntime-node')
  const options = {
    // Flag 16 is the newer form of CoreML, the only one that knows half-size numbers.
    executionProviders: [way === 'coreml' ? { name: way, coreMlFlags: 16 } : way],
    // DirectML asks for both.
    ...(way === 'dml' && { enableMemPattern: false, executionMode: 'sequential' }),
    // Without these it gives memory back after each piece.
    ...(way === 'cpu' && { enableMemPattern: false, enableCpuMemArena: false }),
    logSeverityLevel: 3,
  }
  const session = (path, settings = options) => (way === 'cpu'
    ? InferenceSession.create(unplanned(path), { ...options, externalData: [{ path: basename(path) + '.data', data: readFileSync(path + '.data') }] })
    : InferenceSession.create(path, settings))
  const listens = await session(encoder)
  // Even basic optimisations on DirectML can put most of the drums in other parts.
  const parts = await session(separator, way === 'dml' ? { ...options, graphOptimizationLevel: 'disabled' } : options)
  return async ({ mel, spectrum }) => {
    const { features } = await listens.run({ mel: new Tensor('float16', half(mel), [1, 1, 800, 128]) })
    const { masks } = await parts.run({ spec_in: new Tensor('float16', half(spectrum), [1, 4, 801, 1025]), features })
    features.dispose()
    const answer = full(masks.data)
    masks.dispose()
    if (!answer.every(Number.isFinite)) throw Error('Not finite')
    return answer
  }
}

let model
port?.on('message', async ({ data }) => {
  if (data.way) {
    model = open(data)
    // Whoever asks for the first piece hears of it.
    model.catch(() => {})
    return
  }
  try {
    port.postMessage({ masks: await (await model)(data) })
  } catch (error) {
    port.postMessage({ error: /memory|alloc|8007000e/i.test(String(error?.message)) ? 'memory' : 'broken' })
  }
})

module.exports = { open }
