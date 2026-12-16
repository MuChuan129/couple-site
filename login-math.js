
'use strict';
const { randomInt, randomBytes } = require('node:crypto');
const { deflateSync } = require('node:zlib');

const signature=Buffer.from([137,80,78,71,13,10,26,10]);
const bits={
 '0':['01110','10001','10011','10101','11001','10001','01110'],
 '1':['00100','01100','00100','00100','00100','00100','01110'],
 '2':['01110','10001','00001','00010','00100','01000','11111'],
 '3':['11110','00001','00001','01110','00001','00001','11110'],
 '4':['00010','00110','01010','10010','11111','00010','00010'],
 '5':['11111','10000','10000','11110','00001','00001','11110'],
 '6':['01110','10000','10000','11110','10001','10001','01110'],
 '7':['11111','00001','00010','00100','01000','01000','01000'],
 '8':['01110','10001','10001','01110','10001','10001','01110'],
 '9':['01110','10001','10001','01111','00001','00001','01110'],
 '+':['00000','00100','00100','11111','00100','00100','00000'],
 '-':['00000','00000','00000','11111','00000','00000','00000'],
 '=':['00000','00000','11111','00000','11111','00000','00000'],
 '?':['01110','10001','00001','00010','00100','00000','00100'],
};
const crc=new Uint32Array(256);
for(let i=0;i<256;i++){let v=i;for(let j=0;j<8;j++)v=(v&1)?(0xedb88320^(v>>>1)):(v>>>1);crc[i]=v;}
function chunk(name,content){
 const type=Buffer.from(name),body=Buffer.concat([type,content]),out=Buffer.alloc(body.length+8);
 out.writeUInt32BE(content.length);body.copy(out,4);
 let value=0xffffffff;for(const byte of body)value=(value>>>8)^crc[(value^byte)&255];
 out.writeUInt32BE((value^0xffffffff)>>>0,4+body.length);
 return out;
}
function renderMathImage(chars,noise){
 const w=132,h=40,stride=1+w*3;
 const raw=Buffer.alloc(stride*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*stride+1+x*3;
  const t=(x+y)%9===0?3:0;
  raw[i]=250-t;raw[i+1]=242-t;raw[i+2]=234-t;
 }
 // Two faint one-pixel strokes sit behind the glyphs. Their independent jitter
 // adds texture without consuming draws from the operands' random source.
 for(const [path,r,g,b] of [
  [[10,22,15,25],226,211,202],
  [[30,18,25,13],233,219,209],
 ]){
  const bends=path.map(height=>height+noise(-2,3));
  const inset=4,span=w-1-2*inset;
  for(let x=inset;x<=w-1-inset;x++){
   const at=(x-inset)*(bends.length-1)/span;
   const segment=Math.min(bends.length-2,Math.floor(at));
   const u=at-segment,blend=u*u*(3-2*u);
   const y=Math.round(bends[segment]+(bends[segment+1]-bends[segment])*blend);
   const i=y*stride+1+x*3;
   raw[i]=r;raw[i+1]=g;raw[i+2]=b;
  }
 }
 const scale=4,gap=4;
 const glyphWidth=5*scale,glyphHeight=7*scale;
 const left=Math.floor((w-(glyphWidth+gap)*chars.length+gap)/2);
 const top=Math.floor((h-glyphHeight)/2);
 for(const [j,char] of [...chars].entries())for(let row=0;row<7;row++)for(let col=0;col<5;col++){
  if(bits[char][row][col]!=='1')continue;
  for(let y=0;y<scale;y++)for(let x=0;x<scale;x++){
   const i=(top+row*scale+y)*stride+1+(left+j*(glyphWidth+gap)+col*scale+x)*3;
   raw[i]=61;raw[i+1]=39;raw[i+2]=44;
  }
 }
 const header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
 return Buffer.concat([signature,chunk('IHDR',header),chunk('IDAT',deflateSync(raw,{level:3})),chunk('IEND',Buffer.alloc(0))]);
}

function createLoginMath({now=Date.now,random=randomInt,noise=randomInt,token=()=>randomBytes(24).toString('hex')}={}){
 const live=new Map(),issuance=new Map();
 const timeToLive=3*60*1000,maxLive=512;
 function issue(source){
  const time=now();
  // This short high-threshold cap is only for minting image resources, never
  // for attempted passwords or accounts. A normally issued question can
  // always be submitted, even while minting is throttled.
  for(const [key,slot] of issuance)if(slot.until<=time)issuance.delete(key);
  let budget=issuance.get(source);
  if(!budget){
   if(issuance.size>=128)return null;
   budget={until:time+10000,count:0};issuance.set(source,budget);
  }
  if(budget.count>=80)return null;
  budget.count++;
  for(const [id,item] of live)if(item.until<=time)live.delete(id);
  if(live.size>=maxLive)return null;
  let left=random(1,10),right=random(1,10);
  const plus=random(0,2)===0;
  if(!plus&&left<right)[left,right]=[right,left];
  const id=token();
  live.set(id,{source,answer:plus?left+right:left-right,until:time+timeToLive});
  const image=renderMathImage(String(left)+(plus?'+':'-')+right+'=?',noise).toString('base64');
  return {id,image:'data:image/png;base64,'+image};
 }
 function verify(source,id,raw){
  if(typeof id!=='string'||!/^[0-9a-f]{48}$/.test(id))return 'expired';
  const item=live.get(id);
  if(!item||item.source!==source)return 'expired';
  live.delete(id);
  if(item.until<=now())return 'expired';
  return typeof raw==='string'&&/^\d{1,2}$/.test(raw.trim())&&Number(raw.trim())===item.answer?'ok':'wrong';
 }
 return {issue,verify};
}
module.exports={createLoginMath};
