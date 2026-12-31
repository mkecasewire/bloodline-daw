# Mixing

[First song and guide index](README.md) · [Instruments](instruments.md) · [Finish a mix](finish.md)

[Loop](time.md) a section where the parts play together. Turn down whichever
part makes the others hard to hear.

## Balance the tracks

![Drag the volume slider to the right of the piano button on the Drums track.](mixing.png)

In the arrangement, drag the long slider under a track name to change its volume.
At **0.0 dB** the level stays the same. All the way left is **Off**.
The short slider pans the sound between speakers. **C** is centre.
**50L** and **50R** are the two extremes. Double-click to reset a slider.

- **M** mutes a track. Click it again to bring the track back.
- **S** solos a track. Solo the bass and drums together to check their balance.
  **Clear solo** brings back the other tracks, leaving muted tracks muted.
- To lower just one audio clip, select its name strip. Click **Gain** in the
  clip panel, type `-6` and press **Enter** to cut 6 dB.

Press **M** on the keyboard or choose **Mixer** from the project menu to see
the tracks side by side. Use the wheel to reach more tracks. Drag a fader up
or down, or click the number below it to type a level. **Main** controls the
combined mix. Click **Arrangement** to go back.

The line in a meter stays at the highest peak, and the number above the fader
says how high that was. If a meter hits red, lower the level. Click the number of any
strip to reset the peaks of all, and play the passage again.

You can change levels while listening. To keep those moves, click **Write** at the top of
the mixer, or draw them in a lane. See [Automation](automation.md).

Select several tracks with **Shift-click**, **Ctrl-click**, or **Shift+Left** and **Shift+Right** in the mixer.
Dragging a volume, pan, send or header moves all of them together, keeping their distances even if one hits an end.
A slider that starts at silence moves only those that are silent too. Dragged headers end up side by side.
Hold **Alt** to move one alone. Press **R** to arm all chosen tracks that have a free input, and no others. Choose
**Send and delay › Even spread** (or search **Even spread**) to fan their pans from left to right.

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
- **Far away adds reverb** needs a return with a reverb, as in **Share one reverb** below. While it is on, moving a track also sets its send to
  that return: off at 0 dB and in front of it, and more the further back you put it. This replaces a level you set by hand.

Each drag is one step for undo. **Space** and **Ctrl+Z** work while the room is open.

## See more of the mixer

- **Narrow** at the top makes all strips narrow, so that about 40 fit on a wide screen. To change just one, click
  the number in its title, or **↔** when it is narrow. Point at anything in a narrow strip to read its full name.
  A narrow strip has no **R** button. Above a send it shows the beginning of the name of the return, or the level if you never named it.
- Click the triangle of a group to hide its tracks, here and in the arrangement.
- **Show** chooses what the strips show: **Effects**, **Effects on notes**, **Sends** and **Track delay**. What you leave out gives its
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

## Share one reverb

1. In the mixer, choose **+ Return**. In the arrangement, use **Return**
   below the tracks. Open the return’s effects and choose **+ Add**, then
   **Reverb**. Set **Mix** to 100% so only the room sound comes back.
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
its sends. In a short window, open the sends with the button showing their count.

## Move a track a little earlier or later

Choose **Send and delay › Track delay…** in the menu of a track, group or return. Type
milliseconds or use the buttons, from −200 to 200. Below 0 it is heard earlier:
all other tracks wait for it. Exports, single tracks and frozen tracks have
the same timing. The mixer shows a delay beside where the track goes.

Your microphone does not wait for these delays. An instrument that you play
by hand does wait when another track is earlier, so set delays after recording.

## Keep a voice at one level

A singer moves, and some words disappear while others jump out. **Even out…** rides the level for you, phrase by phrase, and
sounds less squeezed than a hard compressor.

1. Select the clips of the voice and choose **Even out…** under **Sound** in the right-click menu. For all clips of a track use
   the same entry in the track menu.
2. The new line shows over the clips. Slide until it looks right: **Closeness** is how much of the difference goes away,
   **New level every** is how long a part of a long phrase may be, and **At most** limits every step.
3. Click **Apply**. **Ctrl+Z** takes it all back in one step.

It listens to whole phrases, not to single syllables. Pauses, breaths and noise between phrases are never raised. The panel says
how far the phrases are apart now and after. A line can raise a phrase by 6 dB and no more.

**Above the other tracks** plays the song through silently and holds the voice at one distance from the rest, so that it grows with
the chorus. It starts with the distance the voice usually has.

If a clip already has a [level line](arrangement.md), choose **Replace the line** or **Keep it, add this**. What comes out is an
ordinary level line: drag its points to change it. A line holds 32 points, so a long take is cut in some of its pauses. You
hear no difference there.

Put compressors and other effects after it as usual: they get an even voice and have less to do.

**Even out…** needs a finished recording. For a microphone that you hear live, a stream or a whole group of voices, add the effect
**Steady level** from **Loudness**. It listens to the last half second and moves the volume slowly, up and down.

- **Goal** is the loudness it aims for: about -20 LUFS for a voice in a song, -16 for a stream. **Raise at most** and **Lower at most**
  set how far it may go.
- What is quieter than **Pauses below** leaves the volume where it is, so breath and the room do not come up. If they do, raise it.
- **Speed** is how fast it follows. A word that is suddenly loud is always caught faster than a quiet one is raised.
- To keep the voice over the music, choose the track or group with the music under **Sidechain**. The voice then goes above its goal
  where it must, and stays **Keep above** louder than the music. A group that the voice itself is in cannot be chosen.

The meter at the right shows the sound before and after, and **Cut** how far it is turned down. The first word after a start plays at
its own level, because the effect does not look ahead. Peaks come up too, so put a **Limiter** last.

## Make two recordings of a voice sound like one

A verse from today and a chorus from last week rarely match: the singer stood closer, the room was another, the level too.

1. Select the clips to change. They must lie on one track.
2. Right-click the clip that sounds right and choose **Sound like this one…** under **Takes**.
3. Click **Play**. **B** changes between before and after, and **How much** goes from 0 to 100%.
4. With several clips, the list shows how much the level of each changes. **Leave out** keeps one as it is and compares the others again.
5. Click **Apply**. **Ctrl+Z** takes it all back in one step.

It compares only what is sung or spoken, not the pauses or the noise in them. The clips move to a new track with the effects, sends
and fader of the good one's track, behind an **Equaliser 8** with six broad bands. Each clip gets the level that it needs by itself, with its gain. You can
change all of it afterwards. Neither the tone nor the level moves by more than 9 dB.

If the good clip has more room, **Add a small room** puts the effect **Room** at a low level after the equaliser. If it has less,
**Less room…** applies the match and opens that tool for the first of the clips. The panel says so if noise hides how much room there is.

A few seconds of voice on both sides are enough, but the more there is, the less the words themselves matter. **Take another** makes
the next of the clips the good one.

## Put a track in a room

Open **Effects**, click **+ Add** and choose **Room**. Set **Response** to **Paper Baffle**
for a filtered sound, **Wide Slaps** for spaced echoes or **Velvet Tail** for a longer stereo decay.
**Dry** is the level of the original sound and **Wet** the level of the room.
On a return, Room starts with the room alone.

**Choose recording** picks a file from the project and switches Response to **Recording**.
Use a recording of a short, sharp sound and its echoes, up to ten seconds long.
The name stays in the panel. Without the recording, the original sound passes through.

