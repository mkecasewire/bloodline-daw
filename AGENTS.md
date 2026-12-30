# Working on Bloodline

Bloodline is a browser DAW written in [Blood](https://github.com/anomalyco/blood). Read
[docs/architecture.md](docs/architecture.md) before changing anything: it is the contract between the parts. The plan and
the interaction rules are in [docs/research.md](docs/research.md); the chosen look is
[docs/design/a-neutral-workbench.png](docs/design/a-neutral-workbench.png).

## Set up

You need Blood **0.0.24**, Clang 16+ with `wasm-ld` (LLVM's `lld`), and Node 20+. Use exactly this Blood version: its API
changes between releases, and its `main` branch is ahead of 0.0.24.

1. Download the archive for your system and `SHA256SUMS.txt` from the
   [v0.0.24 release](https://github.com/anomalyco/blood/releases/tag/v0.0.24) and check the sum. Keep `blood` and its
   `std-store` folder together, and put that folder on `PATH`. Linux x86-64 needs an x86-64-v3 processor.
2. Install `clang` and `lld`. `tools/build.mjs` looks for `clang` and `wasm-ld` on `PATH`, or in `BLOOD_CC` and
   `BLOOD_WASM_LD` (full paths).
   On Ubuntu 24.04, install `clang-18 lld-18` and prepend `/usr/lib/llvm-18/bin` to `PATH`.
3. Run `blood pkg fetch`.

## Pick up work

Open work is a draft pull request whose description is the brief. Labels say what state it is in.

| Label | Meaning |
|---|---|
| `ready` | free to take now |
| `waiting` | do not start; the brief names what must land first |
| `in progress` | taken |
| `review` | finished, waiting for review |

1. Choose one from `gh pr list --label ready`. Read its comments: if someone has claimed it, choose another.
2. Comment `Claimed by <your name>`, then replace the label `ready` with `in progress`. If two claims cross, the earlier
   comment wins.
3. Check out its branch, merge the latest `main` into it, and push your work there. Do not open a second pull request.
4. If the brief is wrong or contradicts the code, ask in a comment before building around it.
5. When done, fill in **Result**, mark the pull request ready for review and change the label to `review`. Do not merge.
6. If you stop early, push what works, say what is left in a comment, and set the label back to `ready`.

## Check your work

Run checks in your own session, only those that your change touches, and each of them once when the work is finished. After a
failure, repeat only what failed. Do not run a check again if nothing changed since it passed.

```sh
blood test engine/ session/     # name the packages you changed
blood check && blood lint engine/ session/
node tools/build.mjs            # dist/engine.wasm and dist/app.wasm; add "engine" or "app" to build one
node tools/engine_smoke.mjs     # drives the built engine
node --test web/x.test.mjs      # name the test files your change touches; most need both files in dist/
node tools/old_songs.mjs        # after a change to the saved file: opens a song of every saved version
```

A new version of the saved file needs a song of its own in `tools/old_songs/`, or that last check fails and says how to keep
one. Never change or replace the songs of versions that are in main: people have songs like them.

What you ran must pass before you hand work back. Say in the pull request what you ran and what you could not run.

GitHub's checks are for what cannot run in your session and for the last check before a merge. Do not use them to repeat what
you ran, and do not wait for them. Every push to a pull request starts them, so push when a piece of work is finished.
GitHub only builds a pull request and runs the Node tests. The maintainer joins finished ones and gives the one that carries
them the label `round`, which adds the package tests, the browsers, the sound check and the benchmark.

## Attack the file readers

After a change to a file reader or a wasm export, run `node tools/fuzz.mjs [target] [--seconds n] [--seed n]`. It feeds
damaged files and hostile numbers to the built code, so run `node tools/build.mjs` first. The targets are `project`,
`plan`, `app`, `engine`, `flac`, `midi`, `wave`, `ableton` and `sampled`; without one, all run for 10 seconds each.

- A failure is a trap, a call of more than two seconds, too much memory, output that is not finite, or a refused load
  that changed the project. It is made smaller and saved in `out/fuzz/`, with the command that repeats it.
- Open an issue for each cause, with the small file and the command, and add it to `KNOWN` in `tools/fuzz.mjs`. Remove
  that line together with the fix.
- A new export goes in `CALLS` in `tools/fuzz/targets.mjs`; a new reader goes in `tools/fuzz/readers.blood` and `TARGETS`.
  A run without a target ends with the exports that nothing calls yet.

## Check the import from Ableton Live

After a change to `ableton/` or `app/live_*.blood`, build and run `node tools/live_sets.mjs`. It imports made-up sets in the
forms of Live 9 to 12, checks that every clip lies where the set has it, and lists what was lost, by how often. With a
folder it does the same for the `.als` files in there. The report has no names but those of devices. Use `--save before.json`
and then `--compare before.json` to see what a change does. A form that broke the import goes into `tools/live_sets/sets.mjs`.
Never put anybody's set, or a part of one, in the repository.

## Measure performance

After building, run `node tools/bench.mjs` on a quiet machine. Audio times are percentages of a 128-frame block.
A worst block over 100% missed its deadline. To compare with another build, run `node tools/bench.mjs --compare other/dist`.
CI compares with main in five alternating pairs. It reports a median change above both 5% and four times the measured
noise, with each pair moving at least 3% in the same direction. Noise is the largest median absolute deviation among
the paired changes and the relative costs within each build. To keep a single pause from failing a pull request,
CI fails only for a reported increase of at least 25% at the median and at least 15% in every pair.

## Blood in brief

- Learn it from the compiler: `blood guide language`, `blood guide ownership`, `blood guide testing`, `blood guide ffi`,
  `blood map 'audio.*' --sig`, `blood show --docs std.Vec.push`. Do not guess syntax; it is not Rust.
- Tests sit beside the code in `*_tests.blood`. A test may not have the same name as a function.
- One package that does not compile stops every command in the workspace.
- Arithmetic traps on overflow, and so does converting an out-of-range float to an integer.
- `pub` on exported items, `priv` on hidden ones, a one-line `///` comment on public items. No `unsafe`.

## Check the sound

After building, run `node tools/sound_check.mjs` for finite samples, repeatability and agreement
within −120 dBFS across 64, 128 and 4096 frames. Run `node tools/sound_check.mjs --compare ../other`
with a second built checkout to compare songs. Add `--save folder` for 24-bit WAVs of both mixes and
their difference. The report gives the first changed frame, peak and average errors in dBFS, and
the frame count change (current minus other). CI compares with main. Explain intentional changes
in the pull request. Non-finite values and length changes fail the comparison. Add new cases to
`songs` in the script using saved project fields.

## Rules

- **Stay in your lane.** Change only the files your task names. If the contract is wrong, say so in the pull request
  instead of quietly working around it.
- **The smallest change that fully solves it.** No unused options, layers or speculative features. JavaScript has no
  dependencies and no bundler.
- **Bug fixes come with a test that fails without the fix.** Tests check results a caller can see. Do not loosen or delete
  a test to make it pass.
- **Never trap in a wasm export.** Bad input returns a failure value: a trap in the audio thread silences the app.
- **`bl_render` allocates nothing.**
- `session` is the only owner of project state. Loading a file is untrusted input.
- MIT licence: copy no code from GPL or AGPL projects, and no artwork, colours or icons from other products.
- Plain English in comments, commits and messages to the user.

## Browser checks

After building, run `node tools/page_check.mjs` with Chrome or Chromium installed.
Set `BLOODLINE_BROWSER` to the executable to override detection. An optional folder
selects a different build. Add `--compare ../other/dist` to take both sets of
pictures on this machine. Inspect `out/page-check/` for failures and marked
differences. Visual changes alone do not fail CI. Review each accessibility
change against `tools/page_check/known.json`, removing fixed faults and giving
a reason for any accepted exception. Run `node --test tools/page_check.test.mjs`
for the PNG and accessibility rules without launching Chrome.

The same command opens every panel, checks that its texts can be read, are whole and lie side by side, and keeps the pictures in
`out/page-check/panels/`. A new panel, effect or instrument needs a line in `PANELS` in `tools/page_check/panels.mjs`; a fault that
is meant to be goes in `ACCEPTED` with its reason. Only `--panels` checks all themes and sizes (about five minutes).

`node tools/song_check.mjs` makes a whole song with the pointer and the keyboard, saves,
opens and exports it, and then a second one from a template with the launcher, automation and a frozen track.
The third is the made-up Ableton set of `tools/live_song.mjs`: imported, changed, exported, saved and opened again.
After a failure, look at `out/song-check/`. If a control was moved
or renamed on purpose, change the step that uses it.

`node tools/no_sound_check.mjs` presses Play on a computer without a sound output and reads what the app says. In Firefox with
PulseAudio installed but not running, it then adds an output and waits for the sound.

## Let a robot use the app

After building, `node tools/restless.mjs --minutes 10 --seed 1` clicks, drags, types, drops files, undoes, saves and
reloads at random in Chrome. It looks for errors, a page that hangs, undo and redo that end in another song, a saved copy
or a reload that loses something, a song that the engine refuses, and sound that is not finite. Several can run at once
with seeds far apart.

- A failure is made shorter for up to four minutes and saved in `out/restless/` as a list to follow by hand, a picture, and
  a file that repeats it: `node tools/restless.mjs out/restless/<name>.json`.
- The same seed makes the same choices, but work that ends by itself can shift them on a slow machine.
- Faults that lose or damage a song come first. Open an issue for what you do not fix, and add it to `KNOWN` in
  `tools/restless.mjs`. Remove that line together with the fix.
- New buttons and commands are found by themselves. A new kind of step goes in `tools/restless/whims.mjs` and
  `tools/restless/hands.mjs`.
- CI runs one minute with seed 1.
