# Companion app

A small program for Windows, macOS and Linux that runs VST3 and CLAP effects and instruments for Bloodline. How it works, and why it is safe to run next to a browser, is
in [docs/design/companion.md](../docs/design/companion.md).

## Build

You need CMake 3.20 and a C++17 compiler. CMake downloads the parts of Steinberg's VST3 kit it needs, and the headers of
[CLAP](https://github.com/free-audio/clap), each at a fixed version. For Windows it also downloads [cwASIO](https://github.com/s13n/cwASIO), which is written in C.

```sh
cmake -S companion -B out/companion                      # on Windows, with Visual Studio; on a Mac, with the command line tools of Xcode
cmake --build out/companion --config Release
```

On a Mac this makes `Bloodline Companion.app`. It is for the kind of processor it is built on. Plugins for Intel only are listed as failed.

The Windows program says in the properties of its file what it is, whose and which version, from `src/windows/about.rc.in`. The version is that of the
Mac, in `src/mac/Info.plist.in`. Antivirus programs distrust a file that does not say this.

To build the Windows program on Linux, install `mingw-w64` and add `-DCMAKE_TOOLCHAIN_FILE=mingw.cmake` to the first command. Without
that, Linux builds its own companion. For its windows it needs the headers of GTK 3 and X11, and `pkg-config`; on Ubuntu, install `libgtk-3-dev`, `libx11-dev` and `pkg-config`.

## Package it for other Macs

`companion/packaging/mac/package.sh` builds `Bloodline Companion.app` for Apple and Intel processors from macOS 11 on, gives it its icon, signs
it and packs it as `out/companion-mac/Bloodline-Companion-<version>-mac.zip`. The version stands in `src/mac/Info.plist.in`. Words behind the command
go to CMake. It needs only the command line tools of Xcode and CMake, and publishes nothing.

The signature names no maker, because that takes an Apple developer account. macOS therefore blocks a downloaded copy until the user
allows it, as [the guide](../docs/guide/plugins.md#on-a-mac) describes, and may ask about folders again after each new version.
The app runs with Apple's hardened runtime and one exception from it, `disable-library-validation`: without it, no plugin loads, because plugins are signed
by their makers. Do not add another one without a plugin that needs it.

## Package it for other Linux computers

`companion/packaging/linux/package.sh` packs the program, its icon and the licences as
`out/companion-linux/Bloodline-Companion-<version>-linux.tar.gz`, for 64-bit PCs. The version is that of the Mac. Words behind the command go to CMake.
It must run on Ubuntu 22.04, and refuses to pack a program that needs anything newer or another library. In a container:

```sh
docker run --rm -v "$PWD":/bloodline ubuntu:22.04 sh -c 'apt-get update && apt-get install -y ca-certificates cmake g++ git libgtk-3-dev libx11-dev pkg-config &&
  /bloodline/companion/packaging/linux/package.sh -DTEST_PLUGIN=ON'
companion/packaging/linux/check.sh out/companion-linux/Bloodline-Companion-*-linux.tar.gz out/companion-linux/build/Rude.vst3
```

The second command unpacks it into a new folder and runs the tests below with it. The workflow does both and keeps the file for a week. It publishes nothing.

It is an archive and not an AppImage. An AppImage runs from a folder that is gone when it ends, and the address `bloodline-companion:` and the helpers
start the program by its path. The program also brings no libraries: GTK 3, libX11 and the C++ library are those of the system, which a plugin
in the same process uses too. An AppImage would have nothing more to hold.

## Where things are

`src/` holds what is the same everywhere, and includes no header of any system. What it needs from one is in `src/platform.h`. Each of
`src/windows/`, `src/linux/` and `src/mac/` implements that and `src/files.h`, and has `main` and a `sources.cmake` with its files, its parts of the
VST3 kit and how its programs are linked, so that `CMakeLists.txt` stays as it is. `clap.cpp` runs CLAP plugins the way
`plugin.cpp` runs VST3 plugins, and `clap_system` of each system loads them. `check.mjs` does the same with `test/windows.mjs`, `test/linux.mjs`
and `test/mac.mjs`.

`driver.h` is what the companion needs from a [driver for sound](../docs/design/sound-driver.md), and `driver.cpp` the process that holds one. Only Windows
has drivers, in `src/windows/driver.cpp`. The other systems get `no_driver.cpp`. `driver_page.cpp` has the words of the page.

## Try it

Start `BloodlineCompanion.exe` (or `out/companion/BloodlineCompanion` on Linux, where `--log` prints the code for pairing too). Serve the repository's folder, for example with `python -m http.server 4173 --bind 127.0.0.1`,
and open <http://localhost:4173/tools/pages/plugins.html>.

On a Mac, start `Bloodline Companion.app`. With `--log` behind the program inside it, the code for pairing is printed too.

## Test

Build with `-DTEST_PLUGIN=ON`, copy `Rude.vst3` into a folder `VST3` next to the program, leave `Answer.exe` beside it, and run
`node companion/check.mjs <path to BloodlineCompanion.exe>` with Node 22. `node --test web/companion.test.mjs` tests the page's
side alone. On Linux, set `WINE=wine` and `LANG=C.UTF-8` for the first, and run it under `xvfb-run`.

`test/clap.mjs` tests CLAP plugins with some of its own, which it puts into a temporary folder:
`node companion/test/clap.mjs <path to BloodlineCompanion.exe> <path to RudeClap.clap>`. Under Wine it needs `openbox` and `xdotool` too.
On Windows itself it leaves out the window of the plugin. On a Mac the plugin presses its own knob.

On Windows, `-DTEST_PLUGIN=ON` also builds `DriverTest.exe` and a made-up driver, `MadeUpDriver.dll`, which must stay beside it. Run `DriverTest.exe` as an
administrator: it registers that driver with Windows, tries all sample forms and faults in 15 seconds and takes it out again. Under Wine, `wine DriverTest.exe` is enough.
The made-up driver is for tests only and does not belong in a release.

`-DTIMER_DRIVER=ON` puts a made-up interface that is only a timer in the place of the system's drivers, on every system. `check.mjs` then also tries the words and the
sound of [a driver](../docs/design/sound-driver.md) for 20 seconds. It wants a quiet computer. Never publish such a build.

On a Mac, `-DTEST_PLUGIN=ON` puts `Rude.vst3` where the companion finds it, inside its bundle, so nothing has to be copied:
`node companion/check.mjs "out/companion/Bloodline Companion.app/Contents/MacOS/Bloodline Companion"`. It gets a made-up
home folder and made-up drives there, so nobody's files are looked at, and it does not start while a companion is running. The last part opens `bloodline-companion:`, so no other copy of the companion may be registered.

`out/companion/FilesTest`, which is built with it, breaks every rule about files on a Mac, also in a made-up folder. It takes half a minute.

For the native Linux build:

```sh
cmake -S companion -B out/companion -DTEST_PLUGIN=ON -DTIMER_DRIVER=ON
cmake --build out/companion --parallel
mkdir -p ~/.vst3/Rude.vst3/Contents/x86_64-linux
cp out/companion/Rude.vst3 ~/.vst3/Rude.vst3/Contents/x86_64-linux/Rude.so
xvfb-run -a sh -c 'openbox & node companion/check.mjs out/companion/BloodlineCompanion'
xvfb-run -a -s '-screen 0 1280x900x24' sh -c 'openbox & node companion/test/linux_window.mjs out/companion/BloodlineCompanion'
xvfb-run -a sh -c 'openbox & node companion/test/clap.mjs out/companion/BloodlineCompanion out/companion/RudeClap.clap'
```

They need `xvfb`, `openbox`, `xdotool`, `xdg-utils`, `imagemagick`, `x11-utils` and `weston`. The companion gets a made-up home folder with the plugins of `~/.vst3`, and the check
does not start while a companion is running. The keyboard is pressed for real, so on a desktop of your own leave it alone meanwhile. The second drags, resizes and closes the window of the test plugin.
The third needs nothing installed: it uses CLAP plugins of its own in a made-up home folder.
The first and the third wait a minute for a plugin that never answers. `node --test companion/test/waiting.test.mjs` tests how they read the code for pairing.

## Release

Build all three from one commit, so that nobody has to update twice: give a pull request that changes `companion/` the label `companion` and push to it. The
workflows Companion, Companion Linux and Companion Mac then build, check and keep the files. Publish them together with a website that knows what they can do,
once [signing](../docs/design/windows-signing.md) is set up with the signed `.exe` of the workflow Windows release in place of that of Companion,
with `LICENSE-vst3sdk.txt`, `LICENSE-clap.txt` and `LICENSE-cwasio.txt` beside them. The three files keep their names, because Bloodline links to them.

## The search for Live sets

It lists folders and opens no files. The music, documents and desktop folders come first, with all that is in them. Then come the
drives, the one with Windows last, each level of folders before the next, so that one full folder does not hold up the others.

## Files

The list of plugins, the paired pages and whether they may find Live sets and hear the inputs of sound drivers are in `%LOCALAPPDATA%\Bloodline Companion`, on a Mac in
`~/Library/Application Support/Bloodline Companion`. On Windows, each start also tells Windows,
for this user alone, that the address `bloodline-companion:` opens this program (`HKEY_CURRENT_USER\Software\Classes\bloodline-companion`),
so that Bloodline can start it. On a Mac the address stands in the program's `Info.plist`, and each start tells macOS where the program is. To take that back,
delete the program, or run
`/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u <path to the .app>`.
On Linux, those files are in `$XDG_DATA_HOME/bloodline-companion` (or `~/.local/share/bloodline-companion`), which only you can read, with an empty
file `running` that shows a second start where the first is. Each start
also puts `bloodline-companion.desktop` right in the folder `applications` beside it, and names it in `~/.config/mimeapps.list`, so that the address
opens this program, with `bloodline-companion.png` as its icon if that lies beside the program. To take that back, delete the first and the lines with `bloodline-companion` in the second.
Nothing else is written, and nothing is installed. The VST3 kit's licence is in [LICENSE-vst3sdk.txt](LICENSE-vst3sdk.txt), that of the headers of CLAP in
[LICENSE-clap.txt](LICENSE-clap.txt), and that of cwASIO in [LICENSE-cwasio.txt](LICENSE-cwasio.txt). VST is a registered trademark of Steinberg
Media Technologies GmbH. ASIO is a trademark of Steinberg Media Technologies GmbH.

On Linux the window is made with GTK 3 (LGPL 2.1 or later), which most desktops have already. It is not part of the program, which opens
the one of the system (`libgtk-3.so.0`) when it starts, and only for its own window: `src/linux/window.cpp` says why.
