# Web effects

These five mono processors come from the MIT files in [DaisySP at 2c72eaf](https://github.com/electro-smith/DaisySP/tree/2c72eaf9eac5fc0dca1919d65d606da907832618).
The complete DaisySP, Soundpipe and Plaits notices and terms are in [DaisySP-LICENSE.txt](DaisySP-LICENSE.txt).
Bloodline's adapter sources are in [adapter/](adapter/) with [their MIT licence](adapter/LICENSE.txt).

| File under Source | Credit | Header notice |
|---|---|---|
| Effects/tremolo | Ben Sergentanis | Copyright (c) 2020 Electrosmith, Corp |
| Synthesis/oscillator | Included by tremolo | Copyright (c) 2020 Electrosmith, Corp |
| Effects/autowah | Ported from soundpipe by Ben Sergentanis, May 2020 | Copyright (c) 2020 Electrosmith, Corp, Paul Batchelor |
| Filters/soap | From Tom Erbe's synth notes. Ported by Brian Tice | Copyright (c) 2020 Electrosmith, Corp, Brian Tice, Tom Erbe |
| PhysicalModeling/resonator | Original code written by Emilie Gillet in 2016 for Plaits. Ported by Ben Sergentanis, January 2021 | Copyright (c) 2020 Electrosmith, Corp, Emilie Gillet |
| Utility/dcblock | Electrosmith, Corp. | Copyright (c) 2020 Electrosmith, Corp |
| Utility/dsp.h | Helpers included by tremolo and resonator | Copyright (c) 2020 Electrosmith, Corp, Emilie Gillet |

The build uses no submodules. See `docs/design/web-plugins-collection.md` in the Bloodline repository
for the compiler versions, freestanding headers and build commands. Each file in `adapter/` is the
generated unit.cpp for the corresponding module. The approved byte sizes, digests, imports and
controls are in `collection.js`.
