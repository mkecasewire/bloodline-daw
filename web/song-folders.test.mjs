import assert from 'node:assert/strict'
import { test } from 'node:test'
import { folderName, foldersOf, makeFolder, MOST_FOLDERS, placeOf, putInFolder, removeFolder, renameFolder, setState } from './song-folders.js'

test('a song lies in one folder at most, and stays when the folder goes', () => {
  const list = { songs: [{ id: 1 }, { id: 2 }, { id: 3 }] }
  assert(makeFolder(list, ' Album ') && !makeFolder(list, 'Album') && !makeFolder(list, ' '))
  assert(putInFolder(list, 1, 'Album') && putInFolder(list, 2, 'Album') && putInFolder(list, 1, 'Film') && !putInFolder(list, 9, 'Film'))
  assert.deepEqual([foldersOf(list), list.songs.map((x) => x.folder)], [['Album', 'Film'], ['Film', 'Album', undefined]])
  assert(renameFolder(list, 'Film', 'Film 2') && !renameFolder(list, 'Film', 'x') && !renameFolder(list, 'Album', ''))
  assert.equal(list.songs[0].folder, 'Film 2')
  assert(renameFolder(list, 'Film 2', 'Album'))
  assert.deepEqual([foldersOf(list), list.songs.map((x) => x.folder)], [['Album'], ['Album', 'Album', undefined]])
  assert(putInFolder(list, 2, '') && removeFolder(list, 'Album') && !removeFolder(list, 'Album'))
  assert.deepEqual([foldersOf(list), list.songs], [[], [{ id: 1 }, { id: 2 }, { id: 3 }]])
})

test('marks and names from outside are checked', () => {
  const list = { songs: [{ id: 1 }] }
  assert(setState(list, 1, 3) && !setState(list, 1, 4) && !setState(list, 1, 1.5) && !setState(list, 2, 1))
  assert.deepEqual(placeOf(list.songs[0]), { state: 3 })
  assert(setState(list, 1, 0))
  for (const row of [null, {}, { folder: 5, state: '1' }, { folder: ' \n ', state: -1 }, { state: 99 }]) assert.deepEqual(placeOf(row), {})
  assert.deepEqual(placeOf({ folder: 'a\nb', state: 2 }), { folder: 'a b', state: 2 })
  assert(new TextEncoder().encode(folderName('😀'.repeat(500))).length <= 80)
  for (let i = 0; i < MOST_FOLDERS + 5; i++) makeFolder(list, `F${i}`)
  assert.equal(foldersOf(list).length, MOST_FOLDERS)
  assert(!putInFolder(list, 1, 'one more') && putInFolder(list, 1, 'F7'))
})
