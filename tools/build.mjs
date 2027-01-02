// Builds the WebAssembly modules and collects the site in dist/.
// Usage: node tools/build.mjs [engine|app]
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { delimiter, join, posix, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { linkRooms } from '../convolve/room_data.mjs'
import { buildKey, keepBuild, takeBuild } from './saved_builds.mjs'

export const PACKAGES = ['engine', 'app', 'lab', 'listen', 'edits', 'master', 'play', 'process', 'repair', 'spectro', 'advice', 'stretch', 'tune', 'beats', 'reference', 'align', 'ride', 'voice', 'mp3', 'sections', 'alike', 'unmix', 'speechband', 'families']
// What only some songs need. Browsers fetch it when one does, and keep it from then on.
const LATE = ['families.wasm']
const root = fileURLToPath(new URL('..', import.meta.url))

function stop(message) {
  console.error(message)
  process.exit(1)
}

/** The tool named by the environment, else from PATH, else from LLVM's usual Windows folder. */
function findTool(name, variable) {
  if (process.env[variable]) {
    if (!existsSync(process.env[variable])) stop(`${variable} names a missing file: ${process.env[variable]}`)
    return process.env[variable]
  }
  const file = process.platform === 'win32' ? `${name}.exe` : name
  const folders = [...(process.env.PATH ?? '').split(delimiter), 'C:/Program Files/LLVM/bin']
  const found = folders.filter(Boolean).map((folder) => join(folder, file)).find(existsSync)
  return found ?? stop(`${name} was not found. Install LLVM 16 or newer, or set ${variable} to its full path.`)
}

const hash = (bytes) => createHash('sha256').update(bytes)

const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

// Only the Markdown used by docs/guide. Never pass markup or arbitrary URL schemes through.
function guidePage(folder, file, pages, definitions) {
  function invalid(text) {
    throw Error(`${file}: unsupported guide markup or link: ${text}`)
  }

  function plain(text) {
    if (/[*_~`\\<>[\]|#]/.test(text) || !text.trim()) invalid(text)
    return escape(text)
  }

  function inline(text) {
    if (text.includes('![')) invalid(text)
    const token = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^[\]]+)\]\(([^()\s]+)\)|([^*_~`\\<>[\]|#]+)/y
    let html = ''
    while (token.lastIndex < text.length) {
      const match = token.exec(text)
      if (!match) invalid(text)
      const [, strong, code, label, href, words] = match
      if (words) html += escape(words)
      else if (strong) html += `<strong>${plain(strong)}</strong>`
      else if (code) html += `<code>${escape(code)}</code>`
      else if (pages.includes(href)) html += `<a href="#guide-${href.slice(0, -3)}">${plain(label)}</a>`
      else if (definitions.has(href)) html += `<a href="#guide-words" data-heading="${definitions.get(href)}">${inline(label)}</a>`
      // Runs the command of this name in the app. tools/guide.test.mjs checks that there is one.
      else if (href === 'app') html += `<button type="button" class="command">${plain(label)}</button>`
      else if (/^https?:\/\/[^<>"\\]+$/.test(href) && URL.canParse(href)) {
        html += `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${plain(label)}</a>`
      } else invalid(href)
    }
    return html
  }

  function block(text, index) {
    const heading = /^(#{1,2}) (.+)$/.exec(text)
    if (index === 0) {
      if (heading?.[1] !== '#') invalid(text)
      return `<h1>${plain(heading[2])}</h1>`
    }
    if (heading?.[1] === '##') return `<h2>${plain(heading[2])}</h2>`

    const image = /^!\[([^[\]\n]+)\]\(([a-zA-Z0-9-]+\.png)\)$/.exec(text)
    if (image) {
      const png = readFileSync(join(folder, image[2]))
      if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') invalid(image[2])
      return `<img alt="${plain(image[1])}" src="data:image/png;base64,${png.toString('base64')}">`
    }

    const lines = text.split('\n')
    if (text.startsWith('|')) {
      const [header, rule, ...rows] = lines
      if (rule !== '| --- | --- |' || !rows.length) invalid(text)
      function row(line, tag) {
        const cells = /^\| ([^|]+) \| ([^|]+) \|$/.exec(line)
        if (!cells) invalid(line)
        // Separate words in the row's textContent for search.
        return '<tr>' + cells.slice(1).map(c => `<${tag}>${inline(c)}</${tag}>`).join(' ') + '</tr>'
      }
      return `<table><thead>${row(header, 'th')}</thead><tbody>${rows.map(r => row(r, 'td')).join('')}</tbody></table>`
    }

    if (lines.some(line => /\s$/.test(line))) invalid(text)
    const unsupported = /^(?:\s|[-+=]|\d+[.)] )/
    const ordered = text.startsWith('1. ')
    if (ordered || text.startsWith('- ')) {
      const tag = ordered ? 'ol' : 'ul'
      const items = []
      for (const line of lines) {
        const marker = ordered ? `${items.length + 1}. ` : '- '
        const indent = ordered ? '   ' : '  '
        const start = line.startsWith(marker)
        if (!start && (!items.length || !line.startsWith(indent))) invalid(line)
        const words = line.slice(start ? marker.length : indent.length)
        if (unsupported.test(words)) invalid(line)
        if (start) items.push(words)
        else items[items.length - 1] += ' ' + words
      }
      return `<${tag}>${items.map(item => `<li>${inline(item)}</li>`).join('')}</${tag}>`
    }
    if (lines.some(line => unsupported.test(line))) invalid(text)
    return `<p>${inline(lines.join(' '))}</p>`
  }

  if (!/^[a-zA-Z0-9-]+\.md$/.test(file)) invalid(file)
  const text = readFileSync(join(folder, file), 'utf8').replaceAll('\r\n', '\n').replace(/\n+$/, '')
  return `<article id="guide-${file.slice(0, -3)}" hidden>${text.split(/\n{2,}/).map(block).join('\n')}</article>`
}

function guidePages(folder, dist) {
  const others = readdirSync(folder).filter(file => file.endsWith('.md') && file !== 'README.md')
  const pages = ['README.md', ...others.sort()]
  // Markdown links name a word. The app opens a guide heading by number, counting from one.
  const definitions = new Map()
  if (pages.includes('words.md')) {
    const words = readFileSync(join(folder, 'words.md'), 'utf8')
    for (const [, title] of words.matchAll(/^## (.+)$/gm)) {
      const href = 'words.md#' + title.toLowerCase().replaceAll(' ', '-')
      if (definitions.has(href)) throw Error('words.md: duplicate heading ' + title)
      definitions.set(href, definitions.size + 1)
    }
  }
  // Only the news titles are needed at startup. Keep their article in the
  // page. The rest, including the pictures, belongs in the offline cache.
  const news = pages.includes('new.md') ? guidePage(folder, 'new.md', pages, definitions) : ''
  const library = pages.filter(file => file !== 'new.md').map(file => guidePage(folder, file, pages, definitions)).join('\n')
  writeFileSync(join(dist, 'guide.html'), library)
  return `<template id="guide-link" data-integrity="sha256-${hash(library).digest('base64')}"></template>${news}`
}

/** What besides the code decides the result: the compilers and Blood's own settings. */
function compilers({ BLOOD_CC, BLOOD_WASM_LD, ...env }) {
  const versions = ['blood', BLOOD_CC, BLOOD_WASM_LD].map((tool) => {
    const { status, stdout } = spawnSync(tool, ['--version'], { cwd: root, encoding: 'utf8' })
    if (status !== 0) throw Error(`${tool} does not tell its version`)
    // The first line of clang and lld. The others name folders.
    return stdout.split('\n')[0]
  })
  const settings = Object.entries(env).filter(([name]) => name.startsWith('BLOOD_')).sort()
  return JSON.stringify([process.platform, process.arch, versions, settings])
}

/** Saved builds only save time, so a folder that cannot be used stops nothing. */
function attempt(work) {
  try {
    return work()
  } catch (error) {
    console.warn(`Saved builds are not used: ${error.message}`)
  }
}

/** Lets the scripts written in the page itself run, and no others. Browsers hash them with plain line ends. */
export function allowInlineScripts(html) {
  const hashes = [...html.replaceAll('\r\n', '\n').matchAll(/<script(?: type="importmap")?>(.*?)<\/script>/gs)]
    .map(([, code]) => `'sha256-${hash(code).digest('base64')}'`)
  return html.replace("'inline-scripts'", () => hashes.join(' '))
}

/** The scripts that `start` imports, all of them, and those that they load later. Comments and strings may not look like either. */
export function scriptsOf(read, start) {
  const now = new Set(), later = new Set()
  function follow(file, into) {
    if (now.has(file) || into.has(file)) return
    into.add(file)
    const code = read(file)
    const at = (path) => posix.join(posix.dirname(file), path)
    for (const [, path] of code.matchAll(/^(?:import|export)\s[^'";]*?from '(\.[^']+)'/gm)) follow(at(path), into)
    for (const [, path] of code.matchAll(/\bimport\('(\.[^']+)'\)/g)) waiting.push(at(path))
  }
  const waiting = []
  follow(start, now)
  while (waiting.length) follow(waiting.pop(), later)
  return { now: [...now], later: [...later].filter((file) => !now.has(file)) }
}

/**
 * Has the browser ask for all scripts of the first picture at once, instead of finding them one in another. Those that come later
 * get their hashes, so that a page never runs one of a newer version that was published since it was opened.
 */
function announceScripts(web) {
  const read = (file) => readFileSync(join(web, file), 'utf8')
  const { now, later } = scriptsOf(read, 'main.js')
  const integrity = Object.fromEntries(later.sort().map((file) => ['./' + file, 'sha256-' + hash(readFileSync(join(web, file))).digest('base64')]))
  const links = now.filter((file) => file !== 'main.js').map((file) => `<link rel="modulepreload" href="${file}">`)
  return [`<script type="importmap">${JSON.stringify({ integrity })}</script>`, ...links].join('\n')
}

/** List only this build's files. dist/ can also contain leftovers from earlier builds. */
export function collectSite(folder) {
  const web = join(folder, 'web')
  const dist = join(folder, 'dist')
  const paths = PACKAGES.map((name) => name + '.wasm')
  for (const path of readdirSync(web, { recursive: true })) {
    const file = path.split(sep).join('/')
    if (file === 'sw.js' || file.endsWith('.test.mjs') || file === 'package.json') continue
    if (!statSync(join(web, path)).isFile()) continue
    if (file === 'index.html') {
      const html = readFileSync(join(web, path), 'utf8').replace('<!-- scripts -->', () => announceScripts(web))
      writeFileSync(join(dist, path), allowInlineScripts(html).replace('<!-- guide-pages -->', () => {
        paths.push('guide.html')
        return guidePages(join(folder, 'docs', 'guide'), dist)
      }))
    } else cpSync(join(web, path), join(dist, path))
    paths.push(file)
  }

  if (existsSync(join(folder, 'player'))) {
    for (const name of ['index.html', 'style.css', 'player.js', 'sound.js', 'source.js']) {
      cpSync(join(folder, 'player', name), join(dist, 'player', name))
      paths.push('player/' + name)
    }
  }

  // The licence goes wherever the sounds go. `.txt` has browsers show it.
  if (existsSync(join(folder, 'speechband'))) {
    cpSync(join(folder, 'speechband', 'NOTICE'), join(dist, 'speechband', 'NOTICE.txt'))
    paths.push('speechband/NOTICE.txt')
  }
  if (existsSync(join(folder, 'bloodsynth'))) {
    cpSync(join(folder, 'bloodsynth', 'LICENSE'), join(dist, 'bloodsynth', 'LICENSE.txt'))
    paths.push('bloodsynth/LICENSE.txt')
  }
  if (existsSync(join(folder, 'bloodsound'))) {
    for (const file of ['LICENSE', 'NOTICE', 'THIRD-PARTY-NOTICES.md']) {
      const to = 'bloodsound/' + file.replace(/\.md$/, '') + '.txt'
      cpSync(join(folder, 'bloodsound', file), join(dist, to))
      paths.push(to)
    }
  }
  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }

  if (existsSync(join(folder, 'drip'))) {
    for (const [from, to] of [['LICENSE', 'LICENSE.txt'], ['LICENSE-Apache-2.0.txt', 'LICENSE-Apache-2.0.txt'], ['NOTICE', 'NOTICE.txt']]) {
      cpSync(join(folder, 'drip', from), join(dist, 'drip', to))
      paths.push('drip/' + to)
    }
  }
  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }

  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }
  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }
  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }
  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }
  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }
  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }
  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }
  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }
  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }
  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }
  if (existsSync(join(folder, 'poraui'))) {
    for (const file of ['LICENSE', 'NOTICE']) {
      cpSync(join(folder, 'poraui', file), join(dist, 'poraui', file + '.txt'))
      paths.push('poraui/' + file + '.txt')
    }
  }

  if (existsSync(join(folder, 'bloodsound'))) {
    const files = ['NOTICE', 'LICENSE', 'THIRD-PARTY-NOTICES.md']
    const notice = files.map(file => readFileSync(join(folder, 'bloodsound', file), 'utf8')).join('\n\n')
    mkdirSync(join(dist, 'bloodsound'), { recursive: true })
    writeFileSync(join(dist, 'bloodsound/NOTICE.txt'), notice)
    paths.push('bloodsound/NOTICE.txt')
  }
  if (existsSync(join(folder, 'synthin'))) {
    cpSync(join(folder, 'synthin', 'NOTICE'), join(dist, 'synthin', 'NOTICE.txt'))
    paths.push('synthin/NOTICE.txt')
  }
  if (existsSync(join(folder, 'convolve', 'NOTICE'))) {
    cpSync(join(folder, 'convolve', 'NOTICE'), join(dist, 'convolve', 'NOTICE.txt'))
    paths.push('convolve/NOTICE.txt')
  }
  if (existsSync(join(folder, 'multisample', 'NOTICE'))) {
    for (const [from, to] of [['LICENSE-Apache-2.0.txt', 'LICENSE-Apache-2.0.txt'], ['NOTICE', 'NOTICE.txt']]) {
      cpSync(join(folder, 'multisample', from), join(dist, 'multisample', to))
      paths.push('multisample/' + to)
    }
  }

  // A clean, single-package build cannot be installed as a complete app.
  if (!paths.every((file) => existsSync(join(dist, file)))) return
  // The page tells how much of the app has come.
  const bytes = statSync(join(dist, 'app.wasm')).size
  writeFileSync(join(dist, 'index.html'), readFileSync(join(dist, 'index.html'), 'utf8').replace('href="app.wasm"', `$& data-bytes="${bytes}"`))
  // The page tells builds apart by this, also those that differ in their scripts alone.
  const page = readFileSync(join(dist, 'index.html'), 'utf8')
  const all = hash(page)
  for (const file of paths.sort()) if (file !== 'index.html') all.update(readFileSync(join(dist, file)))
  writeFileSync(join(dist, 'index.html'), page.replace('<!-- build -->', `<meta name="build" content="${all.digest('hex')}">`))
  const files = {}
  for (const file of paths) {
    const url = file.split('/').map(encodeURIComponent).join('/')
    files[url] = 'sha256-' + hash(readFileSync(join(dist, file))).digest('base64')
  }
  // Include the worker itself so changes to its update logic also get a new cache.
  const worker = readFileSync(join(web, 'sw.js'), 'utf8')
  const version = hash(worker).update(JSON.stringify(files)).digest('hex')
  writeFileSync(join(dist, 'sw.js'), `const build = ${JSON.stringify({ version, files, late: LATE })}\n${worker}`)
}

