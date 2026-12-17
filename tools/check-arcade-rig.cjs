'use strict';
// Isolated WebGL-free real-browser comparison of original private WebPs and the animated rig.
// Usage: node tools/check-arcade-rig.cjs [private proof directory]
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..'), base='http://arcade-rig.test';
const out=process.argv[2];
const files={'/rig.js':['public/arcade-rig.js','text/javascript'],
  '/rose.webp':['data/arcade-art/fighter-rose.webp','image/webp'],
  '/blue.webp':['data/arcade-art/fighter-blue.webp','image/webp']};
const html='<!doctype html><meta charset=utf-8><style>body{margin:0;background:#24243b}canvas{display:block}</style><canvas></canvas><script type=module>'+
String.raw`
import {createFighterRig} from '/rig.js';
const states=['stand','walk','jump','crouch','punch','kick','block','special','kiss','hit','victory','defeat'];
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d');
const image=await Promise.all(['rose','blue'].map(async name=>{const i=new Image();i.src='/'+name+'.webp';await i.decode();return i;}));
const rigs=image.map((im,i)=>createFighterRig(im,{variant:i?'blue':'rose'}));
function cell(w,h,x,y,label){
  ctx.fillStyle='#33334f';ctx.fillRect(x+1,y+1,w-2,h-2);ctx.fillStyle='#3b3b59';ctx.fillRect(x+1,y+h-14,w-2,13);
  ctx.fillStyle='#e5d7e0';ctx.font='600 11px system-ui';ctx.fillText(label,x+10,y+17);
}
const stamp=(state,phase,time,mode=0)=>{
  canvas.width=196;canvas.height=198;
  ctx.clearRect(0,0,196,198);
  rigs[mode].draw(ctx,{x:98,y:184,height:151,facing:1,state,phase,time,damage:.68,flash:state==='hit'?.8:0});
  const v=ctx.getImageData(0,0,196,198).data;
  let n=0,sum=0,left=196,right=0,top=198,bottom=0;
  for(let i=3;i<v.length;i+=4)if(v[i]>100){
    n++;const p=(i-3)/4,x=p%196,y=Math.floor(p/196);
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
    sum=(sum*31+v[i]+v[i-2]+i)|0;
  }
  return {n,sum,left,right,top,bottom};
};
const render=()=>{
 const cols=innerWidth>=900?6:2,w=Math.floor(innerWidth/cols),h=178;
 canvas.width=innerWidth;canvas.height=h*Math.ceil(states.length/cols)*2;
 states.forEach((state,i)=>{
  const row=Math.floor(i/cols)*2,col=i%cols;
  for(let k=0;k<2;k++){
   const x=col*w,y=(row+k)*h;
   cell(w,h,x,y,(k?'蓝':'玫瑰')+' · '+state);
   rigs[k].draw(ctx,{x:x+w*.49,y:y+h-12,height:127,facing:k?-1:1,state,phase:.49,time:.40,damage:i>=8?.82:.31,flash:state==='hit'?.66:0});
  }
 });
};
window.qa={states,stamp,render,perf(){
 canvas.width=900;canvas.height=430;let duration=0;
 for(let i=0;i<60;i++){
  const t=performance.now();
  ctx.clearRect(0,0,900,430);
  rigs[0].draw(ctx,{x:330,y:357,height:175,state:'punch',phase:i%10/10,time:i/60});
  rigs[1].draw(ctx,{x:570,y:357,height:175,facing:-1,state:'kick',phase:i%13/13,time:i/60});
  duration+=performance.now()-t;
 }
 return duration/60;
}};
`+'</script>';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [1280,390]){
   const context=await browser.newContext({viewport:{width,height:740},serviceWorkers:'block'});
   const problems=[];
   await context.route('**/*',route=>{
    const u=new URL(route.request().url());if(u.origin!==base){problems.push(u.href);return route.abort();}
    if(u.pathname==='/')return route.fulfill({body:html,contentType:'text/html'});
    const file=files[u.pathname];if(!file){problems.push(u.pathname);return route.abort();}
    return route.fulfill({body:fs.readFileSync(path.join(root,file[0])),contentType:file[1]});
   });
   await context.routeWebSocket('**/*',socket=>{problems.push('websocket');return socket.close();});
   const page=await context.newPage();page.on('pageerror',e=>problems.push(e.message));
   await page.goto(base);
   await page.waitForFunction(()=>window.qa);
   const stats=await page.evaluate(()=>{
    const poses=qa.states.map(s=>qa.stamp(s,.49,.40)),other=qa.states.map(s=>qa.stamp(s,.49,.40,1));
    const walk=[qa.stamp('walk',.49,.05),qa.stamp('walk',.49,.26)];
    const punch=[qa.stamp('punch',0,.4),qa.stamp('punch',.49,.4)];
    const kick=[qa.stamp('kick',0,.4),qa.stamp('kick',.49,.4)];
    const perf=qa.perf();
    qa.render();return {poses,other,walk,punch,kick,perf};
   });
   for(const results of [stats.poses,stats.other]){
    assert.equal(new Set(results.map(x=>x.sum)).size,12,'poses must be genuinely distinct in actual pixels');
    assert.ok(results.every(x=>x.n>1100&&x.bottom<=188),JSON.stringify(results));
   }
   assert.notEqual(stats.walk[0].sum,stats.walk[1].sum);
   for(const a of [stats.punch,stats.kick]){
    assert.notEqual(a[0].sum,a[1].sum);
    assert.ok(a[1].right>=a[0].right+7,'the active strike must visibly reach forward '+JSON.stringify(a));
   }
   if(out)await page.screenshot({path:path.join(out,'Arcade-Rig-'+width+'.png'),fullPage:true});
   assert.deepEqual(problems,[]);
   console.log('PASS RIG',width,'24 real-pixel poses, animated strike reach, no extraneous requests, average CPU canvas submission ms',stats.perf.toFixed(2));
   await context.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

