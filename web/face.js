// The page of an instrument's window. The app itself runs in the page that opened it, whose `faceLink` this one draws.
import { dripFront } from './face-drip.js'

const owner = parent !== window ? parent : opener
const link = owner?.faceLink
if (!link) {
  document.body.textContent = 'The song that this instrument belongs to is closed.'
} else {
  // Both pages have to use one clock, or the app would jump in time.
  const clock = owner.performance
  Object.defineProperty(performance, 'now', { value: () => clock.now() })
  Object.assign(document.documentElement.dataset, owner.document.documentElement.dataset)
  // Drawn for one size and shown at another: the surface is scaled as a whole.
  const { width, height } = link.size
  const fit = () => document.documentElement.style.setProperty('--size', Math.min(innerWidth / width, innerHeight / height))
  fit()
  addEventListener('resize', fit)
  document.title = link.title
  const { start } = await import('./blood-ui/host.js')
  const front = dripFront(document.getElementById('surface'))
  let ui
  ui = await start({ app: link.app, onFrame() { link.onFrame(); front(ui) }, onAppError: link.onAppError })
  front(ui)
  link.ready(ui)
}
