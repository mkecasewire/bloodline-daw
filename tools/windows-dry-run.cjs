// Windows only. No build, signing module, certificate store or release job.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')

const repo = resolve(__dirname, '..')
const read = name => readFileSync(join(repo, name), 'utf8').replaceAll('\r\n', '\n')

// Revisit the substitutions whenever the production scripts change from PR #1159 at 2e01c32d.
function reviewed(name, expected) {
  const text = read(name)
  assert.equal(createHash('sha256').update(text).digest('hex'), expected, 'Review changes to ' + name)
  return text
}

function stage(root) {
  const tools = join(root, 'tools')
  const desktop = join(root, 'desktop')
  mkdirSync(join(tools, 'original'), { recursive: true })
  mkdirSync(join(desktop, 'windows'), { recursive: true })
  copyFileSync(join(repo, 'desktop/builder.json'), join(desktop, 'builder.json'))
  for (const [file, digest] of [
    ['sign.cjs', '22ad8e72d1d1a04785f0bb4ea84a07d6fe7e471c5cb69f1f611a953fe0d3750f'],
    ['signed.cjs', '182de86380089fbae17ba07bb7da8aa77ca4a5e5b5701437db58abc3ec642e68']
  ]) {
    writeFileSync(join(desktop, 'windows', file), reviewed('desktop/windows/' + file, digest))
  }
  function original(name, expected) {
    const text = reviewed('tools/' + name, expected)
    writeFileSync(join(tools, 'original', name), text)
    return text
  }
  const sign = original('windows_sign.ps1', '9f93e2b3213063df60f1c9a0f20d185bb5ab5f9903a63516b469de9f57a331a0')
  const verify = original('windows_signature.ps1', '76ceed9a75f9c06c55cd6f647a4edbd3a8f4d7c44442e0eaac355da6c5e69168')
  const preflight = original('windows_signing_tools.ps1', '5f74b3d07acb8590ce31baf8c17c655864609b213fb00c704046cd8f24e0ca62')

  // Only these copies run. Remove external operations before writing the executable scripts.
  const flow = sign
    .replace('Import-Module ArtifactSigning -RequiredVersion 0.1.8', '')
    .replace('Invoke-ArtifactSigning @options | Out-Host', 'Confirm-FixtureRequest $options')
  const check = verify.replace('Get-AuthenticodeSignature', 'Get-FixtureSignature')
  const files = preflight.replace(/if \(\$Install\) \{[\s\S]*?\n\}/, "if ($Install) { throw 'Install disabled' }")
  assert.match(flow, /Confirm-FixtureRequest \$options/)
  assert.match(check, /Get-FixtureSignature -LiteralPath/)
  assert.doesNotMatch(flow + check + files, /Import-Module|Install-Module|Invoke-ArtifactSigning|Get-EveryDependency|Get-AuthenticodeSignature/i)
  writeFileSync(join(tools, 'flow.ps1'), flow)
  writeFileSync(join(tools, 'windows_signature.ps1'), check)
  writeFileSync(join(tools, 'windows_signing_tools.ps1'), files)
  copyFileSync(join(__dirname, 'windows_sign_mock.ps1'), join(tools, 'windows_sign.ps1'))
}

function run(root) {
  stage(root)
  // No inherited signing settings, login state or runner tokens in the children.
  const env = {
    SystemRoot: process.env.SystemRoot, Path: process.env.Path, USERPROFILE: root,
    LOCALAPPDATA: root, APPDATA: root, TEMP: root, TMP: root, POWERSHELL_TELEMETRY_OPTOUT: '1'
  }
  // The omitted test starts the original signing script. Cover that failure in the mirror below.
  reviewed('desktop/windows/signed.test.cjs', 'c38749c62abba3eafeddc0721cf9c8720d3d4ff47305a422afd1edaea1a5747f')
  execFileSync(process.execPath, ['--test', '--test-skip-pattern=the hook refuses when PowerShell cannot sign',
    'desktop/windows/signed.test.cjs', 'desktop/windows/check.test.cjs'], { cwd: repo, env, stdio: 'inherit' })

  const file = join(root, 'Paper étude 01.txt')
  writeFileSync(file, 'untouched fixture')
  // Run the actual configured callback from a clean Node process in the mirror.
  execFileSync(process.execPath, [__filename, 'fixtures'], {
    cwd: root, stdio: 'inherit', env: { ...env, DRY_FILE: file }
  })
}

