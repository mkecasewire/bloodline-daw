// Layers with effects on notes of their own, on the audio thread. See "Playing by hand" in docs/architecture.md.
import { createLayerKeys } from './layers.js'

// `bl_hand` counts from 0, which belongs to the track that is played.
const HANDS = 16
const NONE = new Float64Array(0)

/**
 * Leads the keys of layers through their effects. `sound(track, pitch, velocity, on, frame, made)` plays a note, and `made` says that it
 * comes out of such effects.
 */
export function createLayerChains(engine, sound) {
  const { x, handle } = engine
  // `{ track, hand, layers, down }`, each before those that play what comes out of it. `down` has the keys that went in.
  let chains = []

  function inHand(chain, act) {
    x.bl_hand(handle, chain.hand)
    const made = act()
    x.bl_hand(handle, 0)
    return made
  }

  function play(track, pitch, velocity, on, frame = 0, made = false) {
    const chain = chains.find((one) => one.track === track)
    // One that began before there were effects ends without them.
    if (!chain || (!on && !chain.down.has(pitch))) return sound(track, pitch, velocity, on, frame, made)
    if (on) chain.down.add(pitch)
    else chain.down.delete(pitch)
    inHand(chain, () => x.bl_note_key(handle, pitch, velocity, on))
  }

  function give(chain, pitch, velocity) {
    const on = velocity > 0
    sound(chain.track, pitch, velocity, on, 0, true)
    for (const note of chain.layers.key(pitch, velocity, on)) play(...note, 0, true)
  }

  function change(chain, effects) {
    for (const pitch of inHand(chain, () => engine.noteEffects(effects))) give(chain, pitch, 0)
  }

  return {
    play,

    /** Takes what `layerChains` lists in place of the chains before. Those that stay keep their keys, and the notes of the others end. */
    set(list) {
      for (const chain of chains) if (!list.some(({ track }) => track === chain.track)) change(chain, NONE)
      const old = chains
      const used = new Set(old.filter((chain) => list.some(({ track }) => track === chain.track)).map(({ hand }) => hand))
      const next = []
      for (const { track, layers } of list) {
        let chain = old.find((one) => one.track === track)
        if (!chain) {
          let hand = 1
          while (used.has(hand)) hand++
          if (hand >= HANDS) break
          used.add(hand)
          chain = { track, hand, layers: createLayerKeys(), down: new Set() }
        }
        chain.layers.set(layers)
        next.push(chain)
      }
      chains = next
      for (const chain of chains) change(chain, list.find(({ track }) => track === chain.track).effects)
    },

    /** The tracks that play what comes out of the effects. */
    tracks: () => chains.flatMap((chain) => chain.layers.tracks()),

    /** Whether effects may still make notes without another key, those of the played track too. */
    waits: () => !!x.bl_hand_waits(handle) || chains.some((chain) => inHand(chain, () => x.bl_hand_waits(handle))),

    /** Plays what the effects make in the next `frames`. */
    turn(frames) {
      for (const chain of chains) for (const [pitch, velocity] of inHand(chain, () => engine.keys(frames))) give(chain, pitch, velocity)
    },
  }
}
