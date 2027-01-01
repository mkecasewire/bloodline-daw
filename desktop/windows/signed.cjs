// The Windows build for a release: builder.json, but signed with Azure Artifact Signing and with files for the updater.
// Only .github/workflows/windows-release.yml uses it. Everything else keeps builder.json, which signs nothing.
const unsigned = require('../builder.json')
const { sign } = require('./sign.cjs')

// Files of others that came without a signature. Windows may refuse those with Smart App Control, so they get ours. By whole name only:
// a plain .dll would also sign over Microsoft's files.
const ADOPTED = ['elevate.exe', 'dxcompiler.dll', 'electron_wer.dll', 'ffmpeg.dll', 'vk_swiftshader.dll', 'vulkan-1.dll']

// tools/windows_sign.ps1 reads them too.
const SETTINGS = ['WINDOWS_SIGNING_ENDPOINT', 'WINDOWS_SIGNING_ACCOUNT', 'WINDOWS_SIGNING_PROFILE', 'WINDOWS_SIGNING_PUBLISHER']

function signed(env) {
  const missing = SETTINGS.filter(name => !env[name]?.trim())
  if (missing.length) throw Error(`Set ${missing.join(', ')} to sign. For an unsigned build use npm run setup:win`)
  const { signExecutable, ...win } = unsigned.win
  return {
    ...unsigned,
    // Stop rather than hand out a build in which something was left unsigned.
    forceCodeSigning: true,
    // This entry makes latest.yml and app-update.yml. The build itself still runs with --publish never.
    publish: { provider: 'generic', url: 'https://github.com/mkecasewire/bloodline-daw/releases/download/app/' },
    win: {
      ...win,
      // electron-builder signs every .exe by itself, and these.
      signExts: ADOPTED,
      // Not azureSignOptions: that installs the newest TrustedSigning module during the build, whatever it is.
      signtoolOptions: {
        sign,
        signingHashAlgorithms: ['sha256'],
        // Installed copies refuse an update by any other name than this one.
        publisherName: env.WINDOWS_SIGNING_PUBLISHER
      }
    }
  }
}

module.exports = () => signed(process.env)
module.exports.signed = signed
module.exports.ADOPTED = ADOPTED
