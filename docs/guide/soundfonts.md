# SF2, SF3, SFZ, Decent Sampler and MPC instruments

[First song and guide index](README.md) · [Play an instrument](playing.md) · [Instruments](instruments.md)

SF2, SFZ and Decent Sampler files hold recorded instruments such as pianos, strings and drum kits. An SF3 file is an SF2 file with
compressed recordings, so it is much smaller. Bloodline plays them all on a track. Many are free to download. Check the licence before you publish music made with one.

## Load an instrument

1. Drop an `.sf2` or `.sf3` file on Bloodline. For SFZ, drop the **whole folder** or a ZIP of it, because
   the recordings are separate files beside the `.sfz` file.
2. If the file has more than one sound, click the one you want.
3. The sound gets a track of its own. If the **Instrument** tab of a track is open, that track
   gets the sound instead. Undo brings back what was there.

You can also start from the panel: open the **Instrument** tab, click the name of the instrument
and choose **SF2 / SFZ**. **SF2 or SFZ file…** picks another sound from the same file.

After you [import a MIDI file](import.md), the first line of the list of an `.sf2` or `.sf3` file plays all its
parts with that file, each with the sound the MIDI file asks for.

Only the recordings of the sound you choose are kept. They are part of the song, so a saved
project file opens on another computer without the SF2 or SFZ file. Two tracks with the same
instrument share its recordings.

## Decent Sampler

Drop a `.dslibrary` file or the folder containing a `.dspreset` and its recordings. In the command search,
choose **Open a Decent Sampler instrument…** to pick the file or folder. You can also double-click the
instrument in a sample folder. If a recording is missing, choose the whole folder again, including the named file.

Choose a sound to load only its recordings. **Edit zones…** shows which keys play each one.
Groups can change sound with the strength of the note, take turns, or pick a recording at random.
Both random modes can pick the same recording twice. A sound can play on the first key, only when keys overlap
(legato), or when you let go. Tags can limit voices or stop other sounds. For example, a closed hi-hat
can cut off the open one. The normal setting lets the old sound fade with its release.
A loop blend is made in a copy of the recording, and equal-power blends use a straight fade here.

<<<<<<< HEAD
- **Knobs** of the file become sliders in the instrument panel, up to 32, with their names and where they stand. They move
  level, pan, tuning, the envelope, the filter and its resonance, of the whole instrument or a part of it, and the speed and depth of slow movements.
- **Knobs of effects**, such as the amount of the reverb, become [macros](effects.md) of the track, up to eight.
- **A menu or button** that turns groups on and off becomes a playing style: choose it in the panel, or with the keys just
  below the lowest one that sounds. Other menus stay as the file opens.
- **Slow movements** (LFOs) and envelopes of the file move the pitch, filter or level of each note.
- **The modulation wheel** moves what the file gives it.
- **Effects** (filters, EQ, reverb, delay, chorus, phaser, pitch shift, wave folder and shaper, bit crusher, compressor and gain) come onto the
  track in the order of the file, before those already there. Those that are off in the file stay off.
- **The room** of the file, a recording that gives the sound its space, plays in the **Room** effect with the level of the file. If
  its recording is missing or longer than 10 seconds, it is left out and named, and the rest plays.

The first filter of a group works on that group alone. Its other effects come in only if the instrument has one group. The instrument panel names
settings that could not be used.
=======
A loop blend is made in a copy of the recording. Equal-power blends use a straight fade here. Instrument **effects** (filters, EQ, reverb, delay including note
values, chorus, phaser, pitch shift, wave folder and shaper, bit crusher, compressor and gain) are placed on the track
in file order before any effects already there, keeping bypassed or silent ones. Filters inside a group stay on that
group's zones. Convolution and unknown effects are named in the list of settings that could not be used.
>>>>>>> origin/main

## MPC programs

Many sample packs come with programs for the MPC, files that end in `.xpm`. Drop the **folder** of the pack, or a ZIP of it, so that the
recordings are found; capitals in their names do not matter. If there are several programs, choose one.

A preview first says what comes in, what is left out and which recordings are missing. Nothing changes until you click
**Import**, and one undo takes it back.

- **Drum programs:** the first 16 pads go on a drum machine with their tuning, level, pan, low pass, start and end, layers and choke
  groups. Turn on **Other banks** to get the other pads as well, with a track for each 16.
