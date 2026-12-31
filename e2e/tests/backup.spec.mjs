// Backs up all songs of the built app and brings them back in an empty browser. BACKUP_GB=2 also makes a large one and
// measures the memory of the browser, which takes a few minutes and several times as much disk space.
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, statSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '../../tools/serve.mjs'

const dist = fileURLToPath(new URL('../../dist', import.meta.url))
const RATE = 48000

test.skip(!existsSync(join(dist, 'app.wasm')), 'dist/ is not built')
test.describe.configure({ timeout: 90_000 })

let server, address
test.beforeAll(async () => {
  server = serve(dist).listen(0, '127.0.0.1')
  await once(server, 'listening')
  address = `http://localhost:${server.address().port}`
})
test.afterAll(() => {
  server.closeAllConnections()
  server.close()
})

function tone(path, seconds) {
  const bytes = 4 * seconds * RATE
  const file = Buffer.alloc(44 + bytes)
  file.write('RIFF', 0)
  file.writeUInt32LE(36 + bytes, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(2, 22)
  file.writeUInt32LE(RATE, 24)
  file.writeUInt32LE(4 * RATE, 28)
  file.writeUInt16LE(4, 32)
  file.writeUInt16LE(16, 34)
  file.write('data', 36)
  file.writeUInt32LE(bytes, 40)
  for (let i = 0; i < bytes / 2; i++) file.writeInt16LE(Math.round(8000 * Math.sin(i / 17)), 44 + 2 * i)
  writeFileSync(path, file)
  return path
}

/** A browser with nothing in it. It has no save dialog, as Firefox, because nobody could press its buttons here. */
async function visitor(browser, profile) {
  const options = { acceptDownloads: true, viewport: { width: 1280, height: 800 } }
  // Without a profile on disk the browser keeps everything in memory.
  const context = profile ? await browser.browserType().launchPersistentContext(profile, options) : await browser.newContext(options)
  await context.addInitScript(() => delete globalThis.showSaveFilePicker)
  await context.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>blank</title>' }))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const press = (name) => page.locator(`button[aria-label="${name}"]`).first().click({ force: true, timeout: 8000 })
  return {
    context, page, errors, press,
    async app() {
      await page.goto(address)
      await page.locator('button[aria-label="Project menu"]').waitFor()
      await page.waitForTimeout(500)
    },
    async panel() {
      await press('Project menu')
      await press('Project')
      await page.waitForTimeout(150)
      await press('Back up all songs…')
      await page.locator('#backup').waitFor()
    },
    /** Every song: its name, project and audio as checksums. */
    async songs() {
      await page.goto(`${address}/blank`)
      return page.evaluate(async () => {
        const { openStore } = await import('/store.js')
        const { createFlacStorage } = await import('/flac-storage.js')
        const { loadEngine } = await import('/audio.js')
        const store = await openStore(() => {}, Date.now, undefined, { flac: createFlacStorage(loadEngine) })
        const sum = async (data) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
        const all = []
        for (const { id, name } of await store.songs()) {
          const { json, samples, missing } = await store.wholeSong(id)
          const audio = []
          for (const [sample, { rate, channels }] of samples) for (const channel of channels) audio.push([sample, rate, channel.length, await sum(channel)])
          all.push({ name, project: JSON.parse(new TextDecoder().decode(json)), audio, missing })
        }
        return all.sort((a, b) => (a.name < b.name ? -1 : 1))
      })
    },
  }
}

/** Imports a file of `seconds` into a song and makes `count` songs of it, each with audio of its own. */
async function fill(user, count, seconds, packSecond = false) {
  await user.app()
  const file = tone(test.info().outputPath('tone.wav'), seconds)
  const chooser = user.page.waitForEvent('filechooser')
  await user.press('Import audio')
  await (await chooser).setFiles(file)
  await expect(user.page.locator('[aria-label*="tone"]').first()).toBeAttached({ timeout: 60_000 })
  await user.page.waitForTimeout(3000)
  await user.page.goto(`${address}/blank`)
  await user.page.evaluate(async ({ count, packSecond }) => {
    const { openStore } = await import('/store.js')
    const { createFlacStorage } = await import('/flac-storage.js')
    const { loadEngine } = await import('/audio.js')
    const store = await openStore(() => {}, Date.now, undefined, { flac: createFlacStorage(loadEngine) })
    const [{ id }] = await store.songs()
    const { json, samples } = await store.wholeSong(id)
    if (!samples.size) throw Error('the import was not stored')
    const project = JSON.parse(new TextDecoder().decode(json))
    for (let i = 2; i <= count; i++) {
      for (const { channels } of samples.values()) for (const channel of channels) {
        for (let at = i; at < channel.length; at += 100) channel[at] = i / 1000
        // Only exact integer PCM can be packed. Later songs keep their fractional edits.
        // Without `|| 0`, rounding makes a −0, which the packed format refuses on purpose.
        if (packSecond && i === 2) for (let at = 0; at < channel.length; at++) channel[at] = (Math.round(channel[at] * 32768) || 0) / 32768
      }
      if (!(await store.openProject(new TextEncoder().encode(JSON.stringify({ ...project, project: { ...project.project, name: `Song ${i}` } })), samples))) throw Error('not stored')
      if (packSecond && i === 2) await store.settled()
    }
  }, { count, packSecond })
}

test('20 songs come back in an empty browser, equal by checksum', async ({ browser }) => {
  const from = await visitor(browser)
  await fill(from, 20, 1, true)
  // Check the stored formats before comparing the decoded audio by checksum.
  const formats = await from.page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('bloodline')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const samples = db.transaction('samples').objectStore('samples').getAll()
    db.close()
    return new Promise((resolve, reject) => {
      samples.onsuccess = () => resolve(samples.result.map((sample) => sample.format ?? 'raw'))
      samples.onerror = () => reject(samples.error)
    })
  })
  expect(formats).toEqual(expect.arrayContaining(['flac', 'raw']))
  const before = await from.songs()
  expect(before.length).toBe(20)
  await from.app()
  await from.panel()
  await expect(from.page.locator('#backup')).toContainText('Closing the last private window clears songs and recordings')
  const waiting = from.page.waitForEvent('download')
  await from.page.getByRole('button', { name: 'Back up', exact: true }).click()
  const path = test.info().outputPath('all.bloodbackup')
  await (await waiting).saveAs(path)
  await expect(from.page.locator('#backup [data-status]')).toContainText('Backed up 20 of 20 songs')
  await from.page.screenshot({ path: test.info().outputPath('done.png') })

  const to = await visitor(browser)
  await to.app()
  await to.panel()
  await expect(to.page.locator('#backup')).toContainText('No backup yet')
  const chooser = to.page.waitForEvent('filechooser')
  await to.page.getByRole('button', { name: 'Bring songs back…' }).click()
  await (await chooser).setFiles(path)
  await expect(to.page.locator('#backup li')).toHaveCount(20)
  await to.page.screenshot({ path: test.info().outputPath('choose.png') })
  await to.page.getByRole('button', { name: 'Bring back', exact: true }).click()
  await expect(to.page.locator('#backup [data-status]')).toContainText('Brought back 20 of 20 songs')
  expect((await to.songs()).filter(({ audio }) => audio.length)).toEqual(before)
  expect([...from.errors, ...to.errors]).toEqual([])

  // A second time: nothing is chosen, and replacing asks.
  await to.app()
  await to.page.screenshot({ path: test.info().outputPath('app.png') })
  await to.panel()
  const again = to.page.waitForEvent('filechooser')
  await to.page.getByRole('button', { name: 'Bring songs back…' }).click()
  await (await again).setFiles(path)
  await expect(to.page.locator('#backup li input:checked')).toHaveCount(0)
  const row = to.page.locator('#backup li', { hasText: 'Song 3' })
  await row.getByRole('checkbox').check()
  await row.getByRole('combobox').selectOption('Replace the one here')
  await to.page.getByRole('button', { name: 'Bring back', exact: true }).click()
  await to.page.getByRole('button', { name: 'Yes, replace 1 song' }).click()
  await expect(to.page.locator('#backup [data-status]')).toContainText('Brought back 1 of 1 songs')
  expect((await to.songs()).filter(({ audio }) => audio.length)).toEqual(before)
  await Promise.all([from.context.close(), to.context.close()])
})

