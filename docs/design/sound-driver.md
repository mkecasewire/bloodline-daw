# Sound through an ASIO driver

A web page cannot open an ASIO driver. The [companion](companion.md) opens it on Windows and carries the sound between it and
the page, for playing and for recording. This is the contract between the parts, so that they can be built side by side. Where the
code turns out to need something else, change this page in the same pull request.

## What it is for

- Less delay while one plays an instrument or hears oneself.
- All inputs and outputs of an interface. Browsers often give only two.
- Recordings that lie where they were played: the driver says its delay in frames.

The browser's own output stays the default, and everything works without a driver as before.

## The way of the sound

```
driver ── process of its own ──pipes── companion ──a WebSocket of its own── worker with the engine
```

The engine does not run in the audio thread of the browser then, but in a **worker that the driver's clock drives**. The driver has a
buffer of inputs; the companion sends it; the worker renders as many frames and sends them back. So there is one clock, nothing is
resampled, and the browser's output has no part in it. `web/worklet.js` runs in the worker as it is: the worker gives it the
names that an audio thread has (`sampleRate`, `currentFrame`, `AudioWorkletProcessor`, `registerProcessor`).

Taking the sound from the browser's output instead was the other choice. It keeps the delay of that output, 40 ms on the computer where the
companion was tried first, and has to follow two clocks.

**What the page plays beside the engine** (previews, references, counting in the ear games) still comes from its `AudioContext`. It is
taken there and mixed in by the worker, with a delay that does not matter for it.

## Delay

What is played comes out after the **margin** and the driver's own output delay. The margin is the time that the way to the worker and back
may take. A sound that goes in and out again also has the driver's input delay.

Measured on 31 December 2026: 128 frames of stereo at 48 kHz from a local program to a worker and back, every 2.7 ms, 2 × 16 seconds, with 0.5 ms
of pretended work, in Chromium without a window on Linux with four processors. The way took 0.4 ms at the median. With the work it was 0.9 ms
at the median, 1.5 ms for 99 of 100, 4 ms for 999 of 1,000, and 6.4 ms at worst. The page did nothing else meanwhile.

A second measurement used the actual worker and engine in Node 24 on Linux while other builds were running.
The stand-in sent 256 blocks of 128 frames at 48 kHz with two inputs and two outputs, one request at a time,
as soon as the previous answer arrived. With 40 tracks playing the round trip took **0.57 ms at the median,
23.61 ms for 99 of 100 and 418.44 ms at worst**. This includes the stand-in reading the reply. The test had
no browser window, scrolling or real driver. It shows that long pauses can exceed even the maximum margin.

The margin begins at **8 ms** or the length of one packet, whichever is longer. When a packet ends partway
through a 128-frame block, the worker needs two packets to finish its first answer. In that case the minimum
is two packet lengths. If the minimum exceeds 40 ms, the page asks for a smaller buffer and keeps browser sound. With buffers of 128 frames that makes about 12 ms from the engine to the speakers, against the 40 ms above, and roughly
16 ms from an input to the speakers. **These two are estimates.** Nothing was measured on Windows, in Firefox, with a real driver or beside a busy
page. The last pull request of the round measures it with a cable and decides whether the guide recommends it.

The margin grows by one buffer when two blocks came late within ten seconds, up to 40 ms, and never shrinks while the song plays. A block that comes late is
silence, with a fade of 64 frames on either side. Blocks that come late in the first second and a half after the engine began do not count: it is not ready yet.

## Licence

Steinberg's ASIO kit is offered under the GPL version 3 or under an agreement that Steinberg signs. **Bloodline uses neither, and nothing of that kit may come into
the repository or a build**, not its headers, not through another library such as PortAudio, JUCE or RtAudio, and nothing copied from it.