- **Key groups** become an instrument in the Sampler, with their keys, layers, envelopes, filter and loops.

A key group without a root key takes the one that its WAV file names, or else its lowest key. The left end of the instrument panel says which root keys came from
recordings. Many programs write C4 into every file without knowing the pitch, so check the sound if all have the same one.

A pad plays its layers at the strengths that the file gives them, up to eight. It holds one tuning and level for all of them. Envelope times and filter frequencies are estimates, because
the file gives no units for them, so listen and adjust. Only programs saved as XML can be read.

## Make one from your own recordings

![In the project menu, choose Import, then New instrument from recordings.](soundfonts.png)

1. Open the project menu and choose **Import › New instrument from recordings…**, or find it with **Ctrl+K**.
2. Drop all recordings of the instrument on the window, or a folder or ZIP of them. **New instrument from
   recordings…** in the window opens them from a list.
3. Bloodline reads the keys from the names, listens to those without one, and shows the zones.

`Piano C#3 v2.wav` is C sharp 3 and the second layer: a higher number after `v` is for harder playing. Words such as
`soft` and `loud` work too, and several recordings of the same note and layer take turns. C4 is middle C. Should the sounds
show that the names count octaves in another way, all of them move. A recording whose pitch cannot be heard
gets a key of its own, from C2 up.

## Change the zones

**Edit zones…** in the panel of the instrument opens a map. Each box is a zone: from left to right the keys that play it, from
bottom to top how hard they are played. This works for SF2 and SFZ files as well.

- Drag a zone to move it. Its root key goes along, so it sounds as before; hold Alt to leave the root key where it is.
- Drag an edge to change the range. Drag over an empty place to choose several zones, or click them with Shift.
  All chosen zones change together.
- Where zones lie over each other, click again for the next one below. **Previous zone** and **Next zone** go through all.
- Press a zone, or a key below the map, to hear it.
- Drag a number to the right or left, or use the arrow keys. With Shift, a drag is finer and an arrow key takes larger
  steps. Double-click **Tune**, **Level** or **Pan** to put it back.
- In the picture of the recording, drag the red lines for its start and end, and the blue ones for the loop.

The buttons above the map do more at once:

- **Even out loudness** sets the level of every zone so that all are equally loud.
- **Trim silence** starts every zone where its sound begins.
- **Find a loop** looks for a part that repeats without a click, so a held key goes on sounding. The numbers beside the
  loop choose among the best three. The end of the loop fades into its beginning in a copy of the recording,
  and the recording itself stays as it was.

## Use it in other samplers

**Save as SFZ…** in the panel of the instrument saves it as a ZIP with an `.sfz` file and its recordings, as WAV or FLAC. Bloodline
and other samplers open it. In a narrow window it is in the menu behind the name of the instrument. The settings of the panel, such as **Tune** and **Level**, are worked into it. Before you save, the
window names what an SFZ file has no place for.

A kit of the **Drum machine** goes the same way: press **Edit…** below the pads and choose **Save the kit as SFZ…**. Each pad keeps its
key, layers and choke group. Pads such as **Kick**, whose sound is calculated and not recorded, cannot go along.

If you bought a sound, or it came with an app or a plugin, check that you may hand it on.

## Use it in other songs

Click the name of the sound in the panel and choose **Save sound…**. The instrument is then in that
list in every song, with its settings and recordings, and you do not need the file any more.
[Find and keep sounds](sounds.md) says more about your own sounds.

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
**File's sliders**, up to 32. Those with a name come first. If they do not all fit, **More** shows the rest.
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

## If it does not load

- **The recordings are not in the selection:** you chose just the `.sfz` file. Drop its folder.
- **It needs too much memory:** one sound can use 512 MB. Look for a smaller version, often called
  light or 16-bit. The recordings of an SF3 file are unpacked to play, so they need as much as those of the SF2 file.
- **This browser cannot read them:** the recordings of SF3 files are Ogg Vorbis. Update your browser or use another one, or load the
  SF2 file of the same instrument.
- **Some recordings were not found:** the keys that need them are silent. Check that the folder is complete.
- MP3, OGG and FLAC recordings work if your browser can read them.
