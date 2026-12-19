'use strict';
// Run from the project root. Only local static files + intercepted synthetic API responses.
const {chromium}=require('playwright'),path=require('node:path'),assert=require('node:assert/strict');
const base='http://localhost:3010',pub=path.resolve(__dirname,'../public');
const files=new Set('admin.html space.css pair-page.js motion.js admin-couple-wheel.js album-glass.js glass-runtime.js glass-extra-controls.js glass-sheet-presentation.js'.split(' '));
const names=['users','anniversaries','photos','settings','migrations'];
async function scenario(browser,width,reducedMotion){
  const mobile=width<600,ctx=await browser.newContext({viewport:{width,height:820},reducedMotion,isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  const p=await ctx.newPage(),errors=[];let run=0,delayNext;
  await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url()),k=u.pathname;
    if(u.origin!==base||r.request().method()!=='GET'){errors.push(k);return r.abort()}
    const f=k==='/admin'?'admin.html':k.slice(1);
    if(files.has(f))return r.fulfill({path:path.join(pub,f)});
    if(k==='/api/me')return r.fulfill({json:{id:'mock',role:'admin',pageContext:'a'.repeat(43),pairAccess:{kind:'legacy',paired:true,pairId:'mock'}}});
    if(k==='/api/admin/overview')return r.fulfill({json:{users:[],photos:[],anniversaries:[],settings:{}}});
    if(k==='/api/admin/database'){
      const name=u.searchParams.get('table'),page=Number(u.searchParams.get('page')),n=++run;assert.ok(names.includes(name));
      const held=delayNext;delayNext=null;if(held)await held;
      return r.fulfill({json:{page,pages:2,total:15,tables:names.map((name,i)=>({name,label:'Table '+i,count:10+i+n})),columns:[{name:'name',label:'Name'}],rows:Array.from({length:name==='users'?10:name==='photos'?0:1},(_,i)=>({name:name+'-'+page+'-'+n+' '+i+(name==='users'?' example note'.repeat(9):'')}))}});
    }
    if(k==='/favicon.ico'||k==='/api/site-logo'||k==='/api/login-background')return r.fulfill({status:404,body:''});
    errors.push(k);return r.abort();
  });
  await ctx.routeWebSocket('**/*',socket=>socket.close());p.on('pageerror',e=>errors.push(e.message));
  const active=name=>p.waitForFunction(name=>document.querySelector('#dbTitle').textContent.endsWith(' · '+name),name);
  const card=name=>p.locator('#dbTables button[data-table="'+name+'"]');
  const clicked=async name=>{await card(name).focus();await card(name).press('Enter');await active(name)};
  const section=async name=>{if(mobile)await p.locator('#menuToggle').click();await p.locator('#adminNav [data-tab="'+name+'"]').click()};
  try{
    await p.goto(base+'/admin#database');await active('users');
    const baseline=await p.locator('#dbTables > button').elementHandles();assert.equal(baseline.length,5);
    let canvases=[];
    if(reducedMotion!=='reduce'){await p.locator('#dbTables button[data-glass-ready] canvas').first().waitFor();canvases=await p.locator('#dbTables button canvas').elementHandles();assert.ok(canvases.length)}
    for(const name of [...names.slice(1),'users']){
      await clicked(name);assert.ok(await card(name).evaluate(el=>el===document.activeElement&&el.getAttribute('aria-pressed')==='true'));
      assert.equal(await p.locator('#dbTables button[aria-pressed=true]').count(),1);
      assert.ok(await p.evaluate(ns=>ns.every(n=>n.isConnected),[...baseline,...canvases]));
    }
    if(mobile){
      const before=await p.evaluate(()=>{const picker=document.querySelector('#dbTables');window.scrollTo(0,picker.getBoundingClientRect().top+scrollY);return scrollY});
      assert.ok(before>50);await card('anniversaries').tap();await active('anniversaries');
      assert.ok(Math.abs(await p.evaluate(()=>scrollY)-before)<2,'A short result must not pull the selector down the screen');
      await p.evaluate(()=>scrollTo(0,0));await p.waitForFunction(()=>!document.querySelector('#database').style.minBlockSize);
      await clicked('users');
    }
    const n=run;await card('users').press('Space');
    await p.locator('#dbNext').click();await p.waitForFunction(()=>document.querySelector('#dbRows tbody').textContent.startsWith('users-2-'));
    assert.equal(run,n+1);assert.ok(await p.evaluate(ns=>ns.every(n=>n.isConnected),baseline));
    let release;delayNext=new Promise(ok=>release=ok);
    await Promise.all([p.waitForRequest(r=>r.url().includes('table=photos')),card('photos').click()]);
    await clicked('settings');
    await Promise.all([p.waitForResponse(r=>r.url().includes('table=photos')),Promise.resolve().then(release)]);
    assert.ok(await card('settings').evaluate(el=>el.getAttribute('aria-pressed')==='true'));
    assert.ok((await p.locator('#dbRows tbody').innerText()).includes('settings-1-'));
    await section('users');await p.waitForFunction(()=>location.hash==='#users'&&document.activeElement.id==='pageTitle');
    await section('database');await p.waitForFunction(()=>location.hash==='#database'&&document.querySelector('#database').classList.contains('active'));
    await p.goBack();await p.waitForFunction(()=>location.hash==='#users'&&document.querySelector('#users').classList.contains('active'));
    await p.goForward();await p.waitForFunction(()=>location.hash==='#database'&&document.querySelector('#database').classList.contains('active'));
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
    console.log('PASS',width,reducedMotion,baseline.length+' stable buttons, '+canvases.length+' observed canvases, focus/paging/races/history');
  }finally{await ctx.close()}
}
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});try{for(const [w,m] of [[1280,'no-preference'],[390,'no-preference'],[320,'reduce']])await scenario(b,w,m)}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
