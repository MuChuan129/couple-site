'use strict';
// Read-only, same-viewport Canvas validation. No server, login, DB or external asset.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const site=path.join(__dirname,'..'), url='http://arcade-sprites.test';
const output=process.argv[process.argv.indexOf('--views')+1];
const views=process.argv.includes('--views')?output:null;
const allow=new Map([
  ['/sprites.js',['public/arcade-sprites.js','text/javascript']],
  ['/rose.webp',['data/arcade-art/fighter-rose.webp','image/webp']],
  ['/blue.webp',['data/arcade-art/fighter-blue.webp','image/webp']],
  ['/qq-poses.webp',['data/arcade-art/qq-poses.webp','image/webp']],
  ['/zhou-poses.webp',['data/arcade-art/zhou-poses.webp','image/webp']],
]);
const local=n=>path.join(site,allow.get(n)[0]);
const actual=fs.existsSync(local('/qq-poses.webp'))&&fs.existsSync(local('/zhou-poses.webp'));
if(process.argv.includes('--actual')&&!actual)throw Error('Both approved pose atlases are required for actual-art verification.');
const pageSource='<!doctype html><meta charset=utf-8><style>body{margin:0;background:#202135}canvas{display:block}</style><canvas id=view></canvas><script type=module>'+String.raw`
import {createFighterSprite,selectFighterFrame} from '/sprites.js';
const ST=320,COLS=6,ground=[148,296];
const plan=[
 {state:'stand'},
 {state:'walk',actionFrame:3},
 {state:'walk',actionFrame:13},
 {state:'crouch'},
 {state:'jump'},
 {state:'landing'},
 {state:'punch',actionPhase:'startup',phase:.18},
 {state:'punch',actionPhase:'active',phase:.4},
 {state:'kick',actionPhase:'startup',phase:.2},
 {state:'kick',actionPhase:'active',phase:.4},
 {state:'block'},
 {state:'special',actionPhase:'active',phase:.45},
 {state:'kiss',actionPhase:'startup',phase:.16},
 {state:'kiss',actionPhase:'active',phase:.29},
 {state:'hit',damage:.5},
 {state:'stand',damage:.78},
 {state:'victory'},
 {state:'defeat'},
];
const label=['站立','步伐接触','步伐经过','蹲下','跳跃','落地','蓄拳','出拳','蓄腿','踢腿','格挡','大招','飞吻准备','飞吻送出','受击','低体力','胜利','败北'];
const image=async n=>{const i=new Image();i.src=n;await i.decode();return i;};
function fixture(id){
  const v=document.createElement('canvas');v.width=1920;v.height=960;const c=v.getContext('2d');
  // Synthetic connected shape only for renderer semantics when art has not been packed.
  for(let i=0;i<18;i++){
    const x=i%6*320,y=Math.floor(i/6)*320;
    c.fillStyle='hsl('+((i*37+id*13)%360)+' 55% 59%)';
    c.beginPath();c.roundRect(x+99,y+22+i%4*5,98,274-i%4*5,44);c.fill();
    c.fillRect(x+124,y+276,47,20);
    c.fillRect(x+179,y+115,18+i%6*9,19);
  }
  return v;
}
const actual=__ACTUAL__;
const [rose,blue]=await Promise.all([image('/rose.webp'),image('/blue.webp')]);
const covers=actual?await Promise.all([image('/qq-poses.webp'),image('/zhou-poses.webp')]):[fixture(0),fixture(1)];
const opts=['rose','blue'];
function eq(a,b){
  if(a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
  return true;
}
function footprint(p){
  let minX=320,maxX=-1,minY=320,maxY=-1,n=0;
  for(let i=0;i<p.length;i+=4){
    if(p[i+3]<32)continue;
    const x=(i/4)%320,y=Math.floor(i/4/320);
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);n++;
  }
  return [minX,minY,maxX,maxY,n];
}
function verify(){
  const c=document.createElement('canvas');c.width=c.height=320;
  const e=document.createElement('canvas');e.width=e.height=320;
  const a=c.getContext('2d',{willReadFrequently:true}), b=e.getContext('2d',{willReadFrequently:true});
  const record=[];
  for(let side=0;side<2;side++){
    const atlas=covers[side],original=[rose,blue][side],variant=opts[side];
    const rig=createFighterSprite(original,{variant,atlas});
    const seen=[];
    for(let i=0;i<plan.length;i++){
      const p=plan[i];
      if(selectFighterFrame(p)!==i)throw Error('state mapping '+i);
      a.clearRect(0,0,320,320);b.clearRect(0,0,320,320);
      const success=rig.draw(a,{...p,x:148,y:296,height:285,facing:1,time:i*.3});
      b.drawImage(atlas,(i%COLS)*ST,Math.floor(i/COLS)*ST,ST,ST,0,0,ST,ST);
      const ai=a.getImageData(0,0,320,320).data,bi=b.getImageData(0,0,320,320).data;
      if(!success||rig.frame!==i||!eq(ai,bi))throw Error('frame '+i+' was not reproduced whole');
      const bbox=footprint(ai);
      if(bbox[4]<1200||bbox[0]<1||bbox[1]<1||bbox[2]>318||bbox[3]>318)
        throw Error('empty/cropped tile '+side+'/'+i+' '+bbox);
      seen.push(bbox);
    }
    a.clearRect(0,0,320,320);b.clearRect(0,0,320,320);
    rig.draw(a,{state:'stand',x:148,y:296,height:285,facing:1,time:7});
    rig.draw(b,{state:'stand',x:172,y:296,height:285,facing:-1,time:7});
    const ai=a.getImageData(0,0,320,320).data,bi=b.getImageData(0,0,320,320).data;
    for(let y=0;y<320;y++)for(let x=0;x<320;x++)for(let q=0;q<4;q++)
      if(ai[(y*320+x)*4+q]!==bi[(y*320+319-x)*4+q])throw Error('mirroring changed more than horizontal pixels');
    if(actual&&seen.some(box=>box[3]<282||box[3]>306))
      throw Error('a pose foot/contact plane drifted too far from y=296: '+JSON.stringify(seen));
    rig.draw(a,{state:'jump',time:10});rig.draw(a,{state:'stand',time:10.03});
    if(rig.frame!==5)throw Error('land latch');
    rig.draw(a,{state:'stand',time:10.30});
    if(rig.frame!==0)throw Error('land release');
    rig.draw(a,{state:'jump',time:10.40});rig.draw(a,{state:'stand',time:0});
    if(rig.frame!==0)throw Error('land leaks to a new match');
    rig.draw(a,{state:'walk',actionFrame:14,reduceMotion:true});
    if(rig.frame!==1)throw Error('Reduced motion walk');
    const first=createFighterSprite(original,{variant,atlas:{complete:false,width:1920,height:960}});
    if(!first.draw(a,{state:'punch',phase:.43})||first.frame!==-1)throw Error('Fallback must be the original whole art.');
    const bad=createFighterSprite(original,{variant,atlas:original});
    if(!bad.draw(a,{state:'kick',phase:.5})||bad.frame!==-1)throw Error('Malformed atlas must fall back.');
    record.push(seen);
  }
  return record;
}
function render(){
  const c=document.querySelector('#view'),w=innerWidth,k=w>=900?6:2,cell=Math.floor(w/k),row=175;
  c.width=w;c.height=2*Math.ceil(plan.length/k)*row;
  const x=c.getContext('2d');
  const rigs=covers.map((atlas,i)=>createFighterSprite([rose,blue][i],{variant:opts[i],atlas}));
  for(let i=0;i<plan.length;i++)for(let m=0;m<2;m++){
    const col=i%k,cy=(Math.floor(i/k)*2+m)*row,left=col*cell;
    x.fillStyle='#33374f';x.fillRect(left+1,cy+1,cell-2,row-2);
    x.fillStyle='#434963';x.fillRect(left+1,cy+row-15,cell-2,14);
    x.fillStyle='#e9e9f6';x.font='600 12px system-ui';x.fillText((m?'粥粥':'QQ')+' · '+label[i],left+8,cy+17);
    rigs[m].draw(x,{...plan[i],x:left+cell*.5,y:cy+row-14,height:132,facing:m?-1:1,time:i*.3});
  }
}
window.qa={verify,render};
`.replace('__ACTUAL__',String(actual))+'</script>';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [1280,390]){
   const context=await browser.newContext({viewport:{width,height:750},serviceWorkers:'block'});
   const unexpected=[];
   await context.route('**/*',route=>{
    const parsed=new URL(route.request().url()),fn=parsed.pathname;
    if(parsed.origin!==url){unexpected.push(parsed.href);return route.abort();}
    if(fn==='/')return route.fulfill({body:pageSource,contentType:'text/html'});
    const routeData=allow.get(fn);
    if(!routeData){unexpected.push(fn);return route.abort();}
    return route.fulfill({body:fs.readFileSync(local(fn)),contentType:routeData[1]});
   });
   await context.routeWebSocket('**/*',s=>{unexpected.push('socket');return s.close();});
   const page=await context.newPage();page.on('pageerror',e=>unexpected.push(e.message));
   page.setDefaultTimeout(10_000);
   try{
    await page.goto(url);await page.waitForFunction(()=>window.qa);
    const coverage=await page.evaluate(()=>qa.verify());
    if(views&&actual){await page.evaluate(()=>qa.render());await page.screenshot({path:path.join(views,'Arcade-Sprites-'+width+'.png'),fullPage:true});}
    assert.deepEqual(unexpected,[]);
    console.log('PASS Atlas sprites',width,actual?'approved art':'synthetic patterns',coverage.map(all=>[Math.min(...all.map(b=>b[4])),Math.max(...all.map(b=>b[4]))]),'36 pixel-exact full poses, fallback, landing, reset, reduced motion');
   }catch(e){console.error('Browser issues:',unexpected);throw e;}
   finally {await context.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

