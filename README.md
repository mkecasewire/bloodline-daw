# Bloodline

A free, open source digital audio workstation that runs in the browser, written in
[Blood](https://github.com/anomalyco/blood).

[User guide — make your first song in ten minutes](docs/guide/README.md)

The audio engine, the project model and the interface are all Blood, compiled to WebAssembly. JavaScript only
connects them to the browser: audio output, files and storage.

**Status:** early. See [docs/architecture.md](docs/architecture.md) for how it fits together.

## Run it

You need Blood 0.0.24, Clang 16+ with `wasm-ld`, and Node 20+.

```sh
blood pkg fetch
node tools/build.mjs
node tools/serve.mjs   # then open http://localhost:4173
```

Tests: `blood test engine/ session/`, and after a build `node --test`.

## Contribute

See [AGENTS.md](AGENTS.md) for setup, checks and rules.

## License

MIT
