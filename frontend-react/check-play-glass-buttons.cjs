'use strict';
// Use the shipped bundle, real HTML and production game modules on a disposable local site only.
const assert=require('node:assert/strict');
const {fixture}=require('../tools/check-couple-wheel-integrated.cjs');
const keys=['match','arcade','talk'], names=['开心三消','拳皇 PK','情侣大转盘'];
const deck='#play > .space-games > button[data-play]';
async function verify({pageAt}){
 for(const [width,phone,reduce,forced] of [[1280,false,false,false],[390,true,false,false],[320,true,true,false],[1024,false,false,true]]){
  let release;const gate=new Promise(r=>release=r);let hits=0;const errors=[];
  const p=await pageAt(width,reduce?'reduce':'no-preference',async page=>{
   if(forced)await page.emulateMedia({forcedColors:'active'});
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/album-glass.js*',async r=>{hits++;await gate;await r.continue();});
  });
  try{
   const buttons=p.locator(deck);
   // Application boot does not wait for the optional glass script.
   await p.locator('#coupleWheelEntry').filter({hasText:'情侣大转盘'}).waitFor();
   await buttons.first().scrollIntoViewIfNeeded();
   const snapshot=()=>buttons.evaluateAll(bs=>bs.map(b=>({key:b.dataset.play,title:b.querySelector('b').textContent,w:b.offsetWidth,h:b.offsetHeight,official:b.hasAttribute('data-official-play-card')})));
   const before=await snapshot();assert.deepEqual(before.map(x=>x.key),keys);assert.deepEqual(before.map(x=>x.title),names);assert.ok(before.every(x=>!x.official));
   await p.evaluate(()=>{window.testWheelMarker=document.querySelector('#coupleWheelEntry');});
   release();
   if(!reduce&&!forced)await p.waitForFunction(()=>document.querySelectorAll('#play [data-official-play-card][data-glass-ready]').length===3,null,{timeout:18000});
   const after=await snapshot();assert.deepEqual(after.map(x=>x.title),names);
   for(let i=0;i<3;i++){assert.equal(after[i].official,!reduce&&!forced);assert.ok(Math.abs(after[i].w-before[i].w)<=1&&Math.abs(after[i].h-before[i].h)<=1,JSON.stringify({before:before[i],after:after[i]}));}
   assert.equal(await p.evaluate(()=>document.querySelector('#coupleWheelEntry')===window.testWheelMarker),true);
   const fallback=async()=>p.waitForFunction(()=>!document.querySelector('#play [data-official-play-card]'));
   for(const k of keys){
    const b=p.locator(deck+'[data-play='+k+']');
    if(phone)await b.tap();else await b.press(k==='arcade'?'Space':'Enter');
    const target= k==='talk' ? (phone?'#coupleWheelPage':'#coupleWheelDialog[open]') : (phone?'#coupleMobileGame[data-game-kind='+k+']':'#playDialog[open]');
    const g=p.locator(target);await g.waitFor();
    if(k==='talk'){await g.locator('.wheel-go:not(:disabled)').waitFor();if(!reduce&&!forced){await p.emulateMedia({reducedMotion:'reduce'});await p.waitForTimeout(80);assert.equal(await b.getAttribute('data-official-play-card'),'');}}
    if(k==='match'){
     const opt=g.locator('[data-duration="5"]');await opt.waitFor();assert.equal(await opt.getAttribute('data-ui-button'),'secondary');
     const buttonInk=await opt.evaluate(b=>{const s=getComputedStyle(b);return [s.getPropertyValue('--ui-action-surface'),s.backgroundColor,s.borderColor];});
     if(!forced)assert.ok(buttonInk[0].trim(),'Missing shared glass material');
     const selectedInk=await g.locator('[data-duration="3"]').evaluate(b=>{const s=getComputedStyle(b);return [s.backgroundColor,s.borderColor];});
     assert.notDeepEqual(buttonInk.slice(1),selectedInk,'Active duration must remain visually distinct');
     if(phone){const h=await opt.boundingBox();assert.ok(h.height>=44&&h.width>=44,JSON.stringify(h));}
     if(phone)await opt.tap();else await opt.press('Space');assert.equal(await opt.getAttribute('aria-pressed'),'true');assert.equal(await g.locator('[data-duration="3"]').getAttribute('aria-pressed'),'false');
     assert.equal(await g.locator('[data-start]').getAttribute('data-ui-button'),'primary');
    }else if(k==='arcade'){await g.locator('[data-arcade-action="cpu"]').waitFor();}
    if(phone){
     assert.equal(await p.locator('#playDialog').isVisible(),false);
     const back=g.locator(k==='talk'?'.wheel-back':'.mobile-game-back');
     if(k!=='talk'){assert.equal(await back.getAttribute('data-ui-button'),'secondary');assert.ok((await back.boundingBox()).height>=44);}
     await back.tap();
    }else await p.keyboard.press('Escape');
    await g.waitFor({state:'hidden'});if(k==='talk'&&!reduce&&!forced)await fallback();
    try{await p.waitForFunction(key=>document.activeElement?.dataset?.play===key,k,{timeout:5000});}catch(e){throw Error('Return focus '+JSON.stringify({width,k,...await p.evaluate(()=>({hash:location.hash,tag:document.activeElement?.tagName,id:document.activeElement?.id,classes:document.body.className,enhanced:!!document.querySelector('[data-official-play-card]')}))}),{cause:e});}
   }
   assert.deepEqual(errors,[]);assert.equal(hits,reduce||forced?0:1);
   console.log('PASS entry glass',width,phone?'mobile pages':'desktop dialogs',forced?'forced colors':reduce?'reduced motion':'three ready surfaces; stable focus and wheel upgrade');
  }finally{release();await p.context().close();}
 }
}
fixture(verify).catch(e=>{console.error(e);process.exitCode=1;});
