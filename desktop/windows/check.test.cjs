// Needs the packages of npm ci.
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { gzipSync } = require('node:zlib')
const { blake2b } = require('@noble/hashes/blake2.js')
const { checkPublisher } = require('./check-publisher.cjs')
const { checkUpdate } = require('./check-update.cjs')

function folderFor(t) {
  const folder = mkdtempSync(join(tmpdir(), 'signed-test-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

test('a setup, latest.yml and blockmap that do not belong together are refused', t => {
  const folder = folderFor(t)
  const name = 'Bloodline-Setup-1.2.3.exe'
  const sum = createHash('sha512').update('setup').digest('base64')
  const mapOf = (...blocks) => gzipSync(JSON.stringify({ version: '2', files: [{
    name: 'file', offset: 0,
    checksums: blocks.map(block => Buffer.from(blake2b(Buffer.from(block), { dkLen: 18 })).toString('base64')),
    sizes: blocks.map(block => block.length)
  }] }))
  const putMap = map => writeFileSync(join(folder, name + '.blockmap'), map)
  const check = () => checkUpdate(folder, '1.2.3')
  writeFileSync(join(folder, name), 'setup')
  writeFileSync(join(folder, 'latest.yml'),
    `version: 1.2.3\nfiles:\n  - url: ${name}\n    sha512: ${sum}\n    size: 5\npath: ${name}\nsha512: ${sum}\nreleaseDate: '2027-01-01T00:00:00.000Z'\n`)
  assert.throws(check, /Missing .*blockmap/)
  putMap('')
  assert.throws(check, /Cannot read the blockmap/)
  putMap(mapOf('set', 'up').subarray(0, -12))
  assert.throws(check, /Cannot read the blockmap/)
  putMap(gzipSync('{}'))
  assert.throws(check, /another form/)
  putMap(mapOf('set', 'UP'))
  assert.throws(check, /does not fit the setup at byte 3/)
  putMap(mapOf('set'))
  assert.throws(check, /ends at byte 3 of 5/)
  putMap(mapOf('set', 'up', '!'))
  assert.throws(check, /does not fit the setup at byte 5/)
  putMap(mapOf('set', 'up'))
  assert.equal(check(), name)
  assert.throws(() => checkUpdate(folder, '1.2.4'), /Setup-1\.2\.4/)
  writeFileSync(join(folder, name), 'SETUP')
  assert.throws(check, /sha512/)
})

test('an installed copy must take updates from our publisher alone', t => {
  const file = join(folderFor(t), 'app-update.yml')
  const check = (publisher, expected = 'CN=A Publisher, O=Firm') => {
    writeFileSync(file, `provider: generic\n${publisher}\nupdaterCacheDirName: bloodline-updater\n`)
    return () => checkPublisher(file, expected)
  }
  assert.equal(check('publisherName:\n  - CN=A Publisher, O=Firm')(), 'CN=A Publisher, O=Firm')
  assert.equal(check("publisherName: 'CN=A Publisher, O=Firm'")(), 'CN=A Publisher, O=Firm')
  for (const wrong of ['', 'publisherName:', 'publisherName: []', "publisherName: ''", 'publisherName:\n  - CN=Another',
    'publisherName:\n  - CN=A Publisher, O=Firm\n  - CN=Another']) {
    assert.throws(check(wrong), /The updater expects/)
  }
  assert.throws(check('publisherName:', ' '), /Set PUBLISHER/)
})
