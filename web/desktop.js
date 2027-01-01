// The installed program, or null in a browser. Its contract is docs/design/desktop.md. A part of it adds its functions here.
export const desktop = globalThis.bloodlineDesktop ?? null

// A File made from a response has no native path. A dropped or picked File already has one.
const paths = new WeakMap()
export const pathOf = file => file && (paths.get(file) || (file instanceof File && desktop?.pathOf(file)))

/** Collect files one at a time, also when a second launch arrives during the first import. */
export function acceptFiles(drop, busy, tell, host = desktop, read = fetch) {
  if (!host) return
  async function wait() {
    while (busy()) await new Promise(done => setTimeout(done, 100))
  }
  async function drain() {
    for (;;) {
      const next = await host.ask('opened')
      if (!next) return
      await wait()
      const response = await read('/open/' + next.token, { headers: { 'X-Bloodline-Open': '1' } })
      if (!response.ok) {
        tell('Could not open ' + next.name)
        continue
      }
      try {
        // Chromium streams the response into its blob store. No whole-file array in JS or IPC.
        const file = new File([await response.blob()], next.name, { lastModified: Date.parse(response.headers.get('Last-Modified')) })
        paths.set(file, next.path)
        await wait()
        await drop({ files: [file], items: [{ kind: 'file', getAsFile: () => file }] }, [-1, -1])
      } catch (error) { tell(next.name + ': ' + error.message) }
    }
  }
  let queue = Promise.resolve()
  const check = () => (queue = queue.then(drain).catch(error => tell(error.message)))
  host.on('files-waiting', check)
  return check()
}

/** Ask only the companion for audio under the project folder. It keeps its own file restrictions. */
export async function besideProject(project, companion, wanted) {
  const path = companion?.files && pathOf(project)
  if (!path) return wanted.map(() => undefined)
  const folder = path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
  return Promise.all(wanted.map(async name => {
    const parts = name.split(/[\\/]/)
    // A Live project moved to another drive can still have its Samples folder.
    const samples = parts.findLastIndex(part => part.toLowerCase() === 'samples')
    const relative = /^(?:[a-z]:|[\\/])/i.test(name) ? parts.slice(samples < 0 ? -1 : samples) : parts
    if (relative.some(part => part === '..' || /[:\x00-\x1f]/.test(part))) return
    const file = await companion.file(folder + relative.join(folder.at(-1))).catch(() => undefined)
    if (file) return { ...file, webkitRelativePath: name }
  }))
}

// The release page, the same as in desktop/updates.cjs. It has the programs for Windows, Mac and Linux.
export const download = 'https://github.com/mkecasewire/bloodline-daw/releases/tag/app'

export const desktopCopies = desktop && (async (action, data) => {
  const { value, error } = await desktop.ask('copies', action, data)
  if (error) throw Error(error)
  return value
})

// What a person does with the file from the release page. macOS replaces no program that is open.
const MAC_STEPS = 'Download the new one and close Bloodline. Drag it into Applications, choose Replace, and allow it once with Open Anyway in System Settings, Privacy & Security. Your songs stay.'

/** The notice and news use the same places as website updates. No reload or restart button. */
export function desktopUpdates({ settings, preferences, offer, withdraw, inform }) {
  let automatic = settings.get('lookForUpdates') !== false
  let version, missing, busy, notice

  function clear() {
    if (notice) withdraw(notice)
    notice = undefined
  }

  function announce(next, page, full) {
    notice = 'Bloodline ' + next + ' is available.'
    if (page === 'readOnly') notice += ' This AppImage cannot be replaced here.'
    if (full) notice += ' There is too little room for it beside the program. Make ' + full + ' MB free there first. Until then this version stays.'
    if (page === 'mac') notice += ' ' + MAC_STEPS
    offer(notice, page ? 'Open release page' : 'Download', () => download(next, page))
  }

  async function download(next, page) {
    if (busy) return
    busy = true
    clear()
    if (!page) inform('Downloading Bloodline ' + next + '…')
    try {
      const result = await desktop.ask('downloadUpdate', next)
      if (result?.page === 'readOnly') return inform('Bloodline cannot replace this AppImage here. Save the new one from the release page in a folder you can write to.')
      // The steps are still needed after the browser has come to the front.
      if (result?.page === 'mac') return announce(next, page)
      if (result?.page) return
      if (result?.full) return announce(next, page, result.full)
      inform('Bloodline ' + next + ' is ready. It will install when you close the program with playback stopped and work saved.')
    } catch {
      if (page) return inform('Could not open the release page. Check your browser settings.')
      inform('The update could not be downloaded and checked. Look for updates again in Preferences.')
    } finally {
      busy = false
    }
  }

  async function check(manual = false) {
    if (busy || (!manual && !automatic)) return
    busy = true
    if (manual) inform('Looking for updates…')
    try {
      const result = await desktop.ask('checkUpdate')
      if (!manual && !automatic) return
      clear()
      if (result.version) {
        announce(result.version, result.page, result.full)
      } else if (manual) {
        if (result.ready) inform('Bloodline ' + result.ready + ' is ready to install when you close the program.')
        else if (result.downloading) inform('The update is downloading.')
        else if (result.unavailable) inform('Updates are available in the installed program.')
        else if (result.unpublished) inform('No newer version of Bloodline has been published yet.')
        else inform('You have the latest version of Bloodline.')
      }
    } catch {
      if (manual) inform('Could not look for updates. Check your connection and try again.')
    } finally {
      busy = false
    }
  }

  desktop.ask('about').then(about => {
    if (about.packaged === false) return
    version = about.version
    missing = about.missing?.join(', ') ?? ''
    preferences(version, automatic, missing)
    void check()
    setInterval(() => check(), 24 * 60 * 60 * 1000)
  })
  return {
    check: () => check(true),
    toggle() {
      automatic = !automatic
      settings.set('lookForUpdates', automatic)
      preferences(version, automatic, missing)
      if (automatic) void check()
      else clear()
    },
  }
}

