# Play an instrument

[First song and guide index](README.md) · [Writing notes](notes.md) · [Shortcuts](shortcuts.md)

You can play along with the song or try a sound while playback is stopped.
Your notes go through the selected track's instrument, effects and volume control.

## Choose a track

1. Click the piano button near the top right. On a narrow screen, open the project menu
   and choose **Play and write › Play an instrument**.
2. Click a track name or one of its clips. The panel shows which track you're playing.
3. If the track has no instrument, click **Choose one** and [pick a sound](instruments.md).
   In an empty song, click **Add a synth** to make a track.

![The piano button between Launch and Mixer opens the keyboard for playing by hand.](playing.png)

Changing tracks ends the notes you're holding. You can leave the panel open as you
work on the song.

If the panel names effects that delay your notes, choose **Leave out effects** before playing or recording.
This skips those effects across the song while the piano panel is open or **Hear yourself** is on, and leaves exports unchanged.

## Record a hardware synth

Open the input in the [recording panel](recording.md) and choose **Record the synth** on the
[hardware instrument](instruments.md). If the delay is an estimate, **Measure delay** plays a quiet test sound.
Make sure the input can hear it. Bloodline remembers the result for this input.

Keep the page in view. If you leave it, **Continue** keeps the complete bars and records again from the
last bar line, or from the beginning of the part if no bar is complete. **Stop** discards the whole batch.
When you choose **Freeze its tracks** for a group, a synth without an open input or a connected MIDI
output stays live. Bloodline names it and freezes the other tracks.

## Use the computer keyboard

Click outside any text field. At first, **A** plays middle C (C4) at 80% loudness.
The piano picture shows which keys are down. Clicking it doesn't play a note, but
the surface below does.

| Keys | What they play |
| --- | --- |
| A S D F G H J | The white keys from C to B. |
| K L semicolon apostrophe | C, D, E and F in the next octave. |
| W E T Y U | The black keys above C, D, F, G and A. |
| O P | The next two black keys. |
| Z and X | Move down or up an octave. |
| C and V | Play the next notes softer or louder. |

The letters show the positions on a QWERTY keyboard. The same positions work on
other layouts. For the drum machine, press **Z** twice from C4. Its pads use
MIDI notes 36 to 51, starting at C2.

While the panel is open, these keys play the instrument or change how you play.
Use **Close**, **Esc** or the piano button to get the usual shortcuts back.

## Play with your fingers or the mouse

Open the piano panel and click **Surface**, or choose **Play on a surface** in the command search (**Ctrl+K**). Each row of keys is a
fourth above the one below. White keys belong to the scale of the song, and a blue line marks its first note. Without a
[key for the song](notes.md), the surface uses the one that fits your notes best.

- Touch a key to play it. Slide sideways to bend the note, and up or down to press harder. Each finger bends its own note, and with the
  mouse you play one at a time.
- **Snap** starts each note in tune. It glides while your finger moves, and settles on the key under it when you rest. Without
  **Snap**, a note starts exactly where you touch, also between two keys.
- **Only the scale** leaves out the keys that don't belong. **Octave −** and **Octave +** move the surface lower or higher.
- **Pressure** or **Modulation** chooses what up and down does. Pressure belongs to each finger, modulation to all notes together.

A note ends when you lift the finger or slide off the surface. Bends are recorded with the notes. Some instruments have one pitch for all
notes and follow what your fingers do together. The panel says so. **Piano** brings the piano back.

## Repeat held keys

For fast hi-hats and rolls, let a key or a pad strike by itself for as long as you hold it. It works with the drum
machine and every other instrument.

1. Open the piano panel and click **Repeat**.
2. Choose how fast, from **1/4** to **1/64**. **Triplet** puts three hits in the time of two, **Dotted** makes each
   half as long again.
3. Hold one or more keys. You can change the rate while you hold them.

