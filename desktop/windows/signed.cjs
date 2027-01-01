// The Windows build for a release: builder.json, but signed with Azure Artifact Signing and with files for the updater.
// Only .github/workflows/windows-release.yml uses it. Everything else keeps builder.json, which signs nothing.
const { basename } = require('node:path')
const unsigned = require('../builder.json')
const { ADOPTED, sign } = require('./sign.cjs')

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
      // These suffixes and every .exe are candidates. The hook checks the full path.
      signExts: ADOPTED.map(file => basename(file)),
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
