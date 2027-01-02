# Drums

[First song and guide index](README.md) · [Ideas, drummer and drum steps](ideas.md) · [Swing and groove](groove.md) · [Choose an instrument](instruments.md)

Four instruments play drums. The **drum machine** plays recordings, the **drum synth** calculates electronic drums, and **Acoustic
drums** calculates a kit in a room. **Nine drum kits** gives you a choice of players and instruments. All of them play the same keys, so a [beat](words.md#beat) fits each one. For a beat without
drawing it yourself, see [Ideas, drummer and drum steps](ideas.md).

## Nine drum kits

Choose **Nine drum kits** as the instrument, then change **Style** to hear the same beat with **Studio**, **Funk** or **Jazz brushes** before you start playback. The style stays in the song
and cannot be automated. With **Jazz brushes**, play the snare on key 38 for a tap and 40 for a sweep. Key 46 lets the
open hat ring until you close it with 42 or the pedal on 44.

Change the level and tuning of the kick, snare, toms, hats and cymbals separately. Turn **Damping** up for shorter hits,
or turn **Ring** up for long ones, such as a deep electronic kick. Turn **Variation** down to make repeated hits more alike. Turn **Width** down to centre the kit. Look in the note editor for percussion beyond the usual
sixteen keys. Keys 85 to 95 add ghost snare, half-open hat, brush tap and sweep, frame drum, tambourine shake, bell tree,
finger cymbal, anvil, concert bass drum and rope snare. The pitch wheel bends the drums that still ring.

## Drum machine: build a kit

**Drum machine** has 16 pads on [MIDI](words.md#midi) keys 36 to 51. Press a pad to hear it and to choose it. It is louder
towards its top edge. Each pad shows its sound and its key, and lights up when the song or a key plays it.
Beside the pads are the settings of the chosen one.

Pick **Kick**, **Snare**, **Hat**, **Clap**, **Tom** or **Cymbal** as the source
for a built-in sound. **Tight kit** has shorter hits than **Studio kit**.

Click the name of the kit for sixteen more: House, Deep house, Techno, Hard techno, Trap, Drill, Boom bap, Lo-fi,
Drum and bass, Breaks, Garage, Disco, Eighties, Rock, Brushes and Percussion. Each has its own sounds with the
same drums on the same pads, so a beat works on all of them. Percussion has hand drums, shakers and bells there. Eight more kits have
hand percussion, from **Conga and bongos** to **Claves and wood**. See **Play hand percussion** below.

- The kit is there at once, and one undo takes it back. Its sounds are made on your computer and join the pads
  one after another; no connection is needed. Below the pads you see how many are still being made.
- The sounds become files in **Project audio** and are saved with the song. Replace or change any pad as you like.
- If some could not be made, or the song was closed too early, press **Make them** below the pads.
- **Ctrl+K** finds the kits too: type **Use drum kit** and a name.

To use a sound of your own, drop a file on a pad, from **Project audio** or from your computer. The source becomes [**Sample**](words.md#sample). In the
picture, drag the two handles to set where the sound starts and how much of it plays. The line shows how fast it dies away.

Turn on **As recorded** for a pad to keep the sound of a hit or a piece of a loop. The pad skips **Decay**, **Low pass**
and the usual fades. If the part starts or ends away from silence, the pad fades that end for one millisecond to avoid a click.
You can still change pitch, pan and level, use layers or have one pad cut another off.

For the original level, set **Level** to 1 and hit the top of the pad, or turn **Velocity** down to 0. For a quiet hit,
raise **Level** as far as 3.98 (+12 dB). A value of 2 gives about +6 dB.

To make a whole kit from your own sounds, drop a folder on the drum machine, or drop several files on its pads. You can also right-click a
pad and choose **Kit from a folder…**. The names say what is a kick, a snare or a hat. Where they say nothing, Bloodline listens to the
sounds. Kicks, snares, claps, hats, toms, cymbals and percussion go to their usual pads, so your beat goes on with the new sounds. A pad
that the folder has nothing for keeps its sound.

- **Another kit** below the pads throws a new one from the same folder. Click the lock on a pad first to keep its sound.
- With a pad selected, the arrow keys go to the next or the previous sound of the same kind, while the beat plays.
- The closed and the open hat cut each other off, and the levels of the pads are brought close to each other.
- Only the sounds on the pads are saved with the song. One **Undo** takes back a whole kit.
- After you close the page, a folder that you chose stays in the list of **Sounds**. Open its menu there and choose **Make a drum kit of it**
  to go on. A folder that you dropped has to be dropped again.

To fill the layers of one pad, drop several files on a layer.

Right-click a pad, or press **Edit…** below the pads, to **rename** it, **copy** it to another pad, **swap** it with
another one or **clear** it. Copies and swaps take the [automation](words.md#automation) of the pad along.
**Find similar…** and **Try the next one** there [look for other sounds like it](sounds.md).

Each pad can use up to eight layers. The strip shows which [velocities](words.md#velocity) play each one. In a small window, press
**Layers** below the pads to see it. Choose a layer and then its recording, or drop files on the layer.
Fill every layer in use to avoid silent hits.
Normally harder hits choose higher layers. At first all share the strengths evenly. The bar below the strip goes from the softest hit, 1, to
the hardest, 127: drag a border in it to say from which strength the next layer plays. **From loudness** measures the
recordings instead, puts them in order from quiet to loud and sets the borders to fit. With **Soft blend** on, two layers sound together
near their border, so that a roll that grows louder does not jump from one to the other. **Evenly**, or a double-click on a border, brings the even shares back.

**Levels…** above the strip opens the level, pan and tune of each layer. They add to those of the pad. Plus and minus move them, with
**Shift** by a tenth, and a click on a number takes it back to 0. **Even out** listens to the recordings and sets their levels, so that they
rise in even steps from the quietest to the loudest. With **Round robin** on, it makes all of them equally loud. While **Soft blend** is on,
**Blend across whole layers** lets it reach further than ten steps to each side of a border: as wide as the narrower of the two layers.

Changing the number of layers shares evenly as well. Turn on **Round robin** to cycle
through the layers instead. Give two pads the same **Choke group** to let
one hit cut off the other, as with a closed and open hi-hat. Pads of a group show its number in the same colour.
**Cut previous** stops an earlier hit on the same pad. Choose **Stops with the key** instead of **Plays to the end** to stop a pad when you let go of the note or key, and set **Release** to fade it out without a click.

Press **All pads** to set the level and [pan](words.md#pan) of all of them side by side.

## Draw a kick

Choose **Kick maker** and one of its 34 sounds to start from. The picture shows the wave of the kick. Drag the two squares of **Pitch curve** to change how it falls to its
last note, and those of **Level curve** to change how it fades. **Length** and **Fall time** are below the picture.

- **Tail in …** ends the kick on the first note of the key of the song. Without a key you are asked for one.
- Every key plays the same kick. Turn on **Follow the keys** to play bass lines with it, and **Stop with the key** to end each note
  when you let go.
- **Click** is the knock at the beginning, made of noise, a short tone or both. **Drive** makes the kick heard on small speakers.
- **To Sampler…** makes a recording of the kick and puts it into a [Sampler](words.md#sampler), on the next free pad of a drum machine or into
  **My sounds**. The Kick maker stays as it is.

## Drum synth: make electronic drums

**Drum synth** has 16 pads on the same keys as the drum machine, so notes, MIDI files and drum steps fit both. It needs no
recordings: each pad calculates its drum. Pick one of the sixteen kits, then choose a pad and change it. **Model** says what makes
the sound. All models have the same settings:

- [**Pitch**](words.md#pitch) moves the drum up or down by [semitones](words.md#semitone). **Fall** starts the hit higher and lets it drop, which turns a low tone into a kick.
- **Decay** is the time until the hit has died away. **Tone** goes from dark to bright.
- **Noise** adds noise, such as the wires of a snare. **Snap** makes the front harder, and **Drive** makes the drum fuller and rougher.
- **Character** is something else in each model:

| Model | Character |
| --- | --- |
| Deep kick, Hard kick | more of a tone above the kick |
| Snare | distance between the two tones of the drum |
| Tight snare | how much the wires rattle |
| Clap | time between the hands |
| Metal, for hats and cymbals | how far the tones lie apart |
| Tom | more of the second tone of the skin |
| Block, Cowbell | distance between the two tones |
| Shaker | from a hard front to a soft swell |
| Two operators | pitch of the tone that bends the other one; **Tone** sets how much |

Harder hits are louder and brighter, and no two hits are exactly the same. A new hit on a pad ends the one before. **Choke group**
works as in the drum machine. Pitch, level and pan move while a drum sounds; you hear the other settings from the next hit on.
The pitch and modulation wheels bend the drums. Pressure and the tuning of the song leave them alone.

## Acoustic drums: a kit in a room

**Acoustic drums** calculates a kick, a snare, three toms, a hi-hat, a ride and two crashes, and the room they stand in. It needs no
recordings, and it plays the same keys as the drum machine. Start from one of its 18 sounds, such as **Small jazz kit**,
**Brushes** or **Big rock**.

The panel shows the kit from above, as the drummer sees it. Click a drum or a cymbal to hear it and to choose it: its **Tuning**,
**Length** and **Level** stand beside the kit. Where you click matters, as with a stick: near the edge of the snare is its rim, and the
middle of the ride its bell. The buttons below the knobs play the same, and some more, such as **Foot** for the hat. The pieces light
up while the song plays. The three toms share their settings, and so do the two crashes.

- **Played with** chooses sticks, brushes or mallets.
- **Close** is the microphones at each drum, **Above** the pair over the kit, and **Room** what the walls send back. Turn **Close** down
  and the others up to move away from the drums. **Distance** moves the pair further from the kit, and **Length**
  makes the room larger. You can also drag the microphones and the corner of the room in the drawing.
- **Size** makes all drums larger and lower. **Tuning** moves the whole kit, and **Damping** is a cloth on the skins.
- **Variation** sets how much one hit differs from the next. At 0 every hit lands on the same spot.
- Choose the snare for its **Wires**, the rattle, and **Buzz from others**, how much of it answers the kick and the toms.
- Choose the hat for how far the open hat opens. A closed hat or the foot ends it.

A harder hit is brighter as well as louder. Each tom has two keys: the
upper one is struck nearer to the edge. Keys outside those of the drum machine add a second kick (35), a second crash (57), a
short and a dark one (55 and 52), the bell of the ride (53) and its edge (59). The pitch and modulation wheels bend the drums. Pressure
and the tuning of the song leave them alone.

## Play hand percussion

Open **Play and write** in the project menu and choose [Percussion beats](app). Type a name or use the arrow keys, then press **Enter**. Bloodline adds a [track](words.md#track) with a drum kit and one cycle of notes at the start marker. **Undo** takes the track back out.

- Try **Maqsum**, **Saidi** or **Malfuf** for the contrast between low and high strokes on a darbuka. **Samai thaqil** and **Curcuna** use ten eighth notes.
- Try **Dadra**, **Rupak** or **Teentaal** for tabla. Each counted pulse takes one eighth note here. Listen for the low drum dropping away in the lighter groups.
- **Son clave** and **Rumba clave** run for two [bars](words.md#bar). In 3-2 the three strokes come first. In 2-3 they come second. **Agbadza bell** has seven strokes over twelve pulses.

At the beginning of an empty [arrangement](words.md#arrangement) the song takes the beat’s meter. In an existing arrangement the notes keep their timing and your bar lines stay where they are. Repeat the [clip](words.md#clip) to hear how the end leads into the next cycle.

To play your own part, search for **Use drum kit** with **Ctrl+K**. The kits include **Djembe and dunun**, **Tabla pair**, **Gankogui and axatse** and **Claves and wood**. In **Built-in sounds**, search for an instrument like **conga**. The soft, regular and strong hits have different tone and [attack](words.md#attack). Put them on separate pads or layers.

## Fill a row with hits

On a track with a drum machine or a sampled drum kit, turn on **Draw** and drag along a row. Every step of the [grid](words.md#grid) gets a hit,
and those that are there stay as they are. The whole drag is one step to undo. For one long hit, hold **Alt** while you
drag, or drag the right end of a hit. Other instruments always draw one long note.

## Change a drum clip as steps

Open the notes of a clip on a track with a drum machine or a sampled drum kit, and click **Steps** at the top of the
editor. Each row is a pad and each square a step. **Notes** goes back. Both show the same notes, so you can change
between them at any time. In the [launcher](words.md#launcher), you can do this while the clip plays.

- Click a square to set a hit and drag up or down for its strength. Drag along the row to fill its empty steps. Right-click clears it. A click on a step that is set
  only chooses it.
- The panel on the left changes the chosen step: **Strength**, **Chance**, **Timing** (earlier or later) and **Hits**, which makes
  a roll of 2, 3, 4 or 6. Each hit of a roll plays by chance on its own.
- A hit between two steps is a narrower mark in its place. It stays there until you change that step. If the clip [swings](words.md#swing), a new hit
  on an off-beat step swings along.
- **Length** makes a row shorter than the clip. It then repeats to the end of the clip, against the other rows, and a change
  of one step changes every round. **As long as the clip** brings the whole row back. Bloodline writes the repeats out as notes
  and remembers the length only while you edit this clip.
- **Another version** makes a new rhythm for the chosen row. **Fill the last bar** puts snare and toms on the last two beats
  and keeps the kick. Click again for another one.

With the keyboard, the arrows choose a step and **Enter** sets or clears it. **Ctrl+Left** and **Ctrl+Right** go a bar on.

| Keys | What they change |
| --- | --- |
| **Ctrl+Up**, **Ctrl+Down** | strength |
| **Shift+Up**, **Shift+Down** | chance |
| **Shift+Left**, **Shift+Right** | timing |
| **1**, **2**, **3**, **4**, **6** | hits |
| **Delete** | clears the step |

## Add fills and breaks to a beat

A beat that never changes tires after eight bars. Right-click a drum clip and choose **Notes › Add a fill…** ([Add a fill…](app) for the
selected clip).

1. Choose how long the fill is and how busy.
2. Press **Listen** beside one of the six suggestions. The song plays from a bar before it, with the fill in place.
   **Other fills** makes six new ones.
3. Press **Add fill**. It replaces what the beat has in that place.

The fills use the drums of your kit, and take over the swing and the strength of the beat. After a fill comes a crash on the
first beat, if the kit has one, also in the clip that follows unless that is a linked copy.

- **Every 4, 8 or 16 bars** puts a different fill at the end of each group of bars, counted from the start of the clip.
- **Leave something out** does the opposite: only the kick or only the hats go on for a moment.
- If the clip has linked copies, choose whether all of them change or only this one.

A [plugin](words.md#plugin) needs names for its keys first, or a kick and a snare on the usual keys. See [Name the keys](notes.md).

## Give a drum its own track

To put an [effect](words.md#effect) on one drum, choose its pad and press **Own track**. To do this for every
drum that is played, open the menu of the track and choose **Sound and layers › Split all drums**. The song sounds as before:
the effects, volume and automation of the track are now on a group around the new tracks. Pads with the
same **Choke group** stay together on one track. Remove effects on notes, such as [Scale](words.md#scale), first.

## Tune the drums to the song

A kick that rings on a note outside the key makes the bass muddy. Give the song a key with **Key of the song…** first. Then open the
menu of the track and choose **Sound and layers › Tune to the song…**. It is in the menu of a pad too. It works for the drum
machine, the drum [synth](words.md#synthesiser), the acoustic drums and sampled drums with one drum on each key.

- Bloodline plays each drum once, silently, and shows the note it rings on. Hats, claps and most snares have **no clear pitch** and
  stay as they are.
- A kick goes to the first or the fifth note of the key, whichever is nearer. Another drum goes to the nearest note of the key. None
  moves by more than three semitones.
- Press **Play** and compare **Before** and **After**. You hear only the drums and the bass until you switch that off.
- **Leave** keeps one drum as it is. **Apply** changes the pitch settings of the instrument, and one undo takes all of it back.

The toms of the acoustic drums share one setting, so they move together, by the middle one. For a [loop](words.md#loop), right-click the clip and choose
**Stretch › Pitch of the kick…**. It says what the kick rings on and changes nothing.

## Put a second sound under a recorded drum

A recorded kick that is too thin often gets a better one under it. **Support with a sound…** does that without drawing notes.

1. Select the clips of the drum and choose **Stretch › Support with a sound…** in the right-click menu. For all clips of a
   track use the same entry under **Sound and layers** in the track menu.
2. Choose **Kick**, **Snare**, **Tom** or **All hits**. Bloodline compares the tone of the hits, so a snare that leaks into the
   microphone of the kick is left out even where it is louder than a soft kick.
3. The picture shows the hits, higher where they are louder. Drag the line across it to say how loud a hit must be, or use
   **Sensitivity**. Click a wrong hit to leave it out, and again to take it back. The arrows below the picture show the rest of a long clip.
   With the keyboard, the left and right arrow keys choose a hit and **Enter** leaves it out.
4. Click a sound to hear it and choose it. **Pads** has the recordings on the pads of your drum machines, without the settings of
   the pad. **Your own** has the short files of the project and of your sound folders.
5. **Follow the loudness** says how much the loudness of each hit matters. At 0% every hit is equally loud.
6. Click **Apply**. **Ctrl+Z** takes it all back in one step.

You get a track with a drum machine under the original, with a note for every hit. The clip has the name of the recording, but
the two are not linked. Move, delete or add notes as usual, and use the [fader](words.md#fader) for the balance.

If the start of the sound and that of the original cancel each other, the kick gets thinner instead of fuller. So each note is moved by up
to 2 milliseconds to where the sound adds most to its hit. If the sound adds more upside down, the panel says so, and a **Stereo tool** on
the new track turns it over. Hits that need it the other way up than the rest get a second track. If you set the notes to the grid later,
this fit is lost. **Add under it** keeps the original. **Replace it** [mutes](words.md#mute) the original track.
If you selected only some of its clips, those are turned down to silence instead.

Low toms can be taken for kicks, a snare that leaks in very dull can be taken for a tom, and a hi-hat that is louder than a ghost note of the snare can hide it. Check quiet hits by eye.
