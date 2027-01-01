import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { withFamilies } from '../web/families.js'

/** The engine of the build in `dist` with the instruments of blood-sound, which the page loads only for songs that use them. */
export function wholeEngine(dist) {
  const engine = readFileSync(join(dist, 'engine.wasm'))
  const families = join(dist, 'families.wasm')
  return existsSync(families) ? withFamilies(engine, readFileSync(families)) : engine
}
