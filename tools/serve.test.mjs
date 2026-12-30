import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { serve } from './serve.mjs'

let folder
let server
before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'bloodline-'))
  await mkdir(join(folder, 'dist'))
  await writeFile(join(folder, 'secret.txt'), 'secret')
  for (const name of ['index.html', 'main.js', 'app.wasm']) await writeFile(join(folder, 'dist', name), name)
  server = serve(join(folder, 'dist')).listen(0, '127.0.0.1')
  await once(server, 'listening')
})
after(async () => {
  server.close()
  await rm(folder, { recursive: true })
})

/** Sends the path exactly as written; fetch would tidy up the dots. */
async function get(path, method = 'GET') {
  const sent = request({ port: server.address().port, host: '127.0.0.1', path, method }).end()
  const [response] = await once(sent, 'response')
  let body = ''
  for await (const part of response) body += part
  return [response.statusCode, response.headers['content-type'], body]
}

test('serves files with the right types', async () => {
  assert.deepEqual(await get('/'), [200, 'text/html; charset=utf-8', 'index.html'])
  assert.deepEqual(await get('/main.js?x=1'), [200, 'text/javascript; charset=utf-8', 'main.js'])
  assert.deepEqual(await get('/app.wasm'), [200, 'application/wasm', 'app.wasm'])
})

test('refuses everything else', async () => {
  for (const [path, status] of [
    ['/missing', 404],
    ['/../secret.txt', 404],
    ['/%2e%2e/secret.txt', 404],
    ['/..%5csecret.txt', 404],
    ['/%', 400],
    ['/%00', 404],
  ]) {
    const [got, , body] = await get(path)
    assert.equal(got, status, path)
    assert.doesNotMatch(body, /secret/)
  }
  assert.equal((await get('/', 'POST'))[0], 405)
})
