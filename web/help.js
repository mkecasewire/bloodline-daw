// A page appears once, with its first matching heading, paragraph, list item or table row.
export function searchPages(pages, query) {
  const phrase = query.trim().toLowerCase().replace(/\s+/g, ' ')
  const results = []
  for (const { id, title, blocks } of pages) {
    if (!phrase || title.toLowerCase().includes(phrase)) {
      results.push({ id, title })
      continue
    }
    for (const [index, block] of blocks.entries()) {
      const text = block.replace(/\s+/g, ' ').trim()
      const at = text.toLowerCase().indexOf(phrase)
      if (at < 0) continue
      const start = at <= 28 ? 0 : text.lastIndexOf(' ', at - 28) + 1
      const nextSpace = text.indexOf(' ', at + phrase.length + 40)
      const end = nextSpace < 0 ? text.length : nextSpace
      const snippet = (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
      results.push({ id, title, index, snippet })
      break
    }
  }
  if (results.length || !phrase.includes(' ')) return results
  // A beginner may know the words on a control without knowing their order.
  const words = phrase.split(' ')
  for (const { id, title, blocks } of pages) {
    for (const [index, block] of blocks.entries()) {
      const text = block.replace(/\s+/g, ' ').trim()
      const line = (title + ' ' + text).toLowerCase()
      if (words.every(word => line.includes(word))) {
        results.push({ id, title, index, snippet: text.length > 90 ? text.slice(0, 90) + '…' : text })
        break
      }
    }
  }
  return results
}

/** What the page What is new lists, by the bold words that begin each entry: in groups by purpose, the ten best first and the newest at the top of each group. */
export function listNews(guide) {
  return [...guide.querySelectorAll('#guide-new li > strong:first-child')].map((title) => title.textContent.replace(/\.$/, ''))
}

/** The line about the entries that are not in `seen`; empty if there are none. */
export function newsLine(entries, seen) {
  const fresh = entries.filter((entry) => !seen.includes(entry))
  if (fresh.length < 2) return fresh.join('')
  return `${fresh[0]}, and ${fresh.length - 1} more`
}

/** Index the articles once the guide has loaded. `run` gets the name of a command in the app. */
export function createGuide(guide, surface, run) {
  const search = guide.querySelector('#guide-search')
  const index = guide.querySelector('details')
  const nav = guide.querySelector('nav')
  const count = guide.querySelector('#guide-count')
  const scroll = guide.querySelector('#guide-scroll')
  const articles = [...guide.querySelectorAll('article')]
  const searchable = 'h2, p, li, tr'
  const pages = articles.map(article => ({
    id: article.id,
    title: article.querySelector('h1').textContent,
    blocks: [...article.querySelectorAll(searchable)].map(node => node.textContent),
  }))
  let current = articles[0]

  function list() {
    const results = searchPages(pages, search.value)
    nav.replaceChildren()
    for (const { id, title, index: match, snippet } of results) {
      const link = document.createElement('a')
      link.href = '#' + id
      link.textContent = title
      if (id === current.id) link.setAttribute('aria-current', 'page')
      if (snippet) {
        link.dataset.match = match
        const detail = document.createElement('span')
        detail.textContent = snippet
        link.append(detail)
      }
      nav.append(link)
    }
    count.textContent = results.length ? String(results.length) : 'No results. Try a shorter search.'
    index.open = true
    scroll.scrollTop = 0
  }

  function read(article, match) {
    current.hidden = true
    current = article
    current.hidden = false
    search.value = ''
    list()
    index.open = false
    // Keep the heading in view unless the search matched a later section.
    const block = current.querySelectorAll(searchable)[match]
    // What belongs to a heading stands below it.
    block?.scrollIntoView({ block: block.matches('h2') ? 'start' : 'nearest' })
    const target = block && scroll.scrollTop > 0 ? block : current.querySelector('h1')
    target.tabIndex = -1
    target.focus({ preventScroll: true })
  }

  guide.addEventListener('click', event => {
    if (event.target.matches('button.command')) {
      surface.focus({ preventScroll: true })
      return run(event.target.textContent)
    }
    const link = event.target.closest('a')
    if (!link || !link.getAttribute('href').startsWith('#guide-')) return
    event.preventDefault()
    read(articles.find(article => '#' + article.id === link.hash), link.dataset.match)
  })
  guide.querySelector('#guide-home').addEventListener('click', () => read(articles[0]))
  search.addEventListener('input', list)
  search.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) nav.firstElementChild?.click()
  })

  function close() {
    guide.hidden = true
    surface.focus({ preventScroll: true })
  }
  guide.querySelector('#guide-close').addEventListener('click', close)
  guide.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return
    event.preventDefault()
    close()
  })

  /** Opens the guide where it was, or at the page with this name and there at one of its headings, counted from 1. */
  return function openGuide(page, heading) {
    guide.hidden = false
    if (page) {
      const article = articles.find(article => article.id === 'guide-' + page)
      const blocks = [...article.querySelectorAll(searchable)]
      return read(article, blocks.indexOf(article.querySelectorAll('h2')[heading - 1]))
    }
    current.hidden = false
    search.value = ''
    list()
    index.open = false
    search.focus({ preventScroll: true })
  }
}
