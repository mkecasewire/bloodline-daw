# Checking and building `app/` with less memory

Measured on Ubuntu 24.04 (4 cores, 15 GiB RAM), Blood `0.0.28`, Clang/LLD 18.1.3, right after merging `origin/main` (55 files changed) onto `build/app-with-less-memory` (`d27e81f50`).

`app/` currently has **713 `.blood` files** (**170,530 lines**):

- **338 test files** (`*_tests.blood`): **51,396 lines** (**30.1%**)
- **375 non-test files**: **119,134 lines** (**69.9%**)

## Measurements

Each command was timed with a Python wrapper sampling process-tree RSS every 100 ms alongside Blood's `--self-profile-json`.

| Command | Cold / after merge | Warm repeat |
| --- | --- | --- |
| `blood check` | **85.83 s**, **4,778 MiB** peak RSS, **252.2 GiB** total alloc (`981.4M` allocs) | **0.11 s**, **33 MiB** peak RSS, **35 MiB** total alloc |
| `blood lint app/instrument.blood` | not measured | **0.63 s**, **558 MiB** peak RSS, **947 MiB** total alloc |
| `blood test app/ -k "zoom"` (16 tests) | **84.83 s**, **10,752 MiB** peak RSS, **232.0 GiB** total alloc (`763.1M` allocs) | **7.98 s**, **2,904 MiB** peak RSS, **8,313 MiB** total alloc (`BLOOD_JOBS=1`) |
| `node tools/build.mjs app` | **274.17 s**, **11,328 MiB** peak RSS | **104.01 s**, **4,455 MiB** peak tree RSS (`4,036 MiB` `blood`, `17,152 MiB` total alloc) |

Notes:

- `blood check` after merge spent **78.42 s** in `check` (`266/266` roots, `9,837` checks, `21,332` producers, `9,472` retries), **5.10 s** in `receipt_write`, and **1.52 s** in `stage`.
- `blood test app/ -k "zoom"` cold spent **33.63 s** in `check` (`48,564` producers, `14,843` retries), **24.70 s** in `emit` (`17` hits, `277` misses), **10.14 s** in `dispatch`, **6.74 s** in `lib_llvm` (`277` misses), **6.51 s** in `receipt_write`, and **1.28 s** in `link` (`295` object shards). Warm (`BLOOD_JOBS=1`) hit **259/294** emit shards (`4.51 s` emit, `0.54 s` link) but still needed **2,904 MiB** RSS.
- `blood build app --cdylib --target wasm32-unknown-unknown --release --opt 2` warm hit **1,013/1,013** emit shards (**5.97 s** emit, **57.1 ms** check), yet **`link` alone took 96.29 s (92.6% of wall time) and 4,455 MiB peak tree RSS**.
- `blood test app/` prints `note: test verdict cache disabled for app: native link inputs could not be proved` on every run.
- Earlier warm (`BLOOD_JOBS=1`) `blood test app/ -k "zoom"` hit **259/294** emit shards (`7.98 s`, `2,904 MiB` RSS); that lower peak came from cache hits, not from `BLOOD_JOBS=1`.

### Matched `BLOOD_JOBS=1` comparison (`blood test app/ -k "zoom"`, 16 tests)

Run back-to-back with the same command and cache state using `--self-profile` and 100 ms process-tree RSS sampling (after one warm-up run of the same command on Blood `0.0.28`, commit `8d06d0ba0`):

| Setting | Wall time | Peak RSS | Result |
| --- | --- | --- | --- |
| Default workers | **137.34 s** | **10,513.6 MiB** (`11,024,384,000 B`) | `16/16` passed |
| `BLOOD_JOBS=1` | **448.57 s** (**3.27× slower**) | **10,273.9 MiB** (`10,772,979,712 B`, **−2.3%**) | `16/16` passed |

Neither run showed a meaningful RSS reduction from `BLOOD_JOBS=1` (only **239.7 MiB** saved). The memory peak is dominated by the single shared check/instance/unit graph of `app/`, not worker parallelism. Neither `node tools/build.mjs app` run above was measured with `BLOOD_JOBS=1`.

## Take turns on a shared computer

Two large compiles together do not fit into 16 GB: an app test takes 10.5 GB and an app build 11.3 GB, also with a single worker. So let them wait
for each other, in every checkout on the computer:

```sh
flock /tmp/bloodline-compile blood test app/ -k "zoom"
flock /tmp/bloodline-compile node tools/build.mjs app
```

Tried with two checkouts (`c25ca6fcd` and `dbcdfc000`, each with `main` merged in) that ran this test at the same moment, on 4 cores and 15 GiB:

| Checkout | Finished after | Result |
| --- | --- | --- |
| First | **151 s** | `16/16` passed |
| Second, which waited | **282 s** | `16/16` passed |

