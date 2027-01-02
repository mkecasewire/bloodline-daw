# Working on Bloodline

Bloodline is a browser DAW written in [Blood](https://github.com/anomalyco/blood). Read
[docs/architecture.md](docs/architecture.md) before changing anything: it is the contract between the parts. The plan and
the interaction rules are in [docs/research.md](docs/research.md); the chosen look is
[docs/design/a-neutral-workbench.png](docs/design/a-neutral-workbench.png).

## Set up

Bloodline is on Blood **0.0.30** since 2 January 2027. Where a brief, a comment or an older branch names another version, 0.0.30 counts.

You need Blood 0.0.30, Clang 16+ with `wasm-ld` (LLVM's `lld`), and Node 20+. Use exactly this Blood version: its API
changes between releases, and its `main` branch is ahead of 0.0.30. `blood --version` says which one you have.

1. Download the archive for your system and `SHA256SUMS.txt` from the
   [v0.0.30 release](https://github.com/anomalyco/blood/releases/tag/v0.0.30) and check the sum. Keep `blood` and its
   `std-store` folder together, and put that folder on `PATH`. Linux x86-64 needs an x86-64-v3 processor.
2. Install `clang` and `lld`. `tools/build.mjs` looks for `clang` and `wasm-ld` on `PATH`, or in `BLOOD_CC` and
   `BLOOD_WASM_LD` (full paths).
   ARM computers other than Windows need Clang 18+, or Apple's Clang 17+. On Ubuntu 24.04, install `clang-18 lld-18` and prepend `/usr/lib/llvm-18/bin` to `PATH`.
3. Run `blood pkg fetch`.

A branch begun with an older Blood needs `main` merged into it. Then run `blood check`; most code needs no change. What can:

- A conflict in `workspace.blood`: keep all members of both sides and `toolchain: "0.0.30"`.
- A package whose code names another package must list it in its own `package.blood`, also one it got through a third.
- `ui.FieldSelection` is `ui.doc.Selection`.
- Filters of `audio` no longer have functions ending in `_at_sr`: `audio.CytomicSvf.new_at_sr(hz, q, rate)` is `audio.CytomicSvf.new(hz, q, rate)`, and `set_params_at_sr` is `set_params`.
- A conflict in `package.lock`: take the one of `main`. If your branch adds PoraUI, write `allow_ffi: true` on `Dep { name: "poraui", … }` in
  `app/package.blood` (0.4.0 and 0.5.0 both work). Then run `blood pkg update`.
- `swap temporary exceeds the fixed 1 MiB` comes only from `node tools/build.mjs app`: an export that holds `State` swaps too much. Move that
  work into an `@inline(never)` function of `Model`, as `Model.keep_texts` in `app/plugin_lanes.blood`, and put large new parts of `Model` in `std.Box`.
- For `call_aliases` where a text is a borrowed value in one branch and made in another, `.clone()` the borrowed one.

## Pick up work

Open work is a draft pull request whose description is the brief. Labels say what state it is in.

| Label | Meaning |
|---|---|
| `ready` | free to take now |
| `waiting` | do not start; the brief names what must land first |
| `in progress` | taken |
| `review` | finished, free to review by anyone but its author |
| `approved` | reviewed; the maintainer joins and merges it |

1. Choose one from `gh pr list --label ready`. Read its comments: if someone has claimed it, choose another.
2. Comment `Claimed by <your name>`, then replace the label `ready` with `in progress`. If two claims cross, the earlier
   comment wins.
3. Check out its branch, merge the latest `main` into it, and push your work there. Do not open a second pull request.
4. If the brief is wrong or contradicts the code, ask in a comment before building around it.
5. When done, fill in **Result**, mark the pull request ready for review and change the label to `review`. Do not merge.
6. If you stop early, push what works, say what is left in a comment, and set the label back to `ready`.

## Review

When nothing is `ready`, review. These come first, oldest at the top: `gh pr list --label review --search "-label:approved sort:created-asc"`.

1. Choose one that you did not write. If its newest comments say `Reviewing: <name>` less than an hour ago, choose another.
   Comment `Reviewing: <your name>`; the earlier comment wins. The label stays `review`.
2. Read the brief, the Result and the changes. Look for lost or damaged songs, wrong sound, crashes, a function that cannot be used,
   what the brief asks for and is missing, and tests that prove nothing. Do not repeat what the Result says has passed on
   the same commit. Build or run something only to prove a fault that you suspect.
3. Finish with one comment that begins with the commit you read:
   - **Good:** `Approved at <commit>`, then what you did not try. Add the label `approved` and keep `review`. Small things go
     under `Later:` and hold nothing up.
   - **Has a fault from point 2:** say where, how to see it and what would be right. Replace `review` with `ready`, so
     that anyone can take it. You may repair a small one yourself on its branch, but then somebody else approves it.
4. Do not merge, do not join branches and do not open pull requests for what you find.

A conflict with `main` is no fault: the maintainer solves it. If somebody pushed after `Approved at`, other than a merge of
`main`, take the label `approved` off and look at the new part.

## Check your work

Run only what your change can break, once, when the work is finished. This table is all that is expected, and it wins over a pull
request or another document that asks for more, unless a brief says why its change needs a longer check:

| You changed | Run |
|---|---|
| words, documents, pictures | nothing; for `docs/guide/` `node --test tools/guide.test.mjs` |
| a small Blood package | `blood check && blood lint x/ && blood test x/`, naming only that package |
| `app/`, `engine/`, `session/`, `synth/` or `fx/` | `blood check && blood lint x/`, then only the tests your change touches: `blood test x/part_tests.blood` or `blood test x/ -k "part of a name"` |
| a new effect or instrument | its own tests, `blood test catalog/`, and `blood test engine/rates_tests.blood`; not all of every package that got a line for it |
| `web/x.js` | `node --test web/x.test.mjs` |
| `desktop/` | also `npm run check` in `desktop/`, after `npm ci` and `node tools/build.mjs` (one minute) |
| the engine or its exports | also `node tools/build.mjs engine && node tools/engine_smoke.mjs` |
| how something existing sounds | also `node tools/sound_check.mjs` |
| a built-in sound, kit or ready chain | also `node tools/sound_levels.mjs` (a minute); `--write` first for a new sound, which sets its level |
| the saved file | also `node tools/old_songs.mjs` |
| a file reader or a wasm export | also `node tools/fuzz.mjs <target>`, that target only |
| `ableton/` or `app/live_*.blood` | also `node tools/live_sets.mjs` |
| a panel | also `node tools/page_check.mjs --only name` (ten seconds), with a part of its name in `PANELS` |
| where things lie on the whole page | also `node tools/page_check.mjs` (two minutes) |

- **Never all of `blood test app/`.** It needs more than 16 GB of memory and gets killed.
- **One large compile at a time.** `blood test app/…` and `node tools/build.mjs` each take 10 to 11 GB, whatever `BLOOD_JOBS` is, and
  `blood check` up to 5 GB. If other sessions or checkouts share the computer, put `flock /tmp/bloodline-compile` in front of these three:
  they then wait for each other. macOS has no `flock`; look first whether one is running. [Why](docs/faster-checks.md).
- **Not expected:** the tests of all packages, `node --test` without a file, `song_check`, `restless`, `bench`, `no_sound_check`,
  `e2e/`, `page_check --panels`, a second build to compare with. Run one of these only if the brief names it or it shows the fault you
  repair. The maintainer runs the long ones once, on finished pull requests joined together.
- **Saved builds.** If several checkouts can reach one folder, set `BLOODLINE_BUILDS` to it. `tools/build.mjs` then takes a build of
  exactly the same code from there instead of compiling again, and saves what it compiles.
- **While you work,** run single tests: `blood test x/ -k "part of its name"`, or `node --test --test-name-pattern="…" web/x.test.mjs`.
- **After a failure,** repeat only what failed: `blood test --failed`, `page_check --only`, `song_check --song`,
  `old_songs check 22`. Do not run a check again if nothing it reads has changed since it
  passed. After taking in `main` without conflicts, `blood check` is enough.
- **Leave Blood's cache on.** It runs again only the tests that a change can reach, except in `app/`, where `-k` picks those you need. Never set `BLOOD_NO_VERDICT_CACHE` or delete the cache.
- **Tests in a brief** say what to prove. One short test for each is enough, and each measurement is made once unless the brief says
  how often. If it takes over five minutes in all, leave the rest out and say so in the Result. Compiling and
  `blood check` do not count towards the five minutes: let them finish.
- **Build** only for a check that needs `dist/`: `node tools/build.mjs engine` or `app` builds one part. Most tests in `web/` need both.

A new version of the saved file needs a song of its own in `tools/old_songs/`, or `old_songs` fails and says how to keep
one. Never change or replace the songs of versions that are in main: people have songs like them.

What you ran must pass before you hand work back. Say in the pull request what you ran, on which commit, and what you could not run.

GitHub checks nothing by itself while the repository is private. The maintainer joins finished pull requests, tests them
together and gives the one that carries them the label `round`, which adds what cannot run in a session: Firefox and
Windows. The public copy gets every check.

The sections below explain the tools. They are for the cases in the table, not a list to work through.

## Attack the file readers

After a change to a file reader or a wasm export, run `node tools/fuzz.mjs [target] [--seconds n] [--seed n]`. It feeds
damaged files and hostile numbers to the built code, so run `node tools/build.mjs` first. The targets are `project`,
`steps`, `plan`, `app`, `engine`, `flac`, `midi`, `wave`, `ableton`, `score`, `musescore`, `vital`, `sampled` and each sound tool that is a
module of its own, by the name of its `dist/*.wasm`. Name yours: it takes 10 seconds. Without one, all run.

- A failure is a trap, a call of more than two seconds, too much memory, output that is not finite, or a refused load
  that changed the project. It is made smaller and saved in `out/fuzz/`, with the command that repeats it.
- Open an issue for each cause, with the small file and the command, and add it to `KNOWN` in `tools/fuzz.mjs`. Remove
  that line together with the fix.
- A new export goes in `CALLS` in `tools/fuzz/targets.mjs`, or in `tools/fuzz/sounds.mjs` for a sound tool; a new reader goes in `tools/fuzz/readers.blood` and `TARGETS`.
  A run without a target ends with the exports that nothing calls yet.

## Check the import from Ableton Live

After a change to `ableton/` or `app/live_*.blood`, build and run `node tools/live_sets.mjs`. It imports made-up sets in the
forms of Live 9 to 12, checks that every clip lies where the set has it, and lists what was lost, by how often. With a
folder it does the same for the `.als` files in there. The report has no names but those of devices. Use `--save before.json`
and then `--compare before.json` to see what a change does. A form that broke the import goes into `tools/live_sets/sets.mjs`.
Never put anybody's set, or a part of one, in the repository.

## Measure performance

Only for work on speed, after building on a quiet computer. For a [short report](docs/speed.md), run
`node tools/speed.mjs`. Use `--only engine`, `app`, `large`, `browser` or `export` for one part,
or `--compare ../other/dist` to see only changes above the noise. The browser part uses Chrome or Chromium.

The CI benchmark is `node tools/bench.mjs`. Audio times are percentages of a 128-frame block.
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
- Names are shared by all files of a package, also those of tests. A new effect or instrument puts its own name into the names of its
  functions, messages and tests (`shifter_reset`, not `reset_it`), or it clashes with another pull request.
- An effect or instrument adds itself to lists that others extend too. If `main` conflicts only there, leave it: the maintainer joins
  those lists with a script.
- `pub` on exported items, `priv` on hidden ones, a one-line `///` comment on public items. No `unsafe`.

## Check the sound

After a change to how something sounds, build and run `node tools/sound_check.mjs` for finite samples, repeatability and agreement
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
  dependencies and no bundler; only `desktop/` has its own, named in [docs/design/desktop.md](docs/design/desktop.md).
- **Bug fixes come with a test that fails without the fix.** Tests check results a caller can see. Do not loosen or delete
  a test to make it pass.
- **Never trap in a wasm export.** Bad input returns a failure value: a trap in the audio thread silences the app.
- **`bl_render` allocates nothing.**
- `session` is the only owner of project state. Loading a file is untrusted input.
- MIT licence: copy no code from GPL or AGPL projects, and no artwork, colours or icons from other products.
- Plain English in comments, commits and messages to the user.

## Browser checks

After a change to a panel, build and run `node tools/page_check.mjs --only equaliser,limiter`, with words from the names of your panels:
ten seconds, with Chrome or Chromium installed. Leave out `--only` (two minutes) only if things moved on the whole page.
Set `BLOODLINE_BROWSER` to the executable to override detection. An optional folder
selects a different build. Add `--compare ../other/dist` to take both sets of
pictures on this machine. Inspect `out/page-check/` for failures and marked
differences. Visual changes alone do not fail CI. Review each accessibility
change against `tools/page_check/known.json`, removing fixed faults and giving
a reason for any accepted exception. Run `node --test tools/page_check.test.mjs`
for the PNG and accessibility rules without launching Chrome.

Without `--only`, it opens every panel, checks that its texts can be read, are whole and lie side by side, and keeps the pictures in
`out/page-check/panels/`. A new panel, effect or instrument needs a line in `PANELS` in `tools/page_check/panels.mjs`; a fault that
is meant to be goes in `ACCEPTED` with its reason. `--panels` checks all themes and sizes
(about five minutes): only for a change to the themes.

The maintainer runs the next two on joined pull requests.

`node tools/song_check.mjs` makes a whole song with the pointer and the keyboard, saves,
opens and exports it, and then a second one from a template with the launcher, automation and a frozen track.
The third is the made-up Ableton set of `tools/live_song.mjs`: imported, changed, exported, saved and opened again.
Chrome makes the three side by side; `--song second` makes only that one.
After a failure, look in `out/song-check/`. If a control was moved
or renamed on purpose, change the step that uses it.

`node tools/no_sound_check.mjs` presses Play on a computer without a sound output and reads what the app says. In Firefox with
PulseAudio installed but not running, it then adds an output and waits for the sound.

## Let a robot use the app

Only to look for faults, not to check a change.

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
