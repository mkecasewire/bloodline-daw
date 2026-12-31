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
