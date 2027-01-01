"""Flat shapes for the eight bow scenes. Run from the root with CairoSVG and Pillow."""
from io import BytesIO
from pathlib import Path
from math import sin
import cairosvg
from PIL import Image


def gradient(name, colours, axis='x'):
    stops = ''.join(f'<stop offset="{i/(len(colours)-1)}" stop-color="#{c}"/>' for i,c in enumerate(colours))
    return f'<linearGradient id="{name}" x2="{int(axis=="x")}" y2="{int(axis=="y")}">{stops}</linearGradient>'


defs = ''.join([
    gradient('stage', ['111b24','213843','162630'], 'y'),
    gradient('wood', ['742f19','d57536','f6ad50','ab4d1f','562419'],'y'),
    gradient('dark', ['402129','963d24','c46c33','772622','361720'],'y'),
    gradient('gold', ['bd773e','f9cb78','ffeeae','b86a37','78362a'],'y'),
    gradient('brass', ['855231','f7cb78','a86737','76412a','edb260']),
    gradient('steel', ['4f8494','9fdde1','eef6e8','7aadb9','416578']),
    gradient('glaze', ['397586','8cd3d4','54adb6','3d8899','20506a']),
    gradient('ebony', ['131618','434044','26252a','080c11'],'y')
])


def render(w, h, scene):
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{w*2}" height="{h*2}" viewBox="0 0 {w} {h}"><defs>{defs}</defs>{scene}</svg>'
    return Image.open(BytesIO(cairosvg.svg2png(bytestring=svg.encode()))).convert('RGBA')


def strip(name, frames):
    w,h = frames[0].size
    result = Image.new('RGBA',(w,h*len(frames)))
    for i,frame in enumerate(frames):
        result.paste(frame,(0,i*h))
    result.save(Path('web/art') / f'bs-bowed-{name}-{len(frames)}.webp', quality=81, method=6)


def body(i):
    # Two mirrored bouts joined by a narrow waist.
    shape = ('M323 140 C320 74 370 47 408 69 Q421 74 431 66 C412 95 490 95 482 50 '
             'Q491 59 507 49 C611 -5 658 56 658 140 C658 224 611 285 507 231 '
             'Q491 221 482 230 C490 185 412 185 431 214 Q421 206 408 211 C370 233 320 206 323 140 Z')
    height = [0.78,0.91,1.12][i]
    varnish = ['wood','dark','wood'][i]
    pieces = [f'<g transform="translate(0 {140*(1-height)}) scale(1 {height})">',
              f'<path d="{shape}" fill="url(#{varnish})" stroke="#532720" stroke-width="10"/>',
              f'<path d="{shape}" fill="none" stroke="#ffcd78" stroke-width="2"/>',
              f'<clipPath id="grain"><path d="{shape}"/></clipPath><g clip-path="url(#grain)">']
    for y in range(24,259,3):
        pieces.append(f'<path d="M315 {y} q142 {sin(y)*4} 351 0" stroke="#3a1712" opacity=".16" fill="none"/>')
    pieces += ['''</g><path d="M340 106 Q361 63 402 79 M514 61 Q596 20 630 75" fill="none" stroke="#fff1bc" stroke-width="5" opacity=".48"/>
    <path d="M650 127 L694 127 L694 153 L650 153Z" fill="url(#ebony)"/>''',
               '<rect x="685" y="137" width="48" height="6" fill="url(#steel)"/>' if i==2 else '']
    for y,sign in [(101,1),(179,-1)]:
        pieces.append(f'''<g transform="translate(455 {y}) scale(1 {sign})" fill="#261513">
        <path d="M-24 6 C-25 -13 25 8 37 -16 C34 4 -18 -8 -24 6Z"/><circle cx="-24" cy="6" r="4"/><circle cx="37" cy="-16" r="5"/>
        <path d="M3 -2 l-4 -6 10 5Z"/></g>''')
    pieces.append('''<path d="M78 123 L372 110 V170 L78 157Z" fill="url(#wood)" stroke="#55251b" stroke-width="4"/>
    <path d="M537 109 Q590 126 660 130 V150 Q590 154 537 171Z" fill="url(#ebony)" stroke="#171523" stroke-width="3"/>
    <path d="M169 125 L425 114 V166 L169 155Z" fill="url(#ebony)"/>
    <path d="M168 122 V158" stroke="#f8dc9b" stroke-width="6"/>
    <path d="M484 106 V174" stroke="#6a2615" stroke-width="14"/>
    <path d="M482 106 V174" stroke="#ffd49b" stroke-width="8"/>
    <circle cx="62" cy="140" r="23" fill="url(#wood)" stroke="#723a21" stroke-width="4"/>
    <circle cx="62" cy="140" r="12" fill="none" stroke="#52251c" stroke-width="4"/>''')
    for j in range(4):
        x,y=92+j*19,140+(-1 if j%2 else 1)*32
        pieces.append(f'''<path d="M{x} 140 V{y}" stroke="#171515" stroke-width="6"/>
        <ellipse cx="{x}" cy="{y}" rx="10" ry="8" fill="url(#ebony)"/>
        <path d="M{x} 140 L169 {131+j*6} L482 {119+j*14} H543" fill="none" stroke="#fff1c3" stroke-width="{1+j*.2}"/>
        <circle cx="544" cy="{119+j*14}" r="4" fill="url(#brass)"/>''')
    return ''.join(pieces)+'</g>'


