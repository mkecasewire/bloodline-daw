# Browser tests

These run the real modules in `web/` in Chromium, Firefox and WebKit: playback through the real worklet and engine, the
autoplay rule, decoding, storage, export, and what happens when something breaks. The files `tests/app-*.spec.mjs` use the
whole built app. The product itself has no dependencies; Playwright is only installed here.

GitHub runs all of them in Firefox and in Chromium for a pull request with the label `round`, and on main. Look for the jobs
`browser-tests`; two machines share the tests in Firefox. A failed one keeps a picture of the page and what was in it for a week.

## Run everything

Not expected for a pull request: [AGENTS.md](../AGENTS.md#check-your-work) says what is. To repeat one test, name its file as below.

```sh
npm --prefix e2e test
```

That runs the unit tests in `web/` and `tools/`, then the browser tests. It takes about two and a half minutes. Once, before that:

```sh
node tools/build.mjs                               # makes the .wasm files in dist/; see AGENTS.md
npm --prefix e2e ci
cd e2e && npx playwright install --with-deps       # the three browsers
sudo apt-get install pulseaudio                    # Linux without a sound card: Firefox plays nothing without an output
```

A change in `web/` needs no build, except one in `index.html`. Arguments go to Playwright:

```sh
npm --prefix e2e test -- --project=firefox tests/storage
```

## Check panels in WebKit

Set `WEBKIT_PANELS=all` to open the demo and check each panel at 1440 × 900 in the light theme.
To look at one panel again, use part of its name. The pictures go in the test's `panels` folder
under `e2e/out/results-alone/`. These commands set `CI=1` to skip the unit tests.

```sh
CI=1 WEBKIT_PANELS=all npm --prefix e2e test -- --project=webkit
CI=1 WEBKIT_PANELS=limiter npm --prefix e2e test -- --project=webkit tests/webkit-panels.spec.mjs
```

## How it works

- `run.mjs` puts `dist/`, `web/` and `page/` together in `out/site`, serves that with `tools/serve.mjs`, and
  starts Playwright. On Linux it gives the browsers a silent PulseAudio output of their own.
- `page/harness.js` connects the modules the way `web/main.js` does and offers `bl` to the tests. `page/tap.js` records
  what the engine sends to the speakers, so tests compare the samples themselves.
- Tests wait for reports, states or events, never for a time. The one exception shows that nothing starts by itself before
  the first click.
- `tests/app-features.spec.mjs` has one short way through each larger feature. It finds commands with Ctrl+K and reads the
  song from the browser's storage, so it holds when a button moves. Add a test there with a new feature that uses files, sound
  or storage.
- Tests that measure time are marked `@alone` and run one after another at the end.
- `tests/crash.spec.mjs` is about the built app: it kills the browser and looks at what the next start finds. It needs a full
  `node tools/build.mjs`, and is skipped without `dist/app.wasm`, on Windows and in WebKit.
- The files in `page/fixtures/` are half a second of 440 Hz on the left and 880 Hz on the right, from
  `ffmpeg -f lavfi -i "aevalsrc=0.5*sin(2*PI*440*t)|0.25*sin(2*PI*880*t):s=44100:d=0.5"`. All WAV files are made in code.

## What this cannot show

- **Playwright's WebKit is not Safari.** It shares Safari's page engine, but on Linux it decodes audio with GStreamer and
  has its own audio output and storage limits. Try decoding, interruptions and storage in Safari on a Mac and an iPhone.
- **Simulated:** full storage in WebKit, which has no setting for it, and an interruption such as a phone call in all three.
- **Not covered:** real sound cards and their dropouts, changing the output device, and most of the interface.
- **Skipped, because it does not work:** saving an edit while the page closes (all three), and sound without a hold-up
  during an export (WebKit).

## Ten minutes by hand, in Firefox on Windows

What no test here can tell: real devices, Windows itself, and how it sounds. Use a copy of a song.

1. **Sound** (2 minutes). Play the song for a minute while you switch to other tabs. Listen for clicks and gaps.
2. **Microphone** (2 minutes). Press Record, arm a track, allow the microphone and record four bars to the metronome. The clip must
   sit on the beat. With an audio interface, look whether the panel names all its inputs.
3. **Devices** (2 minutes). Unplug the headphones during playback and plug them in again. The app must say what happened and play again.
4. **Files** (2 minutes). Drop a folder of samples from the Windows desktop on the page. Import an Ableton set and choose its folder.
5. **Saving** (1 minute). Press Ctrl+S, open the file again, close Firefox and start it again. The song must be as you left it.
6. **Keyboard** (1 minute). Play a few notes on a MIDI keyboard. Firefox asks before it lets the page hear it.
