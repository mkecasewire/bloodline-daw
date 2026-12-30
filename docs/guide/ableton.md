# Bring in a song from Ableton Live

[First song and guide index](README.md) · [Files and formats](files.md) · [Mixing](mixing.md)

Bloodline opens a Live set (`.als`) and rebuilds its arrangement. This replaces the song
you have open, and you cannot undo it, so [keep a copy](storage.md) first.

1. Click the project name at the top left and choose **Import from Ableton…**, or drop
   the `.als` file on the page.
2. A set names its recordings but does not hold them. Click **Choose folder…** and pick the
   folder they are in. Repeat for other folders until nothing is missing.
3. Click **Import**. A list then says what came in, what changed and what was left out.

In Live, the command **Collect All and Save** in the **File** menu puts all recordings into the folder of the
project first, so that one folder is enough.

| In Live | In Bloodline |
| --- | --- |
| Tracks, groups, returns | The same, with names, colours, volume, pan, mute, solo and sends |
| Warped clips | Follow the tempo, also when you change it later |
| Clips that are not warped | Keep their speed |
| Looped clips | One clip for each time round |
| Note clips | Note clips |
| Drum Rack, Simpler, Sampler | Drum machine or sampler with your recordings |
| Other instruments of Live | The Synth, with a sound that fits the name of the track |
| Common effects, such as EQ Eight, Compressor, Reverb and Delay | The closest effect, with its settings |
| The sidechain of Compressor | The same, listening to the same track |
| Automation of volume, pan, sends and those devices | The same; a curve becomes a few straight lines close to it |
| Envelopes inside clips for volume, pan and sends | Part of the automation of the track |
| Envelopes inside audio clips for gain, and for a pitch that stays the same | Part of the clip, or of the automation of the track |
| The pan of Main | A Stereo tool after the effects of Main |

Colours are the nearest that Bloodline has. All clips are stretched in one way, which is
closest to **Complex** in Live. Clips in **Beats**, **Tones** or **Texture** can sound
different. After the import, clips with dashes under their name are still being stretched.
Those that you can hear come first, then those on muted tracks.

## What stays behind

- The Session View.
- Plugins, and devices that have no counterpart here. The list after the import names them.
- Other envelopes inside clips: a pitch that moves, MIDI controllers, devices, envelopes with a loop of their own, and a
  moving gain on a track with effects.
- Changes of tempo during the song, and sends from one return to another.
- Notes and clips that are switched off.
