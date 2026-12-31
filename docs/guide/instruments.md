# Choose an instrument

[First song and guide index](README.md) · [Writing notes](notes.md) · [Mixing](mixing.md)

An ordinary track can have one instrument. It plays the track’s notes.
Recordings on the same track pass through the same effects. Groups, returns
and Main mix other tracks and can’t play instruments.

## Pick a sound

1. Press **Alt+Shift+T** for a new instrument track. For an existing track,
   choose **Instrument** in its track menu, or click **FX** then **Instrument**.
   The little keys beside **FX** reopen an existing instrument.
2. Choose a kind of instrument. If one is already there, click its name to switch.
   **Replace instrument** discards the old settings and file assignments.
   **Cancel** keeps them.
   Or press **Ctrl+K** and type what you look for, such as "choir", "riser" or "accordion".
3. Click the name of the sound to find another one. **Previous** and **Next** step through the sounds.
4. [Write notes](notes.md) or [play the instrument](playing.md) to hear it.
   Click **On** to silence it and **Off** to bring it back.

![Click the little keys next to FX on the Bass track to open its instrument.](instruments.png)

Drag a slider, or double-click its value, type and press **Enter**. You can also
use **Tab** to reach a control and the arrows to adjust a slider. Hold **Shift**
for smaller steps. **Earlier** and **More** show other settings.
Point at a knob, a button or a slider, and the line at the bottom says what it does.

**Modified** means the settings no longer match a preset. Choose **Replace sound**
to discard those edits when switching presets. **Undo** takes back a whole
preset change or drag.

## Find a sound

Click the name of the sound, or press **Ctrl+K** and type **Find a sound**. The groups are on the left, such as
**Bass**, **Pad** or **My sounds**. Type in the field at the top to search names and groups.

- Click a sound to hear it. It plays a short phrase that suits its group, or the first seconds of the note clip
  you selected on the track. While the song plays, the track changes to the sound at once.
- **Up** and **Down** go to the next sound and play it.
- **Enter**, a double-click or **Use sound** keeps the sound. A track that you have not named takes its name. All tries together are one step for **Undo**. **Escape**, or a click beside
  the panel, brings back the sound from before.
- **All instruments** shows the sounds of the others too. Such a sound changes the instrument of the track. You are asked
  first if settings you changed or files you put in would be lost.
- The star beside a sound puts it under **Favourites**. **Used last** has the sounds you kept. Both stay in this browser,
  for all your songs.

**Previous** and **Next** in the panel of the instrument go through what you searched for last. If the sound you have is not
part of it, they go through all sounds of the instrument. The sounds of **Sampler** and **Granular** are listed only when that
instrument is open, because they need a recording.

## Find the sound between two sounds

Two sounds are both nearly right? Open the instrument and choose **Between two sounds…**. In a narrow window, click the name of the
instrument to find it. You can also press **Ctrl+K** and type its name.

1. Choose a sound on the left and one on the right. Your own sounds are in the list too, unless they have recordings.
   **As it was** is the sound you came with.
2. Move the slider. Frequencies and times move in even musical steps, and choices such as a wave switch in the middle.
   The sound plays when you let go. While the song plays, the track changes at once.
3. **A little different** and **Very different** beside **Surprise me** make up to six relatives of the sound you hear. They are
   played out of your hearing first, so none of them is silent, much louder or shrill. Click one to hear it.
4. **Save to My sounds** keeps what you hear in your list. **Apply** keeps it on the track, as one step for **Undo**.
   **Cancel** or **Escape** brings back the sound from before.

This works for instruments whose sounds are only settings: not for **Drum machine**, sampled instruments, **Bloodsynth**,
plugins and hardware.

## Remove the instrument

**Remove instrument** leaves the notes and effects in place. The notes stay
silent until you choose an instrument again.

## Use an instrument on another track

Open the instrument. The name of the track at the top left of the panel is its handle:

- Click it for **Cut**, **Copy**, **Paste** and **Duplicate**, or use **Ctrl+X**, **Ctrl+C**, **Ctrl+V** and **Ctrl+D**.
  **Duplicate** makes a new track with the same instrument and no clips.
- Drag it onto another track, a strip of the mixer or a column of the clip launcher to move the instrument there. Hold **Ctrl** when
  you let go to copy it.

For everything that shapes the sound of a track, click the header of the track and press **Ctrl+C**, or choose **Sound and layers › Copy the
sound** in its menu. This takes its effects on notes, its instrument and its effects, but no clips and no volume, pan or sends. Then select one
track or several, press **Ctrl+V**, and all of them get it in one step that **Undo** takes back. It takes the place of the instrument and the
effects that are there. If the copied track had no instrument, the one that is there stays. **Sound and layers › Duplicate without
clips** makes a new track with the same sound.

Settings **A** and **B**, movement and the macros that belong to it come along, and automation while **Move automation with clips** is on.
To leave all of that behind, choose **Paste settings only**. Recordings are shared, so a copy takes no more space.

You can also open another song and paste there. Its recordings come along. What followed the sound of another track no longer does. Copies
last until you copy something else or close the page.

## Synths and keyboards

- **Synth** mixes two oscillators and noise. The first picture shows the wave that they make together with the sub, and it
  changes while you turn **Mix**, **Detune 2**, **Pulse width** or **Sub**. Choose saw, pulse, triangle or sine for each below it.
  Pulse width is off until one of them is a pulse. Lower **Cutoff** for a darker sound, or drag the square in the curve of the filter.
  The filter envelope changes the tone over time, and the amplitude envelope changes the loudness: drag the squares in their pictures.
  **Movement** says what the two LFOs and the pitch envelope do, such as "Filter, once per bar". Click one to change it. **More**
  has what does not fit beside it. Double-click the strip above the panel to see more at once.
  Its 78 sounds begin with a mixed set of 18. After those come basses, leads, pads, plucks, keys, strings and brass,
  then four that move in time with the song and four effects, such as **Noise riser** and **Long fall**.
