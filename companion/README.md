# Companion app

A small Windows program that runs VST3 effects and instruments for Bloodline. How it works, and why it is safe to run next to a browser, is
in [docs/design/companion.md](../docs/design/companion.md).

## Build

You need CMake 3.20 and a C++17 compiler. CMake downloads the parts of Steinberg's VST3 kit it needs, at a fixed version.

```sh
cmake -S companion -B out/companion                      # on Windows, with Visual Studio
cmake --build out/companion --config Release
```

To build the Windows program on Linux, install `mingw-w64` and add `-DCMAKE_TOOLCHAIN_FILE=mingw.cmake` to the first command. Without
that, Linux builds its native companion (`BloodlineCompanion`, printing pairing codes with `--log` until PR #374 adds its window), and
macOS builds a placeholder program.

## Where things are

`src/` holds what is the same everywhere, and includes no header of any system. What it needs from one is in `src/platform.h`. Each of
`src/windows/`, `src/linux/` and `src/mac/` implements that and `src/files.h`, and has `main` and a `sources.cmake` with its files, its parts of the
VST3 kit and how its programs are linked, so that `CMakeLists.txt` stays as it is. `check.mjs` does the same with `test/windows.mjs`, `test/linux.mjs`
and `test/mac.mjs`.

## Try it

Start `BloodlineCompanion.exe` (or `out/companion/BloodlineCompanion --log` on Linux). Serve the repository's folder, for example with `python -m http.server 4173 --bind 127.0.0.1`,
and open <http://localhost:4173/tools/pages/plugins.html>.

## Test

Build with `-DTEST_PLUGIN=ON`, copy `Rude.vst3` into a folder `VST3` next to the program, leave `Answer.exe` beside it, and run
`node companion/check.mjs <path to BloodlineCompanion.exe>` with Node 22. `node --test web/companion.test.mjs` tests the page's
side alone. On Linux, set `WINE=wine` and `LANG=C.UTF-8` for the first, and run it under `xvfb-run`.

For the native Linux build:

```sh
cmake -S companion -B out/companion -DTEST_PLUGIN=ON
cmake --build out/companion --parallel
mkdir -p ~/.vst3/Rude.vst3/Contents/x86_64-linux
cp out/companion/Rude.vst3 ~/.vst3/Rude.vst3/Contents/x86_64-linux/Rude.so
```

## The search for Live sets

It lists folders and opens no files. The music, documents and desktop folders come first, with all that is in them. Then come the
drives, the one with Windows last, each level of folders before the next, so that one full folder does not hold up the others.

## Files

On Windows, the list of plugins, the paired pages and whether they may find Live sets are in `%LOCALAPPDATA%\Bloodline Companion`. Each start also tells Windows,
for this user alone, that the address `bloodline-companion:` opens this program (`HKEY_CURRENT_USER\Software\Classes\bloodline-companion`),
so that Bloodline can start it. On Linux, those files live in `$XDG_DATA_HOME/bloodline-companion` (or `~/.local/share/bloodline-companion`) with mode `0700` on the folder and `0600` on files. Nothing else is written, and nothing is installed. The VST3 kit's licence is in [LICENSE-vst3sdk.txt](LICENSE-vst3sdk.txt). VST is a registered trademark of Steinberg
Media Technologies GmbH.
