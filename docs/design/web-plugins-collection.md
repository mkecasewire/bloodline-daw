# Five effects to try on a copy

Start with **tremolo**. The difference is easy to hear on a sustained note, the controls fit on one line,
and there is no ringing tail to trim. Keep the original clip and offer a level-matched preview before committing.

These are five working mono WebAssembly builds from the MIT part of DaisySP at
`2c72eaf9eac5fc0dca1919d65d606da907832618`. I built them outside Bloodline. The source hashes identify
upstream files. The module hashes identify the local builds below. No upstream binary, script, window or
installer is needed. No binary is checked in.

## What each control does

| Effect | Use | Proposed controls at 48 kHz, in argument order |
|---|---|---|
| **Auto-wah** | Make the filter open on harder bass or guitar attacks, even between beats. | Wah 0–1, wet 0–100%, level 0–1 |
| **Tremolo** | Give a sustained chord a smooth pulse that can drift against the song’s grid. | Rate 0.1–15 Hz, depth 0–1, shape 0 sine or 1 triangle |
| **Band isolate / reject** | Keep a narrow strip of a recording for a telephone sound, or listen to what cutting that strip would leave. | Centre 80–8,000 Hz, bandwidth 20–2,000 Hz, output 0 pass or 1 reject |
| **Modal resonator** | Turn a rim click into a pitched metallic ring whose overtones and decay follow the strike. | Pitch 55–880 Hz, structure, brightness and damping each 0–1. Fix position at 0.125 and modes at 24 |
| **DC removal** | Centre an offset recording before editing it without adding drive or changing its stereo image. | No user controls. The sample rate sets the pole |

The existing glitch sweeps follow the beat and its gate uses a step pattern. Auto-wah follows level, and
tremolo uses a free-running oscillator. The equaliser offers shelves, bells and cuts. Soap exposes the
complementary band outputs of a second-order all-pass filter directly. Its reject output retains a small
amount of the centre band. The resonator excites 24 modes from the input audio. DC removal exposes a
clean one-pole blocker on its own, independent of the saturator’s Tube stage.

## Provenance and distribution

The MIT terms in the linked licence allow distribution with the copyright and permission notices.
For **each** entry, Bloodline keeps its MIT licence. Ship the complete [DaisySP licence file](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/LICENSE)
with the module, including the Electrosmith, Plaits and Soundpipe notices and disclaimers. Preserve each
linked header’s credit and copyright line in the accompanying notices. Include Bloodline’s own licence
for the adapter and a manifest recording the revision, byte length, digest, settings and required imports.

| Effect and implementation | Author and file notice | Effect and compiled dependencies |
|---|---|---|
| [Auto-wah](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/Effects/autowah.cpp) | [Ben Sergentanis, from Paul Batchelor’s Soundpipe](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/Effects/autowah.h) | [MIT](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/LICENSE) for DaisySP and the Soundpipe port |
| [Tremolo](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/Effects/tremolo.cpp) | [Ben Sergentanis](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/Effects/tremolo.h) | [MIT](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/LICENSE) for DaisySP, its oscillator and DSP helpers |
| [Band isolate / reject](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/Filters/soap.cpp) | [Brian Tice, from Tom Erbe’s filter notes](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/Filters/soap.h) | [MIT](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/LICENSE) for DaisySP only |
| [Modal resonator](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/PhysicalModeling/resonator.cpp) | [Emilie Gillet, Plaits, ported by Ben Sergentanis](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/PhysicalModeling/resonator.h) | [MIT](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/LICENSE) for DaisySP, its DSP helpers and the Plaits port |
| [DC removal](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/Utility/dcblock.cpp) | [Electrosmith, Corp.](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/Utility/dcblock.h) | [MIT](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/LICENSE) for DaisySP only |

