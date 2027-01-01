# Release the Windows, Linux and Mac apps

Only the maintainer publishes a release. The build and the tests below publish nothing.

## Prepare Windows

For a signed release, once [signing](windows-signing.md) is set up, do step 1 and then run **Windows release** by hand instead of steps 2 to 4.
The first release keeps the 0.1.0 that is there, since no version was public before it.
Its artifact **Bloodline-Setup-signed** has the three files, already compared with each other. Do not sign or change them afterwards.
Run **Windows app** on the same commit too: only that one tries updating and uninstalling over an open window.

1. Pick a higher stable version, for example 0.1.1 after 0.1.0. Run `npm version 0.1.1 --no-git-tag-version` in
   `desktop/`. Commit both package files. Include the changes for musicians in `docs/guide/new.md`. The program
   uses the website's news marks to show what changed when it next opens.
2. Keep the application ID and origin from [the desktop design](desktop.md). When joining the installer work,
   set this entry in `desktop/builder.json` to have electron-builder make update metadata.

   ```json
   {
     "publish": [{ "provider": "generic", "url": "https://github.com/mkecasewire/bloodline-daw/releases/download/app/" }]
   }
   ```

   Keep the build flag `--publish never`. Check that `resources/app-update.yml` contains the cache name and,
   when signed, the expected publisher. Unsigned packages without this file use the cache name from package.json.
   Keep the release account secure. With an unsigned installer the checksum only detects changes relative to the manifest.
3. Include all three paths below in the **Bloodline-Setup** artifact in `.github/workflows/desktop.yml` before
   the first release. The wizard's original workflow keeps only the installer.
4. Run **Windows app** by hand on the release commit. Check that it built the site and companion, ran
   `npm run setup:win` on Windows 2022 and passed install, open, close and uninstall. Retrieve from `out/desktop/`
   in that build, substituting the chosen version for 0.1.1.

   - `Bloodline-Setup-0.1.1.exe`
   - `Bloodline-Setup-0.1.1.exe.blockmap`
   - `latest.yml`

   Check the manifest version, relative installer filename and size. Compare the SHA-512 in the manifest
   with `node -e "console.log(require('node:crypto').createHash('sha512').update(require('node:fs').readFileSync(process.argv[1])).digest('base64'))" Bloodline-Setup-0.1.1.exe`.
   Do not rename or modify any file after this.

## Prepare Linux

1. Use the same version in both Linux packages. Build on Ubuntu 22.04 with `npm run setup:linux`
   in `desktop/` or use the Linux workflow's **Bloodline-Linux** artifact. Keep publishing disabled.
2. Retrieve the following files from `out/desktop/`, substituting the version from package.json.

   - `Bloodline-0.1.1-amd64.deb`
   - `Bloodline-0.1.1-x86_64.AppImage`
   - `latest-linux.yml`

3. Keep the AppImage build's manifest when making the Debian package. Check the version and the SHA-512
   as above, using the AppImage filename. The manifest must list exactly one file, the versioned AppImage.
   The program installed from the Debian package reads the version from that manifest and sends the person
   to the release page to get the matching `.deb`. Check that the Debian package contains
   `resources/package-type` with the word `deb`. The Windows installer belongs only in `latest.yml`.

## Prepare the Mac

Bloodline on a Mac only says that there is a new version and opens the release page. It downloads and replaces nothing.

1. Use the same version as for the others. Set `publish` in `desktop/builder.mac.json` to the entry shown above for Windows, and
   the artifact name to `Bloodline-${version}-mac.${ext}`, or no `latest-mac.yml` is made or its file is refused. Keep `--publish never`.
2. Build on GitHub's Mac, because a `.dmg` can only be made there. Retrieve the following files from `out/desktop/`.

   - `Bloodline-0.1.1-mac.dmg`
   - `latest-mac.yml`

   The program does not use the `.blockmap` that the builder makes beside the `.dmg`.
3. Check the version and the SHA-512 as above, using the name of the `.dmg`. The manifest must list exactly one file,
   the versioned `.dmg`: no `.zip`, and nothing for another system. Otherwise no Mac offers the version.
4. Add the steps to the text of the release page, since the person reads them there: open the `.dmg`, close Bloodline, drag the new
   one into **Applications**, choose **Replace**, start it, then **System Settings**, **Privacy & Security**, **Open Anyway**.
   Songs stay. Never tell anybody to switch Gatekeeper off or to type a command.

### With Apple's developer account

Nothing of this is built. Once the owner has the account, these things change together:

- `identity` in `desktop/builder.mac.json` names the maker, and the build has Apple notarize the program. **Open Anyway** goes away.
- A `.zip` is built beside the `.dmg`, because the updater for the Mac installs from it. `latest-mac.yml` then lists both, so the
  rule in `desktop/updates.cjs` has to expect exactly these two.
- `pageOnly` in `desktop/updates.cjs` no longer names the Mac. The way of Windows takes over: ask, download, check, replace on a quiet close.
- Copies from before cannot replace themselves and refuse a manifest with two files. Publish one last manifest with the `.dmg`
  alone for the first signed version, so that they still open the page. List the `.zip` from the version after it.
  Whoever skips that version hears of no later one, so leave time between the two.
- The address of the page, the `appId` and the data folder stay, or songs are lost.

## Try it first

Run `npm ci` and `node --test updates.test.cjs` in `desktop/` for a local fake release. Then use a disposable
Windows account with copies of songs. To rehearse before publishing, serve the three files on loopback
and build a test copy of the **previous** version with only FEED in `desktop/updates.cjs` pointing to that
folder's HTTP URL. Keep this test build separate. Never ship it.

1. Install the previous version. Check the version in **Preferences › Files**. Clear **Look daily**, restart,
   and verify the server got no automatic request. Use **Look for updates**. Only the manifest should be requested.
2. Choose **Download**. Wait for confirmation. Play, record, save and export in turn. The installer must stay
   closed. Cancelling a close during a recording must leave the app running.
3. Stop, save and close normally. Reopen after installation. Check the new version, the news, a saved song
   and its audio, and the companion. Confirm that another check offers nothing. Test older manifests only
   in the disposable environment. A newer song may no longer open in an older version.

For Linux, run the same local test on Linux and rehearse with the previous AppImage in a temporary
writable directory. Check that the program fetches `latest-linux.yml`, waits for a click to download,
and replaces the AppImage only on a quiet close. Check the version after reopening. From a read-only
folder and from the previous Debian package, check that **Open release page** opens the fixed release
in the browser without a package download by the program or a password prompt. A checkout offers nothing.

For the Mac, `node --test updates.test.cjs` runs on any system. On a Mac, rehearse with the previous version and a local server
as above. Check that only `latest-mac.yml` is requested, that **Open release page** opens the fixed release in the browser,
and that a song and its audio are there after dragging the new version over the old one.

## Publish only with the maintainer's approval

Use the fixed release tagged `app` in `mkecasewire/bloodline-daw`. Leave the companion release alone.
Upload the versioned installer and blockmap, the AppImage, the Debian package and the `.dmg` first. Keep earlier assets available for differential updates.
Download and check the files, then replace the manifests last, **latest.yml** for Windows, **latest-linux.yml** for Linux and **latest-mac.yml** for the Mac. This makes the version visible to installed
copies. Repeat the previous-version test against the real release using the unmodified previous packages.
For a repair, publish a higher version. Do not roll back song data or offer a downgrade.
