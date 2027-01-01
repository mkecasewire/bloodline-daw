# Bloodline as an installed program

One program for Windows that a wizard installs. It shows Bloodline in a window of its own, works without a network, and brings the
[companion](companion.md) along, so plugins and [ASIO drivers](sound-driver.md) need no second download and no code to type. The website stays as it is, and both are
the same site from the same code. macOS and Linux come later: what belongs to one system stays in few places.

This is the contract between the parts. Where the code turns out to need something else, change this page in the same pull request.

## The window: Electron

| | Good | Bad |
|---|---|---|
| **Electron** (MIT), chosen | The same browser engine on Windows, macOS and Linux, with MIDI, folders and choice of the sound output. A session can run it on Linux. It is the version we tested, not the one a computer happens to have | About 130 MB to download and 400 MB installed. It needs a new version of Electron every few weeks |
| WebView2 | A few MB, Windows has it | Windows only. macOS and Linux would show another engine, WebKit, which has no Web MIDI |
| Tauri | A few MB | Uses WebView2, and WebKit elsewhere, so the same gap. Adds Rust |
| A browser's "install this page" | Nothing to build | No companion, no wizard, no `.als` files |

Tried on 31 December 2026 on Linux with Electron 45.8.3: today's site starts unchanged, keeps files, plays sound and closes. The program for Windows was packed there too,
but **nothing ran on Windows yet**.

JavaScript in `web/` still has no dependencies. `desktop/` has its own `package.json`, with tools for building, the one for updates and ONNX Runtime for [splitting songs](ai-stems.md).

## Parts

```
desktop/main.cjs      the program: window, files of the site, what it answers to the page
desktop/preload.cjs   the only way from the page to the program: window.bloodlineDesktop
desktop/<part>.cjs    one file for each part below, called with one line from main.cjs
web/desktop.js        the page's side. Everything there does nothing in a browser
dist/                 the site as `node tools/build.mjs` makes it, unchanged
```

- **The address** of the page is `bloodline://app/`. Songs belong to it, so it must never change. `main.cjs` answers it with the files of the site and nothing else; there is no
  server and no port. The offline worker of the website does not run here.
- **The page is not trusted more than a website:** no Node, a sandbox, one list of names it may ask for (`ASKS` in `preload.cjs`), and every answer checks who asks. Links open in the
  person's browser. A song is a stranger's file: nothing that stands in one may reach a name that reads, writes or starts something.
- **One program at a time.** Starting it again shows the window, and hands over the files that were opened.
- `web/desktop.js` exports `desktop`, which is `null` in a browser. A part adds its functions there and calls `bloodlineDesktop.ask(name)` or `.on(name)`.

## The companion inside

`BloodlineCompanion.exe` is installed beside the program, in `resources/companion/`, and started by it with `--app`:

- The program writes a new random key of 64 hex digits and a line break to its input, for this one run. The companion answers with one line, `{"port":51234}`, and
  listens there: a free port, so that it is not in the way of a companion that serves the browser.
- It accepts only the origin `bloodline://app` with this key. The ordinary companion never accepts that origin.
- It has no window of its own and no entry in the taskbar. It asks nothing about Live sets and inputs: the page is part of the installed program, and starts each search only when the person wants it.
  Choosing a folder of sounds still opens the system's window.
- When its input closes, it ends, with all plugins. If it ends by itself, the program starts it again once and tells the page.
- It keeps its files in `companion` in the folder of the data, apart from those of the other one.

The page gets `{ url, key }` from `ask('companion')` and is paired at once. The button **Companion** in the bar and all words about downloading it do not show. The policy in `index.html` allows only port
47813, so `main.cjs` serves that page with this port in its place, and changes nothing else.

## Songs

**They stay where they are kept today,** in the storage of the page, only that this now lies in the person's own folder: `%LOCALAPPDATA%\Bloodline\data`, on Linux and macOS the
usual place of the system. No browser clears it. So the site needs no second way to store songs.

People expect files that they can see. So **copies in a folder**, which exist already, are on from the beginning: `Documents\Bloodline` has a `.bloodline` file for each song. **Show in folder** opens it.

