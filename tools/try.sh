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
make base; make lat40; make playback; make duty; make both
sed -i "s/latencyHint: 'interactive'/latencyHint: 0.04/" try-lat40/audio.js try-both/audio.js
sed -i "s/latencyHint: 'interactive'/latencyHint: 'playback'/" try-playback/audio.js
for v in duty both; do sed -i "s/      await breathe()/      await new Promise((r) => setTimeout(r, performance.now() - (globalThis.sliceAt ?? performance.now())));globalThis.sliceAt = performance.now()/" try-$v/wav.js; done
node tools/browser_speed.mjs --dist try-base --minutes 1 --only play,scroll,zoom,drag,export
for v in lat40 playback duty both base; do node tools/browser_speed.mjs --dist try-$v --minutes 1 --only export; done
