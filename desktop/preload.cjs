// All that the page gets from the program: `window.bloodlineDesktop`. In a browser it is not there. See docs/design/desktop.md.
const { contextBridge, ipcRenderer, webUtils } = require('electron')

// A name is taken only from here, so that the page cannot reach anything else.
const ASKS = ['about', 'microphone', 'checkUpdate', 'downloadUpdate', 'copies', 'backups', 'backupPiece', 'companion', 'opened', 'windowState',
  'unmixState', 'unmixFetch', 'unmixStop', 'unmixRemove', 'unmixRun']
const EVENTS = ['companion-changed', 'files-waiting', 'prepareClose', 'stayOpen', 'menu', 'unmix']

contextBridge.exposeInMainWorld('bloodlineDesktop', {
  system: process.platform,
  /** Resolves to the answer of `answer(name, …)` in main.cjs. */
  ask: (name, ...args) => (ASKS.includes(name) ? ipcRenderer.invoke(name, ...args) : Promise.reject(Error(`Unknown: ${name}`))),
  /** Calls `work` with what the program tells by this name. */
  on(name, work) {
    if (!EVENTS.includes(name)) throw Error(`Unknown: ${name}`)
    ipcRenderer.on(name, (_, value) => work(value))
  },
  /** Where a file lies that was dropped or chosen, or an empty text. */
  pathOf: (file) => webUtils.getPathForFile(file),
  updateOnClose: () => ipcRenderer.sendSync('updateOnClose'),
})
