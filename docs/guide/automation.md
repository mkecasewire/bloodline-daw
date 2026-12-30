# Automation

An automation lane changes a control while the song plays: a volume that fades out, a pan
that wanders or an effect that comes in for the chorus. You hear it when you play the song,
and it is in the WAV you export.

## Draw a volume fade

1. Click the track you want to fade, then click **Automation** at the top right. A lane opens
   below the track.
2. Click in the lane where the fade should start.
3. Click further right and lower down, where the fade should end.

The level is steady before the first point and after the last one. In between it moves
evenly from point to point.

## Change the points

| I want to… | Do this |
| --- | --- |
| Move a point | Drag it. |
| Type its place or value | Click the point, then click a value beside the lane. |
| Ignore the grid | Hold **Alt** while you drag. |
| Select a stretch of time | Hold **Shift** and drag. |
| Draw freehand | Press **D** or click **Draw**, then drag. |
| Remove the selected points | Press **Delete**. |

Each drag, drawing or typed value is one step for **Undo**.

## Choose what to change

Click the name beside the lane, such as **Track / Volume**, to choose another control of the track:
its pan, its sends, or a setting of its instrument or effects. **+ Lane** opens one more lane below.

You can also start from the control. Right-click a slider, a mixer fader or an effect
setting and choose **Show automation lane**. The Main track has a lane for its volume and
for its effects. To open the lanes of another track, right-click its name and choose
**Show automation**.

**Hide** closes a lane, and its automation still plays. **Delete** beside a lane removes its automation.
The **Automation** button hides all lanes and shows them again.

## Why won't this slider move?

A blue control follows its lane. Change the lane, or right-click the control and choose
**Delete automation** to set it by hand again.

## Make a setting move by itself

Right-click a setting of an effect or instrument, a volume, a pan or a send and choose **Move by
itself**. It swings up and down in time with the song, without a lane. In the panel you choose:

- **Shape:** how it moves, for example smoothly (**Sine**) or in jumps (**Square**).
  **Steps** goes through a row of up to 32 values: drag across the bars to draw them. **Random**
  jumps to a new value each time. **Other random values** draws again. The same place in the song
  always gets the same value, in an export too.
- **Length:** how long one round takes, from a sixteenth note to eight bars. For **Random**, how
  long each value stays.
- **Amount:** how far it goes to either side.

The blue band on the slider shows how far it swings, and the red mark where it is now. Drag the
slider to move the middle. If the setting has a lane too, it swings around the lane. Right-click
and choose **Stop moving** to end it.

## Good to know

- Moving a clip does not move the automation below it.
- Deleting an effect removes its lanes too. **Undo** brings both back.
- Plugins on your computer have no lanes yet.
- A switch, such as the ping-pong of a delay, changes halfway between two points.