While the song plays, the hits fall on its beats, also when the tempo changes, so a key that you press between two of
them waits for the next. When the song stands still, the first key is heard at once, and the rest follow at the song's tempo.
**Stop** ends the hits until you press again.

| Keys | What they do |
| --- | --- |
| 1 2 3 4 5 | Choose 1/4, 1/8, 1/16, 1/32 or 1/64, and switch Repeat on. |
| 6 | Triplets, or straight notes again. |
| 7 | Dotted notes, or straight notes again. |
| 8 | Switch Repeat on or off. |

- If your pads tell how hard you press them, press harder or softer while you hold one to make the hits louder or softer. Otherwise all are as
  loud as your first strike.
- On a keyboard that tells your fingers apart, only their pressure counts while keys repeat. The hits don't bend.
- The sustain pedal of a MIDI keyboard keeps the hits going after you let go.
- To switch Repeat on or off or change the rate from a controller, right-click **Play** at the top and choose
  **Repeat held keys**, **Repeat slower** or **Repeat faster**. Then press the button or pad for it.
- Repeat stays on when you close the panel. **Repeat held keys** in the command search switches it too.
- When you [record](recording.md), the hits become notes exactly on the grid. To let them swing, right-click the new clip and
  choose **Time › Groove…**.

## See which chord you are playing

Hold two or more keys. Below the piano, the panel shows the name of the chord and a small keyboard with every key that is
down, also those a MIDI keyboard plays outside the letters. **Am7/C** is an A minor seventh with C as its lowest note.

- If a second name fits the same keys, it stands beside the first in small letters. The likelier one in the key of the song
  comes first: **C6** in C major, **Am7/C** in A minor.
- Notes are spelled as the key wants them: `Bb` in F major, `A#` in B major. Choose it with **Key of the song…**. Without a key, names
  are spelled as in C major.
- **(no5)** marks two keys that are only a third apart. Keys side by side, drums and rare chords get no name.

The note editor shows the chord of the notes you selected, or of those at the playhead if none is selected. Click
**Keep chords as text** there, or right-click a note clip and choose **Notes › Keep chords as text**. This adds a line such as
"Chords: bar 1 C Am7, bar 3 F" to the **Notes** of the song, where you can jump to each bar. It takes the selected notes, or
all of the clip. Broken chords, played one key after another, are not found. To put chords on a line over the song instead, see
[Chords of the song](chords.md).

## Use a MIDI keyboard

Connect your keyboard. Open the piano panel and click **Use a MIDI keyboard**.
Allow MIDI access if the browser asks. The panel lists the connected inputs.
If your browser doesn't offer MIDI access, you can still use the computer keys.

Once connected, the MIDI keyboard plays the selected track even with the panel
closed. The sustain pedal holds notes until you lift it.
Bloodline tries to reconnect when you reload if the browser still allows access.

Use Chrome, Edge or Firefox for MIDI. Safari does not support it. Firefox may first ask to add a
permission for this site: allow that, and then MIDI itself.

## Play chords with one key

Open the project menu and choose **Play and write › Chord pads**. Hold a pad, and its chord sounds on the selected track.
The seven pads at the top have the chords of the song's key. The five below are borrowed from other keys, for a surprise.
Choose the key with **Key of the song…** in the command search (**Ctrl+K**). Without one, the pads use the key that fits your notes best.

| To play | Use |
| --- | --- |
| The chords of the key | **1** to **7**, or the white keys of a MIDI keyboard from C to B |
| The borrowed chords | **8**, **9**, **0**, **-** and **=**, or the black keys |

While the panel is open, a MIDI keyboard plays only pads. Close it with **Close** or **Esc** to play single notes again.

- **At once** starts all notes together, and **Strummed** one shortly after the other. **Every beat**, **Twice a beat** and **Off the beat**
  repeat the chord in time with the song while you hold the pad.
- **Change** opens the settings of the pad you played last: the **Kind** of chord, the **Order** of its notes, how wide apart they are,
  and a **Bass** note below. **Nearest** keeps all pads close to each other, so changes sound smooth.