**Pre-delay** sets the gap before the first reflection. Shorten **Length** and raise **Fade-out**
to soften the end. **Low cut** and **High cut** filter the echoes. Zero turns a cut off.
**Match level** keeps a loud recording at the level of your sound. It turns on when you choose one.

While you play, the old room continues until the next one is ready. Longer recordings take
more time. If you see a warning about several rooms, try putting one on a return and sending
the tracks to it.

## Pick a response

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

## Let the kick duck the bass (sidechain)

There are two ways to turn a part down whenever the kick hits, so that both stay clear.

- **Follow the kick.** Open the **Effects** panel of the bass, add a **Compressor** and choose the kick’s track
  under **Sidechain**, at the top right of the panel. Lower **Threshold** until the bass dips with every kick, and set how fast it comes back with
  **Release**. This works for a voice over music too: put the compressor on the music and follow the voice.
  The kick still ducks the bass while it is muted. If the drums are one recording, lower **Sidechain high cut** to about
  120 Hz so that only the kick counts. **Listen to sidechain** plays what the compressor follows. Turn it off afterwards.
  With **No track** the compressor goes by the sound of its own track. A plugin with a second input has the
  [same field](plugins.md).
- **Duck to the beat.** Add this effect to turn a track down on every beat of the song, without a kick track. **Depth**
  is how far down it goes. **Hold** and **Recover** shape the way back, and **Every** changes how often it ducks.

A track that gets sound from the bass, such as a group the bass is in, is not in the list, because the sound would go
round in a circle.

## Add and arrange effects

Click **FX** on a track, group, return or Main. Click **+ Add** and pick an effect.
It goes after the selected effect. The sound passes down the list in order.
A chain holds up to 16 effects. See [VST3 plugins](plugins.md) for other effects.

You can also choose the track, press **Ctrl+K** and type what you want, such as "autotune", "wider" or "louder".
The search knows such words for every effect.

Select a row to see its controls. Drag a slider or double-click a value to type.
Hold **Shift** while dragging for finer control. Click **On** to bypass an effect
and **Off** to restore it. Drag its row or use **Up** and **Down** to move it.
**Remove** takes it out of the chain. **Close** leaves the chain working.

With a row selected, the up and down arrow keys select other effects.
Hold **Alt** and use the arrows to move the selected effect. **Delete**
removes it. In a short window the mixer hides the effects list.
Use **FX** in the arrangement to reach it.

In the mixer, the strip itself lists the effects:

- The small picture is the curve of all its equalisers together, from low notes on the left to high on the right. Click it to
  open the equaliser.
- While the song plays, the bar under a compressor, limiter, gate or similar effect shows how much it turns down now. A full
  bar is 24 dB. Point at the effect to read the number.
- The square before a name switches the effect off and on. Click the name to open it. Drag the name to another place or another
  strip, with **Ctrl** to copy it. With the keyboard, hold **Alt** and use the up and down arrows.

## Start from a ready chain

A good vocal sound is several effects in the right order. Open **FX** on a track, a group or Main and click **Chains**. Below
your own chains are the ready ones, in groups: voice, drums, bass, guitar, keys, special ones such as an old tape or a
telephone, and careful ones for Main. A line under each name says what it does. Click one to put it on the track.

If the track has effects already, choose **Put behind** to add the new ones after them, or **Replace them** to take the old ones
out. Effects on notes, such as an arpeggiator, stay either way. One **Undo** takes everything back.

The chains expect a recording of usual loudness. If one does too much, raise **Threshold** of its compressor. If it does too little,
lower it. All of its effects are ordinary ones that you can change, move or remove. To keep
what you made of it, choose **Save chain…** in the same list.

## Use an effect on another track

Drag the name of an effect onto another track, in the arrangement, the mixer or the clip launcher, or onto **Main**. It moves there.
Hold **Ctrl** when you let go to copy it instead.

Or select it and press **Ctrl+C**. Click the other track, and press **Ctrl+V** to paste it after the selected effect.
**Ctrl+X** cuts, **Ctrl+D** duplicates, and a right click on the name offers the same.
To take several, hold **Ctrl** and click their names, or **Shift** to select all in between.
With several tracks selected, **Ctrl+V** pastes onto all of them. You can copy an
instrument or the whole sound of a track the same way: see [Choose an instrument](instruments.md).

Settings, movement, macros, the track that a sidechain follows and the settings of a VST3 plugin come along. Automation comes
along while **Move automation with clips** is on. If following that track would send sound round in a circle, the effect
goes back to its own sound, and the line at the bottom says so.

## Start from ready settings

Every built-in effect but **Room** has settings to start from, and so do the effects on notes. Open the effect and click the
button at the right above its controls: it says **Default** until you choose something. The names say what each is for, such as **Even out a
voice** for the compressor, **Drums: live room** for the reverb or **Slapback** for the delay. **Undo** brings back what you
had. After a change of your own the button says **Modified**.

- They are a start. How far **Threshold** should go depends on how loud your track is, so adjust that first.
- Settings that you save with **Save sound…** stand first in the list.
- **Eighths**, **Dotted eighth** and the other named echoes fit the tempo at the start of the song. Choose them again after you
  change the tempo.
- **Make room for a track** needs that track under **Sidechain**. It keeps the track that you chose before.
- **For a return** plays only the room, for a reverb that several tracks share.

## Compare two settings

Every effect and instrument has two settings, **A** and **B**, at the top right of its panel. Press **B** for a second
one, which begins as a copy, and change it. Then switch between them while the song plays. **Copy B to A** makes them the
same again. Switching is no undo step. Settings that are automated follow their lane in both.

Only the one you hear is saved with the song. Before you close the page, switch to the one you want to keep.
**Reset settings** brings back the settings that the effect or instrument began with.

## Keep and compare mixes

Before you try something else, keep the mix you have. Press **Mixes** at the top of the mixer, or press Ctrl+K and type "mixes".
**Keep this mix** stores the volume, pan, mute, sends, effects and macros of all tracks, groups, returns and Main under a name. A song
keeps up to 16.

Click a name to have that mix back, also while the song plays. **Undo** takes it back. Clips, notes, instruments, automation, solo
and track delay are not part of a mix and stay as they are. A setting that automation moves keeps following it.

- **Everything** or **Only volumes**, and **All tracks** or **Selected tracks**, choose what you take over from the mix you click.
- A track that came after the mix was kept stays as it is, and one that was deleted stays away. The line at the bottom names both.
- A frozen track has its effects in its audio, so only its volume, pan, mute and sends change.

**Compare** goes back and forth between the song now and a mix. Bloodline first measures up to 30 seconds from the playhead, or the
loop, and turns the louder one down, because louder often seems better. What you compare is not kept: press **Stop** and click the
name if you want it. Any other change ends comparing too, and your song is as before.

**Export each as WAV** writes the whole song once for every mix, in one ZIP.

## See what an effect does

Play the song and open an effect. The line above its controls shows what it does to the sound:

- **Turns down** shows how much a compressor, limiter, gate, de-esser, multiband compressor, dynamic EQ, **Drum bus**, **Glue** or
  **Duck to the beat** lowers the sound now. The mark, and the number after **most**, show the most of the last three seconds.
- **In** and **Out** are the levels before and after the effect. After three seconds you also read how much louder or
  quieter the effect makes the sound.
