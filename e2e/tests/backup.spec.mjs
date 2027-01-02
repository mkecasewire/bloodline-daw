// Backs up all songs of the built app and brings them back in an empty browser. BACKUP_GB=2 also makes a large one and
// measures the memory of the browser, which takes a few minutes and several times as much disk space.
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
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
    async songList() {
      await press('Project menu')
      await press('Project')
      await page.waitForTimeout(150)
      await press('Songs…')
      await page.locator('button[aria-label="New project"]').first().waitFor({ state: 'attached' })
    },
    async versionList() {
      await press('Project menu')
      await press('Project')
      await page.waitForTimeout(150)
      await press('Earlier versions…')
      await page.locator('button[aria-label="What changed"]').first().waitFor({ state: 'attached' })
    },
    /** Every version of every song that has a name or is older than an hour: its name, time, tempo and audio as checksums. */
    async versions() {
      await page.goto(`${address}/blank`)
      return page.evaluate(async () => {
        const { openStore } = await import('/store.js')
        const { createFlacStorage } = await import('/flac-storage.js')
        const { loadEngine } = await import('/audio.js')
        const store = await openStore(() => {}, Date.now, undefined, { flac: createFlacStorage(loadEngine) })
        const all = {}
        for (const { id, name } of await store.songs()) {
          for (const { name: called, time, json, links } of await store.versionsOf(id)) {
            if (!called && Date.now() - time < 3600_000) continue
            const samples = await store.audio(links.values())
            const audio = []
            for (const [sample, key] of links) {
              const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', samples.get(key).channels[0]))
              audio.push([sample, sum.slice(0, 8).join('.')])
            }
            ;(all[name] ??= []).push({ called, time, bpm: JSON.parse(new TextDecoder().decode(json)).project.bpm, audio })
          }
        }
        return all
      })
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

test('a backup is checked without changing anything, and one song of it comes in alone', async ({ browser }) => {
  const user = await visitor(browser)
  await fill(user, 3, 2)
  const before = await user.songs()
  await user.app()
  await user.panel()
  const { page } = user
  const button = (name) => page.locator('#backup').getByRole('button', { name, exact: true })
  const status = page.locator('#backup [data-status]')
  const choose = async (name, path) => {
    const chooser = page.waitForEvent('filechooser')
    await button(name).click()
    await (await chooser).setFiles(path)
  }
  const waiting = page.waitForEvent('download')
  await button('Back up').click()
  const path = test.info().outputPath('all.bloodbackup')
  await (await waiting).saveAs(path)
  await expect(page.locator('#backup')).toContainText('choose the file that was just saved')
  await page.screenshot({ path: test.info().outputPath('saved.png') })
  await choose('Check this backup…', path)
  await expect(status).toContainText('Everything was read and can be opened: 3 songs.')
  await expect(page.locator('#backup li', { hasText: 'Complete' })).toHaveCount(3)
  await page.screenshot({ path: test.info().outputPath('good.png') })
  expect(await user.songs()).toEqual(before)

  // One byte of the audio of Song 2 changes, and the end is cut off.
  const bytes = readFileSync(path)
  const song = [1, 2, 3].find((n) => bytes.subarray(bytes.indexOf(`songs/${n}.json`)).subarray(512, 700).toString().includes('Song 2'))
  bytes[bytes.indexOf(`songs/${song}.bloodline`) + 100_000] ^= 1
  const bad = test.info().outputPath('bad.bloodbackup')
  writeFileSync(bad, bytes.subarray(0, bytes.length - 3000))
  await user.app()
  await user.panel()
  await choose('Check a backup…', bad)
  await expect(status).toContainText(/of 3 songs (has|have) a fault/)
  const row = page.locator('#backup li', { hasText: 'Song 2' })
  await expect(row).toContainText('Damaged recordings: “tone')
  await expect(row.getByRole('button')).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('bad.png') })

  await button('Back').click()
  await choose('Check a backup…', path)
  await button('Bring in Song 2').click()
  await expect(status).toContainText('Brought back 1 of 1 songs')
  await expect(page.locator('#backup li')).toHaveCount(3)
  await page.screenshot({ path: test.info().outputPath('brought.png') })
  const second = before.find(({ name }) => name === 'Song 2')
  const after = await user.songs()
  expect(after.filter(({ name }) => name === 'Song 2')).toEqual([second, second])
  expect(after.filter(({ name }) => name !== 'Song 2')).toEqual(before.filter(({ name }) => name !== 'Song 2'))
  expect(user.errors).toEqual([])
  await user.context.close()
})

