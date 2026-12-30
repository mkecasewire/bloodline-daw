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
4. Use Node 20 for the directory-based test command below. On Node 22 and 24, run
   `node --test web/*.test.mjs tools/*.test.mjs` instead.

## Check your work

```sh
blood test engine/ session/     # name the packages you changed
blood check && blood lint engine/ session/
node tools/build.mjs            # dist/engine.wasm and dist/app.wasm; add "engine" or "app" to build one
node tools/engine_smoke.mjs     # drives the built engine
node --test web/ tools/         # needs dist/engine.wasm
```

Everything must pass before you hand work back. Say in the pull request what you ran and what you could not run.

## Blood in brief

- Learn it from the compiler: `blood guide language`, `blood guide ownership`, `blood guide testing`, `blood guide ffi`,
  `blood map 'audio.*' --sig`, `blood show --docs std.Vec.push`. Do not guess syntax; it is not Rust.
- Tests sit beside the code in `*_tests.blood`. A test may not have the same name as a function.
- One package that does not compile stops every command in the workspace.
- Arithmetic traps on overflow, and so does converting an out-of-range float to an integer.
- `pub` on exported items, `priv` on hidden ones, a one-line `///` comment on public items. No `unsafe`.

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
