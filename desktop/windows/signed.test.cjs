const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { basename, join, resolve } = require('node:path')
const unsigned = require('../builder.json')
const { sign, signWith } = require('./sign.cjs')
const { ADOPTED, signed } = require('./signed.cjs')

const output = resolve(__dirname, '..', unsigned.directories.output)
const app = join(output, 'win-unpacked')
const helper = 'resources/elevate.exe'
const dlls = ['dxcompiler.dll', 'electron_wer.dll', 'ffmpeg.dll', 'vk_swiftshader.dll', 'vulkan-1.dll']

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
  assert.deepEqual(signExts, [basename(helper), ...dlls])
  assert.deepEqual(signtoolOptions, { sign, signingHashAlgorithms: ['sha256'], publisherName: 'CN=A Publisher' })
  assert.deepEqual({ ...rest, win: { ...win, signExecutable: false } }, unsigned)
})

test('the installed paths agree, including the directory of the helper', () => {
  assert.deepEqual(ADOPTED, [helper, ...dlls])
  const workflow = readFileSync(join(__dirname, '../../.github/workflows/windows-release.yml'), 'utf8')
  const list = workflow.match(/\$adopted = (.*) \|/)[1]
  assert.deepEqual([...list.matchAll(/'([^']+)'/g)].map(found => found[1].replaceAll('\\', '/')), ADOPTED)
  const scan = workflow.match(/foreach \(\$file in Get-ChildItem [^\n]+/)[0]
  for (const flag of ['-Recurse', '-File', '-Force', '-ErrorAction Stop']) assert.ok(scan.includes(flag), flag)
  assert.match(workflow, /\$file\.Extension -notin '\.exe', '\.dll', '\.node'/)
})

test('only known build paths can reach PowerShell, even when a suffix matches', async () => {
  const root = join(tmpdir(), 'fake-builder-root')
  const packager = { info: { tempDirManager: { rootTempDir: Promise.resolve(root) } } }
  const stage = join(root, 'elevate-staging-a1')
  const requested = []
  const mock = async (_, args) => {
    requested.push(args.at(-1))
    return { stdout: `signed and checked: ${args.at(-1)}` }
  }
  const attempt = path => signWith(mock, { path, hash: 'sha256', isNest: false }, packager)
  const version = require('../package.json').version
  const expected = [
    ...dlls.map(name => join(app, name)), join(stage, helper),
    join(app, 'Bloodline.exe'), join(app, 'resources/companion/BloodlineCompanion.exe'),
    join(output, `Bloodline-Setup-${version}.exe`), join(output, `Bloodline-Setup-${version}.__uninstaller.exe`)
  ]
  for (const path of expected) await attempt(path)
  for (const path of [
    join(app, 'custom-ffmpeg.dll'), join(app, 'nested/ffmpeg.dll'), join(app, 'other.exe'),
    join(app, 'resources/app.asar.unpacked/onnxruntime-node/dxcompiler.dll'),
    join(app, helper), join(stage, 'elevate.exe'), join(root, 'other', helper),
    join(tmpdir(), 'elevate-staging-a1', helper), join(output, 'Bloodline-Setup-other.exe'),
    ...['d3dcompiler_47.dll', 'onnxruntime.dll', 'DirectML.dll', 'msvcp140.dll', 'vcruntime140.dll'].map(name => join(app, name))
  ]) await assert.rejects(attempt(path), /Cannot sign/)
  assert.deepEqual(requested, expected)
})

test('a release build without its settings stops and names them', () => {
  assert.throws(() => signed({}), /ENDPOINT, WINDOWS_SIGNING_ACCOUNT, WINDOWS_SIGNING_PROFILE, WINDOWS_SIGNING_PUBLISHER/)
  assert.throws(() => signed({ ...env, WINDOWS_SIGNING_PUBLISHER: ' ' }), /Set WINDOWS_SIGNING_PUBLISHER to/)
})

test('a file counts as signed only when the script says so for this file', async () => {
  const path = join(app, 'Bloodline.exe')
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

test('the hook refuses the helper without the staging root from electron-builder', async () => {
  const path = join(tmpdir(), 'elevate-staging-0', helper)
  await assert.rejects(signWith(() => assert.fail('unexpected launch'), { path, hash: 'sha256', isNest: false }, {}), /Cannot sign/)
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
