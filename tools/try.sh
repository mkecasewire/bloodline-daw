#!/bin/bash
# Temporary: tries variants.
export TRY=1 BLOODLINE_BROWSER=firefox
make() { rm -rf "try-$1"; cp -r dist "try-$1"
  sed -i "s/^    const made = (context = new AudioContext(.*/&; window.C = made/" "try-$1/audio.js"
  python3 - "try-$1" <<'P'
import sys
p=sys.argv[1]+'/blood-ui/host.js'; s=open(p).read()
s=s.replace("      frame = ui.step(now, type, mods, a, b)\n","      const t0 = performance.now(); frame = ui.step(now, type, mods, a, b); const t1 = performance.now()\n",1)
s=s.replace("      paint(frame)\n      sync(frame, type === ev.down)\n","      paint(frame); const t2 = performance.now()\n      sync(frame, type === ev.down); const t3 = performance.now(); const T = window.T ??= { n: 0 }; T.n++; T.step = (T.step || 0) + t1 - t0; T.paint = (T.paint || 0) + t2 - t1; T.sync = (T.sync || 0) + t3 - t2\n",1)
s=s.replace("      opts.onFrame?.()\n","      const t4 = performance.now(); opts.onFrame?.(); T.on = (T.on || 0) + performance.now() - t4\n",1) if False else s
open(p,'w').write(s)
P
}
make base; make duty; make quarter; make ink; make batch
sed -i "s/      await breathe()/      await new Promise((r) => setTimeout(r, performance.now() - (globalThis.sliceAt ?? performance.now())));globalThis.sliceAt = performance.now()/" try-duty/wav.js
sed -i "s/      await breathe()/      await new Promise((r) => setTimeout(r, 3 * (performance.now() - (globalThis.sliceAt ?? performance.now()))));globalThis.sliceAt = performance.now()/" try-quarter/wav.js
python3 - <<'P'
for v in ['ink','batch']:
    p=f'try-{v}/blood-ui/render.js'; s=open(p).read()
    a='''    ctx.fillStyle = ink(p + QUAD.fill)
    fill(x, y, x + w, y + h)
'''
    assert a in s
    if v=='ink':
        s=s.replace(a,'''    const css = ink(p + QUAD.fill)
    if (css !== lastInk) ctx.fillStyle = lastInk = css
    fill(x, y, x + w, y + h)
    if (half(p + QUAD.border) > 0) lastInk = ''
''')
        s=s.replace("  const inks = new Map()\n","  let lastInk = ''\n  const flush = () => { lastInk = '' }\n  const inks = new Map()\n",1)
        s=s.replace("    const kind = data.getUint32(p + QUAD.kind, true)\n    const radii","    lastInk = ''\n    const kind = data.getUint32(p + QUAD.kind, true)\n    const radii",1)
    else:
        # Consecutive rectangles of one colour in one path, per layer pass.
        s=s.replace(a,'''    const css = ink(p + QUAD.fill)
    if (half(p + QUAD.border) > 0) flush()
    else {
      if (css !== lastInk) { flush(); lastInk = css; ctx.beginPath(); open = true }
      const l = Math.max(x, cx), t = Math.max(y, cy), r = Math.min(x + w, cx + cw), b = Math.min(y + h, cy + ch)
      if (r > l && b > t) ctx.rect(l, t, r - l, b - t)
      return true
    }
    ctx.fillStyle = css
    fill(x, y, x + w, y + h)
''')
        s=s.replace("  const inks = new Map()\n","  let lastInk = '', open = false\n  const flush = () => { if (open) { ctx.fillStyle = lastInk; ctx.fill() } open = false; lastInk = '' }\n  const inks = new Map()\n",1)
        s=s.replace("    const kind = data.getUint32(p + QUAD.kind, true)\n    const radii","    flush()\n    const kind = data.getUint32(p + QUAD.kind, true)\n    const radii",1)
    if True:
        s=s.replace("          drawQuad(p, data.getUint32(p + QUAD.flags, true))\n        }\n","          drawQuad(p, data.getUint32(p + QUAD.flags, true))\n        }\n        drawQuad.flush()\n",1)
        s=s.replace("  return function drawOne(p, flags) {","  drawOne.flush = flush\n  return drawOne\n  function drawOne(p, flags) {",1)
    open(p,'w').write(s)
P
for v in base ink batch base ink batch; do timeout 120 node tools/browser_speed.mjs --dist try-$v --minutes 1 --only through,zoom; done
for v in duty base quarter duty base quarter; do timeout 150 node tools/browser_speed.mjs --dist try-$v --minutes 1 --only export; done
true
