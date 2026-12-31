# Stereo convolution

Use one `Device.new(rate)` per insert. Supply audio at that rate (8–192 kHz).
A response can be as short as one frame or as long as 10 seconds.
Use equal-length vectors in this order:

| Channels | Paths |
| --- | --- |
| 1 | the same response on left and right |
| 2 | left to left, right to right |
| 4 | left to left, left to right, right to left, right to right |

## Preparing and changing the sound

1. Use `params()` for control ranges and `device.set(index, value)` for edits.
   Indices 0–5 stage pre-delay, length, fade-out, low cut, high cut and level
   matching. Take a copy of `device.settings()` and send it with the impulse
   response to a worker. Dry and wet (6 and 7) glide live without preparation.
2. On the worker, call `prepare(rate, channels, settings)`. It allocates and
   transforms the response. On `.None`, keep playing the previous response.
   The default `Settings {}` preserves the original taps. Matching scales all
   paths together for unit mean output power given uncorrelated unit-power
   inputs. It preserves stereo balance and does not limit peaks.
3. Transfer exclusive ownership of the resulting `Prepared` to the renderer.
   Use a bounded queue in the same address space. A Wasm host needs shared
   storage or an explicit transfer of the prepared buffers into its memory.
   A pointer from an independent Wasm instance is invalid in the worklet.
4. At a block boundary call `device.install(mut prepared)`. Use the same sample
   rate. If a 20 ms crossfade is still running, retain the latest pending
   response and retry later. On success send the exchanged slot back to the
   worker for disposal. The old response runs during the glide and its storage
   stays with the device until a subsequent exchange. Allow for two convolvers
   running together during the transition.
5. Call `device.process(mut left, mut right)` in place with equal blocks up to
   4096 frames. The device passes input through before installation. It starts
   fully wet. Feed silence to hear the tail. `reset()` clears history and glides
   while keeping settings. Clearing a long history takes time.

## Making a response

For a calculated response call `preset(index, rate)` with an index below
`RESPONSE_COUNT`, skipping `catalog.ROOM_RECORDING` (3). The first three use
filters, spaced echoes and damped noise. The next twenty use six reflected
paths and three bands of noise, each with its own decay time.

For a measurement, play `sweep(rate, seconds)` once per input and record each
output from the same start frame. Start at a low monitor level. For N taps,
capture the sweep length plus N − 1 frames, including the decay. Call
`recover(rate, played, recorded)` per path off the audio thread. This divides
the recorded spectrum by the excitation spectrum with a floor near nulls.
Hardware latency remains in the result unless compensated before recovery.

## Scheduling and measurement

Following Gardner (1995), *Efficient Convolution without Input-Output Delay*,
the first 128 taps are direct. Later taps use overlap-save with hops of 64,
512, 4096 and 16384 frames. A tier begins at twice its hop. One hop collects
input and the next runs a fixed quota of FFT butterflies and spectral products
every 32 frames. Swapping completed buffers costs the same at every size.

After `blood pkg fetch`, run `node convolve/bench.mjs`. It builds an isolated
release Wasm harness with the cached Blood dependency. For each length it
prepares four dense paths, warms up for 512 blocks, then measures 4096 stereo
calls of 128 frames at 48 kHz. Times include the Wasm call and any scheduling
pauses. The benchmark excludes response preparation and input copies.
