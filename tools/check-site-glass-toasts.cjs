'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../public');
const assets={'/':'index.html','/diary.js':'diary.js','/album-glass.js':'album-glass.js','/space.css':'space.css','/motion.js':'motion.js','/together.js':'together.js','/lake.svg':'lake.svg','/altcha-local.js':'altcha-local.js','/login-altcha.js':'login-altcha.js'};
const local='http://localhost:3010';
(async()=>{
 const b=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
 try{for(const [role,mobile,reduced,base,fallback] of [['admin',false,false,local,false],['member',true,false,local,false],['member',true,true,local,true]]){
  const ctx=await b.newContext({viewport:{width:mobile?320:1280,height:830},hasTouch:mobile,isMobile:mobile,reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'});
  const me={id:'mock-me',username:'mock',role,active:true,gender:'female'};
  const errors=[],unmatched=[];let posts=0,adminGets=0,loggedOut=false,receipts=0;
  const pair='mock-pair',sender='mock-partner';
  const pulse=()=>({me,pair,pairEligibility:'active',partner:{id:'mock-peer',username:sender,name:sender,active:true},moodNow:Date.now(),poke:{incoming:receipts?null:'only-one'}});
  await ctx.addInitScript(()=>{window._copied=[];window._shared=[];Object.defineProperty(navigator,'share',{value:async value=>window._shared.push(value)});Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window._copied.push(text)}})});
  await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
    if(u.origin!==base){unmatched.push(u.href);return r.abort()}
    if(fallback&&p==='/album-glass.js')return r.fulfill({status:200,contentType:'text/javascript',body:''});
    if(m==='GET'&&assets[p]){const file=assets[p],type={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'}[file.split('.').at(-1)];return r.fulfill({path:path.join(root,file),contentType:type+'; charset=utf-8'});}
    if(p==='/api/me'||p==='/api/profile')return loggedOut?r.fulfill({status:401,json:{error:'Signed out'}}):r.fulfill({json:me});
    if(p==='/api/state')return r.fulfill({json:{settings:{},photos:[],anniversaries:[]}});
    if(p==='/api/together'){ if(m==='POST'){const msg=r.request().postDataJSON();assert.equal(msg.action,'takePoke');assert.equal(msg.id,'only-one');receipts++;return r.fulfill({json:{...pulse(),receivedPoke:{id:'only-one',username:sender}}});}return r.fulfill({json:pulse()}); }
    if(p==='/api/danmaku')return r.fulfill({json:{paired:false,scope:null,messages:[]}});
    if(p==='/api/logout'&&m==='POST'){posts++;loggedOut=true;return r.fulfill({json:{ok:true}});}
    if(p==='/admin'&&m==='GET'){adminGets++;return r.fulfill({body:'Synthetic admin'});}
    if(['/favicon.ico','/api/site-logo','/api/login-background','/api/hero-image','/api/login/challenge'].includes(p)&&m==='GET')return r.fulfill({status:404,body:'not available'});
    unmatched.push(m+' '+p);return r.abort();
  });
  const p=await ctx.newPage();p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base);
  const card=p.locator(fallback?'#toast':'.site-glass-toast-card[data-site-received]');
  await card.waitFor();
  assert.equal(receipts,1);
  assert.equal(await card.count(),1);
  assert.match((await card.innerText()),/@mock-partner\s*@/);
  if(!fallback)assert.equal(await p.locator('#toast').isVisible(),false,'No parallel fallback or local poke toast');
  const box=await card.boundingBox();
  assert.ok(box.x>0&&box.x+box.width<= (mobile?320:1280),JSON.stringify(box));
  if(mobile){const header=await p.locator('#spaceHeader').boundingBox();assert.ok(box.y>=header.y+header.height,JSON.stringify({box,header}));}
  const close=card.getByRole('button');
  const opacity=()=>close.evaluate(el=>Number(getComputedStyle(el).opacity));
  if(mobile){
    await p.waitForFunction(sel=>Number(getComputedStyle(document.querySelector(sel)).opacity)>0.95,fallback?'#toast button':'.site-glass-toast-close');
    await close.tap();
  }else{
    assert.equal(await opacity(),0);
    await card.hover();
    await p.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.site-glass-toast-close')).opacity)>.95);
    await p.waitForTimeout(5200);
    assert.equal(await card.isVisible(),true,'Hover pauses expiry');
    await close.focus();
    await p.mouse.move(15,450);
    assert.ok(await opacity()>.95);
    await close.press('Escape');
  }
  await card.waitFor({state:'hidden'});
  await p.reload();
  await p.locator('#partnerIdentity').waitFor();
  await p.waitForTimeout(450);
  assert.equal(receipts,1);
  assert.equal(await card.isVisible(),false,'Reload cannot redisplay already acknowledged receipt');
  if(!mobile&&!fallback){
    await p.waitForFunction(()=>!!window.CoupleGlassToast);
    await p.evaluate(()=>{toast('Mock copy result');toast('Mock saved result');});
    const all=p.locator('.site-glass-toast-card');
    await p.waitForFunction(()=>document.querySelectorAll('.site-glass-toast-card').length===2);
    assert.equal(await p.locator('.site-glass-toast-region').count(),1);
    await p.locator('.site-glass-toast-card[data-front]').click();
    await p.locator('.site-glass-toast-region[data-listed]').waitFor();
    await p.locator('.site-glass-toast-head-row button').last().click();
    await p.waitForFunction(()=>document.querySelectorAll('.site-glass-toast-card').length===0);
    assert.equal(await all.count(),0);
  }
  assert.deepEqual(unmatched,[]);assert.deepEqual(errors,[]);
  console.log('PASS site Glass Toast',mobile?320:1280,fallback?'fallback':'official');
  await ctx.close();
 }}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
