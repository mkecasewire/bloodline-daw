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

**Zones** shows which keys play a recording, and how hard you have to play them: soft at the bottom, hard at
the top. The keys that sound light up.

- **Tune** moves the pitch, in cents. 100 cents are one key.
- **Release length** makes notes ring shorter or longer after you let go.
- **Velocity** at 0 plays soft and hard notes equally loud. They still use different recordings.
- **Level** is the volume.

## Playing styles

Some instruments hold several ways of playing, such as sustained, short and plucked strings.

- Click its button under **Playing style**.
- Or play its key. The keys that change the style show its name in the note editor, usually far below
  the notes. Such a key makes no sound, and the style stays until the next one.
- A song that starts in the middle uses the style that was chosen last before that place.

## Sliders of the instrument

An SFZ file can name its own controls, such as **Bow noise** or **Air**. They become knobs under
**File's sliders**, up to eight. The first ones with a name are used. Like every setting, they can be automated;
the list of settings there calls them **Slider 1** to **Slider 8**.

The modulation wheel and pitch bend do what the file says, both live and from the notes in the song.
In most SF2 files the modulation wheel adds vibrato.

## Instruments you loaded earlier

An instrument that was loaded before this version sounds as it did. **Use everything the file has…** in its
panel asks for the file again and then adds vibrato, playing styles and the rest. Tune, Release length,
Velocity and Level stay. Automation of the instrument is not carried over.

## What is not played

The left end of the panel lists the settings of the file that Bloodline skipped. These are not
supported yet:

- Compressed SoundFonts (SF3) and encrypted instruments.
- Comb and shelf filters, and equalisers, reverb and chorus set in the file.
- Sounds that play only with the pedal, and crossfades between soft and loud or low and high recordings.
- Curves of controllers, and more than eight sliders. The others stay where the file puts them.
- Editing the zones.

## If it does not load

- **The recordings are not in the selection:** you chose just the `.sfz` file. Drop its folder.
- **It needs too much memory:** one sound can use 512 MB. Look for a smaller version, often called
  light or 16-bit.
- **Some recordings were not found:** the keys that need them are silent. Check that the folder is complete.
- MP3, OGG and FLAC recordings work if your browser can read them.
