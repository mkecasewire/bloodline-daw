// Builds the WebAssembly modules and collects the site in dist/.
// Usage: node tools/build.mjs [engine|app]
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { delimiter, join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const PACKAGES = ['engine', 'app', 'lab', 'listen']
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

/** List only this build's files. dist/ can also contain leftovers from earlier builds. */
export function collectSite(folder) {
  const web = join(folder, 'web')
  const dist = join(folder, 'dist')
  const paths = PACKAGES.map((name) => name + '.wasm')
  for (const path of readdirSync(web, { recursive: true })) {
    const file = path.split(sep).join('/')
    if (file === 'sw.js' || file.endsWith('.test.mjs') || file === 'package.json') continue
    if (!statSync(join(web, path)).isFile()) continue
    cpSync(join(web, path), join(dist, path))
    paths.push(file)
  }

  if (existsSync(join(folder, 'player'))) {
    for (const name of ['index.html', 'style.css', 'player.js', 'sound.js', 'source.js']) {
      cpSync(join(folder, 'player', name), join(dist, 'player', name))
      paths.push('player/' + name)
    }
  }

  // A clean, single-package build cannot be installed as a complete app.
  if (!paths.every((file) => existsSync(join(dist, file)))) return
  const files = {}
  for (const file of paths.sort()) {
    const url = file.split('/').map(encodeURIComponent).join('/')
    files[url] = 'sha256-' + hash(readFileSync(join(dist, file))).digest('base64')
  }
  // Include the worker itself so changes to its update logic also get a new cache.
  const worker = readFileSync(join(web, 'sw.js'), 'utf8')
  const version = hash(worker).update(JSON.stringify(files)).digest('hex')
  writeFileSync(join(dist, 'sw.js'), `const build = ${JSON.stringify({ version, files })}\n${worker}`)
}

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
    const args = ['build', name, '--cdylib', '--target', 'wasm32-unknown-unknown', '-o', out]
    const { error, status } = spawnSync('blood', args, { cwd: root, env, stdio: 'inherit' })
    if (error?.code === 'ENOENT') stop('blood was not found on PATH. Install Blood 0.0.24.')
    if (error) stop(`blood could not be started: ${error.message}`)
    if (status !== 0) stop(`Building ${name} failed.`)
    console.log(`${out}: ${Math.round(statSync(join(root, out)).size / 1024)} KB`)
  }

  collectSite(root)
  console.log('The site is ready in dist/. Run: node tools/serve.mjs')
}
