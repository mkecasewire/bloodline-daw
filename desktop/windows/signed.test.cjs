const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const unsigned = require('../builder.json')
const { sign, signWith } = require('./sign.cjs')
const { signed } = require('./signed.cjs')
const { checkUpdate } = require('./check-update.cjs')

const env = {
  WINDOWS_SIGNING_ENDPOINT: 'https://endpoint.invalid',
  WINDOWS_SIGNING_ACCOUNT: 'an-account',
  WINDOWS_SIGNING_PROFILE: 'a-profile',
  WINDOWS_SIGNING_PUBLISHER: 'CN=A Publisher'
}

test('only the release build signs, and otherwise it is the same build', () => {
  assert.equal(unsigned.win.signExecutable, false)
  assert.equal(unsigned.win.signtoolOptions, undefined)
  const { forceCodeSigning, publish, win: { signExts, signtoolOptions, ...win }, ...rest } = signed(env)
  assert.equal(forceCodeSigning, true)
  assert.equal(publish.provider, 'generic')
  assert.deepEqual(signExts, ['!elevate.exe'])
  assert.deepEqual(signtoolOptions, { sign, signingHashAlgorithms: ['sha256'], publisherName: 'CN=A Publisher' })
  assert.deepEqual({ ...rest, win: { ...win, signExecutable: false } }, unsigned)
})

test('a release build without its settings stops and names them', () => {
  assert.throws(() => signed({}), /ENDPOINT, WINDOWS_SIGNING_ACCOUNT, WINDOWS_SIGNING_PROFILE, WINDOWS_SIGNING_PUBLISHER/)
  assert.throws(() => signed({ ...env, WINDOWS_SIGNING_PUBLISHER: ' ' }), /Set WINDOWS_SIGNING_PUBLISHER to/)
})

test('a file counts as signed only when the script says so for this file', async () => {
  const path = join(tmpdir(), 'Bloodline.exe')
  const file = { path, hash: 'sha256', isNest: false }
  const asked = []
  const says = text => async (program, args) => { asked.push([program, args.at(-1)]); return { stdout: text } }
  await signWith(says(`ok\r\nsigned and checked: ${path}\r\n`), file)
  assert.deepEqual(asked, [['pwsh.exe', path]])
  await assert.rejects(signWith(says(''), file), /No proof/)
  await assert.rejects(signWith(says('signed and checked: other.exe'), file), /No proof/)
  await assert.rejects(signWith(async () => { throw Error('exit code 1') }, file), /exit code 1/)
  await assert.rejects(signWith(says(''), { ...file, hash: 'sha1' }), /SHA-256/)
  await assert.rejects(signWith(says(''), { ...file, path: path + ',other.exe' }), /Cannot sign/)
})

test('the hook refuses when PowerShell cannot sign, also with the second argument of electron-builder', async () => {
  await assert.rejects(sign({ path: join(tmpdir(), 'does-not-exist.exe'), hash: 'sha256', isNest: false }, {}), /was not signed/)
})

test('the tools for signing are fetched before the login, and only checked after it', () => {
  const read = file => readFileSync(join(__dirname, '../..', file), 'utf8')
  const workflow = read('.github/workflows/windows-release.yml')
  for (const job of ['sign-companion', 'sign-desktop']) {
    const text = workflow.split(`\n  ${job}:\n`)[1].split(/\n  [\w-]+:\n/)[0]
    const [before, after] = text.split('azure/login@')
    assert.match(before, /windows_signing_tools\.ps1 -Install/)
    assert.doesNotMatch(after, /-Install|Install-|npm ci/)
  }
  const tools = read('tools/windows_signing_tools.ps1')
  assert.equal(tools.match(/Sum = '[0-9A-F]{64}'/g).length, 3)
  const script = read('tools/windows_sign.ps1')
  assert.doesNotMatch(script, /tools\.ps1" -Install/)
  assert.ok(script.indexOf('windows_signing_tools.ps1"') < script.indexOf('Invoke-ArtifactSigning @'))
  const versions = [...(tools + script).matchAll(/ArtifactSigning -RequiredVersion ([\d.]+)/g)].map(found => found[1])
  assert.deepEqual(versions, ['0.1.8', '0.1.8', '0.1.8'])
})

test('a setup file changed after latest.yml was made is refused', t => {
  const folder = mkdtempSync(join(tmpdir(), 'signed-test-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const name = 'Bloodline-Setup-1.2.3.exe'
  const sum = createHash('sha512').update('setup').digest('base64')
  writeFileSync(join(folder, name), 'setup')
  writeFileSync(join(folder, 'latest.yml'),
    `version: 1.2.3\nfiles:\n  - url: ${name}\n    sha512: ${sum}\n    size: 5\npath: ${name}\nsha512: ${sum}\nreleaseDate: '2027-01-01T00:00:00.000Z'\n`)
  assert.throws(() => checkUpdate(folder, '1.2.3'), /blockmap/)
  writeFileSync(join(folder, name + '.blockmap'), '')
  assert.equal(checkUpdate(folder, '1.2.3'), name)
  assert.throws(() => checkUpdate(folder, '1.2.4'), /Setup-1\.2\.4/)
  writeFileSync(join(folder, name), 'SETUP')
  assert.throws(() => checkUpdate(folder, '1.2.3'), /sha512/)
})
