# Writing notes

[First song and guide index](README.md) · [Play an instrument](playing.md) · [Shortcuts](shortcuts.md)

A **note clip** holds notes. Its track's instrument makes the sound. Draw notes on the
grid, [record what you play](recording.md), or import a MIDI file.

## Make your first clip

1. Choose **Instrument track** below the tracks on the right, or press **Alt+Shift+T**.
   A synth opens at the bottom. [Pick a sound](instruments.md) or keep the one you have.
2. Double-click an empty spot on the track. The clip starts at the beginning of
   that bar or just after a clip in the way. It lasts one bar or stops at the next clip.
3. With **Draw** on, click in the grid to add a note. Drag to the right for a longer
   note. Higher notes are further up. Later notes are further right.
   Without a mouse, press **N** to add a note and the arrow keys to move it.
4. Press **Space** to listen. You can keep drawing during playback.

![Add an Instrument track below the track names, between Audio track and Return.](notes.png)

To start on a particular beat, right-click an empty spot and choose **New note clip**.
An audio track gets a synth if it needs one. Below the last track this adds a track
too. Groups and returns can't hold clips.

For a different length, drag across the time you want, then right-click inside it
and choose **New note clip**, at the top or under **Notes**. This replaces anything in that stretch of the first
selected track. **Ctrl+Z** undoes the change.

## Turn a recording into notes

1. Trim the recording to the part you want. Right-click that audio clip and choose
   **Notes › Turn into notes…**.
2. Keep **On the grid** off to preserve the timing. Turn it on to move the starts
   of notes to the arrangement grid. If the grid is off, this uses sixteenth notes.
3. Choose **Melody** for a single voice or instrument, or **Drums** for a beat.
   Click **Stop** to cancel while Bloodline listens.

The new track appears just below the recording, with a Synth or Drum machine. Its
note clip covers the same time as the audio and opens for editing. **Undo** removes
the new track and notes together. The recording stays in place.

A clear tune with one note at a time works best. Several notes sounding together
can confuse the pitch detector. If nothing is found, try a clearer section with
less background sound.

## Change notes

| To do this | Try this |
| --- | --- |
| Select notes | Click a note. Hold Shift to add or remove notes. With **Select** on, drag a box around them. |
| Add a note with Select on | Double-click an empty spot inside the clip. |
| Move notes | Drag a selected note. Hold Ctrl as you start dragging to make a copy. |
| Change length | Drag the right end of a note. |
| Play harder or softer | Drag a column up or down in the **Velocity** strip. |
| Make several louder bit by bit | Drag across the **Velocity** strip, starting beside a column. The columns follow the line. |
| Remove notes | Select them and press Delete or Backspace. |
| See more | Use **Zoom +** and **Zoom −**. Scroll with the wheel, use Shift+wheel to move sideways or Ctrl+wheel to zoom. |

Press **Shift+W** to see the whole clip again, or find [Show the whole clip](app) with **Ctrl+K**. A clip that was
whole in view stays so when you make it longer in the arrangement. If you repeat it there with
**Alt+Shift+drag**, the editor stays on it. Click a copy to open that one.

Drag beyond the edge to scroll as you work. Playback cuts a note short if it
reaches the clip boundary or another note of the same pitch.

You hear a note while you draw, hold or drag it. Switch off **Hear** to write in silence. The
piano keys on the left always play, and you can slide along them.

## Stretch and shape notes by hand

Select two notes or more, with **Select** on. A frame appears around them, with a bar at its right
edge and a row of small buttons above. Point at one and the line at the bottom says what it does.
Esc during a drag puts everything back, and each drag is one step to undo.

| To do this | Try this |
| --- | --- |
| Play a phrase in half or twice the time | Drag the bar at the right edge. Hold Shift to keep the notes as long as they are, or Alt to ignore the grid. Bends, the modulation wheel and pressure stretch along. |
| Draw a crescendo | Drag the first button up, or down for softer and softer. |
| Swell in the middle, or come and go | Drag the second button, a curve, or the third, a wave. Drag the wave sideways for more waves. |
| Bring soft and loud notes together | Drag the fourth button down. Drag it up to push them further apart. |
| Split notes into equal parts | Drag the fifth button up. |
| Let each note last until the next | Click the sixth button. Drag it sideways for an overlap or a gap. |
| Make one note of several | Click the last button. It joins notes of one pitch that touch. |