**Songs from the browser.** No program can read the storage of a browser. So the website and every copy of Bloodline get **Move to the Bloodline app…**: it makes a backup with all songs. The program
offers **Bring songs from your browser…**, finds that backup in the downloads, and brings the songs in with what exists already (`readBackup`). The browser keeps its songs.

## Files

`.bloodline` and `.bloodbackup` open in the program. For `.als`, `.rpp`, `.dawproject`, `.mid` and the others it is only offered under **Open with**: they belong to other programs, and an
installer must not take them. A file that was opened, dropped or chosen goes the way that a dropped file goes in the site (`pathOf(file)` says where it lies, so an Ableton set finds its recordings beside it).

## The wizard

[electron-builder](https://github.com/electron-userland/electron-builder) (MIT) with NSIS (zlib licence). Welcome, licence, folder, shortcuts, progress, **Start Bloodline**. For this user alone, so Windows does not ask for an
administrator. The program goes to `%LOCALAPPDATA%\Programs\Bloodline`.

Both Windows packaging commands require the companion executable. Before an update or uninstall, the wizard uses native
PowerShell to ask only the installed copy to close. If it cannot check the path or the program stays open, setup stops.

An update runs the old uninstaller. A temporary subkey under each shared **Open with** list protects other programs’ values
from older uninstallers that checked only for subkeys. The new installer removes its temporary entries. The uninstaller
removes only Bloodline’s values and checks both values and subkeys before removing a shared key.

**Uninstalling** removes the program, the kinds of files and all else that was registered. It asks about the songs, with **Keep them** as the default. An update never asks and never touches them.
`Documents\Bloodline` always stays. Only a full uninstall clears the updater cache.

The name of the program for Windows is `io.github.mkecasewire.bloodline`, in electron-builder's `appId`. It must never change, or an update installs a second copy.

## Updates

[electron-updater](https://www.electron.build/auto-update) (MIT) looks at one fixed release with the tag `app` in `bloodline-daw`, at the start and once a day. It says that there is a new version, downloads it when the
person says so, checks its SHA-512, and installs it when the program closes. Never while a song plays or records. It can be switched off in Preferences, and it sends nothing but the
request for the file. Without a signature, whoever controls that GitHub account controls the update, as with the website.

A release has the installer, its `.blockmap` and `latest.yml`, which is uploaded last. Nobody publishes one without the maintainer.

## Without a signature

The first installer is not signed. Windows then says "Windows protected your PC", and the person has to click **More info** and **Run anyway**. Windows 11 with **Smart App Control** switched on refuses it entirely.
Signing would show a name, and lets trust grow from one version to the next, but the warning can still come at first, whatever the certificate costs.
So nothing may depend on being signed, and everything must be ready for it: [Signing the Windows programs](windows-signing.md), which is not set up yet.

## Who builds what

| Part | Owns |
|---|---|
| The companion inside | `--app` in `companion/`, `desktop/companion.cjs`, `web/companion.js` |
| The wizard | `desktop/builder.json`, `desktop/installer.nsh`, `.github/workflows/desktop.yml` |
| Opening files | `desktop/files.cjs`, the way in from `web/main.js` |
| Songs from the browser | `web/move-songs.js`, `desktop/downloads.cjs` |
| Songs as files | `desktop/copies.cjs`, `web/folder-copies.js` |
| Updates | `desktop/updates.cjs`, `app/desktop_updates.blood` |
| Like a program | `desktop/window.cjs`: title, size, full screen, sleep, taskbar |
| Words and guide | sentences that speak of a browser, `docs/guide/windows.md`, licences |

`desktop/check.cjs` starts the program and looks whether the page has what it needs. Each part adds a line or two.

## Licence notices

Set `"afterPack": "./licences.mjs"` in `desktop/builder.json`. If the wizard already has an afterPack hook, call
`await (await import('./licences.mjs')).default(context)` from it. This runs after copying the site and the companion and before
making the installer. It writes the list and the notices for **Guide › Pages › About** into `resources/site/licences/`.
A missing notice stops packing. The website needs none of these extra files.
