# Design: devices, notes, automation, stretched clips and recording

December 2026. This document says how effects, instruments, notes, automation, time stretching and recording join the
project model and the engine. Nothing here is built. Once a part is built, `docs/architecture.md` is the contract for
it. "Tested" and "measured" refer to throwaway experiments, listed with their limits [near the end](#what-was-tested).

**Words.** A *device* is an effect or an instrument. A *chain* is the row of effects on a track. A *strip* is one track,
group or return in the engine. A *step* is up to 64 frames, the unit the engine will render in.

## In short

- The rules of the contract stay: `session` owns everything, a plan holds seconds, `bl_render` allocates nothing.
- A project of the size asked for is a plan of 262,320 numbers (2.1 MB). Reading it takes 0.6 ms, at worst a whole audio
  block. That is too much for a knob, so a plan may **leave out clips, notes and automation when they have not changed**
  (2% of the size). There is no separate message for one parameter.
- Devices live in a pool, found by id, so their sound survives every plan. Changing a chain dips that track for 3 ms.
- Notes are sent placed, cut and in seconds. The engine keeps one end time per key, so a note cannot get stuck.
- A note clip is a window on a list of notes, as an audio clip is a window on a sample. Stretched audio is a sample too.

## 1. Project model

### What is stored

New fields are marked `+`. Tracks, clips, devices and sends share one id sequence (`load` must count all four when it
resets `next_id`). Samples, renders and note lists share the sample sequence.

```
Project   ...  + main_effects: [Device]   + main_lanes: [Lane]
Track     id name colour gain pan mute solo
          + kind        0 track, 1 group, 2 return
          + group       id of the group it is in, 0 for none
          + instrument  Device or null
          + effects     [Device], in order
          + sends       [Send]
          + lanes       [Lane]
Clip      id track sample name start offset dur gain fade_in fade_out
          + tempo       beats per minute of the source; 0 keeps its own speed
          + pitch       semitones
          + takes, take, pass    number of takes, the one heard, seconds from one to the next
Device    id kind on params: [number] samples: [sample id]
Send      id to gain
Lane      target param points: [{ beat, value }]

Outside Project, next to the samples and like them not covered by undo:
NoteList  id notes                       never changed once made
Render    id sample speed pitch frames   stretched audio, made by the host
```

| Decision | Reason | Rejected |
|---|---|---|
| One kind of track holds audio and note clips; its instrument and its audio both feed its chain | No rules for moving clips between track kinds | Separate audio and instrument tracks: more rules, no new ability |
| `instrument` is a field of its own | "At most one, and first" cannot be broken | One list with a rule checked everywhere |
| Groups and returns are tracks | Name, colour, volume, chain, automation and meters come free | Separate types that repeat all of it |
| A group stands before its members in the track list. Returns are in no group and have no sends | A loop cannot be written down, so nobody searches for one | Free routing with cycle detection |
| Sends are taken after volume and pan | What most people expect; mute then silences the send as well | A switch for before or after: nobody asked |
| Everything inside a clip counts in the source's own unit | See the next section: one set of clip edits serves all kinds | A second clip type with its own move, trim, split and copy |
| Notes are in shared lists that never change; an edit makes a new list | Measured: copying the project for one edit takes 0.4 ms, or 8.9 ms with the notes inside | Notes inside clips |

### One rule for time inside a clip

`offset`, `dur` and the fades count in the source. What a unit is worth depends on `tempo` alone:

| Clip | `tempo` | `dur` in beats |
|---|---|---|
| Audio, as today | 0 | from the song's tempo at that place |
| Stretched audio | the source's tempo | `dur * tempo / 60`, whatever the song's tempo |
| Notes | always 60 | `dur * 60 / 60`: **one unit is one beat** |

So one pair of helpers (timeline beat to source position and back) replaces `beats_to_seconds` in `session/clips.blood`
and where `app/` draws or drags the inside of a clip. Move, trim, split, duplicate and "the dropped clip wins" then work
for every kind. Note clips follow the tempo; plain audio does not, as now. Splitting a note clip copies no notes.

- A note sounds if its **start** lies in the clip's window. It ends at its own end or the clip's, whichever is first.
- Two notes on one key never overlap: the later one cuts the earlier. `session` applies this on every edit.
- A note is what `notes/` defines: start, length, pitch, velocity and a mute flag. Muted notes are left out of the plan.

### Editing, copying and undo

| | Undo | Copy | Delete |
|---|---|---|---|
| Device, send | Part of the project. A knob drag is one gesture | New id, same values; its automation comes along | Its lanes go too |
| Group | Same | Copies its members, which stay in the copy | Deletes its members. "Ungroup" keeps them |
| Return | Same | New return without sends to it | Removes every send to it |
| Note list | Clips name lists, so undo restores the id | Copies share the list until one is edited | Swept when a gesture ends, if no undo step or clip needs it |
| Render | Not undone. Going back may need it made again | Shared by all clips that need the same | When nothing plays it |

A step of undo for the large project takes about 0.9 MB. The history limit counts `clips + points / 8` instead of clips.

**Mute and solo.** A track is heard if neither it nor a group around it is muted and, when anything is soloed, it, a
group around it or one of its members is. Returns have no solo and stay audible. `session` works this out; the engine
gets `audible`.

### Limits and untrusted files

| | Limit | Refused when loading |
|---|---|---|
| Tracks, groups and returns | 256 | a group that is missing, not a group, or later in the list; clips on a group or return; a return with a group, sends, solo or an instrument |
| Devices | 512, and 16 effects in a chain | unknown kind (the whole file, so nothing is lost); wrong number of values or samples; a value out of range, or a fraction where only whole numbers count |
| Sends | 1,024, one per pair | a target that is not a return |
| Notes | 200,000, counted as placed in clips | not finite, out of order, pitch outside 0 to 127, velocity outside 0 to 1, a clip with neither sample nor list |
| Automation | 2,048 lanes, 100,000 points | unknown target or parameter; two lanes for one parameter; out of order; three points on a beat |
| Takes | 999 | any take that does not fit in its sample |
| Stretch | speed 0.25 to 4, pitch -24 to 24 | tempo not 0 and not 20 to 400; a note clip with a tempo other than 60 or a pitch |
| File | 112 MiB, the waveforms of 35 hours | checked before decoding, which allocates everything. An import that would pass it is refused |

**Where ranges come from.** `session` must know each device's ranges but may not depend on `fx` or `synth`: they need
the `.Fs` capability, and the compiler then demands it of `session` and `app` as well (tested). So the kinds, names,
ranges, defaults and sample counts move to a small package, `catalog/`, with no capabilities, that all of them read.

### Saved JSON

```json
{ "version": 2, "samples": [], "renders": [], "notes": [{ "id": 7, "notes": [0.0, 1.0, 60.0, 0.8, 0.0] }],
  "project": { "name": "Song", "bpm": 120.0, "main_effects": [], "main_lanes": [], "next_id": 9,
    "tracks": [{ "id": 1, "name": "Keys", "kind": 0, "group": 0, "gain": 1.0,
      "instrument": { "id": 3, "kind": 1, "on": true, "params": [0.5, 0.2], "samples": [] },
      "effects": [{ "id": 4, "kind": 2, "on": true, "params": [0.3], "samples": [] }],
      "sends": [{ "id": 5, "to": 2, "gain": 0.4 }],
      "lanes": [{ "target": 4, "param": 0, "points": [{ "beat": 0.0, "value": 0.1 }] }] }],
    "clips": [{ "id": 6, "track": 1, "sample": 7, "start": 8.0, "offset": 0.0, "dur": 4.0, "tempo": 60.0 }] } }
```

Most fields of today and track 2, a return, are left out here. A lane's target 0 is the track itself (parameter 0
volume, 1 pan); otherwise it is a device or send **of that track**. Notes are written flat, five numbers each, because
`std.json` cannot write tuples and named fields make the file half as large again (measured with four numbers a note:
4.1 MB against 2.7 MB).

