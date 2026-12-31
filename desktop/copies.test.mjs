import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readdir, readFile, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createCopies, reason } from './copies.cjs'
import { createFolderCopies, COPIES } from '../web/folder-copies.js'
import { unpackProject } from '../web/bundle.js'

async function computer(t) {
  const home = await mkdtemp(join(tmpdir(), 'copies-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const folder = join(home, 'Documents', 'Bloodline')
  const other = join(home, 'Second')
  await mkdir(other)
  const seen = []
  const app = { getPath: key => key === 'userData' ? home : join(home, 'Documents') }
  const dialog = { showOpenDialog: async () => ({ filePaths: [other] }), showMessageBox: async () => ({ response: 0 }) }
  const shell = { showItemInFolder: path => seen.push(path) }
  function start() {
    const answer = createCopies({ app, dialog, shell })
    return async (...args) => {
      const { value, error } = await answer(...args)
      if (error) throw Error(error)
      return value
    }
  }
  return { folder, other, start, seen }
}

test('a changed song gets a real file, the right song is offered, and choosing and stopping survive restart', async t => {
  const { folder, other, start, seen } = await computer(t)
  const native = start()
  let tick, state, edits = 0
  const copies = createFolderCopies({
    native, locks: { request: (_, work) => work() }, later: callback => { tick = callback }, cancel() {},
    tell: mode => { state = mode }, ask() {}, warn: text => assert.equal(text, ''),
    host: {
      song: () => 42, ready: () => true, recording: () => false, rows: async () => [{ id: 42, changed: Date.now() }],
      take: () => ({ json: new TextEncoder().encode(JSON.stringify({ project: { name: 'Song', tracks: [{}], edits }, samples: [] })), readers: new Map() }),
    },
  })
  await copies.start()
  assert.equal(state, COPIES.on)
  await assert.rejects(readdir(folder), { code: 'ENOENT' })
  for (edits = 1; edits <= 4; edits++) {
    copies.changed()
    await tick()
  }
  assert.equal((await readdir(folder)).length, 3)
  await copies.show()
  const row = (await native('status')).copies.at(-1)
  assert.equal(seen[0], join(folder, row.name))
  const bytes = await readFile(seen[0])
  const file = new File([bytes], row.name)
  assert.equal(JSON.parse(new TextDecoder().decode((await unpackProject(file)).json)).project.edits, 4)
  assert.equal(await copies.original(file), 42)
  bytes[0] ^= 1
  assert.equal(await copies.original(new File([bytes], row.name)), undefined)
  await copies.choose()
  assert.equal((await readdir(other)).length, 1)
  await copies.stop()
  assert.equal((await start()('status')).on, false)
})

test('a broken write and a path in a title leave the old copy whole and cannot escape the folder', async t => {
  const { folder, other, start } = await computer(t)
  const native = start()
  const { id } = await native('status')
  const piece = async () => {
    const token = await native('begin', { folder: id, size: 3 })
    await native('write', { token, position: 0, bytes: Uint8Array.of(1, 2, 3) })
    return token
  }
  const info = { song: 1, title: 'First', stamp: '2026-12-31 12.00.00', time: 1 }
  const old = await native('finish', { token: await piece(), ...info })
  for (const title of ['../Second/out', '..\\Second\\out', 'X:stream']) {
    const token = await piece()
    await assert.rejects(native('finish', { ...info, title, token }))
    await native('abort', { token })
  }
  const token = await native('begin', { folder: id, size: 3 })
  await native('write', { token, position: 0, bytes: Uint8Array.of(9) })
  await assert.rejects(native('finish', { token, ...info }))
  await native('abort', { token })
  assert.deepEqual(await readdir(other), [])
  assert.deepEqual(await readdir(folder), [old.name])
  assert.deepEqual([...await readFile(join(folder, old.name))], [1, 2, 3])
})

test('a directory link cannot redirect writes', async t => {
  const { folder, other, start } = await computer(t)
  await mkdir(join(folder, '..'))
  await symlink(other, folder, 'junction')
  const native = start()
  await assert.rejects(native('begin', { folder: (await native('status')).id, size: 3 }))
  assert.deepEqual(await readdir(other), [])
})

test('a refused folder names macOS on a Mac, and OneDrive only elsewhere', () => {
  const no = { code: 'EPERM' }
  assert.equal(reason(no, 'darwin'), 'macOS does not let Bloodline write to that folder')
  assert.match(reason(no, 'win32'), /OneDrive/)
  assert.equal(reason({ code: 'ENOSPC' }, 'darwin'), 'the disk is full')
  assert.doesNotMatch(reason({ code: 'EBUSY' }, 'darwin'), /OneDrive/)
})
