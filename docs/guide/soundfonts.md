# SF2 and SFZ instruments

[First song and guide index](README.md) · [Play an instrument](playing.md) · [Instruments](instruments.md)

SF2 and SFZ files hold recorded instruments: a piano, strings, a drum kit. An SF3 file is an SF2 file with
compressed recordings, so it is much smaller. Bloodline plays all three on a track. Many are free to download. Check the licence before you publish music made with one.

## Load an instrument

1. Drop an `.sf2` or `.sf3` file on Bloodline. For SFZ, drop the **whole folder** or a ZIP of it, because
   the recordings are separate files beside the `.sfz` file.
2. If the file has more than one sound, click the one you want.
3. The sound gets a track of its own. If the **Instrument** tab of a track is open, that track
   gets the sound instead. Undo brings back what was there.

You can also start from the panel: open the **Instrument** tab, click the name of the instrument
and choose **SF2 / SFZ**. **SF2 or SFZ file…** picks another sound from the same file.

After you [import a MIDI file](files.md), the first line of the list of an `.sf2` or `.sf3` file plays all its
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

## Playing styles

Some instruments hold several ways of playing, such as sustained, short and plucked strings.

- Click the name of the style, beside **SF2 or SFZ file…**, and choose another one.
- Or play its key. The keys that change the style show its name in the note editor, usually far below
  the notes. Such a key makes no sound, and the style stays until the next one.
- A song that starts in the middle uses the style that was chosen last before that place.

## Sliders of the instrument

An SFZ file can name its own controls, such as **Bow noise** or **Air**. They become sliders beside the
others, up to 32. Those with a name come first. If they do not all fit, the arrows beside the settings show the rest.
Like every setting, they can be automated.

The modulation wheel and pitch bend do what the file says, both live and from the notes in the song.
In most SF2 files the modulation wheel adds vibrato.

## Sounds of the pedal

Some pianos have the noise of the pedal, or other recordings while it is down. They get a slider called **Sustain pedal**.

- When you play by hand, the sustain pedal of your keyboard moves it.
- In the song, draw automation for **Sustain pedal**. The lower half is up, the upper half is down. A recorded take keeps your notes
  as long as you heard them, but not these sounds of the pedal.

## Instruments you loaded earlier

An instrument that was loaded before this version sounds as it did. **Use everything the file has…** in its
panel asks for the file again and then adds vibrato, playing styles, crossfades, more sliders and the rest. Tune, Release length,
Velocity and Level stay. Automation of the instrument is not carried over.

## What is not played

The left end of the panel lists the settings of the file that Bloodline skipped. These are not
supported yet:

- Encrypted instruments.
- Peak and noise filters, a second filter, and equalisers, reverb and chorus set in the file.
- More than 32 sliders, or more than 16 movements by controllers for one recording. The others stay where the file puts them.
- Steps and smoothing of controllers, and curves for the velocity drawn point by point.
- Editing the zones.

## If it does not load

- **The recordings are not in the selection:** you chose just the `.sfz` file. Drop its folder.
- **It needs too much memory:** one sound can use 512 MB. Look for a smaller version, often called
  light or 16-bit. The recordings of an SF3 file are unpacked to play, so they need as much as those of the SF2 file.
- **This browser cannot read them:** the recordings of SF3 files are Ogg Vorbis. Update your browser or use another one, or load the
  SF2 file of the same instrument.
- **Some recordings were not found:** the keys that need them are silent. Check that the folder is complete.
- MP3, OGG and FLAC recordings work if your browser can read them.
