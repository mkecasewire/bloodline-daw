# Bring in a song from Ableton Live

[First song and guide index](README.md) · [Coming from Ableton Live](from-ableton.md) · [Files and formats](files.md) · [Mixing](mixing.md)

Bloodline opens a Live set (`.als`) and rebuilds its [arrangement](words.md#arrangement) and its Session View. It becomes a new song,
and the one you had open stays under **Project › Songs…** in the project menu.

![Open the project menu and choose Import, then Import from Ableton.](ableton.png)

1. Click the project name at the top left and choose **Import › Import from Ableton…**, then
   **Open one set…**. Or drop the `.als` file on the page. Easier still: drop the whole folder of the project, and its
   recordings come along. With several sets in it, the one saved last opens.
2. A set names its recordings but does not hold them. If the Bloodline Companion is connected (see [Plugins](words.md#plugin) below), it fetches
   those that are still where the set says, also when their drive has another letter now. For the rest, the window
   shows the folder they are in, or one for each drive. Click **Choose folder…** and pick the first one. Then click
   **Add folder…** for the next, until nothing is missing. The next set looks in the same folders by itself, until you
   close or reload the page.
3. Click **Import**. A turning wheel with **Loading your track…** shows that Bloodline is working, also while it reads a large set in step 1. There it
   says how far it is, and **Cancel** stops it. You can go on playing and working on your song meanwhile. A list then says what came in, what changed and what was left out. **More** shows the rest of a long one.
   Click a line that names a [track](words.md#track) to go to it. The song keeps the list: open it again at any time with
   **Project › What the import changed…** in the project menu. **Copy as text** puts it on the clipboard, to send it to somebody.

Each set, [clip](words.md#clip) or preset that you add later gets a list of its own below, with its name and the day. **Remove list** at the
right takes one away; what was imported stays. **Undo** of an import takes its list along.

If you imported without some files, their clips, pads and [samplers](words.md#sampler) wait silently in the song. When you have the files, open the
list, click **Find missing audio…** and choose one folder: it is searched for the files of all imports in the song. A clip
that is longer than its recording then ends with it. Files of a removed list are not looked for. A track that is [frozen](words.md#freeze) must be unfrozen first.

Locators become the parts of the song above the ruler.

Every Live project has folders such as `Samples/Imported`, so two songs can both have a `kick.wav` there. Bloodline takes
such a file only from the folder of the set itself, or if it has the size that the set names. Otherwise it stays missing, and
the window and the list after the import say where a file of the same name is. If you know that
those are the right ones, for example in a folder of sounds that you share between songs, click **Use all** in the window. If you renamed the project, choose its own
folder, with the `.als` file in it, or a larger folder that holds it.

You can also choose just the `Samples` folder of the project. If the set names no sizes, Bloodline then takes the files that
lie at the right place in it and are as long as they were, as long as most of them are there. The list after the import names them.

A large folder can take a while. The window counts the files, and **Stop looking** goes on with what was found so far.
Only files that are there under their old name can be found. If a set points to a drive that you no longer have, look for a
backup of that drive.

In Live, the command **Collect All and Save** in the **File** menu puts all recordings into the folder of the
project first, so that one folder is enough.

| In Live | In Bloodline |
| --- | --- |
| Tracks, groups, returns | The same, with names, colours, volume, [pan](words.md#pan), [mute](words.md#mute), [solo](words.md#solo) and [sends](words.md#send), also before the [fader](words.md#fader) and from one return to another |
| Track [delay](words.md#delay) | The same, up to 200 ms. In [samples](words.md#sample) it is worked out for 44.1 kHz |
| Warped clips | Follow the [tempo](words.md#tempo), also when you change it later |
| Changes of tempo and [time signature](words.md#time-signature) | The same, above the ruler. See below |
| Clips that are not warped | Keep their speed |
| Looped clips | One clip for each time round |
| Note clips | Note clips |
| Drum Rack, Simpler, Sampler | Drum machine or sampler with your recordings |
| [Filter](words.md#filter), [loop](words.md#loop), one voice, glide, one-shot and reverse of Simpler | The same in the sampler |
| Filter and [pitch](words.md#pitch) [envelopes](words.md#envelope) in Simpler and Sampler | [Attack](words.md#attack), decay, sustain and [release](words.md#release). A note can open or close the filter and bend in either direction |
| Drive, a filter that follows note strength or a sine [LFO](words.md#lfo) in [Hz](words.md#hz) | The sampled instrument, even with one recording. Drive softens the [peaks](words.md#peak) before filtering. The LFO can move pitch, cutoff and volume |
| A Sampler with several recordings, or several Simplers in a rack | One instrument with all of them, each on its keys and strengths of the notes, with tuning, level, pan, loop and its [crossfade](words.md#crossfade), reverse, one-voice glide, filter and envelopes |
| A pad of a Drum Rack with several recordings | Up to eight layers, each at the strengths it has in Live. See below |
| A pad of a Drum Rack with [effects](words.md#effect) of its own | A track in a group, with these effects |
| More than 16 pads that are played | A second kit in the same group |
| A Simpler that plays slices | Drum machine with a pad for each slice that is played |
| A warped Simpler | Keeps the tempo of the set. With notes on several keys, the others also play faster or slower |
| Operator | The [Synth](words.md#synthesiser) when it plays one wave, FM when its operators change each other. Pitch, level, envelopes, the pitch envelope, filter, glide, one voice and Spread come along. Its LFO can move pitch, filter, level, pan and FM depth. A drawn wave becomes the closest of four shapes on the Synth. FM uses sines |
| Analog | The Synth, with both [oscillators](words.md#oscillator), sub, one filter, the envelopes, one LFO, vibrato, unison and one voice. Both oscillators share one pitch envelope |
| Wavetable | Our wavetable synth with its pitch, level, envelope, filter, glide, unison and one voice, and up to six connections from the envelopes and LFOs. It uses our tables, so it sounds different |
| Drift | The Synth, with both oscillators, noise, the envelopes, the low-pass filter with what moves it, glide and the voice modes |
| Meld | The Synth, if its engines play basic shapes or swarms. It takes the envelope and the filter of the louder engine |
| Collision | Struck, for Beam, Marimba, Plate, Pipe and Tube with a mallet. One of the two resonators comes along, with its decay, material, hit position and tuning |
| Tension | Strings, for strings that are plucked or hit once: position, stiffness, damping, decay and the mix of the body |
| Electric | The electric piano, with the stiffness of its hammer, the distance of its pickup, tuning and volume |
| Impulse | The drum machine with its recordings: tuning, start, decay, low-pass filter, pan and volume. Stretch and Drive are left out |
| Other instruments of Live, and these six where a set stores them in a form that we do not know | A sound that fits the name of the track, mostly from the Synth |
| Racks | One chain: its devices, in place. Two to four chains with effects: a Split. Other racks with several chains: see below |
| A chain selector that moves, directly or by a macro | Volume [automation](words.md#automation) on the tracks of the rack, with slopes where chains blend. A [launcher](words.md#launcher) clip chooses its chains at the start. On a group, a return or Main, and in a pad of a drum rack, the chains stay as they were when the set was saved. |
| Macros | A macro, if all that it moves came across, up to eight for a track. Otherwise what it sets and automates, on the devices themselves |
| The [MIDI](words.md#midi) effects [Scale](words.md#scale), [Arpeggiator](words.md#arpeggiator), [Chord](words.md#chord), Pitch, Random, [Velocity](words.md#velocity) and Note Length | The same, in front of the instrument, with their automation |
| Common effects, such as [EQ](words.md#eq) Eight, [Compressor](words.md#compressor), Glue Compressor, Multiband [Dynamics](words.md#dynamics), [Reverb](words.md#reverb), Delay and Echo | The closest effect, with its settings. Echo uses Delay |
| Auto Filter and Auto Pan | Filter and Tremolo and pan, with the LFO speed in Hz or the nearest length in [beats](words.md#beat). The filter follows the sound of its own track |
| Drum Buss and Overdrive | Drum [bus](words.md#bus) and [Distortion](words.md#distortion). Check drive, boom decay and compression by ear |
| [Frequency](words.md#frequency) Shifter and Grain Delay | Shifter and Grain cloud. The grain delay time uses the opening tempo |
| Resonators and Vinyl Distortion | Resonators with five notes, and Worn tape and vinyl. The stronger vinyl band colours the whole sound |
| The [sidechain](words.md#sidechain) of Compressor | The same, listening to the same track, with its low, high or band pass |
| The sidechain of a VST2 or VST3 plugin | The plugin listens to the same track, without the [gain](words.md#gain) that Live has there |
| Automation of volume, pan, sends and those devices | The same. A curve becomes a [bent line](automation.md), or a few straight ones close to it |
| Automation that switches tracks and effects on and off | Silence in the volume; bands or mix of the effect |
| Automation of VST3 plugins | The same, also while the plugin is not there |
| Automation of VST2 plugins | The same in the VST3 version, if it takes over the settings and calls this one the same |
| Envelopes inside clips for volume, pan and sends | Part of the automation of the track |
| Envelopes inside audio clips for gain | The [level line](arrangement.md) of the clip |
| Envelopes inside audio clips for a pitch that stays the same | The pitch of the clip |
| Pitch bend, modulation and pressure inside note clips | The same, under the notes. The track bends as far as those clips need, up to 24 [semitones](words.md#semitone) |
| Bend, slide and pressure of single notes (MPE) | The same for the same notes. Slide is their brightness. An instrument that plays all notes alike, or one behind an effect that makes notes, keeps them but does not play them, and the list after the import names its track |
| The sustain pedal inside note clips | Longer notes |
| The pan of Main | A [Stereo](words.md#stereo) tool after the effects of Main |
| Scenes and clips of the Session View | Rows and cells of the [launcher](launcher.md) |

Press **G** to see the launcher. If the arrangement of the set is empty, it opens by itself. As in Live, starting a
scene silences a track whose slot is empty. Tracks without any clip in the Session View go on with the song.
Warped clips and clips with notes follow the tempo there too. Follow actions of clips and scenes and the tempos of scenes come
across; **Any** becomes any other one. A jump to a chosen clip works too, up to row 64.

Colours are the nearest that Bloodline has. A clip keeps its own colour if it looks different from its track. Warped clips in
**Beats** use the stretch setting **Drums**, **Tones** uses **Voice**, **Re-Pitch** uses **Tape**, and all others use **Full**. Clips in
**Beats**, **Tones** or **Texture** can sound different. To choose [another setting](time.md), right-click a clip and open **Stretch**. After the import, clips with dashes under their name are still being stretched.
What plays next comes first, then the rest of what you can hear, then muted tracks. You can play
the set meanwhile.

## Drop a Live preset

Drop one `.adv` or `.adg` file on a track in the arrangement. An instrument replaces the one on that track. Effects go
after those already there. Drop on empty space for a new track. Choose a folder for missing recordings as you would for a
set, then click **Import**. The list shows what changed and what was left out. **Undo** takes back the whole edit.

Drop several presets together to choose which to keep in **My sounds**. The name includes the folder when you drop a folder.
If sounds, MIDI files or sheet music lie beside a preset, Bloodline imports those and names the preset as skipped. Then drop the preset alone.
For presets with recordings or a mix of instruments and effects, drop one at a time on the arrangement. Third-party plugins
in presets are left out.

## Drop a Live clip

Drop an `.alc` file on a track, or on a cell of the launcher, and its clip lands there. Drop it below the tracks and it comes on a
new track, with its instrument, effects and [mixer](words.md#mixer) settings. Choose a folder for missing recordings as you would for a set, then
click **Import**. In a cell it still plays once if it did in Live, and keeps its follow action. A clip without its recording is silent, and **Project audio** lists
the recording as **Missing**. **Undo** takes back the whole edit. Drop one clip at a time.

Tracks that you dragged out of Live as a set of their own can go into the open song: drop the `.als` file and click
**Add to this song**. Several tracks come in as a group. Clips of the Session View then lie one scene after the other on the tracks.

## Look through all your sets

If you have many sets, choose **Import › Import from Ableton…** in the project menu. Click **Choose folder…** and pick the
folder that holds them. Folders inside are searched too. Nothing on your computer is changed.

The list fills while Bloodline reads. A bar shows how many sets were read. For each set the table shows when it was
changed, the version of Live, its tempo, length and tracks, how many recordings are missing, and which plugins you do
not have. The line of a set also names what the import would leave out, or why a set could not be read.

- Tick one or more sets and click **Import**. They open one after the other. **Cancel** brings you back to the list.
- Click the name of a column to sort by it, and again to turn the order round. **Everything is there** shows the sets that
  you can open as they were, **Something is missing** the others, and **Not yet imported** those you have not imported from
  this list since the page was loaded. Cancelling keeps the tick. A set that cannot be read is skipped.
- **Stop** ends the search, and **Go on** takes it up again.
- **Add folder…** adds the sets of another folder. Its recordings are also found for the sets already in the list, so pick
  the folder with your samples too.
- Copies that Live saved in a **Backup** folder are only counted beside their set. **Backups** lists them. If only copies are
  left of a set, the newest stands in the list.
- With the Bloodline Companion, **Look on this computer** finds the sets on all drives without choosing a folder. The
  companion first asks you in its own window, because Bloodline can then see and read every set on your computer. You can
  change your answer there at any time. The folders of Windows and of programs are left out.
- Plugins are checked if the companion is connected. Otherwise the list says how many were not checked.

The list stays until you close or reload the page.

## Changes of tempo

Jumps of the tempo come across as they are, and so do slow changes, as slides. The import cuts a warped
clip where the tempo changes. Where the tempo slides under warped clips, it goes in small steps
instead, with every beat within 5 ms of its place. The list after the import says so.

- The Session View comes in too, and its clips follow the tempo of the song as they do in Live. One that would play more
  than four times faster or slower than its recording somewhere in the song is left out.
- A [bar](words.md#bar) here holds up to 16 notes. In place of 17/8 the signature before it goes on.
- A part of a warped clip more than four times faster or slower than its recording is left out.

## Drum pads with several recordings

The strengths of the chains and of the recordings in a Simpler or Sampler become the borders between the
[layers of the pad](drums.md). Where the recordings fade into each other, **Soft blend** is on for the pad. It reaches up to
ten steps to each side of a border, or as wide as the layers if a fade in Live is longer than that. A strength that nothing plays in Live stays silent.

- A pad plays one recording at a time. Where Live plays several together, you hear the loudest.
- With more than eight layers, those with the most strengths stay, and the ones beside them fill the gaps.
- Each layer keeps its level, pan and tuning. All layers of a pad share the part, decay and filter of the loudest one.

The list after the import says where this makes a difference and names the first recordings that were left out.

## Racks

A rack with one chain leaves its devices on the track. An effect rack with two to four chains becomes a
[Split](each-effect.md) in the same place, on tracks, groups, returns and Main. Each chain is a branch with its level, pan, mute and solo,
and the macros and the automation of the rack reach the branches. A chain that is switched off is a muted branch.

An effect rack stays as described below if

- it has more than four chains, not counting those that are switched off,
- there is a plugin or another rack with several chains in it,
- its chain selector moves, or automation switches the rack on and off,
- the track would have more than 16 effects, with the Split as one of them.

The list after the import names these racks with the reason. A Split has no zones of the chain selector: chains that it passes over stay out, and the
list names them too.

If several chains of any other rack play side by side, the track becomes a group of the
same name with a track for each chain. A key or velocity zone leaves each track its own notes. What stands behind the rack,
the volume, the pan and the sends are on the group. What stands before the rack is on each of its tracks, so change it on
all of them.

If one chain only passes the sound on, as for a parallel compressor, the track stays one track where that sounds the same.
Each other chain becomes a return, and the send of the track is its level.

On a top-level group or a return, a parallel effect rack can use one return per chain and another for their sum.
The filters and plugins stay in their chains. The effects after the rack and the original mixer sit on the sum.
The input and chain faders are down because their sends take the sound before the fader. Change the send to the
sum to turn a chain up or down. A rack on Main first gathers the tracks in a group and includes existing returns
when their routing allows it.

- Chains that are switched off, passed over by the chain selector, or that no note reaches stay out. The list after the
  import names them.
- A rack on a group inside another group, a rack that switches on and off, or a Main rack with returns that also feed
  other returns can stay unsplit. The list names these racks. Their parallel effects stay out and their plugins stay off.
- Racks inside racks are taken apart four deep, and up to 256 tracks, groups and returns in all.

## Plugins

Start the Bloodline Companion and connect it in **Preferences**, **Plugins**, before you import. Bloodline then puts
your VST3 plugins back on their tracks, groups, returns and Main, with the settings that Live saved.

- A **VST2** plugin becomes its VST3 version, if you have that. Its settings come along if the VST3 version accepts them;
  the list after the import says whether it did.
- An instrument that you do not have is played by our Synth. It stays in the song behind that.
  The list after the import says **It stands in, level guessed**: the sound is as loud as our other sounds are, and the fader is as
  in the set. If it does not fit, change **Level** in the Synth.
- A VST3 effect that you do not have keeps its place and settings. It plays as soon as it is installed: open **Preferences**,
  **Plugins** and click **Look for new plugins**.
- To replace all plugins that you do not have, click **… missing plugins** below the list after the import. See
  [Plugins](plugins.md).
- Plugins in racks play too. In a rack that could not be taken apart, they are kept, but switched off.

## What stays behind

- Other MIDI effects, and a Velocity or Note Length that reacts to keys you let go.
- A part of some [grooves](words.md#groove). Clips of notes get the timing and strength of their groove, worked into the notes. Warped recordings get
  its timing, but not its **Quantize** and **Velocity**. What **Random** does stays the same each time you open the song. It can all
  differ a little from Live.
- The time signature of scenes. Launch modes, legato and quantisation of single clips come along, but steps in triplets use the straight
  [grid](words.md#grid) and the shortest is a sixteenth.
- Devices that have no counterpart here, and plugins that your computer does not have. The list after the import names them.
- In Simpler and Sampler, repeating envelopes, other LFO shapes, rates in beats and LFO movement of pan. Drum pads keep
  fewer settings. Drive and movement are approximate. Full filter movement spans six [octaves](words.md#octave) and volume [swings](words.md#swing) by up to
  12 [dB](words.md#db). Loop blends need audio before the loop and can cover up to half of it.
- Other envelopes inside clips: a pitch that moves, other MIDI controllers, and those of devices and plugins.
- Bends of more than 24 semitones, which stop there, and more than 48 for a single note.
- Automation of a VST2 plugin whose VST3 version has no setting with the same name and value.
- A send of a return that would feed itself, directly or through others.
- Automation of the chain selector on a group, a return or Main and in the pads of a drum rack. A plugin macro needs a matching VST3 setting. For a VST2 replacement the setting
  must match by name and value without ambiguity.
- Notes that are switched off. Clips that are switched off come in muted.