The most memory in use on the whole computer, sampled every half second, was **12,895 MiB**, with 562 MiB in use before. The lock ends with the
command, also if that is killed. It works only among those who use it.

## Five largest causes

1. **Shared `Model` and generic `ui.View<Msg>` across the whole package.** **335 of 375** non-test files (**89.3%**) reference `Model`, and **280 of 713** files use `ui.View<Msg>` (**1,067** occurrences). Any change to `Model`, `Msg`, or a shared UI helper invalidates large slices of the check and emit graph.
2. **Ownership (`access`), `check`, `instance`, and `unit` solver passes with high temporary allocation.**
   - `blood check`: `access` **134.5 s** CPU (`14,379` passes, `4,555` unfinished = `7.2 s` wasted), `check` **61.5 s** CPU (`14,375` passes, `4,538` unfinished = `10.3 s` wasted), **252.2 GiB** total alloc.
   - `blood test app/ -k "zoom"`: `instance` **47.9 s** CPU (`33,143` passes, `9,314` unfinished = `4.6 s` wasted), `unit` **42.0 s** CPU (`30,254` passes, `5,520` unfinished = `2.5 s` wasted), **232.0 GiB** total alloc.
3. **1,013 emit shards and link-time cost in `build app`.** Cold `build.mjs app` peaks at **11,328 MiB** RSS (`274.17 s`). Even when every emit shard is cached, linking those shards into `dist/app.wasm` takes **96.29 s** and **4,455 MiB** RSS.
4. **338 test files inside `app/` plus disabled verdict cache.** Tests are **30.1%** of `app/` (**51,396 lines**). Because `app/package.blood` declares `ffi: Ffi { symbols: [...] }`, Blood disables the test verdict cache for `app/`. Linking **295** shards for 16 tests still costs **2,904 MiB** RSS even when 259/294 emit shards hit cache.
5. **Large standalone `Model`-free code and const tables kept inside `app/`.** **40** non-test files never mention `Model`, led by:
   - `app/roll.blood` (**1,579 lines**)
   - `app/automation.blood` (**1,486 lines**)
   - `app/live_song.blood` (**908 lines**)
   - `app/grid.blood` (**830 lines**)
   - `app/roll_view.blood` (**650 lines**)
   - `app/reaper_song.blood` (**584 lines**)
   - `app/live_synths.blood` (**519 lines**)
   - `app/fm_voices.blood` (**427 lines**)
   - Largest const tables: `app/midi_sounds.blood :: GENERAL` (146 lines, `[GeneralSound; 128]`), `app/questions.blood :: QUESTIONS` (32 lines), `app/missing_plugins.blood :: OWN_SIGNS` (29 lines), `app/themes.blood :: SHADES` (18 lines, 55 entries), `app/track_kinds.blood :: KIND_WORDS` (13 lines, 74 entries).

## Compiler flags and caches

From `blood test --help`, `blood build --help`, and `blood guide perf`:

- **Keep Blood's object and verdict caches on.** Never set `BLOOD_OBJ_CACHE=0` or `BLOOD_NO_VERDICT_CACHE=1`. When Blood's object cache hits all `1,013/1,013` emit shards, `blood build app` skips checking/emitting most shards but **still runs `link`** (`96.29 s`, `4,455 MiB` RSS).
- **Use `BLOODLINE_BUILDS` for full saved-Wasm hits.** In `tools/build.mjs:261–267`, `takeBuild` copies a previously built `dist/<name>.wasm` of the exact same code and skips invoking `blood` and **linking altogether**. This is separate from Blood's own object cache.
- **`BLOOD_JOBS=1` is not a general memory fix for `app/`.** In the matched warm comparison above, it reduced peak RSS by only **239.7 MiB** (**−2.3%**) while taking **3.27× longer**.
- **Use `--self-profile` / `--self-profile-json`** to inspect stage timings, hit rates, `peak_rss_bytes`, and total allocations on any slow run.
- **Pass specific test files or `-k` patterns** when running `app/` tests.

## What to do next

Nothing was moved out of `app/` in this PR to avoid churning active feature branches. The highest-value follow-ups in order are:

1. **Move pure, `Model`-free modules into sibling packages** (starting with the import/export helpers that have no UI dependencies: `live_song.blood`, `live_synths.blood`, `reaper_song.blood`, `dawproject_mix.blood`, `fm_voices.blood`, then `roll.blood` / `automation.blood` / `grid.blood`). Their tests would then run in tiny packages with verdict caching enabled.
2. **Keep `ffi` isolated** or split non-FFI `app/` code into a library package that has no `ffi` block so Blood can re-enable the test verdict cache for pure `app` logic.
3. **Avoid widening `Model` and `ui.View<Msg>`** in new panels; keep panel state in a dedicated struct and helper functions in its own file.
