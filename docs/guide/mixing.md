# Mixing

[First song and guide index](README.md) · [Instruments](instruments.md) · [Finish a mix](finish.md)

[Loop](time.md) a section where the parts play together. Turn down whichever
part makes the others hard to hear.

## Balance the tracks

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
combined mix. If a meter hits red, lower the level. Click the overload mark
to clear it and play the passage again. Click **Arrangement** to go back.

You can change levels while listening. The editor doesn’t record those moves
or let you draw automation yet.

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

## Share one reverb

1. In the mixer, choose **+ Return**. In the arrangement, use **Return**
   below the tracks. Open the return’s effects and choose **+ Add**, then
   **Reverb**. Set **Mix** to 100% so only the room sound comes back.
2. On a track or group, drag the send slider for that return. You can also use
   **Send to…** in the track menu. Start low. The send follows the track fader,
   so turning down the track also reduces what reaches the reverb.
3. Adjust the return fader to change how much reverb reaches Main.
   Returns have **Mute** in the mixer and go straight to Main.

Click **Off** to enable a send at 0 dB. In the full mixer, click its level
for **Type its level**, **Reset to 0 dB** or **Remove**. In the small send
panel, clicking an active send’s level removes it. Deleting a return removes
its sends. In a short window, open the sends with the button showing their count.

## Add and arrange effects

Click **FX** on a track, group, return or Main. Click **+ Add** and pick an effect.
It goes after the selected effect. The sound passes down the list in order.
A chain holds up to 16 effects. See [VST3 plugins](plugins.md) for other effects.

Select a row to see its controls. Drag a slider or double-click a value to type.
Hold **Shift** while dragging for finer control. Click **On** to bypass an effect
and **Off** to restore it. Drag its row or use **Up** and **Down** to move it.
**Remove** takes it out of the chain. **Close** leaves the chain working.

With a row selected, the up and down arrow keys select other effects.
Hold **Alt** and use the arrows to move the selected effect. **Delete**
removes it. In a short window the mixer hides the effects list.
Use **FX** in the arrangement to reach it.

## Choose a built-in effect

| Effect | What to try |
| --- | --- |
| **Equaliser** | Select one of four bands. Drag a point sideways for frequency or vertically for gain. **Band on** toggles the band. **Reset** restores that band. |
| **Compressor** | Turn down loud moments. Lower **Threshold** to catch more of them. Raise **Ratio** for a stronger change. **Makeup** restores level. |
| **Delay** | Add echoes. **Time** sets the gap. **Feedback** adds repeats. **Ping-pong** bounces them between speakers. |
| **Reverb** | Add a sense of space. **Size** changes the room. **Decay** changes how long it rings. |
| **Limiter** | Catch peaks above the **Ceiling**. Check the Main meters again after any later changes. |
| **Saturator** | Raise **Drive** to add grit. Compare **Soft**, **Tube**, **Hard** and **Fold**. Lower **Output** to match the original level. |
| **Chorus** | Thicken a part with moving copies. Try a slow **Rate** and a little **Depth**. |
| **Flanger** | Add a sweeping, hollow sound. **Feedback** makes the sweep more pronounced. |
| **Phaser** | Sweep narrow dips through the sound. **Stages** changes how many dips you hear. |
| **Bitcrusher** | Lower **Bits** or **Sample rate** for a rougher digital sound. |
| **Gate** | Turn down quiet gaps. Raise **Hold** if it closes too soon. |
| **De-esser** | Tame sharp S sounds. Turn **Listen** on to find the frequency, then turn it off and lower **Threshold**. |
| **Stereo tool** | Adjust **Width** or **Balance**. Use **Mono below** to centre the bass. |
| **Transient shaper** | Raise **Attack** to bring out the hit. Lower **Sustain** to shorten the sound behind it. |
| **Glitch** | Repeat, reverse, stop, chop or filter sound in time with the song. |
| **Dynamic EQ** | Change the tone only when a band crosses its threshold. |

**Mix** blends the original and processed sounds. On Chorus, Flanger and Phaser,
turn on **Sync** to set the sweep in **Beats** instead of using **Rate**.

## Shape the tone

In **Equaliser**, choose **Bell** to change a narrow area. Higher **Q** narrows it.
**Low shelf** and **High shelf** change everything towards one end of the range.
**Low cut** takes out bass. **High cut** takes out treble. Cuts have no gain control.

For a boomy voice, try **Dynamic EQ**. Turn on one of the six bands, choose
**Bell** and try 145 Hz. Lower **Threshold** until the louder syllables lose
some bass. A **Gain limit** of `-6` caps the cut at 6 dB. A positive limit boosts
the band. **Attack** sets how quickly it changes. **Release** sets how long
it takes to recover.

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
