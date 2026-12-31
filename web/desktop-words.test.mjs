import assert from 'node:assert/strict'
import { open } from '../tools/browser.mjs'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { collectSite } from '../tools/build.mjs'

test('the website keeps its words and does not need a program', async () => {
  const web = await import('./desktop.js?website')
  assert.equal(web.wording('website', 'program'), 'website')
  web.desktopGuide(null)
})

test('the installed program never asks to protect site data or warns about site quotas', async t => {
  globalThis.bloodlineDesktop = {}
  t.after(() => { delete globalThis.bloodlineDesktop })
  const { askToKeep, warnAboutSpace, whyNotStored } = await import('./song-space.js')
  assert.equal(warnAboutSpace({ usage: 99, quota: 100 }), false)
  await askToKeep({ storage: { persist: assert.fail }, settings: { get: assert.fail }, tell: assert.fail, asksPerson: false })
  assert.equal(whyNotStored({ name: 'QuotaExceededError' }), 'Bloodline has no storage space left')
})

// Exercise the real guide DOM without building or running the editor.
for (const system of ['win32', 'linux', 'darwin']) test(`the installed guide has About and ${system} help without site-only advice`, { skip: !process.env.BLOODLINE_BROWSER }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'bloodline-words-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  cpSync(new URL('../docs/guide/', import.meta.url), join(root, 'docs/guide'), { recursive: true })
  mkdirSync(join(root, 'web'))
  mkdirSync(join(root, 'dist'))
  writeFileSync(join(root, 'web/index.html'), '<main><!-- guide-pages --></main>')
  collectSite(root)
  const news = readFileSync(join(root, 'dist/index.html'), 'utf8')
  const guide = readFileSync(join(root, 'dist/guide.html'), 'utf8')
  const source = readFileSync(new URL('desktop.js', import.meta.url)).toString('base64')
  const page = await open('about:blank')
  t.after(() => page.close())
  const shown = await page.run(`(async () => {
    document.body.innerHTML = ${JSON.stringify(news + guide)}
    globalThis.bloodlineDesktop = { system: '${system}', ask: async () => ({ version: '1.0.0' }) }
    globalThis.fetch = async () => ({ ok: true, json: async () => [{ name: 'Electron', file: 'licences/0.txt' }] })
    const { desktopGuide, desktopNews } = await import('data:text/javascript;base64,${source}')
    desktopNews(document.body)
    desktopGuide(document.body)
    await new Promise(done => setTimeout(done))
    return {
      words: [...document.querySelectorAll('article')].map(x => x.textContent).join(' '),
      missing: [...document.querySelectorAll('a[href^="#guide-"]')].filter(a => !document.querySelector(a.hash)).map(a => a.hash),
      licence: document.querySelector('#guide-about a')?.textContent,
    }
  })()`)
  assert.equal(shown.licence, 'Electron')
  assert.deepEqual(shown.missing, [])
  assert.ok(shown.words.includes('AboutBloodline 1.0.0'))
  if (system === 'linux') {
    assert.ok(shown.words.includes('AppImage') && shown.words.includes('~/.local/share/Bloodline'))
    assert.equal(shown.words.match(/.{0,25}(?:Windows|%LOCALAPPDATA%).{0,25}/g), null)
  } else if (system === 'darwin') {
    assert.ok(shown.words.includes('Open Anyway') && shown.words.includes('~/Library/Application Support/Bloodline') && !shown.words.includes('AppImage'))
    assert.equal(shown.words.match(/.{0,25}(?:Windows|%LOCALAPPDATA%|Ctrl|Cmd on a Mac|Command\+|use Command).{0,25}/g), null)
    assert.ok(shown.words.includes('Cmd+K') && shown.words.includes('press Option'))
  } else {
    assert.ok(shown.words.includes('Smart App Control') && !shown.words.includes('AppImage'))
  }
  assert.equal(shown.words.match(/site data|private window|ask the browser|clear.{0,24}browser|keep this site|another tab\b/gi), null)
})
