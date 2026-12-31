// Compares latest.yml with the setup file beside it. Signing or changing the setup after electron-builder made them would show here.
// Usage: node windows/check-update.cjs <folder>
const { createHash } = require('node:crypto')
const { existsSync, readFileSync } = require('node:fs')
const { join } = require('node:path')

function checkUpdate(folder, version) {
  const name = `Bloodline-Setup-${version}.exe`
  const setup = readFileSync(join(folder, name))
  if (!existsSync(join(folder, name + '.blockmap'))) throw Error(`Missing ${name}.blockmap`)
  const text = readFileSync(join(folder, 'latest.yml'), 'utf8')
  const all = key => [...text.matchAll(new RegExp(`^[ -]*${key}: *['"]?(.*?)['"]?\\r?$`, 'gm'))].map(found => found[1])
  const expect = (key, value) => {
    const found = all(key)
    if (!found.length || found.some(one => one !== value)) throw Error(`latest.yml has ${key} ${found.join(', ') || 'missing'} instead of ${value}`)
  }
  expect('version', version)
  expect('url', name)
  expect('path', name)
  expect('size', String(setup.length))
  expect('sha512', createHash('sha512').update(setup).digest('base64'))
  return name
}

module.exports = { checkUpdate }
if (require.main === module) console.log(`latest.yml fits ${checkUpdate(process.argv[2], require('../package.json').version)}`)
