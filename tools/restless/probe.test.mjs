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
