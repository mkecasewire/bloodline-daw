// electron-builder calls this for each file it signs, one after the other. An error here stops the build.
const { execFile } = require('node:child_process')
const { basename, dirname, isAbsolute, join, resolve } = require('node:path')
const { promisify } = require('node:util')

const { directories } = require('../builder.json')
const { version } = require('../package.json')

// Paths inside the installed app. The helper is staged separately by NSIS.
const helper = 'resources/elevate.exe'
const dlls = ['dxcompiler.dll', 'electron_wer.dll', 'ffmpeg.dll', 'vk_swiftshader.dll', 'vulkan-1.dll']
const ADOPTED = [helper, ...dlls]

const output = resolve(__dirname, '..', directories.output)
const setup = join(output, `Bloodline-Setup-${version}.exe`)
const allowed = new Set([
  ...['Bloodline.exe', 'resources/companion/BloodlineCompanion.exe', ...dlls].map(file => join(output, 'win-unpacked', file)),
  setup,
  // NsisTarget strips just "exe" and leaves the dot before __uninstaller.exe.
  join(output, basename(setup, 'exe') + '__uninstaller.exe')
])

async function allowedPath(path, packager) {
  if (allowed.has(path)) return true
  // electron-builder 26.18 stages resources/elevate.exe under its own temporary root.
  if (basename(path) !== 'elevate.exe') return false
  const stage = basename(dirname(dirname(path)))
  const root = await packager?.info?.tempDirManager?.rootTempDir
  return !!root && /^elevate-staging-[a-z0-9]+$/.test(stage) && path === join(root, stage, helper)
}

async function signWith(run, { path, hash, isNest }, packager) {
  if (hash !== 'sha256' || isNest) throw Error('Only one signature with SHA-256 is wanted')
  // Microsoft's module takes a list with commas.
  if (!isAbsolute(path) || path.includes(',') || !await allowedPath(path, packager)) throw Error(`Cannot sign ${path}`)
  // With -File, an error in the script ends PowerShell with a code that is not 0, and execFile then fails.
  const { stdout } = await run('pwsh.exe', ['-NoProfile', '-NonInteractive', '-File', join(__dirname, '../../tools/windows_sign.ps1'), path],
    { timeout: 10 * 60_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true })
    // What signtool said is in the output, not in the message.
    .catch(error => { throw Error(`${path} was not signed. ${error.message}\n${error.stdout ?? ''}`) })
  // The script writes this last, after it has checked the signature.
  if (!stdout.trimEnd().endsWith(`signed and checked: ${path}`)) throw Error(`No proof that ${path} was signed`)
}

// electron-builder hands over more than the file. Only the file may get through.
const sign = (file, packager) => signWith(promisify(execFile), file, packager)

module.exports = { ADOPTED, sign, signWith }
