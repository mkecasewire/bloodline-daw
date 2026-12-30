# SF2 and SFZ instruments

A musician who has a piano as an SF2, SF3 or SFZ file can play it on a track. `multisample/` reads both formats into zones: a
recording, the keys and loudnesses that play it, its loop, tuning, envelope and filter.

## Where the zones live

Instrument **110** (`catalog.SAMPLED`, shown as "SF2 / SFZ") is an ordinary device. Its first 37 parameters are settings: tune,
release length, velocity, level, playing style and 32 sliders. After them come 38 numbers for each zone, written by `multisample.zone_words` and
checked by `read_zone`. Places in a recording are in seconds, so they hold at any sample rate.

Older songs have 4 settings, or 13 with eight sliders. Zones are whole rows of 38 numbers, so what the length leaves over is the count of
settings, and loading fills them up. More than a zone's own row holds goes into rows behind it (`multisample/more.blood`), and only
where a file asks for it.

So a song needs no new field and no new file version. Undo, copies of a track, saved songs and track files work without code of
their own. An older Bloodline refuses such a song with "unknown instrument". Zones are not edited: choosing another sound makes a new
device with a new id.

## Recordings

The device's `samples` list the recordings, in the order zones count them. They are ordinary samples of the project, so
the audio travels in a `.bloodline` file, and a sample cannot be dropped while the instrument or the undo history uses it.
"Project audio" does not list them. Once no instrument uses them they appear there as unused, and "Remove unused" clears them.

The page reads an SF2 file in parts. `app_sampled_open` gets only its tables, and after a sound is chosen the page reads only the
recordings that sound names. For SFZ, the app gets the text files and asks for recordings by path. Nothing outside the
chosen folder or ZIP is opened.

In an SF3 file each recording is an Ogg Vorbis file of its own. The page hands it to the decoder of the browser, as it does with a dropped
Ogg file. Its loops count from the start of the recording. `packedAudio` reads the length from the pages, so the need for memory is
known before anything is decoded, and takes away the mark for the end of the stream: at that mark Chrome loses up to 512 frames of a
recording under a second, where loops often end. The page cuts at the length itself.

A new recording that looks like one in the song (`app_sampled_twin`) is compared with it bit by bit. If they are equal, the old
one is used. So the same instrument on two tracks is stored once.

## In My sounds

A person can keep a sampled instrument for other songs, like any other sound: its settings, its zones and its recordings. Using it
again makes a new device. Zones whose recording is missing from storage are left out.

## The plan and the engine

A whole plan carries the settings and zones as the device's parameters. A short plan, sent while a knob moves, carries only the
settings. The engine keeps the zones it has for the device. `synth/sampled.blood` plays them; the audio thread allocates nothing.

Each zone that a key press chooses is a voice with its own envelope and filter. The end of a loop blends into its start over
2 ms, so a loop may end between frames. Turns begin again when playback stops or jumps, and chance depends only on the key and the count
of its presses, so an export equals playback.

## Controllers, crossfades and the pedal

A slider stands for a controller that the file names or uses. A curve bends what it does to one target, from a table of 128 points. Crossfades
between velocities and keys are worked out once, when the key goes down; those between controllers follow the slider. A zone
that is silent by velocity or key takes no voice. Filters and crossfades that a zone does not have cost nothing.

Controller 64 is the slider **Sustain pedal**. Songs keep the length of a note as it was heard, not the pedal, so a song moves this slider
by automation. The worklet message `pedal` moves it for keys played by hand. Zones with `on_loccN` start when their slider enters the range.

## Limits

| What | Most |
|---|---|
| Zones of a sound | 4096 |
| Recordings of a sound, and samples of a song | 1000 |
| Voices | 64; then the quietest released voice, or the oldest held one, fades out |
| Zones one key press plays | 32 |
| Sliders, curves | 32, 64 |
| Memory for the recordings of a sound | 512 MB, checked before anything loads |
| Tables of an SF2 file, texts of an SFZ | 64 MB, 16 MB |
| Contents of a ZIP | 512 MB |
