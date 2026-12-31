import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { countLoop, countReport, sessionServer } from './long_session.mjs'

test('only rendered loop silence counts, including a gap spanning reports and a late report after pause', async () => {
  // Also check that the probes still fit the scripts we serve. No browser or built app needed.
  await sessionServer(fileURLToPath(new URL('../web/', import.meta.url)))
  let playing = true
  const player = { engine: { x: { bl_playing: () => playing } }, loopOn: true }
  const page = { loopGaps: 0, loopSeconds: 0, silentSeconds: 0 }
  const node = { port: {} }
  const report = () => ({
    gaps: player.gaps, seconds: player.playFrames / 8, silent: player.silentFrames / 8,
  })
  const quiet = [0, 0]
  countLoop(player, quiet, quiet)
  countReport(page, node, node.port, report())
  countLoop(player, quiet, quiet)
  countLoop(player, quiet, [0, 1])
  countLoop(player, quiet, quiet)
  const late = report()
  playing = false
  countLoop(player, quiet, quiet)
  countReport(page, node, node.port, late)
  playing = true
  player.loopOn = false
  countLoop(player, quiet, quiet)
  countReport(page, node, node.port, report())
  assert.deepEqual([page.loopGaps, page.loopSeconds, page.silentSeconds], [2, 1, 0.75])

  const replacement = { port: {} }
  countReport(page, replacement, replacement.port, { gaps: 1, seconds: 0.25, silent: 0.25 })
  countReport(page, node, replacement.port, { gaps: 4, seconds: 2, silent: 1 })
  assert.deepEqual([page.loopGaps, page.loopSeconds, page.silentSeconds], [3, 1.25, 1])
})