/** Gives the open song two versions of 40 days ago with other tempos, one of them with other audio under the same id. */
async function addVersions(user) {
  await user.page.goto(`${address}/blank`)
  await user.page.evaluate(async () => {
    const { openStore } = await import('/store.js')
    const { createFlacStorage } = await import('/flac-storage.js')
    const { loadEngine } = await import('/audio.js')
    const store = await openStore(() => {}, Date.now, undefined, { flac: createFlacStorage(loadEngine) })
    const { json, samples } = await store.wholeSong(store.song())
    const at = (bpm) => {
      const saved = JSON.parse(new TextDecoder().decode(json))
      saved.project.bpm = bpm
      return new TextEncoder().encode(JSON.stringify(saved))
    }
    const [id] = samples.keys()
    const time = Date.now() - 40 * 86_400_000
    await store.addVersion({ time, name: '', json: at(90), samples: new Map(), shared: [[id, 0, id]] })
    for (const { channels } of samples.values()) for (const channel of channels) for (let i = 0; i < channel.length; i += 50) channel[i] = 0.25
    await store.addVersion({ time: time - 1000, name: '', json: at(70), samples, shared: [] })
  })
}

test('versions are named, compared, copied, backed up and brought back, with their sound', async ({ browser }) => {
  const from = await visitor(browser)
  await fill(from, 1, 2)
  await addVersions(from)
  await from.app()
  await from.versionList()
  // Only the newest day is open.
  await from.page.getByRole('button', { name: /^\d+\/\d+\/\d+$/ }).click({ force: true })
  await expect(from.page.locator('button[aria-label="Name…"]')).toHaveCount(3)
  // The oldest is the last in the list.
  await from.page.locator('button[aria-label="Name…"]').last().click({ force: true })
  await from.page.getByRole('textbox', { name: 'Name of the version' }).fill('Slow one')
  await from.press('Save name')
  await expect(from.page.locator('button[aria-label="Rename…"]')).toHaveCount(1)
  await from.page.screenshot({ path: test.info().outputPath('versions.png') })
  await from.page.locator('button[aria-label="What changed"]').last().click({ force: true })
  await from.page.locator('button[aria-label="Back to the list"]').waitFor({ state: 'attached' })
  await from.page.screenshot({ path: test.info().outputPath('compared.png') })
  await from.press('Close')
  await from.songList()
  await from.press('Copy')
  await expect(from.page.locator('button[aria-label="Open"]')).toHaveCount(1)
  await from.page.screenshot({ path: test.info().outputPath('songs.png') })
  const before = await from.versions()
  const [first, second] = Object.keys(before).sort()
  expect(second).toBe(`${first} copy`)
  expect(before[first].map(({ called, bpm }) => [called, bpm])).toEqual([['', 90], ['Slow one', 70]])
  expect(before[first][0].audio).not.toEqual(before[first][1].audio)
  expect(before[second]).toEqual(before[first])

  await from.app()
  await from.panel()
  const tick = from.page.getByRole('checkbox', { name: 'Earlier versions of the songs' })
  await expect(from.page.locator('#backup')).toContainText('versions, which add')
  // They have audio of their own here, which is more than a tenth.
  await expect(tick).not.toBeChecked()
  await tick.check()
  await from.page.screenshot({ path: test.info().outputPath('panel.png') })
  const waiting = from.page.waitForEvent('download')
  await from.page.getByRole('button', { name: 'Back up', exact: true }).click()
  const path = test.info().outputPath('all.bloodbackup')
  await (await waiting).saveAs(path)
  await expect(from.page.locator('#backup [data-status]')).toContainText('earlier versions are in it')

  const to = await visitor(browser)
  await to.app()
  await to.panel()
  const chooser = to.page.waitForEvent('filechooser')
  await to.page.getByRole('button', { name: 'Bring songs back…' }).click()
  await (await chooser).setFiles(path)
  await expect(to.page.locator('#backup li').first()).toContainText('earlier versions')
  await to.page.screenshot({ path: test.info().outputPath('choose.png') })
  await to.page.getByRole('button', { name: 'Bring back', exact: true }).click()
  await expect(to.page.locator('#backup [data-status]')).toHaveText('Brought back 2 of 2 songs. Find them under Songs… in the project menu.')
  expect(await to.versions()).toEqual(before)

  // Opened, one of them plays with the audio it had, also after the song that it was copied from is gone.
  await to.app()
  await to.songList()
  await to.page.locator('button[aria-label="Open"]').first().click({ force: true })
  await expect(to.page.locator('button[aria-label="New project"]')).toHaveCount(0)
  await to.songList()
  for (let left = await to.page.locator('button[aria-label="Delete…"]').count(); left; left--) {
    await to.press('Delete…')
    await to.press('Delete song')
    await expect(to.page.locator('button[aria-label="Delete…"]')).toHaveCount(left - 1)
  }
  await to.press('Close')
  await to.versionList()
  await to.page.getByRole('button', { name: /^\d+\/\d+\/\d+$/ }).click({ force: true })
  // The named one stands over the other of its day.
  await expect(to.page.locator('button[aria-label="Rename…"]')).toHaveCount(1)
  await to.page.locator('button[aria-label="Restore"]').nth(-2).click({ force: true })
  await expect(to.page.locator('button[aria-label="Restore"]')).toHaveCount(0)
  await to.press('Play (Space)')
  await expect(to.page.locator('button[aria-label^="Stop"], button[aria-label^="Pause"]').first()).toBeAttached()
  await to.page.waitForTimeout(500)
  await to.page.screenshot({ path: test.info().outputPath('restored.png') })
  const [song] = await to.songs()
  expect(song.project.project.bpm).toBe(70)
  expect(song.missing).toBe(0)
  const [[id, , , sum]] = song.audio
  const [[sample, short]] = before[first][1].audio
  expect(id).toBe(sample)
  expect(sum.slice(0, 16).match(/../g).map((x) => parseInt(x, 16)).join('.')).toBe(short)
  expect([...from.errors, ...to.errors]).toEqual([])
  await Promise.all([from.context.close(), to.context.close()])
})