The same tools are in the third column of **Change notes…**, with numbers to type. That is also the way with the keyboard,
or for a single note. [Stretch notes…](app) [Split notes…](app)

## See only the keys you use

**Fold** leaves out the keys that no open note clip uses, so a melody over four octaves fits in view. With
**Scale** on, a second click on it shows all keys of the scale. The next click shows every key again.

- On a kit, **Fold** shows only the drums of this kit and the keys that have notes. A drum machine opens folded.
- Rows carry the names of the drums: on the drum instruments, a percussion sound of Bloodsynth, a kit of your own recordings and a
  drum kit of a SoundFont, which has the General MIDI names. A name that you typed always wins.
- Notes move up and down from row to row. To write on a key without a row, switch **Fold** off,
  or type its name in **Pitch**.
- A row whose last note is gone stays until you click on another row.
- Bloodline remembers the choice for each track until you close the page or open another song.

## Name the keys

A drum plugin or an orchestra library has a different sound on every key. **Double-click a key** of the piano on the left
to give it a name, or use [Name the keys…](app). A list opens with that key ready to type. Press Enter when you are done.

- **Use list** starts from the General MIDI drums, an empty list, or one that you kept. **Keep list** saves it in this browser for your next song.
- **Open file…** reads a plain text file with one key to a line, such as `36 Kick`. Lines that make no sense are left out, and Bloodline says how many. **Save file** writes such a file.
- **Fold** also shows the named keys. A long enough note shows the name of its key.
- With a kick and a snare among the names, the track counts as a drum kit: **Steps** opens for it, and exported sheet music writes
  its notes as drums, with your names.
- The names belong to the instrument of the track and are saved with the song. Another instrument starts without names.

Tick **Key switch** for a key that chooses how the instrument plays, such as legato or short notes. Notes on it lie in a row
of their own at the bottom. They stay on their key when you transpose, change or move notes to another key, and stay
in time when you quantise or choose a groove, so they still come before the notes they are for. Drag one to put it on another key switch.

## Step by step

With playback stopped, turn on **Step by step** in the note editor header to write notes one
grid step at a time. When the grid is **Off**, each step is a sixteenth note.

- Play single notes or chords on a MIDI keyboard or with the computer keys. You can press the
  keys of a chord one at a time; Bloodline writes the whole chord with each note's velocity
  once you let go, then moves the marker on by one step.
- Press **0** (**Rest**) to leave a step empty and move forward.
- Press **I** (**Tie**) to lengthen the previous step's notes by one step.
- Press **B** (**Back**) to move back one step and remove the notes that start there.

At the end of an arrangement clip, the clip grows by one bar if there is room. If another clip
is in the way, or you are editing a launcher clip, Step by step stops and tells you.

Each step counts as one undo step (**Ctrl+Z**). Step by step ends when you turn it off, start
playback, or close the editor.

## Fill a row with hits

On a track with a drum machine or a sampled drum kit, turn on **Draw** and drag along a row. Every step of the grid gets a hit,
and those that are there stay as they are. The whole drag is one step to undo. For one long hit, hold **Alt** while you
drag, or drag the right end of a hit. Other instruments always draw one long note.

## Change a drum clip as steps

Open the notes of a clip on a track with a drum machine or a sampled drum kit, and click **Steps** at the top of the
editor. Each row is a pad and each square a step. **Notes** goes back. Both show the same notes, so you can change
between them at any time. In the launcher, you can do this while the clip plays.

- Click a square to set a hit and drag up or down for its strength. Drag along the row to fill its empty steps. Right-click clears it. A click on a step that is set
  only chooses it.
- The panel on the left changes the chosen step: **Strength**, **Chance**, **Timing** (earlier or later) and **Hits**, which makes
  a roll of 2, 3, 4 or 6. Each hit of a roll plays by chance on its own.
- A hit between two steps is a narrower mark in its place. It stays there until you change that step. If the clip swings, a new hit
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

A plugin needs names for its keys first, or a kick and a snare on the usual keys. See **Name the keys** above.

## Enter exact values

Click a selected note's value on the left. Press **Enter** to accept it or **Esc** to
cancel. Double-clicking a note opens **Pitch**.