- Drag a pad onto a track with an instrument to write one bar of it. Elsewhere on the lanes it gets a new track with a synth.
  **Write as notes** does the same at the start marker.

Chords record like other notes, and **Keep what I just played** knows them too. The settings of the pads are not saved with the song.

## Play with a game controller

Without a MIDI keyboard, a controller with two sticks plays the selected track too.

1. Open the piano panel and click **Game controller**, or press **Ctrl+K** and choose **Play with a game controller**.
2. Connect the controller and press one of its buttons. The browser shows it to Bloodline only after that.

The picture in the panel shows what each button does and lights up as you play. Click a button there to read more about it.

| Part | What it does |
| --- | --- |
| The cross, then the four buttons on the right | Eight notes of the song's key from low to high, each group from its bottom button clockwise. |
| Shoulder buttons | An octave down or up. With **Shoulders play chords** on, hold the left one for chords with three notes, or the right one for four. |
| Left trigger | The further you pull it, the louder the next notes start. |
| Right trigger | Pressure on the notes that you hold. |
| Left stick, sideways | Bends the notes. |
| Right stick | Moves the first two settings of the open instrument or effect for as long as you push it. The panel names them. |

With **Drums layout** on, the eight buttons are pads of a kit, and the shoulder buttons choose pads 1 to 8 or 9 to 16. It turns on
by itself when you select a track with a kit, and off on the others. If you change it, that stays for the same kind of track.

- **Teach a button something else.** Click **Teach a button…** and choose what, such as **Play** or **Record**, or right-click a volume and
  choose **Assign to a controller**. Then press the button. Click it in the picture and choose **Forget this** to have its note back.
- **Teach a stick.** Push it instead of pressing a button. For something like **Play**, each way you can push it learns its own. A volume
  moves for as long as you push. To forget it, click the stick in the picture.
- **Play with two.** A second controller plays the next track below that has an instrument. **Another track** in the panel chooses a
  different one. You hear it, but only the first controller is recorded. Both do what you taught either of them.
- **Play with this panel closed** goes on while the selected track has an instrument. Otherwise Bloodline reads the controller only while
  the panel is open.
- **A note starts a little late.** A browser reads a controller only once for each picture: up to 16 ms late on most screens, plus the
  delay of your sound output. Where the browser says when you pressed, a recording gets that time.
- Unplugging the controller ends all its notes. If the panel says that the browser does not know your controller, its buttons may lie
  elsewhere than in the picture.

Playing records like a MIDI keyboard. What the buttons and sticks have learned is remembered in this browser, not in the
song. So are the three switches, for each kind of controller.

## Turn the sound with your knobs

If your keyboard or controller has knobs, they can move whatever is open, without assigning each one.

1. Press **Ctrl+K** and choose **Knobs of a controller follow the open panel…**. Allow MIDI if the browser asks.
2. Turn each knob a little to the right, one after the other. After the eighth you're done. With fewer knobs, press
   **That is all**.

Now open an instrument or an effect. Small blue numbers beside the settings show which knob moves which one, and the line at
the bottom shows the name and value while you turn. With no panel open, or on a track without
effects, the knobs move the instrument of the selected track.

- The first knobs get the settings that matter most. For the others, choose **Knobs: next settings** in the search, or go to
  **Preferences**, **Controllers** and give two buttons of your controller this job with **Button for next…** and
  **Button for previous…**.
- **A knob takes over at the present value**: turn it until it gets there, so that the sound never jumps. The line at the bottom
  says where the value and the knob are. If you'd rather hear it move at once, choose **From where it is**. Endless knobs always
  move at once, and Bloodline finds out by itself which ones are endless.
- **First on the knobs** puts the [macros of the track](mixing.md) before the other settings.
- A knob that you assigned by hand to a volume, a pan or a macro keeps that job.
- Turning is one step to undo. With **Write** on, it is written into the [automation](automation.md) while the song plays,
  like moving a slider.

