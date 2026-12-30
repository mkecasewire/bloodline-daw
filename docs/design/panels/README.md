# Six panels for the workbench

These are **design choices**, drawn in [HTML and SVG](index.html). The host still runs the current interface.
The four source previews use peak envelopes from Bloodline's demo at 112 bpm. Additional parts, parameters and
take states illustrate proposed edits to that song. Start with the **wide** column. The compact column shows the
same controls when the normal clip detail would be hidden.

| Study | 1440 × 900 | 1280 × 720 | Alternative at 1440 × 900 |
|---|---|---|---|
| [Effects](#effects) | [Focus one](effects-1440.png) | [Compact](effects-1280.png) | [All five](effects-alt-1440.png) |
| [Instrument](#instrument) | [Synth](synth-1440.png) · [Sampler](sampler-1440.png) | [Synth](synth-1280.png) · [Sampler](sampler-1280.png) | |
| [Notes](#notes) | [Roll](notes-1440.png) | [Compact](notes-1280.png) | |
| [Automation](#automation) | [Separate lanes](automation-1440.png) | [Compact](automation-1280.png) | [Waveform behind curve](automation-alt-1440.png) |
| [Mixer](#mixer) | [Full desk](mixer-1440.png) | [Compact](mixer-1280.png) | [Docked](mixer-alt-1440.png) |
| [Recording](#recording) | [Pass list](recording-1440.png) | [Compact](recording-1280.png) | |

## Shared rules

- Keep the 40 px transport, 28 px map, 208 px file list, 248 px track column and 22 px status line of
  [the current theme](../../../app/theme.blood). Use square 23 px buttons, 11 px labels and tabular digits.
  The new Mixer and Record controls share the bar. Below 1240 px follow the current collapse order, keeping
  recording state and Stop visible. Click the project name for displaced commands.
- Click a track name to target it. FX opens Effects, a note clip opens Notes on double-click and R opens
  Recording. The dock replaces clip detail. Its coloured end always names the target. Tabs switch without
  clearing the arrangement selection. Close restores the previous view, scroll and focus. Never switch the
  target in the middle of a gesture. An incompatible tab explains what to select or offers to create it.
- Keep automatic clip detail hidden below 760 px as today. Explicit panel requests always open. Reserve 288 px
  normally and 250 px in short windows, 370 or 306 for Notes. The arrangement scrolls to reveal the selected
  track. Below 640 px height maximise the requested panel between transport and status. Below 960 px width
  collapse files, then scroll parameter groups horizontally at a minimum width of 164 px. Pin the selected
  object and Close. Vertical overflow scrolls within the panel. Do not shrink text or pointer targets.
- Click buttons once to act. Repeated clicks on switches toggle. A second click on a selected tab leaves it open.
  A field with choices opens a menu. Click a value to focus, drag horizontally or up to increase, Shift for
  one tenth speed. Double-click or Enter opens a text field in the displayed unit. Enter validates and commits,
  Escape restores, invalid input stays selected with the range in the status bar. A menu's Reset restores
  the catalogue default. Frequency and time use a log travel scale with zero as a separate endpoint.
- Tab and Shift+Tab move through groups. Arrows move between entries or adjust the focused value by its displayed
  step. Shift gives fine steps, Home and End reach the limits inside an editor. Enter activates a button.
  Escape dismisses a menu, cancels a drag or closes a panel, in that order. Space retains transport outside
  text input. Ctrl means Command on macOS. Ignore panel keys in text fields. One gesture is one session undo,
  including changes to multiple objects. View changes, audition and selection have no undo entry.
- Use named buttons with values and descriptions as in [widgets](../../../app/widgets.blood), including numeric
  fields beside graphs. Keep the visible focus outline and announce selection and value on commit. Paint
  marks, handles and filled regions as rectangles. Use at most 160 segments for the EQ response. Tile other
  lines in batches of at most 192 per canvas with a shared endpoint. Clip to the visible range and decimate
  dense curves for display only. Use separate paint calls for text and controls. No slider role or icon font
  required. Touch uses enlarged hit areas, a tap for focus and a second tap on the value to type.

## Effects

![Equaliser in the track effects dock](effects-1440.png)

**Choose the list and one editor.** [Side by side](effects-alt-1440.png) exposes several mixes at once but
loses the curve and has to hide controls. In the chosen version a long name truncates before its On button.
The left column shows five rows even at 720 px. At 16, scroll the list only. Show the selected index and total,
pin Add and the move buttons, and reveal the selection after every move. Add at 16 explains the limit.

1. Click Add, select a kind and insert after the focused row or at the end. Select its name to edit. On bypasses
   in place, retaining settings and lanes. Drag a name to an insertion rule, with edge scrolling. Commit on
   release so the chain dips once. Up/Down buttons or Alt+Up/Down move by one slot. Delete or Remove names
   affected lanes before confirmation. Undo restores those lanes and their target ids.
2. Preset opens a filtered menu for that device kind. Pick one to replace its parameter values in a single
   edit. Keep identity, bypass and automation. Save as stores a local named copy. Confirm overwriting a name.
   Modified means the base values differ. A lane badge links to its controlling lane. Do not imply that
   changing the underlying knob overrides automation.
3. The Equaliser has four numbered square handles. Click a handle or its band number to inspect. Drag horizontally
   in log Hz and vertically in dB. Use the Q field for width. Double-click a handle to type frequency, then Tab
   to gain. Each band has On and a shape menu. Low and high cuts disable gain. Reset band affects that band only.
   Show lane offers the last touched parameter. The drawing is the combined response, including enabled bands.
4. Reuse the field grid for Compressor (threshold, ratio, attack, release, knee, makeup, mix), Delay (time,
   feedback, low/high cut, mix), Reverb (size, decay, pre-delay, damping, low cut, mix) and Limiter (ceiling,
   release). Read the exact switches and limits from the device tables. Hide no parameters in the selected
   editor. In a narrow panel put the numeric inspector below the chart. Scroll the editor separately from the list.

## Instrument

![Synth with the Bass preset](synth-1440.png)

![Sampler with a looped source](sampler-1280.png)

One instrument per ordinary track. Audio and its instrument feed the same effects. The track strip keeps its
target even if the user selects another file. A group or return explains why it has no instrument.

- Clicking Instrument on an empty track offers Synth or Sampler. Switching kinds asks before replacing the
  device and losing its lanes. Cancel keeps sound and focus. Turning it Off leaves the note clips. The menu
  also offers Remove. Show notes returns to the last note selection on this track.
- **Synth.** The Bass study uses the actual values from [presets](../../../synth/presets.blood).
  Wave opens Saw, Pulse, Triangle or Sine. Pulse width stays visible and explains when inactive. Select a
  preset by name or step through with Previous/Next. A change edits all 23 values once. A modified preset
  asks before discarding edits. Amp and filter envelopes have independent rows and units. The filter sketch
  reflects cutoff and resonance. Edit via the matching fields.
- **Sampler.** Drag a file from the list onto the waveform or choose Replace. Reveal file selects the original.
  Keep the previous assignment until decoding succeeds. Drag Start, End or Loop start by its label. Clamp
  to source bounds with Start before End and Loop start inside the window. Click a handle then use Left/Right
  for a source frame, Shift for ten. Double-click the corresponding percentage to type. Crossfade is in seconds
  and cannot exceed the loop. Loop off leaves the points visible but disabled. State explicitly that loop edits
  start on the next note. Root accepts a note name or MIDI number. Retain the underlying file unchanged.
- At narrow widths make the graph and pitch/amp groups separate stops in a scroller. Keep the file name and
  Replace accessible even if the waveform is absent. Missing audio displays its name and Relink.

## Notes

![Two note clips sharing the roll](notes-1440.png)

- Choose an ordinary track, select a time range, then **+ New note clip** in Notes. Without a range, use a bar
  from the start marker. Double-clicking empty space with Draw in the note lane is the same command at the clicked
  grid line. Preview any covered clips and ask before the usual trim or split. The new clip owns an empty
  note list, opens the roll and offers an instrument if silent.
- Shift-select clips in the arrangement to overlay them against the same song ruler. The active clip is solid
  with a selected list row. Other notes use pale track colours and outlines. Click their row to make one active.
  All placement and deletion is restricted to that list. Shared note lists fork on the first edit.
- Click a key to hear it, release on pointer up, cancellation, blur or panel change. No instrument means a
  silent key and an explanation. Scale tints matching rows. It does not retune existing notes. The scale menu
  selects root and kind. Quantise previews grid, strength and changed starts before Apply.
- In Draw, click inserts one grid unit. Drag to draw a length. In Select, drag empty grid to marquee. Double-click
  empty grid inserts in either tool. Click a note to select, Shift-click toggles, drag body to move, right edge
  to resize. Double-click a note opens its fields. Alt ignores snap. Constrain pitch to MIDI range, clip bounds
  and minimum length. The later onset cuts a previous note of the same pitch. Reject identical onset and pitch
  duplicates. Show the cut before committing. Velocity columns move vertically. For a chord, select a pitch first
  to bring that note's column forward. Display 1–127, store a fraction. Mute is separate.
- D and V select Draw and Select in the roll. Arrows move one grid unit or semitone. Shift+Left/Right changes
  length. Delete removes selected notes. Ctrl+D duplicates after the selection. Wheel scrolls pitch, Shift+wheel
  scrolls time, Ctrl+wheel zooms at the pointer. Zoom buttons use the selection centre. Pin keys and velocity,
  scroll pitches at a minimum of 11 px per row and hide alternate ruler labels before they touch.

## Automation

![Separate lanes with a folded Bass track](automation-1440.png)

**Choose a separate lane** below its track. This keeps clip trims and point edits distinct. The
[waveform comparison](automation-alt-1440.png) helps line up an echo with a transient but makes small
moves hard to see. If adopted, keep its waveform read-only. The two studies use identical point positions.

1. Automation in the track column shows or hides the last lane set. Show lane on a parameter opens and
   selects its lane. + Lane first offers Track volume and pan, then instruments, effects by slot and name,
   and sends by return. Choose a parameter by name and unit. Select an existing lane rather than duplicating
   it. Reordering effects changes their displayed slot while retaining automation by device id.
2. Choosing a target previews its current value. The first inserted point creates the lane. An empty preview
   does not override a knob. A lane owns the parameter while present, even hidden. Show its current value at
   the playhead. Hide preserves the points. Delete lane asks for confirmation and restores the base value.
   The same happens after deleting the last point. Delete device names the lanes that will go with it.
3. Click empty space to insert a point, drag it in time and value. Alt suspends snap. Shift-drag slows the
   value. Click a point to select, Shift-click toggles, drag a blank area with Shift to select a range.
   Double-click a point to type beat and value. Delete removes selected points. Right-click offers Add jump,
   creating a second point at the same beat. The first gives the incoming value, the second the outgoing
   value. A third replaces the outgoing one. Tab cycles coincident handles in that order.
4. Left/Right moves selected points by the grid, Up/Down by a value step. Insert at the playhead with Enter
   on a focused empty lane. Keep the anchor value outside the point range. Draw linear segments in elapsed
   time and stepped choices for switches. The numbers are definitive when handles coincide.
5. Drag the bottom boundary to resize from 72 to 320 px. Double-click it to return to 104 px. Folding the
   track hides all its lanes and shows their count. Expand restores their heights. Scroll to reveal the
   current parameter and preserve the same beat under the pointer. At 720 px give the selected lane
   priority, then scroll vertically. Never shrink the audio lane to make room for its points.

## Mixer

![Mixer with a group, members, two returns and Main](mixer-1440.png)

**Choose the full desk.** The [docked alternative](mixer-alt-1440.png) keeps the playhead in view but turns
sends and effects into extra clicks. Use the same transport and map in either. Click Mixer or press M outside
text entry to enter. Arrangement or M restores the song viewport. Escape first closes an editor, then returns.
Keep the current track selected across both views. Double-click its strip title to edit the name.

- One strip per track in order. Group before members. A destination field offers earlier eligible groups and
  Main. Indent members in the destination menu. + Group creates a group before the selected ordinary tracks
  and routes them in one gesture. Ungroup keeps members. Confirm a delete that also removes members. + Return
  creates a return with no sends or solo. Keep Main pinned right. A return deletion names and removes affected
  sends in one gesture. The Main strip goes to the output.
- FX names open the shared dock and select the device. + Add and bypass work as in Effects. Use a scrolling
  insert list after five slots. The full desk lists returns by name with post-fader levels. Click Off to
  add a send at zero, adjust it using the common field rules, or use Remove in its menu. No duplicate
  destination. Scroll long send lists together across strips. Returns and Main have no send controls.
- Drag the level handle or click the rail. Double-click the readout to type dB. Reset in the menu gives unity.
  Pan resets to centre. Show stereo peaks and a held overload mark. Click the mark to clear it. Mute affects
  the sends too. Solo follows group membership and leaves returns audible. A user's own mute still wins.
  M and S **buttons** refer to the strip. The M **key** changes views. Arrows traverse strips when a title
  has focus. Tab visits that strip's interactive fields in reading order.
- Keep strips at least 110 px wide. Scroll sideways by wheel with Shift, pan or the focused strip's arrow
  keys. Retain levels, M/S and meters first. Below 640 px collapse the insert and send lists to counts as in
  the alternative. Opening a list replaces the other temporarily. Never overlap a meter and a fader.

## Recording

![Armed lead and three passes](recording-1440.png)

Start with one armed ordinary track, as in the [recording design](../devices-and-notes.md).
The pass list uses the detail space. It leaves the other tracks visible and separates take selection from
moving a clip. Keep the Record button and the status line visible while the panel is closed.

1. Click R on the target. Ask for access on this gesture only. A second R disarms. Arming another track
   moves the single arm. Denial leaves the song playable with a retry link. Input chooses device and channel
   or stereo pair. Watch the input peak before the track fader. Click the held reading to clear it. The
   fader does not set hardware gain. Do not enable input monitoring implicitly.
2. Choose Off, one bar or two in Count-in. Click Record or press R with the recording panel focused to
   begin at the start marker or loop start. With no armed track, open the panel and highlight the arm step.
   Show the remaining beats in the transport before the first pass. Escape in count-in cancels. During a
   take, changing inputs, arming another strip, undo, seeking, deleting the track, changing tempo or changing
   the loop is disabled with a reason. R and Stop recording finish the take. Space or transport Stop also
   stops playback. Escape during recording closes the panel without throwing away audio.
3. Keep the current pass red and grow the waveform only as data arrives. The other passes remain visible.
   Take buttons become active on stop, after import completes. Choose the last complete pass initially.
   With no complete pass keep the partial one. Pad its unwritten end as in the device design. Name an
   interrupted take explicitly. Show an unplugged input or storage failure with recovery options.
4. Click a take or use Up/Down then Enter to change which pass plays. Double-click opens that pass in Clip.
   Split in the arrangement before choosing different passes for sections. Each choice is one edit.
   Recording itself is one undo step. Selecting or scrolling the pass list while recording never switches sound.
   Dragging the pass previews navigates time after stop and never moves audio. Use the ordinary clip controls
   to trim.
5. At 720 px show three rows and scroll older passes. Keep input, meter, stop and the current pass reachable.
   In very narrow space switch between Input and Takes while retaining status and Stop.

## Inspecting the drawings

Open [index.html](index.html) in a browser at either target viewport with a query such as
`?view=effects`, `?view=synth`, `?view=sampler`, `?view=notes`, `?view=automation`, `?view=mixer` or
`?view=recording`. Append `&alt=1` for the three comparisons above at 1440. The SVG uses embedded peak
data, no external resources. Capture the viewport at device scale 1. These static studies specify behaviour
for later work in Blood. They contain no live editing or audio input.
