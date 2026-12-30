# SF2 and SFZ instruments

[First song and guide index](README.md) · [Play an instrument](playing.md) · [Instruments](instruments.md)

SF2 and SFZ files hold recorded instruments: a piano, strings, a drum kit. Bloodline plays them
on a track. Many are free to download. Check the licence before you publish music made with one.

## Load an instrument

1. Drop an `.sf2` file on Bloodline. For SFZ, drop the **whole folder** or a ZIP of it, because
   the recordings are separate files beside the `.sfz` file.
2. If the file has more than one sound, click the one you want.
3. The sound gets a track of its own. If the **Instrument** tab of a track is open, that track
   gets the sound instead. Undo brings back what was there.

You can also start from the panel: open the **Instrument** tab, click the name of the instrument
and choose **SF2 / SFZ**. **SF2 or SFZ file…** picks another sound from the same file.

After you [import a MIDI file](files.md), the first line of the list of an `.sf2` file plays all its
parts with that file, each with the sound the MIDI file asks for.

Only the recordings of the sound you choose are kept. They are part of the song, so a saved
project file opens on another computer without the SF2 or SFZ file. Two tracks with the same
instrument share its recordings.

## Use it in other songs

Click the name of the sound in the panel and choose **Save sound…**. The instrument is then in that
list in every song, with its settings and recordings, and you do not need the file any more.
[Shape the sound](sound.md) says more about your own sounds.

## Settings

- **Tune** moves the pitch, in cents. 100 cents are one key.
- **Release length** makes notes ring shorter or longer after you let go.
- **Velocity** at 0 plays soft and hard notes equally loud. They still use different recordings.
- **Level** is the volume.

## What is not played

The left end of the panel lists the settings of the file that Bloodline skipped. These are not
supported yet:

- Compressed SoundFonts (SF3) and encrypted instruments.
- Vibrato, tremolo and other slow movement (LFOs), and the envelope that bends the pitch.
- Filters other than low-pass, and equalisers, reverb and chorus set in the file.
- Sounds that play when you let go of a key, or only with the pedal or a connected note.
- Switching between ways of playing with special keys. The first or preset one is used.
- Pitch bend, the modulation wheel and other controllers.
- Editing the zones.

## If it does not load

- **The recordings are not in the selection:** you chose just the `.sfz` file. Drop its folder.
- **It needs too much memory:** one sound can use 512 MB. Look for a smaller version, often called
  light or 16-bit.
- **Some recordings were not found:** the keys that need them are silent. Check that the folder is complete.
- MP3, OGG and FLAC recordings work if your browser can read them.
