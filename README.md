# Bloodline

A free, open source digital audio workstation that runs in the browser, written in
[Blood](https://github.com/anomalyco/blood).

[Make your first song in ten steps](docs/guide/README.md) with the built-in Ideas panel.
The guide also covers [recording](docs/guide/recording.md), [instruments](docs/guide/instruments.md),
[mixing](docs/guide/mixing.md) and [keyboard shortcuts](docs/guide/shortcuts.md).
In the app, click the project name and choose **Guide**.

The audio engine, the project model and the interface are all Blood, compiled to WebAssembly. JavaScript connects
them to browser features such as audio, MIDI, files and storage.

Bloodline is in early development. See [docs/architecture.md](docs/architecture.md) for how it fits together.

## Run it

You need Blood 0.0.24, Clang 16+ with `wasm-ld`, and Node 20+.

```sh
blood pkg fetch
node tools/build.mjs
node tools/serve.mjs   # then open http://localhost:4173
```

Run `blood test engine/ session/` and, after building, `node --test`.

## Contribute

See [AGENTS.md](AGENTS.md) for setup, checks and rules.

## License

MIT
