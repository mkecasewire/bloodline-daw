// The page sees ports and a clock. Only the worker knows how sound gets to the companion.
export async function openDriverOutput({ key, url, id, rate, buffer, inputs = [], outputs = [0, 1], onGone, onReset, onLate }) {
  const channel = i => Number.isInteger(i) && i >= 0 && i < 256
  if (!/^[0-9a-f]{32}$/.test(id) || !Number.isInteger(rate) || rate <= 0 ||
    !Number.isInteger(buffer) || buffer <= 0 || buffer > 2048 ||
    !inputs.every(channel) || !outputs.every(channel)) throw Error('Check the driver, rate, buffer and channels.')
  const worker = new Worker(new URL('./driver-worker.js', import.meta.url), { type: 'module' })
  const { port1, port2 } = new MessageChannel()
  const nodes = new Map()
  let heard = performance.now(), frame = 0, state = 'suspended', info
  // How long the driver takes until a block is heard, in seconds.
  const behind = () => (info.margin + info.out) / rate
  const clock = {
    sampleRate: rate, baseLatency: 0,
    get state() { return state },
    get currentTime() { return frame / rate + (state === 'running' ? Math.max(0, performance.now() - heard) / 1000 : 0) },
    get outputLatency() { return behind() },
    getOutputTimestamp() {
      return { contextTime: Math.max(0, this.currentTime - behind()), performanceTime: performance.now() }
    },
  }

  function close() {
    if (state === 'closed') return
    frame = clock.currentTime * rate
    state = 'closed'
    for (const node of nodes.values()) node.port.close()
    port1.close()
    worker.terminate() // Closing the dedicated socket also releases the driver in the companion.
  }

  await new Promise((resolve, reject) => {
    function lost(why) {
      if (state === 'closed') return
      close()
      if (info) onGone?.(why)
      else reject(Error(why))
    }
    worker.onerror = event => lost(event.message || 'The sound worker ended.')
    worker.onmessage = ({ data }) => {
      if (state === 'closed') return
      switch (data.type) {
        case 'ready':
          info = data.info
          heard = performance.now()
          state = 'running'
          return resolve()
        case 'clock':
          frame = data.frame
          heard = data.time - performance.timeOrigin
          return
        case 'late':
          info.late += data.late
          info.margin = data.margin
          return onLate?.(data.late, info)
        case 'reset': return onReset?.()
        case 'gone': return lost(data.why)
        case 'error': return nodes.get(data.name)?.onprocessorerror?.({ error: Error(data.why) })
      }
    }
    worker.postMessage({ type: 'start', key, url, id, rate, buffer, inputs, outputs, beside: port2 }, [port2])
  })

  return {
    clock, info, close, beside: port1,
    panel: () => worker.postMessage({ type: 'panel' }),
    node(name, options) {
      if (state === 'closed') throw Error('The driver has stopped.')
      const { port1, port2 } = new MessageChannel()
      // Connections between the processors are fixed in the worker. Nothing connects to the browser speakers.
      const node = { port: port1, onprocessorerror: null, connect(to) { return to }, disconnect() {} }
      nodes.set(name, node)
      worker.postMessage({ type: 'node', name, options, port: port2 }, [port2])
      return node
    },
  }
}
