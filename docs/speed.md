# Where time goes

Build first, then run `node tools/speed.mjs` on a quiet computer. The first row takes the largest share
of its aim. Above 100%, a block or frame ran late, or a person waited longer than intended.
Use `--only engine`, `--only app`, `--only large`, `--only browser` or `--only export` to narrow the run.
The browser needs Chrome or Chromium and uses a fresh profile. If one part fails, the rest run and
the command exits with an error. To add a row, call `add(name, cost, aim)` in the relevant tool in
`tools/speed/`. Cost and aim are milliseconds, except in the engine where both are percentages of a block.

Use `--compare ../other/dist` to take five pairs, alternating which build goes first. Only differences
above the [CI noise threshold](../AGENTS.md#measure-performance) appear. “Before” and “Now” are medians.
“Change” is the median of the paired changes. “Noise” shows four times the measured scatter.
Use `--dist path/to/dist` to point “Now” at another build. The report leaves the CI decision to `tools/bench.mjs`.

## Measurements on 31 December 2026

Linux x86-64, a virtual machine with four cores of an Intel Xeon at 2.10 GHz and 15 GB, Node 22.24.0, headless Chromium,
Blood 0.0.28. The medians of three runs of `node tools/speed.mjs`. Other builds ran on the same cores, with a load of 9 to 12,
so the slowest blocks and frames say more about them than about the app.

| Work | Time | Aim |
|---|---:|---:|
| Engine, median / p99 block | 4.22% / 215.92% | 100% |
| Play in arrangement / mixer / editor, p95 | 10.61 / 5.55 / 4.47 ms | 16 ms |
| Open mixer / edit 1,024 notes | 18.11 / 11.88 ms | 100 ms |
| Large song, load / write JSON | 72.30 / 19.50 ms | 1,000 / 100 ms |
| Large song, scroll while playing, p95 | 15.64 ms | 16 ms |
| Browser, open from storage | 840.40 ms | 1,000 ms |
| Browser, scroll work, p95 | 31.80 ms | 16 ms |
| Browser, import two seconds of WAV | 243.00 ms | 100 ms |
| Export one second of WAV | 152.34 ms | 1,000 ms |

The engine loops 125 ms at 48 kHz and times 128 blocks after warm-up. The app measures steps through
the first picture, before browser painting. The large song has 80 tracks, 4,000 clips and 100 automation
lanes. The browser times navigation through the stored song appearing, work per scrolling frame, and a
file drop until the imported clip appears. Export runs from the song plan through the last WAV bytes.

## What made it grow in half a day

Main at noon Pacific time on 30 December (`2abc3253`, Blood 0.0.24) against main on the morning of the 31st (`cabb822c`, Blood 0.0.28) and
[#739](https://github.com/mkecasewire/bloodline/pull/739) on top of it, on the computer above. Sizes do not depend on the load. Times are medians of five
rounds in turn.

| | 30 Dec, noon | Main | With #739 |
|---|---:|---:|---:|
| `app.wasm` | 8.72 MB | 14.33 MB | 14.33 MB |
| `engine.wasm` | 1.61 MB | 3.04 MB | 3.04 MB |
| Memory of the engine at rest | 4.46 MB | 10.68 MB | 2.88 MB |
| Memory of the app, just opened | 11.01 MB | 11.73 MB | 11.73 MB |
| Block, 128 tracks, no effects | 91 µs | 128 µs | 102 µs |
| Block, 16 tracks, no effects | 14.3 µs | 18.8 µs | 15.9 µs |
| Block, one empty track, stopped | 1.2 µs | 1.5 µs | 1.3 µs |
| Click on a clip, 4 / 40 tracks | 3.8 / 17.4 ms | as with #739 | 3.9 / 14.5 ms |

- **Memory.** The engine kept one of every instrument ready to copy, so each new one cost every page, used or not. Winds
  ([#424](https://github.com/mkecasewire/bloodline/pull/424)) took 1.1 MB and Bloodsynth 3.9 MB. Now only those that work out tables wait; [#691](https://github.com/mkecasewire/bloodline/pull/691) found and repaired the same.
- **Blocks.** With level lines for cells ([#503](https://github.com/mkecasewire/bloodline/pull/503)) a track's place in the launcher grew by
  4 KB, and every track copied it in every block, also with an empty launcher.
- **Every call.** The 128 keys of note repeat ([#472](https://github.com/mkecasewire/bloodline/pull/472)) lay inside the engine's record, 4 KB
  that each call moved in and out. With Blood 0.0.24 this added two thirds to an empty block; 0.0.28 had already won most of it back.
- **Size.** No single cause: nine tenths of the growth of `app.wasm` is code of new functions. Two thirds of it could be traced to
  commits, and none of them brought more than 0.12 MB. The readers and writers of
  other programs' files (Guitar Pro, MusicXML, LMMS, trackers, Audacity, Renoise, REAPER) are 0.5 MB together.
- **First picture.** It follows the size: 144 scripts instead of 95 and a larger `app.wasm`. On a second visit it came after about 0.42 s instead of
  0.29 s in six rounds, but the same comparison under more load stayed inside the noise.

## The first picture

Measured for [#874](https://github.com/mkecasewire/bloodline/pull/874) on 31 December 2026: second visits, with the service worker, in turn with main. The
time runs until after the frame with the first picture. Medians of five, then all five.

| | Main | With #874 |
|---|---:|---:|
| Scripts at the start | 186 | 134 |
| First picture | 258 ms (288, 251, 268, 247, 258) | 190 ms (192, 174, 177, 192, 190) |

- In main the scripts took 135 ms, because the browser found them one in another. Opening the storage took 38 ms, compiling and starting the app
  50 ms and drawing 16 ms, each after the one before.
- Announcing the scripts in the page won about 45 ms, and compiling the app while they come about 35 ms. Fewer scripts matter most on the
  first visit, which this does not measure.
- Tried without a gain: starting to compile from a script written in the page itself.

## The first visit over a slow line

Measured for [#948](https://github.com/mkecasewire/bloodline/pull/948) on 31 December 2026 with `node tools/first_visit.mjs`: headless Chromium with an empty
profile, 1.5 Mbit/s for everything together, 150 ms until each answer, files packed with gzip. Space is pressed as soon as the editor is there.

| | Main | With #948 |
|---|---:|---:|
| First thing seen | 1.0 s | 1.0 s |
| Editor there | 40.3 s, 7.47 MB | 40.2 s, 7.48 MB |
| Play sounds | 49.0 s, 9.09 MB | 47.1 s, 8.72 MB |
| Everything stored for use without a network | 73.6 s, 12.90 MB | 78.9 s, 12.90 MB |

- The line is busy the whole time, so only fewer bytes would bring the editor sooner. `app.wasm` is 6.8 of the 7.5 MB.
- Play came later because the files for use without a network shared the line with the engine. Now they wait for it.

## What has helped


- [#199](https://github.com/mkecasewire/bloodline/pull/199) combined pointer moves and cut drag work
  from 28 to 15.6 ms. [#208](https://github.com/mkecasewire/bloodline/pull/208) removed eight full-page
  copies with Canvas 2D. Hover fell from 7.2 to 2.7 ms, but full scroll rose from 8 to 8.8 ms.
- [#230](https://github.com/mkecasewire/bloodline/pull/230) cut drag work on the large song from
  31.5 to 16.5 ms. [#264](https://github.com/mkecasewire/bloodline/pull/264) hid unused canvases and
  cut scrolling from 24.9 to 20.7 ms. Caching wave pictures saved only 1–2 ms and did nothing for zoom.
- [#266](https://github.com/mkecasewire/bloodline/pull/266) gave playback time during Firefox exports
  on small CPUs. Gaps fell by about two thirds at the price of exports taking two to three times as long.
- [#315](https://github.com/mkecasewire/bloodline/pull/315) searched only visible rows for clip ends.
  Drag work fell from 18.6 to 15.4 ms. Compiling for size saved 26% in bytes but made steps 12–17% slower.
- [#739](https://github.com/mkecasewire/bloodline/pull/739) stopped copying the launcher for tracks that do not use it, which took a fifth off a
  block without effects.

## Not worth it: readers of other programs in a file of their own

Measured for [#813](https://github.com/mkecasewire/bloodline/pull/813) on 31 December 2026, by following the calls in an `app.wasm` with the names
of its functions, and counting what is left over without a reader.

- The nine readers in main (Live, REAPER, Renoise, trackers, Guitar Pro, LMMS, scores, Audacity, DAWproject) take 1.05 MB of 11.5 MB
  code. The largest are Live with 0.27 MB, scores 0.19 MB and DAWproject 0.14 MB. 0.08 MB of it writes files instead of reading them.
- Ardour, AAF, Hydrogen, ABC, Vital and DX7, in six open pull requests, add 0.41 MB: 1.46 MB together. A module of
  its own would also need a second copy of Blood's library.
- An `app.wasm` with the nine readers emptied is 8% smaller, both as it is and compressed. The first start took 534 ms instead of 539 ms, the
  middle of five each, with the files on the same computer. Single starts differed by more than 100 ms.
- What turns the result of a reader into a song, and the previews, lie in `app/` and use the session. They would not move along.

## Small or fast

On 31 December 2026 the app was built with `--opt s` for some hours. That made `app.wasm` smaller, but its work for each frame grew
by 20 to 40%, because small functions are then called instead of copied in, most of them in Blood's own UI library. So it has
`--opt 2` again. The medians of five runs by turns in Node with the song of `tools/large_song.mjs`, app.wasm alone, on the
computer above without other work:

| Work of one frame | 2f4bde85 (04:45 UTC) | Main, `--opt s` | Main, `--opt 2` |
|---|---:|---:|---:|
| Playing | 3.44 ms | 4.47 ms | 4.10 ms |
| Scrolling along | 3.96 ms | 5.44 ms | 4.29 ms |
| Zooming | 3.01 ms | 4.17 ms | 3.65 ms |
| Dragging a clip | 3.53 ms | 4.32 ms | 3.49 ms |
| Mixer while playing | 2.62 ms | 3.11 ms | 2.58 ms |
| Dragging a fader | 5.22 ms | 6.84 ms | 5.30 ms |
| `app.wasm`, compressed | 5.52 MB | 4.93 MB | 6.03 MB |

`--opt 1` is larger still (6.20 MB), and `--opt s --lto full` saves nothing (4.90 MB).

### Only the drawing code for speed

Tried for [#908](https://github.com/mkecasewire/bloodline/pull/908) on 31 December 2026 with Blood 0.0.28 and Clang 18, and not kept. Blood has one `--opt` for
the whole app and no mark for a function or a package that leaves it out. The parts it hands to Clang mix all packages, so a program
in `BLOOD_CC` has to mark the functions in LLVM's code: here all but those of `ui` and `color` as "for size". That works, but with
any program in place of Clang itself Blood no longer compiles with the LLVM library that it loads, and starts Clang for each part
instead. Even with `--opt 2` for everything the app then draws about a fifth slower, which eats the gain.

Medians of five runs by turns:

| | Main, `--opt 2` | Drawing for speed, rest for size | `--opt s` |
|---|---:|---:|---:|
| Scrolling, 80 tracks and 4,000 clips | 4.13 ms | 4.95 ms | 5.25 ms |
| Scrolling, 122 tracks with effects | 3.23 ms | 3.49 ms | 3.65 ms |
| Dragging a fader | 5.35 ms | 6.66 ms | 6.58 ms |
| First picture, second visit | 301 ms | 280 ms | 288 ms |
| `app.wasm`, compressed (`gzip -9`) | 6.51 MB | 5.34 MB | 5.32 MB |

- The first pictures of one build lay up to 85 ms apart, so those differences say nothing.
- `@inline(always)` on `Tempo.after`, `Clip.beat_at` and `Clip.end`, the small functions of this repository that scrolling calls most,
  changed nothing in either build.
- Worth another try when Blood can set `--opt` for a package, or marks functions "for size" without `@cold`.

## Large files of other programs

`node tools/large_files.mjs` makes files with 200 tracks, 5,000 clips and 100,000 notes (the score has 20 parts), drops them on the page in Chrome
and says how long reading and adding take, and the longest time in which the page could not answer. `--build` takes another build. Medians
of three rounds in turn for [#910](https://github.com/mkecasewire/bloodline/pull/910) on 31 December 2026, main before and after:

| File | All of it | Longest pause | Memory of the app |
|---|---:|---:|---:|
| Ableton | 0.57 → 0.56 s | 0.27 → 0.27 s | 48 → 48 MB |
| Ableton, with devices and recordings | 0.44 → 0.54 s | 0.14 → 0.15 s | 42 → 42 MB |
| REAPER | 0.50 → 0.61 s | 0.27 → 0.29 s | 50 → 50 MB |
| DAWproject | 3.94 → 0.50 s | 3.71 → 0.25 s | 36 → 36 MB |
| MuseScore | 0.88 → 0.59 s | 0.71 → 0.39 s | 69 → 69 MB |
| MIDI | 0.29 → 0.31 s | 0.27 → 0.28 s | 28 → 28 MB |

- **DAWproject** added its clips of notes one by one, and each time the whole song was copied and checked. `Session.arrange` takes them all at once.
- **Scores** split the name of every element that the reader looks for and put every text together word by word.
- The line at the bottom says which score, DAWproject or REAPER project is being read before the page stands still (`sayFirst` in `web/main.js`).
- Trackers still add their clips one by one. A module with some thousand clips would gain in the same way.
