import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SHAPES } from '../web/blood-ui/icon-shapes.js'
import { listed, ownNames } from './icons.mjs'

const APP = new URL('../app/', import.meta.url)
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** From an opening bracket to the one that closes it, without both. Texts may hold brackets. */
function within(code, open) {
  let depth = 0
  for (let i = open; i < code.length; i++) {
    if (code[i] === '"') while (code[++i] !== '"') { if (code[i] === '\\') i++ }
    else if ('([{'.includes(code[i])) depth++
    else if (')]}'.includes(code[i]) && --depth === 0) return code.slice(open + 1, i)
  }
  throw Error('A bracket is not closed')
}

function commas(list) {
  const parts = ['']
  let depth = 0, quoted = false
  for (let i = 0; i < list.length; i++) {
    const c = list[i]
    if (c === '"' && list[i - 1] !== '\\') quoted = !quoted
    else if (!quoted && '([{'.includes(c)) depth++
    else if (!quoted && ')]}'.includes(c)) depth--
    if (c === ',' && !quoted && depth === 0) parts.push('')
    else parts[parts.length - 1] += c
  }
  return parts.map((part) => part.trim())
}

const texts = (code) => [...code.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(([, text]) => text)

/** Every name of an icon in the code: in the place of a parameter `glyph`, and in functions whose name ends in `_glyph`. */
function named(code) {
  const names = [], unread = []
  const takes = new Map()
  for (const at of code.matchAll(/\bfn (?:\w+\.)?(\w+)\(/g)) {
    const place = commas(within(code, at.index + at[0].length - 1)).findIndex((part) => part === 'glyph: str')
    if (place >= 0) takes.set(at[1], place)
    if (at[1].endsWith('_glyph')) names.push(...texts(within(code, code.indexOf('{', at.index + at[0].length))))
  }
  for (const [name, place] of takes) {
    for (const at of code.matchAll(new RegExp(`(?<!fn )\\b${name}\\(`, 'g'))) {
      const given = commas(within(code, at.index + at[0].length - 1))[place]
      // Handed on, or made by a function that was read above.
      if (/\bglyph\b/.test(given) || /_glyph\(/.test(given)) continue
      const here = texts(given)
      if (here.length) names.push(...here.map((text) => text.replace(/ on$/, '')))
      else unread.push(at[0] + given)
    }
  }
  return { names, unread }
}

test('each name in the lists has an outline and a filled shape, and no shape is left over', () => {
  assert.deepEqual(Object.keys(SHAPES), listed(), 'run node tools/icons.mjs')
  for (const [name, shapes] of Object.entries(SHAPES)) {
    assert.match(name, NAME)
    assert.equal(shapes.length, 2)
    for (const shape of shapes) assert.match(shape, /^M[\d\sa-zA-Z.-]+z$/, name)
  }
  for (const name of ownNames()) assert(name in SHAPES, `${name} is in own.gly and in no list`)
})

test('each icon that the app names has a shape', () => {
  const code = readdirSync(APP).filter((file) => file.endsWith('.blood') && !file.endsWith('_tests.blood'))
    .map((file) => readFileSync(new URL(file, APP), 'utf8').replace(/^\s*\/\/.*$/gm, '')).join('\n')
  const { names, unread } = named(code)
  assert.deepEqual(unread, [], 'write the names out, or choose one in a function whose name ends in _glyph')
  assert(names.length >= 15, 'the calls were not found')
  assert.deepEqual(names.filter((name) => !Object.hasOwn(SHAPES, name)), [])
})

test('the names in calls are found, also wrong ones', () => {
  const { names, unread } = named(`fn icon(mut v: V, key: str, glyph: str) { }
fn a_glyph(x: u32) -> str { if x == 0 { "one" } else { "two" } }
fn b(mut v: V) { icon(mut v, "(", if on { "three" } else { "four on" }); icon(mut v, "k", a_glyph(1)); icon(mut v, "k", other) }`)
  assert.deepEqual(names, ['one', 'two', 'three', 'four'])
  assert.deepEqual(unread, ['icon(other'])
})

test('an icon has the colour of its text, on a whole pixel, and an unknown one is an error', async (t) => {
  const done = []
  globalThis.Path2D = class { constructor(shape) { this.shape = shape } }
  t.after(() => { delete globalThis.Path2D })
  const ink = { save() {}, restore() {}, translate: (...to) => done.push(to), scale: (...by) => done.push(by), fill(path) { done.push([this.fillStyle, path.shape]) } }
  const { paintIcon } = await import('../web/blood-ui/icons.js')
  for (const colour of ['rgba(1,2,3,1)', 'rgba(250,250,250,1)']) paintIcon(ink, { text: '\u0004play on', ink: colour, x: 10.3, y: 4, w: 16, h: 16 }, 2)
  assert.deepEqual(done.slice(0, 3), [[10.5, 4], [16 / 24, 16 / 24], ['rgba(1,2,3,1)', SHAPES.play[1]]])
  assert.equal(done[5][0], 'rgba(250,250,250,1)')
  const errors = t.mock.method(console, 'error', () => {})
  paintIcon(ink, { text: '\u0004nothing', ink: 'red', x: 0, y: 0, w: 9, h: 9 }, 1)
  assert.equal(done.length, 6)
  assert.match(errors.mock.calls[0].arguments[0], /no icon nothing/)
})
