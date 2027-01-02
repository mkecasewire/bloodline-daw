# Mixing

[First song and guide index](README.md) · [Instruments](instruments.md) · [Finish a mix](finish.md)

[Loop](time.md) a section where the parts play together. Turn down whichever
part makes the others hard to hear.

## Balance the tracks

![Drag the volume slider to the right of the piano button on the Drums track.](mixing.png)

In the [arrangement](words.md#arrangement), drag the long slider under a [track](words.md#track) name to change its volume.
At **0.0 dB** the level stays the same. All the way left is **Off**.
The short slider [pans](words.md#pan) the sound between speakers. **C** is centre.
**50L** and **50R** are the two extremes. Double-click to reset a slider.

- **M** [mutes](words.md#mute) a track. Click it again to bring the track back.
- **S** [solos](words.md#solo) a track. Solo the bass and drums together to check their balance.
  **Clear solo** brings back the other tracks, leaving muted tracks muted.
- To keep a guide track playing alongside every solo, **Ctrl+click S** on its header, mixer strip or launcher column.
  You can also open the track menu and choose **Send and delay › Always heard with a solo**.
  **S+** marks the track. Click it normally to solo it, or Ctrl+click again to remove the mark.
  On a group the mark includes all its tracks. Muting a track or a group still silences it.
- To lower just one audio [clip](words.md#clip), select its name strip. Click [**Gain**](words.md#gain) in the
  clip panel, type `-6` and press **Enter** to cut 6 [dB](words.md#db).

Press **M** on the keyboard or choose [**Mixer**](words.md#mixer) from the project menu to see
the tracks side by side. Use the wheel to reach more tracks. Drag a [fader](words.md#fader) up
or down, or click the number below it to type a level. You need not hit the handle: the level moves
from where it is, and a click alone changes nothing. Double-click for 0 dB. **Main** controls the
combined mix. Click **Arrangement** to go back.

A meter is filled up to the average level of the last moments: green, yellow from −6 dB, red above 0 dB. The line in it stays at a
[peak](words.md#peak) for two seconds and then falls. The number below the meter says how high the highest peak was, and the thin
bar under it how much room is left up to 0 dB. If it got too loud, a red mark stays at the top, in a wide strip with how many dB it
was over. Lower the level, and click the mark to clear it. Click the number of any strip to reset the peaks and marks of all, and play the
passage again.

You can change levels while listening. To keep those moves, click **Write** at the top of
the mixer, or draw them in a lane. See [Automation](automation.md).

Select several tracks with **Shift-click**, **Ctrl-click**, or **Shift+Left** and **Shift+Right** in the mixer.
Dragging a volume, pan, [send](words.md#send) or header moves all of them together, keeping their distances even if one hits an end.
A slider that starts at silence moves only those that are silent too. Dragged headers end up side by side.
Hold **Alt** to move one alone. Press **●** to arm all chosen tracks that have a free input, and no others. Choose
**Send and delay › Even spread** (or search **Even spread**) to fan their pans from left to right.

## See more of the mixer

- **Narrow** at the top makes all strips narrow, so that about 40 fit on a wide screen. To change just one, click
  the number in its title, or **↔** when it is narrow. Point at anything in a narrow strip to read its full name.
  A narrow strip has no **●** button. Above a send it shows the beginning of the name of the return, or the level if you never named it.
- Click the triangle of a group to hide its tracks, here and in the arrangement.
- **Show** chooses what the strips show: [**Effects**](words.md#effect), **Effects on notes**, **Sends** and **Track delay**. What you leave out gives its
  room to the faders, and still sounds. These choices last until you close the page.

Drop audio files on the strip of a track to add them at the start marker, or where the song is playing. On a group, they become a new track
in it. A return and **Main** take no clips: the files go to the project audio, and the line at the bottom says so.

## Control several tracks together

Choose **Group** in a track menu. The new group sits above its members.
In the mixer, **+ Group** groups the selected tracks. Use the group’s volume,
mute and effects to change them together.

- Drag a track header onto a group or one of its members to join it.
  In the mixer, click the **To** button and pick a group or **Main**.
  A group can feed another group.
- Click the triangle to fold or open a group. Hidden tracks still play.
- **Duplicate** copies a group with its tracks. **Ungroup** keeps the tracks.
  If you choose **Delete**, use **Delete all** only to remove the contents too.

## Make a voice sound like a bad connection

On the track, choose **Add effect** › **Split, buses and more** › **Bad line**. Try **Tiny voice message**
for a thin, watery voice. In **Tiny file**, turn up **Damage** to lose more detail in quieter bands.

- **Bad call** evens out the voice and cuts out short pieces. **Gaps** sets how often that happens and
  **Length** sets how long each break lasts. **Fill** can repeat the last 20 milliseconds or leave silence.
- **Radio** puts the voice in the centre. Turn up **Static** to hear the hiss between words and a click
  when the speaker stops.

Lower **Mix** to keep the words clear. At zero you hear the original recording.

## Share one reverb

1. In the mixer, choose **+ Return**. In the arrangement, use **Return**
   below the tracks. Open the return’s effects and choose **+ Add**, then
   [**Reverb**](words.md#reverb). Set **Mix** to 100% so only the room sound comes back.
2. On a track or group, drag the send slider for that return. You can also use
   **Send and delay › Send to…** in the track menu. Start low. The send follows the track fader,
   so turning down the track also reduces what reaches the reverb. Click the
   send's level and choose **Before the fader** to keep it as it is, even with
   the fader all the way down. **Mute** still silences it.
3. Adjust the return fader to change how much reverb reaches Main.
   Returns have **Mute** in the mixer and go straight to Main. A return can
   also send to another return, such as an echo into a reverb. One that would
   come back to itself is refused, and the line at the bottom says why.

Click **Off** to enable a send at 0 dB. In the full mixer, click its level
for **Type its level**, **Reset to 0 dB** or **Remove**. In the small send
panel, clicking an active send’s level removes it. Deleting a return removes
its sends. When an effects panel leaves little room, click **Sends…** or the send count on the strip.
Right-click **Main** in the arrangement to open the volume slider’s menu.

## Let the kick duck the bass (sidechain)

There are two ways to turn a part down whenever the kick hits, so that both stay clear.

- **Follow the kick.** Open the **Effects** panel of the bass, add a [**Compressor**](words.md#compressor) and choose the kick’s track
  under [**Sidechain**](words.md#sidechain), at the top right of the panel. Lower [**Threshold**](words.md#threshold) until the bass dips with every kick, and set how fast it comes back with
  [**Release**](words.md#release). This works for a voice over music too: put the compressor on the music and follow the voice.
  The kick still ducks the bass while it is muted. If the drums are one recording, lower **Sidechain high cut** to about
  120 [Hz](words.md#hz) so that only the kick counts. **Listen to sidechain** plays what the compressor follows. Turn it off afterwards.
  With **No track** the compressor goes by the sound of its own track. A [plugin](words.md#plugin) with a second input has the
  [same field](plugins.md).
- **Duck to the beat.** Add this effect to turn a track down on every [beat](words.md#beat) of the song, without a kick track. **Depth**
  is how far down it goes. **Hold** and **Recover** shape the way back, and **Every** changes how often it ducks.

If the kick or the bass still lacks weight on large speakers, add **Deep end** to it, which puts a low tone underneath. Small speakers do not play that tone, so check it in
the spectrum of **Meters** and keep it modest. See [Each effect in detail](each-effect.md).

A track that gets sound from the bass, such as a group the bass is in, is not in the list, because the sound would go
round in a circle.

## Make a first balance

When all faders stand anywhere, for example after an import, choose **Finish and share › First balance…** in the project
menu. Bloodline listens to the whole song and to each track, guesses what each track is and proposes a volume for it. It is a
place to start from, not a mix.

1. Check the word beside each track, such as **Kick** or **Voice**. If it is wrong, change it with **−** and **+**. The guess comes
   from the name of the track, then from its instrument, then from its sound. A voice, a guitar or keys without a name
   often count as **Other**.
2. Click **Leave** for each track that is finished and must stay as it is.
3. Press **Play** and switch between **Before** and **After**. Both play about equally loud, so that you compare the balance and not
   the loudness.
4. Set **How much** of the proposal you want, and click **Apply**. **Undo** takes all of it back in one step. **Cancel** changes nothing.

Besides the volumes, two similar tracks in the middle, such as two guitars, can go a little to the left and right. A voice, a
guitar, a snare or a pad gets an equaliser with a low cut if there is something below that it does not need. Main goes down if its peaks would
come above −6 dB. **(most)** beside a volume says that the fader cannot go far enough.

A volume that moves by itself, by [automation](words.md#automation), a motion or a macro, stays as it is, and the other tracks fit to it. Groups
and returns also stay as they are, but tracks inside a group take part. **Leave** counts until you open another song or the page again.

## Place the tracks in a room

Choose **Send and delay › Tracks in a room…** in the menu of any track. Every track is a round mark in its colour. Left and right is
its pan, the back of the room is quiet and the front is loud. Marks glow with the sound while the song plays.

- Drag a mark or its name to change both. Hold **Shift** to change only one. **Ctrl-click** marks to move several together.
- Marks at the same place keep names of their own around them, so you can take any of them. Clicking a mark again chooses the
  next one below it.
- A track with a **Stereo tool** has a line through its mark. Drag the square at its right end to set the width.
- With the keyboard, press **Tab** to reach a name and move it with the arrow keys, in small steps with **Shift**.
- **auto** beside a name means that [automation](automation.md) or a macro sets the pan or the volume. The mark shows where it is
  now, and a drag leaves that value alone. The room writes no automation.
- **Far away adds reverb** needs a return with a reverb, as in **Share one reverb** above. While it is on, moving a track also sets its send to
  that return: off at 0 dB and in front of it, and more the further back you put it. This replaces a level you set by hand.

Each drag is one step for undo. **Space** and **Ctrl+Z** work while the room is open.

## One fader for tracks that lie apart

Tracks can move together without being in a group. Select them with **Ctrl-click** and choose
**Send and delay › Link to a fader…** in a track menu. Type a name. A narrow strip at the right of the mixer turns all of them up or down by the same number of dB.

- The tracks' own faders stay where they are. A thin line on each shows where it is with the link, and the number beside it
  how much the link adds. A track may belong to several links, which add up.
- **M** and **S** on the strip mute or solo all its tracks. Their own buttons stay as they are.
- Click the name to rename or colour the fader, add or take out the selected tracks, open its [automation](automation.md)
  or assign it to a controller. The number below the name selects its tracks.
- **Delete, keep the levels** moves what the fader did to the tracks. **Delete** brings the tracks back to their own levels.

No sound runs through this fader, so it has no effects and no meter. Use a group for those.

## Mix with knobs and faders

A [MIDI](words.md#midi) controller with knobs, faders or buttons can move the mix.

1. Open [Preferences: Controllers](app) and click **Connect**. Allow MIDI if the browser asks.
2. Right-click a volume, a pan, a cell of the [launcher](words.md#launcher), **Capture** or **Play**, and choose **Assign to a controller**.
3. Move the knob or press the button you want to use. **Esc** cancels.

**Assigned controls** in the preferences lists them all, and **Remove** forgets one. For knobs that follow whatever
is open, see [Turn the sound with your knobs](playing.md).

For a desk that speaks Mackie Control, pick its input and its output under **Mackie Control desk** and click **Pair**. The faders set
the volumes of eight tracks and Main, the knobs above them the pans, and its buttons arm, solo, mute and select. Two buttons
go to the eight tracks before or after. **Clear** undoes the pairing.

## Move a track a little earlier or later

Choose **Send and delay › Track delay…** in the menu of a track, group or return. Type
milliseconds or use the buttons, from −200 to 200. Below 0 it is heard earlier:
all other tracks wait for it. Exports, single tracks and [frozen](words.md#freeze) tracks have
the same timing. The mixer shows a [delay](words.md#delay) beside where the track goes.

Your microphone does not wait for these delays. An instrument that you play
by hand does wait when another track is earlier, so set delays after recording.

## Keep and compare mixes

Before you try something else, keep the mix you have. Press **Mixes** at the top of the mixer, or press Ctrl+K and type "mixes".
**Keep this mix** stores the volume, pan, mute, sends, effects and macros of all tracks, groups, returns and Main under a name. A song
keeps up to 16.

Click a name to have that mix back, also while the song plays. **Undo** takes it back. Clips, notes, instruments, automation, solo
and track delay are not part of a mix and stay as they are. A setting that automation moves keeps following it.

- **Everything** or **Only volumes**, and **All tracks** or **Selected tracks**, choose what you take over from the mix you click.
- A track that came after the mix was kept stays as it is, and one that was deleted stays away. The line at the bottom names both.
- A frozen track has its effects in its audio, so only its volume, pan, mute and sends change.

**Compare** puts the song now on **A** and that mix on **B**. Choose another mix for either side, press **A** or **B** to hear it
without a gap, and read what differs, the largest first. Bloodline first measures up to 30 seconds from the playhead, or the
[loop](words.md#loop), and turns the louder one down if **Equally loud** is on, because louder often seems better. What you compare is not kept: press **Stop** and click the
name if you want it. Any other change ends comparing too, and your song is as before.

**Export each as WAV** writes the whole song once for every mix, in one ZIP.

## Freeze a track

A long chain of effects makes the computer work hard. Open the track menu and choose
**Freeze and flatten › Freeze** to play finished audio instead. Volume, pan, **M**, **S** and sends still work.
The clips, the instrument and the effects are locked until you choose **Unfreeze**, which
brings all of them back. A group menu has **Freeze its tracks**.

After a [tempo](words.md#tempo) change a frozen track plays its clips and effects again and stays locked.
Choose **Freeze again**, or go back to the old tempo. The same goes for a bass that ducks
under the kick: once you change the kick, the frozen bass plays live until you freeze it again.

A track with clips in the launcher can be frozen too. Only its clips in the song become audio. You can still launch
and change the clips in the launcher: the track plays live with its instrument and effects from the launch until you press **Back**.

**Freeze and flatten › Flatten to audio** in the menu of a frozen track replaces its clips and effects with the
audio for good. If it has clips in the launcher, these stay there with the instrument and effects, and the audio goes to a new
track below. Bloodline asks before it does that. To do this with some clips only, select them, open the clip menu and choose
**Edit › Bounce in place**. **Undo** takes back each of these.

## Throw

**Throw** (under **More**) is an echo and a room that hear nothing until you throw something in. The tail always rings out, and
**Duck** keeps it down while the voice sings on. There are five ways to throw:

- **A word:** drag across it in the clip, press **Ctrl+K** and choose **Throw the selected words**. Bloodline draws the automation
  of **Throw**, and adds the effect if the track has none.
- **By hand:** hold **Hold to throw** in the panel, or the key **X**. With **Write** on, what you do is written while the song plays.
- **With a pad:** right-click **Play**, choose **Throw while held** and press the pad.
- **With notes:** choose a track under **Notes from**. The sound is thrown while a note of that track sounds.
- **By itself:** throws the end of each phrase that is followed by a pause longer than **Pause**, at most once in every **Wait**.

At a **Mix** of 0 % the sound passes unchanged.