test('with a save dialog the backup goes straight into the chosen file, and Cancel leaves the old one', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium has the save dialog')
  const user = await visitor(browser)
  await user.context.addInitScript(() => {
    // Stands for the dialog. Writing is slow while `slow` is set, so that there is time to cancel.
    globalThis.showSaveFilePicker = async () => {
      const file = await (await navigator.storage.getDirectory()).getFileHandle('chosen.bloodbackup', { create: true })
      const { createWritable } = file
      file.createWritable = async () => {
        const writable = await createWritable.call(file)
        const { write } = writable
        writable.write = async (data) => {
          if (globalThis.slow) await new Promise((resolve) => setTimeout(resolve, 100))
          return write.call(writable, data)
        }
        return writable
      }
      return file
    }
  })
  await fill(user, 3, 1)
  await user.app()
  await user.page.screenshot({ path: test.info().outputPath('song.png') })
  await user.panel()
  const chosen = () => user.page.evaluate(async () => {
    const file = await (await (await navigator.storage.getDirectory()).getFileHandle('chosen.bloodbackup')).getFile()
    const { readBackup } = await import('/backup.js')
    const { made, complete, songs } = await readBackup(file)
    return { made, complete, songs: songs.length }
  })
  const start = user.page.getByRole('button', { name: 'Back up', exact: true })
  const said = user.page.locator('#backup [data-status]')
  await start.click()
  await expect(said).toContainText('Backed up 3 of 3 songs.')
  const first = await chosen()
  expect(first).toMatchObject({ complete: true, songs: 3 })
  await user.page.evaluate(() => (globalThis.slow = true))
  await start.click()
  await user.page.getByRole('button', { name: 'Cancel' }).click()
  await expect(said).toContainText('Stopped', { timeout: 20_000 })
  expect(await chosen()).toEqual(first)
  expect(user.errors).toEqual([])
  await user.context.close()
})