// WebAssembly's numbers of any length, and its type of `beside` in synth/family.blood: (i64, i32, f64, f64, f64) -> f64.
const leb = (n) => n > 127 ? [(n & 127) | 128, ...leb(n >>> 7)] : [n]
const DOOR = [0x60, 5, 0x7e, 0x7f, 0x7c, 0x7c, 0x7c, 1, 0x7c]

/**
 * Lets the engine call another module from deep inside, without an import. `beside` of `synth` is made to call the last place of the
 * table, which is exported as `families` and at first holds what `beside` was. Returns the module without the names of its functions.
 */
export function openDoor(bytes) {
  const fail = (why) => { throw Error(`The engine cannot be opened for the instruments of blood-sound: ${why}`) }
  function reader(from, at = 0) {
    const byte = () => from[at++]
    const number = () => {
      let n = 0
      for (let shift = 0, b = 128; b > 127; shift += 7) n |= ((b = byte()) & 127) << shift
      return n >>> 0
    }
    const take = (n) => from.subarray(at, (at += n))
    return { byte, number, take, rest: () => from.subarray(at), name: () => take(number()).toString(), more: () => at < from.length }
  }
  const sections = []
  const all = reader(bytes)
  for (all.take(8); all.more();) {
    const [id, body] = [all.byte(), all.take(all.number())]
    sections.push({ id, body, name: id ? '' : reader(body).name() })
  }
  const section = (id, name = '') => sections.find((s) => s.id === id && s.name === name) ?? fail(`section ${id} ${name} is missing`)
  // The entries of a section that begins with their number, and one more.
  const add = (id, ...entry) => {
    const body = reader(section(id).body)
    const count = body.number()
    section(id).body = Buffer.concat([Buffer.from(leb(count + 1)), body.rest(), ...entry.map((x) => Buffer.from(x))])
    return count
  }
  if (sections.some((s) => s.id === 2)) fail('it has imports')

  const found = []
  const names = reader(section(0, 'name').body)
  for (names.name(); names.more();) {
    const [kind, part] = [names.byte(), reader(names.take(names.number()))]
    for (let n = kind === 1 ? part.number() : 0; n > 0; n--) {
      const index = part.number()
      if (part.name().includes('_synth.beside$')) found.push(index)
    }
  }
  if (found.length !== 1) fail(`${found.length} functions are called synth.beside`)
  const [beside] = found

  const functions = reader(section(3).body)
  const type = Array.from({ length: functions.number() }, () => functions.number())[beside]
  const types = reader(section(1).body)
  for (let k = types.number(), at = 0; k > 0; k--, at++) {
    const start = types.rest()
    types.byte()
    types.take(types.number())
    types.take(types.number())
    if (at === type && Buffer.compare(start.subarray(0, start.length - types.rest().length), Buffer.from(DOOR))) fail('the compiler changed what synth.beside takes')
  }

  const tables = reader(section(4).body)
  const [count, kind, limits, places, most] = [tables.number(), tables.byte(), tables.byte(), tables.number(), tables.number()]
  if (count !== 1 || kind !== 0x70 || limits !== 1 || most !== places) fail('its table has another form')
  section(4).body = Buffer.from([1, 0x70, 1, ...leb(places + 1), ...leb(places + 1)])

  const code = reader(section(10).body)
  const bodies = Array.from({ length: code.number() }, () => code.take(code.number()))
  const was = bodies.push(bodies[beside]) - 1
  const values = DOOR[1]
  bodies[beside] = Buffer.from([0, ...Array.from({ length: values }, (_, k) => [0x20, k]).flat(), 0x41, ...signed(places), 0x11, ...leb(type), 0, 0x0b])
  section(10).body = Buffer.concat([Buffer.from(leb(bodies.length)), ...bodies.flatMap((b) => [Buffer.from(leb(b.length)), b])])
  add(3, leb(type))
  add(9, [0, 0x41, ...signed(places), 0x0b, 1, ...leb(was)])
  add(7, [8], Buffer.from('families'), [1, 0])
  return Buffer.concat([bytes.subarray(0, 8), ...sections.filter((s) => s.name !== 'name')
    .flatMap((s) => [Buffer.from([s.id, ...leb(s.body.length)]), s.body])])
}

