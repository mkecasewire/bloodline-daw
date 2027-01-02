# Change and repair recordings

[First song and guide index](README.md) · [Recording](recording.md) · [The arrangement](arrangement.md)

## Commands for one audio clip

Right-click the [clip](words.md#clip) and look under **Sound**, **Edit audio**, **Takes**, **Time**, **Stretch** or **Notes** for these. Each leaves the original recording in the project.

| Command | What it does |
| --- | --- |
| **Clean up…** | Takes out **Noise**, **Hum** or **Clicks**, makes pauses silent with **Silence**, or rebuilds clipped [**Peaks**](words.md#peak). Choose **Less room** to soften reflections after words. Start at 70% strength, compare before and after, then use **Hear what was removed**. If you hear the ends of words, lower **Strength**. At 0% the sound is unchanged. For noise you can drag over a place that holds nothing else. The panel stays open after **Apply**, so you can go on with the next fault. |
| **Remove a sound…** | Takes one cough, chair or phone out of a good take. See **Remove a sound from a take** below. |
| **Draw the wave…** | Repairs one click by hand, [sample](words.md#sample) by sample. See **Repair a click by drawing** below. |
| **Tidy a voice…** | Turns down pops, breaths and mouth clicks. See **Tidy a voice** below. |
| **Cover a word…** | Puts silence, a tone or something else over words that must not be heard. See **Cover a word** below. |
| **Correct pitch…** | Brings a sung line in tune. See below. |
| **Add backing voices…** | Sings along with a voice. See below. |
| **Match the timing…** | Moves the words of doubled voices to where the lead sings them. Needs two or more clips. See below. |
| **Beats…** | Makes a live recording keep time. See [Time and tempo](time.md). |
| **Effect…** | Puts one [effect](words.md#effect), such as a [reverb](words.md#reverb) or an amp, on just this clip. Choose **Effect** and set it, listen, then **Apply**. What rings on is kept for up to 10 seconds, as far as there is room before the next clip. |
| **Web effect…** | Works the same way with five extra effects from the DaisySP collection. |
| **Tempo and pitch…** | Makes a new recording that is longer, shorter, higher or lower. See [Time and tempo](time.md). |
| **Find key and chords** | Lists the most likely keys and the [chords](words.md#chord) with their times. |
| **Find its parts…** | Names the intro, verse and [chorus](words.md#chorus) of a finished song. See [Build the whole song](song-parts.md). |
| **Split into parts…** | Choose **Drums, bass, voice, rest**, hits and tones, a repeating backing and what changes, or the centre and sides of a [stereo](words.md#stereo) mix. |
| **Turn into notes…** | Writes a [note clip](notes.md) from a melody or a [beat](words.md#beat). |
| **Turn into drums…** | Makes a drum clip from beatboxing or taps on a table. See [Beatbox a rhythm](ideas.md). |
| **Play as instrument** | Plays the clip from the keys. **Put on a drum pad…** puts it on a pad. See [Play a clip as an instrument](sounds.md). |

## Edit one audio clip

Right-click one audio clip. **Edit audio › Turn upside down…** flips the [waveform](words.md#waveform) above
and below its centre line on both channels. This changes polarity. To play
backwards, open **Edit audio** and choose **Reverse**.

| Edit audio command | What changes |
| --- | --- |
| **Reverse** | Plays the selected clip from end to beginning. |
| **Swell before…** | Lets a reversed reverb grow into the clip. See below. |
| **Normalise…** | Changes the whole clip's level. Use **Highest peak** for the loudest instant in dBFS or **Loudness** for the overall level in [LUFS](words.md#lufs). Adjust the target with **−** and **+**. Loudness can fall short to keep peaks under −1 [dB](words.md#db). |
| **Remove silence at the ends** | Trims quiet ends. The part you keep stays in time. Pauses in the middle stay too. |
| **Make mono** | Combines left and right into one channel. |
| **Swap left and right** | Exchanges the two sides of a stereo clip. |
| **Remove offset** | Centres the waveform around zero. It leaves the timing alone. |

For **Normalise…** and **Turn upside down…**, wait for **Ready to compare**.
Listen with **Before** and **After**. **Stop** ends the preview or stops a job
in progress. **Retry** starts a stopped job again. **Apply** keeps the result.
**Cancel** leaves the clip alone.

**Swell before…** has a panel of its own. The other edits take effect straight away. **Remove silence at the ends** trims
the existing clip. The other commands under **Edit audio** make a new recording
of just the part the clip plays. Other clips using the original recording stay
as they were. Use **Undo** to go back.

## Cut out pauses

Select one or more audio clips, right-click and choose **Time › Cut out pauses…**. The waveform shows the sound that stays bright and the pauses dimmed.

- Adjust [**Threshold**](words.md#threshold) and **Shortest pause** to find the gaps, and **Before** and **After** to leave a little room around each phrase.
- Turn on **Close the gaps** to pack spoken words back-to-back from the start of the clip.
- With several clips selected, **Cut at the same places** cuts them together, and only where all are silent. It turns on by itself for
  clips on different [tracks](words.md#track) that sound at the same time, so that two voices stay in step when you close the gaps.
- To keep a short pause between phrases instead of none, set **Before** and **After** to half of it each.
- To take out breaths too, raise **Threshold** until they are dimmed.
- **+** and **−** under the picture zoom it, and the arrows move along the clip.
- **Listen** plays the song with the pauses cut out, from the left edge of the picture. **Stop listening**, or any change in the panel,
  brings the song back as it was.

Press **Cut out pauses** to remove the silence with short fades, or **Split only** to keep every piece in place. One **Undo** restores the original clips.
If a recording cannot be read, the panel says so and goes by the picture of the waveform instead.

## Tidy a voice

**Takes › Tidy a voice…** looks through an audio clip for three things and marks them below its picture: **Pops**, the thumps of
air on a p or b, **Breaths**, and **Clicks** of the lips and tongue. [Tidy a voice…](app)

1. Set how far each kind is turned down. Breaths only become quieter, because a voice without any sounds odd. Move a slider all the way
   to the right to take them out, or to the left to keep them as they are.
2. Click a mark to leave that place alone. It becomes a thin line. Click it again to turn it down.
   Marks that lie close together go as one until you zoom in.
3. Zoom in with **+** and move with the arrows. **Before** and **After** play the part in view, and **Hear what was removed** plays only
   what is taken away.
4. **Apply** puts a new recording in the clip, as one step to undo. The original recording stays in the project.

It can be wrong, so listen first. With music or much noise under the voice the panel warns you, because then the marks are often wrong.
Recordings at 8 kHz hold too little to tell an f from a breath.

## Cover a word

For a version that radio can play, some words must not be heard. Drag across the word in the [arrangement](words.md#arrangement), or select the clip, then
right-click and choose **Takes › Cover a word…**. [Cover a word…](app)

1. Zoom in with **+** and drag over the word in the picture. Its borders move to the quietest place within 30 ms and get short fades,
   so a drag that is a bit off does not click.
2. Choose what is heard instead: **Silence**, **A tone**, the word **Backwards**, a **Dull** version that keeps only its melody, or the
   **Music alone** in a finished stereo mix.
3. Press **After** to hear the place with two seconds before and after it.
4. The list holds every covered place. Click one to choose another way or move its start and end by 10 ms, or press **×** to take it back.
   If the song has [lyrics](lyrics.md) with times, click a line beside the list to go there.
5. **Apply** puts a new recording in the clip, as one step to undo. Everything outside the places stays exactly as it was.

Open the panel again on the same clip, even after you saved and closed the song, and the places are still there to change or take back. The
original recording stays in the project, and in a copy of the song that you save. Send an export if nobody may hear the words.
**Clean up…** keeps the list too: it also cleans the original, so a word that you take back is as clean as the rest. After any other audio
edit the list starts again from the result.

If the clip has several takes, the others wait while a word is covered. They come back with their names when you take back the last covered
place. A copy for somebody else, and tracks that you send, hold neither the word nor the waiting takes. If another clip still plays the same
recording, it does go along, and Bloodline tells you when you send tracks.

**Music alone** is an estimate. It needs a stereo mix with the voice in the middle, and some of the voice can stay audible. Listen to
every place before you give the song away.

## Remove a sound from a take

**Edit audio › Remove a sound…** shows the spectrum of an audio clip: time from left to right, low sounds at the bottom, louder ones
lighter. The names of the pitches stand at the left. Less **Contrast** brings out quiet sounds, and more hides them. [Remove a sound…](app)

1. Zoom in on the noise with Ctrl and the wheel, or with **+** beside **Time**. The wheel alone moves through time. With Alt it
   does the same for the [pitch](words.md#pitch).
2. Choose **Brush** and paint over the noise. The circle at the pointer shows what it covers. **Size** makes it larger or smaller, and so does
   the wheel with Shift. **Eraser** takes away paint where there is too much, and never any sound.
   Or choose **Box** or **Free shape** and draw around the noise. For a phone or a whistle choose **Tone** and click on its lowest line.
   Its overtones go with it.
3. **Fill from around** brings the place to the level of what sounds before and after it, and held notes go on through it.
   **Turn down** makes everything in the shape quieter by as much as you set.
4. **Before** and **After** play a second on both sides of the last shape. **Hear what was removed** plays only what is taken away. If
   you hear music in it, draw a smaller shape.
5. Draw more shapes if you need to. **Undo** takes back one at a time. **Apply** puts a new recording in the clip, as one step.

Each tool has a key: **B** for the brush, **X** box, **F** free shape, **T** tone and **E** eraser. Without a pointer, press Tab until you reach the
picture. Shift and the arrow keys move the circle, and Enter paints, rubs out or picks a tone there.

Everything more than a few milliseconds before or after a shape stays exactly as it was. The original recording stays in the project. A note
that begins or ends under the noise cannot be brought back, so keep shapes as short and as low as the noise.

## Repair a click by drawing

For one click that **Tidy a voice…** and **Clean up…** did not find. Click the clip at the fault, right-click it and
choose **Takes › Draw the wave…**. [Draw the wave…](app)

1. Click on the fault in the picture. The view goes close enough to show every sample as a dot. Move with the wheel or the arrow keys,
   zoom with **Ctrl** and the wheel, and make a quiet wave taller with **Height**.
2. Choose **Select**, drag over the click and press **Smooth**. It calculates up to 20 ms from the wave on both sides, so the
   place joins without an edge. Select all of the click, but not much more. Without a pointer, the arrow keys on the picture move the
   place and **Shift** with them changes its length. Zoom in for finer steps.
3. Or choose **Pencil** and drag to draw the samples yourself. Only the samples you go over change. If the view is too far away, the
   line below the picture says how close to go, and one click goes there.
4. **Both sides** changes left and right together: the pencil gives them the same wave, and Smooth works out each from its own sound.
   With **One side**, only the one you draw or select on changes.
5. **Before** and **After** play half a second on both sides of the last change. **Apply** puts a new recording in the clip, as one step.

The original recording stays in the project, and other clips that use it stay as they are. If the clip has linked copies, **Apply**
makes it independent of them in the same step. The picture shows the recording
without the level, fades, [tempo](words.md#tempo) and pitch of the clip.

## Bring a sung line in tune

Right-click a clip with one voice and choose **Stretch › Correct pitch…**. Grey bars show the notes as sung,
blue bars where they go. Press **Before** and **After** to compare, then **Apply**. **Undo** brings the
old sound back.

- [**Scale**](words.md#scale) starts with all notes, so each goes to the nearest one. If you know the key, choose
  it, and notes outside it are corrected too.
- Lower **Strength** and a slower **Speed** sound more natural. **Instant** is the robot effect.
- Click a bar and press **↑** or **↓** to move that note. **Leave alone** keeps it as sung.

Chords, drums and several voices at once cannot be corrected. Bloodline says so and leaves the clip alone.

## Keep a voice at one level

A singer moves, and some words disappear while others jump out. **Even out…** rides the level for you, phrase by phrase, and
sounds less squeezed than a hard [compressor](words.md#compressor).

1. Select the clips of the voice and choose **Sound › Even out…** in the right-click menu. For all clips of a track use
   the same entry under **Sound and layers** in the track menu.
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
**Steady level** from **Loudness and tone**. It listens to the last half second and moves the volume slowly, up and down.

- **Goal** is the loudness it aims for: about -20 LUFS for a voice in a song, -16 for a stream. **Raise at most** and **Lower at most**
  set how far it may go.
- What is quieter than **Pauses below** leaves the volume where it is, so breath and the room do not come up. If they do, raise it.
- **Speed** is how fast it follows. A word that is suddenly loud is always caught faster than a quiet one is raised.
- To keep the voice over the music, choose the track or group with the music under [**Sidechain**](words.md#sidechain). The voice then goes above its goal
  where it must, and stays **Keep above** louder than the music. A group that the voice itself is in cannot be chosen.

The meter at the right shows the sound before and after, and **Cut** how far it is turned down. The first word after a start plays at
its own level, because the effect does not look ahead. Peaks come up too, so put a [**Limiter**](words.md#limiter) last.

## Make two recordings of a voice sound like one

A verse from today and a chorus from last week rarely match: the singer stood closer, the room was another, the level too.

1. Select the clips to change. They must lie on one track. On tracks that are [edited together](arrangement.md), **Alt+click** a clip to
   select it without the others. The new track is then edited together with them too.
2. Right-click the clip that sounds right and choose **Takes › Sound like this one…**.
3. Click **Play**. **B** changes between before and after, and **How much** goes from 0 to 100%.
4. With several clips, the list shows how much the level of each changes. **Leave out** keeps one as it is and compares the others again.
5. Click **Apply**. **Ctrl+Z** takes it all back in one step.

It compares only what is sung or spoken, not the pauses or the noise in them. The clips move to a new track with the effects, sends
and [fader](words.md#fader) of the good one's track, behind an **Equaliser 8** with six broad bands. Each clip gets the level that it needs by itself, with its [gain](words.md#gain). You can
change all of it afterwards. Neither the tone nor the level moves by more than 9 dB.

If the good clip has more room, **Add a small room** puts the effect **Room** at a low level after the equaliser. If it has less,
**Less room…** applies the match and opens that tool for the first of the clips. The panel says so if noise hides how much room there is.

A few seconds of voice on both sides are enough, but the more there is, the less the words themselves matter. **Take another** makes
the next of the clips the good one.

## Match the timing of doubled voices

Doubles and backing voices sound loose when words start and end a little apart. Click the clip of the lead, then Shift-click the
clips that sing along on other tracks, up to eight. If the lead is cut into several clips, select them all. Right-click one of them and choose **Takes › Match the timing…**. [Match the timing…](app)

1. Check **Lead**. **−** and **+** beside it let the clips on another track lead. With several doubles, choose the one in the picture below it.
2. The picture shows the lead, and the double as it was and as it becomes. A red place holds something else than the lead sings:
   it stays as it is.
3. **How close** goes from loose to **Exact**. At 80% a little of the looseness stays, which often sounds more natural.
4. **Move at most** is how far a word may move. Make it smaller if a word goes to the wrong place, larger if a word is left behind.
5. **Before** and **After** play the lead and the doubles together. Switch **Only these tracks** off to hear the rest of the song too.
6. Press **Apply**. Each double gets a new recording in its clip, and one **Undo** brings the old ones back. Your recordings stay in the
   project. A piece of a split linked clip then changes on its own, and its other copies stay linked.

The points of a level line move with their words. The pitch stays, and pauses are not stretched: a longer one gets silence in the middle, a shorter one loses some of it. A clip may begin
or end a little earlier or later if there is room on its track.

It compares how the sound of the two develops, so it works best when both sing the same words. For a part an [octave](words.md#octave) or two higher it goes by the melody. A part an octave lower, much
echo or other instruments in the recording can be left alone. If a double lies more than half a second off, use
**Time › Line up** first or drag it.

## Add backing voices

A chorus sounds bigger with more voices behind it. Select a clip in which one person sings, right-click it
and choose **Sound › Add backing voices…**.

1. Choose up to four voices. Each sings a third, a fifth, a sixth or an octave above or below the melody, or
   doubles it.
2. Check **Key** and **Scale**. They begin with the key of the song. A wrong key gives wrong notes.
3. Turn on **Follow the chords** if the song has chords in other tracks. Each voice then takes the nearest note
   of the chord that is heard. That takes longer, because Bloodline listens to the song first.
4. Drag the cards around you: to the side for left and right, nearer to you for louder. With the keyboard, go to a card
   with **Tab** and press the arrow keys. The bar on a card fills while its voice is made.
5. Press **Listen in the song**, or **Hear voice 1 alone** for one of them. You can move the cards and change **Level** and
   **Spread**, which sets how wide they all stand, meanwhile.
6. Press **Keep the voices**. They become tracks in a group called **Backing voices**, and **Undo** takes all of
   them away again.

The voices differ a little in time, pitch and vibrato. Your recording stays as it is. If you edit it later,
delete the group and add the voices again.

This works for one voice at a time. Speech, two voices at once and a lot of echo go wrong: the voices then
wobble, sing odd notes or are not found at all. Put reverb on the track instead of recording it.

## Listen to the four parts

Right-click an audio clip, choose **Sound › Split into parts…**, then **Drums, bass, voice, rest**.
Bloodline looks for short [attacks](words.md#attack), one low line and a changing sound in the middle. A lead instrument
can come through as a voice, especially in [mono](words.md#mono). Some of a kick can come through in the bass.

Click a part to hear it, **Stop** to stop listening or **Cancel** to leave the song alone.
**Use four tracks** puts the parts in a group below the clip and turns the original clip down to zero.
The tracks keep the clip's timing and fades. **Undo** takes the whole group away and restores the clip.

In the installed program, **Drums, bass, voice, rest with AI** uses Stem Fission by Meta.
The first time, check the free space and approve the one-time download of about 850 MB from Hugging Face.
The audio stays on your computer. You can remove the model in **Preferences › Files**.

Bloodline checks the graphics card before using it. On an RTX 4070 Super, splitting four minutes of music
took 3 min 36 s and used about 9 GB of graphics memory. A card with 8 GB may run out of room.
If the card cannot do the job, the processor takes over. On a fast processor, allow about 30 minutes for the
same song, an estimate from four short pieces. A slower computer can take an hour or more.

Keep working while the bottom line shows progress and the estimated time left. Click **Stop split** to discard
the current result or **Hear parts** when it is ready. If you change or delete the source clip, start again.
Select several audio clips to work through them one at a time. Each **Use four tracks** adds one group with its own undo.

## Put a voice over other music

Choose **Import › Voice over other music…** in the project menu. You can also select two audio clips first.

1. Choose a file for the voice and one for the music. **Swap the two** turns them around. Press **Put together** and wait: both songs
   are split into their parts first, and Bloodline looks for their beats and keys. If a clip or a file names its
   tempo, such as `Song 112 BPM.wav`, that one counts.
2. The voice gets the tempo of the music, and moves up or down by the fewest steps that make the keys agree.
3. Up to three [bars](words.md#bar) are offered for the voice to begin, each where a part of the music starts. The best comes first. Click one to
   listen, and again to stop.
4. Press **Add to the song**. The voice and the music become two groups behind what is there, and **Undo** takes both away.

Move the clip of the voice to begin elsewhere, and change its pitch and tempo in the clip editor as you would for any clip.
You need permission before you publish other people's songs.

## Let a swell lead into a word

Before the first word of a chorus, a reverb that runs backwards pulls the listener in. Select the clip that begins with the word,
right-click it and choose **Edit audio › Swell before…**. It works for several clips at once.

1. Set **Length**, from 1 to 16 beats. The swell always ends where the clip begins. Near the beginning of the song it is shorter.
2. **Made from** is how much of the beginning of the clip goes into the reverb. One beat is mostly the first word.
3. Choose the **Room** and its **Brightness**. A small room rings briefly, so its swell can be shorter than you set.
4. Press **Listen in the song**. You hear the bar before the clip and the clip, over and over, and can change **Level** meanwhile.
5. Press **Add**. The swell is a clip with a fade on the next empty track, or on a new track called **Swells**.

The swell stays where it is when you move the other clip, so select both to move them together. **Undo** takes it away.
If the clip begins with silence, trim that first: otherwise there is a gap between the swell and the word.
