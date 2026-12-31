# Playing styles for each note

A string library plays long, short or plucked, and changes when it gets a **key switch**: a very low key without a sound. Bloodline can name such keys, keep them in rows of their own and leave them in place when notes
move. But they are still written by hand, in front of each note. Now a note itself says how it is played, and the switch is sent for it.

## What a song holds

- The instrument of a track has a list of up to 64 **styles** (`Device.styles`): a number from 1 on that never changes, a name, and what is sent for it: up to four of a key, a controller with a value, a program, or a
  MIDI channel.
- A note has `style`, 0 or one of these numbers. 0 is the first style of the list if it has any, else nothing is sent. A number that is not in the list counts as 0 and stays, so that nothing is lost when the instrument is changed and changed back.
- `Device.style_lead`: how long before the note it is sent, 0 to 50 ms, at first 5 ms.

## What happens when it plays

- The plan puts what the style sends before the note, only if it differs from what was sent last. A key is let go again right after the note has begun, or held until the next style if the list says so.
- Starting in the middle of a song sends the style that holds there first.
- Two notes at the same moment with different styles are possible only where styles have their own channels. Otherwise the lower note decides, and the note editor marks the other.
- Nobody sees these switches as notes: not in the editor, the sheet, exports of notes for other programs excepted, where they are written out.
- It works for VST3 and CLAP plugins, SFZ files with their own playing styles, and synths outside the computer. An instrument of ours without styles has no list.
- A song without styles renders the same samples as before.

## Where a list comes from

Key switches that are named already, the playing styles of an SFZ file, or a file from another program. Written notes on key switches can be turned into styles, and back.
