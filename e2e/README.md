# Browser tests

These run the real modules in `web/` in Chromium, Firefox and WebKit: playback through the real worklet and engine, the
autoplay rule, decoding, storage, export, and what happens when something breaks. The product itself has no dependencies;
Playwright is only installed here.

## Run everything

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

A change in `web/` needs no build. Arguments go to Playwright:

```sh
npm --prefix e2e test -- --project=firefox tests/storage
```

## How it works

- `run.mjs` puts `web/`, the `.wasm` files of `dist/` and `page/` together in `out/site`, serves that with `tools/serve.mjs`, and
  starts Playwright. On Linux it gives the browsers a silent PulseAudio output of their own.
- `page/harness.js` connects the modules the way `web/main.js` does and offers `bl` to the tests. `page/tap.js` records
  what the engine sends to the speakers, so tests compare the samples themselves.
- Tests wait for reports, states or events, never for a time. The one exception shows that nothing starts by itself before
  the first click.
- Tests that measure time are marked `@alone` and run one after another at the end.
- `tests/crash.spec.mjs` is about the built app: it kills the browser and looks at what the next start finds. It needs a full
  `node tools/build.mjs`, and is skipped without `dist/app.wasm`, on Windows and in WebKit.
- The files in `page/fixtures/` are half a second of 440 Hz on the left and 880 Hz on the right, from
  `ffmpeg -f lavfi -i "aevalsrc=0.5*sin(2*PI*440*t)|0.25*sin(2*PI*880*t):s=44100:d=0.5"`. All WAV files are made in code.

## What this cannot show

- **Playwright's WebKit is not Safari.** It shares Safari's page engine, but on Linux it decodes audio with GStreamer and
  has its own audio output and storage limits. Try decoding, interruptions and storage in Safari on a Mac and an iPhone.
- **Simulated:** full storage in WebKit, which has no setting for it, and an interruption such as a phone call in all three.
- **Not covered:** real sound cards and their dropouts, changing the output device, and the interface: these tests use
  the modules without `web/main.js`.
- **Skipped, because it does not work:** saving an edit while the page closes (all three), and sound without a hold-up
  during an export (WebKit).
