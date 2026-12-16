'use strict';
// Run from the project root; every admin page and API response is fulfilled in this isolated browser.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{chromium}=require('playwright');
const origin='http://localhost:3010',flag=process.argv.includes('--live');
(async()=>{
 const {makeGlassSystem}=await import('./frontend-react/build-glass-system.mjs');
 const {updateAdminStatGlass}=await import('./frontend-react/patch-admin-stat-glass.mjs');
 const code=fs.readFileSync('frontend-react/dist-space-glass/space-glass.js');
 const sig=crypto.createHash('sha256').update(code).digest('hex').slice(0,12);
 const original=fs.readFileSync('public/admin.html','utf8');
 const doc=flag?original:updateAdminStatGlass(original,sig);
 const css=fs.readFileSync('public/space.css','utf8').split('/* Start shared Liquid Glass system. */')[0]+'\n'+makeGlassSystem();
 const inner='<script>window.syntheticStats=Array.from(document.querySelectorAll("#nusers,#nphotos,#nevents"));window.defaultCard=window.syntheticStats[0].parentElement;</script>';
 const staged=doc.replace('<script src="/motion.js"></script>',inner+'<script src="/motion.js"></script>');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const runs=[
  {name:'wide official',w:1280},
  {name:'narrow official',w:390},
  {name:'reduced',w:390,reducedMotion:'reduce'},
  {name:'forced',w:1280,forcedColors:'active'},
  {name:'Gpu unavailable',w:1280,noGl:true},
  {name:'unauthorized',w:1280,unauthorized:true},
  {name:'overview not visible',w:1280,hash:'users'},
 ];
 try{
  for(const x of runs){
   const c=await browser.newContext({viewport:{width:x.w,height:760},serviceWorkers:'block',forcedColors:x.forcedColors,reducedMotion:x.reducedMotion});
   const requests=[],blocked=[],errors=[];
   if(x.noGl)await c.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return t==='webgl2'?null:get.call(this,t,...a)}});
   await c.route('**/*',r=>{
    const req=r.request(),u=new URL(req.url());
    if(u.origin!==origin||req.method()!=='GET'){blocked.push(u.href);return r.abort()}
    if(u.pathname==='/admin')return r.fulfill({contentType:'text/html; charset=utf-8',body:staged});
    if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<title>Logical redirect target only</title>'});
    if(u.pathname==='/space.css')return flag?r.continue():r.fulfill({contentType:'text/css; charset=utf-8',body:css});
    if(u.pathname==='/album-glass.js'){requests.push(u.href);if(flag)return r.continue();return r.fulfill({contentType:'application/javascript',body:code});}
    if(u.pathname==='/motion.js')return r.fulfill({contentType:'application/javascript; charset=utf-8',body:fs.readFileSync('public/motion.js','utf8')});
    if(u.pathname==='/favicon.ico')return r.fulfill({status:204,body:''});
    if(u.pathname==='/api/admin/overview')return x.unauthorized?r.fulfill({status:403,json:{error:'No test credentials'}}):r.fulfill({json:{settings:{},users:[{id:'fake-manager',username:'only_fixture_name',role:'admin',active:true}],photos:[],anniversaries:[]}});
    blocked.push(u.href);return r.abort()
   });
   await c.routeWebSocket('**/*',s=>{blocked.push(s.url());return s.close()});
   const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
   await p.goto(origin+'/admin'+(x.hash?'#'+x.hash:''));
   if(x.unauthorized){
      await p.waitForURL(origin+'/');assert.equal(requests.length,0);
   }else{
      await p.waitForFunction(()=>!document.querySelector('.layout')?.inert);
      const wantsGl=!x.noGl&&!x.forcedColors&&!x.reducedMotion&&!x.hash;
      if(wantsGl){
        await p.waitForFunction(()=>document.querySelectorAll('[data-admin-official-stat-card][data-glass-ready]').length===3,null,{timeout:26000});
        const d=await p.evaluate(()=>{
          return document.querySelectorAll('[data-admin-official-stat-card] > canvas[aria-hidden=true]').length===3
             && window.syntheticStats.every((el,i)=>el===document.getElementById(['nusers','nphotos','nevents'][i]))
             && document.querySelector('#nusers').textContent==='1';
        });
        assert.equal(d,true);
        assert.equal(requests.length,1);
        await p.emulateMedia({reducedMotion:'reduce'});
        await p.waitForFunction(()=>!document.querySelector('[data-admin-official-stat-card]'));
        assert.equal(await p.evaluate(()=>window.defaultCard.contains(window.syntheticStats[0])),true);
      }else{
        await p.waitForTimeout(x.noGl?1800:400);
        assert.equal(await p.locator('[data-admin-official-stat-card]').count(),0);
        if(!x.noGl)assert.equal(requests.length,0);
      }
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }
   assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
   console.log('PASS',x.name);await c.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
