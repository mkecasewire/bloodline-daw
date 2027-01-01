// Checks that an installed copy has the parts that it would miss only later and in silence. Needs the packages of npm ci.
// Usage: node windows/check-contents.cjs <folder resources>
const { existsSync, readFileSync } = require('node:fs')
const { join } = require('node:path')

async function checkContents(resources) {
  const { listPackage } = await import('@electron/asar')
  const program = listPackage(join(resources, 'app.asar'), { isPack: false }).map(path => path.replaceAll('\\', '/'))
  // Without these, AI stems do not trust any graphics card and take the slow processor.
  const missing = ['/unmix-probe.cjs', '/unmix-expected.cjs'].filter(path => !program.includes(path))
  if (!existsSync(join(resources, 'site/unmix.wasm'))) missing.push('site/unmix.wasm')
  const notices = JSON.parse(readFileSync(join(resources, 'site/licences/index.json'), 'utf8')).map(one => one.name)
  missing.push(...['Electron', 'Chromium', 'ONNX Runtime', 'DirectML'].filter(name => !notices.includes(name)).map(name => 'licence of ' + name))
  if (missing.length) throw Error(`The installed program lacks ${missing.join(', ')}`)
  return `${program.length} files and ${notices.length} licences`
}

checkContents(process.argv[2]).then(found => console.log('Installed:', found), error => { console.error(error.message); process.exitCode = 1 })
