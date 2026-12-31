// Draw the acoustic kit with gradients and turned shapes. Run once with node art/kit.mjs.
// ffmpeg needs its librsvg decoder. Only the finished WebP strips are used in the window.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const work = mkdtempSync(join(tmpdir(), 'kit-'))
const series = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('')
const rect = (x,y,w,h,fill,r=0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`
const disc = (x,y,r,fill,stroke='none',width=1) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`
const group = (t,children) => `<g transform="${t}">${children}</g>`
const at = (x,y,children) => group(`translate(${x} ${y})`,children)
const ring = (n,child) => series(n, i => group('rotate(' + i*360/n + ')', child))
const oval = (x,y,w,h,fill) => at(x,y,group('scale(1 ' + h/w + ')',disc(0,0,w,fill)))
const path = (d,stroke,w) => `<path d="${d}" stroke="${stroke}" fill="none" stroke-width="${w}" stroke-linecap="round"/>`
function gradient(name, stops, radial=false, position='') {
  const tag = radial ? 'radialGradient' : 'linearGradient'
  const colors = stops.split(' ')
  return `<${tag} id="${name}" ${position}>` + colors.map((stop,i) => {
    const [color,alpha=1] = stop.split('/')
    return `<stop offset="${i/(colors.length-1)}" stop-color="#${color}" stop-opacity="${alpha}"/>`
  }).join('') + '</' + tag + '>'
}
const defs = [
  gradient('chrome','131919 889591 f9fff3 999b8b 29302e 767972 fffde6 7c807c 152024'),
  gradient('shell','081412 0c4847 429689 157b71 194744 113736 0c1b1a 22554a 0b181c'),
  gradient('head','fffdec eae3ce cccbbb c5bdac 9d9585',true,'cx="33%" cy="27%" r="80%"'),
  gradient('bass','354040 202928 161d1c 0b0e0e',true,'cx="25%" cy="18%" r="90%"'),
  gradient('shadow','090908/0.96 040807/0.78 020707/0.6 050808/0',true),
  gradient('rug','693e30 482a27 2f1e1c 150f10',true,'r="72%"'),
  gradient('wall','493026 221719 0e1011 221719 493026'),
  gradient('stage','c98345/0.4 c98345/0.12 ffe4ba/0',true),
  gradient('flash','fffceb/0.95 ffd894/0.85 ffbe58/0.6 ffab30/0.08',true),
  gradient('bell','ffebad e7a74a 573000 c58d3a 8c551b',true,'cx="34%" cy="30%" r="70%"'),
].join('')
function render(name,w,h,frames) {
  const file = join(work, 'picture.svg')
  const body = frames.map((frame,i) => at(0,h*i,frame)).join('')
  writeFileSync(file,`<svg xmlns="http://www.w3.org/2000/svg" width="${w*2}" height="${h*2*frames.length}" viewBox="0 0 ${w} ${h*frames.length}"><defs>${defs}</defs>${body}</svg>`)
  const out = fileURLToPath(new URL('../web/art/kit-' + name + '-' + frames.length + '.webp', import.meta.url))
  execFileSync('ffmpeg',['-v','error','-y','-i',file,'-frames:v','1','-c:v','libwebp','-quality','91',out])
}

// The centres are shared with STUDIO_HITS in app/face_kit.blood.
const centres = [[316,301,82,72], [188,252,62,49], [252,136,52,42], [371,132,55,44], [455,273,71,58],
  [76,238,55,43], [551,195,73,56], [124,88,74,56], [507,77,71,53]]
const bolt = disc(0,0,3.1,'#152120') + disc(-.3,-.7,2,'url(#chrome)') + path('M-1 0L1 -1','#24302c',.8)
function drum(i,depth) {
  const [x,y,r,h] = centres[i]
  const shell = i === 1 ? 'url(#chrome)' : 'url(#shell)'
  const cylinder = oval(0,depth,r,h,'#151716') + rect(-r,0,2*r,depth,shell) + oval(0,depth-4,r,h,shell)
    + series(9,k => {
      const t = (k-4)*Math.PI/8
      return rect((r-1)*Math.sin(t)-2, h*Math.cos(t), 4, depth-3,'url(#chrome)',2)
    })
  const skin = disc(0,0,r,'url(#chrome)','#161914',1.5) + disc(0,0,r-4,'#20221f','#e6e4cc',1)
    + disc(0,0,r-7,'url(#head)','#827f75',1.5) + disc(0,0,r-11,'none','#c0b8aa',.8)
    + ring(10,at(0,r-3,bolt))
  return at(x,y,cylinder + group('scale(1 ' + h/r + ')',skin))
}
function brass(i) {
  const [x,y,r,h] = centres[i]
  // A lathed cymbal catches the light in fans. The narrow grooves cross the fans.
  const fan = series(240,k => {
    const a = k*Math.PI/120
    const shine = .4+.26*Math.cos(2*a+1.4)+.23*Math.cos(4*a+.8)+.09*Math.sin(9*a)
    const color = [146+172*shine,85+168*shine,27+131*shine].map(v=>Math.round(v))
    return group('rotate(' + k*1.5 + ')',`<path d="M0 0L${r} -1.5L${r} 1.5Z" fill="rgb(${color})"/>`)
  })
  const top = disc(0,0,r,'#b77a39','#fbd47b',2) + fan
    + series(Math.floor((r-12)/2), k => disc(0,0,r-2*k-1,'none', k%3 ? '#80461a' : '#ffdf88',.42))
    + disc(0,-2,r*.21,'url(#bell)','#704316') + disc(0,-5,6,'#161a17','#e2c984')
    + rect(-2,-15,4,11,'url(#chrome)') + rect(-6,-13,12,3,'url(#chrome)',1)
  return at(x,y,oval(0,i===5?9:3,r+1,h+1,'#633c18') + group('scale(1 ' + h/r + ')',top))
}
function stand(i,dx,dy) {
  const [x,y] = centres[i]
  const legs = 'M-46 24L0 -16L43 20M0 -16L-3 38M0 0L' + (-dx) + ' ' + (-dy)
  return at(x+dx,y+dy,oval(0,10,80,50,'url(#shadow)') + path(legs,'#070c0f',7) + path(legs,'#737d76',4)
    + path(legs,'#fffbe7',1) + rect(-4,-24,8,15,'url(#chrome)',2))
}
function kick() {
  const hoop = disc(0,0,82,'url(#chrome)','#171614',3) + disc(0,0,78,'#815531','#ffe0ad',1)
    + disc(0,0,73,'url(#bass)','#100d0a',3) + disc(0,0,69,'none','#ccc6ad',1)
    + disc(32,31,14,'#080909','#a3977c',2) + ring(10,at(0,79,bolt))
  return at(316,301,oval(0,-63,82,72,'#c18e58') + rect(-82,-63,164,63,'url(#shell)')
    + oval(0,-58,82,72,'url(#shell)') + series(9,k => {
      const t = (k-4)*Math.PI/8
      return rect(80*Math.sin(t)-2,-72*Math.cos(t)-63,4,64,'url(#chrome)',2)
    }) + group('scale(1 .88)',hoop))
}
const room = rect(0,0,632,414,'url(#wall)') + series(33,i=>rect(i*20,0,2,414,'#1b1513'))
  + rect(21,37,590,360,'url(#rug)',6)
  + [0,4,9,22].map(n=>`<rect x="${30+n}" y="${46+n}" width="${572-2*n}" height="${342-2*n}" fill="none" stroke="#916246" stroke-width="1"/>`).join('')
  + series(31,i => at(46+i*18,372,group('rotate(45)',rect(-4,-4,8,8,'#976045'))))
  + oval(80,15,240,220,'url(#stage)') + oval(555,10,240,210,'url(#stage)')
  + centres.map(([x,y,r,h])=>oval(x+5,y+42,r*1.52,h*1.6,'url(#shadow)')).join('')
  + stand(5,8,79) + stand(6,-12,105) + stand(7,15,86) + stand(8,-27,84)
  + stand(1,0,74) + stand(4,0,76) + stand(0,0,54)
  + kick() + drum(4,41) + drum(1,22) + drum(2,31) + drum(3,34)
  + brass(7) + brass(8) + brass(5) + brass(6)

const mic = rect(-5,-8,10,21,'url(#chrome)',3) + rect(-6,2,12,11,'#151919',3) + rect(-5,2,10,2,'#fdb663')
  + series(3,i=>rect(-4,5+i*2,8,1,'#7f8783'))
const pair = rect(11,11,118,5,'#121714',2) + rect(11,11,118,1,'#e2e4db') + rect(50,5,40,18,'#151a1a',5)
  + group('translate(12 14) rotate(-24)',mic) + group('translate(128 14) rotate(24)',mic)
  + path('M65 12L70 9L75 12M65 16L70 19L75 16','#ffcf84',2)
try {
  render('room',632,414,[room])
  render('light',176,168,centres.map(([, ,r,h]) => at(88,84,group('scale(1 ' + h/r + ')',
    disc(0,0,r,'url(#flash)','#ffbf62',4) + disc(0,0,r-4,'none','#fff4b9',2)))))
  render('mark',20,20,[disc(10,10,8,'#151919','#fff9c7',1.5)+disc(10,10,4,'#ffb343')])
  render('mics',140,32,[pair])
  render('lamp',20,340,[oval(10,170,10,170,'url(#stage)') + rect(9,15,2,310,'#ffc273',1)])
} finally {
  rmSync(work, { recursive:true })
}