- **Match level** changes the output of the effect by that difference. Louder often seems better, so match the level first
  and then use **On** and **Off** to judge the effect itself. It is there for effects with a **Makeup** or **Output** setting and
  for the multiband compressor. **Makeup** only goes up, so it cannot make a sound quieter.

At the right of every effect a meter moves with the sound. **In** and **Out** are the sound before and after the effect; the white
marks are the loudest of the last three seconds. Effects that turn the sound down also have **Cut**, which grows from the top. Where
there is room you see the last three seconds as well: grey is before, the line is after, and blue is what was turned down. The red
line is the **Ceiling** of a limiter or clipper, or the **Threshold** of a compressor or gate. In a narrow
window only the bars are left, and an effect with many columns of settings leaves them out too.

Behind the curve of the **Equaliser** you see the sound itself: areas for before, a line for after.

Beside the settings, a picture shows what they do. It changes while you drag:

- **Compressor**, **Gate**, **Limiter** and **De-esser** draw level in against level out, and the dark square is the sound now. The
  de-esser shows it only while it turns something down. Drag the black line sideways for the threshold or the ceiling. Drag the
  white square for the **Ratio**, or the **Range** of the de-esser: up or down, and for the gate sideways. Hold Shift for fine
  changes, double-click to type a value and right-click for automation, as on the sliders.
- **Delay** shows the echoes over the beats of the song and how loud they are, **Reverb** how fast the lows and the highs die away.
- **Saturator** and **Bitcrusher** show a wave before and after, **Transient shaper** the level of a drum hit.
- **Chorus** and **Flanger** show how late each side is over time, **Phaser** the frequencies it takes away.
- **Stereo tool** shows sound from all sides as a circle, and what becomes of it: a line up is mono, a wide shape is wide.

In a narrow window the pictures go first, then some of the numbers. All settings stay.

## Choose a built-in effect

| Effect | What to try |
| --- | --- |
| **Equaliser 8** | Change both channels, one channel, the middle or the sides. Choose one of eight bands, then drag its point or use the controls. |
| **Equaliser** | Select one of four bands. Drag a point sideways for frequency or vertically for gain. **Band on** toggles the band. **Reset** restores that band. |
| **Compressor** | Turn down loud moments. Lower **Threshold** to catch more of them. Raise **Ratio** for a stronger change. **Makeup** restores level. |
| **Delay** | Add echoes. **Time** sets the gap. **Feedback** adds repeats. **Ping-pong** bounces them between speakers. |
| **Reverb** | Add a sense of space. **Size** changes the room. **Decay** changes how long it rings. |
| **Room** | Play the sound in a room, or in a recording of a real one. |
| **Limiter** | Catch peaks above the **Ceiling**. Check the Main meters again after any later changes. |
| **Saturator** | Raise **Drive** to add grit. Compare **Soft**, **Tube**, **Hard** and **Fold**. Lower **Output** to match the original level. |
| **Distortion** | From warm to destroyed. Choose one of twelve kinds and raise **Drive**. It can leave a part of the sound clean. More below. |
| **Chorus** | Thicken a part with moving copies. Try a slow **Rate** and a little **Depth**. |
| **Flanger** | Add a sweeping, hollow sound. **Feedback** makes the sweep more pronounced. |
| **Phaser** | Sweep narrow dips through the sound. **Stages** changes how many dips you hear. |
| **Bitcrusher** | Lower **Bits** or **Sample rate** for a rougher digital sound. |
| **Gate** | Turn down quiet gaps. Raise **Hold** if it closes too soon. |
| **De-esser** | Tame sharp S sounds. Turn **Listen** on to find the frequency, then turn it off and lower **Threshold**. |
| **Stereo tool** | Adjust **Width** or **Balance**. Use **Mono below** to centre the bass. |
| **Wooden body** | Choose the hollow instrument that rings with your pickup. Turn up **Size** to make it ring lower. **Tame the pickup** softens the hard edge and **Air** adds nearby walls. For a whistle, set **Notch** to **Manual** and sweep **Cut at**, or choose **Auto** to follow the strongest steady tone. Auto can also catch a held note. |
| **Looper** | Choose **Hear input**, press **Record**, play, and press again: it goes round. The next press adds more on top, and one more stops it, or plays on if **Then play on** is on. **Undo** takes away what you added last, and brings it back. With **Wait for the bar** it starts and ends in time with the song. A loop lasts up to 60 seconds and is gone when you close the song: **Keep as a clip** puts it on a new track. Exports do not have the loop. For a key, search **Looper** in [Shortcuts](shortcuts.md); for a MIDI pedal, put the first switch on a macro. A mute, or stopping the song, stops the loop and keeps it. |
| **Transient shaper** | Raise **Attack** to bring out the hit. Lower **Sustain** to shorten the sound behind it. |
| **Glitch** | Repeat, reverse, stop, chop or filter sound in time with the song. |
| **Dynamic EQ** | Change the tone only when a band crosses its threshold. |
| **Amp** | Play a guitar or bass through an amplifier and a speaker. |
| **Multiband compressor** | Control the bass, middle and treble separately. |
| **Duck to the beat** | Turn a track down on every beat. |
| **Step effect** | Draw a pattern of steps that chops the sound, or moves its filter, side, pitch or echo. |
| **Vocoder** | Make a synth speak with the voice from another track. |
| **Echo** | Tape-style stereo echo with ping-pong, age, ducking, blur, reverse and freeze. |
| **Drawn echoes** | Draw up to sixteen echoes, each with its own time, level, place and brightness. |
| **Worn tape and vinyl** | Make a clean sound old, like a tape, a record, a radio or an early sampler, and stop it like a record. |
| **Filter** | Sweep, wobble or morph the tone with an LFO, envelope follower and drive. |
| **Resonators** | Let drums or noise ring in a chord, like strings, tubes, plates or bars. |
| **Space** | Make a sound huge, let it shimmer, or hold it for ever. |
| **Pitch and harmony** | Add an octave, a harmony in the key of the song or wide doubles. |
| **Shifter** | Move all frequencies by the same number of Hertz for swirls, tunnels and metal, or switch on **Ring** for robots and bells. |
| **Tremolo and pan** | Move level or stereo position in time with the song or at a free rate, with harmonic split and dynamic speed. |
| **Live tuning** | Correct the pitch of one voice, also while you sing. |
| **Rotating speaker** | Spin the sound through a horn and drum. Switch **Speed** between **Slow**, **Fast** and **Stop**, or adjust **Drive**, **Balance** and microphone placement. |
| **Drum bus** | Make drums hit harder with one effect. |
| **Grain cloud** | Dissolve a voice, a guitar or anything else into short pieces of its last four seconds. |
| **Noise remover** | Take steady noise and hum out of a voice or a guitar while it plays or while you record. |
| **Vowels** | Make a synth, a bass or a drum say "ah" or "yoy", by hand, in time with the song or by its loudness. |
| **Doubler** | Add two to eight more takes of a voice or guitar, each a little late, out of tune and wandering by itself. Nothing vanishes in mono. |
| **Make room** | Let a voice through: turn down only the frequencies that another track has at that moment. |
| **Phase fit** | Bring two recordings of one sound together, such as a bass from its cable and from its amp, so that they do not cancel. |
| **Clipper** | Cut off drum peaks cleanly at the **Ceiling** with a hard or soft **Knee**, 4x or 8x **Oversampling**, a **True peak** option and **Hear cut** to audition what is removed. |
| **Volume shape** | Pump, chop or swell in time with the song along a curve, without a second track. |
| **Harshness** | Turn down whistling and ringing in voices, cymbals and guitars, only while it is there. |
| **Steady level** | Keep a voice, a stream or a group at one loudness while it plays, like a hand on the fader. |
| **Bass and air** | Add overtones that the sound does not have yet, so that a deep bass is heard on a phone and a dull recording opens up. |
| **Around the head** | Place a sound beside, behind or above a listener with headphones, or let it go round. Find it under **More**. |
| **Width** | Make a mono sound wide so that nothing is lost on a phone, or tame one that is too wide. |
| **Freeze and blur** | Hold a moment of the sound, smear it, or keep only its strongest tones. |
| **Split** | Send the sound through two to four branches side by side, each with effects of its own. More below. |
| **Channel strip** | Do what most tracks need in one place: low cut, gate, compressor, tone, warmth and level. |
| **Amp capture** | Play a guitar or bass through a capture of a real amp or pedal, from a `.nam` file. Find it under **More**. |
| **Glue** | Hold drums, voices or the whole mix together. It turns loud moments down slowly and gently. |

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
Switching a Split off or removing it does the same to all that is in it. A plugin or a second Split cannot be in a branch.

