import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { IN_DELAY, OUT_DELAY, serveDriver } from './driver_stand_in.mjs'

test('what the page plays comes back after the margin and both delays', { timeout: 10_000 }, async () => {
  // Node 20 has WebSocket only behind a flag.
  if (!globalThis.WebSocket) {
    const { NODE_TEST_CONTEXT, ...env } = process.env
    const run = spawnSync(process.execPath, ['--experimental-websocket', fileURLToPath(import.meta.url)], { env, encoding: 'utf8', timeout: 9_000 })
    return assert.equal(run.status, 0, run.stdout + run.stderr)
  }
  const server = serveDriver(0, { pace: 0 })
  await once(server, 'listening')
  const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}`)
  socket.binaryType = 'arraybuffer'
  await once(socket, 'open')
  const back = await new Promise((resolve, reject) => {
    const heard = []
    socket.onmessage = ({ data }) => {
      if (typeof data === 'string') return JSON.parse(data).late && reject(Error('late'))
      const view = new DataView(data), frames = view.getUint32(12, true), at = view.getFloat64(16, true)
      assert.equal(view.getUint32(0, true), 7)
      assert.equal(frames, 128)
      heard.push(...new Float32Array(data, 48, frames))
      if (heard.length > 1500) return resolve(heard)
      // One click, 200 frames after the start.
      const answer = new ArrayBuffer(48 + frames * 2 * 4), out = new DataView(answer)
      out.setUint32(0, 8, true)
      out.setUint32(12, frames, true)
      out.setFloat64(16, at, true)
      out.setUint32(40, 2, true)
      if (at <= 200 && at + frames > 200) new Float32Array(answer, 48)[200 - at] = 0.5
      socket.send(answer)
    }
    socket.send('1 hello -')
    socket.send('2 driver start 48000 64 384 0,1 0,1')
  })
  assert.equal(back.indexOf(0.5), 200 + 384 + IN_DELAY + OUT_DELAY)
  assert.equal(back.filter((v) => v).length, 1)
  socket.close()
  server.close()
  server.closeAllConnections()
})
