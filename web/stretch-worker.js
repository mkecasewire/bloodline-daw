// Stretches a recording away from the page, which would otherwise freeze for seconds. The first message says what to do, and
// each one after it brings the next frames of the recording and is answered with those of the result.
import { openStretch } from './stretch-loop.js'

let step
onmessage = ({ data }) => {
  if (!step) return (step = openStretch(data))
  const channels = step(data)
  postMessage(channels, channels.map((side) => side.buffer))
}
