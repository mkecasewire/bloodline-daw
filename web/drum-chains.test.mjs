// A kit played at its usual level can hide the loss of a loud individual hit.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIMITS, list, loudness, openPlayer } from '../tools/sound_levels.mjs'

test('Crushed drums keeps a full-level synthetic kick close to its dry loudness', async () => {
  const { sounds, chains } = list()
  const kit = sounds.find(s => s.instrument === 'Drum machine' && s.name === 'Studio kit')
  const crushed = chains.find(c => c.name === 'Crushed drums')
  assert.ok(crushed)
  kit.values[6] = 1 // Level of the first pad, the kick.
  const play = openPlayer()
  const hit = [[0, 0.5, 36]]
  const dry = loudness(await play(kit, hit))
  const wet = loudness(await play(kit, hit, crushed))
  assert.ok(Math.abs(wet - dry) <= LIMITS.aroundDrums, `kick changed by ${wet - dry} dB`)
})