| Field | What to type |
| --- | --- |
| Pitch | A note name with its octave, such as `F#3`. The range is C-1 to G9. |
| Start | Bar, beat and sixteenth in the song. `2.1.1` starts bar 2. |
| Length | Bars, beats and sixteenths. `0.1.0` lasts one beat. |
| Velocity | A number from 1 to 127. Higher means a harder strike. |

With several notes selected, changing pitch or start moves them together.
Typing a length or velocity gives them all that value.

## Find wrong notes

Imported and recorded notes often hold mistakes that are hard to see. Right-click a note clip and choose
**Notes › Check the notes…**, or find it with **Ctrl+K**. Choose **Clip**, **Track** or **Song** at the top.

| Kind | What it lists |
| --- | --- |
| Doubles | Two notes on one key at almost the same time |
| Overlaps on one key | A note that still sounds when the next one on its key begins |
| Tiny notes | Notes shorter than 15 ms, but not drums |
| Without a sound | Notes on keys that the instrument, or the tuning of the song, leaves silent |
| Nearly silent | A velocity of 5 or less |
| Off the beat | A few notes beside the beat, where nearly all others are on it |
| Outside key or chord | Notes outside the key of the song, or long ones that rub against its [chord](chords.md) |

Click a kind, then a note. The note editor opens at that note and plays it.

**Repair** takes out doubles and tiny notes and ends overlaps, all in one undo step. The other kinds are only
shown, because they can be right. Choose **Is meant so** for those, and they stay out of the list while the clip is open.

## Set the timing and key

Open the grid menu beside **Draw**. Choose quarters, eighths, sixteenths or
thirty-seconds. The two **triplet** choices divide a beat into three or six parts.
Choose **Off** to work freely, or hold **Alt** to ignore the grid during a drag.

**Quantise** moves the starts of selected notes towards the grid. With nothing
selected it works on the whole clip. Pick a grid first. Preview **50%**, **75%**
or **100%**. At 100% the starts land on the lines. Check whether any notes
would merge. If the clip has pitch bend, modulation or pressure, **With bends** moves those curves
with their notes. Choose **Apply** to keep the result or **Cancel** to go back.

Open **C major** to choose a root on the left or a scale on the right. Reopen
the menu to change the other one. Either choice turns on **Scale**. Notes you
draw or move up and down follow that scale. Existing notes keep their pitches
until you move them. Click **Scale** again to turn it off.

## Give the song a key

[Key of the song…](app) sets one key for the whole song, so that you choose it only once. In the note editor, click the
scale, such as **C major**, and then **Key of the song…**.

1. If the song has notes already, up to three likely keys show at the top. Click one, or choose a root on the left and a
   scale on the right. Drums do not count for the suggestion.
2. Press the button **Use**, such as **Use F minor**.

The note editor, [Ideas](ideas.md), **Correct pitch…** and the built-in loops then begin with this key. You can still choose
another one in each of them. That changes only that place, until the song gets a new key.

No note moves when you change the key. To take the notes along, press **Move the notes too…** before you close the window.
It says how many notes will change, and moves them by the shortest way. From major to minor, the third, sixth and seventh
become those of minor. Loops whose key is known, and that were in the old key, go along. Drums and other recordings stay as they are. A track counts as drums if it has the drum machine, or if its
name or that of its group says so, such as **Kick** or **Percussion**.

**No key** takes the key away. Undo brings back the one before.

With **Draw** on, dragging across the **Velocity** strip draws the columns by hand. If two or more notes are
selected, only those change.

## Arpeggiate, strum and vary

1. Select notes, or none for all notes of the clip, and choose **Change notes…**.
2. Pick a change. On the left are the plain ones, such as **Octave up**, **Twice as slow**, **Reverse**
   and **Strum**. In the middle are effects such as **Arpeggiator**, **Chord** and **Note echo**.
3. The new notes show at once. Press **Space** to hear them with the song.
4. Drag the settings on the left, or press the arrow keys on them. Double-click one to reset it.
5. Choose **Apply** or press **Enter** to keep the notes, or **Cancel** or **Esc** to bring back the
   old ones. **Undo** takes back an applied change in one step.

Notes that would lie outside the clip or the keyboard are left out, and the panel says how many.
**Vary a little** uses the same chances for the same **Seed**; change it for another version.

To have all notes of a track fit the chords of the song while it plays, use the effect
**Follow the chords**. See [Chords of the song](chords.md).

## Write a second voice

