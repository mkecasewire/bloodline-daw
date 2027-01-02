# Each effect in detail

[First song and guide index](README.md) · [Effects](effects.md) · [Mixing](mixing.md)

Open **FX** on a [track](words.md#track), click **+ Add** and pick the [effect](words.md#effect). [Effects](effects.md) lists all of them and explains what they share, such
as ready settings and the meters. First come the effects for tone and loudness, then those for voices, for colour and for space.

## Equaliser: shape the tone

In **Equaliser**, choose **Bell** to change a narrow area. Higher **Q** narrows it.
**Low shelf** and **High shelf** change everything towards one end of the range.
**Low cut** takes out bass. **High cut** takes out treble. Cuts have no [gain](words.md#gain) control.

## Equaliser 8: eight bands and separate channels

Add **Equaliser 8** under **Loudness and tone**, or open a four-band Equaliser and choose **Turn into Equaliser 8**.
The same four bands keep their settings and [automation](words.md#automation). Four more start switched off. Undo reverses the change.

Choose a numbered band and click **Band off** to turn it on. Drag its point left or right to move the [frequency](words.md#frequency).
For a bell, shelf or tilt, drag up or down to change the gain. The curve combines the band shapes before routing.
**Tilt** lifts one end of the spectrum and lowers the other. **Notch** removes a narrow tone.
For **Low cut** or **High cut**, choose **Slope** from 6 to 48 [dB](words.md#db) per [octave](words.md#octave). At 12 dB, **Q** also adjusts the [peak](words.md#peak) at the cut.

Try **Bass in the middle** from the sound list. It cuts the low notes only where the two channels differ.
**Channel** also lets you choose the middle, left, right or both. Choose a band under **Listen** to hear the
difference that band makes. Choose **All** to return to the full sound. **Match level** follows the input
level to help compare settings. **Mix** blends the processed and original sound.

## Dynamic EQ: change the tone only when it is loud

For a boomy voice, try **Dynamic EQ**. Turn on one of the six bands, choose
**Bell** and try 145 [Hz](words.md#hz). Lower [**Threshold**](words.md#threshold) until the louder syllables lose
some bass. A **Gain limit** of `-6` caps the cut at 6 dB. A positive limit boosts
the band. [**Attack**](words.md#attack) sets how quickly it changes. [**Release**](words.md#release) sets how long
it takes to recover.

## Channel strip: all a track usually needs

**Channel strip** stands under **Split, buses and more** in the menu of effects. It does nothing until you turn something, so go from left to right:

1. Raise **Low cut** until the rumble is gone, and **Gate below** until the pauses are quiet.
2. Raise **Compress** until loud and quiet moments lie closer together. The meter shows how far it turns the sound down.
3. Shape the tone with **Low**, **Low mid**, **High mid** and **High**, and thicken it with **Warmth**.
4. Set **Level** so that the track is as loud as before, or press **Match level**.

The other settings have a switch for each part, to hear what it does, and the frequencies of the four bands. With **Tone first** the
[compressor](words.md#compressor) hears the changed tone. The sounds to start from fit a voice, guitar, bass, kick, snare, overheads, piano and
strings; set **Gate below** again for your recording. A part that is off costs no computing power. For finer work, use the single effects.

## Multiband compressor: control the bass alone

Choose **+ Add** and **Multiband compressor**. Start with **Mix gentle** under
**Choose sound**. Each column controls one band, from low on the left to high on the
right. With **Mix** at 100%, turn on [**Solo**](words.md#solo) in band 1 and adjust **Low border** to
hear which notes it covers. Turn **Solo** off, then lower the band's **Threshold**
until the loud bass notes sit in the mix. A [**Ratio**](words.md#ratio) of 1 leaves the level alone.

**Bands** switches between two, three and four bands. The hidden bands keep their
settings. **Upwards** brings up quieter sounds in a band and **Max lift** limits that
boost. **Undo** restores all the settings from before a sound change.

## Glue: hold drums or the whole mix together

**Glue** belongs on a group or on **Main**. Lower **Threshold** until it turns down by 2 to 4 dB at the loudest moments. With
**Release** on **Adaptive** it lets go quickly after a single hit and slowly after a long loud part. **At most** limits how far it
goes. Raise **Less bass** if the kick pulls everything else down: it then hears less of what is below that frequency, but the bass
itself stays. **Mid/side** treats the middle and the sides apart. **Colour** adds overtones while it turns down. It can follow
another track, like the **Compressor**.

The needle beside the settings shows how much it turns down now. In the green field, from 1 to 4 dB, it holds a group together; in the
red one, from 8 dB, it is mostly too much. The pale line behind it is the last four seconds: it should go up and down with the beat. The
thick mark is **At most**, which the needle never passes. With **Mid/side** there are two needles, black for the middle and blue for the
sides. The bar at the bottom is pale for the bass that **Less bass** leaves out.

## Harshness: take the whistle out of a sound

**Harshness** finds narrow tones that stick out of what is around them and turns them down for as long as they do. You need not know their frequency.

1. Add **Harshness** from **Loudness and tone** and choose a starting point such as **Voice that hurts** or **Ringing cymbals**.
2. Switch **Hear what goes** on. Lower **Sticks out by** until you hear the whistling, and raise it again if words or notes come through.
   Then switch it off.
3. **Strength** is the most that is taken away. Less than 10 dB is often enough.
4. **Works from** and **Works up to** leave the rest of the sound alone. **Lows**, **Mids** and **Highs** give more or less of the strength
   below 1.5 kHz, between, and above 6 kHz.
5. If something wider should count too, raise **Widest peak**. **Attack** and **Release** set how fast it comes and goes.

Switch **Middle and sides** on to treat them on their own, for a ringing that only one of them has. Off treats left and right together. The effect needs about 50 ms to hear ahead.
The song stays in time, but switch it off while you play or sing through the track.

## Make room: let the voice through

When guitars cover the voice, turning them down makes the song small. **Make room** turns down only the frequencies that the voice has,
and only while it has them.

1. Open the **Effects** panel of the guitars, or of a group with all the instruments, and add **Make room**.
2. Choose the voice’s track under [**Sidechain**](words.md#sidechain). Until you do, the sound passes unchanged.
3. **Amount** is the most that any frequency goes down. Lower **Threshold** until **Turns down** moves while somebody sings.
4. Switch on **Listen** to hear only what is taken away. Switch it off again afterwards.

**Attack** and **Release** set how fast the sound gives way and comes back. **From** and **To** keep the frequencies outside of them as
they are. **Mid only** turns down only what is the same on both sides, so wide guitars stay wide. It works for more than voices: the sound
**Bass under a kick** makes room for a kick drum.

## Phase fit: bring a cable and a microphone together

A bass that you record from its cable and from a microphone at the amp often sounds thin when both play. The sound reaches the
microphone later, and the amp turns low notes differently from high ones, so some waves cancel. **Phase fit** puts that right.

1. Open the **Effects** panel of the earlier track, usually the one from the cable, and add **Phase fit** under **Split, buses and more**.
2. Press **Fit to…** and choose the other track. The song plays, and Bloodline listens to eight seconds in which both can be heard.
3. It sets the effect so that both together have the most bass. **Undo** takes that back.

The picture beside the settings lays both sounds over each other, as they were at the last strong hit: this track in blue and the other one
in grey. Drag the blue wave until its hills lie on the grey ones. That sets **Delay**, also while the song is stopped.

**Together now** says how well they go together: 0% means that the two cancel, 50% that they have nothing to do with each
other and 100% that every wave adds up. **Before** is the same without the effect. You can also set it with the controls:

- **Upside down** flips the wave. Try it first.
- [**Delay**](words.md#delay) makes this track later, by up to 10 milliseconds. Sound takes about 2.9 milliseconds for a metre.
- **Turn** changes low and high notes by different amounts. **Turn at** is the frequency where half of the turn is reached, and
  **Sharpness** says how narrow a **Full turn** is.

If this track is the later one, Bloodline says so and changes nothing. Put the effect on the other track then. Leave **Mix** at 100 %, as in
between the sound cancels part of itself.

**Line up** or **Phase fit**? Use **Line up** for whole recordings of the same moment that start at different places: it moves the [clips](words.md#clip). If
they lie right but sound thin together, use **Phase fit**, which moves no clip and can treat low and high notes differently.

## Volume shape: draw the volume of every beat

**Volume shape** turns the sound down and up along a **Curve**, again and again in time with the song. **Every** sets how long the
curve is, and **Amount** how deep it goes. If you hear clicks, turn up **Smooth**.

- **Part** moves only the lows or only the highs, with the border at **Split at**. With **Lows** and **Short dip** the bass makes room
  for the kick and the rest stays.
- **Hits** begins the curve when the track itself is louder than **Hit level**, not with the [beat](words.md#beat). It then runs once.
- Choose **Own points** as the curve to change it. It begins with the points of the curve before it. **Points** says how many there
  are; each has a place in the curve and a level.

## Drum bus: make drums hit

Put **Drum bus** on a drum track, or on a group that holds all the drums. **Choose sound** has six places to start, such as
**Glue a whole kit** and **Heavier kick**. Then turn one slider at a time:

- **Drive** makes the drums denser. **Character** changes how: **Soft**, **Warm** or **Hard**. **Crunch** does it for the
  middles and highs only and leaves the kick alone.
- **Hit** above 0 brings out the stick and the beater. Below 0 it softens them.
- **Boom** adds a low note to every kick. **Boom note** is its [pitch](words.md#pitch) and **Boom decay** how long it rings. **Boom in A**, or
  whatever the [key of the song](notes.md) is, picks the nearest note that fits. Without a key, the button asks for one.
- **Damp** takes off the highs. All the way right it is off.
- **Squeeze** evens out loud and quiet hits.

**Drive**, **Crunch**, **Hit** and **Squeeze** keep the drums about as loud as they were, so that you hear the sound and not the
level. **Boom** adds to it. Lower **Mix** to put the result under the original drums.

## Noise remover: take away noise and hum

Put a **Noise remover** first on the track. With **Follow** on it finds the noise by itself in the pauses between words,
which takes a moment after you press Play. That suits a voice. For music with long notes, teach it instead: press
**Learn noise** and let one second of the noise alone be heard. It saves the noise with the song and turns **Follow** off.
In a small window, **Learned levels** shows the fifteen levels of that noise in place of the picture, to change them by hand.

- **Amount** is how far down the noise goes. **Care** keeps quiet parts of the voice, and with less of it more noise goes.
- **Floor** is the level below which nothing is taken away, so that the pauses do not sound dead.
- **Hum** takes away the hum of the mains: **50 Hz** in Europe and most of the world, **60 Hz** in North America.
  **Tones** says how many of its higher tones go too.
- **Quick** has no delay at all, for hearing yourself while you record. It is less exact. Turn it off for the mix.

A recording stays as it came in, so you can change all of this later.

## Live tuning: correct a voice while singing

1. Add **Live tuning** to the track with the voice, before the [reverb](words.md#reverb). It begins with the
   [key of the song](notes.md) if you have set one. Otherwise choose **Key** and [**Scale**](words.md#scale).
   **Use …** goes back to the key of the song.
2. For single notes, set **Scale** to **Own notes** and turn each note from C to B on or off.
3. Set **Speed**. `0` is hard and instant, an effect of its own. From about `100` nobody hears it work.
4. Turn up **Keep vibrato** to keep the singer's own movement around each note. Turn up **Leave alone**
   to touch only what is further off than that. **Amount** sets how much of the way it goes.
5. **Formants** makes the voice smaller or larger without changing the notes.

Breath and S sounds pass unchanged. It is made for one voice at a time, from about 70 to 1,000 Hz.
It adds no delay, so it also works with [Hear yourself](recording.md); a sung note comes at most about one wave later,
9 ms for a low A and 2 ms for a high one. With **Formants** above 0 low notes come a little later still.
To correct single notes of a finished recording, use **Stretch › Correct pitch…** in the menu of a clip.

## Pitch and harmony: add an octave, a harmony or doubles

**Pitch and harmony** puts two voices at other pitches beside the sound.

1. Open the **Effects** panel of the track, choose **+ Add**, then **Pitch and harmony** under **Space and voice**.
2. Pick a starting point with **Choose sound**, such as **Bass an octave down** or **Wide doubles for guitars**.
3. Set **Voice 1** and **Voice 2** in [semitones](words.md#semitone), and how loud each one is. **Mix** blends them with the original.

For a harmony that fits the melody, turn on **In key**. The voices then move by steps of the scale: **Steps 1** at 2 is a
third above, at -2 a third below. The effect starts in the key of the song. If that changes later, press **Use the song’s key**.
In key needs one note at a time, such as a singer, a bass or a lead.

- **Keep natural** keeps the character of a voice when its pitch changes. It also needs one note at a time.
- **Double** adds copies that wander a little, so that one singer sounds like several.
- **Smooth** suits [chords](words.md#chord) and deep notes. Turned off, the effect delays the sound less, which helps while you play or sing.
  Other tracks wait for the effect, so the song stays in time either way.

Each voice also has fine tuning in cents, a place between left and right, and up to 100 ms of delay. Automation can move
everything but **Smooth**.

## Vocoder: make a synth speak with a voice

A **Vocoder** gives a [synth](words.md#synthesiser) or any other sound the shape of a voice, so that the synth seems to talk or sing.

1. Put the voice on one track and a synth that holds long chords on another. Bright sounds with many notes work best.
2. Open the **Effects** panel of the synth, add **Vocoder** and choose the voice’s track under **Sidechain**.
   Until you do, the synth plays unchanged.
3. [Mute](words.md#mute) the voice’s track if you want to hear only the synth. A muted voice still shapes it, and so does one with its
   [fader](words.md#fader) down.
4. Pick a starting point with **Choose sound**. More **Bands** make the words clearer, and **Sibilance** brings out
   s, f and t. **Shift** makes the voice sound smaller or larger.

The picture beside the settings has a bar for each band, from low to high. Upwards it shows the voice, downwards the synth. It is
bright where both meet, which is what you hear. If the Vocoder stays silent, the picture names the track that is missing. Click it
to choose another track for the voice.

No synth yet? Turn on **Built-in synth**, or choose **Bright wire**, **Long vowels** or **Small robot**. The effect then
plays a chord of its own on **Root** and **Chord**, even on an empty track. **Hold** keeps the present vowel until you
turn it off. Turn it on while the voice sounds: it starts every playback empty.

## Vowels: make a sound say "ah"

**Vowels** gives a sound the resonances of a mouth. It needs something to work on: a bright synth, a distorted guitar or a
noisy drum speaks clearly, a soft sine hardly at all. A little **Drive** helps a dull sound.

- With **Movement** on **By hand**, drag **Vowel** from U through O, A and E to I, or draw its automation.
- **In time** goes from the vowel in **From** to the one in **To** and back once in every **Time**. From I to O says "yoy".
  **Path** makes it go one way only, or jump.
- **By loudness** opens the mouth with each hit. A sound that reaches **Loud at** arrives at **To**. One that is 24 dB quieter stays
  at **From**.

**Voice** chooses a low, middle, high or child's voice. **Head size** changes it further, and **Sharpness** makes the vowel
clearer and more electric. If it is too much, turn down **Mix**.

## Amp: play through an amplifier

Open **FX**, click **+ Add** and pick **Amp**. Click **Choose sound** above the controls.
Try **Clear chords** for a clean guitar or **Growling bass** for a driven bass.
Raise **Gain** for more [distortion](words.md#distortion) and trim **Output** to compare at the same volume.
**Character** changes the amplifier. **Cabinet** changes the speaker sound. Pick **Off**
to use another speaker effect later in the chain. If you hear hiss between notes,
turn on [**Gate**](words.md#gate) and raise **Gate level** until the hiss stops. Check that quiet notes
still ring out.

## Amp capture: play through a real amp

A capture is a small file in which somebody taught a computer how one amp or pedal sounds at one position of its knobs. Such files
end in `.nam`. Many people make them and share them. Bloodline brings none, so check what its maker allows before you use one.

1. Open **Effects**, click **+ Add**, and choose **Amp capture** under **Colour**.
2. Drop a `.nam` file on its panel, or click **Choose capture**. Until then the sound passes through.
3. Turn **Input** until the amp responds to your playing: up for more drive, down for a cleaner sound.
4. Set **Output** for the level in the mix. Raise **Gate below** if the amp hums between chords.

Many captures hold an amp without its speaker and sound sharp and thin. Then add a **Room** after it, set **Response** to **Recording**
and choose a recording of a guitar speaker, with **Dry** at 0% and **Wet** at 100%. **Low**, **Middle** and **High** shape the sound after the amp.

Older and newer files both work. If a file holds its amp in several sizes, the largest and most exact one plays. If a file says how loud
it is, or how strong the signal was on the way in and out, Bloodline evens that out, so that you can compare two amps at about the same
volume. A few files use parts that Bloodline does not know. It then says which part and leaves the song as it was.

The song keeps the capture like a recording, so it comes along when you send the song. An amp has one input: a [stereo](words.md#stereo) track becomes
[mono](words.md#mono). The effect is under a millisecond late, so you can play through it. If the panel says that a capture is too heavy
to play live, [freeze](words.md#freeze) the track once it sounds right.

## Sing back: let a note hold and turn into feedback

In front of a loud amp a guitar note holds by itself and turns into its overtone. **Sing back**, under **Split, buses and more**,
does the same with headphones. Put it before **Amp** or **Distortion**, play one note and let it ring.

- **Hold** sets how strongly the note goes on. At 100 % it does not fade.
- **How soon** is the time until it climbs, and **Which overtone** where it climbs to: the octave, the fifth above the octave, one of
  them by chance, or nowhere with **Itself**.
- **Wild** makes the pitch and the tone waver. Above 25 % the note also jumps between overtones.
- By itself, a note ends when you stop the string, and takes the time of **Fade out** for it.
- With **Only with pedal** on, notes are held only while **Pedal down** is on, even after the string is silent. Right-click
  **Pedal down**, choose **Move with a macro…** and assign the macro to your MIDI pedal, or draw the pedal as automation.

The picture beside the settings shows what it holds. The large drop is the note, and the small ones are its overtones, each as large as
it sounds now. The one that the note climbs to has its name. Below them it says when it waits for the pedal.

It holds one note. From a chord it takes the strongest. Very short notes and noise start nothing. What you play always stays, and the
sum is never more than 3 dB louder than what you played.

## Distortion: distort all or a part of the sound

1. Add **Distortion**. Take a sound from **Choose sound**, or start from **1 Kind** and **1 Drive**. The kinds go from
   **Warm** to **Overflow**.
2. **Match level** keeps the result about as loud as before, so you hear the change and not the volume. **Output** comes after it.
   With several bands, the level of each says how strong it is beside the others. With one band, **1 Level** is a plain level.
3. Set **Bands** to **Two** or **Three** to bend only some of the sound. Each band has a kind, a drive, a level and an **On** switch.
   A band that is off stays clean. Keep the lowest one off for a bass with a clean bottom.
   In a wide window, click a band in the picture or its tab to see only its settings, and drag a border to move it.
   Blue above the grey spectrum is what the effect added. **General** brings back the settings that all bands share.
4. **Tone before** and **Low cut** change what gets distorted. **Tone after** and **High cut** tame what comes out.
5. If the noise between notes gets loud, raise **Gate** from its lowest value, where it is off.
6. [**Feedback**](words.md#feedback) sends the sound round again, at the note of **Feedback pitch**. It can scream. It stops when nothing comes in.

## Bass and air: hear a bass on small speakers

Small speakers cannot play a deep bass, and an equaliser cannot turn up treble that was never recorded.
**Bass and air** makes new overtones from what is there. The track stays as loud as it was, so compare it
freely with the effect off.

1. Add **Bass and air** and choose **Bass on small speakers** from its sounds.
2. Turn on **Listen** to hear only what is added. Turn **Bass overtones** until the tune of the bass is clear.
3. Turn **Listen** off again.

**Octave below** puts a new tone under a kick that is thin. **Air** adds overtones above **Air above**.
A higher **Edge** makes them sharper. **Spare S sounds** holds the air back where a voice hisses.

## Deep end: put a low tone under a kick or a bass

A thin kick or a bass that plays high can lack weight in a club. **Deep end** adds one pure tone in the middle.
It follows the phase of the sound to reinforce the lows. They can dip briefly as one hit gives way to the next.

1. Add **Deep end** under **Split, buses and more** and choose what it is **Made for**. **Bass, octave** follows the notes an octave lower,
   **Bass, same** follows them at their own pitch, and **Kicks** follows each hit.
2. Turn up **Deep tone** and compare with the effect off. **Fall** is how long the tone rings on when the sound has died away.
3. For a kick, choose the note under **Kick ends on**, or press the button with the key of the song in the title bar of the effect.

The picture beside the settings shows the lows of the sound in grey and the added tone in colour, from 20 to 200 Hz, with the note and the frequency of
the tone. While a tone falls, a line shows its way. Large speakers play from about 50 Hz and small ones from about 90 Hz. A sentence says when small
speakers leave out the whole tone.

- **From** and **To** are the lowest and highest tone it may add. A note outside of them gets none. In **Bass, octave** a low E on a bass (41 Hz) would
  need 21 Hz, so nothing is added there; use **Bass, same** for such notes.
- A kick that rings on by itself keeps its own note while it is loud. Choose an ending note inside the range or the tail will
  stay at the pitch of the kick. Raise **Fall** and **Deep tone** if the chosen note does not come through.
- It follows one note at a time. For chords, put it on the bass alone.

**You may hear nothing at all.** Phones, laptops and small speakers cannot play these tones. Look at them instead: play the song with
**Meters** open and compare the left end of the spectrum with the effect on and off. See [Check your mix](check-mix.md). The level beside the
effect shows how much it adds. Use **Bass and air** if the bass must be heard on small speakers.

## Tape machine

Use **Tape machine** under **Delay and tape** for warmth on a track or the main mix. For an old, broken sound use **Worn tape and vinyl**.

1. Choose **Open mix**. Set **Speed** in inches per second. At 30 the highs stay clear. At 7.5 they soften.
2. Raise **Drive** and **Saturation** until loud hits round off. **Bias** changes how much the highs bend.
3. Try **Bass bump** for weight and **Crosstalk** to let a little of each side into the other.
4. **Wow** sways slowly and **Flutter** trembles faster. **Hiss** adds noise that fades away when the music stops.
5. Turn down **Mix** to bring back the original. Set **Level** so you can compare at the same loudness.

## Worn tape and vinyl: make it sound old

1. Add **Worn tape and vinyl** and click **Choose sound**. **Lo-fi chords** suits keys and guitars, **Sampled from a record** a whole [loop](words.md#loop).
2. Choose the **Kind**: studio tape, cassette, vinyl, old radio or cheap [sampler](words.md#sampler). Each bends, hisses and fails in its own way.
3. Turn **Wear** to make all of it weaker or stronger together. At 100% each fault is as strong as its own setting says.

**Wow** is a slow drift of the pitch and **Flutter** a quick one; 100 cents are a semitone. **Crackle**, **Hiss** and
**Hum** are heard only while the track plays. Turn **Noise follows** off to let them go on through the rests until you stop.
The noise is the same in every export, and each track has its own.

To stop the track like a record, turn **Stop** on. **Stop time** sets how long that takes. Turn it off and the track gets up to
speed again, then crosses over to where the song is now. Draw **Stop** as automation to do it at the same place every time. Keep **Mix** at
100% for this, or the plain sound plays on.

## Resonators: let drums and noise sing

**Resonators** are six strings, tubes, plates or bars that ring with whatever you play into them. A drum loop then rings
in the chord of the song, and noise becomes a melody.

1. Add **Resonators** to a drum track and choose **Drums that ring in a chord** from its sounds.
2. If the song has a key, a new effect begins in it. After choosing another sound, click **Use** with the name of the key.
   Or set **Root** and **Chord** yourself. **Spread** moves the upper three notes one, two or three octaves up.
3. **Decay** sets how long the notes ring, and **Mix** how much of the drums is left. **Brightness** and **Struck at** change
   the tone. A thing struck near its end sounds thin and bright, and in the middle hollow and dark.

To have the notes follow the song, choose a track or **Chords of the song** beside **Notes from**.
See [Play an effect with notes](effects.md).

Each of the six has its own **Level** and [**Pan**](words.md#pan), and **Fine** tunes it by up to half a semitone. Choose **Own notes** under
**Chord** to give each its own **Note**. They begin with the notes of the chord.

For a melody, put the effect on noise with **Melody from noise** and draw the notes as automation of **Root**. A [limiter](words.md#limiter) inside
keeps the ringing below the maximum level when a sound hits the notes exactly.

## Glitch: repeat, reverse and stop in time

- Let the track play in [**Bypass**](words.md#bypass). Choose a **Division** and switch to
  **Repeat** for a repeating slice. **Reverse** plays a beat backwards.
  Moving playback, looping back or stopping clears the captured sound.
- **Tape** slows to a halt with **Stop** on. Turn it off to start up again.
  **Tape time** sets the length in beats.
- **Gate** plays a rhythm with the volume. Click the flaps right of the settings to open or silence its 16 steps, or type the
  pattern as a number. The default **Gate pattern**,
  `21845`, opens every other sixteenth. For a pulse on each quarter note,
  try `4369`. To make your own pattern, give the first step 1, the second 2,
  the third 4 and so on, doubling each time for 16 steps. Add up the steps
  you want to hear. [**Swing**](words.md#swing) delays the offbeats.
- **Low-pass sweep** changes how much treble passes through. **High-pass sweep**
  changes how much bass passes through. Both move between the two cutoff
  frequencies and back over the sweep period.

## Step effect: draw a pattern

Put **Step effect** on a pad, a chord or a drum loop and choose a pattern under **Choose sound**. Then make it your own.

- Drag across the large bars to draw the level of the steps. **Steps** and **Length** set how many there are and how long each is.
  Steps that you cut off come back when you make the pattern longer again. The pattern keeps to the [bars](words.md#bar) of the song,
  wherever you start, and a red light shows the step that sounds.
- **Copy first half** repeats the first half in the second. **Turn around** plays the steps backwards, **Move by one** starts them one
  step later, and **By chance** makes a new pattern. Each is one step to undo.
- **Attack**, **Hold** and **Release** follow each other within a step, in percent of its length. With all of it in **Hold** the steps
  are hard, with a long **Attack** and **Release** they flow. **Depth** lets some of the sound through between them.
- **Tied** joins a step to the one before, so that both are one wide bar. **Swing** delays every second one.
- The buttons above the bars choose what the signs below them do: **Cutoff**, **Pan**, **Pitch** or **Echo**. Drag a sign up or down.
  **Range** says how far a full move goes. That is five octaves of cutoff, an octave of pitch, or all the way to one side.
  Only steps that are dragged up go to the echo, which goes on after them. **Echo gap** is the time between two echoes in steps.
- With the keyboard, **Left** and **Right** go from step to step and **Up** and **Down** change one, with **Shift** a little at a time.
  Double-click a step to type its value, or right-click it to automate it.

**Pitch** suits single notes and short chords best. When it goes up, the sound of a step begins up to 40 milliseconds late.

## Drawn echoes: draw a rhythm of echoes

**Delay** and **Echo** repeat evenly. **Drawn echoes**, under **Space and voice**, plays a pattern: every bar in the panel is one echo, and the
sound itself lies at the left edge.

1. Choose **Dotted**, **Growing**, **Falling** or **Scattered** to start from.
2. In the lane **Level**, press beside the bars to add an echo. Drag a bar up or down for its level and sideways for its time.
   Double-click it to remove it.
3. In the lanes below, drag up or down for the place, with right at the top, and for the brightness of the nearest echo.

**Pattern** sets how many beats the lanes show. The echoes snap to the [**Grid**](words.md#grid); choose **Free** to put them anywhere. **Round again**
brings the whole pattern back after its end, quieter each time. A pattern longer than ten seconds, as 8 beats are in a very slow
song, plays twice as fast, or four times as fast, so that it fits.

## Stop and start: let the music run down like a tape

Add **Stop and start**, under **Split, buses and more**, to a track, a group or **Main**. Turn on **Stop** and the sound slows down to
nothing; turn it off and it runs up again. There are three ways to do this in time with the song:

- Draw **Stop** in an automation lane, for a stop in one place.
- Choose a track under **Notes from**. The sound stops while a note of that track sounds, so the length of the note is the length of
  the stop.
- Set **By itself**, for a stop at the end of every so many beats. It begins early enough to end on the next beat.

**Stop length** and **Start length** follow the [tempo](words.md#tempo). Choose **In seconds** to set the times freely. **Stop like** and **Start like**
choose how the speed changes: evenly like a **Tape**, late and suddenly like a **Record** held by hand, or at once and then slowly like
a **Motor**.

**Afterwards** says what follows the stop. **Silence** lasts until you let go. **Go on** returns to the song at once, and **Catch up**
plays what you missed, faster, until the sound is back in time. It keeps the last ten seconds.
**Backwards** runs the sound back at the end of the stop, by up to 8 beats. A short stop goes back less, as it runs at most four times
as fast.

## Endless: rise or fall without an end

Add **Endless**, under **Movement**, to a pad, a chord, a drum loop or **Main**. Several copies of the sound climb together. Each one
fades in below and out above, so the sound seems to rise for as long as you like, where a riser sample ends after eight bars.

**What moves** chooses between three kinds:

- **Pitch** plays the sound itself higher and higher. **Apart** at 12 semitones keeps it in its key.
- **Filter** lets bands of the sound through that keep opening. It works well on noise and full chords.
- **Phaser** takes notches out of the sound that move one way and never turn back.

**Direction** is **Up**, **Down** or **Still**. **One turn** is the time in which each copy reaches the place of the next one, in beats of
the song or in seconds. To move it yourself, choose **Still** and draw **Move by hand** in a lane, also through zero. **Mix** says how
strongly it is heard: raise it slowly before a drop.

Each start from the same place in the song sounds the same, and so does an export.

## Microphone

Add **Microphone** under **Colour** to a recording or a synth. It adds the colour of a studio microphone and its preamp.
It cannot undo the microphone that made a recording.

1. Start with **Close voice**, **Acoustic guitar** or **Above the drums**. Compare **Warm tube** with **Dark ribbon**
   or a clear small condenser. Choose **Flat** for the original tone.
2. With **Direction** set to **Front**, turn **Distance** down to bring out the bass. The whole sound does not fade as you
   move away. **All around** keeps the same bass at every distance.
3. Turn **Angle** up to soften bright notes. Raise **Drive** for more warmth on loud sounds.
4. Use **Mix** to bring back some of the original and **Level** to match the loudness when you switch the effect off and on.

## Crowd: one voice becomes many people

Add **Crowd**, under **Split, buses and more**, to a voice, a clap or a stamp. It makes 4 to 32 people of it. Each one has a throat, a
place and a distance of their own, comes in a little late, and changes slightly all the time.

- **How many** sets their number. The loudness stays the same.
- **How together** goes from a pub at 0 to a trained choir at 100.
- **Men or women** makes the throats longer or shorter. The notes stay as they are sung.
- **How far away** moves the whole group, up to 60 metres. Further away it is duller and narrower.
- **Mix** at a third puts a choir behind a voice. At 100 only the crowd is left.

To make a stadium clap from one clap:

1. Put one dry clap on a track and add **Crowd**.
2. Choose the sound **One clap becomes a hundred**.
3. Lower **How together** until it is as loose as you want it, and raise **How far away** for a larger place.
4. Add **Space** or **Reverb** after it, and let the clap repeat in time with the song.

Record or copy the clap two or three times with small differences, and the crowd sounds larger still. The same place in the song always
sounds the same, and so does an export.

## Room: put a track in a real room

Open **Effects**, click **+ Add** and choose **Room**. Set **Response** to **Paper Baffle**
for a filtered sound, **Wide Slaps** for spaced echoes or **Velvet Tail** for a longer stereo decay.
**Dry** is the level of the original sound and **Wet** the level of the room.
On a return, Room starts with the room alone.

**Choose recording** picks a file from the project and switches Response to **Recording**.
Use a recording of a short, sharp sound and its echoes, up to ten seconds long.
The name stays in the panel. Without the recording, the original sound passes through.

**Pre-delay** sets the gap before the first reflection. Shorten **Length** and raise **Fade-out**
to soften the end. **Low cut** and **High cut** [filter](words.md#filter) the echoes. Zero turns a cut off.
**Match level** keeps a loud recording at the level of your sound. It turns on when you choose one.

While you play, the old room continues until the next one is ready. Longer recordings take
more time. If you see a warning about several rooms, try putting one on a return and sending
the tracks to it.

## Room: the twenty built-in responses

- **Wood Cabin** gives a close guitar a little warmth.
- **Tile Bath** lets a handclap bounce off hard walls.
- **Curtain Booth** gives a spoken voice a space without a long ring.
- **Stairway** sends footsteps up a tall shaft.
- **Church** lets a choir hang in the air between phrases.
- **Small Hall** brings a string quartet together.
- **Middle Hall** places a band a few rows away.
- **Grand Hall** gives an orchestra space for a big ending.
- **Pine Forest** scatters a shout among faraway trees.
- **Rail Tunnel** sends a drum hit far down the tracks.
- **Bright Plate** adds shine to a lead vocal.
- **Dark Plate** gives a sharp snare more body.
- **Short Spring** adds a quick splash to picked notes.
- **Long Spring** makes slow guitar chords ripple into each other.
- **Gated Kit** gives drums a big tail that stops short.
- **Reverse** swells up after a hit, so place the hit ahead of the beat.
- **Table Radio** puts a voice through a small boxy speaker.
- **Telephone** narrows a reply to the sound of a call.
- **Brick Cellar** makes a bass drum rumble under a band.
- **Glass Atrium** makes bells sparkle high overhead.

## Room recordings

The last four choices under **Response** use measured echoes. The recordings were shortened and converted to stereo at 48 kHz.
The decay times below are approximate. **Length** lets you shorten them further.

- **Radio studio** (0.5 s) · Kearney et al. (2022), BBC Maida Vale IR Dataset (MV5, Zenodo 10020866), University of York & BBC R&D, CC BY 3.0.
- **Council chamber** (0.9 s) · OpenAIR (openairlib.net), AudioLab, University of York (York Guildhall Council Chamber, page 790), CC BY 4.0.
- **Stone church** (1.4 s) · OpenAIR (openairlib.net), AudioLab, University of York, Jack Hallybone (St. Margaret's Church NCEM, page 702), CC BY 4.0.
- **Modern church** (1.6 s) · OpenAIR (openairlib.net), AudioLab, University of York, M. Ciufo Green, M. Lovedee-Turner, Y. Gong (Heslington Church, page 508), CC BY 4.0.

## Space: put a sound in a huge space

**Space** is a reverb for ambient music, film and big ends of a phrase. Open **FX**, click **+ Add**, pick **Space** under
**Space and voice** and choose a starting point with **Choose sound**.

- **Decay** goes up to 60 seconds. **Size** sets how far the walls are apart.
- **Shimmer** brings a part of the tail back at another pitch, and moves it again each time it goes round. Choose an octave or a
  fifth, up or down, with **Pitch**.
- **Freeze** holds what sounds in the space now, without end. Automate it to catch one chord. Turn on **Add sound** to
  let new sound join in while it is frozen. It replaces old sound, so the space does not get louder.
- **Tail** ends the space in another way. **Cut off** gives the big, short drums of the eighties. **Swells** rises and then
  stops: put it on the last hit before a new part. **Tail length** sets how long both take, and does nothing for a tail that
  **Fades out**. **Decay**, **Size** and **Shimmer** do not change these two.
- **Damp highs** and **Damp lows** make one end of the sound die sooner. **Low cut** keeps the bass out of the space.
- **Pre-delay** waits before the space starts. **Delay in** gives that time in notes instead, in time with the song.
- **Duck** turns the space down while the sound plays, so words stay clear.
- **Early sound** adds the first single echoes, **Density** smears the echoes together and **Movement** keeps them changing.

The sphere beside the settings is the space. It grows with **Size** and gets denser with **Density**. Blue dots stand for lows in
the tail and amber ones for highs. What goes in lights it, and the light fades as fast as the tail. Sparks show the **Shimmer**, and
**Movement** turns the sphere. Below it a line shows the tail in seconds, with a mark where it is now.

After you stop, the last of a long tail fades out within 30 seconds.

## Width: make a sound wide

**Width** works on mono tracks too. What it adds cancels out in mono, so a phone plays the sound as it was.

1. Add **Width** from **Space and voice** and choose a starting point such as **Mono synth or guitar** or **Backing voices**.
2. Turn up one of the four ways, or mix them. **Wide by phase** is the least noticed. **Wide by pitch** shimmers like two players.
   **Wide by time** sounds like a room, and **Wide by tone** gives each side a tone of its own.
3. **Middle below** keeps the bass in the middle. Raise **Widen above** to spread only the highs.
4. **Turn** moves the whole picture to the left or right.
5. Look at **Mono loses** at the top of the panel. It says how much quieter the sound is on one speaker than on two. Around 3 dB is common for a wide
   sound. If it is much more, turn up **Narrow if too wide**, which turns the sides down whenever they are louder than the middle.

The picture beside the settings has a spoke for each range, from **Bass** at the top to **Air**. In the middle a range is mono, and
the further out it reaches, the wider it is: grey before the effect, blue after it. A red spoke means that left and right work
against each other, and the sentence below says how much of it mono loses.

**Pitch difference** and **Time difference** set how far apart the two sides are. **Widen up to** leaves the highest sounds as they were.

## Around the head: place a sound for headphones

**Around the head** is meant for headphones. Pan only moves a sound between the ears. This effect also gives it the small delay, the
shadow of the head and the first echoes by which you hear where something is. Everything is calculated for an average head, so
some people hear front and back more clearly than others.

1. Open **Effects**, click **+ Add**, and choose **Around the head** under **Space and voice**. Put on headphones.
2. Set **Direction**: 0 is in front, 90 at the right ear, -90 at the left and 180 behind. **Height** moves the sound above or below the ears.
3. **Distance** goes from 20 cm to 10 m. Turn up **Room** if you cannot tell how far away it is: the echoes of the walls help.
4. To make the sound go round, set **Turn** to **To the right** or **To the left**. **Every** is the time of one round in beats. Switch
   **In time** off to choose it with **Speed**.

Switch **For speakers** on to check the mix without headphones: the sound then only moves between left and right, with the same settings.
If the song is mostly heard through speakers, leave it on or use pan.

The effect turns a stereo track into one point, so put it on single sounds, not on a whole mix. In mono the sound gets thinner but
no part of it vanishes.

## Looper: layers, pedals and keeping a loop

Each time you press to add, a new layer begins. **Undo** takes the last one away, and pressing it again the one before, up to eight.
**Redo** beside the name of the loop brings them back, with exactly the same sound. Once you add something new, what you had undone is gone.
In a very long loop, a step can take a moment.

**Keep as a clip** puts the loop on a new track. **Keep the layers** puts the recording and every layer on tracks of their own, below each
other, so that you can mix, mute or change them one by one. Both take the **Loop level** along. A loop with more than eight layers has
the oldest ones in **Layer 1**, with the recording.

To use a foot switch, right-click **Record, play, add**, choose **Move with a macro…**, then right-click the macro, choose **Assign to a controller** and move your pedal. If only
every other press counts, your switch stays down until the next press: turn on **Foot switch stays down** in the panel of the Looper.
Bloodline remembers that on this computer.

A loop is gone when the song is closed. If you close the page while there is one that you did not keep, the browser asks first.

## Freeze and blur: hold and blur a sound

**Freeze and blur** takes the sound apart into its frequencies. Until you change a setting you hear no difference.

- Turn **Freeze** on to hold the moment that you hear, for as long as you like. **Fade** sets how long the way there and
  back takes. Turn it off and on again to go over to another moment. In silence it waits for the next sound. Automate the
  switch to catch the same moment each time.
- **Blur** lets every frequency linger for up to 10 seconds, like a reverb without a room. **Smear** spreads each tone over
  its neighbours until it is only breath.
- **Tones to keep** plays only the **Strongest** tones of each moment, or **The rest** without them. **Strongest tones**
  says how many that are.
- **Gate** silences each frequency that is quieter than this, such as hiss between the notes.
- **Shift** moves all frequencies by the same number of hertz, which sounds metallic. **Stretch** multiplies them.
- A longer **Window** tells tones apart better, and a shorter one keeps hits crisper. A new window lets go of a held moment.

The effect needs a moment to listen ahead: about a fifth of a second. Bloodline makes all other tracks wait, so the song
stays in time, but you hear changes and what you play by hand that much later. While you record, you can leave such effects out.

## Split: send the sound through several chains side by side

**Split** divides the sound and adds it up again behind its last branch. Choose under **Split by** what each branch gets: the whole
sound, a range of frequencies, the middle or the sides, or the left or the right. Press **+ Add** over a branch to put an effect into it. In the
chain on the left, a line and the number of the branch mark what is inside. Every branch has its own **Volume**, **Pan**, **Mute** and **Solo**.

- For a bass that stays clean at the bottom, split by **Frequency**, set **Border 1** to 150 Hz and add **Distortion** to the upper branch.
- For heavy compression beside the clean sound, choose **All to each** and put a **Compressor** in one branch. **Keep the level** is on
  then: whole copies add up, so it turns the branches down until together they are as loud as the sound itself, also when you
  add a branch. Switch it off to have them add up. Songs you made before keep their volumes.
- For a wide echo behind a clear voice, split by **Middle and sides** and add **Delay** to the sides.

Move an effect with **Up** and **Down**, which lead through the branches, or right-click it for **Move to…** and **Take out of the Split**.
If a branch is last in the chain, an effect that you drag to the end goes into it. Drag it one row further down to put it behind the Split.
Switching a Split off or removing it does the same to all that is in it. A [plugin](words.md#plugin) or a second Split cannot be in a branch.

## Grain cloud: dissolve a track into grains

**Grain cloud** remembers the last four seconds and plays many short pieces of them at once. Start with one of its
sounds, such as **Guitar into a pad**.

- **Length** and **Density** make single drops or a dense haze. Up to 64 grains sound at once.
- **Position** is how far back the grains begin. **Position spread** scatters them from there.
- **Pitch** moves all grains and **Pitch spread** scatters them. Choose a **Scale** to allow only its steps, counted
  from the pitch of the sound: **Octaves** and **Fifths** fit almost any chord.
- **Reverse** is the share of grains that play backwards, and **Feedback** sends the cloud into itself.
- **In time** starts one grain on every step of the song instead. Density and **Timing spread** then rest.
- **Freeze** stops recording. The cloud stays in the moment it caught, and **Position** moves about in it. Automate it
  to catch a word. If it is on from the start, the cloud catches the first four seconds that it hears.

The same song always gives the same cloud, also in an export. Raise **Mix** to 100 on a return.