- **Old files open unchanged.** Every new field has a default, and `std.json` fills in missing fields (tested). One
  struct reads all versions; there is no converter. Rejected: a copy of the old structs with an upgrade step.
- **The version number must rise with every new stored field.** `std.json` skips unknown fields silently (tested), so an
  old build would open a newer file and drop its devices. The reader accepts 1 up to its own version.

## 2. Plan, version 2

A flat `f64` array as before. Everything after `send` is left out when `whole` is 0, and its counts are then 0.

```
header (20)  version=2, bpm, beats_per_bar, metronome, loop_on, loop_start_s, loop_end_s, main_gain,
             track_count, device_count, param_count, device_sample_count, send_count,
             material, whole, clip_count, note_count, lane_count, point_count, 0
track  (6)   id, gain, pan, audible, kind, out                                          × track_count
device (6)   id, owner, role, kind, param_count, sample_count                           × device_count
param  (1)   value                                                                      × param_count
device sample (1)  sample_id, 0 for an empty slot                                       × device_sample_count
send   (4)   id, from, to, gain                                                         × send_count
------------ only when whole = 1 ------------
clip   (9)   track, sample_id, start_s, offset_s, dur_s, gain, fade_in_s, fade_out_s, speed      × clip_count
note count (1)  notes of each track, in track order                                     × track_count
note   (4)   start_s, end_s, pitch, velocity                                            × note_count
lane   (4)   what, index, param, point_count                                            × lane_count
point  (2)   at_s, value                                                                × point_count
```

