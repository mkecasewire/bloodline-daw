// Renders a scene of this folder with Bloodshot and puts its pictures below each other in web/art/.
// Usage: node art/strip.mjs <Bloodshot's folder> <scene> <name> [frames] [size] [--card | --whole] [--set key=value …]
// For example: node art/strip.mjs ~/bloodshot knobs knob-metal 64 160 --set look=1
// --card cuts out a rectangle with round corners instead of a circle, for a fader cap or a switch.
// --whole keeps the corners, for a case or a picture that is not round. Its size may be 900x500.
// art/README.md says how to get Bloodshot.
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const [home, scene, name, ...rest] = process.argv.slice(2)
if (!home || !/^[a-z_]+$/.test(scene ?? '') || !/^[a-z0-9-]+$/.test(name ?? '')) {
  console.error('Usage: node art/strip.mjs <Bloodshot\'s folder> <scene> <name> [frames] [size] [--card | --whole] [--set key=value …]')
  process.exit(1)
}
const more = rest.findIndex((x) => x.startsWith('--'))
const [frames = 64, size = '160'] = more < 0 ? rest : rest.slice(0, more)
const sets = more < 0 ? [] : rest.slice(more).filter((x) => x !== '--whole' && x !== '--card')
const box = size.includes('x') ? size : `${size}x${size}`
const bloodshot = resolve(home)
const here = fileURLToPath(new URL('.', import.meta.url))
const art = join(here, '..', 'web', 'art')

function run(command, args) {
  const { status } = spawnSync(command, args, { cwd: bloodshot, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, BLOODSHOT_TRACE: process.env.BLOODSHOT_TRACE ?? 'cpu' } })
  if (status !== 0) process.exit(status || 1)
}

copyFileSync(join(here, `${scene}.blood`), join(bloodshot, 'src', 'examples', 'flagship', `${scene}.blood`))
run('./scripts/bloodshot', ['build', scene])
const stills = mkdtempSync(join(tmpdir(), 'strip-'))
const numbers = Array.from({ length: Number(frames) }, (_, i) => `f${i}`)
run(`./target/${scene}`, [...sets, '--size', box, '--scale', '1', '--stills', stills, '--at', numbers.join(',')])
// Round, with a soft edge: what lies around a knob belongs to the case that it stands on.
const round = `format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*clip((0.44*W-hypot(X-W/2+0.5,Y-H/2+0.5))/1.5,0,1)'`
const [cardW, cardH, corner] = [0.395, 0.42, 0.06]
const far = `hypot(max(abs(X-W/2+0.5)-(${cardW}-${corner})*W,0),max(abs(Y-H/2+0.5)-(${cardH}*H-${corner}*W),0))`
const card = `format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*clip((${corner}*W-${far})/1.5,0,1)'`
const cut = rest.includes('--whole') ? '' : `${rest.includes('--card') ? card : round},`
run('ffmpeg', ['-v', 'error', '-y', '-start_number', '0', '-i', join(stills, 'f%d.png'), '-vf', `${cut}tile=1x${frames}`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '88', join(art, `${name}-${frames}.webp`)])
rmSync(stills, { recursive: true })
