const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const unsigned = require('../builder.json')
const { sign, signWith } = require('./sign.cjs')
const { ADOPTED, signed } = require('./signed.cjs')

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
  assert.deepEqual(signExts, ADOPTED)
  assert.deepEqual(signtoolOptions, { sign, signingHashAlgorithms: ['sha256'], publisherName: 'CN=A Publisher' })
  assert.deepEqual({ ...rest, win: { ...win, signExecutable: false } }, unsigned)
})

test('files of others are signed by whole name, and the check after installing expects the same ones', () => {
  assert.ok(ADOPTED.every(name => /^[\w-]+\.(exe|dll)$/.test(name)))
  for (const name of ['d3dcompiler_47.dll', 'onnxruntime.dll', 'DirectML.dll', 'msvcp140.dll', 'vcruntime140.dll']) {
    assert.ok(!ADOPTED.some(one => name.endsWith(one)), name)
  }
  const workflow = readFileSync(join(__dirname, '../../.github/workflows/windows-release.yml'), 'utf8')
  const list = workflow.match(/\$adopted = (.*) \|/)[1]
  assert.deepEqual([...list.matchAll(/'(?:resources\\)?([^']+)'/g)].map(found => found[1]), ADOPTED)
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
