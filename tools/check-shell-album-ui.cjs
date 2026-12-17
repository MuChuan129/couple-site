'use strict';
// Reads only designated public assets. No requests are continued; all identities, opt-ins and media are fixtures.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const pub=path.resolve(__dirname,'../public'),origin='http://localhost:3010';
const assets=new Set(['space.css','motion.js','album-glass.js','together.js','diary.js','diary.css','arcade.js','arcade-engine.js','arcade.css','travel-checklist.js','mobile-games.js','couple-wheel.js','lake.svg']);
const types={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml'};
(async()=>{
 const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
 try{for(const [label,width,fallback,forced] of [['desktop',1280,false,false],['phone',393,false,false],['high contrast',320,false,true],['stylesheet unavailable',393,true,false]]){
   const ctx=await browser.newContext({viewport:{width,height:900},hasTouch:width<600,serviceWorkers:'block',forcedColors:forced?'active':'none',reducedMotion:forced?'reduce':'no-preference'});
   let reads=0,writes=0;const denied=[],errors=[];
   const photos=['01','02'].map((id,i)=>({id,name:'Fixture '+id,createdAt:new Date(Date.UTC(2025,1,6-i)).toISOString(),mime:'image/svg+xml'}));
   const paint=e=>{const s=getComputedStyle(e),probe=document.createElement('i');e.append(probe);probe.style.color='var(--ui-action-ink)';const ink=getComputedStyle(probe).color;probe.remove();return [s.color,ink];};
   const me={id:'u1',username:'fixture',displayName:'Fixture',role:'member',gender:'female',active:true};
   await ctx.route('**/*',async r=>{
     const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
     if(u.origin!==origin){denied.push(m+' external');return r.abort();}
     if(p==='/__layout-preview'&&m==='HEAD')return r.fulfill({status:404});
     if(m==='GET'&&(p==='/'||assets.has(p.slice(1)))){
       if(fallback&&p==='/space.css')return r.abort();
       const name=p==='/'?'index.html':p.slice(1);
       return r.fulfill({path:path.join(pub,name),contentType:types[name.split('.').pop()]+'; charset=utf-8'});
     }
     if(m==='GET'&&p==='/api/state'){if(++reads===1)return r.fulfill({status:503,json:{error:'Synthetic retry'}});return r.fulfill({json:{photos,anniversaries:[],settings:{}}});}
     if(m==='GET'&&['/api/me','/api/profile'].includes(p))return r.fulfill({json:me});
     if(m==='GET'&&p==='/api/together')return r.fulfill({json:{me,pair:null,partner:null,incoming:[],outgoing:null}});
     if(m==='GET'&&p==='/api/danmaku')return r.fulfill({json:{paired:false,scope:null,serverNow:Date.now(),messages:[],permanent:null}});
     if(m==='GET'&&['/api/photos/01','/api/photos/02'].includes(p))return r.fulfill({contentType:types.svg,body:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="pink"/></svg>'});
     if(m==='PATCH'&&p==='/api/photos/01'){assert.deepEqual(r.request().postDataJSON(),{name:'A new title'});++writes;photos[0].name='A new title';return r.fulfill({json:photos[0]});}
     if(m==='GET'&&['/api/arcade/state','/api/site-logo','/api/login-background','/api/hero-image','/favicon.ico'].includes(p))return r.fulfill({status:404});
     denied.push(m+' '+p);return r.abort();});
   const page=await ctx.newPage();page.setDefaultTimeout(8500);page.on('pageerror',e=>errors.push(e.message));
   const q=s=>page.locator(s),act=el=>width<600?el.tap():el.click();
   try{
    await page.goto(origin);const retry=q('#entryRetry[data-ui-button=secondary]');await retry.waitFor();if(!fallback&&!forced){const [ink,theme]=await retry.evaluate(paint);assert.equal(ink,theme,'Entry uses default rose ink, not inline fallback');}await retry.focus();await retry.press('Enter');
    await q('#albumBook').waitFor();assert.equal(reads,2);
    if(!fallback){
     await q('#albumNext').press('Enter');
     const pencil=q('#photos .is-left [data-space-rename=photo]'),photo=q('#photos .is-left [data-view-photo]');
     await pencil.waitFor();await page.waitForFunction(()=>!document.querySelector('#albumVolume[data-turning],#photos .album-mesh'));
     await pencil.press('Enter');const dialog=q('#photoRenameDialog[open]');await dialog.waitFor();
     const name=dialog.locator('#photoRenameInput[data-ui-field]'),err=dialog.locator('#photoRenameError[data-ui-error]');
     if(!forced){const [ink,theme]=await dialog.locator('#photoRenameSave').evaluate(paint);assert.equal(ink,theme,'Rename uses the primary material, not a more specific legacy green rule');}assert.equal(await name.inputValue(),'Fixture 01');await name.fill(' ');await dialog.locator('[data-ui-button=primary]').press('Enter');
     await err.waitFor();if(!forced){assert.ok(await err.evaluate(n=>{const s=getComputedStyle(n);return s.borderTopStyle!=='none'&&parseFloat(s.borderTopWidth)>0&&s.backgroundColor!=='rgba(0, 0, 0, 0)';}),'Inactive error has no box; a present error uses the shared feedback surface');}assert.equal(await name.getAttribute('aria-invalid'),'true');assert.equal(await name.evaluate(n=>n===document.activeElement),true);assert.equal(writes,0);
     await name.fill('A new title');assert.equal(await name.getAttribute('aria-invalid'),null);assert.equal(await err.innerText(),'');await name.press('Enter');
     await dialog.waitFor({state:'hidden'});assert.equal(writes,1);await page.waitForFunction(()=>document.activeElement?.matches('[data-space-rename=photo]'));
     await photo.press('Enter');await q('#photoViewer[open]').waitFor();if(!forced){const [ink,theme]=await q('#nextPhoto').evaluate(paint);assert.equal(ink,theme,'Viewer navigation uses the same default secondary ink');}assert.equal(await q('#prevPhoto[data-ui-button=secondary]').isDisabled(),true);
     await act(q('#nextPhoto[data-ui-button=secondary]'));assert.equal(await q('#nextPhoto').isDisabled(),true);assert.match(await q('#viewerCaption').innerText(),/Fixture 02/);
     await page.keyboard.press('Escape');await q('#photoViewer[open]').waitFor({state:'hidden'});
     assert.equal(await q('#accountMoodSave').getAttribute('type'),'submit');assert.equal(await q('#accountMoodSave svg use').getAttribute('href'),'#mood-save');
     await page.evaluate(()=>{location.hash='#profile';});await act(q('#profileEdit[data-ui-button=primary]'));
     const editProfile=q('#profileEditDialog[open]');await editProfile.waitFor();
     assert.equal(await editProfile.locator('select#profileGender[data-ui-field]').inputValue(),'female');
     assert.equal(await editProfile.locator('#profileUsername[data-ui-field]').inputValue(),'fixture');
     assert.equal(await editProfile.locator('#profileAvatarFile').getAttribute('type'),'file');
     assert.equal(await editProfile.locator('#profileSaveDisplay').getAttribute('type'),'submit');
     await act(editProfile.locator('#profileEditClose'));await editProfile.waitFor({state:'hidden'});
     await page.waitForFunction(()=>document.activeElement?.id==='profileEdit');
    }
    assert.deepEqual(denied,[]);assert.deepEqual(errors,[]);console.log('PASS shell / album controls',label);
   }finally{await ctx.close();}
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
