# Launching clips

`Launcher` holds the current performance for one prepared set of cells. It makes no
project edits. Prepare it off the audio thread with `Launcher.with_clock`, or use
`Launcher.new` for 120 bpm in 4/4. Supply the sample rate, a positive material number,
ordinary track ids in playback order, row ids and sparse cells. An absent cell holds
the track's current **and pending** choices. An explicit Stop cell queues silence.

## Driving the clock

1. Call `seek` with the marker in frames and `start` to play Song. Alternatively send
   Go or Row at rest to start on the marker regardless of grid. If counting in,
   begin processing on the first frame **after** the count.
2. At the first unrendered input frame, apply clock edits and transport changes before
   commands. A command carries `generation()`, the installed material number and an
   increasing positive sequence. Use the returned target to acknowledge the command.
   For Cancel, pass the sequence from `pending(track)` as `expected`.
3. Remember `frame()` before calling `process`. For each event, subtract that value
   from `event.frame` to get the offset into this block. Switch sources at that offset.
   At a tie, explicit choices precede natural ends. A change exactly at the end of a
   block belongs to the next call. The callback runs synchronously and must use
   preallocated storage on the audio thread.
4. `event.phase` is the outgoing position in the cell's seconds or beats. It is zero
   on Song and Stopped. The incoming cell starts at zero. A sequence of zero means
   a natural repeat or the end of a Once cell. A nonzero sequence on the same cell
   means the player retriggered it. Use `song_frame` to resume Song at the playhead.
5. Split a block at a tempo or meter edit. Call `set_clock` with the new timing and
   re-read `pending` to acknowledge revised targets. Supply the downbeat frame as
   `origin` (the edit frame for a meter change). Loop endpoints are song frames,
   with the end excluded. Only the song clock wraps. A seek or transport stop
   clears the choices and changes the generation.

## Limits

The caller supplies ordinary tracks only, with stable ids shared across tracks, rows
and playable cells. The limits are 256 tracks, 64 rows and 10,000 playable cells.
Rates are 8 to 192 kHz, tempo 20 to 400 bpm and meter 1 to 16 beats per bar. A window
must last at least 20 ms and 1/16 of a beat, with a maximum of one million of its
own units. Invalid clock edits leave the previous timing intact. Frame positions
are limited to 2^48 for rounding precision.

`set_ready` changes the readiness flags. For a changed grid, prepare a new launcher and let it `adopt` the performance
of the old one. The host owns count-in audio, rendering, fades and the on-screen grid.

## What comes by itself

`set_rules` gives cells and rows a `Rule`: what follows after so many beats or rounds, with a chance of something else, and
the tempo of a row. `follow.blood` lists the steps. A row's rule starts the next row as a whole if the row was launched as
one. Targets are kept unrounded, so a long chain does not drift. A launch by hand comes before a switch that is due, and a
next cell that is not ready leaves the old one playing. `set_seed` decides the chances. `follows(track)` says what is due,
and `Event.follows` marks a switch that came by itself.
