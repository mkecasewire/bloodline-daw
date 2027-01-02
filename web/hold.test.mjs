import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { chooseProject, createHold } from './hold.js'

const element = (tag) => ({
  tag, textContent: '', hidden: false, open: false, children: [], attributes: {},
  append(...more) { this.children.push(...more) },
  setAttribute(name, value) { this.attributes[name] = value },
  showModal() { this.open = true },
  close() { this.open = false },
})

/** A page with a song. `edit` is what a person does, who cannot reach the song below an open dialog. */
function make() {
  const page = { body: element('body'), createElement: element }
  const at = { song: { tracks: ['A'], undo: [] }, said: [], errors: [] }
  at.jobs = Promise.resolve()
  at.hold = createHold({ page, leave: () => at.leave !== false, enqueue: (job) => (at.jobs = at.jobs.then(job).catch((error) => at.errors.push(error.message))) })
  at.card = () => page.body.children[0]
  at.button = () => at.card().children[2]
  at.title = () => at.card().children[1].children[0].textContent
  at.edit = (track) => {
    if (at.card()?.open) return false
    at.song.undo.push([...at.song.tracks])
    at.song.tracks.push(track)
    return true
  }
  return at
}

test('nothing is taken from the moment another song is asked for until it is there', async () => {
  const at = make()
  let ready
  at.hold.replace('Making the demo song…', async () => {
    await new Promise((resolve) => (ready = resolve))
    at.song = { tracks: ['Drums'], undo: [] }
  })
  assert.ok(at.hold.active() && at.title() === 'Making the demo song…' && !at.edit('Lost'))
  await new Promise(setImmediate)
  assert.equal(at.edit('Lost'), false)
  ready()
  await at.jobs
  assert.ok(!at.hold.active() && at.edit('Mine'))
  assert.deepEqual(at.song, { tracks: ['Drums', 'Mine'], undo: [['Drums']] })
})

test('Ctrl+O waits for the outer hold and acts only on the new song', async () => {
  const at = make()
  const old = at.song
  const opened = []
  const key = { key: 'o', ctrlKey: true, preventDefault() {}, stopImmediatePropagation() {} }
  at.hold.replace('Making a new song…', () => {
    const end = at.hold.start('Opening the song…')
    key.target = { closest: () => element('dialog') }
    assert.equal(at.hold.shortcut(key, () => opened.push('other dialog')), false)
    key.target = element('canvas')
    assert.ok(at.hold.shortcut(key, () => opened.push(at.song)))
    at.song = { tracks: [], undo: [] }
    at.hold.changed()
    end()
    assert.deepEqual(opened, [])
  })
  await at.jobs
  assert.deepEqual(opened, [at.song])
  assert.deepEqual(old.tracks, ['A'])
  at.hold.replace('Opening a template…', () => {})
  key.target = at.card()
  assert.ok(at.hold.shortcut(key, () => opened.push(at.song)))
  at.button().onclick()
  await at.jobs
  assert.equal(opened.length, 1)
})

test('Ctrl+O offers a fresh click when a long save outlasts user activation', () => {
  const at = make()
  const activation = { isActive: true }
  const end = at.hold.start('Saving the song…')
  const key = { key: 'o', ctrlKey: true, preventDefault() {}, stopImmediatePropagation() {} }
  const button = element('button')
  let opens = 0
  const picker = { click() { opens++ } }
  const offer = (label, act) => { button.textContent = label; button.onclick = act }
  assert.ok(at.hold.shortcut(key, () => chooseProject(picker, offer, activation)))
  activation.isActive = false
  at.hold.changed()
  end()
  assert.equal(opens, 0)
  assert.equal(button.textContent, 'Choose file…')
  activation.isActive = true
  button.onclick()
  assert.equal(opens, 1)
  chooseProject(picker, assert.fail, activation)
  assert.equal(opens, 2)
  picker.showPicker = () => { throw new DOMException('Permission expired', 'NotAllowedError') }
  button.onclick = null
  chooseProject(picker, offer, activation)
  button.onclick()
  assert.equal(opens, 3)
})