// Only entered by the isolated child. Never accept an executable or signing script as an input.
async function fixtures() {
  const root = process.cwd()
  const path = join(root, 'Paper étude 01.txt')
  assert.equal(process.env.DRY_FILE, path)
  assert.equal(readFileSync(join(root, 'tools/windows_sign.ps1'), 'utf8'), readFileSync(join(__dirname, 'windows_sign_mock.ps1'), 'utf8'))
  const { signed } = require(join(root, 'desktop/windows/signed.cjs'))
  const settings = {
    WINDOWS_SIGNING_ENDPOINT: 'https://fixture.invalid',
    WINDOWS_SIGNING_ACCOUNT: 'fictional-lab',
    WINDOWS_SIGNING_PROFILE: 'paper-only',
    WINDOWS_SIGNING_PUBLISHER: 'CN=Paper Workshop, O=Fiction'
  }
  const { sign } = signed(settings).win.signtoolOptions
  const call = (extra = {}) => sign({ path, hash: 'sha256', isNest: false, ...extra }, {})
  await assert.rejects(call({ isNest: true }), /Only one signature/)
  await assert.rejects(call({ path: 'relative.txt' }), /Cannot sign/)
  process.env.DRY_CASE = 'parse'
  await assert.rejects(call(), /fixture failure: WINDOWS_SIGNING_ENDPOINT is not set/)
  process.env.DRY_CASE = 'preflight'
  Object.assign(process.env, settings)

  // Local, inert files exercise the actual existence and digest comparisons. Never execute them.
  const first = join(root, 'ArtifactSigning', 'Microsoft.Windows.SDK.BuildTools',
    'Microsoft.Windows.SDK.BuildTools.10.0.26100.4188', 'bin', '10.0.26100.0', 'x64')
  await assert.rejects(call(), /fixture failure: Missing .*signtool\.exe/)
  mkdirSync(first, { recursive: true })
  writeFileSync(join(first, 'signtool.exe'), 'deliberately wrong')
  await assert.rejects(call(), /signtool\.exe is not the published one/)

  // Later cases exercise the code after preflight. Replace only the mirror's helper.
  writeFileSync(join(root, 'tools/windows_signing_tools.ps1'), "Write-Host 'fixture preflight'\n")
  for (const [name, reason] of [
    ['failure', /fixture failure: Fixture refused the request/],
    ['invalid', /is not signed: fixture status/],
    ['no-time', /has no timestamp/]
  ]) {
    process.env.DRY_CASE = name
    await assert.rejects(call(), reason)
  }
  process.env.DRY_CASE = 'valid'
  process.env.WINDOWS_SIGNING_PUBLISHER = 'Different Workshop'
  await assert.rejects(call(), /not by the configured publisher/)
  for (const publisher of [settings.WINDOWS_SIGNING_PUBLISHER, 'Paper Workshop']) {
    process.env.WINDOWS_SIGNING_PUBLISHER = publisher
    await call()
  }
  assert.equal(readFileSync(path, 'utf8'), 'untouched fixture')
  console.log('Windows hook and PowerShell fixture checks passed')
}

if (process.platform !== 'win32') throw Error('Requires Windows with PowerShell 7')
if (process.argv[2] === 'fixtures') {
  fixtures().catch(error => { console.error(error); process.exitCode = 1 })
} else {
  const root = mkdtempSync(join(tmpdir(), 'bloodline dry run-'))
  try { run(root) } finally { rmSync(root, { recursive: true, force: true, maxRetries: 3 }) }
}
