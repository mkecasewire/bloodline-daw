import { createServer } from 'node:http'
import { execSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { open } from '../firefox.mjs'
const page = `<!doctype html><title>x</title><body>hello<script>
const log = globalThis.log = [], t0 = performance.now()
const say = globalThis.say = (...a) => log.push(((performance.now() - t0) / 1000).toFixed(1) + ' ' + a.join(' '))
navigator.mediaDevices.addEventListener('devicechange', () => say('devicechange'))
globalThis.list = async () => say('devices', JSON.stringify((await navigator.mediaDevices.enumerateDevices()).map(d => [d.kind, d.label, d.deviceId.slice(0, 5)])))
globalThis.make = (name) => { const c = globalThis[name] = new AudioContext(); say(name, 'made', c.state, c.sampleRate, 'maxch', c.destination.maxChannelCount, 'onerror' in c)
  c.onstatechange = () => say(name, 'state', c.state); c.onerror = (e) => say(name, 'error', e.type)
  c.resume().then(() => say(name, 'resumed'), (e) => say(name, 'refused', e.name, e.message)) }
globalThis.look = () => { for (const n of ['a', 'b', 'c']) if (globalThis[n]) say(n, globalThis[n].state, globalThis[n].currentTime.toFixed(2), 'lat', globalThis[n].outputLatency, 'act', navigator.userActivation?.hasBeenActive); return list() }
</script>`
const server = createServer((_, r) => { r.setHeader('content-type', 'text/html'); r.end(page) }).listen(4199)
const p = await open('http://127.0.0.1:4199/')
console.log(p.log.at(-1))
await p.run('look()')
await p.run('make("a")'); await delay(1500); await p.run('look()')
await p.click(300, 300); await p.run('(say("click"), a.resume().then(() => say("again resumed"), e => say("again", e.message)), 1)'); await delay(3000); await p.run('look()')
await p.run('make("b")'); await delay(3000); await p.run('look()')
await p.run('say("pulse")'); execSync('pulseaudio --start --exit-idle-time=-1')
await delay(6000); await p.run('look()')
await p.run('make("c")'); await delay(3000); await p.run('look()')
await p.run('(navigator.mediaDevices.getUserMedia({ audio: true }).then(() => say("gum"), e => say("gum", e.name)), 1)'); await delay(1500); await p.run('look()')
await p.run('say("pulse gone")'); execSync('pulseaudio --kill'); await delay(5000); await p.run('look()')
await p.run('say("pulse back")'); execSync('pulseaudio --start --exit-idle-time=-1'); await delay(8000); await p.run('look()')
console.log((await p.run('log')).join('\n'))
await p.close(); server.close()