Tremolo includes the [oscillator](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/Synthesis/oscillator.cpp) and its
[header](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/Synthesis/oscillator.h). Tremolo and the resonator use
[DaisySP’s inline helpers](https://raw.githubusercontent.com/electro-smith/DaisySP/2c72eaf9eac5fc0dca1919d65d606da907832618/Source/Utility/dsp.h). Those files also carry the MIT terms above.
The Soundpipe and Plaits ports are present as source in DaisySP. There is no separately linked copy of either
library. The build excludes the LGPL submodule, standard libraries, compiler runtime and all vendor host code.
Only the scalar functions below come from the host.

## Exact files

Sizes are bytes. Each first line refers to the linked implementation file at the pinned revision.
Each second line refers to the complete worker payload, including the small wrapper.

| File | Bytes | SHA-256 |
|---|---:|---|
| `autowah.cpp` | 1,794 | `09deca407384cd15b186347c17accbb2f4adb5c98ef26c9e63a48d413c455060` |
| `autowah.wasm` | 958 | `cca7559dba35d2652180cbf308abb3cac700dc0dafb69b37d120a1f85e80121a` |
| `tremolo.cpp` | 597 | `b2c0952eeb549983bb38bfc050d0af6d9ce50917831d4059177797c1ccf697aa` |
| `tremolo.wasm` | 1,392 | `1d86e19556dffa3d18f96b35edc2338fed3b938eddcb667b0aa19660a2685632` |
| `soap.cpp` | 1,613 | `d5736bb8e5161c660a020f882ac450a4c3e3e74b17c440aa37454709666f1fdf` |
| `soap.wasm` | 560 | `4948b0638febe635823921097affa503a8b747be69038e03a80496616831046c` |
| `resonator.cpp` | 3,684 | `1822a5f67ce8ff10760fb537cf9f391ec2acbddf2917fde1f7ebf75699fb68d9` |
| `resonator.wasm` | 2,203 | `16e53f91fa6b183632f55b655e2881aa4cd18885dc15b0710b717ddf3e4212a6` |
| `dcblock.cpp` | 339 | `2fa1e5ce2d090e7791315ba27ac31069407fbf6ebcc065ebb38b42ee6fee24cb` |
| `dcblock.wasm` | 461 | `d600a64dff0aff0d2bfba699196263f53d938ad751cdbb4cb2dec3420755293e` |

## Worker contract and measurements

Create a fresh instance per channel. Call `init(rate, a, b, c, d)` once. Its result is a byte offset
into the module’s exported memory for 128 mono float samples. Write up to 128 frames, call `process(count)`
and read the same range. Supply only the exact functions listed under `env`. For example, map `fabsf`
to `Math.abs` and `powf` to `Math.pow`. Keep the wrapper’s input limits and the [worker checks](web-plugins.md)
in force. Validate the settings before calling the module.

| Module | Tested a, b, c, d | Scalar imports |
|---|---|---|
| `autowah.wasm` | 0.7, 100, 0.1, 0 | expf, fabs, fmaxf, fminf, powf, cosf |
| `tremolo.wasm` | 4, 0.6, 0, 0 | sinf, fabsf, floorf |
| `soap.wasm` | 900, 120, 0, 0 | cos, tan |
| `resonator.wasm` | 220, 0.4, 0.55, 0.3 | cos, powf |
| `dcblock.wasm` | 0, 0, 0, 0 | none |

All five have private memory fixed at two 64 KiB pages, no start section and no imports beyond the listed
math functions. I fed each a one-second, 48 kHz test signal with a 0.25 impulse at frame zero and a 0.01
offset over the first half. Every output was finite and nonzero somewhere. Two fresh renders using 17 and
128 frames per call gave identical samples, including the short last block.

**Listening** remains untested for every entry. These checks establish repeatability on one machine.
Before shipping, audition quiet and loud recordings, check the gain of the wah, measure the resonator’s
tail and test stereo pairs and other sample rates. Do not treat the proposed control ranges as validated limits.

## Rebuild outside the checkout

Use a clean clone of [DaisySP](https://github.com/electro-smith/DaisySP/tree/2c72eaf9eac5fc0dca1919d65d606da907832618) at the revision above, without submodules.
Run the following Bash commands at its root on Linux x86-64 with Debian Clang++ and wasm-ld 19.1.7
(package 19.1.7-3+b1) on PATH. The temporary headers supply declarations and constants for a freestanding
build. The small adapter exposes only the selected processor. The linker allows unresolved scalar math
names only. The output directory is the first line printed. Compare the sizes and digests against the table.

```bash
set -eu
test "$(git rev-parse HEAD)" = 2c72eaf9eac5fc0dca1919d65d606da907832618
git diff --quiet HEAD -- Source
out=$(mktemp -d)
echo "$out"
printf '#define assert(x) ((void)0)\n' > "$out/cassert"
printf '#define RAND_MAX 2147483647\n' > "$out/random"
printf '#include <stdint.h>\n' > "$out/cstdint"
cat > "$out/math.h" <<'MATH'
#pragma once
extern "C" {
float expf(float), powf(float,float), cosf(float), sinf(float);
float fminf(float,float), fmaxf(float,float), fabsf(float), floorf(float);
float log10f(float), frexpf(float,int*);
double fabs(double), cos(double), tan(double);
}
namespace std { using ::cos; using ::tan; bool isnormal(float); }
MATH
printf '#include "math.h"\n' > "$out/cmath"
printf "%s\n" expf fabs fmaxf fminf powf cosf cos tan sinf fabsf floorf > "$out/imports"
build() {
  src="Source/$1.cpp"
  name=${1##*/}
  wc -c "$src"
  sha256sum "$src"
  cat > "$out/unit.cpp" <<CPP
#include "$1.cpp"
$5
[[clang::no_destroy]] static daisysp::$2 fx;
static float samples[128];
extern "C" float *init(float rate,float a,float b,float c,float d) {
    $3
    return samples;
}
extern "C" void process(unsigned count) {
    for(unsigned i=0;i<count && i<128;++i) {
        float x=samples[i];
        $4
    }
}
CPP
  clang++ -fuse-ld="$(command -v wasm-ld)" --target=wasm32-unknown-unknown -std=c++17 -O2 -ffreestanding \
    -fno-exceptions -fno-rtti -fno-threadsafe-statics -nostdlib -nostdinc++ \
    -I"$out" -ISource -ISource/Utility "$out/unit.cpp" -o "$out/$name.wasm" \
    -Wl,--no-entry,--strip-all,--allow-undefined-file="$out/imports",--export=init,--export=process \
    -Wl,--initial-memory=131072,--max-memory=131072
  wc -c "$out/$name.wasm"
  sha256sum "$out/$name.wasm"
}
build Effects/autowah Autowah \
  'fx.Init(rate); fx.SetWah(a); fx.SetDryWet(b); fx.SetLevel(c);' \
  'samples[i]=fx.Process(x);' ''
build Effects/tremolo Tremolo \
  'fx.Init(rate); fx.SetFreq(a); fx.SetDepth(b); fx.SetWaveform(int(c));' \
  'samples[i]=fx.Process(x);' '#include "Synthesis/oscillator.cpp"'
build Filters/soap Soap \
  'fx.Init(rate); fx.SetCenterFreq(a); fx.SetFilterBandwidth(b); reject=c!=0;' \
  'fx.Process(x); samples[i]=reject?fx.Bandreject():fx.Bandpass();' 'static bool reject;'
build PhysicalModeling/resonator Resonator \
  'fx.Init(0.125f,24,rate); fx.SetFreq(a); fx.SetStructure(b); fx.SetBrightness(c); fx.SetDamping(d);' \
  'samples[i]=fx.Process(x);' ''
build Utility/dcblock DcBlock 'fx.Init(rate);' 'samples[i]=fx.Process(x);' ''
```

## Exclusions

- At the [WAM revision](https://github.com/webaudiomodules/wam-examples/tree/2179e50cf7bbc1f038a6e423651d9915505621f8/packages),
  [TS9](https://raw.githubusercontent.com/webaudiomodules/wam-examples/2179e50cf7bbc1f038a6e423651d9915505621f8/packages/TS9_OverdriveFaustGenerated/TS9_OverdriveFaustGenerated.dsp)
  has conflicting GPL and LGPL notices. BigMuff lacks clear effect-level terms and GuitarAmpSim60s lacks
  the original DSP source needed to trace the build. Stone Phaser declares CC0 but lacks a complete pinned
  library record and overlaps the existing phaser. The two delay payloads are identical and duplicate
  ping-pong delay. The flute is an instrument.
- The [Signalsmith Basics package](https://raw.githubusercontent.com/WebCLAP/examples/dfb8220af7ce45bb0ab46baf8a37235f946703b3/signalsmith-basics/README.md)
  includes an interesting frequency shifter. Its shared WebCLAP module imports shared memory and WASI,
  includes a start section and bundles other devices. Removing the web view would leave those requirements.
  The other WebCLAP examples at that revision either require unsupported host features or supply gain and
  instruments.
- The [EffeTune v2.3 build](https://raw.githubusercontent.com/Frieve-A/EffeTune/ffaa3666a39e43f18b4796a3ac799e5f228c10e4/scripts/build-dsp-wasm.mjs)
  offers extra effects, including headphone crossfeed. The combined module imports
  `emscripten_notify_memory_growth`, outside the worker’s scalar math list.
- I excluded the separate DaisySP-LGPL tree and effects that duplicate existing controls such as chorus,
  flanging and sample-rate reduction. The proposed collection needs no GPL or AGPL components.

**Approve a tremolo-only preview on a copy of the clip, with the other four held for listening tests?**