- **Phase synth** makes glassy keys, whistling leads and hollow basses by bending a sine. See below.
- **FM synth** uses four oscillators called operators. **Two pairs**, **Three mods**
  and **Stack** change which operators alter the pitch of others. **Additive**
  mixes the four directly. The panel shows them as boxes: those at the bottom are heard, and each line goes to the operator that is
  changed. A thicker line changes it more. Click a box for its ratio, level and envelope. On the left are the wave and the first 32
  overtones, for a note near the middle of the keyboard as it begins, struck as hard as possible. The filter and **Sub** are not in
  these pictures. Try changing one operator’s ratio for a different tone. **More** has the filter, voices, pitch envelope and LFOs.
  It has 51 sounds. The last forty go by kind: keys, basses, bells and mallets, plucks, pads, leads, a drum and
  two effects. A harder key makes them brighter as well as louder. Try **Barking reed keys**, **Snarling bass**,
  **Island steel pan** and **Frosty pad**. The basses and leads play one note at a time: turn **One voice** off for chords.
- **Wavetable** moves through a set of wave shapes. Each oscillator shows its table as a stack of lines, from the first
  wave in front to the last at the back, and the present one is bold. Drag up or down on the picture to move
  through it, or click the name above to choose another table by its picture. See **Let the Wavetable move** below. Pick a table by its name: **Four vowels** and **Opening
  voice** talk, **Growl** and **Snarl** growl, **Church bell** rings, and **Broken code** and **Pitched noise** are rough.
  Listen to the presets **Slow vowels**, **Growling bass** and **Church bell**, or **Vowels on the beat**, which follows the
  tempo of the song.
  With **Own table…** you can bring your own waves; see **Make a table from your own recording** below.
- **Harmonics** builds each note from up to 128 tones. Hold a low note and move **A to B**
  to blend the two colours. Raise **Movement** to travel towards B and back, and set the pace
  with **Speed**. Try **Glass tide** for a slow change.
  For either colour, raise **Bright** to hear the upper tones. Turn **Even**
  down for a hollow reed or up for a stronger octave. **Comb** cuts repeating gaps,
  **Spread** pulls octaves apart for a bell sound and **Noise** adds air.
  Raise **Damping** to make the highest tones fade first.
  The bars show the first 32 tones of each colour, odd ones in blue. Drag on them: up for brighter, right for more even tones.
- **Organ** mixes nine drawbars. Pull one down for more of it: the ones on the left are low, the ones on
  the right are high and bright. Hold Shift for steps between the numbers. Under **Registration**, click
  the numbers to type all nine at once, such as 88 8000 000. **Rotor depth** adds a rotating speaker, and
  **Fast** and **Slow** switch it. **Spin time** sets how long the change takes, and the picture turns
  at the speed it has reached. Try **Soft reed** and **Spinning brass**, then **Gospel shout**,
  **Reggae bubble** and **Great church organ**.
- **Electric piano** responds to how hard you play. Raise **Hammer hardness** for
  a brighter strike or **Pickup colour** for more bite. The pictures show the hammer, the pickup and the wave
  they make. **Tremolo depth** adds a pulse. Compare **Felt hammers** and **Bell attack**, or
  **Round mellow keys** and **Chopped keys**.
- **Strings** plays plucked strings, struck bars or an electric piano. Choose under **Model**.
  Its presets range from guitars, basses and a harp to a kalimba, a marimba, a music box and a singing bowl.
  Drag a knob up or down, or turn the wheel over it. Hold Shift for fine changes, double-click to
  reset, and click the number to type one. Under **Ring**, drag the squares in the picture.
  **Voices** and **Winds and brass** have the same knobs.
- **Accordion** plays free reeds, including harmonica and melodica. See below.
- **Kick maker** draws a kick from two curves and a click. See below.
- **Bloodsynth** holds 90 calculated instruments in one, from a grand piano to pads. See below.
- **Drip Synth** has 377 small sounds in seven groups, with chords and an arpeggiator. See below.
- **Six operators** makes sounds from six sine waves that change each other, and opens `.syx` files. See below.
- **Four sounds** puts a sound in each corner of a square and lets a point wander between them. See below.
- **Winds and brass** blows a tube with a **Flute**, a **Reed** or **Brass** lips. **Play winds and brass** below has more.
- **Chip** has the plain beeps, hisses and quick chords of early computers. **Play chip sounds** below has more.
- **Granular** turns a recording into a cloud of short grains. It is silent until you choose
  an audio file on the left of the panel. Then step through its presets: each makes something else of the same file, such as
  **Deep frozen hum**, **Stuttering gate** or **Broken radio**. Drag **Grains** on the picture to where they should come from,
  and the small square beside it to spread them. Short lines show the grains as they play. **Start** and
  **End** bound the part they stay in while **Loop** is on.
- **Drone** layers tones, breath, rumble and sparks under one held note. See below.
- **Struck** builds bells, bars, tubes, plates, bowls, glass and tines from calculated resonances.
  Choose **Shape** and blend towards **Shape B** with **Morph**. Raise **Hardness** for a brighter
  strike, move **Position** to hit closer to the centre or edge, or raise **Bow** to keep it ringing
  while a key is held. Set **Damp** to **By hand** to silence notes on release, or **Ring on** to let
  them fade naturally.
- **Voices** sings, from a quiet choir to a talking robot. See below.
- **Bass line** plays one note at a time through a steep filter, for acid house and other sliding basses. See below.
- **Transitions** fills a note with a sweep or drum roll.

## Sounds of a DX7

There are many free sounds for this famous FM synth, mostly 32 in one `.syx` file. Drop one or more of these files on the window.
A list shows the sounds, and nothing in your song changes yet.

- **Listen** plays a sound and shows below the list what is left out of it.
- **Use** puts one sound on the track where you dropped the file. If you dropped it elsewhere, it goes to the track whose panel is
  open, or to a new one. **Undo** takes it back.
- **Keep in My sounds** keeps all that are ticked, for every song. See [Save your own sounds](sound.md).

