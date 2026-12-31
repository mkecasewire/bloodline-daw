# Separate outputs of a plugin instrument

A drum instrument receives its notes once. Its first stereo output stays on the instrument track.
In **Outputs…**, choose another stereo pair to add a track with the name the plugin gives it.
Put the instrument and the new tracks in a group. Each track has its own fader, pan, sends and effects.
Deleting an output track closes that route. Undo restores the route and its mixer together.

## Companion

An open reply can include `outputs`, an ordered list of up to eight stereo bus names including the first.
The companion negotiates those buses before starting the processor. A plugin that refuses falls back
to one pair. Never call the processor again for a second output. Each call produces every channel
for the same notes, controller events, clock and latency.

A new audio request, kind 6, uses the ordinary 48-byte header and stereo input, notes and moves.
The reply has the same request number, frame count and edit number. The last header word gives the
number of pairs. The data is planar Float32, left then right of the first pair, then the others in
bus order. The reply is 48 + 8 × frames × pairs bytes, or 8,240 bytes for eight pairs of 128 frames.
Check the count and total length before exposing any channel. Kind 1 and sidechain kind 5 keep their
old layout. The page only requests kind 6 after seeing multiple names. Without the list an older
companion continues to deliver the first pair. Explain this once when separate outputs are requested.

## Song and playback

An output track remembers the instrument device and its zero-based bus number. Store those references
in version 78. No second copy of plugin state or notes is needed. Compare the routes along with the
input plan whenever the song changes. Output tracks receive the additional stereo renders at the
instrument's timestamps, before the source track's inserts. The ordinary mixer takes over there.
Keep all pairs aligned by dropping the same startup latency on each. A saved render of the first
pair alone cannot serve a request for separated tracks.

The same routing should apply to export, freeze and notes played by hand. Test the channel order
and byte count with eight distinct pairs, removal and undo of a track, and a stereo-only companion.