**Glue** belongs on a group or on **Main**. Lower **Threshold** until it turns down by 2 to 4 dB at the loudest moments. With
**Release** on **Adaptive** it lets go quickly after a single hit and slowly after a long loud part. **At most** limits how far it
goes. Raise **Less bass** if the kick pulls everything else down: it then hears less of what is below that frequency, but the bass
itself stays. **Mid/side** treats the middle and the sides apart. **Colour** adds overtones while it turns down. It can follow
another track, like the **Compressor**.

**Mix** blends the original and processed sounds. On Chorus, Flanger and Phaser,
turn on **Sync** to set the sweep in **Beats** instead of using **Rate**.

## Give a track all it usually needs

**Channel strip** stands under **More** in the menu of effects. It does nothing until you turn something, so go from left to right:

1. Raise **Low cut** until the rumble is gone, and **Gate below** until the pauses are quiet.
2. Raise **Compress** until loud and quiet moments lie closer together. The meter shows how far it turns the sound down.
3. Shape the tone with **Low**, **Low mid**, **High mid** and **High**, and thicken it with **Warmth**.
4. Set **Level** so that the track is as loud as before, or press **Match level**.

The other settings have a switch for each part, to hear what it does, and the frequencies of the four bands. With **Tone first** the
compressor hears the changed tone. The sounds to start from fit a voice, guitar, bass, kick, snare, overheads, piano and
strings; set **Gate below** again for your recording. A part that is off costs no computing power. For finer work, use the single effects.

## Make a sound speak

**Vowels** gives a sound the resonances of a mouth. It needs something to work on: a bright synth, a distorted guitar or a
noisy drum speaks clearly, a soft sine hardly at all. A little **Drive** helps a dull sound.

- With **Movement** on **By hand**, drag **Vowel** from U through O, A and E to I, or draw its automation.
- **In time** goes from the vowel in **From** to the one in **To** and back once in every **Time**. From I to O says "yoy".
  **Path** makes it go one way only, or jump.
- **By loudness** opens the mouth with each hit. A sound that reaches **Loud at** arrives at **To**. One that is 24 dB quieter stays
  at **From**.

**Voice** chooses a low, middle, high or child's voice. **Head size** changes it further, and **Sharpness** makes the vowel
clearer and more electric. If it is too much, turn down **Mix**.

## Draw the volume of every beat

**Volume shape** turns the sound down and up along a **Curve**, again and again in time with the song. **Every** sets how long the
curve is, and **Amount** how deep it goes. If you hear clicks, turn up **Smooth**.

- **Part** moves only the lows or only the highs, with the border at **Split at**. With **Lows** and **Short dip** the bass makes room
  for the kick and the rest stays.
- **Hits** begins the curve when the track itself is louder than **Hit level**, not with the beat. It then runs once.
- Choose **Own points** as the curve to change it. It begins with the points of the curve before it. **Points** says how many there
  are; each has a place in the curve and a level.

## Draw a rhythm of echoes

**Delay** and **Echo** repeat evenly. **Drawn echoes**, under **More**, plays a pattern: every bar in the panel is one echo, and the
sound itself lies at the left edge.

1. Choose **Dotted**, **Growing**, **Falling** or **Scattered** to start from.
2. In the lane **Level**, press beside the bars to add an echo. Drag a bar up or down for its level and sideways for its time.
   Double-click it to remove it.
3. In the lanes below, drag up or down for the place, with right at the top, and for the brightness of the nearest echo.

**Pattern** sets how many beats the lanes show. The echoes snap to the **Grid**; choose **Free** to put them anywhere. **Round again**
brings the whole pattern back after its end, quieter each time. A pattern longer than ten seconds, as 8 beats are in a very slow
song, plays twice as fast, or four times as fast, so that it fits.

## Take the whistle out of a sound

**Harshness** finds narrow tones that stick out of what is around them and turns them down for as long as they do. You need not know their frequency.

1. Add **Harshness** from **Loudness** and choose a starting point such as **Voice that hurts** or **Ringing cymbals**.
2. Switch **Hear what goes** on. Lower **Sticks out by** until you hear the whistling, and raise it again if words or notes come through.
   Then switch it off.
3. **Strength** is the most that is taken away. Less than 10 dB is often enough.
4. **Works from** and **Works up to** leave the rest of the sound alone. **Lows**, **Mids** and **Highs** give more or less of the strength
   below 1.5 kHz, between, and above 6 kHz.
5. If something wider should count too, raise **Widest peak**. **Attack** and **Release** set how fast it comes and goes.

Switch **Middle and sides** on to treat them on their own, for a ringing that only one of them has. Off treats left and right together. The effect needs about 50 ms to hear ahead.
The song stays in time, but switch it off while you play or sing through the track.

## Correct a voice while singing

1. Add **Live tuning** to the track with the voice, before the reverb. It begins with the
   [key of the song](notes.md) if you have set one. Otherwise choose **Key** and **Scale**.
   **Use …** goes back to the key of the song.
2. For single notes, set **Scale** to **Own notes** and turn each note from C to B on or off.
3. Set **Speed**. `0` is hard and instant, an effect of its own. From about `100` nobody hears it work.
4. Turn up **Keep vibrato** to keep the singer's own movement around each note. Turn up **Leave alone**
   to touch only what is further off than that. **Amount** sets how much of the way it goes.
5. **Formants** makes the voice smaller or larger without changing the notes.

Breath and S sounds pass unchanged. It is made for one voice at a time, from about 70 to 1,000 Hz.
It adds no delay, so it also works with [Hear yourself](recording.md); a sung note comes at most about one wave later,
9 ms for a low A and 2 ms for a high one. With **Formants** above 0 low notes come a little later still.
To correct single notes of a finished recording, use **Correct pitch…** in the menu of a clip.

## Distort a part of the sound

1. Add **Distortion**. Take a sound from **Choose sound**, or start from **1 Kind** and **1 Drive**. The kinds go from
   **Warm** to **Overflow**.
2. **Match level** keeps the result about as loud as before, so you hear the change and not the volume. **Output** comes after it.
   With several bands, the level of each says how strong it is beside the others. With one band, **1 Level** is a plain level.
3. Set **Bands** to **Two** or **Three** to bend only some of the sound. Each band has a kind, a drive, a level and an **On** switch.
   A band that is off stays clean. Keep the lowest one off for a bass with a clean bottom.
