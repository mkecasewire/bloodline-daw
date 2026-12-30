// Builds the WebAssembly modules and collects the site in dist/.
// Usage: node tools/build.mjs [engine|app]
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGES = ['engine', 'app']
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

// package.json only tells Node that these files are modules.
const shipped = (path) => !path.endsWith('.test.mjs') && !path.endsWith('package.json')
cpSync(join(root, 'web'), join(root, 'dist'), { recursive: true, filter: shipped })
console.log('The site is ready in dist/. Run: node tools/serve.mjs')
