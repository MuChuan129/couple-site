'use strict';
// Run from the project root; only the allowlisted public HTML and asset bytes may reach 3010.
const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const o='http://localhost:3010',live=process.argv.includes('--live');
const ids=['match','date','talk'],names=['默契盲选','约会抽签','聊一张卡'];
const scope='#play .space-games > button[data-play]';
(async()=>{
 const {makeGlassSystem}=await import('./frontend-react/build-glass-system.mjs');
 const js=fs.readFileSync('frontend-react/dist-space-glass/space-glass.js');
 const css=fs.readFileSync('public/space.css','utf8').split('/* Start shared Liquid Glass system. */')[0]+'\n'+makeGlassSystem();
 const html=fs.readFileSync('public/index.html','utf8');
 const chrome=await chromium.launch({channel:'chrome',headless:true});
 for(const [w,mobile,reduced] of [[1280,false,false],[390,true,false],[320,true,true]]){
   const ctx=await chrome.newContext({viewport:{width:w,height:740},hasTouch:mobile,isMobile:mobile,serviceWorkers:'block',reducedMotion:reduced?'reduce':'no-preference'});
   const unexpected=[],errors=[],requestList=[];
   let unhold;
   const gate=new Promise(r=>unhold=r);
   const staticOnly={'/motion.js':'text/javascript','/together.js':'text/javascript','/lake.svg':'image/svg+xml'};
   const me={id:'synthetic-only',username:'fake',displayName:'假空间',gender:'female',role:'user',active:true};
   const apis={'/api/state':{settings:{},photos:[],anniversaries:[]},'/api/me':me,'/api/profile':me,
    '/api/together':{me,pair:null,partner:null,pairEligibility:'unpaired',mutual:false,periodAccess:'setup'},
    '/api/danmaku':{paired:false,messages:[],permanent:null,serverNow:Date.now()}};
   await ctx.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),p=u.pathname;
      if(u.origin!==o||req.method()!=='GET'){unexpected.push(u.href);return r.abort()}
      if(p in apis)return r.fulfill({json:apis[p]});
      if(p==='/')return live?r.continue():r.fulfill({contentType:'text/html; charset=utf-8',body:html});
      if(p==='/space.css')return live?r.continue():r.fulfill({contentType:'text/css; charset=utf-8',body:css});
      if(p==='/album-glass.js'){requestList.push(p);await gate;return live?r.continue():r.fulfill({contentType:'text/javascript',body:js});}
      if(p in staticOnly)return r.fulfill({contentType:staticOnly[p]+'; charset=utf-8',body:fs.readFileSync('public'+p,'utf8')});
      if(p==='/favicon.ico')return r.fulfill({status:204,body:''});
      unexpected.push(u.href);return r.abort();
   });
   await ctx.routeWebSocket('**/*',s=>{unexpected.push(s.url());return s.close()});
   const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
   await p.goto(o+'/#play',{waitUntil:'domcontentloaded'});
   await p.locator(scope).first().waitFor();
   await p.locator(scope).first().scrollIntoViewIfNeeded();
   const get=()=>p.locator(scope).evaluateAll(x=>x.map(e=>({w:e.offsetWidth,h:e.offsetHeight,text:e.innerText,tag:e.tagName,role:e.getAttribute('role'),phase:e.hasAttribute('data-official-play-card')})));
   const before=await get();assert.equal(before.length,3);
   assert.ok(before.every(v=>v.phase===false));
   unhold();
   const dialog=p.locator('#playDialog');
   if(!reduced)await p.waitForFunction(()=>document.querySelectorAll('#play button[data-official-play-card][data-glass-ready]').length===3,null,{timeout:23000});
   const after=await get();assert.equal(after.length,3);
   for(let i=0;i<3;i++){
      assert.ok(Math.abs(before[i].w-after[i].w)<=1&&Math.abs(before[i].h-after[i].h)<=1,JSON.stringify({before:before[i],after:after[i]}));
      assert.equal(after[i].text,before[i].text);
      assert.equal(after[i].tag,'BUTTON');
      if(reduced)assert.equal(after[i].phase,false);
   }
   for(let i=0;i<3;i++){
     const b=p.locator(scope+'[data-play="'+ids[i]+'"]');
     if(mobile)await b.tap();else await b.press(i===1?'Space':'Enter');
     await p.locator('#playDialog[open]').waitFor();
     assert.equal(await p.locator('#playDialogTitle').innerText(),names[i]);
     assert.ok(await p.locator('#playDialog').evaluate(d=>d.contains(document.activeElement)));
     if(!reduced&&i===1){
       await p.emulateMedia({reducedMotion:'reduce'});
       assert.equal(await b.getAttribute('data-official-play-card'),'');
     }
     if(mobile)await dialog.locator('[data-close-dialog]').tap();else await p.keyboard.press('Escape');
     await p.locator('#playDialog[open]').waitFor({state:'detached'});
     if(!mobile)await p.waitForFunction(i=>document.activeElement?.dataset.play===i,ids[i]);
   }
   if(!reduced)await p.waitForFunction(()=>!document.querySelector('[data-official-play-card]'));
   assert.deepEqual(unexpected,[]);
   assert.deepEqual(errors,[]);
   assert.equal(requestList.length,reduced?0:1);
   console.log('PASS',w,mobile,reduced,before.map(x=>[x.w,x.h]));
   await ctx.close();
 }
 await chrome.close();
})().catch(e=>{console.error(e);process.exitCode=1});
