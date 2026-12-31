// The kept views of the arrangement: which tracks show, under a name. They belong to a song but not to its saved file, so the
// settings of this browser hold them by the number of the song. See `app/track_views.blood`.

const KEY = 'trackViews'

export function openTrackViews(settings) {
  const all = () => {
    const saved = settings.get(KEY)
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}
  }
  /** The views of a song; none without a number, as when the browser stores no songs. */
  const of = (song) => {
    const views = song === undefined ? [] : all()[song]
    return Array.isArray(views) ? views : []
  }
  const keep = (song, views) => {
    if (song === undefined) return
    const { [song]: _, ...others } = all()
    settings.set(KEY, views.length ? { ...others, [song]: views } : others)
  }
  return { of, keep, copy: (from, to) => keep(to, of(from)) }
}
