# Prints the stack of every thread of the stuck page process, with names from Mozilla's symbol server.
import json, re, subprocess, sys, urllib.request
pid = sys.argv[1]
text = subprocess.run(['sudo', 'gdb', '-p', pid, '-batch', '-ex', 'set pagination off', '-ex', 'thread apply all bt 45'], capture_output=True, text=True).stdout
maps = []
for l in open('/tmp/maps'):
    m = re.match(r'(\w+)-(\w+) \S+ (\w+) \S+ \d+\s+(/\S+)', l)
    if m: maps.append((int(m[1], 16), int(m[2], 16), int(m[3], 16), m[4]))
base = {}
for a, b, off, f in maps: base[f] = min(base.get(f, 1 << 64), a - off)
mods, ids = [], {}
def module(f):
    if f not in ids:
        n = subprocess.run(['sudo', 'readelf', '-n', f], capture_output=True, text=True).stdout
        m = re.search(r'Build ID: (\w+)', n); h = bytes.fromhex(m[1])[:16] if m else b'\0' * 16
        d = (h[3::-1] + h[5:3:-1] + h[7:5:-1] + h[8:]).hex().upper() + '0'
        ids[f] = len(mods); mods.append([f.split('/')[-1], d])
    return ids[f]
threads = []
for part in re.split(r'\nThread ', text)[1:]:
    head, *rows = part.split('\n'); frames = []
    for r in rows:
        m = re.match(r'#\d+\s+(0x\w+)?(?: in )?(.*)', r)
        if not m: continue
        pc = int(m[1], 16) if m[1] else None
        place = pc and next((x for x in maps if x[0] <= pc < x[1]), None)
        frames.append((module(place[3]), pc - base[place[3]]) if place else (-1, 0)); 
        if not place: frames[-1] = (-1, 0, m[2][:90])
    threads.append((head, frames))
job = {'memoryMap': mods, 'stacks': [[[f[0], f[1]] for f in fr if f[0] >= 0] for _, fr in threads]}
req = urllib.request.Request('https://symbolication.services.mozilla.com/symbolicate/v5', json.dumps({'jobs': [job]}).encode(), {'Content-Type': 'application/json', 'User-Agent': 'stack'})
try: res = json.load(urllib.request.urlopen(req, timeout=100))['results'][0]
except Exception as e: print('symbols:', e, getattr(e, 'read', lambda: b'')()[:300]); print(text[-6000:]); sys.exit()
print({k: v for k, v in res['found_modules'].items() if v})
for (head, _), st in sorted(zip(threads, res['stacks']), key=lambda t: int(t[0][0].split()[0])):
    print('T', head[:90]); print('   ' + ' < '.join((f.get('function') or f['module'] + '+' + f['module_offset'])[:110] for f in st[:40 if head.startswith('1 ') else 16]))
