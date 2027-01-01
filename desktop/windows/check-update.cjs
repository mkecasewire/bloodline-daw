// Compares latest.yml and the blockmap with the setup file beside them. Signing or changing the setup after electron-builder made them
// would show here. Needs the packages of npm ci.
// Usage: node windows/check-update.cjs <folder>
const { createHash } = require('node:crypto')
const { existsSync, readFileSync } = require('node:fs')
const { join } = require('node:path')
const { gunzipSync } = require('node:zlib')
// electron-builder makes the sums in the blockmap with this package too. Node has no BLAKE2b of 18 bytes.
const { blake2b } = require('@noble/hashes/blake2.js')

// The blocks must be the whole setup, one after another.
function checkBlockmap(file, setup) {
  if (!existsSync(file)) throw Error(`Missing ${file}`)
  let map
  try { map = JSON.parse(gunzipSync(readFileSync(file))) } catch (error) { throw Error(`Cannot read the blockmap: ${error.message}`) }
  const [blocks, ...more] = map?.files ?? []
  if (map?.version !== '2' || more.length || blocks?.offset !== 0 || !blocks.sizes?.length || blocks.sizes.length !== blocks.checksums?.length) {
    throw Error('The blockmap has another form than expected')
  }
  let at = 0
  blocks.sizes.forEach((size, i) => {
    const block = setup.subarray(at, at + size)
    if (!(size > 0) || block.length !== size || Buffer.from(blake2b(block, { dkLen: 18 })).toString('base64') !== blocks.checksums[i]) {
      throw Error(`The blockmap does not fit the setup at byte ${at}`)
    }
    at += size
  })
  if (at !== setup.length) throw Error(`The blockmap ends at byte ${at} of ${setup.length}`)
}

function checkUpdate(folder, version) {
  const name = `Bloodline-Setup-${version}.exe`
  const setup = readFileSync(join(folder, name))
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
  checkBlockmap(join(folder, name + '.blockmap'), setup)
  return name
}

module.exports = { checkUpdate }
if (require.main === module) console.log(`latest.yml and the blockmap fit ${checkUpdate(process.argv[2], require('../package.json').version)}`)
