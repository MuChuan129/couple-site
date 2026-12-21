'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const origin='http://isolated.test';
const files=new Set('index.html space.css personal-space.css pair-page.js motion.js together.js album-glass.js personal-space.js diary.js diary.css login-altcha.js altcha-local.js mobile-games.js arcade.js couple-wheel.js lake.svg'.split(' '));
async function check(browser,width){
 const context=await browser.newContext({viewport:{width,height:850},hasTouch:width<500,serviceWorkers:'block'});
 const page=await context.newPage(),errors=[];
 page.setDefaultTimeout(6000);
 page.on('pageerror',e=>errors.push(e.stack));
 const pairAccess={paired:true,pairId:'synthetic-pair',kind:'shared'};
 const me={id:'test',displayName:'甲',username:'test',role:'user',gender:'male',publicId:301,
  pageContext:'a'.repeat(43),accountOnly:true,coupleHome:true,personalSpace:true,pairAccess};
 const partner={name:'乙',displayName:'乙',active:true,gender:'female',publicId:302,id:'peer'};
 const reply={
  '/api/me':me,'/api/personal-account/session':{ok:true},
  '/api/personal-space/pairing':{...pairAccess,me,partner,incoming:[],outgoing:null},
  '/api/personal-space/overview':{pairId:pairAccess.pairId,today:'2026-12-21',photos:[],anniversaries:[],diaries:[],partnerDiaries:[]},
  '/api/state':{settings:{},photos:[],anniversaries:[]},
  '/api/together':{me,partner,pair:pairAccess.pairId,incoming:[],mutual:false,pairEligibility:'active'},
  '/api/danmaku':{messages:[],permanent:null,serverNow:Date.now()},
  '/api/couple-wheel':{themes:[]}
 };
 let scoped=false;
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin!==origin)return route.abort();
  if(u.pathname==='/api/state')scoped=req.headers()['x-pair-id']===pairAccess.pairId&&req.headers()['x-couple-personal-page']===me.pageContext;
  if(Object.hasOwn(reply,u.pathname))return route.fulfill({json:reply[u.pathname]});
  const file=u.pathname==='/'?'index.html':u.pathname.slice(1);
  if(!files.has(file)||req.method()!=='GET')return route.fulfill({status:404});
  const folder=process.argv.includes('--candidate')&&file==='album-glass.js'?'../frontend-react/dist-space-glass':'../public';
  return route.fulfill({path:path.join(__dirname,folder,file)});
 });
 try{
  const unpaired={kind:'locked',paired:false,pairId:null};
  const pairedReply=reply['/api/personal-space/pairing'];
  reply['/api/me']={...me,pairAccess:unpaired,coupleHome:false};
  reply['/api/personal-space/pairing']={...unpaired,me,partner:null,incoming:[],outgoing:null};
  await page.goto(origin);
  await page.locator('[data-personal="inviteForm"]').waitFor();
  assert.match(await page.locator('[data-personal="publicId"]').innerText(),/301/);
  assert.equal(await page.locator('#spaceHome').isVisible(),false);
  assert.equal(scoped,false);
  console.log('OK',width,'unpaired account, personal ID and invitation form');
  await page.setViewportSize({width,height:590});
  const trigger=page.locator('.personal-home-feature').first();
  const dialog=page.locator('.personal-home-dialog');
  const close=dialog.getByRole('button',{name:'关闭'});
  const send=page.locator('[data-personal="inviteForm"] button').first();
  let sends=0;
  await send.evaluate(button=>button.addEventListener('click',()=>button.dataset.testClicked='true'));
  page.on('request',req=>{if(req.method()==='POST'&&req.url().endsWith('/personal-space/pairing'))sends++;});
  await trigger.click();
  await close.waitFor();
  await page.evaluate(()=>{
    const top=el=>el.getBoundingClientRect().top;
    scrollBy({top:top(document.querySelector('[data-personal="inviteForm"] button'))-
      top(document.querySelector('.personal-home-dialog__actions button')),behavior:'instant'});
  });
  await page.locator('.personal-home-dialog button[data-glass-ready]').first().waitFor();
  await page.locator('[data-personal="inviteForm"] button[data-glass-ready]').first().waitFor();
  const upper=await close.boundingBox(),lower=await send.boundingBox();
  assert.ok(Math.min(upper.x+upper.width,lower.x+lower.width)-Math.max(upper.x,lower.x)>upper.width/2);
  assert.ok(Math.abs(upper.y-lower.y)<5);
  // Only the synthetic optical canvas, never a page image or form contents.
  const coverage=()=>close.evaluate(button=>{
    const canvas=button.querySelector('canvas'),bounds=canvas.getBoundingClientRect(),rect=button.getBoundingClientRect();
    const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    let count=0;
    for(let i=1;i<=9;i++)for(let j=1;j<=9;j++){
      const x=Math.floor((rect.left-bounds.left+rect.width*i/10)*canvas.width/bounds.width);
      const y=Math.floor((rect.top-bounds.top+rect.height*j/10)*canvas.height/bounds.height);
      if(pixels[4*(y*canvas.width+x)+3]>0)count++;
    }
    return count;
  });
  await page.waitForTimeout(450);
  assert.equal(await coverage(),81,'dialog glass must not merge with the invitation button');
  const assertClosed=async()=>{
    await dialog.waitFor({state:'hidden'});
    assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
    assert.equal(await send.getAttribute('data-test-clicked'),null);
    assert.equal(sends,0);
  };
  if(width<500)await close.tap();else await close.click();
  await assertClosed();
  await page.keyboard.press('Enter');
  await close.waitFor();
  await page.keyboard.press('Escape');
  await assertClosed();
  await page.emulateMedia({reducedMotion:'reduce'});
  await trigger.click();
  await close.waitFor();
  await close.click();
  await assertClosed();
  await page.emulateMedia({reducedMotion:'no-preference'});
  console.log('OK',width,'dialog coverage, dismissal, focus, no click-through and reduced motion');
  await page.setViewportSize({width,height:850});
  reply['/api/me']=me;
  reply['/api/personal-space/pairing']=pairedReply;
  await page.reload();
  const link=page.getByRole('link',{name:'进入情侣主页'});
  await link.waitFor();
  if(width<500)await link.tap();else{await link.focus();await page.keyboard.press('Enter');}
  await page.locator('#spaceHome').waitFor();
  await page.waitForFunction(()=>document.querySelector('#app').style.display==='block');
  assert.equal(scoped,true);
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('#app canvas')).some(c=>c.width&&c.height&&c.getBoundingClientRect().width>0));
  await page.locator('.space-session-trigger canvas').first().waitFor();
  reply['/api/me']={...me,pairAccess:{...pairAccess,pairId:'replacement'}};
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.getByRole('button',{name:'重新打开'}).waitFor();
  assert.equal(await page.locator('#app').count(),0);
  assert.deepEqual(errors,[]);
  console.log('OK',width,'shared home, glass canvas, pair and page headers, stale-page clearing');
 }catch(e){console.error(errors,await page.locator('body').innerText().then(v=>v.slice(0,160)));throw e;}
 finally{await context.close();}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [1280,390])await check(browser,width);}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
