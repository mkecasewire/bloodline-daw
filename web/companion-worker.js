// Owns the connection to the companion, away from the page: sound that is played by hand must not wait while the page draws.

const [KIND_PLACE, RE_PLACE, PLUGIN_PLACE, FRAMES_PLACE, COUNT_PLACE, EXTRA_PLACE] = [0, 4, 8, 12, 40, 44]
const HEAD = 48
const MOVE = 16
const AUDIO = 1, SIDE_AUDIO = 5
// The page numbers its own requests below this.
const FIRST_RE = 2 ** 30

/**
 * Handles the messages of `companion-socket.js`; `post(message, transfer)` answers them.
 *
 * `{ id, chain, port }` starts a stream: each `{ serial, data }` from the port is an audio message of the protocol, which goes
 * through the plugins of the chain in order. `moves` has those of the later plugins, packed. The answer has the same serial, and no `data` if a plugin refused.
 */
export function createBridge(post, Socket) {
  const sockets = new Map()
  // Streamed requests under way.
  const waiting = new Map()
  let last = 0

  function pass(request, data) {
    const re = FIRST_RE + (last = (last + 1) % FIRST_RE)
    const view = new DataView(data)
    const side = request.sides?.[request.place]
    view.setUint32(KIND_PLACE, side ? SIDE_AUDIO : AUDIO, true)
    view.setUint32(RE_PLACE, re, true)
    view.setUint32(PLUGIN_PLACE, request.chain[request.place], true)
    const moves = request.moves?.[request.place - 1]
    // Only the first plugin gets the notes. In an answer the count is that of edits, in a request that of moves.
    if (request.place) {
      view.setUint32(COUNT_PLACE, (moves?.byteLength ?? 0) / MOVE, true)
      view.setUint32(EXTRA_PLACE, 0, true)
    }
    if (request.socket.readyState !== 1) return
    waiting.set(re, request)
    if (!side && !moves?.byteLength && (!request.place || data.byteLength === HEAD + view.getUint32(FRAMES_PLACE, true) * 8)) return request.socket.send(data)
    const sound = HEAD + view.getUint32(FRAMES_PLACE, true) * 8
    // A returned block can have parameter edits. Only forward its audio.
    const rows = request.place ? new Uint8Array(moves ?? 0) : new Uint8Array(data, sound)
    const all = new Uint8Array(sound + (side?.byteLength ?? 0) + rows.byteLength)
    all.set(new Uint8Array(data, 0, sound))
    if (side) all.set(new Uint8Array(side), sound)
    all.set(rows, all.length - rows.length)
    request.socket.send(all.buffer)
  }

  function open(id, url) {
    const socket = new Socket(url)
    socket.binaryType = 'arraybuffer'
    sockets.set(id, socket)
    socket.onopen = () => post({ id, type: 'open' })
    socket.onclose = () => {
      sockets.delete(id)
      for (const [re, request] of waiting) if (request.socket === socket) waiting.delete(re)
      post({ id, type: 'close' })
    }
    socket.onmessage = ({ data }) => {
      const text = typeof data === 'string'
      let re = text ? undefined : new DataView(data).getUint32(RE_PLACE, true)
      if (text && waiting.size && data.includes('"error"')) re = JSON.parse(data).re
      const request = waiting.get(re)
      if (!request) return post({ id, type: 'message', data }, text ? [] : [data])
      waiting.delete(re)
      if (text) return request.port.postMessage({ serial: request.serial })
      if (++request.place < request.chain.length) return pass(request, data)
      request.port.postMessage({ serial: request.serial, data }, [data])
    }
  }

  return ({ id, url, send, close, chain, port }) => {
    if (url) return open(id, url)
    const socket = sockets.get(id)
    if (!socket) return
    if (close) socket.close()
    else if (chain) port.onmessage = ({ data: { serial, data, moves, sides } }) => pass({ socket, port, chain, serial, moves, sides, place: 0 }, data)
    else socket.send(send)
  }
}

if (globalThis.DedicatedWorkerGlobalScope) {
  const receive = createBridge((message, transfer) => postMessage(message, transfer), WebSocket)
  onmessage = ({ data }) => receive(data)
}
