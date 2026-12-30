// The page's end of the connection that `companion-worker.js` owns.

let worker
let last = 0
const sockets = new Map()

/** What `connectCompanion` uses of a WebSocket. */
export class CompanionSocket {
  constructor(url) {
    this.id = ++last
    if (!worker) {
      worker = new Worker(new URL('./companion-worker.js', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data: { id, type, data } }) => {
        const socket = sockets.get(id)
        if (type === 'close') sockets.delete(id)
        socket?.[`on${type}`]?.({ data })
      }
      worker.onerror = () => {
        worker = undefined
        const all = [...sockets.values()]
        sockets.clear()
        for (const socket of all) socket.onclose?.()
      }
    }
    sockets.set(this.id, this)
    worker.postMessage({ id: this.id, url })
  }

  send(data) {
    worker?.postMessage({ id: this.id, send: data }, typeof data === 'string' ? [] : [data])
  }

  close() {
    worker?.postMessage({ id: this.id, close: true })
  }

  /** A port for `PlayedStream`, whose sound goes through these plugins. */
  stream(chain) {
    const { port1, port2 } = new MessageChannel()
    worker?.postMessage({ id: this.id, chain, port: port1 }, [port1])
    return port2
  }
}
