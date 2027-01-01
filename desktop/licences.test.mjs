import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, win32 } from 'node:path'
import { test } from 'node:test'
import afterPack, { archived } from './licences.mjs'

test('About includes every packed notice and packing fails if any licence is missing', async t => {
  const appOutDir = mkdtempSync(join(tmpdir(), 'bloodline-pack-'))
  t.after(() => rmSync(appOutDir, { recursive: true, force: true }))
  function put(path, contents = path) {
    mkdirSync(dirname(join(appOutDir, path)), { recursive: true })
    writeFileSync(join(appOutDir, path), contents)
  }
  const updater = 'resources/app/node_modules/electron-updater/'
  put(updater + 'package.json', JSON.stringify({ name: 'electron-updater', version: '1.0.0' }))
  const runtime = 'resources/app/node_modules/onnxruntime-node/'
  put(runtime + 'package.json', JSON.stringify({ name: 'onnxruntime-node', version: '1.31.1', license: 'MIT' }))
  put(runtime + 'bin/napi-v6/win32/x64/DirectML.dll')
  put('resources/companion/BloodlineCompanion.exe')
  const files = ['LICENSE.electron.txt', 'LICENSES.chromium.html', updater + 'LICENSE',
    'resources/site/bloodsynth/LICENSE.txt', 'resources/site/bloodsound/NOTICE.txt', 'resources/site/drip/LICENSE.txt',
    'resources/site/drip/NOTICE.txt', 'resources/site/drip/LICENSE-Apache-2.0.txt']
  for (const file of files) put(file)
  await afterPack({ appOutDir })
  const site = file => readFileSync(join(appOutDir, 'resources/site', file), 'utf8')
  const list = JSON.parse(site('licences/index.json'))
  const texts = list.map(entry => site(entry.file))
  for (const file of files) assert.ok(texts.includes(file), file)
  for (const file of ['LICENSE', 'NOTICE', 'desktop/notices/stem-fission.txt', 'desktop/notices/pupum2d.txt', 'desktop/notices/onnxruntime.txt', 'desktop/notices/directml.txt', 'companion/LICENSE-clap.txt', 'companion/LICENSE-vst3sdk.txt']) {
    assert.ok(texts.includes(readFileSync(new URL('../' + file, import.meta.url), 'utf8')), file)
  }
  for (const file of files) {
    rmSync(join(appOutDir, file))
    await assert.rejects(afterPack({ appOutDir }), /ENOENT|Missing licence/)
    put(file)
  }
})

test('on a Mac the notices lie within the program, with those of the companion', async t => {
  const appOutDir = mkdtempSync(join(tmpdir(), 'bloodline-pack-mac-'))
  t.after(() => rmSync(appOutDir, { recursive: true, force: true }))
  const resources = join(appOutDir, 'Bloodline.app/Contents/Resources')
  function put(path) {
    mkdirSync(dirname(join(resources, path)), { recursive: true })
    writeFileSync(join(resources, path), path)
  }
  put('app/node_modules/lazy-val/package.json')
  writeFileSync(join(resources, 'app/node_modules/lazy-val/package.json'), JSON.stringify({ name: 'lazy-val', version: '1.0.5', author: 'A Maker', license: 'MIT' }))
  for (const file of ['LICENSE.electron.txt', 'LICENSES.chromium.html', 'site/bloodsynth/LICENSE.txt', 'site/bloodsound/NOTICE.txt', 'site/drip/LICENSE.txt',
    'site/drip/NOTICE.txt', 'site/drip/LICENSE-Apache-2.0.txt', 'companion/Bloodline Companion.app/Contents/Info.plist']) put(file)
  await afterPack({ appOutDir })
  const list = JSON.parse(readFileSync(join(resources, 'site/licences/index.json'), 'utf8'))
  const names = list.map(entry => entry.name)
  // The one module without a text of its licence gets the words that its package.json names.
  const lazy = readFileSync(join(resources, 'site', list.find(entry => entry.name === 'lazy-val 1.0.5').file), 'utf8')
  assert.match(lazy, /A Maker[^]*Permission is hereby granted/)
  assert.ok(!lazy.includes('Copyright (c)'), 'names nobody else as its maker')
  for (const name of ['Electron', 'Chromium', 'Companion · LICENSE-clap.txt', 'Companion · LICENSE-vst3sdk.txt']) assert.ok(names.includes(name), name)
})

test('an archive on Windows gives a file by the name that Windows uses', () => {
  const windows = {
    listPackage: () => ['\\node_modules', '\\node_modules\\adm-zip\\package.json'],
    extractFile: (_, file) => {
      if (file !== 'node_modules\\adm-zip\\package.json') throw Error(`"${file}" was not found in this archive`)
      return 'found'
    },
  }
  const { files, read } = archived('app.asar', windows, win32.normalize)
  assert.deepEqual(files, ['node_modules', 'node_modules/adm-zip/package.json'])
  assert.equal(read(files[1]), 'found')
})
