# Bloodline

A free, open source digital audio workstation (DAW) that runs in the browser, written in
[Blood](https://github.com/anomalyco/blood). Record, write notes, launch loops, mix with effects and export a finished
song. Your songs and recordings stay on your computer: nothing is uploaded.

**[Try Bloodline in your browser](https://mkecasewire.github.io/bloodline-daw/)** · nothing to install, no account

## Download the desktop app

| Your computer | Download | The file to choose | Help |
| --- | --- | --- | --- |
| **Windows** 10 or 11, 64-bit | **[Download for Windows](https://github.com/mkecasewire/bloodline-daw/releases/tag/app)** | `Bloodline-Setup-….exe` | [Install on Windows](docs/guide/windows.md) |
| **macOS** 13 or newer, Apple or Intel | **[Download for macOS](https://github.com/mkecasewire/bloodline-daw/releases/tag/app)** | `Bloodline-…-mac.dmg` | [Install on a Mac](docs/guide/mac.md) |
| **Linux**: Ubuntu 22.04 or newer, Mint, Debian, Pop!_OS, 64-bit | **[Download for Linux, .deb](https://github.com/mkecasewire/bloodline-daw/releases/tag/app)** | `Bloodline-…-amd64.deb` | [Install on Linux](docs/guide/linux.md) |
| **Linux**: Fedora, Arch, openSUSE and others, 64-bit | **[Download for Linux, AppImage](https://github.com/mkecasewire/bloodline-daw/releases/tag/app)** | `Bloodline-…-x86_64.AppImage` | [Install on Linux](docs/guide/linux.md) |

All the files are under **Assets** on that page. Take the one with the highest number. The app is free, works without the internet,
runs your VST3 and CLAP plugins without a second download, and tells you when there is a new version.

- **Windows** may say "Windows protected your PC", although the file is signed. If you trust it, click **More info**, then **Run anyway**.
- **macOS** blocks the first start, because Apple has not checked the app. [How to allow it](docs/guide/mac.md#install-bloodline)
- **Linux** is an early version that nobody has used on a real desktop yet. Please [tell us](https://github.com/mkecasewire/bloodline-daw/issues) how it goes.

![The demo song in the arrangement. Files are on the left, clips in the middle and the tracks with their volume on the right.](docs/images/arrangement.png)

Bloodline is in early development. [Save a copy](#save-your-work) of every song you care about.

## What is new

- **63 instruments from blood-sound:** pianos, strings, horns, saxophones, woodwinds, mallets, organs and guitars, with nine drum kits.
- **More synths and players:** Junebug, synth-80, Juniper, Minnow and Sibyl from Synthin, a pipe organ, a bass guitar and electric keys.
- **Instruments in windows of their own,** with larger pictures and knobs, also on a second screen.
- **New effects:** Tape machine, Microphone, Bad line, and four measured rooms for Room.
- **Twenty templates,** now with a jazz quartet and a small orchestra.
- **Music from speech:** a spoken recording gets a drummer or a band that follows it.

[Everything that is new](docs/guide/new.md)

## Contents

**Start:** [Download](#download-the-desktop-app) · [What is new](#what-is-new) · [Run Bloodline](#run-bloodline) · [Your first song](#your-first-song) · [Find your way around](#find-your-way-around) ·
[Save your work](#save-your-work)

**Make music:** [Add sounds and files](#add-sounds-and-files) · [Arrange clips](#arrange-clips) ·
[Tempo, grid and loop](#tempo-grid-and-loop) · [Write notes](#write-notes) · [Instruments](#instruments) ·
[Play live](#play-live) · [Record](#record) · [Launch loops](#launch-loops)

**Finish it:** [Mix](#mix) · [Effects](#effects) · [Automation](#automation) · [Export](#export) ·
[Share tracks](#share-tracks-with-a-friend)

**Connect:** [Songs from Ableton Live](#songs-from-ableton-live) · [VST3 plugins](#vst3-plugins)

**Help:** [Preferences](#preferences) · [Keyboard shortcuts](#keyboard-shortcuts) · [When something goes wrong](#when-something-goes-wrong) ·
[What does not work yet](#what-does-not-work-yet) · [All guide pages](#all-guide-pages) · [Contribute](#contribute)

## Run Bloodline

**In the browser:** open **<https://mkecasewire.github.io/bloodline-daw/>** in a current desktop version of Chrome, Edge or Firefox. Songs belong to the
address and the browser in which you made them, so always open the same one. A page may only make sound after you click it.

**As a program:** [download it](#download-the-desktop-app) for Windows, macOS or Linux. To bring your songs over, choose
**Back up all songs…** on the website, then **Bring songs from your browser…** in the program. After that, each keeps its own songs.

### Build it yourself

You need this only to change the code.

1. Install [Git](https://git-scm.com), [Node.js](https://nodejs.org) 20 or newer, and Clang 16 or newer with `wasm-ld`, which is part
   of LLVM's `lld`. On Ubuntu 24.04, run `sudo apt install clang-18 lld-18` and then `export PATH=/usr/lib/llvm-18/bin:$PATH`.
   On Windows, [LLVM's installer](https://github.com/llvm/llvm-project/releases) has both.
2. Download Blood **0.0.30**, exactly this version, for your system from its
   [release page](https://github.com/anomalyco/blood/releases/tag/v0.0.30). Unpack it, keep `blood` and its `std-store` folder
   together, and add that folder to your `PATH`.
3. Get Bloodline and build it. This takes a few minutes.

   ```sh
   git clone https://github.com/mkecasewire/bloodline-daw.git
   cd bloodline-daw
   blood pkg fetch
   node tools/build.mjs
   ```

4. Start it, and open <http://localhost:4173>. Leave the command running while you work.

   ```sh
   node tools/serve.mjs
   ```

To update later, run `git pull` and `node tools/build.mjs` again, then reload the page.

## Your first song

This makes eight bars with drums, chords, bass and a melody. You need no recordings and no keyboard.

1. Click the project name, **Untitled**, at the top left. This is the **project menu**. Choose **Play and write › Ideas**.
2. Keep **Backbeat**, **4** bars and all four parts. Click **Listen**. Click **Another** beside a part for a different version.
3. Click **Add to song**, then **Close**. Four clips appear, one for each part, and all are selected.
4. Press **Ctrl+D** to repeat them, and **W** to see the whole song.
5. On the Melody track, click the name strip at the top of the first clip and press **Delete**. The melody now comes in halfway.
6. Press **Home**, then **Space** to listen. **Space** pauses too.
7. Press **Ctrl+S** to save a copy that you can go on editing.
8. Click **Export…** at the top right, then **Export**, to get a WAV that plays anywhere.

If something goes wrong, press **Ctrl+Z**. The [same song with pictures](docs/guide/README.md) is in the guide.

Other ways to begin, in the middle of an empty song:

- **Load the demo song** gives you a finished arrangement to take apart.
- A template: **Beat** has drums and bass, **Song** has 16 bars with groups and a reverb, **Voice** is one track ready to record, and
  **Loops** opens an empty launcher grid. Sixteen more start a style, from house and lo-fi to a jazz
  quartet, a small orchestra and a podcast, and can be heard before you choose. [More about templates](docs/guide/templates.md)
- Drop audio, MIDI or Ableton files anywhere on the page.

## Find your way around

| Where | What it is |
| --- | --- |
| Top left | The **project menu** (the name of the song), and Undo and Redo |
| Top middle | Tempo, time signature, metronome, Play, Stop, loop, Record and the position |
| Top right | Grid and Snap, **Import audio**, **Export…**, **Launch**, the piano, **Mixer**, **?** and the gear for preferences |
| Strip below the top | A map of the song. Drag the box to move around and pull its sides to zoom. |
| Left | **Project audio**, the files in the song, and **Sounds**, the built-in ones |
| Middle | The **arrangement**. Time runs from left to right, each row is a track and each block is a **clip**. |
| Right | The tracks: record (**R**), mute (**M**), solo (**S**), volume, pan and effects (**FX**) |
| Bottom | The details of what you selected: clip, instrument, effects or notes. The last line gives hints. |

Four things help everywhere:

- **Ctrl+K** finds any command, track, clip or file. Type what you want to do.
- **Right-click** almost anything for its menu. A line with **›** opens more, and this guide writes that as **Time › Groove…**. Point
  at a grey line to read what it needs.
- **Ctrl+Z** undoes nearly everything. To go back many steps, press **Ctrl+K** and choose **Undo steps…**.
- **Double-click** a value to type it or a slider to reset it. In effects and instruments, hold **Shift** for finer steps.

On a Mac, use **Command** for Ctrl and **Option** for Alt. **Guide** in the project menu has all of this inside the app, with a search.

## Save your work

Bloodline saves the song in this browser as you edit. Look for **Saved** beside its name. The browser keeps all your songs, and
**Project › Songs…** lists them. Clearing site data erases them, so keep files of your own.

| To do this | Choose |
| --- | --- |
| Name the song | **Project › Rename** in the project menu |
| Keep an editable copy, with its recordings | **Save a copy**, or **Ctrl+S**. You get a `.bloodline` file. |
| Open such a file | **Open file**, or **Ctrl+O**. It becomes a song of its own. |
| Go to another song | **Project › Songs…** |
| Keep all songs in one file | **Project › Back up all songs…** |
| Try another version of a song | **Variants** at the top of a wide window |
| Go back to how it was earlier | **Project › Earlier versions…**. Bloodline keeps one about every ten minutes while you work. |
| Start afresh | **New project**. The song you had stays in **Songs…**. |

After a crash, open the same address again. The song comes back as it was a second or two before, and so does a recording that was
under way. [More about saving](docs/guide/storage.md)

## Add sounds and files

- **Your files:** drop them on a track, or below the tracks for a new one. **Import audio** places them at the start marker, several files on
  separate tracks. WAV and AIFF work in every browser. MP3 and FLAC depend on the browser.
- **A whole folder:** drop it, or choose **Import › Import a folder…**. It goes to **Project audio**, and you drag out what you need.
- **Built-in sounds:** click **Sounds** beside **Project audio**. Drum hits, loops and single sounds are in groups. Turn on **Auto** to hear each one as you
  click it. Loops come at the tempo of the song, and **Key of the loops** sets their key.
- **Your sample library:** in **Sounds**, click **Add a folder…**. Nothing is copied until you place a sound, and a star keeps favourites.
- **MIDI:** choose **Import › Import MIDI** or drop a `.mid` or `.kar` file. Each part gets a track with a fitting instrument.
- **Sheet music:** choose **Import › Import sheet music…** or drop a MusicXML file (`.musicxml`, `.mxl`) from MuseScore, Sibelius, Finale or
  Dorico. Repeats and endings are played out.
- **Songs from other programs:** the menu **Import** has REAPER, DAWproject (Bitwig Studio, Studio One, Cubase), Guitar Pro, Audacity, LMMS, Renoise
  and tracker modules. A list says what stays behind. For Ableton Live, see [below](#songs-from-ableton-live).
- **A video to score:** drop one video. It opens in a small window and keeps step with the song.

[More about files and formats](docs/guide/files.md)

## Arrange clips

**Where you grab a clip decides what happens:**

| Grab | To |
| --- | --- |
| The name strip at its top | Select it, or drag to move it. **Ctrl+drag** copies. Shift+click adds to the selection. |
| The left or right edge | Make it shorter or longer |
| The small square below the name strip | Fade in or out |
| The waveform | Select a stretch of time, also across tracks |
| The waveform with **Ctrl+Alt** | Slide the sound inside the clip |

A clip dropped on another one on the same track **replaces** what it covers. To hear both, use two tracks.

Everyday commands, also in the right-click menu:

- **Split** at the start marker with **Ctrl+E**, and **Join** two pieces with **Ctrl+J**. Click the ruler above the tracks to set the marker.
- **Duplicate** with **Ctrl+D**, or choose **Edit › Repeat…** for many copies.
- **Blend two touching audio clips** with **Edit › Crossfade**, or drag a fade square across the edge.
- **Name the parts of the song,** such as Verse, with **Shift+M** at the start marker. Click a name to go there.
- **Move whole sections:** select a stretch of time and choose **Time › Insert silence here**, **Remove this time** or **Repeat this time**.
  These work on every track.

For one audio clip, the menu has more:

| Menu | What it offers |
| --- | --- |
| **Sound** | **Effect…** on just this clip, **Clean up…** for noise, hum, clicks and pauses, **Add backing voices…**, **Cut at hits…**, **New beat from this loop…**, **Play as instrument**, **Find key and chords** and **Split into parts…** |
| **Edit audio** | Reverse, normalise, remove silence at the ends, make mono, swap left and right, and **Find its parts…** to name the verse and chorus of a finished song |
| **Time** | **Beats…** to make a live recording keep time, and **Cut out pauses…** |
| **Stretch** | **Tempo and pitch…**, **Correct pitch…** for a voice and **Fit to the song** |
| **Notes** | **Turn into notes…** writes notes from a melody or a beat, and **Music from speech…** gives a spoken recording a band |

To add a track, use **Audio track**, **Instrument track** or **Return** below the tracks on the right. The small arrow beside a track name opens its menu, with its
colour, **Rename**, **Duplicate** and **Group**. Drag a name to reorder tracks. [More about the arrangement](docs/guide/arrangement.md)

## Tempo, grid and loop

- **Tempo:** click the number at the top and type 20 to 400, or click **Tap** on each beat. **4/4** beside it sets the time signature.
- **Metronome:** click it to switch it on. Right-click it for its level, its sound and when it clicks.
- **Grid:** with **Snap** on, clips follow the lines. Hold **Alt** while you drag to ignore them. **Grid** sets how fine they are.
- **Loop:** select clips or time and press **Ctrl+L**. Drag the ends of the loop strip above the ruler to change it, and press **Ctrl+L** with nothing
  selected to switch it on or off.
- **Recordings at another tempo:** select an audio clip and click **Follow tempo** at the bottom. It keeps its length in bars and its pitch when the tempo changes.
- **Tempo changes within a song:** right-click the ruler and choose **Tempo and time signature…**.

[More about time and tempo](docs/guide/time.md)

## Write notes

Notes live in **note clips** on a track with an instrument.

![The note editor below the arrangement, with chords as bars on a piano grid and their velocities underneath.](docs/images/note-editor.png)

1. Click **Instrument track** on the right, or press **Alt+Shift+T**. A synth opens at the bottom.
2. Double-click an empty spot on the track to make a clip and open the editor.
3. With **Draw** on, click to add a note and drag to the right to make it longer.
4. Press **Space** to listen. You can go on drawing meanwhile.

| To | Do this |
| --- | --- |
| Move, copy or lengthen notes | Drag them, **Ctrl+drag** them, or drag their right end |
| Select several | Switch to **Select** and drag a box |
| Play louder or softer | Drag the columns under **Velocity** |
| Tighten the timing | **Quantise** |
| Stay in a key | Choose the scale, such as **C major**, and switch on **Scale** |
| See only the keys you use | **Fold** |
| See the chords while you write a bass | **Other parts** |
| Strum, arpeggiate, reverse or vary | **Change notes…** |
| Add swing | Right-click the clip and choose **Time › Groove…** |
| Let a note play only sometimes | Click **Velocity** at the left of the strip and choose **Chance** |
| Bend notes or add vibrato | The same menu: **Pitch bend**, **Modulation** or **Pressure** |

For a beat, **Play and write › Drum steps** in the project menu gives you a grid of squares to click. To print a part, choose
**Save and send › Export sheet music**, or **Show as sheet music** to print it from the browser. [More about notes](docs/guide/notes.md), [ideas and drum steps](docs/guide/ideas.md) and
[other tunings](docs/guide/tunings.md)

## Instruments

Click the small keys beside **FX** on a track to open its instrument. Click the kind of instrument to change it, and the name of the sound for presets.
**Window** in its title opens it in a window of its own.

| Instrument | Good for |
| --- | --- |
| **Synth**, **FM synth**, **Wavetable** | Basses, leads and pads. All three have unison, glide and LFOs. |
| **Phase synth**, **Harmonics** | Glassy keys, hollow basses and sounds that change slowly |
| **Bass line** | Sliding, squelching basses |
| **Piano** | Grands and uprights with pedals, a lid and felt, made by calculation |
| **Strummed guitar** | Guitars with six or twelve strings and a ukulele that find the grip of your chord and strum it |
| **Bass guitar** | Four or five strings played with fingers, a pick, slap or pop |
| **Electric keys** | Electric pianos with tines, reeds or plucked strings, in sixteen sounds |
| **Pipe organ** | A church organ with twelve stops, pedals and a swell box |
| **Organ**, **Electric piano**, **Strings** | Keys, and plucked or struck sounds |
| **String section** | Violins, violas, cellos and basses with up to sixteen players a note: long, short, plucked or trembling |
| **Struck** | Bells, bars, bowls, glass and plates |
| **Accordion** | Accordion, harmonica and melodica |
| **Winds and brass** | Flutes, reeds and brass, alone with slurs or as a section |
| **Chip** | Beeps, quick chords and drums like those of early computers |
| **Sampler** | One recording across the keyboard |
| **Drum machine** | 26 kits, from trap and brushes to hand percussion, or your own recordings on 16 pads, up to eight layers each |
| **Drum synth** | Electronic kicks, snares, hats and more made from scratch, on 16 pads |
| **Acoustic drums** | A drummer in a room, with sticks, brushes or mallets, made from scratch |
| **Kick maker** | A kick drawn as two curves, with a click, in the key of the song |
| **Granular** | Clouds of sound made from a recording |
| **Drone** | One held note that keeps changing |
| **Transitions** | Risers, falls, impacts and snare rolls that end on the beat |
| **Pianos**, **Plucked strings**, **Bowed strings**, **Horns and saxes**, **Woodwinds**, **Mallets and bells**, **Organs and accordion** | The instruments of blood-sound, from a felt upright to a tuba, with settings for how each is played |
| **Nine drum kits** | Different drummers and drums for the same beat, from brushes to electronic |
| **Junebug**, **synth-80**, **Juniper**, **Minnow**, **Sibyl** | Warm synths from Synthin for pads, brass, basses, leads and bells, with 160 sounds together |
| **Four sounds** | A point that glides between the sounds in the corners of a square |
| **Bloodsynth** | 90 calculated pianos, mallets, drums, strings, winds, basses, leads and pads in one instrument |
| **Drip Synth** | 377 small synth, bass, FM, keyboard and drum sounds with knobs, chords and an arpeggiator |
| **Six operators** | Electric pianos, bells and basses from six sine waves, with voices from `.syx` files |
| **Patchwork** | Sounds that you build yourself from up to sixteen boxes and the cables between them |
| **Voices** | A choir or a singing robot, from one to eight singers for each note |
| **SF2 / SFZ** | Recorded pianos, strings and kits from a file. Drop the `.sf2` or `.sf3` file, or the whole folder of an `.sfz`. |
| **Hardware synth** | A device on your desk, played over MIDI |
| **Plugin…** | A plugin on your computer. See [VST3 plugins](#vst3-plugins). |

To use your own version of a sound in other songs, click its name and choose **Save sound…**.
[More about instruments](docs/guide/instruments.md), [SF2 and SFZ](docs/guide/soundfonts.md) and [your own sounds](docs/guide/sounds.md)

## Play live

1. Select a track with an instrument and click the piano at the top right.
2. Play with the computer keyboard: **A** to **'** are the white keys, and **W E T Y U O P** the black ones. **Z** and **X** change the octave, **C** and **V** the
   strength.
3. For a MIDI keyboard, click **Use a MIDI keyboard** and allow it in the browser. This works in Chrome, Edge and Firefox. The pedal, wheels and aftertouch work too.

**Esc** gives the letters back to the shortcuts. If you played something good and nothing was recording, press **Shift+R** to keep it.

For wrong keys that sound right, chords from one key or an arpeggio, open **FX**, then **+ Add › Notes**. [More about effects on notes](docs/guide/note-effects.md)

## Record

**A voice or a real instrument**

1. Click **Audio track**, then **R** on the track. Allow the microphone when the browser asks, and choose your device at the bottom left.
2. Play the loudest part. If it says **Too loud**, turn down the input on your device.
3. Click the ruler where the take should start and choose a **Count-in**.
4. Press the round **Record** button at the top. Press **Space** to stop.

**Notes:** press **R** on a track with an instrument, then record in the same way and play. Audio and notes can be recorded together, on as many
tracks as you armed.

- **Several takes:** switch on the loop and record. Each round is a take. Right-click the clip and choose **Takes › Show takes**, then drag
  over the best part of each.
- **Hear yourself** plays your input through the effects of the track. Use headphones.
- **The song itself:** click the input of an armed track and choose **Main**, a group or another track under **From the song**.
- **Takes that land late:** click **Measure delay** once, with the microphone near the speaker.
- **Tune first:** choose **Play and write › Tuner**.

Chrome and Edge pass on at most two inputs of an audio interface. [More about recording](docs/guide/recording.md)

## Launch loops

The launcher is a grid of loops for trying ideas while the song plays. Press **G** or click **Launch**. Each column is a track, and each row is a set of
loops that belong together.

![The launcher with one row of four loops. Each has a Go button, and each track has Back and Stop.](docs/images/launcher.png)

- **Fill it:** drag files or sounds onto cells. In the arrangement, right-click a clip and choose **Edit › Copy to launcher**. Double-click an empty cell on an instrument track to write notes.
- **Play it:** click **Go** on a cell or a whole row. Loops wait for the next beat or bar, as chosen at the top. **Stop** silences a track, and
  **Back** returns it to the song.
- **Record into it:** arm a track and press the round button in an empty cell. Press it again, and what you played goes on as a loop.
- **Let it run:** right-click a cell and choose **What follows…** to have another one take over by itself.
- **Use pads:** right-click a cell and choose **Assign to a controller…**. The keys **1** to **9** launch rows.
- **Keep it:** click **Capture** before you launch. What you did becomes clips in the song.

An export contains the arrangement, not the launcher, so capture what you want to keep. [More about the launcher](docs/guide/launcher.md)

## Mix

Press **M** or click **Mixer** to see the tracks side by side.

![The mixer. Each track has its effects, a send to the reverb, pan, a fader and a meter.](docs/images/mixer.png)

- **Balance:** drag the faders. Lower a track instead of raising the others. If a meter turns red, turn something down.
- **Groups:** **+ Group** puts the selected tracks under one fader with effects of its own.
- **Returns:** **+ Return** makes a track for one effect that others share, such as a reverb. Set its **Mix** to 100%, then turn up the
  send on each track.
- **Make room for the kick:** put a **Compressor** on the bass and choose the kick's track under **Sidechain**. Or add **Duck to the beat**, which needs no kick track.
- **Heavy tracks:** choose **Freeze and flatten › Freeze** in the track menu to play finished audio instead. **Unfreeze** brings everything back.
- **Loudness:** click **LUFS** beside **Main** in the arrangement.
- **A second opinion:** **Finish and share › Check the mix** lists likely problems, such as clipping or hum. **Match a song…** suggests settings that bring your
  mix closer to a song you like.

[More about mixing](docs/guide/mixing.md)

## Effects

Click **FX** on a track, a group, a return or **Main**, then **+ Add**. Sound runs through the list from top to bottom, up to 16 effects.

![The equaliser on a drum track, with four bands to drag.](docs/images/effects.png)

| In the menu | Effects |
| --- | --- |
| At the top | **Plugin…**, Equaliser, Compressor, Reverb |
| **Delay and tape** | Delay, Tape machine |
| **Loudness and tone** | Limiter, Gate, Transient shaper, Dynamic EQ, Multiband compressor, Equaliser 8, Make room, Steady level, Clipper, Harshness, De-esser, Noise remover |
| **Colour** | Saturator, Bitcrusher, Amp, Amp capture, Filter, Microphone, Resonators, Worn tape and vinyl, Bass and air, Distortion, Vowels, Wooden body |
| **Movement** | Chorus, Flanger, Phaser, Shifter, Tremolo and pan, Step effect, Rotating speaker, Doubler, Volume shape, Duck to the beat, Glitch, Endless |
| **Space and voice** | Stereo tool, Room, Vocoder, Echo, Drawn echoes, Space, Pitch and harmony, Grain cloud, Live tuning, Freeze and blur, Width, Around the head |
| **Split, buses and more** | Split, Channel strip, Drum bus, Glue, Deep end, Phase fit, Looper, Crowd, Throw, Stop and start, Sing back, Bad line |
| **Notes** | Arpeggiator, Chord, Scale, Note echo, Step pattern, Which notes, Rhythm, Follow the chords, Canon, Hold, Smooth chords, Bass player. **Single notes** has Velocity, Note length, Pitch, Random, Human touch, Ornaments. These change notes before the instrument plays them. |

- **On** switches an effect off for a moment, so you can compare. **A** and **B** hold two versions of its settings.
- **Match level** makes the effect as loud as the sound without it, for a fair comparison.
- Drag an effect onto another track to move it. Hold **Ctrl** to copy it.
- **Chains** saves all effects of a track for other songs.
- Right-click a slider and choose **Move with a macro…** to turn several settings with one knob.

[What each effect does](docs/guide/effects.md)

## Automation

Automation changes a control while the song plays, such as a fade or a filter that opens.

1. Click a track, then **Automation** at the top right. A lane opens below it.
2. Click in the lane to add points, and drag them. The value moves evenly from one to the next.
3. Click the name beside the lane, such as **Track / Volume**, to choose another control.

- **By hand:** click **Write**, play the song and move a control. Bloodline draws the lane.
- **From a control:** right-click it and choose **Show automation lane**.
- **Without a lane:** right-click a control and choose **Move by itself** to have it swing in time with the song or follow another track.

A blue control follows its lane, so change the lane or use **Write**. [More about automation](docs/guide/automation.md)

## Export

<img src="docs/images/export.png" width="420" alt="The export window with its choices for files, range, format, bit depth, sample rate and peak level.">

Click **Export…**, choose what you need and click **Export**. The file arrives in your downloads.

| Choice | What you get |
| --- | --- |
| **Whole mix** | One finished file: WAV, AIFF, FLAC, MP3, Opus or AAC, or several formats at once. Not every browser has Opus and AAC. |
| **Every track on its own** | A ZIP with one file for each track, in any of the formats, all equally long, for another program |
| **Whole song**, **Loop**, **Selection**, **Each part** | How much of the song. **Each part** needs [named parts](#arrange-clips). |
| **With the video** | Your video with the finished music. It shows when the song has one. |

Muted tracks are left out. If one track is soloed, only that one is in the file, so check **M** and **S** first.

**For streaming or release,** choose **Finish and share › Finish for release…**, pick a goal such as **Streaming** (−14 LUFS), compare before and after, and
save the WAV. **Export MIDI** and **Export sheet music** are under **Save and send**. [More about export](docs/guide/export.md) and [finishing a
mix](docs/guide/finish.md)

## Share tracks with a friend

Select the tracks and choose **Save and send › Send tracks…** in the project menu. You get a `.bloodtracks` file with their clips, notes, effects and recordings, and send it yourself.
Your friend drops it on Bloodline, listens to it alone or with their song, and picks what to add. To share the whole song, send the file from **Save a copy**.
[More about swapping tracks](docs/guide/sharing.md)

## Songs from Ableton Live

An import makes a new song. The one you have open stays in **Project › Songs…**.

1. Drop the whole folder of the Ableton project on the page, so that its recordings come along. Or choose **Import › Import from Ableton…**, then
   **Open one set…** for a single `.als` file.
2. If recordings are missing, the window names their folder. Click **Choose folder…**, and **Add folder…** for more. In Live,
   **File › Collect All and Save** puts them all in one place beforehand.
3. Click **Import**, and read the list of what came in, what changed and what was left out. **Project › What the import changed…** opens it again.

Clips, warping, notes, tracks, groups, returns, automation, tempo changes, the Session View, racks and many of Live's devices come across. Instruments and effects of
Live become the closest ones here, so they can sound different. VST3 plugins come back if the companion runs.

With many sets, choose **Choose folder…** in the same window. The list shows for each set what is missing before you open it.
[The full list of what comes across](docs/guide/ableton.md)

## VST3 plugins

A web page cannot run plugins, so a small program, the **Bloodline Companion**, does it. You need it only for VST3 and CLAP plugins.

**In the [desktop app](#download-the-desktop-app)** the companion is already inside. Open **Preferences › Plugins**, click **Look for new plugins**, and go on
with [using them](#use-your-plugins).

**On the website** you connect it once. There is a download for Windows, Mac and Linux. On Windows 10 or 11:

1. Download **BloodlineCompanion.exe** from its [download page](https://github.com/mkecasewire/bloodline-daw/releases/tag/companion), put it in a
   folder where it can stay, and open it. Nothing is installed. The file is signed, but Windows may still say "Windows protected your PC" at first. If you
   trust the download, click **More info** and **Run anyway**. You can also [build it yourself](companion/README.md).
2. In Bloodline, open **Preferences › Plugins** and click **Show a code**. If the browser asks whether
   the page may access other apps and services on this device, choose **Allow**.
3. Type the six digits from the companion's window and click **Pair**. The browser remembers this.
4. Wait for the scan. After you install another plugin, click **Look for new plugins**.

On a Mac, get the file that ends in `mac.zip` from the same page, open it, and drag **Bloodline Companion** into your **Applications** folder. The first time,
macOS blocks it, because Apple has not checked it: [how to allow it](docs/guide/plugins.md#on-a-mac). Then go on with step 2.

On Linux, get the file that ends in `linux.tar.gz` from the same page, unpack it, put the folder where it can stay and open **BloodlineCompanion** in it.
Then go on with step 2. It needs GTK 3 and plugins made for Linux: [where they must lie](docs/guide/plugins.md#on-linux).

### Use your plugins

- **An effect:** **FX**, **+ Add**, **Plugin…**.
- **An instrument:** open the instrument of a track, click its kind and choose **Plugin…**.
- **A plugin's own window:** select it and click **Open its window**.
- **Its knobs over time:** click **Automate a setting…**.
- **Plugins you do not have,** for example after an import: press **Ctrl+K**, choose **Missing plugins…** and pick a replacement.

On the website, next time click **Launch Bloodline Companion App** at the top of the page, and keep the companion running while you work. It works with
the website in Chrome and with Bloodline on your own computer. If you downloaded the companion before 31 December 2026, download it again: older ones do not
accept the website. VST2 plugins do not run. [More about plugins](docs/guide/plugins.md)

## Preferences

Click the gear at the top right.

| Page | What you set |
| --- | --- |
| **Audio** | Where the sound goes |
| **Appearance** | A light, dark or high contrast theme or your own colours, the size from 80% to 150%, less motion and the language |
| **Keyboard** | Your own shortcuts |
| **Files** | How much space each song uses, backups, and a request to keep your songs safe when space runs low |
| **Plugins** | The connection to the companion, and your plugins |
| **Controllers** | MIDI boxes with pads and knobs |
| **Sync** | Send the beat to drum machines and other programs over MIDI, or follow theirs |

## Keyboard shortcuts

| Keys | What they do |
| --- | --- |
| **Space** / **Shift+Space** | Play from the start marker or pause / go on from where you paused |
| **Home** | Go to the beginning |
| **Ctrl+K** | Find any command |
| **Ctrl+S** / **Ctrl+O** | Save a copy / open a file |
| **Ctrl+Z** / **Ctrl+Shift+Z** | Undo / redo |
| **Ctrl+C**, **Ctrl+X**, **Ctrl+V** | Copy, cut, paste |
| **Ctrl+D** | Duplicate |
| **Ctrl+E** / **Ctrl+J** | Split / join |
| **Ctrl+L** | Loop the selection, or switch the loop on or off |
| **Delete** | Delete the selection |
| **W** / **Z** / **Shift+Z** | See the whole song / the selection / the view before |
| **+** / **-**, also with **Ctrl** | Zoom in / out |
| **M** / **G** | Mixer / launcher |
| **R** / **Shift+R** | Record panel / keep what you just played |
| **A** / **L** | Automation of the track / level line of the clip |
| **Alt+T** / **Alt+Shift+T** | New audio track / instrument track |
| **Shift+M** | Name a part of the song |
| **F2** | Rename |
| **Esc** | Cancel, or close a panel |

**?** at the top right shows a reminder, and you can change the keys in **Preferences**. [All shortcuts](docs/guide/shortcuts.md)

## When something goes wrong

| Problem | Try this |
| --- | --- |
| No sound at all | Click the page once. Read the line at the top or the bottom left, which names the reason. Check **Preferences › Audio**. |
| One track is silent | Look for a lit **M**, or an **S** on another track. A note clip needs an instrument. |
| The sound crackles | Close other programs, or freeze heavy tracks. |
| A slider does not move | It follows automation or a macro. Right-click it. |
| The microphone does not open | Allow it in the browser's settings for this page, and close other programs that use it. |
| **Not saved** beside the name | Keep the page open and press **Ctrl+S**. |
| My song is gone | Open the same address in the same browser, then look in **Project › Songs…** and **Project › Earlier versions…**. |
| Plugins are not found | Check that the companion runs, then click **Look again** in **Preferences › Plugins**. |

[More about sound problems](docs/guide/sound.md). If you found a fault, [open an issue](https://github.com/mkecasewire/bloodline-daw/issues) and say which
browser you use, what you did and what happened.

## What does not work yet

- Your songs live in one browser, or in the desktop app, on one computer. Nothing copies them elsewhere, so [keep backups](#save-your-work).
- On the website, VST3 and CLAP plugins need the companion on your computer. VST2 plugins do not run.
- Bloodline opens MP3 files only where the browser can. It exports them in every browser.
- An import from Ableton Live or another program leaves some things out. The list after it says what.
- Safari has no MIDI, and Bloodline has not been tested in it. It is made for a computer with a mouse, not for phones.

## All guide pages

These pages are also in the app under **Guide**.

| Topic | Pages |
| --- | --- |
| Install | [Windows](docs/guide/windows.md) · [Mac](docs/guide/mac.md) · [Linux](docs/guide/linux.md) |
| Start | [First song](docs/guide/README.md) · [Templates](docs/guide/templates.md) · [What is new](docs/guide/new.md) |
| Files | [Files and formats](docs/guide/files.md) · [Saving and backups](docs/guide/storage.md) · [Swap tracks](docs/guide/sharing.md) · [Coming from Ableton Live](docs/guide/from-ableton.md) · [Songs from Ableton Live](docs/guide/ableton.md) · [Songs from other programs](docs/guide/import.md) |
| Make | [Arrangement](docs/guide/arrangement.md) · [Time and tempo](docs/guide/time.md) · [Notes](docs/guide/notes.md) · [Chords](docs/guide/chords.md) · [Lyrics](docs/guide/lyrics.md) · [Ideas, drummer and drum steps](docs/guide/ideas.md) · [Launcher](docs/guide/launcher.md) · [Recording](docs/guide/recording.md) · [Playing](docs/guide/playing.md) · [Practise](docs/guide/practice.md) |
| Sounds | [Instruments](docs/guide/instruments.md) · [SF2 and SFZ](docs/guide/soundfonts.md) · [Tunings](docs/guide/tunings.md) · [VST3 plugins](docs/guide/plugins.md) · [Own sounds](docs/guide/sounds.md) · [Drums](docs/guide/drums.md) · [Sound problems](docs/guide/sound.md) |
| Finish | [Mixing](docs/guide/mixing.md) · [Effects](docs/guide/effects.md) · [Check a mix](docs/guide/check-mix.md) · [Automation](docs/guide/automation.md) · [Finish for release](docs/guide/finish.md) · [Album](docs/guide/album.md) · [Export](docs/guide/export.md) |
| Keys and touch | [Keyboard and mouse shortcuts](docs/guide/shortcuts.md) · [Tablets, pens and phones](docs/guide/touch.md) |

## Contribute

The audio engine, the project model and the interface are all Blood, compiled to WebAssembly. JavaScript connects
them to browser features such as audio, MIDI, files and storage. [docs/architecture.md](docs/architecture.md) explains how it fits together, and
[AGENTS.md](AGENTS.md) has the setup, the rules and which
checks to run for a change.

## License

[MIT](LICENSE)

The 63 instruments of [blood-sound](https://github.com/anomalyco/blood-sound) by Anomaly use the [MIT licence](bloodsound/LICENSE).
The [credits for the recordings](bloodsound/THIRD-PARTY-NOTICES.md) travel with the instruments.

Sounds from [Bloodsynth](https://github.com/LordEmonad/bloodsynth) by The Emonad Foundation, under the [MIT licence](bloodsynth/LICENSE).

Drip Synth by Dotan J. Nahum: [Drip Synth](https://github.com/jondot/dripsynth), under the [MIT licence](drip/LICENSE), with a part under the
[Apache licence 2.0](drip/LICENSE-Apache-2.0.txt). The [notice](drip/NOTICE) says which.

The sound engine of Six operators comes from Music Synthesizer for Android and [Dexed](https://github.com/asb2m10/dexed), under the
[Apache License 2.0](drip/LICENSE-Apache-2.0.txt), by way of [Drip Synth](https://github.com/jondot/dripsynth), under the [MIT licence](drip/LICENSE). See
[the notice](drip/NOTICE).

Junebug, synth-80, Juniper, Minnow, Sibyl and 32 of the sounds of Six operators come from [Synthin](https://github.com/binpas/synthin) by binpas,
with the permission of its creator. Synthin has no licence of its own, so the MIT licence does not cover them. See [the notice](synthin/NOTICE).

ASIO is a trademark of Steinberg Media Technologies GmbH.

Parts of the reader for Decent Sampler instruments come from [KONTRA](https://github.com/DerpcatMusic/KONTRA) by DerpcatMusic and
contributors, under the [Apache License 2.0](multisample/LICENSE-Apache-2.0.txt). See [its notice](multisample/NOTICE).

[NOTICE](NOTICE) names work of others that Bloodline learned from.