// The ordinary reload gate also covers playback, preview, a song take and queued or failed saves.
export function safeForUpdate({ idle, recording, exporting, saving }) {
  return idle && !recording && !exporting && !saving
}

let name = '', progress
export function windowSong(json) {
  if (!desktop) return
  try { name = json ? JSON.parse(new TextDecoder().decode(json)).project.name : 'Untitled' }
  catch { name = '' }
}

export function windowProgress(state, value) {
  progress = state === 1 ? value : undefined
}

/** Runs what was chosen in the menu bar of a Mac: the name of a command. */
export function followMenu(run) { desktop?.on('menu', run) }

// Opening Chromium's audio helper before the Mac has answered can cause a second question.
export function openMicrophone(media, constraints, host = desktop) {
  if (host?.system !== 'darwin') return media.getUserMedia(constraints)
  return host.ask('microphone').then(allowed => {
    if (!allowed) throw new DOMException('Microphone access denied.', 'NotAllowedError')
    return media.getUserMedia(constraints)
  })
}

// Both float above the canvas. Keep their state while the page needs the space.
export function coverOverlays(waiting, notice, film) {
  if (notice.hidden !== waiting) notice.hidden = waiting
  film.covers(waiting)
}

export function inputProblem(error) {
  // The program itself shows where to change it.
  if (desktop?.system === 'darwin' && (error.cause ?? error).name === 'NotAllowedError') return 'macOS does not let Bloodline use the microphone.'
  if (desktop && desktop.system === 'win32' && (error.cause ?? error).name === 'NotAllowedError') {
    return 'Windows denied microphone access. In Settings, open Privacy & security, then Microphone. Allow desktop apps to use your microphone.'
  }
  return error.message
}

// Playback and takes do not all go through the same command. Report only transitions,
// including in a minimized window. On close, flush the pending edit before reporting.
export function followWindow(read, save) {
  if (!desktop) return
  let previous, preparing = false
  function report() {
    const state = { ...read(preparing), name, progress }
    const now = JSON.stringify(state)
    if (now === previous) return
    previous = now
    desktop.ask('windowState', state, preparing).catch(error => console.warn(error.message))
  }
  desktop.on('prepareClose', () => {
    preparing = true
    previous = undefined
    save()
    report()
  })
  desktop.on('stayOpen', () => { preparing = false })
  report()
  const timer = setInterval(report, 250)
  addEventListener('pagehide', () => clearInterval(timer), { once: true })
}

/** Prefer shared words. Only choose between sentences when the advice is different. */
export const wording = (website, program) => desktop ? program : website

// News of ASIO, which only Windows has.
const FOR_DRIVERS = /^(Play through the ASIO driver of your interface|Record several inputs through a sound driver)\./

// News headlines also appear at startup, before the other pages load.
export function desktopNews(guide) {
  const system = { linux: 'Linux', darwin: 'Mac' }[desktop?.system]
  if (!system) return
  for (const title of guide.querySelectorAll('#guide-new li > strong:first-child')) {
    if (FOR_DRIVERS.test(title.textContent)) title.closest('li').remove()
    else if (title.textContent.includes('Windows')) {
      title.textContent = title.textContent.replace('on Windows and Linux', system === 'Mac' ? 'on a Mac' : 'on Linux')
        .replace('in the Windows program', `in the ${system} program`)
    }
  }
}