4. **Tone before** and **Low cut** change what gets distorted. **Tone after** and **High cut** tame what comes out.
5. If the noise between notes gets loud, raise **Gate** from its lowest value, where it is off.
6. **Feedback** sends the sound round again, at the note of **Feedback pitch**. It can scream. It stops when nothing comes in.

## Shape the tone

In **Equaliser**, choose **Bell** to change a narrow area. Higher **Q** narrows it.
**Low shelf** and **High shelf** change everything towards one end of the range.
**Low cut** takes out bass. **High cut** takes out treble. Cuts have no gain control.

## Eight bands and separate channels

Add **Equaliser 8** under **Loudness**, or open a four-band Equaliser and choose **Turn into Equaliser 8**.
The same four bands keep their settings and automation. Four more start switched off. Undo reverses the change.

Choose a numbered band and click **Band off** to turn it on. Drag its point left or right to move the frequency.
For a bell, shelf or tilt, drag up or down to change the gain. The curve combines the band shapes before routing.
**Tilt** lifts one end of the spectrum and lowers the other. **Notch** removes a narrow tone.
For **Low cut** or **High cut**, choose **Slope** from 6 to 48 dB per octave. At 12 dB, **Q** also adjusts the peak at the cut.

Try **Bass in the middle** from the sound list. It cuts the low notes only where the two channels differ.
**Channel** also lets you choose the middle, left, right or both. Choose a band under **Listen** to hear the
difference that band makes. Choose **All** to return to the full sound. **Match level** follows the input
level to help compare settings. **Mix** blends the processed and original sound.

## Dynamic EQ

For a boomy voice, try **Dynamic EQ**. Turn on one of the six bands, choose
**Bell** and try 145 Hz. Lower **Threshold** until the louder syllables lose
some bass. A **Gain limit** of `-6` caps the cut at 6 dB. A positive limit boosts
the band. **Attack** sets how quickly it changes. **Release** sets how long
it takes to recover.

## Take away noise and hum

Put a **Noise remover** first on the track. With **Follow** on it finds the noise by itself in the pauses between words,
which takes a moment after you press Play. That suits a voice. For music with long notes, teach it instead: press
**Learn noise** and let one second of the noise alone be heard. It saves the noise with the song and turns **Follow** off.

- **Amount** is how far down the noise goes. **Care** keeps quiet parts of the voice, and with less of it more noise goes.
- **Floor** is the level below which nothing is taken away, so that the pauses do not sound dead.
- **Hum** takes away the hum of the mains: **50 Hz** in Europe and most of the world, **60 Hz** in North America.
  **Tones** says how many of its higher tones go too.
- **Quick** has no delay at all, for hearing yourself while you record. It is less exact. Turn it off for the mix.

A recording stays as it came in, so you can change all of this later.

## Make a rhythm with Glitch

- Let the track play in **Bypass**. Choose a **Division** and switch to
  **Repeat** for a repeating slice. **Reverse** plays a beat backwards.
  Moving playback, looping back or stopping clears the captured sound.
- **Tape** slows to a halt with **Stop** on. Turn it off to start up again.
  **Tape time** sets the length in beats.
- **Gate** plays a rhythm with the volume. The default **Gate pattern**,
  `21845`, opens every other sixteenth. For a pulse on each quarter note,
  try `4369`. To make your own pattern, give the first step 1, the second 2,
  the third 4 and so on, doubling each time for 16 steps. Add up the steps
  you want to hear. **Swing** delays the offbeats.
- **Low-pass sweep** changes how much treble passes through. **High-pass sweep**
  changes how much bass passes through. Both move between the two cutoff
  frequencies and back over the sweep period.

## Put a sound in a huge space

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

After you stop, the last of a long tail fades out within 30 seconds.

## Dissolve a track into grains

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

## Draw a pattern with Step effect

Put **Step effect** on a pad, a chord or a drum loop and choose a pattern under **Choose sound**. Then make it your own.

- Drag across the upper lane to draw the level of the steps. **Steps** and **Length** set how many there are and how long each is.
  The pattern keeps to the bars of the song, wherever you start.
- **Attack**, **Hold** and **Release** follow each other within a step, in percent of its length. With all of it in **Hold** the steps
  are hard, with a long **Attack** and **Release** they flow. **Depth** lets some of the sound through between them.
- **Tied** joins a step to the one before, so that both are one long step. **Swing** delays every second one.
- **Moves** chooses what the lower lane does: **Cutoff**, **Pan**, **Pitch** or **Echo**. Drag up or down from its middle.
  **Range** says how far a full move goes. That is five octaves of cutoff, an octave of pitch, or all the way to one side.
  Only steps above the middle go to the echo, which goes on after them. **Echo gap** is the time between two echoes in steps.
- With the keyboard, **Left** and **Right** go from step to step and **Up** and **Down** change one, with **Shift** a little at a time.
  Double-click a step to type its value, or right-click it to automate it.

**Pitch** suits single notes and short chords best. When it goes up, the sound of a step begins up to 40 milliseconds late.

## Make a sound wide

**Width** works on mono tracks too. What it adds cancels out in mono, so a phone plays the sound as it was.

1. Add **Width** from **Space and voice** and choose a starting point such as **Mono synth or guitar** or **Backing voices**.
2. Turn up one of the four ways, or mix them. **Wide by phase** is the least noticed. **Wide by pitch** shimmers like two players.
   **Wide by time** sounds like a room, and **Wide by tone** gives each side a tone of its own.
3. **Middle below** keeps the bass in the middle. Raise **Widen above** to spread only the highs.
4. **Turn** moves the whole picture to the left or right.
5. Look at **Mono loses** at the top of the panel. It says how much quieter the sound is on one speaker than on two. Around 3 dB is common for a wide
   sound. If it is much more, turn up **Narrow if too wide**, which turns the sides down whenever they are louder than the middle.

**Pitch difference** and **Time difference** set how far apart the two sides are. **Widen up to** leaves the highest sounds as they were.

## Place a sound around the head

**Around the head** is meant for headphones. Pan only moves a sound between the ears. This effect also gives it the small delay, the
shadow of the head and the first echoes by which you hear where something is. Everything is calculated for an average head, so
some people hear front and back more clearly than others.

1. Open **Effects**, click **+ Add**, and choose **Around the head** under **More**. Put on headphones.
2. Set **Direction**: 0 is in front, 90 at the right ear, -90 at the left and 180 behind. **Height** moves the sound above or below the ears.
3. **Distance** goes from 20 cm to 10 m. Turn up **Room** if you cannot tell how far away it is: the echoes of the walls help.
4. To make the sound go round, set **Turn** to **To the right** or **To the left**. **Every** is the time of one round in beats. Switch
   **In time** off to choose it with **Speed**.

Switch **For speakers** on to check the mix without headphones: the sound then only moves between left and right, with the same settings.
If the song is mostly heard through speakers, leave it on or use pan.

The effect turns a stereo track into one point, so put it on single sounds, not on a whole mix. In mono the sound gets thinner but
no part of it vanishes.

## Hold and blur a sound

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

## Let the voice through

When guitars cover the voice, turning them down makes the song small. **Make room** turns down only the frequencies that the voice has,
and only while it has them.

