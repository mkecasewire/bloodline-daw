import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

const code = await readFile(new URL('probe.js', import.meta.url), 'utf8')

test('the probe finds the app, made from bytes or from a compiled module', async () => {
  const exports = { app_save() {}, app_notice() {}, open_surface: () => 7 }
  for (const made of [{ exports }, { module: {}, instance: { exports } }]) {
    const page = { WebAssembly: { instantiate: async () => made }, Worker: class {}, HTMLIFrameElement: class {}, URL, location: { href: 'http://localhost/' }, addEventListener() {} }
    page.window = page.top = page
    vm.runInNewContext(code, page)
    const got = await page.WebAssembly.instantiate()
    const app = (got.instance ?? got).exports
    assert.equal(app.open_surface(), 7)
    assert.equal(page.robot.handle, 7)
  }
})

test('reload discounts rescued sound and notes but still catches a lost edit', async () => {
  const song = { project: { tracks: ['Bass'] }, notes: [] }
  const memory = { buffer: new ArrayBuffer(1024) }
  const exports = {
    memory, open_surface: () => 7, blood_alloc: () => 8, blood_free() {},
    app_save(handle, ptr) {
      const data = new TextEncoder().encode(JSON.stringify(song))
      if (ptr) new Uint8Array(memory.buffer, ptr).set(data)
      return data.length
    },
    app_rescue: () => song.project.tracks.push('Rescued recording'),
    app_rescue_notes: () => song.notes.push(60),
  }
  const page = {
    WebAssembly: { instantiate: async () => ({ exports }) }, Worker: class {}, HTMLIFrameElement: class {},
    URL, TextDecoder, location: new URL('../../web/', import.meta.url), addEventListener() {},
  }
  page.window = page.top = page
  vm.runInNewContext(code, page, { importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER })
  const { exports: app } = await page.WebAssembly.instantiate()
  const h = app.open_surface()
  const before = await page.robot.song()
  app.app_rescue(h)
  app.app_rescue_notes(h)
  assert.equal(page.robot.difference(before, page.robot.reloaded()), '')
  assert.match(page.robot.difference({ ...before, project: { tracks: ['Bass', 'Lost'] } }, page.robot.reloaded()), /Lost/)
  assert.equal((await page.robot.song()).notes[0], 60)
})
