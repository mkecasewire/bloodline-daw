#!/bin/bash
# Temporary: tries variants.
export TRY=1 BLOODLINE_BROWSER=firefox
rm -rf try-*; cp -r dist try-rest; cp -r dist try-base; cp -r dist try-fine
sed -i "s/^  resting = on$/  resting = false/" try-base/wasm.js
sed -i "s/if (blocks.length % BLOCKS_PER_SLICE === 0)/if (true)/" try-fine/wav.js
for v in rest base fine rest base fine; do timeout 130 node tools/browser_speed.mjs --dist try-$v --minutes 1 --only export; done
sed -i "s/^    const made = (context = new AudioContext(.*/&; window.C = made/" try-rest/audio.js
for v in 1 2 3; do timeout 130 node tools/browser_speed.mjs --dist try-rest --minutes 1 --only latency; done
true