test('a disk that fills up between the versions keeps the song that was to be replaced', async ({ browser }) => {
  const user = await visitor(browser)
  await fill(user, 1, 2)
  await addVersions(user)
  await user.app()
  await user.panel()
  await expect(user.page.locator('#backup')).toContainText('versions, which add')
  await user.page.getByRole('checkbox', { name: 'Earlier versions of the songs' }).check()
  const waiting = user.page.waitForEvent('download')
  await user.page.getByRole('button', { name: 'Back up', exact: true }).click()
  const path = test.info().outputPath('all.bloodbackup')
  await (await waiting).saveAs(path)
  await expect(user.page.locator('#backup [data-status]')).toContainText('Backed up 1 of 1 songs')
  const chooser = user.page.waitForEvent('filechooser')
  await user.page.getByRole('button', { name: 'Bring songs back…' }).click()
  await (await chooser).setFiles(path)
  const row = user.page.locator('#backup li')
  const count = Number((await row.textContent()).match(/(\d+) earlier versions/)[1])
  await row.getByRole('checkbox').check()
  await row.getByRole('combobox').selectOption('Replace the one here')
  // The refusal is simulated, so that it always comes at the last version, after its audio; the rest is real.
  await user.page.evaluate((at) => {
    const { put } = IDBObjectStore.prototype
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args)
      if (this.name === 'versions' && --at <= 0) {
        Object.defineProperty(this.transaction, 'error', { value: new DOMException('full', 'QuotaExceededError') })
        request.onsuccess = () => this.transaction.abort()
      }
      return request
    }
  }, count)
  await user.page.getByRole('button', { name: 'Bring back', exact: true }).click()
  await user.page.getByRole('button', { name: 'Yes, replace 1 song' }).click()
  const said = user.page.locator('#backup [data-status]')
  await expect(said).toContainText('earlier versions: the browser has no storage space left for this site.')
  await expect(said).toContainText(`only ${count - 1} of its ${count}`)
  await expect(said).toContainText('is still there')
  await user.page.screenshot({ path: test.info().outputPath('full.png') })
  const all = await user.songs()
  expect(all.length).toBe(2)
  expect(all[0].audio).toEqual(all[1].audio)
  expect(all.map(({ missing }) => missing)).toEqual([0, 0])
  // Both old ones of the song that stays, and of the one that came the newer.
  expect(Object.values(await user.versions()).flat().map(({ bpm }) => bpm).sort()).toEqual([70, 90, 90])
  expect(user.errors).toEqual([])
  await user.context.close()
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
