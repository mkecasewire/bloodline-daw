# Reading a REAPER project

Call `reaper.read(bytes)` with UTF-8 RPP text. On failure show `Refused.reason`. On success show `Set.left_out`
and ask the user to locate the audio in `set.files`. Paths are untrusted text. The reader never accesses files,
loads plug-ins or changes the session.

## Connecting to an importer

- Use `bpm` and `beats_per_bar` as in Ableton. The original `numerator` and `denominator` are also available.
  A bar outside 1 to 16 whole quarter notes falls back to four beats with a warning.
- Loop bounds, marker positions and clip starts are quarter notes at the initial tempo. The loop uses a
  nonempty `SELECTION` in preference to `SELECTION2` when both are present. Separate time and loop selections
  may differ. Region boundaries stay as marker rows with their original IDs and flags.
- Track order is file order. `parent` is a zero-based track index. Track and marker colours retain the native
  integer value. Gain is linear. Both solo modes set `solo`.
- Each audio clip indexes `set.files` directly with `file`. Resolve and decode each distinct path once.
  Start playback at `offset` seconds in the original file. Apply `rate`, `preserve_pitch` and `semitones`.
  `dur`, `fade_in` and `fade_out` are seconds on the timeline. Gain includes the item trim and take volume.
- Only the chosen take is kept, even in simultaneous playback mode. The reader keeps manual fade lengths.
  It skips automatic crossfades, fade curves, take pan, stretch markers, tempo changes, effects, automation,
  MIDI and nested section sources. Unknown chunks are skipped.

## Limits and provenance

32 MiB, one million lines, 4,096 fields per line, 64 block levels, 256 tracks, 10,000 items, 10,000 markers,
1,000 distinct media paths and 4,096 bytes per path. Unknown fields can survive damage if the structure remains
readable. Reading does not validate every setting understood by REAPER.

The fixtures were written by hand from the public [RPP description](https://fileformats.org/audio/music-project/rpp/)
and [state chunk field descriptions](https://github.com/ReaTeam/Doc/blob/master/State%20Chunk%20Definitions).
No file saved by REAPER was tried.