The knobs are remembered in this browser, not in the song. A VST3 plugin has its own window for its settings, so the knobs
reach only the macros that move them.

## Bend a note or add vibrato

Hold a note or a chord. Move the pitch wheel up or down to bend the live notes by two
semitones, or further if you choose so below. Return it to the centre to play in tune. Raise the modulation wheel for vibrato.
At the top it moves the pitch half a semitone either way, five times a second.

Both wheels affect the notes you play on the selected track, including the computer keys.
Notes that are already in the song keep their own bends. If you play the same key as a written note, the most recent
attack takes over until one lets go. On drums, the wheel changes the sound of the hit on
that pad. It does not select another pad.

Switching tracks or leaving the window resets both wheels. Unplugging a keyboard resets
the wheels it controls. When you record, both wheels
are kept with the notes. A clip that has them shows thin curves over its notes: bend around
the middle, vibrato and pressure from the bottom up. To take them out, right-click the clip and choose
**Notes › Remove bends and modulation**. Draw or change them [under the notes](notes.md).

The sustain pedal needs no curve: a recorded note is as long as you heard it.

## Choose how far the wheel bends

Leads often bend by seven or twelve semitones. Open the instrument and click **Bend 2 st** at the top, or click **±2 st** beside
the [pitch bend under the notes](notes.md). Choose from 1 to 24 semitones, up and down alike. In a narrow window, right-click the
track and choose **Choose how far the pitch wheel bends…**.

This counts for the whole track, while you play, in recordings and in exports. Bends that are in its notes already change with
it. A layer bends as far as the track whose notes it plays. A plugin or a synth outside the computer has a range of its own,
which you set there. The curve stays, so you can go back at any time.

## Press harder for more

If your keyboard has aftertouch, press a key harder after you struck it. **Pressure** in the **Synth**, the **FM synth**, the
**Wavetable** and the **Bass line** says what that does:

- **Vibrato**, half as deep as the modulation wheel goes. This is the choice until you change it.
- **Filter** opens it by up to two octaves. In the FM synth, **Brightness** does the same.
- **Level** makes the notes up to twice as loud.
- **Nothing** for a keyboard that sends pressure when you don't want it.

In **Winds and brass** it is more breath, so a held note swells. Other instruments get a little vibrato, and drums ignore it. A breath
controller (MIDI controller 2) does the same as pressure. If your keyboard tells the pressure of each key, the hardest one
counts for all. Pressure is recorded with the notes, like the wheels.

## Bend each finger on its own (MPE)

On a keyboard that tells your fingers apart, such as a Seaboard, a LinnStrument or an Osmose, each note bends and changes its sound by itself.
Bloodline usually notices such a keyboard. If not, open the piano panel and set **Bend each note on its own (MPE)** to **Always**. Choose **Never** to bend all notes together.

What sliding up and pressing harder do depends on the instrument:

| Instrument | What the finger does |
| --- | --- |
| Synth, FM synth, Wavetable, Phase synth | Sliding up is brighter. Pressing does what **Pressure** says. |
| Sampler | Sliding up is brighter. Pressing adds vibrato. |
| Drip Synth | Sliding up is brighter. Pressing is brighter too, with vibrato |
| Winds and brass, Accordion | Both give more breath or air. |
| Voices | Both move the vowel towards U. Sliding down moves it towards A. |
| Drone, Harmonics, Strings, Struck, Chip, Electric piano, Grains | Both are brighter. |

Recording into the song keeps what each finger did, and the note editor shows the pitch as [a line over the note](notes.md). The organ,
the Bass line, Bloodsynth, drums, transitions, SF2 and SFZ instruments and plugins have one pitch for all their notes. They follow what your
fingers do together, and the panel says so. A recording in the launcher keeps the notes but not the fingers.

## Play a VST3 instrument

