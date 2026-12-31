// Folders of the list of songs, one level deep, and the mark for how far a song is. Both are kept in the list of the store beside
// the name of each song, not in the song. A row has `folder`, a name or nothing, and `state`, its place in STATES.

/** No mark, sketch, in work, finished. The app has the same numbers. */
export const STATES = 4
/** Folders in one browser. */
export const MOST_FOLDERS = 200
const MOST_BYTES = 80

/** The name of a folder as it is kept: one line of at most 80 bytes. Empty for none. Anything may come in. */
export function folderName(value) {
  if (typeof value !== 'string') return ''
  const letters = [...value.slice(0, 1000).toWellFormed().replace(/[\x00-\x1f\x7f]+/g, ' ').trim()]
  while (new TextEncoder().encode(letters.join('')).length > MOST_BYTES) letters.pop()
  return letters.join('').trim()
}

/** What a row of the list or of a backup says about its place, `{ folder, state }`, each only if there is one. */
export function placeOf(row) {
  const folder = folderName(row?.folder)
  const state = Number.isInteger(row?.state) && row.state > 0 && row.state < STATES ? row.state : 0
  return { ...(folder && { folder }), ...(state && { state }) }
}

/** The names of all folders in the order of the alphabet, also of those without a song. */
export function foldersOf({ folders = [], songs }) {
  const names = new Set([...folders, ...songs.map(({ folder }) => folder)].map(folderName).filter(Boolean))
  return [...names].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}

/** Changes `list` and says whether it did. A song goes into `folder`, which is made if it is new, or out of any if that is empty. */
export function putInFolder(list, id, folder) {
  const row = list.songs.find((x) => x.id === id)
  const name = folderName(folder)
  if (!row || (name && !makeFolder(list, name) && !foldersOf(list).includes(name))) return false
  if (name) row.folder = name
  else delete row.folder
  return true
}

export function setState(list, id, state) {
  const row = list.songs.find((x) => x.id === id)
  if (!row || !(Number.isInteger(state) && state >= 0 && state < STATES)) return false
  if (state) row.state = state
  else delete row.state
  return true
}

/** False if there is one of that name, or too many. */
export function makeFolder(list, folder) {
  const name = folderName(folder)
  const all = foldersOf(list)
  if (!name || all.includes(name) || all.length >= MOST_FOLDERS) return false
  list.folders = [...all, name]
  return true
}

/** Gives a folder another name. With that of another one, their songs come together. */
export function renameFolder(list, from, to) {
  const name = folderName(to)
  const all = foldersOf(list)
  if (!name || !all.includes(from)) return false
  list.folders = [...new Set(all.map((x) => (x === from ? name : x)))]
  for (const row of list.songs) if (row.folder === from) row.folder = name
  return true
}

/** Takes a folder away. Its songs stay, in no folder. */
export function removeFolder(list, name) {
  const all = foldersOf(list)
  if (!all.includes(name)) return false
  list.folders = all.filter((x) => x !== name)
  for (const row of list.songs) if (row.folder === name) delete row.folder
  return true
}
