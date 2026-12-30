# Web plugins in Bloodline

**Recommendation for review.** Start with an offline **Process a copy** command for a small reviewed collection
of Faust effects. Run only a pinned DSP module in its own worker, draw our own controls, and import the result
through the normal sample path. The original stays available. This tests whether musicians want more devices
without putting downloaded code in the engine. Extend the same worker to a buffered insert only after measuring
dropouts. Keep arbitrary JavaScript, third-party windows and network installs out of the first version.

[Today](../architecture.md) one wasm instance mixes inside one worklet. The [device design](devices-and-notes.md)
places effects after audio and instrument input and before fader and sends. It also provides the future plan tables,
step boundaries, state pool, compensation, delayed position, ringing and export rules used below. A plugin cannot
call session methods or write the plan.

## Counted supply

This is a reproducible **lower bound from two public collections**, not a global catalogue. Count actual audio
effects and sound generators, including working examples, once per distinct implementation. Exclude SDKs, empty
templates, controllers, note-only tools, hosts, meters and analysers. A web build counts only where identified
below. Availability of source does not establish browser compatibility, quality or permission to distribute.

| Candidate | Count and evidence | What a host gets | Terms to check |
|---|---|---|---|
| [Web Audio Modules 2](https://github.com/webaudiomodules/api) | **16** distinct audio processors in [wam-examples](https://github.com/webaudiomodules/wam-examples/tree/2179e50cf7bbc1f038a6e423651d9915505621f8/packages) | MIDI and timed parameter events, parameter descriptions and state get/set for host presets. Optional vendor DOM GUI. Implementations may build an entire audio graph and run main-thread JS | [Example repository MIT](https://github.com/webaudiomodules/wam-examples/blob/2179e50cf7bbc1f038a6e423651d9915505621f8/LICENSE). Check each bundled library, sample and artwork separately |
| [WebCLAP](https://github.com/WebCLAP) | **11** audio plugins in [five wasm packages](https://github.com/WebCLAP/examples/tree/dfb8220af7ce45bb0ab46baf8a37235f946703b3) | CLAP events include note ids, expressions and parameter changes with sample offsets. State, preset discovery, latency, tails and webview UI depend on extensions. Requires a wasm host bridge, memory and callback conventions | [CLAP API](https://github.com/free-audio/clap) MIT. These examples use MIT, MIT/Apache or Boost, independently of the API |
| [Faust compiled for the web](https://faustdoc.grame.fr/manual/deploying/) | **6** different DSP binaries among the same WAM examples. Do not add six to sixteen | DSP inputs/outputs and controls described by metadata. Host supplies MIDI mapping, voice management, timed writes, preset storage and UI. A custom editor is separate code | [Compiler and libraries](https://github.com/grame-cncm/faust) have their own terms. Check DSP declarations and included libraries per build. Do not ship a compiler by default |
| Small Bloodline interface | **0** published compatible plugins. It is a proposal | Host-defined note and automation events, fixed state format, generic panel. Everything needs an adapter or a new build | Publish the interface under the repository MIT licence. Every binary keeps its own terms |

**Audit trail.** At the linked WAM revision, find the 32 tracked `packages/**/descriptor.json` files. Each
advertises API 2.0.0. Exclude the three templates, seven MIDI/transport/event utilities, the three livegain
visualisers and Pedalboard. Combine the two QuadraFuzz builds and the two Faust delay UIs. The retained list
is BigMuff, GuitarAmpSim60s, StonePhaserStereo, TS9, WamExample, Csound PitchShifter, DistoMachine, Faust Flute,
Faust PingPongDelay, Graphic Equalizer, LiveGain, OBXD, PingPongDelay, QuadraFuzz, Synth-101 and TinySynth.
This is a source inventory. The seven checked-in Faust wasm files give six distinct SHA-256 values, the two
PingPongDelayFaust files being identical. They cover the first four items plus the Faust flute and delay.

For WebCLAP, count plugin ids inside packages, not filenames. The [browser host](https://github.com/WebCLAP/browser-test-host/tree/b42ade615bef2c989f96400a7b0b2ef15cabd396)
pins the examples above. Inspect `module.wasm` in both archives. Signalsmith Basics has chorus, limiter, frequency
shifter, crunch, reverb and an analyser (five retained). Signalsmith CLAP C++ has audio, synth, keyboard and note
examples (two retained). Add Clack gain and polysynth and the as-clap gain and sine synth (two each).
The collection READMEs and adjacent licences identify the authors and terms. Only the phaser below was run here.

## Where time and trust go

| Placement | Added delay and work | A trap or a hang | Access |
|---|---|---|---|
| Second wasm instance in the engine worklet | No queue delay. Two copies per plugin boundary with separate memories, within the same 2.67 ms budget at 48 kHz | A caught trap can bypass an instance. A loop never returns to the host. One missed deadline harms all tracks | Isolated wasm memory only if imports are controlled. A vendor loader in the page can read the project and send it out |
| Separate AudioWorkletNode per device | Same graph quantum can carry a feed-forward chain. No guaranteed extra isolation. Needs strip inputs and outputs exposed across the current wasm boundary, extra buffers and graph scheduling | An unhandled processor exception silences that node. Another node can still stall the shared audio thread | A vendor module can see the worklet global. Vendor page code or an editor in the app origin has page privileges |
| Dedicated worker per untrusted device | A fixed queue adds latency. Copy audio and events into preallocated slots. A 128-frame stereo float block takes 1,024 bytes each way | Audio thread never waits. Use delayed bypass on a miss and terminate a stuck worker. A restarted effect has lost its tail | Trusted wrapper receives just the selected audio, controls and note events. The wasm gets no storage, DOM or network imports |

The [Web Audio thread is shared](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet).
See also [processor errors](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletNode/processorerror_event),
[wasm instances and imports](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Concepts)
and [worker termination](https://developer.mozilla.org/en-US/docs/Web/API/Worker/terminate).

### Admission and isolation

- A project can name a plugin but cannot supply executable code or trigger a download. The user explicitly installs
  a version from a reviewed manifest showing publisher, licence, exact hash, size, channel counts, required controls,
  latency, tail and state limits. Verify bytes before every first instantiation. A checksum pins identity, it does
  not certify behaviour. Keep executable storage separate from project data. Revoke a bad version without deleting
  the song or its renders.
- In a disposable worker validate the binary and metadata against a narrow profile before start. Limit binary size,
  initial and maximum memory, tables, parameters, channel counts and state. Reject shared or imported memory,
  threads, start functions, unbounded memory, unknown imports, WASI and arbitrary callbacks. Require fixed-size
  scratch for live use. Use an audited parser for constraints absent from the browser's module introspection.
  Permit only the reviewed scalar math functions. Never expose the engine memory, project ids, file handles,
  credentials, device permissions or ring buffers to the guest. Copy only active inputs into its private memory.
- The worker runs **our** wrapper. A worker alone can fetch and access storage. Do not import plugin JS into it.
  Deliver the wrapper with restrictive CSP, allow compilation of validated wasm only, block outbound connections
  in the runtime worker and pass modules in from a separate trusted loader. Only a narrow typed result channel
  is allowed. The host ignores guest URLs and treats labels as text. No vendor windows. A future isolated editor
  would need a separate origin, sandbox, network policy and a capability review.
- Validate offsets, lengths, finite output, magnitude and event counts at each crossing. A bad block fades to the
  latency-matched dry path, or silence for an instrument. Stop the instance, flag its strip and require an explicit
  restart. Bound outstanding work. A watchdog covers compilation, initialisation, processing and state calls.
  Termination is outside the worklet. Do not blindly restore the same offending state.
- Residual risks include CPU contention, browser defects, memory pressure, covert information in rendered audio,
  maliciously loud output and a compromised publisher. Start with an allowlist and preview at reduced monitor
  level. Samples sent to an instrument are disclosed to it. A plugin can deliberately produce poor or misleading
  sound. Do not promise a safe marketplace.

## Making it a device

1. Give the adapter a permanent catalogue kind. Keep plugin identity as publisher/id/version/content hash on
   the session Device, separate from its ordinary stable instance id. Store parameter ids, ranges, defaults,
   chosen preset values, declared sample slots and bounded state with a schema and version. A track instrument
   remains first. Count plugin inserts in the same 16-effect limit. Increment the project file version.
   An unknown adapter schema fails safely. A known adapter with a missing binary remains editable as a placeholder.
2. Session validates mapping to numeric plan slots. Whole material carries immutable descriptors and event
   layout. A changed descriptor, routing, latency or sample binding forces whole material. Send complete control
   values on reduced plans as for native devices. Reuse a worker by instance id and binary identity across
   unrelated edits. Parameter drags commit once. Host presets are validated snapshots. No saving pointers,
   in-flight buffers or host file paths.
3. In the first online experiment allow one **terminal insert** on one ordinary track. Split the engine at that
   point. Its upstream half writes a stereo block and events to a ring after the native effects. Its downstream
   half reads the corresponding earlier result before fader, pan, metering and sends. Reserve a four-block
   delay of 512 frames at 128 frames per block (10.67 ms at 48 kHz, 5.33 ms at 96 kHz). Add declared intrinsic
   latency. Align every other input, group, return and metronome with the device design's ready/done calculation.
   Subtract the total from displayed position. Two serial worker boundaries would double queue latency. Do not
   offer them until measured. Keep the exact delay on bypass.
4. Use a preallocated single-producer/single-consumer queue between trusted code, fixed 128-frame packets even
   when the callback size changes. Keep an identically delayed dry copy. Use a generation and absolute frame
   index on every slot. Flush on seek or graph replacement, ignore late replies, and retire earlier generations
   outside render. The worklet polls without blocking. Gate shared rings on cross-origin isolation. With no
   support or excessive misses, keep offline processing and frozen playback available.
5. Schedule controls on the same timeline as the input packet. Break work at the device design's 64-frame
   boundaries, parameter discontinuities and note starts/ends. Offset within the packet is explicit. Send
   note-off before note-on for the same key. On stop, mute and wrap apply normal held-key reconciliation.
   Reset the plugin if a note batch was lost. Do not send new notes to a missing instrument.
6. For export drive the same packet adapter and automation in a dedicated offline job with no wall-clock
   pacing. Wait for every result, keep the same block partition and initial state, flush compensation and
   render the bounded tail. Trim the leading latency as for native devices. Pin rate, seed, binary and
   resources. Require a matching offline replay before declaring deterministic support. On timeout fail the
   export and offer the verified freeze. Never silently deliver a dry or half-rendered export. A slow device
   may run slower than real time. A live dropout cannot be reproduced by an offline run without a recording.

### Missing or changed sound

Freeze writes a lossless, sample-aligned print through the selected insert, including its upstream processing
and tail. Store the exact frame origin, rate, trim, tail, source revision and dependency digest. Route the print
through the remaining fader and sends once. Include the print and source media in portable projects with user
consent. Keep the original chain and all automation for thaw and undo. A valid print survives a missing vendor,
a withdrawn version and an offline machine. If absent, display **Missing** with the expected version and offer
Locate, Freeze on another computer or explicitly labelled bypass. A missing instrument produces silence.
Export requires explicit consent for a substitution. Updating creates a new project edit with a preview and
parameter-id migration. Preserve the old binary reference and freeze. Upstream edits mark the print stale.
Never silently replace a plugin with a new download under the same name.

## Experiment

[Standalone page](web-plugins/index.html) and [measurement worker](web-plugins/measure.js). Use the
[Stone Phaser DSP](https://github.com/webaudiomodules/wam-examples/blob/2179e50cf7bbc1f038a6e423651d9915505621f8/packages/StonePhaserStereo/StonePhaserStereo.dsp)
by Jean Pierre Cimalando, declared CC0-1.0. Select the corresponding **compiled DSP** of the published WAM.
The page checks its exact hash. No third-party source, GUI, binary or example recording is committed.

From the root after `node tools/build.mjs engine`, download
[StonePhaserStereo.wasm](https://raw.githubusercontent.com/webaudiomodules/wam-examples/2179e50cf7bbc1f038a6e423651d9915505621f8/packages/StonePhaserStereo/StonePhaserStereo.wasm)
outside the checkout. Run `python3 -m http.server 4652 --bind 127.0.0.1` and visit
`http://127.0.0.1:4652/docs/design/web-plugins/`. Choose the file. Stop the server after the test.

The page instantiates two fresh pairs of engine and phaser in one worker. A version 2 engine plan loops a mono
impulse and deterministic noise. Check the first dry and wet sample over 0.000001, changed output, finite stereo
and exact repeatability of the first 4,096 left frames. Alternate dry and processed batches after warm-up.
Each batch averages 256 calls of 128 frames. Report the median and 95th percentile of 41 batch means.
This includes both stereo copies. It excludes setup, browser output, GUI and any live inter-thread queue.
The page uses the known pinned binary layout. It does not implement general admission or a full WAM host.

Headless Chromium 156 on Debian x86-64. The first three runs used plan 1 while simultaneous builds saturated the four available CPUs.
I repeated the experiment using the plan 2 engine built for [#44](https://github.com/mkecasewire/bloodline/pull/44)
after the load fell. This is a compatibility check. The load difference prevents a speed comparison between versions.
Times are wall-clock microseconds per stereo block. The 48 kHz deadline is 2,667 µs.

| Plan / run | Engine median / p95 | Engine and phaser median / p95 | Added onset delay |
|---|---|---|---|
| v1 / 1 | 2.73 / 223.44 | 812.89 / 3,779.30 | 0 frames |
| v1 / 2 | 3.52 / 249.61 | 663.67 / 2,637.50 | 0 frames |
| v1 / 3 | 3.91 / 332.03 | 983.59 / 5,069.92 | 0 frames |
| v2 / 1 | 2.73 / 7.03 | 41.41 / 71.48 | 0 frames |
| v2 / 2 | 2.73 / 5.08 | 33.98 / 51.56 | 0 frames |
| v2 / 3 | 2.73 / 6.64 | 35.16 / 64.84 | 0 frames |

Every repeat matched. Both dry and processed impulses first crossed the threshold at frame 512. Zero extra
onset delay for this direct call says nothing about phase response or the latency of a buffered live path.
Even means of whole batches sometimes exceeded the deadline. Scheduling and competition for CPU are included.
Do not use these figures as processor-only costs or as evidence for a safe live instance count. A future live
test should compare isolated and loaded machines and count missed deadlines block by block.

## Order of work

Approximate effort for one engineer, excluding legal review, publishing infrastructure and a public registry.

| Step | Size | Acceptance |
|---|---|---|
| 1. Pinned effect and Process a copy | 1–2 weeks | Offline, cancelable worker, validated controls, original intact, new sample in one undo |
| 2. Generic controls, approved catalogue and presets | 2–3 weeks | No third-party JS. Persist values, limits, readable names and exact versions |
| 3. Frozen inserts and project migration | 2–3 weeks | Load without plugin, compare print to render, preserve edits and undo |
| 4. One buffered terminal insert | 3–5 weeks | Hardware dropout measurements, compensated dry path, fault recovery, matching export |
| 5. Instruments, event automation and more boundaries | 4–6 weeks | Held notes, loops, tails, delay graph and multi-device CPU budget tested |
| 6. Evaluate a restricted WebCLAP adapter | 2 weeks of investigation | Count compatible imports and state needs before promising support |

## Failure drills

| Situation | Expected result |
|---|---|
| A saved project includes a download URL instead of a known id | Treat as untrusted metadata. Never fetch it |
| A vendor changes bytes at a stable URL | Refuse the hash mismatch and retain the old print |
| The only web copy disappears | Offer the local pinned version, a verified freeze, or a missing placeholder |
| An older client sees an unknown adapter schema | Reject before replacing its current song |
| A guest requests storage or a network function | Reject its import table before instantiation |
| The declared maximum memory is missing | Refuse live admission. No unbounded instance |
| Initialisation never completes | The watchdog terminates the worker. The engine never waits |
| A plugin traps after several valid packets | Fade to compensated dry or release the instrument and stop the worker |
| A late packet arrives after seek | Drop by generation even if the frame number matches |
| A meter receives a NaN or a huge sample | Discard the block before it reaches the strip or send |
| A changed preset doubles the latency | Require graph preparation and a compensated swap. Do not apply as a knob change |
| A fast loop leaves the same key held | Reconcile at the loop boundary, off before retrigger, reset if events were lost |
| A plugin draws different random values on replay | Mark it non-repeatable. Require a fixed print for matching output |
| The host cannot use shared memory | Keep offline effects and frozen inserts. Disable live insert |
| The worker dies halfway through export | Cancel the job and discard partial output. Offer a new render from a print |
| Undo restores an older device version | Rebind the exact hash or restore the print and its original settings |
