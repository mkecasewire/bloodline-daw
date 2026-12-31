import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import openFiles from './files.cjs'
import { acceptFiles, besideProject, pathOf } from '../web/desktop.js'
import { connectFolders } from '../web/folders.js'

function program(t, names) {
  const folder = mkdtempSync(join(tmpdir(), 'open-files-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const save = name => {
    const path = join(folder, name)
    writeFileSync(path, name)
    return path
  }
  const recent = new Set()
  const app = Object.assign(new EventEmitter(), {
    addRecentDocument: name => recent.add(name), clearRecentDocuments: () => recent.clear(),
  })
  const page = new EventEmitter()
  page.send = page.emit
  const answers = new Map()
  const serve = openFiles(app, (name, work) => answers.set(name, work), () => page, ['Bloodline', ...names.map(save)], false)
  page.ask = (name, ...args) => answers.get(name)(...args)
  const read = (url, options) => serve(new Request('bloodline://app' + url, options))
  return { folder, save, app, page, read, recent }
}

test('two starts reach one page in order through the drop importer, waiting for the first question', async t => {
  const { app, page, read, save, folder } = program(t, ['First.bloodline'])
  const opened = []
  let pending = false
  let work
  const imports = connectFolders({
    picker: new EventTarget(), enqueue: job => { work = job() }, status() {},
    openOurFile(file) {
      opened.push(file)
      if (opened.length === 1) {
        pending = true
        save('Next song.bloodline')
        app.emit('second-instance', {}, ['Bloodline', '--flag', 'Next song.bloodline'], folder)
        setTimeout(() => { pending = false }, 10)
      }
    },
  })
  const errors = []
  await acceptFiles((data, point) => {
    if (pending) errors.push('overwrote the question')
    imports.start(data, point)
    return work
  }, () => pending, error => errors.push(error), page, read)
  assert.deepEqual(errors, [])
  assert.deepEqual(await Promise.all(opened.map(file => file.text())), ['First.bloodline', 'Next song.bloodline'])
  assert.ok(opened.every(file => file instanceof File && pathOf(file) === join(folder, file.name)))
})

test('only an OS-selected file may be fetched, once, and only as data', async t => {
  const { page, read, save, app } = program(t, [])
  const other = save('private.txt')
  const headers = { 'X-Bloodline-Open': '1' }
  assert.equal(page.ask('opened', other), null)
  assert.equal((await read('/open/' + encodeURIComponent(other), { headers })).status, 404)
  app.emit('open-file', { preventDefault() {} }, save('Song.rpp'))
  const url = '/open/' + page.ask('opened').token
  assert.equal((await read(url)).status, 404)
  assert.equal(await (await read(url, { headers })).text(), 'Song.rpp')
  assert.equal((await read(url, { headers })).status, 404)
})

test('ten recent files and companion lookups beside an opened project', async t => {
  const names = Array.from({ length: 11 }, (_, i) => i + '.als')
  const { page, read, recent, folder } = program(t, names)
  let project
  await acceptFiles(data => { project = data.files[0] }, () => false, assert.fail, page, read)
  assert.deepEqual([...recent], names.slice(1).map(name => join(folder, name)))
  const requests = []
  const companion = { files: true, async file(path) { requests.push(path); return { name: 'take.wav' } } }
  await besideProject(project, companion, ['D:/old/Samples/take.wav', 'Audio/take.wav', '../other.wav'])
  assert.deepEqual(requests, [join(folder, 'Samples/take.wav'), join(folder, 'Audio/take.wav')])
  assert.deepEqual(await besideProject(project, null, ['take.wav']), [undefined])
})

test('a file that macOS sends before there is a window arrives, and the menu opens one the same way', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'open-early-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const app = new EventEmitter()
  const answers = new Map()
  let page
  const serve = openFiles(app, (name, work) => answers.set(name, work), () => page, ['Bloodline'], false)
  assert.equal(serve.waiting(), false)
  for (const name of ['Early.bloodline', 'Chosen.bloodline']) writeFileSync(join(folder, name), name)
  let taken = false
  app.emit('open-file', { preventDefault() { taken = true } }, join(folder, 'Early.bloodline'))
  assert.ok(taken && serve.waiting())
  page = new EventEmitter()
  page.send = page.emit
  page.ask = (name, ...args) => answers.get(name)(...args)
  const names = []
  const read = (url, options) => serve(new Request('bloodline://app' + url, options))
  let second
  const both = new Promise(done => { second = done })
  await acceptFiles(({ files }) => { if (names.push(files[0].name) === 2) second() }, () => false, assert.fail, page, read)
  assert.deepEqual(names, ['Early.bloodline'])
  serve.add(join(folder, 'Chosen.bloodline'))
  await both
  assert.deepEqual(names, ['Early.bloodline', 'Chosen.bloodline'])
})