1. Open the **Effects** panel of the guitars, or of a group with all the instruments, and add **Make room**.
2. Choose the voice’s track under **Sidechain**. Until you do, the sound passes unchanged.
3. **Amount** is the most that any frequency goes down. Lower **Threshold** until **Turns down** moves while somebody sings.
4. Switch on **Listen** to hear only what is taken away. Switch it off again afterwards.

**Attack** and **Release** set how fast the sound gives way and comes back. **From** and **To** keep the frequencies outside of them as
they are. **Mid only** turns down only what is the same on both sides, so wide guitars stay wide. It works for more than voices: the sound
**Bass under a kick** makes room for a kick drum.

## Bring a cable and a microphone together

A bass that you record from its cable and from a microphone at the amp often sounds thin when both play. The sound reaches the
microphone later, and the amp turns low notes differently from high ones, so some waves cancel. **Phase fit** puts that right.

1. Open the **Effects** panel of the earlier track, usually the one from the cable, and add **Phase fit** under **More**.
2. Press **Fit to…** and choose the other track. The song plays, and Bloodline listens to eight seconds in which both can be heard.
3. It sets the effect so that both together have the most bass. **Undo** takes that back.

**Both agree** shows how well it fits while the song plays: 0 means that the two cancel, 50 that they have nothing to do with each
other and 100 that every wave adds up. You can also set it by hand:

- **Upside down** flips the wave. Try it first.
- **Delay** makes this track later, by up to 10 milliseconds. Sound takes about 2.9 milliseconds for a metre.
- **Turn** changes low and high notes by different amounts. **Turn at** is the frequency where half of the turn is reached, and
  **Sharpness** says how narrow a **Full turn** is.

If this track is the later one, Bloodline says so and changes nothing. Put the effect on the other track then. Leave **Mix** at 100 %, as in
between the sound cancels part of itself.

**Line up** or **Phase fit**? Use **Line up** for whole recordings of the same moment that start at different places: it moves the clips. If
they lie right but sound thin together, use **Phase fit**, which moves no clip and can treat low and high notes differently.

## Make a synth speak

A **Vocoder** gives a synth or any other sound the shape of a voice, so that the synth seems to talk or sing.

1. Put the voice on one track and a synth that holds long chords on another. Bright sounds with many notes work best.
2. Open the **Effects** panel of the synth, add **Vocoder** and choose the voice’s track under **Sidechain**.
   Until you do, the synth plays unchanged.
3. Mute the voice’s track if you want to hear only the synth. A muted voice still shapes it, and so does one with its
   fader down.
4. Pick a starting point with **Choose sound**. More **Bands** make the words clearer, and **Sibilance** brings out
   s, f and t. **Shift** makes the voice sound smaller or larger.

No synth yet? Turn on **Built-in synth**, or choose **Bright wire**, **Long vowels** or **Small robot**. The effect then
plays a chord of its own on **Root** and **Chord**, even on an empty track. **Hold** keeps the present vowel until you
turn it off. Turn it on while the voice sounds: it starts every playback empty.

## Add an octave, a harmony or doubles

**Pitch and harmony** puts two voices at other pitches beside the sound.

1. Open the **Effects** panel of the track, choose **+ Add**, then **Pitch and harmony** under **Space and voice**.
2. Pick a starting point with **Choose sound**, such as **Bass an octave down** or **Wide doubles for guitars**.
3. Set **Voice 1** and **Voice 2** in semitones, and how loud each one is. **Mix** blends them with the original.

For a harmony that fits the melody, turn on **In key**. The voices then move by steps of the scale: **Steps 1** at 2 is a
third above, at -2 a third below. The effect starts in the key of the song. If that changes later, press **Use the song’s key**.
In key needs one note at a time, such as a singer, a bass or a lead.

- **Keep natural** keeps the character of a voice when its pitch changes. It also needs one note at a time.
- **Double** adds copies that wander a little, so that one singer sounds like several.
- **Smooth** suits chords and deep notes. Turned off, the effect delays the sound less, which helps while you play or sing.
  Other tracks wait for the effect, so the song stays in time either way.

Each voice also has fine tuning in cents, a place between left and right, and up to 100 ms of delay. Automation can move
everything but **Smooth**.

## Let drums and noise sing

**Resonators** are six strings, tubes, plates or bars that ring with whatever you play into them. A drum loop then rings
in the chord of the song, and noise becomes a melody.

1. Add **Resonators** to a drum track and choose **Drums that ring in a chord** from its sounds.
2. If the song has a key, a new effect begins in it. After choosing another sound, click **Use** with the name of the key.
   Or set **Root** and **Chord** yourself. **Spread** moves the upper three notes one, two or three octaves up.
3. **Decay** sets how long the notes ring, and **Mix** how much of the drums is left. **Brightness** and **Struck at** change
   the tone. A thing struck near its end sounds thin and bright, and in the middle hollow and dark.

To have the notes follow the song, choose a track or **Chords of the song** beside **Notes from**.
See **Play an effect with notes** below.

Each of the six has its own **Level** and **Pan**, and **Fine** tunes it by up to half a semitone. Choose **Own notes** under
**Chord** to give each its own **Note**. They begin with the notes of the chord.

For a melody, put the effect on noise with **Melody from noise** and draw the notes as automation of **Root**. A limiter inside
keeps the ringing below the maximum level when a sound hits the notes exactly.

## Play an effect with notes

**Resonators**, **Filter** and **Pitch and harmony** can take notes from another track, or the chords of the song.

1. Select the effect and click the field beside **Notes from**, at the top right of the panel. Choose a track, or **Chords of the song**.
2. Draw notes on that track, or arm it and play. It needs no instrument, and it can be muted. A chord there tunes
   the resonators, and how hard each note is played sets how loud it rings. On the filter, the newest note moves **Cutoff**: at middle C (C4)
   it stays where it is set, and an octave higher it doubles. In **Pitch and harmony**, two notes choose the two voices, for one singer or lead at a time.
3. Without notes the effect does what its settings say. Turn on **Hold last notes** to keep the last ones until others come.

This also works in the launcher, for frozen tracks and in exports. A track cannot take notes from one that already gets its
sound or notes, because that would go round in a circle. Bends and tails of the notes do not count.

## Make drums hit

Put **Drum bus** on a drum track, or on a group that holds all the drums. **Choose sound** has six places to start, such as
**Glue a whole kit** and **Heavier kick**. Then turn one slider at a time:

- **Drive** makes the drums denser. **Character** changes how: **Soft**, **Warm** or **Hard**. **Crunch** does it for the
  middles and highs only and leaves the kick alone.
- **Hit** above 0 brings out the stick and the beater. Below 0 it softens them.
- **Boom** adds a low note to every kick. **Boom note** is its pitch and **Boom decay** how long it rings. **Boom in A**, or
  whatever the [key of the song](notes.md) is, picks the nearest note that fits. Without a key, the button asks for one.
- **Damp** takes off the highs. All the way right it is off.
- **Squeeze** evens out loud and quiet hits.

**Drive**, **Crunch**, **Hit** and **Squeeze** keep the drums about as loud as they were, so that you hear the sound and not the
level. **Boom** adds to it. Lower **Mix** to put the result under the original drums.

## Put a second sound under a recorded drum

A recorded kick that is too thin often gets a better one under it. **Support with a sound…** does that without drawing notes.

1. Select the clips of the drum and choose **Support with a sound…** under **Stretch** in the right-click menu. For all clips of a
   track use the same entry under **Sound and layers** in the track menu.