The DX7 has six operators and 32 ways to join them. The FM synth has four of each, so Bloodline takes the ones that matter most.
**Close** means that nearly all of a sound came across. **Similar** means that a part is missing, such as an operator or a fixed
pitch. Neither sounds exactly the same. Tremolo and the pitch envelope of the DX7 stay behind; you can add both under **More**.

If a file was not copied completely, that part of it is left out. A wrong check sum is common: the sounds are still read, and
the list says so.

## Lead into the next part with Transitions

Draw one note that ends where the next part starts. The sound fits that note, even across a tempo slide.
Make the note longer for a slower build. To try a sound from the keyboard, set **Live length** in seconds.
Lift the key to stop it early or use the pedal to keep it going.

- Choose **Climb**, **Noise rise** or **Fall** under **Kind**. The key sets the pitch and **Sweep** sets the
  distance in semitones. Try 12 for an octave.
- **Impact** starts with a hit and leaves a low rumble. **Reverse impact** builds towards the hit.
  **Swish** rushes past in the middle of the note. **Snare roll** starts slowly and gets faster.
- Set **Start bright** low and **End bright** high to open up the sound. Add **Roughness** for a noisier
  sound or **Width** to spread it across the speakers. **Tail** changes the decay inside the note.
- The picture shows the pitch as a line and the loudness as an area, from the start of the note to its end. Drag the square on the
  line for **Sweep** and the one on the area for **Tail**. A snare roll shows its strikes for the **Live length**.

## Shape how a note begins and ends

The synths, the Sampler, Granular and most other instruments draw the level of a note as a curve. Some have
only an attack and a release. In Strings the box is called **Ring**, and Phase synth has six steps for each of its curves.

- **Attack** is the time from silence to the loudest level. Drag the first square sideways.
- **Decay** is the time to fall to the level of a held note, and **Sustain** is that level. Drag the second square sideways and up or down.
- **Release** is the time to fade after you let the key go, at the thin upright line. Drag the last square sideways.

Each time has the same scale as its slider, so 2 ms and 10 s can be seen together: twice as wide is much more than twice as long. The
numbers are below the picture; click one to type it. The curve moves along when automation changes a time.

## Bend a wave with Phase synth

Start with **Pearl keys**. Drag the picture under **What you hear** left for A alone, or right for B: that is **Mix**. Choose the
shapes of **Wave A** and **Wave B** before playing, and drag their pictures up to bend them. With **Bend A** or **Bend B** at zero you hear a sine. Turn it up to hear a saw,
square, pulse, double sine or one of three whistles. The whistles squeeze several waves into a single cycle.
They can sound like a moving filter. High notes get smoother to keep high overtones from folding back.

Try **Detune B** at 7 cents to hear a slow beat or 1200 cents for an octave. **Ring** multiplies the two
lines for metallic tones. **Noise** replaces some of B with hiss. Set **Vibrato** in cents and its rate in Hz.
The wheel adds vibrato, and **Pressure** chooses what happens when you press a held key harder.

Under **Shape of a note** are three pictures: **Volume shape**, **Bend shape** and **Pitch shape**. Each has six steps. Drag a square
sideways for the time to reach it, and up or down for its value, or click a number below to type it. The fifth value holds until you let go, then the sixth step starts immediately. Volume
always ends at silence. The bend values multiply the two bend controls. Pitch values are in semitones.
For a soft start and a bright finish, try a bend of 0.1 on step one and 1 on step five.

## Play the instruments of Bloodsynth

Choose **Bloodsynth**, then a family and one of its ten sounds, or click the name of the sound to search. There are 90.
With the keyboard on a family or a sound, the arrow keys go from sound to sound, and **Home** and **End** to the first and
the last. The next note has the new sound. One **Undo** takes back the whole way through the list. **Listen** plays one
note while the song is stopped, at the pitch that suits the sound.

- **Tight** makes notes shorter. **Bright** adds high tones and **Warm** takes them away.
- **Grit** roughens the sound, or adds breath and the noise of the bow. **Punch** sets how hard a note begins.
- **Natural**, **Short**, **Accent** and **Soft** set how every note is played.
- **Dynamics** sets how much brighter a note gets when you play it harder.
- **Round robin** gives repeated notes four small variations in turn. Turn it off to have every note the same.
- **Level** sets how loud the instrument is.

Drums ring on after a short note and fade when you press Stop.

