# Reading a REAPER project

Call `reaper.read(bytes)` with UTF-8 RPP text. On failure show `Refused.reason`. On success show `Set.left_out`
and ask the user to locate the audio in `set.files`. Paths are untrusted text. The reader never accesses files,
loads plug-ins or changes the session.

## Connecting to an importer

`app/reaper_song.blood` and `app/reaper_devices.blood` turn a set into the form that the import from Ableton Live builds
songs from.

- Every place on the timeline is in quarter notes, with the tempo changes already counted in: the loop, markers, clips, parts,
  envelopes and meters. `Clip.dur`, `offset` and the fades are seconds.
- `tempos` holds straight lines over beats. REAPER's tempo moves evenly over time, so a slide becomes several lines that keep
  within a millisecond. A bar outside 1 to 16 whole quarter notes is left out with a line in `left_out`.
- Track order is file order. `parent` is a zero-based track index. `PEAKCOL` and other colours keep their native integer value.
  Gain is linear. Both solo modes set `solo`.
- Each clip indexes `set.files`. A file that is also played `backwards` is there twice: make a turned copy of the sound for
  it. The offset counts in the `section`, if there is one.
- `parts` are MIDI items. Items of one pool share a `Score`.
- `sends` stand at the track that sends. `to_main` is false for a track that is heard only through them.
- `moves` include the fader and the pan. A mute is 1 where the track is silent.
- `effects` are in the order of the chain. A VST3 plug-in has its class ID and the state of its processor, in the form that Ableton keeps
  them too. An effect whose settings are not known is `Other`.
- Only the chosen take and the items on lanes that play are kept.

What is not read has a line in `left_out`. Chunks that this reader does not know at all are skipped.

## Limits

32 MiB, one million lines, 4,096 fields per line, 64 block levels, 256 tracks, 10,000 items, 10,000 markers,
1,000 distinct media paths, 4,096 bytes per path, 500,000 points of envelopes, 500,000 MIDI events, 256 effects in a chain and
256 sends to a track. Unknown fields can survive damage if the structure remains readable. Reading does not validate every
setting understood by REAPER.

## Where the meaning of the fields comes from

REAPER does not document its format completely. No code was copied. The test projects are written by hand.

| What | Source |
|---|---|
| Tracks, items, takes, sends, envelopes, tempo points, sections, MIDI events, lanes | [State Chunk Definitions](https://github.com/ReaTeam/Doc/blob/master/State%20Chunk%20Definitions) and the [RPP description](https://fileformats.org/audio/music-project/rpp/) |
| `Em` events, MIDI pools, envelopes after `AUXRECV`, `PLAYOFFS`, `MASTER_FX`, automatic fades (field 3), curvature of fades (field 6) | what the file library of [FastTrackStudio](https://github.com/FastTrackStudios/studio) says about them |
| The block around the settings of a VST, and the state of a VST3 plug-in in it | decoded from files saved by REAPER in [rppp](https://github.com/CharlesHolbrow/rppp) and FastTrackStudio |
| Tempo slides are even in time; the bend of Bezier lines at four tensions | measured in projects and tempo maps exported by REAPER |
| Envelope shapes 2 to 4 and the shapes of fades 0 to 6 | formulas in [ReaScripts](https://github.com/ReaTeam/ReaScripts) (`Odedd_Convert item fades to take volume envelopes.lua`) |
| Pan envelopes have 1 for left | `tilr_Snapshooter.lua` in ReaScripts |
| ReaEQ | [REWEQ2EQPreset](https://github.com/perivar/REWEQ2EQPreset), [REW-to-ReaEQ](https://github.com/KanKub/REW-to-ReaEQ), [Reaper-MCP](https://github.com/xDarkzx/Reaper-MCP) |
| ReaComp | Reaper-MCP |
| JS `delay/delay` | the names of its sliders |

Inferred without a source: the second field of `SOFFS` counts quarter notes; a `SECTION` without a mode is not reversed; the last number of
ReaEQ is its gain; the eleventh of ReaComp is its dry level; an envelope multiplies the fader (for a pan: is added to it) in the mode
Trim/Read and replaces it in the others; bends between the measured tensions lie on straight lines.
