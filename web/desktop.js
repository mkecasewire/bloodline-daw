// The installed program, or null in a browser. Its contract is docs/design/desktop.md. A part of it adds its functions here.
export const desktop = globalThis.bloodlineDesktop ?? null

/** Prefer shared words. Only choose between sentences when the advice is different. */
export const wording = (website, program) => desktop ? program : website

// News headlines also appear at startup, before the other pages load.
export function desktopNews(guide) {
  const system = { linux: 'Linux', darwin: 'Mac' }[desktop?.system]
  if (!system) return
  for (const title of guide.querySelectorAll('#guide-new li > strong:first-child')) {
    if (title.textContent.includes('Windows')) {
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
  if (mac) for (const item of guide.querySelectorAll('article:not(#guide-mac) :is(p, li, td)')) macKeys(item)
  for (const item of guide.querySelectorAll(`article:not(#${platform.id}) :is(p, li)`)) {
    const text = item.textContent
    if (other && (mac ? /^(Windows:|Linux:)/ : /^(Windows:|Mac:)/).test(text)) item.remove()
    else if (other && text.startsWith('This guide names the keys')) {
      if (mac) item.innerHTML = 'Where this guide says <strong>Alt</strong>, press <strong>Option</strong>.'
      else item.remove()
    } else if (mac && text.startsWith('Logic is made for a Mac.')) item.remove()
    else if (other && text.startsWith('Plugins. VST3 plugins run through')) {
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
    else if (/^VST3 plugins need the companion/.test(text)) item.textContent = 'Bloodline supports VST3 and CLAP plugins. VST2 plugins do not run.'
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