1. Select the notes of a melody, or none for the whole clip, and choose **Change notes…**, then **Second voice**.
   [Write a second voice…](app)
2. Drag **Place** to put it **Above** or **Below** the melody. **Slow line** holds notes of the chords, and **Bass line** moves
   from chord to chord. It keeps to thirds and sixths near the melody; **Wide** puts it further away.
3. Press **Space** to hear it with the song. Click **Another** for a different one; drag **Try** back to find an earlier one.
4. Choose **Apply**. The new notes come selected, so you can go on with them.

The voice keeps to the [chords of the song](chords.md). Where there are none, it keeps to the key of the song, or to the key that the
melody seems to have. **New voices** writes up to three at once, for a choir or strings. Of notes that start together, the
highest one counts as the melody. Switch on **On a new track** to have the voices below on a track of their own, with the
same instrument and effects. Notes that you did not select stay as they are, and the voices keep off their keys while they sound.
For a cell of the launcher they always stay in the cell.

## Let a melody answer itself

Open **FX** on an instrument track, press **+ Add** and choose **Notes: Canon**. Play one line, and other voices come after it with
the same line, as in a round. It works for clips, the launcher and what you play. The clips keep only the notes you wrote.

Each of the three voices has four settings, and is silent while its **Level** is 0%:

- **Delay** is how many beats it comes later.
- **Steps** is how much higher or lower it plays, in steps of the key of the song: 2 is a third up, 4 a fifth, 7 an octave, and 0 the
  same notes. Without a key of the song it counts in C major.
- **Line** plays the line **As it is**, **Upside down** around its first note, or **Half as fast** with notes twice as long.

A new line begins after a pause of two beats. A voice that is half as fast takes the first 32 beats of each line, so that it does not
fall further and further behind. The panel says so while a line goes on for longer. **Fit the chords** moves notes of the voices that rub against a chord of the song to the nearest
note of that chord. Clips in the launcher have no place in the song, so there only the key counts.

The voices end with **Stop**, and in the launcher with the end of their clip. In the arrangement they go on after the last clip until
they are done.

## Choose which notes play, or hold them

Open **FX** on an instrument track, press **+ Add** and choose **Notes: Which notes**. It works for clips, the launcher and
what you play, before any instrument. The clips keep all their notes.

- **Lowest key** and **Highest key** let a part of the keyboard through. With two tracks, a bass can have the left hand and a
  piano the right. **Softest** and **Loudest** do the same for how hard notes are played.
- **Only** lets one note sound at a time: the highest, the lowest or the newest. The one before it ends and does not come back.
- **Every** counts the notes that are left. **Every 2nd** plays the first, the third and so on, which thins out a hi-hat. In a chord
  it counts from the lowest note up.
- **At once** is the most notes that sound together. Further ones are left out.
- **Hold notes** keeps notes after you let go. **To next chord** ends them when you play the next chord. **To new keys** lets you add
  notes while a key is down, and ends them with the first key after you let go of all. **Stop** ends them too.
- **Other notes** plays what does not pass softly, at a part of its strength. At 0% it is silent.

In the arrangement, held notes go on at most to the end of the track's last clip, and in the launcher to the end of their clip.
Each round of a loop, or of a clip in the launcher, plays the same notes.

## Keep a chord while you play on

Open **FX** on an instrument track, press **+ Add** and choose **Notes: Hold**. Play a chord and let go: it goes on, and your hands
are free to turn knobs or play a melody. It works for clips, the launcher and what you play. **Kind of hold** has three choices:

- **Until next chord** keeps notes until you play new ones after you let go of all keys. While a key is still down, new
  notes join the chord.
- **Until pressed again** makes each key a switch: press it once to start its note and once more to end it.
- **Fixed bass note** keeps nothing, but the **Bass note** sounds along as long as you hold any key.

With **Only below**, one hand holds and the other plays freely. At **C3**, keys below C3 hold, and those from C3 up play as usual and
leave the chord alone. At the top, every key holds.

**Stop**, turning the effect off and choosing another track end all that is held. Changing **Kind of hold** does too. In the
arrangement, held notes go on at most to the end of the track's last clip, and in the launcher to the end of their clip.

## Strum chords and play like a person

Chords from a keyboard or the note editor start exactly together. **Human touch** spreads them like the strings of a guitar and makes
small differences in time, strength and length. The notes in your clips stay as they are.

