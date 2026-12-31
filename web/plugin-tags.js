// Keep versions of a family together, even when the release number is part of the product name.
const names = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

export function pluginNames(list) {
  // The companion opens the first file with a given class ID.
  const seen = new Set()
  const rows = []
  for (const { id, name, vendor, instrument, version = '', kind = '' } of list) {
    if (seen.has(id)) continue
    seen.add(id)
    const family = name.replace(/\s*v?\d+(?:\.\d+)*$/i, '') || name
    rows.push({ family, id, name, vendor, instrument, version, kind })
  }
  rows.sort((a, b) => names.compare(a.family, b.family) || names.compare(a.vendor, b.vendor)
    || names.compare(b.name, a.name) || names.compare(b.version, a.version))
  return rows.map(({ family, ...plugin }, order) => ({ ...plugin, order }))
}

// A backup can come from anybody. Keep only the fields needed by the picker.
export function pluginTags(data) {
  const idOK = (id) => typeof id === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(id)
  if (!Array.isArray(data?.recent) || data.recent.length > 10 || !data.recent.every(idOK)
      || !Array.isArray(data.entries) || data.entries.length > 4000) return
  const entries = []
  const seen = new Set()
  for (const row of data.entries) {
    if (!idOK(row?.id) || seen.has(row.id) || typeof row.tags !== 'string' || row.tags.length > 128
        || typeof row.star !== 'boolean' || typeof row.hidden !== 'boolean') return
    seen.add(row.id)
    entries.push({ id: row.id, tags: row.tags, star: row.star, hidden: row.hidden })
  }
  const result = { entries, recent: data.recent }
  if (new TextEncoder().encode(JSON.stringify(result)).length <= 900000) return result
}
