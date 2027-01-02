// Makes web/blood-ui/icon-shapes.js from the lists in art/icons/. Needed only after a list or art/icons/own.gly changed.
// Usage: node tools/icons.mjs
// It needs Hemoglyph, which is no part of Bloodline: https://github.com/Abaans/hemoglyph/releases/tag/v0.7.2
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const VERSION = '0.7.2'
// The app shows icons 10 to 20 pixels high, where thinner lines turn grey.
const WEIGHT = 'bold'
const FOLDER = new URL('../art/icons/', import.meta.url)
const OWN = fileURLToPath(new URL('own.gly', FOLDER))
const OUT = new URL('../web/blood-ui/icon-shapes.js', import.meta.url)

/** The names in all lists, each once and sorted. */
export function listed(folder = FOLDER) {
  const lines = readdirSync(folder).filter((file) => file.endsWith('.txt')).flatMap((file) => readFileSync(new URL(file, folder), 'utf8').split('\n'))
  return [...new Set(lines.map((line) => line.trim()).filter((line) => line && !line.startsWith('#')))].sort()
}

/** The names of the icons that were drawn for Bloodline. */
export const ownNames = () => new Set([...readFileSync(OWN, 'utf8').matchAll(/^icon (\S+)/gm)].map(([, name]) => name))

function hemoglyph(...args) {
  const { error, status, stdout, stderr } = spawnSync('hemoglyph', args, { encoding: 'utf8' })
  if (error) throw Error(`Hemoglyph ${VERSION} is not on PATH: ${error.message}`)
  if (status !== 0) throw Error(stderr.trim() || `hemoglyph ${args.join(' ')} failed`)
  return stdout.trim()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const version = hemoglyph('--version')
  if (version.split(' ').pop() !== VERSION) throw Error(`This needs Hemoglyph ${VERSION}, and not ${version}`)
  const own = ownNames()
  const shape = (name, look) => hemoglyph('render', own.has(name) ? OWN : 'bundled', name, '--format', 'path', '--look', look, '--weight', WEIGHT)
  const rows = listed().map((name) => `  '${name}': ['${shape(name, 'outline')}', '${shape(name, 'filled')}'],\n`)
  const licence = readFileSync(new URL('LICENSE', FOLDER), 'utf8').trim().replace(/^(?=.)/gm, '// ').replace(/^$/gm, '//')
  writeFileSync(OUT, `// Made by tools/icons.mjs from art/icons/. Do not change it by hand: run that again, also after a conflict.
// Each icon as an outline and filled, on a square of 24. Those that art/icons/own.gly does not have are from Hemoglyph ${VERSION}:
//
${licence}
export const SHAPES = {
${rows.join('')}}
`)
  console.log(`${rows.length} icons in web/blood-ui/icon-shapes.js`)
}
