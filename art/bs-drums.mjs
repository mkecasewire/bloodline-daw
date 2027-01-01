// Original top views, built from shapes as in kit.mjs. Run with node art/bs-drums.mjs.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repeat = (n, fn) => Array.from({length:n}, (_,i) => fn(i)).join('')
const g = (transform, body) => `<g transform="${transform}">${body}</g>`
const at = (x,y,body) => g(`translate(${x} ${y})`, body)
const rect = (x,y,w,h,color,r=0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}"/>`
const disk = (r,fill,stroke='none',sw=1) => `<circle r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
const line = (d,c,w) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`
const ring = (n,body) => repeat(n,i => g('rotate(' + i*360/n + ')',body))
function shade(id,colors,radial=false) {
  const tag=radial?'radialGradient':'linearGradient'
  const stops=colors.split(' ')
  return `<${tag} id="${id}" ${radial?'cx="36%" cy="28%" r="78%"':''}>`+
    stops.map((s,i)=>`<stop offset="${i/(stops.length-1)}" stop-color="#${s}"/>`).join('')+`</${tag}>`
}
const metal='url(#rail)', dark='#12161b', brass='url(#bronze)'
const defs=shade('rail','303640 a2a799 f8faf3 646462 202329 9e9c86 f4eded 373738')+
  shade('ivory','fffdf4 e8e0cb cfc4ae aaa08b',true)+shade('kick','52656a 283139 181f23 13191f',true)+
  shade('bronze','fff8c5 d2913a 7c4414 c88831 915525',true)+shade('bell','fde9a1 855620 f1bd5f 54340e',true)+
  shade('copper','441f17 b85433 edb174 76331e 301b14')+shade('teal','102532 147775 47a99d 185251 111f29')+
  shade('felt','354549 242f34 111a20',true)+shade('stage','604037 382527 201b22',true)
// x, y, radius. Match the buttons in app/face_bs_drums.blood.
const drums=[[330,262,82],[175,275,65],[239,118,53],[364,110,60],[494,267,72]]
const cymbals=[[77,202,52],[112,81,72],[490,62,49],[595,146,76]]
const screw=disk(3,dark)+disk(2.2,metal)+line('M-1 0h2',dark,1)
function stand(x,y){
  return at(x,y,ring(3,line('M0 0L-8 92',dark,9)+line('M0 0L-8 92','#8d9290',4)+line('M0 0L-8 92','#ecdec7',1)+rect(-12,86,8,18,dark,3)))
}
function drum(r,k,style){
  const shell=style===3?'url(#copper)':style===1?'url(#teal)':k===1?metal:'url(#copper)'
  const head=k===0 && style!==3?'url(#kick)':'url(#ivory)'
  const depth=style===3?34:21
  return at(0,depth+5,disk(r+2,'#0f1417'))+at(0,depth,disk(r,shell))+
    repeat(7,i=>at((i-3)*r*.31,r*Math.sqrt(1-((i-3)*.31)**2)-3,rect(-3,0,6,depth,metal,2)))+
    disk(r,metal,dark,2)+disk(r-5,shell,'#dddcc5')+disk(r-9,head,dark,2)+disk(r-13,'none','#998e78',.8)+
    ring(10,at(0,r-4,screw))+ (k===0?at(0,12,disk(17,'#2d3032','#e0d7be',2)+rect(-3,0,6,59,metal,2)+disk(9,'#f5e3bf')):'')
}
function cymbal(r){
  return at(0,5,disk(r,dark))+disk(r,brass,'#eac271',2)+
    repeat(11,i=>disk(r-4-i*r*.058,'none',i%2?'#f4ca76':'#784821',.55))+
    disk(.28*r,'url(#bell)','#714621')+disk(9,dark)+disk(5,metal)+rect(-10,-2,20,4,'#ded3ba',2)
}
function pad(r,k){
  const box=(a,c)=>rect(-r+a,-r+a,2*(r-a),2*(r-a),c,r*.23)
  return at(0,7,box(0,'#06090e'))+box(0,'#596270')+box(2,dark)+box(6,['#f48255','#64e8de','#c9a5ff'][k%3])+
    box(9,'url(#kick)')+ring(4,at(r-12,r-12,screw))+disk(r*.38,'none','#62747a',1)
}
function brush(angle){
  return g('rotate('+angle+')',rect(-5,0,10,86,dark,4)+rect(-5,0,10,12,metal)+
    repeat(17,i=>line('M0 0L'+(i-8)*3+' -56','#c4c1b5',1.2)))
}
function room(style){
  const jazz=style===1, electro=style===2, concert=style===3
  const parts=[...drums,...cymbals].map(([x,y,r],i)=>[x,y,r*(electro?.85:jazz&&i<5?.82:concert&&i===0?1.17:1)])
  let s=rect(0,0,680,392,style%2?'url(#stage)':'url(#felt)',8)
  s+=repeat(12,i=>rect(0,8+i*34,680,1,'#000000',0).replace('/>',' opacity=".13"/>'))
  s+=repeat(2,i=>rect(9,10+371*i,662,2,'#826d51'))
  s+=parts.map(([x,y])=>stand(x,y)).join('')
  s+=at(330,345,rect(-21,-12,42,48,dark,7)+rect(-14,-12,28,42,metal,6))
  for(const [i,[x,y,r]] of parts.entries()){
    const shape=electro?pad(r,i):i<5?drum(r,i,style):cymbal(r)
    s+=at(x,y,g('scale(1 .80)',shape))
  }
  if(jazz) s+=at(154,308,brush(29))+at(190,312,brush(-24))
  if(concert) s+=at(357,304,g('rotate(32)',rect(-3,-65,6,150,'#d19c63',3)+at(0,-65,disk(15,'url(#ivory)'))))
  return s
}
const tmp=mkdtempSync(join(tmpdir(),'bs-drums-'))
try {
  for(const [i,name] of ['studio','jazz','pads','concert','hit'].entries()){
    const hit=i===4, w=hit?140:680,h=hit?112:392
    const body=hit?at(70,56,g('scale(1 .8)',disk(62,'none','#ffeaa3',7)+disk(49,'none','#fff9e1',2)+disk(13,'#fff9e1'))):room(i)
    const f=join(tmp,'stage.svg')
    writeFileSync(f,`<svg xmlns="http://www.w3.org/2000/svg" width="${w*2}" height="${h*2}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${body}</svg>`)
    const out=fileURLToPath(new URL('../web/art/bs-drums-'+name+'-1.webp',import.meta.url))
    execFileSync('ffmpeg',['-v','error','-y','-i',f,'-frames:v','1','-vf','scale='+w*1.5+':'+h*1.5,'-c:v','libwebp','-quality','73',out])
  }
} finally { rmSync(tmp,{recursive:true,force:true}) }
