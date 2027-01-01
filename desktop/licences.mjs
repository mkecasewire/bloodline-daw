// electron-builder afterPack. Keep the notices in the site, so About needs no access to the file system.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('../', import.meta.url))

// These name the MIT licence in package.json and have no text of it, neither in the package nor in their repository.
const WITHOUT_TEXT = ['lazy-val']

const NOTICES = fileURLToPath(new URL('notices/', import.meta.url))
// The model is fetched later, but its makers belong in the list from the beginning.
const MODEL = [
  ['Stem Fission by Meta', 'stem-fission.txt'],
  ['PupuM2D, the audio encoder of Stem Fission', 'pupum2d.txt'],
]
// ONNX Runtime comes without the text of its licence. DirectML is a part of it on Windows only.
const RUNTIME = [
  ['ONNX Runtime', 'onnxruntime.txt'],
  ['ONNX Runtime · work of others', 'onnxruntime-others.txt'],
]
const DIRECTML = [
  ['DirectML', 'directml.txt'],
  ['DirectML · work of others', 'directml-others.txt'],
]

/** On a Mac everything lies within Bloodline.app, also the notices of Electron. */
function resourcesOf(out) {
  const mac = readdirSync(out).find(name => name.endsWith('.app'))
  return mac ? join(out, mac, 'Contents/Resources') : join(out, 'resources')
}

export function licences(out, packages, root = project) {
  const resources = resourcesOf(out)
  const site = join(resources, 'site')
  const folder = join(site, 'licences')
  mkdirSync(folder, { recursive: true })
  const list = []
  function add(name, path, contents = readFileSync(path)) {
    if (!contents.toString().trim()) throw Error('Empty licence: ' + path)
    const file = 'licences/' + list.length + (path.endsWith('.html') ? '.html' : '.txt')
    writeFileSync(join(site, file), contents)
    list.push({ name, file })
  }
  add('Bloodline', join(root, 'LICENSE'))
  add('Measured rooms', join(root, 'convolve/NOTICE'))
  add('Bloodline notices', join(root, 'NOTICE'))
  add('blood-sound', join(root, 'bloodsound/LICENSE'))
  add('blood-sound notices', join(root, 'bloodsound/NOTICE'))
  add('blood-sound credits', join(root, 'bloodsound/THIRD-PARTY-NOTICES.md'))
  const beside = existsSync(join(resources, 'LICENSES.chromium.html')) ? resources : out
  add('Electron', join(beside, existsSync(join(beside, 'LICENSE.electron.txt')) ? 'LICENSE.electron.txt' : 'LICENSE'))
  add('Chromium', join(beside, 'LICENSES.chromium.html'))
  if (existsSync(join(site, 'speechband.wasm'))) add('Music from speech', join(site, 'speechband/NOTICE.txt'))
  add('Bloodsynth', join(site, 'bloodsynth/LICENSE.txt'))
  add('blood-sound', join(site, 'bloodsound/NOTICE.txt'))
  add('Drip', join(site, 'drip/LICENSE.txt'))
  add('Drip notices', join(site, 'drip/NOTICE.txt'))
  add('Apache 2.0', join(site, 'drip/LICENSE-Apache-2.0.txt'))
  for (const [name, file] of MODEL) add(name, join(NOTICES, file))

  if (['BloodlineCompanion', 'BloodlineCompanion.exe', 'Bloodline Companion.app'].some(file => existsSync(join(resources, 'companion', file)))) {
    const companion = join(root, 'companion')
    const notices = new Set(['LICENSE-clap.txt', 'LICENSE-vst3sdk.txt', ...readdirSync(companion).filter(file => /^(LICENSE|NOTICE)/i.test(file))])
    for (const file of notices) add('Companion · ' + file, join(companion, file))
  }

  // Use the installed modules, including nested dependencies. Development tools are not shipped.
  for (const path of packages.files.filter(path => /(^|\/)node_modules\/(?:@[^/]+\/)?[^/]+\/package\.json$/.test(path))) {
    const dir = path.slice(0, -'package.json'.length)
    const { name, version, author, license } = JSON.parse(packages.read(path))
    const notices = packages.files.filter(file => file.startsWith(dir) && /^(licen[sc]e|notice)([.-][^/]*)?$/i.test(file.slice(dir.length)))
    if (!notices.length && WITHOUT_TEXT.includes(name) && license === 'MIT') {
      const words = readFileSync(join(root, 'LICENSE'), 'utf8')
      add(name + ' ' + version, 'mit.txt', `${name} ${version} by ${author}. Its package.json names the MIT licence:\n\n${words.slice(words.indexOf('Permission is hereby granted'))}`)
      continue
    }
    if (!notices.length && name.startsWith('onnxruntime-') && license === 'MIT') {
      // Its two packages share one notice.
      if (name === 'onnxruntime-node') {
        const windows = packages.files.some(file => file.startsWith(dir) && file.endsWith('/DirectML.dll'))
        for (const [title, file] of windows ? [...RUNTIME, ...DIRECTML] : RUNTIME) add(title, join(NOTICES, file))
      }
      continue
    }
    if (!notices.length) throw Error('Missing licence for ' + name)
    for (const file of notices) add(name + ' ' + version + ' · ' + file.slice(dir.length), file, packages.read(file))
  }
  writeFileSync(join(folder, 'index.json'), JSON.stringify(list))
  return list
}

/** The files of an archive, all named with `/`. On Windows `extractFile` finds a file only by its name with the separators of the system. */
export const archived = (archive, { listPackage, extractFile }, native = normalize) => ({
  files: listPackage(archive, { isPack: false }).map(path => path.replaceAll('\\', '/').replace(/^\//, '')),
  read: file => extractFile(archive, native(file)),
})

export default async function afterPack({ appOutDir }) {
  const app = join(resourcesOf(appOutDir), 'app')
  if (existsSync(app + '.asar')) {
    licences(appOutDir, archived(app + '.asar', await import('@electron/asar')))
  } else {
    const files = readdirSync(app, { recursive: true }).map(path => path.replaceAll('\\', '/'))
    licences(appOutDir, { files, read: file => readFileSync(join(app, file)) })
  }
}
