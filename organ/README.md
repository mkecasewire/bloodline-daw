# Drawbar organ and electric piano

Use these instruments directly or through `synth.Instrument` with `catalog.ORGAN` (106) or
`catalog.PIANO` (107). Both use the same controls and presets from `catalog/keys.blood` and
`catalog/more_keys.blood`.
The table below gives the indices for direct use. A project stores only the controls for
its instrument. Organ indices 0–14 stay the same, with level at 15. Piano indices 15–19
become 0–4. The presets of each instrument are numbered from zero in the catalog.

## Playing

Choose `Kind.Organ` or `Kind.Piano`. `Instrument.new(kind, rate)` takes 8000–192000 Hz as
an `f32` and returns `.None` on an invalid rate. It allocates the sine table and 32 voice slots.
Sixteen notes can sound together, with another sixteen slots for notes fading out during steals.
When all slots are busy, an extra note can be dropped to avoid a discontinuity.

- Call `note_on(key, velocity)` with MIDI 0–127 and velocity 0–1. Zero means note off.
  Use `note_off(key)` or `release_all()` and keep rendering until `active()` is false.
  For a quick stop, `silence()` fades all notes within 3 ms.
- `render(mut left, mut right, [], [])` adds to equal-length stereo slices of at most 4096
  frames. The last two slices match the sampler interface and are unused. Bad dimensions
  return false without changing either channel. The output has no limiter.
- `preset_count()` and `preset(index)` give the menu entries, including kind and settings.
  `load_preset(index)` accepts only a matching instrument. The registrations and
  patches are original. `set(index, value)` rejects non-finite, invalid or unrelated values.
  Changes glide over 10 ms while sounding. Rotor speed has its own ramp.

| Index | Instrument | Setting | Range |
|---|---|---|---|
| 0–8 | Organ | Drawbars in order 16′, 5⅓′, 8′, 4′, 2⅔′, 2′, 1⅗′, 1⅓′, 1′ | 0–8 each |
| 9–12 | Organ | Percussion, key click, overdrive, rotating speaker depth | 0–1 each |
| 13 | Organ | Slow or fast | 0 or 1 |
| 14 | Organ | Full rotation speed change | 0.05–10 s |
| 15–17 | Piano | Hammer hardness, pickup colour, tremolo depth | 0–1 each |
| 18 | Piano | Tremolo rate | 0.1–12 Hz |
| 19 | Both | Output level | 0–1 |

## Models and sources

The implementation uses original equations and code informed by the following measurements
and physical models. Values below are design choices unless attributed to a paper.

- [Pekonen, Pihlajamäki and Välimäki, DAFx 2011](https://dafx.de/paper-archive/2011/Papers/49_e.pdf)
  describe additive tonewheel synthesis with a fast contact envelope and a short sixth-harmonic
  transient. Here one phase at half the key frequency gives nine sines by angle identities.
  A third-harmonic percussion strike decays with a 95 ms time constant. Contact click decays
  in 2 ms. The cubic overdrive of each wheel is expanded into its original and third harmonic
  so both can be band limited independently.
- [Smith, Serafin, Abel and Berners, DAFx 2002](https://dafx.de/paper-archive/2002/DAFX02_Smith_Serafin_Abel_Berners_doppler_leslie.pdf)
  model changing path length and measure horn directivity. This simpler far-field model moves
  the phase by the travel time across a 10.5 cm radius at 343 m/s. Opposite listening directions
  get opposite delay and gain modulation. Speed ramps between 0.8 and 6.4 rotations per second.
  This models one rotor with no cabinet reflections.
- [Pfeifle, DAFx 2017, figures 3–4 and sections 5.3–5.4](https://www.dafx.de/paper-archive/2017/papers/DAFx17_paper_79.pdf)
  compares a near-sinusoidal tine displacement with the richer measured pickup voltage.
  Here a damped fundamental and short second bending mode model the strike. The latter uses
  the [uniform cantilever approximation](https://eng.ox.ac.uk/media/9248/sim.pdf#page=45),
  with the squared ratio of the first two bending roots, about 6.267. For slowly varying
  displacement amplitude, differentiating the approximate flux
  `x + 0.38 g x² − 0.25 g² x³` gives the first three harmonics in `tine`.
  A harder strike increases both displacement and the relative bending transient.
  This approximation omits tuning spring mass and two-plane motion.

## Verification

Run `blood test organ/ --show-output` for the worst pitch and spectral errors. Pitch is
estimated from the change in phase of two windowed measurements with tremolo and rotor off.
Each test checks for a substantial fundamental as well. At low sample rates components above
46% of the rate are omitted, so some high keys can be silent. The full-keyboard tuning test
uses 44.1 and 48 kHz.

The spectral test measures the strongest unintended component against the strongest intended
one on a 16,384-frame Blackman–Harris spectrum. It exercises full drawbars and overdrive or
full hammer hardness and pickup colour at eleven keys per rate, after the attack. It excludes
six bins around each expected partial. It does not bound moving-speaker sidebands or attacks.
Tests also check each drawbar, percussion and click decay, the rotor acceleration time, pickup
response to velocity, tremolo sidebands, block independence, invalid input and 10,000 random
notes per instrument with no heap allocation.

Run `blood bench organ/` for native time per 128-frame stereo block with sixteen voices at
48 kHz, retriggered once a second. Divide by 16 for the average per voice including shared work.
