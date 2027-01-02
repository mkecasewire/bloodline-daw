# Measure, check and compare a mix

[First song and guide index](README.md) · [Mixing](mixing.md) · [Finish for release](finish.md)

## See the mix

Choose **Finish and share › Meters** in the project menu, or search for **Meters** with **Ctrl+K**. Play the song.
The panel stays open in the [arrangement](words.md#arrangement), the [mixer](words.md#mixer) and the [launcher](words.md#launcher) while you turn knobs.

- **Main** shows the whole mix. **Chosen track** shows the [track](words.md#track) you select, after its volume, and follows when you
  select another one.
- **Spectrum**, **Stereo picture** and **Loudness** choose what is large. The other two stay small beside it.
- The dark square is the [stereo](words.md#stereo) picture. An upright line is [mono](words.md#mono). The wider the cloud, the wider the sound. Below it,
  **Correlation** near +1 is almost mono. Below 0, some sounds get lost in mono.
- The spectrum shows bass on the left and treble on the right. The areas are the sound now, the line is the slow
  average and the dashed line the highest so far. The **strongest tone** sits on the large spectrum, and the line under it names the key.
- Loudness is one large number with its goal. The graph shows the last minutes. Click **Goal** to move its line to −14, −10, −20 or −23 [LUFS](words.md#lufs).
- **Start again** clears the lines and measures from nothing. Playing from the beginning measures the loudness anew.

To find out where two sounds fight, pick a track with the arrows beside **Compare with**. A second line shows it, a
red bar marks where both are loud, and the text names the [frequencies](words.md#frequency). Turn one of them down there with an **Equaliser**.

**Listen to** changes what you hear: **Mono**, only **Left**, only **Right**, or the **Difference**, which is what
gets lost in mono.

**As on** plays the mix as other people may hear it: on a **Phone**, a **Laptop** or a **Kitchen radio**, in a **Car**, a
**Large room** or a **Club**, on **Earphones** or with **One ear**. The line below says what to listen for in each place.
A bass that is gone on the phone needs some sound above 350 [Hz](words.md#hz), for example from a **Saturator**.

Press **Shift+Q** to go from one place to the next, and after the last one back to the mix. It also works while **Meters** is closed.
The small speakers also distort loud sound a little, as real ones do.
Each is as loud as the mix, so you compare only the sound. They are typical examples, not copies of real devices. Listen on
headphones or good speakers. Click the button again to hear the mix itself.

While you listen to anything but the mix, a red sign stays at the bottom until you click it. Exports and recordings always
have the whole mix, and another song starts in stereo.

## Measure the mix

Back in the arrangement, click **LUFS** beside Main. Play the song.
The **Playing** column measures what you’ve played since the last reset.
**Start again** resets it. Playing from the beginning resets it too.

- **Now** and **Last three seconds** follow the music. **Whole song** gives
  the overall loudness in LUFS. **Range** shows how much that loudness varies.
- **True peak** estimates the highest level, including between [samples](words.md#sample).
  **Stereo correlation** shows how closely the channels match. Negative
  readings can mean some sounds disappear in mono.
- The graph shows bass on the left and treble on the right.

Click **Measure the song** to fill the **Exported file** column without saving
a file. Check its true [peak](words.md#peak). The panel warns above −1 dBTP.
Use **Close** to stop measuring. Then [export](export.md) or [finish the mix](finish.md).

## Check the mix

Choose **Finish and share › Check the mix** in the project menu. Bloodline listens to the whole song and to each
track, then lists what could be a problem, such as [clipping](words.md#clipping), clicks at a [clip](words.md#clip) edge, hum, or bass
that gets lost in mono. Each card says what you can try.

Each finding is a card: what it is, where in the song, **Listen** and **Change it**. **Listen** goes to that
place and plays. **Change it** applies one suggested change as one undo step, then the card becomes a quiet line
with **Undo**. **Undo** takes back that change only while it is still the last thing done in the song. **Set aside**
hides a finding while this song stays the same. After you change the song, click **Check again**. If nothing is
wrong, the panel says so and what it looked at. These are hints. Your ears decide.

## Find clashes

Choose **Finish and share › Find clashes…** in the project menu. Bloodline listens to all tracks in the background and
lists up to five pairs competing in the same frequency band (ignoring layers and backing voices with the same notes).

Press **Listen** to hear the two tracks from the start of the clash. Stop or close the panel to restore your [solos](words.md#solo).
**Ducker** uses the first track to turn down the second. **Dynamic EQ** reduces the band they share.
You can also try **EQ cut**,
**Pan apart** or **Up an octave**. Undo takes back one change at a time. After each change, Bloodline measures again and reports whether it helped.

## Compare with a finished song

Choose **Finish and share › Reference songs…** in the project menu. Drop a song on the open panel or use **Add songs…** to keep up to
eight audio files in this browser. Choose one and press **Play** to let Bloodline measure your mix.
Press **Q** to switch between the mix and the reference at the loudness of the mix heard so far.
The key works with the panel closed too. Turn on **Switch on bar** to wait for the next bar.

- Choose **Bass**, **Middle** or **Highs** to hear the same part of the sound on both sides.
  **Full sound** brings back the other frequencies.
- While listening to the reference, press **Mark start**, then **Mark end**. Turn on **Loop marks**
  to repeat that passage. The marks stay with the reference in this browser.
- **Match a song…** uses the whole reference as the goal for the settings below.
- **End comparison** returns to the unfiltered mix. **Remove** forgets the selected reference.

Only one reference is decoded at a time. The files and marks stay out of the project. Switching and
filtering change only what you hear. Recordings and exports never contain the reference.

## Match a song

Open the project menu and choose **Finish and share › Match a song…** to bring your mix closer to a built-in
goal (**Streaming**, **Balanced**, **Warm** or **Bright**) or a finished song from your
computer. A file opened directly in **Match a song…** is only measured on your computer.
It is never stored or added to the project. Choose **How much** and press **Start** to see both tone curves, the
difference between them, loudness, width and how much the sound moves, and the suggested settings for an equaliser, a
[compressor](words.md#compressor) and a [limiter](words.md#limiter). The difference gets flatter as **How much** rises.

Use **Hear before** and **Hear after** to compare both versions at the same loudness.
Click **Add to Main** to place the three [effects](words.md#effect) at the end of **Main** as one undo step. They also set the level, so the
volume of **Main** goes to 0 dB, or lower if your mix was louder than the goal. If automation moves it, it stays as it is.
You can adjust them afterwards like any other effects. Running **Match a song…** again and
clicking **Add to Main** replaces only the three effects it added before, leaving your
other effects on **Main** alone.

## Hear past the faults of your room

In most rooms some bass notes boom and others vanish. If the bass booms at your desk, you turn it down, and the song is thin everywhere
else. A microphone can find the notes that boom.

1. Stop the song, turn off **Hear yourself** and choose **Check your room…** in **Meters**, or search for it with **Ctrl+K**.
2. Hold a microphone where your head is when you mix. Set the speakers as loud as you usually do. Click **Start** and allow the microphone.
3. A rising tone comes from the left speaker, then from the right, at first very softly. Keep still. Then move the microphone a little to
   the left, and to the right, as the panel says. **Stop** or **Close** ends the tone at once.
4. The curve shows the sound below 500 Hz, and a line says what is wrong, such as "At 63 Hz it is 9 [dB](words.md#db) too loud here".

Tick **Even it out while listening** to turn those peaks down. From then on a button at the bottom says **Room evened out**. Click it to
hear the room as it is. Measure again when you move the speakers or your chair.

A room belongs to the sound output it was measured with. Choose another output or plug in headphones, and it is off: a line says so
once, and the button says **Other output**. Back at the speakers it is on again. If the browser does not recognise your speakers, click
that button and then **These are its speakers: use it here**. In the same panel you can name a room, measure another one and choose
between them.

- Some browsers do not name your outputs. Then switch it off yourself for headphones. **Show my devices** in
  [Preferences: Audio](app) can change that.
- Some computers report one output for the speakers and the headphone socket. Then also switch it off yourself.

- Only what you hear changes. Exports, recordings, [frozen](words.md#freeze) tracks and meters stay as they are, and nothing leaves your computer.
- Up to six bands for each speaker turn peaks down. Notes that vanish stay as they are, because turning them up helps little: move your
  chair or the speakers instead. Above 500 Hz nothing changes.
- A cheap microphone is good enough below 500 Hz. Bluetooth headsets and microphones that remove noise are not.
- This does not replace a treated room. It helps most at the place where you measured.
- It works on all that you hear: the song, previews of files and sounds, the album and the set list.
