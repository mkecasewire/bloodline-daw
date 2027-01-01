// electron-builder calls this for each file it signs, one after the other. An error here stops the build.
const { execFile } = require('node:child_process')
const { isAbsolute, join } = require('node:path')
const { promisify } = require('node:util')

async function signWith(run, { path, hash, isNest }) {
  if (hash !== 'sha256' || isNest) throw Error('Only one signature with SHA-256 is wanted')
  // Microsoft's module takes a list with commas.
  if (!isAbsolute(path) || path.includes(',')) throw Error(`Cannot sign ${path}`)
  // With -File, an error in the script ends PowerShell with a code that is not 0, and execFile then fails.
  const { stdout } = await run('pwsh.exe', ['-NoProfile', '-NonInteractive', '-File', join(__dirname, '../../tools/windows_sign.ps1'), path],
    { timeout: 10 * 60_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true })
    // What signtool said is in the output, not in the message.
    .catch(error => { throw Error(`${path} was not signed. ${error.message}\n${error.stdout ?? ''}`) })
  // The script writes this last, after it has checked the signature.
  if (!stdout.trimEnd().endsWith(`signed and checked: ${path}`)) throw Error(`No proof that ${path} was signed`)
}

// electron-builder hands over more than the file. Only the file may get through.
const sign = file => signWith(promisify(execFile), file)

module.exports = { sign, signWith }
