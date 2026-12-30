// Run after building with node app/folders.browser.mjs.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { open } from '../tools/browser.mjs'
import { serve } from '../tools/serve.mjs'

async function until(description, read) {
  const end = Date.now() + 30000
  do {
    const value = await read()
    if (value) return value
    await delay(50)
  } while (Date.now() < end)
  throw Error('Expected ' + description)
}

async function drop(page, path) {
  const data = { items: [], files: [path], dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await page.send('Input.dispatchDragEvent', { type, x: 440, y: 153, data })
  }
}

const server = serve('dist').listen(0, '127.0.0.1')
await once(server, 'listening')
let page
try {
  page = await open('http://127.0.0.1:' + server.address().port)
  const button = (label) => page.run(`(() => {
    const r = document.querySelector(${JSON.stringify(`button[aria-label="${label}"]`)})?.getBoundingClientRect()
    return r && [r.x + r.width / 2, r.y + r.height / 2]
  })()`)
  await until('the app', () => button('Project menu'))

  // Save a real empty project. The browser profile and its files go away together.
  const folder = join(page.profile, 'Samples')
  const nested = join(folder, 'More')
  const project = join(nested, 'Empty.bloodline')
  await mkdir(nested, { recursive: true })
  await page.allowDownloads(page.profile)
  await page.press('s', 2)
  await copyFile(join(page.profile, await until('a saved project', () => page.downloads[0])), project)
  await copyFile('tools/fuzz/sample.wav', join(nested, 'Drum.wav'))
  await writeFile(join(folder, 'Broken.wav'), 'broken')

  // A project inside a dropped folder is reported alongside the unreadable files.
  await drop(page, folder)
  const report = await until('the batch report', () => page.run('document.querySelector("#error").textContent'))
  assert.match(report, /Imported 1 file\./)
  assert.match(report, /Samples\/More\/Empty\.bloodline was skipped: a project/)
  assert.match(report, /Samples\/Broken\.wav was not imported: .*damaged/)
  await page.run('document.querySelector("#dismiss").click()')
  await until('Drum in Project audio', () => button('Drum'))

  // Dropping the very same file alone must ask before discarding the imported audio.
  await drop(page, project)
  await page.click(...await until('the Open file confirmation', () => button('Open file')))
  await until('the empty project', async () => (await button('Project menu')) && !(await button('Drum')))

  // A REAPER project in a folder opens with its audio.
  const reaper = join(page.profile, 'Session')
  await mkdir(join(reaper, 'Media'), { recursive: true })
  await copyFile('tools/fuzz/sample.wav', join(reaper, 'Media', 'Take.wav'))
  await writeFile(join(reaper, 'Mix.rpp'), `<REAPER_PROJECT 0.1 "7.0" 1
  TEMPO 120 4 4
  <TRACK
    NAME "Voice"
    <ITEM
      POSITION 0
      LENGTH 0.5
      <SOURCE WAVE
        FILE "Media/Take.wav"
      >
    >
  >
>
`)
  await drop(page, reaper)
  await until('the REAPER import', () => button('Import'))
  assert.equal(await page.run('document.querySelector("#error").textContent'), '')
  assert.deepEqual(page.errors, [])
  console.log('Folder, REAPER and loose project drops passed')
} finally {
  await page?.close()
  server.close()
}
