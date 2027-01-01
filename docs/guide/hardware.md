# Synths and drum machines on your desk

[First song and guide index](README.md) · [Choose an instrument](instruments.md) · [Recording](recording.md)

## Play a synth or drum machine on your desk

Choose **Hardware synth** in the list of kinds to play a device that is connected over [MIDI](words.md#midi). Your browser asks once
whether Bloodline may use MIDI; choose **Allow MIDI** in the panel if you said no before. Then:

1. Choose the device under **Choose an output** and its **Channel**.
2. Draw or record notes as for any other instrument. [Clips](words.md#clip), [launcher](words.md#launcher) clips, bends, modulation,
   pressure and the notes you play live all go to the device.
3. To pick a sound, set **Program** from 1 to 128. Some devices also need **Bank** (controller 0) and
   **Fine bank** (controller 32). At **None**, Bloodline sends nothing and the device keeps the sound you chose on it.

Bloodline sends the program when you open the song and each time you press Play. If you switched the device on later or
turned its knobs, press **Send now** to send the program and all values of the [track](words.md#track) again.

To choose sounds by name, click **Programs…** beside the output. Type a name for the program that is set, or press
**Open a list…** and choose a text file with one program to a line, such as `5 Electric piano`. A line `Bank 2` or
`Bank 2 32` says in which bank the lines after it are. Then click a name to hear it on the device.

For another sound later in the song, right-click **Program**, choose **Show automation lane** and add a point where it
begins. The device keeps each program until the next point, and gets the new one just before the note.

Up to eight knobs of the device can follow the song. Look up their numbers in its manual, for example 74 for
the cutoff, and set them under **MIDI number**. The slider above then moves the knob, and you can automate it: right-click it and
choose **Show automation lane**. **Name controllers…** gives them names.

The sound comes from the device, so it is late by the time it needs. Raise [**Delay**](words.md#latency) until it is in time with the other
tracks; its notes are then sent that much earlier. If a note hangs, press **End all notes**.

To hear the device through Bloodline, connect it to an input of your [audio interface](words.md#audio-interface), add an audio track, arm it for that
input and turn on [Hear yourself](recording.md).

The song keeps the name of the output. On a computer without it, the panel says so and the rest of the song plays.
Bends reach as far as the device is set to, often two [semitones](words.md#semitone). Try an [arpeggiator](words.md#arpeggiator)
before **Hardware synth** and hold a [chord](words.md#chord). The outgoing notes follow the [effect](words.md#effect).

The sustain pedal sends controller 64. Recorded notes keep their held lengths. To draw a pedal
change, set a controller to 64 and use values of 64 or more for down, less for up. Two tracks
on one channel share the pedal and wheels. Use separate channels for independent control.

## Record a hardware synth

To include the [synth](words.md#synthesiser) in an export, connect its return to your interface and open the input in the
[recording panel](recording.md). Measure the delay there for best timing. Leave that input open.
Keep any audio clips on a separate track.

1. Stop playback and choose **Record the synth** in its panel or **Freeze and flatten › Freeze** in the track menu.
   For several synths sharing a return, choose **Record synths…** in **Export audio**.
2. Choose one input or a [stereo](words.md#stereo) pair. Bloodline remembers this choice. Check the tracks and estimated time,
   then choose **Record**. Only one synth plays at a time, from its first clip with an extra second for [releases](words.md#release).
   **Stop** or **Escape** discards the whole batch.
3. The tracks now play their recordings, with level, [pan](words.md#pan) and [sends](words.md#send) still live. Choose **Export** to write the mix.
   A track named as silent in the export window still needs recording.

A [tempo](words.md#tempo) change makes the old recording inactive. [Freeze](words.md#freeze) again to replace it. Use **Unfreeze** before editing
notes or device settings, then record again. The recording is the raw input, so put effects for it on a group.
To keep a longer release or combine other audio on the same track, record the return by hand on an audio track.

If the delay in the panel of the instrument is an estimate, **Measure delay** plays a quiet test sound.
Make sure the input can hear it. Bloodline remembers the result for this input.

Keep the page in view. If you leave it, **Continue** keeps the complete [bars](words.md#bar) and records again from the
last bar line, or from the beginning of the part if no bar is complete. **Stop** discards the whole batch.
When you choose **Freeze its tracks** for a group, a synth without an open input or a connected MIDI
output stays live. Bloodline names it and freezes the other tracks.

## Play in time with other devices

Bloodline can send the [beat](words.md#beat) to drum machines and other programs as MIDI clock, or follow theirs.

1. Open [Preferences: Sync](app) and click **Turn on**. Allow MIDI if the browser asks.
2. Choose **MIDI clock**. To send the beat, click each output that should get it. If a device sounds early, raise the number beside it
   with **+**. If it sounds late, lower it with **-**. The number is in milliseconds.
3. To follow another device, choose it under **Follow input**. **None** stops that.

## Run with other machines

**MIDI timecode** shares the time with film recorders, light desks and multitrack machines. Open [Preferences: Sync](app) and
click **Turn on**. Only one of the two, clock or timecode, leads at a time.

1. Click **MIDI timecode** and choose the same frames a second as on the other machine. The browser may ask again for permission.
2. In **Song starts at**, write the time that belongs to the beginning of the song, such as `01:00:00:00`.
3. Choose the outputs that get the time, or the input to follow.

- **Sending:** machines get the time while the song plays, and the new place when you stop or jump. If you allow only some MIDI
  messages, they get it only while the song plays. **Ask again** has the browser put its question once more.
- **Following:** the song starts at the right place shortly after the time runs, and waits if the start time has not come yet. The rate
  comes from the other machine. If the song drifts by more than half a frame, it is put right, which you may hear as a tiny skip.
- If frames are missing for a second, the song goes on. After that it stops, and a line says why.
- A [loop](words.md#loop) is off while the song follows, with timecode and with MIDI clock, and comes back afterwards. Click the loop button to go round it
  all the same; that counts until the song follows anew.
- If you unplug the device that the song follows, the song stops and the page says so. Chosen devices stay in the list as **not connected**
  and work again when they are back.
- With **Ruler: Time** in the command search (**Ctrl+K**), the ruler shows timecode instead of minutes and seconds.

The time counts seconds, so changes of tempo do not matter to it. Try it with your machine before you rely on it.

## Use a control surface with motor faders

Control surfaces that speak Mackie Control (such as X-Touch, FaderPort, Platform M, BCF2000 and QCon desks) connect over
MIDI in [Preferences: Controllers](app). Connect to MIDI and check the suggested input and output. You can pick different
ports before you click **Pair**. For a second desk, check the next pair of ports and click **Add**. **Clear** forgets both desks.

- **Eight faders and Main:** faders follow the song and automation, except for any fader you are touching. Touching a
  fader cancels queued motor moves and groups the edit into one undo step when you let go.
  With **Write** on while the song plays, the fader writes its automation from touch to release.
- **Pan and send knobs:** press **Track / Pan** (`0x28`) for pan, or **Send** (`0x29`) to cycle through sends.
- **Mute, solo, record, select, transport and jog wheel** control the active bank of eight tracks. Hidden tracks are
  left out.
- **Banks and two desks:** use the bank buttons to step eight tracks at a time. Two paired desks side by side act as
  sixteen faders and step together by sixteen.
- **Rate limiting:** outgoing motor, lamp, meter and display messages are throttled so a busy mix does not choke MIDI.

This support was built from public protocol descriptions and tested with an in-memory stand-in desk, not physical
hardware. Try your desk carefully before relying on it live.