1. Open **FX** on the track, press **+ Add** and choose **Notes: Human touch**.
2. Set **Strum**, the time from the first to the last note of a chord. At 0 the notes start together.
3. Choose a **Stroke**: **Upwards** from the lowest note, **Downwards** from the highest, or **In turn**.
4. **Getting faster** brings the later notes closer together. **Getting louder** lets a strum begin softer, or end softer below 0.

These settings make the small differences:

- **Later by chance**, **Strength by chance** and **Length by chance** say how much a note may differ. Notes only come later, never
  earlier, because a key that you play live cannot sound before you press it.
- **Softer left hand** makes every second hit on the same key softer, as with drums and shakers. After a rest of more than a beat
  the right hand begins again.
- **Seed** picks other differences. With the same one, a song sounds the same each time you play or export it.

Keys that you play live are spread in the order you press them, as fast as a chord of four. If the next chord begins before a strum has
ended, the notes that still wait play at once, so two chords never mix. All settings [can be automated](automation.md).

## Play chords in a rhythm

The effect on notes **Rhythm** plays the chords you hold in a rhythm, all their notes together. The notes in your clips stay long and
easy to change.

1. Open **FX** on the track, press **+ Add** and choose **Notes: Rhythm**.
2. Choose a **Rhythm**, from **Offbeats** and **Reggae skank** to **Tresillo**, **Bossa nova** and **Two-step garage**. **Waltz** suits
   bars of 3/4, **Six-eight** and **Twelve-beat bell** suit 6/8 and 12/8, and **Seven-eight** suits 7/8.
3. **Length** makes the hits short or long. **Accents** says how much softer the other hits are, and **Swing** delays every
   second step.
4. **Bass** gives the lowest note a rhythm of its own, so that one chord plays the bass too. **Held** lets it sound
   until you let go.

**Spread evenly** puts a number of **Hits** over the **Steps** as evenly as it can: 3 over 8 is a tresillo. **Turn** begins any
rhythm some steps later. For a rhythm of your own choose **Own steps**, set **Steps** and press the numbered
buttons: each goes from **Off** to **Hit**, **Hold** and **Accent**. **Step** and **Feel** set how long one lasts.

The steps count from the beginning of the song. Keys that you play live join a hit that already sounds, so you need not be
exactly in time.

## Swing, or the feel of another clip

1. Select one or several note clips, or the clips of a loop that you [cut at its hits](arrangement.md), right-click one
   and choose **Time › Groove…**. **Ctrl+K** finds it too.
2. Pick a ready groove. Or click any other clip, with notes or a recording, to take its feel: which steps come early or late,
   and which are louder. A recording must have hits, as drums do.
3. Press **Space** to hear it with the song, and drag the sliders. **Timing** sets how far notes move, **Strength** how much
   louder or quieter they get, and **Chance** adds small differences. Double-click a slider to reset it.
4. **Use groove** keeps it, as one step to undo. **Cancel** or **Esc** leaves everything as it was.

**1/8** and **1/16** choose how finely the groove divides a bar. Your notes keep their own small differences. Opening the panel
again changes the last groove instead of adding to it, as long as you have not edited the clips since.

A recording that [follows the tempo](time.md) needs no cuts. Select it alone and choose **Time › Groove…**. Between the steps it is
stretched a little, so you hear it only after **Use groove**. **Timing** and **Chance** work as for notes, and its loudness stays. A
second groove adds to the first one, so undo that before you try another.

To swing only some notes, select them in the note editor first and choose **Change notes…**, then **Groove…**. The panel says how
many notes it changes. All others stay exactly as they are, and a moved note stops short of them.

For the clips of a drum machine, the panel can also change one drum alone, for example the hi-hat over a straight kick. **+** and
**−** go to the next pad that has notes, and **All pads** goes back.

Use **Classic**, **Swings**, **Feel** or **Styles** to change lists. **Hi-hat** plays a bar on its own with the
current settings. **Keep this feel…** lets you name the groove for other songs in this browser, choose a saved
one, or send or open a **.bloodgroove** file. Click a clip before keeping its feel. Only the timing and accents
travel with the file. Use **Save file** to keep a copy before clearing the browser's data.

## Thirty more grooves

