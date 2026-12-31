# Release the Windows and Linux apps

Only the maintainer publishes a release. The build and the tests below publish nothing.

## Prepare Windows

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

## Publish only with the maintainer's approval

Use the fixed release tagged `app` in `mkecasewire/bloodline-daw`. Leave the companion release alone.
Upload the versioned installer and blockmap, the AppImage and the Debian package first. Keep earlier assets available for differential updates.
Download and check the files, then replace the manifests last, **latest.yml** for Windows and **latest-linux.yml** for Linux. This makes the version visible to installed
copies. Repeat the previous-version test against the real release using the unmodified previous packages.
For a repair, publish a higher version. Do not roll back song data or offer a downgrade.