test('Cancel frees the song at once, and what is done then stays', async () => {
  for (const begun of [false, true]) {
    const at = make()
    let ready
    let stopped = 0
    at.jobs = new Promise((resolve) => { if (begun) resolve(); else ready = resolve })
    at.hold.replace('Opening song.bloodline…', async (wanted) => {
      await new Promise((resolve) => (ready = resolve))
      if (wanted()) at.song = { tracks: [], undo: [] }
    }, () => stopped++)
    await new Promise(setImmediate)
    if (begun) at.button().onclick()
    else at.card().oncancel({ preventDefault() {} })
    assert.ok(!at.hold.active() && at.edit('Mine'))
    ready()
    await at.jobs
    assert.deepEqual([at.song.tracks, stopped], [['A', 'Mine'], 1])
  }
})

test('a job that fails lets go, and one that cannot be stopped any more has no Cancel', async () => {
  const at = make()
  at.hold.replace('Opening the file…', async () => {
    const end = at.hold.start('Opening the song…')
    at.hold.tell('Storing the audio: 1 of 2…')
    assert.ok(at.button().hidden && at.title() === 'Opening the song…')
    at.card().oncancel({ preventDefault() {} })
    assert.ok(at.card().open)
    end()
    assert.ok(!at.button().hidden && at.title() === 'Opening the file…')
    // Behind a panel of the page no card shows.
    at.hold.start('')()
    throw Error('damaged')
  })
  await at.jobs
  assert.deepEqual([at.errors, at.hold.active(), at.card().open], [['damaged'], false, false])
})

// Every place where a song gives way. A new one that is only queued would take edits and lose them.
test('main.js holds the song for everything that ends in another one', () => {
  const text = readFileSync(new URL('./main.js', import.meta.url), 'utf8')
  const bodyOf = (name) => text.slice(text.indexOf(`function ${name}(`)).split('\n}\n')[0]
  assert.match(bodyOf('switchSong'), /hold\.start\(title\)[^]*saveCurrent\(\)[^]*finally[^]*end\(\)/)
  assert.match(bodyOf('importSong'), /hold\.replace\(/)
  const inTurn = (call) => text.split('\n').filter((line) => line.includes(call) && !line.includes('function ') && /EFFECT|SONGS|VERSIONS|enqueue|hold|importSong|=>/.test(line))
  for (const call of ['loadDemo(turn)', 'openProjectFile(file, ', 'newSong(argument', 'buildReaper(pending)', 'importAudacity(pending)', 'importAaf(pending)', 'buildLmms(pending)', 'buildDawproject(pending)', 'buildTracker(file)', 'buildLiveSet(false)']) {
    const lines = inTurn(call)
    assert.equal(lines.length, 1, call)
    assert.match(lines[0], /hold\.replace\(|importSong\(/, call)
  }
  for (const effect of ['SONGS.open', 'VERSIONS.restore']) assert.match(text, new RegExp(`effect === ${effect}\\) return hold\\.replace\\(`))
  // Nothing puts a song into the app but `switchSong`, and the start of the page.
  for (const call of ['replaceSong(', 'store.newSong(', 'store.openSong(', 'store.restoreVersion(', 'store.switchVariant(', 'store.openProject(']) {
    for (let at = text.indexOf(call); at >= 0; at = text.indexOf(call, at + 1)) {
      const before = text.slice(0, at)
      if (before.endsWith('function ')) continue
      const inside = before.slice(before.lastIndexOf('\nasync function ') > before.lastIndexOf('\nfunction ') ? before.lastIndexOf('\nasync function ') : before.lastIndexOf('\nfunction '))
      assert.match(inside, /switchSong\(async/, `${call} at line ${before.split('\n').length}`)
    }
  }
})

test('the open song stays when the person does not want to lose what is not in it', async () => {
  const at = make()
  let stopped = 0
  const open = () => at.hold.replace('Opening the song…', async () => { at.song = { tracks: [], undo: [] } }, () => stopped++)
  at.leave = false
  open()
  await at.jobs
  assert.deepEqual([at.song.tracks, stopped, at.hold.active()], [['A'], 1, false])
  at.leave = true
  open()
  await at.jobs
  assert.deepEqual([at.song.tracks, stopped], [[], 1])
})