The numbers repeat from the beginning of each bar. Read them left to right. A minus sign means early,
a positive shift means late, in thousandths of a beat at full **Timing**. A larger strength means a louder hit at full
**Strength**. The first five use eighths and the others use sixteenths. Changing the division scales the shifts with it.

| Groove | Shift, then strength (%) |
| --- | --- |
| **8ths 1**. Soften a rigid pulse. | 0 25 / 90 80 |
| **8ths 2**. Give a steady part a slight lift. | 0 60 / 90 73 |
| **8ths 3**. Put a bounce in a repeating line. | 0 95 / 90 66 |
| **8ths 4**. Leave space after each strong hit. | 0 135 / 90 59 |
| **8ths 5**. Make a loping rhythm with a short reply. | 0 175 / 90 52 |
| **16ths 1**. Soften a rigid pulse. | 0 12 / 90 80 |
| **16ths 2**. Give a steady part a slight lift. | 0 30 / 90 73 |
| **16ths 3**. Put a bounce in a repeating line. | 0 48 / 90 66 |
| **16ths 4**. Leave space after each strong hit. | 0 68 / 90 59 |
| **16ths 5**. Make a loping rhythm with a short reply. | 0 88 / 90 52 |
| **Back pocket**. Let the bass settle behind the kick. | 0 12 24 17 / 94 52 80 56 |
| **Late snare**. Hold back the backbeat. | 0 0 4 8 32 8 6 0 / 84 50 64 50 100 54 70 48 |
| **Hurry**. Lead a fast part into the next beat. | 0 -9 -19 -27 / 96 56 73 61 |
| **Front edge**. Push the offbeat ahead of the band. | 0 3 -25 -5 / 78 60 98 55 |
| **Shuffle walk**. Give a walking line a long and a short step. | 0 85 -6 78 / 92 55 80 67 |
| **Shuffle drag**. Slow the second pair of a shuffle. | 0 98 12 90 / 94 56 83 42 |
| **Shuffle skip**. Make the last hit of a beat jump out. | 0 64 -14 86 / 91 40 70 86 |
| **Half-time easy**. Leave room for a slow snare. | 0 9 16 12 21 6 5 -4 / 99 44 57 43 66 42 55 48 |
| **Half-time pull**. Rush the lead-in to a slow pulse. | 0 -4 -8 -24 16 8 6 -6 / 98 48 59 75 65 40 53 43 |
| **Half-time sway**. Swing a slow two-beat pattern. | 0 55 2 59 9 62 8 51 / 99 58 68 47 64 42 58 48 |
| **Samba lift**. Lift the last sixteenth in a samba shaker. | 0 14 -12 -23 / 76 49 62 96 |
| **Bossa guitar**. Bring out a short guitar answer. | 0 8 -3 -15 12 5 -11 3 / 96 43 52 85 55 45 88 39 |
| **Cumbia step**. Lean on the offbeat of a cumbia. | 0 6 14 5 / 67 48 98 51 |
| **Bell in three**. Play two groups of three and one of two. | 0 8 -10 -16 6 9 0 8 / 98 49 62 88 48 59 98 49 |
| **Highlife guitar**. Pick out a bright highlife offbeat. | 0 -6 11 -9 2 -4 14 -12 / 55 66 93 50 61 52 96 69 |
| **Afrobeat hats**. Interlock hats with a syncopated bass. | 0 8 -14 9 -5 15 -3 -12 / 94 52 72 85 50 61 95 55 |
| **Cross rhythm**. Play three uneven groups over two beats. | 0 3 9 -13 7 12 -9 6 / 98 53 47 89 52 45 92 48 |
| **Tape flutter**. Give a repeated loop a wavering pulse. | 0 11 -7 16 -9 4 -13 8 / 89 64 77 59 85 62 76 67 |
| **Loose motor**. Let a tired motor slow down and catch up. | 0 12 25 29 17 2 -13 -9 / 93 54 76 61 85 50 73 58 |
| **Bent wheel**. Make a drum machine stumble slightly. | 0 -18 7 21 4 -11 26 -4 / 95 49 77 56 83 66 64 51 |

## Let notes play by chance

1. Click **Velocity** at the left of the strip under the notes and choose **Chance**.
2. Drag a column down. At 50% the note plays in about half the rounds. You can also type the value on the left.
   In the grid such a note is only filled as high as its chance.
3. For a strength that varies, choose **Velocity range** and drag from a note's velocity to where it may go.
   Each round takes one in between.
