'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../public');
const assets={'/':'index.html','/__layout-preview':'layout-preview.html','/diary.css':'diary.css','/mobile-games.js':'mobile-games.js','/couple-wheel.js':'couple-wheel.js','/travel-checklist.js':'travel-checklist.js','/arcade.js':'arcade.js','/arcade.css':'arcade.css','/arcade-engine.js':'arcade-engine.js','/diary.js':'diary.js','/album-glass.js':'album-glass.js','/space.css':'space.css','/motion.js':'motion.js',
  '/together.js':'together.js','/lake.svg':'lake.svg','/altcha-local.js':'altcha-local.js','/login-altcha.js':'login-altcha.js'};
const data={id:'fixture-me',username:'fixture',displayName:'Fixture',name:'Fixture',role:'admin',active:true,gender:'female'};
const partner={...data,id:'fixture-other',username:'other'};
const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/ydQAAAAASUVORK5CYII=';
(async()=>{
  const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
  try{for(const [width,mobile,role,reduced] of [[1280,false,'member',false],[1280,true,'member',false],[320,false,'member',false],[320,false,'member',true]]){
    const ctx=await browser.newContext({viewport:{width,height:960},hasTouch:mobile||width<500,isMobile:width<500,reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'});
    let posted=0,uploaded=0;const errs=[],unmatched=[];
    await ctx.route('**/*',async r=>{
      const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
      if(u.origin!=='http://localhost:3010'){unmatched.push(u.href);return r.abort();}
      if(p==='/__layout-preview'&&m==='HEAD')return r.fulfill({status:200,headers:{'X-Layout-Preview':'iphone15pro'}});
      if(p.startsWith('/api/arcade/'))return r.fulfill({status:404});
      if(m==='GET'&&assets[p]){const file=assets[p],s=file.split('.').at(-1),types={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'};return r.fulfill({path:path.join(root,file),contentType:types[s]+'; charset=utf-8'});}
      if(p==='/api/me'||p==='/api/profile')return r.fulfill({json:{...data,role}});
      if(p==='/api/state'){
        const md=plus=>new Date(Date.now()+86400000*plus).toISOString().slice(5,10);
        return r.fulfill({json:{settings:{},photos:[],anniversaries:[
          {id:'near',title:'Scheduled closer',date:'2020-'+md(3)},
          {id:'far',title:'Recorded newer',date:'2021-'+md(100)}
        ]}});
      }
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
    await p.goto('http://localhost:3010/'+(mobile?'__layout-preview':''));
    const fx=mobile?p.frameLocator('iframe'):p;
    await fx.locator('.space-nav [href="#timeline"]').click();
    const add=fx.locator('#timeline #addEvent'),bar=fx.locator('#timeline [data-timeline-toolbar]');
    const official=fx.locator('#timeline #addEvent[data-event-popover-trigger]');
    const name=/\u6392\u5e8f/;
    if(!reduced){
      await official.waitFor();
      await bar.locator('.album-basic-select [role=combobox]').waitFor();
    }
    const sort=bar.getByRole('combobox',{name});
    await sort.waitFor();
    const layout=await bar.evaluate(el=>{
      const measure=n=>{const r=n.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom];};
      const select=el.querySelector('.album-basic-select [role=combobox]')||el.querySelector('#eventOrder');
      const label=el.querySelector('.album-basic-select > [id$="-label"]');
      return {bar:measure(el),left:measure(select),right:measure(el.querySelector('#addEvent')),
        header:measure(document.querySelector('#timeline .space-heading')),size:innerWidth,document:document.documentElement.scrollWidth,
        label:label?getComputedStyle(label).clipPath:select.getAttribute('aria-label'),
        count:!!document.querySelector('#eventCount'),num:document.querySelectorAll('#addEvent').length};
    });
    const [l,t,r,b]=layout.bar;
    assert.ok(l===layout.left[0]&&r===layout.right[2]&&layout.left[2]<layout.right[0]&&Math.abs((layout.left[1]+layout.left[3])-(layout.right[1]+layout.right[3]))<=1,JSON.stringify(layout));
    assert.ok(t-layout.header[3]<=13&&b-t<=45&&!layout.count&&layout.num===1&&layout.size===layout.document,JSON.stringify(layout));
    if(!reduced)assert.equal(layout.label,'inset(50%)');
    const items=fx.locator('#events li b');
    assert.deepEqual(await items.allTextContents(),['Scheduled closer','Recorded newer']);
    if(reduced)await sort.selectOption('original');
    else{
      await sort.click();
      await fx.getByRole('listbox').getByRole('option').nth(1).click();
    }
    assert.deepEqual(await items.allTextContents(),['Recorded newer','Scheduled closer']);
    await add.click();
    const panel=fx.locator(reduced?'#eventDialog[open]':'#eventPopover[data-open]');
    await panel.waitFor();
    const frame=mobile?p.frames().find(f=>f!==p.mainFrame()):p.mainFrame();
    await frame.waitForFunction(()=>document.activeElement?.id==='eventTitleNew');
    if(!reduced){
      await frame.waitForFunction(()=>{
        const el=document.getElementById('eventPopover'), anchor=document.getElementById('addEvent');
        if(!el||!anchor)return false;
        const b=el.getBoundingClientRect(),a=anchor.getBoundingClientRect();
        return b.left>=10&&b.right<=innerWidth-10&&b.top>=10&&b.bottom<=innerHeight-10&&a.right>=b.left&&a.left<=b.right&&Math.min(Math.abs(b.top-a.bottom),Math.abs(b.bottom-a.top))<64;
      });
    }
    await p.keyboard.press('Escape');
    await panel.waitFor({state:'hidden'});
    await frame.waitForFunction(()=>document.activeElement?.id==='addEvent');
    assert.deepEqual(unmatched,[]);assert.deepEqual(errs,[]);
    console.log('PASS timeline toolbar',layout.size,reduced?'native':'Glass Select + anchored Glass Popover',layout);
    await ctx.close();
  }}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1;});
