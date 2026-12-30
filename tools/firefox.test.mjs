import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import test from 'node:test'

// A stand-in for geckodriver, whose "Firefox" ignores the end of it and holds on to its output.
const DRIVER = `#!/usr/bin/env node
const { spawn } = require('node:child_process')
const browser = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' })
const server = require('node:http').createServer((request, response) => {
  response.statusCode = 500
  response.end(JSON.stringify({ value: { message: 'the browser is ' + browser.pid } }))
})
server.listen(0, '127.0.0.1', () => console.log('Listening on 127.0.0.1:' + server.address().port))
`

test('a Firefox that no longer reacts is ended, and does not hold up the check', { skip: process.platform === 'win32' }, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'bloodline-driver-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  await writeFile(join(folder, 'geckodriver'), DRIVER, { mode: 0o755 })
  const script = `import { open } from ${JSON.stringify(new URL('firefox.mjs', import.meta.url).href)}
    await open('about:blank').catch(error => console.log(error.message))`
  const check = spawn(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, PATH: folder + delimiter + process.env.PATH }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  let said = ''
  check.stdout.on('data', data => { said += data })
  const code = await new Promise(done => {
    const timer = setTimeout(() => { check.kill('SIGKILL'); done('still waiting') }, 10_000)
    check.on('exit', code => { clearTimeout(timer); done(code) })
  })
  const browser = Number(said.match(/the browser is (\d+)/)?.[1])
  t.after(() => { try { process.kill(browser, 'SIGKILL') } catch {} })
  assert.equal(code, 0)
  // An ended process can stay in the list as Z until somebody asks for its result.
  assert.match(spawnSync('ps', ['-o', 'stat=', '-p', browser]).stdout.toString().trim(), /^(Z.*)?$/, 'the browser still runs')
})