- `track`, `from`, `to`, `out` and `owner` are track indexes; **`track_count` stands for the main track**. `out` is an
  earlier group or the main track.
- `role` is 0 for an effect and 1 for an instrument. Devices are sorted by owner, the instrument first, then in chain
  order. A device that is switched off is not in the plan. Values and sample ids follow in device order.
- Notes are sorted by start within a track, points by time within a lane. `what` is 0 track (parameter 0 volume, 1 pan),
  1 device, 2 send (parameter 0 level); `index` is its row.
- `speed` is source frames per output frame: 1 for normal clips. `offset_s` counts in the sample named in the row.

`bl_plan` codes are 0 to 6 as now, plus 7 device, 8 send or group, 9 note, 10 automation, 11 "not my material".

**Notes are sent placed, not as clips and lists.** The engine needs no windows, and beats are converted in one place.
That also fits the coming [tempo map](https://github.com/mkecasewire/bloodline/pull/19): under a changing tempo one list
has different times in each place it is used, so shared lists in seconds could not work. Repeated clips do repeat their
notes.

### What it costs

100 tracks, 200 devices with 16 values each, 100 sends, 4,000 audio and 1,000 note clips, 50,000 notes, 200 lanes with
50 points each:

| Part | Words | |
|---|---:|---|
| header, tracks, devices, values, sends | 5,420 | 43 KB |
| clips | 36,000 | 288 KB |
| notes and their counts | 200,100 | 1.6 MB |
| automation | 20,800 | 166 KB |
| **whole plan** | **262,320** | **2.1 MB** |

| Measured in Node, wasm, on a server processor | Whole | Without material |
|---|---:|---:|
| `session` writes it | 0.68 ms, 99% 1.3 | 0.04 ms |
| the audio thread reads and checks it | 0.60 ms, 99% 1.2, first 2.6 | about 0.02 ms (estimate) |

A block of 128 frames at 48 kHz lasts 2.67 ms and must also hold the sound. A phone may be four times slower. In
Chromium the round trip of a whole plan took up to 14.7 ms, of a small one 1.7 ms, and 60 a second are 126 MB. **A whole
plan per frame is too costly for a knob.**

### The exception: a plan without material

*Material* is what the last five tables hold. `session` keeps a number for it, `material`, and raises it whenever any
word of those tables would change. The host asks `app_plan(h, material_it_sent_last, out)`. If the number still holds,
it gets a plan with `whole = 0`, else a whole one. This covers every fader, knob, send, mute and the loop.

It cannot disagree with the plan, for four reasons:

1. **It is a plan**: complete values for everything it covers, in the same format, through the same reader. A repeated
   one does no harm.
2. **The number is derived, not remembered.** `finish` in `session/session.blood` already compares the project before
   and after an edit. One function compares the material too: tempo, clips, lanes, and the order, ids, kinds and routes
   of tracks, devices and sends. Undo, redo, `restart`, loading and a finished render go through it as well. No edit has
   to declare what it touched. Tested with random edits; removing one comparison makes the test fail.
3. **The engine checks.** Another `material` than its newest plan, waiting or playing, or other ids, kinds or routes,
   gives code 11 and changes nothing. The host then sends one whole plan. If that fails too, it reports it.
4. **Plans never overtake each other**: one port, in order.

Rejected: `bl_param(device, param, value)`, a second way to change the same number, with more needed for volume, pan,
sends and mute; and sending notes separately, like samples, which adds a lifetime to manage.

**Dragging clips or the tempo still needs whole plans.** After one, the host waits 1 ms per 2,000 words before the next,
and only the newest is kept. A small project is never slowed; the one above gets about 7 a second.

## 3. Engine

### Order, routing and buffers

Each step runs: every track and group **from last to first**, then the returns, then the main track. Members come after
their group in the list, so a group's inputs are always complete. Returns receive only from strips that are done.
Nothing needs sorting (tested on 5,000 random routings). `bl_plan` refuses `out` that is not an earlier group, and `to`
that is not a return, with code 8.

In a strip, audio clips and then the instrument add to one bus. The effects run in order. Then come volume, pan, mute
and the dip, and the meters. The result is added to the strip's target and its sends. The metronome is added **after**
the main track's effects, so it never drives a limiter, and it no longer follows the main volume.

**Steps are cut at multiples of 64 frames on the timeline**, and also at the loop point, jumps and swaps. So the
browser's block size has no effect and an export equals playback. Today's engine with 4,000 clips takes 71 µs per block
that way, against 66 µs.

| Memory | Made in |
|---|---|
| Device state (delay lines, voices, 128 end times for held notes), in a pool by id | `bl_plan`, for ids it has not seen |
| A bus of one step for each group, each return and the main track; one shared by all tracks | `bl_plan` |
| Delay lines for compensation | `bl_plan`, room for the delay plus one step |
| Notes and points: the plan's own words, searched afresh every step (7 µs for the project above), so no reading position can go stale | `bl_plan` |
| Everything a plan no longer needs | freed by the next `bl_plan`, never in render |

### Keeping state across plans

The engine already prepares three mixes (`current`, `old`, `next`) and swaps them without allocating. Devices do not go
into a mix. They stay in a pool, and mixes name them by slot. An id already there with the same kind keeps its state,
wherever it moved. Creating an effect takes 2 to 180 µs, the first of its kind up to 0.6 ms (measured).

**Crossfade or state?** Clips have no state, so the 3 ms crossfade of old and new clips stays, now at the *start* of the
chain, which then runs once. A chain cannot be crossfaded without running its devices twice. So when a strip's chain,
target or delay changes, that strip **dips**: 3 ms down on the old chain, swap, 3 ms up on the new one. The new plan
waits those 3 ms, as plans already do during a crossfade. Removed strips dip and are gone.

Rejected: running both chains and crossfading them, which needs two copies of every device's state; and switching at
once while hiding the step with a decaying offset. Measured, that clicks 3 to 34 dB more than a crossfade, most on high
notes. The dip stayed within 11 dB of a crossfade and was often better. Volume, pan and sends move in 10 ms ramps, as
now. Devices smooth their own parameters.

### Notes

Exact timing: the engine renders the instrument up to the note's frame, calls it, and goes on. Notes use the same
rounding as clips, so a note and a clip on one beat start on one frame. If a note ends where another on that key begins,
the end comes first.

Each instrument has one end time per key, 0 when silent. Two rules make stuck notes impossible:

- **While playing**, a key is released when its end time comes. A new note on a held key releases it first.
- **After every plan, jump, wrap, mute and stop**, each held key is compared with the notes that lie under the playhead
  now. If there is one, the key keeps sounding and takes its end time. If not, it is released.

After a start, seek, wrap or unmute, notes under the playhead that **last at least a second** are started late, so a pad
is there when you start in its middle. Shorter ones are not: a drum hit would come off the beat. A plan never starts a
note late.

Tested as a model: 4,000 random sequences of edits, seeks, loops and stops gave no stuck note, and the same events for
blocks of 64 and 7 frames. Without the comparison after any one of them, notes did stick.

### Automation

Read once per step, at its end. Volume, pan and send level move there in a straight line. Device parameters get one
`set` per step (750 a second at 48 kHz), rounded for switches and choices, and trail by the device's own glide, 20 ms in
`fx/`. Between points values run straight in time; before the first and after the last they hold. Two points on one beat
are a jump: the first counts before it, the second from it on. A jump is spread over one step (1.3 ms). While a
parameter has a lane, its stored value is not used; it returns when the lane is deleted. Automation is also read while
stopped, at the playhead. Rejected: once per block, since exports would differ.

### Delay compensation

For each strip, in processing order: *ready* = the latest of its inputs; *done* = ready + the latencies in its chain.
Each input that arrives earlier passes through a delay line for the difference. So all paths meet, also through groups
and returns. Tested: 71,214 paths through random routings, all in time. The metronome is delayed by the total. When a
change of latency changes other strips' delays, they dip too.

- `bl_position` subtracts the total, so it says what is heard. `bl_latency` reports it for exports and recordings.

- **Accepted error:** automation is not shifted. Behind a device with latency it acts early by that latency, a few ms
  for a limiter.

### Stop, seek, loop and tails

Today a stop fades the whole mix, and `bl_render` is silent once stopped. That would cut every tail. Instead **the
sources fade** (clips over 5 ms, notes are released) and the chains keep running. This holds for seeks too. At the loop
point clips keep their 1 ms fade and the chains simply run on.

| | |
|---|---|
| After stop | Tails ring out. `bl_ringing` stays true until every strip sleeps, at most 30 s, the last one fading out |
| A second stop | Silence in 5 ms; all devices are reset |
| Sleeping strips | No input and output under -100 dB for 5 s: the chain is skipped until sound arrives |
| Muted strips | Skipped once faded out; their devices are reset |
| Export | Play to the end of the last clip or note, stop, render while `bl_ringing`; drop `bl_latency` frames at the front and silence at the end |

### When the computer is too slow

`performance` does not exist in the audio thread, but `Date.now()` summed over a second gives the load well enough
(tested in Chromium: 52, 180 and 431 µs per block for 1, 4 and 10 units of work). The engine has no clock, so the
worklet measures and calls `bl_shed`. At level 0 nothing gives way:

| Level | What gives way |
|---|---|
| 1, 2 | at most 32, then 16 voices for all instruments together; the quietest go first |
| 3 to 8 | each level drops another eighth of the effects on normal tracks, the costliest first by a fixed table, with a dip |

One level up after a second above 85% load; back to 0 only when stopped, so it cannot flutter. Groups, returns and the
main track keep their effects. The app says "Playing with fewer voices" or "12 effects are off to keep up. Exports are
not affected." Rejected: only a warning, because dropouts are worse than a simpler sound.

**Budget.** Measured per block in steps of 64, the effects of [pull request
25](https://github.com/mkecasewire/bloodline/pull/25) take 4 µs (equaliser, delay), 6 (compressor), 8 (limiter) and 12
(reverb). 200 of them, mixed, need about 1.3 ms of 2.67, so a voice should stay near 5 µs. **The synth in the `audio`
package takes 190 µs per voice**: sixteen take longer than the block. `synth/` cannot be built on it.

### What devices must provide

The effects in `fx/` already do all of this. It matters for `synth/` and every later device:

1. Take the sample rate when created. Much of `audio` is fixed at 48 kHz and would be out of tune at 44.1.
2. Process 1 to 4096 frames, with the same result however they are divided. The engine will ask for 1 to 64.
3. Accept `set` every 64 frames and glide; before the first block, apply it at once. Keep latency constant.
4. Offer `reset`; for instruments also `note_on(key, velocity)`, `note_off(key)` and a voice limit. None allocates.
5. Read samples from views passed to each `process` call. The engine owns the audio, and may drop a sample at any time.
6. Never be silent for 4 s inside a tail (limits delay times), and never return a value that is not finite.

## 4. Stretched audio

- **Who renders:** a worker with its own `engine.wasm`, as for the demo loops, through the new export `bl_stretch`.
- **Where it is kept:** as a sample with its own id, in the same store and engine pool. Upload and export then work as
  they are; clean-up must keep renders too. The project file lists them without peaks. A missing one is made again.
- **What is rendered:** the whole sample, once per sample, speed and pitch. Trims, splits and copies then need nothing
  new. For a clip, speed = its `dur` divided by its length on the timeline in seconds.
- **While it is not ready:** the clip plays the closest thing there is at the `speed` that keeps it in time, so it
  sounds higher or lower but never late: first the render of the same pitch nearest in speed, else the original. The app
  marks the clip.

Rejected: stretching in the audio thread, for its cost and latency; and silence while waiting, since this is what one
hears during every tempo change.

**A tempo change with 50 stretched clips:**

1. During the drag only `speed` changes. Everything stays in time. Nothing is rendered.
2. When the gesture ends, `session` lists the renders that are missing. Clips that share a sample share one. The host
   makes them one at a time, those nearest after the playhead first. Each goes in with the usual crossfade.
3. Then old renders are dropped. If the tempo changes again, the worker is stopped and the list is made anew.

At the speed of the vocoder in `audio` (10 s of mono in 0.24 s), 50 different stereo loops of 10 s need about 24 s, the
first under a second. `stretch/` may differ.

**Memory:** renders of long recordings double it. If `bl_sample_begin` refuses, the host drops samples that the plan
does not use and tries once more. **Under a changing tempo** a clip starts and ends on its beats, but runs at one speed
in between.

## 5. Recording

One armed track. Arming belongs to the app and is not saved. While recording, the armed track's own clips are silent.

1. Arming opens the input (`getUserMedia`, with echo cancelling, noise suppression and gain control off).
2. Record calls `begin_take(track, beat)` in `session`. The host starts `web/recorder.js`, which notes the context frame
   `R` of the first frame it keeps.
3. `bl_count_in(h, at_s, beats)` clicks for one bar while the song waits at `at_s`, then plays. It returns the number of
   frames until then, so the worklet knows the context frame `F` at which the song reaches `at_s`. Both worklets read
   one `currentFrame` (tested).
4. The player hears `at_s` after the engine's and the output's delay, and what they play arrives after the input's. So
   in the recording it is at frame `F - R + bl_latency + output + input + user offset`. The browser reports the output
   and input delays; the user offset is set once per computer and not kept in the project.
5. On stop, the audio enters through the existing import, and `app_take` places the clip at `beat`, with that offset.
   What was played before it stays reachable by trimming. The clip wins over what it covers. All of it is one undo step.
   Rejected: placing it by the page's clock, which is not tied to the audio.

**Loop recording** starts at the loop's start. The recording is one sample, and take `n` (from 0) lies `n * pass`
seconds after the first, so takes need no list. The host fills up the last pass with silence. Trims and splits change
only `offset`, so choosing takes piece by piece is: split, then pick. The last full pass is heard first.

**Until the take ends**, `session` refuses undo, redo, tempo and loop changes, loading, and deleting the armed track.
All else can be edited. The recorder stores pieces every few seconds; after a crash they become a clip on a new track.

## 6. New exports and effects

```
engine.wasm
bl_plan(h, words: [f64]) -> u32                    version 2; new codes 7 to 11
bl_count_in(h, at_s: f64, beats: u32) -> u32       frames until the song reaches at_s, 0 on failure
bl_latency(h) -> u32                               frames from the timeline to the output
bl_ringing(h) -> bool                              stopped, but not silent yet
bl_shed(h, level: u32) -> bool                     0 to 8
bl_stretch(rate: f32, speed: f64, semitones: f32, left: [f32], right: [f32], mut out_l: [f32], mut out_r: [f32]) -> u32
                                                   frames needed; writes only if both are long enough; no handle

app.wasm
app_plan(h, material: f64, mut out: [f64]) -> u32  0 asks for a whole plan
app_input(h, state: u32)                           0 closed, 1 open, 2 refused
app_take(h, id: u32, offset_s: f64, pass_s: f64, takes: u32) -> bool     ends a take; id 0 when nothing was recorded
app_render_next(h, mut out: [f64]) -> u32          id, sample, speed, semitones of the next render; 0 when none is missing
app_render_done(h, id: u32, frames: u32) -> bool   false if no longer wanted; frames 0 means it failed
app_load_level(h, level: u32)                      what the engine leaves out at the moment
```

New effects: `8` open the input (1) or close it (0), `9` record from arg seconds, `10` renders are missing. Stop (`2`)
also ends a recording. `bl_meters` keeps its layout; groups and returns are plan tracks.

## 7. Order of work

Pull requests with the same letter touch different files and can be built at the same time. Panels and gestures in
`app/` follow each model step and are not listed. Files: S is `session/`, E is `engine/`. Steps 1, 5, 14 and 15 also
change `app/exports.blood`, and 1 `tools/*_smoke.mjs`. The tempo map can start after 3 and 4: it replaces two header
words by tables, and `session` alone converts times.

| # | | Pull request | Useful because | Files | Needs | Main tests |
|---|---|---|---|---|---|---|
| 1 | | Plan 2 with today's tables; plans without material | faders stay smooth in large projects | S, E, `web/{wasm,audio,worklet,main}.js`, contract | | random edits: equal number, equal words; recovery from code 11; pacing |
| 2 | A | Kinds and ranges in one place | one list for all | `catalog/`, `fx/`, `synth/` | pull request 25 | every range against its device |
| 3 | A | Groups, returns, sends: model, file version 2 | saved and undone safely | S | 1 | old and damaged files; random edits |
| 4 | A | Groups, returns, sends: engine, 64-frame steps | submixes | E | 1 | exact sums; order; block sizes |
| 5 | | Record one take | songs with vocals | S, E (count-in), `web/recorder.js`, `web/main.js` | 3, 4, the recorder | clicks looped back land on the beat; undo refused |
| 6 | B | Effects: model | chains are kept | S | 2, 5 | ranges; copies; damaged files |
| 7 | B | Effects: engine, dip, tails | a real mix | E, `web/{wav,worklet}.js` | 2, 5 | tail survives a reorder; no click; no allocation |
| 8 | C | Note lists and note clips | MIDI files have a home | S | 6 | every clip edit on both kinds; sweep |
| 9 | C | Delay compensation | limiters stay in time | E, `web/wav.js` | 7 | an impulse down every path |
| 10 | D | Automation: model | moves are kept | S | 8 | points; copies point to new ids |
| 11 | D | Instruments and notes: engine | music from scratch | E | 9 | the note model above, on real devices |
| 12 | E | Stretched clips: model and renders | a tempo per clip | S | 10, `stretch/` | clip edits; list of missing renders |
| 13 | E | Automation: engine | mixes that move | E | 11 | exact ramps; block sizes; jumps |
| 14 | | Stretching: worker, `speed` in the engine | loops in any tempo | E, `web/stretch-worker.js`, `web/main.js` | 12, 13 | in time while waiting; 50 clips |
| 15 | F | Loop takes, rescue of unfinished takes | the best of five; nothing lost | S, `web/{recorder,main}.js` | 14 | pass length to the frame; reload while recording |
| 16 | F | Giving way under load | heavy songs still play | E, `web/worklet.js` | 14 | levels are repeatable; export unchanged |

## What to change early

| Now | Problem | When |
|---|---|---|
| `synth/` is being written without knowing the engine's needs | The six rules above, the rate and the cost per voice most of all | today |
| A stop fades the whole mix; stopped means silent | No tails | 7, but nobody should build on it |
| The plan's layout is known to `web/wasm.js`, `web/main.js` (`readPlan()[1]`) and hand-made test plans | Every new table breaks them | 1 |
| `drop_sample` and `planSamples` look at clips only | A sampler's audio would not be protected or loaded | 6, 7 |
| `session` allows 256 tracks and 10,000 clips, the engine 512 and 16,384 | Two sets of limits to keep in step | 1: use the first in both |

## Attacking the design

Entries marked **fixed** changed the design above.

| # | Situation | What happens |
|---|---|---|
| 1 | A track is deleted while its reverb rings | Its own reverb dips and is gone in 3 ms: deleted means deleted. What it sent to a return keeps ringing there. Undo brings the track back with an empty reverb |
| 2 | Undo during recording | Refused with "Stop recording first". **Fixed:** at first undo could change the tempo or remove the track under a running take |
| 3 | Two automation points on one beat | A jump, spread over 1.3 ms. A third point there replaces the second; a file with three is refused |
| 4 | A note is held across the loop point | It is released at the end of the loop and starts again when its start comes. If it also covers the loop's start it rings on. A second pass sounds like the third |
| 5 | A chain is reordered while playing | One dip of 3 + 3 ms on that track. Delays keep their contents. The app must reorder on release, not during the drag, or the track would keep dipping |
| 6 | Playback starts just after a kick | Silence until the next note. **Fixed:** any note under the playhead was started late, so short hits came off the beat |
| 7 | A long note under the playhead is moved, deleted or shortened | The key is released at once, or keeps sounding with its new end. An unrelated edit starts nothing. **Fixed** with 6 |
| 8 | A knob moves while a new whole plan waits for a dip | The small plan names the waiting plan's material, so it changes that one. **Fixed:** comparing with the playing plan would have refused it and sent another whole plan |
| 9 | The song's tempo is dragged with 50 stretched clips | In time throughout, off pitch until rendered, about 7 plans a second in the largest project. A render for an old tempo is thrown away |
| 10 | A limiter with latency is added during playback | All other tracks need a new delay, so everything dips once for 6 ms. Accepted: adding a limiter is rare |
| 11 | A 2 s delay at 95% feedback is exported | It would ring for over four minutes. The tail stops after 30 s with a fade |
| 12 | The microphone is unplugged, or the page closes, during a take | What was recorded becomes the clip. After a crash the stored pieces do |
| 13 | A file claims a group inside itself, a value of 1e300, or a billion notes | Refused by the order of tracks, the range, and the file size, the last **before** decoding. **Fixed:** decoding came first |
| 14 | An old copy of the app opens a new project | Refused, and the saved project is protected. With the same version number it would have lost its devices |
| 15 | A stretched clip's original is removed to save memory, then the tempo changes | It is loaded again from storage; meanwhile the last render plays at another speed |

## What was tested

Blood 0.0.24 (checksum verified), Node 22 and Chromium without sound hardware, in a container with 4 cores.

| Claim | How | Limits |
|---|---|---|
| Plan size and cost; cost of copies | The layout above, written and read by a Blood prototype in wasm | A server processor, not a phone |
| Equal `material` means equal words | 60 random runs of 60 edits; two sabotaged versions fail | Prototype structs |
| Note rules; order of strips and delay compensation | JavaScript models, 4,000 and 5,000 random cases | No real devices |
| Dip, crossfade, offset | Energy above 8 kHz with sines and a chord | Nobody has listened |
| Device costs | The effects of pull request 25 and the synth of `audio`, in wasm | `synth/` and `stretch/` were still empty |
| Old files, unknown fields, capabilities | Blood tests and compiler | |
| Shared frame counter, no `performance`, load by `Date.now()` | Chromium | Not Firefox or Safari |

**Not tested:** recording latency on real hardware, whether browsers report it well, phones, memory with long renders,
and how stretched audio sounds.

## Left out

Plugins. Modulation. Side-chain inputs. Sends before the volume. Sends from returns. Curved automation. Automation that
moves with clips. Switching devices on and off by automation. Pitch bend and controllers. Showing how far a compressor
turns down. Recording notes from a keyboard and playing an instrument by hand (a later `bl_note` can use the same held
keys). Hearing the input through effects. Several inputs at once. Adding takes to an older set. Freezing tracks.
Stretching that follows a tempo within one clip. The clip launcher, which has [its own design to
come](https://github.com/mkecasewire/bloodline/pull/24).