The companion uses [cwASIO](https://github.com/s13n/cwASIO) instead, an independent description of the same driver interface under the MIT
licence, at commit `a7f1080f3b38df6cd750ffc042f883a24d17ad5d`. Its licence file goes with the companion, as those of the other kits do.

ASIO is a trademark of Steinberg Media Technologies GmbH. The word may say what a driver is ("ASIO driver"). It is not in the name of the companion, of
a file for download or of a function, there is no logo, and the guide and the companion's licences say whose trademark it is.

## The driver in the companion

- **A process of its own** loads the driver, as with plugins: a driver that crashes or hangs ends that process, and the page is told.
- ASIO drivers want one thread with a message loop for everything but the sound: the main thread of that process (`run_main`).
- The driver's own thread only copies: it never waits, locks or allocates. A ring stands between it and the thread that talks to the pipe.
- `src/driver.h` says what the companion needs from a driver, without a name of one system. Windows implements it in `src/windows/`. Elsewhere the companion
  answers `hello` without `drivers`, and the page does not offer it.
- Sample forms: 16, 24 and 32 bits and 32-bit float, all little-endian. 64-bit float and 32-bit forms with fewer bits too. Any other is refused by name.
- `src/driver.cpp` has the process and the ring with the margin, for every system. A request without an answer for 5 seconds, or a started driver without
  sound for as long, ends the process. A driver that asked for a restart is loaded anew by the next `driver start`; what it offers may be different then, so
  a page does better to open it again.
- One page at a time has the driver. When its connection ends, the driver is closed.

## Asking first

An input is a microphone, and the browser's own question is not asked here. So the first time a page wants inputs, **the companion asks in its own window**,
with No as the default, in the way it does for Live sets. The answer is kept in `inputs.txt`, a box in the window shows it and changes it, and **Disconnect all
pages** takes it back. Without it the driver opens for playing only, and the page is told.

It asks at the first `driver start` that names inputs, not at `driver open`, so that nobody is asked who only wants to play. That start has its answer once
the user has decided. After a no, it and every later start with inputs is refused in words, and `driver open` says `"listening":false`. If the box is cleared
while a page hears inputs, its driver is closed with `gone`.

## Protocol

A second WebSocket to the same port, so that sound never waits behind a plugin's settings. It begins with `hello <key>` like the first. An answer to
`hello` with `"drivers":true` knows this:

```
1 drivers                     {"re":1,"drivers":[{"id":"<32 hex digits>","name":"Some interface"}]}      only what is installed, nothing is loaded
2 driver open <id>            {"re":2,"name","inputs":["Mic 1"],"outputs":["Main left"],"rates":[44100,48000],"rate":48000,
                               "buffers":[64,128,256],"buffer":128,"panel":true,"listening":true}        listening: false once the user refused inputs
3 driver start <rate> <buffer> <margin> <inputs> <outputs>
                              {"re":3,"rate":48000,"buffer":128,"in":180,"out":196,"gaps":true}           the driver's delays in frames. gaps: it says `lost`
4 driver margin <frames>      {"re":4}                       fades, moves, fades
5 driver panel                {"re":5}                       the driver's own window
6 driver stop                 {"re":6}
7 driver close                {"re":7}

{"event":"driver","late":3}                                  so many blocks came late since the last such event, at most one event each second
{"event":"driver","at":12800,"lost":384}                     so many frames of the inputs were lost from this frame on. The next sound begins after them
{"event":"driver","reset":true}                              the driver wants to be started again, for example after a change in its window
{"event":"driver","gone":true,"why":"…"}                     it ended, or the interface was unplugged
```

`<inputs>` and `<outputs>` are numbers of channels from 0, joined by commas, or `-` for none. `buffers` has the sizes that the driver takes, up to 2,048.

Sound is binary, with the 48 bytes of every binary frame before it (see [companion.md](companion.md)):

```
kind 7   driver to page    frames, at: the number of the first frame since `start`, count: channels. Then f32 for each channel in turn
kind 8   page to driver    the answer, with the same frames and at. count: channels, in the order of <outputs>
```

One message has at least 128 frames: smaller buffers are sent together. With no inputs chosen, `count` is 0 and the message only says that it is time. The answer to
frame `n` is heard as frame `n + margin` of the output. Answers come in order, and one that comes too late is dropped. An answer with the wrong number of frames or
channels is refused with `{"re":<re of its head>,"error"}`, and nothing of it is heard.

Two different things can go wrong. **A late answer** (`late`) is a short silence in what is played, and the inputs are whole. **Lost inputs** (`lost`) happen when the page
or the companion stands still for so long that the ring is overwritten. The event comes right before the sound that follows the gap, whose `at` has to fit. The page
then plays on through the gap with silent inputs, and a recording has silence and its mark at exactly these frames. Only these are marked, because
**Repair gaps** would mend sound that is whole. An older companion does not send `gaps` or `lost`. With it, a recording has a mark near each late
answer, and sound that does not follow on ends the driver.

A second page that opens a driver is refused after four seconds, which leaves time for a page that is loaded again.

`tools/driver_stand_in.mjs` is a small server that speaks all this without a driver, for the page's side and its tests.

## In the page

`web/driver-output.js` is the only place that knows the worker:

```js
const output = await openDriverOutput({ key, id, rate, buffer, inputs, outputs, onLate, onReset, onGone })
output.node(name, options)   // like an AudioWorkletNode of `worklet.js` or `recorder-worklet.js`: port, connect, disconnect, onprocessorerror
output.clock                 // what others ask an AudioContext for: currentTime, sampleRate, state, baseLatency (0), outputLatency, getOutputTimestamp()
output.beside                // a MessagePort taking { left, right, rate } at the pace of the preview context
output.info                  // names of inputs and outputs, in and out delay, margin, late
output.close()
```

- `clock.currentTime` is the frame that is rendered next, over the rate, and goes on between two blocks with `performance.now()`. `outputLatency` is the
  margin and the driver's output delay together.
- **Whoever asks the `AudioContext` what time it is in the song asks `audio.clock()` instead.** Without a driver that is the context itself.
- The recorder and the engine run in the same worker, on the same frames. So the place of a recording is exact: input delay, output delay and margin are known, and
  nobody has to measure.
- The `AudioContext` stays, at the driver's rate, for what the page plays beside the engine. It makes no sound itself.

### The second output on the driver

`outputs` has the pair of Main, and after it another pair if one is chosen as the second output. The worker gives that one the third output of
the engine's node, from the same call and on the same frames, so nothing has to follow a clock and it is not late. The setting `second` keeps
`{ kind: 'driver', id, at, name }`, with `at` the pair counted from 0. `web/sound-driver.js` reads it at each start, and opens the driver again when it
changes. If Main has that pair itself, or another driver plays, the second output is missing and the page says so. What only it may have stays
out of Main then too.

Not there yet:

- **Talk to the band.** A microphone of the browser would need a second `BesideMixer` in the worker for that pair, and a way to turn the music down there.
- **A device in the rack as an effect on a track.** It needs a kind of effect in the engine that hands its input to a pair of outputs and takes its sound from a
  pair of inputs, as `bl_outside` does for plugins of the companion. The way there and back takes `margin + in + out` frames, which the engine
  has to make up for on all other tracks, and the margin may grow while a song plays. The device's own delay has to be measured with a click
  through it. The setting belongs to the song, but the pairs belong to this computer. An export can only be made in real time.

### Previews on the driver

On a fresh preview context call `openBeside(context, output)` from `web/beside.js` before giving it to players. It replaces
the destination immediately, then loads the worklet and transfers `output.beside` to it. The promise gives a handle with
`close()`. If the context closes, previews end by themselves. Failure here affects only previews. Make a new context
for a new output, including a return to the browser.

In the worker give the other end of the channel to `new BesideMixer(port, rate)` from the same module, at the driver's rate.
Call `mix(left, right)` on each block of Main after the engine and before sending it back, and `close()` at the end. Both
channels are Float32Arrays. The mixer follows the preview clock even when its rate differs from the driver's.

## Who builds what

| Part | Owns |
|---|---|
| The driver in the companion | `companion/src/driver.h`, `companion/src/windows/driver.cpp`, a made-up driver for tests |
| The words and the sound to the page | `companion/src/driver_page.cpp`, lines in `server.cpp`, the question about inputs |
| The engine in a worker | `web/driver-output.js`, `web/driver-worker.js`, the seam in `web/audio.js` |
| One clock | everything that asks the time: MIDI, notes played by hand, the position on the screen |
| Recording | `web/recorder.js`, hearing oneself, several inputs |
| What plays beside the engine | previews, references, ear games, the second output |
| Choosing the driver | Preferences, messages, the guide |
