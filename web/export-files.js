// The files that large exports are built in, in the private storage of the browser. They go by themselves an hour later, when the next
// one is made; the panel "Space" can remove them sooner.
import { PACK_FOLDER } from './bundle.js'
import { cleanOldScratch, SCRATCH_FOLDER } from './stems.js'

/** A folder, or undefined if there is none: looking must not make one. */
async function folder(name) {
  try {
    return await (await navigator.storage.getDirectory()).getDirectoryHandle(name)
  } catch {}
}

async function weigh(dir) {
  let bytes = 0
  for await (const entry of dir?.values() ?? []) {
    // One that has just gone takes nothing.
    bytes += entry.kind === 'directory' ? await weigh(entry) : await entry.getFile().then((file) => file.size, () => 0)
  }
  return bytes
}

/** How many bytes they take. */
export async function exportFilesSize() {
  try {
    return (await weigh(await folder(PACK_FOLDER))) + (await weigh(await folder(SCRATCH_FOLDER)))
  } catch (error) {
    console.warn('The files of exports could not be counted', error)
    return 0
  }
}

/** Removes them, except those that an export under way in any tab still writes. */
export async function clearExportFiles() {
  const [packs, scratch] = [await folder(PACK_FOLDER), await folder(SCRATCH_FOLDER)]
  // The browser refuses to remove a file that is being written.
  for await (const name of packs?.keys() ?? []) await packs.removeEntry(name).catch((error) => console.warn('A file of an export stays', error))
  if (scratch) await cleanOldScratch(scratch)
}
