// Which other tracks sound with a key: the layers of the track that is played by hand. See "Playing by hand" in docs/architecture.md.

/** Six numbers for each layer, as `app_layers` writes them. */
const SIZE = 6

/** Remembers which notes each held key started on the layers, so that they end though the layers have changed since. */
export function createLayerKeys() {
  let layers = []
  // Pitch of the key to the `[track, pitch]` that it started.
  const held = new Map()

  return {
    /** The tracks that sound with the keys. */
    tracks: () => layers.map(({ track }) => track),

    set(words) {
      layers = []
      for (let i = 0; i + SIZE <= words.length; i += SIZE) {
        const [track, low, high, soft, loud, transpose] = words.subarray(i, i + SIZE)
        layers.push({ track, low, high, soft, loud, transpose })
      }
    },

    /** What a key does on the layers: `[track, pitch, velocity, on]` for each note that starts or ends. */
    key(pitch, velocity, on) {
      const out = (held.get(pitch) ?? []).map(([track, to]) => [track, to, 0, false])
      held.delete(pitch)
      if (!on) return out
      const strength = Math.max(1, Math.round(velocity * 127))
      const started = layers
        .filter(({ low, high, soft, loud }) => pitch >= low && pitch <= high && strength >= soft && strength <= loud)
        .map(({ track, transpose }) => [track, pitch + transpose])
      if (started.length) held.set(pitch, started)
      return [...out, ...started.map(([track, to]) => [track, to, velocity, true])]
    },
  }
}

/**
 * The layers with effects on notes of their own, as `{ track, effects, layers }`, each before the layers that play what comes out of it.
 * `words` are those of `app_layers`, and `read(track)` gives those of `app_layer_chain`.
 */
export function layerChains(words, read) {
  const chains = []
  for (let i = 0; i + SIZE <= words.length; i += SIZE) {
    const row = read(words[i])
    if (!row.length) continue
    const layers = row.slice(1 + row[0])
    chains.push({ track: words[i], effects: row.slice(1, 1 + row[0]), layers }, ...layerChains(layers, read))
  }
  return chains
}