// A positive number where WebAssembly reads a signed one, so its highest bit has to stay free.
const signed = (n) => n > 63 ? [(n & 127) | 128, ...signed(n >>> 7)] : [n]

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const only = process.argv[2]
  if (process.argv.length > 3 || (only && !PACKAGES.includes(only))) stop('Usage: node tools/build.mjs [engine|app]')

  const env = {
    ...process.env,
    BLOOD_CC: findTool('clang', 'BLOOD_CC'),
    BLOOD_WASM_LD: findTool('wasm-ld', 'BLOOD_WASM_LD'),
  }
  mkdirSync(join(root, 'dist'), { recursive: true })

  for (const name of only ? [only] : PACKAGES) {
    const out = `dist/${name}.wasm`
    const saved = process.env.BLOODLINE_BUILDS
    const key = saved && attempt(() => buildKey(root, name, compilers(env)))
    const found = key && attempt(() => takeBuild(saved, name, key))
    if (found) {
      writeFileSync(join(root, out), found)
      console.log(`${out}: ${Math.round(found.length / 1024)} KB, saved by an earlier build of the same code`)
      continue
    }
    // `--opt s` makes the app a fifth smaller, but 20 to 40% slower at drawing: see docs/speed.md.
    const opt = name === 'app' || name === 'engine' || name === 'families' ? ['--release', '--opt', '2'] : []
    const rooms = name === 'engine' || name === 'process'
    // linkRooms and openDoor find their functions by name. The last of them drops the names.
    if (rooms) opt.push('--symbols')
    const args = ['build', name, '--cdylib', '--target', 'wasm32-unknown-unknown', ...opt, '-o', out]
    const { error, status } = spawnSync('blood', args, { cwd: root, env, stdio: 'inherit' })
    if (error?.code === 'ENOENT') stop('blood was not found on PATH. Install Blood 0.0.30.')
    if (error) stop(`blood could not be started: ${error.message}`)
    if (status !== 0) stop(`Building ${name} failed.`)
    if (rooms) writeFileSync(join(root, out), linkRooms(readFileSync(join(root, out)), { keepNames: name === 'engine' }))
    if (name === 'engine') writeFileSync(join(root, out), openDoor(readFileSync(join(root, out))))
    console.log(`${out}: ${Math.round(statSync(join(root, out)).size / 1024)} KB`)
    // Not if somebody changed the code meanwhile.
    if (key) attempt(() => { if (buildKey(root, name, compilers(env)) === key) keepBuild(saved, name, key, readFileSync(join(root, out))) })
  }

  collectSite(root)
  console.log('The site is ready in dist/. Run: node tools/serve.mjs')
}