def stage(i):
    scene = '''<rect width="740" height="280" fill="url(#stage)"/>
    <rect x="7" y="7" width="726" height="266" fill="none" stroke="#43606a" rx="5"/>
    <ellipse cx="370" cy="220" rx="270" ry="20" fill="#0b1820" opacity=".46"/>'''
    if i<3:
        scene += body(i)
    elif i==3:
        for y in [36,61,86,203]:
            scene += f'<path d="M36 {y} q334 106 668 0" stroke="#64929a" stroke-width="1.5" fill="none" opacity=".7"/>'
    elif i==4:
        for j in range(14):
            x=68+j*43
            h=194-j*7
            scene+=f'''<rect x="{x+6}" y="108" width="28" height="{h*.71}" rx="11" fill="url(#brass)"/>
            <rect x="{x}" y="38" width="38" height="{h}" rx="5" fill="url(#steel)" stroke="#183037" stroke-width="3"/>
            <path d="M{x+4} 46 h30 M{x+4} {h+28} h30" stroke="#d4e5dc" stroke-width="2"/>
            <circle cx="{x+19}" cy="61" r="4" fill="#37434a"/><circle cx="{x+19}" cy="{h+15}" r="4" fill="#37434a"/>'''
    elif i==5:
        scene+='''<rect x="66" y="34" width="608" height="212" rx="16" fill="url(#dark)" stroke="#db9046" stroke-width="8"/>
        <path d="M139 40 L598 240 M155 240 L574 40" stroke="#ac6436" stroke-width="17"/>
        <path d="M196 36 Q314 156 182 246" stroke="#f8da92" stroke-width="16" fill="none"/>'''
        for j in range(16):
            y=54+j*11.4
            for d in [0,3]:
                scene+=f'<path d="M108 {y+d} L626 {y+d}" stroke="#ffeab0" stroke-width="1.3"/>'
            for x in [108,626]:
                scene+=f'<circle cx="{x}" cy="{y}" r="4" fill="url(#steel)"/>'
    elif i==6:
        scene+='''<ellipse cx="370" cy="238" rx="69" ry="10" fill="url(#steel)"/>
        <path d="M370 157 V237" stroke="url(#steel)" stroke-width="10"/>
        <path d="M366 161 V237 H379 V161" fill="url(#steel)"/>
        <path d="M281 56 C258 238 482 238 459 56Z" fill="url(#glaze)" fill-opacity=".44" stroke="#a8e3ed" stroke-width="3"/>
        <ellipse cx="370" cy="56" rx="89" ry="18" stroke="#d3ffff" stroke-width="4" fill="#426b7b"/>
        <path d="M308 78 Q308 136 342 148" fill="none" stroke="#efffff" stroke-width="10" opacity=".83"/>'''
    else:
        scene+='''<path d="M280 100 C160 42 186 212 280 193" fill="none" stroke="#76cfc8" stroke-width="24"/>
        <path d="M267 67 L274 207 Q279 247 370 247 Q452 247 454 207 L460 67Z" fill="url(#glaze)"/>
        <ellipse cx="364" cy="67" rx="96" ry="26" fill="#204254" stroke="#bbefe2" stroke-width="7"/>
        <path d="M271 156 Q366 186 457 156 M271 165 Q366 195 457 165" stroke="#fff4c9" stroke-width="4" fill="none"/>
        <path d="M290 95 L295 147" stroke="#e6f4cf" stroke-width="11" opacity=".6"/>'''
    return render(740,280,scene)


strip('stage',[stage(i) for i in range(8)])
strip('stick',[render(24,220,'''<path d="M4 5 L4 206" stroke="#fff0bd" stroke-width="5"/>
<path d="M4 6 L19 2 Q9 100 19 216" fill="none" stroke="#8d4428" stroke-width="6"/>
<path d="M4 4 L18 2 Q8 100 18 216" fill="none" stroke="#f0ac55" stroke-width="2"/>
<rect x="4" y="187" width="18" height="25" rx="3" fill="url(#ebony)" stroke="#ce9561"/>
<rect x="11" y="162" width="9" height="25" fill="url(#brass)"/>
<circle cx="12" cy="200" r="4" fill="#ffecc1"/>''')])
strip('chair',[render(72,90,'''<rect x="9" y="4" width="54" height="48" rx="12" fill="url(#wood)" stroke="#eca558" stroke-width="3"/>
<path d="M18 49 L11 86 M54 49 L61 86" stroke="#e2a666" stroke-width="6"/>
<rect x="5" y="43" width="62" height="22" rx="9" fill="url(#dark)" stroke="#f4bd71" stroke-width="2"/>
<path d="M16 29 H56 M16 17 H56" stroke="#57291d" stroke-width="3"/>''')])