2. Choose **Kick**, **Snare** or **All hits**. Bright lines over the clips show which hits get the sound, as high as they are loud.
   Raise **Sensitivity** for quiet ghost notes. Lower it if other drums that can be heard in the recording are taken for hits.
3. Click a sound to hear it and choose it. **Your own** has the short files of the project and of your sound folders.
4. **Follow the loudness** says how much the loudness of each hit matters. At 0% every hit is equally loud.
5. Click **Apply**. **Ctrl+Z** takes it all back in one step.

You get a track with a drum machine under the original, with a note for every hit. Move, delete or add notes as usual, and use the
fader for the balance.

If the start of the sound and that of the original cancel each other, the kick would get thinner instead of fuller. The panel says so and
turns the sound over with a **Stereo tool** on the new track. **Add under it** keeps the original. **Replace it** mutes the original track.
If you selected only some of its clips, those are turned down to silence instead.

Low toms can be taken for kicks, and a hi-hat that is louder than a ghost note of the snare can hide it. Check quiet hits by eye.

## Make it sound old

1. Add **Worn tape and vinyl** and click **Choose sound**. **Lo-fi chords** suits keys and guitars, **Sampled from a record** a whole loop.
2. Choose the **Kind**: studio tape, cassette, vinyl, old radio or cheap sampler. Each bends, hisses and fails in its own way.
3. Turn **Wear** to make all of it weaker or stronger together. At 100% each fault is as strong as its own setting says.

**Wow** is a slow drift of the pitch and **Flutter** a quick one; 100 cents are a semitone. **Crackle**, **Hiss** and
**Hum** are heard only while the track plays. Turn **Noise follows** off to let them go on through the rests until you stop.
The noise is the same in every export, and each track has its own.

To stop the track like a record, turn **Stop** on. **Stop time** sets how long that takes. Turn it off and the track gets up to
speed again, then crosses over to where the song is now. Draw **Stop** as automation to do it at the same place every time. Keep **Mix** at
100% for this, or the plain sound plays on.

## Hear a bass on small speakers

Small speakers cannot play a deep bass, and an equaliser cannot turn up treble that was never recorded.
**Bass and air** makes new overtones from what is there. The track stays as loud as it was, so compare it
freely with the effect off.

1. Add **Bass and air** and choose **Bass on small speakers** from its sounds.
2. Turn on **Listen** to hear only what is added. Turn **Bass overtones** until the tune of the bass is clear.
3. Turn **Listen** off again.

**Octave below** puts a new tone under a kick that is thin. **Air** adds overtones above **Air above**.
A higher **Edge** makes them sharper. **Spare S sounds** holds the air back where a voice hisses.

## Play through an amp

Open **FX**, click **+ Add** and pick **Amp**. Click **Choose sound** above the controls.
Try **Clear chords** for a clean guitar or **Growling bass** for a driven bass.
Raise **Gain** for more distortion and trim **Output** to compare at the same volume.
**Character** changes the amplifier. **Cabinet** changes the speaker sound. Pick **Off**
to use another speaker effect later in the chain. If you hear hiss between notes,
turn on **Gate** and raise **Gate level** until the hiss stops. Check that quiet notes
still ring out.

## Play through a capture of a real amp

A capture is a small file in which somebody taught a computer how one amp or pedal sounds at one position of its knobs. Such files
end in `.nam`. Many people make them and share them. Bloodline brings none, so check what its maker allows before you use one.

1. Open **Effects**, click **+ Add**, and choose **Amp capture** under **More**.
2. Drop a `.nam` file on its panel, or click **Choose capture**. Until then the sound passes through.
3. Turn **Input** until the amp responds to your playing: up for more drive, down for a cleaner sound.
4. Set **Output** for the level in the mix. Raise **Gate below** if the amp hums between chords.

Many captures hold an amp without its speaker and sound sharp and thin. Then add a **Room** after it, set **Response** to **Recording**
and choose a recording of a guitar speaker, with **Dry** at 0% and **Wet** at 100%. **Low**, **Middle** and **High** shape the sound after the amp.

The song keeps the capture like a recording, so it comes along when you send the song. An amp has one input: a stereo track becomes
mono. The effect is under a millisecond late, so you can play through it. If the panel says that a capture is too heavy
to play live, freeze the track once it sounds right.

## Control the bass without turning down the whole mix

Choose **+ Add** and **Multiband compressor**. Start with **Mix gentle** under
**Choose sound**. Each column controls one band, from low on the left to high on the
right. With **Mix** at 100%, turn on **Solo** in band 1 and adjust **Low border** to
hear which notes it covers. Turn **Solo** off, then lower the band's **Threshold**
until the loud bass notes sit in the mix. A **Ratio** of 1 leaves the level alone.

**Bands** switches between two, three and four bands. The hidden bands keep their
settings. **Upwards** brings up quieter sounds in a band and **Max lift** limits that
boost. **Undo** restores all the settings from before a sound change.

## Turn several settings with one knob

A macro is a knob that moves up to 16 settings of a track at once. A track, a group, a return and **Main** can have eight.

1. Right-click a slider, for example the mix of a delay, and choose **Move with a macro…**, then **New macro**. The effects
   of the track open, and the macro stands below them. The setting stays where it is.
2. Right-click another slider of the same track, choose **Move with a macro…** and pick the same macro.
3. Drag the macro. One drag is one step for undo.

Click the name of a macro to see what it moves. **At 0 %** and **At 100 %** say where each setting stands at the ends of the
macro, and **Turn** makes it go the other way. Click **Straight** in the **Curve** column to cycle through
**Slow at first**, **Quick at first** and back to **Straight**. Halfway through the turn the setting has travelled
a quarter, three quarters or half its range, respectively. The two ends stay put. **×** lets a setting go its own way again. **Rename** gives the macro a name.

Right-click a macro and choose **Move by itself** to swing around its current position. If you draw a lane for
the macro, it swings around the lane instead. The amount applies before each setting’s curve. Beat-based shapes work
on a macro. To follow a sound, put the motion on the setting itself.

A setting that a macro moves is blue, and you change it with the macro. Right-click a macro to show its
automation lane or to assign it to a knob of your MIDI controller. A setting that has a lane of its own follows that
instead, and the macro says so. For a plugin, open its list of settings for automation and click **Macro** beside one.

A chain that you save in **Chains** keeps the macros that move its effects, and a copied track has macros of its own.

## Let a level or pan move by itself

Right-click a volume, a pan, a send or the volume of **Main** and choose **Move by itself**. A pan
with **Sine** drifts from side to side. A volume with **Steps** and a length of 1 bar becomes a
rhythm. The blue band shows how far it goes and the red mark where it is now. You can still drag
the control to move the middle, and **M** and **S** work as before. A volume also swings upwards,
so check the main meter. With **Follow track** and an amount with a minus, music steps back whenever
the voice sings, without a compressor. [More about movement](automation.md)

## Bring a sung line in tune

Right-click a clip with one voice and choose **Stretch › Correct pitch…**. Grey bars show the notes as sung,
blue bars where they go. Press **Before** and **After** to compare, then **Apply**. **Undo** brings the
old sound back.

- **Scale** starts with all notes, so each goes to the nearest one. If you know the key, choose
  it, and notes outside it are corrected too.
- Lower **Strength** and a slower **Speed** sound more natural. **Instant** is the robot effect.
- Click a bar and press **↑** or **↓** to move that note. **Leave alone** keeps it as sung.

