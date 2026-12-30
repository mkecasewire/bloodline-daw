# The companion on a Mac: what a trial found

A small program, `companion/src/mac/trial.mm`, was made to learn what is true for VST3 plugins on a Mac before
[the companion](companion.md) is carried over. It ran on macOS 26.6 on an Apple chip, with one screen of two pixels per point.

**No plugin of another maker was on that Mac.** Everything below was seen with 13 made-up plugins, built from
`trial_plugin.mm`, and with six example plugins of Steinberg's kit, built there. These questions stay open until real ones are
installed:

- how many real plugins load;
- how many are for Intel only;
- whether plugins that other makers signed load, and what they do to the window.

A second screen was not tried either.

## Run it

```sh
cmake -S companion/src/mac -B out/trial && cmake --build out/trial
out/trial/trial <path of a .vst3> --window          # ten seconds; add --stay to pull at the window by hand
node companion/src/mac/trial_all.mjs out/trial/trial --window    # all installed plugins, counted without names
```

The made-up plugins are in `out/trial/plugins`; a folder at the end of the last command is searched instead of the usual two,
`/Library/Audio/Plug-Ins/VST3` and the same in the user's home. The sound goes nowhere. The command line tools of Xcode are enough; Xcode itself is not needed.
Add `-DCMAKE_OSX_ARCHITECTURES=x86_64` to build for Intel, or `"arm64;x86_64"` for both.

## Results

| Plugins | Tried | Work | Refused | Crash | Hang | Intel only |
|---|---|---|---|---|---|---|
| Made up | 13 | 6 | 1, without a signature | 2 on purpose, 1 with a damaged signature | 2 on purpose | 1 on purpose |
| Examples of the kit | 6 | 5 | 1, not stereo | 0 | 0 | 0 |
| Of other makers | 0 | | | | | |

"Work" means ten seconds of sound that is finite and not silent, settings that were saved and loaded, and a window, if there is one,
that always had the size the plugin said.

## The kit

- `module_mac.mm` does not compile without automatic reference counting (`-fobjc-arc`). `threadchecker_mac.mm` does not mind it.
- `macmain.cpp` is C++ and belongs into plugins, not into the host.
- A plugin is a folder. `Module::create` takes its path and calls `bundleEntry` and `bundleExit` itself.
- `fesetenv (FE_DFL_DISABLE_DENORMS_ENV)` on the audio thread does on an Apple chip what `_mm_setcsr` does on Intel.

## The window

- `NSApplicationActivationPolicyAccessory` and `[NSApp run]` on the main thread are enough for windows without an icon in the Dock. The timers of
  plugins run in that loop. `dispatch_sync` to the main queue does what `SendMessageW` does on Windows.
- **Sizes are in points, and no scale factor is sent.** With two pixels per point, the size of the plugin, of its view and of
  the window's inside were the same number each time. Three of the examples do offer to take a factor, but fit without one.
- A plugin may ask for a size while it is still being attached, so its frame must be set and the window must exist before `attached`.
- **Resized by the user:** `windowWillResize:toSize:` asks the plugin with `checkSizeConstraint`, and `windowDidResize:` tells it with
  `onSize`. Steps, a smallest size, and a plugin that says it can be resized but allows only one size all worked. The trial did this
  by calling the same functions, not with a mouse.
- **Resized by the plugin:** `resizeView` sets the window and then calls `onSize`. A Mac counts from the lower left corner,
  so the window has to be moved as well for its upper edge to stay.
- **Closed and shown again:** as on Windows, the button only hides the window. It came back with the same size.
- **Second screen:** not tried. The trial moves the window there if there is one, and prints it when the pixels per point change.

## Crashes and hangs

A plugin that crashes, while it is loaded or while it plays, ends only its own process, with signal 11. One that hangs does so until its process
is ended from outside; `trial_all.mjs` does that after 30 seconds. The others ran on meanwhile. So one process for each plugin
works here as on Windows. macOS keeps a report of each crash in `~/Library/Logs/DiagnosticReports`.

## Signatures

| The program | A plugin signed only for this Mac | Without a signature | Code changed after signing |
|---|---|---|---|
| Signed for this Mac only, as the compiler does | loads | refused | process killed |
| The same with the hardened runtime | refused | refused | refused |
| The same with `com.apple.security.cs.disable-library-validation` | loads | refused | process killed |
| Without any signature | does not start on an Apple chip | | |

- A library that another maker had signed, not a plugin, loaded and was refused in the same way. So plugins of other makers should load too, but that
  was not seen.
- Apple requires the hardened runtime for programs that it notarises. **A published companion therefore needs that entitlement**; one that people build
  themselves needs nothing.
- A plugin with damaged code kills the process instead of giving an error. The scan has to take that as a failed file, as it does with a crash.
- Files with the mark of a download (quarantine) were not tried.

## Intel plugins

A program for Apple chips cannot load a plugin that is for Intel only: it is refused with an error, not a crash. The reverse is also refused.
The trial built for Intel ran the Intel plugin through Rosetta without a change to the source, with the same sound. A second helper is therefore possible: the
companion itself stays as it is, and starts the Intel program for the files that need it.

**Recommendation: Apple chips only at first**, and show Intel plugins in the list of failed ones with that reason. This does not rest on numbers yet.

- For a second helper: a plugin that the owner needs is for Intel only.
- Against it: a second program to build, sign and test, Rosetta must be installed, and it would stop working:
  [Apple keeps Rosetta up to macOS 27](https://developer.apple.com/documentation/apple-silicon/about-the-rosetta-translation-environment), and after that only for some old games.
- To keep the way open: the process of a plugin should be started by a path that is chosen for each file.

The kind can be read without loading the plugin, for example with `lipo -archs` or `CFBundleCopyExecutableArchitecturesForURL`.

**For the owner to decide:** whether to agree to this start, once `trial_all.mjs` has counted the plugins on a Mac that is used for music.
