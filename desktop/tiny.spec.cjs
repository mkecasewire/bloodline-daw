// Two tiny ONNX files with the names, shapes and numbers of Stem Fission, and a small server for them. Only for tests.
// Each of the 16 masks is one plane of the spectrum times a weight, plus the mean of the mel spectrum.
const { createHash } = require('node:crypto')
const { createServer } = require('node:http')

const FLOAT16 = 10
const INT64 = 7

// As much of Protocol Buffers as an ONNX file needs.
function varint(n) {
  const out = []
  for (; n > 127; n = Math.floor(n / 128)) out.push(n % 128 + 128)
  return [...out, n]
}
const number = (field, n) => Buffer.from([...varint(field * 8), ...varint(n)])
function bytes(field, value) {
  const data = Buffer.isBuffer(value) ? value : Array.isArray(value) ? Buffer.concat(value) : Buffer.from(value)
  return Buffer.concat([Buffer.from([...varint(field * 8 + 2), ...varint(data.length)]), data])
}

const port = (field, name, shape) => bytes(field, [bytes(1, name), bytes(2, bytes(1, [
  number(1, FLOAT16), bytes(2, shape.map((n) => bytes(1, number(1, n)))),
]))])
const node = (type, inputs, output, ...attributes) => bytes(1, [...inputs.map((name) => bytes(1, name)), bytes(2, output), bytes(4, type), ...attributes])
const whole = (name, n) => bytes(5, [bytes(1, name), number(3, n), number(20, 2)])
const shape = (name, values) => bytes(5, [number(1, values.length), number(2, INT64), bytes(8, name), bytes(9, Buffer.from(BigInt64Array.from(values, BigInt).buffer))])
const entry = (key, value) => bytes(13, [bytes(1, key), bytes(2, value)])
// Its number lies in the file beside, as in the real one.
const weight = (file) => bytes(5, [number(1, 1), number(2, FLOAT16), bytes(8, 'weight'), entry('location', file), entry('offset', '0'), entry('length', '2'), number(14, 1)])
const model = (graph) => Buffer.concat([number(1, 8), bytes(7, [bytes(2, 'tiny'), ...graph]), bytes(8, number(2, 17))])

function tiny() {
  const features = [1, 800, 25, 1024]
  const two = Buffer.from([0, 0x40])
  const contents = {
    'encoder.onnx': model([
      node('ReduceMean', ['mel'], 'mean', whole('keepdims', 1)), node('Mul', ['mean', 'weight'], 'loud'), node('Expand', ['loud', 'size'], 'features'),
      weight('encoder.onnx.data'), shape('size', features), port(11, 'mel', [1, 1, 800, 128]), port(12, 'features', features),
    ]),
    'encoder.onnx.data': two,
    'separator.onnx': model([
      node('ReduceMean', ['features'], 'mean', whole('keepdims', 1)), node('Concat', Array(4).fill('spec_in'), 'all', whole('axis', 1)),
      node('Mul', ['all', 'weight'], 'loud'), node('Add', ['loud', 'mean'], 'masks'),
      weight('separator.onnx.data'), port(11, 'spec_in', [1, 4, 801, 1025]), port(11, 'features', features), port(12, 'masks', [1, 16, 801, 1025]),
    ]),
    'separator.onnx.data': two,
  }
  const files = Object.entries(contents).map(([name, data]) => ({ name, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }))
  return { contents, files }
}

/** Serves the files, with ranges. `spoil(request, response, data)` may answer in its place and then returns true. */
async function serveTiny(contents, spoil = () => false) {
  const asked = []
  const server = createServer((request, response) => {
    const name = request.url.slice(1)
    const data = contents[name]
    const from = Number(/^bytes=(\d+)-$/.exec(request.headers.range)?.[1] ?? 0)
    asked.push([name, from])
    if (spoil(request, response, data)) return
    response.writeHead(from ? 206 : 200, { 'content-length': data.length - from, ...(from && { 'content-range': `bytes ${from}-${data.length - 1}/${data.length}` }) })
    response.end(data.subarray(from))
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return { address: `http://127.0.0.1:${server.address().port}/`, asked, close: () => { server.closeAllConnections(); server.close() } }
}

module.exports = { tiny, serveTiny }