Chords, drums and several voices at once cannot be corrected. Bloodline says so and leaves the clip alone.

## Freeze a track

A long chain of effects makes the computer work hard. Open the track menu and choose
**Freeze and flatten › Freeze** to play finished audio instead. Volume, pan, **M**, **S** and sends still work.
The clips, the instrument and the effects are locked until you choose **Unfreeze**, which
brings all of them back. A group menu has **Freeze its tracks**.

After a tempo change a frozen track plays its clips and effects again and stays locked.
Choose **Freeze again**, or go back to the old tempo. The same goes for a bass that ducks
under the kick: once you change the kick, the frozen bass plays live until you freeze it again.

A track with clips in the launcher can be frozen too. Only its clips in the song become audio. You can still launch
and change the clips in the launcher: the track plays live with its instrument and effects from the launch until you press **Back**.

**Freeze and flatten › Flatten to audio** in the menu of a frozen track replaces its clips and effects with the
audio for good. If it has clips in the launcher, these stay there with the instrument and effects, and the audio goes to a new
track below. Bloodline asks before it does that. To do this with some clips only, select them, open the clip menu and choose
**Edit › Bounce in place**. **Undo** takes back each of these.

## Measure the mix

Back in the arrangement, click **LUFS** beside Main. Play the song.
The **Playing** column measures what you’ve played since the last reset.
**Start again** resets it. Playing from the beginning resets it too.

- **Now** and **Last three seconds** follow the music. **Whole song** gives
  the overall loudness in LUFS. **Range** shows how much that loudness varies.
- **True peak** estimates the highest level, including between samples.
  **Stereo correlation** shows how closely the channels match. Negative
  readings can mean some sounds disappear in mono.
- The graph shows bass on the left and treble on the right.

Click **Measure the song** to fill the **Exported file** column without saving
a file. Check its true peak. The panel warns above −1 dBTP.
Use **Close** to stop measuring. Then [export](export.md) or [finish the mix](finish.md).

## See the mix

Choose **Finish and share › Meters** in the project menu, or search for **Meters** with **Ctrl+K**. Play the song.
The panel stays open in the arrangement, the mixer and the launcher while you turn knobs.

- **Main** shows the whole mix. **Chosen track** shows the track you select, after its volume, and follows when you
  select another one.
- The dark square is the stereo picture. An upright line is mono. The wider the cloud, the wider the sound. Below it,
  **Correlation** near +1 is almost mono. Below 0, some sounds get lost in mono.
- The large graph shows bass on the left and treble on the right. The areas are the sound now, the thick line is the slow
  average and the thin line the highest so far. Under it you read the **strongest tone** with its key.
- The lower graph shows the loudness of the last minutes. Click **Goal** to move its line to −14, −10, −20 or −23 LUFS.
- **Start again** clears the lines and measures from nothing. Playing from the beginning measures the loudness anew.

To find out where two sounds fight, pick a track with the arrows beside **Compare with**. A second line shows it, a
red bar marks where both are loud, and the text names the frequencies. Turn one of them down there with an **Equaliser**.

**Listen to** changes what you hear: **Mono**, only **Left**, only **Right**, or the **Difference**, which is what
gets lost in mono.

**As on** plays the mix as other people may hear it: on a **Phone**, a **Laptop** or a **Kitchen radio**, in a **Car** or a
**Large room**, or with **One ear**. A bass that is gone on the phone needs some sound above 350 Hz, for example from a **Saturator**.
Each is as loud as the mix, so you compare only the sound. They are typical examples, not copies of real devices. Listen on
headphones or good speakers. Click the button again to hear the mix itself.

While you listen to anything but the mix, a red sign stays at the bottom until you click it. Exports and recordings always
have the whole mix, and another song starts in stereo.

## Hear past the faults of your room

In most rooms some bass notes boom and others vanish. If the bass booms at your desk, you turn it down, and the song is thin everywhere
else. A microphone can find the notes that boom.

1. Stop the song, turn off **Hear yourself** and choose **Check your room…** in **Meters**, or search for it with **Ctrl+K**.
2. Hold a microphone where your head is when you mix. Set the speakers as loud as you usually do. Click **Start** and allow the microphone.
3. A rising tone comes from the left speaker, then from the right, at first very softly. Keep still. Then move the microphone a little to
   the left, and to the right, as the panel says. **Stop** or **Close** ends the tone at once.
4. The curve shows the sound below 500 Hz, and a line says what is wrong, such as "At 63 Hz it is 9 dB too loud here".

Tick **Even it out while listening** to turn those peaks down. From then on a button at the bottom says **Room evened out**. Click it to
hear the room as it is. Measure again when you move the speakers or your chair.

A room belongs to the sound output it was measured with. Choose another output or plug in headphones, and it is off: a line says so
once, and the button says **Other output**. Back at the speakers it is on again. If the browser does not recognise your speakers, click
that button and then **These are its speakers: use it here**. In the same panel you can name a room, measure another one and choose
between them.

- Some browsers do not name your outputs. Then switch it off yourself for headphones. **Show my devices** in
  [Preferences: Audio](app) can change that.
- Some computers report one output for the speakers and the headphone socket. Then also switch it off yourself.

- Only what you hear changes. Exports, recordings, frozen tracks and meters stay as they are, and nothing leaves your computer.
- Up to six bands for each speaker turn peaks down. Notes that vanish stay as they are, because turning them up helps little: move your
  chair or the speakers instead. Above 500 Hz nothing changes.
- A cheap microphone is good enough below 500 Hz. Bluetooth headsets and microphones that remove noise are not.
- This does not replace a treated room. It helps most at the place where you measured.
- It works on all that you hear: the song, previews of files and sounds, the album and the set list.

## Find clashes

Choose **Finish and share › Find clashes…** in the project menu. Bloodline listens to all tracks in the background and
lists up to five pairs competing in the same frequency band (ignoring layers and backing voices with the same notes).

Press **Listen** to hear the two tracks from the start of the clash. Stop or close the panel to restore your solos.
**Ducker** uses the first track to turn down the second. **Dynamic EQ** reduces the band they share.
You can also try **EQ cut**,
**Pan apart** or **Up an octave**. Undo takes back one change at a time. After each change, Bloodline measures again and reports whether it helped.

## Check the mix

Choose **Finish and share › Check the mix** in the project menu. Bloodline listens to the whole song and to each
track, then lists what could be a problem, such as clipping, clicks at a clip edge, hum, or bass
that gets lost in mono. Each line says what you can try.

Click a finding to go to its place in the song. **Ignore** hides it until the next check. After you
change the song, click **Check again**. These are hints. Your ears decide.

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

A volume that moves by itself, by automation, a motion or a macro, stays as it is, and the other tracks fit to it. Groups
and returns also stay as they are, but tracks inside a group take part. **Leave** counts until you open another song or the page again.

## Compare with a finished song

Choose **Finish and share › Reference songs…** in the project menu. Use **Add songs…** to keep up to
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
It is never stored or added to the project. Choose an **Amount** and press **Start** to see what differs in plain words
and the suggested settings for an equaliser, a compressor and a limiter.

Use **Hear before** and **Hear after** to compare both versions at the same loudness.
Click **Add to Main** to place the three effects at the end of **Main** as one undo step.
You can adjust them afterwards like any other effects. Running **Match a song…** again and
clicking **Add to Main** replaces only the three effects it added before, leaving your
other effects on **Main** alone.
