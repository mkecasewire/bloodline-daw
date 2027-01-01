# Signing the Windows programs

**The Windows dry run passed with mock signatures.** The release workflow and real signing remain unverified.

Only `.github/workflows/windows-release.yml` signs. A person starts it by hand on `main` and chooses the companion or the installed
app. It publishes nothing: the signed files lie in its artifacts for a week. `companion.yml`, `desktop.yml` and `npm run setup:win`
sign nothing and cannot reach Azure.

## Check the hook without signing

Use a fresh checkout on Windows with Node.js 24 and PowerShell 7. From the repository root, run
`npm ci --prefix desktop --ignore-scripts --no-audit --no-fund` for the locked dependencies, then
`node tools/windows-dry-run.cjs`. No signing account, certificate or signing tools are needed.

The harness checks the updater metadata and runs the hook against temporary copies of the scripts.
It substitutes local fixtures for signing and certificate lookup. The accented folder name checks that
PowerShell and Node agree on the path. If a source checksum changes, review the substitutions before
updating the expected checksum in the harness.

## What is signed

| File | How |
|---|---|
| `BloodlineCompanion.exe`, the download | `tools/windows_sign.ps1`, after the build and before the checks and the SHA-256 |
| `Bloodline.exe`, the companion inside, `Uninstall Bloodline.exe`, `Bloodline-Setup-<version>.exe` | electron-builder, while it packs, through `desktop/windows/sign.cjs` and the same script |
| electron-builder's `elevate.exe` and Electron's `dxcompiler.dll`, `electron_wer.dll`, `ffmpeg.dll`, `vk_swiftshader.dll`, `vulkan-1.dll` | the same way, listed in `desktop/windows/sign.cjs` |

electron-builder signs the setup before it makes the `.blockmap` and the SHA-512 in `latest.yml`. **Never sign the setup afterwards**: every
installed copy would refuse it. `desktop/windows/check-update.cjs` compares the setup with the hash and with every block of the `.blockmap`.
After a trial installation, `check-publisher.cjs` beside it makes sure that the program takes updates only from `WINDOWS_SIGNING_PUBLISHER`.

The last six are not ours, but come without a signature, and Smart App Control may refuse such files. Our signature on them says that we
pass them on, not that we made them. Everything else has Microsoft's signature and keeps it: `d3dcompiler_47.dll`, ONNX Runtime, DirectML and
the C++ runtime. Electron-builder chooses candidates by suffix. Before PowerShell starts, the hook checks each full path, including
the separate temporary directory where NSIS stages `resources/elevate.exe`. After a trial installation the workflow checks every
`.exe`, `.dll` and `.node`, including hidden files, and stops if it cannot read a directory. Review the paths when updating Electron or electron-builder.

`windows_sign.ps1` signs one file with Microsoft's PowerShell module `ArtifactSigning` 0.1.8 and then checks its signature, timestamp and
publisher. If anything is missing or wrong, the build stops. electron-builder's own `azureSignOptions` is not used, because it installs the
newest `TrustedSigning` module during the build.

**The module fetches three packages from nuget.org by itself** when their folders are missing. So `windows_signing_tools.ps1 -Install` has it
do that before the login to Azure. The same script, without `-Install`, runs before every signature: it stops if `signtool.exe`,
`Azure.CodeSigning.Dlib.dll` or `sign.dll` is missing or has another SHA-256 than the published one. The folders are then there, so the module
fetches nothing after the login.

For another version of the module, read its `NugetInstall.psm1` first: `Get-EveryDependency` is an inner part of it that can change. Then
change the version, the folders and the sums together.

## Set up

The private repository `mkecasewire/bloodline` signs, because the logs of its runs are not public. The public copy of this workflow stops at
once, as long as nobody sets its variables there.

In that repository, a GitHub environment under a name of your choice, limited to the branch `main`. In a public repository add a
required reviewer; for a private one GitHub Pro has no such setting, so there everybody who may start workflows can sign.

| Variable | Where | Placeholder |
|---|---|---|
| `WINDOWS_SIGNING_ENVIRONMENT` | **repository** | `<name of the environment>` |
| `WINDOWS_SIGNING_ENDPOINT` | environment | `https://<region>.codesigning.azure.net` |
| `WINDOWS_SIGNING_ACCOUNT` | environment | `<signing account>` |
| `WINDOWS_SIGNING_PROFILE` | environment | `<certificate profile>` |
| `WINDOWS_SIGNING_PUBLISHER` | environment | `<subject of the certificate>`, whole (`CN=…, O=…`) or only the common name |
| `WINDOWS_SIGNING_CLIENT_ID` | environment | `<client id of the app registration>` |
| `WINDOWS_SIGNING_TENANT_ID` | environment | `<tenant id>` |

None is a password, and none belongs in a file. Without the first, the run stops before it builds; without another, before it signs in.
Make the environment before the first run and spell its name the same: GitHub makes a missing one by itself, without the limit to `main`.
That one has no variables, so the run stops there too, as long as the other six are not set for the whole repository.

In Azure, an app registration with a federated credential and the role **Artifact Signing Certificate Profile Signer** on that one profile.
There is no client secret. The subject of the credential must be exactly what GitHub sends:

- `repo:<owner>@<owner id>/<repository>@<repository id>:environment:<name of the environment>` for a repository made after 15 July 2026, as ours was
- `repo:<owner>/<repository>:environment:<name of the environment>` for an older one

## Who is trusted

The jobs that build have no permission to sign in. A signing job has it for all of its steps, because GitHub cannot give it to one step.

- **Companion:** the job runs only GitHub's and Microsoft's actions, by fixed commit, our scripts and Microsoft's module for signing.
- **Desktop app:** electron-builder has to sign while it packs, so it runs in that job. npm installs exactly what the lock file names and
  runs none of the packages' scripts. npm and electron-builder start without the address and key for asking GitHub for a sign-in.

**What remains:** electron-builder and the packages it loads run as the user who is signed in to Azure. A bad one could sign other files with
this profile until the token ends, in about an hour. It could search the computer's memory for the key taken away above, or change the tools
for signing and the scripts that check them. So look at changes of `desktop/package-lock.json` as at changes of the program.

The versions of Microsoft's module and its packages are fixed, but only three of their files have a checksum here. PowerShell's gallery and
nuget.org are trusted for the rest. The limit to `main`, the reviewer and the role on one profile keep the damage small. Azure can log what
was signed, if that is switched on there, and can revoke a certificate.

**The publisher name lasts.** Once a signed version is installed, it takes updates only by the publisher it was built with. An unsigned
copy takes a signed update. The name in the certificate shows in every signed file, so settle it before the first release.
