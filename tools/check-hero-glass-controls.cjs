'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../public');
const assets={'/':'index.html','/diary.css':'diary.css','/arcade.js':'arcade.js','/arcade.css':'arcade.css','/arcade-engine.js':'arcade-engine.js','/diary.js':'diary.js','/album-glass.js':'album-glass.js','/space.css':'space.css','/motion.js':'motion.js',
  '/together.js':'together.js','/lake.svg':'lake.svg','/altcha-local.js':'altcha-local.js','/login-altcha.js':'login-altcha.js'};
const data={id:'fixture-me',username:'fixture',displayName:'Fixture',name:'Fixture',role:'admin',active:true,gender:'female'};
const partner={...data,id:'fixture-other',username:'other'};
const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/ydQAAAAASUVORK5CYII=';
(async()=>{
  const b=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
  try{for(const [width,mobile,role,reduced] of [[1280,false,'admin',false],[390,true,'admin',false],[390,true,'member',true]]){
    const ctx=await b.newContext({viewport:{width,height:820},hasTouch:mobile,isMobile:mobile,reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'});
    let posted=0,uploaded=0;const errs=[],unmatched=[];
    await ctx.route('**/*',async r=>{
      const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
      if(u.origin!=='http://hero.synthetic.test'){unmatched.push(u.href);return r.abort();}
      if(p==='/__layout-preview'&&m==='HEAD')return r.fulfill({status:200,headers:{'X-Layout-Preview':'iphone15pro'}});
      if(p.startsWith('/api/arcade/'))return r.fulfill({status:404});
      if(m==='GET'&&assets[p]){const file=assets[p],s=file.split('.').at(-1),types={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'};return r.fulfill({path:path.join(root,file),contentType:types[s]+'; charset=utf-8'});}
      if(p==='/api/me'||p==='/api/profile')return r.fulfill({json:{...data,role}});
      if(p==='/api/state')return r.fulfill({json:{settings:{},photos:[],anniversaries:[]}});
      if(p==='/api/together')return r.fulfill({json:{me:data,pair:'fixture-pair',pairEligibility:'active',partner,incoming:[],outgoing:null}});
      if(p==='/api/danmaku'){
        if(m==='POST'){const j=r.request().postDataJSON();assert.equal(j.text,'Hello world');assert.equal(j.scope,'fixture-scope');posted++;}
        return r.fulfill({json:{paired:true,scope:'fixture-scope',serverNow:Date.now(),messages:[],permanent:null}});
      }
      if(p==='/api/admin/hero-image'&&m==='POST'){assert.match(r.request().postDataJSON().data,/^data:image\/png;base64,/);uploaded++;return r.fulfill({json:{ok:true,heroImageUrl:null}});}
      if(['/favicon.ico','/api/site-logo','/api/login-background','/api/hero-image'].includes(p)&&m==='GET')return r.fulfill({status:404,body:'not available'});
      unmatched.push(m+' '+p);return r.abort();
    });
    const p=await ctx.newPage();p.setDefaultTimeout(8500);p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://hero.synthetic.test/#overview');
    const trigger=p.locator('#heroDanmaku'),dialog=p.locator('#heroDanmakuDialog'),text=p.locator('#heroDanmakuText');
    const upload=p.locator('#heroImageUpload');
    if(role==='admin'){
      assert.equal(await upload.isVisible(),true);assert.equal(await upload.evaluate(e=>getComputedStyle(e).borderTopLeftRadius),'999px');
      const chooser=p.waitForEvent('filechooser'); await (mobile?upload.tap():upload.press('Enter')); const picker=await chooser;
      await picker.setFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
      await p.waitForFunction(()=>!document.querySelector('#heroImageUpload').hasAttribute('aria-busy'));
      assert.equal(uploaded,1);
    }else{assert.equal(await upload.isVisible(),false);}
    await (mobile?trigger.tap():trigger.press('Enter'));
    await dialog.waitFor();
    assert.equal(await dialog.evaluate(e=>getComputedStyle(e).borderTopLeftRadius),'38px');
    assert.ok(await dialog.evaluate(e=>e instanceof HTMLDialogElement && e.contains(document.activeElement)));
    await p.waitForFunction(()=>!document.querySelector('#heroDanmakuPermanent').disabled);
    if(!reduced){
      await trigger.evaluate(e=>void e);
      await dialog.locator('.hero-glass-optics > [data-glass-host]').waitFor({state:'attached'});
      assert.equal(await dialog.locator('.hero-glass-optics').getAttribute('aria-hidden'),'true');
    }
    await text.fill('Hello world');
    await (mobile?p.locator('#heroDanmakuSend').tap():p.locator('#heroDanmakuSend').click());
    await p.waitForFunction(()=>document.querySelector('#heroDanmakuText').value==='' && !document.querySelector('#heroDanmakuSend').hasAttribute('aria-busy'));
    assert.equal(posted,1);
    await p.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.ok(await trigger.evaluate(e=>e===document.activeElement));
    assert.deepEqual(errs,[]);assert.deepEqual(unmatched,[]);
    console.log('PASS hero',width,role,reduced?'reduced':'full','dialog, closing, focus, synthetic send, uploader privileges');
    await ctx.close();
  }}finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
