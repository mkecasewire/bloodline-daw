// Draw the eight bodies once. The window adds fingers and breath in the same 960 x 244 space.
import { writeFile } from 'node:fs/promises'
import { open } from '../tools/browser.mjs'

function draw() {
  const sheet = document.createElement('canvas')
  sheet.width = 1440
  sheet.height = 366 * 8
  const c = sheet.getContext('2d')
  c.scale(1.5, 1.5)
  const silver = '435760 a7b8be fffff8 a8bac2 485964 293138 90a5aa 3a434b'
  const gold = '5a3823 c89350 ffeabe edc382 87502b 4a301d bc844b 684123'
  const ebony = '101319 363b42 636565 272a2d 18191b 0b0e0f 2c3034 101215'
  const pear = '663525 c88145 fac079 d28e4b 985331 67311c 935333 401d15'
  const red = '471e13 843526 c36240 8b3926 5a2119 37160d 6f3321 30150e'
  function sheen(y,h,colors) {
    const g = c.createLinearGradient(0,y,0,y+h)
    const stops = colors.split(' ')
    stops.forEach((s,i) => g.addColorStop(i/(stops.length-1),'#'+s))
    return g
  }
  function box(x,y,w,h,color,r=2) {
    c.fillStyle = color.includes(' ') ? sheen(y,h,color) : color
    c.beginPath()
    c.roundRect(x,y,w,h,r)
    c.fill()
  }
  function disc(x,y,r,color) {
    c.fillStyle = color.includes(' ') ? sheen(y-r,r*2,color) : color
    c.beginPath()
    c.arc(x,y,r,0,2*Math.PI)
    c.fill()
  }
  function shape(d,fill) {
    c.fillStyle = fill
    c.fill(new Path2D(d))
  }
  function cap(x,y,r) {
    disc(x+2,y+3,r+2,'#0007')
    disc(x,y,r,silver)
    disc(x,y,r-3,'#36444a')
    disc(x,y,r-4,silver)
    disc(x,y,r-7,'#f4e8c8')
  }
  function hole(x,y,rim) {
    disc(x,y,14,rim)
    disc(x,y,10,'#524437')
    disc(x,y-1,9,'#0d1214')
    disc(x,y+5,2,'#364040')
  }
  for (let i=0;i<8;i++) {
    const bg = c.createRadialGradient(475,96,4,480,120,530)
    bg.addColorStop(0,'#315051')
    bg.addColorStop(1,'#14242b')
    c.fillStyle = bg
    c.fillRect(0,0,960,244)
    for (let n=0;n<107;n++) box(56+8*n,211,1,n%10?4:8,'#90d0c84d')
    for (const x of [16,944]) for (const y of [16,228]) {
      disc(x,y,4,silver)
      box(x-3,y,6,1,'#172a31')
    }
    const short = i===1
    const wood = i===5
    const bass = i===4
    const y = bass?130:111
    const end = short?784:862
    const metal = i===2 || wood ? gold : silver
    c.shadowColor = '#050b10bf'
    c.shadowOffsetY = 14
    c.shadowBlur = 16
    if (i===7) {
      box(176,48,608,134,gold,21)
      c.shadowColor = 'transparent'
      box(179,53,602,124,ebony,19)
      for (const top of [49,137]) {
        box(181,top,598,46,silver,13)
        for (const x of [201,759]) {
          disc(x,top+23,7,ebony)
          disc(x,top+23,6,gold)
          box(x-4,top+22,8,2,'#51371e')
        }
        for (let n=0;n<5;n++) box(233,top+15+n*4,494,1,'#0a171938')
      }
      box(181,96,598,40,gold)
      for (let k=0;k<10;k++) {
        const x=237+54*k
        box(x-20,100,40,32,ebony,4)
        box(x-17,104,34,24,'#090e10')
        box(x-15,123,30,4,'#815635')
      }
    } else if (i===6) {
      const blue = c.createRadialGradient(458,75,1,492,98,237)
      blue.addColorStop(0,'#bcfaf1')
      blue.addColorStop(.4,'#57b3b8')
      blue.addColorStop(.8,'#20637e')
      blue.addColorStop(1,'#133949')
      shape('M190 74 L210 49 Q289 90 356 57 Q482 7 637 63 Q724 93 818 96 Q756 150 625 174 Q410 218 324 149 Q245 93 190 74',blue)
      c.shadowColor = 'transparent'
      shape('M310 99 Q420 14 611 62 Q435 33 310 99','#ffffff6e')
      for (let n=0;n<34;n++) disc(360+11*n,153+17*Math.sin(n/9)-n*.65,2,'#cde9e0')
      for (let k=0;k<7;k++) hole(365+57*k,k%2?131:99,'#1b5766')
    } else {
      const r = [20,15,20,25,21,26][i]
      const left = [108,198,213,198,223,106][i]
      box(left,y-r,end-left,2*r,[silver,ebony,ebony,ebony,red,pear][i],7)
      c.shadowColor = 'transparent'
      if (i<2) {
        box(left-5,y-r-3,18,2*r+6,gold,5)
        box(left+12,y-r-1,short?118:142,2*r+2,silver)
        const x = short?245:185
        box(x-30,y-r-5,60,2*r+10,silver,20)
        box(x-12,y-7,24,14,'#162026',7)
      } else if (bass) {
        box(223,57,625,43,red,10)
        box(820,55,55,98,silver,16)
        box(213,52,54,54,ebony,7)
        c.strokeStyle='#d5deda'
        c.lineWidth=6
        c.stroke(new Path2D('M110 61 C190 8 171 131 227 130'))
        box(99,54,33,11,pear)
      } else if (wood) {
        box(100,91,151,40,pear,10)
        box(138,84,120,54,pear,8)
        box(151,103,34,16,ebony)
        box(754,75,109,72,pear,22)
      } else if (i===2) {
        box(102,103,57,16,pear)
        box(150,101,39,20,red)
        box(187,98,35,26,gold)
      } else {
        shape('M101 112 L157 91 H214 V131 H150 Z',sheen(90,43,ebony))
        box(158,88,28,46,gold,5)
      }
      if (i===2 || i===3) {
        const flare = i===2?41:62
        shape('M720 90 Q803 90 853 '+(111-flare)+' V'+(111+flare)+' Q803 132 720 132',sheen(111-flare,flare*2,ebony))
        box(850,111-flare,10,flare*2,metal,4)
      }
      for (const x of [left+5,short?324:258,short?505:490,end-124]) {
        for (const off of [0,10]) box(x+off,y-r-3,off?3:7,r*2+6,metal)
      }
      if (!wood) {
        for (const off of [-1,1]) box(282,y+off*r-2,end-385,5,silver)
        for (let k=0;k<11;k++) {
          const x=295+k*(short?36:44)
          box(x-3,y-r-6,7,r*2+12,metal)
          cap(x,y+(k%2?r:-r),8)
        }
      }
      for (let k=0;k<7;k++) {
        const x=short?382+44*k:320+62*k+(k>=3?38:0)
        if (!wood) {
          box(x-4,y-r-6,8,r+6,metal)
          cap(x,y,17)
        }
        hole(x,y,wood?pear:metal)
      }
    }
    c.translate(0,244)
  }
  return sheet.toDataURL('image/webp',.89).split(',')[1]
}
const page = await open('about:blank', ['--no-sandbox'])
try {
  const data = await page.run('('+draw+')()')
  await writeFile(new URL('../web/art/bs-woodwinds-body-8.webp',import.meta.url), Buffer.from(data,'base64'))
} finally { await page.close() }
