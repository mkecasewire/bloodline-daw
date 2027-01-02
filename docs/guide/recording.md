# Record notes and sound

[First song and guide index](README.md) · [Play an instrument](playing.md) · [Time and tempo](time.md) · [Sound problems](sound.md)

Play over your song and keep what you played: sound from microphones or line inputs on audio
[tracks](words.md#track), notes on an instrument track, or both at once. Several audio tracks can record together,
each from its own input.

## Choose the inputs

1. Click **Audio track** under the tracks on the right, or use an existing track.
   Click **●**, the record mark on the track or on its [mixer](words.md#mixer) strip, to arm it. Allow microphone access when the browser asks.
2. Click the device name at the bottom left to choose a microphone or an interface. Above it you
   see how many inputs the browser offers.
3. To record several things at once, hold **Ctrl** (**Cmd** on a Mac) and click **●** on each further track.
   Each new one takes the next free input. To change it, click **Input 1** beside the track's name. Choose a single input for a microphone or a guitar, and a pair such
   as **Inputs 1 + 2** for something in [stereo](words.md#stereo).
4. Play the loudest part and watch the meter of each track. If one says **Too loud**, turn down that
   input on your device. The track volume changes playback, not the recording.

![Click Audio track beside the plus sign below the last track.](recording.png)

**●** without Ctrl arms only that track and lets go of the others, so a second voice does not record over the first.
The line at the bottom names the tracks that were let go. Each remembers its input for the next time. With several
tracks selected, **●** on one of them arms them all and lets go of the rest. Click **●** again to leave a track out. While you
record, nothing can be armed or let go. Groups and returns have no **●** button. If the device won't open, check the
browser's microphone permission, close other apps using it and click **Try again**.

## Talk to the band

Choose the singer's headphones under [Second output…](app). Open [Talk to the band…](app), choose a separate microphone
and hold **Hold to talk** or **Shift+F8**. The key also works after you close the window. A red light shows when the
band can hear you, even in the large stage view. This does not work while an ASIO driver plays. Your voice goes only to the second output. The music there drops by
12 dB and returns to its old level when you let go, leave the window or reach five minutes.

Recording turns Talk off unless you tick **Allow Talk during recording**. Even then you need a different microphone
from the one armed for recording. Choose **Off** to stop using the key. These choices last until you reload the page.

## Check the microphone

Arm the audio track you want to use and click **Check microphone** under the device name.
With several tracks armed, select the one to check. Put on headphones and click **Start 10 seconds**.
Stay quiet for four seconds while three soft sounds check for leaks. When the message changes,
sing or play as loudly as you will during the take.

Read the advice and try again after changing the input or its [gain](words.md#gain). If only one side of a pair has sound,
record that side in [mono](words.md#mono). For a voice with a low hum, try **Cut below 80 Hz on the armed track**.
It adds an equaliser that you can undo. It leaves the recording itself alone.

**Listen once** plays the check back. The check stays on this computer and is discarded after playback,
when you start another check or when you close the window. The input stays open while the track is armed.

## Record through a sound driver on Windows

With an ASIO driver selected in **Preferences**, allow inputs in the companion window. If you declined, allow them
there and reopen the driver. Click the input beside each armed track to choose a channel by name or a stereo pair.
Bloodline can record up to 32 inputs together. Use **Hear yourself** with headphones to listen through the track effects.

The driver reports both input and output delay. Bloodline includes the extra time set aside for the sound to travel
to the companion and back, so you can skip **Measure delay**. You can still move a clip by hand. Your browser
input keeps its own measurement. If the computer stood still for so long that inputs were lost, the recording has
silence there and a mark on exactly that place. What follows is in time. With an older companion, check the marked area.

ASIO is a trademark of Steinberg Media Technologies GmbH.

## If inputs are missing

Your interface has eight inputs and Bloodline shows two? A web page only gets the inputs that the browser passes on.
Click **Are inputs missing?** for the same advice in the app.

- **Chrome and Edge** pass on two at most.
- **Firefox** passes on what Windows, macOS or Linux gives it, which is often two as well. On Windows, look in the
  device's sound settings, or in the program that came with it, for a recording format with more channels. Then
  close the input and open it again.
- Some interfaces appear in the list of devices once for each pair of inputs. Choose the pair you need.
- Otherwise record two inputs at a time, one take after another, on different tracks.

Only one device can be open at a time. If a track is set to an input that the browser does not offer, the
recording does not start and a message says which one.

## Record sound

1. Click the numbered ruler where the take should start. Check the position after
   **Ready to record at**. Choose a [**Count-in**](words.md#count-in): **Off**, **1 bar** or **2 bars**. With **Off**, recording and
   song start as soon as you click.
2. Click **Start recording** or the round **Record** button at the top. Listen for
   the count, even if the [metronome](words.md#metronome) is off. Press **Esc** during the count to cancel.
3. Play when the count ends. Keep this tab in view. Press **Space** or click
   **Stop recording** to finish. Wait for the new [clips](words.md#clip) to appear, one on each armed track and with its name.
4. Click each **●** again to release the input. **Close panel** only hides the controls. To see them again, press
   **Ctrl+K** and choose **Show the recording panel**.

With the [loop](words.md#loop) off, or the start marker behind it, the song plays straight on. Existing clips
on the armed tracks stay quiet. The new clips replace the part they cover, and all begin at the same
moment. **Undo** restores the previous [arrangement](words.md#arrangement) in one step.

Long takes with many inputs need memory: eight inputs for ten minutes take about 2 GB while you record and
finish. In the browser's storage they take 1 GB, and twice that for a moment while the song is saved.

If the computer was too busy and sound is missing, the clip is marked red at each gap. Right-click it and choose
**Takes › Next gap in the recording** to go from one to the next, and listen there. [Go to the previous gap in the recordings](app)
goes back. Close other busy tabs or apps and record another take if it can be heard. The marks stay in saved songs and backups, including
recordings in the [launcher](words.md#launcher) and rescued takes. Look for red marks on the large waveform. Choose **Edit audio › Repair gaps**
(or **Sound › Repair gaps** for a cell). The tool blends nearby sound across gaps up to 30 ms and fades the edges of
longer gaps. **Undo** restores the original recording and its marks.

If the browser crashes or the page is reloaded while you record sound, the recording comes
back when you open Bloodline again, each input on a new track. The last few seconds can be missing.

If the input is unplugged while you record, the recording ends and what you have stays. If the input falls silent but is
not reported as gone, a message tells you after two seconds, and the recording goes on.

While a recording runs and is being stored, it needs its space in the browser twice. If there is not enough, a message says so.
Keep the window open, choose **Make space…**, and the recording is stored with the song at the next change. Until then it comes back
each time you open the song, even if you record something else meanwhile. What came after the browser was full is gone when you close the window.

## Record hands-free

Alone with an instrument? Let Bloodline listen and begin by itself. This is for sound that need not go with the song, which
stays silent meanwhile.

1. Press **●** on an audio track. Right-click the **Record** button and choose **Wait for sound…**, or click it in the Recording panel.
2. Look at the meter while you are quiet and while you play, and drag the **mark** between the two.
3. Choose **End after quiet**: 2 to 10 seconds, or **Never** to end with **Stop**.
4. Click **Start waiting** and go to the microphone. The window says **WAITING** or **RECORDING** in letters you can read from
   across the room.

Each piece begins half a second before its sound, so nothing is cut off. A click or a knock alone starts nothing. Play as many pieces
as you like, then press **Space** or **Stop**.

- **Clips one after the other** puts each piece on the armed tracks at the next [bar](words.md#bar) line, from the start marker on. As with every
  recording, they take the place of what is there.
- **Takes of one place** makes takes of all pieces when you stop. The last one plays.
- You can move the mark while it waits. If it never ends, the room is louder than the mark: drag it to the right.
- Every piece is stored as soon as it ends. After a crash, the one you were recording comes back too.
- Closing the window does not end the waiting. The line at the bottom says what happens.
- Notes are not recorded meanwhile, also on an armed instrument track. **Keep what I just played** puts them on their tracks afterwards.

## Record the song itself

A track can record what the song plays, for example to keep a wild turn at the knobs or to make a new [sample](words.md#sample) from it.

1. Press **●** on an audio track. In the Recording panel click its input, for example **Input 1**.
2. Under **From the song** choose **Main**, a group, a return or another track. No microphone is needed for it. If your browser asked for
   one, you can refuse.
3. Record as usual. Everything you hear of that source is in it: instruments you play, clips you launch and knobs you turn.

- The recording lies exactly where you heard it, and sounds the same as the original.
- Click the input again to choose **Before volume** or **After volume**. After volume, a [muted](words.md#mute) track is silent.
- The track that records is silent meanwhile, so nothing goes round. The metronome is not recorded.
- To hear the recording alone afterwards, mute what it was made from. Otherwise you hear both.

Turn on **Start with the first sound** to record without starting the song. Click **Start recording**, then play a key or launch a clip:
the take begins with the first sound and goes to the start marker. This is off while you also record notes.

Microphones and the song can be recorded in the same take, on different tracks.

## Record several takes

1. Set the **loop** around the part and turn it on.
2. Press **Record**. The recording starts where the loop starts, and goes round until you stop it. If the start marker
   is behind the loop, it starts there and does not go round. The Recording panel says where it will begin.
3. Each armed track gets one clip as long as the loop. It plays the last take that you finished.

To hear another take, close the Recording panel, select the clip and press **−** and **+** beside the take at the bottom left.

## Repair one line

Sing one bad line again without touching the rest. The song starts a little earlier, you hear what is on the track, and your
new recording takes over only in the part you selected. It works for sound and for notes.

1. Arm the track with **●**. In the Recording panel, turn on **Only the selection**.
2. Drag across the lanes to select the part. Two red marks in the ruler show where the recording begins and ends.
3. Choose a **Lead-in** of 1 to 4 bars. If the song has not that many bars before the part, a count-in takes the place of those missing.
4. Press **Record** and sing along. After the second mark the old recording goes on. Press **Space** when you are done.

- With the **loop** on, the song goes back to the lead-in after the part, and each round is a take to choose from. The
  loop you have set stays as it is.
- The new clip is blended into the old one at both ends. A little more than the part was recorded, so you can drag the edges.
- Not happy? Press **Record** again: the marks stay until you select something else. **Undo** brings the old line back in one step.
- Stop during the lead-in and nothing changes. Stop in the middle, and the old recording goes on from there.
- What you play or sing along during the lead-in is not kept in the clip.

Turn **Only the selection** off to record from the start marker again. The command search has it too.

## Record into the launcher

With the launcher open, **Record** writes into its cells instead of the song, and each recording goes on as a loop. See
[Launching loops](launcher.md).

## Build one good take

Pick the best part of each take and let them play as one.

1. After the recording, click **Show 5 takes** in the Recording panel. With the panel closed, select the clip and click **Take 5 of 5**
   at the bottom left, or right-click it and choose **Takes › Show takes**.
   Each take gets a lane below the track. What plays is bright, the rest is pale.
2. Drag over a part of a lane. This take now plays there. Bloodline cuts the clip and adds a short [crossfade](words.md#crossfade), so
   that you hear no click.
3. Drag the edge between two parts to move it, best in a lane that plays beside it. Hold **Alt** to ignore the [grid](words.md#grid).
4. Click a part to select it and press **Ctrl+Up** or **Ctrl+Down** to go through its takes. Double-click a lane to play its
   take in the whole part.

**Listen** beside a lane plays that take from start to end, in time with the song. Click it again, or stop the song, to
go back to your choice. It changes nothing in your song and is never part of an export.

Neighbouring parts with the same take become one again when you next drag over the lanes. **Undo** takes back one drag at a time.
A note that crosses an edge ends there, and a note that began before the part is not played.

## Mark the good places

After eight rounds nobody remembers which take had the good second verse. Mark it while you hear it.

- Press **Y** for good or **N** for bad while a take plays. The bar at the playhead gets a strip in the lane: green at the top edge for good, red at
  the bottom edge for bad. The same key again takes it away.
- This works while you **Listen** to a take, while the song plays, and while you record round a loop. With the song stopped, the keys mark
  the selected part.
- Marks belong to the sound. They stay in their place when you split or move the clip, and are saved with the song.

Then choose **Takes › Use the best** in the clip's right-click menu. The good places play, the bad ones give way to another take, and
the rest stays as it is. Each new cut goes to the quietest place within a [beat](words.md#beat). One **Undo** takes it all back, and you can still change
every part by hand.

## Name, sort, hide and delete takes

Choose **Takes › Names, order and cuts** in the right-click menu.

- Click a name to change it. The arrows move a take up or down, and **Best first** sorts by what you marked.
- **Hide** takes the lane of a take away. **Show** brings it back.
- **Delete** removes a take for good, and **Delete hidden** all hidden ones at once. A take that plays in the song stays until you choose
  another one there. What stays becomes a new, shorter recording. **Undo** still needs the old one, so save the song, open it again and choose
  **Remove unused audio files…** in the command search to free its space. On tracks that are [edited together](arrangement.md) the take
  goes from all of them, as one step to undo. If it plays on one of them, or their takes do not match, nothing is deleted.
- **Blend at its start** and **Blend at its end** set how long the cut between the selected part and the next one blends: from no blend to
  300 milliseconds. A new cut has 10.

**Correct pitch…**, **Clean up…** and **Cut out pauses…** work on all parts of a take at once, also when only one of them is selected. The
panel shows and plays the part under the start marker, or the first one. After **Apply** you can still choose other takes: the first two
tools change all takes of the recording, so each one sounds corrected or clean. They need longer than for one short clip.

You can also select several clips, on one track or on many. All get the same settings, and one **Undo** takes it back. If **Clean up…**
finds nothing to repair in one of the recordings, for example no hum, its clips stay as they are, the others are done, and the message names
those left out. If the work on a recording fails, nothing changes and the message names the clip. Notes that you move by hand and a
place that you mark for the noise count only for the recording that the panel shows. Linked copies that you did not select stay as they are.

Other tools work on one recording at a time. To use them on a take of several parts, select the parts and choose **Edit › Bounce in
place** in the right-click menu first.

When you are happy, right-click the clip and choose **Takes › Keep only what plays**. The lanes go and the parts stay as ordinary
clips. The recording stays in the project, so you can still pull out their edges, as far as their own take goes.

## Hear yourself while you play

Click **Hear yourself** in the Recording panel to hear every armed track's input through the [effects](words.md#effect), level and [pan](words.md#pan) of that track.

- **Use headphones.** Through speakers, a microphone hears itself and howls. That is why this is off until you
  switch it on, and off again whenever an input is opened. If your [audio interface](words.md#audio-interface) already plays the input to you,
  turn that off or leave this off, or you hear yourself twice.
- The recording stays without effects, so you can change them later.
- The panel shows how late you hear yourself. With browser audio it uses an estimate until you use **Measure delay**.
- Some effects, such as **Pitch and harmony** or **Noise remover**, add a [delay](words.md#latency) that you can feel, wherever in the song they are. The
  panel names them, and **Leave out** plays the song without them while you hear yourself. Exports always have them.
- [**Distortion**](words.md#distortion), **Saturator**, **Clipper** and [**Limiter**](words.md#limiter) are so quick that they stay: you hear your guitar through them. Only
  if several of them add up to more than 5 milliseconds on one way through the song, the longest go, and the panel names those too.
- You don't hear a track that is muted, or while another one is [soloed](words.md#solo).

## Record what you play

1. Press **●** on a track with an instrument. The Recording panel opens at the bottom.
2. Click **Play with the computer keys**, or use your [MIDI keyboard](playing.md).
3. Click the ruler where the part should start, then press the **Record** button at the top.
4. After the count-in, play. The notes appear on the track. Press **Record** or **Space** to stop.

You get a note clip that you can [edit](notes.md). It ends on a bar line, or where the next clip begins.
It replaces what the track had there. One undo takes the whole recording back.

- Notes land where you heard them, so a slow sound output does not make them late.
- A note played just before the start belongs to the first beat. Keys you still hold end with the recording.
- Turn on **On the grid** before you record to move the start of each note to the nearest grid line. While **Grid** says
  **Adaptive** or **Off**, that is the nearest sixteenth.

The sustain pedal and the [pitch](words.md#pitch) and modulation wheels are recorded too. While the computer keys play notes, use the buttons
instead of shortcuts; **Esc** gives the shortcuts back.

## Add notes round by round

Build a beat kick first, then snare, then hats, all in one clip.

1. Press **●** on the instrument track and choose **Add to the clip** beside the armed button.
2. Set the **loop** around the part, turn it on and press **Record**.
3. Play the kick in the first round and the snare in the next. You hear each round again in the ones that follow.

- What you play over a clip joins its notes, the pedal and the wheels too. Where there is no clip, you get a new one in the gap.
  Without the loop, notes join the clips that the song passes.
- A wheel that you move replaces its old movement from there until it is back at rest, or until the round ends.
- **Ctrl+Z** while you record takes back the last round. Press it again for the one before. After you stop, one undo takes back the
  whole recording.
- To take out a wrong note, hold its key and press **Delete** while you record. All notes of that key go as the song passes them. The button
  **Erase the keys I hold** does the same without the second hand.
- If you edit the clip while you record, your edit stays and the new notes join it.
- If the browser crashes, the notes come back into the clip, without those you had taken back or erased.
- Plugin instruments and hardware [synths](words.md#synthesiser) play each round again too. While you record, a plugin instrument leaves out the wheel movements
  that are already in the clip, as you hold the wheels. You hear them after you stop.

Choose **New clip** to record as before.

## Keep what you just played

You played something good, but nothing was recording? Press **Shift+R**, or click **Keep what I just played** in the
Recording panel or beside the piano keys. The command search has it too. Bloodline remembers the notes of the last five minutes for each track,
until you close or reload the page. It remembers notes only, not sound from a microphone.

- If the song was playing, the notes land where you heard them. If it went round a loop, the clip plays the last round,
  and the rounds before it are takes to choose from.
- If the song was stopped, the clip begins at the start marker. A pause of more than ten seconds begins a new clip.
- In a song without any clips Bloodline can offer the [tempo](words.md#tempo) you played at, if it hears a clear beat. Nothing changes until you choose it.
- If a clip is in the way, Bloodline asks before it replaces that part. One undo takes the notes back out.
- Press it again for what you played before that. Notes that are in a recording are not kept twice.

## Both at once

Arm one instrument track and any number of audio tracks, with **Ctrl+click** on **●** from the second one on. **Record** then writes a clip on each of them, and one undo
takes back all of them. For several instrument tracks at once, each with a player, see [Play an instrument](playing.md).

## Line up two microphones

Select the recordings of the same moment and choose [Line up](app). They move to where they fit the first. If one would have to
begin before the song, nothing moves, and **Move the song back by 1 bar** makes room for it and lines up. One **Undo** takes back both.

## If the recording lands late

Stop playback and leave the input open. Click **Measure delay** with the microphone
near a speaker so it can hear the short test sound. Bloodline uses the measured delay
to move future recordings earlier. It remembers the measurement for that input in this
browser. If it cannot hear the test, try again in a quiet room. Without a measurement
Bloodline uses the browser's estimate.

In Firefox on Linux that estimate leaves out most of the way through the computer, so measure once. If the computer is too busy
for a moment while you record there, what follows can land up to 0.2 seconds late: split the clip at the red mark and move the rest,
or record again. Your next recording is in time.

## Tune before recording

Choose **Play and write › Tuner** from the project menu and allow microphone access. Play one
steady note. **Chromatic** finds the nearest note. Pick Guitar, Bass, Ukulele,
Violin or Drop D to see the nearest open string instead. If the display says
**Flat**, tune up. For **Sharp**, tune down. Aim for **In tune**.

Leave **A4 (Hz)** at 440 unless you need another reference. You can set it
between 400 and 480. The browser remembers the tuning and reference.
**Close** releases the tuner's microphone. Tuning does not record a clip.
