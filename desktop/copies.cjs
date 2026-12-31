// The page supplies bytes and a title, never a folder or a path. Keep the book of files in the program's own data.
const fs = require('node:fs/promises')
const { basename, join } = require('node:path')
const { randomUUID } = require('node:crypto')
const { crc32 } = require('node:zlib')

function reason(error, system = process.platform) {
  // A no to the question of macOS, or the same later in its settings.
  if (system === 'darwin' && ['EPERM', 'EACCES'].includes(error.code)) return 'macOS does not let Bloodline write to that folder'
  if (system === 'darwin' && error.code === 'EBUSY') return 'the folder is busy'
  if (['ENOSPC', 'EDQUOT'].includes(error.code)) return 'the disk is full'
  if (['ENOENT', 'ENODEV', 'ENOTDIR', 'EIO'].includes(error.code)) return 'the folder or drive is missing'
  if (['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) return 'the folder is locked or busy, possibly with OneDrive'
  return 'the folder cannot accept the copy'
}

async function checksum(file) {
  let sum = 0
  for await (const bytes of file.createReadStream({ autoClose: false, start: 0 })) sum = crc32(bytes, sum)
  return sum
}

// Only touch plain files in this directory. Never follow a replaced folder, junction or file link.
async function directory(state, create = false) {
  if (create && state.first) await fs.mkdir(state.path, { recursive: true })
  const stat = await fs.lstat(state.path)
  if (!stat.isDirectory() || await fs.realpath(state.path) !== state.path) throw Error('Folder changed')
  return state.path
}

function nameOf(value) {
  if (typeof value !== 'string' || !/^[^\\/:*?"<>|\x00-\x1f]+\.bloodline$/i.test(value) ||
      /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\s*\./i.test(value)) throw Error('Invalid name')
  return value
}

async function matches(folder, entry) {
  const path = join(folder, nameOf(entry.name))
  const info = await fs.lstat(path)
  return info.isFile() && info.size === entry.size && info.mtimeMs === entry.modified
}

function createCopies({ app, dialog, shell }) {
  const book = join(app.getPath('userData'), 'folder-copies.json')
  let state, active
  async function save(next) {
    await fs.writeFile(book + '.tmp', JSON.stringify(next), { mode: 0o600 })
    await fs.rename(book + '.tmp', book)
    state = next
  }
  async function load() {
    if (state) return
    try { state = JSON.parse(await fs.readFile(book, 'utf8')) }
    catch (e) {
      if (e.code !== 'ENOENT') throw e
      state = { id: randomUUID(), first: true, path: join(app.getPath('documents'), 'Bloodline'), on: true, copies: [] }
    }
    // A crash before publication leaves only a private, random staging name.
    if (state.part) await discard()
  }
  async function discard() {
    await active?.file.close().catch(() => {})
    active = undefined
    if (state.part && /^\.writing-[a-f0-9-]{36}\.bloodline$/.test(state.part)) {
      await directory(state).then(folder => fs.unlink(join(folder, state.part))).catch(() => {})
    }
  }
  const status = () => ({ id: state.id, name: basename(state.path), on: state.on, copies: state.copies })
  async function prune(made) {
    const group = state.copies.filter(x => x.folder === made.folder && x.song === made.song && x.title === made.title && x.whole === made.whole)
    const gone = new Set()
    let kept = 0
    for (const entry of group.reverse()) {
      try {
        const folder = await directory(state)
        if (!await matches(folder, entry)) { gone.add(entry); continue }
        if (++kept <= 3) continue
        const path = join(folder, entry.name)
        const file = await fs.open(path, 'r')
        const sum = await checksum(file).finally(() => file.close())
        if (sum === entry.sum && await matches(await directory(state), entry)) await fs.unlink(path)
        gone.add(entry)
      } catch (e) { if (e.code === 'ENOENT') gone.add(entry) }
    }
    if (gone.size) await save({ ...state, copies: state.copies.filter(x => !gone.has(x)) })
  }

  async function request(op, data) {
    await load()
    if (op === 'status') return status()
    if (op === 'choose' || op === 'stop') {
      const path = op === 'choose' ? (await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })).filePaths[0] : state.path
      if (!path) return
      const chosen = op === 'choose' ? await fs.realpath(path) : path
      await discard()
      await save({ ...state, path: chosen, id: chosen === state.path ? state.id : randomUUID(), first: state.first && op === 'stop', on: op === 'choose', part: undefined })
      return status()
    }
    if (op === 'show') {
      for (const entry of state.copies.slice().reverse()) {
        if (entry.folder !== state.id || entry.song !== data) continue
        const folder = await directory(state)
        if (await matches(folder, entry).catch(() => false)) {
          await shell.showItemInFolder(join(folder, entry.name))
          return true
        }
      }
      return false
    }
    if (op === 'opening') {
      const { response } = await dialog.showMessageBox({
        type: 'question', message: 'This is a copy of a song in Songs.',
        detail: 'Open the song in your list to keep working on it, or open this copy as a separate song.',
        buttons: ['Open saved song', 'Open separate copy', 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
      })
      return response
    }
    if (op === 'begin') {
      if (!state.on || active || state.id !== data.folder || !Number.isSafeInteger(data.size) || data.size <= 0 || data.size >= 2 ** 32) throw Error('Invalid copy')
      const folder = await directory(state, true)
      const token = randomUUID()
      const part = '.writing-' + token + '.bloodline'
      await save({ ...state, first: false, part })
      const file = await fs.open(join(folder, part), 'wx+', 0o600)
      active = { file, token, size: data.size }
      return token
    }
    if (!active || active.token !== data.token) throw Error('Copy ended')
    if (op === 'abort') return discard()
    const { file, size } = active
    if (op === 'write') {
      const { position, bytes } = data
      if (!(bytes instanceof Uint8Array) || !Number.isSafeInteger(position) || position < 0 || position + bytes.length > size) throw Error('Invalid piece')
      const { bytesWritten } = await file.write(bytes, 0, bytes.length, position)
      if (bytesWritten !== bytes.length) throw Error('Incomplete write')
      return
    }
    if (op !== 'finish') throw Error('Unknown request')
    const { song, title, whole, time, stamp } = data
    if (!Number.isSafeInteger(song) || typeof title !== 'string' || Buffer.byteLength(title) > 160 || typeof stamp !== 'string' || !Number.isFinite(time) || !/^\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d$/.test(stamp)) throw Error('Invalid song')
    await file.sync()
    const info = await file.stat()
    if (info.size !== size) throw Error('Incomplete copy')
    const sum = await checksum(file)
    await file.close()
    const folder = await directory(state)
    const part = join(folder, state.part)
    const check = await fs.lstat(part)
    if (!check.isFile() || check.ino !== info.ino || check.dev !== info.dev) throw Error('File changed')
    // Creating a link publishes the entire file at once and never replaces an existing name.
    for (let n = 1; ; n++) {
      const safe = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\s*\./i.test(title) ? '_' + title : title
      const name = nameOf(safe + ' ' + stamp + (n === 1 ? '' : ' (' + n + ')') + '.bloodline')
      try { await fs.link(part, join(folder, name)) }
      catch (e) { if (e.code === 'EEXIST') continue; throw e }
      const made = { folder: state.id, song, title, whole: !!whole, time, name, size, sum, modified: check.mtimeMs }
      await discard()
      await save({ ...state, part: undefined, copies: [...state.copies, made] })
      await prune(made).catch(() => {})
      return made
    }
  }

  // IPC calls can overlap, including a folder change in the middle of a write.
  let pending = Promise.resolve()
  return (...args) => {
    pending = pending.then(() => request(...args)).then(value => ({ value }), error => ({ error: reason(error) }))
    return pending
  }
}

module.exports = { createCopies, reason }
