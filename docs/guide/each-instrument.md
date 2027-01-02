# Each instrument in detail

[First song and guide index](README.md) · [Choose an instrument](instruments.md) · [Drums](drums.md)

Choose the kind of instrument by its name in the panel **Instrument** of a [track](words.md#track). [Choose an instrument](instruments.md) has a short word
on every kind. This page follows the same order: [synths](words.md#synthesiser) first, then instruments that sound like real ones, then those that play recordings.

## An instrument in its own window

Click the instrument button in the track head or choose a new instrument. If the instrument has its own drawing
and there is room above the panel, its window opens in the song. The space bar still plays the song and the
computer keys still play notes. Escape closes the window. Opening a song or changing tracks leaves a closed window closed.

For just the panel, turn off **Open instrument windows by themselves** in **Preferences › Appearance**.

On a small screen the window leaves out its keys to keep its words readable: **Keys** in its title shows them again. If it would
still be too small, only the panel opens, and **Window** opens the drawing over the song.
This choice applies to all your songs here. It also applies to running VST3 and CLAP plugins, which open their
own windows when you open the instrument or choose the effect.

You can always choose **Window** in the instrument panel or double-click the instrument button in the track head,
even for an instrument with plain knobs. For a plugin, choose **Open its window**.

Drag the title to move the window and a corner to resize it. Bloodline remembers the size for each instrument.
Choose another instrument track to follow it, or press **Pin** to stay with this one. Use the arrows to try the
previous or next sound, or click the sound name for the list. Play the keys at the bottom and slide between
them. **Keys** hides or shows them.

**Own window** lets you put the instrument on a second screen. Allow pop-ups for Bloodline if needed.
**In the song** brings it back. Escape closes the open menu first, then the window.

The window of Drip Synth has three looks. Press one of the three round buttons beside its name to change it: your
browser remembers it for all songs. The small animal dances while the song plays. **All sounds** opens the list.

## Synth, FM synth and Wavetable: wide sounds and movement

The Synth, FM synth and Wavetable share some settings. In the Synth they are under **Movement** and
**Voices and output**, where **Unison detune** and **Unison width** are called **Detune** and **Width**. The FM synth has a section for each, on the pages of **More**. In Wavetable they stand in sections.

- **Unison** plays up to seven copies of each note, a little out of tune with **Unison detune** (**Detune** in Wavetable) and
  from side to side with **Unison width**. With seven copies a note takes several times the work, so a slow computer plays
  fewer notes at once. A new number of copies or type of [filter](words.md#filter) is heard from the next note on.
- **One voice** plays one note at a time. With **Glide**, a note that begins while another is held slides there without a new start.
- The [pitch](words.md#pitch) [envelope](words.md#envelope) starts a note higher or lower. A bass that begins 24 [semitones](words.md#semitone) up and falls in 0.05 s has a hard front. In
  Wavetable, connect an envelope to **Pitch**.
- **Sub** adds a sine one [octave](words.md#octave) below. **Filter type** is low pass, band pass, high pass or notch. **Steep filter** cuts twice as hard.
- Two [LFOs](words.md#lfo) move the pitch, filter, level and [pan](words.md#pan), and the pulse width or the depth of the modulation. They run in [Hz](words.md#hz), or with **LFO sync** in [beats](words.md#beat) of
  the song. In Wavetable, use its connections.

Try the presets **Sliding bass**, **Wide saw lead**, **Glass pad** and **Drifting pad**.

## Wavetable: let it move

Three envelopes and three LFOs can move almost every control of the Wavetable. They stand on the left of its panel.

- Drag **Env 2** or **LFO 1** onto a knob, a picture or a button to connect them. Or press it and choose from the list, which
  also has **Pitch** and **Pan**. There are six connections.
- Below is a line for each connection: what moves, what it moves, and how much. Click the first two to change them. Drag the
  bar up or down for the amount, or click the number to type it. At 0 the connection is free again.
- A blue square marks a control that is moved. Point at it, and the line at the bottom names what moves it.
- In the picture of a table, the dark lines are those that the connections can reach. The bold line shows the position that
  is set, with its [automation](words.md#automation). It does not follow single notes.
- Envelope 1 is also the level of each note. An LFO says below its knob how often it goes round.

## Wavetable: make a table from your own recording

1. Open the panel of the Wavetable and drop an audio file on an [oscillator](words.md#oscillator), or press **Own table…** beside its picture. A sung or
   played note that changes slowly works best.
2. On top is the recording, with a small line at each place where a wave was cut. Drag **First place** and **Last place** to use only a part.
3. Below, the picture shows the waves that were cut, the first in front. Drag the slider under it, or use its arrow keys, to go through them: each
   one plays as you come to it, and **Hear** plays it again. Red marks show where a wave differs much from the one before. There it can click.
4. Press **Use**. The table takes the place of the old one, and **Position** moves through it. Undo brings the old one back.

A recording is cut at its pitch into up to 64 waves, spread over its length, so notes are in tune whatever was sung. Without a clear
pitch it is cut into equal pieces, which sound rough. Of a long file only the first minute is used.
[WAV](words.md#wav) files of tables made for other synths, with 2,048 [samples](words.md#sample) for each wave, come in as they are, up to 256 waves.

The table is kept in the song, in **My sounds** and in backups. **Save as WAV** writes it as a file that other synths can read too.
The list of tables shows it as **Own table**, so you can go back to it after trying others. A new sound for the Wavetable removes it.

## Wavetable: open sounds made for Vital

Drop up to 32 `.vital` files, or choose [Import sounds made for Vital…](app). A list shows each sound, what comes in and what is
left out. **Import** puts one sound on the track where you dropped it, or on a new track. Several get a track each. One undo takes all of it back.

The sounds play on our **Wavetable**, so they come close but are not the same. The two loudest oscillators come in with their
tuning, unison, one filter, the envelopes, up to three LFOs, six connections, glide and level. Their tables come in as
own tables, kept in the song, with up to 65 waves each. A table that is not made of drawn waves gets one of ours in its place, and
the list says so. A sound that is silent until an LFO opens it comes in too: an LFO that runs once becomes an envelope. A sound of
noise alone plays its own recording on our [**Sampler**](words.md#sampler). If nothing would be heard, the list gives the reason. [Effects](words.md#effect), a third oscillator and other connections stay behind: add our effects after the instrument
where you miss them.

## Phase synth: bend a wave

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

## Six operators, and .syx files

Choose **Six operators** and start with one of its 54 sounds, such as **Lantern piano**, **Iron string bass** or **Winter choir**.
Each sound has six sine waves, called operators. Some are heard. The others change the tone of the ones below them.

- **Open a .syx file…** takes voices for the Yamaha DX7 and keyboards that share its format, one at a time or 32 in a bank. The voices
  open as a list. Click one and play to hear it. Press **Enter** to keep it or **Esc** to go back. **Sounds of** below
  the button opens the list again.
- The boxes show how the operators are wired. Click one to change its numbers beside the picture. An operator over another
  changes it, and those on the line at the bottom are heard.
- Click **Algorithm** on the left for another of the 32 ways to wire them.
- **Level** of a lower operator sets how loud it is. **Level** of an upper one sets how bright the sound gets.
- [**Ratio**](words.md#ratio) sets how many times faster an operator [swings](words.md#swing) than the note. Whole numbers sound like strings and pipes. **Fine**
  moves it in between, for bells. With **Fixed pitch** on, the operator keeps one pitch on all keys.
- [**Feedback**](words.md#feedback) lets one operator change itself, for a rougher sound.
- **Rate** and **Level** 1 to 4 under **Envelope** shape each note. A higher rate is faster. The note stays at level 3 until you let go.

32 of the sounds come from Dexter, a synth of [Synthin](https://github.com/binpas/synthin) by binpas, with permission. Click the name of the
sound and choose the group **From Synthin** to see them together, such as **Tine time**, **Koto logic** or **Metal rain**. Dexter plays
them with a chorus, echo, reverb or drive of its own. Here they are dry, so add those as [effects](effects.md) if you like. **Notice** in
the panel says how they may be used.

The song keeps the numbers of the voice, so it plays without the file. The name is not kept: choose **Save sound…** to have
the voice under its name in other songs. A voice may sound a little different here than on the old keyboards.

The sound engine comes from Music Synthesizer for Android by Google and the authors of Dexed, by way of Drip Synth. It is used
under the Apache License 2.0.

## FM synth: open sounds of a DX7

There are many free sounds for this famous FM synth, mostly 32 in one `.syx` file. Drop one or more of these files on the window.
A list shows the sounds, and nothing in your song changes yet.

- **Listen** plays a sound and shows below the list what is left out of it.
- **Use** puts one sound on the track where you dropped the file. If you dropped it elsewhere, it goes to the track whose panel is
  open, or to a new one. **Undo** takes it back.
- **Keep 3 in My sounds** keeps all that are ticked, here three, for every song. See [Save your own sounds](sounds.md).

The list chooses the instrument. Sounds with tremolo, a pitch envelope or levels that change over the keyboard go to
**Six operators**, which has all of that. The others go to the **FM synth**. It has four operators and four ways to join them, and the
DX7 has six and 32, so Bloodline takes the ones that matter most.
To hear all six, open the file in **Six operators** instead, as above.
**Close** means that nearly all of a sound came across. **Similar** means that a part is missing, such as an operator or a fixed
pitch. Neither sounds exactly the same.

If a file was not copied completely, that part of it is left out. A wrong check sum is common: the sounds are still read, and
the list says so.

## Bass line: write a sliding bass

The **Bass line** listens to how its notes are written:

- A note that begins before the one before it has ended **slides** there. **Slide** sets how long that takes. A note on its own
  starts the filter envelope again.
- A note with a [velocity](words.md#velocity) over **Accent over** is an **accent**: louder, sharper and wilder. **Accent** sets how much.
- **Cutoff**, **Resonance**, **Filter envelope** and **Decay** shape the sound. Turn them while the song plays. With **Resonance** at 1 the filter
  nearly whistles. **Drive** makes it rougher.

So you can play it on a keyboard or write in the note editor. For the classic way, use the steps:

1. Select a note [clip](words.md#clip) of up to 16 steps, which is one [bar](words.md#bar) in 4/4, on the track of the Bass line. Without one, move the start
   marker to an empty place.
2. Open **Instrument** and press **Steps**, then **Another pattern**. It throws notes in the
   [key of the song](notes.md), or in C minor if the song has none. Without a clip it makes one.
3. Click a **Note** or an **Octave** to choose another one. **A** makes an accent, **S** slides into the next step and **R** is a rest.
   A slide into a rest, or into the same note, holds the note.

Each click is one step of **Undo**. The steps are the notes of the clip, so you can go on in the note editor and come back. A clip that is
longer, or has notes beside the steps or at the same time, does not fit: the panel says so and leaves it as it is. The last step cannot slide,
because the clip ends there.

Try the sounds **Wet rubber**, **Nearly whistling** and **Angry wasp**.

## Bloodsynth: 90 instruments in one

Choose **Bloodsynth**, then a family and one of its ten sounds, or click the name of the sound to search. There are 90.
With the keyboard on a family or a sound, the arrow keys go from sound to sound, and **Home** and **End** to the first and
the last. The next note has the new sound. One **Undo** takes back the whole way through the list. **Listen** plays one
note while the song is stopped, at the pitch that suits the sound.

- **Tight** makes notes shorter. **Bright** adds high tones and **Warm** takes them away.
- **Grit** roughens the sound, or adds breath and the noise of the bow. **Punch** sets how hard a note begins.
- **Natural**, **Short**, **Accent** and **Soft** set how every note is played.
- [**Dynamics**](words.md#dynamics) sets how much brighter a note gets when you play it harder.
- **Round robin** gives repeated notes four small variations in turn. Turn it off to have every note the same.
- **Level** sets how loud the instrument is.

Drums ring on after a short note and fade when you press Stop.

Sounds from Bloodsynth by The Emonad Foundation: [Bloodsynth](https://github.com/LordEmonad/bloodsynth), under the
[MIT licence](https://github.com/LordEmonad/bloodsynth/blob/6c83175283f56761b7f226380984cc405a7f770e/LICENSE).
**Licence** in the panel shows it too, also without the internet.

## Play Drip Synth

Choose **Drip Synth**. To find a sound while the song plays:

1. Click a group such as **Neon**, a kind such as **Bass**, or type a word under **Find a sound**. The list then shows only what fits all of
   them. **All** shows the rest again.
2. Click a sound. The next note plays it.
3. Go on with the arrow keys: **Up** and **Down** for the next sound, **Left** and **Right** for the next column. From the search, **Enter**
   goes to the list. One **Undo** takes back the whole tour; another group, kind or word begins a new one.

**Favourite** at the left keeps the sound you hear, and **Favourites** lists those you kept. They are the stars of **Find a sound** too.
In a small window, **More** goes on to the other knobs.

- Most knobs start in the middle, **As the sound**, where the sound is as its author made it. Turn them to either side for less or more.
- [**Chord**](words.md#chord) plays a fifth, a triad or a seventh chord on every key.
- **Arpeggio** plays the keys you hold one after the other, in the [tempo](words.md#tempo) of the song. It also runs while the song stands still.
- **Playing** chooses between several notes, one note, and one note that slides to the next.
- **Effects** turns all effects of the sound off. **Echo** and **Space** set how much of them you hear.

The sounds under **Drums** whose names begin with **Kit** have a drum on every key. The panel lists them in place of the envelope, and the note
editor shows them too. Stop ends every arpeggio, echo and long tail. When automation or a macro moves **Sound**, it only stops at sounds that exist.

Drip Synth by Dotan J. Nahum: [Drip Synth](https://github.com/jondot/dripsynth), under the
[MIT licence](https://github.com/jondot/dripsynth/blob/04e031d39167e6fae307fef2d22359f8c652bde0/LICENSE), with a part under the Apache
licence 2.0. **Licence**, **Notice** and **Apache licence** in the panel show them too, also without the internet.

## Junebug

Choose **Junebug** and hold a chord. Step through its 64 sounds with **Next**: strings, brass, basses, keys, leads, pads and effects.

- **Chorus** makes the difference between a plain sound and a wide, moving one. Try **Slow** first.
- **Cutoff** takes the high part away, and **Filter envelope** opens it again with each note.
- **Pulse**, **Saw**, **Sub** and **Noise** choose what goes into the filter. Use several at once for a fuller sound.
- **Voices** on **Unison** puts all eight voices on one note, for basses and leads. **Unison spread** sets how far they are apart.
- **Arpeggio** plays the keys you hold one after the other.

**More** goes on to the other settings, with echo and reverb at the end.

Junebug comes from [Synthin](https://github.com/binpas/synthin) by binpas, with permission. **Notice** in the panel says so too, also without
the internet.

## synth-80

Choose **synth-80** and hold a chord. Step through its 16 sounds with **Next**: brass, pads, strings, basses, leads and effects.

- Each key plays two layers with the same settings, marked **I** and **II**. **Mix of I and II** sets how loud they are beside each other, and
  **Detune of II** moves them apart in pitch.
- **Brightness** opens or closes the filters of both layers at once.
- Press the keys harder while you hold them: **Pressure filter** makes the sound open up.
- **Ring modulation** with a high **Ring speed** makes bells and robots, with a low one it trembles.

**More** goes on to the other settings, with echo and reverb at the end.

synth-80 comes from [Synthin](https://github.com/binpas/synthin) by binpas, with permission. **Notice** in the panel says so too.

## Juniper

Choose **Juniper** and hold a chord. Step through its 16 sounds with **Next**: pads, brass, strings, bells, basses and arpeggios.

- It holds two whole sounds, the upper and the lower one, with the same settings each. **Keyboard** plays the upper one alone, **Both** on every
  key, or each on its own side of **Split at**.
- **Balance** sets how loud the two are beside each other.
- **Mix** goes from the first wave to the second. **Sync** and **Cross modulation** make sharp and metallic sounds of the two.
- **Arpeggio** plays the keys you hold one after the other. With a split keyboard it takes only the lower side.

**More** goes on to the other settings, with echo and reverb at the end.

Juniper comes from [Synthin](https://github.com/binpas/synthin) by binpas, with permission. **Notice** in the panel says so too.

## Minnow

Choose **Minnow** and play one note after the other. Step through its 24 sounds with **Next**: basses, leads, brass, pads and effects.

- **Voices** on **One** plays a single note, as a bass or a lead needs it. **Chords** plays up to eight.
- **Oscillator 1** to **Oscillator 3** switch the three waves on. **Tune 2** and **Tune 3** move two of them a little away from the first, for a fuller sound.
- **Glide** slides from note to note. Notes that overlap flow into each other, unless **Strike again** is on.
- **Resonance** at the top makes the filter whistle. With both **Key follow** switches you can play it.
- **Pitch modulation** and **Filter modulation** let the second wheel of a keyboard move the sound with the third wave.

**More** goes on to the other settings, with echo and reverb at the end.

Minnow comes from [Synthin](https://github.com/binpas/synthin) by binpas, with permission. **Notice** in the panel says so too.

## Sibyl

Choose **Sibyl** and hold a chord. Step through its 40 sounds with **Next**: brass, strings, keys, basses, leads, bells and effects.

- **Oscillator B moves** and **Envelope moves** say how far the second wave and each note move the first one. **Move pitch A**, **Move width A** and
  **Move filter** choose what they move. At first nothing is chosen.
- **Sync** ties the first wave to the second. Turn **Pitch A** for a sharp lead.
- **LFO amount** lets in a slow wave, and the second wheel of a keyboard adds more. The switches that begin with **Wheel to** choose what it moves.
- **Later filter** swaps the early filter, which bends loud sounds, for a smoother one.
- **Unison** puts all eight voices on one note.

**More** goes on to the other settings, with echo and reverb at the end.

Sibyl comes from [Synthin](https://github.com/binpas/synthin) by binpas, with permission. **Notice** in the panel says so too.

## Four sounds: glide between them

Choose **Four sounds** and hold a chord. Drag the point in the square on the left: in a corner you hear only the sound of that corner,
and in between a mix that stays equally loud. **Sound A** to **Sound D** are the corners. Choose a **Wave** for each, the same as in the Wavetable.
**Colour** makes a corner dull or bright, **Tune** shifts it in cents, and **Level** makes it softer.

- Record the movement: turn on **Write** and drag the point while the song plays, or draw automation for **Across** and **Up**.
- Or let the point travel by itself. Set **Path** to **From each note** to begin anew with every note, or to **Runs through** to follow
  the song. The square then shows the points of the path; drag them. **Points** sets how many there are, up to eight.
- **Length** is the time for one round. 8 beats are two bars of 4/4. With **Free**, **Seconds** counts.
- [**Chorus**](words.md#chorus) makes the sound wide. **Cutoff** darkens it, and **Envelope** beside it opens the filter with each note.

Try **Slow clouds** for a pad, **Restless eighths** or **Paddle wheel** for a rhythm, **Corner bass** for a bass and **Raindrop strings** for
plucked notes.

## Piano

Choose **Piano**, then a sound: **Concert grand**, **Jazz club**, **Old upright**, **Saloon** or **Felt upright** are far apart. Nothing is recorded, so
you can change the instrument itself. The panel shows it from above: the strings you hear tremble, and the pedals go down as you press them.

**Window** in its title opens the piano itself: you look into it from above, the strings that sound light up and move, and the keys go
down as the song plays. **Closed**, **Half** and **Open** move the lid.

- **Drag in the picture:** the edge of the lid opens it, and the two rings are the microphones. Pull them to the right for more distance and
  apart for more width. The pedals can be dragged too.
- **Size** goes from a small upright to a concert grand. **Hammer** makes the hammers soft or hard, and **Felt** puts a strip of cloth in
  front of the strings for a close, quiet sound. Raise **Key noise** with it to hear the wood and the dampers.
- **Hold the pedal.** Use the pedal of your keyboard. The other strings then ring along, by as much as **Ring along** says, and with a pedal that
  knows more than up and down a half pedal lets notes fade slowly. In the song, draw automation for **Pedal** to get the same.
- **Soft pedal** is the left one: rounder and a little quieter.
- **Lid** and **Distance** say how open the piano is and how far away you sit. **Soundboard** adds more of the wood.
- **Out of tune** is how long nobody has tuned it. A little is lively; **Saloon** has nearly all of it.
- **Dampers** sets how fast a note ends after the key, and **Ring** how long it lasts while you hold it. The highest keys have no dampers, as in a
  real piano, and ring on by themselves.

## Pianos from blood-sound

Choose **Piano** to move the microphones, **Electric keys** to set the pickup distance, or the pianos from **blood-sound** to
compare seven keyboards with the same passage. Start on middle C. Each control starts at zero, the sound of the instrument as made.

- Try **Jazz grand** for a close sound, **Concert grand** for ringing chords or **Waveguide grand** for a lively bass.
  Raise **Unison** to hear the strings of one key beat against each other. **Stretch** lifts the upper overtones.
- For a quiet verse, try **Felt upright** with **Felt** turned up, or **Felt grand** for a softer attack and a long tail.
  Turn up **Key noise** to hear the action. A control only changes an instrument with that part.
- Play **Tine piano** or **Reed piano** harder for a sharper edge. Raise **Drive** to push the amplifier.
  **Tremolo** moves the tines between the speakers and makes the reeds pulse. Then set **Tremolo speed**.
- Hold the sustain pedal and play the same key again to hear a fresh attack over the ringing note.
  Try the soft pedal before striking a chord for a gentler start.

## Plucked strings

Pick one of three basses, four guitars, two harps, mandolin, harpsichord, pizzicato strings or psaltery.
The middle of each setting keeps the sound of that instrument. A setting for a part it lacks has no effect.

- Turn **Sustain** down before playing the guitar for the short sound of a palm resting on the strings.
  Leave it in the middle for an open sound. **Ring** changes how long the note lasts after you lift your finger.
- For a clearer start, turn up **Pluck noise** or **Thump**. Try **Buzz** on the upright bass.
- On the mandolin, **Pair tuning** sets the difference in pitch between the two strings of a pair.
  Turn up **Pick delay** to hear the pick cross from one to the other.
- On the harpsichord, raise **Unison** to double the note or **Octave** to add a higher string.

A guitar has six strings and a bass has four. When a new note needs a string that is already sounding,
it cuts the old note short. In a seven-note guitar chord at least one note gives way. Even a smaller
chord can lose a note if several low notes need the same string. Try moving one up an octave.
Keys far outside the range of each instrument are silent.

## Strummed guitar: chords as on a guitar

Choose **Strummed guitar** and hold a chord. It takes the grip that a guitarist would take, the same one that
[Chords to play](chords.md) shows, and strums its strings one after the other. Begin with **Steel strings**, **Nylon strings by hand**, **Twelve strings** or
**Ukulele**.

- **Let it follow the song.** Write chords on the [chord track](chords.md) and choose a **Pattern**, such as **Campfire**, **Waltz** or **Picking**.
  It strums them without a clip. If you hold a chord, it plays that one instead. **Swing** and **Looseness** make it less even.
- **Strum it yourself.** The keys from C2 to B2 are the strokes: down, up, both muted, only the low or the high strings, and each string alone. Hold a
  chord above them and play the strokes with the other hand. The note editor names these keys. Turn **At once** off if a chord should
  wait for a stroke.
- **How hard you play** sets the strength, and hard strokes are faster. **Time** is how long the hand takes across the strings.
- **Pick** goes from soft fingers to a hard pick, and **Struck at** from the bridge to the neck. **Palm mute** rests the hand on the strings.
- **Capo** holds the chords higher up the neck, so that more open strings ring.
- **Finger noise** is the squeak when the chord changes. At 0 there is none.

## Bowed strings, bars and glass

Hold a note on **Solo violin**, **Viola** or **Cello**. Press the next key before you let go and the player changes pitch in one bow.
Leave a gap longer than 15 milliseconds to start a fresh bow. Notes within 10 milliseconds of each other sound together as a chord.
Use **Scoop** to slide into a note and **Vibrato** to widen the sway once it settles.

On **Chamber strings**, turn up **Width** to spread the players across the speakers. Add **Stagger** to hear their bows start a little
apart, **Detune** for small differences in pitch and **Swell** to bring out the middle of a long note.

Give **Bowed vibraphone** and **Bowed piano** time to sing. Shorten **Attack** for quicker notes, or raise **Grip** for more bite.
On **Bowed glass** and **Bowed mug**, raise **Split** to hear two pitches and **Circling** to move faster between them.

Zero keeps each instrument's own sound. A setting only affects instruments that use it. Keys outside the playing range stay silent.

## Mallets, bells and found objects

Try **Vibraphone** with a short note, then hold the same key. Letting go brings a damper down
on the bar. Turn **Release** up to slow it down. Turn **Ring** down for a short tap or up to let
the sound last. Above the middle, Ring also lifts the damper. All the way up, the note rings
freely even after you let go.

- **Tubular bells** and **Celesta** have dampers too. The highest celesta notes (key 96 and up)
  always ring freely.
- **Marimba**, **Xylophone**, **Glockenspiel**, **Kalimba**, **Hand chimes** and **Timpani**
  fade on their own, however short the note. Try **Tap** and **Thump** to change the stroke.
  **Touch** spreads soft and hard strokes further apart in volume. **Variation** makes repeated
  strokes less even. **Soft strokes** takes the edge off the quietest ones.
- In **Music box**, a tooth rings until the next pin catches it. Close the **Lid** for a muffled
  sound or bring up **Pin click** and **Shimmer** to hear the mechanism and the other teeth.
- **Mugs** plays a different pitch on each key. **One mug** hits the same cup in different places.
  Both ring after you let go. Try **Hardness** to change the tip that strikes the cup.
- Hold a key to brush a **Brushed bronze plate** or **Brushed piano strings**. **Brush speed**
  sets how fast the brush circles and **Swirl** brings out each turn. Try **Wires** and **Hiss**
  for a rougher sound. Letting go lifts the brush. The plate rings on. The strings have dampers
  below key 89.

**Brightness** and **Ring** work on all fourteen sounds. The middle of each setting gives the
original sound. Keys far outside the playing range stay silent.

## Winds and brass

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
- Under **Vibrato**, **Amount** begins after [**Delay**](words.md#delay), so short notes stay plain.
- **Width** spreads the players of a section from side to side.

## Horns and saxes

Choose a trumpet, muted trumpet, trombone, French horn, tuba or one of four saxophones. For four players together, choose **Brass section**. Play softly for a darker tone.
Strike harder to blow harder. A key far outside the player's range stays silent.

- Overlap notes to slur a melody. Leave more than 15 ms between them to hear a fresh **Tongue** attack.
  Notes that start within 10 ms of one another get separate players. This works both on the keyboard and in a clip.
- Hold a long note to hear **Vibrato** come in. Turn **Scoop** down to slide up into the note.
- Turn **Mute** up on the trumpet or trombone, or down to open up the muted trumpet.
  On alto, tenor and baritone sax, turn **Subtone** up for a gentler, breathier sound. Try **Growl** or **Flutter** for a rough edge.
- Return any setting to zero to hear the player's usual sound.

## Pipe organ

Choose **Pipe organ** for a church organ with twelve stops, from **Subbass 16'** and **Principal 8'** up to **Mixture IV**, **Trumpet 8'**, **Bassoon 16'** and **Vox humana 8'**.

- Pull the stops in the panel to blend foundation flutes, principals, upper mutations and reeds.
- **Chiff** adds the brief breathy puff at the start of each pipe.
- **Wind sag** dips the pitch slightly when heavy chords pull a lot of wind.
- **Tremulant** and **Tremulant speed** gently wave the wind pressure.
- **Swell** opens and closes the shutters around the pipes; move the modulation wheel to sweep them while you play.
- Turn **Coupled** off. Below **Pedal split** you hear Subbass and Bassoon. From there up to **Manual split** you hear
  Principal, Octave, Super, Mixture and Trumpet. From **Manual split** up you hear the two flutes, Twelfth, Tierce and Vox humana.
  Pull at least one stop for each part you want to hear.
- Press harder to raise the level. The recorded wheel moves the same shutters as the live one.
- The starting sounds add **Room** as a separate effect unless the track already has one.

## Organs and accordion from blood-sound

Choose **Organ** to type a drawbar setting or **Pipe organ** to split the keyboard, and try these four for a
percussive lead, a small group of pipes, a hand crank or the shimmer of several reeds.

- **Tonewheel organ** plays the upper keyboard only. Hold a chord and raise **Speaker speed** to hear the
  speaker speed up. Lift all the keys to hear **Percussion** again on the next note. Turn it off to use the
  highest drawbar, **1'**. **Chorus** offers three depths of vibrato alone, then three mixed with the steady note.
- On **Small pipe organ**, start with **8'** alone. Add **4'** for an octave above and **Mixture** for a bright
  edge. Raise **Wind sag** to hear the pipes dip in pitch as you add notes.
- On **Barrel organ**, raise **Wobble** to hear each turn of the handle. **Crank speed** changes how fast it
  turns and **Wear** lets the pipes drift apart in pitch.
- On **Musette accordion**, raise **Musette** to bring in the extra reeds and **Beating** to make them shimmer
  faster. Move **Bellows** to shape a long note.

The keys run from C2 to C7, with one more octave below on **Small pipe organ**.

## Accordion, harmonica and melodica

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

## Woodwinds from blood-sound

Choose **Woodwinds** for a solo with automatic slurs or a harmonica chord. Choose **Winds and brass** for a whole section or to change the shape of the tube.

In the **Woodwinds** window, click **Concert flute** and play a few notes. Switch to **Piccolo** in the same row and try them again. If a low note goes quiet, check the [player’s range](notes.md).

![Concert flute in the Woodwinds window, with the other players along the top.](woodwinds-window.png)

Choose a concert flute, piccolo, oboe, clarinet, bassoon, recorder, ocarina or harmonica.
Hold one key until you play the next to join the notes in one breath. Leave a short gap for a fresh attack.
It works the same way when you draw the notes. Strike several keys together for a chord.

Turn **Tongue** up for crisp starts and **Breath noise** up to hear more air. Try **Scoop** to slide into the pitch
and **Vibrato** for a sway on long notes. At zero each setting follows the instrument you chose.

## Voices: let them sing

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

## Chip: the sounds of early computers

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

## Drone: hold a sound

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

## Transitions: lead into the next part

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

## Sampler: play a recording

**Sampler** plays one recording at different pitches. Drag a file from
**Project audio** to the picture or click **Choose file**. **Import audio**
adds a file to the project. **Previous files** and **More files** page through
a long list. Choose a recording to assign it.

- Set **Root** to the key that should play at the original pitch.
  Type a note such as `C4` or its [MIDI](words.md#midi) number, `60`.
- Drag **Start** and **End** on the picture. With [**Loop**](words.md#loop) on, the sound
  repeats from the **Loop** handle, and the slope before the end is the [crossfade](words.md#crossfade): drag its square to make it longer.
  Loop edits take effect on the next note.
- The handles snap to the nearest place where the wave rises through zero, which avoids clicks. Hold **Alt** to place them freely.
  With a handle selected, use the left and right arrows to move one frame, or **Shift** and an arrow for ten. **Enter** lets you
  type, and a double-click resets.
- Turn the wheel over the picture to look closer, and hold **Shift** to move along. **All** shows the whole recording.
  A line for each note shows where it plays, as high as the note is loud.
- **Find loop** over the picture listens for a part between **Start** and **End** that can repeat unheard, so that a key can be held.
  It turns **Loop** on and sets its start, its end and the **Crossfade**. Press it again for up to five different ones. Drums have none.
- The curve on the right is how loud each note is as it begins and ends: see [Choose an instrument](instruments.md).
- The filter with its own envelope and the envelope for the pitch are below the picture. In a low window, click **More**, or drag
  the strip above the instrument up.
- **One voice** ends a note when the next one starts, as for a bass.
- **Glide** slides from one note to the next. With **One voice** on, only notes that overlap slide, and the
  recording runs on, as in an 808 bass.
- **One-shot** plays to the end however short the note is, without the loop. [**Release**](words.md#release) then fades the end.
- **Reverse** plays from the end to the start and turns the picture round.
- Try **Natural** for a quick [attack](words.md#attack) or **Slow swell** for a gradual start.

**Replace** lets you pick another recording. **Clear assignment** disconnects
it from the instrument. **Reveal file** finds it in the project list.
These actions leave the original recording intact. If the file is missing,
use **Replace** to choose an available one.

## Make an instrument of one recorded note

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