Select a track with a VST3 instrument and play. The Bloodline Companion app must be running and connected. The
sound comes about 15 to 20 ms later than that of a built-in instrument, and the first note a little later still. Each VST3
effect on the track adds a little more.

- Effects on the track work as usual, VST3 effects too. VST3 effects on a group, a return or the main track add
  about 20 ms each time the sound goes through one of these. For the least delay, switch them off while you play.
- The pitch and modulation wheels and the pressure of the keyboard reach the instrument, both while you play and from the notes in the song. How far a bend goes
  is set in the instrument itself: choose two semitones there to match the rest of Bloodline. What modulation and pressure do
  is up to the instrument, and some ignore them.
- The sustain pedal reaches the instrument while you play, so a piano can add its pedal noise. A recording, a freeze and an export
  keep only the longer notes.

## See what your keyboard sends

If a pedal works the wrong way round, a knob does nothing or keys are too soft, look at what arrives. Open **Preferences**,
**Controllers** and click **What comes in…**. The last forty messages appear in plain words, such as "C3, strength 84", "Pedal down"
or "Knob 21 at 64", and the keys you hold light up. Meanwhile you play and record as always.

**Test my keyboard** asks for your softest and your hardest key, the pedal and the wheels. Then it says what it found, and
**Use the better settings** takes that over. You can also set the three yourself, for each device:

- **Strength**: **Softer** makes keys that are always loud quieter, and **Harder** helps if you have to hit them. The softest and the
  hardest key stay what they are.
- **Pedal**: choose **Other way round** if notes ring until you press it.
- **Leaves out channel**: for a keyboard that sends every key twice. Notes, pedal and wheels on that channel no longer play.

These settings stay in this browser, for every song. Knobs and pads that you assigned to something work as before.

## If you hear nothing

Check the track name in the panel. Look for a missing or switched-off instrument,
a muted track or another track playing solo. If some notes of a chord are missing, try fewer
keys together. Many computer keyboards have a limit.

If the sound comes late, use wired headphones or speakers. Bluetooth adds a delay that
Bloodline can't remove. For a VST3 instrument, check that the companion is running.

To keep what you play, [record it as notes](recording.md).

## Stay in a scale

Open **FX** on the track, press **+ Add** and choose **Notes: Scale**. Choose the **Tonic** and the **Scale**, and every wrong
key plays the nearest right one: from your keyboard, from clips and from the launcher, also into a VST3 instrument.
Clips keep the notes you wrote, so you can change or remove the scale at any time.

- **Drop other keys** makes wrong keys silent instead.
- **Transpose** moves everything that comes out.
- **Lowest key** and **Highest key** limit it to a part of the keyboard. Other keys play as they are.
- **Own notes**, the last scale in the list, lets you choose what each of the twelve keys plays.

## Arpeggios, chords and other changes

The same menu has more effects that change notes on their way to the instrument. They work one after the other, from
top to bottom, and always before the effects on the sound.

- **Arpeggiator** plays the keys you hold one by one, in time with the song. **Octaves** repeats the pattern higher,
  in steps of a scale if you switch on **Follow scale**. **Offset** begins with a later note, **Repeats** ends the pattern after
  so many rounds, and **Restart** begins it again with each new key or at a fixed place in the song. **Groove** gives it a
  swing. With **Fade**, it grows softer or louder until it reaches **Fade to**.
- **Chord** adds up to six notes to each key. With **Follow scale** they stay in the scale you choose.
- **Note echo** repeats each note, softer every time.
- **Velocity** makes notes softer, louder or all the same. **Softest out** and **Loudest out** set the range.
- **Note length** gives every note the same length.
- **Pitch** moves all notes and leaves out those beyond **Lowest key** and **Highest key**.
- **Random** moves some notes by chance. **Chance** says how many.
- **Rhythm** plays the chords you hold in a rhythm, with one of its own for the bass if you like. See
  [Writing notes](notes.md).