4. For a hi-hat that changes, choose **Chance** again, select a few notes and click **Play only one**. Exactly one
   of them plays in each round, the likelier ones more often. They get a small mark in the grid. Click the button
   again to part them.

The notes are thrown again each time the loop goes round, in every copy of the clip, and each time a clip in the
launcher starts over. From the start, a song always plays the same, and an export sounds like the first time through. If
you don't like what came, click **New throw** beside the strip.

On a track with effects on notes or a VST3 instrument, every round of the loop plays the same notes. **Change notes…**
turns notes into ones that always play if you choose an effect such as **Arpeggiator**. MIDI files and sheet music get the notes with a
chance above 50% and the likeliest of each group.

## Copy between clips

1. Select notes and press **Ctrl+C** to copy or **Ctrl+X** to cut.
2. Right-click the destination clip and choose **Notes › Edit notes**. Click the ruler
   over the notes where the first copied note should go.
3. Press **Ctrl+V**. During playback the paste follows the playhead instead.

If that point is outside the clip or out of view, the paste starts at the first grid
line in view. Pasting replaces notes of the same pitch at the same start. Notes
that would start past the end stay out. Editing a copied clip leaves the original alone.

## Bend notes and add vibrato

1. Click **Velocity** at the left of the strip under the notes. Choose **Pitch bend**, **Modulation** or **Pressure**.
2. Click to add points and drag them. The middle of **Pitch bend** is in tune, the top is as far up
   as the wheel bends and the bottom as far down: two semitones, unless you click **±2 st** at the left and
   [choose more](playing.md). More **Modulation** means more vibrato, and what
   **Pressure** does is [up to the instrument](playing.md).
3. To correct a bend that went too far, drag its point back, or select it and type a value at the lower left.
   **Delete** removes the selected points.
4. Drag the round handle in the middle of a line to [bend it](automation.md). Double-click the handle to make it straight.
5. To use a curve again, select its time and press **Ctrl+C**. Open another clip, choose a strip and press
   **Ctrl+V**. It goes to the start marker if that lies in the clip, or else to the clip's beginning.

Press **D** to draw freely and **V** to go back to points. **Shift+drag** selects time, and **Alt** ignores the
grid. What you recorded with the wheels or the pressure of a keyboard shows here too. The curves stay with the clip when you
move, cut or copy it, and clips in the launcher play theirs as well.

## Bend one note on its own

A slide of one note in a chord, or a bass note that glides into the next:

1. Click in the note grid and press **P**, or choose **Change notes…**, then **Draw pitch**.
2. Drag from a note to draw its pitch. The line goes up and down with the rows of the grid, up to 48 semitones either way.
   **Shift+drag** draws a straight line. Lines hold on to the semitones; **Alt** lets go of them.
3. Press **P** or **V** when you are done.

To let a note glide into the next one, select it and choose **Change notes…**, then **Slide to next note**. With several notes selected, each slides
to the next of them. **Straighten pitch** takes the lines away. The lines stay with their notes when you move or copy them.

Almost every instrument plays these lines. The organ, the Bass line, Bloodsynth, drums, transitions, SF2 and SFZ instruments and plugins bend all
their notes together and leave the lines silent, and so do tracks with effects on notes. The line at the bottom says so.

## See the other parts

**Other parts** shows the notes of the other tracks behind yours, in the colours of their tracks. Use
it to write a bass line against the chords. You cannot select or change them by accident.

- The arrow beside it lists the tracks with notes at this time. Click a coloured box to show or hide
  that track, or click a name to go over to its notes.
- If the other parts are higher or lower than what you see, scroll up or down.

## Edit several clips together

A chord part and its bass line often belong together. Ctrl+click the name strips of several note clips, on one track or on
several, and press **Enter** or right-click and choose **Notes › Edit notes**. All of them open, each in its own colour, at
their place in the song.

- **Clips in view** lists them. The lit one is active: new notes go there, and its notes are solid while the others are
  faint. Click another name, or a note of that clip, to make it active. **more clips** goes through a long list.
- **Shift+click**, a box or **Ctrl+A** selects notes of all clips. Move them, copy them, delete them, quantise them, or change their
  length and velocity: every clip changes, and one **Ctrl+Z** takes it all back. Notes stop at the ends of their clips.
- Copied notes go back into the clips they came from, at the start marker. If one of those is not open, all go
  into the active clip.