test('a large backup does not need its size in memory @alone', async ({ browser, browserName }) => {
  const wanted = Number(process.env.BACKUP_GB)
  test.skip(!wanted || browserName !== 'chromium' || process.platform !== 'linux', 'only with BACKUP_GB')
  test.setTimeout(900_000)
  const user = await visitor(browser, test.info().outputPath('profile'))
  // A song of 240 seconds has 85 MB of audio.
  const count = Math.ceil((wanted * 1e9) / (240 * 44100 * 8))
  await fill(user, count, 240)
  await user.app()
  await user.panel()
  /** All memory of the browser that is its own. */
  const used = () => execFileSync('ps', ['-eo', 'rss,args'], { encoding: 'utf8' }).split('\n').filter((line) => /chrom.*--type=|headless_shell/.test(line)).reduce((sum, line) => sum + parseInt(line), 0) / 1000
  const before = used()
  let most = 0
  const timer = setInterval(() => (most = Math.max(most, used())), 200)
  const files = []
  user.page.on('download', (file) => files.push(file))
  const start = Date.now()
  await user.page.getByRole('button', { name: 'Back up', exact: true }).click()
  await expect(user.page.locator('#backup [data-status]')).toContainText(`Backed up ${count} of`, { timeout: 600_000 })
  clearInterval(timer)
  const sizes = []
  for (const file of files) sizes.push(statSync(await file.path()).size)
  console.log(`${count} songs, files of ${sizes.map((size) => (size / 1e9).toFixed(2)).join(' + ')} GB in ${((Date.now() - start) / 1000).toFixed(0)} s; memory ${before.toFixed(0)} MB before, at most ${most.toFixed(0)} MB`)
  expect(sizes.reduce((a, b) => a + b, 0)).toBeGreaterThan(wanted * 1e9)
  expect(most - before).toBeLessThan(800)
  await user.context.close()
})
