import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeNote, creditSheet, openCredits, pageCredits, shareNote, sheetCsv, sheetPage, sheetText, typedNames } from './credits.js'
import { flacTags, wavTags } from './file-tags.js'
import { listeningFile, openListening } from './listening-page.js'
import { tagsOf } from './wav.js'

const row = more => ({ name: '', wrote: false, produced: false, sang: false, mixed: false, played: '', ...more })
const credits = {
  artist: 'The Band', isrc: 'NL-A1B-26-00001', iswc: 'T-034.524.680-1', copyright: '© 2026 Zoë', in_copies: false,
  people: [
    row({ name: 'Zoë', wrote: true, sang: true, share: 60 }), row({ name: 'Bo', played: 'Bass', wrote: true, share: 30 }),
    row({ name: 'Bo ', played: 'Guitar, Bass' }), row({ played: 'Drums' }),
  ],
  samples: [{ name: '=Break "1".wav', licence: 'CC0' }],
}
const sheet = creditSheet({ title: 'Night', credits })

test('the text names everybody once and leaves out rows without a name', () => {
  assert.equal(sheetText(sheet), `Night
Artist: The Band

Zoë: wrote, sang (60% of the writing)
Bo: wrote, played Bass, Guitar (30% of the writing)

ISRC: NL-A1B-26-00001
ISWC: T-034.524.680-1
Copyright: © 2026 Zoë

Samples
=Break "1".wav: CC0
`)
})

test('a spreadsheet gets quoted cells and no formulas', () => {
  const lines = sheetCsv(sheet).split('\r\n')
  assert.equal(lines[0], '\ufeffKind,Name,Details,Share of the writing (%)')
  assert.equal(lines[4], 'Person,Bo,"wrote, played Bass, Guitar",30')
  assert.equal(lines[8], `Sample,"'=Break ""1"".wav",CC0,`)
})

test('shares that do not add up are said, and thirds and none are fine', () => {
  const shares = (...list) => list.map(share => row({ share }))
  assert.equal(shareNote(credits.people), 'The shares of the writing add up to 90%, not 100%.')
  for (const good of [shares(33.33, 33.33, 33.33), shares(100), shares(null, undefined), []]) assert.equal(shareNote(good), '')
  assert.equal(codeNote(credits), '')
  assert.match(codeNote({ isrc: 'abc', iswc: 'T-1' }), /ISRC has twelve.*ISWC is a T/)
})

test('composer and ISRC of an export read back from the tags of a WAV and a FLAC', () => {
  const tags = tagsOf({ title: 'Night', artist: 'The Band', composer: 'Zoë, Bo', isrc: 'NLA1B2600001' })
  const wav = Buffer.from(wavTags(tags))
  const frames = {}
  for (let at = wav.indexOf('id3 ') + 18; at + 10 < wav.length;) {
    const end = at + 10 + wav.readUInt32BE(at + 4)
    frames[wav.toString('latin1', at, at + 4)] = wav.toString('utf16le', at + 13, end)
    at = end
  }
  assert.deepEqual({ ...frames }, { TIT2: 'Night', TPE1: 'The Band', TCOM: 'Zoë, Bo', TSRC: 'NLA1B2600001' })
  const flac = Buffer.from(flacTags(tags))
  let at = 8 + flac.readUInt32LE(4)
  const list = Array.from({ length: flac.readUInt32LE(at) }, () => {
    const start = at + 8
    at += 4 + flac.readUInt32LE(at + 4)
    return flac.toString('utf8', start, at + 4)
  })
  assert.deepEqual(list, ['TITLE=Night', 'ARTIST=The Band', 'COMPOSER=Zoë, Bo', 'ISRC=NLA1B2600001'])
})

