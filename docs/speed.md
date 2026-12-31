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

## Measurements on 30 December 2026

Linux x86-64, AMD EPYC 9V74, shared host with four CPUs allotted, Node 24.22.3. Before writing the
tool, three runs of the same 128-track loop on build `74853145` took 11.41%, 7.57% and 6.35% of a block
at the median. A CPU profile put 132 of 304 samples in rendering, 55 in engine setup and 47 in loading
the plan. Other builds were running, so treat these figures as a starting point.

One short pass on main `13676701`, including a separate headless Chromium run. Another history scan
shared the machine. Use a quiet computer before acting on these times, especially the long pauses.

| Work | Time | Aim |
|---|---:|---:|
| Engine, median / p99 block | 7.75% / 483.44% | 100% |
| Play in arrangement / mixer / editor, p95 | 16.20 / 7.95 / 3.40 ms | 16 ms |
| Open mixer / edit 1,024 notes | 31.52 / 12.26 ms | 100 ms |
| Large song, load / write JSON | 127.91 / 31.21 ms | 1,000 / 100 ms |
| Large song, scroll while playing, p95 | 27.86 ms | 16 ms |
| Browser, open from storage | 2,832.70 ms | 1,000 ms |
| Browser, scroll work, p95 | 275.30 ms | 16 ms |
| Browser, import two seconds of WAV | 761.20 ms | 100 ms |
| Export one second of WAV | 1,172.77 ms | 1,000 ms |

In five alternating pairs, the median block went from 6.54% on `74853145` to 6.93% on `13676701`.
The median p99 went from 145.04% to 481.51%. Neither difference cleared the noise threshold.
The report changes no playback or drawing code.

The engine loops 125 ms at 48 kHz and times 128 blocks after warm-up. The app measures steps through
the first picture, before browser painting. The large song has 80 tracks, 4,000 clips and 100 automation
lanes. The browser times navigation through the stored song appearing, work per scrolling frame, and a
file drop until the imported clip appears. Export runs from the song plan through the last WAV bytes.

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