Sounds from Bloodsynth by The Emonad Foundation: [Bloodsynth](https://github.com/LordEmonad/bloodsynth), under the
[MIT licence](https://github.com/LordEmonad/bloodsynth/blob/6c83175283f56761b7f226380984cc405a7f770e/LICENSE).
**Licence** in the panel shows it too, also without the internet.

## Play Drip Synth

Choose **Drip Synth** and click **Sound**. The seven groups are at the left; click one to see its sounds beside it. **Previous** and
**Next** step through them, and a click on the name of the sound opens the list where you can search.

- Most knobs start in the middle, where the sound is as its author made it. Turn them to either side for less or more.
- **Chord** plays a fifth, a triad or a seventh chord on every key.
- **Arpeggio** plays the keys you hold one after the other, in the tempo of the song. It also runs while the song stands still.
- **Playing** chooses between several notes, one note, and one note that slides to the next.
- **Effects** turns the effects of the sound off. **Echo** and **Space** set how much of them you hear.

The sounds under **Drums** whose names begin with **Kit** have a drum on every key, and the note editor shows which. Stop ends every
arpeggio, echo and long tail. When automation or a macro moves **Sound**, it only stops at sounds that exist.

Drip Synth by Dotan J. Nahum: [Drip Synth](https://github.com/jondot/dripsynth), under the
[MIT licence](https://github.com/jondot/dripsynth/blob/04e031d39167e6fae307fef2d22359f8c652bde0/LICENSE), with a part under the Apache
licence 2.0. **Licence**, **Notice** and **Apache licence** in the panel show them too, also without the internet.

## Play six operators and open .syx files

Choose **Six operators** and start with one of its eight sounds, such as **Lantern piano**, **Harbour bell** or **Chapel organ**.
Each sound has six sine waves, called operators. Some are heard. The others change the tone of the ones below them.

- **Open a .syx file…** takes voices for the Yamaha DX7 and keyboards that share its format, one at a time or 32 in a bank. The voices
  open as a list. Click one and play to hear it. Press **Enter** to keep it or **Esc** to go back. **Sounds of** below
  the button opens the list again.
- The boxes show how the operators are wired. Click one to change its numbers beside the picture. An operator over another
  changes it, and those on the line at the bottom are heard.
- Click **Algorithm** on the left for another of the 32 ways to wire them.
- **Level** of a lower operator sets how loud it is. **Level** of an upper one sets how bright the sound gets.
- **Ratio** sets how many times faster an operator swings than the note. Whole numbers sound like strings and pipes. **Fine**
  moves it in between, for bells. With **Fixed pitch** on, the operator keeps one pitch on all keys.
- **Feedback** lets one operator change itself, for a rougher sound.
- **Rate** and **Level** 1 to 4 under **Envelope** shape each note. A higher rate is faster. The note stays at level 3 until you let go.

The song keeps the numbers of the voice, so it plays without the file. The name is not kept: choose **Save sound…** to have
the voice under its name in other songs. A voice may sound a little different here than on the old keyboards.

The sound engine comes from Music Synthesizer for Android by Google and the authors of Dexed, by way of Drip Synth. It is used
under the Apache License 2.0.

## Glide between four sounds

Choose **Four sounds** and hold a chord. Drag the point in the square on the left: in a corner you hear only the sound of that corner,
and in between a mix that stays equally loud. **Sound A** to **Sound D** are the corners. Choose a **Wave** for each, the same as in the Wavetable.
**Colour** makes a corner dull or bright, **Tune** shifts it in cents, and **Level** makes it softer.

- Record the movement: turn on **Write** and drag the point while the song plays, or draw automation for **Across** and **Up**.
- Or let the point travel by itself. Set **Path** to **From each note** to begin anew with every note, or to **Runs through** to follow
  the song. The square then shows the points of the path; drag them. **Points** sets how many there are, up to eight.
- **Length** is the time for one round. 8 beats are two bars of 4/4. With **Free**, **Seconds** counts.
- **Chorus** makes the sound wide. **Cutoff** darkens it, and **Envelope** beside it opens the filter with each note.

Try **Slow clouds** for a pad, **Restless eighths** for a rhythm and **Corner bass** for a bass.

## Play accordion, harmonica and melodica

Choose **Accordion**. Try **Village dance** for two reeds that beat against each other.
Turn **Beating** up for a faster shimmer. It sets the distance between the middle reeds in cents.

- **Register** chooses the reeds for each new note. **Clarinet** plays one middle reed and **Violin** plays both.
  **Bassoon** plays an octave below, **Piccolo** an octave above. **Bandoneon** pairs low and middle,
  **Organ** low and high, **Musette** both middle reeds and high. **Master** plays all four.
- **Bellows** sets how hard the air pushes. Lower it for a slower, softer start, then press a key harder
  or use a breath controller to swell and brighten the note. Raise **Velocity** to hear more of how hard
  you strike the key. **Key click** and **Air** add the mechanism and the hiss of breath.
- **Shake** pulses the bellows in time with the song. **Per beat** sets the number of pulses in a beat.
- Try **Open harmonica** and use the modulation wheel to bend down by up to two semitones.
  Try **Cupped hands** to open your hands with the wheel instead. **Hands open** and **Bend down**
  also work without a wheel. For a lighter, hollow tone, try **School melodica**.
- The picture shows the reeds that the register opens. Drag it sideways to move the middle pair apart, which makes them beat
  faster, and up or down for **Bellows**.
- **Wheel** chooses between vibrato, pushing the bellows, opening the hands and bending down.
  The pitch wheel bends either way as usual.

## Play winds and brass

Click the name of the sound for flutes, a clarinet, saxophones, a trumpet, a trombone and more. **Woodwind section**, **Brass section** and **Flute choir** are whole groups.
The sounds are calculated, not recorded.

- **Breath** is how hard the player blows. Harder is louder and brighter. How hard you strike a key adds to it, by as much as
  **Velocity** says.
- **Let a held note swell.** Press the key harder, or use a breath controller. With **Wheel** on **Breath** the modulation wheel
  does it too. Otherwise the wheel adds vibrato. You can also draw a curve for **Breath** in [automation](automation.md).
- **Play a line with slurs.** Set **Voices** to 1 and hold each key until the next one sounds. The player then goes to the new pitch
  without a new start, in the time of **Slur**. With more voices you can play chords.
- **Tension** is how firmly the lips hold. **Bore** changes the shape of the tube: from open to stopped for the flute, straight to conical
  for the reed, and narrow to wide for the brass. **Breath noise** adds the hiss of the air.
- Under **Vibrato**, **Amount** begins after **Delay**, so short notes stay plain.
- **Width** spreads the players of a section from side to side.

## Play chip sounds

Choose **Chip** in the list of kinds, then click the name of the sound for leads, basses, quick chords and drums.

- **Wave** is a **Pulse**, a **Triangle** in 16 steps, **Noise** or **Drawn**. A thin **Pulse width** sounds nasal, 50% hollow.
  With **Short noise** on, the noise repeats so quickly that it has the pitch of the key.
- **List** changes the note in quick steps. **Major chord** plays three notes in turn so fast that one key sounds like a chord. **Kick**,
  **Snare** and **Hat** make drums, best with the triangle or noise. **Trill**, **Echo** and **Width sweep** do what they say.
- **Hold a step** makes a list slower. It moves on 60 times a second, or 50 times with **60 Hz clock** off.
- **Smooth edges** takes away the roughness of high notes. Leave it off for the raw sound.

You can also:

- **Write your own list.** Set **Quick changes** under **List** to **Own**, choose the number of **Steps** and drag across the three rows. Each step has a pitch in semitones from the key, a
  level from 0 to 15 and a pulse width. **Repeat from** is the step that follows the last one. On **Stay** the last one is held,
  and if its level is 0 the note ends.
- **Draw a wave.** Set **Wave** to **Drawn** and drag across the 32 columns, the heights of one cycle. With **Pulse**, drag the picture
  sideways for its width.
- With **One voice** on and **Glide** above zero, notes that overlap slide from one to the next.

## Make a synth wide or let it move

The Synth, FM synth and Wavetable share some settings. In the Synth they are under **Movement** and
**Voices and output**, where **Unison detune** and **Unison width** are called **Detune** and **Width**. The FM synth has a section for each, on the pages of **More**. In Wavetable they stand in sections.

- **Unison** plays up to seven copies of each note, a little out of tune with **Unison detune** (**Detune** in Wavetable) and
  from side to side with **Unison width**. With seven copies a note takes several times the work, so a slow computer plays
  fewer notes at once. A new number of copies or type of filter is heard from the next note on.
- **One voice** plays one note at a time. With **Glide**, a note that begins while another is held slides there without a new start.
- The pitch envelope starts a note higher or lower. A bass that begins 24 semitones up and falls in 0.05 s has a hard front. In
  Wavetable, connect an envelope to **Pitch**.
- **Sub** adds a sine one octave below. **Filter type** is low pass, band pass, high pass or notch. **Steep filter** cuts twice as hard.
- Two LFOs move the pitch, filter, level and pan, and the pulse width or the depth of the modulation. They run in Hz, or with **LFO sync** in beats of
  the song. In Wavetable, use its connections.

Try the presets **Sliding bass**, **Wide saw lead**, **Glass pad** and **Drifting pad**.

## Hold a sound with Drone

Choose **Drone** and hold a low key. Try **Morning fog** for a soft opening or **Gathering storm** for a darker one.
The sound can take several seconds to rise. Use **Fade in** and **Fade out** to set how slowly it arrives and dies away.

- **Tones** brings in two notes that beat against one another. **Breath** adds moving air.
  **Rumble** adds an octave below, and **Sparks** brings high, distant sounds in and out.
  In a chord the lowest note takes most of the rumble and the highest takes most of the sparks.
- **Wander** sets how much the four layers change while you hold a key. They move at different speeds.
  **Width** spreads the second voice and the sparks across the speakers.
- The four bands show how the layers swell and shrink over a minute. Drag up or down on a band to change its level. Each key begins
  at another place on this way.
- Draw a line of [automation](automation.md) for **Brightness** to bring the upper tones forward, or for
  **Threat** to pull the voices further out of tune. Choose either one under **Wheel** to play that change
  with the modulation wheel. Pressure adds vibrato, and the pitch wheel bends the whole sound.

## Let the Wavetable move

Three envelopes and three LFOs can move almost every control of the Wavetable. They stand on the left of its panel.

- Drag **Env 2** or **LFO 1** onto a knob, a picture or a button to connect them. Or press it and choose from the list, which
  also has **Pitch** and **Pan**. There are six connections.
- Below is a line for each connection: what moves, what it moves, and how much. Click the first two to change them. Drag the
  bar up or down for the amount, or click the number to type it. At 0 the connection is free again.
- A blue square marks a control that is moved. Point at it, and the line at the bottom names what moves it.
- In the picture of a table, the dark lines are those that the connections can reach. The bold line shows the position that
  is set, with its automation. It does not follow single notes.
- Envelope 1 is also the level of each note. An LFO says below its knob how often it goes round.

## Make a table from your own recording

1. Open the panel of the Wavetable and drop an audio file on an oscillator, or press **Own table…** beside its picture. A sung or
   played note that changes slowly works best.
2. The picture shows the waves that were cut, the first in front. Drag **First place** and **Last place** to use only a part.
3. Press **Use**. The table takes the place of the old one, and **Position** moves through it. Undo brings the old one back.

A recording is cut at its pitch into up to 64 waves, spread over its length, so notes are in tune whatever was sung. Without a clear
pitch it is cut into equal pieces, which sound rough. Of a long file only the first minute is used.
WAV files of tables made for other synths, with 2,048 samples for each wave, come in as they are, up to 256 waves.

The table is kept in the song, in **My sounds** and in backups. **Save as WAV** writes it as a file that other synths can read too.
The list of tables shows it as **Own table**, so you can go back to it after trying others. A new sound for the Wavetable removes it.

## Open sounds made for Vital

Drop up to 32 `.vital` files, or choose [Import sounds made for Vital…](app). A list shows each sound, what comes in and what is
left out. **Import** puts one sound on the track where you dropped it, or on a new track. Several get a track each. One undo takes all of it back.

The sounds play on our **Wavetable**, so they come close but are not the same. The two loudest oscillators come in with their
tuning, unison, one filter, the envelopes, up to three LFOs, six connections, glide and level. Their tables come in as
own tables, kept in the song, with up to 65 waves each. A table that is not made of drawn waves gets one of ours in its place, and
the list says so. Effects, a third oscillator and other connections stay behind: add our effects after the instrument
where you miss them.

## Make an instrument of one note

Hum a note, or cut one out of a record, and play it over the whole keyboard. High keys last as long as low ones and change as slowly.

1. Trim an audio clip to one note, or drag across the note to select its time.
2. Right-click it and choose **Edit audio › Instrument of its tones…**. Bloodline finds the pitch and follows up to 128 multiples of it, for up to 8 seconds.
3. The panel shows how strong each multiple is and says what fits. Press **Wavetable** or **Harmonics** for a new track that plays it.
   One **Undo** takes the track away.

- The **Wavetable** plays each multiple as strong as it was, and changes and dies away as the recording did.
- **Harmonics** comes near with a few knobs that you can go on turning. It suits plain sounds, and a held note stays as loud as it began.
- The **Sampler** plays the recording itself. Take it for bells, whose tones are no multiples, and where breath or a hard strike matters.

Vibrato is taken out, and the Wavetable leaves out breath and noise. A vowel shifts with the keys, so a voice sounds like a smaller person far
above its own pitch and like a larger one far below. Noise, drums, chords, slides and melodies are refused with the reason.

## Let voices sing

Choose **Voices** in the list of kinds. It sings vowels, not words, and needs no recording.

1. Start with a sound such as **Choir ah**, **Low men**, **One singer** or **Robot choir**.
2. Set **Vowel** from **A** over **E**, **I** and **O** to **U**. Between two letters the mouth is in between.
   Double-click the value to type a letter.
3. **Deep to high** makes the throat shorter: 0 is a deep bass, 1 a man, 2 a woman and 3 a child. The notes stay the same.
4. **Singers** puts up to eight on every note. Beside it, **Detune**, **Timing** and **Timbre** set how much they
   differ, and **Width** how far apart they stand. A new number of singers is heard from the next note on.
5. **Robotic** takes away vibrato, drift and late starts and makes the voice buzz.

**Breath** goes from a clear voice to a whisper. Each singer’s vibrato begins after **Delay**. **Start** below
zero begins with breath a little under the note, and above zero with a hard front.
With **One voice** on and **Glide** above zero, notes that overlap slide from one to the next.

There are four ways to move the vowel:

- Draw it: right-click **Vowel** and choose **Show automation lane**.
- With your touch: **To vowel** beside **Velocity** says how many letters a hard note goes further. At 4, a soft note sings A and the hardest U.
- With the modulation wheel: **Wheel vowel** does the same. The wheel then adds less vibrato.
- In time with the song: under **Vowel steps**, turn **Length** to the length of a step, then set the number of **Steps** and the vowel of each. The
  steps begin again with every note. Try **Marching vowels** and **Talking machine**.

**Vowel slide** sets how slowly the mouth moves. Many singers on many notes take more work, as with **Unison** in a synth.

## Write a sliding bass line

The **Bass line** listens to how its notes are written:

- A note that begins before the one before it has ended **slides** there. **Slide** sets how long that takes. A note on its own
  starts the filter envelope again.
- A note with a velocity over **Accent over** is an **accent**: louder, sharper and wilder. **Accent** sets how much.
- **Cutoff**, **Resonance**, **Filter envelope** and **Decay** shape the sound. Turn them while the song plays. With **Resonance** at 1 the filter
  nearly whistles. **Drive** makes it rougher.

So you can play it on a keyboard or write in the note editor. For the classic way, use the steps:

1. Select a note clip of up to 16 steps, which is one bar in 4/4, on the track of the Bass line. Without one, move the start
   marker to an empty place.
2. Open **Instrument** and press **Steps**, then **Another pattern**. It throws notes in the
   [key of the song](notes.md), or in C minor if the song has none. Without a clip it makes one.
3. Click a **Note** or an **Octave** to choose another one. **A** makes an accent, **S** slides into the next step and **R** is a rest.
   A slide into a rest, or into the same note, holds the note.

Each click is one step of **Undo**. The steps are the notes of the clip, so you can go on in the note editor and come back. A clip that is
longer, or has notes beside the steps or at the same time, does not fit: the panel says so and leaves it as it is. The last step cannot slide,
because the clip ends there.

Try the sounds **Wet rubber**, **Nearly whistling** and **Angry wasp**.

## Play a recording

**Sampler** plays one recording at different pitches. Drag a file from
**Project audio** to the picture or click **Choose file**. **Import audio**
adds a file to the project. **Previous files** and **More files** page through
a long list. Choose a recording to assign it.

- Set **Root** to the key that should play at the original pitch.
  Type a note such as `C4` or its MIDI number, `60`.
- Drag **Start** and **End** on the picture. With **Loop** on, the sound
  repeats from the **Loop** handle, and the slope before the end is the crossfade: drag its square to make it longer.
  Loop edits take effect on the next note.
- The handles snap to the nearest place where the wave rises through zero, which avoids clicks. Hold **Alt** to place them freely.
  With a handle selected, use the left and right arrows to move one frame, or **Shift** and an arrow for ten. **Enter** lets you
  type, and a double-click resets.
- Turn the wheel over the picture to look closer, and hold **Shift** to move along. **All** shows the whole recording.
  A line shows where each note plays.
- **Find loop** over the picture listens for a part between **Start** and **End** that can repeat unheard, so that a key can be held.
  It turns **Loop** on and sets its start, its end and the **Crossfade**. Press it again for up to five different ones. Drums have none.
- The curve on the right is how loud each note is as it begins and ends: see **Shape how a note begins and ends** above.
- The filter with its own envelope and the envelope for the pitch are below the picture. In a low window, click **More**, or drag
  the strip above the instrument up.
- **One voice** ends a note when the next one starts, as for a bass.
- **Glide** slides from one note to the next. With **One voice** on, only notes that overlap slide, and the
  recording runs on, as in an 808 bass.
- **One-shot** plays to the end however short the note is, without the loop. **Release** then fades the end.
- **Reverse** plays from the end to the start and turns the picture round.
- Try **Natural** for a quick attack or **Slow swell** for a gradual start.

**Replace** lets you pick another recording. **Clear assignment** disconnects
it from the instrument. **Reveal file** finds it in the project list.
These actions leave the original recording intact. If the file is missing,
use **Replace** to choose an available one.

## Build a drum kit

**Drum machine** has 16 pads on MIDI keys 36 to 51. Press a pad to hear it and to choose it. It is louder
towards its top edge. Each pad shows its sound and its key, and lights up when the song or a key plays it.
Beside the pads are the settings of the chosen one.

Pick **Kick**, **Snare**, **Hat**, **Clap**, **Tom** or **Cymbal** as the source
for a built-in sound. **Tight kit** has shorter hits than **Studio kit**.

Click the name of the kit for sixteen more: House, Deep house, Techno, Hard techno, Trap, Drill, Boom bap, Lo-fi,
Drum and bass, Breaks, Garage, Disco, Eighties, Rock, Brushes and Percussion. Each has its own sounds with the
same drums on the same pads, so a beat works on all of them. Percussion has hand drums, shakers and bells there. Eight more kits have
hand percussion, from **Conga and bongos** to **Claves and wood**. See [Play hand percussion](sound.md).

- The kit is there at once, and one undo takes it back. Its sounds are made on your computer and join the pads
  one after another; no connection is needed. Below the pads you see how many are still being made.
- The sounds become files in **Project audio** and are saved with the song. Replace or change any pad as you like.
- If some could not be made, or the song was closed too early, press **Make them** below the pads.
- **Ctrl+K** finds the kits too: type **Use drum kit** and a name.

To use a sound of your own, drop a file on a pad, from **Project audio** or from your computer. The source becomes **Sample**. In the
picture, drag the two handles to set where the sound starts and how much of it plays. The line shows how fast it dies away.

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
another one or **clear** it. Copies and swaps take the automation of the pad along.
**Find similar…** and **Try the next one** there [look for other sounds like it](files.md).

Each pad can use up to eight layers. The strip shows which velocities play each one. In a small window, press
**Layers** below the pads to see it. Choose a layer and then its recording, or drop files on the layer.
Fill every layer in use to avoid silent hits.
Normally harder hits choose higher layers. At first all share the strengths evenly. The bar below the strip goes from the softest hit, 1, to
the hardest, 127: drag a border in it to say from which strength the next layer plays. **From loudness** measures the
recordings instead, puts them in order from quiet to loud and sets the borders to fit. With **Soft blend** on, two layers sound together
near their border, so that a roll that grows louder does not jump from one to the other. **Evenly**, or a double-click on a border, brings the even shares back.
Changing the number of layers shares evenly as well. Turn on **Round robin** to cycle
through the layers instead. Give two pads the same **Choke group** to let
one hit cut off the other, as with a closed and open hi-hat. Pads of a group show its number in the same colour.
**Cut previous** stops an earlier hit on the same pad.

Press **All pads** to set the level and pan of all of them side by side.

## Draw a kick

Choose **Kick maker**. The picture shows the wave of the kick. Drag the two squares of **Pitch curve** to change how it falls to its
last note, and those of **Level curve** to change how it fades. **Length** and **Fall time** are below the picture.

- **Tail in …** ends the kick on the first note of the key of the song. Without a key you are asked for one.
- Every key plays the same kick. Turn on **Follow the keys** to play bass lines with it, and **Stop with the key** to end each note
  when you let go.
- **Click** is the knock at the beginning, made of noise, a short tone or both. **Drive** makes the kick heard on small speakers.
- **To Sampler…** makes a recording of the kick and puts it into a Sampler, on the next free pad of a drum machine or into
  **My sounds**. The Kick maker stays as it is.

## Make electronic drums

**Drum synth** has 16 pads on the same keys as the drum machine, so notes, MIDI files and drum steps fit both. It needs no
recordings: each pad calculates its drum. Pick one of the sixteen kits, then choose a pad and change it. **Model** says what makes
the sound. All models have the same settings:

- **Pitch** moves the drum up or down by semitones. **Fall** starts the hit higher and lets it drop, which turns a low tone into a kick.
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

## Play a drum kit in a room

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

## Tune the drums to the song

A kick that rings on a note outside the key makes the bass muddy. Give the song a key with **Key of the song…** first. Then open the
menu of the track and choose **Sound and layers**, **Tune to the song…**. It is in the menu of a pad too. It works for the drum
machine, the drum synth, the acoustic drums and sampled drums with one drum on each key.

- Bloodline plays each drum once, silently, and shows the note it rings on. Hats, claps and most snares have **no clear pitch** and
  stay as they are.
- A kick goes to the first or the fifth note of the key, whichever is nearer. Another drum goes to the nearest note of the key. None
  moves by more than three semitones.
- Press **Play** and compare **Before** and **After**. You hear only the drums and the bass until you switch that off.
- **Leave** keeps one drum as it is. **Apply** changes the pitch settings of the instrument, and one undo takes all of it back.

The toms of the acoustic drums share one setting, so they move together, by the middle one. For a loop, right-click the clip and choose
**Stretch**, **Pitch of the kick…**. It says what the kick rings on and changes nothing.

## Give a drum its own track

To put an effect on one drum, choose its pad and press **Own track**. To do this for every
drum that is played, open the menu of the track and choose **Sound and layers**, **Split all drums**. The song sounds as before:
the effects, volume and automation of the track are now on a group around the new tracks. Pads with the
same **Choke group** stay together on one track. Remove effects on notes, such as Scale, first.

## Try the sound with the keys below

Two octaves of keys are below every instrument. Press one to hear the instrument, or drag along them. They
show the notes that sound, also those of the song. **Lower** and **Higher** move them by an octave. On drums and
on SF2 or SFZ instruments the keys without a sound are grey.

**Hide** beside them takes them away, and **Keyboard** at the top of the panel brings them back. In a narrow window without that button, press
**Ctrl+K** and search for **Keys below the instrument on or off**. They hide by themselves where the window is too low.

## Layer instruments on the same notes

Press **Add a layer** in the instrument panel, choose a second instrument, and both play the same notes. The new track
stands in a group with the first one, so one fader moves the whole sound. A track can have any number of layers.

A layer is an ordinary track that takes notes from another one. To set this yourself, or to change it, right-click a track and
choose **Sound and layers**, **Notes from…**. Notes that you draw on a layer play besides those it takes.

- **Lowest key** and **Highest key** choose a part of the keyboard. Give the bass the keys up to B3 and the piano those from C4 to
  split the keyboard between two sounds.
- **Softest** and **Loudest** go from 1 to 127. A layer from 100 up joins in only when you play hard.
- **Transpose** plays the layer higher or lower, for example 12 semitones for the octave above. The limits count for the keys before that.

A layer gets the notes as they come out of the effects on notes of its source, and its own effects on notes come after that. It also
gets bends, modulation and pressure, unless it has its own. Notes with a chance play on all layers or on none. A muted source still
gives its notes. Two tracks cannot play each other's notes.

Layers play in the song, with what you play live, with launcher cells of the source, and in frozen and exported tracks. A few things differ:

- A VST3 plugin as a layer needs the companion while you play it. A plugin takes a few milliseconds longer to answer than a built-in
  instrument. If it stands on a frozen track, you hear it live without the Bloodline effects on that track.
- A frozen layer with a built-in instrument plays live while computer keys or chord pads are on, or a MIDI keyboard is connected.
  If it also has a VST3 effect, you hear what you play without the effects on that track. The song keeps its frozen sound.
- In the launcher, a layer with a cell of its own in a row plays that one. A cell that goes on by chance does not take its layers along.
- MIDI, DAWproject, REAPER and Ableton files have the notes of each layer on its own track. Sheet music has them only on the track they come from, and a
  line below the score says so. An AAF file has the finished sound of each layer on its own track.

If you delete the source, the line at the bottom names the tracks that lose its notes. **Undo** brings them back.

## Load an SF2 or SFZ instrument

Drop an `.sf2` or `.sf3` file or the folder of an `.sfz` instrument on Bloodline to play a recorded
piano, strings or a drum kit. The panel shows which keys play which recordings. See [SF2 and SFZ instruments](soundfonts.md).

## Use a VST3 instrument

Choose **VST3 instrument…** in the list of kinds to play notes through a plugin on
your computer. It needs the companion app. See [VST3 plugins](plugins.md).

## Play a synth or drum machine on your desk

Choose **Hardware synth** in the list of kinds to play a device that is connected over MIDI. Your browser asks once
whether Bloodline may use MIDI; choose **Allow MIDI** in the panel if you said no before. Then:

1. Choose the device under **Choose an output** and its **Channel**.
2. Draw or record notes as for any other instrument. Clips, launcher clips, bends, modulation,
   pressure and the notes you play live all go to the device.
3. To pick a sound, set **Program** from 1 to 128. Some devices also need **Bank** (controller 0) and
   **Fine bank** (controller 32). At **None**, Bloodline sends nothing and the device keeps the sound you chose on it.

Bloodline sends the program when you open the song and each time you press Play. If you switched the device on later or
turned its knobs, press **Send now** to send the program and all values of the track again.

To choose sounds by name, click **Programs…** beside the output. Type a name for the program that is set, or press
**Open a list…** and choose a text file with one program to a line, such as `5 Electric piano`. A line `Bank 2` or
`Bank 2 32` says in which bank the lines after it are. Then click a name to hear it on the device.

For another sound later in the song, right-click **Program**, choose **Show automation lane** and add a point where it
begins. The device keeps each program until the next point, and gets the new one just before the note.

Up to eight knobs of the device can follow the song. Look up their numbers in its manual, for example 74 for
the cutoff, and set them under **MIDI number**. The slider above then moves the knob, and you can automate it: right-click it and
choose **Show automation lane**. **Name controllers…** gives them names.

The sound comes from the device, so it is late by the time it needs. Raise **Delay** until it is in time with the other
tracks; its notes are then sent that much earlier. If a note hangs, press **End all notes**.

To hear the device through Bloodline, connect it to an input of your audio interface, add an audio track, arm it for that
input and turn on [Hear yourself](recording.md).

To include the synth in an export, connect its return to your interface and open the input in the
[recording panel](recording.md). Measure the delay there for best timing. Leave that input open.
Keep any audio clips on a separate track.

1. Stop playback and choose **Record the synth** in its panel or **Freeze** in the track menu.
   For several synths sharing a return, choose **Record synths…** in **Export audio**.
2. Choose one input or a stereo pair. Bloodline remembers this choice. Check the tracks and estimated time,
   then choose **Record**. Only one synth plays at a time, from its first clip with an extra second for releases.
   **Stop** or **Escape** discards the whole batch.
3. The tracks now play their recordings, with level, pan and sends still live. Choose **Export** to write the mix.
   A track named as silent in the export window still needs recording.

A tempo change makes the old recording inactive. Freeze again to replace it. Use **Unfreeze** before editing
notes or device settings, then record again. The recording is the raw input, so put effects for it on a group.
To keep a longer release or combine other audio on the same track, record the return by hand on an audio track.

The song keeps the name of the output. On a computer without it, the panel says so and the rest of the song plays.
Bends reach as far as the device is set to, often two semitones. Try an arpeggiator
before **Hardware synth** and hold a chord. The outgoing notes follow the effect.

The sustain pedal sends controller 64. Recorded notes keep their held lengths. To draw a pedal
change, set a controller to 64 and use values of 64 or more for down, less for up. Two tracks
on one channel share the pedal and wheels. Use separate channels for independent control.

## Make a sampled copy

A copy made of recordings plays on any computer and costs little, whether the original is a heavy synth, a VST3 plugin or a
synth on your desk.

1. Click the instrument of the track and choose **Sampled copy…**, or press Ctrl+K and type "sampled copy".
2. Set the lowest and the highest key. They start at the keys that your notes use. Choose how many keys share a recording: 1
   sounds closest to the original, 6 is the smallest.
3. Choose how many velocities to record, how long each note is held and how long its tail may ring. **Effects of the track**
   go with the new track; click **On the new track** to have them in the recordings instead.
4. Read below how many notes that makes, about how long it takes and how large it gets, then click **Make the copy**.

You can go on working meanwhile; the status bar shows how far it is, and **Stop** leaves nothing behind. In the end the copy is
on a new track below, with the same notes, and the original is muted. One undo takes all of it back.

**A synth on your desk** is recorded through an input. Connect it, choose **Hardware synth** as the instrument, and open the
input in the panel. Bloodline plays a few notes first to measure how late the synth is. This takes as long as the notes do, and
nothing else can play or record until it is done.

**What a copy cannot do:** a note longer than the recordings ends early, so make them at least as long as your longest note.
Knobs that you automate, slides from note to note and drums that cut each other off stay with the original.

## Keep a sound you made

Click the name of the sound and choose **Save sound…**. Your sounds come first in the same
list, in every song. See [Save your own sounds](sound.md).
