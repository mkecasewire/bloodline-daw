# Clip launcher

**Proposal for review.** Put a second source selector on each ordinary track, before its instrument and effects.
A drummer can try a different verse while the bass and vocal follow the arrangement. **Back** hands just the drums
back to the moving playhead. **All back** restores the song. Changing views never changes what plays.

The [device design](devices-and-notes.md) supplies the strip, source units, note rules, delay compensation, material
number and 64-frame steps. [Today's contract](../architecture.md) still has plan 1. The structures below are additions
for later pull requests. Nothing needs to run on a timer in the page to make a musical boundary.

## What a player sees

At bar 7 beat 3 the drums are playing a four-beat loop. The bass is playing a six-beat loop. The player has just
asked for the Break row. Both changes will land at bar 8. The empty Keys square leaves the keyboard player alone.

```text
 Night Ferry   [Song] [Grid]   122.00   4/4   [Stop]   7.3.1   [Bar v]   [Capture]   [All back]
 Project audio      Row             Drums                Bass                 Keys
 Filter by name     [Stop grid]     [Back] [Stop]        [Back] [Stop]        Song
 drums_verse        01 Intro  [Go]  [Go] Hats       4    Stop                 [Go] Air        8
 drums_chorus       02 Verse  [Go]  Live Kit        4    Live Walking    6    [Go] Rhodes     8
 bass_verse         03 Break  [Go]  Next Fill       4    Next Stop            .
 bass_chorus        04 Main   [Go]  [Go] Open       8    [Go] Bass B     8    [Go] Pad       16
                    [+ Row]         -4.5 dB    M S       -7.0 dB    M S       -9.5 dB     M S
 Fill  /  Drums     [Once]  [4 beats]  [Then: Main / Open]                   [Back to song]
 Changes at 8.1.1   Drums and Bass                                          Sound on, 48 kHz
```

Use [the workbench](a-neutral-workbench.png) and the values in `app/theme.blood`. Keep the 40 px bar, 208 px file
list, 156 px detail and 22 px status. Replace the map and lanes with a grid. Pin a 144 px row column, track headers
above and level, M, S and meters below. At 1440 px, eight 136 px tracks fit. At 1280 px, six fit. Scroll both axes
independently and paint only visible cells. Under 760 px height use a **Details** sheet instead of squeezing rows.
Collapse the file list first on narrow screens. Keep the row and track titles visible while scrolling.

Use square fields, a 4 px track-colour strip and existing text sizes. An empty cell is lane grey. The original marks
are a blue two-bar underline for **Next**, a growing black baseline for **Live**, a solid square for **Stop** and two
stacked short bars for **Back**. Draw with rectangles and keep the words. A thin black outline marks selection.
Show a second focus ring on keyboard focus. A hatched edge and **Missing** replace Go for an unavailable source.
The header always says Song, Live or Stopped, also in Song view. A queued action shows its target bar and beat on
focus. Speak changes once on acknowledgement, never once per progress tick.

| Intent | Mouse and touch | Keyboard with grid focus |
|---|---|---|
| Inspect, edit | Select the body, double-click or tap Details for the clip editor. A name double-click renames | Arrows move focus, Home/End move across a row, F2 renames, Enter opens details |
| Perform | Click or tap the separate Go area. Row Go fires the row. Next cancels the waiting action | Return from details with Escape. L launches the focused cell, Shift+L its row, Escape cancels its waiting action |
| Stop or return | Track Stop silences its sources. Back restores Song. Global buttons address all live or queued tracks | X stops that track, B returns it, Shift+B returns all. Space remains transport |
| Populate | Drop from files or drag a song clip onto a cell to copy. Drag a cell by its name to move, Ctrl/Option copies. Confirm replacement | Copy and paste by the app shortcuts. Delete clears, the cell menu offers Insert stop and New notes |
| Navigate | Wheel or two-finger pan. Touch has 44 px targets and a separate Move handle after selection | Tab enters/leaves the grid as one stop. The focused cell scrolls into view |

Do not trigger on pointer down. A cancelled gesture or a scroll never launches. Suppress grid shortcuts in text fields.
Touch rows grow from 48 to 60 px. A long press opens the same menu as a right click. Selection and scrolling remain local.

## Saved edits and live state

- Add ordered rows with stable ids and names to Project, and sparse cells keyed by row and track ids. Share the project
  id allocator. A missing cell means **hold**, even when the track is on Song. An explicit Stop cell means silence.
  Each clip cell owns a new id, name, ordinary source window, gain, fades and take, a mode (Loop or Once), and an
  end action (Stop, Back or another clip id on that track). The window defines the cycle. The cell has no timeline
  start. Initially Loop repeats and Once stops. An explicit follow replaces that default at the first end. To repeat
  a sequence, point its last member back to its first. No row-wide end time.
- Keep the device design's units. Plain audio lasts its source seconds. Notes and stretched audio last their source
  beats. Clip start is local zero. Last frame excluded. Do not pad a short clip to a bar. At 120 bpm a four-beat
  and a six-beat clip meet again after 12 beats. A plain two-second recording stays two seconds even at 90 bpm.
- New projects have no rows. Bump the file version on introduction. Reject duplicate coordinates, bad ids or windows,
  non-finite times, invalid kinds, links off track, groups and returns as destinations, and cycles shorter than
  a sixteenth beat or 20 ms at playback speed, whichever is longer. Validate again after tempo edits. Bound rows
  at 64 and ordinary columns at the project track limit. Count occupied clips and placed notes against the same
  10,000 and 200,000 budgets as Song. Count Stop entries separately within the grid dimensions. An empty or Stop
  follow target is invalid. Deleting a target changes its incoming links to Stop in the same edit.
- Row edits, clip edits, assignments, follow settings and copies use normal session gestures and undo. A duplicate
  shares immutable audio or note data until edited. Moving a track moves its column. Protect sources referenced by
  cells, takes, retained history and live engine banks from collection. A load resets all tracks to Song.
- **Playing** includes launch, cancel, stop, Back, view, focus and quantisation choice. None modifies Project or
  consumes undo. The engine holds one current choice (Song, Stopped, or cell plus cycle origin) and at most one
  waiting choice per track. The app displays acknowledged state with a distinct temporary Sending label.
  A track in Stopped still has effects tails. Track mute and solo sit downstream and never reset the cycle.

## A launch on the audio clock

1. At a gesture, send one command through the worklet port with a transport generation, increasing sequence,
   installed material number, action, stable track/cell or row id and grid (Now, Beat, Bar). Include the expected
   queue sequence for a cancellation. Check generation, ids, readiness and capacity before accepting any part.
   Row Go expands on the audio side from a prepared row index. Take all non-hold members together or reject the row
   with a reason. Starting from rest starts the song at its marker and fires the requested sources on that first
   frame, regardless of grid. Count-in ends on that frame.
2. Let F be the first **unrendered input frame** at acceptance. Now means F. Beat and Bar choose the first grid
   boundary whose rounded frame is at least F, including equality. Use the session tempo and meter segments carried
   in the material, shared rounding with Song and absolute positions from the segment origin. At a meter change
   start a bar. If the browser misses a boundary it gets the next one. Acknowledge the actual target, never
   backdate audio. Add output compensation only when displaying progress. At 48 kHz and 120 bpm, with a bar at
   frame 96,000 and F = 95,950, a 128-frame call plays 50 frames of the old source and 78 of the new one.
3. Later accepted commands replace the pending action **on the tracks they address**, even if scheduled later.
   Keep unaffected members of an older row. A stale cancellation cannot cancel a replacement. A second Go on
   the current clip retriggers from zero. All back includes stopped tracks and cancels future overrides.
   Stop grid silences all ordinary tracks, including those following Song. Transport Stop clears the queue,
   restores Song for next start and runs the usual release and tail rules.
4. A seek cancels waiting actions, resets live tracks to Song and changes generation. An arrangement wrap keeps
   live cycles running on elapsed render frames. Song tracks wrap. Compute the next grid point along that path,
   counting the wrap itself as a boundary if it arrives first, even for a short off-grid loop. A tempo, loop or
   meter edit re-evaluates waiting musical targets from the first frame under the new plan and acknowledges them.
   Now commands already executed stay put.
5. At a frame apply a due plan swap first, then transport discontinuities, then explicit choices, then natural ends
   on untouched tracks. At a tie explicit wins. Recompute the next cycle from the original phase and cumulative
   unrounded duration to avoid a frame of drift per repeat. Beat windows integrate elapsed beats across tempo
   boundaries and wraps. A plain source uses elapsed seconds. Advance directly to the next event, never scan the
   entire grid per frame.

### Plan and render contract

Keep a complete desired project in `session`. A launch is a transport request like Play. It cannot introduce
a sample, change a note, or supply a parameter. Extend the next free plan version with counts and checked offsets
for row membership, cells, local notes, timing segments and follow targets in **whole material**. On a small plan
all remain identical under the material number, including their order, targets, tempo and available render ids.
Use the existing code 11 recovery for mismatched reuse. An offline bounce asks for Song and excludes any unrecorded
performance. Include grid sources in the host's sample discovery and upload bookkeeping.

Session computes a shared beat-to-seconds map. A cell can start anywhere, so a list of placed note times in seconds
cannot serve it. For the initial constant-tempo version compile local onset/end seconds in session. For a tempo map,
add local beat coordinates and a bounded segment cursor for live sources only. Split at segment boundaries and use
the same conversion as placed notes. A stretched cycle crossing a tempo change requires a prepared piece for each
speed or the device design's temporary resampling path. Disable such launches until that path exists. Keep ordinary
arrangement times in seconds throughout.

At plan preparation build indexes, validate counts before multiplying, pin samples, allocate voice and fade
scratch, and map track ids to slots. Reject invalid input without touching the working bank. A newly installed
whole plan reconciles by stable ids. An unchanged playing cell retains phase. Changed source or window restarts
at the swap, a removed cell falls back to Song, a removed track dips away. Reject invalidated queued targets with
a notice. Renames and mix changes never retrigger. While a newer bank waits, accept commands only for the active
generation and revalidate at swap. Preserve the existing latest-plan rule and bounded bank count.

Cut the device design's steps at launches, local ends, wraps and note events. Mix only one selected source per
track plus a bounded outgoing fade. On replacement, ramp down old audio while ramping in new audio over 3 ms,
limited by both available windows. Start the new source exactly on the boundary. At known ends pre-fade the last
1 ms of audio, clamp to half a short window, then fade the new head in. For an unexpected stop use a 5 ms release.
If interrupted mid-fade, retain the last mixed sample as a decaying correction on that strip rather than growing
a list of old sources. Run the chain once and keep its tails. Never allocate, resize a queue, read storage or
post per-frame messages in `bl_render`.

On a switch release departing keys before incoming onsets. Cut notes at the window end, reconcile the 128 held
keys on plans, mute, seek and wrap as in the device design. A continuing live source compares against **its local
phase**. Returning to Song uses seek rules at the current playhead, including late entry only for long notes.
An edit alone never fires an old onset. Automation follows the song even while a cell plays. Keep the same
latency compensation, return paths and output timestamp for every source.

## Capture a performance

**Capture** records source decisions made by the engine. Recording button presses in the page would move late
launches onto the wrong beat. Flattening immediately to ordinary clips would lose silent overrides, sub-millisecond
cuts, release events and retriggers.

Start with a stopped transport, no arrangement loop, all tracks on Song and reset devices. Choose the start marker.
Arm Capture then Play or Go. Use one linear pass at a fixed rate. During it lock project edits, undo, seeks, loop
changes, external input, live parameter writes and device changes. Existing automation runs. Keep launch, cancel,
Stop, Back and transport Stop available. Prevent capture with missing media, unfinished renders or load shedding.
A loop **inside a cell** is fine. Explain these conditions alongside the disabled button.

1. Before arming, pin the baseline project and all source versions. Reserve a fixed event log and final Stop
   record. Write a batch per actual transition with monotonic frame relative to the marker, track id, source
   id or Stop/Song, local phase, transition type and sequence. Include resolved follows and repeats. Omit
   cancelled commands. The worklet drains through a bounded, acknowledged buffer outside render. Never drop a
   record silently. If the next batch will not fit, end before it and offer the exact prefix with a warning.
2. On stop, compare the returned generation, continuity, count and final frame. A missing batch, engine reset or
   a change in the locked baseline offers discard or a verified prefix only. Never publish a partial take as whole.
   Keep the log outside Project until accepted. Cancel discards it. A finished take with no overrides changes nothing.
3. Commit a **performance region** on the arrangement in one session gesture, from marker through stop.
   Store rate, start beat, tempo reference, length in frames, the ordered transitions and immutable snapshots of
   the cell windows and referenced sources used. Preserve the underlying song. Draw coloured spans and explicit
   silent gaps over the tracks. Back exposes the underlying clips from its frame. Reject overlapping performance
   regions on the same track or offer Replace with a preview. Check history, file and event budgets before committing.
   Undo removes the whole take and restores any replaced regions. Redo needs no connected worklet.
4. Include regions in whole material. Play and export through the **same** selector and transition code with
   recorded decisions taking precedence over automatic follows. A manual live override wins over that layer.
   Seeking into a region binary-searches the last choice and derives phase from elapsed time. At the right edge
   restore Song. To audition the exact pass, reset, play from the same marker to the recorded stop and run out tails.
   In a longer song playback continues after the region. Deleting or editing the grid cannot rewrite the take.

Exact means the same engine events on the same frames, including fade and release decisions, at the original
rate, device settings, source data, tempo and initial state. Require repeatable instrument seeds. Verify against a
second render sample for sample. At another rate round each absolute event time once and keep sequence order.
Later mix edits intentionally remix the performance. A tempo edit keeps the region anchored to its start beat
and its interior in elapsed time, with a warning. For an immutable sound print, bounce the pass. A future
**Make clips** command may split spans at repeats and use the usual winning-clip rule, with a preview of rounding loss.

## Bounds and work order

Estimates for 32 tracks × 64 rows, all 2,048 cells filled, excluding source samples and devices already in the song.

| Item | Calculation | Bytes |
|---|---|---:|
| Cell descriptors | 2,048 × 16 f64 words | 262,144 |
| Dense lookup assembled at plan time | 2,048 × 4 | 8,192 |
| Active and waiting records | 32 × 2 × 64 | 4,096 |
| Optional 32 notes in every cell | 65,536 × 4 f64 words | 2,097,152 |
| Capture reserve per buffer | 65,536 × 32-byte packed records | 2,097,152 |

Three prepared banks of descriptors, lookup and notes cost about 6.8 MiB. Two capture buffers add 4 MiB. A 32-track
row costs 1,024 bytes in the log. At two such rows per second one buffer covers 1,024 seconds without draining.
Cap a take at 65,536 transitions and count saved records against history. Charge sessions for occupied cells and
recorded transitions on every undo snapshot. Check the existing file limit before save. Audio dominates memory.
At 48 kHz a distinct stereo second in every cell would take 750 MiB. Pin only the working set, prefetch the next
row and its follows, and disable Go until the selected batch is resident. Never evict an active, fading or queued
sample. The 1,000-sample limit already rules out 2,048 distinct recordings, so share sources and windows.

A step examines 32 active choices plus due events. At 48 kHz that is about 24,000 track checks per second before
extra cuts. One row launch does at most 32 changes. Paint about eight columns and eleven rows, update progress
from the existing transport reports. These are sizing estimates, not measured budgets. Benchmark cold plan checks,
a full simultaneous switch and repeated retriggers at 48 and 96 kHz. Compare the 99th percentile with 2.67 and
1.33 ms respectively for a 128-frame block.

1. Add sparse rows, audio windows, validation, save, history and sample retention. Test old projects and round trips.
2. Compile the bank and switch one track Now. Prove identical event frames with 7, 64, 128 and 4,096-frame calls.
3. Add Bar, Beat, row batches, Stop, Back and the grid with keyboard and touch. **First release** lets someone
   audition and swap drum loops against the song. Use resident plain audio, constant tempo and Loop/Once.
4. Add explicit follows, prefetch and tempo segments. Exercise wrap, replacement and cancellation races.
5. Add note and stretched sources after the matching device steps. Test held keys and compensation through returns.
6. Add the recording log, region, undo, deterministic replay and export. Gate shipment on a null difference test
   for an uninterrupted pass, including a row fire inside a block and a last-frame return.

## Failure drills

| Situation | Expected result |
|---|---|
| A command arrives one frame after the bar | It targets the following bar and the UI shows the actual wait |
| Two row requests overlap on only the bass | The later request replaces the bass alone. The first row's other choices survive |
| Cancel arrives after the row fired | The sequence no longer matches. Report Already playing and leave the source alone |
| One member of a row is missing | Reject the whole row before changing pending choices. Show the missing file |
| An automatic follow reaches an unavailable sample | End with the normal fade and enter Stopped. Report the missing target once |
| A six-beat clip crosses a four-beat arrangement wrap | It continues with two beats left. Song tracks wrap |
| A short off-grid loop contains no bar line | The wrap is an eligible boundary. The queue cannot wait forever |
| A project file links a cell to itself | Valid if duration is safe. Each follow consumes time and at most one fires per track per frame |
| A note ends on the next cell's first note of the same pitch | Release before onset, one new end time, one running instrument |
| A device plan is dipping as a row is requested | Quantise against the active bank. Revalidate the row at swap and reject stale ids |
| A new whole plan deletes the live row | Return affected tracks to Song and cancel vanished targets. Undo brings back the cells silently |
| A tab sleeps through several changes | Resident cycles and follows run on the worklet. On wake replace displayed state from the latest report |
| A track changes its solo state mid-cycle | Advance phase while silent. On unmute enter only eligible long notes |
| Capture fills during a full row fire | Finish before the row using the reserved end record. Never record half a row |
| The page misses the final capture message | No commit until a complete acknowledged range arrives or a verified prefix is accepted |
| A user changes a grid window after capture | Replay reads the snapshot. Undoing the window edit does not alter the region |
| A file claims millions of cells | Refuse counts and lengths before allocating, leave the old project untouched |