- **Which notes** lets only some notes through and can hold them. See [Writing notes](notes.md).
- **Human touch** strums chords and adds small differences, so that nothing sounds like a machine. See
  [Writing notes](notes.md).
- **Step pattern** plays the keys you hold in a rhythm or a melody of your own. The next part explains it.
- **Hold** keeps notes after you let go. See [Writing notes](notes.md).
- **Follow the chords** has every note fit the chords of the song. See [Chords of the song](chords.md).
- **Canon** lets up to three voices follow what you play, as in a round. See [Writing notes](notes.md).

## Rhythms and melodies in steps

Add **Notes: Step pattern** and hold a chord. It plays up to 32 steps in time with the song, over and over. Clips, the launcher
and VST3 instruments play the same pattern.

- **Start from a pattern.** The button at the top right has 52: bass lines, arpeggios, chord rhythms and melodies. **Listen** plays one
  with the instrument of the track, over two chords in the key of the song, before you choose it. They fit any chord you
  hold, because they play only its notes. Your own can be kept there too, under **My patterns**.
- **Choose what each step plays.** Click a cell to put a note there, and click again for a rest. **Lowest**, **2nd** and so on are the
  keys you hold, counted from below; with fewer keys the count begins again. **All keys** plays the chord, **Next key** the
  key above the last one. Drag to draw a line.
- **Shape it below.** Drag across **Octave**, **Velocity**, **Length** and **Chance**. **Tie** lets the note before go on, and
  **Roll** repeats a note two to four times within its step.
- **Spread notes evenly.** The minus and plus beside **Even notes** take away or add a note and space them all as evenly as they
  go. Three over eight steps is a well-known rhythm.
- **Steps**, **Step** and **Feel** set how many there are and how long each is. **Swing** makes every second one late.
  **Direction** plays them forwards, backwards, there and back or at random.
- **Hold** goes on after you let go, until you play a new chord. A new chord keeps the rhythm going where it is.

With the keyboard, go to the grid with Tab. The arrow keys move, Enter puts a note or takes it away, Shift with up or down changes
a value, and Delete makes a rest. Automation can move the settings on the left, but not single steps.

## Run with other machines

Open **Preferences**, choose **Sync** and click **Turn on**. **MIDI clock** shares the beat with drum machines. **MIDI timecode** shares
the time with film recorders, light desks and multitrack machines. Only one of the two leads at a time.

1. Click **MIDI timecode** and choose the same frames a second as on the other machine. The browser may ask again for permission.
2. In **Song starts at**, write the time that belongs to the beginning of the song, such as `01:00:00:00`.
3. Choose the outputs that get the time, or the input to follow.

- **Sending:** machines get the time while the song plays, and the new place when you stop or jump. If you allow only some MIDI
  messages, they get it only while the song plays.
- **Following:** the song starts at the right place shortly after the time runs, and waits if the start time has not come yet. The rate
  comes from the other machine. If the song drifts by more than half a frame, it is put right, which you may hear as a tiny skip.
- If frames are missing for a second, the song goes on. After that it stops, and a line says why. Turn the loop off while you follow.
- With **Ruler: Time** in the command search (**Ctrl+K**), the ruler shows timecode instead of minutes and seconds.

The time counts seconds, so changes of tempo do not matter to it. Try it with your machine before you rely on it.

## When a device goes away

Unplugged headphones, a Bluetooth break or a closed laptop do not harm the song. A line at the
top of the page says what happened and goes away when all is well again.

- After a short break the song goes on by itself. After half a minute or more, or when the
  computer slept, it stops where it was. **Shift+Space** goes on from there.
- A recording ends when its microphone or the sound is gone. Everything up to then is kept. The
  microphone opens again when you plug it in.
- Notes held on a MIDI keyboard end when it is unplugged. Plug it in again and play on.
- When the Bloodline Companion app stops, tracks with plugins play what is ready. Start the app
  again and Bloodline finds it by itself.

If there is still no sound, a line says what is missing. [Nothing plays](sound.md) explains them all.
