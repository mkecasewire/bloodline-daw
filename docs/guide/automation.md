# Automation

An [automation](words.md#automation) lane changes a control while the song plays: a volume that fades out, a [pan](words.md#pan)
that wanders or an [effect](words.md#effect) that comes in for the [chorus](words.md#chorus). You hear it when you play the song,
and it is in the [WAV](words.md#wav) you export.

## Draw a volume fade

1. Click the [track](words.md#track) you want to fade, then click **Automation** at the top right. A lane opens
   below the track.
2. Click in the lane where the fade should start.
3. Click further right and lower down, where the fade should end.

![Automation sits above the track names at the right of the arrangement.](automation.png)

The level is steady before the first point and after the last one. In between it moves
evenly from point to point.

## Bend a line

1. Move the pointer near the middle of a line that goes up or down. A round handle appears on the line.
2. Drag the handle up or down. The line starts slowly and ends quickly, or the other way round.
3. Double-click the handle to make the line straight again.

Hold **Shift** while you drag for fine steps. With the keyboard, select the point where the line begins and press **Ctrl+Up** or
**Ctrl+Down**. A right click on that point offers **Make line straight**.

Copying, cutting and moving time keep the bend. If you add a point to a bent line, both parts keep their shape. Lanes for a
switch or a choice have no handles, because they jump from value to value.

The [level line of a clip](arrangement.md) and the strips for **Pitch bend**, **Modulation** and **Pressure**
[under the notes](notes.md) bend in the same way.

## Change the points

| I want to… | Do this |
| --- | --- |
| Move a point | Drag it. |
| Type its place or value | Click the point, then click a value beside the lane. A fourth number, such as 17.3.1.50, is hundredths of the way to the next sixteenth. |
| Ignore the [grid](words.md#grid) | Hold **Alt** while you drag. |
| Select a stretch of time | Hold **Shift** and drag. |
| Draw freehand | Press **D** or click **Draw**, then drag. |
| Remove the selected points | Press **Delete**. |

Each drag, drawing or typed value is one step for **Undo**.

## Draw without a mouse

1. Select a track and press **A**. Its lane opens if needed, and takes the keys.
2. Move the start marker with `,` and `.`, and press **N** to add a point there. It lies on the curve as it was.
3. Move the point with the arrow keys. Hold **Shift** with Up or Down, or **Ctrl+Shift** with Left or Right, for small steps.
4. Press **Ctrl+Left** or **Ctrl+Right** to go to another point.

**P** types the place of the point and **T** its value. **J** adds a second point on the same [beat](words.md#beat), for a jump. All moves of one
point in a row are one step for **Undo**. A screen reader hears each point, for example "Volume of Bass, [bar](words.md#bar) 5 beat 1,
−6.0 [dB](words.md#db), 3 of 8". The same keys shape the [level line of a clip](arrangement.md): select the [clip](words.md#clip) and press **L**.
[All keys for points](shortcuts.md).

## Change a stretch at once

Hold **Shift** and drag in the lane to select a stretch of time. You can then drag it up or down, or right-click it for more.
Several selected points count as a stretch too.

| I want to… | Do this |
| --- | --- |
| Copy or cut it | Press **Ctrl+C** or **Ctrl+X**. |
| Paste it | Press **Ctrl+V**. It goes to the start of the selected time, or to the playhead. |
| Repeat it right after itself | Press **Ctrl+D**, again and again if you like. |
| Make its ups and downs larger or smaller | Press **Alt+Up** or **Alt+Down**. The middle stays where it is. |
| Turn it upside down | Press **F**. |
| Turn it backwards | Press **B**. |
| Remove it | Press **Delete**. The curve on both sides stays as it is. |

You can paste into any other lane. If that lane has another unit, the curve keeps its height: what was at the top of one lane is
at the top of the other.

## Use fewer points

A recorded fade can have hundreds of points. **Fewer points…** lets you keep the shape with fewer points to move.

1. Hold **Shift** and drag across the part you want to change, then right-click the selection. For the whole lane,
   right-click an empty part of it.
2. Choose **Fewer points…**. You can also press **Ctrl+K** and search for **Automation: Fewer points…**.
3. Move the slider from **Exactly the same** towards **Only the shape**. The old line stays behind the preview.
   Watch the point count and the largest difference. On a volume lane, for example, **0.4 dB** means the preview
   stays within 0.4 dB of the original.
4. Choose **Apply** to make the change in one step for **Undo**, or **Cancel** to keep the original.

Jumps stay in place. The first and last values of a selection stay the same. You can also use **Fewer points…**
on **Pitch bend** and **Modulation** under the notes. Recording a move never applies this command by itself.

## Copy a lane to another control or track

1. Right-click the control, for example a volume, and choose **Copy automation**. To copy only a stretch, select it in the lane and
   press **Ctrl+C**.
2. Right-click another control, on any track, and choose **Paste automation**.

A whole lane takes the place of the one that was there. A stretch goes to the same place in the song, and the rest of the lane stays.
If the other control has another range, the curve keeps its height.

## Move all automation of a track

1. Right-click a control of the track that has a lane and choose **Move all of the track…**, or press **Ctrl+K** and type
   "Move all automation".
2. Type a number of beats, such as **2** or **1/4**.
3. Click **Earlier** or **Later**, again and again if you like. Each click is one step for **Undo**.

What would lie before the beginning of the song is cut off.

## Put in a shape

1. Select a stretch of time in the lane.
2. Right-click it. Under **Length of a shape**, choose how long one round lasts. The lengths follow the grid.
3. Click **Ramp up**, **Ramp down**, **Sine**, **Triangle** or **Steps**, or press **1** to **5** in the lane.

The shape goes from the lowest to the highest value that the curve had there. If the curve was flat, the shape goes from there to the
farther end of the lane. Rounds repeat until the end of the selected time.

## Automate a plugin

The Bloodline Companion app must be running, in a version that lists settings. Bloodline says so if yours is too old.

1. Click **FX** on the track and select the [plugin](words.md#plugin). For an instrument, open its panel.
2. Click **Automate a setting…**. If you just turned the knob you mean in the plugin's own window, click **Last knob moved**.
   Otherwise type part of its name and click it.
3. Draw in the lane that opens. It shows values the way the plugin writes them, such as 2.4 kHz.

While it has a lane, the knob follows the lane and not your hand. If a plugin loses a setting, its lane stays and is marked
as missing. To remove such lanes, press **Ctrl+K**, choose **Automation of settings that are gone…** and click **Remove** or
**Remove all**. Only plugins that are open are checked.

## Record your moves

Move a control while you listen, and Bloodline writes the lane for you.

1. Click **Write** beside **Automation**, or at the top of the [mixer](words.md#mixer). It turns red.
2. Play the song.
3. Drag a volume, a pan, a [send](words.md#send) or a setting of an effect or instrument. You hear it at once,
   and the control is red while you hold it.
4. Let go. The control returns to what its lane had, within a fifth of a second. A control that had no lane
   stays where you left it.

The red line in an open lane shows what is being written. Only the stretch in which you hold the control is written, even if you hold it still. An arrow key holds it for
half a second. Press **Escape** before you let go to forget a move.

Everything from play to stop is one step for **Undo**, unless you change something else in between.

- **In a loop** you can hold on past the end. The next round writes over the one before.
- **If you jump** to another place while holding, writing goes on there. Nothing is written in between.
- **In the window of a plugin** you can turn a knob too. While you hold it, the lane is silent, and letting go writes it. This
  needs a Bloodline Companion that is new enough; Bloodline says so once if yours is not.
- **While you record** sound or notes, moves are written too. What you hold when the recording ends is written up to there.

## Touch, Stay or Trim

Click the small arrow beside **Write** to choose how moves are written. The choice counts until you change it. For **Stay** and
**Trim** the button shows that word instead of **Write**.

- **Touch** writes while you hold a control, as described above.
- **Stay** goes on with the last value after you let go, until the song stops. Use it to set a level for the rest of the song. In a
  [loop](words.md#loop) it soon covers the whole loop. Move the control again whenever you like. **Escape** forgets only the move in your hand.
- **Trim** keeps the lane that is there and raises or lowers it by what you move. Pull a [fader](words.md#fader) down by 2 dB and hold it, and
  everything that passes is 2 dB lower, with its rises and falls. A control without a lane just moves, as if **Write** were off.

A level at silence stays silent in a trim. If you trim a knob in the window of a plugin, you hear the knob where you hold it, and
the trimmed lane once you let go.

Bloodline keeps few points: it leaves out those that change a level by at most 0.1 dB, or another setting by an amount nobody
hears.

## Choose what to change

Click the name beside the lane, such as **Track / Volume**, to choose another control of the track:
its pan, its sends, or a setting of its instrument or effects. **+ Lane** opens one more lane below.

You can also start from the control. Right-click a slider, a mixer fader or an effect
setting and choose **Show automation lane**. The Main track has a lane for its volume and
for its effects. To open the lanes of another track, right-click its name and choose
**Show automation**.

**Hide** closes a lane, and its automation still plays. **Delete** beside a lane removes its automation.
The **Automation** button hides all lanes and shows them again.

## Move clips with their automation

What the lanes of a track do below a clip goes along when you move, copy, paste, repeat or delete the clip.
If you make a clip shorter, the automation below the part that you cut off goes too. After a split, each part has its own.
The rest of the lane stays as it was. To leave automation in place, click the button with a clip and a
curve, beside **Automation**, so that it is no longer blue. This browser remembers your choice.

On another track, volume, pan and sends go along. So do the settings of an effect or instrument if that track has one
of the same kind. What finds no match stays behind, and the status bar says so.

## Why won't this slider move?

A blue control follows its lane. Change the lane, or right-click the control and choose
**Delete automation** to set it by hand again. To change it by ear, use **Write**.

## Make a setting move by itself

Right-click a setting of an effect or instrument, a volume, a pan or a send and choose **Move by
itself**. It [swings](words.md#swing) up and down in time with the song, without a lane. In the panel you choose:

- **Shape:** how it moves, for example smoothly (**Sine**) or in jumps (**Square**).
  **Steps** goes through a row of up to 32 values: drag across the bars to draw them. **Random**
  jumps to a new value each time. **Other random values** draws again. The same place in the song
  always gets the same value, in an export too.
- **Length:** how long one round takes, from a sixteenth note to eight bars. For **Random**, how
  long each value stays.
- **Amount:** how far it goes to either side.
- **Drawn:** click in the drawing to add a point and drag it. Double-click a point to remove it. Points
  hold on to sixteenths of the round. Hold **Alt** to place them freely.
- **Follow track:** the setting moves with the loudness of a track you choose, for example a [filter](words.md#filter)
  that opens with the drums. [**Attack**](words.md#attack) and [**Release**](words.md#release) say how fast it comes and goes. An amount
  with a minus moves it down. The track still counts while it is [muted](words.md#mute).
- **Played:** on a track with an instrument, what you play there moves the setting instead of the song. **Mod wheel**,
  **Pressure**, **Pedal** and **Pitch wheel** go with your keyboard, so the wheel can open the filter of an effect.
  Wheels and pressure recorded in a clip move the setting again when it plays, and in an export. The pedal works only
  while you play. **Strength** moves it further for harder notes, **Key** up for keys above middle C and down below, and
  **Random note** to another place for each note. Settings that every note has for itself, such as the cutoff of the
  [synth](words.md#synthesiser), do this for each note. All others follow the last note. An amount with a minus turns the movement around.
  It is not offered on a track with a plugin or a [frozen](words.md#freeze) one. A track cannot be frozen while **Played** moves its volume,
  pan or a send, because frozen audio has no notes.
- **Start with each note:** offered for settings of an instrument that every note has for itself,
  such as the cutoff of the synth. Each note then begins its own round.

To move another setting the same way, right-click this one and choose **Copy motion**, then
right-click the other and choose **Paste motion**. **Save sound…** keeps the motions of an effect or
instrument, except for those that follow a track.

The blue band on the slider shows how far it swings, and the red mark where it is now. Drag the
slider to move the middle. If the setting has a lane too, it swings around the lane. Right-click
and choose **Stop moving** to end it.

## Let a level or pan move by itself

Right-click a volume, a pan, a send or the volume of **Main** and choose **Move by itself**. A pan
with **Sine** drifts from side to side. A volume with **Steps** and a length of 1 bar becomes a
rhythm. The blue band shows how far it goes and the red mark where it is now. You can still drag
the control to move the middle, and **M** and **S** work as before. A volume also swings upwards,
so check the main meter. With **Follow track** and an amount with a minus, music steps back whenever
the voice sings, without a [compressor](words.md#compressor).

## Automate arpeggios and other effects on notes

The settings of the effects in front of an instrument, such as [**Arpeggiator**](words.md#arpeggiator), [**Chord**](words.md#chord) and [**Scale**](words.md#scale), have lanes too, and
**Write** records them. A note takes the settings that hold when it starts and keeps them to its end. An arpeggio
changes with its next step, so a lane for **Step** can go from eighths to sixteenths within one held chord. Keys that you
play while the song runs follow the lanes in the same way. Clips in the [launcher](words.md#launcher) do not: they use the values you
set by hand. These settings cannot **Move by itself**.

## Good to know

- Deleting an effect removes its lanes too. **Undo** brings both back.
- While the song plays, the open window of a plugin shows its knobs moving with their lanes.
- A switch, such as the ping-pong of a [delay](words.md#delay), changes halfway between two points.
