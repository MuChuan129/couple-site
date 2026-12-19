
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

const base = path.resolve(__dirname,'..');
const read = name => fs.readFileSync(path.join(base,'public',name),'utf8');
const address = 'http://localhost:3010';
const safe = new Set(['/pair-page.js','/personal-space.css','/space.css','/motion.js','/together.js','/lake.svg','/album-glass.js','/glass-extra-controls.js','/glass-runtime.js','/glass-sheet-presentation.js','/mobile-games.js','/couple-wheel.js','/travel-checklist.js','/arcade.js','/arcade-engine.js','/admin-couple-wheel.js','/diary.js','/arcade.css','/mobile-games.css','/couple-wheel.css','/travel-checklist.css','/diary.css']);
const fixtures = {
  'register/available':{enabled:false},'password-reset/available':{enabled:false},'wechat-web-login/available':{enabled:false},
  'miniprogram/link-status':{},state:{settings:{},photos:[],anniversaries:[{id:'fake-date',title:'合成记念',date:'2024-02-15'}]},
  me:{pageContext:'A'.repeat(43),pairAccess:{kind:'legacy',paired:true,pairId:'synthetic-pair'},id:'fake-root',username:'fixture',displayName:'测试用管理员',gender:'female',role:'admin',active:true},
  'admin/overview':{settings:{},users:[{id:'fake-root',role:'admin',username:'fixture',active:true},{id:'fake-user',canDelete:true,username:'demo',displayName:'假记录',role:'user',active:true}],photos:[],anniversaries:[]},
  danmaku:{paired:false,messages:[],permanent:null,serverNow:Date.now()},
  'arcade/state':{invite:null,active:null},
  together:{pair:null,partner:null,pairEligibility:'unpaired',presenceEnabled:false,periodAccess:'setup'},
};
const controls={
 space:['#uploadPhoto','#eventOrder','#heroDanmaku','#daily > button[data-tool=period]','#play [data-play=arcade]','#accountIdentityToggle','#accountMoodShare'],
 admin:['#adminNav .tab[data-tab=overview]','#overview .quick a','#overview .card','#site #saveRelationship','#users #newPass','#usersTable .badge'],
};
function measure(selectors){
  return Object.fromEntries(selectors.map(q=>{
    const el=document.querySelector(q);
    if(!el)return [q,null];
    const s=getComputedStyle(el),r=el.getBoundingClientRect();
    const anchor=el.closest('[data-album-filter-row]')||el.parentElement,local=anchor.getBoundingClientRect();
    return [q,{node:el.tagName,role:el.getAttribute('role'),type:el.getAttribute('type'),bounds:[r.x-local.x,r.y-local.y,r.width,r.height],pageBounds:[r.x,r.y,r.width,r.height],fill:s.backgroundColor,image:s.backgroundImage,radius:s.borderRadius}];
  }))
}
(async()=>{
 const {applyGlassSiteMarkup,makeGlassSystem}=await import('./build-glass-system.mjs');
 const css=makeGlassSystem();
 assert.ok(css.length<35000 && !/url\(|backdrop-filter|@import/i.test(css),'site styles must be local paint only');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const urlFiles={'/':'index.html','/admin':'admin.html'};
 const live=process.argv.includes('--live');
 try{
  for(const [kind,width,forcedColors] of [['space',1280,'none'],['space',320,'none'],['admin',1280,'none'],['admin',390,'none'],['space',390,'active'],['admin',390,'active']]){
   const pair=[];
   for(const on of [false,true]){
    const ctx=await browser.newContext({viewport:{width,height:760},forcedColors,reducedMotion:'reduce',serviceWorkers:'block'});
    const blocked=[], errors=[], writes=[];
    await ctx.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),key=u.pathname.slice(5);
      if(u.origin!==address){blocked.push(u.href);return r.abort()}
      if(req.method()==='HEAD'&&u.pathname==='/__layout-preview')return r.fulfill({status:404,body:''});
      if(req.method()!=='GET'){writes.push(u.pathname);return r.fulfill({status:405,json:{error:'fixture does not write'}})}
      if(urlFiles[u.pathname]){
        if(live&&on&&u.pathname==='/')return r.continue();
        const source=read(urlFiles[u.pathname]);
        assert.ok(source.includes('data-glass-page="'+kind+'"'));
        return r.fulfill({contentType:'text/html; charset=utf-8',body:source});
      }
      if(safe.has(u.pathname)){
        if(live&&on)return r.continue();
        const raw=read(u.pathname.slice(1)),start='/* Start shared Liquid Glass system. */',end='/* End shared Liquid Glass system. */';
        if(u.pathname==='/space.css')assert.equal(raw.split(start).length+raw.split(end).length,4);
        const body=u.pathname==='/space.css'?raw.slice(0,raw.indexOf(start)+start.length)+'\n'+(on?css:'')+raw.slice(raw.indexOf(end)):raw;
        const type=u.pathname.endsWith('.css')?'text/css':u.pathname.endsWith('.svg')?'image/svg+xml':'text/javascript';
        return r.fulfill({contentType:type+'; charset=utf-8',body});
      }
      if(u.pathname==='/favicon.ico')return r.fulfill({status:204,body:''});
      if(u.pathname.startsWith('/api/')&&fixtures[key])return r.fulfill({json:fixtures[key]});
      if(u.pathname==='/api/profile')return r.fulfill({json:fixtures.me});
      if(u.pathname==='/api/admin/database')return r.fulfill({json:{tables:[],columns:[],rows:[],total:0,page:1,pageSize:10}});
      blocked.push(u.pathname);return r.abort();
    });
    await ctx.routeWebSocket('**/*',w=>{blocked.push(w.url());return w.close()});
    const page=await ctx.newPage();page.on('pageerror',err=>errors.push(err.message));
    await page.goto(address+(kind==='admin'?'/admin':'/'));
    await page.waitForFunction(kind=>kind==='admin'?document.querySelector('main.layout')?.inert===false:!!document.querySelector('#app')?.getClientRects().length,kind);
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    const snaps=await page.evaluate(measure,controls[kind]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    if(on) {
      if(kind==='space') {
        await page.locator('.space-nav > a[href="#daily"]').press('Enter');
        await page.waitForURL('**/#daily');
        const source=page.locator('#daily > button[data-tool=period]');
        await source.press('Enter');await page.locator('#dailyDialog[open]').waitFor();
        assert.equal(await page.locator('#dailyDialog').evaluate(e=>e.contains(document.activeElement)),true);
        await page.keyboard.press('Escape');
        await page.waitForFunction(()=>document.activeElement.matches('#daily > button[data-tool=period]'));
      } else {
        if(await page.locator('#menuToggle').isVisible())await page.locator('#menuToggle').click();
        await page.locator('#adminNav button[data-tab=users]').press('Enter');
        await page.waitForURL('**/admin#users');
        await page.waitForFunction(()=>document.querySelector('#adminNav button[data-tab=users]')?.getAttribute('aria-current')==='page');
        assert.equal(await page.locator('#pageTitle').evaluate(e=>document.activeElement===e),true);
        await page.locator('#usersTable [data-delete=fake-user]').click();
        await page.locator('#siteConfirmDialog[open]').waitFor();
        // Admin has an intentional final workbench theme after space.css. Its reference inputs
        // and confirm surface must match the wheel, rather than becoming a front-page capsule.
        const chrome=await page.evaluate(()=>{
          const props=e=>{const s=getComputedStyle(e);return [s.backgroundColor,s.color,s.borderTopColor,s.borderTopLeftRadius]};
          return Object.fromEntries(['#newPass','#wheelAdminName','#wheelAdminPrompt','#siteConfirmDialog','#wheelAdminEditor'].map(q=>[q,props(document.querySelector(q))]));
        });
        assert.deepEqual(chrome['#wheelAdminName'],chrome['#newPass'],'wheel title uses actual backend input material');
        assert.deepEqual(chrome['#wheelAdminPrompt'],chrome['#newPass'],'wheel editor uses actual backend input material');
        assert.deepEqual(chrome['#wheelAdminEditor'].filter((_,i)=>i!==1),chrome['#siteConfirmDialog'].filter((_,i)=>i!==1),'native admin dialogs share same surface/border/radius');
        assert.equal(await page.locator('#siteConfirmCancel').evaluate(e=>document.activeElement===e),true);
        await page.keyboard.press('Escape');
        await page.waitForFunction(()=>document.activeElement.matches('#usersTable [data-delete=fake-user]'));
      }
    }
    assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
    pair.push(snaps);
    await ctx.close();
   }
   let painted=0;
   for(const q of controls[kind]){
     const [before,after]=pair.map(s=>s[q]);
     assert.ok(before&&after,q+' matches a real fixture');
     assert.deepEqual([after.node,after.type,after.role],[before.node,before.type,before.role],q+' remains native');
     for(let j=0;j<4;j++)assert.ok(Math.abs(after.bounds[j]-before.bounds[j])<.51,q+' component geometry differs '+JSON.stringify([before.bounds,after.bounds,before.pageBounds,after.pageBounds]));
     if(after.image!==before.image||after.fill!==before.fill||after.radius!==before.radius)painted++;
   }
   if(forcedColors==='none'&&kind==='space')assert.ok(painted>=4,'expected shared visual styling to apply, found '+painted);
   if(forcedColors==='none'&&kind==='admin')assert.equal(painted,0,'the six existing backend controls keep their final local workbench theme');
   if(forcedColors==='active')assert.equal(painted,0,'retain platform forced-color paint');
   console.log('PASS',kind,width,forcedColors,painted,'painted, geometry and original actions unchanged');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
