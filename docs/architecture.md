# Architecture

Two WebAssembly modules, both Blood, both with zero host imports. JavaScript is glue and holds no project state.

```
 main thread                                   audio thread
 ┌──────────────────────────────┐              ┌───────────────────────────┐
 │ app.wasm                     │   plan,      │ AudioWorkletProcessor     │
 │  session: tracks, clips, undo│   transport, │  engine.wasm              │
 │  app: ui.App over ui.web     │──samples────▶│   sample pool, mixer,     │
 │ web/*.js: canvas, files, IDB │◀─position,───│   transport, metronome    │
 └──────────────────────────────┘   meters     └───────────────────────────┘
```

| Folder | What | Owns |
|---|---|---|
| `session/` | pure Blood package, no UI or host access | the project: tracks, clips, tempo, loop, undo, JSON, and the plan sent to the engine |
| `engine/` | Blood package, builds `engine.wasm` | turning a plan plus samples into audio |
| `ableton/`, `reaper/`, `ardour/`, `lmms/` | pure Blood packages | reading an Ableton Live set, REAPER project, Ardour session or LMMS project into plain data |
| `stretch/` | Blood package, builds `stretch.wasm` | tempo and hits of a recording, time and pitch |
| `fx/`, `glitch/`, `dyneq/`, `amp/`, `multiband/`, `vocoder/` | pure Blood packages | effects, including beat-based processing, dynamic EQ, guitar and bass amps, multiband compression and a vocoder |
| `captures/` | pure Blood package | reads captures of amps (`.nam`) and runs the small neural networks in them; used by `app/` and `fx/` |
| `multisample/` | pure Blood package | reads SF2, SFZ, Decent Sampler and MPC instruments into zones, and says which zones a key plays |
| `synth/`, `organ/`, `strings/` | pure Blood packages | instruments, including drawbar organ, electric piano, plucked or struck strings, winds and brass, and a chip |
| `hydrogen/` | pure Blood package | reading a song or the `drumkit.xml` of a kit of Hydrogen into plain data, each combination of patterns once |
| `bloodsynth/` | pure Blood package | the 90 calculated instruments of [Bloodsynth](https://github.com/LordEmonad/bloodsynth), one file for each group; `built` says which are there, and the app offers only those. Its `LICENSE` is copied into the site |
| `drip/` | pure Blood package | the engine and the 377 sounds of [Drip Synth](https://github.com/jondot/dripsynth), named in `catalog/drip.blood`, and, in `classic.blood` and `six.blood`, the engine of Six operators; `NOTICE` has the credits. Its licences are copied into the site |
| `synthin/`, `synthkit/`, `junebug/`, `synth80/`, `juniper/`, `minnow/`, `sibyl/` | pure Blood packages | the synths of [Synthin](https://github.com/binpas/synthin): `synthkit/` has the parts they share, each synth has a package, and `synthin/` is what `synth` calls; see [Synthin](#synthin). Its `NOTICE` has the credit and the permission, and is copied into the site |
| `sysex/` | pure Blood package | reads the voices of six-operator keyboards from `.syx` files |
| `tracker/` | pure Blood package | reading MOD, S3M, XM and IT modules: plays them through once and gives notes, curves and samples |
| `vital/` | pure Blood package | reading sounds made for Vital: settings, connections, and the waves of their tables |
| `remix/` | pure Blood package | a new order for the slices of a loop |
| `midi/` | pure Blood package | reading and writing MIDI files |
| `guitarpro/` | pure Blood package | reading Guitar Pro files into the song of `midi/` |
| `sysex/` | pure Blood package | reading voices of the DX7 from System Exclusive files |
| `abc/` | pure Blood package | reading tunes in ABC notation into the song of `midi/`, with their chords and words |
| `catalog/` | pure Blood package | the kinds of devices with their settings, ranges and sample slots |
| `meter/` | pure Blood package | loudness, true peak, correlation and spectrum, in the engine |
| `flac/` | pure Blood package (`flac_stream`) | streaming FLAC encoding (used by `engine` for export) and decoding |
| `flac_blocks/` | pure Blood package (`flac`) | a copy of the `flac` that comes with Blood, with the steps changed that are slow in WebAssembly; used by `flac/` and `engine/` |
| `mp3/` | Blood package, builds `mp3.wasm` | writing MP3 files, for exports and albums |
| `convert/` | pure Blood package | sample rate conversion and dither (used by `engine` for 16-bit export dither) |
| `rates/` | pure Blood package | low passes that sound the same at 96,000 Hz as at 48,000 Hz (used by `fx`, `synth`, `amp` and `glitch`) |
| `notes/` | pure Blood package, not connected yet | note editing |
| `repair/` | Blood → `repair.wasm`, runs in a worker | "Clean up…" of a clip: noise, hum, clicks, pauses |
| `phrases/` | pure Blood package, used by the app | chords, bass lines, arpeggios, melodies and drums as steps of a scale |
| `sounds/` | pure Blood package | built-in drum sounds and loops: the list in the app, the audio in the engine |
| `alike/` | Blood package, builds `alike.wasm` | what a sound is like in 23 numbers, and which others are nearest |
| `loops/` | Blood package, used by `listen/` | parts of a recording that can repeat unheard, where its sound begins and its pitch |
| `resynth/` | Blood package, used by `listen/` and `app/` | one note taken apart into its multiples over time, and the settings with which the Wavetable and Harmonics play them |
| `wave/`, `harmony/`, `transcribe/`, `separate/`, `patterns/` | pure Blood packages, not connected yet | sample files, key and chords, audio to notes, splitting recordings, pattern ideas |
| `unmix/` | Blood package, builds `unmix.wasm` | the sound around the trained model that splits songs, for `web/unmix.js`; see [the design](design/ai-stems.md) |
| `beatbox/` | Blood package, used by `listen/` | the hits of beatboxing or taps, sorted into sounds, and their tempo |
| `convolve/` | pure Blood package, used by `fx/` | preparation and playback of impulse responses |
| `spectro/` | Blood package, builds `spectro.wasm` | frequency analysis for the clip detail |
| `score/` | pure Blood package | turning notes into sheet music and writing MusicXML |
| `engrave/` | pure Blood package | placing written pitches on staves for the screen and print viewer |
| `scoreread/` | pure Blood package | reading MusicXML and scores of MuseScore into notes as they are played; `web/score.js` unpacks `.mxl` and `.mscz` first |
| `ornaments/` | pure Blood package, used by `scoreread/` and `abc/` | the notes that grace notes, trills, rolls and other ornaments are played as |
| `master/` | Blood package, builds `master.wasm` | tone, width and loudness of a finished mix |
| `edits/` | Blood package, builds `edits.wasm` | edits that make a new recording: reverse, normalise, mono, silence at the ends, loops, covered words |
| `beats/` | Blood package, builds `beats.wasm` | beats and bars of live playing, and the map that makes them even |
| `sections/` | Blood package, builds `sections.wasm`, with `beats/` and `harmony/` | where the parts of a finished recording begin, and which sound alike |
| `tune/` | Blood package, builds `tune.wasm` | correcting the pitch of one voice, with `stretch/` |
| `listen/` | Blood package for clip analysis in a worker | key, chords, notes, loops and separated parts |
| `lab/` | Blood package, builds `lab.wasm` | notes and step grids turned into audio for Ideas and Drum steps |
| `families/` | Blood package, builds `families.wasm` | the instruments of blood-sound, for songs that use them |
| `granular/` | pure Blood package | granular cloud instrument |
| `notefx/` | Blood package, used by the note editor and in front of instruments | arpeggios, chords, echoes and other effects on notes |
| `ride/` | Blood package, builds `ride.wasm`, also used by the app | the loudness of a voice over time, its phrases, and the level lines that even them out |
| `align/` | Blood package, builds `align.wasm` | fitting recordings together in a worker |
| `voice/` | Blood package, builds `voice.wasm` | finding pops, breaths and mouth clicks in a voice and turning them down |
| `reference/` | Blood package, builds `reference.wasm` | comparing a mix with a goal or another song |
| `advice/` | Blood package, builds `advice.wasm` | offline checks of individual tracks and the mix |
| `play/` | Blood package, builds `play.wasm`, not connected yet | playing an instrument live from keys |
| `process/` | Blood package, builds `process.wasm` | one effect on a whole recording, piece by piece |
| `tuning/` | Blood package, used by the app | Scala files and built-in tunings, as the pitch of every key |
| `launch/` | pure Blood package, in the engine | when the clips of the launcher start and end |
| `app/` | Blood package, builds `app.wasm` | everything on screen, input, waveform peaks |
| `web/` | JavaScript | page, worklet, file decoding, storage |
| `tools/` | Node scripts | build and dev server |
| `companion/` | C++, a separate program | running VST3 and CLAP plugins for the page, see [the design](design/companion.md) |

## Rules

- **`session` is the only source of truth.** Every change to tracks or clips goes through it. When its revision changes,
  the host sends the engine a plan. The mixer settings are always complete. Unchanged material can be omitted.
- **Time:** clip and loop positions are **beats** (`f64`). A clip's offset, duration and fades count in its source:
  **seconds** for audio and **beats** for notes. A clip whose `tempo` is not 0 keeps its length in beats, others in seconds. `Clip.beat_at` and
  `Clip.inside` convert between the two; use them for anything inside a clip. The plan is all seconds, so the engine
  never converts beats, except for the metronome and effects that keep to the beat.
- **Tempo:** `Project.bpm` is a `Tempo`, and `session/tempo.blood` is the one place that converts between beats of the song and
  seconds. `beats_to_seconds` and `seconds_to_beats` take *places* in the song. For a *length*, say where it begins:
  `Tempo.between` and `Tempo.after`. A point of the tempo holds until the next one. One with `ramp` is reached in a straight
  line over the beats since the one before. The first point is on beat 0 and cannot be deleted.
- **Time signatures:** `Project.beats_per_bar` is a `Meter`. Changes are stored by bar, so they stay on bar lines. Bars, their
  numbers and the lines of a grid come from it: `bars`, `beat_of`, `lines` and `Lines`. A `Signature` counts 1 to 16 notes of a
  half, a quarter, an eighth or a sixteenth, and says which are accented (`strong`). A **beat stays a quarter note everywhere**, so
  a bar can last 3.5 beats: never take whole beats in a bar for granted, and never count bars from the start of the song by dividing.
  In a file, `value` and `accents` stand only where they are not usual (version 60). The first can have `one`, the bar that is called bar 1
  (version 142): only `position_text`, `parse_position`, `number` and `numbered` go by it. For places outside the song, use `from_start`.
- **The audio thread does not allocate while rendering.** `bl_render` allocates nothing. `bl_plan` and
  `bl_sample_begin` may.
- **Every export checks its input.** Bad handles, lengths, NaN and out-of-range indices return a failure value. They never
  trap: a trap in the worklet stops the sound, and the next play or click starts a new engine.

## Output through a driver

By default the browser runs the engine. For a [driver](design/sound-driver.md), `audio.useDriver(settings)` opens
`web/driver-output.js` and restarts the engine with its previous samples and position, stopped. `audio.driver()` gives
the open output or null. `audio.clock()` is the clock to ask about the song. The separate `audio.context()` still
decodes sound and plays previews. Passing null, losing the worker or losing its connection returns to browser sound.

`web/driver-worker.js` opens its own companion connection, with the page's pairing key. The companion sends the
inputs even when the transport is stopped. Each set of 128 frames goes through the existing engine worklet and
then the recorder worklet with the same frame number, the dry inputs and the engine's recording outlets. Only
after that can the preview bridge mix in the sounds of the page. A packet ending partway through a block waits
for the rest of the inputs. The worker keeps the channel buffers and reply packet and reads each incoming
WebSocket buffer in place. The page gets the next frame and its time about 30 times a second and follows that
clock between reports. Two late answers in ten seconds raise the margin by one buffer, up to 40 ms.

## Plan format, versions 2 and 3

A flat `f64` array. Every integer is an exact `f64` and flags are 0 or 1.
The current subset of [the design](design/devices-and-notes.md#2-plan-version-2) supports audio clips, groups,
returns, sends, devices, notes, automation and launcher cells.

```
header (20)  version=2, bpm, signature, metronome, loop_on, loop_start_s, loop_end_s, main_gain,
             track_count, device_count, param_count, device_sample_count, send_count,
             material, whole, clip_count, note_count, lane_count, point_count, cell_count
track  (6)   id, gain, pan (-1..1), audible, kind, out                      × track_count
device (6)   id, owner, role, kind, param_count, sample_count              × device_count
param  (1)   value                                                         × param_count
device sample (1)  sample_id, 0 for an empty slot                          × device_sample_count
send   (4)   id, from, to (+ track_count: before the fader), gain           × send_count
------------ only when whole > 0 ------------
clip   (9)   track_index, sample_id, start_s, offset_s, dur_s, gain, fade_in_s, fade_out_s, speed   × clip_count
note count (1)  notes of each track, in track order                        × track_count
note   (4)   start_s, end_s, pitch*, velocity                              × note_count
lane   (4)   what, index, param, point_count                               × lane_count
point  (2)   at_s, value                                                   × point_count
motion (8+n) what, index, param, shape, beats, depth, seed, n, n values     until the notes of cells
cell note (4)  start_beat, end_beat, pitch*, velocity                      × notes of all cells
cell   (13)  track_index, row_id, id, sample_id, offset_s, dur, gain, fade_in_s, fade_out_s, once, speed, in_beats, from   × cell_count
------------ whole - 1 words: with cells what the launcher does by itself, if it does anything or there are changes ------------
counts (3)   row_count, then_count, variant_count
row    (7)   id, bpm or 0, after or 0, rounds, first, second, chance       × row_count, all rows from top to bottom
then   (6)   index of the cell, after, rounds, first, second, chance       × then_count
variant (6)  index of the cell, bpm, sample_id, offset_s, speed, once 2    × variant_count, by cell
------------ behind that, the changes of tempo and signature, if there are any ------------
counts (2)   tempo_count, signature_count
tempo  (3)   beat, bpm, ramp (0 or 1)                                      × tempo_count
signature (2)  first beat, signature                                       × signature_count
------------ only in version 3, which is always whole ------------
tuning (128) where each key sounds, in semitones with 440 Hz at 69, or -1 for a silent key
```

A `signature` is one number. A bar of quarter notes with every beat accented is their count. Any other is the count, plus 256 times the
note value (2, 4, 8 or 16), plus 8192 times the accents, a bit for each note from the first on (`Signature.word`, `read_bars` in
`engine/tempo.blood`, `signatureOf` in `web/plugin-clock.js`). Signatures begin on whole sixteenths.

`whole` counts both of these parts. The header holds the first tempo and signature, and the last tables those after them.
`engine/tempo.blood` has a small copy of the conversion for the metronome and the effects; its tests use the same table of times as those of `session/tempo.blood`.

A song in equal temperament has a plan of version 2, one in another tuning version 3. The table ends the plan, after the cells
or the changes; `web/wasm.js` leaves it out where it counts from the end. `synth.Instrument.tune_keys` takes it, and each note
looks up its place when it starts, so a held note keeps its pitch. Places go from 0 to 128. Drums do not use it, and zones,
key ranges and velocity still go by the key.

`gain` is linear. `audible` combines mute and solo, also through groups. Since version 147, a track with `solo_safe` stays open alongside a solo, unless muted. Missing means false. The length must match the counts exactly.
`material` is a positive integer local to a session. The session compares tempo, clips, cells, automation, and the ids, order, kinds and
routes of tracks and sends, and the devices in use across edits, undo, redo, gesture restarts, resets and loads. A difference advances the
number, and so do the beginning and end of a take.
It is never saved. With `whole = 0`, the clip, note, lane, point and cell counts are zero, and none of the tables after the sends follow.
Such a plan can reuse the newest accepted material, including material waiting for the current crossfade to end,
only when its number, tempo, ordered track ids, kinds and outputs, ordered device ids, kinds and owners, and ordered send ids and endpoints match. Send gains, device settings and device
samples may differ, except a setting that decides how late a device is (`catalog.sets_delay`): the device is then made anew, which needs
the whole plan. Nothing moves such a setting, so it has no control range.

`speed` is how many seconds of the named sample one second of the song plays. `offset_s` counts in that sample; `dur_s` and
the fades count in the song. A fade below 0 has the length of its absolute value and
follows a sine instead of a straight line, for crossfades. One that is 2,000,000 seconds longer than it is follows a square. Clips of one track may overlap; both sound. Where a faster tempo
makes clips overlap in the project, `session` ends the earlier one in the plan (`heard_ends`) and leaves its stored length.
A speed from 1/16 to 16 is accepted.
Other speeds than 1 read between the frames of the sample, so the sound is higher or lower but in time.

Up to 252,224 lanes share 400,000 points in lane order: 2,048 and 100,000 of automation, 200,000 of each for single notes, the rest for wheels.
Each targets a different parameter.
For `what = 0`, `index` names a track (`param` 0 volume or 1 pan) or the main track at `track_count` (volume only).
`param` 2 is no automation but the delay of a track: one point at 0 with how many seconds later than the others it is heard,
or earlier below 0, up to 1 either way. The header's count of lanes has them too, up to one for each track more.
`param` 5 is none either: one point at 0 with how many semitones the pitch wheel bends the instrument of the track, 1 to 24, live and written
notes alike. It is there only if that is not 2, once at most for each track, and the header counts it too.
`param` 3 of a track, from 0 to 100, multiplies its volume, whatever lane or motion that has. The header counts these too, one at most for each track.
`param` 4 of the main track has the chords of the song, for effects of role 3 below, and is there only if one has it. From each
point on holds a whole number: a bit for each pitch class, C = 1, plus 4096 times the bass plus 65536 plus 131072 times the root, or 0 for no chord.
For `what = 1`, `index` names a device row and `param` its catalog parameter. For `what = 2`, `index` names a send
row in the original send order and `param` is 0 for level.
For `what = 5`, `index` names a clip row and `param` is 0: a line that is multiplied with the clip, frame by frame, with
values from 0 to 2 in the session's plans. These lines count apart from the 2,048 lanes. Songs without them have the plan they
always had. `what = 8` is the same line over a cell: `index` is its place among the cells, with at most 128 points, and times count
from its beginning in every round, in beats if the cell's length is in beats and otherwise in seconds. For `what = 3`, `index` names an ordinary track and `param` is 0
for the bend of its written notes, −1 to 1 of the range of the track, 1 for their modulation, 0 to 1, or 2 for the pressure of the keyboard, 0 to 1.
`what = 4` is the same for the notes of a cell: `index` is its place among the cells, and times count from its beginning, again in every cycle.
`what = 6` is one note on its own: `index` is its place in the table of notes, and `param` is 0 for its pitch, −48 to 48 semitones, 1 for its
brightness, −1 to 1, or 2 for its pressure, 0 to 1. Times are seconds from the start of the note. `what = 7` is the same for the notes
of cells, by their place among those and in beats. An export leaves 4, 7 and all from 8 on out.
`what = 9 + 3 * cell + k` is the automation of the cell at place `cell`, for a track (`k` 0), device (1) or send (2), in beats. Its first pair holds
its own length or 0, and the row of its track.
With 2^32 added to `param`, a lane with `what` 0 to 2 repeats: its first pair is no point, but the second from which on it goes round and
the seconds of one round, at least 0.001. With n times 2^32, n - 1 parts before that repeat too, in order: two pairs for each follow the first
one, with the second it begins, the seconds of a round, the second it ends and 0. Of each part the points are only those of its first
round. Macros that move by themselves make such lanes, so the launcher can play them without an end.
Lane edits require a whole plan with a new material number.
A device that is switched off has no lanes. Every lane has at least one point. Times increase, with two equal times allowed for a jump. The first value
ends the incoming line and the second applies from that time on. Outside the points the endpoint values hold.

The engine reads lanes at the end of each timeline step of up to 64 frames, or at the playhead while stopped.
It ramps stereo gains and sends to the new values over the step. Devices smooth their own changes, with
whole settings rounded after interpolation. A lane overrides the stored control until a whole plan removes it.

A note of velocity 2 is a key switch of a playing style, for a plugin or a synth outside; the engine lets it be silent.
The clip table holds audio clips only. Notes are sent placed, cut at the end of their clip and without muted ones, sorted
by start within a track. A muted clip or cell (`mute`, since version 134) of audio has gain 0, and one of notes sends neither notes nor
wheels. Linked copies share it, as they share the gain.

Cells are those of the clip launcher, on ordinary tracks, at most one for each row and track. An id of 0 is a Stop, whose
other values are 0, with `speed` 1. Track, row and cell ids share one id space. A window lasts at least 20 ms and a sixteenth of a beat.
`dur` is in beats if `in_beats` is 1, for notes and for audio that follows the tempo, and otherwise in seconds. `speed` is that of
a clip. `once` is 0 to repeat, 1 to end, and 2 to repeat a sample that was made to go on from its end to its beginning, which
then gets no fades at its cuts. `from` says where the window begins in the recording or the notes as they are stored. It only
serves to tell a new window from the same one in another sample. A recording that a tool made from the window, equally long,
keeps the `from` of the old one, wherever it begins itself (`Sample.stands`, neither saved nor undone).
A cell with an id and `sample_id` 0 holds notes: `offset_s` is their number, `dur` its length in beats, `gain` 1 and both
fades 0. Its notes stand in the table before the cells, in the order of the cells, cut to the window and without muted ones,
sorted by start. `note_count` leaves them out, but they count towards the most notes that a plan holds.
An export leaves the cells, their notes and their rules out (`mixPlan`).

After `after` beats, or rounds of the cell if `rounds` is 1, comes `first`, or `second` with `chance` from 0 to 1: 0 play on,
1 stop, 2 next, 3 previous, 4 first, 5 last, 6 any other. A cell's block is the cells above and below it on the track without
a gap or Stop, a row's the rows without an empty one. A variant is the audio of a cell that follows the tempo, stretched for
the tempo of its row or for the one that plays; `Session.set_pace` asks for the latter. The
three tempos of the song that hold longest, besides the first, have audio of their own too. Until it is there, or at any other
tempo, the nearest plays at another speed.

Kinds are 0 track, 1 group and 2 return. `out` is the index of an earlier group, or `track_count` for the main track.
A return goes there too, or into an earlier group. Only ordinary tracks have clips of the song. A clip on a group, a return or the
main track (`track_index` = `track_count`) stands in for all that reaches it, before its devices; that is how sounds of
plugins get there. While any cell plays, they give way to the live mix. For that, the devices whose place the clip takes are in
the plan too, and a plugin among them has the kind 1000 without settings: sound leaves the engine there and comes back, see
[Plugins while something plays live](#plugins-while-something-plays-live). Up to 1,024 sends connect tracks,
groups or returns to returns, one per pair. One before the fader is taken after the effects, and only a mute closes it. Send ids are positive and unique across tracks and sends.

A motion moves one control along its slider by `depth` times its shape, around the stored value or that of the control's lane,
in every step that reads lanes. `what`, `index` and `param` are those of a lane, and no two rows move one control. `values` are
the steps of shape 5, attack and release in seconds of shape 7, and pairs of place and value for the points of shape 8. Shape 7
follows the sound of a track, before its fader: `seed` is twice its row, and one more to take it after its effects. `what` 3 is
a setting of an instrument, as 1, whose rounds start with each note. Shapes 9 to 15
go with what is played on the instrument of the control's own track, from there or from the wheels and notes of the song: wheel,
pressure, pedal, pitch wheel, and the strength, key or a random value of the last note, or of each with `what` 3. The motions have no count in the header: they fill the space between the points and the notes of cells. Their
place in a round is that of the song, and in a stopped song it runs on from the playhead. A level or pan turns a jump into a
slope over the 10 ms before it. The formulas are in `catalog/motion.blood`, for the app too. A plan without material may have
other motions than the one before. [The design](design/modulators.md) has the reasons.

A device is an effect (`role` 0) or an instrument (1). An effect that follows the sound of track row `k` has role `2 + 2k`
to take it before the effects of that track and `3 + 2k` after them. Only kinds with `catalog.takes_key` may.
Kinds with `catalog.takes_notes` get notes instead: with role `2 + 2k` those of track row `k`, with role 3 the chords of the song. 1024 more says that the last notes go on
until others come; otherwise the effect does what its settings say while no note is held. One in branch `b`
of a Split has `65536 b` added to its role, with `b` from 1 to 4. The whole number below 0 says that no one may hear track `k`
itself, as in an export without tracks marked **Listen first**: **Listen to sidechain** then does nothing. Devices in a branch stand directly behind their Split (kind 55), branch by
branch, and can be neither a Split nor an instrument. `owner` is a track index, or `track_count` for the main track.
Devices are sorted by owner, the instrument first, then in chain order; one that is switched off is left out. Settings
and sample ids follow in device order. Their number and ranges come from `catalog/`. Up to 512 devices, 16 effects in a
chain, and one instrument on an ordinary track. In a whole plan the settings of an SF2 or SFZ instrument (110) are followed
by rows of 38 numbers, and it has as many samples as it needs. Device ids are unique across tracks, sends and devices.
Groups, sends and keys together may not go round in a circle (code 8).

The rows of an SF2 or SFZ instrument: a zone begins with the number of its recording. A row that begins with -1 adds up to
18 settings to the zone before it, each as an id and a value: LFOs, the pitch envelope, playing styles, controllers. A row
that begins with -2 belongs to the instrument: its first playing style, a slider or a style with the name as character codes, or a
quarter of a curve for controllers, 32 of its 128 points.
Rows that a zone does not need are left out, so an instrument from before version 48 has only zones and sounds as it did.
`multisample/more.blood` writes and reads them. In front of the rows, the settings from 4 on are the playing style and 32 sliders.
Songs from before have 4 settings, or 13 with eight sliders; the count is what the length leaves over 38, and loading fills them up to 37.

## Groups, returns, sends and takes in `session`

- Groups and returns are tracks. A group stands above its members in the list and may be in another group. Moving,
  copying or deleting it includes its members; `ungroup` keeps them. `set_track_group` alone changes who is in a group.
- A project holds up to 1,024 sends, one from a track, group or return to each return. `Send.before` takes one before the fader.
  `can_send` says whether one would go round in a circle through sends, groups and keys; such an edit or file is refused.
  `Track.delay` is in seconds, up to 0.2 either way. Deleting a return removes its sends.
- `begin_takes(audio, keys, beat, others)` checks all armed tracks before starting a take. `keys` is the first instrument
  track or 0, and `others` lists the remaining instrument tracks. `end_takes` gets
  a sample for each audio track, in the same order, and places everything as one undo step. In between, `session` refuses
  undo, redo, tempo and loop changes, loading, replacing the project and deleting those tracks. The plan then leaves out
  the clips of those tracks. A take of notes alone keeps the loop. `rescue_takes` puts samples on a new track each, or none.
- A take that goes round the loop starts at its beginning, and each round is a take. All of them are in one sample or list
  of notes, `Takes.pass` apart, so `choose_take` only moves the clip's `offset`; after a split each part chooses for itself.
  A trimmed edge stops where one of the takes would leave the source. Joining needs the same take on both sides, and
  other audio in the clip ends its takes.
- `Clip.colour` and `CellClip.colour` are `.None` for clips that look like their track, and then not in the file, because a song
  can hold thousands. `set_clip_colour` sets it for clips and cells alike. Whatever draws a clip uses `c.colour ?? t.colour`.
- Clips with the same `boxed` number are taken as one (`session/boxes.blood`). Each keeps the number and name. Whatever copies clips
  calls `own_boxes`, so that copies get a box of their own. In the app, `with_twins` adds the clips of a closed box to a selection.
- Clips and cells with the same `link` share their contents (`session/linked.blood`). An edit changes one clip as ever; `finish`
  compares the song with the one before and gives the other copies the same source, gain, level line, pitch and tempo. Code that
  copies a clip sets `link: .None`; `use_recordings` frees several chosen clips from copies that were not chosen; only pieces of a split clip keep it, except one that goes on with a held note. An edit that moves the window of a clip together with
  its notes must do so for all copies, as `make_room` does. A file whose links are wrong opens with independent clips.
- `session/takes.blood` builds one take from several. Pieces belong together if they touch and have the same takes, so
  nothing more is saved. `play_take(track, take, from, to)` cuts, joins equal neighbours and sets crossfades of `TAKE_FADE_S`;
  `move_seam` lets one piece grow over the next ones; `choose_take` never joins, so that one can go through the takes of a
  piece. `keep_takes` makes ordinary clips of the pieces. `hear_take` changes the plan only, for listening.
- `session/steps.blood` names undo steps by comparing the song before and after, so no edit has to say what it is and nothing is
  kept for it. Names are made when shown: `next_step` for one, `steps` for all. A new field of the project falls under a general
  name such as "Change the song" until a line is added there. `go_to_step(done)` goes over many steps as one change.
- `session/kept_steps.blood` writes the newest steps as JSON and reads them again: at most 50 and 5 MB, the nearest first, undo and redo in
  turns. It has the types of the history down to `ProjectDelta`, the lists of notes and long settings that only they need, and the version of
  saved songs, which must fit exactly. `load_steps` takes them only right after `load`. It takes each step on a copy of the song, asks of
  the result what `load` asks of a file, and ends the list before the first step that fails or needs audio that is gone.
  Settings that wait behind devices are in no saved song, so they are not in the steps either.
  `made` beside the steps names the recordings that the app made itself (`note_made`), so that a riser whose sketch was undone stays out of the list of audio.
  In `ProjectDelta` and `TrackPatch`, a field that can be nothing is a `FieldPatch`: an `Option` in an `Option` would not come back.
- A new field on `Project` or `Track` needs a line in `ProjectDelta` or `TrackPatch`, or undo silently leaves it as is. The tests do not
  compile until `session/every_field_tests.blood` has it too, which takes each field by itself through a kept step. A new
  sound-affecting field on `Clip` or `CellClip` needs a line in `same_clip_sound` or `same_cell_sound`, or the engine does not hear the change.
- `app/take_lanes.blood` draws a lane for each take between a track's clips and its automation lanes. Which tracks show them
  is in `Model.takes_open`. Listening ends with playback and before anything that uses the whole mix; see `check_takes`.
- `session/take_marks.blood` keeps marks, names and the order of takes in `Project.take_books`, one for each recording or list of notes, not for each clip.
  Marks count in the source, so splitting and moving need nothing. `finish` carries a book on when an edit makes a new list of notes; a file has only
  the books in use. Lanes are places in `shown_takes`: `play_take` and `hear_take` count lanes, `choose_take` counts takes.
- `Takes.first` says where the first round begins, and is missing in songs from before version 83. `Clip.only` is the part of its recording that a
  clip can show after `keep_takes`; kept notes get a list of their own instead.
- Deleting takes: `take_cut` says which parts of the recording stay, `web/takes-worker.js` writes them one after the other through the clip tools, and
  `drop_takes` moves the clips there. The old recording stays while the history uses it. On tracks edited together `takes_together` names a clip of
  each recording. The worker makes one after the other, and `drop_takes_together` moves all clips after the last, as one undo step.
- Saved files have version 150, and versions 1 to 149 still open. The number must rise with every new stored field, because
  unknown fields are skipped without an error. A file may have 112 MiB, and an import whose waveform would not fit is refused.
- Since version 131 a sample may have `covers`: the recording it was made from, where it begins in that one, and the places that are covered; see
  `session/covers.blood`. They belong to the audio, so undo leaves them alone and brings back the recording that has none. An original stays while a
  recording that was made from it is used. Tracks that are sent as a file leave originals and places out, so that nobody gets what was covered.
  If another clip on them plays the original, it does go along, and the page says so. The covered recording holds only the part that the clip showed.
  Since version 141 `covers` may have `takes`, those of the clip in the original: they wait there, `uncover` brings them back, and the file keeps
  their names and marks.
- Version 50 has more settings for Synth, FM and Wavetable, at the end and at rest. `fill_instrument` adds them to older songs and saved sounds.
- Since version 83 a cell can have `launch` settings for mode, timing and legato. Follow action 8 plays again and 9 through 72 jump to rows 1 through 64.
- Since version 74 a sample may have `beats`: the parts of the recording whose beats a person corrected, each with its first and last second,
  the usual beats in a bar, and for each beat its second and what is known of it; see `BeatPart`. They belong to the audio, so undo leaves them alone.
- Since version 67 a list of notes may have `curves`: for each note that bends on its own its place, how many points its pitch, brightness and
  pressure have, and then the points as beat and value. `session/note_curves.blood` keeps them in a table of the session, where they never change; `notes.Note.curve` is a
  number there, so whatever copies a note takes them along. The numbers belong to one session: notes for another go through `own_curves`.
- Since version 83 a point of a level line may have a `bend`, and a list of notes `bows`: for each line of its wheels that bends the
  number of the curve, the place of the point where the line begins, and the bend.
- Since version 101 a Wavetable has two `samples`, the own table of oscillator A and that of B, 0 for none; the table setting 20 plays it. A table is
  a mono recording of 1 to 256 waves of 2,048 frames whose rate is `catalog.OWN_TABLE_RATE`, 65,535. The rate is only a mark: `needsConversion` and
  `resampleChannels` leave such a recording as it is. `synth.cut_table` makes one, `app/own_table.blood` is the panel, and `Engine.room_step` prepares it for
  playing, one wave with each call: ten copies of each wave with fewer and fewer overtones, of which a note takes the richest that fits.
- Version 82 has more tables for Wavetable, from 21 on; 20 stays the person's own. A macro keeps shares of a slider, so those of older
  songs, those of kept mixes too, are fitted to the longer list. A motion or a connection of a table never leaves its part of the list (`Param.split`).
- Since version 35 `Project.tuning` holds the name, the root and the 128 places of the plan, not the Scala text. `set_tuning` is
  one undo step and checks the table. A song without it is saved as before.
- `Project.imports` (since version 136) has a list for each import, with its name, its day and at most 65,536 bytes of text. Each
  sentence has the ids of the tracks it names; `app/imported.blood` shows them. An import that makes a new song starts the lists
  anew; one into the open song adds its list to its own undo step (`add_import`). From version 56 to 135 there was one list, `imported`, beside
  the project, which `load` moves. `lost` has the recordings of an Ableton import that were not there: the silent sample in
  their place, and what `ableton.File` and `ableton.Source` say. `fill_lost` puts found ones in, also for pads and samplers.
- `Session` keeps the plain-text song `notepad` (up to 16,384 bytes) outside `Project` so text undo and song undo stay separate.

## Effects and instruments in `session`

- A track, group, return and the main track (track 0 in calls) each have a chain of `effects`. Only an ordinary track has
  an `instrument`. A new device has the default settings of `catalog/`, and `set_device_param` keeps them in range.
- `split_drums(track, only, names)` gives the pads of a drum machine or drum synth tracks of their own, as one undo step. The track keeps its id and
  becomes a group with its effects, mixer and automation, so what listens to it still does. The kit's notes, cells and automation go to
  the new tracks. Pads of one choke group stay together, and pads that nothing plays are named in the answer.
- `session/pads.blood` has `copy_pad`, `swap_pads`, `clear_pad` and `rename_pad`, one undo step each. The first three take the settings,
  recordings, name, automation and motions of a pad along; a swap also takes what macros move. `Device.pad_names` (since version 93)
  has sixteen names, empty for a pad that is called after its sound, or none at all.
- `Device.pad_borders` says at which strengths the eight layers of each pad play: none, or 128 numbers. Since version 143 the level in dB,
  pan and tuning of each layer can follow, 384 numbers that add to the settings of the pad. The plan sends them as they are, after the
  settings of the device. `catalog.valid_pad_borders` checks both, and `set_pad_borders`, `set_wide_blend` and `set_layer_mixes` change them.
- `add_effect`, `copy_effect`, `reorder_effect`, `set_instrument`, `remove_device` and `set_device_on` are one undo step each.
- `copy_effects`, `copy_instrument` and `copy_sound` (all devices of a track) take devices out of a song with their lanes, motions and
  the macros that move them. `paste_effects` and `move_effects` place all or none; `paste_sound` first takes away what is there. A
  macro goes to a free place of the track, and without one it stays behind (`Placed.left_out`).
- Copies outlive their song. `for_other_song` has them forget the ids of its tracks, and `with_recordings` gives them the ids of the
  same recordings in another one. `web/copied.js` remembers where the audio is when a song is left, and reads it only when
  something is pasted: effect `175` with -1 asks for it, and `app_copied_place` pastes.
  In another chain they get new ids, because the sound made for a plugin belongs to its id. One that would hear itself lets go of
  the track it follows; `Placed.cut_off` counts them.
- `switch_settings` swaps the settings of a device with those that wait in `Project.others` (A and B). That is no undo step: the
  steps with the same settings switch along. `others` is part of undo, but `encoded` leaves it out of files and `load` ignores it.
  A knob drag is one between `begin` and `commit`. Copying a device or its track gives the copies new ids.
- A sample in a slot of a device cannot be dropped while the project or its undo history uses it.
- One unknown or damaged device refuses the whole file, so that nothing is lost by saving it again.

- `set_device_key` lets a compressor, the bus compressor, a vocoder, Make room, Steady level, Phase fit or a plugin that is an effect (since version 52) follow another track (`Device.key`), before or after the effects there. An edit that
  would send sound round in a circle through groups, sends and keys is refused, and so is such a file. `key_choices` lists
  the tracks that fit. An effect whose key track is deleted follows its own sound again; a vocoder or Make room then lets the sound through.

- A macro is one knob of a track (`Track.macros`, `Project.main_macros`; up to 8, each moving up to 16 controls of that track).
  It is a `Control` with target 0 and param `MACRO + slot`, from 0 to 1, so lanes, writing and undo treat it like a volume.
  `Moved.low` and `high` are places on the slider of what it moves, and may be the wrong way round. `finish` puts every
  moved control where its macro has it, and drops macros that move nothing any more. The engine knows no macros:
  `heard_lanes` turns the lane of a macro into lanes of what it moves, except where that has a lane of its own.
  A macro can have a motion. It is worked into the same lanes: 32 pieces a round, and two points where it jumps. In a plan the lanes
  repeat (`macro_cycles`) from the first round behind the macro's own points and the last change of the tempo; random values do so
  after 256 rounds or 4,096 beats, whichever is less. If `MACRO_POINTS` leave no room for
  all before that, they repeat there too, from each change to the next (`macro_cycles`).
  Plugins and hardware synths repeat in the same way (`round_lanes`); a freeze, and what a lane does to notes and layers, gets lanes
  with an end (`macro_end`, `live_end`).
- Positions of macros (`session/positions.blood`, `Track.positions`, `Project.main_positions`, since version 149) are up to 16 named lists
  of values, each by the place of its macro. Their numbers are 1 to 16, and pads and keys go by them. `turn_macros` turns the macros that
  have no lane; `lay_macros` writes the same into their lanes as ordinary points, and there is no other kind of automation. The values of
  a deleted macro wait until a new macro takes its place, which then forgets them. `Macro.locked` is only for `chance_position`.
  `app/positions.blood` has the panel. On its way to a position a macro is held with `hold` while the project has the new value
  already, so undo, saving and stopping need nothing special; `tick_positions` lets go if anything else changes that value.
- The choices for printed notes (`session/sheet.blood`, since version 125, and a violin or a bass clef since 150) are the staff and strings of each track, the track with the
  lyrics, chord names and the paper. `finish` forgets those of a deleted track, and the usual ones are not in the file.
- The crossfader (`session/crossfader.blood`, since version 68) is a control of the main track, `crossfader()`, from 0 for A to 1 for B, so
  lanes, writing, macros and undo treat it like a volume. It has no motions. `Track.side` says where a track belongs, `Project.crossfader`
  where the fader is and its curve. The outermost group with a side has the say over all in it (`side_of_group`), so nothing
  fades twice. A plan has the product in the gain of a track, which a plan without material can change. Only where the
  crossfader has a lane, or the volume of a track a lane or motion, that track gets a lane with `param` 3, and then a move needs a
  whole plan. A render to freeze a track, and what goes into a plugin, leave out its own side. Without a side, plan and file stay as they were.
- A linked fader (`session/fader_links.blood`, `Project.links`, since version 104) moves the volume of several tracks by the same number of dB.
  It is a control of the main track, `link_fader(id)`, with the id of the link as `target`, so lanes, writing and undo treat it like a
  volume. It has no motions and no macros. `heard` adds its mute and solo to those of its tracks. `fades_of` multiplies its level with the side of the crossfader:
  into the gain of the track, or into the lane with `param` 3 where something moves. A track in a linked group follows only the group.
  `Project.unlinked` puts all of it on the tracks, for files of other programs.
- Motions are controls that move by themselves. `Device.motions`, `Send.motions`, `Track.motions` (volume and pan) and
  `Project.main_motions` hold them, sorted by `param`. `set_motion` starts or changes one and `clear_motion` ends it. They go
  with what they move when it is copied, moved or deleted. A project holds up to 512.
- `follow_choices` lists the tracks a motion can follow, without those that would send sound round in a circle. A motion ends
  with the track it follows. `can_start_with_notes` says whether a setting can move from the start of each note.

**Branches of a Split** (version 120). `Project` and `Track` keep one flat list of effects. A Split is an effect like others, and what
is in its branches follows directly behind it, sorted by `Device.branch` (1 to 4, 0 outside). So automation, macros, motions, keys
and copies find these devices as they find all others, and each counts towards the 16 effects of a chain.

- `session/split.blood` has the rules. `add_to_branch` and `move_to_branch` say which branch, `step_effect` goes a step up or down
  through the branches, and every edit ends with `settle_branches`, which brings a chain back into order. An effect put between two
  devices of a Split joins their branch. A Split, a plugin or an effect on notes goes behind them, and a file that has one inside is refused.
- A Split that moves, is copied or is deleted takes its branches along. One that is **switched off takes them along too**: nothing
  of it is heard and the plan leaves them out, because the effects of two branches in a row would sound like neither. `used_devices` is
  the list of a chain without them. Devices in a branch that the Split does not use now stay in the song and are silent.
- **Keep the level** is no saved field. `split_keeps_level` reads it from the volumes: whole copies that add up to no more than the sound itself.
  `divide_split` keeps it so when the way of dividing or the number of branches changes, and leaves the volumes of a louder Split alone.
- `engine/split.blood` runs the branches one after the other within `run_chain`, each on its own copy of the sound. `Fork` holds
  back every branch until the latest, so the delay of a Split is that of its latest branch. The ranges of frequencies are the 24 dB
  borders of `multiband/crossover.blood`. The volume and pan of a branch work where the branches meet, so their automation is as late as that. Their sum is flat, with the phase turned at the borders. A Split with nothing in it and
  its levels at rest passes the sound on bit by bit. Overload (`engine/shed.blood`) never leaves out a Split.

The saved kind numbers and parameter order are permanent. These devices use the existing device records
without new project fields or a new plan version.

| Kind | Device | Parameters in saved order |
|---|---|---|
| 15 | Glitch | Mode, division, stop, tape time, gate pattern, swing, sweep period, start and end cutoff, mix |
| 16 | Dynamic EQ | Six bands of nine settings each. On, shape, frequency, gain limit, Q, threshold, ratio, attack, release |
| 17 | Amp | Character, input, gate, gate level, gain, bass, middle, treble, sag, cabinet, microphone, output |
| 18 | Multiband compressor | Band count, low, mid and high borders, mix, then four bands of threshold, ratio, attack, release, knee, gain, on, solo, upwards and max lift |
| 19 | Room | Pre-delay, length, fade-out, low cut, high cut, match level, dry, wet, response. One recording slot |
| 20 | Duck to the beat | Every, depth, hold, recover, shape |
| 21 | Vocoder | Bands, attack, release, shift, sibilance, built-in synth, root, chord, hold, mix, output |
| 27 | Resonators | Kind, chord, root, spread, decay, brightness, struck at, mix, then six resonators of note, fine tuning, level and pan |
| 24 | Space | Decay, size, pre-delay, shimmer and its pitch, freeze, tail and its length, damping of highs, mix, damping of lows, low cut, early sound, density, movement, unit of the pre-delay, duck, add while frozen |
| 25 | Pitch and harmony | Voice 1, level 1, voice 2, level 2, in key, steps 1 and 2, key, scale, keep natural, double, smooth, fine tuning, pan and delay of both, mix |
| 26 | Shifter | Ring on, shift, fine, ring frequency and wave, direction, width, feedback, delay, mix, what moves it, amount, LFO rate, time and rhythm |
| 32 | Drum bus | Character, drive, crunch, hit, boom, boom note, boom decay, damp, squeeze, mix, output |
| 33 | Grain cloud | Length, density, in time, position, position spread, pitch, pitch spread, scale, reverse, pan spread, feedback, freeze, timing spread, mix |
| 34 | Distortion | Bands, kind and drive of the first band, tone before and after, high cut, gate, match level, output, mix, level and on of the first band, low cut, feedback, feedback pitch. Then a border, kind, drive, level and on for the second and the third band |
| 41 | Noise remover | Follow, amount, care, floor, hum, overtones, quick, mix, then the learned noise in 15 bands from 25 Hz to 16 kHz |
| 30 | Step effect | Steps, length, swing, depth, attack, hold, release, moves, range, mix, cutoff, resonance, echo gap, repeats, then 32 levels, 32 moves and 32 ties |
| 37 | Freeze and blur | Freeze, fade, blur, smear, tones to keep, strongest tones, gate, shift, stretch, window, mix |
| 45 | Harshness | Strength, sticks out by, widest peak, works from, works up to, hear what goes, mix, lows, mids, highs, attack, release, middle and sides |
| 43 | Vowels | Vowel, voice, movement, from, to, time, sharpness, head size, drive, mix, path, loud at, attack, release, output |
| 46 | Width | Amounts by pitch, time, tone and phase, middle below, widen above, turn, narrow if too wide, mix, pitch difference, time difference, widen up to |
| 39 | Glue | Threshold, ratio, attack, release, makeup, mix, the most it turns down, low cut on what it hears, mid/side, colour |
| 47 | Volume shape | Every, curve, amount, smooth, part, split at, hits, hit level, points, then the place and the level of each of the eight own points |
| 49 | Steady level | Goal, raise at most, lower at most, speed, pauses below, keep above, mix |
| 51 | Around the head | Direction, height, distance, room, turn, in time, every, speed, for speakers, mix |
| 50 | Channel strip | Low cut, gate, compressor, gains of the four bands, warmth, level, mix, a switch for each of the six parts, tone first, speed, frequencies of the four bands |
| 52 | Drawn echoes | Pattern, grid, round again, mix, then the times, the levels, the places and the brightness of the 16 echoes |
| 35 | Live tuning | Key, scale, speed, amount, leave alone, keep vibrato, formants, mix, then a switch for each note from C to B |
| 55 | Split | Split by, branches, three borders, then volume, pan, mute and solo of each of the four branches |
| 56 | Amp capture | Input, low, middle, high, gate, output, mix |
| 57 | Stop and start | Stop, by itself, length, time and curve of the stop, afterwards, length, time and curve of the start, backwards, catch-up speed, mix |
| 58 | Sing back | Hold, how soon, which overtone, wild, fade out, only with the pedal, the pedal, mix |
| 59 | Deep end | Made for (bass an octave lower, bass at its pitch, kicks), deep tone, fall, note a kick ends on, from, to, only above, listen, mix |
| 61 | Endless | What moves, direction, one turn in beats, turn time, copies, move by hand, semitones apart, middle, sharpness, mix |
| 62 | Crowd | People, how well they keep together, men, women or both, metres away, movement, width, low cut, mix |
| 64 | Tape machine | Speed, drive, saturation, bias, bass bump, crosstalk, wow, flutter, hiss, mix, level |
| 63 | Throw | Throw, echo time, free time, repeats, room, room decay, duck, mix, by itself, pause, wait, threshold, tone, ping-pong |
| 42 | Doubler | Copies, delay, spread, detune, width, wander, high cut, mix, low cut, uneven, speed |
| 53 | Phase fit | Upside down, delay, turn (off, half, full), turn at, sharpness, mix |
| 40 | Make room | Amount, threshold, attack, release, from, to, only the middle, listen, mix |
| 106 | Organ | Nine drawbars, percussion, click, drive, rotor depth, speed, spin time, level |
| 107 | Electric piano | Hardness, pickup, tremolo depth, tremolo rate, level |
| 108 | Strings | Model, hardness, sharpness, pluck position, brightness, ring, release, pickup position, material, body, level |
| 109 | Granular | Position, speed, loop, loop start, loop end, reverse, length, grains, edge, position, pitch, time, level and pan spreads, root, tune, attack, decay, sustain, release, cutoff, level, seed |
| 113 | Voices | Vowel, deep to high, singers, natural to robotic, breath, brightness, vibrato, attack, release, level, detune, timing, timbre, width, vibrato rate and delay, drift, start, one voice, glide, decay, sustain, velocity, velocity and wheel to vowel, vowel slide, steps, number of steps, eight vowels |
| 115 | Winds and brass | Model, breath, tension, bore, brightness, breath noise, vibrato, vibrato delay, voices, level, attack, release, slur, velocity, wheel, vibrato speed, width |
| 123 | Accordion | Register, beating, bellows, brightness, shake, per beat, hands open, bend down, wheel, key click, air, attack, release, velocity, level |
| 124 | Bloodsynth | Sound (one of 90, saved by its number), tight, bright, warm, grit, punch, articulation, dynamics, round robin, level |
| 125 | Drip Synth | Sound (one of 377, saved by its number; see [Drip Synth](#drip-synth)), tone, resonance, morph, attack, decay, sustain, release, vibrato, glide, octave, playing, chord, arpeggio, effects, drive, crush, chorus, wobble, echo, space, level |
| 126 | Six operators | The 145 numbers of a voice in the order and ranges of the published file format (21 for each operator, the sixth first, then pitch, algorithm, feedback, starts, vibrato and transpose), then level; see `catalog/six.blood`. The last 32 sounds come from Synthin: `catalog/six_synthin.blood` |
| 127 | Kick maker | Tail note, fine tuning, follow the keys, length, fall from, fall time, drive, click with its sound, pitch and length, brightness, place and height of the two points of the pitch and its curve, the same for the level, stop with the key, velocity, level |
| 128 | Four sounds | The point across and up, waves A to D (numbers of the Wavetable's tables; 20 is a sine), cutoff, resonance, filter envelope, chorus and its speed, path, its length, seconds and points, attack, decay, sustain, release, the same for the filter, colours, tunes and levels of A to D, velocity, pressure, level, then the place across and up of each of the eight points |
| 129 | Piano | Size, hammer, felt, lid, distance, width, out of tune, pedal, soft pedal, ring along, key noise, soundboard, strike at, ring, dampers, stretch, velocity, level |
| 130 | Strummed guitar | Pattern, strum at once, strum time, strings (six, twelve, ukulele), pick, struck at, brightness, ring, release, palm mute, finger noise, body, body size, capo, swing, looseness, out of tune, width, velocity, level |
| 131 | String section | Way of playing, players, group (0 by key), divide, bow, brightness, vibrato, its rate and delay, detune, timing, slide, one line, what chooses the way, length of short notes, ring of plucked ones, strokes a second, rosin, body, width, attack, release, velocity, level |
| 133 | Patchwork | Level, attack, release, velocity, pressure, then sixteen boxes of thirteen settings each: kind, six knobs from 0 to 1, where its three cables come from, and how much of each it takes; see [Patchwork](#patchwork) |
| 136 | Junebug | The 48 settings of `JUNEBUG_CONTROLS` in `catalog/junebug.blood`, in that order |
| 137 | synth-80 | The 91 settings of `SYNTH80_CONTROLS` in `catalog/synth80.blood`, in that order. Up to `synth80.LAYER_COUNT` they are those of layer I, then the same for layer II, then what both share. |
| 138 | Juniper | The 105 settings of `JUNIPER_CONTROLS` in `catalog/juniper.blood`, in that order. First the 38 of the upper sound, then the same for the lower one, then what both share. |
| 140 | Minnow | The 61 settings of `MINNOW_CONTROLS` in `catalog/minnow.blood`, in that order. |
| 141 | Sibyl | The 69 settings of `SIBYL_CONTROLS` in `catalog/sibyl.blood`, in that order. |
| 112 | Bass line | Square wave, tune, cutoff, resonance, filter envelope, decay, accent, accent over, slide, drive, level, pressure |
| 114 | Drum synth | Sixteen pads of twelve settings each: model, pitch, fall, decay, tone, noise, snap, drive, character, level, pan, choke group |
| 118 | Acoustic drums | Played with, close, above, room, level, size, tuning, damping, distance, room length, variation, velocity, width, snare wires, snare buzz, hat opening, then tuning, length and level of kick, snare, toms, hat, ride and crashes |
| 117 | Chip | Wave, pulse width, list, smooth edges, attack, decay, sustain, release, level, hold, 60 Hz clock, short noise, one voice, glide, velocity, vibrato, its speed and delay, steps of the own list and where it goes back to, then 16 pitches, 16 levels and 16 pulse widths of the own list, and the 32 places of the drawn wave |
| 116 | Harmonics | A to B, movement, speed, then brightness, odd to even, spread, comb and noise for A and again for B, damping, attack, release, velocity, level |
| 121 | Drone | Brightness, threat, wander, tones, breath, rumble, sparks, fade in, fade out, width, wheel, velocity, level |

Room uses the shared controls in `catalog/room.blood`. Responses 0 to 2 and 4 to 23 are generated.
Responses 24 to 27 read measured stereo blocks from `bloodsound/room_blocks.blood` in the audio modules only.
Native builds decode the original Base64 rows. For `engine.wasm` and `process.wasm`, use `node tools/build.mjs engine`
and `node tools/build.mjs process`. The build uses `convolve/room_data.mjs` to put those rows in a passive data segment
and link the block reader. Only the requested 513 bytes enter linear memory at a time. A direct Wasm compile misses this step.
`convolve/measured.blood` converts each channel from 48 kHz in steps. The app uses only the names and credits in catalog.
Response 3 uses the single sample slot. With no usable recording the signal passes through.
A chain containing Room, Drawn echoes or Stop and start allows up to 12.25 seconds of silence before resting, to retain late taps, and one with Throw 14.8 seconds, for its pause and the slowest echo.

A plan or sample change schedules work for `bl_room_step`. The worklet calls it once before each
render. Offline rendering calls it until it returns false before rendering the first frame.
Generation, shaping, normalisation and preparation of the partitioned transforms run in steps.
The old response continues until the new one is ready. Switching takes 20 ms. If a third response
arrives during the fade, the most recent one waits for the exact frame when that fade ends.
Dry and wet levels change without rebuilding the response. Only these two can be automated or move by themselves. No preparation runs inside `bl_render`.

A browser prepares a function when it first runs, so the first block after Play would be the slowest. While nothing sounds, the
worklet calls `bl_warm_step` once before each render. It lets a copy of one device of each kind in the plan run on the side for
4,096 frames, 256 at a time, and then throws it away, so nothing in the song changes. An instrument waits until its recordings
are there. Last, it takes and gives back as much memory as a new plan needs. During playback it only does this for what a waiting
plan brings. An export never calls it (`engine/warm.blood`).

Width (46) only ever changes half the difference of left and right, so their sum is the one that came in at every setting. What it reports
as turned down in `bl_watched` is how much quieter the sound is in mono, in dB; `catalog.turns_down` does not name it, so the mixer
shows no such needle.

Around the head (51) delays only the far ear, so it is not late. It hears the place in the song, and a round in time stands at the
same angle at the same beat. The far ear is turned down more than a head does around the pitch where the two would cancel in mono.

Deep end (59) adds a sine below a bass or a kick, the same on both sides, and reports no latency. It reads the pitch of a bass about 300 times a second, and
holds the sine to their phase so that both add up. For kicks it reads the phase at every frame. The sine is left out outside **From** and **To**.

Amp capture (56) runs the network of a `.nam` file. The song has it in the one sample slot of the device as a mono recording with the rate
`catalog.OWN_TABLE_RATE`, so nothing converts it, and it is saved and sent like every recording. Its numbers are those of `captures/shape.blood`:
eight that say what it is, the shape of the network, then its weights. `app/amp_capture.blood` reads the file, and the engine checks the numbers again,
because a project can come from anywhere; with a recording that is no capture the sound passes through. `bl_room_step` makes the network in short
steps, and a new one takes over in two fades of 20 ms. The network runs at the rate of its capture, between two filters if the song has another, and
is late by 40 frames at up to 48,000 Hz, or as long at higher rates (`catalog.amp_capture_delay`), with every capture and without one.
Both sides go in together. A file that says how loud it is comes out at −18 dB for ordinary playing. Without that, the levels of its input and
output in dBu are used if it names both. Songs hold two versions of the numbers; the second one also has groups and FiLM.

Harshness (45) works on windows of about 43 ms (2,048 frames at 44.1 and 48 kHz) and is late by a window and a quarter. It counts as an
effect that turns down.

Freeze and blur (37) works on windows of 1,024 to 8,192 frames, with the transform of `convolve/`. It is always 10,240 frames
late, whatever the window, because only a whole plan lines the tracks up. The work for a window is spread over the time until
the next one, in steps of 32 frames. A held moment fades after a stop, as a vowel of the vocoder does, and the next start
catches a new one as soon as there is sound.

`synth/winds.blood` blows a delay line with a jet, a reed or lips, at twice the rate below 64 kHz. The delay of its filters is taken from
the length of the tube, and each voice then compares its phase with the wanted pitch and trims what is left, by 2% at most. With one
voice, a key that is struck while another is held slides the tube and keeps the breath. Pressure adds breath, and so does the modulation
wheel when its setting says so.

`synth/chip.blood` makes every wave as a staircase and spreads each change of height over the frames around it: over one frame, or with smooth
edges over sixteen, which is 8 frames late. A list moves pitch, level and pulse width 50 or 60 times a second, counted from the start
of the note on the clock of eight frames. A list that stays on a silent step ends its note. The own list lies in the settings, and its
steps and the drawn wave are whole numbers. Noise starts the same with each note.

`synth/pianoforte.blood` is the piano (129, `PIANOFORTE`; `PIANO` is the electric one). A note is up to 128 decaying sines, two or three for
each overtone of a stiff string: one loud and short, the others weak, long and a little out of tune. The hammer sets their levels as the note
starts, so hammer, felt, soft pedal, tuning, strike and ring count from the next note on; the rest moves at once. `pf_stretch` is the
stretched tuning, which comes on top of the tuning of the song. All notes run through 32 resonances of a soundboard, 192 free strings
that only sound while the pedal is down, a lid and a small room. The pedal is the larger of the setting and `bl_pedal`, and a half pedal damps
slowly. In a song only the setting is heard: a take makes notes as long as the pedal held them, and does not write the setting.

`synth/strummed.blood` is the strummed guitar (130, `STRUMMED`). Keys 36 to 47 are strokes and all others the chord that is held. It finds the
grip in `harmony/shapes.blood`, as the picture of the grips does, and strikes the strings of `strings/pluck.blood` one after the other. With a pattern
it plays the chord that is held, or else that of the chord track, which the plan gives it as points with their roots. Such a track sounds without
a clip, for as long as the chords last, also when it is frozen or exported. The patterns are in `catalog/strummed.blood`, and their numbers are saved.

`synth/voicing.blood` holds what Synth, FM, Wavetable and Sampler share: the keys of one voice that slides, the copies of a note,
the LFOs and the pitch envelope. All copies of a note are one voice for `shed`, which lets them go together.

`synth/voices.blood` is the choir (113). A singer is a pulse of the vocal cords with rounded corners, a shelf and breath, through
five trapezoidal resonances, four singers at once in SIMD. The first three formants are the averages of Peterson and Barney
(1952) for men, women and children; settings in between go in octaves. They and the pitch are worked out every eight frames, and
the lowest formant never lies below the note. Chance depends on the key and the singer only, so a song sounds the same live,
exported and frozen. The steps of the vowel begin with each note and count in the tempo of the song. All singers of a note are
one voice for `shed`. The setting for the wheel takes as much from its vibrato as it moves the vowel.
The unit `vowel` shows 0 to 4 as A, E, I, O and U.

The catalogue supplies defaults, ranges and the factory presets of each keyboard. The synth maps the
compact saved indices to the controls of the shared keyboard model. Strings (108) needs no sample slot
and supplies factory presets across plucked strings, struck bars and electric piano. Granular (109)
takes one sample slot, like Sampler, stays silent until a recording is assigned, and supplies
factory presets. The Bass line (112) has one voice: a note that begins while another is held slides there and keeps the envelope,
and a velocity over its setting is an accent. `app/bass_line.blood` shows the selected note clip as up to 16 steps. They are read from
its notes each time and written back as notes, so nothing more is saved; a clip that steps cannot say in full is refused and stays.
The drum synth (114) shares the keys, choke groups and rules for hits with the drum machine: `catalog.is_drums` is true for both.
Each pad has one voice, worked out by one recipe per model (`synth/drum_synth.blood`), and its presets are kits. What differs between
two equal hits comes from how often that pad was hit, so exports, frozen tracks and split drums repeat it.
The acoustic drums (118) are `catalog.is_drums` too, but their settings belong to the whole kit, so `catalog.has_pads` is false for them
and they cannot be split. `synth/acoustic_kit.blood` gives each hit up to 32 ringing modes, four at a time in SIMD: those of a round
membrane for skins, evenly spread ones and noise for metal. The microphones above hear the hits through one shared delay, whose cells
are whole numbers so that the order of adding never matters, and the room is one shared network of eight delays. `silence` fades both.
They play the General MIDI keys 35 to 59 but 54, 56 and 58.
 The engine prepares device memory
when loading a plan. Each effect chain receives the actual frame of its first sample, including any
leading silence it skipped, and the song tempo. Glitch uses the session tempo range of 20–400 BPM.
A seek, a wrap or a stop clears its captured audio. Other devices keep their normal release and tail rules.

The amp and multiband compressor share their controls and factory sounds with `catalog/`. Both report zero
frames of latency. A multiband plan always carries all 45 values, including settings of inactive bands.
The panel shows only the active bands, from low to high. Applying a sound changes the settings in one
session edit, so undo and save need no separate preset field.

### Drip Synth

`drip/` has an engine of its own. `synth` hands it notes, wheels and what one finger does (`catalog.bends_each`), and `app/drip_panel.blood`
has its panel: the list with its filters, the knobs, and the credit. A tour through the list is one undo step (`Model.tour_sound`, shared with
Bloodsynth) until something else changes the song, the list is filtered in another way or an instrument is opened.

- **Numbers with gaps.** The sound is saved by its number in the original, from 0 to 753, and not every number has a sound. Its
  setting has `catalog.Param.gaps`: `accepts` is false for such a number, so a file or `set_device_param` with one is refused. `Slider.stepped`
  jumps over a gap, and automation and macros take the nearest number that exists (`catalog.nearest_drip`), in the session and between
  two points in the engine.
- **Memory only where it is used.** One takes 3.7 MB. It is not in `synth.SLOW_KINDS`, of which the engine keeps one ready to copy:
  `prepare_players` makes one when a plan has it, and it is freed after the plan that no longer has it.
- **Tempo.** Before each block the engine calls `synth.Instrument.follow` with the tempo, whether the song runs, and the beat. While it stands
  still, an arpeggio played by hand runs on its own.
- **High rates.** From 88,200 Hz on the engine runs at a half of the rate, from 176,400 Hz on at a quarter, and `drip.Instrument` brings the
  sound up. So it sounds as at 44,100 or 48,000 Hz, with nothing above half of that, and costs little more.
- **Stop** calls `silence`, not `release_all`, or an arpeggio, a long echo and a drone would go on. Behind the last
  note of the song it calls `release_all`, because an export stops there and keeps what rings.

### Synthin

Each synth is one kind (from 136 on) and one `synthkit.Engine<V>` with voices of its own, eight at once in one `simd<f32, 8>`. The engine keeps the keys,
gives them to voices, and runs the effects behind them. To add a synth:

- `<name>/`: its voices, which implement `synthkit.Voices`, its settings as constants, and tests like those of `junebug/`.
- `synthin/rack.blood`: a field, and a line in each function.
- `catalog/<name>.blood`: settings and sounds, both in an order that never changes, because songs save it. `catalog/synthin.blood` finds them by kind.
  Limits, names, choices, explanations, groups and presets come from these lists.
- The lists by kind in `catalog/` and the tables of this file. `is_synthin` covers the credit in the panel, the wheels and MPE.

A synth without a panel of its own has the plain one with all its settings.

### blood-sound

For **Music from speech**, request 475 sends the clip id to `web/speech-music.js`, and 476 cancels.
The worker loads `speechband.wasm` only on demand. It uses the blood-sound pitch and prosody extractors on
16 kHz mono, up to 120 seconds. `app_speech_notes` takes six numbers per note (mood, part, seconds from the
clip start, duration in seconds, MIDI pitch, velocity). The app maps those times through the clip and song
tempo and uses a session trial for Listen. Neither the worker nor the editor writes to the source recording.

`bloodsound/` holds copies of the engines of blood-sound (`NOTICE` says which, and which licences go along) and what was written for Bloodline:
`player.blood` plays one of its instruments by name, `bloodsound.blood` makes a family of them one instrument for `synth`.

- **Families.** Seven kinds from 142 on hold 63 instruments, one of which is chosen by the setting `BS_INSTRUMENT`; 149 is for the nine drum kits, a `DrumSet` inside `Family`.
  `catalog/bloodsound.blood` has the lists, one file for each family has its settings. Their order is saved in songs.
- **Settings** go from -1 to 1 with 0 for "as it was made", so one setting fits every instrument of a family.
- **The app never depends on the package `bloodsound`**, only on `catalog`: the tables take megabytes.
- **Windows.** Each family has its front in `app/face_bs_<family>.blood`. `app/face_bloodsound.blood` has the buttons of the instruments, and `bs_knobs`
  for all settings that a front has not placed itself. Their pictures in `web/art/` begin with `bs-<family>-`, at most 250 KB for a family.
- **Steps.** `Family` always asks its player for 64 frames and hands them out, so the sound does not depend on the block size. A note or
  setting counts from the next step, at most 63 frames later; a note from rest starts at once.
- **Voices** (`voices.blood`) are notes that sound and are not being damped, read from the player itself and never from the keys alone:
  strings can be taken by other notes, and bells, harps or a music box ring on after the key.
- **Building** an instrument takes up to a quarter of a second, and up to 12 MB for a harp. A kept plan alone would still
  run the whole constructor on the audio thread. Instead, `engine/family_work.blood` holds the plan before even the first
  dip. `bl_warm_step` advances one job per block. It builds a silent player, runs the noise filters 256 frames at a time,
  reads 24 rows of a measured table, two keys of a piano's book or one pitch of a string or bar, voices one piano key, and copies
  prepared voices in small groups. No step takes more than seven million WebAssembly instructions, about half a millisecond, which
  `web/families.test.mjs` counts for every instrument. `node tools/family_steps.mjs` lists them, and with `--live` it measures in Chrome.
  Reset seeds them as in `Stream.open`. At rest, including export and freeze, the same steps finish in `set_plan` before the first frame.
- **Memory.** Unlike the small tables in `synth.SLOW_KINDS`, the seven families are too large to keep ready all the time.
  The engine keeps one silent template per choice in the current or waiting plan. Every track has independent voices and
  controls. An edit that arrives while a choice waits can keep the unfinished work. Activation exchanges the finished
  voices without allocating. The next plan reclaims the old ones and any templates no longer in use, as for Drip Synth.

#### Loaded when a song uses them

The instruments are in `families.wasm`, built from `families/`, which only songs with one of them load. Measured on Blood 0.0.28:

| | code | gzipped | tables | gzipped |
|---|---|---|---|---|
| `engine.wasm` without blood-sound | 3.7 MB | 1.38 MB | 0.4 MB | 0.10 MB |
| what blood-sound adds | 1.5 MB | 0.52 MB | 3.8 MB | 2.01 MB |

So the tables alone in a file would still add 0.5 MB of code to the engine for everybody. A second build of the whole engine would have
to take over the recordings, tails and held notes of a song that plays, and would load all code twice. A module of its own beside the
engine has neither fault, and its 5 MB of memory exist only where it is used. `engine.wasm` is 0.03 MB larger gzipped than without them,
and `families.wasm` is 2.5 MB.

- **The line between the two** is `synth/family.blood`. In a browser it asks the function `family_ask` of the other module, by numbers
  only: each module has its own memory, so the sound comes back frame by frame, which costs some millionths of a second a block.
  Everywhere else `bloodsound` is linked as usual, so the tests of `synth` and `engine` play the real instruments: `std.os.target()`
  decides, and the compiler leaves out the other side. A new function of a family is one more `ASK_` number in `bloodsound/ask.blood`.
- **Preparing tracks.** In a browser, the template and the unfinished voices stay in `families.wasm`. The waiting plan
  holds their handles. Each `ASK_STEP` runs one preparation step there. `ASK_FINISH` turns a finished copy into a player
  before the plan takes over. The end of the plan or `bl_close` returns cancelled jobs, retired players and unused tables.
- **The door.** Blood allows a call to another module only in an exported function, and everything between that and an instrument, with
  all tests, would have to be given the right to it. Instead `openDoor` in `tools/build.mjs` changes one function of the finished
  `engine.wasm`, `beside` of `synth`: it calls the last place of the function table, which is exported as `families`. `web/families.js`
  puts `family_ask` there. Before that the place holds what `beside` was, which answers 0. So the engine still has no imports and starts
  alone. The build stops if the compiler gives `beside` another form.
- **Giving back.** Dropping a value tells nobody, so `Instrument.let_go` frees what an instrument has in the other module. Call it
  before an instrument is dropped or replaced.
- **While it is not there,** `Instrument.missing` is true and the instrument silent. `web/audio.js` looks at the plans it sends. The first
  with one of the kinds fetches the file, and the worklet compiles it on the side. Then `sender.whole()` sends a whole plan, for which the
  engine makes the missing instruments. Meanwhile "the instruments" are among the things that a song loads; see [Play waits](#play-waits).
- **The first time.** Chrome prepares each function of a module when it first runs, up to 5 ms at once. It shares them with every module of the
  same bytes on the page while one is kept. So `web/families-worker.js` runs all instruments once beside the audio thread and keeps its
  module. While a song plays, `web/audio.js` sends the file to the worklet only after that, about half a second later.
- **Exports and workers** get `loadEngine(plan)`: the bytes of both modules in one, with the second in a section that browsers skip
  (`withFamilies`). Whoever makes an engine of these bytes has the instruments. `Engine.plan` throws where they are missing, so that no
  file is made without them. For an engine that exists already there is `prepareEngine`.
- **Without a network.** The service worker does not store the file on the first visit but on its first use, and takes it along into the next
  version (`LATE` in `tools/build.mjs`). The installed programs have the whole site.

### Effects on notes

Effects with the kinds of `catalog.NOTE_EFFECTS` change notes on their way to the instrument. They are ordinary devices that
stand in front of all others in `Track.effects`, on tracks only; an insert or a move keeps them there. `session/note_effects.blood`
runs the notes of the song and of launcher cells through them, so the plan, exports, frozen tracks and VST3 instruments get what
comes out, and the plan names no such device. Clips, copies, recordings and MIDI files keep the notes as written.
Their settings follow lanes, but have no motions. `notefx.Effect.follow` takes the points in beats: a note takes the settings
that hold when it starts, and an arpeggio those of its step, so a new rate counts from the next step on. A launcher cell can
play at any time, so its notes are made with the set values. While **Write** holds such a setting, each move makes a whole plan.

An echo or a fixed length may go on after the last note of a track; a launcher cell is cut at its end. A plan keeps the first
200,000 notes, and the app says when that leaves some out. Live arpeggios follow the beat of the song while it plays and end with it.

Scale (203) moves each key to a named scale of `notefx/`, or by a map of twelve keys from its tonic up (`SCALE_OWN`). Keys
outside its range stay as they are. For keys played by hand see [Playing by hand](#playing-by-hand).

Which notes (211, `notefx/pass.blood`) decides about all keys of one frame together, from the lowest up, so their order does not matter.
Its count begins with the song and, for a hand, again after each jump. What it holds goes on through a start and a jump, until the next
chord or `Effect.let_go`, which `Engine.stop` calls also while nothing plays. In a plan, held notes end with the last clip of the track
or with the cell, so that what a track plays, and its frozen sound, depend on that track alone.

Hold (215, `notefx/hold.blood`) keeps notes by the same rules, but takes keys one by one. A held note also ends when its key or the choice
of `HOLD_WAY` no longer fits the settings, at the exact beat when a lane changes them (`Effect.hold_ends`). The bass note sounds as long as
a key does with which it started, so no key that goes up can leave it behind.

Human touch (210, `notefx/human.blood`) spreads chords and makes small differences. Notes that start on one frame are a chord, and so are
keys within 30 ms of its first. When the next chord begins, notes that still wait start at once. What chance decides comes from
the seed, the beat and the key, so it is the same each time; while the song stands still the notes are counted instead.
A plan runs effects at 60 beats a minute whatever the tempo, so `notefx.Time.pace` says the real one, for settings in milliseconds: that
of the song where the block begins, for a launcher cell that of its row or else the first one of the song.

Step pattern (209) keeps held keys as the arpeggiator does and plays up to 32 steps (`notefx/pattern.blood`). Each step is one
setting, a whole number that `catalog.PatternStep` packs and `catalog.pattern_step` reads; every number in range is a step. Lanes move
only the settings before `PATTERN_STEP`, because the numbers between two steps mean something else. Step `n` lies at `n` times its length
in the song, whichever key was pressed when, and chance and the random direction depend on `n` and the seed alone. That is why a
clip, a cell and keys played by hand agree. `app/step_pattern.blood` draws the grid.

The patterns to start from are in `catalog/step_pattern.blood`, each with a kind of `PATTERN_GROUPS`. `app/pattern_starts.blood` lists them.
**Listen** plays two bars of a scratch song through request `176` with 3, as for the sounds of an open file: `app_sounds_hear` gives the
plan. It holds the first and the sixth chord of the song's key on a copy of the track's instrument, or on a synth where that needs recordings.

Rhythm (212, `notefx/rhythm_gate.blood`) plays the held keys on the steps of a rhythm, counted from beat 0 of the song. Its rhythms are in
`catalog.RHYTHMS`, and songs save the place in that list. Each note ends with its hit or its key, whichever comes first. Played by hand it gets the
transport, as the arpeggiator does; see `Engine.take_keys`.

Follow the chords (213, `notefx/follow_chords.blood`) gets the key and the chords of the song from `session` as one more lane, with the
number `notefx.SONG_HARMONY`. Its points hold a `Harmony` each, which lasts until the next. They reach a hand with the other words of
`app_note_effects`, and a plan through `through_effects`. A cell has no place in the song, so it gets the key only. A change of the chords or
the key makes a new plan where a track has this effect, and has such a track that is frozen play live again (`key_mark`).

Canon (214, `notefx/canon.blood`) starts up to three voices for each key, which lag behind it as the repeats of an echo do. Where each goes is
settled when the key goes down, from the key of the song and, for `CANON_FIT`, the chord at the time the voice will play. It gets both as
Follow the chords does (`catalog.hears_song`). A line begins with the first key and after two beats without any; the mirror and the half
tempo count from there. `Engine.stop` ends the voices also while nothing plays, through `Effect.let_go`.

Bass player (218, `notefx/bass_player.blood`) gets the chords the same way, and two lanes of its own: `notefx.SONG_KICK` with the beats of the
kicks, and `notefx.SONG_BARS` with the time signatures, each from its beat on, if the song is not 4/4 throughout. A cell counts bars of the
first signature from its own beginning. While the song stands still, bars count from the chord. A change of the signatures makes a new plan where a
track has this effect, and has such a track that is frozen play live again.

Ornaments (216, `notefx/ornaments.blood`) plays what the package `ornaments` calculates for printed ones. `ornament_shapes` asks it once,
in `Effect.new`, because playing allocates nothing. How long a key will be down is unknown under a hand, so nothing depends on it in a clip
either: an ornament begins with its key, or `ORNAMENT_LONG` beats later, and its last note or its trill goes on until the key goes up. All
notes of one key are one voice with that key, one after the other, so its release ends whatever sounds. The key of the song comes
as for Follow the chords. Free speed keeps the remaining milliseconds of a note as the tempo changes. For this effect the plan
ends a block at each change of tempo and follows ramps in steps of at most 128 frames at 9,600 frames per beat. The wait for
a long note and synchronized steps always count beats.

Smooth chords (217, `notefx/smooth_chords.blood`) moves the keys of a chord by octaves, so that the squares of all ways from the notes of the
chord before are least. Keys within a tenth of a beat form one chord until all keys are up. Keys of one frame are laid together,
later ones beside them. The effect starts afresh after four beats without a key. Live playing also starts afresh when playback
starts or jumps. A plan always goes through all notes of a track or a cell, so playback from the middle, an export and a frozen
track have the same notes.

## Tracks edited as one in `session`

- `Track.joined` (since version 110) names the set a track is edited with, by the id of one of its tracks, and whether hits are looked
  for on it. `join_tracks` and `part_tracks` change it. Sets of one track are dropped.
- `twins(clip)` gives the clips at the same place on the other tracks. The app selects them with a clip, so most edits need nothing
  more. `trim_together`, `play_take_together` and `move_seam_together` do what those edits do to one clip, for all or for none.
- `shift_together` moves places in all recordings to other beats without stretching, because the stretching follows the sound and would
  change each microphone in its own way. The cuts have the same `start` on all tracks, to the last digit, so the engine rounds them
  to the same frame.

## Crossfades in `session`

- `crossfade(a, b, seconds)` blends two audio clips that touch, and `crossfades` lists the blends. The clips keep their places
  and do not overlap in the project. The left one stores the length as `cross_out`, the right one as `cross_in`, in seconds of
  the song. Only the plan makes them longer: each plays on beyond the edge, half the length or as far as its recording goes,
  and the other one makes up for what is missing.
- Every edit ends in `finish`, which clears both values unless the two clips still touch, and shortens them if the recordings,
  the clips or their other fades leave less room. A fade at the edge ends the crossfade.
- Another tempo moves the end of audio that keeps its own speed. `finish` then lets the left clip of a blend end where the right
  one begins again, or the right one begin earlier if that recording is too short.
- A copy keeps a crossfade only with another copy made in the same step.
- `set_curve` chooses the curve of a fade or a crossfade (`curve_in` and `curve_out` of its clips, left out of the file if usual).
  Crossfades have equal power (`Round`). Where the right clip goes straight on in the same recording they are straight lines,
  because equal sounds would get louder. `Crossfade.heard` says which it is. Fades are `Straight` by themselves. Cells of the
  launcher have straight fades only.

## Sliding the sound inside clips

`Session.slip_clips(ids, beats)` changes only where clips begin in their source, by the same time of the song for all of them and
as far as each can. Notes have nothing before the first beat of their list: to slide later than that, the clip takes a new
list with all notes moved, which copies slid with it share. In the app, Ctrl+Alt on the body of a clip makes the press a
`Grab.Slip`; Alt does not mean "no snapping" there, and Shift brings the grid in.

## Level lines over clips

`Clip.line` holds up to 32 points (`session/level.blood`). They count in seconds of the recording, so cutting, trimming, copying
and tempo changes need not touch them, and points outside the window stay. `replace_audio` moves the line to the new recording;
after Reverse the app calls `turn_line`. Two clips only join if they have the same line. The points count towards the
project's 100,000 points of automation. The plan carries the part that is heard, with a point at both ends.
A cell has the same line in `CellClip.line`, takes it along to and from the song, and plays it in every round. While a cell plays, an edit of
its line fades over at once. A cell that plays a render of its track gets no line in the plan, because the render has it. In the app, `app/level.blood` finds, drags and draws it, over selected clips while `level_lines` is on.
`app/cell_level.blood` does the same in the details of a cell. Tools that make a new recording work before the line: the worker gets
the recording without it, `replace_audio` keeps it, and previews apply it (`shapeLevel` in `web/clip-job.js`).

## Note clips in `session`

- A note clip is a window on a list of notes, as an audio clip is one on a sample: `Clip.sample` names either, and both
  share one id sequence. Its `tempo` is always 60, so one unit of its source is one beat. Every clip edit works on both kinds,
  and an audio and a note clip on one track cut each other. A note clip may be empty or longer than its notes, up to beat
  100,000 of its list. It has no level and no fades.
- `add_note_clip` places one, `clip_notes` reads its list and `set_clip_notes` replaces it, or `set_notes_of` those of several. Notes are those of `notes/`, in
  beats from the start of the list. A list never changes: an edit makes a new one, and copies share theirs until then.
- A note is heard if it starts inside the clip's window. It ends at its own end or the clip's. On one key a later note cuts
  the earlier, also a muted one. If a clip is split inside a held note, `hold_over` gives the part after the cut a list in which the
  note is two; the part before keeps the whole one. A linked part that gets such a list becomes independent, since the other copies
  need the note whole, and `take_cut_free` says so once. Muted notes and those that play by chance are left as they are.
- A list goes away when neither the project, its undo history nor an open gesture uses it. The history drops its oldest
  steps while all lists hold more than a million notes. A project holds up to 200,000 notes, both in its lists and as
  placed in clips.
- A file keeps only the lists in use, with five numbers for each note: start, length, pitch, velocity, mute. `odds`
  adds four for each note that varies: its place in the list, chance, range and group.
- `notes/odds.blood` decides what plays by chance. `odds_words` packs all of it into the word that holds the pitch in the
  plan: the key, the throws that play the note, its range in hundredths and a seed of 18 bits; a plain note is only its key.
  The seed comes from the project's `throws`, the id of the clip, and the start and key of the note, or its group. The engine
  asks `plays` and `strength_in` with the round, which counts how often the loop went round since playback started, or the
  cycles of a cell since its launch. So the same song always sounds the same, and an export is its first round. The notes of
  a group in one clip share a seed and divide the throws among them. `new_throw` raises `throws`. Tracks with effects on
  notes or a VST3 instrument are thrown in `session/notes.blood` instead, once for all rounds. MIDI files and sheet music
  take `likely`.
- A list also holds how the bend and modulation wheels and the pressure of the keyboard move (`Wheels`), as points in its own beats, so a cut, a move or a copy
  of the clip needs nothing more. `set_clip_wheels` replaces them, `placed_wheels` gives them in beats of the song and
  `wheel_curve` makes a thin curve of the positions a wheel sent. New notes leave them alone. A project holds up to 100,000
  points of wheels, stored and as placed. A wheel stays where one clip leaves it until the next clip of the track starts.
  The notes of a cell follow the wheels of its own list, not those of the song below it. `clip_wheels` and
  `set_clip_wheels` take the clip of a cell too.

## Chords of the song in `session`

- `Project.chords` (since version 62, absent when empty) holds at most 4,000 `SongChord`s in order, which never overlap: a beat,
  a length, a root and a bass as pitch classes, and a place in `CHORD_KINDS`, whose order must not change because files hold
  the number. A chord has no id: its beat names it.
- `session/chords.blood` puts, names, moves, resizes and deletes them, each one undo step. What is put somewhere cuts what lay
  there. `ripple` moves them with the bars. They sound nowhere, so a plan does not hold them, and freezing ignores them.
- `session/find_chords.blood` finds them in notes, suggests what may come next in the key, and moves notes to them.
- In `app`, `chord_track.blood` has the line, its commands and the panel's messages, and `chord_panels.blood` draws the panels.
  `Model.lanes_y` is where the lanes begin, lower while the line shows. "Move notes to the chords…" holds a gesture of the session
  open while its panel shows, and `end_chord_trial` takes it back before any other message.

## Chords to play

`harmony/shapes.blood` calculates grips from the pitches of the open strings: it tries what every string can do within four frets, keeps
what four fingers can hold, and sorts by a cost in fingers. A capo only moves the open strings. `app/chord_shapes.blood` is the panel for
guitar, ukulele and piano; its choices belong to the window and are not saved. Request `331` renders the plan of `app_grip_plan`, a song of
its own with one strummed clip on Strings, and `web/grip-sound.js` plays it.

## Playing styles in `session`

`session/styles.blood` has the list of an instrument (`Device.styles`, since version 144) and [the design](design/playing-styles.md) its reasons.
A note names a style by its number in `notes.Note.style`; 0 and a number that is not in the list are the first one.
In a file, a list of notes has `styles`: the place of a note and its style by turns, only for those that are not 0.

- `put_switches` puts the key switches among the notes of a plan, after the effects on notes and for each layer by its own list. What effects make has the
  style of the note it was made from. Without a list the plan is the one it always was.
- For plugins and synths outside, a key switch has the velocity `SWITCH`, 2. The engine reads that as a silent note, and the page as a full one that
  is sent once more after a jump (`styleBefore` in `web/played-stream.js`, `styleAt` in `web/midi-out.js`). A sampled instrument gets plain notes, and `Player.find_style` does the rest.
- Controllers are steps that each hold until the next: for a plugin a row in `moves` of `app_plugin_list` or a cell, for a synth outside a row in `moves` of `app_hardware` with
  128 and the number of the controller. There 256 is the program. A style with a channel of its own has 512 more for each channel in `what` and 1024 more in its keys.
  Programs and channels do not reach plugins, because the companion takes neither.
- A key switch that is written as a note still counts: notes behind it that name no style send nothing.
- `switches_to_styles` and `styles_to_switches` turn the written keys of a track into styles and back; `styles_from_keys` makes a list of the marked ones.
  Exports of notes call `with_switches`; a sheet does not.
- `web/hand-styles.js` asks `app_hand_style` before each key that is pressed by hand and sends the style if the instrument may have another one by then.
  `choose_hand_style` says which; without it that is the first.
- `app/playing_styles.blood` has the strip in the note editor, the list of a right click, the names on notes and the marks on notes that lose their style.
  Host request `473` opens the list of an instrument (`web/playing-styles.js`). The styles of an SFZ file show there and in the strip by themselves; the song
  gets them with the first note that is given one, in the same undo step. A key switch played by hand chooses the hand's style (`press_style`).

## Notes to oneself in `session`

- `Project.to_dos` (since version 130, absent when empty) holds at most 1,000 `ToDo`s: an id of the shared sequence, a beat, plain text of
  at most 2,048 bytes on one line, and whether it is done. They stand in the order of their beats; `check_to_dos` refuses others.
- `session/to_do.blood` changes them, each time as one undo step. `ripple` and `order_parts` move them with the bars; repeated time has them
  once. No plan holds them, and freezing ignores them. A template without clips has none.
- `app/to_do.blood` has the flags on the ruler and the panel. `app_listening_notes` adds what listeners wrote. The words are only drawn as text.

## Lyrics in `session`

- `Project.lyrics` (since version 88, absent when empty) holds at most 2,000 `LyricLine`s in the order they are sung: plain text of at
  most 1,000 bytes and the beat where it begins, or none yet. Beats never fall from one line to the next; `check_lyrics` refuses a file
  that breaks this. A line lasts until the next one with a beat, and the last for five seconds. An empty line with a beat is
  a pause, and one without a beat is only a gap between verses.
- `session/lyrics.blood` changes them, each time as one undo step. Timing a line takes the times of later lines that would lie before it.
  `ripple` moves them with the bars, and beats keep their place when the tempo changes. No plan holds them, and freezing ignores them.
- `LyricLine.chords` (since version 123, absent when empty) holds at most 64 chords, each with the letter it stands before, counted in
  characters, and a name of at most 24 bytes. They exist only where somebody dragged one on the sheet or opened ChordPro; any other line
  takes its chords from `Project.chords` when the sheet is made. Changing the words of a line keeps them, at most at its end.
- `LyricLine.words` (since version 137, absent when empty) holds at most 256 `WordTime`s: the letter a word or syllable stands before and
  the beats after its line begins, so words go wherever their line goes. Only a line with a beat has any. `LyricLine.sung` says how many
  letters have begun at a beat. `order_lyrics` moves the lines with the parts of the song, also when it is fitted to a length.
- `session/lyrics_files.blood` reads LRC, SubRip, WebVTT and text, of at most 1 MiB in UTF-8, and writes them. `<00:12.34>` in a timed line of LRC is
  the time of a word; other tags in a file stay text. The app turns Shift-JIS into UTF-8 before.
- `session/word_times.blood` sets the times of the words of a line: calls with one `pass` are one undo step. `lyrics_sung` gives the one or
  two lines that are sung at a beat: a line whose last word begins after the next line does is still sung. `app/word_times.blood` is the part
  of the panel where words are tapped, dragged, or guessed from where the voice becomes louder and where notes of a clip begin.
- `app/lyrics.blood` has the panel, the lane, the lines over a chosen recording and the large view. `check_lyrics` keeps the panel
  in step with undo and with playback. The words are drawn as text everywhere and never become markup.
- `app/song_sheet.blood` makes the rows of the sheet with words and chords, moves chords to another key or a capo, and writes and reads
  ChordPro. Effect `340` opens it: `web/song-sheet.js` places the rows on pages and prints them. Key and capo are only arguments of
  `app_song_sheet` and never change the song.

## Details of the song in `session`

`Project.details` (since version 138, absent when empty) holds what shops ask about the song: `session/song_details.blood`. `set_song_details`
tidies the texts and replaces all in one undo step, or `joins` the one that it just made. It refuses an ISRC, year or number of a wrong form, and so does loading. No plan holds
them, freezing ignores them, and a template loses the title, number and ISRC. `app/song_details.blood` has the panel; `check_details` keeps
what is typed while it is typed, as one undo step for each time the panel is open, and fills the fields again after undo.

`last_artist` and `last_album` are the remembered ones: they fill in a song without details and are stored as `own_artist` and `own_album`,
never those of the open song. A field that is empty here takes the artist, the composer or the ISRC of the credits into the files.

## Credits in `session`

- `Project.credits` (since version 128, absent when empty) holds up to 200 people with what they did and their share of the writing, up to 200
  samples with their licence, the artist, ISRC, ISWC and the copyright line. Texts lie on one line of at most 300 bytes. `check_credits`
  refuses a file that breaks this. Shares that do not add up are allowed and only said. `session/credits.blood` changes all at once, as one undo step.
- Names are private. `export_tracks` and `make_template` leave the credits out. "Save a copy" keeps them, as it may be the only copy, unless
  `in_copies` is unticked (`app_credits_leave`). A page to listen shows people, artist and copyright only with its own tick. Backups, the copies in a folder and the copy that
  the page offers after a failure hold the whole song. A new way out of the computer must do the same. Exported sound gets the artist, those who wrote and the ISRC as tags,
  the ISRC only for the whole song and not for a video.
- `web/credits.js` (request `383`) has the panel and makes the sheet. Typed names are kept in the browser's local storage and nowhere else.

## Notes from another track in `session`

`Track.layer` (`session/layers.blood`) names the track whose notes this one plays besides its own, with limits for key and strength and a
transposition. The follower gets what leaves the source's effects on notes, then come the limits, then its own effects on notes.

- Only the plan knows of it: `note_rows` writes the notes of the source again for the follower, so the engine has no notion of layers.
  Code that reads which notes a track plays must take them from there or from the plan, not from the clips of the track.
- Chance must fall the same way in both, so the copied word of a pitch keeps the odds. Where one track of a set of layers needs its chances
  decided in the plan, because of a plugin, a hardware synth or effects on notes, all of them do.
- `plugin_cells` lists the cells that a plugin on a layer gets this way, too, so its sound for a cell is made like that of a cell of its own.
- MIDI and DAWproject files write what a layer plays on its own track (`app/midi.blood`, `app/dawproject.blood`). Sheet music writes the
  source only and says so (`layers_not_written`).
- A frozen layer plays live while there is something to play it with: `layers_at_hand` in `app` decides and `wake_for` has the plan do it.
  One with a plugin keeps its frozen sound in the plan. If the plugin is the instrument, the companion plays the hand. If it is an effect,
  the plan has the built-in instrument beside the frozen sound, without any effects.
- `prune_layers` in `finish` clears links to tracks that are gone. Circles are refused by `set_layer`, and a file with one does not load.
- A follower without a cell in a row of the launcher gets one in the plan, with an id from `LAYER_CELL` on. `layer_cells` names them for a cell that is
  launched by itself. They are not in the project.

A track without an instrument whose notes others play counts as one that plays notes: ask `Session.plays_notes`, not for its instrument,
before notes are recorded, drawn or played by hand on it.

### Layered sounds

`app/layered_sounds.blood` puts two or more instruments on the notes of a track. The ready ones are in `catalog/layered_sounds.blood`, by the
names of factory sounds; `SoundOf.Factory` with the kind `LAYERED_KIND` and a place names one. An own sound is a layered one if it has
`layers`: a part with name, volume, pan and limits for each of its devices.

- It makes what "Add a layer" makes: a group with the track that has the notes and a follower for each other part. One that divides the keyboard leaves
  the track with the notes without an instrument, because limits count only for what a track takes from another one.
- The volume of a part is that of its track, times the fader of the track with the notes. The group has `level`, which brings the whole to the
  level of the other sounds. `node tools/sound_levels.mjs --only layered` measures it, and the number is changed by hand.
- Nothing in a song says where its layers came from. `found_layers` recognises them by names, kinds of instruments and limits, and needs all
  parts or the name of the group. The next layered sound deletes those that hold no more than a sound brings (`has_own_things`): one with clips, cells,
  effects, automation, sends or something that depends on it stays, and a notice names it. Changed settings or faders are asked about.
- `move_divide` moves the limits on both sides of the place where the keyboard divides, as one undo step.

## Key of the song in `session`

- `Project.key` is a tonic and a place in `SONG_SCALES`, whose order must not change because files hold the number. No note
  depends on it. `set_song_key` sets it, and `likely_keys` suggests three from the notes, without the drum tracks.
- `move_to_key(from, to)` moves the notes of clips and cells but those of drum tracks, with note effects that keep to the old
  key. A list that several clips share stays shared. `notes_to_move` counts beforehand.
- In `app`, `start_in_key` gives the key to Ideas, the note editor, "Correct pitch…" and the built-in loops, when the key of the
  song changes and when a song is opened. In between, each keeps its own choice. `Model.song_key_text` gives the key in words.

## Automation in `session`

- `Track.lanes` and `Project.main_lanes` hold at most one `Lane` for each control: volume and pan of a track, group or
  return, the volume of the main track, the level of a send, and every setting of a device in `catalog/`. Calls name one by a
  `Control`: the track (0 for the main track), the target (0 for the track itself, or its device or send) and the parameter.
  `control_range` says what values it takes. A plugin takes any number
  from 0 to 1 for any setting, because only the plugin knows which it has. `Lane.name` keeps what it calls the setting.
- A point has a beat and a value. The value runs straight between points, unless the first one has a `bend`, and holds before the
  first and after the last.
- A `bend` b from −1 to 1 makes the line a piece of an exponential curve: after a part t of its time it has gone
  (e^(12bt) − 1) / (e^(12b) − 1) of its way (`session/bends.blood`). A part of such a line is one too, with its share of the bend,
  so every edit that cuts a line keeps its course (`cut_bends`), and `bend_without` says whether a point can go again.
  A file has `bend` only where it is not 0. The engine knows none: `heard_lanes` puts at most 16 straight pieces in place of a
  bend, within a 400th of its height, and an edit whose pieces would take a plan over 100,000 points is refused.
  The points of level lines and of the wheels under notes bend the same way: `heard_line` and `placed_turns` make the straight pieces,
  so plans, exports, MIDI files and hardware get those. `cell_line` does it for a line over a cell and leaves
  out the points that matter least if there are more than the engine takes. The curves of single notes have no `bend`.
  Two points on a beat are a jump; of more, the first and the last stay. While a lane exists its control's stored value is
  kept but not used. A lane never is empty: it comes with its first point and goes with its last.
- `set_lane_points` replaces a whole lane. `add_point`, `move_points` and `delete_points` name points by their place in it; a
  moved point removes those it passes, so a drag uses `restart` as clips do. `draw_points` thins a stroke drawn by hand to a
  share of the range. `clear_lane_range` and `move_lane_range` work on a range of time and leave the curve outside it alone.
- A copied track or effect brings its lanes, which name the new ids. Lanes go with their device or send. `ripple` moves
  automation with the bars.
- `session/part_order.blood`: `song_parts` lists the named parts and `order_parts` puts them in another order, as `ripple` moves time.
  Parts that stay side by side move as one piece. Everywhere else clips are cut at the border and get a fade of 10 ms. A video stays.
- `session/fit_length.blood`: `fit_ways` proposes which bars play for a song of so many seconds, and `fit_length` moves them with the code of
  `order_parts`, changes the tempo by at most 3% and lets the volume of the main track end at 0 where the song does. A song whose main track
  ends so (`silent_from`) has exactly that length when the mix of the whole song is exported (`ends` in the settings).
- `session/carry.blood` takes automation along when clips are moved, copied, pasted, repeated or deleted. A trim takes away what lies
  under the piece that it cuts off, and a split changes nothing. It takes the curve
  under them from the project before the edit, lays it over the lanes at the new place, and adds points at the edges only
  where they change something. On another track a lane goes to the control with the same role: volume, pan, the send to the
  same return, or the device of the same kind and number. `take_left_behind` says once that some found none.
  `set_carries(false)` leaves lanes in place. That is a setting of the person, which loading, resetting and undo keep.
- `hold(control, value)` makes the plan leave out a lane and send this value instead, until `let_go`. Only the first call and
  `let_go` need a whole plan. Neither is saved or undone. `write_moves` writes what a hand did over a lane, after
  `thin_moves` has left out what nobody would hear. Writes of one `pass` in a row share one undo step.
- Up to 2,048 lanes and 100,000 points. In the undo history eight points count as one clip.

## Named parts of a song in `session`

- `Project.markers` holds where the parts begin, in order, at most 1,000 and one to a beat. A marker has an id from the
  sequence of the tracks and clips, a beat, a name and a track colour. A part lasts until the next marker.
- `add_marker`, `rename_marker`, `move_marker`, `set_marker_colour` and `delete_marker` are one undo step each. `ripple` moves
  markers with the bars: removed time takes its markers along and repeated time brings copies. Moving clips does not.
- `remove_beside` closes a gap on all tracks but some, which keep their clips and automation, as does the main track. Markers and lyrics move with the
  others; the loop, chords, the video and the tempo stay. It refuses a gap with a change of tempo behind it. `app/run_on.blood` offers it after a
  cut through everything: it takes that back with `undo` and calls `remove_beside`. Tracks marked by hand are kept with the kept views, under an
  empty name (`app_track_views`).
- `app/parts.blood` draws the names on the ruler, where they take the place of the numbers under them, and holds their menus
  and commands. The interface says "part", because "start marker" already means something else. `near_sentence` finds where speech begins in the
  peaks of the recordings, for parts that do not go by bars.

## Stretched clips in `session`

- Version 91 adds `stretch_mode` to clips, audio cells and cached renders. Full (0) is the existing sound and the default for
  older songs. Drums (1) uses the splicer, Voice (2) shifts a monophonic line with the tuner before stretching it, and
  Tape (3) plays the source at its new speed without a render; where the tempo changes it is always played in pieces. Cached audio must match the mode too.

- An audio clip with a `tempo`, that of its audio, follows the song: it lasts `dur * tempo / 60` beats and plays at
  `Clip.speed`, the song's tempo divided by its own. `pitch` is in semitones. A tempo change that would take the speed of a
  clip outside 0.25 to 4 is refused, and such a file too. `set_clip_tempo` and `set_clip_pitch` set them. Nothing cuts a clip
  where the tempo changes; those that versions before 80 cut stay cut.
- Where the tempo changes under a clip, `session/course.blood` works out its way: a `Tempo` counted in the recording, in which a second takes
  the place of a beat and 60 is its own speed. The stretched audio keeps the way it was made for (`Stretch.course`, saved since version 80)
  and lies on the time of the song, so the plan plays it at speed 1. Any clip whose part of the recording goes the same way within
  0.01 ms uses it, so trims, splits, fades and level lines need nothing new. `Stretch.map` is the way as pairs of seconds in the
  recording and in the result, at most 0.1 ms off. `app_stretch_map` hands it to the host.
- Until that audio is there, such a clip is several clips in the plan, each at the speed that keeps it in place within 1 ms, with blends
  of 2 ms. Where they do not fit into the plan it is one clip at an even speed. Its fades are then part of the level lines.
- The host makes the stretched audio and keeps it under an id from the sequence of the samples. Of a sample over 30 seconds it
  makes only a part (`Stretch.part`, with `from` and `dur`): what the clips play with 2 seconds of room, in steps of 8 seconds,
  and parts that meet become one. Clips that need the same sample, speed and pitch share one that holds them all. It is saved as
  `renders` (parts from version 55 on) and not undone. `stretches` lists what there is: the host keeps the audio of those ids and
  may throw away the rest.
- `next_stretches(beat, most)` says what to make now and how many seconds from `beat` each is needed: clips that are heard before
  those on silent tracks, the next first. The host asks after every change and when the playhead jumps. After the first `most` it
  lists what was begun and is still needed; what is not listed is to be thrown away. Only a practice gesture
  requests new audio, so that tempo changes keep the pitch. The song saves without these temporary renders, and
  closing practice drops them along with the temporary tempo, loop and mix.
- What a person changes beside a practice gesture, in the mixer or with a controller, stays when it ends, as a step of its own:
  `Model.lasting` in `app/practice.blood` makes such an edit first in the song (`step_beside`) and then in what practice shows
  (`step_back`). `begin_beside` and `commit_beside` make one step of a fader's way. Without practice they are `begin` and `commit`.
  `start_stretch` lets a clip play audio that is not complete, unless other audio of its pitch stands in. `end_stretch` hands
  the result in, with 0 frames if it failed; that one is not tried again until the project is loaded or `drop_stretch` is called.
  `drop_stretch` is also for audio that is no longer in storage.
- Until its audio is ready a clip plays, in time, the audio of the same pitch nearest in speed, its sample included, or else its sample.
  `clip_waits` tells. Audio that no clip needs or plays instead goes when an edit or gesture ends. A project holds up to 1,000.
- `web/stretches.js` does the host's part. Each piece of audio has a worker (`web/stretch-worker.js`) with its own `stretch.wasm`,
  which gets the recording in steps of 65,536 frames. The next step always goes to what would first be heard unstretched, so all
  stems at the playhead get on together. One processor core stays free, and half of them while the song plays.
- A result over 15 seconds goes to the engine as soon as its first piece is there, filled up with the recording at another speed,
  and `audio.patch` replaces that piece by piece. Made without a jump of the playhead it is, bit for bit, what `bl_stretch` makes
  at once. After a jump of more than 15 seconds the work goes on there, and the pieces meet in a blend of 30 ms.
- The host sends audio to the engine, says `app_stretch_done` and only then stores it, because a save forgets audio that the
  project does not name. An export waits until no clip that is heard is missing, one of single tracks for all clips. Project files leave
  stretched audio out.
- An export is the song at one moment. `web/main.js` first waits (`songReady`), then reads the plan, the saved song, the settings and the
  picture without waiting in between, and borrows the audio (`songAudio`). Until `done()`, `store.borrow` keeps recordings that a save would
  forget, and `borrow` of `web/plugin-tracks.js` makes a track that changes get a new sound. A new export must do the same.
- When the engine has no room for a sample, `web/audio.js` drops those that the newest whole plan does not use and tries once more.
- A cell of the launcher has `tempo` and `pitch` too. One that repeats needs its window as a loop: `Stretch.from` and `dur` name
  it, and `web/stretch-loop.js` stretches it with itself before and after and blends the last 20 ms into what comes before its
  beginning. Clips inside that window play the loop too, so a captured performance needs nothing new. A cell that plays once
  needs the whole sample, like a clip. Saved files have both from version 18 on. `set_cell_tempo` and `set_cell_pitch` set them.
- Tracks sent as a file arrive without their stretched audio.

## Clip launcher in `session`

- `Project.rows` holds up to 64 rows in order. `Project.cells` holds at most one cell for each row and ordinary track, and
  calls name a cell by those two ids. No cell means that the row leaves the track alone. A cell without a clip is an explicit Stop.
- A rule in `then` names the row it jumps to by its place, from `JUMP_ROW` on. `reorder_row`, `copy_row` and `delete_row` call
  `aim_jumps`, so that it still finds that row; a jump to a deleted row becomes `STAY`.
- A cell's clip is a window on a sample, in seconds, with gain and fades. It repeats, or stops at its end with `once`. It has
  an id of its own: a move keeps it and a copy gets a new one.
- A cell of notes has `tempo` 60, as a note clip does, and its window counts in beats. `sample` names a list of notes, shared
  with the clips it was copied to or from until one of them is edited. `clip_notes` and `set_clip_notes` take the id of a
  cell's clip too, `set_cell_notes` makes one, and `add_cell_clip` copies a cell into the song. The limits on notes count
  clips and cells together. Saved files have `tempo` in a cell from version 15 on.
- A window lasts at least 20 ms and a sixteenth of a beat, as in `launch/`. A tempo at which a cell would be shorter is refused.
- Clips in cells count towards the 10,000 clips of a project. Deleting or copying a track includes its column, and a sample
  that a cell uses, now or in the undo history, cannot be dropped.
- `rename_cell` gives a cell a name of its own and `set_cell_window` another part of its recording or notes; copies to and from
  the song keep both. `app/cell_details.blood` counts that part in beats: of the clip's tempo, or the song's if it has none.
- What is playing is not part of the project. The plan holds the cells, without those of a track being recorded.
- `capture(spans)` puts a performance into the song as one undo step. A span is a track, two beats and a cell's clip or none
  for silence. It clears that stretch and repeats the clip in it, each time measured from the launch with the exact length
  of the window, as the engine does. It is refused as a whole if a span is bad or the clips do not fit.

## `engine.wasm`

Slices cross as pointer and length; the host allocates with the built-in `blood_alloc(bytes, 16)` and frees with
`blood_free(ptr, bytes)`. Handles are `u64`
(BigInt in JavaScript); 0 is never valid.

```
bl_open(sample_rate: f32) -> u64                 0 if the rate is not in 8000..=192000
bl_close(h) -> bool
bl_room_step(h) -> bool                         prepare part of a room, true while more work remains
bl_warm_step(h) -> bool                         let a copy of an effect or instrument of the song run a little, true while more work remains
bl_plan(h, words: [f64]) -> u32                  0 accepted, otherwise an error code; the old plan stays
bl_sample_begin(h, id: u32, channels: u32, frames: u32) -> bool     channels 1 or 2, silent until written
bl_sample_write(h, id: u32, channel: u32, at: u32, data: [f32]) -> bool
bl_sample_begin_paged(h, id: u32, channels: u32, frames: u32, piece_frames: u32) -> bool     a long recording in pieces; a missing one is silent
bl_sample_write_piece(h, id: u32, channel: u32, piece: u32, at: u32, data: [f32]) -> bool
bl_sample_piece_ready(h, id: u32, piece: u32) -> bool      it sounds from here on, and fades in if the clip was already waiting
bl_sample_drop_piece(h, id: u32, piece: u32) -> bool
bl_sample_missed(h) -> bool                      whether a clip of the plan was silent for lack of a piece
bl_sample_drop(h, id: u32) -> bool
bl_sample_release(h, id: u32) -> bool            drops it unless it still sounds: false then, and the host asks again
bl_play(h, at_s: f64) -> bool
bl_stop(h) -> bool
bl_seek(h, at_s: f64) -> bool                    keeps playing if it was
bl_render(h, mut left: [f32], mut right: [f32]) -> u32              frames written (equal lengths, up to 4096)
bl_position(h) -> f64                            seconds; what is heard, so bl_latency behind the timeline
bl_playing(h) -> bool
bl_count_in(h, at_s: f64, beats: f64) -> u32     frames until playback starts at at_s, 0 on failure; without beats it starts after one frame
bl_launch(h, seq: u32, action: u32, id: u32, expected: u32, grid: u32, at_s: f64, mut out: [f64]) -> u32    0 accepted, see below
bl_launches(h, mut out: [f64]) -> u32            what each track plays and waits for, 0 while all follow the song
bl_switches(h, mut out: [f64]) -> u32            tempo of a row or 0, then the switches that came by themselves; see below
bl_played(h, track: u32, left: [f32], right: [f32]) -> bool     the next block of an instrument that the companion plays by hand
bl_wheels(h, track: u32, bend: f64, modulation: f64, pressure: f64) -> bool     live pitch bend from −1 to 1, vibrato depth and pressure from 0 to 1
bl_express(h, track: u32, key: u32, bend: f64, brightness: f64, pressure: f64) -> bool     the finger on one key: −48 to 48 semitones, −1 to 1, 0 to 1
bl_pedal(h, track: u32, value: f64) -> bool     the sustain pedal from 0 to 1, for the sounds an SFZ instrument has for it; it holds no notes
bl_live(h, track: u32, key: u32, velocity: f64, on: bool) -> bool     starts or ends a note played by hand, see below
bl_note_effects(h, words: [f64], mut out: [f64]) -> u32     the effects on notes for keys played by hand; the number of keys to end, 4294967295 if refused
bl_note_key(h, key: u32, velocity: f64, on: bool) -> bool   a key for those effects
bl_note_keys(h, frames: u32, mut out: [f64]) -> u32         what comes out in the next frames, as pairs of key and velocity, 0 for an end
bl_held_notes(h, place: u32, mut out: [f64]) -> bool   what the Hold at this place of the chosen set plays: 128 keys as 0, 1 under a finger or 2 held, and its bass note or −1
bl_let_held_go(h, place: u32, key: u32) -> bool   has that Hold end a key with the next block, its bass for 128, all for 129
bl_repeat(h, step: f64) -> bool                  has held keys strike every `step` beats, 1/32 to 4, or 0 for not any more; see below
bl_repeat_key(h, key: u32, velocity: f64, on: bool) -> bool   holds such a key or lets go of it; true if a hit of it has to end now
bl_repeat_press(h, key: u32, pressure: f64) -> bool   how hard it is pressed, for its next hits
bl_repeat_hits(h, frames: u32, mut out: [f64]) -> u32   what they do in the next frames, as rows of frame, key and velocity, 0 for an end; once before each `bl_render`
bl_hand(h, index: u32) -> bool                   which of 16 sets of effects on notes `bl_note_effects`, `bl_note_key` and `bl_note_keys` work on; 0 is that of the played track
bl_hand_waits(h) -> bool                         whether the effects of the chosen set may still make notes without another key, as an echo does
bl_live_at(h, frame: u32, track: u32, key: u32, velocity: f64, on: bool) -> bool   `bl_live` from a frame of the next `bl_render` on, in order of time
bl_outlet(h, number: u32, source: u32, place: u32, later: u32) -> bool   hands out the sound of a track, or of Main for 0, beside the mix: place 0 off, 1 before its level, 2 after it; `later` frames after it is heard
bl_outlet_read(h, number: u32, mut left: [f32], mut right: [f32]) -> bool   what it gave in the last `bl_render`, of the same length; silence and false if it is off
bl_hear(h, input: u32, track: u32) -> bool       sends an input (0 to 63) through a track, 0 for nowhere, as at first
bl_input(h, input: u32, left: [f32], right: [f32]) -> bool   that input for the next render; false while no track hears it
bl_outside(h, device: u32, frames: u32, on: bool) -> bool   how late sound comes back to a plugin of a group, a return or the main track
bl_outside_give(h, device: u32, left: [f32], right: [f32]) -> bool   what came back, for the next render
bl_outside_take(h, device: u32, mut left: [f32], mut right: [f32]) -> f64   what left in the last render, and its place in the song, or -1
bl_mixes_live(h) -> bool                        whether cells or live notes have taken the place of the stand-ins
bl_click(h, level: f64, sound: u32, parts: u32, song: bool) -> bool   how the metronome sounds, from the next click on
bl_second(h, what: u32, marks: [u32]) -> bool   opens a second output: 0 off, 1 the metronome and the tracks and cells with these ids, 2 Main with them; Main has none of them
bl_second_read(h, mut left: [f32], mut right: [f32]) -> bool   what it had in the last `bl_render`, of the same length; silence and false if it is off
bl_skip_late(h, on: bool) -> bool                whole plans from now on leave out effects whose delay is felt
bl_latency(h) -> u32                             frames from timeline to output, for the newest plan
bl_meters(h, mut out: [f32]) -> u32              peaks since the last call: master L, R, then L, R per plan track
bl_measure(h, on: bool) -> bool                  measures the main track, from nothing if it already did, or stops
bl_watch(h, device: u32) -> bool                 measures what one effect does, sample heads or Patchwork boxes, from nothing, or none for 0
bl_watched(h, mut out: [f32]) -> u32             what it did since the last call; 0 when not watching
bl_view(h, sources: [u32]) -> bool               measures up to two tracks after their level, 0 for Main, and no others; one that stays goes on
bl_viewed(h, number: u32, mut out: [f32]) -> u32  what one of them sounds like, 645 numbers; 0 without it
bl_cuts(h, mut out: [f64]) -> u32                most each effect turned down since the last call: id and dB in pairs; the values needed
bl_let_loops(h) -> bool                          loopers in later plans get memory and heed their pedals; an export never calls it
bl_loops(h, mut out: [f64]) -> u32               six numbers for each looper with memory; the values needed
bl_loop_read(h, device: u32, at: u32, mut left: [f32], mut right: [f32]) -> u32    part of a loop from a frame on; the frames of one round, 0 without one
bl_loop_press(h, device: u32, which: u32) -> bool    presses a looper past its settings: a pedal 0 to 3, or 4 for Redo
bl_loop_out(h, mut place: [u32], mut sound: [f32]) -> bool    a page of 2,048 samples that has to leave, and in `place` its device and key; false if all may stay
bl_loop_wants(h, mut place: [u32]) -> bool       the page that has to come back
bl_loop_in(h, device: u32, key: u32, sound: [f32]) -> bool    brings it; empty if it is lost, and then that layer and those beyond it cannot be reached
bl_loop_layers(h, device: u32, mut out: [f64]) -> bool    frames, layers, a number that changes with them, half speed, backwards; false while a layer is added or changed
bl_loop_page(h, device: u32, back: u32, part: u32, mut sound: [f32]) -> u32    1,024 frames as they were some layers ago: 0 none, 1 like one layer later, 2 written, 3 more than its key if the host has it
bl_measure_audio(h, left: [f32], right: [f32]) -> bool    up to 4096 frames that do not come from the timeline
bl_measured(h, mut out: [f32]) -> u32            the measurements; 0 when not measuring
bl_demo_sample(index: u32, bpm: f32, sample_rate: f32, mut left: [f32], mut right: [f32]) -> u32
bl_sound(id: [u8], bpm: f64, semitones: i32, sample_rate: f32, mut left: [f32], mut right: [f32]) -> u32
bl_warp(map: [f64], semitones: f64, sample_rate: f32, left: [f32], right: [f32], mut out_l: [f32], mut out_r: [f32]) -> u32
bl_stretch(sample_rate: f32, speed: f64, semitones: f64, left: [f32], right: [f32], mut out_l: [f32], mut out_r: [f32]) -> u32
bl_tempo(left: [f32], right: [f32], sample_rate: f32) -> f64       beats per minute, 0 if there is no clear tempo
bl_flac_open(rate: u32, channels: u32, bits: u32) -> u64           streaming FLAC encoder (16 or 24 bits), 0 on failure
bl_flac_write(h, samples: [i32]) -> bool                           interleaved signed samples; appends finished blocks
bl_flac_finish(h) -> bool                                          flushes final block and prepares the 42-byte header
bl_flac_take(h, mut out: [u8]) -> u32                              bytes waiting; copies and clears only if `out` holds them
bl_flac_take_sizes(h, mut out: [u32]) -> u32                       frame byte lengths waiting; copies and clears only if `out` holds them
bl_flac_header(h, mut out: [u8]) -> u32                            42 once finished (0 before); writes only if `out` holds it
bl_flac_close(h) -> bool
bl_flac_dec_open() -> u64                                          streaming FLAC decoder; non-zero handle
bl_flac_dec_push(h, data: [u8]) -> bool                            feeds FLAC bytes when the decoder needs more input (up to 16 MB)
bl_flac_dec_finish(h) -> bool                                      marks end of input so trailing blocks and MD5 are checked
bl_flac_dec_step(h) -> u32                                         0 needs more input, 1 audio ready, 2 end (MD5 verified), 3 error
bl_flac_dec_info(h, mut out: [u32]) -> u32                         5 once STREAMINFO is read (`rate, channels, bits, frames_lo, frames_hi`)
bl_flac_dec_take(h, mut out: [i32]) -> u32                         interleaved signed samples waiting; copies and clears if `out` holds them
bl_flac_dec_close(h) -> bool
bl_flac_fdec_open(header: [u8]) -> u64                             frame-indexed FLAC decoder from a 42-byte header (16 or 24 bits), 0 on failure
bl_flac_fdec_frame_f32(h, packet: [u8], scale: u32, mut out: [f32]) -> i32   decodes one known-length frame to interleaved f32 (0 pow2, 1 asym), -1 on failure
bl_flac_fdec_from(h, frame: u32) -> bool                           goes on with that frame of the file; only before the first one is decoded
bl_flac_fdec_close(h) -> bool
bl_dither_open(rate: u32, bits: u32, mode: u32, seed: u64) -> u64  streaming `convert.Dither` (0 round, 1 triangular, 2 shaped)
bl_dither_process(h, left: [f32], right: [f32], mut out_l: [i32], mut out_r: [i32]) -> i32   clipped frames, -1 on failure
bl_dither_close(h) -> bool
bl_wave_open(header: [u8], file_size: u64) -> u64                   opens WAV/RF64/BW64/AIFF/AIFC (whole or prefix), 0 on failure
bl_wave_info(h, mut out: [f64]) -> u32                              [container, rate, ch, bits, offset, frames, tempo, recovered, time in seconds where it was recorded or -1]
bl_wave_decode(h, block: [u8], channel: u32, mut out: [f32]) -> u32 complete frames decoded from frame-aligned audio bytes
bl_wave_close(h) -> bool
bl_resample_open(in_rate: u32, out_rate: u32, frames: u64, ch: u32, quality: u32) -> u64  streaming resampler (0 export, 1 preview)
bl_resample_loop_open(in_rate: u32, out_rate: u32, frames: u64, out_frames: u64) -> u64  the same for a stereo loop, whose ends stay neighbours
bl_resample_out_frames(h) -> u64                                    total output frames, 0 on bad handle
bl_resample_next_frame(h) -> i64                                    next source frame for feed, -1 when only reading remains
bl_resample_feed(h, left: [f32], right: [f32]) -> u64               frames consumed starting at next frame
bl_resample_read(h, mut out_l: [f32], mut out_r: [f32]) -> u64      converted frames written
bl_resample_close(h) -> bool
```

`bl_demo_sample` synthesises the demo song's loops (0 drums, 1 bass, 2 chords, 3 lead) with the `audio` package. It returns
the frames needed and writes only if both slices are long enough. It needs no handle and runs in a
worker, like `bl_tempo`, which the page asks about imported audio without a tempo tag or filename hint.

`bl_sound` makes a built-in sound by its id. With an empty `left` it only returns the frames needed. Otherwise both slices must
hold exactly those, `right` none for a mono sound, or it returns 0. It needs no handle and runs in a worker: a loop of chords
takes one to four seconds.

`bl_warp` plays a recording along a map of time, at another pitch if asked. `map` holds pairs of seconds, in the recording
and in the result, from 0 and rising. It returns the frames needed, 0 if it refuses the map, and writes only if both outputs
hold exactly those. It needs no handle, allocates, and takes seconds for a long recording, so it runs in a worker.

`bl_stretch` does the same with a whole recording at one speed, 0.25 to 4, and up to 24 semitones up or down, with the
`stretch` package. For mono, `right` and `out_r` are empty.

Render steps end at multiples of 64 timeline frames, or sooner for a loop, jump or change of plan. Tracks and groups run
last to first, then returns, then the main track; a track with a key waits for the track it follows. Where returns feed
returns, each strip comes after all that reach it (`run_order`). The metronome comes after the main fader, so the main volume does not
change it.
Every path to a strip is delayed to match its latest input, and the metronome by the total, so effects with latency do not
put tracks out of time.
Lanes and motions wait in the same way: volume, pan and sends move with the sound that has been through the effects of their
strip, a setting with the sound that has been through the effects before it, and the main volume with the sound that has been
through everything (`lateness`, `Moment` in `engine/delays.blood`). Instruments take their lanes at once, because their
notes begin on time. A level that a motion follows is not delayed. After a stop lanes stay where the song was heard last.
Motions, and effects that go with the song's beat, go on from where they were, which is ahead of that by the delay.

What an effect moves by itself (an LFO without tempo, the taps of Width, chance, the windows of a spectrum) counts its own frames
from when its chain wakes. So that freezing a track with a late effect does not move that moment on other tracks, groups or Main:

- Nothing wakes a chain before the place where playback began has reached it (`lead_in` in `engine/pool.blood`). What comes
  sooner is only the lead-in of an effect that hears ahead, which a render does not have.
- When playback begins in the middle of a song, chains that hear other tracks (groups, returns, Main, those with a key) wake exactly then.
- Once nothing sounds any more after a stop, all effects that ran are reset, so each start from rest is like an export. A held cloud
  or spectrum stays. A start while effects still ring goes on with them, and freezing during playback moves nothing back.

The delay of a track is part of the same waiting: a later track gets a longer way to its outputs and returns, and for an
earlier one all others do (`way` and `due` in `engine/delays.blood`). So it holds in exports, stems and frozen tracks too.
A key moves with the track it is taken from. Where tracks have delays, ordinary tracks do as much of their waiting as they can
before their effects (`wait_first`). Audio input and plugins played by hand join after it, so nobody hears themselves late.
Notes played by hand on built-in instruments do wait, because the instrument plays the clips too. With an earlier track,
what it plays in that time before the song begins is cut from an export.

`engine/clicks.blood` makes the metronome's three sounds: 0 click, 1 wood, 2 beep. `level` of `bl_click` is linear beside the
usual one, `parts` counts the clicks in a beat, and without `song` only a count-in has them. The app keeps the choices
(`app/metronome.blood`, drawn in `app/metronome_look.blood`), sends `194` when they or the start or end of a take change what the engine should do, and the page then
reads `app_clicks`, keeps it as the setting `clicks` and tells the engine. Pointing at a sound sends `198` with 0, 1 or 2, and the page plays one click of it. None of it is in the project or a plan.

During a count-in `bl_playing` is true, `bl_position` stays at the requested time, and the beat clicks even with the
metronome off. Its bars are those of the place where the song will start, so `beats` can be 3.5; the page takes quarters of a beat.
The worklet receives `{ type: 'count', at, beats, seq }` and answers `{ type: 'count', seq, frame, latency }`,
where `frame` is `currentFrame` plus the wait, or −1 for a request that failed or was replaced before it was handled.

A key is taken before the fader, so a muted track, or one silenced by a solo, still controls the effect and keeps running.
Delay compensation brings the key in time with the sound it controls. If the key comes later, the track holds its own
sound back. A device before a plugin on the same track hears its key too: `add_keys` puts the other track into the plan of the plugin,
unheard. Only for a launcher cell it follows its own sound (a vocoder does nothing), because the cell is rendered alone.
The ducker, the grain cloud and the step effect take the beat of the sound that reaches them, also when that is late.
What chance decides about a grain comes from the place in the song where it starts. A cloud that is frozen before there was any
sound records four seconds first, live and in an export. A stop silences a frozen cloud and keeps the moment it caught.
A vowel held by the vocoder fades after a stop and is gone at the next start.

### Playing by hand

`bl_live` starts a note on a track, by its id, in the next block, or ends it. It is false for bad values and for a track
that is unknown, silent (muted, or another is soloed) or without an instrument. The note goes through the effects and the
fader of its track, playing or stopped. In a stopped song it starts the same tail as a stop does, whose time limit counts from
the last key that was let go.

- A key has a hand and a written note as holders. It sounds until both have let go; a new start on it sounds again.
- Held keys go on through a start, a seek, a loop and a stop. A second stop, a mute, another recording or another
  instrument ends them.
- Exports use an engine of their own, so they never hold a live note.

A note also plays the effects that take the notes of its track, and for these it counts on tracks that are muted or have no
instrument in the engine. The page sends the notes of synths outside the computer with `lead`, and those of the companion go to both.

### Notes that play an effect

`engine/leads.blood` writes down what a track plays when its notes leave the timeline: those of the song, of cells and by hand.
They reach the effect when the sound of the same moment gets there, with the latency of the effects before it and the delays of
both tracks, and split the block there. So they are on their exact frame with any block size, also round a loop. The notes come
with the pitch that they have at their start, tuned as the song is, and with their strength; later bends do not count. `Device.play_keys` hands the effect up to 16
keys, the newest last. Resonators tune the six newest and set their levels by the strength. Filter moves its cutoff by the
newest, as far as that is from middle C. Pitch and harmony moves its voices to the two newest, at most two octaves from the sung note.

In `session` the track is `Device.key`, as for a sidechain, so deleted tracks, copies and circles are treated the same, and
`Device.played` (since version 108) says whether it is the chords instead and whether the last notes go on. Only ordinary tracks can
be the source. A track that plays its frozen sound, or the sound of a plugin, keeps its notes in the plan if an effect needs them.

When the speakers play a sound is asked only from `web/output-time.js`, never from `outputLatency` or
`getOutputTimestamp` of the AudioContext: Firefox on Linux can freeze the page for good on that question while sound plays.

### Fingers that bend their own note

`web/mpe.js` knows which channels of a keyboard are fingers: those of a zone that it announces with registered parameter 6, or all
of them once two channels have each sent a bend and controller 74 before their note. `setFingers` turns that off or always on; request `260`
has the choice from the panel. A finger bends its note by up to 48 semitones, or what registered parameter 0 says. The worklet gets
`{ type: 'express', track, key, bend, brightness, pressure }` for `bl_express`, and a take gets `app_take_finger`. Where `app_live_fingers`
is false, the instrument has one pitch for all keys, and the wheels follow what all fingers have in common (`inCommon`).
[The design](design/note-expression.md) has the reasons and the limits.

`catalog.bends_each` says which instruments follow a finger; the app and the engine both ask it. An instrument with a setting for
pressure follows that, and the Sampler takes it as vibrato. In the others `Finger.push` adds slide and pressure up, from −1 to 1:

| Instrument | What it moves |
|---|---|
| Winds, Accordion | the breath or the air, towards all or none |
| Voices | the vowel, towards U or A |
| Drone, Harmonics | the setting for brightness, towards its ends |
| Electric piano | the colour of the pickup |
| Kick maker | the drive |
| Strings, Struck, Chip, Grains, Piano | the overtones of the voice, up to 9 dB either way (`strings/shine.blood`; its own in `granular/`) |

The voices of a `Note` read their own `Touched`. Instruments that keep their own voices get theirs from `Fingers`, by key, with `touch`,
on the same eight-frame clock. A finger at rest leaves every sample as it was.

`web/live-play.js` joins `web/note-input.js` to that. It is made before the UI host, so a key that is a note never becomes a
shortcut. The app names the track after each step (`app_live_track`), and a change ends the notes that are held. Every note
passes `onNote` once, with its track and its time on the audio clock. The sustain pedal holds notes there.
The page sends the effects on notes of that track (`app_note_effects`) as `{ type: 'noteEffects', track, words }` when they change.
Its keys then go through `bl_note_key` and `bl_note_keys`, block by block, before they reach `bl_live` or the companion. `bl_note_effects`
takes for each effect its kind, the number of settings and the settings, then the number of its lanes, and for each lane the
setting, the number of points and a beat and a value for each. It keeps held keys while only settings change, and otherwise names those that have to end. `out` needs room for 2,048 numbers.
Other tracks that play the notes of that track come as `{ type: 'layers', track, words, chains }`. `words` is from `app_layers`: for each its id, lowest and highest
key, softest and loudest strength from 1 to 127, and the semitones to add. The worklet starts them in the same block, and `web/layers.js` remembers
what each held key started. `chains` has the layers with effects on notes of their own, from `app_layer_chain`: the track, the words of its
effects and the layers behind them. `web/layer-chains.js` runs each through a hand of its own: `bl_hand` chooses which of 16 hands
`bl_note_effects`, `bl_note_key` and `bl_note_keys` work on, and 0, the hand of the played track, is chosen again after each use.
The page itself plays layers on hardware synths, and all layers of a hardware synth. It hears of keys that such effects
made for one as `{ type: 'layerKey', track, pitch, velocity, on }`.

`web/midi-in.js` keeps three settings for each device in the settings of the person, under `midiDevices`, for at most 32 devices: how
strength answers, a pedal that is turned round, and a channel that is left out. `note-input.js` asks it for the bytes that count before
it plays them. Pads and learned controls get them as they came. A device lets go of all it holds before one of its settings changes. Request
`332` opens (1) and closes (0) the view of `app/midi_in_view.blood`, and only then the messages also go to the app, gathered for 40 ms. Larger
numbers change a setting: 1000 times the place of the device, from 1, and 0 to 2 for the curve, 10 or 11 for the pedal as it comes or
turned, 20 for no channel left out or 21 to 36 for that channel.

Held keys can repeat (`engine/repeat.blood`, `app/repeat.blood`). Request `253` gives the beats between two hits, 0 for off. Then
`live-play.js` sends keys as `{ type: 'repeatKey' }` in place of `live`, and pressure as the strength of the pads it belongs to
in place of the wheel. Of a finger that is told apart, only the pressure counts then. Before each block the worklet asks `bl_repeat_hits`, which follows the tempo map, the loop, a count-in and a jump, and
passes the hits on to `bl_live_at`, the effects on notes or the companion. While the song plays, hits lie on multiples of the step from beat 0; otherwise they
count from the first key. Behind effects on notes they begin with their block. The worklet tells the page each hit as
`{ type: 'hits', track, hits }` with the time at which it is heard. From there it goes to a synth outside the computer and to
what is recorded.

The worklet forwards `{ type: 'live', track, pitch, velocity, on }`, `{ type: 'wheels', track, bend, modulation, pressure }` and
`{ type: 'pedal', track, value }`
in arrival order. MIDI pitch bend uses all 14 bits, with 8192 for centre. CC1 sets modulation.
CC2, a breath controller, counts as pressure. Pressure is that of the whole keyboard, or of the hardest key where a keyboard sends one for each (`web/note-input.js`). The most recent
keyboard to move each wheel owns it. Disconnecting that keyboard resets its controls. Losing focus or changing
tracks resets them all.

`bl_wheels` rejects non-finite and out-of-range input without changing any control. Live attacks share a
pitch offset per instrument. A move takes 10 ms on the eight-frame control clock. Bend covers the range of the track
either way, two semitones unless `Track.bend_range` says otherwise (`Session.set_bend_range`; a layer has that of its source). The engine takes
it from the plan, and a change of it takes 10 ms too. Zones of a sampled instrument with a range of their own keep it while the track has the usual one. Modulation adds a 5 Hz sine vibrato up to half a semitone deep. Existing phases, envelopes and
sample positions continue. What pressure does is a setting of the synth, the FM synth, the wavetable synth, Four sounds, Patchwork and the Bass line
(`catalog.pressure_setting`): vibrato half as deep as that of the wheel, a filter up to two octaves further open (the brightness of the FM synth), a level up to
6 dB higher, or nothing. The winds and Accordion take it as more air.
The String section takes the modulation wheel and the pressure as a stronger bow, without vibrato.
The other instruments take it as vibrato, and drums ignore it. Without pressure every sample is as it was. Written attacks follow a second pair of
wheels, which the lanes with `what = 3` move in the same way. When the hand and the song hold one pitched key,
the latest attack sets the origin until either holder lets go. The remaining holder then controls that voice.
Drum hits keep their origin for their lifetime. The hand's wheels are transient and do not enter the plan.

A VST3 instrument plays through the companion instead, together with the plugins behind it on its track:

- `web/companion-worker.js` holds the connection to the companion, so a busy page never delays a note. The first key
  gives the worklet a port to that worker (`audio.playStream`), and later keys go straight to the worklet.
- `web/played-stream.js` asks for one block in each block and plays it a few blocks later. A late answer leaves a short
  gap and makes the delay one block longer; the next silence takes that back.
- Each layer with a plugin has a stream of its own (`join` in `web/plugin-tracks.js` opens them), for up to 16 tracks at once.
- `bl_played` adds that sound to the track where the instrument would be, before the effects of the engine, level, pan and
  sends. A stand-in on a group, a return or Main would hide what is played, so all is mixed live until playback starts again, with
  the plugins there as below.
- After a second of silence, ten seconds after the last key at most, the stream ends and the plugin goes back to
  processing ahead of playback. No stream ends while effects on notes may still make notes (`bl_hand_waits`).
- While the song plays, the lanes of these plugins go along at the place in the song where each block is heard. The page sends
  changed ones, and what a hand writes, with `audio.streamLanes`, also for plugins on groups.
- The wheels go along as moves of the settings `BEND`, `MODULATION` and `PRESSURE` (`web/played-stream.js`), in a straight line through each block.
  They rest again when the stream ends.
- During a take that adds notes to its track, the row of the instrument in `app_plugin_list` has `adds`, where the loop is in seconds. The
  stream is then open all the time and plays the notes of the song too (`PlayedStream.sing`), with what the take has added so far,
  as there is no time to process them ahead. A key that the hand and the song hold goes up with the last of them. Wheels that the
  song moves are not played, as the hand has them.

### Plugins while something plays live

The sound of plugins on groups, returns and the main track is made ahead of playback, so it lacks what a cell or a hand plays.
While one does (`bl_mixes_live`), these are mixed live, and what reaches such a plugin goes to the companion block by block.

- `arrange` in `web/plugin-tracks.js` decides. Neighbouring plugins share one way there and back (`placesOf`). The way takes a fixed
  number of blocks, what the browser asks for at once and 3 more, plus the delay of the plugins: 7 blocks or 19 ms in Chrome at 48 kHz.
  A group and the main track one after the other take twice that.
- `bl_outside` announces it, and the next whole plan holds back everything else as it does for an effect that looks ahead. A song with
  cells is held back from the start, so nothing moves when one starts. One without cells is held back from the first live
  note on, which leaves one short gap if the song plays. Songs without such plugins, or without the companion, are not held back.
- A cell gives the plugin to the stream as soon as it waits for its beat. When the cell starts, the stand-in fades out at each bus on the
  frame at which the sound of the cell gets there (`Bus.hold`), and back in the same way. Processing ahead of playback goes on
  after that.
- `BusStream` in `web/played-stream.js` gives the engine an answer only in the block it is meant for. Without one, the engine fades to the
  sound without the plugin, equally late, in 3 ms. It tries again after half a second in time, then after 1, 2, 4 and 8. Every
  third gap adds two blocks to the way, up to 24, and each time all is at rest takes two back, down to the usual number.
- Lanes of the plugins go along, read where the sound left the timeline.

### Chord pads

`app/chord_pads.blood` has the panel: twelve pads with the seven chords of the song's key (`session.key_chords`) and five borrowed ones.
A pad's kind, order, width and bass, and the way to play, belong to the panel and not to the project. Without a key in the song, the pads keep
the likeliest one of when the panel opened.

`web/chord-pads.js` plays them, inside `web/live-play.js`. Request 294 opens or closes the pads for the number keys and for MIDI keyboards, whose
white keys are the chords of the key and black ones the borrowed chords. Request 295 is the pointer: the number of a pad from 1 holds it,
0 lets go, and 100 more plays it for a moment. All of these ask `app_chord_pad` for the keys and send ordinary played notes, so the
recorder, "Keep what I just played", step entry and the effects on notes know nothing of pads. What holds a pad remembers the keys it began, and ends
those. A rhythm starts chords on the beats that are heard, so a recording has them on the grid.

### Game controllers

`app/gamepad.blood` has the panel with the picture and decides which keys a button plays. `web/gamepad.js` reads the controller once for each
picture, but only while `app_gamepad_wanted` says so and one is connected. It makes MIDI messages of it:

- Notes, bend and pressure go to `hear` in `web/note-input.js`, so from there on they are those of a MIDI keyboard. Letting go plays the
  keys that the button began, whatever the panel is set to by then.
- Each button is also a note on channel 16 of an input that `web/controllers.js` sees beside the MIDI devices. So buttons are learned, kept and
  forgotten like pads. This needs no permission for MIDI. Buttons that go down before the saved assignments are ready wait for them.
- A stick is learned there too: for a job, each way it can be pushed is a button of its own, the notes from 17 on. For a value, each axis
  is an endless knob, the controllers 0 to 3. What is learned no longer bends or turns anything else.
- The right stick sends steps of two endless knobs to a `createFollowKnobs` of its own, also parts of a step. `Model.followed` gives it at
  least two settings.

A second `createGamepad` reads another controller and shares what is learned. It is a player with a track of its own
from the start, which `app_gamepad_track` names. The app keeps the octave and the held buttons for each of the two, and the panel shows the one that was
touched last.

`createGamepadChoices` keeps the switches of the panel in the setting `gamepad`, as the number of `app_gamepad_choices` for each kind of
controller, which is the browser's name for it. The kind that was there last is used before a controller is seen, because the switch for playing
with the panel closed decides whether one is read at all. Whether the buttons are drums is kept apart for tracks with a kit and without.

### Several players

A MIDI input or game controller can have a track of its own (`app/players.blood`). `web/players.js` tells the app with `app_players` what is connected
and which tracks were chosen, reads with `app_player_tracks` what each plays, and makes a `createLivePlay` for each such track, beside the one for the
selected track. A message of a device goes to one of them. `createSharedKeys` keeps two players on one track from ending each other's notes.

- The setting `players` of the browser has `{ device, song, track, name }` for each device. In the song where it was chosen the number of
  the track counts, elsewhere its name. Request `922` asks the host to read `app_player_ties` and remember them. Nothing of it is in the project.
- A second device of one name gets " (2)" for as long as both are connected.
- `Model.rec.keys` is the first armed track with notes, for whoever has no track of their own. Others can be armed beside it only if they have a player
  (`notes_fit`), and are in `rec.more`. A take has a `Hand` for each. `app_note_tracks` names them, and the exports that take notes say for which one.
- `end_takes` gets the notes of the others too, so all is one undo step. A piece that comes back after a crash is one step for each track.
- Keys erase on the track that their keyboard plays. Request `446` with -1 takes back the last round of the one track, and -2 minus the round that of all.
- `web/last-played.js` keeps parts for each player. What sounded at the same time as the last part goes with it to `app_keep_played`.

### Playing on a surface

`app/play_surface.blood` draws rows of keys, each a fourth above the one below, in place of the piano in the panel for playing by hand. Its
settings belong to the panel and not to the project. `web/play-surface.js`, inside `web/live-play.js`, follows each finger, pen or the mouse
by itself, because the app knows only one pointer. It catches those that begin on the surface before the UI host sees them, and asks
`app_surface_at` what lies under them. The notes and moves go the way of a keyboard that tells its fingers apart (see "Fingers that bend their
own note"), so sound, takes and "Keep what I just played" know nothing of the surface. Modulation is the wheel of the track, moved by the finger
that went furthest.

A note ends when its finger is lifted, cancelled or leaves the surface, and does not come back. All end when the page loses the focus or is
hidden, when another track is chosen, and when `app_surface_keys`, which the page asks after each step, changes: the panel closed, or its keys moved.

### Hearing the input

`bl_input` gives the sound of an input to the next `bl_render`, which adds it to the track that `bl_hear` chose for that
input, before its effects. Several inputs can be heard at once, each through its track. So it goes through the effects, level, pan and sends, playing or stopped, in the same block. Turning it
on, off or to another track fades. A render without input is silent there, and nothing is heard twice. Exports have an
engine of their own and never hold the input.

The recorder's own node takes the input before any of this, so recordings stay dry. `web/audio.js` connects all channels of the
device to the engine's node (`connectInput`), and the worklet gets `{ type: 'hear', inputs }`, a list of `{ track, left, right }`
with channels from 0, and `{ type: 'skipLate', on }`. `web/heard-inputs.js` gives each of them an input number of the engine and
keeps the number until the sound has faded out. While it hears,
its reports carry `latency`. You hear yourself after the delay from playing a sound to having it recorded plus `bl_latency`.

`catalog.left_out` says which effects `bl_skip_late` leaves out, on every track, because all tracks wait for the
latest: each that is over 2 ms late, and the longest ones on a way through the song that is still over 5 ms late in all.
`Session.left_out` asks it with the same plan, so the app names just those. `catalog.delay_frames` has the delay of each kind. A Noise remover with **Quick** on has no delay and stays. `catalog.sets_delay` names that setting: a change of it needs a whole plan,
which makes the effect anew, and nothing can move it in a song. The page sends a whole plan after it. The app never changes it during a take, whose timing would move.

### Recording several inputs

One device is open at a time, with every channel the browser offers (`channelCount` up to 32), never mixed. So all inputs of a
take share one clock and one first frame. `app/armed.blood` keeps the armed tracks and the input of each, one channel or a
pair; `app_input_routes` tells the page. `startTake` gets the channels in use, and `app_take` a sample for each armed track.
Chrome offers two channels at most, and Firefox what the system gives it. When a track needs a channel that is not there, the
take does not start and the app says so. Eight channels for ten minutes are 922 MB, held once by the recorder and once by
the engine. The recorder lets go of its blocks channel by channel while it joins them, so there is never a second copy.

Firefox on Linux keeps what came from an input while the computer was too busy, and from then on all of it arrives later: measured
up to 180 ms, against which a measured delay does not help. So after a stall of more than 10 ms `freshen` in `web/recorder.js` closes the device and opens it again
half a second later, which asks nobody. Opened at once it kept the lag. Opening can itself stall the sound,
measured up to two seconds, so stalls count only after one second of sound. A recording under way is left alone, and what follows the stall in it is late.

Request `271` opens the microphone check for the armed track named by its argument, or shows how to arm one for 0.
It uses the same input and test sweeps as delay measurement. The ten seconds stay in memory for one playback and
never go to recovery storage. The dialog uses `app_run` for changes to the recording setup and the track.

### Recording the song itself

An armed track can record Main, a group, a return or another track instead of an input. The engine hands that sound out
(`engine/outlets.blood`): after the effects of the strip, before or after its level, without the metronome. Strips are done
earlier than Main when later effects look ahead, so each outlet goes through a delay line and comes in the frame in which it is
heard. The page has to subtract only `latency` of `count`, no measured delay. Beside an input, all outlets come as much
later as the input does, so one offset is right for the whole take.

The engine's node has a second output with two channels for each of up to 16 sources, connected to the second input of the recorder's
node. Both run in the same block, so no frame can be missing between them. `web/recorder.js` numbers these channels from `SONG` (32) on. It
needs no device for them, does not report silence in them as lost sound, and `startTake` waits until the recording has begun before
it starts the song. Chunks of sound are sent back to the audio thread and used again. If the page is busy for longer than two
seconds, the recorder makes new ones rather than lose sound.

A plan leaves out the clips of tracks that are recorded, so Main does not hold the track that records it. A take after `212`
sends no transport command: it runs while the song is at rest or playing, and goes to the start marker.

### Waiting for sound

`app/wait_sound.blood` has the window **Wait for sound…** and the menu of the Record button. Request `450` names the level that the input
must reach (linear, also while it waits), `451` says that the next `9` waits for it and after how many seconds of quiet a piece ends,
0 for never. `web/recorder-worklet.js` keeps the last four seconds in a ring. Eight loud hundredths of a second within one second are a
beginning, so a click is none; the take starts half a second before the first of them, but never before the last one ended.
`web/wait-sound.js` begins the next take as soon as one ends, before that is stored, and the ring covers the time between.

The app stays in one take all the while. `app_wait_piece` places a piece as `end_takes` does and begins again at the next bar line, or in
the same place if the pieces are to be takes;
`app_take` places the last one, or none, and ends it. If the pieces are to be takes, `452` follows: the page puts the samples of
`app_wait_pieces` one after the other, all as long as the longest, and `app_wait_stack` puts that in the place of their clips.

For a crash all pieces are kept under one entry of `rescue` with `waits`. `rescue.end(frame)` lets go of those that the song was saved
with, so what is left begins with the first one that was not.

### Recording notes

`web/live-take.js` takes each note of `onNote` during a take, subtracts when the player heard the song's first beat (`frame`
and `latency` of `count`) and calls `app_take_note`. Notes of the count-in have negative times.
Hits of held keys that repeat go to `app_take_repeat` and are put on their line of the song exactly, whatever **On the grid** says. In stored
events their pitch is 128 higher. Each move of
the wheels goes to `app_take_wheels` in the same way, first the position they had before the take. The pedal holds notes in
`note-input.js`, so they arrive with their full length. `app/live_keys.blood` keeps
the keys and decides where they land: which round of the loop, the grid, and the length of the clip. Request `171` says
before `9` that the take has notes. A take of notes alone ends at once in the app; the answer to `2` is only for audio.

With **Add to the clip** (`app/add_notes.blood`) the notes join the clips that are there. `take_adds` has the session go on playing the
clips of that track. What was played and erased stays apart from them, in beats of the song: `try_added` lets the plan play it from the next round on, and
`end_takes` puts it into the clips as they are at that moment (`session/add_notes.blood`), so what was edited, moved or deleted during the take stays
so. Notes with no clip under them get one in the gap. As the pedal delays the end of a note, `app_take_lift` tells when its key went up: only keys that are
down erase. A take that was cut off comes back with `app_rescue_added`, which adds as well. So that it brings back nothing that was gone, request
`446` tells the host that keys begin (1) or stop (0) to erase, or that the last round was taken back (-1), and `web/live-take.js` stores that
with the notes. `app_hardware` and the input of plugins hold what was added from the moment it was played.

### Recording into cells of the launcher

Request `219` begins (0), ends on the bar (1) or takes back (2) a recording into cells. `app/cell_take.blood` says which cells
it fills and turns the keys into notes; `web/cell-take.js` counts the frames. `app_cell_take` tells it the start, the step and the length.

- The first beat is the frame that the engine answers to a launch: a stop of each track that records, or the launch of the cell to which notes
  are added. From rest it is the answer to `count`.
- The end is a bar or beat of the song at least 80 ms ahead. Before it, the host makes a sample of the exact length from what the
  recorder has so far (`soFar`), `app_cell_loop` makes the cells, the plan goes out at once, and the cells are launched on that line.
  The rest of the sound arrives while the beginning of the cell plays and goes into the same sample with `patch`; then
  `app_import_again` has the waveform drawn anew. The engine asks `sample` for recordings that are not stored yet.
- Each track armed for notes has a `CellHand`. Cells that are added to are launched together, before the stops of the other tracks. If each
  already plays, nothing is launched and the recording joins them.
- Notes added to a cell are only in the plan until the end (`try_notes_of`), so all rounds are one undo step.
- If the song stops, the cells are made up to the next possible end and nothing is launched. A lost input ends it on the bar with what there is.

### Keeping what was just played

`web/last-played.js` remembers the notes and wheels of the last five minutes for each track, in memory only and without those
of a take. It keeps them in parts: one for each stretch the song ran without a jump, found from the `time` on the audio clock
that each report of the worklet has, and with the song stopped one until a pause of ten seconds. `app_song_place` tells it
the beat, tempo and loop at a second, and it says with `app_last_played` whether it has any notes. Request `215` asks for
the part that was played last (0), which it hands to `app_keep_played`, or has it forget that part (1) or all (2).
`app/last_played.blood` makes the clip with the code of a take (`notes_of`), asks if a clip is in the way, and in a song
without clips has `beats/` listen to a click for each key to offer a tempo.

### Recording a loop, and rescue

`172` comes before `9` when audio is recorded round the loop; `9` then names the loop's start. `findTakes` in
`web/recorder.js` rounds a pass to the frames the engine plays, and has the last round filled up with silence. The last round
that was played to its end is heard first; a rest of less than a quarter of a second is dropped.

### Recording only the selection

`app/between.blood` keeps the choice, the lead-in and the two marks. `begin_takes` gets the beat of the lead-in, and `take_between`
the marks and, with the loop on, the round: from the lead-in to the first bar line after the part. `goes_round` is the loop that plays,
in the plan and for the playhead; the loop of the project stays. During such a take the plan keeps the clips of the armed
tracks and makes room between the marks. Requests `246` and `247` name the marks before `9`: `findTakes` then counts
a round once it is past the first mark, plays the last one that came to the second, and keeps a second of sound after that. A recording that ends in the
lead-in comes to the app as none. `end_takes` cuts it to the marks and blends its edges.

While it records, `web/recorder.js` hands over a copy of the sound every half second, and `rescue` in `web/store.js` keeps it
among the samples, one entry for each channel, where the clean-up leaves it alone. It is deleted once the project is saved with the recording. If the
browser has no room for that, `rescue.hold(ids)` keeps the copy until a save has those samples: the next recording then goes on without a copy,
and says so. The song is saved without audio that finds no room. After a write that found the disk full, Firefox lets the next
transaction only delete, so `pastFull` in the store does it again. If the page finds one when it starts, it imports it, reading one channel at a time, and calls `app_rescue`, which makes a track
for each recording. `app_idea_track` names the track of an idea when it begins; if that is still empty, it goes in the same undo step. `web/live-take.js` hands over the
played notes in the same way, a quarter of a second after they were played, and `app_rescue_notes` puts them on their track.

### When the page ends without warning

An edit is saved half a second after the last one, and during a drag or another unbroken change at least every 1.5 seconds.
Writes ask for `strict` durability, so that a save that was reported done is on the disk and not only in the memory of the
system. `beforeunload` asks only if the stored revision is not the current one, during a take, or while files come in.
`createSession` in `web/problems.js` keeps the time of the last save in `localStorage` until the page closes in the normal
way; a page that finds it says that the song is back. `e2e/tests/crash.spec.mjs` kills real browsers to check all this.

### Launching cells

`launch/` decides what each track plays and when, and `engine/launches.blood` mixes it: the song, one cell or nothing for
each ordinary track, before its instrument's effects and fader.

`bl_launch` takes `seq`, a number that rises with every launch, and `action`: 0 launch cell `id`, 1 row `id`, 2 stop track `id`,
3 back to the song on track `id`, 4 stop all, 5 all back, 6 take back what track `id` waits for if that is launch `expected`.
For direct Go and Stop, `expected` instead holds the timing code in its low four bits (see `CellLaunch`), 16 for repeat
and 32 for legato. Row launches keep their own timing.
`grid` is 0 now, 1 next beat, 2 next bar; the start of the next block counts, and so does the wrap of a loop. A cell or a row
also starts a song at rest, at `at_s` and at once. A count-in starts them on the first frame after it. `out` gets the
frames until the switch and the beat of the song there. The codes: 1 bad handle, 2 ask again before the next block, because a
jump or a change of plan is under way, 3 bad argument, 4 unknown id, 5 a recording is not complete, 6 too late to take back,
7 only a cell or a row can start a song at rest. A refused launch changes nothing; a row is accepted or refused as a whole.

`bl_launches` writes six numbers for each ordinary track: its id, what it plays (0 the song, −1 nothing, otherwise the id of a
cell), how far that is from 0 to 1, the `seq` it waits for or 0, what comes then, and the beat it comes on. A `seq` of −1 is a
switch that comes by itself.

`bl_switches` writes the tempo of a row that plays, or 0 for that of the song, and four numbers for each switch that came by
itself since it was last read: the track, what plays now as above, how many frames ago, and the beat. The worklet puts the
frame on the audio clock in place of the frames ago and posts them as `switches` in its `state`; capture takes them from there.

- While a row's tempo differs from the song's, no track plays the song, its loop does not go round, and the metronome,
  arpeggios and effects in time follow the row. Any Back moves the song to the beat that was reached and returns to its tempo.
- Where the song changes its tempo or its bars, `launch/tempo.blood` has the cells follow at the song's place, also through a loop.
  A slide goes in steps of 40 ms that each cover the beats of the song exactly.
- During a slide `engine/bent.blood` plays audio that follows the tempo at the speed it was made for, so that its pitch stays. Every 12 to
  40 ms it hops back to its place in a blend of 6 ms: to where the wave goes on best, at most 10 ms away, and 2 ms near a hit. It does not hop
  over the start of a hit before it is 4.5 ms off. The app makes audio for up to four tempos of the song, also some on the way of a slide (`Tempo.others`).
- Beats and bars to launch on are those of the song there.
- Whatever comes by itself is decided in `launch/follow.blood` on the audio thread, from the plan alone.

- A cell starts at full level on its frame while the source before it fades out in 3 ms. A cut at either end of its
  window gets a 1 ms fade, as for a clip; a whole recording repeats without one. Back fades the song in in 3 ms, and Stop
  fades out in 5 ms. A switch in the middle of a fade lets the last value die away, so there is never a third source.
- A cell of notes plays through the track's instrument, and counts its cycles in beats. Every switch, and every end of a
  cycle, lets go of the notes that sound; drum hits ring out. Notes played live go on.
- An edit of its notes and a change of tempo keep a cell of notes, or of audio that follows the tempo, playing at the same beat
  of its cycle. Another sample under the same id, such as its stretched audio, takes over in
  3 ms at the same place. `Launcher.began` says where the cycle began, which can be before frame 0 after a slower tempo.
- A held key takes the end that its note has at the new tempo (`Engine.follow_tempo`).
- The notes that a track has in the song are silent while a cell plays there. Back starts long ones late, as a seek does.
- A play, a seek and a stop return every track to the song. A loop wraps the song only, and the cells run on.
- A new plan keeps what is playing, by id. A cell with another window or length plays the old one to the end of its round,
  or of its notes, and the new one from there: `Launcher.renews`, `Launcher.go_round`. The old notes stand after those of all cells in the
  new grid until then (`Grid.past`). Of several changes in one round the last one holds. One that is gone
  gives way to the song, and one that waits and is gone is dropped.
- A cell whose recording is replaced by another one of the same length goes on in it at the same place, with a fade of 3 ms, and so does
  Undo. The plan says that it is the same window by the same `from`. A recording of another length holds from the next round.
  The plan can come before the recording. Until all of it is there the cell plays its old one, also in the next round (`Grid.held`).

The worklet receives `{ type: 'launch', seq, action, id, expected, grid, at }`, or several of them as `all` of one `launches`
message, which reach the engine before the same block. It repeats code 2 by itself, and answers
`{ type: 'launch', seq, code, frame, beat, asked, latency }` with the context's `frame`, or −1, and `latency` as in the answer to `count`. `asked` is the first frame not yet
played when it answered. A later play, stop, seek or count-in
drops launches that still wait to be asked, with code 2. Its `state` reports have `launches` when `bl_launches` writes any.
`launch` in `web/audio.js` sends one and returns the answer, `launchAll` several.

`bl_measured` writes 43 numbers of the `meter` package: loudness now and its highest, over three seconds and its highest, and
of the whole song, all in LUFS; range in LU; true peak left, right and of both in dBTP; correlation; level left and right in
dB; and 31 bands of the spectrum from 20 Hz to 20 kHz in dB. −120 is silence. Only a playing song and the effects ringing
after it are measured, after the main fader and without the metronome. Playing from 0 s starts again, by a play, a seek or a count-in; loops and other seeks
continue. `bl_measure` allocates, `bl_render` does not. Without a measurement there is only a check in each render step.

`bl_watched` writes 70 numbers (937 for Phase fit, 82 for Dynamic EQ, 76 for Resonators, 134 for a Vocoder, 74 for Rotating speaker, 79 for Sing back, 72 for the gate, 71 for Bad line, 71 for Wooden body, 71 for Chorus, Flanger and Phaser, 101 for Bass and air, 263 for a Transient shaper, 118 for Make room, 72 for Glue, 73 for Distortion, 72 for Deep end, 74 for Throw, 94 for Width, 140 for the Stereo tool, 75 for Stop and start, 72 for Live tuning, 72 for Tremolo and pan, 73 for Volume shape, 78 for a Multiband compressor, 74 for Harmony, 71 for Shifter, 74 for Filter, 85 for the Noise remover, 214 for Harshness) about the effect that is open in the app: the most it turned down since the last call, in dB,
and the peak of the sound it goes by, which is another track's if it follows one; the level before and after it over 300 ms, and the
loudness before and after over three seconds, −120 until those have passed; then 31 bands from 20 Hz to 20 kHz before it
and 31 after it, and the peaks before and after it since the last call. Levels are in dB, −120 for silence. Only one effect is watched; the app asks the host for it with request 227 when
another effect is opened, and with 0 when none is. `bl_watch` allocates, `bl_render` does not. At rest every level
goes to −120. `web/worklet.js` sends the numbers with its reports, about 30 times a second.
For Bad line (60) one more follows: 1 when a packet was missing since the last call, else 0.
For Dynamic EQ (16) 12 more follow, only while it is open: for each of the six bands the level it hears, in dB, and the gain it applies now, in dB.
For Resonators (27) six more follow, how loud each of the six is ringing now, only while that effect is open.
For a multiband compressor (18) eight more follow, only while it is open: the most each of four bands turned down since the last call, in dB, then the peak of each band, −120 for silence or an unused band. `app/multiband_lanes_show.blood` draws one lane for each range from these.
For Phase fit (53) 386 more follow, added up since the last call and only while it follows a track (`fx.PhaseEar`): the seconds in which both could be heard,
the distance between two frequencies in Hz, then for 96 frequencies from the fourth on the energy of its sound, that of the other
track, and the real and imaginary part of the two together. `app/phase_fit.blood` adds them up over eight seconds, and `fx.best_phase_fit`
finds the settings with the most low end from them, without any audio in the app. Behind them come 481 numbers for the picture: 1 if there was a
strong hit since the last call, then 240 points of its sound and 240 of the other track around the last one, below 1 kHz at about 6 kHz, 80 of them
before the hit. `fx.phase_fitted` puts the settings on them for `app/phase_fit_two_show.blood`.
For a Vocoder (21) 64 more follow, the most since the last call in dB: 32 bands of the shape that the voice gives after **Shift** and
**Hold**, then 32 of the sound that gets it, −120 beyond the bands in use (`vocoder.Device.watch`). Only filter memories are read, so
the sound is the same. Both are silent while it follows no track. `app/vocoder_show.blood` draws them.
For Rotating speaker (36) 4 more follow: where the horn and the drum point, in turns from halfway between the microphones towards the
left one, and how fast each turns now, in turns a second, 0 at rest. `app/rotary_show.blood` draws them.
For Sing back (58) 9 more follow: 0 while no note is held, 1 while one sings and 2 while it fades; its frequency in Hz; how many cents
Wild moves it; the multiple it climbs to; and the levels of its first five multiples as they are added, against the level of the note.
`app/sing_back_loop_show.blood` draws them.
For the gate (11) two more follow: how often it opened since the last call, and for which part of that time it was open, from 0 to 1.
`app/gate_marks_show.blood` draws the last four seconds from them.
For Wooden body (48) one more follows: the frequency in Hz that its notch takes out now, also one that it found by itself, or 0.
For Filter 4 more follow: the cutoff of the last frame on the left and on the right, the cutoff before LFO and envelope, and the sample rate, all in Hz.
For the Noise remover (41) the noise that it takes away now follows, in dB for its 15 bands, −120 for none.
For Harshness (45) 144 more follow, only while it is open: for 48 bars from 20 Hz to 20 kHz, how far the strongest tone of the bar stuck out and how far it was cut, both in dB, and that tone's frequency in Hz.
For Shifter (26) one more follows: how much of its shift or ring it has now, after its LFO or Follow, from -1 to 1, and 1 at rest.
`app/shifter_beam_show.blood` draws it. With an LFO above 8 rounds a second, or with less motion, it shows both ends and does not swing.
For Chorus, Flanger and Phaser one more follows: where the left side is in its round, from 0 to 1. `app/moving_copies_show.blood` draws
the picture at that place, goes on by the rate for at most a tenth of a second until the next report, and rests in silence. Above 8 rounds
a second it shows both ends and does not move.
For Bass and air (`catalog.WARMTH`) 31 more follow: the spectrum in dB of only what it adds, as loud as it is heard. `app/bass_air_bars_show.blood` draws it.
For a Transient shaper (14) 193 more follow (`fx.HitEar`): how many steps of 2 ms passed since the last call, then for the newest 64 of them, the
oldest first, the level before and after it in dB and the share of Attack in the change, from 0 to 1. `app/transient_hits_show.blood` finds the hits in them.
For Make room (40) 48 more follow: the level of the other track in each of its 24 bands from 40 Hz to 16 kHz, in dB, then how far
each of those bands is turned down, in dB. Without the other track the cuts are 0. `app/make_room_areas_show.blood` draws them.
For Deep end (59) two more follow: the level of the tone that it adds in this moment, in dB, and its frequency in Hz, 0 without one. `app/deep_end_line_show.blood` draws it.
For Glue 2 more follow: the most that the middle and the sides lost since the last call, in dB, the same twice without Mid/side.
`app/glue_needle_show.blood` draws them.
For Distortion (`catalog.DISTORTION`) three more follow: how loud each of its bands makes the sound over about 150 ms, in dB, before the
tone after the bend and with the level match, output and mix. `app/distortion_bands_show.blood` draws them.
For Throw (63) four more follow, since the last call: how far it was open, from 0 to 1, by hand, automation or notes; the peak of its echo and
room as they are heard, in dB; and for the word that it threw by itself, how many seconds ago that ended and how long it was, 0 for none.
`app/throw_moments_show.blood` draws the last eight seconds from them.
For Width (46) 24 more follow: for six ranges the mean power of half the sum and of half the difference of left and right since the last
call, first before the effect and then after it (`fx.WidthEar`, split at 120, 400, 1,200, 3,500 and 8,000 Hz). `app/width_show.blood` draws them.
For Live tuning (35) two more follow, only while it is open: the pitch that was sung and the pitch that came out, as MIDI numbers, 0 in a pause.
`app/live_tune_lines_show.blood` keeps the last four seconds of those.
For the Stereo tool (13) 70 more follow, added up since the last call (`fx.StereoEar`): before it, then after it, the energy from each
of 32 directions (0 the middle, 8 only right, 16 both sides against each other, 24 only left), then that of the left side, of the right
side, and the sum of left times right. `app/stereo_field_show.blood` draws them.
For Tremolo and pan (28) two more follow: where its left side is in the turn, from 0 to 1, and how many turns a second it makes now.
For Volume shape (`fx.Device.shape_hits`) 3 more follow: how many hits have started its curve since the last reset, how loud the newest one became,
as a gain, and the seconds since it came.
For a Multiband compressor eight more follow: how far each of its four bands was turned down at most since the last call, then the
loudest peak of each, in dB.
For Harmony (`fx.Device.read_harmony`) four more follow: see there.
For a Sampler or Granular whose panel is open, `bl_watched` writes instead where each voice or grain is in the recording, from 0 to 1. Behind each
voice of a Sampler stands how loud its note is now, by its envelope, velocity and **Level**, also from 0 to 1.
Nothing is written while it is silent.
For an instrument from an SF2, SFZ or other file it writes three numbers for each voice that sounds: the place of its zone in the list of
zones, its key, 128 for a zone that a controller started, and a number that the zones of one press share. A voice that is being stolen or
choked is not among them, and nothing is written in silence.
For an open Patchwork it returns 16 linear levels in box order, or nothing at rest. Each audio box gives its largest absolute
sample across voices since the previous full read, including unconnected outputs. Envelopes, slow waves, steps and chance
give the highest current value across sounding voices, with bipolar controls mapped to 0 through 1.

`bl_viewed` writes for the Meters panel: the track, 0 for Main; the seconds measured; loudness now, over three seconds and
since the start of the song, and its range; true peak; correlation; level left and right; the strongest tone in Hz, 0 without
one, and its level; then 121 levels from 20 Hz to 20 kHz, twelve to an octave and not smoothed; then 256 points of left and
right, the oldest first, over about a thirtieth of a second. The sound comes from two outlets behind the sixteen of `bl_outlet`,
so the metronome is not in it. The app (`app/meter_view.blood`) sends 232 when the sources change, with 1 to measure from
nothing, and the page reads `app_view_sources`. Request 233 says how the person listens, by the place in `EARS`: `web/ears.js`
and `web/speakers.js`, which has the filters, room, bending of loud sound and gain of each place from phone to club, change only what the worklet gives to the speakers, after the outlets were read, so no export, recording or plan knows of it.
`web/room.js` comes right after it and evens out the room below 500 Hz, with at most six bands for each speaker that only turn
down. `web/room-check.js` measures the room with a tone that goes straight to the speakers, past the engine. Request 378 opens
that panel with 0 and switches with 1 for off and 2 for on. `app_room` tells the app.
`web/guard.js` is last before the speakers, for the first and the second output. Over +12 dBFS for more than 10 ms, or with a value that is
not finite, it fades out in 5 ms and stays silent; the worklet reports, then says `tooLoud`. The page asks `app_loudest` for the track
by the meters of that report, and `goOn` brings the sound back. Request 933 has the switch, 1 for on, kept in the setting `loudGuard`.
Previews do not pass the worklet, so `web/to-ears.js` ends in the same guard, `web/guard-worklet.js`; each call of `toEars` ends its silence.
It is loaded when an output opens. Until it is there, or if the browser cannot load it, nothing goes to the speakers there unless the switch is off.
`web/rooms.js` keeps the results in the setting `rooms`, each with the output it was measured with (`onOutput` of `web/output.js`),
found by its id or else by its name; with another output it is off until the person says that these are the speakers. The older
setting `room` is one without an output. `web/to-ears.js` does the same as `web/room.js` for what is heard without the engine:
connect previews to `toEars(context)`, never to the destination. An `OfflineAudioContext` gets its own destination back.

`bl_cuts` lists every compressor, limiter, gate and other effect that turns down, for the bars in the mixer. It only reads what
the effects have already worked out, allocates nothing and goes with the same reports.

`bl_loops` says for each looper its id, what it does (0 empty, 1 recording, 2 playing, 3 adding, 4 stopped, and 5 more while it
waits for the bar), the seconds of its loop, the place in it and how many layers Undo and Redo can go. The four pedals of a looper (`catalog.is_press`) go from 0 to 2:
each change to 1 or 2 is a press, so a pedal that springs back presses once. The session makes no undo step of them, and Undo
leaves them where they are. Only `web/worklet.js` calls `bl_let_loops`, so exports pass the sound through and reserve
nothing. Up to four loopers have memory: twice 60 seconds in stereo, 46 MB at 48 kHz. Its pages are touched only as a loop reaches them,
and a layer keeps a copy of a page before it adds to it. Undo and Redo swap these pages, so nothing is calculated back. Eight layers of a
long loop do not fit, so `web/loop-layers.js` moves the pages of the layers furthest away to the memory of the worklet after a block, up to
eight in each direction, and brings them back in time; a step waits for its last page. 32 pages stay free for the next layer.
The loop itself never depends on the host: without it the oldest layers can no longer be undone. A running looper keeps the engine awake in
a stopped song. A loop lives in the engine alone. Host request `354` reads it in parts and hands it to `app_loop_kept` as a
sample. Its argument is the effect, or 0 to only get the sound ready, and 2^32 times what to do: 0 keeps the loop, 1 keeps the recording
and every layer, each the difference of two states of the loop, and from 2 on it presses what `bl_loop_press` calls 0 and so on.
A foot switch that stays down moves its macro back only at the next press. `Model.by_foot` turns that into a press if the person said
so; the choice is kept with the settings of the computer (`loopStays`), not in the song.

`bl_plan` codes: 1 bad handle, 2 wrong length, 3 version, 4 header, 5 track, 6 clip (including speed),
7 device, 8 send or group, 9 note, 10 automation, 11 material mismatch, 12 cell. Limits: 256 tracks, 10,000 clips, gain
0..100, times 0..1,000,000 s. There is no limiter, so output can pass ±1.0. Send at most one plan per animation frame.

Samples are already at the engine's rate; the browser resamples when it decodes. Clips whose sample is missing are silent.
Gain, pan, mute and seeks are smoothed so they do not click. A loop wraps sample-accurately inside a block;
a clip that crosses a loop edge gets a 1 ms fade there. A plan sent during the 3 ms crossfade of the one before it waits for
that to end, and only the newest waits.
Exporting a mix runs a second engine instance in `web/export-worker.js` using the same render exports and `bl_flac_*`
(or `web/encode.js` for MP3, Opus and AAC), so a bounce matches playback without blocking the page and can be stopped mid-run.

One pass of the mix can fill several files (`exportFiles` in `web/wav.js`). `also` in the settings names more formats beside
`format`. `range: "parts"` with `parts` (name, start and end in seconds, and the tempo if it is steady) gives a file for each
part, and all of them get the same gain. Without `rings` the parts are cut out of the mix, so joined they are the whole song
sample for sample. With `rings` each part is played alone until it has died away. The page packs several files into one ZIP
(`web/export-zip.js`), and nothing is downloaded before all are finished. `web/file-tags.js` writes the details of the
song, picture, tempo and key: ID3v2.3 with a LIST chunk and the ISRC in `axml` after the audio of a WAV, Vorbis comments in FLAC and Opus, and
`ilst` in M4A. The words of the song (`lyrics` in the settings, empty unless the person ticked them) go into MP3 and FLAC only.
A new format needs its writer there and its reader in `web/tags.js`.

`web/encode.js` makes an MP3 with `mp3.wasm` in the thread that calls it, for an export the worker, and puts the ID3 tag before it:

```text
mp3_open(rate: u32, channels: u32, kbps: u32) -> u64      44100 or 48000 Hz, 1 or 2 channels, 128, 192, 256 or 320; 0 on failure
mp3_write(h, left: [f32], right: [f32]) -> bool           up to 2^20 frames; one channel leaves `right` empty
mp3_finish(h) -> bool                                     encodes what is left
mp3_take(h, mut out: [u8]) -> u32                         bytes waiting; copies and clears only if `out` holds them
mp3_head(h, mut out: [u8]) -> u32                         the first frame of the file, once all is finished and taken; 0 before
mp3_close(h) -> bool
```

In `mp3/`, `filter.blood` turns a granule of 576 samples into lines, `hearing.blood` says how much noise each band hides and where short
blocks are needed, `quantise.blood` finds the scale factors and steps, `stream.blood` writes frames, and `encoder.blood` shares out the
bits. The first frame holds the exact length and the silence before it (576 frames, and 529 that every decoder adds), marked with
the letters LAME, because players trust these numbers only after them. `tables.blood` has the numbers of the standard.

With `place`, `web/wav-place.js` adds where a file belongs: `bext` with the first frame in the song before the audio of a WAV, and
`cue `, `LIST` (names), `smpl` (loop) and `acid` (tempo) after it; `MARK` and `INST` in AIFF. The date in `bext` stays empty, so the
same song gives the same bytes. AIFF is the finished WAV with its bytes turned round. `wave/place_tests.blood` holds two of these
files, which a test of the writer compares, so both sides change together. A WAV file over 4 GB gets an RF64 header. On import
`app_import_recorded` tells the app the time. `web/store.js` keeps it in the history of the song, by the key of the audio, and tells
the app again when the song is opened. Neither the saved song nor a `.bloodline` file has it.

With `stems` in its settings, the worker exports every track on its own (`web/stems.js`). It asks the page for a recording when a
track needs it (`need`, answered with `sample`) and writes WAV files of equal length straight into a ZIP. Files of the other formats
are encoded whole (`encodeFile`), because only then their size is known, and put into the ZIP at the end. For each file it takes
the plan apart and writes one in which only that track has clips and notes. Silent strips stay in it if something depends on
them: what the track runs through or follows, and all that others wait for, because their effects are late or they are moved in
time (`lateTracks`, `only`). So delays and automation are the same in every file. The engine works on every strip of a plan,
silent or not, and leaving the others out saves most of the time. A track is heard through its groups while all returns are silent. For a return, the
tracks that reach it play into a silent group and only their sends are heard. The volume, automation and effects of the main
track are left out. Tracks and returns then add up to the mix, unless a group with several tracks has an effect that treats a sum
differently from its parts. For files of another rate the stems are calculated at the rate of the song and converted, as the mix is
(`openDown`). `ADDITIVE` lists the effects that do not; a new effect belongs in it only if that was measured.
A track that an effect follows plays in the file too, unheard. A clip on a group or return stands in for what reaches it,
so it is used in the file of that group or return, and tracks are heard without it. The clip on the main track is left out.
Any new way for one track to steer another must also be added to `readSong` and `followed`.

Several files are made at once, each in a worker of its own (`web/stem-worker.js`, `web/stem-pool.js`). The export worker hands
out the plans and recordings and writes what comes back to its place in the ZIP, so the bytes do not depend on how many work.
`room` is how many: `workersFor` leaves one core free, or half of them while the song plays, and the page says so again when
that changes. Together they hold at most `budget` bytes of recordings, a quarter of what Chrome gives as the memory and 1 GB
elsewhere; a track that needs more runs alone. With one core, or where a worker cannot start, the export worker does it all. It
also makes a file again whose worker failed. Every file is rendered twice: the first time finds the peak and where the sound ends.

## `app.wasm`

The `ui.web` surface exports (`open_surface`, `step_surface`, `edit_surface`, `close_surface`, `read_surface_*`), plus:

```
app_revision(h) -> u64                           changes when the plan or anything saved changes
app_plan(h, material: f64, mut out: [f64]) -> u32    words needed, writes only if out is large enough
app_match_plan(h, material: f64, mut out: [f64]) -> u32    the same without the effects that Match a song replaces, and with Main at 0 dB unless it moves by itself
app_effect(h) -> u32                             next request to the host, 0 when there are none
app_effect_arg(h) -> f64                         argument of the effect just returned
app_transport(h, position_s: f64, playing: bool)
app_meters(h, peaks: [f32])                      layout of bl_meters
app_ringing(h, on: bool)                         `bl_ringing` while stopped, after app_meters
app_loudest(h, mut out: [u8]) -> u32             name of the track that is over +12 dBFS by its meter, the loudest; empty if only the sum is
app_loud_guard(h, on: u32)                       whether the host fades out what is far too loud, for the preferences
app_effect_meters(h, device: u32, values: [f32]) -> bool    layout of bl_watched; empty for device 0 when none is watched
app_sample_wanted(h, mut out: [f64]) -> u32      3: the recording, first frame and frames that request 280 asks for
app_sample_lent(h, sample: u32, from: u32, left: [f32], right: [f32]) -> bool    its audio; right is empty for mono
app_view_sources(h, mut out: [u32]) -> u32       what the Meters panel wants measured, for bl_view; empty while it is closed
app_viewed(h, number: u32, values: [f32]) -> bool    layout of bl_viewed; false for a source the panel does not show
app_effect_cuts(h, values: [f64]) -> bool        layout of bl_cuts; left out while nothing plays
app_loops(h, values: [f64]) -> bool              layout of bl_loops, empty without a looper
app_loop_kept(h, device: u32, samples: [u32]) -> bool    puts the loop of a looper, imported as one sample or one for each layer, on new tracks; false without room
app_loop_at_risk(h) -> bool                      whether closing the page would lose a loop that is not in the song
app_loop_stays(h, set: u32) -> bool              whether the person's foot switch stays down until the next press; 1 and 0 set it, others only ask
app_measured(h, kind: u32, values: [f32]) -> bool    0 what plays, 1 the exported file (bl_measured, empty if export failed), 2 engine load and gaps, 3 effect times
app_mix_job(h, mut out: [u8]) -> u32             what to do with the kept mixes as JSON, after request 250; 0 for nothing
app_mix_show(h, place: u32) -> bool              has the song play a mix for that, from 1, or its own for 0; false once it was stopped
app_mix_done(h, loud: [f32]) -> bool             ends it, with the loudness of both mixes in LUFS, or nothing
app_versions_job(h, mut out: [u8]) -> u32        which versions of the song to export as JSON, after request 5 with 2; 0 once it was stopped
app_versions_show(h, place: u32) -> bool         mutes what the version at a place leaves out, from 1; false once it was stopped
app_versions_done(h) -> bool                     gives the song its own mutes back; false if it has them
app_tidy_job(h, mut out: [u8]) -> u32            which stereo files to compare or make mono as JSON, after request 296; 0 for nothing
app_tidy_done(h, ids: [u32]) -> bool             ends it: with the files that have two equal sides, or pairs of a file and its mono copy
app_song_files(h, json: [u8]) -> bool            the audio files of one import: id, name, silent, placed; true if they are now offered as the tracks of one song
app_song_files_job(h, mut out: [u8]) -> u32      which files to listen to together or which sides to join as JSON, after request 304; 0 for nothing
app_song_files_done(h, ids: [u32], words: [f64]) -> bool    ends it: with a stereo file for each pair, or with the key and how clear it is (4 numbers), then what `beats_parts_likely` wrote
app_preview_sample(h) -> u32                     selected audio file, 0 for none
app_preview_state(h, id: u32, position_s: f64, playing: bool)     file player status
app_import_begin(h, name: [u8], sample_rate: f32, channels: u32, frames: u32) -> u32     sample id, 0 on failure
app_import_feed(h, id: u32, left: [f32], right: [f32]) -> bool       in order; updates waveform peaks
app_import_again(h, id: u32) -> bool             feeds a stored sample anew, all of it, after a part of it changed
app_import_loop(h, id: u32, bpm: f64, tonic: i32, mode: i32, measured: f64) -> bool   tagged loop, tonic 0–11 or −1, mode 0 major, 1 minor or −1 unknown, measured BPM or 0
app_import_tempo(h, id: u32, bpm: f64) -> bool   the tempo recognised in it, before app_import_end
app_import_recorded(h, id: u32, at_s: f64, new: bool) -> bool   where its file says it was recorded, offered in the status bar if `new`; not in the saved song
app_stretch_next(h, mut out: [f64]) -> u32       the stretched audio to make, the most urgent first, 13 numbers each: id, sample, speed, semitones, the beginning and length of a window in seconds (length 0 for the whole sample), 1 if that is a part and 0 if it is a loop, the second of the sample where it is needed first, the seconds until then, 1 if other audio stands in, and how many heard clips and how many silent ones wait, then the stretch mode
app_stretch_map(h, id: u32, mut out: [f64]) -> u32     how its speed changes on the way: pairs of seconds in its part of the recording and in the result, from 0 to the end; none for an even speed
app_stretch_started(h, id: u32, frames: u32) -> bool  a part of it can be played now; false if nobody wants it
app_stretch_done(h, id: u32, frames: u32) -> bool     it is in the engine; frames 0 means it cannot be made; false if nobody wants it now
app_stretch_drop(h, id: u32) -> bool             stretched audio that is no longer in storage
app_stretches(h, mut out: [u32]) -> u32          the ids of all stretched audio there is
app_import_end(h, id: u32, x: f32, y: f32) -> bool  places a clip where it was dropped; negative x adds it at the start marker, or at the playhead while playing
app_import_cancel(h, id: u32) -> bool
app_steps_add(h, steps: u32, bars: u32, meter: f64, swing: f64, grid: [f64]) -> bool    add a Drum machine note clip
app_spectrum(h, mut out: [f64]) -> u32          8 words for the frequency view, 0 when hidden
app_clip_source(h, clip: u32, mut out: [f64]) -> u32     for a clip of the song or of a cell: 6 words and 2 for each point of the level line, 0 for a missing clip
app_clip_replace(h, clip: u32, sample: u32, offset_s: f64, dur_s: f64) -> bool
app_clip_trim(h, clip: u32, offset_s: f64, dur_s: f64) -> bool   narrows a clip to a part of its range, which keeps its place in the song. All three take the clip of a cell too
app_job(h, progress: f64)                                 0 to 1, negative when idle
app_job_request(h, mut out: [u8]) -> u32                   JSON bytes needed, 0 without an active request
app_beats(h, clip: u32, progress: f64, data: [f64]) -> bool     the search for beats: 0 to 1, −1 on failure, at 1 with what `beats_finish` wrote; false when nobody waits for it
app_parts_job(h, clip: u32, mut out: [f64]) -> u32     what "Find its parts…" listens to, 0 if this clip does not wait
app_parts_found(h, clip: u32, progress: f64, rows: [f64]) -> bool     its progress, −1 on failure, at 1 with what `sections_finish` wrote
app_beats_hints(h, mut out: [f64]) -> u32       what a person has set, for `beats_hint`
app_beats_clicks(h, mut out: [f64]) -> u32      seconds in the clip, and 1 on the first beat of a bar, else 0, for each beat
app_beats_heard(h, seconds: f64)                where the clip is heard with clicks, negative when it has ended
app_hear_mode(h) -> u32                           1 melody, 2 drums, 3 tablature, 0 if inactive or stale
app_hear_progress(h, value: f64)                 fraction complete, −1 on failure
app_hear_place(h, data: [f64]) -> bool           rows of start seconds, duration seconds, MIDI pitch and velocity, plus motion for tablature
app_pitch_source(h, clip: u32, mut out: [f64]) -> u32    3 numbers: the recording whose pitch is to be found, and the start and length of the part in seconds; 0 if this clip does not wait
app_clip_pitch(h, clip: u32, rows: [f64]) -> bool rows of seconds, MIDI pitch and cents; false if nothing waits for this clip
app_note_source(h, clip: u32, mut out: [f64]) -> u32    3 numbers: the recording of the clip whose note is to be taken apart, and the start and length of the part in seconds; 0 if it does not wait
app_note_tones(h, clip: u32, rows: [f64]) -> bool   the note as job 5 of `listen/` gives it, one number for a refusal, none for a failure; false if nothing waits for this clip
app_loop_source(h, device: u32, mut out: [f64]) -> u32    3 numbers: the sample of the Sampler that waits for a loop, and the first and last place to search, from 0 to 1; 0 if it does not wait
app_loop_found(h, device: u32, rows: [f64]) -> bool    rows of beginning and end from 0 to 1, blend in seconds and score; no rows for no loop, one number for a failure
app_groove(h, hats: u32, mut out: [u8]) -> u32  JSON for a groove file (0) or hi-hat hits in seconds (1), bytes needed
app_groove_open(h, json: [u8]) -> bool           try a saved groove in the open panel
app_key_names(h, mut out: [u8]) -> u32         the names of the keys being named as JSON, bytes needed; 0 if their instrument is gone
app_key_list(text: [u8], mut out: [u8]) -> u32  a list such as "36 Kick" read as JSON, with the number of lines left out
app_key_names_set(h, text: [u8]) -> bool         names the keys as in a list, one undo step
app_playing_styles(h, mut out: [u8]) -> u32    the playing styles being written as JSON, bytes needed; 0 if their instrument is gone
app_playing_styles_set(h, text: [u8], turn: u32) -> u32 takes such a list as one undo step, and with `turn` 1 written key switches become styles, with 2 the other way; 0 refused, 2 nothing to turn
app_styles_played(h, on: bool) -> bool         whether key switches choose a style while recording, as the person's settings have it
app_support_clips(h, mut out: [f64]) -> u32      ids of the clips that "Support with a sound…" wants listened to, in this order
app_support_hits(h, clip: u32, rows: [f64]) -> bool     rows of seconds in the clip, kind and peak, for the next of them
app_support_fit(h, sample: u32, words: [f64]) -> bool   what `fitSound` found for the chosen sound and the hits of all clips; none if it is unusable
app_support_failed(h)                            closes the panel, the clips could not be listened to
app_table_sound(h, name: [u8], rate: f64, wave: u32, sound: [f32]) -> bool    opens "Own table…" with a mono recording; `wave` is the length of its waves if it is a table, else 0
app_table_over(h, x: f64, y: f64) -> bool       whether a file dropped here becomes a table, of which app_table_sound then has the audio
app_table_made(h, id: u32, mut out: [f32]) -> u32    audio of the table that was just made as this sample; forgotten once it is written
app_table_wave(h, mut out: [f32]) -> u32         one turn of the wave that "Own table…" has chosen, for hearing it
app_table_picture(h, id: u32, waves: [f32]) -> bool    audio of a table of the song, for its picture
app_table_name(h, id: u32, mut out: [u8]) -> u32    name of a recording of the song
app_capture_open(h, name: [u8], data: [u8]) -> bool    reads a `.nam` file for the effect that asked for one or that it was dropped on; false if nothing changed
app_capture_over(h, x: f64, y: f64) -> bool     whether a file dropped here becomes a capture, which app_capture_open then reads
app_capture_made(h, id: u32, mut out: [f32]) -> u32    numbers of the capture that was just read as this sample; forgotten once they are written
app_hits(h, clip: u32, rows: [f64]) -> bool      rows of seconds in the clip, least sensitivity and fade seconds; see “Cutting at hits”
app_harmony_request(h, mut out: [u8]) -> u32      JSON bytes needed, 0 while the panel for backing voices is closed
app_harmony(h, clip: u32, progress: f64, samples: [u32]) -> bool   progress of the voices; see “Backing voices”
app_swap_pair(h, mut out: [u32]) -> bool          the old and the new recording of "Replace a recording everywhere…"; see “Another recording in all places”
app_swap_file(h, sample: u32) -> bool             the sample of the chosen file, 0 for none
app_swap_shift(h, old: u32, new: u32, from: f64, flipped: bool) -> bool   the second of the old one at which the new one begins; not a number if unknown
app_swell_request(h, mut out: [u8]) -> u32        JSON bytes needed, 0 while the panel for a swell before clips is closed
app_swell(h, progress: f64, samples: [u32]) -> bool   progress of the swells; see “A swell before a clip”
app_idea_request(h, mut out: [u8]) -> u32         JSON bytes needed, 0 while the Ideas panel is closed
app_idea(h, progress: f64)                       0 to 1 while an idea is made, 1 once it is heard, negative when it has stopped
app_builtin_request(h, wish: u32, mut out: [u8]) -> u32     JSON bytes needed, 0 when nothing is wanted; wish 0 is the sound to be heard
app_builtin_state(h, position_s: f64, playing: bool)      the built-in sound in the file player
app_builtin_place(h, wish: u32, sample: u32) -> bool      hands over the sample of a wish, 0 gives it up; false if it is not wanted
app_kits_coming(h, mut out: [u32]) -> u32         ids of the drum machines that wait for sounds of their kit; how many there are
app_kits_finish(h, devices: [u32]) -> u32         asks again for the sounds they waited for when the page closed; how many
app_sounds_coming(h, mut out: [u8]) -> u32       JSON of the sounds and phrases that are not placed yet; bytes needed, 0 without any
app_sounds_finish(h, json: [u8]) -> u32          asks for them again on the next page, and names files that it cannot read; how many come
app_escape(h)                                    does what Escape does, for Cancel on the card of `web/hold.js`
app_samples(h, json: [u8]) -> bool               news of the person's sample folders; false and no change if it is damaged
app_samples_marks(h, mut out: [u8]) -> u32       JSON of the stars and the sounds used last; bytes needed, writes only if `out` is large enough
app_samples_marks_load(h, json: [u8]) -> bool    takes it back; false and no change if it is damaged
app_sound_phrase(h, mut out: [f64]) -> u32        the notes for request `236`: track, seconds to wait, then rows of start and length in seconds, pitch, velocity; without a tried sound, the home key of the open Bloodsynth, or the ornament that is pointed at, and 0 for any other. A negative track: the notes are finished and go past its effects on notes
app_ear_best(h, packed: f64) -> bool             the best results of the ear games, as request 385 sent them; false and no change for another number
app_ear_rounds(h, mut out: [u8]) -> u32         JSON of the last ten finished rounds of each ear game; bytes needed, writes only if `out` is large enough
app_ear_rounds_load(h, json: [u8]) -> bool      takes it back; false and no change if it is damaged
app_sound_marks(h, mut out: [u8]) -> u32         JSON of the favourite sounds of instruments and those used last; bytes needed, writes only if `out` is large enough
app_sound_marks_load(h, json: [u8]) -> bool      takes it back; false and no change if it is damaged
app_kit_drop(h, x: f64, y: f64, folder: bool) -> u32    the drum machine that makes a kit of a folder, or of several files, let go at this point; 0 for none
app_kit_files(h, device: u32, first: u32, json: [u8]) -> bool    a list of paths for a kit; the first is called `first`; device 0 for the open or a new drum machine
app_kit_next(h) -> f64                           the next file that a kit has to hear, −1 for none
app_kit_heard(h, file: u32, rate: f64, frames: u32, left: [f32], right: [f32]) -> bool    its beginning and whole length; no audio if it cannot be read
app_kit_wants(h, mut out: [f64]) -> u32          the number of the work and the files that it needs in the song; 0 without work
app_kit_place(h, turn: u32, pairs: [u32]) -> bool    those files with their samples; false if that work is no longer wanted
app_samples_heard(h, file: u32, bpm: f64, seconds: f64) -> f64    tempo (or 0) and length of a file to be heard; the tempo to play it at, 0 for its own
app_samples_unkeyed(h, file: u32, seconds: f64) -> bool    whether to look for the key of a file in its sound
app_samples_key(h, file: u32, tonic: i32, minor: bool, clear: f64, next: f64) -> bool    a key found, or −1 for none, how clear it is and how clear the next best one, from 0 to 1; 1 and 0 for a tag, 1 and −1 for a root without a mode
app_samples_shift(h, file: u32) -> i32    semitones to move a file that is about to be heard
app_samples_beat(h, at_s: f64) -> f64            the beat of the song at a time
app_similar_ask(h, mut out: [u8]) -> u32         JSON of the search that is wanted; bytes needed, writes only if `out` is large enough, 0 for none
app_similar_found(h, turn: u32, words: [f64], spots: [f64]) -> bool    news of a search; false if it is no longer wanted or the numbers are damaged
app_idea_place(h, samples: [u32]) -> bool        one sample for each part of the request, on new tracks, as one undo step
app_save(h, mut out: [u8]) -> u32                bytes needed; writes only if `out` is large enough
app_save_apart(h, mut out: [u8]) -> u32          the same with keys for very long settings of plugins, see “Several songs”; `app_load` refuses it if it has any
app_save_layers(h, mut out: [u8]) -> u32         the same for a program without layers: each is a track with notes of its own, in a group with their source
app_setting(h, key: [u8], mut out: [u8]) -> u32  the settings for such a key; bytes needed, 0 for no such key
app_load(h, json: [u8]) -> bool                  false leaves the project untouched
app_demo(h, ids: [u32]) -> bool                  replaces the project with the demo arrangement (drums, bass, chords, lead)
app_midi_import(h, name: [u8], file: [u8], x: f32, y: f32) -> bool     adds its parts as tracks where it was dropped; negative x at the start marker
app_midi_file(h, mut out: [u8]) -> u32           the MIDI file made last; bytes needed, writes only if `out` is large enough
app_score_open(h, name: [u8], file: [u8], x: f32, y: f32) -> bool      shows what is in a MusicXML file, in UTF-8 and not packed; Import adds it like a MIDI file
app_vital_read(name: [u8], file: [u8], mut out: [u8]) -> u32           the length of a JSON text in 4 bytes, that text about a sound made for Vital, and the waves of its tables as f32; `web/vital-worker.js` calls it, away from the page
app_vital_open(h, sounds: [u8], waves: [f32], x: f32, y: f32) -> bool   shows a JSON list of those, at most 32, and the waves of all, before Import puts them on tracks
app_sheet_file(h, mut out: [u8]) -> u32          the latest MusicXML (168) or staff JSON (252); bytes needed, writes only if `out` is large enough
app_sheet_paper(h, letter: bool) -> bool         keeps US Letter or A4 for the pages with the song, as an undo step; false during a take
app_lyrics_open(h, name: [u8], file: [u8]) -> bool        replaces the lyrics with those of an .lrc, .srt, .vtt or ChordPro file; false and no change if it cannot be read
app_lyrics_file(h, mut out: [u8]) -> u32         the lyrics file made last; bytes needed, writes only if `out` is large enough
app_song_sheet(h, shift: i32, capo: u32, kind: u32, mut out: [u8]) -> u32    words with chords as JSON (kind 0) or ChordPro (1), `shift` semitones higher (−11 to 11) and shaped for a capo (0 to 11); bytes needed, writes only if `out` is large enough
app_song_sheet_move(h, line: u32, chord: u32, at: u32) -> bool    puts a chord of a line of the lyrics before another letter, one undo step; the line keeps its chords from then on
app_song_sheet_follow(h) -> bool                 lines with a time take the chords of the song again; false if none had its own
app_host_state(h, save: u32, sound: u32, sample_rate: f32)       save 0 saved, 1 saving, 2 not saved; sound 0 off, 1 on
app_versions(h, json: [u8]) -> bool              fills the open Earlier versions panel
app_songs(h, json: [u8]) -> bool                 fills the open Songs panel
app_space(h, json: [u8]) -> bool                 fills the open panel Space; false if it was closed or the sums are damaged
app_steps_save(h, out: [u8]) -> u32              the newest undo and redo steps for the song that app_save_apart writes now, 0 for none
app_steps_load(h, json: [u8], there: [u32]) -> u32   gives the song just loaded its steps back, and how many; there: recordings with audio
app_space_unused(h) -> bool                      removes the unused files of the open song that undo does not need; false while something is recorded or dragged
app_backup(h, text: [u8])                        when all songs were last backed up, for the empty page
app_song_name(h, out: [u8]) -> u32               the new name of a song, for effect 161
app_song_folder(h, out: [u8]) -> u32             the folder for effect 983 or 985; for 1 of the latter the old and the new name in two lines
app_song_heard(h, id: f64, on: bool) -> bool      the song of effect 986 is heard, or no more; false if it has to stop
app_fault(h, out: [u8]) -> u32                   the song in numbers, the last steps and messages and the names of all kinds as JSON, for effect 398
app_caught(h, name: [u8]) -> bool                answers effect 309: the song for an idea is open and gets this name; empty if there is none. True if a recording follows
app_version_name(h, mut out: [u8]) -> u32        UTF-8 name to keep; bytes needed, writes only if `out` is large enough
app_version_compare(h, id: f64, json: [u8]) -> bool   shows what differs between the song and this saved version
app_compare_file(h, name: [u8], json: [u8]) -> bool   shows what differs between the song and a song file; false after a notice that says why not
app_notice(h, text: [u8])                        a message from the host for the status bar
app_firefox(h)                                   the browser is Firefox, which keeps Ctrl+Shift+P; before `app_set_key_changes`
app_news(h, text: [u8])                          what an update added, shown in the status bar while nothing plays; empty for nothing
app_run(h, name: [u8]) -> bool                   runs the command with this name in the search, for buttons in the guide; false if there is none
app_drivers(h, chosen: u32, names: [u8], words: [u8]) -> bool   the ASIO drivers, one name a line; chosen from 1, 0 the browser's output; words say what is missing or why it does not play
app_driver_runs(h, numbers: [u32], pairs: [u8]) -> bool   how the chosen driver plays, after each `app_drivers`; the numbers are in app/sound_driver.blood
app_seconds(h, chosen: u32, whole: bool, names: [u8]) -> bool   what can be the second output, one name a line; chosen from 1, 0 none
app_second(h, mut out: [u32]) -> u32   1 if it has the whole mix, else 0, then the ids of what only it has, with the tracks in marked groups; numbers needed
app_marks(h, mut out: [u32]) -> u32   the ids that a person marked Listen first, for the host to keep; numbers needed
app_use_marks(h, marks: [u32]) -> bool   takes them back after the song was opened; false for too many
app_outputs(h, state: u32, chosen: u32, names: [u8]) -> bool    output devices, one name a line; state 0 fixed by the browser, 1 names hidden, 2 listed; chosen from 1, 0 the default
app_appearance(h, wanted: u32, theme: u32, percent: u32, motion: u32, calm: bool) -> bool   the theme to draw in: 0 light, 1 dark, 2 high contrast; the user's choice (3 is the computer's) and size, for the preferences
app_track_colours(h, chosen: u32) -> bool        track colours for the next app_appearance and app_own_theme: 0 usual, 1 the second set
app_language(h, code: u32) -> u32                                     gets or sets the interface language: 0 English, 1 German, 2 Spanish, 6 Dutch; other values query without changing
app_own_colour(h, colour: u32) -> bool                               offers a colour again in "Your own colours…", as the newest of the last eight; false for no colour
app_track_hues(h, code: f64) -> f64                                  gets or sets the colours of the ten kinds of tracks and two switches, in one number (`TrackHues.code`); other values query without changing
app_companion(h, state: u32, plugins: u32, text: [u8]) -> bool  the companion app: 0 looking, 1 not found, 2 not paired, 3 shows a code, 4 ready, 5 scanning; add 8 for the built-in companion of the installed program; text has failed files, one a line, or in state 3 why a code was refused
app_live_sets(h, json: [u8]) -> bool             news of the list of Live sets; false and no change if it is damaged
app_live_missed(h, stopped: bool)                the host could not read the set of request 202: the app asks for the next ticked one, or for none if the user stopped it
app_live_summary(xml: [u8], plugins: [u8], mut out: [u8]) -> u32    JSON of what a Live set holds, without opening it; writes only if `out` holds it
app_plugin_names(h, json: [u8]) -> bool          the companion's plugins, a list of { id, name, vendor, instrument, version, kind, order }
app_plugin_list(h, mut out: [u8]) -> u32         JSON of the plugins in use: { device, track (0 main), level, bus (a group, a return or main), key (the track it listens to), plugin, instrument, name, stamp, moves, end, sound, frozen (only cells need it, because its track plays a render), adds (only while a take adds notes to its track: start and end of the loop in seconds, 0 twice without one) }, moves with { setting, points } in seconds and values by turns, track by track in chain order; the sound of a track goes only into those of a higher level
app_plugin_input(h, device: u32, mut out: [f64]) -> u32     the engine plan of what goes into a plugin
app_plugin_key_input(h, device: u32, mut out: [f64]) -> u32   the engine plan of the track that a plugin listens to, 0 if there is none
app_plugin_listens(h, device: u32, has: bool) -> bool       whether a plugin has a second input, for its panel
app_plugin_state(h, device: u32, mut out: [u8]) -> u32      its settings in base64, empty while untouched
app_plugin_keep(h, device: u32, state: [u8]) -> bool        new settings, one undo step, closes practice and ear games; false during a drag
app_preset_track(h, x: f64, y: f64) -> u32                  track under a dropped preset, Main 0, outside u32.MAX
app_add_plugin_preset(h, track: u32, id: [u8], state: [u8]) -> bool   add the installed plugin with base64 settings in one undo step
app_plugin_sound(h, device: u32, sample: u32, seconds: f64) -> bool     the engine sample with its result; 0 seconds takes it back
app_loading(h, left: u32, total: u32, slow: u32, name: [u8]) -> f64   how much the song still loads, whether to show it, and a plugin among it; 0 left starts a song that waits; returns the second where Play starts
app_loading_recordings(h, coming: [u32], gone: [u32])      the samples that the engine still gets, once that takes half a second, and those that it cannot get; their clips show it
app_plugin_status(h, device: u32, status: u32) -> bool      0 no companion, 1 processing, 2 ready, 3 not on this computer, 4 stopped by itself, 5 cannot be used, 6 no companion but a stored result
app_plugin_settings(h, device: u32, json: [u8]) -> bool     what automation can move: a list of { id, name, value }
app_plugin_texts(h, device: u32, setting: u32, json: [u8]) -> bool    how the plugin writes 1,001 values of a setting, evenly from 0 to 1
app_plugin_moved(h, device: u32, setting: u32) -> bool     the user turned this knob in the plugin's window
app_plugin_tags(h, mut out: [u8]) -> u32         plugin favourites, tags, hidden and recent IDs as JSON
app_use_plugin_tags(h, json: [u8]) -> bool       restore the plugin choices from the browser or a backup
app_stand_ins(h, mut out: [u8]) -> u32           the remembered choices for missing plugins as JSON; writes only if `out` holds it
app_use_stand_ins(h, json: [u8]) -> bool         take them again from the host's settings; false changes nothing
app_plugin_writes(h) -> bool                      whether a knob turned in a plugin's window writes its lane now
app_plugin_stays(h, device: u32, setting: u32) -> bool     whether that knob was let go, but its last value is written until the song stops
app_plugin_turned(h, device: u32, setting: u32, phase: u32, value: f64) -> bool    a hand touches (0), moves (1) or releases (2) that knob; true while it writes, and for 2 if there is a lane now or its value stays
app_clicks(h, mut out: [f64]) -> u32             the metronome: level in dB, sound, clicks in a beat, when, whether the song has them now; 5
app_use_clicks(h, level: f64, sound: u32, parts: u32, time: u32) -> bool   restores the first four; false for bad values
app_carry(h, set: u32) -> bool                   whether automation goes along with clips; 1 and 0 set it, others only ask
app_room(h, state: u32) -> bool                  the room: 0 never measured, 1 measured, 2 evened out while listening, 3 measured with another output
app_restore_track(h, track: u32) -> bool         after a reload, chooses the track that was played last; false if it has no instrument now
app_explain(h, set: u32) -> bool                 whether controls are explained in the status bar; 1 and 0 set it, others only ask
app_notes_height(h, set: f64) -> f64             the height given to the note editor, 0 for the window's; a negative `set` only asks
app_instrument_height(h, set: f64) -> f64        the same for the panel of an instrument
app_panel_keys(h, set: u32) -> bool              whether the keys below an instrument are switched on; 1 and 0 set it, others only ask
app_sounds(h, mut out: [u8]) -> u32              JSON of the person's own sounds; bytes needed, writes only if `out` is large enough
app_sounds_audio(h, mut out: [u32]) -> u32       recordings that the latest change brought, as pairs of the id there and in the song or file; numbers needed
app_sounds_load(h, json: [u8]) -> bool           takes the stored sounds in place of those here; false changes nothing
app_sounds_open(h, json: [u8]) -> bool           shows the sounds of a file: `{ name, sounds }`, each sound as text of a list with only that one; false after a notice
app_sounds_chosen(h, mut out: [u8]) -> u32       JSON of the own sounds to put into a file; bytes needed
app_sounds_hear(h, mut out: [f64]) -> u32        plan of the sound to listen to, with the recording ids of the open file; numbers needed
app_sounds_heard(h)                              that sound has ended
app_sounds_same(h, id: u32, known: u32) -> bool  the own recording `id` is the same as `known`, which takes its place
app_sound_place(h, id: u32, pairs: [u32]) -> bool    puts the sound of effect 175 on its track; pairs of a recording's id there and in the song
app_copied(h, mut out: [u8]) -> u32              JSON of the recordings of copied devices: `{ abroad, samples }`, abroad for those of a song open before; bytes needed
app_copied_place(h, pairs: [u32]) -> bool        pastes what waits for them; pairs of a recording's id there and in the song. False if not wanted any more or without room
app_spoken(h, mut out: [u8]) -> u32              what a screen reader should say now, once; bytes needed
app_shortcuts(h, mut out: [u8]) -> u32           the shortcuts in force, a line each: what is held (1 Ctrl, 2 Shift, 4 Alt), the key code, and where it works; bytes needed
app_key_changes(h, mut out: [u8]) -> u32         the shortcuts a person changed, as text for the host to keep after request 230; bytes needed
app_set_key_changes(h, text: [u8]) -> bool       takes that text back; lines it cannot use are left out
app_press_keys(h, text: [u8]) -> bool            whether the preferences wait for new keys, and hands them over, such as "Ctrl+Shift+K"
app_key_file(h, mut out: [u8]) -> u32            the person's keys as a small file, after request 230 with 1; bytes needed
app_open_key_file(h, text: [u8]) -> bool         shows what such a file would change, after request 230 with 2; false if it is not one
app_settings_keys(h, text: [u8], mut out: [u8]) -> u32   the commands in text of `app_key_changes` that cannot be used here, a line each; bytes needed
app_settings_sounds(h) -> f64                    adds the new sounds that `app_sounds_open` shows, without asking; how many, -1 after a notice if there is no room
app_live_track(h) -> u32                         the track that notes played by hand go to, 0 for none
app_note_effects(h, mut out: [f64]) -> u32       the effects on notes of that track, for `bl_note_effects`; words needed
app_layers(h, mut out: [f64]) -> u32             the tracks that play its keys too, six numbers each; words needed
app_layer_chain(h, track: u32, mut out: [f64]) -> u32    for a layer with effects on notes: how many words they take, those words, and its own layers as `app_layers` has them; words needed
app_live_keys(h, octave: i32, velocity: f64) -> bool     the octave (-1 to 9) and loudness (0 to 1) of the computer keys
app_held_notes(h, place: u32, values: [f64]) -> bool   layout of bl_held_notes, for the picture of the open Hold; request 486 asks for them, 487 lets go
app_live_note(h, pitch: u32, velocity: f64, on: bool) -> bool   a key went down or up on any keyboard and how hard (0 to 1), for the pictures
app_live_pedal(h, value: f64) -> bool            how far the player holds the pedal, 0 to 1, for the picture of the piano
app_grip_plan(h, mut out: [f64]) -> u32          plan that strums the grip clicked last on Strings; numbers needed, 0 before the first
app_chord_pad(h, pad: u32, on: bool) -> f64      a chord pad (from 0) went down or up; going down returns its way to play from 1, plus 128 times each key, each next one 128 times more
app_live_midi(h, names: [u8]) -> bool            MIDI keyboards are allowed; those that are connected, one a line
app_midi_in(h, text: [u8]) -> bool               for the open view “What comes in”: the devices, a line each with curve (0 softer, 1 as is, 2 harder), pedal turned (0 or 1), channel left out (0 to 15, −1 none) and name, with tabs between
app_midi_came(h, words: [f64]) -> bool           for the same view: for each message the place of the device in those lines, the time in milliseconds and three bytes, as they came
app_live_fingers(h) -> bool                      whether the instrument played by hand bends each note on its own
app_surface_keys(h) -> f64                       changes when the keys of the surface to play on move or change; 0 while it is closed
app_surface_at(h, x: f64, y: f64, row: f64, mut out: [f64]) -> u32   for a finger there that began at the height `row`: the pitch of the key, its place as a pitch, the loudness, 1 for Snap, 1 for modulation; returns 5, or 0 beside the surface
app_finger_mode(h, mode: u32) -> bool            how fingers of a MIDI keyboard are told apart: 0 found by themselves, 1 always, 2 never; request `260` hands over a new choice
app_storage(h, used: f64, room: f64, kept: u32) -> bool          bytes, negative if unknown; kept 0 may be cleared, 1 kept, 2 refused, 3 unknown
app_input(h, state: u32, channels: u32)          the recording device: 0 closed, 1 open, 2 refused, and how many channels the browser offers
app_inputs(h, names: [u8], device: u32)          names of the inputs, one per line, and the place of the one in use
app_input_levels(h, levels: [f32])               the peak of each channel since the last call; those of the song's sources begin at 32, two for each
app_input_routes(h, mut out: [u32]) -> u32       four words for each armed audio track: id, first channel from 1, channels (1 or 2), 0; or for sound of the song id, 0, the id of its source (0 for Main), 1 if after its level; words needed
app_input_delay(h, trip_s: f64, late_s: f64, measured: bool) -> bool     how late you hear yourself: from playing a sound to having it recorded, and what effects add
app_take(h, ids: [u32], offset_s: f64, pass_s: f64, takes: u32, take: u32) -> bool    ends a take, with a sample for each of `app_input_routes`; none when nothing was recorded; `takes` rounds of `pass_s`, of which `take` (from 0) plays
app_wait_heard(h, on: bool) -> bool              while the app waits for sound: a piece begins or ends
app_wait_piece(h, ids: [u32]) -> bool            places a piece, with a sample for each of `app_input_routes`, and goes on waiting; false if not every one has a place
app_wait_pieces(h, mut out: [u32]) -> u32        how many tracks the pieces have, then the samples of each piece; words needed, 0 with fewer than two pieces
app_wait_stack(h, ids: [u32], pass_s: f64) -> bool    puts a sample for each track, with all pieces as rounds of `pass_s`, in the place of their clips
app_rescue(h, ids: [u32], at_s: f64, offset_s: f64, pass_s: f64, takes: u32, take: u32, idea: u32) -> bool    the same for recordings that were cut off, each on a new track from second `at_s` of the song; the track `idea` goes if it is still as it was made
app_idea_track(h) -> u32    the track that an idea is being recorded on, or 0
app_rescue_notes(h, track: u32, at_s: f64, whole_s: f64, until_s: f64, events: [f64]) -> bool    the notes of a take that was cut off, which went round from until_s back to at_s, 0 without a loop; four numbers an event: 0 key up, 1 key down, 2 wheels, 3 pressure, then the second of the take and pitch (128 more for a hit that a held key repeated) and velocity, bend and modulation, or pressure and 0
app_rescue_added(h, track: u32, at_s: f64, whole_s: f64, until_s: f64, events: [f64]) -> bool    the same for a take that added its notes to the clips on the track, which keep theirs; it also knows 7 a key under the pedal went up (1) or down (0) with its pitch, 8 keys began (1) or stopped (0) to erase, 9 the last round was taken back
app_erase_keys(h, on: bool) -> bool              Delete went down or up; while a take adds notes, the keys that are down erase theirs. False if it is not for that
app_take_note(h, at_s: f64, pitch: u32, velocity: f64, on: bool, track: u32 = 0) -> bool     a key played during a take, from its first beat; negative in the count-in
app_take_lift(h, at_s: f64, pitch: u32, up: bool, track: u32 = 0) -> bool     a key went up while the pedal holds its note, or down again; false unless the take adds notes
app_take_repeat(h, at_s: f64, pitch: u32, velocity: f64, on: bool, track: u32 = 0) -> bool     the same for a hit of a held key that repeats
app_take_wheels(h, at_s: f64, bend: f64, modulation: f64, pressure: f64, track: u32 = 0) -> bool     where both wheels and the pressure are from a second of the take on
app_take_finger(h, at_s: f64, pitch: u32, what: u32, value: f64, track: u32 = 0) -> bool     the finger on one key: `what` 0 is its bend (−48 to 48 semitones), 1 its brightness (−1 to 1), 2 its pressure (0 to 1)
app_note_tracks(h, mut out: [u32]) -> u32        the tracks of a take that get notes, the first one first; `track` above is one of them, 0 for the first; words needed
app_players(h, text: [u8]) -> bool               what is connected to play with, a line each: kind (0 MIDI, 1 and 2 game controllers), track, its name, name of the device, with tabs between; track 0 finds it by name
app_player_ties(h, mut out: [u8]) -> u32         after request 922: the track and its name for each of those lines, with a tab between; bytes needed
app_player_tracks(h, mut out: [u32]) -> u32      two words for each: its track (0 if it cannot sound, 4294967295 for the selected one), and whether each note bends there on its own; words needed
app_wheel(h, x: f32, y: f32, dx: f32, dy: f32, mods: u32) -> bool    scroll, Ctrl+wheel zoom, Alt+wheel over the track headers for their height; true if handled
app_launch(h, mut out: [f64]) -> u32             takes the oldest launch: action, id, grid and expected of bl_launch, and at_s; 0 when there is none
app_launched(h, code: u32)                       the engine's answer to it
app_launches(h, values: [f64]) -> bool           layout of bl_launches, empty while all tracks follow the song
app_switches(h, values: [f64]) -> bool           layout of bl_switches, with the frame on the audio clock in place of the frames ago
app_capture(h, action: u32, id: u32, frame: f64, asked: f64, beat: f64) -> bool    a launch the engine accepted, for capturing
app_capture_key(h, track: u32, at: f64, ahead: f64, pitch: u32, velocity: f64, on: bool) -> bool    a key that was heard `ahead` seconds after the song was at second `at`
app_practice_key(h, track: u32, at: f64, ahead: f64, pitch: u32) -> bool    the same while practising; `ahead` is negative before the end of a count-in
app_cell_take(h, mut out: [f64]) -> u32          a recording into cells to begin, 11 numbers and 3 for each further track of notes, see `cell_request` in app/cell_take.blood; 0 if none
app_cell_began(h, joined: bool) -> bool          its first beat has come; joined if its notes go into a cell that plays already
app_cell_loop(h, samples: [u32], seconds: f64) -> bool    makes the cells, a sample for each track that records sound
app_cell_ids(h, mut out: [u32]) -> u32           the cells just made, to launch
app_cell_done(h) -> bool                         it is over or was taken back
app_touch(h, on: bool)                           larger targets in the launcher, for fingers
app_pointer(h, kind: u32, x: f32, y: f32) -> u32 the pointer used now (0 mouse, 1 finger, 2 pen, 3 a finger that was just lifted, after which the buttons for fingers show, 4 one held still, whose hint stays until the next touch) and where; returns what a finger or pen that sets off there does: 0 takes hold, as a pen does nearly everywhere, 1 scrolls, 2 takes hold sideways and scrolls up and down, 4 presses at once, 5 the same with a menu when held still; 8 is added where a finger is on a handle of the lanes or on a note
app_held(h) -> u32                               the keys that the buttons for fingers hold down: 1 Ctrl or Cmd, 2 Shift, 4 Alt
app_cursor(h) -> u32                             the mouse cursor for where the pointer is or what it drags
app_sampled_open(h, kind, name: [u8], file: [u8], frames) -> bool  sounds of an SF2 file without its recordings (0) or of SFZ, Decent Sampler and MPC texts as JSON (1); with an MPC program among them, audio files are listed with an empty text
app_tuning_file(h, name: [u8], scl: [u8], kbm: [u8]) -> bool  tunes the song to a Scala file, with an empty `kbm` if it has no keyboard map
app_sampled_place(h) -> u32                      the instrument that a file opened now would replace, or 0; the host asks when a file is chosen and once it is read
app_sampled_needs(h, mut out: [u8]) -> u32       recordings of the sound being loaded as JSON, with `bytes` for one of an SF3 file (Ogg Vorbis); bytes needed, 0 once cancelled
app_sampled_twin(h, id, after) -> u32            the next sample above `after` that looks like this one, or 0
app_sampled_add(h, ids: [u32], about: [f64]) -> bool  makes the instrument; rate and loop of each recording's own file in `about`
app_recordings_wanted(h) -> bool                 files dropped now are for a new instrument
app_recordings_open(h, names: [u8]) -> bool      begins one from a JSON list of paths
app_recordings_unsure(h, mut out: [u32]) -> u32  the places in that list whose pitch the host has to find
app_recordings_heard(h, index, dur, rows: [f64]) -> bool  its notes as length, key and cents above it; none if nothing was heard
app_recordings_place(h) -> bool                  asks to load them all, with request 178
app_zones_job(h, mut out: [u8]) -> u32           work on recordings for the zone panel as JSON; 0 once it is not wanted
app_zones_done(h, id, rows: [f64]) -> bool       its results, see `Model.zones_done`; false and the host takes back what it made
app_zones_sfz(h, device, flac, mut out: [u8]) -> u32  a sampled instrument or drum kit as JSON: name, SFZ text, and a path for each recording
app_six_open(h, name: [u8], data: [u8]) -> bool     lists the voices of a `.syx` file to choose from; false after a notice if there are none
app_reaper_open(h, name: [u8], data: [u8]) -> bool  preview a UTF-8 RPP without changing the song
app_reaper_needs(h, mut out: [u8]) -> u32        requested path strings as JSON, same size convention as app_live_needs
app_reaper_backwards(h, mut out: [u8]) -> u32    1 for each path that is played backwards, of which the host stages a turned copy
app_reaper_found(h, found: [u8]) -> bool         one flag per requested recording
app_reaper_build(h, ids: [u32]) -> bool          after Import only, one sample id per path, 0 to skip a recording
app_fm_bank_open(h, name: [u8], data: [u8], x: f32, y: f32) -> bool  shows the voices of a DX7 in a file dropped there; false after a notice if there are none
app_lmms_open(h, name: [u8], data: [u8]) -> bool  preview an unpacked UTF-8 LMMS project without changing the song
app_lmms_needs(h, mut out: [u8]) -> u32          the paths of its recordings as JSON, same size convention as app_live_needs
app_lmms_found(h, found: [u8]) -> bool           one flag per recording
app_lmms_build(h, ids: [u32]) -> bool            after Import only, one sample id per path, 0 to skip
app_hydrogen_open(h, name: [u8], data: [u8], kit: bool) -> bool  preview a `.h2song`, or with `kit` the `drumkit.xml` of a kit, without changing the song; false if the file holds the other
app_hydrogen_needs(h, mut out: [u8]) -> u32      the paths of its recordings as JSON, same size convention as app_live_needs
app_hydrogen_found(h, found: [u8]) -> bool       one flag per recording
app_hydrogen_build(h, ids: [u32]) -> bool        after Import only, one sample id per path, 0 to skip; a kit goes into the open song
app_tracker_open(h, name: [u8], data: [u8]) -> bool  preview a tracker module without changing the song
app_tracker_needs(h, mut out: [u8]) -> u32       its samples as JSON: name, rate, channels and frames
app_tracker_sound(h, index: u32, mut out: [f32]) -> u32  the audio of one of them, all of the left channel first; numbers needed
app_tracker_build(h, ids: [u32]) -> bool         after Import only, one sample id for each of them
app_reaper_save_plan(h, mut out: [u8]) -> u32    takes down the song for "Save as REAPER project" and gives its recordings and the tracks to render as JSON; 0 unless saving
app_reaper_save_input(h, place: u32, mut out: [f64]) -> u32    the plan of one of those tracks; 0 after a notice if it cannot be made
app_reaper_save_rendered(h, place: u32, seconds: f64) -> bool  how long its audio has become
app_reaper_save_text(h, mut out: [u8]) -> u32    the `.rpp` file; bytes needed
app_reaper_save_state(h, state: u32, progress: f64, note: [u8])    0 stopped, 1 at work, 2 done, 3 failed, for the panel
app_aaf_save_plan(h, rate: f64, mut out: [u8]) -> u32    takes down the song for "Save as AAF session", in frames at `rate`, and gives its recordings and what to render as JSON; 0 unless saving
app_aaf_save_input(h, place: u32, mut out: [f64]) -> u32    the plan of one of those renders; 0 after a notice if it cannot be made
app_aaf_save_made(h, facts: [f64]) -> bool       year, month, day, hour, minute, second, two numbers by chance, and of each file its frames (0 if missing), channels and how much louder it has to be played; then writes what lies around the files, false after a notice
app_aaf_save_file(h, tail: bool, mut out: [u8]) -> u32    what lies before the files, or behind them; bytes needed
app_aaf_save_state(h, state: u32, progress: f64, note: [u8])    0 stopped, 1 at work, 2 done, 3 failed, for the panel
app_dawproject_open(h, name: [u8], data: [u8]) -> bool  preview a UTF-8 DAWproject `project.xml` without changing the song
app_dawproject_needs(h, mut out: [u8]) -> u32    requested archive audio paths as JSON
app_dawproject_found(h, found: [u8]) -> bool     one flag per requested archive audio path
app_renoise_turns(h, mut out: [f64]) -> u32       for each path of a Renoise song the frames of a loop back and forth, whose way back the host writes behind it; 0, 0 for none
app_dawproject_build(h, ids: [u32]) -> bool      after Import only, one sample id per path, 0 to skip
app_dawproject_export(h, mut out: [u8]) -> u32   current song as DAWproject `project.xml`
app_dawproject_export_plan(h, mut out: [u8]) -> u32  JSON manifest of audio clips and renderable tracks for saving
app_ardour_open(h, name: [u8], data: [u8], midi_names: [u8], midi_sizes: [u32], midi: [u8]) -> bool  preview an `.ardour` file with its MIDI files (names on lines); the rest is `app_reaper_*`; called again when the user adds MIDI files
app_ardour_rights(h, mut out: [u8]) -> u32       JSON: for each file of that preview the one with its right channel, or ""
app_audacity_open(h, packed: bool, name: [u8], data: [u8]) -> bool  preview the document of an Audacity project, packed (`.aup3`) or as text (`.aup`)
app_audacity_needs(h, mut out: [u8]) -> u32      its folder and its recordings as JSON, each a list of pieces for each channel
app_audacity_found(h, pieces: u32, missing: u32) -> bool  how many pieces of audio there are, and how many cannot be found
app_audacity_build(h, ids: [u32], lost: [u32]) -> bool  after Import only, one sample id per recording, 0 to skip, and its missing pieces
app_song_mix(h, json: [u8]) -> bool             on a hidden app with the samples: makes its song a set of them, as `SongMix` in `app/song_mix.blood`; false if they do not fit
app_aaf_begin(h, size: f64, name: [u8]) -> bool  begins to read an AAF session of so many bytes
app_aaf_wants(h, mut out: [f64]) -> u32          the parts of the file that are needed next, each its place and length in bytes
app_aaf_feed(h, data: [u8]) -> u32               takes them in a row: 0 after a notice, 1 if more are needed, 2 once the preview is open
app_aaf_needs(h, mut out: [u8]) -> u32           its recordings as JSON, read again after Import, as the user can ask for single channels: where each lies in the file, or the name of the file beside it
app_aaf_found(h, files: u32, missing: u32) -> bool  how many files lie beside it, and how many cannot be found
app_aaf_build(h, ids: [u32], lost: [u32]) -> bool  after Import only, one sample id per recording, 0 to skip, and 1 where a side is missing
app_live_begin(h, name: [u8], size: u32) -> bool  begins to read a Live set in steps; `size` is about how long its XML is
app_live_add(h, bytes: [u8]) -> bool  takes the next piece of the XML; false after a notice if there is too much
app_live_read(h) -> f64      reads for a millisecond or so and returns the share that is done: at 1 the app asks for the audio; below 0 the set is
                             refused, after a notice that says why. It waits just before 1 while something is dragged
app_live_drop(h)             forgets the set that is being read
app_live_open(h, name: [u8], xml: [u8]) -> bool  does all that at once, for the tools
app_live_clip(h, name: [u8], xml: [u8], x: f64, y: f64) -> bool  the same for a Live clip, which goes into the open song at this point
app_live_needs(h, mut out: [u8]) -> u32          JSON of its files, sources and conversions; bytes needed, writes only if `out` is large enough
app_live_converted(h, source: u32, data: [u8]) -> bool    supplies base64 VST3 state once for a requested VST2 instance
app_live_settings(h, source: u32, json: [u8]) -> bool     what that VST3 version calls its settings, a list of { id, name, value }, for its automation
app_live_found(h, found: [u8]) -> bool           one number per file: 0 missing, 1 found, 2 by its place alone
app_live_looking(h, files: u32) -> bool          files looked through so far; false if the search shall stop
app_live_unsure(h, json: [u8]) -> bool           for each file the folder of another with only the same name, or ""
app_live_build(h, ids: [u32]) -> bool            replaces the project; one sample per source, 0 where there is none; a clip or tracks go into the open song instead
app_import_text(h, mut out: [u8]) -> u32         the lists of the song's imports as text, for request `228`; 0 without an import
app_day(h, year: u32, month: u32, day: u32) -> bool  the day by the person's clock, for the lists of imports; the page tells it before each import
app_lost_needs(h, mut out: [u8]) -> u32          the files and sources that the imports of the song still miss, as JSON like `app_live_needs`
app_lost_build(h, ids: [u32]) -> bool            puts found audio in: one sample per source of the last `app_lost_needs`, 0 where there is none; false if a track is frozen
app_live_report(h, mut out: [u8]) -> u32         what became of the last set as JSON: `notice`, `came`, `changed`, `left_out`; for tools/live_sets.mjs
app_finish(h, state: u32, values: [f64], text: [u8]) -> bool    finishing the mix: 0 no result, text says why; 1 mixing and 2 working, with the part done; 3 done, with the numbers of `master_report`; 4 a file was written, with 1 if its peaks are over the limit; false if the app did not ask
app_finish_file(h, mut out: [u8]) -> u32         JSON of the format, bits, bit rate and details for the file of effect `150`; writes only if `out` holds it
app_tracks_json(h, mut out: [u8]) -> u32         tracks to put into a file (effect 144) or to add (146); bytes needed
app_tracks_open(h, name: [u8], json: [u8], audio: [u32]) -> bool     previews a file's tracks; `audio` lists the recordings that came with it
app_tracks_audio(h, mut out: [u32]) -> u32       pairs of a sample id in the plan and one in the previewed file; numbers needed
app_tracks_add(h, json: [u8], pairs: [u32]) -> bool    adds tracks; pairs of a recording's id in `json` and a complete sample's
app_file_pending(h) -> bool                     wait before delivering another desktop file during the open question, effect 26 or a Live or REAPER preview
app_file_ready(h)                                the host has a project file; asks first if the open one is not saved, then effect 26
app_file_saved(h, revision: u64)                 a project file holds the project as it was at this `app_revision`
app_export_formats(h, mask: u32)                 compressed formats the browser can write: bit 0 Opus, bit 1 AAC
app_export_load(h, json: [u8]) -> bool           restores remembered export dialog choices; false leaves them untouched
app_listening_info(h, mut out: [u8]) -> u32      request 258, the title, top-level groups, named parts, seconds and timed lyrics as JSON
app_credits(h, mut out: [u8]) -> u32             title, credits, tracks that play and recordings in use as JSON; bytes needed
app_credits_set(h, json: [u8]) -> bool           replaces the credits, one undo step
app_credits_leave(h) -> bool                     takes them out of a song for others unless they may stay; true if there were any
app_song_video(h, mut out: [u8]) -> u32          request 350, name, artist, length, start marker and timed lyrics, with the times of their words, for a video to post, as JSON
app_fit_name(h, mut out: [u8]) -> u32            request 308, the name of the variant for a song of another length; 0 bytes if nobody asked
app_fit_length(h, go: bool) -> bool              the long song is kept, so the open one takes its new length; with false it stays
app_listening_jump(h, seconds: f64) -> bool       moves the start marker to a note from a listener, refused while recording
app_listening_notes(h, json: [u8]) -> bool        adds notes from listeners, a list of { seconds, text }, to the notes to oneself in one undo step; false and no change if they cannot be read or do not fit, and while recording
app_export_settings(h, mut out: [u8]) -> u32     JSON of current export choices and resolved range; writes only if `out` holds it
app_export_state(h, state: u32, progress: f32, peak_db: f32, lufs: f32, bytes: f64, note: [u8])
                                                 state 0 idle/stopped, 1 running, 2 finished, 3 failed
app_convert_files_takes(h) -> bool               whether dropped files go into the list of "Convert files…", because it is open
app_convert_files_plan(h, mut out: [u8]) -> u32  what to make as JSON for effect 310; 0 unless files are being converted
app_convert_files_news(h, json: [u8]) -> bool    files for the list, what became of them and how far the work is
app_loop_pack_plan(h, mut out: [u8]) -> u32      the loops to make as JSON for effect 283; 0 unless a pack is being made
app_loop_pack_input(h, place: u32, mut out: [f64]) -> u32    the plan of one of them; 0 if it cannot be made any more
app_loop_pack_midi(h, place: u32, mut out: [u8]) -> u32      its notes as a MIDI file; 0 without any
app_loop_pack_state(h, state: u32, progress: f64, note: [u8])    0 stopped, 1 at work, 2 done, 3 failed, for the panel
app_click_track_plan(h, rate: f64, mut out: [u8]) -> u32     prepares the click for the band at a rate, and what to make as JSON for effect 314
app_click_track_sound(h, from: f64, mut out: [f32]) -> bool  its sound from a frame on; false before the plan
app_click_track_place(h, sample: u32) -> bool    puts its recording on a muted track, in place of an older one
app_click_track_state(h, state: u32, progress: f64, note: [u8])    0 stopped, 1 at work, 2 done, 3 failed, for the panel
app_click_tracks(h, what: u32, mut out: [u32]) -> u32    what no mix may have: 0 tracks with nothing but such clicks, 1 the sounds of
                                                 clicks in clips, 2 tracks where one is baked in with other clips; numbers needed
app_export_film(h, seconds: f64, note: [u8])     duration with note “WebM” for WebM or empty for MP4 and MOV, 0 with reason on failure
app_export_picture(h, name: [u8])                name of the picture chosen for exports; empty if there is none
app_sync(h, state: u32, json: [u8]) -> bool      state 0 off, 1 unavailable, 2 on; JSON with ports, following name, problem, and for MIDI timecode timecode (whether it leads), rate (0 24, 1 25, 2 29.97 drop, 3 30) and start; leads is true while the song runs by another machine, whose loop then rests (`session/following.blood`), and partial if the browser refused system exclusive messages
app_sync_config(h, mut out: [u8]) -> u32         JSON of chosen input and outputs with offsets in ms, timecode, rate and start; writes only if `out` holds it
app_follow_tempo(h, bpm: f64) -> bool            sets song tempo from an outside clock without adding an undo step
app_tours(h, set: u32) -> u32                    the first steps done, a bit each, and 16 when their button is hidden; up to 31 sets them, others only ask
app_transport_state(h, mut out: [f64]) -> u32    [playing, bpm, whether it goes round the loop, loop_start_beats, loop_end_beats, beat_at_0, start_marker_seconds]; bpm at the playhead, a beat is beat_at_0 + seconds × bpm / 60; writes only if `out` holds 7
```

`app_import_end` completes nothing by itself: a sample is ready once every declared frame has been fed. The first audio
of a project that still has the default tempo sets the tempo, if one was recognised. A tagged loop instead follows
the project tempo. The host gives `app_import_loop` the file tempo and a separate measurement. A difference over 3%
offers the measurement in the status bar. The loop flag and offer live only in this window. The clip keeps its tempo.
`web/tags.js` reads WAV acid, AIFF basc and CAF basc or Apple Loops UUID chunks. The beat count and decoded length
give the tempo when needed. `web/wav-place.js` writes acid for both WAV loops and packs.

Effects: `1` play from arg seconds, `2` stop, `3` seek to arg seconds, `4` choose audio files, `5` start export with `app_export_settings` (4 copy the details as text, 2 the versions of `app_versions_job`),
`6` load the demo project, `7` start a new project (the host clears stored samples), `11` choose an Ableton Live set, `12`
choose the folder with its audio (arg 0), take the files that have only the right name (1) or choose the folder for all that `app_lost_needs` names (2), `13` convert that audio and build the project,
`14` measure the main track (arg 1 start or start again, 0 stop), `15` measure the file an export would write, `16` stop the running export, `225` hide and check the song’s video on opening Export (0, answered with `app_export_film`) or restore its window on closing (−1), `226` choose the picture for exports (0) or remove it (1), `24` save a copy to a project file, `25`
choose a project file, `26` open the chosen project file, `40` the preferences were opened, `41` ask to see the output
devices, `42` play through device arg (0 is the default), `301` use the output at place arg of `app_seconds` as the second one (0 none), `302` read `app_second` again, `460` play through the driver at place arg of `app_drivers` (0 the browser), `461` change its rate (place arg), buffer (1000 + place) or outputs (2000 + place), `462` show the driver's own window, `463` play a test tone, `43` ask the browser to keep
storage, `1031` keep the number of `app_track_hues`, `1458` keep the colour arg (0xRRGGBB) for `app_own_colour`, `44` find the companion app (0), start it (1) or open the page to download it from (2), `45` ask it to show a code, `46` pair with the code arg, `47` look for new plugins, `48` show the window of the plugin with device id arg, `88` use theme arg (the numbers of `app_appearance`; 9 and 10 are the usual and the second track colours, 11 keeps the theme that `app_theme_text` gives, 12 sends the kept look again), `89` make the interface arg percent large, `231` use language arg (the codes of `app_language`), `91` use motion arg (0 system, 1 less, 2 full), `280` lend the piece of the recording with id arg that `app_sample_wanted` names, `234` play the key below an instrument (see [Keys below an instrument](#keys-below-an-instrument)), `195` list the settings of the plugin with device id arg, `196` get the texts of one, with arg the device id plus 2^31 times its place in that list, `260` tell the fingers of a MIDI keyboard apart in the way arg says (see `app_finger_mode`), `90` open the tuner,
`95` turn MIDI sync off, `96` turn MIDI sync on (asks the browser for MIDI devices), `97` apply the MIDI sync choices from `app_sync_config`,
`138` choose MIDI files (0) or sheet music (1) (arg 0) or Guitar Pro files (1), `139` save the MIDI file of `app_midi_file` (arg 0 the song, 1 a track, 2 clips), `144` put tracks into a file (0) or choose one (1), `145` the plan now holds a friend's tracks (1) or only the song (0), `146` add tracks, `252` display the pages from `app_sheet_file`, `168` save the MusicXML file of `app_sheet_file` (arg 0 the song, 1 a track, 2 clips), `288` choose a lyrics file, `289` save the lyrics file of `app_lyrics_file` (arg 0 LRC, 1 SubRip, 2 text, 3 WebVTT), `169` turn the computer keys into notes (1) or shortcuts (0), `253` have held keys repeat every arg beats (0 for not at all), `170` ask for MIDI keyboards, `171` the next take has notes beside audio (1) or only notes (2), and 2 more if they join the clips that are there, `172` the next take goes round the loop, which ends at arg seconds, `246` and `247` the next take is only what lies between arg of the first and arg of the second, in seconds, `175` store the own sounds (0) or bring the recordings of the sound with id arg, or with -1 those of the copied devices, into the song, `176` save the marked own sounds to a file (0), choose a file of them (1), store those just added from it (2), play the one to listen to (3), stop it (4) or let go of the file (5). `200` look for Live sets in a folder (arg 0) or on the computer (1), or connect to a known companion (2), `201` stop that (1) or go on (0), `202` open the set at place arg of the list, `203` read the backups too. `181` make the audio that `app_render_request` names. `268` record the instrument that `app_copy_request` describes (1) or stop that (0). `10` is kept for the
[design of stretched clips](design/devices-and-notes.md#6-new-exports-and-effects).

`300` opens the page of Bloodsynth (0) or its licence in the site (1), or the page of Drip Synth (2) or its licence (3), notice (4) or Apache licence (5) in the site. `375` chooses a `.syx` file for Six operators; `app_six_open` gets it.

`290` chooses an Audacity project (0) or the folder with its audio (1), fetches that audio and calls `app_audacity_build` (2), or forgets the project (−1).
`web/audacity.js` finds the document and each piece of audio in the SQLite file itself and reads only those pages. The recordings
are put together one after another, so the file is never whole in memory.

`402` chooses an AAF session (0) or audio beside it (1), fetches its audio and calls `app_aaf_build` (2), or forgets the session (−1).
The package `aaf/` reads the lists of the file step by step: `app_aaf_wants` names parts of the file and `web/aaf.js` hands them
over. Recordings inside the file are only named, and the page decodes them straight from it.

`92` manages MIDI controllers (`0` connect, `1` disconnect, `2` refresh, `3` cancel learn, `100 + index` remove assignment), `93` starts learn mode for the key returned by `app_controller_learn`, `94` adds a Mackie Control desk (up to two, `0` clears both, otherwise `input + 1024 * output` counted from 1).
`app_controllers(handle, state, text) -> bool` receives state (`0` disconnected, `1` connected, `2` refused, `3` learning) and tagged lines (`E` error, `L` learning label, `I` input, `O` output, `P` paired indices, a line for each desk, `B` number of desks, `N` suggested indices, `A` assignment label). `app_control_snapshot(handle, out) -> u32` writes tab-separated mix and transport state. `app_control_gesture(handle, op, kind, track_id, value) -> bool` applies `0` begin (`value` 1 for a finger on a fader that `2` lets go; with **Write** it holds the control for so long), `1` set, `2` commit, `3` press, or `4` press a pad, without trapping. With `4`, `kind` is 0 cell, 1 row, 2 stop a track, 3 stop all, 4 all back, 5 Capture, 6 to 9 move the pads up, down, left and right, 10 lets go of a cell and 14 of the L key, 15 holds Throw and 16 lets go of it (`track_id` 0 for a pad, 1 for the key), 18 goes to the position `value` of the macros of `track_id`, 17 only tells whether a key holds it, 11 to 13 are for repeating held keys; `track_id` is the row (for 2 the track) and `value` the column of a cell, both counted from where the pads begin (`Model.launch.pad_row` and `pad_col`, `app/pads.blood`). In settings these are `pad.cell.ROW.COL`, `pad.row.ROW`, `pad.stop.COL` and `pad.NAME`; `pad.fill` learns a whole box from two corners. The snapshot's line `G`, then 1 while capturing, then a digit for each cell (0 empty, 1 filled, 2 waiting, 3 playing; rows separated by commas) lights the lamps. `web/pads.js` knows how boxes number and light their pads. A pad that has a place gives no note to `web/note-input.js`, and its launch goes to the engine before anything is drawn. For `1` the kind is 0 Main volume, 1 volume, 2 pan, 3 to 10 the macros of a track, or of Main for track 0, and 32 the crossfader. The line `X` has its place, only while a track is on a side. A line `K` of the snapshot has the track, place, value and name of a macro. Assignments and desk pairing live in `web/settings.js`, never in the project; MIDI is requested only when connecting.

For motor faders the snapshot includes `H` and a hidden track id, `R` and a return id in mixer order, `P` with a track id (0 for Main), the number and the name of a position of its macros, and `S` with source id,
return id and normalized send gain. Kinds from 34 up set the send of `track_id` to the first return, second and so on.
Both desks read the same snapshot and bank together in steps of sixteen once all faders are released.

Knobs that follow the open panel are in `web/follow-knobs.js` (which knobs, how each counts, taking over) and
`app/follow_knobs.blood` (what they move). `92` with `4` learns them, `5` ends that early, `6` forgets them, `7` or `8` has a knob
wait for the present value or move it from where it is, and `9` or `10` puts settings or macros first. The report has a line `F`:
how many knobs there are, then those two choices as 0 or 1. The snapshot has a line `F` for each knob that moves something now, in
their order: the control as `track.target.param`, its place from 0 to 1, and for a switch or choice the steps from the first to the
last, else 0. `app_control_gesture` with `5` turns knob `kind` to `value`, `6` ends the undo step of that, `7` says that the knob,
which stands at `value`, has not reached its control yet, and `8` goes to the settings before (`kind` 0) or after (1). A turn goes
the way of a slider: **Write** writes it, and a control with a lane or a macro refuses it. An assignment by hand takes its knob
first. In settings the two buttons are `pad.knobsBack` and `pad.knobsOn`. After a reload the host connects again only if knobs were
learned and the browser needs no question.

SF2 and SFZ instruments use `177` to choose a file (0) or a folder (1) and `178` to load the recordings of the chosen sound;
`179` is kept for them. See the [design](design/sampled-instruments.md).

`278` chooses a tracker module (0), imports its samples and calls `app_tracker_build` (1), or forgets it (−1).
`240` chooses recordings for a new instrument, `243` does the work of `app_zones_job` with the number arg, and `244` saves what
`app_zones_sfz` says as a ZIP: arg is twice the device, and one more for FLAC. `Session.set_zones` changes the zones of an instrument, which makes new material: the host then
reads a whole plan and uploads the recordings.

`188` chooses the Scala file of a tuning, with its keyboard map. `189` plays one or two keys of the tuning panel: arg is the first key, or the first plus 128 times one more than the second, or −1 to end them. The page plays them on the track that notes played by hand go to, so they follow the song's tuning.

Browsers prepare each part of `engine.wasm` when it first runs, which takes longer than a block for the first notes of a sampled
instrument. So the worklet plays a few on a second engine before there is sound (`web/warm.js`).

LMMS import uses `284` to pick a project (-1 forgets the open one), `285` to add recordings (1 for a folder) and `286` to build the
song. `web/lmms.js` unpacks `.mmpz`; matching and staging are those of REAPER.

Hydrogen import uses `338`: 0 picks a song or a kit, 1 imports it, 2 adds recordings or kits, 3 adds a folder and -1 forgets it.
`web/hydrogen.js` unpacks the TAR of a kit in memory, and refuses one that names a file outside its own folder.

REAPER import uses `151` to pick a project, `152` to add recordings (0 for files, 1 for a folder,
−1 to release the selection on cancel), and `153` to decode and import. The host matches only supplied
files, by the longest unique path suffix. ZIP contents stay in memory. Project paths never request
filesystem or network access. `app/reaper.blood` checks the folder layout and track limits before
resetting the session. `app/reaper_song.blood` and `app/reaper_devices.blood` turn the project into an `ableton.Set` with devices that
are ready, and `song_of` in `app/live_song.blood` makes the song from it, as for a Live set. So both imports share tracks, returns, plug-ins,
automation, limits and the report. A folder with items gets a separate child for them. Like Live import, replacement clears the
previous project's undo history. A path that is played both ways is asked for twice; the page reverses the samples of the second.

Ardour import uses `403` to pick the folder of a session. `ardour/` turns the session into a `reaper.Set`, with layers cut to what is
heard, so the preview, `152`, `153` and the song are those of REAPER. Ardour keeps a stereo recording as two files: `web/ardour.js`
joins them after decoding.

"Save as REAPER project" uses `287` to save (arg 0) or stop (-1). `web/reaper-export.js` calls the `app_reaper_save_*` functions,
renders the tracks that need it and makes the ZIP; `reaper/write.blood` writes the `.rpp` text.

"Save as AAF session" uses `335` to save (arg 0) or stop (-1). `web/aaf-export.js` calls the `app_aaf_save_*` functions and makes a WAV
file of 24 bits of every recording and render, all at the rate of the engine. `aaf/write.blood` writes only what lies before and behind
them, and the page puts them between, each from a multiple of 4096 bytes on. So the audio never passes through the memory of the app.

Recording effects: `8` close the device (0) or open it (1), `9` record from arg
seconds, `85` use the input at this place in the list, `86` beats of the next count-in (sent before `9`), `87` measure the
delay from playing a sound to recording it, `190` hear the inputs of `app_input_routes` through their tracks (1) or not (0, as at first and after
`8`), `191` leave out the effects whose delay is felt (1) or not (0), `193` play the note held in the editor (key × 128 + velocity from 1 to 127) or end it (−1), `331` strum the grip of `app_grip_plan`, `245` play a chord (the first key, plus 128 times the second, plus 128² times the third and so on), `236` play the notes of `app_sound_phrase` from their beginning (1) or stop them (0), `237` keep what `app_sound_marks` writes, `385` keep the best results of the ear games, all in one number, `386` keep what `app_ear_rounds` writes, `206` remember that the news were seen and open the guide at them (1) or not (0), `220` store what `app_stand_ins` (0) or `app_plugin_tags` (1) writes, `211` get ready what armed tracks record of the song, as `app_input_routes` tells, `212` the take of
the next `9` leaves the song alone and begins with its first sound. `2` also ends a recording. `450` to `452`: see “Waiting for sound”.

Practise…: `1045` counts in as many beats as `86` said and plays from arg seconds, without a recording. If `172` went before it, the
audio thread stops the song at that second, and the app asks for the next count and round. A report during a count has `wait`, the
seconds until the song begins. `web/practised.js` finds with it where in the song a key belongs, and `app/practice_notes.blood`
compares the keys of a round with the notes of the track.

Effect `154` launches cells: the host takes all requests with `app_launch`, passes them to the engine and answers each with
`app_launched`. 155 to 157 are kept for the launcher.

Beats: `112` finds the beats of the clip with id arg, `113` plays it with clicks from second arg on (negative stops),
`114` looks again with `app_beats_hints` (−1 when the panel is closed); see [The Beats panel](#the-beats-panel).

Line up: `109` starts aligning the selected audio clips to the first one in `web/align-worker.js` using `align.wasm`
(`app_align_targets` gives `[ref_id, target_id...]`, `app_clip_source` reads each clip's slice, `app_align_progress` reports
0..1, and `app_align_apply` moves the target clips in one undo step without stretching, or none if one of them does not fit
or fits in several places); `110` cancels the running worker;
`111` notes completion.

Match the timing: `109` with −1 makes the doubles that `app_words_request` describes as JSON, and `110` with −1 ends that; see
[Matching the timing of doubles](#matching-the-timing-of-doubles).

Even out: `276` measures the clips of the panel "Even out…" (0), or its track and the rest of the song (1), in `web/ride-worker.js`;
`277` stops that. `app_ride_clips` gives `[track, clip...]`. For each clip the worker answers with a level in dB for every 20 ms of
what it plays, in the same order (`app_ride_levels`). For the song it renders the plan twice, without the devices of the main track:
the track alone after its fader, and everything else (`app_ride_song`, from the start of the song). `app_ride_progress` reports
0..1, or −1 for a failure. The phrases and lines are made in the app by `ride.even_out`, again after every change of a setting, and
drawn over the clips until `app/ride.blood` applies them with `Session.set_level_line`. A clip that needs more points than a line may
have is split in pauses in the same undo step.

Sound like this one: `312` compares the voices in the clips of the panel in `web/alike-worker.js` (1), or stops that (0). `app_alike_clips`
gives `[good, clip...]`, without the clips that are left out. The worker plays each clip with its gain and level line into the `reference_voices_*` functions of
`reference.wasm`, which average the spectrum while the voice sounds, take away the noise of the pauses and fit six broad bands and a
level, none beyond 9 dB. `app_alike_found` takes the numbers of `reference_voices_finish`: 0 (or 1 and 2 if the good or the other
clips have too little voice), shape, frequency, Q and gain of each band, the level, and how long each side dies away after words, in
seconds for 60 dB or 0 if noise hides it. After these 28 comes the level that each clip needs by itself behind the bands. No numbers stand for a failure. `app/match_clips.blood` holds the result in an open gesture
while its panel is open, as "First balance…" does, on a copy of the good clip's track.

Support with a sound: `291` listens to the clips of the panel (1) or stops (0); `292` compares the sample in its argument with their hits.
See “Supporting a recorded drum”.

Similar sounds: `400` starts the search with the number in its argument, as `app_similar_ask` describes it, or stops (0). See “Similar sounds”.

Turn into drums: `390` listens to the clip in its argument (0 stops and forgets it); `391` plays the group in its argument, counted from 1, or below zero one hit,
counted from -1 down.
See “Drums from the mouth”.

Own tables: `297` with 0 chooses a file, with a sample id stores the table that `app_table_made` gives (an import of sounds made for Vital asks once for each table), and with a negative id wants the audio of
that sample for `app_table_picture`. `298` saves the sample in its argument as a WAV file with a `clm ` note, and with 0 plays the wave
that the panel has chosen, from `app_table_wave`. `web/own-table.js` does both.

Amp captures: `333` with 0 chooses a `.nam` file for `app_capture_open`, and with a sample id stores the capture that `app_capture_made` gives.
`web/amp-capture.js` does both.

Clip tool effects use **67** with argument **0** to start a job or **1** to apply its prepared result.
**100** trims the clip to the range of the prepared result.
**68** stops the job and discards its result. **69** controls listening (0 stop, 1 Before, 2 After, 3 what a repair removed: Before minus After).

Idea effects: `55` make the idea and loop it, `56` stop that or an addition under way, `57` add the idea to the song.

Built-in sounds: `75` play the chosen one, `76` stop it, `77` make the one of wish arg and place it.
`228` copy the text of `app_import_text`.
Own sample folders: `216` show what is kept (−1), choose a new folder (0) or open the one with id arg again, `217` forget the one with id arg, `218` keep the stars and the sounds used last (`app_samples_marks`).
Kits from a folder: `305` choose a folder (0), take the one with id arg from the list of sounds, or read what a kit needs (−1).

Finishing effects: `148` starts, with 1000 × target (0 streaming, 1 loud, 2 quiet, 3 keep the level) + percent, `149` plays
the result (0 stop, 1 before, 2 after, equally loud; 3 before and 4 after at the real loudness), `150` gives up the work or the result (0) or saves it as `app_finish_file` says (1).

Cursors: `0` plain, `1` move, `2` trim, `3` fade, `4` track height, `5` seek or select time, `6` scroll, `7` change a value
up and down. `web/blood-ui/host.js` asks after every step and turns them into CSS cursors.

The mixer (`app/mixer.blood`) takes the place of the arrangement, by its button or the M key. It keeps no values of its
own: it shows and changes the same tracks, selection and peaks. What it is scrolled to is part of the view, and so are the
held overload marks. The arrangement's view waits unchanged. The effects panel opens below its strips.

The effects panel (`app/devices.blood`) takes the place of the clip detail. It shows the chain of one track, or of the
main track, and the settings of one effect in it. Which track and effect it shows is part of the view. Names, units and
ranges come from `catalog`, so a new kind of effect appears without new code; a few have a drawing of their
own, which repeats the formula of `fx/equaliser.blood`.

The field of Which notes is in `app/which_notes_area_show.blood`. `Session.which_notes` says what becomes of each note of a clip, by running
them through `notefx` as the plan does, and the keys of the hand go through a `notefx.Effect` of the app.

The pictures of the other effects are in `app/effect_pictures.blood`. What they show comes from `fx/pictures.blood`, which runs an effect on
a short sound or uses its formulas, so `app` depends on `fx` for these functions only. Its tests hold them to what the effects do.
Handles go through `write_setting`, like the sliders. The multiband compressor draws its lanes in `app/multiband_lanes_show.blood`.
`app/random_dice_show.blood` draws what Random did to the last 16 notes. `Session.random_moves` has it for the clips of a track, from the same
rows as the plan, so chances count from the first note of the song and not from where playback begins. Keys played by hand go through an effect
of its own in `DiceShow`, which begins anew when `app_note_effects` has other effects or another track, as the engine's does.

`app/space_show.blood` draws the sphere of Space in any size. `EffectMeters.space` keeps its light: reports of the effect feed it, `fade_space`
lets it fade before every frame by the time of the decay, and `space_shines` asks for frames only while there is light.
`app/wooden_body_shape_show.blood` draws the front of Wooden body in any size from the newest report alone, so it asks for no frames.

`app/moving_meter.blood` draws the meter at the right of every built-in effect from the last 90 reports; whatever else lies beside
the settings must leave it `moving_meter_w()`. A picture comes first, and the meter stands beside it where there is room.
`app/effect_meters.blood` shows the levels of the open effect and matches its level. The difference in loudness counts only once three
seconds were heard with the settings as they are, so that an old sound never sets a new level.

The instrument tab (`app/instrument.blood`) targets the same track before its effects. It shares the setting
controls and edit gestures in `app/devices.blood`. Only the tab, settings page, pad and layer selection belong
to the view. The session owns the instrument, its sample slots and parameter values. Matching those values
to a preset restores its displayed name after load or undo. The settings that effects start from are in
`catalog/effect_presets.blood`; `app/effect_sounds.blood` fits echoes named after a note length to the tempo at beat 0. A preset, a file assignment with its pad source,
or a change to the sampler window and its dependent points is one session edit.

Track heights and folding are part of the view: they are neither saved nor undone. While a drag scrolls the lanes, the app
asks for a frame at a time through the header of `step_surface`.

The arrangement keeps the session order and track indices when a group folds. Each hidden row has zero
height and points to the folded ancestor that displays its clip outlines. This keeps hit testing, scrolling
and the stereo meter pairs aligned. Indentation shows membership even when a group is nested.

The track menu's Group action adds a group immediately above the selected track and routes it there in
one session gesture. Ungroup keeps the members. Delete asks whether to remove the group with its contents.
Drag a header onto a group or a member to join it, or onto an ungrouped track or below the last row
to leave. On release the session resolves the destination against the order at the start of the drag.
Add a return creates a destination for Send to… in the track menu. Both views use the mixer’s send controls.
Membership, order and post-fader sends all use the session's existing commands and undo history.

File preview effects use `20` to play, `21` to stop (both take the file id) and `22` for linear preview volume.
The host reads `app_preview_sample` before handling effects. On a selection change, `web/preview.js` stops
the old preview and reads one file from storage. It discards superseded reads and keeps the selected audio
as a Web Audio buffer. A gain envelope fades both ends, and a separate volume control connects directly to
the audio context destination. Starting song playback stops this player. Starting a preview leaves playback,
the project, meters and mix exports alone.

Removing unused files asks for confirmation and respects the session's undo and redo history. Effect `23`
releases the removed file by id from the engine and cancels a pending upload. The next
successful autosave removes unreferenced files from IndexedDB.

On load, samples keep the ids in the saved project, so the host can feed the engine from storage. The host calls
`app_import_begin` only for new audio; peaks are saved inside the project.

## Commands and the search

`commands` in `app/commands.blood` is the table of commands: name, shortcut and message, one line each. Ctrl+K searches it together
with the tracks, clips and audio files. Below these stand up to eight sounds from the list of [Find a sound](#finding-a-sound), which
is made once when the search opens; Enter on one tries and keeps it as that panel does. The search hands the message to `on`, so a command does the same as from its menu or key.

- **A new command needs one line there.** `needs` names what it works on, so that the search can say what is missing. `lanes`
  closes the mixer and the launcher first, and `track` brings the chosen track into view.
- `keys` is the shortcut as people read it, and `also` a second one. Nothing else binds keys for the whole app: `bind_keys` in
  `app/shortcuts.blood` reads them, with those a person chose in their place, and the host asks for the list with
  `app_shortcuts`. The help panel, menus and tips write the keys in force; use `key_or` for that. `reach` says whether a
  shortcut also works while typing. Tests press each one and compare it with the search, and look up every entry of the project, clip and track menus.
- `words` of a command are others that find it, such as VST for plugins. A command that gets another name keeps a person's own keys through a line in
  `read_key_changes`.
- A chain (`app/command_chains.blood`) is several commands under the name "Chain: …", which `commands` lists like the others. `run_chain` hands
  one after another to `run_command`; `chain_waits` says what it waits for, and `tick_chain` goes on. `Session.join_steps` makes one undo step
  of all since `history_mark`. A command that needs a person without "…" in its name goes in `LAST_ONLY`. Chains are kept in the same text as the
  changed keys, after a line `!chains`: one line `!chain` for each, with its name and its commands between tabs. Without that line the
  chains stay as they are; `!chains first` brings back the five that come with the app, for going back after a file of settings.
- A name typed in full comes first, then what was used last. That order belongs to the window and is not saved.
- The search also finds the answers of `docs/guide/questions.md`. `QUESTIONS` in `app/questions.blood` has the headings of that page in
  its order, with the words that people type for each fault. Request 136 with a number opens the guide at that heading, counted from
  1, and with 0 where it was.

### Menus with groups

`app/grouped_menus.blood` draws the menus of the project, clips, tracks, launcher cells and effects.

- **A new entry is one line in `menu_places`**: the menu, its group (or none for the menu itself), its words and the name of its
  command. The command gives the message, the shortcut and, through `needs`, the reason why it is grey. What only one menu knows,
  such as a changing label, goes in `clip_entry`, `track_entry` or `cell_entry`.
- A menu or group has at most `MOST_LINES` lines, twelve; a test fails beyond that. Keep the order: what is used most, then Edit,
  Sound, Time, Notes, Export.
- An entry never disappears because it does not suit the selection. It stays in its place, grey, and gives its reason.
- A new effect goes into `effect_group`. Without that it is under "More".
- In tests, `click_on` opens the group by itself, and `listed` tells whether an entry can be used.

### Icons

`icon` in `app/icons.blood` paints an icon in a colour of the theme, `icon_within` in the middle of a box and `icon_on_button` on a
button, filled while that is on. The page has the shapes in `web/blood-ui/icon-shapes.js` and paints them (`icons.js`). To add one:

- Install [Hemoglyph](https://github.com/Abaans/hemoglyph/releases/tag/v0.7.2) 0.7.2. `hemoglyph list bundled metronome` searches its library.
- Write the name into the list of your part of the app in `art/icons/`, such as `bar.txt`. The same name may be in several lists.
- If the library has none, draw one with `hemoglyph apply art/icons/own.gly --strict`. Look at it with `hemoglyph sheet`.
- Run `node tools/icons.mjs`, which writes the shapes sorted by name. After a conflict in that file, run it again.
- Name the icon in a call, or in a function whose name ends in `_glyph`, and run `node --test tools/icons.test.mjs`: it fails for a name
  without a shape. The button keeps its name for screen readers and its hint. Icons that move have a name for each picture.

## Keyboard and screen readers

`app/access.blood` is what the arrangement offers to those who do not see it or do not use a pointer.

- Blood puts an invisible button on the page for each control. `name_clips` adds one for each clip in view, at most
  64 beside the selected ones, because each costs time in every frame. Its name says what and where it is. Tab stops only at the
  selected one, and the arrow keys go to the others.
- Use `describe_slider` for anything with a value and `letter_button` where the text is a single letter. Its value starts
  with U+0001, which the host turns into the role.
- `Model.say` announces a change. Nothing is said while the song plays, unless the person switched that on. A notice in the
  status bar is announced by itself.
- Set `m.access.focus` to move the focus after a change. A control must keep its id while it has the focus.
- A switch is named after what it switches, and its state is a state: `on_off_with` for a button with On or Off,
  `setting_switch_name` ("Compressor, auto gain") and `device_switch` for effects. Tests find them with `switch_of`.
- `step_app` (`app/focus_return.blood`) gives the focus back after Escape or a button named "Close…", "Cancel" or "Done": to the
  control that opened the panel, or to the one that lay closest to it. A panel needs nothing for that. Where a message moves
  the focus itself, that counts. What a click beside the panel gave the focus does not keep it, and `Model.follow_dock` opens nothing.
- After a press on a place without a control, Tab goes on from the closest one (`web/blood-ui/from-here.js`).
- A panel that stays open beside others uses `close_button`, whose name says what it closes.
- Commands with `reach: .Line` are the keys of automation lanes and level lines (`app/line_keys.blood`, `range_commands`). They
  work only there, so they may be the same as others. `Model.on_lane_key` announces what a key did in a lane and joins moves in a
  row into one undo step; `on_level_line` does both for the level line, whose element is drawn by `draw_level_keys`.
- `e2e/tests/keyboard.spec.mjs` makes, exports and walks through a song without a pointer.

## The clip launcher

`app/launcher.blood` connects the grid of `app/grid.blood` to the project and the engine. It takes the place of the
arrangement, by its button or the G key, and closes the mixer.

- `Grid` holds copies for drawing. `list_grid` fills it from the project when its revision or the window changes, and with
  what plays before every frame.
- What plays is only what `app_launches` reported last. A press changes nothing until the engine has accepted it. The engine
  does not know which Stop cell silenced a track, so `Launcher.stops` keeps that for the grid.
- The grid's requests name places on the screen; `grid_action` turns them into ids. Everything that fills a cell goes
  through `ask_fill`, which asks before it replaces one.
- `app/launch_again.blood` keeps what ran when the song stops. `Model.playing` then says that it waits, so grid and pads show it. Play
  asks for all of it at once, first the row that brought the tempo, if any. The host takes all launches that wait in one turn and sends
  them in one message, so that no block comes between them and they start on one frame.
- `Grid.picked` holds several chosen cells by the ids of their rows and tracks. They count only while the cursor is on one of them
  (`Grid.several`). `app/several_cells.blood` changes them: `each_cell` does something to each as one undo step, `chosen_clips` gives their
  clips, and `Session.fill_cells` pastes a block from the cells as they were before. The panels show the values of `lead_place`.
  A drag of one moves all (`drop_chosen`, `Session.move_cells`) or none. `type_in_cells` sets a typed value in all or in none.
- A finger held on a cell sets `Grid.choosing`: until the cursor leaves the chosen cells, taps add others. `Grid.finger` tells it from the
  right button of a mouse, which opens the menu.
- The number keys begin at `Launcher.pad_row`, like the pads. Shift with Up or Down launches a row, so choosing cells upwards takes Ctrl+Shift.
- `app/capture.blood` writes down the launches that the engine accepted, with the frame and the beat of the switch. A launch
  drops what its tracks still waited for from the frame it was asked on, as in the engine. At the end the rest becomes
  spans for `Session.capture`. `app_switches` adds the switches that came by themselves. The tempo of a row is a turn of track 0, and
  `Session.capture_tempo` writes it before the clips. Keys of the armed track come through `app_capture_key`, and `Session.add_played`
  adds them after the clips. A capture that begins while cells play takes what they play from the last report, and where their rounds
  began from `Launcher.turns`, which is kept also while nothing is captured. A performance that would replace something waits in
  `Model.capture` for an answer.
- Set the tempo with `change_bpm`, not `set_bpm`: it changes the tempo in force at the start marker and says why one is refused.
- A change of tempo is refused if a cell would be too short at it, or would have to play more than four times as fast or slow.
- The tools for the sound of a clip work on a cell too (`app/cell_sound.blood`). `Model.tool_clip` says which clip an open tool is for, and
  `Session.lined` and `replace_audio` take the id of either.
- `open_cell` shows a cell of notes in the note editor, below the grid. `NotesPanel.cell` tells it from a clip of the song: its
  beats start at 0 and its playhead is that of the cell.
- A drag goes from one view to the other when it reaches the Launch button, or with G. `carry_over` switches the view and
  `hold_pointer` keeps an empty element with the id of the one that was pressed, since that one has the pointer.

## Several songs

Request `272` opens the set list. The browser stores the order, transitions and notes in settings. A hidden app loads each saved
arrangement, then the render worker makes a stereo mix. The stage keeps the current mix and prepares one more.
It schedules switches on the audio clock and leaves the song in the editor alone.

`app_stage_sheet(h, out) -> u32` writes for the song of the hidden app what the large view says, from which second on, as JSON:
`{ parts, chords, words, moments, counts }`. `Model.stage_at` gives the words, as in the large view of the editor's song, but without
its loop, because a set plays each song once. `web/set-view.js` shows them by the audio clock. Its boxes have the same size in every song.

`app/stage_view.blood` draws the large view of the editor's song in place of the whole page, so nothing else gets the pointer or
a key. Request `330` tells `web/stage.js` that it opened (1) or closed (0). While it is open the screen stays awake, and the pad
or pedal of the set list runs the command that goes on.

Request `360` opens the mix of songs into a set (`web/song-mix.js`). Each song is rendered to one sample, as for an album, and a
hidden app lays the samples out with `app_song_mix(h, json) -> bool` (`app/song_mix.blood`): one clip for each song on two tracks in
turn, the tempo of the first song through a join and then a ramp to that of the next, a jump of a low shelf on both tracks in the
middle, and a limiter on Main. Where the ramp ends the song is cut, with a crossfade of 20 ms: from there on its clip has the
speed of its sample, which the engine copies frame by frame. A saved song hands over all its tempos and time signatures. If its
tempo changes, the set follows it and that clip has no tempo of its own. A change in a join or in the ramp is refused, by
`problem` in the page with a reason and by `mix_songs`. The page then either stores that project as a new song, whose stretched audio is made as in any
other, or renders its plan with no more songs in the engine than sound together.

`web/store.js` keeps every song in the database `bloodline`: its JSON, its history with the links to its audio, and its
versions. The first song has the keys from before there were several (`current`, `history` and plain version numbers), so
nothing was moved; the others have their number behind them (`current:2`). `songs` holds the list and which song was
used last. The database has version 3 only to shut out older pages, which would delete the audio of the other songs.

The update to version 3 first puts a copy of the old song, its history and its versions under `before-songs`. The audio it
uses is not deleted while it is there. It goes once a changed first song was saved, read back the same and found with all
its audio. Nothing in the app opens it: it is there for a repair.

- Settings of plugins from 16 KB on lie in the store `samples` under `setting:<song>:<revision>:<key>`, once for a song, its versions
  and its copies. `links` holds them like audio, and they are written and deleted in the same transactions. The JSON from
  `app_save_apart` has their keys, and 1,000,000 added to its version, so that an app or an older page that finds it refuses it as
  newer and changes nothing. Only `web/store.js` sees such JSON: all it gives out is whole. A song without such settings is stored
  as `app_save` writes it.
- The undo steps of a song lie under `steps`: `{ seal, json, links }`. They are written in the same transaction as
  the song; without room for them, the song is saved alone. The seal is a checksum of the stored song and the steps, and `links` has the keys of its audio at that
  moment. Steps of another state, with other audio behind the same ids, or damaged ones are never given out, and keep no recording from
  counting as unused. Nothing else knows about them: files, copies and backups are without. A sample stays while the song lists it, and only
  `Session.drop_sample` takes it out of that list, which knows the steps. When the disk is full, they go before the oldest version does.
  While the app reads steps, `bloodline.steps-trying` in `localStorage` has the song. If the page breaks over them, the next one deletes them.
- One tab writes a song, by the lock `bloodline-song:<number>`. In a second tab it opens read-only. A tab keeps its song
  over a reload in `sessionStorage`.
- A sample is deleted only in a transaction that has read the links of all songs. A copy shares its audio and has
  all versions, made in one transaction. It goes on counting revisions, because those are the numbers of the versions.
- A new project, the demo, a project file, a Live set and a REAPER project each get a song of their own, unless the open
  one is empty. `switchSong` in `web/main.js` saves the open song, and stays with it if that or the next one fails.
- Whatever ends in another song goes through `hold.replace` (`web/hold.js`), from the click until the song is there. A dialog lies over
  the page meanwhile, and controllers, dropped files and commands are refused, because an edit made then would be missing in the song
  that comes. It has a Cancel until `switchSong` begins. What is added to the open song (a loop, a kit, a clip) is
  an edit of the song as it is by then, so it holds nothing.
- Effect `158` asks for the list, `159` opens a song, `160` copies, `161` renames to `app_song_name` and `162` deletes one,
  each with the number of the song. The host answers with `app_songs` and `{ open, rows: [{ id, name, changed, seconds,
  bytes }] }`, the last changed first; opening a song closes the panel instead.
- A row may have `folder` and `state` too (1 sketch, 2 in work, 3 finished), and `folders` has the names of all folders. The store keeps both
  in its list and not in the songs (`web/song-folders.js`), so a change does not count as one of the song. `983` puts a song in the folder of
  `app_song_folder`, `984` marks one (four times its number plus the mark), and `985` makes (0), names (1) or takes away (2) a folder. The app shows the
  first two at once, and the host answers them only if they failed. In a backup they are in the row of the song. A copy in a folder of the computer goes into a folder of that name in there.
- `986` plays a song from the list, 0 stops: the last export that is kept, or its first 20 seconds, made on the page (`web/song-listen.js`).
- Effect `309` serves the ideas of a phone (`app/idea.blood`, `web/idea.js`): 0 asks for a new song to record in, 1 for the open one,
  which is empty, 2 deletes the open song and 3 gives its file to the share menu. The host answers 0 to 2 with `app_caught`. The
  app then arms a track and records as soon as `app_input` says that the microphone is open.
- The app asks before it leaves a project only when the host says it is not saved.

### Space

Effect `254` serves the panel **Space**: 0 asks for the sums, 1 clears the sound from plugins, 5 the videos, 7 the files that large exports leave in private storage (`web/export-files.js`), and a song times 8 plus 2 removes the
unused files of the open song, plus 3 deletes the versions without a name of any song, plus 4 its stretched audio, and plus 6 joins its doubles. The
host answers each with `app_space` and `{ open, writable, note, plugins, videos, library, temporary, shared, other, songs: [{ id, name, project, steps, recordings, frozen,
unused, stretched, versions, shared, unnamed, alike }] }` in bytes, the largest song first. `library` is -1 if it could not be counted. `alike` counts recordings that are
as long as another of the song.

`store.space` weighs each stored sound once and keeps the size while the page is open; `web/song-space.js` adds them up. A sound
that several songs use is in the `shared` of the list, once, and for information in that of each song. `project` and `versions`
have the JSON too, and `other` what no song has: a recording that was cut off and the copy from before several songs.

The same sound under two ids is stored once: both links have one key. The app still has two recordings, so undo, names, unused files and
sending know nothing of it. For a file that comes in, `app_sampled_twin` names those that look the same, `store.isSame` compares the bits and
`putSample` links. Sounds whose files say another recording time stay apart. Joining doubles compares a SHA-256 of each sound that is as long as another.

What is deleted, and what never is:

- Only links are taken away. `collect` then deletes audio in the same transaction, after reading the links of all songs, of
  their versions and of imports under way. A full disk or a closed page leaves everything as it was.
- Unused files go through `Session.drop_sample`, which knows undo, redo, launcher cells, frozen tracks, instruments and kept mixes.
  What only the kept undo steps of a song need is not counted as unused.
  Only the open song can do that.
- Versions with a name stay, and so do variants of the song with all of their audio. Stretched audio goes only where all of the recording it was made from is stored with it. The open song
  keeps the stretched audio it plays; another one makes it again when it is opened.
- Another tab may still need a song. One that writes it holds `bloodline-song:<number>`. One that only reads it holds
  `bloodline-reader:<number>`, shared, for as long as it shows the song; clearing or deleting a song first takes that lock
  alone, and is refused otherwise. Without locks in the browser nothing is cleared.
- A song with changes in `localStorage` from a page that was cut off has to be opened first.
- Sound from plugins asks first: it can be made again only with the companion and every one of the plugins.

When a write to `bloodline` is refused because the disk is full, `squeeze` in `web/store.js` lets go of one thing after another and
tries again: the cache of `web/render-store.js`, the undo steps of all songs, then the videos, which it tells the person. The stores of own
sounds, templates and references write through `store.squeeze` too.
Saving a song and storing a recording also delete the oldest versions without a name; the pieces of a recording under way
do not. A transaction counts as written only at `complete`: a full disk can refuse it after each request has succeeded.

`web/main.js` compares the browser's estimate each minute and warns once when less than 1 GB, or a tenth, is left.

## Backups

`web/backup.js` writes and reads `.bloodbackup`, a tar archive: `bloodline-backup.json` with the format and time,
`sounds.bloodsounds`, `settings.json`, for each song `songs/N.json` (name, date, length, size) and `songs/N.bloodline`, and
`templates/N.json` and `templates/N.bloodline` for each own template, and `end.json` with the number of songs and templates and versions. A file without the end was cut off; the songs before that point can still be read.
`web/backup-panel.js` is the panel, and `web/main.js` joins both to the store.

- One song at a time is read (`store.wholeSong`) and written, so only the largest song needs memory. With a save dialog the
  file goes straight to its place. Otherwise files of about 1 GB are built in the private storage of the page, or of 400 MB in
  memory, and downloaded. A song is never split, and each file can be read without the others.
- Earlier versions follow their song, the newest first: `songs/N.versions/K.json` with `{ time, name, shared }` and
  `songs/N.versions/K.bloodline`, `K` counted from 1 without a gap. That file has only the recordings that neither the song nor a
  version before it has. `shared` lists the others as `[sample, place, other]`: what `other` is in version `place`, or in the song
  for 0. The format is still 1: a Bloodline from before them passes over these entries.
- `store.versionsOf` lists the versions of a song with the bytes that each adds (one that cannot be read comes without `json`, and the
  summary of the backup counts it), and `store.audio` reads their recordings, one
  version at a time. `store.addVersion` stores one in a transaction of its own and never deletes anything to make room. Its `since` is the time
  it came back, from which its age counts. If one is missing at the end, the song that was to be replaced stays.
- `personal` names the settings that may go in and out. Never add `companionKey` or a device: they belong to one computer.
- A backup is untrusted. A song passes the same checks as a `.bloodline` file and is stored in one step under a new number.
  To replace one, the new song is stored first and only then the old one deleted.
- `web/backup-check.js` reads a whole backup, or `.bloodline` copies, without changing anything. `inspect` in `web/bundle.js` reads
  every byte in pieces and compares the checksums, but keeps no audio, and names damaged recordings where `unpack` refuses the file. Each song and
  each earlier version is loaded in an instance of `app.wasm` of its own (`createOpener`), and its recordings are compared with
  what the saved song lists. The tar format has no checksum for `songs/N.json`, so a wrong name or date there goes unnoticed.
- Effect `197` opens the panel. `app_backup` gives the app the line about the last backup. The setting `backup` holds
  `{ last, since, remind }`.

## A file of settings

`web/settings-file.js` writes and reads `.bloodsettings`, a tar archive with `bloodline-settings.json` (the format and time), `settings.json`
(a list of `{ part, name, values }`), `sounds.bloodsounds`, `templates/N.json` and `templates/N.bloodline` as in a backup, and `end.json` with
the CRC-32 of each entry before it. `web/settings-panel.js` shows what is in one.

- `PARTS` lists every value that may go in or out, each with a function that checks it and keeps only known fields. Nothing else of
  the settings gets into a file. Never add `companionKey`, a device, a folder or anything about a song.
- A file is untrusted. It is read whole before anything changes, and refused unless every entry has its sum. Own sounds and templates pass the
  checks of their own files. A part or value that is unknown, as from a newer version, is left out and named; so are commands that
  `app_settings_keys` does not find.
- Ids of MIDI ports mean nothing elsewhere, so the setting `controllers` keeps their `names`, and a file has these alone. Brought in, an id is
  `name:` and the name until `web/controls.js` meets a port called that. Two boxes of one name become one.
- `web/settings-before.js` stores the way back in the database `bloodline-settings-before` before anything changes, and nothing is brought in
  unless that transaction is on the disk. A copy is `{ format, made, parts, templates, sounds }`: for each part that is taken the
  settings as they are stored, without those never chosen; for grooves and names of keys `{ was, brought }`; and the id and CRC-32 of each
  template and own sound that came. Every file adds a copy. Going back uses the newest and deletes it once all is stored, so the
  one before is next. A copy is checked when it is read, like a file. What was added is taken away only if it is still as it came.
- An assignment that waits for its port gives way to one made on the same control of that port since.
- Effect `372`: 0 saves the file, 1 chooses one, 2 shows what going back would change. `app_settings_kept` says whether it can. `app_settings_sounds` adds the own sounds without their panel.

## Copies in a folder

`web/folder-copies.js` writes the open song as a `.bloodline` file to a folder that the person chose, a minute after the last change
and at the latest ten minutes after the first. It needs `showDirectoryPicker` and `move` of a file. Elsewhere `createCopyReminder`
counts the time of work in `sessionStorage` instead.

- The JSON is taken from the app and the links to the audio with `store.later` at one moment, so another song may open meanwhile. Audio
  is read when its turn comes, one recording at a time. A recording that begins, or another folder, ends the writing up to
  the last moment before the file gets its name; it is done again later.
- The file is written as `bloodline-<random>.part`. When it is closed and as long as it should be, it gets its name with the date. Chrome's
  `move` replaces a file without asking, so the name is looked up right before.
- The database `bloodline-folder-copies` has `folder` (`{ id, handle, on }`), `copies` (what was written, with size, time and a CRC-32 of
  all bytes) and `writing`,
  the file under way, from which the next copy clears up after a crash. All tabs share it under the lock of the same name.
- Copies are counted for each folder, song number and name. Only a file from the list that still has its size, about its time (some
  disks round it to two seconds) and all its bytes is deleted, and only after a newer copy is complete. Copies that lack audio which the browser has lost are counted apart.
- After a start or another song, `changed` in the list of songs says whether a copy is due.
- Effect `299`: 0 chooses a folder, 1 asks for it again or tries again, 2 stops and 3 saves a copy.
  `app_folder_copies(h, state, text) -> bool` fills the preferences: 0 this browser cannot, 1 off, 2 on, 3 needs to be allowed, 4 failed.
  In the installed program add 8 to the state. Effect 468 shows a song in its folder (0 for the open song, otherwise its id).
  The same scheduler sends archive pieces to the installed program with `ask('copies', …)`; the native side keeps its own
  folder choice and list of checksummed files, publishes only completed copies and reveals only files from that list.

## Earlier versions

Effect `50` requests the list, `51` keeps the current project with the name from `app_version_name`, `52` restores
a version, `53` deletes one after confirmation, `54` compares with one and `58` gives one the name from `app_version_name`, which
pins it; an empty name lets go of it. All but the first two take the version id. For `54` the host hands the saved bytes to
`app_version_compare(h, id: f64, json: [u8]) -> bool`, false if they cannot be read, and `app/compare_versions.blood` makes the sentences, each with its track and place, for the panel in `app/what_changed.blood`. Otherwise it answers
`app_versions` with `{ writable, rows: [{ id, time, name, tracks, clips, seconds }] }` in newest-first order.
Effect `423` chooses a song file for `app_compare_file`. Effect `424` offers one track of the compared version (its id) or file (0): the
host takes its JSON from `app_tracks_json`, adds the recordings that its ids meant there, and opens the chooser of a friend's tracks.
The app keeps the `Session.ties` of the other version, so `Session.bring_back` puts the track into the group it was in, by number and
name, and connects it to its returns and to the kept mixes again.
Until **Add to song** neither the song nor the storage has any of it. See `web/what-changed.js`.
The host formats the local date and time. A read-only tab shows the list without controls for changing it.

In a writable tab, save pending edits before naming a version. If saving fails, stop.
Refuse restoration during a take. Otherwise, validate the saved bytes on a temporary surface, save the current
project, stop playback, cancel the clip tool and drop cached samples. The store keeps the outgoing version while switching the project and its audio links together.
Only load the new project after the transaction succeeds. Send a whole plan even on failure so the engine fetches
the right recordings again, including any whose sample ids were reused.

## The note editor

`app/roll.blood` and `app/roll_view.blood` hold the piano grid, and `app/notes_panel.blood` joins it to one note clip.
`Roll` keeps the view, the selection and a copy of one list of `notes.Note`, but no project state:

- `Roll.show(list, start, offset, dur)` shows the list of a clip at beat `start` that is a window of `dur` beats on it from
  `offset` on. The ruler and the grid are the song's. False for invalid notes, which changes nothing.
- `draw_roll` draws it inside the element `Roll.home`. Its messages are `Msg.Roll`, and go to `on_roll`.
- `Roll.take()` gives the new list once after each gesture, key or typed value that changed it: one undo step. A drag
  shows its result before that. To take it back, the caller shows the older list.
- After the first `show`, the zoom stays and the view moves along with the notes, until `forget_view`.
- `Roll.clips` holds the clips shown over each other, with the active one, whose notes and selection are in `Roll.list` and
  `Roll.picked`. The others keep theirs in `RollClip`. `app/roll_clips.blood` lets one gesture change all of them: `in_clip` puts
  another clip in the place of the active one for a moment, and `change_each` changes the selected notes of every clip or of none. A
  press on a note of another clip, or beside the active one on its track (`Roll.other_at`), makes that clip active: `on_notes` goes
  to it first. `take_rest` gives the new lists of the others, and `Session.set_notes_of` stores all as one undo step. Of linked
  copies one holds the selection (`gather`), and the session gives the change to the others. `Roll.rest` has the clips from before a
  drag, a quantising or a change of notes that shows. `Roll.over_clips` says which clips a command takes: those with selected notes, or
  all without any, linked copies once, and no clip on a frozen track (`RollClip.frozen`). `enter` takes the wheels of a clip along, and
  `take_rest_wheels` gives those that changed. `clip_at` is the clip that a press under the notes goes to.
- `Roll.rows_shown` holds the pitches that have a row, from the lowest on: all 128, or fewer with `Roll.fold` (`app/fold.blood`).
  Heights go through `y_of`, `pitch_at` and `in_view`; ask `hides` before painting a note that may have no row.
- `Roll.behind` holds the notes of other tracks and `Roll.parts` the tracks that have some; `app/other_parts.blood` fills both in
  `lay_parts`. They take no input. `Model.parts` keeps the choice of tracks. The grid's lines and these notes are drawn
  apart from the clip's own notes, so a drag of notes does not draw them again.
- `Roll.changing` is a change of notes that shows but is not applied, from `app/note_tools.blood`: `NoteTool.run` turns one
  list into another with `notes/` or, block by block, with an effect of `notefx/`. `sync_notes` hands the shown lists to
  `Session.try_notes_of`, which puts them in the engine's plan and leaves the project, its file and its undo history alone.
- `.Second` (`app/second_voice.blood`) adds notes instead of changing them. `notes.second_voice` takes the cheapest way through the pitches
  that the chords and the key allow; the same `seed` gives the same notes. `voice_to_track` applies them on a new track,
  one for each track with a melody.
- `app/note_check.blood` is "Check the notes…". `notes.find_flaws` finds, `notes.repair_flaws` repairs, and `Roll.go_to` shows a
  note. It looks only at notes inside the window of a clip. The session cuts overlaps on a key as it stores a list, so
  a double there is a very short note right before a whole one.
- `app/note_shapes.blood` draws the frame around the chosen notes. A drag of a handle is a `RollDrag` with the grab `.Shape`, and
  `ShapeTool.run` makes the notes, for a handle as for the menu of changes. After a stretch `Roll.take_wheels` hands over the bends, the
  modulation wheel and the pressure stretched along, and `keep_notes` stores them with the notes as one undo step.
- `Roll.copied` holds the copied notes; `Model.copied_notes` keeps them while the panel is closed.
- `Roll.scroll_drag` scrolls while a drag is past the edge of the grid. `tick` calls it for every frame.
- `Roll.sounding` is the note that is held: a piano key, or a note being drawn or dragged. `sound_written` asks the host for
  it. `LivePlay.sound` plays it on the live track, for at least a moment, and never passes it to `onNote`.
- `Roll.wheel`, `Roll.hint` and `Roll.cursor` answer `app_wheel`, the status bar and `app_cursor`.

`Model.notes` is the open panel; it takes the place of the detail, the effects and the recording panel, and the mixer hides
it. `on_notes` hands what `take` returns to `Session.set_clip_notes`. `sync_notes` runs after every message and before
every frame: it shows the clip again when the project changed in any other way, follows the selection to another note clip,
shows the other selected note clips with it, and closes the panel when its clip is gone or another panel has opened.
`new_notes` makes a clip, and a synth if the track has no instrument, as one undo step.

`app/step_view.blood` shows the open clip of a drum machine or sampled kit as steps instead (`Model.shows_steps`). It keeps no
notes: `step_cells` sorts the clip's notes into steps, `change_step` changes one step and leaves every other note as it is, and
`put_steps` stores the result as one undo step. The length of a row is not saved. `StepGrid.loops` remembers what a row was made
from, and counts only while the clip still has the notes that were written, so undo and changes elsewhere end it.

`app/note_lanes.blood` holds the strip under the notes: their velocities, the bend or modulation wheel, or the pressure. `Roll.curve` is an
`AutoLane` with the id `NOTE_LANE`, whose messages go to `on_note_lane`. It shows the part of the curve inside the clip
(`window`), and `put_back` puts a change back into the whole one, so what a trimmed clip hides is still there. The result goes
to `Session.set_clip_wheels`. Call `Roll.place_curve` after every change of the view.

Its keys work only while the grid or the velocity lane has the focus, so the arrows and Delete still act on clips
elsewhere. Quantising, scales, transposing and cutting overlaps come from `notes/`. With **Scale** on, drawn
and moved notes land on the scale; notes already there keep their pitch until they are moved up or down.

## Showing only some tracks

`app/track_views.blood` holds which tracks are hidden (`Model.hides`), by id, so a new track always shows. A hidden track keeps its
place in `track_rows` with a height of 0, as in a folded group, and `desk_tracks` leaves it out. `drop_unseen`, called by `prune`, keeps
one rule: nothing hidden stays selected, and a hidden track on which an edit put the selected clips shows again. An edit that must
reach hidden tracks goes through `asks_first`. None of it is in the project. The kept views belong to a song but not to its file:
request `251` tells the page to take them with `app_track_views`, and `web/track-views.js` keeps them in the settings by the
number of the song and gives them back through `app_use_track_views` after a song was opened. Folded tracks are kept in the same
way (`app/kept_folds.blood`, request `431`), while gaps now belong to each saved sample. `web/recorder.js` reports missing input
frames and the page gives them to `app_use_gaps` as recording seconds. `app_sample_gaps` returns pairs of start and
length for clip tools. Older browser marks are imported once per sample without duplicates. Request `430` saves the files of `app_files_to_save`.

`app/chord_name.blood` names chords for the editor and the panel to play. The kinds of `notes.Quality` come from there, and
`MORE_CHORDS` adds the others. `name_held` tries every held key as the root and takes the cheapest reading in the key of the song.
Notes are spelled by their place in the row of fifths, the bass by its place in the chord.

## Automation lanes

`app/automation.blood` holds the lane of one parameter: the curve (`draw_lane`), the controls beside it (`draw_lane_head`)
and their menus (`draw_lane_menu`, drawn last, over everything). `AutoLane` keeps the selection, its height and a copy of one
list of `session.Point`, but no project state:

- `AutoLane.show(points)` shows a list. False, changing nothing, for points out of order, outside the range of the
  parameter (`LaneKnob`) or more than two on a beat. `AutoLane.place` gives it the view of the song, the grid and the
  playhead, before every frame.
- Its messages are `Msg.Lane`, with the lane's id, and go to `on_lane`.
- `AutoLane.take()` gives the new points once after each gesture, key or typed value that changed them: one undo step. An
  empty list means that the lane is deleted. A drag shows its result before that. To take it back, the caller shows the
  older points.
- `AutoLane.wish()` says once that the user wants to hide the lane, show another of `choices` in it or open one more.
- `AutoLane.now()` is the value at the playhead, for the controls of the parameter. `AutoLane.hint` and `AutoLane.cursor`
  answer the status bar and `app_cursor`.

Values run straight between points, as the engine will play them, so on a scale in decibels or octaves the line bends.
The handle that bends a line itself lies on it at half time (`AutoLane.handle_at`) and shows while the pointer is near. A click on
the handle of a straight line still adds a point; on a bent one it waits for the second click, which makes the line straight.
`app/lane_range.blood` works on the selected time (`AutoLane.act`): copying, scaling, mirroring and shapes, all in height, the
place between the lowest and the highest value. `AutoLane.kept` is the copied range, which `Model.autos.kept` hands from lane to
lane, those of the note editor too. `Model.on_lane_range` sends a command from the search to the lane that has a range.
`AutoLane.live` holds the courses that `Model.written` gives while a move is written, drawn over the curve.

Curves with more than 192 corners in view are painted by pixel columns, because a canvas draws at most 256 strokes.

`app/song_lanes.blood` joins the lanes to the project. `Model.autos` holds the open ones: view state, neither saved nor
undone. `Model.sync_autos` runs before each frame and after each message. It shows the points of the project when its revision
changed, hides the lanes of controls that are gone and adds up the heights, which `Row.lanes` hands to everything that finds
a track by its place. The lanes of the main track lie above its row and take room from the others.

`app/macros.blood` has the row of macros below the effects (`macros_h`, part of `dock_h`; `editor_h` is the panel without it),
the panel of one macro and the choice of a macro for a control. Such a control is blue and cannot be set by hand.

`app/crossfader.blood` draws the bar of the crossfader below the mixer and the launcher, which `desk_end` leaves room for, and the
button of each track. A button within beats is a `Ride`: `tick_fade` holds the control, or writes it, and stores the place at the
end as one undo step. An undo or a hand ends it. While a performance is captured, the crossfader is held as with **Write**
(`writes_to`), and its courses wait in `Capture.fades` until the performance is added.

`app/motions.blood` has the panel of a control that moves by itself, opened from the same menu as its lane. The slider keeps the
setting's own value, and `Model.swing` has the ends of the swing and where it is at the playhead. Only the engine knows where a setting is that follows
a sound or starts with notes, so the app shows no place for it. `Model.moved` gives a whole device as it is now, for the curve
of the equaliser.

`Model.led` is the value a lane gives a control at the playhead. `Model.knob` and `Model.heard` use it, so every slider,
fader and setting follows. `Model.refuse_led` keeps them from being set by hand: `set_knob` and `write_setting` ask it first.

`app/write_moves.blood` writes moves while the song plays and **Write** is on. A press holds the control (`grasp`), and
`set_knob` and `write_setting` give their value to `write_value` before they touch the project. `tick_moves` follows the
playhead before each frame and starts a new run where it jumps. Letting go writes all runs at once, so a drag's own
session gesture stays empty. A setting that does not go through these two functions is not written.
`Moves.way` says what a move becomes. With `Stay` a control that was let go rests: it stays in `held` and is written when the song
stops. With `Trim` the course of the hand is kept as it is, and `Trim.curve` (`app/lane_trim.blood`) makes the new lane of it and the
old one, by a factor for levels and settings on a logarithmic slider and by a sum for others. Until then the control is held at the
trimmed value of its lane, frame by frame. Moves are written during a take too: `finish_take` writes what is held.

`app/lane_tools.blood` works on whole lanes: copying one to another control (`RangeAct.CopyLane` and `PasteInPlace`), moving all of a
track (`Session.shift_lanes`) and removing those of settings that a plugin does not list any more (`Model.lost_lanes`). A project
cannot hold the lane of a deleted effect.

## Turning a recording into notes

Effect `163` starts analysis for the clip id in its argument. Effect `164` stops it.
`web/hear-notes.js` asks `app_clip_source` for the recording and its time window, then passes only that
range of the stored channels to the existing `web/listen.js` worker. Results use seconds from the start
of the window. The host maps drum classes to kit keys 36, 38, 42, 46 and 45.

`app/hear_notes.blood` checks that the request still has the same song revision, selected clip and open
panel. It converts times to beats at the song tempo, optionally snaps starts on the song grid, and bounds
each note to the clip. A single session gesture inserts the track, instrument and note clip below the
recording. Cancelling, a stale result or an empty detection leaves the arrangement unchanged.

Write as tablature uses the same window and melody detector. For this request only, analysis job 6 returns motion
in the fifth word of each note (0 none, 1 bend, 2 upward slide, 3 downward slide). The app keeps these notes in
`app/sheet_riff.blood` until the panel closes. `engrave/riff.blood` chooses a path through five-fret hand positions
and recomputes it after a string is pinned. Printing and MusicXML use those choices without adding a track.

## Between two sounds

`app/between_sounds.blood` holds a trial gesture (`Session.begin_trial`) while its panel is open, so the tour is one undo step or none.
`blend_value` goes along the slider of a setting (`Param.slider`), which makes frequencies and times move in even musical steps;
choices, loaded tables and motions switch in the middle. For relatives of the sound that is heard, `blend_relative` moves the
settings that do not change pitch, level or the way of playing. Effect `410` with a number of seconds has `web/between-sounds.js`
play the plan of `app_blend_input(h, out: [f64])` with an engine of its own and give the sound to
`app_blend_heard(h, rate, left, right)`, again and again until the plan is empty; 0 stops. The first note is the sound itself. Each
relative that is silent, not finite, shrill or too loud at its peak is dropped, and the others get the loudness of the first through
their setting **Level**. `app_blend_done(h, problem: [u8])` ends it, with a text if it failed.

`app/between_sounds_look.blood` has the field and the pins. When two sounds are chosen, the same search plays the left one, the middle
and the right one, and then relatives of the middle. The brightest of these goes above and the darkest below; the edges stay the two sounds at
any height. The field is the `color_area` of PoraUI, and the pitch around which a sound lies gives its hue. `Model.blend_frames` says where
colours are shown as they are, whatever the theme; `Repaint.quads_but` and `strokes_but` leave them alone.

## Tuning drums

"Tune to the song…" (`app/tune_drums.blood`) keeps `Session.source_of` the track and asks with effect `370` and 1; 0 stops.
`web/drum-ring.js` reads `app_drum_ring_request(h, out: [u8])`, which is `{ clip, keys, seconds }`. For each key it plays the plan of
`app_drum_ring_input(h, key, out: [f64])` with an engine of its own and gives the sound to
`app_drum_ring_heard(h, place, rate, left, right)`. With a `clip` it finds the kicks in the recording and gives those that ring
without another drum but hats. `app_drum_ring_done(h, problem: [u8])` ends it, with a text if it failed.

`app/drum_pitch.blood` measures the pitch: one spectrum of the hit after its fall, made even in level. A pitch is clear if half of the
sound lies within a semitone of the strongest frequency. While the panel is open the song holds the tuning and the solo of drums and
bass in an open gesture, as with a first balance.

## Playing a clip as an instrument

Effect `192` asks for the pitch of the clip in its argument. `web/clip-pitch.js` passes the first six seconds of the
clip, or of the note that `app_pitch_source` names, to `web/listen.js` and answers with `app_clip_pitch`; on a failure with no rows, which counts as no clear pitch.
`app/clip_instrument.blood` then sets a sampler to the part of the recording that the clip uses, on a new track or on the one
the clip was dropped on, as one undo step. An answer waits for the end of a drag, and is dropped if the clip has changed.
A clear pitch sets the root and tune settings. Without one, key 60 plays the clip as recorded. Drum pads need no pitch and are filled at once.

## An instrument of the tones of a note

**Instrument of its tones…** sends effect `337` with the clip id. `web/note-tones.js` asks `app_note_source` for the recording and the part, at
most 8 seconds, and runs `tones` of `web/listen.js` on it, job 5 of `listen/` with the package `resynth/`. After the 5, `listen_finish` gives
the pitch in Hz, the seconds followed, attack and release in seconds, 1 if it was held, the noise beside the multiples, the share of tones that are
no multiples, the swing of the pitch in cents, the number of multiples, and rows of their strengths. One number instead says why
not: 1 too short, 2 no pitch, 3 tones that are no multiples, 4 a pitch that moves. The words go to `app_note_tones`.

`resynth/tones.blood` corrects the pitch of `transcribe` with the turning of the low multiples, reads the recording so that every wave has
equally many frames, which takes vibrato out, and measures up to 128 multiples at up to 128 moments. `resynth/play.blood` has two ways to
play them. The Wavetable gets an own table with a wave for each moment, and envelope 2 goes through it once in the time of the recording on every
key. Harmonics gets the nearest of its two colours, damping, noise, attack and release. `app/note_to_synth.blood` shows both beside the
recording and sets the chosen one on a new track, as one undo step. An answer is dropped if the clip has changed.

## Finding a loop

**Find loop** in the Sampler sends effect `265` with its device id. `web/find-loop.js` asks `app_loop_source` for the recording and
the part between Start and End, and runs `loops` of `web/listen.js` on it, a job of `listen/` with the package `loops/`.
[loops/README.md](../loops/README.md) says how it chooses. The rows go to `app_loop_found`. `app/find_loop.blood` sets the best
one as one undo step: Loop on, One shot off, Loop start, End and Crossfade. Pressing again sets the next one without listening,
until the recording or Start changes. An answer is dropped if either changed meanwhile. `listen_finish` of job 4 gives 4, the
first frame of the sound, its pitch in Hz (0 for none), key and cents, and rows of start and end frame, frames to blend and score.
Only the 4 comes back for silence.

## Cutting at hits

`app/slices.blood` holds the "Cut at hits…" panel. Effect `133` asks for the hits of the clip id in its argument and `134`
says that they are no longer wanted. `web/slice-worker.js` sends the part that the clip plays to a worker with
`stretch.wasm`:

```
stretch_hits(rate: f32, left: [f32], right: [f32], mut out: [f64]) -> u32
stretch_open(rate: f32, speed: f64, semitones: f64, frames: u32) -> u64   begins what `bl_stretch` does at once; 0 if refused
stretch_drums(rate: f32, speed: f64, map: [f64], semitones: f64, frames: u32) -> u64   as stretch_open with the rhythm splicer; `map` as below, or empty for one speed
stretch_voice(rate: f32, semitones: f64, mut left: [f32], mut right: [f32]) -> bool   shifts the pitch of a voice in place
stretch_open_map(rate: f32, map: [f64], semitones: f64, frames: u32) -> u64   the same with a speed that changes: pairs of seconds in the recording and in the result, from 0 to the end
stretch_frames(h: u64) -> u32                                             length of the result
stretch_feed(h: u64, left: [f32], right: [f32]) -> u32                    the next frames of the recording; how many it took
stretch_read(h: u64, mut left: [f32], mut right: [f32]) -> u32            the next frames of the result; how many there were
stretch_close(h: u64) -> bool
```

It writes three numbers for each slice: its first frame, the lowest sensitivity from 0 to 1 that finds the hit (2 for a
start without one) and a fade in as frames. It returns the numbers needed, 0 if refused, and writes only if `out` holds
them. So a recording is analysed once, and the panel picks the hits for each sensitivity itself. `app_hits` takes the rows
in seconds; none means that the recording could not be read. An edit of the clip closes the panel.

`Session.slice_clip` makes the slices as one undo step. The first keeps the id. A cut at a hit gets a fade out of 2 ms and
at most 1 ms in, other cuts a crossfade of 4 ms, so slices left in place add up to the recording outside those.

## Supporting a recorded drum

`app/drum_support.blood` holds "Support with a sound…". `web/support.js` keeps one worker with `listen.wasm` while the panel is open:

```
support_hits(rate: f32, left: [f32], right: [f32], mut out: [f64]) -> u32
support_fit(rate: f32, left: [f32], right: [f32], times: [f64], sound_rate: f32, sound_left: [f32], sound_right: [f32], mut out: [f64]) -> u32
```

`support_hits` writes the number of hits, then start in seconds, kind (0 kick, 1 snare or clap, 2 closed and 3 open hat, 4 other) and
peak for each. `transcribe.strikes` finds them. It searches four bands apart, since `listen_finish` gives one time to all that begins
within 21 ms and `stretch_hits` does not say which drum it is and begins up to 5 ms early. The worker also gets 50 ms before and 100 ms
after what a clip plays, and leaves out hits there.

`support_fit` compares the first 20 ms of a sound, from where it begins, with the recording at each time. It writes that beginning in seconds and the
peak, then for each time the sum of the products and the most this could be. Both return the numbers needed, 0 if refused, and write only if `out` holds them.

A chosen sound comes into the project at once through a built-in wish with the goal `Support`, and goes again if it is not used.
`fitSound` in `web/support.js` asks for 33 places around each hit, 0.125 ms apart, so up to 2 ms each way but never before the clip. It gives
`app_support_fit` the beginning and the peak, then five numbers for each hit: by how many seconds to move the sound so that it adds most and how
much that is, both again for the sound upside down, and the most this could be at the hit. The app adds up those of the chosen hits, and turns
the sound over if it then adds more by 0.1 of the most.

Apply makes everything in one undo step: a track with a drum machine whose first pad starts where the sound begins, the gain, pan and delay
of the original, a Stereo tool that inverts both channels if needed, and one note clip. The move is in the start of each note, which the engine
plays to the frame. A note cannot turn its sound over, so hits that only lose with the way of the others get a second such track.
The lines over the clips come from `Model.support_marks`, the picture in the panel from `app/support_wave.blood`.

## Drums from the mouth

`app/beatbox.blood` holds "Turn into drums…". `web/beatbox.js` hears the part that the clip plays in a worker with `listen.wasm`:

```
beatbox_hear(rate: f32, left: [f32], right: [f32], mut out: [f64]) -> u32
```

It writes the spoken tempo (0 if none), a time in seconds on its grid of sixteenths, the number of groups and the likely drum of each
(0 kick, 1 snare, 2 clap, 3 closed and 4 open hat), then seconds, length, peak and group for each hit. It returns the numbers needed,
0 if refused, and writes only if `out` holds them. `beatbox/` finds the hits in 14 bands together, so "ka" is one hit, and joins
those that sound alike until the next join would be much wider than the last. Groups are named by comparing them from dark to bright.
`app_beatbox_hits` takes the answer; an empty one says that the recording could not be heard. The page keeps the sound to play a group or
a hit, and asks `app_beatbox_group(handle, hit) -> u32` for the group a hit is in now (0xffffffff if there is none), because a person can
move it. `app/beatbox_look.blood` draws the panel: the wave with its hits, and a card for each group.
With the spoken tempo, the beats of the hits are counted in it and the clip then follows the song.

## A new beat from a loop

`app/remix_panel.blood` holds "New beat from this loop…". It opens the state of the panel above with `Slicing.beat` set, so the
hits, the requests and the choice of cuts are the same. Each cut takes its nearest 1/16 line (1/32 if the cuts are 1/32), counted
from the start of the loop; a second one on that line stays in the slice before it. `remix` shuffles the slices, then thins or
repeats them, then puts its fill over the last beats. Its reversed and transposed steps play plainly, because clips cannot do that
without a new recording. `Session.arrange_clip` makes the clips in one undo step.

A slice that is too short for its slot goes on with its own end, so a beat has no holes and ends where the loop ended. Only
"Sparser" leaves slots empty, never the last one.

`app/remix_panel_look.blood` shows the beat as blocks. The choices make them anew each time, until one is changed by hand: then
`NewBeat.hand` holds all of them. Two blocks that change places leave the starts of their places as they were. Before the next choice
the work by hand goes on its card in `NewBeat.ideas`, and its locked blocks go to `NewBeat.kept`, which `made_blocks` puts back last.

Before and After change the song itself, in a gesture that is always taken back: `end_trial` does so before any other message
is handled. `app_save` gives the project from before the gesture meanwhile.

## Mixes

`session/mixes.blood` keeps up to 16 mixes in `Project.mixes`: the mixer, sends, macros and effects of every track and of Main, by track
id. Each distinct device is once in `Project.mix_devices` and a mix holds its places there, so mixes that share an effect add little,
and a plugin's text is kept as in the rest of the file. `use_mix` is one undo step. An effect that is still in the chain keeps its
id, so its sound goes on; one that was moved or deleted comes back as a copy. One that is not in the mix goes, unless automation belongs to
it: then it is switched off. A frozen track keeps its effects. `MixGaps` names what could not follow.

`app/mixes.blood` holds the panel. Comparing is an open gesture that is always taken back: `end_mix` runs before every message, and `saved`
gives the song from before. Effect `250` has `web/mixes.js` do the job of `app_mix_job`: it puts each mix into the song with
`app_mix_show`, renders it as an export does, and answers with `app_mix_done`. `Session.turn_down` lowers the louder one in the plan only.

## Versions of a song

`app/song_versions.blood` holds **Export › Versions…**: which versions, and which tracks are voices, guessed from `listen/` and the
names. Making them is an open gesture that is always taken back, as with mixes: `end_versions` runs before every message, so Stop, an
error and any change to the song bring its own mutes back. `web/song-versions.js` has the song play each version in turn with
`app_versions_show` and renders its plan as an ordinary export, through the same Main. All get the length of the longest
(`least_frames` of `exportFiles`) and the gain of the loudest (`least_peak`), so one is made again if a later one needs more.
`web/sing-along.js` draws the words of the lyrics into a video, and `filmFile` puts the sound under it.

### A song from its single tracks

After each import the page tells the app which audio files came in together (`app_song_files`), and has changed nothing else about it by
then. If at least three different ones last 40 seconds or more, and three quarters of all are as long as the longest to within a tenth, the
status bar offers "Open as the tracks of one song". For files that lie one after the other on one track, `app/microphones.blood` first
asks whether they are microphones of one talk: by their names, or by lengths that differ by no more than a fiftieth. The command of that name works with all unused files of Project audio.

`app/song_from_tracks.blood` holds the names, the grid and the window. `web/song-files.js` mixes the drums,
the kicks, the snares, the basses and everything, and hands one after the other to `beats-worker.js`; the key comes from all but drums and
effects. `beats/likely.blood` looks for one grid under all hits of the drums, or of everything if they have no beat. A beat can be several
lines of that grid. Kick, snare and bass decide which is the likeliest, and everything tells where the bars begin. Only if one grid misses
the hits does `Follower` follow each likely tempo. `beats_parts_likely` writes up to four, each like `beats_finish`, and the window has a
button for each. An even tempo is fitted through all beats and rounded as far as they allow. Only if they do not fit one does the song get
the few tempos of `tempo_curve`. The files begin
before a bar line of the song by as much as their first bar line is into them. Tempo, bars and key are only for a song with no other
clips. Clips that the import itself made are replaced, if nobody has changed them. Left and right are joined before the gesture begins, so everything is
one undo step.

## Tidying up

`Session.messes` finds what a song has too much of: empty tracks, returns without a send, clips that are never heard, effects that are off
or leave the sound as it is, and gaps and overlaps under 5 ms. Nothing with automation, nothing that another track follows and nothing on a
frozen track is among it. `Session.tidy` does everything that was chosen in one step, and first looks again whether it is still so.
`app/track_kinds.blood` guesses what a track is from names, files, the instrument and the notes; nothing listens to the sound.
`app/tidy.blood` holds the window. Effect `296` has `web/tidy.js` do the job of `app_tidy_job`: it finds stereo files with the same on both
sides, and when one is ticked it makes a mono copy, before `app_tidy_done` changes the song.

## A song from a loop

`patterns/song_plans.blood` has the plans: the parts, how long each is beside the others, and which kinds of tracks play in it. It
fits them to a tempo and guesses what a track does. `app/arrange_loop.blood` holds "Make a song from this…" and writes the song in one
gesture: `Session.lay_out` repeats a stretch of the song, or `lay_out_row` a row of the launcher, over spans that must be empty, and the
markers, fills and lanes come on top. A track that plays on through several parts is one span, so nothing is cut between them; a loop
longer than a part goes on in the next short one. Behind the last clip the tempo and the bars become those of the loop. Elsewhere, audio
at its own speed follows the tempo if that differs.

The riser and the crash are wishes of the built-in sounds with the goal `Song`. The host makes them before anything is
written, so that the song stays one undo step.

## Groove

`app/groove.blood` holds "Groove…", for note clips, chosen notes, cells of notes and pieces of recordings. What is heard is an open gesture too.
`end_groove` runs before every message: playing and the panel's own messages leave it open, a press on a clip learns from that
clip, and anything else takes it back. `Grooving.kept_lists` and `kept_pieces` remember what was there before the last groove
that was kept, note by note (`Grain`), so that a second one replaces it. Notes that are not meant (`Grooving.takes`) keep every bit, and
`between_still` holds the others clear of them. Messages of the launcher's grid go through `groove_in_grid`, so launching works meanwhile. Notes near the middle between two steps move with the steps beside them.

Effect `306` opens the names of the keys of an instrument (`web/key-names.js`). `Device.key_names` holds them since version 97, in order of
the keys. The rows of key switches lie below all others (`Roll.row_of`, not the pitch, says what is higher), and whatever turns
notes into chords or another key takes them out with `Session.sounding`.
`Model.drum_names` (`app/drum_names.blood`) gives the drums of every kind of kit, for the rows, the steps and `Part.drum_names` of printed
notes; a new instrument with drums by key goes there. `key_names` come before them. A SoundFont kit from bank 128 gets the names of
`catalog.GENERAL_DRUMS` as its `key_names` when it is loaded.

Effect `279` stops the hi-hat (0), previews a bar (1) or opens the groove library (2). A saved groove holds
one bar of hits in beats and their strengths. The library lives in the browser, outside the project.
One whole recording that follows the tempo is not heard in the panel: `app/groove_recording.blood` makes a map of its steps, and the
tool "Groove" stretches it at once, as Reverse does.
The hits of a recording come from effect `133`; `take_hits` passes the answer on while this panel is open.

`Session.shift_clips` moves pieces and sets their gain. They keep their order: a clip that the next one reaches ends there, and
edges that no longer touch get short fades. Gaps stay silent. Automation does not move.

`ableton/groove.blood` works a set's grooves into the notes while it reads a clip. A step is the nearest line of the groove's
base: first Quantize, then Timing times the set's global amount, then Velocity. Chance comes from a hash of the place and the key, so a
set always opens the same. A warped recording gets the groove in its warp markers (`Reader.grooved`): one for each line, over the whole
recording, so that clips with the same markers and groove share their stretched audio. The numbers of the base follow the order of
Live's menu; only 1/16 was seen in a set.

## Project files

`web/bundle.js` reads and writes `.bloodline` files. The host handles Ctrl+S and Ctrl+O itself, so they also work while
typing. A copy holds only audio that a clip uses. To drop the rest from the JSON, and to check a file before anything
changes, the host loads the project into a second, hidden surface.

`app_file_ready` answers with effect `26`, at once if the project is empty or `app_file_saved` named its current revision,
otherwise after the user agrees. `store.openProject` then writes the project and its audio in one transaction, with the old
project kept as a version. Its audio gets new storage keys, so equal sample ids do not mix. The engine drops all
samples and loads them again. Autosave waits meanwhile. Audio that arrives with `putSample` while another project takes over
still belongs to the song before, so `keepLate` stores it there.

While an Ableton set, a REAPER project, a DAWproject or the demo is imported, `web/strays.js` keeps its audio out of the open
song. The app shows each file at once and `store.hold` plays it from memory, but nothing can be changed (`web/hold.js`). The new song and its audio are then stored in one
transaction, so an import that is stopped or cut off leaves nothing, except files that the open song uses by then. `store.importing`
leaves the name of a set or REAPER project in `localStorage` meanwhile, and `store.cutOff` tells the next page about it, and about
audio that the page before listed in the song but could not store.

## Own sounds

`app/my_sounds.blood` keeps the sounds of a person: an instrument, one effect, or with `chain` all effects of a track, with
the devices of `session` as they are. The list belongs to the browser and not to the project, so it has no undo; placing a
sound is one undo step. The name of the sound that is open is found by comparing values, as for the built-in ones: own sounds
first, then built-in ones, else "Modified".

- After a change the app asks for effect `175` with 0. `web/my-sounds.js` takes the whole list from `app_sounds` and
  copies the new recordings that `app_sounds_audio` names into its own database, `bloodline-sounds`, in one transaction. If that
  fails, or another tab changed the list, it hands the app the last stored list, so the app never shows what is not kept.
- Effect `175` with the id of a sound asks for its recordings. `addTracks` of `web/exchange.js` brings those that the song
  lacks into it, and its last step is `app_sound_place`. A newer choice or another project makes that refuse.
- A `.bloodsounds` file is a list of the same form as `sounds.json` in the archive of `web/bundle.js`, with the audio
  (`web/sound-file.js`). The page hands the app each sound of it as a list of its own, so that a damaged one stops no other.
  The app checks every field of a list, stored or from a file, before it takes any of it. A stored list that it cannot read is
  never written over.
- `app/sound_files.blood` shows an open file. Nothing is stored before **Add**. To listen, the app makes a plan of a
  scratch song, and the page renders it with `web/render-worker.js` and plays it in the preview player.
- Before it stores a new recording, the page compares it with those that have the same name, rate and length. If one has the
  same audio, `app_sounds_same` puts it in place of the new one, and so do changes that are still waiting to be stored.
- The ready chains are in `catalog/chains.blood`, as settings of our effects, and `app/ready_chains.blood` lists them below the own
  ones. They have no id and are never stored; a song keeps only their effects. They replace or follow the effects on a sound, and
  leave those on notes alone. `engine/chains_tests.blood` holds each to 3 dB more loudness and Main to −1 dBFS.
- The chains named after a job are in `catalog/job_chains.blood`. They bring macros, which start in the middle, where the chain sounds
  as it was made; the test holds them to 1 dB with the sound that they suit. The search finds all of them by `words`.
- A sampled instrument is placed as a new device, without the zones whose recording is missing. A list may be as large as a
  saved song; a sound that would make it larger is refused.

## Finding a sound

`app/sound_browser.blood` lists the sounds of the instruments: the own ones, then the factory sounds with their group from
`catalog.sound_group`. An instrument whose sounds have a function for their groups calls it there. A sound without a
group stands under "More". A sampler and Granular are silent without a recording, so their sounds are listed only when they
are open.

All sounds have one level. The lists in `catalog/` hold a sound as it was written (`catalog.first_preset`), and `catalog.preset`
moves only its output level, by the trim in `catalog/sound_levels.blood`. `node tools/sound_levels.mjs --write` measures the
sounds and writes these trims. The families of blood-sound are compared by one line at three strengths, since they answer to the
strength far more than others. A song keeps the level that it saved, and its sound keeps its name: `catalog/earlier_levels.blood`
knows the levels that were changed later. The trims of Drip Synth stand
there too, but `drip/` applies them while it plays, because its Sound control chooses a sound without touching the Level. So a
changed trim is heard in songs that have the sound already.

- A chosen sound is in the song at once, in an open gesture as with [Groove](#groove). Each try starts again from the song as
  it was, `Model.saved` leaves it out, and whatever is not a control of the panel or of playing takes it back. **Enter** makes
  all tries one undo step. It asks first if it would discard settings or files.
- The page and the window of an instrument have a `menu` and a `dock` each, and share `Model.browse`, which knows in which of them
  the list is open. A message of the other one takes back what is tried, as a controller does, but the list stays open at its row.
  `settle_sounds` gives each its panel back when it comes to the front, and removes a list that was closed meanwhile.
- An own sound with recordings goes through effect `175` as always. `place_sound` puts it into the open gesture. Recordings
  that came for a try and are not used leave the song again. If the person keeps the sound before they have come, it is
  placed later by itself.
- If the song stands still, the app asks for effect `236`, and `web/phrase.js` plays the notes on the track, through its
  plugins and effects on notes: the first six seconds of the chosen clip, or a phrase for the group.
- **Previous** and **Next** of the instrument go through what the panel found last. If the sound that is open is not in it,
  they go through all sounds of the instrument.
- Opened from the search without an instrument track, the panel has `adds` set: each try adds a track within the gesture.
- Favourites and the last thirty sounds that were kept are numbers: the kind times a million plus the place in the list, or
  10^15 plus the id of an own sound. The page keeps them as text in the setting `sounds`.

## Check the mix

Project → Check the mix requests an offline check (effect 130). The host takes a whole plan, waits for plugin
renders as it does on export, and starts `web/advice-worker.js`. The worker uses a separate engine to render the
arrangement, then each audible track with clips or notes. The mix includes buses and main effects. Tracks include
their own devices, pan, fader and automation, before buses. Each pass compensates for engine latency and
stops at the last clip or note. The worker requests
recordings as it reaches them, releases them after their last use and feeds at most 4096 frames at a time to
`advice.wasm`. Only compact measurements and findings survive a pass. The mix loudness target is −16 LUFS.

`app_mix_check` receives progress below 1, UTF-8 JSON findings at 1 or an error at −1. Stop (131) terminates
the worker and discards pending replies. Closing the panel leaves the check running. The report lives in the
view with the song revision it represents, so edits mark it out of date. Visiting a finding uses its time in
seconds and stable track id. Ignore only removes a row from this report.

### A first balance

"First balance…" (`app/start_levels.blood`) uses the same worker with the `advice_balance_*` functions of `advice.wasm`, which have the
signatures of the check. Request `281` listens and `282` stops. `app_start_levels(h, progress, json)` answers like `app_mix_check`;
the rows are `advice.Heard`, the mix first. Each has the loudness of a track after its fader, shares of its spectrum, and loudness and
peak of up to 1,024 stretches of the song. `advice/balance.blood` guesses the parts and works out the moves in the app, so that a
corrected guess or another amount needs no new listening.

While the panel is open the song holds the proposal in an open gesture, as with a groove, and `Model.saved` leaves it out. The
louder of before and after is turned down on Main by the difference that `foretell` works out from the stretches. `Session.set_stands`
changes all tracks as one edit. What was heard is kept with the revision of the song and used again until the song changes.

### The tracks in a room

"Place the tracks in a room…" (`app/room_picture.blood`) shows pan and volume as places. It keeps nothing in the song but what it sets.
A drag is an ordinary `Drag` with `Grab.Room`. Marks may cover each other, so `place_tags` gives each a tag with its name at a
free place: the tags are what the keyboard and screen readers reach, and the pointer takes hold of them too. Values that a lane or
a macro leads are shown and skipped, also while **Write** is on. "Far away adds reverb" belongs to the window and is not saved.

## Frequencies in the clip detail

The Waveform and Frequencies buttons change only the view. After a UI step, `web/clip-spectrum.js` reads
`app_spectrum`: clip id, sample id, source offset and duration in seconds, then left, top, width and height
in surface pixels. The canvas covers just the waveform below the ruler. It ignores pointer events and
sits below the Blood overlay that draws the start marker, playhead, fades and controls.

After 60 ms without a change of source range, the host copies the selected frames of channel one to the
worker in `web/spectrogram.js`. Only those frames contribute to the analysis, before fades and gain. Each
64-column tile is painted as it arrives. A resize reuses the worker. A different clip or trim, switching
back to Waveform or hiding the detail stops it. The status bar shows the centre of the log-frequency band
under the pointer and the approximate level from the tile palette, which spans −96 to 0 dBFS.

Run `node app/spectrum_view.browser.mjs` after building, with Playwright available to Node. Set `CHROMIUM`
to use a local Chromium executable. The check imports test tones and prints frame intervals during drawing.

## Swapping tracks

`web/exchange.js` reads and writes `.bloodtracks` files and `app/exchange.blood` shows them. The preview keeps a second
`Session`: the song with all the tracks of the file. While the panel is open `app_plan` gives that one's plan, so the engine
plays the friend's tracks in place, without a change to the song, its revision or what is saved. Tracks that should not be
heard are muted in it. If the whole file does not fit, it holds only the chosen tracks. A song without clips may take over
the tempo and the bars of the file (`Session.add_tracks_in_time`); until then `Model.bpm` gives that tempo while the panel is
open. Clips that cannot follow the tempo keep their own speed in the preview (`Session.free_clips`). Its `material` numbers start at 2^40, so neither session's plan is taken for the other's.

The JSON of the tracks may hold the parts, lyrics, chords, key, tuning and sheet choices of their song (`export_tracks_along`). What
is not ticked is taken out before effect `146`, and `add_tracks` puts the rest in place of the song's own, in the same undo step.

After effect `145` the host asks `app_tracks_audio` which audio the new sample ids in the plan stand for, and hands it to the
engine from memory. These ids are free in the song, which may use them later, so the engine drops them when the preview ends.
Effect `146` comes before that end: `addTracks` then imports the recordings the song lacks and calls `app_tracks_add`.

## Clip tools

A tool adds a single-clip menu command and its own menu variant. Call
`start_tool(mut m, .MyMenu, "my-tool", std.json.encode(settings))` to open or restart it.
Draw the controls inside `tool_panel(mut v, m, title, body_height) { mut v => ... }` in the tool's file.
The frame provides the clip name, status, progress, Before, After, Stop, Cancel and Apply.
Changing the selected source range, deleting the clip or closing the panel invalidates the result.

Register a module worker in `web/main.js` with `clipJobs.register('my-tool', new URL('./my-worker.js', import.meta.url))`.
The host reads `{ tool, clip, settings }` from `app_job_request` and reads the sample id, offset, duration,
fade in, fade out, linear gain and the points of the level line from `app_clip_source`. Times are seconds. Both exports write only if
the entire result fits.

The worker gets `{ settings, rate, channels, offset, dur }` with a private copy of the source recording
(one or two Float32Arrays). Return `{ channels, offset, dur }` at the same rate, optionally posting
`{ progress }` along the way, or send `{ error }`. Progress 1 in the panel means the result is ready.
The example `invert` runs in `web/clip-job.js` itself and preserves the source range.

Before and After use the file preview player with the clip's range, fades and gain. Neither writes to
the project. Only Apply imports the new audio using `app_import_begin` and `app_import_feed`, then
`app_clip_replace` instead of `app_import_end`. The host stages the recording in storage on success
and drops failed imports. `Session.replace_audio` changes the clip in one undo step. If the new range
is longer, it clears space like `trim_end`. Other clips can still play the original recording.

### A tool on several clips

`app/tool_parts.blood` lets "Clean up…" and "Correct pitch…" work on several clips and on best takes. `choose_parts` lists the recordings of the
clips. Each is worked on once: all of it if a clip has takes, else from 1 s before its first to 1 s after its last chosen clip. The request then has
`part: { from, dur, name, others }`, and the worker gets that range as `offset` and `dur`. It must return audio of the same length. Before and After still
play one clip, and messages begin with `name`. After Apply the app keeps each result of `app_clip_replace` and asks for the next recording. The last
one calls `Session.use_recordings`, which moves all clips in one undo step. If there are `others` and a worker sends `{ error, nothing: true }`,
the host gives the recording itself back: its clips are left out and named at the end. If a recording fails or a clip changed, the results are dropped.
"Clean up…" also works on the original of a covered recording, after all others, with `sample` in `part`. `Session.keep_covers` then notes the
covered places in the new version, on the new original.

## Templates

`app/templates.blood` holds the list and the first four templates, and `app/more_templates.blood` and
`app/newest_templates.blood` those by style. Each is a function
that fills an empty song through `session`, in one undo step after a reset, so the host treats it as a new project (effect 7,
whose argument is the place in `TEMPLATES`, counted from 1) and needs no part of its own. They hold no audio. Levels are set so
that the mix stays below full scale and all are about as loud, which `tools/templates.test.mjs` checks with the built engine.
`tools/template_speed.mjs` measures how long each takes to play on a slowed down page, and its share of the audio thread.

Effect `238` plays a template while the list is open: arg is its place, or 0 to stop. `web/template-sound.js` fills a hidden app
with the template and hands its plan to `web/template-worker.js`, which renders four bars of the song (18 seconds at most) in short
pieces. The first is heard as soon as it is there. `app_template_heard` says that it has ended. The song and its engine are
not touched.

### First steps

`app/first_steps.blood` holds the four tours, with every text in `tour_words`. `Model.check_tour` runs after each message and before each
frame. It reads from the song which steps are done, so an undone step comes back; only steps such as playing are remembered. Values
are compared with those that the tour first saw for the same id. After a frame, `Model.point_tour` looks for the next thing to use
among the controls by its name, so renaming a control needs its name changed in `Model.tour_step` too. A step can name several controls:
the first one on the screen gets the light (`app/tour_path.blood`), and the project menu comes last. The page keeps `app_tours` in the setting `tours`.

A person's own templates are whole `.bloodline` files. `web/own-templates.js` keeps them in the database `bloodline-templates`,
apart from the songs, so that no change to a song or its audio can reach one. `app/own_templates.blood` shows them.

- `list` has one record: the next number and a row for each template with its name, size and picture. `files` has the file in
  pieces of 32 MB under `[id, piece]`. Each change is one transaction over both, so a full disk leaves what was there.
- The app asks with effect `255`. The host then reads `app_own_request`: `{ act, id, name, clips, every }`, where `act` is
  `keep`, `rename`, `every`, `delete`, `save`, `choose` or `start`; `start` with id 0 is an empty song. After each change, at
  the start, and when a person comes back to the tab, the host hands over the list with `app_own_templates`.
- To keep a song, the host opens it on a hidden surface and calls `app_own_make(h, name, clips)`. `Session.make_template`
  decides what stays without clips, and drops audio that nothing uses.
- Starting from one takes the way of a project file: all its checks, then `store.openProject` in one step.
- A new project (effect `7` with 0) opens the template that has `every`. If that one is damaged, the host says so and the song is empty.
- A `.bloodtemplate` file is the stored file, and a backup holds the same as `templates/N.bloodline` with the name in
  `templates/N.json`. A template that is here already, byte for byte, is not added again.

### Key, chords and parts

The context menu of one audio clip sends its clip id with effect `60` for key and chords, `61` for hits, tones
and remainder, `62` for centre and sides (stereo only), or `63` for repeating and changing sounds. Effect `64`
with zero stops the job, with a clip id starts drums, bass, voice and rest, and with −1 to −4 auditions a
part, −5 stops the preview and −6 accepts the group. At 90% the single word 4 offers the preview. The panel closes on Escape, deletion or a change to the source. The worker is disposable.

`web/clip-listen.js` reads the clip through `app_clip_source`. For harmony it sends the played window to
`web/listen.js`. The harmony result of `listen_finish` starts with 0, then primary and runner-up keys, each
a triple of tonic (C is 0, −1 for none), mode (0 major, 1 minor) and confidence from 0 to 1. Chords follow
as start and end in seconds from the clip start, root (−1 for none) and kind.

`app_listen(h, clip: u32, progress: f64, data: [f64]) -> bool` refuses a stale result. Negative progress
closes a failed job. Below 1 the panel shows progress. At 1, data holds the harmony result without its leading
0 or the new sample ids in part order. A split processes the entire recording so each part can keep the original
offset, length, gain and fades. The host withholds each final chunk until all parts can be completed together.
The session adds tracks directly below the source and sets only the original clip's gain to zero in one gesture.
Failed and stopped jobs discard their imports. Only successful placements reach storage.

The desktop-only option is available after `app_unmix_state(h, ready, bytes, have, room)` reports the model state.
Requests 471 and 472 in [the desktop split protocol](design/ai-stems.md) run separately from the import queue.
Progress below 0.9 may carry two numbers, estimated seconds left and zero. The status bar offers a preview
when all four parts are ready. Each clip is checked against its snapshot before a result can enter the song.

## Finding the parts of a recording

**Find its parts…** sends `365` with a clip id, and `366` to stop. `web/find-parts.js` reads `app_parts_job` (the recording, the offset
and seconds of the clip, and the bar lines of the song in it) and gives the range to `web/sections-worker.js` in pieces. `sections.wasm`
finds the bars with `beats/` and the chords with `harmony/`, and compares four bars before each bar line with four after it. For each part
`sections_finish` gives its start in seconds, its letter from 0, how sure its border is (0 to 1; below 0.5 it is a guess) and its level in dB.
Without a clear beat it uses the given bar lines, and all borders are guesses. `app_parts_found` takes the progress and at last these numbers.

`app/find_parts.blood` makes markers of the sure borders in one undo step. The guesses are drawn over the ruler until the person agrees or the
clip changes; they are not saved. **Cut there** uses the places where the markers stand by then.

## The Beats panel

`app/beats.blood` is a clip tool that begins with a search. Opening it sends `112`; `web/beats.js` gives the range the clip
plays to `web/beats-worker.js`, which feeds it to `beats.wasm`, and hands the answer to `app_beats`. The words of
`beats_finish` are: beats in a bar, the number of beats, their seconds from the start of the clip, their places in the bar
(0 for the first), and for each stretch with a beat its number of beats and how clear they are (0 to 1). `Beats.from_words`
checks them. The bar has as many beats as the song's if that is 3, 4 or 6.

`beats/draft.blood` holds the rules for correcting them: a `Draft` is the list of beats, with those that a person set, and
the places where the length of the bars changes (2 to 7 beats). `Beating` in the panel keeps the draft and its own steps to
undo. Nothing of it is saved. After a drag the app sends `114`; the worker has kept what it heard, takes the numbers of
`app_beats_hints` through `beats_hint` (beats in a bar, seconds from beat to beat near the one that moved, seconds of the
beats that a person set) and answers through `app_beats` as before. `Draft.adapt` then takes only the neighbours of the
beat that moved, up to the next one that a person set or that both agree on, as part of the same step. If the search does
not know the beat, only that beat moves. The host drops all answers but the last.

For **Hear clicks**, `web/beats.js` mixes the clip from the left edge of the view on with a click on each beat of
`app_beats_clicks`, to its end, for the preview player.

Every correction goes to `Session.set_sample_beats` at once, for the part of the recording that the clip plays; `app/beat_song.blood` joins it
with what is known of the rest. If the recording's kept beats reach over the whole clip, opening the panel shows them, and `112` with a negative
id only tells the host which clip it is. Otherwise they replace what the search finds in their part. **Tempo from this recording** takes the
fewest steps of tempo that keep every beat within 10 ms (`beats.tempo_curve`), or up to 40 ms if the song has no room for so many.
`Draft.counted` in `beats/song.blood` says where the bars change. Beats closer than 0.29 seconds or slower than 55 a minute are beyond the
search, so `beats/reach.blood` has it look for some of them together, or for parts of one.

**Use this tempo** gives the song the average tempo, to two decimals, and moves the clip to the nearest place where its first
bar line falls on a bar. If a person chose the bars and all have one length, the song gets that too. The clip then plays as recorded, also if it followed the tempo before.

**Straighten** is the clip tool of that name. Its settings are `{ bpm, beats }`, with the song's tempo and the words above.
The worker turns them into a map with `beats_map` and plays the recording along it with `bl_warp`. The sound before the first
beat and after the last keeps the speed beside it, and a pause lasts a whole number of beats. `app_clip_replace` also moves
the clip onto a bar, in the same undo step.

## Devices that come and go

`watchSound` in `web/devices.js` compares the clock of the AudioContext with the time of day four times a second, because
browsers do not always say that the sound has gone. It acts only while the song plays or a take runs:

| The sound has stood still for | What happens |
|---|---|
| 1 second | one sentence, the playhead waits; the song goes on by itself if the sound comes back |
| 3 seconds | a recording ends and is kept; the output is suspended and resumed |
| 6 seconds, and the browser says it runs | `audio.renew()` |
| 30 seconds, also when the computer slept | the song stops where it was, held keys are let go, a recording ends and is kept |

`audio.renew()` also runs when the system closes the AudioContext. It makes a new one, perhaps with another sample rate, and
a new engine that gets the plan, the samples and the position again. `onRenew` tells `web/main.js`, which makes a new recorder
and opens the input again. A recording always ends through `recorder.interrupt`, the same way as with Stop.

### When there is no sound

`createAdvice` in `web/no-sound.js` gets every check of `watchSound` and says one sentence at a time, which it takes back
when the clock moves. What browsers tell, measured in Firefox on Linux:

| Case | How it is known |
|---|---|
| the page needs a click | `navigator.getAutoplayPolicy(context)` in Firefox, else `navigator.userActivation` |
| no output | `destination.maxChannelCount` is 0 in Firefox, whose AudioContext then stays suspended; Chrome lists no outputs and its clock runs on |
| the chosen output is gone | `web/output.js` |
| the device does not start | none of these, and the clock never moved for five seconds; browsers do not say that another program holds it |
| the sound stopped | the same after it had run |

After an output was plugged in, Firefox starts by itself within two seconds. If it had begun to wait before the first click,
because the person allows sound without one, it never does, and neither does another AudioContext at the same sample rate.
So after four seconds `audio.renew()` opens one at another rate, and the song goes on. In Chrome a new one replaces the one
that played into nothing. `tools/no_sound_check.mjs` tries this in Firefox with an output that comes later.

`Model.silent_song` in `app/silent_song.blood` gives the reasons that lie in the song, in the status bar when Play is pressed.

An input that goes away by itself is opened again when `devicechange` says that it is back. `trouble(part, text)` in
`web/main.js` keeps one sentence for each kind of device and takes it back when that device works again.

## Drum steps

Project → Drum steps sends effect `121` with the start marker in beats. The non-modal panel in `web/steps.js` keeps
a pattern for this page only. A worker renders edits with the built-in pads of `synth.DRUMS` through `lab.wasm`.

```
lab_steps(steps: u32, bars: u32, meter: f64, swing: f64, bpm: f64, rate: f64,
          style: u32, seed: u32, mut grid: [f64]) -> u64
```

The grid has eight rows of `bars × steps` strengths from 0 (silent) to 1. The rows are kick, snare, clap, closed and
open hats, low and high toms, and cymbal. Each of 1–4 bars spans `meter` quarter notes, 3.5 in 7/8, and has 16 or 32 steps, or as
many as it has sixteenths or thirty-seconds (`patterns.steps_fit`). The panel uses the latter, which in 4/4 is the same.
Swing delays the second step of each pair by 0–0.5 of a step. Style 0 reads the grid. A one-based style number fills
it from `patterns` before rendering. `lab_step_styles(top, bottom, out)` lists the styles, those in that time signature first. The
panel takes the signature at the start marker from the plan, and `app_steps_add` refuses a bar of another length there. The result is a job for `lab_run`, `lab_read` and `lab_close`, or 0 on failure.
Both channels are identical. The host uses one for the looping preview.

The previous loop plays until an edit or tempo change has rendered. During playback the preview follows the song
relative to the marker where the panel opened. Both the preview and Add to song use `patterns.step_notes` for
pad keys, timing and strengths. The host gives `app_steps_add` the grid directly. It uses the selected drum machine if it has room
at the marker, or adds a Drum machine track, and
an editable note clip at the current marker in one undo step. The project stores neither the grid nor preview audio.

## Ideas

`app/ideas.blood` is the panel for generated drums, chords, bass and melodies, `web/ideas.js` its host part. The settings belong to
the window and are not saved. The app asks for an idea with one `seed`, which chooses the chords and the kick for all parts,
and a `variation` for each part. `web/lab.js` makes every part in a worker of its own, and only those that changed.

- Listening goes through `web/preview.js` under a negative id, as a sample with `loop`. While it plays, a new setting or tempo
  makes the app ask again, and the old loop goes on until the new one is ready. Playing the song or a file ends it.
- Four cards sit side by side. Playing another while one is heard asks for the new one at once; the request has `atBar`, and
  the host starts it at the next bar of the loop that plays, counted from the audio clock. A pin keeps that card's style, key,
  bars, density and metre. Hearing and adding use the song's tempo.
- Before adding, the host compares the request with that of the audio it made, and makes it again if the song's tempo changed.
- `gain` in the request is the level of each part in the loop, and of the new tracks: together they stay below full scale.
- Parts are added as notes unless the panel is set to audio. The app then makes the notes itself with `patterns`, from the
  same settings, and the host is not asked. The chords, bass and melody use the synth sounds that `lab_part` uses, the drums
  the drum machine, whose sounds differ from those in the loop.
- Where the song has chords at the start marker, `app/ideas_over_chords.blood` moves the notes of `patterns` to them. The app
  then sends each part but the drums as `notes` with the values of its `sound`, and the host has `lab_notes` play them.
- The list of styles starts with those in the time signature at the start marker. Beats from `patterns/meter_beats.blood` are written
  out bar by bar, unlike the others, which grow from the accents of a style.

## Drummer

`patterns/drummer.blood` writes the drums of one part: `drum_part` takes the bars with their time signatures and tempos, how busy and
loud it is, which drums play, and the starts of the bass notes that the kick follows. A bar becomes pulses of up to six sixteenths, from
the accents of its signature, and each style says what kick, snare and lead hand do on the first pulse, on one with the backbeat
and in between. In 5/4, 6/8, 7/8 and 12/8 `patterns/drummer_meters.blood` takes the bar from a written beat of `meter_beats.blood`
instead, if the style has one whose groups fit the accents, also from a later group on. At the end, `playable` leaves out what two hands and two feet cannot do at that tempo, the least important first. It
keeps one hand and the kick free for whatever comes next, so parts can be written on their own.

`app/drummer.blood` is the panel. It takes the parts from the markers, each from the bar line nearest to it, and writes a clip for each
in one gesture. There is no request to the host and no export. The choices belong to the window and are not saved. Parts of
the same name have the same seed (`drum_seed`), so they are played alike until another try is asked for one of them.

### Fills

`patterns/fills.blood` makes a fill for a beat that is there. `drum_keys` sorts the keys of a kit by the names of its drums, and
`drum_fill` takes the feel (sixteenths, how late they are, or thirds), the strength and the drums from the notes of the clip. The same choices give the same
notes. `app/drum_fills.blood` is the panel. Listening puts the fill into the song in a gesture that is always taken back, as with
"New beat": `end_fill` runs before every message and `check_fill` with every frame.

## Built-in sounds

`app/builtin.blood` lists `sounds.SOUNDS` in the column of the project's files, and `web/builtin.js` has them made by `bl_sound`
in one worker. Which list shows, the open groups and the key belong to the window and are not saved.

- A request holds `{ id, name, bpm, semitones, stereo, repeats, place }`. A place repeats in the player but has no tempo. Its text says all that the audio depends on, so the app and
  the host compare texts to see whether the tempo of the song has changed since.
- Listening goes through `web/preview.js` under a negative id, like an idea. A playing loop is made again for a new tempo or key.
- Each drop, double click or Enter is a *wish* with its own number and goal: a place on a track, a cell or a slot of a sampler.
  The host makes them one after another. If the project has a recording with the same audio, that one is used (`findSame` in
  `web/exchange.js`), also after a reload. Otherwise it is imported like a file.
- The app places finished wishes in order, each as one undo step, and waits while there is a drag, an open menu or a take.
  Another project forgets all wishes.
- A page that closes meanwhile notes in `localStorage` (`bloodline.unfinished`) what each imported sound was made from until its
  audio is stored, and the drum machines that wait for sounds. The next page makes those sounds before it opens the song,
  and asks for the rest of the kits after it. Sounds and phrases that were not placed yet are noted too (`app/unfinished.blood`) and
  placed where they were dropped. A file of the person's own folders is only named, because the page may not read it again by itself.
- New lists fit in as more groups of `BuiltinRow`.

### Kits of the drum machine

`catalog/kits.blood` lists sixteen kits: for each pad the id of a one-shot, its pitch, pan and level. Their settings differ, so
`catalog.kit_of` finds the kit of a device by its settings, and nothing about it is saved. `app/drum_kits.blood` chooses one.

- Choosing sets all pads in one undo step. Sounds that the song does not have yet become wishes with the goal `Kit`, one for
  each sound, and their pads have no recording until then.
- A finished sound does not wait for the wishes before it, a drag or a menu. `Session.fill_pads` puts it on the pads that wait
  for it, in the song and in all steps of the history since the kit was chosen, and that is no step of its own.
- When the device gets another kit first, the wishes that are left rest, and are asked again if undo or redo brings the kit back.
- After a failure, or in a song that was saved too early, the panel counts the empty pads and offers to make their sounds.

### Phrases

`phrases/` holds short phrases written as steps of a scale, and `app/phrases.blood` lists them as further groups of sounds. A
phrase is a sound with the number 2^40 plus its place in `phrases.PHRASES`, so clicks, drags and stars are those of the sounds.

- `Phrase.notes(tonic, scale)` gives its notes in a key. Pentatonic scales and blues borrow the major or minor scale around them.
  `likeness` compares two phrases as the share of notes at the same time on the same step; a test keeps it low.
- Placing needs no audio and no request: the app adds a note clip or fills a cell itself. Its wishes wait like those of the
  sounds while a drag, a menu or a take is under way. The first one opens "Key of the song…" if the song has no key.
- For listening the request holds `{ phrase, name, bpm, beats, track, notes, preset, sound, repeats }`. With a `track`,
  `web/phrases.js` plays the notes on its instrument with the calls for playing by hand, timed on the page, and joins the
  playing song at its beat. With `track` 0 (no instrument, or one that does not suit) `lab_notes` makes a loop with the
  given sound.

### Own sample folders

`web/sample-folders.js` reads the names in folders that the person chose and `app/sample_folders.blood` lists them below the
built-in groups, with stars, the last fifty sounds used, and the sounds of `app/my_sounds.blood`. Nothing goes into the project
until a sound is placed.

- News go to `app_samples` a few times a second, at most about 5,000 names at once: `{ roots: [{ id, name, state }], again,
  folders: [{ at, root, parent, name }], files: [{ folder, first, names }] }`. `at` and `first` count on from all that came
  before, so both sides give a folder and a file the same number for good. `again` lists the roots whose contents come anew.
  The states are 0 ready, 1 being read, 2 needs a click, 3 has to be chosen again, 4 not found, 5 needs the companion app.
- A file is a sound with the number `sounds.SOUNDS.len()` plus its own, so listening, dragging and wishes are those of the
  built-in sounds. Its request holds `{ file, name, bpm, place }`: with `place` the host hands over the audio as it is, with
  its tempo. For listening it reads the tags, tells `app_samples_heard`, and stretches the audio to the tempo that this
  returns (`web/stretch-job.js`, up to 60 seconds). One of whole beats repeats, and starts where the playing song is.
- `app/fit_key.blood` reads the keys in names. The host sends conflicting loop tags through `app_samples_key` before
  preview or placement. At full clarity, a runner-up score of −1 gives the root alone and −2 gives the root and mode.
  If `app_samples_unkeyed` still agrees, the host reports what `harmony` in `web/listen.js` finds, then asks
  `app_samples_shift` how far to move the sound. A placed file
  comes as it is, and its clip or cell gets the pitch. The song does not keep a key that was found by ear: after it is
  opened again only names tell the keys of its samples.
- The browser keeps the folders with their names, and the stars, in the database `bloodline-samples`; none of it is in songs or
  backups. Chrome also keeps a handle, for which it may ask again after a click. Other browsers have none: there the companion
  app keeps the folder (`folder`, `samples`, `sample` and `piece` in [its design](design/companion.md)), or the names stay and
  the person chooses the folder again. A folder is read again at each start and compared with what was kept.
- Stars and the sounds used last are kept by path, such as `Packs/Kicks/Boom.wav`, or `built-in:` and the id.

### Similar sounds

`app/similar_sounds.blood` holds the panel "Find similar", `web/similar.js` the search, `web/similar-worker.js` its workers and
`alike/` the comparison:

```
alike_describe(rate: f32, left: [f32], right: [f32], mut out: [f32]) -> u32    writes 23 numbers; 0 for silence or a refusal
alike_nearest(want: [f32], all: [f32], mut out: [f64]) -> u32                  the nearest rows of `all`, the nearest first, 4 numbers each
```

- The numbers say how long a sound is, how fast it begins and fades, how bright it is over time, how much is noise, its pitch and its low end,
  how far the lows fall (a tom) and how often the highs dip at the start (a clap).
  They do not depend on loudness. `alike_nearest` divides each by its spread among all sounds. A row with no numbers in it is passed over.
- Request 400 reads `app_similar_ask`: `{ of, sounds: [{ index, id, stereo }], first }`. `of` is a sound of the list (`sound`), a part of
  a recording (`sample`, `offset`, `dur`), or the plan of a song that plays a calculated drum once (`plan`, `bpm`, `beats`).
  `sounds` are the built-in ones, the likely ones first. `first` plus the number of a file is its number as a sound.
- News go to `app_similar_found`: how many are known, how many there are, 1 at the end, then the nearest thirty by their numbers. None at all
  ends a search that failed. `spots` has three numbers for each of these sounds, as `alike_nearest` writes them behind its place: how far it is, and how
  many octaves it is longer and brighter. The map of the panel (`app/similar_sounds_look.blood`) puts it that far from the middle, in that direction.
- Three workers: one makes and describes built-in sounds at 48,000 Hz, one describes files, two of which are read at a time, and one ranks. The
  page itself only decodes. Closing the panel stops after the files under way.
- Descriptions stay in the database `bloodline-alike-2`, a file by its path with size and date. It is described anew if those have changed,
  which is looked at once after its folder was read. Files of the companion app come whole, so what is kept for them stays.
  **Raise the number in the name of the database when `alike/` describes sounds differently**, and put the last name into
  `OLD_DATABASE`, which is deleted once the new one opens.
- On a pad each choice is a wish with the goal `Similar`. Its recording goes on the pad in a trial (`Session.begin_trial`) that restarts for each,
  so "Keep it" makes one undo step, and closing the panel or moving something on a controller cancels. `Model.saved` leaves out what is
  being tried. After a sound that could not be had, the one on the pad is the chosen one again.

### Kits from a folder

`app/kit_from_folder.blood` makes a kit of the drum machine from a folder or from dropped files, and `web/kit-from-folder.js` reads for it.

- The host sends only the paths. The words in the name of a file, then those in the names of its folders, say which part of a kit it is.
  `KIT_PADS` has the part for each pad. The first kit takes the files in their order, and each later one shuffles them.
- The app works out what it needs from what it knows so far. As long as a pad lacks a sound and there are files whose names say nothing, it asks for one of
  those (`app_kit_next`), at most 40 for each kit. `kit_ear` measures its length, its low, middle and high share and the pitch of the
  low part, and `drum_part_heard` decides. Every file that a pad gets is heard as well, because its level depends on its loudness.
- Only the files on the pads come into the song (`app_kit_wants`, `app_kit_place`). All pads change in one undo step, after the end of
  a drag, a menu or a take. Until then the old kit plays. Hats get choke group 1. Pads without a fitting sound keep theirs.
- What an earlier kit brought leaves the song once no undo step needs it.
- Reading waits in the queue of imports and song changes, and what is listed after another song was opened is dropped.
- The files and the locks belong to the window. After a reload, a folder from the list of sounds can be used again.

### Edit audio

`app/sound_edit.blood` holds the "Edit audio" menu of a clip and `web/edits-worker.js` its worker, which calls `edits.wasm`:

```
edits_render(kind: u32, target: f64, rate: f32, left: [f32], right: [f32], mut out_left: [f32], mut out_right: [f32]) -> u32
edits_sound(rate: f32, left: [f32], right: [f32], mut out: [f64]) -> u32    first frame to keep and the one after the last
edits_level(rate: f32, left: [f32], right: [f32]) -> f64                    RMS of the loudest quarter of a second, -1 if refused
edits_loops(rate: f32, left: [f32], right: [f32], from: f64, to: f64, mut out: [f64]) -> u32    up to three loops as start, end and fault
edits_fade_loop(data: [f32], start: f64, end: f64, frames: f64, mut out: [f32]) -> bool         a channel whose loop ends as its beginning sounds
```

`edits_render` returns the channels it wrote, 0 if it refuses. An empty right channel means mono. Only the part that the
clip plays is edited, and the new recording holds nothing else. Normalise has a panel. The others set `ToolPanel.at_once`:
no panel, and the result applies itself. Remove silence makes no recording: the worker answers with a shorter range of the
same one, and request 100 trims the clip to it.

### Effect on a clip

`app/clip_effect.blood` holds the "Effect…" panel, `web/process-worker.js` its worker, and `process.wasm` the effects:

```
process_new(kind: u32, rate: f32, bpm: f64, beat: f64) -> u64    0 if refused; close every other handle
process_set(handle: u64, index: u32, value: f64) -> bool         only before the first piece
process_latency(handle: u64) -> u32                              frames that the output is late
process_run(handle: u64, mut left: [f32], mut right: [f32]) -> bool    the next piece of up to 4096 frames, in place
process_close(handle: u64) -> bool
```

The kinds are those of `catalog.EFFECTS`, which appear by themselves, and 19 for the room of `convolve/`. An effect that is not in
`fx/` needs a case in `Unit` of `process/process.blood` and its settings in `clip_effect_param`. The size of the pieces does not change the result.

The settings of the job hold the name of the new recording, the kind, a value for each setting, the tempo and beat at the start
of the clip, its fade-out, and the room: the seconds up to the next clip on the track, at most 10. The worker processes the part
that the clip plays and 10 seconds after it. It keeps what rings on above −80 dBFS as far as there is room, and fades
it where it is cut. Under 50 ms counts as nothing, so a loop keeps its length. If the clip gets longer, its fade-out is applied
before the effect as well, because the clip's own then lies at the new end.

### Clean up a clip

`app/cleanup.blood` holds the "Clean up…" panel, `web/repair-worker.js` its worker, and `repair.wasm` the repairs:

```
repair_new(rate: u32, stereo: bool, frames: u32) -> u64          0 if refused; close every other handle
repair_feed(handle: u64, left: [f32], right: [f32]) -> bool      the next piece; right is empty for mono
repair_start(handle: u64, kind: u32, amount: f32, from: u32, to: u32) -> bool    false if there is nothing to repair
repair_step(handle: u64, frames: u32) -> f64                     works on; the part done, 1 at the end, -1 for a bad handle
repair_read(handle: u64, at: u32, mut left: [f32], mut right: [f32]) -> bool
repair_close(handle: u64) -> bool
```

The kinds are 0 noise, 1 hum, 2 clicks and 3 pauses. Noise is learned from the frames `from` to `to`, or from a place the
repair finds if they are equal. For pauses the amount moves the threshold from -80 to -30 dBFS. The size of the steps does
not change the result. The settings of the job hold the name of the new recording, the kind, the amount, and the marked
place in seconds of the clip. The worker repairs only the part the clip plays, so the new recording starts at its offset
0 and lasts as long as the clip. The wasm holds the audio twice: 440 MB for ten minutes in stereo at 48 kHz.

### Remove a sound

`app/paint_out.blood` holds the panel "Remove a sound…", `web/paint-worker.js` its worker, and `repair/paint_out.blood` the work:

```
repair_tone(left: [f32], right: [f32], rate: u32, at: f64, hz: f64, mut out: [f64]) -> u32     finds and follows a tone
repair_paint(mut left: [f32], mut right: [f32], rate: u32, points: [f64], partials: f64, gain: f64) -> u32    0 done, 1 refused, 2 too large, 3 far too loud
```

The panel keeps a list of shapes, and every change starts the `paint` job with all of them. A shape has its points as
seconds of the clip and Hz, `gain` (what stays, or -1 to fill) and `partials`: 0 for an area, -1 for a point on a tone that is
still to be found, -2 for a stroke of the brush as two corners of each box, else the overtones as a sum of 2^(number - 1). The worker hands `repair.wasm` only the audio from 0.75 s before to 0.75 s
after each shape, or 30 s each way to find a tone. A stroke of the eraser is a step of the panel too, for Undo, but the job only gets
what `standing_paint` in `app/paint_out_look.blood` leaves of the shapes before it. Its `notes` say what became of the last shape; see `app_paint_found`.
`settings.hear` is the part of the clip that Before and After play.

The audio is taken apart in Hann windows, and only the change is put together again and faded over 5 ms, so what lies before and
after keeps every bit. Filling works for each frequency by itself: eight windows on either side give the level, and a bin
that is steady on both sides, as in a held note, goes on with its own phase, bent to meet the other side. Others keep the phase they have.

`web/paint-view.js` draws the spectrum (`spectro_zoom`) and the outlines on two canvases above the panel, from
`app_paint_view`. After a job it shows the result. The tiles arrive as levels, so a new contrast only colours them again.

### Draw the wave

`app/pencil.blood` holds the panel "Draw the wave…". Request 829 asks `web/pencil.js` for the samples around the view, up to 2 s: it reads
`app_pencil_want` (recording, first frame, count) and answers with `app_pencil_wave`. The panel draws and smooths in those samples by itself.
Smooth is `edits.smooth`: a linear prediction learned from up to 4,096 frames on both sides, and the frames in between
that it errs least about. The `pencil` job gets every change as `{ side, first, samples }`, counted from the start of the clip, and
`web/pencil-worker.js` writes them into a copy of the part that the clip plays, piece by piece.

### Tidy a voice

`app/voice_clean.blood` holds the panel "Tidy a voice…", `web/voice-worker.js` its worker, and `voice/` the work:

```
voice_new(rate: u32, stereo: bool, frames: u32) -> u64          0 if refused; close every other handle
voice_feed(handle: u64, left: [f32], right: [f32]) -> bool      the next piece; right is empty for mono
voice_step(handle: u64, frames: u32) -> f64                     listens on; the part done, 1 at the end, -1 for a bad handle
voice_marks(handle: u64, mut out: [f64]) -> u32                 1 if unsure, then kind, first frame and end of each mark
voice_turn(handle: u64, gains: [f64]) -> bool                   one gain for each mark, 0 for gone to 1 for as it was
voice_read(handle: u64, at: u32, mut left: [f32], mut right: [f32]) -> bool
voice_close(handle: u64) -> bool
```

The kinds are 0 pop, 1 breath and 2 click. A pop is a burst of up to 150 ms below 150 Hz. A breath is noise of at least 140 ms, quieter than the voice,
with less above 3 kHz than an s, sh or f. A click is over within 8 ms. The settings of the `voice` job hold a gain for each kind, the
numbers of the marks to leave alone (`leave`), and in `hear` the part in view. The worker finds the marks anew each time; the same clip gives
the same ones. Its `notes` go to `app_voice_found`, in seconds of the clip. Of a pop only the lowest sounds are turned down, of a
click only what lies above 800 Hz.

### Cover a word

`app/cover_word.blood` holds the panel "Cover a word…", `web/cover-worker.js` its worker, and `edits/cover.blood` the work:

```
edits_quiet(rate: f32, left: [f32], right: [f32], from: f64, to: f64, mut out: [f64]) -> bool     the borders at quiet places within 30 ms
edits_cover(how: u32, rate: f32, left: [f32], right: [f32], from: f64, to: f64, mut out_left: [f32], mut out_right: [f32]) -> bool
```

The ways are 0 silence, 1 a tone, 2 backwards, 3 dull and 4 the music alone. The fades of 5 ms lie inside the place, so all outside it stays the same to
the bit. For the music alone the worker takes the middle of a stereo mix out twice with `parts_open` and adds the bass of the four parts;
the voice of the four parts alone would leave most of the word audible. It hears 8 s on both sides.

The settings of the `cover` job hold all places. A place that is `fresh` still gets its borders moved, and the `notes` of the worker tell
the app all borders (`app_cover_found`). Later work uses these, so they do not wander. With `original: { sample, offset }` the clip tools hand the worker
that recording instead of the one the clip plays: a place is always made from the original and never from a covered one. With all places
taken back, Apply puts the original itself into the clip and needs no host.

### A copy for somebody else

`Session.leave_unheard` in `session/give_away.blood` takes out of a song what cannot be heard: originals of covered places, takes that no clip
plays, unused recordings, notes to oneself and the names of files. It ends undo, so the host only calls it (`app_leave_unheard`) in a hidden
app that holds a copy. `app_given_parts` then says which frames of a recording stay: the union of clip and cell windows, actual crossfade overlaps and sample regions in instruments.
An instrument takes its window from the active automation lanes. A jump contributes the windows on either side separately.
A sweep includes the positions in between. Each launcher cell overrides only its own controls, and lanes on independent clocks
can reach different phases. A peak touching any removed frame is cleared before coarser levels are rebuilt. `web/give-away.js` writes just the kept frames into silent
channels. An empty last range preserves length for relative positions, stretching and the engine’s fades at cuts. Frozen audio and effects
that need a whole recording are reported separately.

### Tempo and pitch

“Tempo and pitch” uses the `stretch` job. In `app/tempo_pitch.blood`, the output/input duration ratio is
the original BPM divided by the new BPM. Bars use the song tempo and time signature. “Fit to the song”
uses `ToolPanel.at_once` with the recording’s recognised tempo and zero pitch change. If a loop is a whole
number of bars to within half a source frame, Fit uses that exact bar count at the new tempo.

`web/stretch-job.js` takes `{ ratio, semitones, mode }`. Drums and Voice use `stretch.wasm` at 0.25 to 4 times the length and ±24 semitones. Tape takes its pitch from the ratio. Full and Tape send the selected range to `bl_warp` with the
map `[0, 0, dur, dur * ratio]`. The panel and worker enforce the same limits. Pitch is within ±48 semitones,
`ratio * 2^(semitones / 12)` must be between 0.25 and 4, and neither end of the map can exceed 200 million
frames. The new recording starts at offset zero and the clip keeps its position in the song.

### Correct pitch

`app/tune.blood` holds the panel and `web/tune-worker.js` its worker, which calls `tune.wasm`:

```
tune_open(rate: f64) -> u64
tune_feed(job: u64, left: [f32], right: [f32]) -> bool
tune_find(job: u64, root: u32, steps: u32, own: [f64], mut out: [f64]) -> u32    start, end, pitch sung and target of each note
tune_hear(job: u64, seconds: f64) -> f64           ends the feeding and listens to the next seconds; how much is done, up to 1, or -1
tune_first(job: u64, root: u32, steps: u32, own: [f64], mut out: [f64]) -> u32   the notes found so far, as tune_find writes them
tune_start(job: u64, strength: f64, glide: f64, vibrato: f64) -> bool            begins to correct, after tune_find
tune_change(job: u64, left: [f32], right: [f32], mut out_left: [f32], mut out_right: [f32]) -> u32   the same audio again, and the next frames of the result; how many
tune_close(job: u64) -> bool
```

`steps` has a bit for each semitone above `root`. `own` has a number for each of the first notes, or none: 0 for the nearest note of the
scale, −1 to leave it as sung, else the MIDI pitch, at most an octave away. `tune_find` returns 0 unless it hears one voice.
`tune_hear` settles what lies before a moment without any pitch, so the notes of `tune_first` are the first of those that
`tune_find` gives in the end. `stretch.Tuner` holds back only a few periods of a voiced part, however long it is.

The job is registered as one that works in pieces: `web/clip-job.js` fills the worker's memory with the part of the recording
that it asks for in `need`, takes a part of the result from `made`, and sends the same memory back. So neither side copies a long
recording at once. The worker sends `found` while it listens and `notes` with the end of its result. The host hands both
over with `app_tune_notes(handle, clip, rows)`, the last before it reports the result. An empty `found` takes the first notes back,
because no single voice was there in the end. The panel keeps them, with the choices made by hand, while a change starts the job again. The exports are not in `stretch/`, because those would also end up in the engine.

### Backing voices

`app/harmonies.blood` holds "Add backing voices…" and `web/harmonies.js` its worker. Effect `241` asks for the voices that
`app_harmony_request` describes as JSON, and `242` ends the work. The worker hears the clip once and keeps that while the panel is
open. For each voice it calls, after `tune_find`:

```
tune_voice(job: u64, index: u32, root: u32, scale: u32, higher: f64, chords: [f64], steps: [f64], left, right, mut out: [f32]) -> bool
```

`steps` counts in notes of a scale of seven, 2 for a third above; `higher` is how far the clip is transposed; `chords` has rows of
start, end, root and kind in seconds of the clip. `tune/harmonies.blood` chooses the notes and gives each voice its own delay,
drift, vibrato and formants; `stretch.Tuner.with_changes` moves the pitch. To follow the chords, the worker renders the song under
the clip and gives it to `listen.wasm`. `times` in the request turns seconds of the song into seconds of the clip.

The page imports a mono recording for each voice and hands over the ids with `app_harmony(clip, 1, samples)`. A negative progress
means a failure, −2 that there is no single voice. The app drops recordings that are not kept. While they are tried, the song holds
the tracks in a gesture that is always taken back, as for a new beat.

### Matching the timing of doubles

`app/line_up_words.blood` holds "Match the timing…" and `web/line-up-words.js` its worker, with `align.wasm` and `stretch.wasm`:

```
align_words(left, right, rate: f64, times: [f64], second_left, second_right, second_rate: f64, second_times: [f64], room: [f64], mut out: [f64]) -> u32
align_words_way(found: [f64], amount: f64, first: f64, last: f64, mut out: [f64]) -> u32
```

`times` has pairs of a second of the song and one of the clip, so clips may follow the tempo. `room` is how far a word may move, and the free
seconds before and after the double. `align/words.blood` describes both clips a hundred times a second as `follow` does, but evens out
neighbouring bands, so that a third above still counts as the same words. Its path stays within the limit and may wait in pauses. It
gives each moment a shift in seconds and a kind: sung, a pause, or something else, which never moves. `align_words_way` scales the
shifts by "How close" and returns rows of a second of the song, where it goes and the kind of what begins there. Where the sound does not
match, `align/octaves.blood` compares the melodies without their octave, and that way is taken if the parts lie octaves apart.

The lead is every chosen clip on its track. `joinLead` makes them one, with at most a second of silence for a gap. The request has the
`points` of each double's level line, and `placeOf` finds where they go.

`moveWords` stretches each sung part with `openStretch` in the way of a voice, copies what only moves, and copies pauses at their own speed.
The page imports a recording for each double that changes. It hands over with `app_words_found(index, [before, after, furthest, point..., from, to, ...])` how
far the recording goes beyond the clip, the new place of each point of the level line and where something else is sung, then the sample ids with `app_words(1, ids)`, 0 for one that stays.
While they are tried, the song holds them in a gesture that is always taken back, as for backing voices.

### A swell before a clip

`app/swell_before.blood` holds "Swell before…" and `web/swell-before.js` its worker. Effect `346` asks for what `app_swell_request`
describes as JSON, and `347` ends the work. The worker turns the beginning of each clip around, sends it through a room of
`process.wasm` with `processClip`, and turns around what rings on after it. The page imports a recording for each clip and hands over
the ids with `app_swell(1, samples)`; a negative progress means a failure. The app places each so that it ends where its clip begins.
Trying them works as for backing voices. Until the panel closes the recordings are strays (`web/strays.js`), which are left out of every
saved song; the page then drops those that the song does not use.

### A voice over other music

`app/two_songs.blood` holds "Voice over other music…" and `web/two-songs.js` the work on the page. Effect `395` stops at 0, asks for a
file for the voice at 1 and for the music at 2, which the page keeps and names with `app_two_songs_file(side, number, name)`, and begins
at 3 with what `app_two_songs_request` describes as JSON, with the tempo that a clip or its file knows. The page looks for a tempo in the
tags and the name of a chosen file, and guesses only without one. It finds the beats (`beats.wasm`), the key and the four parts
(`listen.wasm`) of both, and hands over the voice, drums, bass and rest with `app_two_songs(1, samples, heard)`. `heard` has tempo, key,
the second of the first bar, how loud each beat of each part is and how loud those of the voice before the first bar are, so that
they are not lost. The app chooses pitch, tempo and starts in `plan_voice`. A negative
progress means a failure. The recordings are strays, and trying a start works as for a swell.

### Another recording in all places

`Session.swap_recording` puts one recording in the place of another in clips, cells, devices, the settings that wait in `others` and
those of kept mixes, as one undo step, and `swap_report` says before what it would do. Windows, lines, zones and the start, end and loop
of samplers count in seconds of the recording; `from` is where the new one begins in the old one. A clip or cell with nothing
of the new one in its window keeps the old one. Takes stay only with a recording that is as long and not shifted, because their marks count
in it. A frozen track with the old recording in its sound is thawed in the same step. Tables of waves and captures are refused.

`app/swap_recording.blood` holds "Replace a recording everywhere…" and `web/swap-recording.js` the work on the page. Effect `979` ends at 0,
asks for a file at 1, whose sample goes to `app_swap_file` (0 for none), and at 2 to compare the two of `app_swap_pair` with
`align_line_up`; `app_swap_shift` takes the answer. Samples from files are strays until the panel closes, and listening works as for a
voice over other music.

### Web effects on a clip

`app/plugins.blood` lists the five approved DaisySP effects for one audio clip. These use the clip tool
panel and requests 67–69. They run independently of VST3 and the live device chain. Changing a setting
cancels the old job. Apply keeps the source and adds an ordinary recording with no plugin dependency.

`web/effects/collection.js` fixes the revision, sizes, SHA-256 digests, parameters and math imports.
`web/effects/worker.js` fetches only the selected local module. The shared runner in `web/web-effects.js`
checks the bytes before compilation, validates settings and audio and stops a worker after five seconds
without progress. The approved binaries have a fixed two-page memory and a different interface from
Faust, so the runner uses `web/effects/daisy.js` for compilation and rendering. Each channel starts
with a fresh instance at the clip boundary and ends at the end of the clip, including the resonator.
A timeout, a different file or unsafe output fails the job before Apply can import a recording.
The [collection notes](design/web-plugins-collection.md) give the exact build recipe and credits.

## A pack of loops

"Pack of loops to give away…" uses request `283` to make the pack (0) or stop (-1). `app/loop_pack.blood` keeps the choices and names the
files. `session/loops.blood` writes the plan of one loop: a clip, a cell or a named part, moved to the start of the song with the
tempo, bars, chords and automation of its place. `loop_span` rounds it up to whole bars, or to whole beats below one bar; a cell that repeats
keeps its cycle. `loop_trouble` refuses what has no sound of its own yet: VST3 plugins, hardware synths and audio that is still being stretched.
The pack leaves out loops with VST3 plugins and names them; the others stop it before it begins.

`savePack` in `web/loop-pack.js` takes all plans and notes at once and then makes one loop after the other in a worker, while the ZIP is
written. A file's size follows from its bars, so the heads of the ZIP need no sound. `makeLoop` plays at the rate of the project, folds or cuts the
tail with `renderMix`, closes a step at the seam (`closeSeam`) and changes the rate round the seam. The tempo, key and
ends of the loop come from `web/wav-place.js`.

## A click for the band

"Click for the band…" uses request `314` to make it (0) or stop (-1). `app/click_track.blood` lays the clicks, counts and names on the frames
where the metronome of the engine has them and calculates the sound; the clicks are its own copy of those in `engine/clicks.blood`.
`app/click_voice.blood` speaks the words by formant synthesis. A word begins before its beat, so that its first vowel falls on it.
`web/click-track.js` writes the file. For "Click left, song right" a worker plays the plan of the mix, and the song begins on frame `lead`.

`app_click_track_place` marks the recording as a click (`Sample.click`, saved since version 126); names say nothing. `finishedPlan` in
`web/main.js` and `web/album.js` use `withoutClicks` on every plan of a mix, whether tracks are muted or not: a track with only clicks is
silent, and on any other track only the clips of clicks are. Making the click again removes the old ones and uses their track only if it holds
nothing else. A mixed track that is frozen or goes through a plugin is one sound with the click in it, and the export says so. Tracks, stems
and project files keep the clicks.

## The album

"Put together an album…" opens a Blood panel (`app/album.blood`, `app/album_look.blood`). Request `261` asks the page to open the list (0),
add the chosen song (1), add WAV files (2), choose a cover (3), measure (4), listen to a join (5), write the ZIP (6), keep the list (7) or
stop (-1). `web/album.js` keeps the files, reads the songs and writes the ZIP, as before. One scrolling list follows the order of the files, with the
fields in the rows and the buttons below it. `AlbumTrack.height` gives each song room for its note and "Include them". A song 4 LUFS from the others is marked. A missing song is a line that says so. Adding a song
leaves the measurements of the others.

## Converting files

"Convert files…" uses request `310` to choose files (0), convert the list (1), stop (-1), or forget one file (its id and 1) or all (-2).
`app/convert_files.blood` keeps the list and the choices, offers the formats of the export dialog and names the new files. `app/convert_files_look.blood`
draws them. The news bring `seconds`, `rate` and `sides` of a file that was read and the `bytes` of one that is done, for the size of all together. `web/convert-files.js` keeps the
files themselves and works on one at a time in a worker that ends with it: `convertFile` reads, cuts, changes the rate, fades, measures, turns up
or down and writes, with the readers and writers of the import and the export. With "Hold the peaks" a file whose peaks keep it from its goal goes
through `master_hold` of `master.wasm`, which is only loaded then. What the new file has no place for comes back as `lost`, for the list. The page itself decodes what only the browser can read.
A new file is named in the folder so that it replaces nothing. The song has no part in any of this.

## Finishing a mix

"Finish for release" (`app/finish.blood`) works on what an export would hold, and leaves the project alone.
`web/master-worker.js` renders the plan with its own `engine.wasm` and hands the mix to `master.wasm`; ending the worker stops
the work at any point. `master_run` is one long call, so the second step cannot tell its progress.

```
master_open(rate: f32, frames: u32) -> u64       stereo, up to 130,000,000 frames; 0 if refused
master_feed(h, left: [f32], right: [f32]) -> bool    in order, until every declared frame is there
master_run(h, target: u32, amount: f64) -> bool  once, targets as in effect 148; allocates, takes seconds
master_hold(h, lufs: f64, ceiling_dbtp: f64) -> f64    in place of master_run: only gain and limiter; by how many dB the highest peak was held, or -1
master_report(h, mut out: [f64]) -> u32          10 numbers: LUFS, dBTP and reference LUFS before, the same after, goal LUFS, ceiling dBTP, LU missing or -1, 1 if reached
master_read(h, at: u32, mut left: [f32], mut right: [f32]) -> u32    frames written
master_close(h) -> bool
```

`web/master.js` first compares the song's length with the computer's memory (48 bytes a frame, at most half of it) and refuses
before starting. It keeps both versions in memory, not in storage, until the settings are changed, another project is
opened or the page closes. For comparing, it turns down the louder one and plays both in step from the song's position.
`encodeFile` in `web/wav.js` writes the file in any format of the export, with the details of `app_finish_file`. MP3, Opus and AAC files
are decoded once and measured, because their peaks can lie above the limit; the panel then says so.

## Matching a song

"Match a song" (`app/match.blood`) compares the rendered mix with either a built-in goal or a song file from the computer.
The reference file is only measured in pieces and never stored or added to the project. `web/match-worker.js` renders the plan
with its own `engine.wasm` and runs `reference.wasm`; ending the worker stops the work at any point.

```
reference_measure_open(rate: f32) -> u64                           8 to 192 kHz; 0 if refused
reference_measure_feed(h, left: [f32], right: [f32]) -> bool       in order, finite stereo blocks
reference_measure_finish(h, mut out: [f64]) -> u32                 9 numbers: bands_db[4], lufs, peak_dbtp, dynamics_db, width, usable
reference_measure_close(h) -> bool
reference_suggest_open(rate: f32, frames: u32) -> u64              stereo, up to 130,000,000 frames; 0 if refused
reference_suggest_feed(h, left: [f32], right: [f32]) -> bool       in order, until every declared frame is there
reference_suggest_run(h, goal: u32, values: [f64], amount: f64) -> bool   goal 0..3 preset, 4 measured profile (9 numbers); amount 0..100
reference_suggest_report(h, mut out: [f64]) -> u32                 21 numbers: enabled, eq_db[4], threshold, ratio, makeup, ceiling, trim, before_gain, after_gain, mix profile[9]
reference_suggest_read(h, at: u32, mut left: [f32], mut right: [f32]) -> u32    frames written
reference_suggest_close(h) -> bool
```

Host requests are `165` (start: `goal * 1000 + percent`), `166` (listen: `1` before, `2` after, `0` stop), and `167`
(`0` stop/discard, `1` choose reference file). The host reports back through `app_match(h, state, values, text)`:
`0` failed (`text` gives the reason), `1` mixing progress, `2` fitting progress, `3` ready with 30 numbers (the 21 from
`reference_suggest_report` plus the 9 goal profile numbers), `4` reference file chosen (`text` is its name).
The host measures the plan of `app_match_plan`: what the three effects will hear, in front of the fader of Main. So **Add to Main** sets that
fader to 0 dB, or lower where the result asks for it, unless automation moves it.
Which effects it replaces is settled before it starts. Those that it added itself since the song was opened, and that nobody has changed, go without
a question. The file does not say who added an equaliser, a compressor and a limiter in a row, so for these and for changed ones the panel asks.

## Comparing with references and earlier exports

`app/reference.blood` asks with request `259`, and `web/references.js` answers with the whole state through `app_references(h, json)`.
The list has up to eight own files, then the `exports` last names, which are earlier exports of the open song. `web/kept-exports.js`
keeps those: three for each song and 200 MB in all, as Opus. `web/reference-monitor.js` plays the chosen one behind the engine, for the
speakers only. It compares an own file by the loudness of the whole of it, and an export by the passage that both have just played.

The arguments of the request are `0` open, `1` add, `2` switch (or 1000 and the milliseconds to wait), `3` on the bar, `4` and `5` marks,
`6` loop, `7` match, `8` remove, `9` end, `10` to `13` bands, `20` and more a song. For the blind test: `40` start, `41` and `42` hear A or B, `43` and
`44` choose A or B, `45` end. Until it is over, its reports are the same whichever side the export is, and never say that the reference
is heard; `app_references` refuses one that does. Only the last one has `rounds`, with what each side was.

## Importing an Ableton Live set

`web/loading.js` shows a card with a turning wheel while the host reads a set and while it builds the song. The wheel moves only by
`transform`, so it goes on turning while a call into the app holds up the page.

1. `web/set-reader.js` unpacks the `.als` file (gzip), hands the XML to `app_live_add` in pieces and calls `app_live_read`,
   for at most 8 ms at a time, so that the page moves. The song can be changed meanwhile. `ableton/ahead.blood`
   reads the notes of a long clip and the points of a long curve in pieces, too. `ableton.Reading` turns the arrangement,
   the Session View and the mixer into plain data, and says in words what it changes and leaves out.
2. `app_live_needs` answers `{ files: [{ path, size, seconds }], sources: [{ file, map, semitones }], conversions }`. A page cannot open
   those paths, so the [companion app](design/companion.md) hands over those it finds there (`look`, `read`). For the
   rest the user picks folders, one after the other, and `web/live-set.js` matches files by the end of their path. `fit` there is the one rule for the import and for the list of
   sets: folders that every Live project has, such as `Samples/Imported`, prove nothing outside the folder of the set.
3. A *source* is one file at one map of time and pitch; each becomes a sample. A warped clip of one steady tempo uses the
   file itself, with `Clip.tempo` and `Clip.pitch`. Uneven markers, and speeds and pitches beyond those of a clip, are
   straightened once in `web/warp-worker.js`, by `bl_warp` or, at one speed, by `bl_stretch`; the result has the tempo of the set, so it follows later changes
   too. Clips that are not warped keep their speed.
4. `app_live_build` calls `live_song` (`app/live_song.blood`), which makes a `session.Arrangement` within the limits of a
   project, and a report. `Session.arrange` takes all of it as one edit or refuses it and changes nothing. Then
   `start_over` forgets the old song, and the app shows what came in, what changed and what was left out.

### Clips and tracks for the open song

A Live clip (`.alc`) is a small set. `app/live_clips.blood` reads it like a set and decides by the point of the drop: on a track or a
cell only the clip lands there (`Session.put_clips_of`, `put_cell_of`), anywhere else its tracks come below the others, several in a
group of their own. `Set.on_timeline` puts the clips of the Session View on the timeline first. The tracks go through a session of
their own and `Session.add_tracks`, so the limits are counted once and all of it is one undo step. **Add to this song** in the
window of a set does the same. A clip whose recording is not there gets a silent sample called `Missing: ` and its file name; its
audio is never stored.

### Looking through many sets

`web/live-sets.js` walks a chosen folder, or takes the list of the [companion app](design/companion.md) (`sets`). Up to three
`web/live-sets-worker.js` read one set after the other with `app_live_summary`, each in its own copy of `app.wasm`, which is
thrown away after a trap or a very large set. A set that takes a minute is given up. The unpacked set never reaches the
page: only names, sizes and handles of files stay there. News goes to `app_live_sets` a few times a second, as
`{ rows: [{ at, row }], waiting, looking, stopped, places }`; `app/live_sets.blood` sorts, filters and draws, and only the rows
that can be seen. All audio files of the folders are kept by name, which answers thousands of questions without reading a
folder again. `fit` in `web/live-set.js` says whether a file is the right one.

### What comes in

Groups, returns, sends, notes, and the automation of volume, pan and sends come in. Each group keeps its own level, so use
`Strip.gain` and not `Track.gain`. A looped clip becomes one clip for each time round; those of notes share one list. Fade
lengths are read as beats, and a send's level as linear; these are guesses, because the format is not documented. A curve of
automation is read as a Bezier curve whose control points stand in the event where it begins, and becomes straight pieces
within a hundredth of its height. Where a bend of ours comes as close, the point before the pieces has it (`ableton.Point.bend`), and
`bent_points` puts one line in their place. Curves that bend both ways, envelopes in clips and settings whose units bend the line
keep the pieces. `Builder.devices` places what `live_devices` makes of a strip, as below.

`app/live_envelopes.blood` works the envelopes inside clips into the lanes of the track, written out for each time round a
loop, or into the gain and pitch of the clip. A set stores a level from −1 for silence to 1 for all of it, a pan from −1 to 1
and a pitch in semitones. That a level between those is a plain share, and that a pan uses the room beside the knob's place,
are guesses. An envelope with values outside these stays in the list of what was left out.

Up to Live 9 the automation of a setting lies inside it, in `ArrangerAutomation`; later sets keep it in the
`AutomationEnvelopes` of the track. `Reader.curve` finds both.

`tools/live_sets.mjs` imports whole folders of sets without a page, with silence for the recordings, and reads the report through
`app_live_report`. It imports each set twice: as it is, to check the song, and once with every name taken out, for the sentences.

### Instruments and effects of a set

`app/live_devices.blood` turns one `ableton.Strip` into devices of ours and changes no project. `add_live_recordings` first
adds the recordings of the instruments to the files and sources of the set. `live_devices` then answers the instrument, the
effects in order, lanes in units of `catalog`, sidechains, the plugins it met with their place, and two lists of sentences:
what changed and what was left out. All devices have the id 0; the caller numbers them. `LiveDevices.key` gives the key that a
note plays now, because pads of a drum rack outside our sixteen keys move to free ones.

- The reader keeps every setting of Live's own devices by its name in the file, with the range written beside it and its
  automation. The range tells the unit: a level whose range goes below 0 is in decibels, any other is a plain factor. A macro
  can narrow or turn round that range, so a setting whose unit is known does not ask it. A
  setting without a value in the set keeps our default, and the report says so.
- `Strip.macros` lists the macros of a strip's racks, and `Param.by` names the one that moves a setting. `keep_macros` in
  `app/live_devices.blood` keeps a macro if every setting that it moves has a place here (`RackMacro.settings`). The others
  leave their values and automation on the settings.
- A change of level that one of ours cannot make is an equaliser with a low and a high shelf at one place, which is flat.
- `ableton.Zone` says how a Simpler plays: its filter, loop, voice and glide, and for a warped one the map of the stretched
  recording, which `add_live_recordings` adds as a source of its own. If all its notes play one key, their pitch goes into that
  recording, since another key of our sampler also changes the speed. Slices are zones on the keys from 36 up, and `kit_of`
  gives them the drum machine.
- An equaliser of Live takes as many of ours as its bands need. A cut of 48 dB per octave is four bands.
- A line of automation that our units bend, such as a factor in decibels, is cut into eight.

Live's Scale becomes ours, also from a rack with one chain. It holds a key to play for each of the twelve from its base up, so it
gets the name of a scale if the map is the same, and is a map of its own otherwise. Arpeggiator, Chord, Pitch, Random, Velocity and Note Length become ours of the same kind. Times
in milliseconds become beats at the tempo of the set. The report names a style that is only close, settings that ours do not
have and the MIDI effects that are left out.

### Plugins of a set

`ableton.Device.plugin` keeps the type, id, name, maker and settings of a VST2 or VST3 plugin, and whether it is an instrument.
Live writes settings as hexadecimal text and a class id as four signed numbers. All settings together may be 40 MiB of base64, 31 MB as bytes; what is
damaged or beyond that is left out, and the report says which.

`live_devices` lists the plugins of a strip with their place, and `Builder.plugins_of` (`app/live_song.blood`) puts them there:

- A VST3 effect has its class id. It stays switched on when this computer does not have it, and plays once it does.
- A VST2 plugin becomes the one VST3 plugin that has its id inside its own (`565354` and the eight digits), or else the one of the
  same name, compared without case, punctuation, the maker in front and endings such as `x64`. Two that fit, or another maker, are
  no match: it stays as a switched-off place.
- The first plugin instrument that is on becomes the instrument of its track. If the companion runs and does not have it, our Synth
  plays the notes instead. Other instruments, and plugins in racks whose chains run side by side, are kept switched off among the effects
  (`Plugin.instrument`).

`app_plugin_names` says what this computer has. `conversions` of `app_live_needs` asks for the settings of VST2 plugins: once the
user has pressed Import, `convertPluginSettings` opens the VST3 version, gives it the VST2 settings with their id, reads
the VST3 settings back and hands them to `app_live_converted`. If that fails, the plugin starts at its usual settings, and the report says so.
If the set automates the plugin, `app_live_settings` then brings the names and values of the VST3 settings. The two versions number their settings
in different ways, so a lane goes only to the one setting that has the same name and stands at the same value (`same_setting`).

A session holds settings from 1,024 characters on once, for the project and all undo steps together (`session/settings.blood`). There
`state` is a key; `Session.settings` gives the text and `Session.whole_plugin` a plugin with its texts. Saved songs have the texts.

Since version 16 of the saved file, `session.Plugin` has `vst2`, `instrument`, `replacement` and `replacement_state`. For a VST2
plugin `id` and `state` stay the original ones; the companion gets the other two (`active_id`, `active_state`).

Since version 46, `Device.original` holds a plugin that this device stands in for: the plugin with its settings, whether it was
on, and the automation of its settings, which moves along when time is inserted or removed. `replace_plugins` puts it there and
gives the device the kind and the usual settings of the stand-in; the device keeps its id and its place, so a full chain is no
obstacle. `use_original` swaps them back. The track that the plugin listened to is in there too (`Original.key`, since version 52); a stand-in
that can follow a track takes it over. Replacing a stand-in keeps the first original. `Plugin.was_off` tells a plugin that was
off in Live from one that is off only because it cannot run here. An import puts a missing instrument behind our own one in the
same way. `app/missing_plugins.blood` groups the places by plugin id for the list, and remembers choices under that key.

## Importing audio, folders and video

Effect `65` opens the media folder input, separate from the Live set audio search. Effect `66` stops the current
batch. `app_notice` with a leading U+001F updates the progress line and Stop button. Sending just U+001F clears
them. Ordinary notices still use the status bar. A batch with skipped files or errors gets one scrollable report.

The page calls `gather` during the drop or picker event. It queues `decodeAll` with the other host jobs. The browser
decodes audio or a video's soundtrack. Identical sound with the same loop settings gets one sample ID per batch.
One-shots and loops with different tempos or keys get distinct IDs and can share the same stored audio. The host uses
the title and tempo when present and stores the audio before accepting the next file. Dropping up to four loose
files also calls `app_import_end` at the drop point for each. Choosing up to four
loose files places them at the marker or playhead. A folder or larger selection adds no clips. Stopping keeps
completed files and lets work already in progress finish. In a folder, projects, Live sets and MIDI files are named and skipped.
A loose project dropped on the app follows the Open file path, including the check for unsaved edits. A loose
Live set opens the Live importer. Loose MIDI files make note clips, and loose `.bloodtracks` and
`.bloodsounds` files open as before. A dropped folder or ZIP that holds an SF2 or SFZ instrument or a REAPER project opens that
(`openWhole` in `web/main.js`).
`web/main.js` connects the picker and drop events to `web/folders.js`.

## The video of the song

`Project.video` keeps the name, the size in bytes and the start of one video, not its pictures. The start is a beat, so it
moves with the bars when the tempo changes; undo covers it, and inserted or removed time moves it. `app_video` writes
`{name, size, at, place}` as JSON, with `at` in seconds, and `web/film.js` reads it after every change of the project.
`app_video_put(name, size)` adds or replaces the video at the same place, and removes it with an empty name.
`app_video_start(place)` moves it, to the start marker with an empty text, and `app_video_sound(sample)` puts its sound on a
new track. The session remembers the clip, track, recording and video file together. While the clip is whole and lies where the
video began, `move_video` takes it along in the same undo step. Since version 145, `video.sounds` saves those IDs.
Earlier files can trigger a warning by track name, but a name alone never moves music. Effect `80` (the command Video) shows or hides the window, or asks for a file if the song has none.
While `app_video_covers` is true, the preferences are open and the window waits. The guide lies over it.

A single loose video, dropped or chosen, becomes the video of the song if the browser can show it; otherwise only its sound
is imported. `web/video.js` follows each report of the engine, plus the output latency. `web/video-store.js` keeps the last
three files in a database of their own, by name and size, and only if at least as much room is left. Without the file the
window asks for it by name. A closed window and its place are settings of the browser.

For WebM, `film` is "opus". `web/webm.js` indexes picture blocks by their places in the file, even in open-ended clusters,
and writes them beside the Opus packets from `web/encode.js`, keeping the encoder delay and trimming the last packet.

For the arrangement, `app_video_strip` gives the rectangle, frame rate, current time, file start x, the start of a requested cut search (−1 when idle) and file seconds
at each 72-pixel boundary. A second video element reads thumbnails on idle callbacks. The page returns up to 8192 sorted
cut times in file seconds, and the end of the film as the last, through `app_video_cuts`. A completed search includes a prefix of −1 minus
the requested second so the app can distinguish a reply from a partial list. While the strip is hidden the export gives only 8 numbers, with a width of 0, so that the video
still follows the marker. The app maps them through the current
tempo and video start when drawing or snapping. Neither pictures nor cut times are saved in the song.
`web/film.js` keeps the frame rate of each video in this browser and brings it back with `app_video_rate`.

After another tempo the video begins on the same beat, and what belongs to a picture stays with it (`keep_with_film` in
`session/video.blood`): a name on a cut or between two sixteenths, and audio at its own speed whose recording began with the video.
Automation of an identified video sound track follows the pictures too. A line is split at the tempo changes in both maps.
When a tempo edit puts such a marker on a sixteenth, its optional `film` flag keeps it with the picture on the next edit,
even after a reload. Moving the marker by hand or changing the video clears the flag.

With `film` ("aac", "mp3" or "wav") in the export settings, the page puts the finished sound under the picture. `web/mp4.js` reads where the
samples of an MP4 or MOV file are, fragmented files included, and writes a new file from pieces of the old ones. A piece is a slice
of a `Blob`, so a large video never has to fit in memory. `web/film-export.js` takes the picture from the last sync sample before
the range and writes an edit list that skips the rest. A picture that is on screen at the start gets the start as its time,
because some players would otherwise move the edit to a whole picture and leave the sound behind. The sound comes from the
file that the export made anyway: AAC or MP3 goes into an MP4, uncompressed sound into a MOV. Firefox plays no uncompressed
sound in a video, so a browser that cannot make AAC gets MP3.

## Play waits

Until its plugins are open and its recordings are in the engine, a song sounds wrong. So the transport waits (`Model.start` in
`app/loading.blood`): with something left to load, Play, Continue and the Play of a controller only note where to start, and the
last `app_loading` starts the song. Pressed again it starts at once. Launcher cells, recording and the panels that play a
part of the song do not wait.

`web/song-loading.js` looks every 100 ms while something loads, and gives up what has not moved for 40 seconds. After half a second the app
shows a bar with what loads, and a quiet bar over the wave of each clip whose recording the engine does not have in full, also where Play does
not wait for it (`app/loading_look.blood`). A clip whose recording is not in storage says that it is missing. What counts:

- `pluginTracks.loading(from)`: the plugins of tracks that have no sound with them yet, or of long tracks not enough of it
  (`mayStart`). A change of a finished track does not count, nor do plugins that are missing, refused or crashed. Without a
  companion there are none.
- `audio.loading()`: the engine while it starts, and recordings of which something is missing that is heard in the first ten seconds after the
  start marker. That is sent first, and the rest of a long recording follows while the song plays. Should the song get to a place whose
  recording is not there for a quarter of a second or more, the page says so.
- The search for the companion of a page that was paired before, for two seconds at most.
- The plan that has what became ready last. It goes to the engine before Play does.

## Plugins on tracks

What is said here of VST3 plugins holds for CLAP plugins too: their ids begin with `434C4150`, which `plugin_format` tells from
those of VST3 classes. A VST3 effect is a device of kind `session.PLUGIN` in the chain of a track, group, return or the main track, all called
tracks here. A VST3 instrument is one in `Track.instrument` and comes first. The engine never sees it: the page processes the track ahead of playback with the [companion
app](design/companion.md) and gives the engine the result as a sample.

1. `web/plugin-tracks.js` compares `app_plugin_list` and `app_plugin_input` with what it has after every change. An engine
   of its own plays what goes into each plugin: the track alone, the members of a group, what is sent to a return, the whole
   song, or the result of the plugin before it as sample `FIRST_RENDER` (2^30). Sounds of plugins on other tracks are in it.
2. The first pass goes through the whole track. Then `app_plugin_sound` names the sample, with an id above 2^30, and
   `session` plans one clip of it in place of what reaches the track and its devices up to that plugin. Later devices, level, pan
   and sends stay live. Until then, and without a companion or a stored result, the track plays without its plugins.
   A track longer than about 20 s is announced after its first 10 s, counted from where the song starts. Once all tracks have
   theirs, the rest of all is processed together, first what is heard next, and `have` of a sound lists what is there. The song
   may start with 5 s ready, or with more if the rest is made too slowly to stay ahead. Elsewhere such a track is silent, or as it was before,
   until its turn comes. While another plugin is slow to open, finished first pieces go on by themselves.
3. After a change it starts again 10 ms after the playhead and writes over the same sample. Then it does the part before
   the playhead, and 10 s more in case an earlier sound rings on.
4. A change on one track goes on into the group, return and main track with plugins that it ends in. They are processed
   together, step by step, each after those that go into it. In the first pass each level waits for the one before, but the
   tracks of one level do not wait for each other. Up to four plugins open at a time.
5. While the user turns a knob, or moves a fader in front of a plugin, and the song plays, processing goes on without a
   new start, 30 ms ahead of the playhead, or up to 100 ms if sound arrives too late. So every step of the turn is
   heard. A second after the last step it runs ahead again. Half a second after the last turn of a knob the plugin's
   settings go into the project.

The plan of an instrument holds the notes of its track, which the engine ignores for want of an instrument, and its audio
clips. The page sends the notes along as key presses with silence for audio, and adds the clips to what comes back. After a
jump the instrument lets go of its keys and presses those that are down there. Any change of notes starts processing again
from the playhead. Keys played by hand take the way under "Playing by hand".

A cell of the launcher goes through the plugins of its track in the same way, one at a time and after the tracks:

- `app_plugin_cells` lists the cells on tracks with plugins, and `app_plugin_cell_input` gives the plan of what goes into each
  plugin: the cell alone, without automation, with the wheels of its own notes. One that repeats is in it twice, and the second cycle is kept, so its beginning
  has what rings on from its end.
- `app_plugin_cell_sound` names the sample of the cycle, which the plan then has in place of the cell's audio or notes. The
  devices before the last plugin are left out for the whole track, so each cell first gets a sound from an engine without
  the plugins. The one with them is written over it, and so is every later change. A cell that plays goes on meanwhile.
- With `ready` 0 the plugins are not in it yet, and the grid says **Not ready** (`cell_waits`).
- What plays or comes next is prepared first (`play` in `web/plugin-tracks.js`). All cells together take at most 256 MB. The
  others stay as they are until they are launched, and then take the room of those that do not play.
- A new length, and for notes also another tempo, needs a new sample. If the cell plays, it starts again. One that plays
  once is cut at its end, without its tail.
- Finished cells go into the store below, where copies of a cell share one result.

A lane of a plugin's setting goes to the companion with the audio it belongs to (`movesIn`): its value on the first and the
last frame of each block and the points between, with a jump on two neighbouring frames. So the first pass, a start in
the middle and an export all give the plugin the same values on the same frames. A changed lane starts processing again from the
playhead. When a lane goes, the plugin gets the settings of the project again. An older companion leaves lanes out; the page
says so and does not store the result.

The wheels of an instrument's clips are in `moves` too, as the settings `BEND`, `MODULATION` and `PRESSURE` of `web/played-stream.js`, and take the
same way. A wheel that the plugin has seen before gets its rest where the song no longer moves it (`movesOf`), because
plugins do not keep wheels among their settings.

A finished track plays from its sound, so its plugins get nothing while the song plays. While one of them shows its window, the
track goes through them again just ahead of the playhead (`watch`), only for the meters in that window: what comes out is
dropped. Other tracks may be processed meanwhile. If something changes on the track, what comes out is kept instead, and the track
is processed whole only once the song stops or the window is closed (`hold` and `catchUp`). At the same pace the page moves the
knobs in open windows to where the lanes have them at the playhead (`showLanes`).

What a hand does in a window goes to `app_plugin_turned`. If **Write** is on and the song plays, the app keeps the course at
the playhead, as for its own controls, and answers true. Until the hand lets go, `movesOf` gives the plugin the value of the hand in
place of the lane, and nothing is kept in the settings of the plugin. The release writes the lane before it returns, so the new lane
follows without a gap. A plugin that never says when a hand comes and goes has let go after half a second without a move.
While `app_plugin_stays` is true after a release, the plugin keeps the value of the hand; `sync` ends that once the song has stopped.

A plugin that has not opened after half a minute may be asking the user something. The others go on without it, and its track is processed
again once it is open. When another song takes the place of this one, `leave` closes all plugins, also those that are still opening.

A plugin with a second input can listen to a track. `Session.plugin_key_input` gives the plan of that track, before or after its
effects, with the results of the plugins in it, and with its and our track delay. An engine of its own plays it (`stage.side`), started earlier
by the delay of the effects there, so both sounds reach the plugin on the frame they have in the song. The level of a track is the number
of tracks that must be done before it, by routes and by what plugins listen to, so the other track is always ready first. A change
in it makes only the plugins work again that hear it. For live keys and buses, outlets 18–33 provide the same render block before
(place 3) or after effects (4). The final argument of bl_outlet identifies the receiving device, 0 for live keys.
The worklet transfers the two channels for each listener to the bridge, which inserts them before notes and moves in
an ordinary type 5 message. A prepared cell has its own side engine for the rendered cycles. Nothing is stored
while the companion is too old for it. A compressor of ours in front of a plugin hears its track too.

Where the tempo or the signature of the song changes, the page sends the clock along (`web/plugin-clock.js`), in all these ways, and
starts again after a change of it. See "The clock" in [companion.md](design/companion.md).

The delay of a plugin and of the effects before it is taken out, and a sound that stands in for what reaches a track
comes as late as that would. What rings on for more than 10 s after the last clip is cut. The result of a track is in
memory twice, at 23 MB a minute each at 48 kHz. A plugin on the main track also needs a second copy of all audio in the
song.

`web/render-store.js` keeps results in IndexedDB, up to 1 GB, by a digest of all that went into them: the plans, the audio,
the plugins and their settings. Without the companion a track plays the stored result that fits. Once such a track is
changed, it plays without its plugins until the companion runs. The cache gives way under storage pressure, except for the songs that a tab
has open: each result lists the song and track that it is for, and the locks of the songs tell which are open. The keys of what went stay in
the settings (`removedSounds`). A track without a stored result asks for its key there, and `lacking` tells the page to say so. Optionally, format-1 archives
carry a separate `plugins/index.json` and numbered FLAC files. Old readers check their CRCs and skip them.
The imported records stay with the receiving song. The portable key uses the source audio and plans with
local ids remapped so adding tracks can still match. Only missing plugins use this copy.

## Hardware synths

An instrument of kind `catalog.HARDWARE` (111) stands for a device outside the computer. It is not in `catalog.INSTRUMENTS` and never
in a plan, so its track is silent in the engine and in every export. `Device.outlet` (saved-file version 45) holds the name of the MIDI output
and the names of the controllers; channel, bank, program, delay and the controllers are ordinary settings. Only the values of the
controllers, bank, fine bank and program take lanes, and nothing on it takes a motion, because motions are worked out in the engine.
Since version 105 the outlet also has names for programs, each for one bank or, with −1 and −1, for every bank.
A lane of a bank or program holds each value until the next point: `edit_lane` writes a jump at each point, so all code that reads
lanes sees steps (`held_until_next` in `session/hardware_programs.blood`).

`app_hardware` writes all that goes out as JSON: for each such track its settings, whether it is heard, its notes, wheels and lanes in seconds of the
song, and its launcher cells in beats. In `moves`, `what` is 0 for the bend, 1 for the modulation, 2 to 9 for the controllers, 10 for the pressure
and 11 to 13 for bank, fine bank and program.
The notes have been through the effects on notes, and those that play by chance are thrown once, as
for plugins. `web/midi-out.js` reads it after each edit, at most every 100 ms while the song plays.

Every report of the engine carries the audio clock's time of its position. With `getOutputTimestamp` that becomes the time at which the
position is heard, and every message gets such a time, less the delay of the device. Messages go out 90 ms ahead. The host works through the song by
itself, loops and launches included, and compares each report with where it is: up to 30 ms are taken as drift between the clocks and made good
bit by bit, and more is a jump.

Bank, fine bank and program go out in this order when a song opens, at Play and at each change in the song, 20 ms before the notes
at that place. If a jump leaves another program waiting in the queue of the output, the right one is sent once more behind it.

A jump, a stop, a mute, another output and the end of the page end every note that was sent. Messages that wait in the queue of an output cannot be taken back in every browser,
so each such key is ended now, once more after the last message, and again 150 ms later in case the MIDI clock cleared the queue. So after a stop,
notes already on their way still sound for up to 90 ms.

Host requests: 213 finds the outputs, which may ask the user, 214 ends all notes, 320 sends the program and all
values of a track again, and 321 asks for a text file with names of programs, which comes through `app_programs_open`. `app_midi_outputs` tells the app the names.

## MIDI clock and following

`web/midi-sync.js` sends the clock and follows one, `web/timecode.js` does so for timecode, and `web/sync-panel.js` connects them. Some browsers,
Chromium among them, cannot take back what was sent ahead (`MIDIOutput.clear`). There the clock goes out only 40 ms further ahead than the page
lately took between two updates, at most 100 ms, and whatever changes comes behind the last message that is on its way.
The reports of the engine and the clock of the sound move in steps, so the sender takes in differences of up to 60 ms slowly and calls only a larger
one a jump. Links to devices are made anew only when a chosen one comes or goes; one that is away stays in the lists that `app_sync` gets.

While `app_sync` says `leads`, `Session.set_led` leaves the loop out of the plan and of all that asks `Session.loops`. The project keeps it, so neither
undo nor the saved song hears of it. A person who sets or switches the loop has it until the song is led anew.

## Keys below an instrument

`app/panel_keys.blood` draws two octaves below every instrument. They take `panel_keys_h`: 56 pixels, or 0 while they are switched
off or the window is too low for them and a panel of the usual height. That is part of `dock_h` like the macros, never of
`editor_h`, so `section_room` does not depend on them. A new `Model` has them off; the page switches them on, unless the person switched them off.

The key that the pointer holds comes from the press itself (`panel_key`), so it is gone once the press has ended, the pointer has left
the keys or the panel is closed. Host request 234 tells each change: arg is the pitch times 128 plus the velocity, or −1 for none.
`web/live-play.js` plays it as a note played by hand, from the source `panel`, so it is recorded and goes through effects on notes. It also
ends the key when the window loses the focus or is hidden, and then waits for a new press.

## Windows of the instruments

**Window** in the title of an instrument opens its face: a larger, drawn front that floats over the song (`web/face-window.js`) or, with
**Own window**, is a window of the system, for a second screen. Both show `web/face.html`.

- **One app, two surfaces.** `web/face.js` draws a second `ui.web.Surface` of the same `app.wasm` with the same `Model` (`app/face.blood`). So a
  knob there is a knob of the song, with undo, automation, macros, typing and the screen reader. Nothing is copied or sent.
- **In front.** `app_face_front` puts the window in the place of the page for the calls that follow, and `facing` in `web/face-window.js` calls it
  around each of them. It swaps what a surface has of its own: size, open panel, menu, what is under the pointer, drag, typing and focus. A new field of
  `Model` of that kind belongs in `Face` too. `m.face.front` says who is in front.
- **Waking.** After a message, or when `m.stale` was set, the surface behind is drawn again with its next frame (`tell_other`, `app_face_waits`).
  The two surfaces consume their own redraw flags independently. Only the page moves the clock.
  A detached face drains edits through the song's `update(true)`, which sends the changed plan without waiting for the
  main page's animation frames. A retired frame cannot close a newer surface.
- **Header and keys.** `app_face_selected` follows the chosen instrument unless pinned. With the face in front,
  `app_face_info` gives the device, kind, track and names and `app_face_action` runs Browse (list, previous or next)
  or Escape. The pointer keyboard uses `livePlay.press` with the face track while held. `app_face_key` sets and
  clears that track in `Model.live_track` so note effects, layers and finger mode follow it too. Played notes light its keys.
  Geometry and the keys choice stay in `bloodline-face` by instrument kind. The page closes the face on song changes.
  The window takes the computer keys after a click in it, so `livePlay.listen` plays those too, as in the page.
- **A face** is `app/face_….blood`: `X_FACE`, the size it is drawn for, and `draw_x_face`. The page scales the whole of it, so places are fixed
  numbers. `app/face_kick.blood` is the example. An instrument without one gets all its settings as knobs. A face has its own colours in every
  theme: the colours of the theme are not applied in the window. Texts need 4.5 to 1 against their ground, as everywhere.
- **Parts.** `picture_knob` is a knob from pictures, `picture` any picture; `knob`, `envelope_box`, `filter_box`, `choice_row` and `picture_handle`
  of the panels work too. `at_place` puts a part somewhere.
  `app/face_parts.blood` has `picture_fader`, `picture_switch` and `lamp` from the pictures, and, drawn, `picture_choice`, `face_screen` and
  `face_level_meter`.
- **Pictures** lie in `web/art/`, each a strip with its pictures below each other, whose number the name ends with. A text that begins with U+0003 draws one
  (`web/blood-ui/pictures.js`), in the order of texts, so above every rectangle and line of its layer. `art/README.md` says how to render them.
- **Drip Synth** has the front of the original. `drip/front.blood` paints it into pixels and says which places changed; `app_face_drip` moves it on
  and `app_face_drip_pixels` copies a place, which `web/face-drip.js` puts on a canvas below the surface. The controls over it are
  those of `app/face_drip.blood` and show nothing themselves. It runs only while something moves. The look (`app_face_drip_look`) is that of the
  person, in `bloodline-drip-look`.
- Host request `470` opens the window with the instrument or effect as its argument.
- **Effects** have one front for all of them, `app/face_effect.blood`: the picture, **On**, the sounds, two meters and the settings in groups, from
  the cards, tabs, switches and meters of PoraUI in our colours (`app/pora_theme.blood`). Unlike the front of an instrument it takes
  the colours of the theme (`Model.repaints`). There are no keys, and the window stays on its effect when another track is chosen. The engine measures
  the effect in the window before that of the panel (`check_watch`). Effects on notes have no picture and no meters.
- **A new picture of an effect** is `app/…_show.blood` with `draw_…_show(mut v, m, x, w, h)`: enter it as one line in `draw_effect_show`.

## Parts of an instrument's panel

`app/instrument_parts.blood` has what the panels of the instruments share; `draw_strings` there is the example, and `app/breath_views.blood` has two more. Pass each part `m.heard(x)`.

- `draw_sections(v, m, d, all, body)` draws titled boxes, each a title and `section_w(width inside)`, and calls `body` with their numbers. They
  break into pages where the window ends. Give `m.section_count(all)` to `pages` in `draw_instrument`, for **Earlier** and **More**.
- `m.section_room()` is the height inside a section: 150 pixels in a low window, which is two rows of knobs, and more when the panel is taller.
- `knob_row` puts knobs side by side, `knob` draws one. The thick arc is the value as set, the thin one what automation or a motion makes of it.
- `envelope_box` takes the places of up to four settings. Its corners come from `envelope_line` and its shape from `envelope_height`: a straight
  attack, then falls that are fast at first. Only Granular falls evenly, as its engine does.
- `app/newer_views.blood` has the panels of Harmonics, Transitions, Phase synth, Drone, Accordion and Chip: a new one needs a line in
  `newer_sections` and in `draw_newer`. Their pictures repeat formulas of `synth/`, and the tests compare them with what the engine
  plays: change both together. `app/side_envelopes.blood` has the three shapes of the Phase synth.
- `newer_columns` shows whole numbers beside each other, such as the drawn wave of Chip. A drag draws across them with `Grab.Columns`.
- `filter_box` shows a filter and needs a knob or slider for each of its settings beside it.
- `wave_box` is a picture of numbers. `choice_row` has two to six choices, with words or a small wave for each.
- `app/kick_maker.blood` is the panel of the Kick maker. `catalog/kick_maker.blood` has the functions of both curves, for the engine and the picture.
  **To Sampler…** is a render with effect `181` whose `Rendering.kick` holds the settings: the plan is one hit in a song of its own, and `finish_kick` places the recording.
- `app/synth_view.blood` is the panel of the Synth. It puts the sections on two lines in a tall panel, and its waves repeat the formulas of
  `add_wave` in `synth/analog.blood`: change both together.
- Every control goes through `Area.Handle`, which names what it changes sideways and upwards, and from there through `write_setting`.
- A picture's handle is for the pointer only, so the same setting needs a `knob` or a `readout`, which have the keyboard and the name for a screen reader.
- The Sampler and Granular draw their recording with one function, in `app/sampler_view.blood`: from the kept peaks, or from the audio when at most
  131,072 frames show. The app has no audio of its own, so it asks the host for a piece with request 280, for a close look and for the zero
  crossings beside a handle (at most 12,288 frames). `app_sample_wanted` says which; `app_sample_lent` takes it and refuses any other.
- The panel is 250 to 480 pixels high (`Model.instrument_room`). The host keeps the height; the song does not have it.
- `app/drum_view.blood` is the drum machine: the pads in place of the column on the left (`Model.column_w` is its width), then the chosen
  pad, its layers and a page with all pads. A file from the computer passes `import_on_pad` in `import_end` before it can become a
  clip; the files of one drop come with the same point, so the later ones go to the pads after the first. A pad plays by host request
  `193`. `lit_pads` finds which ones sound from the notes of the song, not from the engine, so it knows nothing of chance.
- `app/wavetable_view.blood` keeps the place of every control in `wave_spots`, so that a source dragged from the strip (`Area.Source`) finds the one
  under the pointer. Names, groups and harmonics of the tables come from `catalog/wave_tables.blood`. A new table in `synth/` needs a line and its
  harmonics there; without them it is listed by its number and has no picture. A test in `engine/` compares picture and sound.
- `app/vector_view.blood` is the panel of Four sounds, drawn through `newer_sections`. The path of a written note counts from the start of the song or of
  the note (`Instrument.path_from`), at the tempo with which the plan starts, as motions that begin with each note do. `synth/vector.blood`
  makes the four waves equally strong and evens out what is in tune among them, so that the mix is as loud everywhere.
- `synth/string_section.blood` works out at most four players of a note. The others are three echoes of the whole instrument that wander, so
  their cost does not grow with the notes. The bodies belong to the four groups, one lane each. Keys 12 to 15 choose the way of playing through
  `Instrument.is_switch`, like the playing styles of a sampled instrument, so a song that starts in the middle finds the right one.
- `app/patchwork.blood` is the panel of Patchwork, also through `newer_sections`. `Area.Cable` is a socket: 1 to 20 give something, numbered as in the
  saved cables, and those from 32 on take something, three for each box. While a cable is dragged the song already has it, so it is heard at once.
- `app/fm_view.blood` draws the FM synth. For the wave and the overtones it plays `audio.FmVoice`, the voice of the engine, with every
  operator at its full level, and only when a ratio, a level, the feedback or the order changed. Its test compares them with `synth`.
- Colours come from `app/theme.blood`. A new page of an instrument needs a line in `tools/page_check/panels.mjs`; see `morePages` there.

## Patchwork

`catalog/patchwork.blood` says what each kind of box has: its knobs with their ranges, its sockets, and the sounds. A knob is saved as its way from 0 to 1,
so a setting keeps one range whatever its box is. A cable is the number of what it comes from: 1 to 16 for a box, 17 to 20 for the height of the
key, its strength, the wheel and the pressure. On a cable, 1 is full level for a sound, four octaves for a pitch and six for a cutoff.

`synth/patchwork.blood` works out one box after the other for eight frames. `catalog.patch_order` puts each box behind those it hears. A loop is opened
at its lowest box: the cables that lead back there bring what their box gave one step earlier, which is 8 frames at 44.1 and 48 kHz and as long
at higher rates. All others have no delay. Each box stays within a fixed level and nothing that is not finite gets past one, so no loop can run away; the
sum of all voices bends from 0.7 on and never passes full level. A cable, a kind or a choice that changes fades out for 5 ms, changes, and fades in.
All memory, also that of the four delays of each voice, is made with the instrument.

A file whose numbers are no patch (`catalog.is_patch`) opens with an empty one, and `Session.emptied_patches` names the tracks for the message.

## Freezing and bouncing

A frozen track plays a render of itself, named in `Track.frozen` with its first second and the tempo it was made at. The
track keeps its clips, instrument, devices and lanes, so unfreezing brings back exactly what was there.

1. `freeze`, `flatten` and `bounce` in `session/freeze.blood` share one input: `render_input` is a plan of the track alone,
   with its devices and their automation, but without its own level, pan, sends, group, solo or mute. Those stay live. A part
   is the whole track, chosen clips or a range of time.
2. The app checks the request, keeps a copy of the track and asks the host with effect `181`. `app_render_request` returns a
   JSON list of the parts (`name`, `start` and `end` in seconds) and `app_render_input(handle, place, …)` the plan of each.
3. `web/freeze.js` gives them to `web/render-worker.js`, which plays the plan with an engine of its own, as an export does.
   The tail goes on until it is quieter than -100 dB, and at most 30 s. The results become samples of the project.
4. `app_render_done` takes the sample ids and changes the song in one undo step. It returns 1 when done, 2 while a drag must
   end first, and 0 when the track has changed since the request, after which the host removes the samples.

- `write_plan` plans one clip of the render in place of the track's clips, notes and devices. Freezing a group freezes each
  ordinary track in it; the effects of the group stay live.
- A render belongs to a tempo. At another one the track plays live and stays locked, and the render is used again when the
  tempo comes back. The menu offers to freeze it again.
- `finish` refuses an edit of what is in a render: clips, instrument, devices and their lanes. `take_refusal` tells the app
  to say so. `ripple` unfreezes the tracks it changes instead.
- Cells of the clip launcher are not in a render: they stay on a frozen track and may be edited. For the engine they need the
  instrument and effects, so `Session.wake` has the plan treat such a track as if it were not frozen, without a change of the
  project. The app wakes a track when a launch is asked for, before the engine gets it, and until the engine reports that it plays
  the song again; after a Stop its effects ring out. When a row that follows another may come by itself, all frozen tracks with
  cells are awake while anything is launched. `flatten` leaves cells with their devices and puts the audio on a new track below.
- The tracks that an effect follows, and those they follow in turn, are in the plan too, inside a group at level 0: they
  reach the effect but never the render. `key_song` picks them, with the level only of those on their way into a followed
  group or return. The host cuts the render where the part itself has ended and rung out.
- `Frozen.key` is a number for all that can be heard of the followed tracks. `finish` compares it after every edit. Once it
  differs, `Frozen.outdated` has the track play live and stay locked, as at another tempo, and the render comes back when the
  followed track sounds as before. Names, colours, ids, the order of tracks and freezing the followed track do not count.
- A track with VST3 plugins is rendered with the sound the companion made or the browser kept, and is refused without it.
  Frozen, it needs neither. Only the whole of such a track can be bounced.
- After the last clip an export plays on until the last point of an automation lane, at most 30 s, because automation stands
  still once the song stops.
- `freeze` and `unfreeze` name the render to `note_made`. Once neither the song nor a step of Undo or Redo holds it, the app removes it
  with the next change, so renders do not pile up. `flatten` takes it off that list, because then it stands for the track. Versions keep their own links to it.
- A frozen track has one clip in the plan, as long as its render rings on. So `clips_end_s` of the export's settings says where
  the song's own last clip ends, and an export or its stems end there or with the last sound above -100 dBFS, as without freezing.
  `songSpan` in `web/wav.js` gives the same end to the album, **Finish for release** and **Measure the song**.
- If the faders after a track turn it up (`most_gain` in `app/render.blood`), its render ends that much further below -100 dB. The volume of its
  groups, returns and the main track counts, also in their automation, but not the effects there.
- The loudness that these name is that of the file an export writes. A mix over full level is turned down for that by its peak. Only the metres
  show it as it plays.

## Sampled copies

**Make a sampled copy…** (`app/capture_instrument.blood`) plays the instrument of a track note by note and puts the recordings
in a sampled instrument on a new track. The song does not change until the last step.

1. The panel says how many notes there will be, how long it takes and how large it gets, or why it cannot start. Start keeps
   `Session.source_of` the track: a project with only that track, at one tempo, without its notes, automation, sends and
   level, and without its effects unless they were asked for. Then it asks the host with effect `268`.
2. `app_copy_request` gives the host the keys, the velocities, the lengths and one of three ways: `ours`, `plugin`, `outside`.
3. `web/capture-instrument.js` records. For `ours` and `plugin`, `app_copy_notes` writes notes into the kept project and
   `app_copy_input` returns its plan, which `web/capture-worker.js` plays with an engine of its own. For a plugin a second
   `createPluginTracks` runs with instances apart from those of the song; `app_copy_plugins`, `app_copy_state` and
   `app_copy_sound` are to it what `app_plugin_list`, `app_plugin_state` and `app_plugin_sound` are to the song. All notes of a
   key are one render there. A plugin that does not answer within 30 s, or 120 s while it opens, ends the copy.
4. For `outside` it plays up to three keys first and takes the middle of their delays. Each note is then recorded through the
   open input and cut where it begins, or at the measured delay if no clear beginning is found near it. A note of which the
   recorder lost a part is recorded again, at most twice.
5. Each key gets one short note more. How it falls after it is let go, against the long note of the same key, gives the release
   of the zone; how loud neighbouring velocities are gives how far its level follows velocity.
6. What lies below -100 dB at the end is cut, for a synth on the desk what lies below the noise of the input. The recordings become samples
   and `app_copy_done` takes them all: it doubles the track, exchanges the instrument, removes the effects that are in the
   recordings and mutes the original, in one undo step. It returns 1 when done, 2 while a drag or a take must end first, and 0
   when they are of no use; the host then removes the samples, as it does after a stop.

## Guitar Pro files

`guitarpro/` reads `.gp3`, `.gp4`, `.gp5` and `.gpx`, whose container `container.blood` unpacks, and the `score.gpif` that `web/guitar-pro.js` takes out of a `.gp` file. Both readers make
the same `Score`, the song as it is written. `write_out` writes its repeats, jumps, trills and swing out and gives a `midi.Song`, so `app/guitarpro_import.blood`
shares tracks, instruments, mixer, tempos and named parts with MIDI files (`place_song`). A track has one wheel for all strings.

## Sounds of a DX7

`sysex/` reads the messages of a `.syx` file into voices with all numbers in range. `app/fm_voices.blood` makes a device for our
FM synth from each: it weighs every operator by what it adds to the sound, takes the best of our four ways to join four of them, and
lists what is left out. A voice with tremolo, a pitch envelope or levels over the keyboard that the FM synth cannot follow
(`needs_six`) becomes a device of Six operators instead, with all its numbers. `app/fm_banks.blood` shows them in the state of an open file of own sounds (`SoundOffer`), so listening and
keeping go the same way. The page has no recordings to hold for it (`offered` in `web/my-sounds.js`).

## MIDI files

`app/midi.blood` joins `midi/`, which reads and writes the files, to the note clips of `session`.

- Every part with notes becomes a track with a synth, or the drum machine for channel 10, and one clip in whole bars, at −6 dB. A
  project without clips takes over all tempos and meters. Otherwise the notes follow the song's tempo. All of it is one undo
  step, and the status bar lists what was left out: tempo changes of such a second file, other controllers and so on.
- `app/import_time.blood` fits tempos and signatures from MIDI files and Live sets into a song: more than `MAX_CHANGES` are
  drawn together, and slides under clips that follow the tempo become steps with every beat within 5 ms.
- The drum machine has the keys 36 to 51. The second kick, crash and ride of General MIDI go to the first ones; other drums
  keep their note but are silent.
- `midi/words.blood` finds the words, in lyric events or in text events that are marked as words, and `Song.word_lines` joins the syllables to
  lines with a time for each syllable. `Song.lyrics` has the syllables of one singer, and `Song.singers` those of everyone if several tracks have
  different words. A track is UTF-8 if all its bytes together are, else Shift-JIS (`midi/shift_jis.blood`) if they fit and have kana, else
  Latin-1 with the letters of Windows. `app/midi_words.blood` makes the lines the lyrics of the song, asks first if it has some, and exports
  those that have a time, with one lyric event for each word that has one.
- An export holds the notes as they are heard: cut at the end of their clip and without muted notes. Drum machines use
  channel 10 and the other tracks share the remaining 15.
- `app/midi_fingers.blood` reads and writes MPE: a source track that begins with the announcement of a zone (registered parameter 6) and has
  a channel for each finger. `midi.Track.joined` says that a channel shares the source track of the one before. A file without the
  announcement comes in as a part for each channel. Tracks with curves of notes are written that way, with 15 channels.
- `midi/` takes 200,000 events, so a file holds just under 100,000 notes, half of what a project may have.

`app/midi_wheels.blood` reads controller 64 as longer notes, not for drums, and bends, controller 1 and the pressure of the channel as wheels. A file's own
bend range (registered parameter 0) becomes that of the track, in whole semitones up to 24, and what goes beyond is cut and named. Export writes the range
of the track before its bends, controller 1 and pressure; notes have their full length, so it writes no pedal.

## Settings

Settings belong to the person and this browser, not to the project: they are not saved with it and are not undo steps.
`web/settings.js` keeps them in `localStorage`, and the app only shows them. The preferences panel is
`app/preferences.blood`. `web/output.js` sends the sound to the chosen device, found by its id or else by its name; while
it is missing, the default output is used and the choice is kept. `web/plugins.js` keeps the connection to the
[companion app](design/companion.md) and its key. It first connects when the Plugins page is opened, because a browser may
ask the user for permission then. While the companion is not running it looks again every three seconds.

### An ASIO driver

`web/sound-driver.js` keeps the choice in the setting `soundDriver`, with the rate, buffer and outputs that worked last. When the companion
connects, it asks the driver what it offers over the first connection, closes it there and calls `audio.useDriver`. A driver that comes back while the song
plays waits for a click. `driverNeeds` is the only place with the sentences about what is missing.

### The second output

`engine/second.blood` takes what is marked out of a track after its effects, before its fader and sends, and brings it to the second
output in the frame in which Main would have it. A marked cell takes its track there while it plays. The track changes sides on one
frame, and only its last value from before dies away where it was. When another source follows a marked cell, that cell ends and
the instrument and effects of the track are emptied, so none of it is ever in Main. The engine is told only while
a second output is chosen; without one there is a check for each track. With a marked track nothing stands in for
groups and Main, as when a cell plays. For the engine a marked group is itself and all tracks in it (`Model.set_apart`), so nothing of
them reaches a return; they pass by the effects and the fader of the group. The marks are in the app, not in the project or the plan, so frozen tracks and undo do
not know them. An export mutes the marked tracks in its own plan (`withoutTracks`), and refuses if a plugin on a bus already has them.

`web/listen-first.js` keeps the marks in `localStorage` under `bloodline.listen-first:` and the number of the song, as
`{ marks, second }`, written with each change. The page gives them back when a song opens, and `enginePlan` tells the engine the marks right
before each plan, so none is heard without them; what lost its mark follows after the plan. If the settings lost the second output,
`second` brings it back; `null` in the setting says that a person chose none. While the marks of a song can't be read, a clock or timecode
from outside can't start it until a person presses Play.

The worklet gives it as a third output. `web/second-output.js` connects that to other channels of the same context, in the same block as
Main, or sends it to an AudioContext on another device. There `ClockFollower` plays it 40 ms later, bends its speed by at most 0.2%
to keep that distance, and fades where sound is missing. While the chosen output is not there, Main still goes without what is marked, so
nothing comes out of the wrong speakers.

### What is new

Whatever a person can newly do gets an entry in `docs/guide/new.md`, first in the group that says what it is for: a bold
sentence, how to try it, and a button `[Name of the command](app)` where the search has one. `web/help.js` compares the bold
sentences with those in the setting `news`, which holds what was there when the person last read or closed the line. On a first visit all of them are
stored and nothing is told. `app/news.blood` shows the line in the status bar.

The page itself marks the entries that are not in the setting `newsRead`, compared in the same way. That one holds what was there when the
person last reached the end of the page or pressed **Mark all as seen**; it begins as a copy of `news`, or with everything.

### What a control does

Every setting of a device has a sentence or two in `catalog/explain.blood`; a test names those that lack one. The texts of the
mixer and the clip are in `app/explain.blood`. While **Explain** is on, the status bar shows the text of the control under the
pointer or the keyboard, and the control has it as its description. The bar is two lines high while the effects, an instrument,
the mixer or a clip is open, so that nothing moves with the pointer. A new button gets its text with `teach`, and one in
the title of a panel with `teach_title` (`app/explain_title.blood`), which adds the keys that its command has now. The tests list the
other controls that still say nothing; these lists may only get shorter. The host keeps the choice in the setting `explain`; it is on
until somebody turns it off.

Some settings do nothing until another one has a certain value: the vowel while it moves by itself, the rate of an LFO that
follows the song. `catalog/waits.blood` has a table of them. Such a control is paler but can still be moved, its automation,
motions and macros stay, and the explanation begins with the reason: "Does nothing while Movement is In time." If the song moves
the other setting, nothing is paler. `engine/waits_tests.blood` renders every line of the table: with the condition not met both
values sound the same to the last bit, with it met they differ. A new effect or instrument adds its lines there. A setting that
needs this or that is left out, because the table knows only "and".

### Themes and size

The app draws in the light colours of `app/theme.blood` and nothing in it asks for the theme. When a frame is read by the
host, `app/themes.blood` looks every colour up by its light value and puts in that of the dark or high contrast theme; the
light theme with the usual track colours skips this. Areas and text have a table each, because white is paper in one and writing on a strong colour in the
other. The clip, note and song map colours are mixed from the track colour, so `Repaint.of` mixes them for each theme.

- A new colour goes in `app/theme.blood` with a light value nothing else has, and gets a row in `SHADES`, and in `INKS` if
  text in it needs another one. `web/appearance.test.mjs` fails for a colour anywhere else in `app/`, or without a row.
- `ON` and `RED` are grounds for white text and too dark for a mark on black. Bars, lines and marks use `LINK` and `SIGNAL`, a
  chosen row has an edge (`chosen_edge`), a chosen stretch a line at each end (`picked_span`), and a held key `KEY_DOWN` where it
  may be black. Text on these is `ON_LINK`. `app/themes_tests.blood` calculates the contrast in all themes.
- `web/style.css` holds the few colours the page needs as variables, for each theme. The same test compares them.
  So do `player/style.css`, which follows the choice made in the app, and the page of `web/listening-page.js`, which follows the
  computer of whoever listens.
- Tracks have a second set of colours (`APART_LIGHT`, `APART_DARK`, `APART_CONTRAST`) whose neighbours differ in brightness too.
  It is a choice of the person and browser: `Repaint` puts it in, so songs and exported files keep the palette index and the usual colours.
- A state that only a colour shows also gets a shape, a letter or a line, such as `moved_bar`, `limit_line` and `peak_mark`.
  `web/appearance.test.mjs` calculates how far apart colours that belong together are with each kind of colour blindness.
- A colour that is in no table, such as one halfway through a fade, has its lightness turned around.

`web/appearance.js` keeps the choice, follows the computer's theme if that is chosen, and sets `data-theme` and `--size` on
the page. It also resolves the motion choice against `prefers-reduced-motion`, setting `data-motion` and passing the choice
and the resolved `calm` flag to `app_appearance`. The size scales `#surface` with CSS: the app sees a smaller or larger window, and the canvases keep one pixel for
each of the screen's. Coordinates of the mouse on the surface have to be divided by that scale.

### Tuner

The project menu asks `web/tuner-panel.js` to open a browser dialog. Only the open dialog requests
the microphone. Its source feeds the analyser in `web/tuner.js` on the existing audio context, with no
connection to the speakers, recorder, sample store or offline mix. Closing the dialog stops its tracks,
including any granted after closure. The instrument and A4 reference use the same browser settings
store as the output device. Pitch readings never enter the project.

For Sing along, the tuner request carries a track id plus one. `web/sing-pitch.js` reads `app_sing_guides`
and asks the melody worker for the selected audio clip only. It timestamps each 40 ms window at its centre,
subtracts the recording delay and compares it with the guide on the song clock. After playback,
`app_sing_practise` opens a temporary four-beat practice loop without changing the selection.

## Host glue

`web/blood-ui/` is a copy of `pkg/ui/web/js` from Blood 0.0.30 with a small, marked patch, because the original keeps its
wasm instance private. Its `start` takes and returns:

```js
const ui = await start({ wasmUrl: './app.wasm', onFrame })   // onFrame() runs after every UI step
ui.exports; ui.handle        // the app.wasm instance and its surface handle, for the app_* calls
ui.wake()                    // step and draw again on the next animation frame
```

`web/main.js` owns everything else: in `onFrame` it drains `app_effect`, and when `app_revision` changes it posts
the latest plan to the worklet and autosaves. The host passes the last posted `material` to `app_plan`.
For the first plan on a new port, export or recovery after code 11 it passes 0 to get a whole plan.
After each whole plan it waits 1 ms per 2,000 words, keeping only the newest change. A repeated refusal of the
same stale material triggers just one whole plan. A rejected whole plan is reported to the user.
`web/worklet.js` runs `engine.wasm` and posts position and meters back about 30
times a second. While the loudness panel is
open the reports carry `measured` too; the page sends `{ type: 'measure', action }` with the argument of effect 14. "Measure
the song" exports to memory and measures those bytes on the main thread. Audio data is copied to the worklet in small chunks so loading a file does not interrupt playback.
`web/uploads.js` chooses the next chunk: always from the sample that the playhead reaches first, so Play starts with what is there. Forward timeline PCM
over five minutes at the output rate uses 262,144-frame pieces. Transport reports, seeks and loop changes refresh the
window even without a new plan. The uploader targets 64 MiB across these recordings. Playing pieces have first claim
on that space across all recordings, then lookahead, the loop and other clip starts. Sources used by cells (including
row-tempo variants) or devices, processed samples, more than two channels and FLAC without `frameSizes` are uploaded whole. `store.sampleRange`
reads only the FLAC blocks that hold a piece. A piece of a recording at another rate is converted by itself: `partNeeded` in `web/wav.js` starts it
where both rates share a frame, so it is, to the bit, that part of the whole recording converted.
An export reads such recordings in the same pieces (`web/render-pieces.js`). The page keeps them and answers the `part` questions of
`web/export-worker.js`. Every block waits for its pieces, and the export fails if `bl_sample_missed` says that one was not there. Stems, a page to
listen, the trial of Finer and other renders outside playback still take whole recordings. Of samples sent whole, the chunk that a clip plays first goes first. Of one that is needed soon, the first 30 seconds are read alone if
 that is less than half of it (`store.samplePart`), so that every long recording has a start before one is read whole. A file that was just
 opened gives them from memory. Nothing is compressed to FLAC meanwhile. About 128 MB of decoded samples wait on the page. A recording that no plan has used for 30
seconds is dropped from the audio thread at the next plan, so what was deleted does not pile up; undo has it read again.
The worklet lets go of a dropped sample only when nothing sounds with it any more, asking `bl_sample_release` ten times a second:
a cell whose recording was replaced finishes its round, and a deleted clip its fade. If the engine has no room for
a new sample, those go at once.
With the first plan the page also starts the engine, while the AudioContext is still suspended, so plan and samples are there before the first Play.
Only a gesture resumes the context.
An imported WAV or AIFF file of over five minutes never lies in memory whole. `web/long-import.js` has the worker decode pieces of 2^19 frames,
and `store.takeIn` stores each as it comes, staged for the song until it gets its id. The sample then has `read(at, count)` and no `channels`; the app
draws its waveform from storage. Stopping or a fault deletes the pieces, and so does the next page. Without room the file is decoded whole as before. The
preview of a file reads such a recording only when it is played.
Projects and decoded samples are kept in IndexedDB. Browsers end its writes when a page closes, so changes that are not in it
yet also go to `localStorage` at that moment (`store.leave`), for each song by itself, with its undo steps or the nearest of them under `bloodline.left-steps`, and the next page moves them to IndexedDB before it opens the song. Settings of plugins that IndexedDB
has, and that no waiting save lets go of, are left out of it; it is then under `bloodline.left-apart`, where older pages do not look.
`web/store.js` always writes raw 32-bit float audio immediately so saving
is never delayed. When the page is idle, `web/flac-storage.js` and `web/flac-storage-worker.js` compress exact 16-bit and
24-bit recordings with `bl_flac_*` (recording per-frame byte lengths via `bl_flac_take_sizes`), verify them back with the
full streaming MD5 decoder (`bl_flac_dec_*`; of recordings over about three minutes each piece is read, packed, decoded again and stored
by itself, without that checksum), and replace the stored entry in one atomic transaction only when every float32
bit matches and the FLAC data is smaller. Subsequent reads decode known-length frames directly with `bl_flac_fdec_*` (relying
on per-frame checksums without frame-boundary scanning or redundant MD5 hashing) across a bounded pool of idle-terminated
workers, while `web/uploads.js` reads upcoming samples ahead. Older FLAC entries without `frameSizes` fall
back to `bl_flac_dec_*`. Anything that cannot round-trip bit for bit stays raw; old raw entries remain readable and are
converted when idle.

### What is heavy?

Request 293 asks for the already measured engine load in meter reports (1 on, 0 off). No extra timer runs in the worklet.
The page sends `app_measured` kind 2 five values, each −1 while unknown. They are the fraction of real time spent rendering in
the last full second, the AudioContext underrun count since Play, and the three latest song positions in seconds where the
page saw that counter rise. It reads the counter at Play and Stop and while the panel is open.

On opening the panel or editing the song with it open, `web/load-worker.js` runs the plan’s built-in effects in isolation
with `process.wasm`, the current sample rate, tempo and settings. It takes the median of three batches of 32 stereo blocks
of 128 frames after setup on the same test signal. Identical settings share one result. Closing or editing terminates the previous worker. The page
sends `app_measured` kind 3 triples of device id low 16 bits, high 16 bits, and microseconds per block. Only a complete
set replaces the estimates from `catalog.effect_cost`. The comparison measures test input independently of live engine load.
It omits instruments, plugins, note effects, automation, sidechain routing, custom impulse responses and automatic shedding.

### Fingers and pens

One finger moves what is made to be moved and scrolls everywhere else. `web/blood-ui/touch.js` turns touch events into presses, scrolls,
zooms and menus. It knows nothing of the page, so its rules are tested as a table. `host.js` asks `app_pointer` what lies under a finger that
sets off, sends presses as those of the mouse and scrolls as wheel events, and adds the keys of `app_held` to each press. A pen always
presses, holds down piano keys as a finger does, and touches just after it count as the palm. A finger scrolls a dialog, except
on sliders and on what `describe_drawn` marks as a picture to draw on. `Model.reach` widens handles to `FINGER_PX` for fingers only.
Buttons keep their size: `aim` in `touch.js` moves the press of a finger to the nearest control whose 40 by 40 pixels it is in. What the finger
hit itself keeps it, but a control around smaller ones, such as a track header, gives way to them. A handle of the lanes or a note, where
`app_pointer` adds 8, never does. A slider that goes to the place that is pressed describes itself with `describe_placed`: `grip` puts the press of a
finger on its handle, so that it moves from where it stands. `app/fingers.blood` has the zones, the buttons in place of keys and the widths of a narrow window:
under `WIDE_W` the files fold and the headers narrow, and under `REDUCED_W` only the view for listening is left, with the
buttons for ideas of `app/idea.blood`. Use `Model.timeline_x`,
`heads_w` and `status_h` for places in the window, not the constants of the wide one.

### Large songs

`node tools/large_song.mjs` makes a song of 80 tracks in 8 groups, 4,000 clips, effects, sends and 100 automation lanes, always
the same for one `--seed`. It opens the song in headless Chrome or Chromium and prints how much work the page has for each frame
while it scrolls, zooms, drags and plays. `--dist folder` measures another build, `--only dragging,playing` some of the actions.
Compare two builds on the same quiet machine, in turns.
`node tools/opening.mjs` measures from the click until a song with long recordings can be seen and until Play sounds.
With `--notes` it measures the note editor with a clip of 20,000 notes instead, in a few seconds and without a browser.
With `--many` the song has instead as many effects as a project holds, on 123 tracks with three sends each, and 60 rows
in the launcher. It then measures the launcher, the mixer and a chain of 16 effects.

The page paints only what changed. `web/blood-ui/changes.js` compares each frame with the one before, item by item, so a panel
should leave the rest of its rectangles, texts and lines as they were when one thing in it moves. The page and what floats above
it are compared apart: opening a menu or moving through it paints nothing below it. `web/painting.test.mjs` counts the rows.
Kept pictures of texts were measured and left out: they were no faster than drawing the texts again.

While the timeline scrolls or zooms, too much changes for that. Then the page is compared in squares of 32 pixels, and what stands
beside the view is not painted. When it is still again, all of it is painted once more, because canvas rounds smooth edges a
little differently in a part. The hidden elements for the keyboard and screen readers follow when the view rests
(`web/blood-ui/settle.js`), except what has the focus, text fields and menus. Values that go on changing, as while
the song plays, follow four times a second. Copying the part that slid along was tried: without a
graphics card, the copy costs as much as painting it. Two costs matter then. The browser
copies every canvas on the page for each frame, also an empty one, so `web/blood-ui/render.js` hides those with nothing to show. And
a clip costs more than a short text or line, so only what reaches out of its box gets one.

`app/moving_zoom.blood` measures how long a picture takes while the timeline zooms. Over 40 ms, clips are drawn roughly until the zoom
has rested for 250 ms: wide columns in the waveforms, no short fade lines and no names in narrow clips. Then they are drawn exactly.

### Offline startup and updates

After the UI opens and the stored project has been read, `web/main.js` starts `startOffline` without
waiting for it. The app can still run online if registration is unavailable or refused. The production
worker caches the files listed by `tools/build.mjs` together, checking their hashes before installation.
The development server substitutes a worker that clears the site's caches and never handles fetches.

A waiting version gets one notice in the page. The Reload button sends request `147` to the host to switch workers. Other open
Bloodline tabs block that switch and the notice asks the user to close them and try again.
The host checks song playback, file preview, recording and pending or failed saves both at the click
and when the new controller takes over. If the app becomes busy during activation, the page stays put
until another click. A take blocks the switch until its audio is stored.

### What loads when

The build follows the imports of `web/main.js` (`scriptsOf` in `tools/build.mjs`) and announces every script of the first picture in the
page. A panel, an import or an export that the first picture does not need belongs behind `late` or `tool` from `web/late.js`, which load it with
the first call. The service worker stores all files on the first visit, so these work offline too, but for the
[instruments of blood-sound](#loaded-when-a-song-uses-them). The page holds the hashes of the
scripts that come later, so it never runs one of a newer version. What needs data of a browser event, such as dropped files, has to
take it before it waits for a script.

On the first visit the page shows how much of `app.wasm` has come. `web/app-module.js` counts the bytes against the size that the build
writes into the page. If the connection ends, or nothing comes for 20 seconds, the page says so and has a button to reload. Then the
engine is fetched, because Play needs it next, and only after it all other files, for use without a network.

Until those are stored, a part that is needed later may not arrive. Whatever loads one goes through `web/late.js`, so that the person reads
what to do instead of the browser's words: `arrive` for a script or a worklet, `fetchPart` for a wasm file, `workerFault` in `onerror` of a
worker. None of them keeps a failure, so the next click tries again.

### What the page may do

Bloodline opens files from strangers. Texts from them are set as text, never as HTML; `web/sheet-view.js`, which writes the notes as
SVG, escapes them. If a script got into the page all the same, the content security policy in `web/index.html` stops it:

| For | Allowed |
|---|---|
| scripts, WebAssembly, workers | the files of the app, and what is written in the page as a script, whose hashes `tools/build.mjs` puts in |
| connections | the files of the app and the companion on this computer (`COMPANION_URL`) |
| styles | the files of the app and those written in the page, which every panel has |
| pictures, video | also `data:` and `blob:` addresses, as in the guide and for a video from disk |
| frames | the window of an instrument (`web/face.html`), which has a policy of its own, and the address that starts the companion |

Something new that the page loads from elsewhere needs a word in that policy. `node tools/offline_visit.mjs` fails if anything was
refused. `player/index.html` and the page that `web/listening-page.js` saves have stricter policies of their own.

GitHub Pages sends no headers of ours, so the policy is an element of the page. It cannot cover:

- **Workers.** They follow the headers of their own file, so one may connect anywhere. They run only code of the app and the
  WebAssembly effects, which are checked against the collection and get no imports but mathematics.
- **Other pages that show Bloodline in a frame.** `frame-ancestors` works only as a header.
- **Leaving the page.** A script that did run could take data along in the address of another page.
- **Other sites at the same address**, such as another project under the same `github.io` name. They share the storage and count as
  files of the app.

## Listening without the editor

Serve `dist/` over HTTPS or localhost. Open `/player/` and drop or select a file, or put a project on
the same site and share `/player/?file=/music/song.bloodline`. The file address is relative to the player.
For example, a page can embed two independent mixes by including this twice.

```html
<iframe title="Song player" src="/player/?file=/music/song.bloodline" width="360" height="560"></iframe>
```

Each frame loads the project into its own in-memory `app.wasm` session. Only the session validates
edits and produces plans. The overview combines the saved peaks at each clip's time and offset, before
mixing. Play starts the normal worklet and `engine.wasm` after the samples are ready. The player's copy
of the mix lasts until the file is replaced or the page closes. There is no editor storage, analytics or
third-party code. Names appear as text. Only the page address can choose a download, with no credentials
or redirects. The player limits archives and converted audio to 128 MiB each and project JSON to 8 MiB.

The current ZIP reader needs the directory at the end, checks every entry's CRC and returns all the samples
together. Even a server with byte ranges cannot start playback early through this API. Progressive playback
would need an early index of which audio is needed when, independently verifiable audio chunks in playback
order or available by range, and a reader that releases each verified chunk as it arrives.

After building, run `node player/check.mjs` with Playwright available to Node. Set `CHROMIUM` to a local
Chromium executable to use it. The check creates a song with `web/bundle.js` and uses a loopback server.
### Recovery

`web/main.js` installs `createProblems` from `web/problems.js`. `web/app-module.js` compiles the editor
while the other scripts come. The local problem report names the build that `tools/build.mjs` writes into the page. The UI reports traps and watches
the graphics device before teardown. The audio host reports processor failures separately from device changes.
Only live playback reports start the two-second sound check. Hiding the tab, exporting, stopping playback
or interrupting the audio context suspends it until playback reports resume. A short delay lets queued
reports through after the main thread has been busy.

Recovery reads `app_save` directly, even between autosaves. After an editor trap the host stops running
the editor and offers the last committed JSON from `store.project()` for download. It never saves that
older copy over the project. Storage reports can include the original error as a second argument so the
panel can distinguish a full disk from a permission failure. Audio files stay separate from the JSON.

### When something goes wrong

**Something went wrong…** asks for effect `398`. `web/fault-report.js` then writes a text to read, change and copy; nothing sends it.
`app/fault_report.blood` keeps the kinds of the last 30 steps and the last ten messages, and `createFaults` those of the page and its errors.
Steps and messages can have names in them, so `withoutNames` cleans them when the text is written: quoted text, every text
in the project, files, and all words that neither the guide nor a short list has. The other lines are only numbers and kinds.
After each save the same is kept in `localStorage` as `bloodline-fault:<song>`, uncleaned like the song itself, until the
page closes in the normal way. If `createSession` finds that it did not, the next start offers the text once, with those steps in it.
