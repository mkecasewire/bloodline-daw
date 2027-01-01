# Splitting a song with a trained model

**Split into parts…** works without a trained model today. The installed program gets a better way: [Stem Fission](https://github.com/facebookresearch/stem-fission) by Meta, in its small version
(`v1-Small`). It gives voice, drums, bass and everything else. **The website keeps what it has:** the model is too heavy for a page.

## What was looked up on 31 December 2026

| | |
|---|---|
| Licence | MIT, for the code and for the weights. The weights of its audio encoder come from PupuM2D, also MIT. Selling and passing on are allowed; both notices must come along. What it was trained on is not said |
| Small model | 444 million numbers: about 850 MB with 16 bits each |
| Large model | 4 GB. On an M5 Max a song of three and a half minutes takes an hour. **Not offered** |
| Windows 11, RTX 4070 Super | Four minutes of music took 3 min 36 s. Graphics memory use rose from 1.6 to 10.6 GB, about 9 GB for the model. A card with 8 GB may run out, in which case the processor takes over |
| Windows 11, Ryzen 7 7800X3D | About 28 seconds a piece. That puts a four-minute song at about 30 minutes on a fast processor, estimated from four pieces |
| Linux, four busy processor cores in Electron | 45 to 100 seconds a piece and up to 7 GB of memory. A four-minute song can take an hour or more |

The [Windows measurements](https://github.com/mkecasewire/bloodline/pull/1112#issuecomment-8270338499) also show why the parts need checking separately.
The four parts added up to the song even when most of the drums went into the bass and the rest.
With DirectML, disabling graph optimisation for `separator.onnx` brought the drum score from −2.9 dB to 15.9 dB,
matching the processor on the same 12 seconds. The encoder keeps its usual settings.

## Parts

1. **The sound around the model** (`unmix/`, Blood, runs in a worker of the page): cuts the song into pieces, turns them into what the model reads, and its answer into sound.
2. **The model** (`desktop/`): fetches the file once, checks it, and runs it with ONNX Runtime (`onnxruntime-node`, MIT) in a process of its own, on the graphics card where that works.
3. **The panel** in the app, only if the installed program says that it can.

The page never gets the model or a path. The program never gets the song, only numbers of one piece at a time.

## What the model reads and writes

A ready ONNX file with 16-bit numbers lies at `johannhartmann/stem-fission-onnx` on Hugging Face (folder `v1-small-fp16`, MIT, `manifest.json` with shapes, constants and SHA-256). It holds only the network.
These values are from the code of Meta (`encoder.py`, `separator.py`, `pipeline.py`); if the manifest says otherwise, find out why.

- Sound: 44,100 Hz, stereo; mono goes in twice. Pieces of 8 s, a new one every 4 s, with straight fades of 0.8 s.
  Two pieces lie over each other for 4 s; the sum is divided by the sum of their fades. A song longer than 8 s is mirrored at both ends,
  by 4 s. The last piece is filled up mirrored, or with silence if it has 4 s or less.
- Spectrum: 2048 points, a step of 441, a periodic Hann window, centred with mirrored edges. `[4, 801, 1025]`: left real, left imaginary, right real, right imaginary. The page of the ONNX file says both real planes come first. That is wrong: with a piece of music and the
  real model the four parts add up to it within −28 dB in our order and −24 dB in the other, and the code of Meta has ours too.
- For the encoder: the mean of both sides at 24,000 Hz, 1024 points, a step of 240, 128 mel bands in the Slaney form, the logarithm, less −4.089994845986366 and divided by 2.0242277159094813. `[800, 128]`.
- The answer: masks `[16, 801, 1025]` as complex numbers for drums, bass, other and vocals, in this order. The mask times the spectrum gives the part.
  **All eight real planes come first**, then the eight imaginary ones, each with left and right of the four parts: plane `2 * part + side` and
  `8 + 2 * part + side`. `manifest.json` names a new piece every 6 s with fades of 2 s. That is a choice of its maker for a plugin and no part of
  the network; we keep the values of Meta. The encoder of Meta reads a short last piece as it is; ours gets it filled up, because the ONNX file has one size.
- What the four parts lack to be the song goes into **other**, so that together they are the recording again. Its own mask for it is not used.

## Between the page and the program

`bloodlineDesktop.ask(name, …)`, for our page alone:

| Name | Gives |
|---|---|
| `unmixState` | `{ state: 'none' \| 'partial' \| 'ready', bytes, have, room }` |
| `unmixFetch`, `unmixStop`, `unmixRemove` | starts or goes on with the download, stops it or a running piece, deletes the files. `unmixFetch` answers at the end: the state, `stopped` or `{ error }` with a sentence for the person. News comes as the event `unmix` with the same fields as `unmixState` |
| `unmixRun(mel, spectrum)` | two `Float32Array` in, the masks as `Float32Array` out, or an error in a word: `memory`, `stopped`, `broken` |

In a browser, in an older program, on a Mac with an Intel processor and before macOS 14 none of this is there, and the app shows nothing of it.

## Rules

- **Nothing is fetched without a yes**, with the size named first. The address is fixed, with a fixed version and SHA-256. Nobody's sound leaves the computer.
- The model is no part of the installer. ONNX Runtime is, for its own system only.
- The model runs apart from the window: if it runs out of memory, Bloodline goes on.
- Both licences and the names of the makers stand in the notices, and "Stem Fission by Meta" in the panel.
- **Hugging Face is closed for many cloud sessions.** Everything but the last check works with a tiny made-up ONNX file of the same shapes. Never put the model, or a part of it, in the repository.

## The model in the program

- `desktop/unmix.cjs` has the one place with the address, the sizes and the sums: four files, 889,323,248 bytes, from a fixed revision. They lie in
  `stem-fission/` in the folder of the data. A file is called `.part` until its sum is right. Each start of the program reads the sums once more before the first piece.
- The files are two networks. The encoder takes `mel` `[1, 1, 800, 128]` and gives `features` `[1, 800, 25, 1024]`. The separator takes these and `spec_in`
  `[1, 4, 801, 1025]` and gives `masks` `[1, 16, 801, 1025]`, all with 16 bits.
- `desktop/unmix-worker.cjs` uses `dml` on Windows, `coreml` on a Mac and `webgpu` on Linux. Before trusting a graphics card,
  the program gives it a fixed test piece and compares values from all four parts with the processor's answers.
  If the answers are too far off, the card fails or a piece takes more than two minutes on the card, a new process tries `cpu`.
  After a minute without a piece the process ends. A build with no reference uses only the processor.
- `desktop/unmix-probe.cjs` analyses eight seconds of generated hits, bass and chords with the same `unmix.wasm` as the page.
  It checks 64 times and four frequency bins in each of 16 planes. A mean absolute error above 0.025 in any plane rejects
  the card. Check this tolerance on real hardware before release.
- To prepare a release, use Node 24, run `npm ci` in `desktop/` and `node tools/build.mjs unmix` at the root.
  With the four downloaded model files in one folder, run `node desktop/unmix-reference.mjs <model-folder> --write`.
  This verifies the files and writes 4,096 processor values to `desktop/unmix-expected.cjs`. Include that file in the build.
  Check the card with `node desktop/unmix-reference.mjs <model-folder> dml` on Windows, substituting `coreml` on macOS
  or `webgpu` on Linux.
- `way.txt` beside the model remembers the choice with the ONNX Runtime version, model checksum and settings version.
  A change to any of these or an old file with only the choice calls for a fresh check. Deleting the model forgets the choice.
- **ONNX Runtime reports to Microsoft** in its official builds. `ORT_DISABLE_TELEMETRY=1` stops that and must stay.
- On the processor two things were needed, explained in the worker: without the sizes of the inputs a piece takes 7 GB and not over 12, and on Linux
  the library must not get its memory from Electron, which refuses blocks above 1 GiB.
- A new version of ONNX Runtime or Electron needs one piece with the real model on the processor: the tiny one shows none of this.

## From the split panel to the worker

The panel calls `web/desktop-unmix.js`. Request 471 carries a clip ID and uses an installed model.
Request 472 with a clip ID means the person accepted the download. Request 472 with zero removes the model.
Request 64 still handles Stop, preview and acceptance. Only the download button sends consent.

The worker entry point in #1109 is the named export `unmix(sample, run, progress, signal)`
in `web/unmix.js`. The input is a recording with `rate` and an array of Float32Array `channels`. The worker
awaits `run(mel, spectrum)` per piece and calls `progress(fraction)` from 0 to 1. It observes the AbortSignal.
It returns four recordings of the input rate and length in panel order (drums, bass, voice, rest).
Only the two tensors go to the desktop process.
