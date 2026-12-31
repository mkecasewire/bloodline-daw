// Only direct, regular backup files in this user's Downloads. The page never supplies a path.
const { readdir, lstat, open } = require('node:fs/promises')
const { constants } = require('node:fs')
const { join } = require('node:path')

module.exports = function downloads(answer, folder) {
  let listed = new Map()
  answer('backups', async () => {
    const files = new Map()
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.bloodbackup$/i.test(entry.name)) continue
      const info = await lstat(join(folder, entry.name)).catch(() => null)
      if (info?.isFile()) files.set(entry.name, info)
    }
    listed = files
    return [...files].map(([name, info]) => ({ name, size: info.size, lastModified: info.mtimeMs }))
      .sort((a, b) => b.lastModified - a.lastModified)
  })
  answer('backupPiece', async (name, offset) => {
    const info = listed.get(name)
    if (!info || !Number.isSafeInteger(offset) || offset < 0 || offset >= info.size) throw Error('Unknown backup or position')
    const file = await open(join(folder, name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const current = await file.stat()
      if (!current.isFile() || ['dev', 'ino', 'size', 'mtimeMs'].some(key => info[key] !== current[key])) throw Error('The backup changed. Choose it again.')
      const chunk = Buffer.alloc(Math.min(4 * 1024 * 1024, info.size - offset))
      const { bytesRead } = await file.read(chunk, 0, chunk.length, offset)
      if (!bytesRead) throw Error('The backup ended early.')
      return chunk.subarray(0, bytesRead)
    } finally {
      await file.close()
    }
  })
}
