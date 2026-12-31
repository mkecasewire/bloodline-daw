import assert from 'node:assert/strict'
import test from 'node:test'
import { markNews, newsLine, searchPages, unseenNews } from './help.js'

const pages = [
  { id: 'intro', title: 'First song', blocks: ['Choose a drum loop.', 'Change the tempo.'] },
  { id: 'time', title: 'Time and tempo', blocks: ['Set the tempo with Tap.'] },
  { id: 'files', title: 'Files', blocks: ['Drop a file to\nimport audio.'] },
]

test('the guide index lists all pages in order and finds a page once by title or text', () => {
  assert.deepEqual(searchPages(pages, '   ').map(page => page.id), ['intro', 'time', 'files'])
  assert.deepEqual(searchPages(pages, ' TEMPO '), [
    { id: 'intro', title: 'First song', index: 1, snippet: 'Change the tempo.' },
    { id: 'time', title: 'Time and tempo' },
  ])
  assert.equal(searchPages(pages, 'to  import')[0].snippet, 'Drop a file to import audio.')
  assert.deepEqual(searchPages(pages, '.*'), [])
})

test('a result from a long page shows the matching passage', () => {
  const block = 'a '.repeat(100) + 'headphones' + ' b'.repeat(100)
  const [result] = searchPages([{ id: 'sound', title: 'Sound', blocks: [block] }], 'headphones')
  assert.match(result.snippet, /^….+headphones.+…$/)
  assert.ok(result.snippet.length < 100)
})

test('the line about an update names the best entry that was not seen, and counts the rest', () => {
  const entries = ['Match a song', 'Clean up', 'Ideas']
  assert.equal(newsLine(entries, []), 'Match a song, and 2 more')
  assert.equal(newsLine(entries, ['Match a song', 'Gone since']), 'Clean up, and 1 more')
  assert.equal(newsLine(entries, ['Ideas', 'Match a song']), 'Clean up')
  assert.equal(newsLine(entries, entries), '')
})

test('a short search can use the heading and a control in either order', () => {
  assert.deepEqual(searchPages(pages, 'tap time'), [
    { id: 'time', title: 'Time and tempo', index: 0, snippet: 'Set the tempo with Tap.' }
  ])
  assert.deepEqual(searchPages(pages, 'missing words'), [])
})

test('an added entry of the news is marked, but not a moved one or one with a corrected text', () => {
  const entry = (bold, rest) => ({ rest, querySelector: () => ({ textContent: bold + '.' }) })
  const before = [entry('Draw a kick', 'Choose Kick maker.'), entry('Tune a voice', 'Press Tune.'), entry('Loop yourself', 'Add Looper.')]
  const seen = ['Draw a kick', 'Tune a voice', 'Loop yourself']
  assert.deepEqual(unseenNews(before, seen), [])
  const [kick, , looper] = before
  const added = entry('Hum a tune', 'Press Hum.')
  assert.deepEqual(unseenNews([looper, added, entry('Tune a voice', 'Press Tune twice.'), kick], seen), [added])
})

test('a look at only the new entries does not count as having read the page, but reading them to the end does', () => {
  const part = (more = {}) => {
    const names = new Set()
    const on = {}
    return {
      classList: { contains: (name) => names.has(name), toggle: (name, set) => (set ? names.add(name) : names.delete(name)) },
      addEventListener: (type, hear) => (on[type] = hear), fire: (type) => on[type](), setAttribute() {}, after() {}, ...more,
    }
  }
  const [count, only, all] = [part(), part(), part()]
  const items = ['Hum a tune', 'Tune a voice'].map((bold) => part({ querySelector: () => ({ textContent: bold }) }))
  const article = part({ hidden: false, ownerDocument: { createElement: () => part({ children: [count, only, all] }) }, querySelector: () => part(), querySelectorAll: () => items })
  const scroll = part({ clientHeight: 500, scrollTop: 0, scrollHeight: 3000 })
  let seen = ['Tune a voice']
  markNews(article, scroll, { seen: () => seen, see: (entries) => (seen = entries) })
  // One entry fits without scrolling.
  scroll.scrollHeight = 500
  only.fire('click')
  scroll.fire('scroll')
  assert.deepEqual(seen, ['Tune a voice'])
  scroll.scrollHeight = 800
  scroll.scrollTop = 300
  scroll.fire('scroll')
  assert.deepEqual(seen, ['Hum a tune', 'Tune a voice'])
})
