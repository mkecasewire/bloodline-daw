# Every note bends on its own

A slide of one note in a chord, or a finger that wobbles on a pad while the others lie still. MIDI calls it MPE.

## What a note holds

Up to three curves of its own, in beats from the start of the note:

| Curve | Range | At rest |
|---|---|---|
| Pitch | −48 to 48 semitones | 0 |
| Brightness | −1 to 1, two octaves of the filter either way | 0 |
| Pressure | 0 to 1, does what the setting **Pressure** of the instrument says | 0 |

- Before the first point its value holds, and after the last one too. Two points on one beat are a jump. All of it comes on top of the
  wheels of the clip, which move all notes together.
- `notes.Note.curve` is a number, 0 for none, that names a `session.NoteCurves` in a table of the session. A set of curves never
  changes: an edit makes a new one, as with lists of notes. So whatever moves, copies, cuts or quantises notes carries the curves along
  without knowing about them, and undo costs nothing more.
- A longer note holds its last value and a shorter one cuts its curves off.
- The saved file (version 65) has them beside the notes of a list, only for notes that have some: the place of the note, three counts,
  then the points. Notes without curves are saved as before.

## Limits and costs

- One sounding note for each key, as everywhere in the engine. Two fingers on one key are one note, and the last one leads it.
- 200,000 points in a song, both stored and as placed, besides the 100,000 of the wheels. That is 40 for each of 5,000 notes.
  A point takes 24 bytes in the session (4.8 MB for all) and 16 in the plan and the engine (3.2 MB each). They count towards what the undo
  history may hold.
- The plan gets one lane for each curve: `what` 6 names a note of the song and 7 one of a cell. A song without them has the plan
  it always had.
- The engine reads the curves of the sounding notes once in each step of up to 64 frames. The voice slides to the new value in
  10 ms, as with a wheel. Nothing is allocated.

## Playing by hand

- `web/mpe.js` knows the zones of each keyboard. A device announces them (registered parameter 6 on channel 1 or 16), or
  it is found out: two channels in turn that each send a bend and controller 74 before their notes. An ordinary keyboard
  sends on one channel and is never taken for one. The panel for playing by hand can force it on or off.
- A finger's bend counts 48 semitones either way unless the device says otherwise (registered parameter 0).
- Recording keeps the curves of each note, thinned to 2 cents and a hundredth of brightness and pressure.

## Instruments that cannot do it

`catalog.bends_each` names the instruments that bend each note. The others have one pitch wheel for all keys: drums, organ, Bass line, Bloodsynth, transitions,
SF2 and SFZ instruments, VST3 plugins, hardware synths, and any track with effects on notes, which make new notes. There, fingers move the
wheel by what they have in common: the bend that all of them share, up to its two semitones, and the hardest pressure. That is what
is recorded, too. Curves that notes have already stay with them, silent, and the note editor says so.

## MIDI files

An MPE file, which begins with the same announcement of its zone, comes in as one part whose notes keep their curves. A track whose
notes have curves is written in the same form, on channels of its own.