test('typed names are offered newest first until they are forgotten, and damaged storage is no fault', () => {
  const data = new Map()
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, text) => data.set(key, text), removeItem: key => data.delete(key) }
  const names = typedNames(storage)
  for (const name of ['Zoë', ' Bo ', 'Zoë', ' ']) names.add(name)
  assert.deepEqual(names.list(), ['Zoë', 'Bo'])
  names.forget()
  assert.equal(data.size, 0)
  for (const bad of ['{', '{}', '[1,null,"Al"]']) {
    data.set('bloodline-credit-names', bad)
    assert.deepEqual(names.list(), bad.includes('Al') ? ['Al'] : [])
  }
})

test('names go into a page to listen only when the person ticks them', async () => {
  const shown = pageCredits(credits)
  assert.deepEqual(shown.people, [{ name: 'Zoë', did: 'wrote, sang' }, { name: 'Bo', did: 'wrote, played Bass, Guitar' }])
  assert.ok(!JSON.stringify(shown).match(/60|NL-A1B|Break/))
  assert.equal(pageCredits({ ...credits, artist: '', copyright: '', people: [row({ played: 'Drums' })] }), null)

  const nodes = {}
  const element = () => ({ style: {}, parentElement: {}, setAttribute() {}, append() {}, showModal() {}, replaceChildren() {}, querySelector: key => nodes[key] ??= element() })
  globalThis.document = { createElement: element, body: element() }
  try {
    const started = []
    openListening({ name: 'Night', seconds: 10, formats: 1, groups: [], parts: [], credits: shown }, 1, async settings => { started.push(settings.listening); return 1 }, () => {}, () => true)
    const box = nodes['.credits input']
    assert.ok(!box.checked && !box.parentElement.hidden)
    await nodes['.save'].onclick()
    box.checked = true
    await nodes['.save'].onclick()
    assert.deepEqual(started.map(x => x.credits), [null, shown])
    const [without, withNames] = await Promise.all(started.map(x => listeningFile(x).text()))
    assert.ok(!without.includes('Zoë') && withNames.includes('Zoë'))
  } finally { delete globalThis.document }
})

test('the printed page holds names only as text', () => {
  const texts = []
  const element = tag => ({ append() {}, set textContent(text) { texts.push([tag, text]) } })
  const doc = { createElement: element, head: element(), body: element() }
  sheetPage(doc, creditSheet({ title: '<b>', credits }))
  assert.ok(doc.title === '<b> credits' && texts.some(([tag, text]) => tag === 'h1' && text === '<b>') && texts.some(([tag, text]) => tag === 'td' && text === '60%'))
})

test('the first typed name does not move the buttons', () => {
  const nodes = {}, on = {}, names = []
  const element = () => ({ style: {}, dataset: {}, value: '', hidden: false, rows: [], setAttribute() {}, append() {}, showModal() {}, replaceChildren() {},
    addEventListener: (type, act) => { (on[type] ??= []).push(act) }, closest: () => ({}), querySelector: key => nodes[key] ??= Object.assign(element(), { parentElement: { style: {} }, tBodies: [{ rows: [], closest: () => ({}) }] }) })
  const x = { memory: new WebAssembly.Memory({ initial: 1 }), blood_alloc: () => 8, blood_free() {} }
  const json = new TextEncoder().encode(JSON.stringify({ title: '', credits: { ...credits, people: [], samples: [] }, tracks: [], samples: [] }))
  x.app_credits = (_, ptr, length) => { if (length >= json.length) new Uint8Array(x.memory.buffer, ptr).set(json); return json.length }
  globalThis.document = { createElement: element, body: element(), getElementById: () => null }
  globalThis.Option = class {}
  try {
    openCredits({ exports: x, handle: 1 }, () => {}, { getItem: () => JSON.stringify(names), setItem: (_, text) => names.push(...JSON.parse(text)), removeItem() {} })
    const room = () => !nodes['#forget'].parentElement.hidden
    const before = room()
    for (const act of on.change) act({ target: { id: 'artist', value: 'Ann' } })
    assert.deepEqual([names, before, room()], [['Ann'], true, true])
  } finally { delete globalThis.document; delete globalThis.Option }
})
