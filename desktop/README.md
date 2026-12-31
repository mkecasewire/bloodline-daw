# Windows installer

Build the site at the repository root with `blood pkg fetch` and
`node tools/build.mjs`. You can copy the resulting `dist/` from Linux.
On Windows with Visual Studio C++ tools, CMake, Windows PowerShell and Node 24,
run these commands from the repository root.

```powershell
cmake -S companion -B out/companion
cmake --build out/companion --config Release --parallel
cd desktop
npm ci
npm run setup:win
```

The unsigned setup file goes to `out/desktop/Bloodline-Setup-<version>.exe`.
Set the version in `desktop/package.json`. The wizard artwork comes from
`web/icons/bloodline-512.png`. Neither packaging command publishes a release.

For a Linux layout check, put the Windows companion at
`out/companion/Release/BloodlineCompanion.exe` and build the site first.
From `desktop/`, run `npm ci` and `npm run pack:win`. Inspect
`out/desktop/win-unpacked/resources/` for the application archive,
`site/` and `companion/`. This skips the wizard and Windows runtime checks.

Setup installs for the current user. Choose an empty application folder,
separate from your music. When updating, save any open song when prompted.
If Bloodline stays open, close it normally and try setup again.
Uninstall keeps local songs and settings by default. Only an interactive
uninstall offers to delete local data. Copies in Documents stay in place.

The Windows app workflow builds the site on Linux and runs setup on
Windows Server 2022. Run it manually or use the round label on a private
pull request. Public pull requests run it automatically. It checks silent
installation, launch, file registration and song retention after removal.
Download the installer from the workflow artifacts within seven days.

# Linux packages

Use Node 24 and ImageMagick with the same site build in `dist/`. Build the
companion on Ubuntu 22.04 with CMake, make, g++, pkg-config, libgtk-3-dev and
libx11-dev. A newer system can introduce symbols that the oldest supported
system does not have.

```sh
companion/packaging/linux/package.sh
cd desktop
npm ci
npm run setup:linux
```

The output in `out/desktop/` includes `Bloodline-<version>-amd64.deb`,
`Bloodline-<version>-x86_64.AppImage` and `latest-linux.yml`. Both packages
contain the same site, notices and executable companion. Only the AppImage
appears in the update file. Nothing is published.

On Debian and Ubuntu prefer the Debian package. It includes electron-builder's
AppArmor profile and install and removal scripts. It registers Bloodline song
and backup types and advertises other formats for Open With, without writing
defaults for them. Which of those formats appear depends on the desktop's
MIME database. Removing or purging the package leaves personal files alone.

On other distributions, make the AppImage executable and open it. It does
not need FUSE 2. The Linux app workflow builds both packages and runs
`desktop/linux/check.sh` on a fresh Ubuntu 24.04 runner. That script installs
and purges the package, so run it only on a disposable machine.