- With **Draw** on, you can write over the notes of a clip on another track.
- **Ctrl+Left** and **Ctrl+Right** go from note to note through all clips. A screen reader says which clip a note is in.
- [Linked copies](arrangement.md) change together. Only one of them shows what is selected.

- **Change notes…** takes the selected notes of all clips, and you hear all of them before you choose **Apply**. Each clip is
  changed for itself: an arpeggio starts anew in each, and **Reverse** turns each around on its own.
  A **Second voice** set to **On a new track** gets one new track for each track with a melody.
- With nothing selected, the buttons say **Quantise all** and **Change all…** and take every note
  that shows in the open clips. If two linked copies show different takes, both takes change. Takes that do not show stay as they are.
- **Play only one** makes one group in each clip that has two or more selected notes.
- The strip under the notes shows the velocities, chances, bends and pressure of the other clips fainter. Draw where another clip
  lies, and that one becomes active. A stroke with nothing selected goes on through the clips of the track.
- Clips on a [frozen track](arrangement.md) stay as they are, and the line at the bottom names the track.

**Draw pitch**, **Slide to next note** and **Straighten pitch** work on the active clip.

## Switch panels

**+ New note clip** starts a clip at the marker if there's room. You can also
right-click a track name and choose **New note clip** there.

Use **Clip** for clip details, **Instrument** for the sound and **Effects** for
the effect chain. **Notes** takes you back to the grid. **Close** or **Esc**
closes the editor. Double-click the clip to open it again.

## Make it taller

Drag the strip with **Notes** and **Close** up or down. Double-click a free place on it to make the
note editor as tall as it gets, and again for the normal height. The browser remembers it.

## Work with MIDI files

Choose **Import › Import MIDI** in the project menu to place notes at the start marker,
or [drop a MIDI file](files.md) on the timeline. Each imported part starts on
its own track at about −6 dB. Double-click a clip to edit the notes.

Choose **Save and send › Export MIDI** in the project menu for the whole song.
To [export just one part](export.md), right-click a track name or selected note clips.

## Read and print sheet music

Choose **Save and send › Show as sheet music** in the project menu. If the song is playing, a blue strip marks the
current bar. Choose **Full score** or a single part, pick A4 or Letter and zoom in to read. The song
keeps the paper. The zoom only changes the screen.
**Print…** and **Save as PDF…** open the browser's print dialog. Choose your printer or the PDF destination there.

Bloodline shows the written notes, lyrics, simple chord names and dynamics. Chord names are guesses from notes struck
together on a staff. Dense passages can crowd the page. Use the MusicXML file below to refine the layout in a notation editor.

## Save notes as sheet music

Bloodline can save notes as a `.musicxml` file (MusicXML 4.0) that notation programs such as MuseScore,
Dorico, Finale or Sibelius can open.

- Click the project name at the top left and choose **Save and send › Export sheet music** to save the whole song, with each
  track that has notes as a part.
- Open a track's menu and choose **Export › Export sheet music** to save that track on its own.
- Select one or more note clips, right-click them and choose **Notes › Export sheet music** to save just those clips.

The file carries the name of the song, its tempo and time signature, and writes drum tracks on a percussion
staff. After saving, the status bar tells you which key signature was chosen and whether any timing or
voices were simplified. If there are no notes to export, the status bar says so and no file is saved.

Open the track menu and choose **Export › Sheet music settings…** to choose **Notes**, **Tablature**,
**Both** or **Drums**. Close the panel and choose another track to set up a whole band. These choices
are kept with the song. They also apply when you export selected clips.

- For tablature choose a six- or seven-string guitar, drop D, or a four- or five-string bass. The
  strings run from low to high. Use **+** and **−** to tune each one by semitones. Bloodline tries
  open strings and nearby frets, up to fret 24. The status bar names pitches it could not fit.
  Choose **Both** to keep the full notes above the tablature.
- **Drums** puts the kick low on the staff, with crosses for cymbals. Use the General MIDI drum keys.
- **Chord names for the song** puts the chords that Bloodline finds in the notes above the first staff.
  This switch affects the whole export.
- If the notepad holds just the words of the song, turn on **Use the notepad as lyrics here** on one
  track. Each new note or chord gets the next word, starting at the beginning of the export. Leave this
  off to keep your notes to yourself.
