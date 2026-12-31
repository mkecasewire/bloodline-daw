# Splitting a song with a trained model

**Split into parts…** works without a trained model today. The installed program gets a better way: [Stem Fission](https://github.com/facebookresearch/stem-fission) by Meta, in its small version
(`v1-Small`). It gives voice, drums, bass and everything else. **The website keeps what it has:** the model is too heavy for a page.

## What was looked up on 31 December 2026

| | |
|---|---|
| Licence | MIT, for the code and for the weights. The weights of its audio encoder come from PupuM2D, also MIT. Selling and passing on are allowed; both notices must come along. What it was trained on is not said |
| Small model | 444 million numbers: about 850 MB with 16 bits each |
| Large model | 4 GB. On an M5 Max a song of three and a half minutes takes an hour. **Not offered** |
| Small model, speed | on an M5 Max about a minute a song (somebody's MLX version), on four processor cores without a graphics card about 22 minutes for four minutes of music (one report). **We have measured nothing** |
| Memory | about 4 GB of graphics memory at 16 bits by its authors; 5.3 GB was seen on the Mac |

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
- Spectrum: 2048 points, a step of 441, a periodic Hann window, centred with mirrored edges. `[4, 801, 1025]`: left real, left imaginary, right real, right imaginary; check the order against the code.
- For the encoder: the mean of both sides at 24,000 Hz, 1024 points, a step of 240, 128 mel bands in the Slaney form, the logarithm, less −4.089994845986366 and divided by 2.0242277159094813. `[800, 128]`.
- The answer: masks `[16, 801, 1025]` as complex numbers for drums, bass, other and vocals, in this order. The mask times the spectrum gives the part.
  **All eight real planes come first**, then the eight imaginary ones, each with left and right of the four parts: plane `2 * part + side` and
  `8 + 2 * part + side`. The encoder of Meta reads a short last piece as it is; ours gets it filled up, because the ONNX file has one size.
- What the four parts lack to be the song goes into **other**, so that together they are the recording again. Its own mask for it is not used.

## Between the page and the program

`bloodlineDesktop.ask(name, …)`, for our page alone:

| Name | Gives |
|---|---|
| `unmixState` | `{ state: 'none' \| 'partial' \| 'ready', bytes, have, room }` |
| `unmixFetch`, `unmixStop`, `unmixRemove` | starts or goes on with the download, stops it or a running piece, deletes the file. News comes as the event `unmix` with the same fields as `unmixState` |
| `unmixRun(mel, spectrum)` | two `Float32Array` in, the masks as `Float32Array` out, or an error in a word: `memory`, `stopped`, `broken` |

In a browser and in an older program none of this is there, and the app shows nothing of it.

## Rules

- **Nothing is fetched without a yes**, with the size named first. The address is fixed, with a fixed version and SHA-256. Nobody's sound leaves the computer.
- The model is no part of the installer. ONNX Runtime is, for its own system only.
- The model runs apart from the window: if it runs out of memory, Bloodline goes on.
- Both licences and the names of the makers stand in the notices, and "Stem Fission by Meta" in the panel.
- **Hugging Face is closed for many cloud sessions.** Everything but the last check works with a tiny made-up ONNX file of the same shapes. Never put the model, or a part of it, in the repository.

## From the split panel to the worker

The panel calls `web/desktop-unmix.js`. Request 471 carries a clip ID and uses an installed model.
Request 472 with a clip ID means the person accepted the download. Request 472 with zero removes the model.
Request 64 still handles Stop, preview and acceptance. Only the download button sends consent.

The worker entry point in #1109 is the named export `unmix(sample, run, progress, signal)`
in `web/unmix.js`. The input is a recording with `rate` and an array of Float32Array `channels`. The worker
awaits `run(mel, spectrum)` per piece and calls `progress(fraction)` from 0 to 1. It observes the AbortSignal.
It returns four recordings of the input rate and length in panel order (drums, bass, voice, rest).
Only the two tensors go to the desktop process.