// The guide is indexed once. Replace whole sections that have different instructions before building that index.
function section(article, title, replacement) {
  const heading = [...article.querySelectorAll('h2')].find(node => node.textContent === title)
  if (!heading) return
  while (heading.nextElementSibling && heading.nextElementSibling.tagName !== 'H2') heading.nextElementSibling.remove()
  if (replacement) heading.after(replacement.cloneNode(true))
  else heading.remove()
}

// The pages name the keys of Windows and Linux, some with those of a Mac beside them.
function macKeys(item) {
  if (!/Ctrl|on a Mac/i.test(item.textContent)) return
  item.innerHTML = item.innerHTML
    .replace(/\s*\(<strong>Cmd<\/strong> on a Mac\)/g, '')
    .replace(/\s*On a Mac, hold\s+<strong>Command\+Option<\/strong>\./, '')
    .replace(/On a Mac, use <strong>Command<\/strong> for Ctrl\s+and <strong>Option<\/strong> for Alt\./, 'Where it says <strong>Alt</strong>, press <strong>Option</strong>.')
    .replaceAll('Ctrl', 'Cmd')
}

export function desktopGuide(guide) {
  if (!desktop) return
  const page = name => guide.querySelector('#guide-' + name)
  const mac = desktop.system === 'darwin'
  // What only Windows has goes from both of the others.
  const other = mac || desktop.system === 'linux'
  const own = mac ? 'mac' : other ? 'linux' : 'windows'
  const platform = page(own)
  for (const name of ['windows', 'mac', 'linux']) {
    if (name === own) continue
    const wrong = page(name)
    for (const link of guide.querySelectorAll(`a[href="#${wrong.id}"]`)) {
      const row = link.closest('tr')
      if (row) row.remove()
      else {
        link.href = '#' + platform.id
        link.textContent = platform.querySelector('h1').textContent
      }
    }
    wrong.remove()
  }
  const instructions = title => [...platform.querySelectorAll('h2')].find(node => node.textContent === title).nextElementSibling
  const storage = page('storage')
  const plugins = page('plugins')
  storage.querySelector('p + p').replaceWith(instructions('Find your songs and copies').cloneNode(true))
  section(storage, 'Keep copies in a folder', instructions('Find your songs and copies').nextElementSibling)
  section(storage, 'Check the browser save')
  section(page('questions'), 'My song is gone', instructions('Find your songs and copies'))
  plugins.querySelector('p + p').replaceWith(instructions('Use plugins').cloneNode(true))
  for (const name of ['Connect the companion', 'On a Mac', 'On Linux', 'Coming from Windows']) section(plugins, name)
  if (other) {
    section(page('recording'), 'Record through a sound driver on Windows')
    section(page('sound'), 'Play through an ASIO driver on Windows')
  }
  if (mac) for (const item of guide.querySelectorAll('article:not(#guide-mac) :is(p, li, td)')) macKeys(item)
  for (const item of guide.querySelectorAll(`article:not(#${platform.id}) :is(p, li)`)) {
    const text = item.textContent
    if (other && (mac ? /^(Windows:|Linux:)/ : /^(Windows:|Mac:)/).test(text)) item.remove()
    else if (other && text.startsWith('This guide names the keys')) {
      if (mac) item.innerHTML = 'Where this guide says <strong>Alt</strong>, press <strong>Option</strong>.'
      else item.remove()
    } else if (mac && text.startsWith('Logic is made for a Mac.')) item.remove()
    else if (other && /^Plugins\. Plugins run through/.test(text)) {
      item.replaceChildren('Plugins. Bloodline includes the companion. ', text.slice(text.indexOf('VST2')))
    } else if (other && text.includes('On Windows, Space also plays')) {
      item.innerHTML = item.innerHTML.replace(/ On Windows, .*?the plugin\./, '')
    } else if (other && text.startsWith('See the sound in more plugins.')) {
      item.innerHTML = item.innerHTML.replace(/, and on Windows .*?too\./, '.')
    } else if (/^(Chrome and Edge pass on|Firefox cannot keep|Safari does not support|Use Chrome, Edge or Firefox|When little space is left|Clearing site data|The song is open in another tab|If you have an older companion)/.test(text)) item.remove()
    else if (text.startsWith('Come back tomorrow.')) {
      item.replaceChildren('Come back tomorrow. Find your projects in ', item.querySelector('button'), ' and keep a ', item.querySelector('a'), ' too.')
    } else if (text.startsWith('Firefox passes on')) item.textContent = 'Check the settings of your device for a format with more channels.'
    else if (text.startsWith('Your interface has eight inputs')) item.textContent = 'If you see fewer inputs than expected, click Are inputs missing?'
    else if (text.startsWith('A web page only gets')) item.remove()
    else if (text.startsWith('Chrome and Edge remember the folder')) item.textContent = 'Choose a folder to make its sounds available in Bloodline.'
    else if (text.startsWith('Plugins need the Bloodline Companion')) item.textContent = 'Bloodline includes the companion. Check Preferences under Plugins.'
    else if (/^Plugins need the companion/.test(text)) item.textContent = 'Bloodline supports VST3 and CLAP plugins. VST2 plugins do not run.'
    else if (text.startsWith('If the letters play and the MIDI')) item.textContent = 'Check that the keyboard is connected and MIDI access is allowed.'
  }
  // Preserve links, command buttons and formatting when a few words differ.
  for (const article of guide.querySelectorAll(`article:not(#${platform.id})`)) {
    const nodes = document.createTreeWalker(article, NodeFilter.SHOW_TEXT)
    while (nodes.nextNode()) {
      const node = nodes.currentNode
      if (other && node.data.includes('Windows')) {
        node.data = node.data.replace('The folders of Windows and of programs', 'System and program folders')
      }
      if (!/browser|site data|tab\b|chrome|firefox|same address|pair|page (closed|open|crashes)/i.test(node.data) || node.parentElement.matches('button, code')) continue
      node.data = node.data
        .replace("the browser's settings for this page", 'your privacy settings')
        .replace("the browser's microphone permission", 'microphone permission')
        .replace('The browser shows it to Bloodline', 'Bloodline shows it')
        .replace('In the browser’s storage', 'In local storage')
        .replace("In the browser's storage", 'In local storage')
        .replace('If you clear the data of the browser, the way back is gone too.', '')
        .replace('before clearing the browser\'s data', 'on another disk')
        .replace('so clearing site data erases them', 'so keep an extra copy')
        .replace('Chrome and Edge ask where to save it. Firefox and Safari download it, and more than 1 GB comes as several files. Keep all of them.', 'Keep all parts of the backup together.')
        .replace('When you close the tab', 'When you close the window')
        .replace('at the same address', 'with the same account')
        .replace('one browser', 'this installation')
        .replace('Update your browser or use another one', 'Update Bloodline')
        .replace('Some browsers, such as Firefox on some systems, cannot make AAC and offer only the second.', 'If AAC is unavailable, choose Uncompressed.')
        .replace('Some browsers cannot make a video.', 'If video encoding is unavailable, export the audio separately.')
        .replace('Every browser can make one', 'Bloodline can make one')
        .replace('browsers only name the devices after that', 'only then do the device names appear')
        .replace('A browser reads', 'Bloodline reads')
        .replace('or in Chrome and Edge another device', 'or another device')
        .replace(', as Chrome and Edge can', '')
        .replace(' Chrome, Edge and Safari can make it on Windows and on a Mac.', '')
        .replace('Chrome and Edge write the song you work on', 'Bloodline writes the song you work on')
        .replace('in Chrome and Edge', 'here')
        .replace('from every browser', 'from Bloodline')
        .replace('in every browser', 'in Bloodline')
        .replace('The browser may have cleared it, or the page closed', 'Bloodline may have closed')
        .replace('if the browser cleared the sound', 'if the recording is missing')
        .replace('if you still need to pair', 'to check the connection')
        .replace('check that the browser tab is not muted, and', 'and')
        .replace('If a song is open in another tab, close that tab first.', 'Close the song first.')
        .replace('use another browser for the export', 'export the sound separately')
        .replace(/\bin (?:this|the|your) browser\b(?!['’])/g, 'here')
        .replace(/\b(?:This|The|Your|this|the|your) browser\b/g, 'Bloodline')
        .replace(/\b(?:the page|the tab) (closed|open|crashes)\b/g, 'Bloodline $1')
    }
  }
  const about = document.createElement('article')
  about.id = 'guide-about'
  about.hidden = true
  about.innerHTML = '<h1>About</h1><p>Bloodline</p><h2>Licences and notices</h2><ul></ul>'
  platform.after(about)
  desktop.ask('about').then(({ version }) => { about.querySelector('p').textContent = 'Bloodline ' + version })
  showLicences(about.querySelector('ul'))
}

async function showLicences(list) {
  try {
    const response = await fetch('./licences/index.json')
    if (!response.ok) throw Error()
    for (const { name, file } of await response.json()) {
      const item = document.createElement('li')
      item.append(Object.assign(document.createElement('a'), { href: file, target: '_blank', rel: 'noopener', textContent: name }))
      list.append(item)
    }
  } catch {
    list.textContent = 'Licence notices are included with the packaged program.'
  }
}
