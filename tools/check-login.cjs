'use strict';

// Exercise the actual login markup with simulated media and API responses only.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID,createHash}=require('node:crypto');

const root = path.join(__dirname, '..', 'public');
const tinyFakeImage='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZM0AAAAASUVORK5CYII=';
const tinyFakeChallenge={id:'1'.padStart(48,'0'),image:tinyFakeImage};
const assets = new Map([['/', 'index.html'], ['/space.css', 'space.css'], ['/motion.js', 'motion.js'],
  ['/together.js', 'together.js'], ['/lake.svg', 'lake.svg'], ['/album-glass.js', 'album-glass.js']]);
const files = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml'
};

async function check(browser, name, width, custom, noStyles = false) {
  const mobile = width < 500;
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 740 : 850 },
    isMobile: mobile, hasTouch: mobile, reducedMotion: mobile ? 'reduce' : 'no-preference',
  });
  page.setDefaultTimeout(9000);
  page.setDefaultNavigationTimeout(18000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let submissions = 0;
  await page.route('**/*', route => {
    const {pathname} = new URL(route.request().url());
    if (pathname === '/api/state') return route.fulfill({status:401, json:{}});
    if (pathname === '/api/login/challenge') return route.fulfill({json:tinyFakeChallenge});
    if (pathname === '/api/login') {
      submissions++;
      return route.fulfill({status:401, json:{error:'测试提示'}});
    }
    if (noStyles && pathname === '/space.css') return route.fulfill({status:401, json:{}});
    const file = custom && pathname === '/api/login-background' ? 'lake.svg' : assets.get(pathname);
    if (!file) return route.fulfill({status:404, json:{}});
    return route.fulfill({path:path.join(root, file), contentType:files[path.extname(file)]});
  });
  await page.goto('http://localhost/',{waitUntil:'domcontentloaded'});
  await page.locator('#login').waitFor();
  if (custom) await page.waitForSelector('#loginBackground img');
  const eye = page.locator('#togglePassword');
  const input = page.locator('#password');
  const bounds = async () => {
    const [box, icon, action, user] = await Promise.all([
      input.boundingBox(), eye.locator('svg').boundingBox(), eye.boundingBox(),
      page.locator('#username').boundingBox(),
    ]);
    assert.equal(box.width,user.width);
    assert.equal(box.height,user.height);
    assert.ok(action.width>=44 && action.height>=44);
    assert.ok(action.x+action.width<=box.x+box.width && action.y>=box.y &&
      action.y+action.height<=box.y+box.height);
    assert.ok(Math.abs(box.y+box.height/2-icon.y-icon.height/2)<0.6);
    assert.ok(Math.abs(box.x+box.width-icon.x-icon.width/2-24)<1);
    assert.equal(await eye.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
    assert.ok(await input.evaluate(el=>parseFloat(getComputedStyle(el).paddingRight)>=44));
    return box;
  };
  assert.equal(await input.getAttribute('type'),'password');
  const first = await bounds();
  await page.locator('#username').fill('synthetic-eye-check');
  await input.fill(randomUUID().repeat(2));
  await input.evaluate(el=>el.setSelectionRange(3,7));
  if (mobile) await eye.tap();
  else await eye.click();
  assert.equal(await input.getAttribute('type'),'text');
  assert.equal(await eye.getAttribute('aria-label'),'隐藏暗号');
  assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd]),[3,7]);
  assert.deepEqual(await bounds(),first);
  if (!mobile) assert.ok(await input.evaluate(el=>el===document.activeElement));
  await eye.focus();
  await page.keyboard.press('Space');
  assert.equal(await input.getAttribute('type'),'password');
  await page.keyboard.press('Enter');
  assert.equal(await input.getAttribute('type'),'text');
  await eye.evaluate(el=>{for(let i=0;i<10;i++)el.click()});
  assert.equal(submissions,0);
  assert.deepEqual(await bounds(),first);
  await page.locator('#loginMathAnswer').fill('11'); // Known synthetic answer, not image recognition.
  await input.press('Enter');
  await page.waitForSelector('#loginError:not(:empty)');
  assert.equal(submissions,1);
  assert.equal(await input.getAttribute('type'),'password');
  assert.equal(await eye.getAttribute('aria-label'),'显示暗号');
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS',name);
}

async function checkFirstPaint(browser, width) {
  const page = await browser.newPage({viewport: {width, height:800}});
  page.setDefaultTimeout(9000);
  page.setDefaultNavigationTimeout(18000);
  let status=401, broken=false, downloads=0;
  const errors=[];
  page.on('pageerror', error=>errors.push(error.message));
  await page.route('**/*', async route=>{
    const {pathname}=new URL(route.request().url());
    if (pathname==='/api/state') return route.fulfill({status,json:{settings:{},photos:[],anniversaries:[]}});
    if (pathname==='/api/login/challenge') return route.fulfill({json:tinyFakeChallenge});
    if (pathname==='/api/me') return route.fulfill({json:{role:'member'}});
    if (pathname==='/api/site-logo' || pathname==='/api/login-background') {
      downloads++;
      await new Promise(resolve=>setTimeout(resolve,pathname==='/api/site-logo'?240:80));
      return route.fulfill({contentType:'image/svg+xml',body:broken?'not an image':
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="90"><rect width="80" height="90" fill="#263544"/></svg>'});
    }
    const file=assets.get(pathname);
    if (!file) return route.fulfill({status:404,json:{}});
    return route.fulfill({path:path.join(root,file),contentType:files[path.extname(file)]});
  });
  await page.addInitScript(()=>{
    window.loginFrames=[];
    function monitor(){
      if (document.querySelector('#login')?.getClientRects().length) {
        window.loginFrames.push(['#loginLogo img','#loginBackground img'].every(key=>document.querySelector(key)?.naturalWidth>0));
      }
      if (window.loginFrames.length<100) requestAnimationFrame(monitor);
    }
    requestAnimationFrame(monitor);
  });
  await page.goto('http://localhost/',{waitUntil:'domcontentloaded'});
  for (let i=0; i<2; i++) {
    if (i) await page.reload({waitUntil:'commit'});
    await page.waitForFunction(()=>window.loginFrames?.length>0);
    assert.ok(await page.evaluate(()=>window.loginFrames.every(Boolean)),'A frame was visible before login artwork was ready');
    assert.equal(await page.locator('#loginLogo svg').count(),0);
    assert.equal(await page.locator('#login').evaluate(el=>getComputedStyle(el).backgroundImage),'none');
  }
  assert.equal(downloads,4);
  broken=true;
  await page.reload({waitUntil:'commit'});
  await page.locator('#username').waitFor();
  assert.equal(await page.locator('#loginBackground img,#loginLogo img').count(),0);
  assert.equal(await page.locator('#app').isVisible(),false);
  status=503;
  await page.reload({waitUntil:'commit'});
  await page.locator('#entryRetry').waitFor();
  assert.equal(await page.locator('#login').isVisible(),false);
  status=200;
  await page.locator('#entryRetry').click();
  await page.locator('#app').waitFor();
  await page.reload({waitUntil:'commit'});
  await page.locator('#app').waitFor();
  assert.equal(downloads,6);
  assert.deepEqual(await page.evaluate(()=>window.loginFrames),[]);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS first visible frame, reload, corrupt artwork and retry',width);
}


const deferred = () => {
  let release;
  const wait = new Promise(resolve => { release = resolve });
  return { wait, release };
};

const sweepSelector='#loginSweep';
const fixtureUsername='fixture-account',fixturePassword='fixture-only-secret';
const expectedIndex=process.argv.find(s=>s.startsWith('--expect-index='))?.split('=')[1]?.toLowerCase();
if(expectedIndex!==undefined)assert.match(expectedIndex,/^[0-9a-f]{64}$/);
async function gotoFixture(page,url){
  const response=await page.goto(url,{waitUntil:'domcontentloaded'});
  assert.equal(response.status(),200);
  if(expectedIndex)assert.equal(createHash('sha256').update(await response.body()).digest('hex'),expectedIndex,
    'Read the exact intended local HTTP release');
}
const preview=process.argv.includes('--preview');
const release=process.argv.includes('--legacy-static');
const authOnly=process.argv.includes('--auth-only');
const compact=process.argv.includes('--compact');
const candidate=process.argv.includes('--compact-candidate');
assert.ok(!candidate||(compact&&!preview&&!release),'Use just --compact --compact-candidate for local candidate bytes');
const candidateDir=path.join(__dirname,'..','frontend-react','dist-space-glass');
const candidateFiles=new Map([['/','check-compact-login.html'],['/space.css','check-compact-login.css'],['/album-glass.js','space-glass.js']]);
const exactCompactAssets=new Map([['/space.css','css'],['/album-glass.js','bundle']].map(([url,key])=>[url,process.argv.find(s=>s.startsWith('--expect-'+key+'='))?.split('=')[1]?.toLowerCase()]));
for(const value of exactCompactAssets.values())if(value!==undefined)assert.match(value,/^[0-9a-f]{64}$/);
assert.ok(!preview||!release,'Choose one HTTP surface');
const previewAssets=new Set(['space.css','motion.js','together.js','lake.svg','space-glass.js','login-action-style.css']
  .map(file=>'/classic-preview/assets/'+file));
async function watchLoginTransition(page) {
  await page.addInitScript(selector=>{
    const events=[],frames=[];
    window.__qaLoginSweep={events,frames};
    const track=()=>{
      const overlay=document.querySelector(selector);
      const login=document.getElementById('login'),app=document.getElementById('app'),secret=document.getElementById('password');
      if(!overlay||!login||!app)return;
      let running=false;
      function observe(){
        const active=!overlay.hidden;
        if(active===running)return;
        running=active;
        events.push({active,t:performance.now(),modal:document.getElementById('modal')?.open??false,
          secretCleared:!secret?.value,hash:location.hash});
      }
      // Watch only the real overlay's visibility. Observing unrelated DOM
      // changes and forcing layout at each mutation can itself miss frames.
      new MutationObserver(observe).observe(overlay,{attributes:true,attributeFilter:['hidden']});
      function frame(){
        observe();
        if(running&&frames.length<180){
          const rock=getComputedStyle(login),draw=getComputedStyle(overlay);
          frames.push({t:performance.now(),loginTurn:login.hasAttribute('data-login-turn'),
            loginMask:rock.maskImage,drawMask:draw.maskImage,background:draw.backgroundImage,
            radius:Number.parseFloat(rock.getPropertyValue('--login-wave-radius')),
            strength:Number(rock.getPropertyValue('--login-wave-alpha')),
            nonInteractive:{hidden:overlay.getAttribute('aria-hidden'),pointer:draw.pointerEvents,tab:overlay.tabIndex},
            appInert:app.inert,hiddenLogin:login.hidden,box:overlay.getBoundingClientRect().toJSON(),
            vw:innerWidth,vh:innerHeight});
        }
        requestAnimationFrame(frame);
      }
      observe();requestAnimationFrame(frame);
    };
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',track,{once:true});
    else track();
  },sweepSelector);
}
async function seeNoLoginTransition(page,label) {
  assert.equal(await page.locator(sweepSelector).isVisible(),false,label+' must not show the post-authentication overlay');
  assert.deepEqual(await page.evaluate(()=>window.__qaLoginSweep.events),[],label+' must not animate even for one frame');
}

async function assertDirectLoginOnly(page,stats,label){
  assert.equal(await page.locator('#modal,.captcha-tile,[data-captcha-index]').count(),0,
    label+' cannot leave the old interaction challenge reachable');
  assert.equal(stats.retiredVerify,0,label+' cannot call the removed verification endpoint');
  assert.equal(stats.invalidBodies,0,'Credential submission uses only the expected synthetic username/password fields');
}
async function knownFixtureImage(page,latest){
  await page.waitForFunction(src=>{
    const img=document.getElementById('loginMathImage'),answer=document.getElementById('loginMathAnswer');
    return img?.getAttribute('src')===src&&img.complete&&img.naturalWidth>0&&answer&&!answer.disabled;
  },latest.image);
}
async function getKnownMath(page,stats){
  const latest=stats.issued.at(-1);
  if(latest){await knownFixtureImage(page,latest);return latest;}
  await page.locator('#loginMathImage[src^="data:image/png;base64,"]').waitFor();
  const current=stats.issued.at(-1);
  assert.ok(current,'The browser must load the entirely synthetic challenge');
  await knownFixtureImage(page,current);
  return current;
}
async function checkMathFailure(browser,width,code){
  const mobile=width<500;
  const {page,entry,stats,gates,unexpected,errors}=await navigationFixture(browser,width,false,
    {expiredFirst:code==='expired',reduced:true});
  try{
    await watchLoginTransition(page);
    const url=entry('fixture=math-failure','#profile');
    await gotoFixture(page,url);
    const first=await fillSyntheticCredentials(page,stats);
    const secret=page.locator('#password'),answer=page.locator('#loginMathAnswer'),button=page.locator('#loginBtn');
    const next=page.waitForRequest(req=>new URL(req.url()).pathname.endsWith('/api/login/challenge')).catch(e=>e);
    if(code==='wrong')await answer.fill(String(Number(first.answer)+1));
    gates.credentials.release();
    if(mobile)await button.tap();else await answer.press('Enter');
    const seen=await next;if(seen instanceof Error)throw seen;
    await page.waitForFunction(old=>{
      const image=document.getElementById('loginMathImage'),src=image?.getAttribute('src');
      return src?.startsWith('data:image/png;base64,')&&src!==old&&image.naturalWidth>0;
    },first.image);
    const second=await getKnownMath(page,stats);
    assert.notEqual(second.id,first.id,'A consumed bad or expired challenge must be replaced');
    assert.equal(stats.mathRejects[0],code);
    assert.equal(stats.attempts,1,'A new image never silently resubmits the login request');
    assert.equal(await answer.inputValue(),'','Clear the answer to the previous image');
    assert.equal(await secret.inputValue(),fixturePassword,'Replacing an image does not erase the still-unsent password draft');
    assert.equal(page.url(),url);
    assert.equal(await page.locator('#login').isVisible(),true);
    assert.equal(await page.locator('#app').isVisible(),false);
    assert.equal(stats.authenticated,false);
    assert.deepEqual(stats.privateReads,{state:0,me:0});
    await seeNoLoginTransition(page,'Rejected synthetic arithmetic response');
    gates.state.release();gates.me.release();
    await answer.fill(second.answer); // Already known fixture value; no image was read or solved.
    if(mobile)await button.tap();else await secret.press('Enter');
    await page.waitForURL(new URL(url).origin+'/');
    await page.locator('#app').waitFor();
    await page.waitForFunction(()=>document.activeElement.id==='siteSubtitle');
    await seeNoLoginTransition(page,'Reduced motion on successful retry');
    assert.deepEqual(stats.attemptIds,[first.id,second.id]);
    assert.equal(stats.attempts,2);
    await assertDirectLoginOnly(page,stats,'Synthetic arithmetic retry');
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('PASS synthetic math',code,'changes only the image; explicit fresh answer signs in',width);
  }finally{
    Object.values(gates).forEach(gate=>gate.release());
    await page.close();
  }
}

async function checkMathRefresh(browser){
  const {page,entry,stats,gates,unexpected,errors}=await navigationFixture(browser,390,false,{reduced:true,holdRefresh:true});
  try{
    await watchLoginTransition(page);
    const url=entry('fixture=math-manual','#memories');await gotoFixture(page,url);
    const first=await fillSyntheticCredentials(page,stats);
    const button=page.locator('#loginMathRefresh'),answer=page.locator('#loginMathAnswer');
    assert.equal(await button.evaluate(el=>el instanceof HTMLButtonElement&&el.type==='button'),true);
    const pending=page.waitForRequest(req=>new URL(req.url()).pathname.endsWith('/api/login/challenge')).catch(e=>e);
    await button.tap();
    const seen=await pending;if(seen instanceof Error)throw seen;
    const submit=await page.locator('#loginBtn').boundingBox();
    await page.touchscreen.tap(submit.x+submit.width/2,submit.y+submit.height/2);
    assert.equal(stats.attempts,0,'Refreshing a challenge blocks reusing its old answer');
    gates.refresh.release();
    await page.waitForFunction(old=>{
      const image=document.getElementById('loginMathImage'),src=image?.getAttribute('src');
      return src?.startsWith('data:image/png;base64,')&&src!==old&&image.naturalWidth>0;
    },first.image);
    const second=await getKnownMath(page,stats);
    assert.notEqual(first.id,second.id);
    assert.equal(await answer.inputValue(),'');
    assert.equal(await page.locator('#password').inputValue(),fixturePassword);
    assert.equal(stats.attempts,0,'Changing an image is not credential submission');
    assert.equal(stats.authenticated,false);
    assert.equal(page.url(),url);
    assert.equal(await page.locator('#app').isVisible(),false);
    await seeNoLoginTransition(page,'Manual synthetic image refresh');
    await assertDirectLoginOnly(page,stats,'Manual image refresh');
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('PASS manual synthetic arithmetic image refresh does not submit or clear credentials');
  }finally{
    Object.values(gates).forEach(gate=>gate.release());
    await page.close();
  }
}

async function checkFailedPrivateRead(browser,failing) {
  const width=1280;
  const {page,entry,stats,errors,unexpected,gates}=await navigationFixture(browser,width,false,{failing});
  try{
    await watchLoginTransition(page);
    const url=entry('fixture=private-read','#memories');
    await gotoFixture(page,url);
    await fillSyntheticCredentials(page,stats);
    gates.credentials.release();gates.state.release();gates.me.release();
    await page.locator('#password').press('Enter');
    await page.locator('#loginError:not(:empty)').waitFor();
    assert.equal(stats.authenticated,true,'Only the synthetic credentials succeeded; the required private read was withheld');
    assert.ok(stats.privateReads[failing]>=1,'The browser actually tried the failing private endpoint: '+failing);
    assert.equal(page.url(),url);
    assert.equal(await page.locator('#app').isVisible(),false);
    assert.equal(await page.locator('#login').isVisible(),true);
    await seeNoLoginTransition(page,'Private '+failing+' was rejected');
    assert.equal(stats.attempts,1);
    await assertDirectLoginOnly(page,stats,'Private-read rejection');
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS a rejected private read blocks the sweep and home after simulated credentials',failing);
  }finally{
    Object.values(gates).forEach(gate=>gate.release());
    await page.close();
  }
}

async function checkCredentialRejection(browser,width,status){
  const {page,entry,stats,errors,unexpected,gates}=await navigationFixture(browser,width,false,{firstFailure:status,alwaysReject:true});
  try{
    await watchLoginTransition(page);
    const url=entry('fixture=denied','#profile');
    await gotoFixture(page,url);
    const login=page.locator('#login'),app=page.locator('#app'),button=page.locator('#loginBtn'),secret=page.locator('#password');
    await fillSyntheticCredentials(page,stats);
    const oldLength=await page.evaluate(()=>history.length);
    const act=width<500?()=>button.tap():()=>secret.press('Enter');
    const error=page.locator('#loginError');
    await act();
    await page.waitForFunction(()=>document.querySelector('#loginActionSlot').hasAttribute('data-login-busy'));
    if(width<500){
      const b=await button.boundingBox();await page.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);
    }else{
      await secret.press('Enter');
      await secret.press('Enter');
    }
    gates.credentials.release();
    if(status===200)await page.locator('#loginError:not(:empty)').waitFor();
    else await error.filter({hasText:status===429?'Fixture rate limited':'Fixture login rejected'}).waitFor();
    await page.waitForFunction(()=>!document.querySelector('#loginActionSlot').hasAttribute('data-login-busy'));
    assert.equal(stats.attempts,1,'Pending or denied credentials cannot schedule duplicate submissions');
    if(status===429){
      // Wait one real event turn before deliberately trying once more. The
      // server's fake 429 remains authoritative, not a retry or an auth signal.
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(stats.attempts,1,'Rate limiting cannot trigger an automatic retry');
      const current=await getKnownMath(page,stats);
      await page.locator('#loginMathAnswer').fill(current.answer);
      await act();
      await page.waitForFunction(()=>document.querySelector('#loginError').textContent==='Fixture rate limited');
      assert.equal(stats.attempts,2,'A distinct manual activation makes one additional request');
    }
    assert.equal(stats.authenticated,false);
    assert.deepEqual(stats.privateReads,{state:0,me:0},'Denied credentials cannot start private authorisation reads');
    assert.deepEqual(stats.deniedReads,{state:1,me:0},'Only the one pre-login session probe is allowed; denial does not start more reads');
    assert.equal(page.url(),url);
    assert.equal(await page.evaluate(()=>history.length),oldLength);
    assert.equal(await login.isVisible(),true);
    assert.equal(await app.isVisible(),false);
    assert.equal(await secret.getAttribute('type'),'password');
    await seeNoLoginTransition(page,'Failed or rate-limited sign-in');
    await assertDirectLoginOnly(page,stats,'Failed or rate-limited sign-in');
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS failure and rate limits never enter, animate, retry automatically, or read private state',width,status);
  }finally{
    Object.values(gates).forEach(gate=>gate.release());
    await page.close();
  }
}

async function checkSweepFrames(page,expectMotion){
  if(!expectMotion){await seeNoLoginTransition(page,'Accessibility or mask fallback');return;}
  const {events,frames}=await page.evaluate(()=>window.__qaLoginSweep);
  assert.deepEqual(events.map(e=>e.active),[true,false],'A successful session starts one precise post-verification sequence and removes it');
  assert.ok(events[0].secretCleared&&!events[0].modal,'The sweep starts only after clearing the secret with no challenge panel');
  if(authOnly){
    assert.ok(frames.every(f=>f.appInert&&f.nonInteractive.hidden==='true'&&f.nonInteractive.pointer==='none'));
    console.log('PASS sweep post-authorisation lifetime and inert focus guard; frame-cadence check excluded',frames.length);
    return;
  }
  assert.ok(frames.length>=4,'A motion sequence needs visible intervening frames: '+frames.length);
  const mid=frames.filter(f=>f.loginTurn);
  assert.ok(mid.length>=3,'Multiple live login frames must show the transition state');
  assert.ok(mid.every(f=>f.box.width>=f.vw-2&&f.box.height>=f.vh-2),'The transition covers the whole viewport');
  assert.ok(mid.every(f=>f.nonInteractive.hidden==='true'&&f.nonInteractive.pointer==='none'&&f.nonInteractive.tab<0),
    'The effect is decorative; it cannot intercept focus, pointer, or assistive technology');
  assert.ok(mid.every(f=>f.appInert),'Home cannot receive stray mouse or keyboard input until the sweep ends');
  const radii=mid.filter(f=>Number.isFinite(f.radius)).map(f=>f.radius);
  assert.ok(radii.some(r=>r<0)&&Math.max(...radii)>Math.min(mid[0].vw,mid[0].vh)*.5,
    'The live circular front grows across the viewport from the actual CTA');
  const shapes=new Set(mid.map(f=>[f.loginMask,f.drawMask,f.background].join('/')));
  assert.ok(shapes.size>=3&&mid.some(f=>/radial-gradient/.test(f.loginMask+'/'+f.drawMask+'/'+f.background)),
    'Read three distinct real painted circular-mask frames, not just a CSS class: '+JSON.stringify(mid.slice(0,3)));
}

async function navigationFixture(browser, width, restored = false, config = {}) {
  const mobile = width < 500;
  const page = await browser.newPage({
    viewport: {width, height: config.height??(mobile ? 740 : 850)},
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: (config.reduced ?? mobile) ? 'reduce' : 'no-preference',
    forcedColors:config.forced ? 'active' : 'none',
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(7000);
  const origin = preview ? 'http://glass-preview.localhost:3012' : (release||candidate) ? 'http://localhost:3010' : 'http://localhost';
  const entry=(query='',hash='')=>origin+(preview?'/classic-preview/?glass=login'+(query?'&'+query:''):'/'+(query?'?'+query:''))+hash;
  const user={id:'fixture-user',username:fixtureUsername,displayName:'Fixture Account',role:'user'};
  const stats={authenticated:restored,attempts:0,retiredVerify:0,invalidBodies:0,privateReads:{state:0,me:0},deniedReads:{state:0,me:0},issued:[],attemptIds:[],mathRejects:[]};
  // These test images contain colored blocks, not an arithmetic question.
  // The answer is provided by the fixture below, never read off an image.
  const colorBlocks=await page.evaluate(()=>['#70275c','#41757b','#ce6524','#537230'].map((color,i)=>{
    const img=document.createElement('canvas');img.width=40+i;img.height=24;
    const c=img.getContext('2d');c.fillStyle=color;c.fillRect(0,0,img.width,img.height);return img.toDataURL();
  }));
  const gates={credentials:deferred(),state:deferred(),me:deferred(),refresh:deferred()};
  if(restored)Object.values(gates).forEach(gate=>gate.release());
  if(config.unsupported)await page.addInitScript(()=>{
    const supports=CSS.supports.bind(CSS);
    CSS.supports=(...args)=>args.some(x=>typeof x==='string'&&/mask-image/i.test(x))?false:supports(...args);
  });
  const errors = [], unexpected = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const req=route.request(),u=new URL(req.url()),actual=u.pathname;
    const pathname=preview?actual.replace(/^\/classic-preview(?=\/api\/)/,''):actual;
    if (u.origin !== origin) {
      unexpected.push(u.origin + u.pathname);
      return route.abort();
    }
    if(candidate&&req.method()==='GET'&&candidateFiles.has(actual)){
      const file=candidateFiles.get(actual),body=fs.readFileSync(path.join(candidateDir,file));
      const expected=exactCompactAssets.get(actual);
      if(expected)assert.equal(createHash('sha256').update(body).digest('hex'),expected,'Candidate '+actual+' must match');
      return route.fulfill({body,contentType:files[path.extname(file)]});
    }
    if(req.method()==='GET'&&release&&exactCompactAssets.get(actual)){
      const response=await route.fetch({maxRedirects:0});
      const body=await response.body();
      const digest=createHash('sha256').update(body).digest('hex');
      if(response.status()!==200||digest!==exactCompactAssets.get(actual)){
        unexpected.push('Static release mismatch for '+actual+': '+response.status()+' '+digest);
        return route.abort();
      }
      return route.fulfill({response,body});
    }
    if(req.method()==='GET'&&((preview&&(actual==='/classic-preview/'||previewAssets.has(actual)))||
      (release&&assets.has(actual))))return route.continue();
    if(req.method()==='GET'&&(pathname==='/api/state'||pathname==='/api/me')){
      const kind=pathname.split('/').at(-1);
      if(!stats.authenticated){stats.deniedReads[kind]++;return route.fulfill({status:401,json:{}});}
      stats.privateReads[kind]++;
      await gates[kind].wait;
      if(config.failing===kind)return route.fulfill({status:kind==='state'?401:503,json:{error:'Fixture private read rejected'}});
      return route.fulfill({json:kind==='state'?{settings:{},photos:[],anniversaries:[]}:user});
    }
    if(pathname==='/api/login/challenge'&&req.method()==='GET'){
      const sequence=stats.issued.length+1;
      const token={id:sequence.toString(16).padStart(48,'0'),answer:String(10+sequence),image:colorBlocks[(sequence-1)%colorBlocks.length]};
      stats.issued.push(token);
      if(config.holdRefresh&&sequence===2)await gates.refresh.wait;
      return route.fulfill({json:{id:token.id,image:token.image}});
    }
    if(pathname==='/api/login'&&req.method()==='POST'){
      const payload=req.postDataJSON();
      stats.attempts++;
      const current=stats.issued.at(-1);
      if(!payload||Object.keys(payload).length!==4||payload.username!==fixtureUsername||payload.password!==fixturePassword||
          !current||payload.challengeId!==current.id||!/^[0-9]+$/.test(String(payload.answer))){
        stats.invalidBodies++;return route.fulfill({status:400,json:{error:'Unexpected synthetic credential shape'}});
      }
      stats.attemptIds.push(current.id);
      if(stats.attempts===1)await gates.credentials.wait;
      const arithmetic=config.expiredFirst&&stats.attempts===1?'expired':String(payload.answer)!==current.answer?'wrong':null;
      if(arithmetic){
        stats.mathRejects.push(arithmetic);
        return route.fulfill({status:arithmetic==='expired'?409:400,
          json:{code:'login-math-'+arithmetic,error:config.compactErrors ?
            (arithmetic==='wrong'?'算式答案不对，已准备新题。':'数字题已过期，请答新题。') : 'Fixture math '+arithmetic}});
      }
      if(config.firstFailure&&(stats.attempts===1||config.alwaysReject)){
        const status=config.firstFailure;
        if(status===200)return route.fulfill({json:{ok:false,error:'Fixture is not authenticated'}});
        return route.fulfill({status,headers:status===429?{'Retry-After':'120'}:undefined,
          json:{error:status===429?'Fixture rate limited':config.compactErrors?'账号或暗号不正确':'Fixture login rejected'}});
      }
      stats.authenticated=true;
      return route.fulfill({json:{ok:true}});
    }
    if(pathname==='/api/login/verify'){
      stats.retiredVerify++;
      return route.fulfill({status:410,json:{error:'The old verification route is not used by this synthetic fixture'}});
    }
    if (stats.authenticated && pathname === '/api/profile') {
      return route.fulfill({json:user});
    }
    if (stats.authenticated && pathname === '/api/together') {
      return route.fulfill({json:{
        me:{...user,name:user.displayName}, pair:null, partner:null, pairEligibility:'unpaired',
        incoming:[], outgoing:null, cityCount:0, sign:null, otherSign:null, mutual:false, enabled:false,
      }});
    }
    const file=assets.get(pathname);
    if(!file||release)return route.fulfill({status:404,json:{}}); // Never forward an API, unmatched request, or non-GET.
    return route.fulfill({path:path.join(root,file),contentType:files[path.extname(file)]});
  });
  await page.context().routeWebSocket('**/*',socket=>{unexpected.push('websocket');return socket.close();});
  return {page,origin,entry,stats,errors,unexpected,gates};
}

async function fillSyntheticCredentials(page,stats){
  await page.locator('#login').waitFor({state:'visible'});
  await page.locator('#username').fill(fixtureUsername);
  await page.locator('#password').fill(fixturePassword);
  const math=await getKnownMath(page,stats);
  await page.locator('#loginMathAnswer').fill(math.answer);
  return math;
}

async function checkNewLoginNavigation(browser,width,config={}) {
  const {page,origin,entry,stats,errors,unexpected,gates}=await navigationFixture(browser,width,false,config);
  try{
    await watchLoginTransition(page);
    const mobile=width<500,oldHash=mobile?'#profile':'#memories';
    const oldUrl=entry('fixture=old-session',oldHash);
    await gotoFixture(page,oldUrl);
    const login=page.locator('#login'),app=page.locator('#app'),submit=page.locator('#loginBtn'),password=page.locator('#password');
    await login.waitFor({state:'visible'});
    const enhanced=!(config.reduced??mobile)&&!config.forced;
    if(enhanced)await page.locator('button#loginBtn[data-official-login-action]').waitFor({timeout:18000});
    else assert.equal(await page.locator('button#loginBtn[data-official-login-action]').count(),0,
      'Reduced and forced colors keep the single original native button');
    assert.equal(await login.getByRole('button',{name:/打开我们的空间/}).count(),1);
    assert.equal(await page.locator('#loginActionSlot button').count(),1);
    const target=await submit.boundingBox();
    assert.ok(target.width>=44&&target.height>=44,'The one sign-in button preserves a 44px minimum target');
    await fillSyntheticCredentials(page,stats);
    const mathLayout=await page.evaluate(()=>({viewport:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,
      regions:['loginMathImage','loginMathAnswer','loginMathRefresh','loginBtn'].map(key=>{
        const r=document.getElementById(key).getBoundingClientRect();return {key,left:r.left,right:r.right,w:r.width,h:r.height};
      })}));
    assert.ok(mathLayout.overflow<=1&&mathLayout.regions.every(r=>r.left>=-1&&r.right<=mathLayout.viewport+1&&r.w>20&&r.h>16),
      'The same-page arithmetic image, answer, refresh and CTA fit the actual viewport: '+JSON.stringify(mathLayout));
    assert.equal(await login.getByRole('textbox',{name:'算式答案'}).count(),1);
    const oldLength=await page.evaluate(()=>history.length);
    const notEntered=async (label,credentialAccepted=false)=>{
      assert.equal(page.url(),oldUrl,label+' cannot rewrite the incoming route');
      assert.equal(await page.evaluate(()=>history.length),oldLength,label+' cannot change history');
      assert.equal(stats.authenticated,credentialAccepted);
      assert.equal(await app.isVisible(),false,label+' cannot show the private space');
      await seeNoLoginTransition(page,label);
      await assertDirectLoginOnly(page,stats,label);
    };

    if(mobile)await submit.tap();
    else if(config.mouse)await submit.click();
    else await password.press('Enter');
    await page.waitForFunction(()=>document.querySelector('#loginActionSlot').hasAttribute('data-login-busy'));
    if(mobile){
      const r=await submit.boundingBox();await page.touchscreen.tap(r.x+r.width/2,r.y+r.height/2);
    }else{
      // Genuine keyboard repeat on the original password control plus the
      // one visible native submit action have a shared in-flight latch.
      await password.press('Enter');
      await password.press('Enter');
      const r=await submit.boundingBox();await page.mouse.click(r.x+r.width/2,r.y+r.height/2);
    }
    await notEntered('Pending credential request');
    assert.equal(stats.attempts,1,'Do not send another credential request while submitting');
    assert.deepEqual(stats.privateReads,{state:0,me:0},'Still no authorised data reads while credentials are pending');
    assert.deepEqual(stats.deniedReads,{state:1,me:0},'Do not start a private read early: the original session probe is already done');
    const observed=async read=>{const result=await read;if(result instanceof Error)throw result;};
    const awaitRead=kind=>page.waitForRequest(req=>new URL(req.url()).pathname.endsWith('/api/'+kind)).catch(error=>error);
    const privateState=awaitRead('state'),privateMe=awaitRead('me');
    gates.credentials.release();
    await observed(privateState);
    await notEntered('Authenticated private state is pending',true);
    gates.state.release();
    await observed(privateMe);
    await notEntered('Authenticated account is pending',true);
    if(!mobile){
      await password.press('Enter');
      assert.equal(stats.attempts,1,'Credentials are still guarded while either authorised read is pending');
    }
    gates.me.release();
    await page.waitForURL(origin+'/');
    await app.waitFor();
    await page.waitForFunction(()=>document.activeElement.id==='siteSubtitle');
    assert.equal(await login.isVisible(),false);
    assert.equal(await password.inputValue(),'','Clear the secret after the simulated session succeeds');
    assert.equal(await page.locator('#profile').isVisible(),false);
    assert.equal(await page.locator('#overview').isVisible(),true);
    assert.equal(await page.evaluate(()=>scrollY),0);
    await page.locator(sweepSelector).waitFor({state:'hidden'});
    await checkSweepFrames(page,!(config.reduced??mobile)&&!config.forced&&!config.unsupported);
    assert.equal(await page.evaluate(()=>history.length),oldLength,'Login must replace the route, not append an intermediate step');
    assert.equal(stats.attempts,1,'One valid credential and synthetic answer POST; no second verification POST');
    assert.equal(stats.attemptIds.length,1);assert.equal(stats.mathRejects.length,0);
    assert.ok(stats.privateReads.state>0&&stats.privateReads.me>0);
    await assertDirectLoginOnly(page,stats,'Direct successful sign-in');
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS same-page synthetic math + credentials, both protected reads, one POST, no second modal and fresh homepage',width,oldHash,JSON.stringify(config));
  }finally{
    Object.values(gates).forEach(gate=>gate.release());
    await page.close();
  }
}

async function checkRestoredNavigation(browser, width, hash) {
  const {page,entry,stats,errors,unexpected} = await navigationFixture(browser,width,true);
  try {
    await watchLoginTransition(page);
    const url = entry('',hash);
    await gotoFixture(page,url);
    await page.locator('#app').waitFor({state:'visible'});
    assert.equal(await page.locator('#login').isVisible(),false);
    if (hash === '#profile') {
      await page.locator('#profileGrid').waitFor({state:'visible'});
      assert.equal(await page.evaluate(() => document.activeElement.id),'profileTitle');
    } else {
      await page.waitForFunction(() => {
        const target = document.querySelector('#memories');
        const rect = target?.getBoundingClientRect();
        return scrollY>0 && rect?.top<innerHeight && rect?.bottom>0;
      });
    }
    assert.equal(page.url(),url,'restoring a signed-in session must preserve the requested deep link');
    assert.equal(stats.attempts,0);
    await assertDirectLoginOnly(page,stats,'Restoring a session');
    assert.deepEqual(unexpected,[]);
    await seeNoLoginTransition(page,'Restored session');
    assert.deepEqual(errors,[]);
    console.log('PASS restored session opens requested deep link',width,hash);
  } finally { await page.close(); }
}


const credentialRejected='账号或暗号不正确',mathRejected='算式答案不对，已准备新题。';

async function checkCompactMath(browser,width,mode={}){
  const mobile=width<500, enhanced=!mode.reduced&&!mode.forced;
  const {page,entry,stats,gates,unexpected,errors}=await navigationFixture(browser,width,false,{
    reduced:false,...mode,height:width===320?615:undefined,compactErrors:true,holdRefresh:true,firstFailure:401,alwaysReject:true,
  });
  // Capture actual layout boxes, not text widths or the deliberately small
  // horizontal input shake. The surrounding card and CTA must not move.
  const readGeometry=()=>page.evaluate(()=>{
    const get=id=>{const el=document.querySelector(id),r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
    const action=document.getElementById('loginBtn'), parent=action.offsetParent.getBoundingClientRect();
    return {
      card:get('#login > .box'),math:get('#loginMath'),question:get('.login-math-question'),
      refresh:get('#loginMathRefresh'),action:[parent.left+action.offsetLeft,parent.top+action.offsetTop,action.offsetWidth,action.offsetHeight],
      button:get('#loginActionSlot'),scroll:[scrollX,scrollY],viewport:[innerWidth,innerHeight],
      overflow:document.documentElement.scrollWidth-innerWidth,
    };
  });
  const assertGeometry=(baseline,actual,step)=>{
    for(const key of ['card','math','question','refresh','action','button','scroll'])
      for(const [axis,value] of actual[key].entries())
        assert.ok(Math.abs(value-baseline[key][axis])<=1,
          width+' '+step+' '+key+'['+axis+'] shifted '+baseline[key][axis]+' → '+value);
    assert.ok(actual.overflow<=1,width+' must have no horizontal viewport overflow');
    for(const key of ['card','math','question','refresh','action','button']){
      const [x,y,w,h]=actual[key];
      assert.ok(x>=-1&&y>=-1&&x+w<=actual.viewport[0]+1&&y+h<=actual.viewport[1]+1,
        width+' '+key+' is not wholly visible: '+JSON.stringify(actual));
    }
  };
  try{
    await watchLoginTransition(page);
    const url=entry('fixture=compact','#profile');
    await gotoFixture(page,url);
    const login=page.locator('#login'),answer=page.locator('#loginMathAnswer'),secret=page.locator('#password');
    const action=page.locator('#loginBtn'),refresh=page.locator('#loginMathRefresh'),error=page.locator('#loginError');
    const original=await fillSyntheticCredentials(page,stats);
    if(enhanced)await page.locator('#loginBtn[data-official-login-action]').waitFor({timeout:18000});
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    const baseline=await readGeometry();
    assertGeometry(baseline,baseline,'normal');
    assert.ok(baseline.refresh[2]>=43.9&&baseline.refresh[3]>=43.9&&baseline.action[3]>=43.9,'Preserve both 44px hits');
    assert.equal(await login.getByRole('button',{name:'换一题',exact:true}).count(),1);
    assert.equal(await refresh.innerText(),'','Visible refresh control uses only a vector icon');
    assert.equal(await refresh.locator('svg[aria-hidden="true"]').count(),1);
    assert.equal(await refresh.evaluate(e=>e instanceof HTMLButtonElement&&e.type==='button'),true);
    assert.equal(await answer.getAttribute('inputmode'),'numeric');
    assert.equal(await login.getByRole('textbox',{name:'算式答案',exact:true}).count(),1);

    // Exercise all genuine modalities; the hover-less widths cannot rely on
    // scrolling or programmatic handler invocation to deliver the action.
    if(width===1280)await refresh.click();
    else if(width===344||mode.forced)await refresh.press('Space');
    else await refresh.tap();
    await page.waitForFunction(()=>document.getElementById('loginMath').getAttribute('aria-busy')==='true');
    assertGeometry(baseline,await readGeometry(),'pending question');
    assert.equal(await answer.isDisabled(),true);
    assert.equal(stats.attempts,0,'Refreshing does not submit credentials');
    gates.refresh.release();
    await page.waitForFunction(old=>{const img=document.getElementById('loginMathImage');return img.src.startsWith('data:image/png;')&&img.src!==old},original.image);
    const replacement=await getKnownMath(page,stats);
    assert.notEqual(replacement.id,original.id);
    await page.waitForFunction(()=>document.activeElement.id==='loginMathAnswer');
    assert.equal(await answer.inputValue(),'');
    assert.equal(await secret.inputValue(),fixturePassword);
    assertGeometry(baseline,await readGeometry(),'new question');

    async function expectError(message,anchor){
      await page.waitForFunction(message=>document.getElementById('loginError').textContent===message,message);
      assert.equal(await error.getAttribute('aria-live'),'polite');
      assert.equal(await error.getAttribute('data-login-error-anchor'),anchor);
      const target=page.locator('#'+anchor);
      assert.equal(await target.getAttribute('aria-invalid'),'true');
      assert.ok((await target.getAttribute('aria-describedby')).split(/\s+/).includes('loginError'));
      if(enhanced){
        const host=page.locator('[data-official-login-error-host][aria-hidden="true"][inert]');
        const pill=host.locator('.login-official-error-pill').filter({hasText:message}).first();
        await pill.waitFor();
        await login.locator('#loginError[data-login-error-enhanced]').waitFor();
        // The upstream spring deliberately starts below the final position.
        // Measure its stable, actually painted pill, not a race at its first frame.
        await pill.evaluate(el=>new Promise(resolve=>{
          const start=performance.now();const read=()=>{
            const running=el.getAnimations({subtree:true}).some(a=>a.playState==='running'||a.pending);
            if((!running&&performance.now()-start>=70)||performance.now()-start>=700)resolve();
            else requestAnimationFrame(read);
          };requestAnimationFrame(read);
        }));
        const details=await pill.evaluate(el=>{
          const r=el.getBoundingClientRect(),button=document.getElementById('loginBtn').getBoundingClientRect(),
            target=document.getElementById(document.getElementById('loginError').dataset.loginErrorAnchor),
            host=el.closest('[data-official-login-error-host]'), view=window.visualViewport;
          const center=(button.top+button.bottom)/2;
          const used=el.textContent;
          return {bounds:r.toJSON(),center,hasOverlap:r.left<button.right&&r.right>button.left&&r.top<center+8&&r.bottom>center-8,
            top:view?.offsetTop||0,bottom:(view?.offsetTop||0)+(view?.height||innerHeight),left:view?.offsetLeft||0,
            right:(view?.offsetLeft||0)+(view?.width||innerWidth),target:target.getBoundingClientRect().toJSON(),
            aria:host.hasAttribute('aria-hidden')&&host.inert,passive:getComputedStyle(host).pointerEvents==='none',
            duration:Math.max(0,...el.getAnimations({subtree:true}).map(a=>a.effect.getComputedTiming().duration)),
            used};
        });
        const b=details.bounds;
        assert.ok(details.aria&&details.passive&&details.used===message);
        assert.ok(b.width>70&&b.height>20&&b.left>=details.left&&b.right<=details.right+1&&
          b.top>=details.top&&b.bottom<=details.bottom+1,
          width+' enhanced error meets visual viewport: '+JSON.stringify(details));
        assert.equal(details.hasOverlap,false,width+' error must not cover the sign-in label: '+JSON.stringify(details));
        assert.ok(Math.min(Math.abs(b.top-details.target.bottom),Math.abs(b.bottom-details.target.top))<=80,
          width+' error must stay near the rejected field: '+JSON.stringify(details));
      }else{
        assert.equal(await page.locator('[data-official-login-error-host]').count(),0,'Accessibility fallback has no duplicate decorated pill');
        const visible=await error.evaluate(el=>{const r=el.getBoundingClientRect();return getComputedStyle(el).position==='absolute'&&r.width>60&&r.height>20;});
        assert.equal(visible,true,'Fallback message remains visible out of layout flow');
      }
      assertGeometry(baseline,await readGeometry(),'rejected '+anchor);
    }

    await answer.fill(String(Number(replacement.answer)+1));
    gates.credentials.release();
    if(width===1280)await action.click();
    else if(width===344||mode.forced)await answer.press('Enter');
    else await action.tap();
    await expectError(mathRejected,'loginMathAnswer');
    await page.waitForFunction(old=>{const image=document.getElementById('loginMathImage');return image.src.startsWith('data:image/png;')&&image.src!==old},replacement.image);
    const renewal=await getKnownMath(page,stats);
    assert.notEqual(renewal.id,replacement.id);
    await page.waitForFunction(()=>document.activeElement.id==='loginMathAnswer');
    assert.equal(await answer.inputValue(),'');
    await answer.fill(renewal.answer);
    assert.equal(await answer.getAttribute('aria-invalid'),null,'Editing the invalid answer clears its error association');
    assert.equal(await error.textContent(),'');
    assertGeometry(baseline,await readGeometry(),'corrected answer');
    if(width===1280)await secret.press('Enter');
    else await action.tap();
    await expectError(credentialRejected,'password');
    await page.waitForFunction(old=>{const image=document.getElementById('loginMathImage');return image.src.startsWith('data:image/png;')&&image.src!==old},renewal.image);
    const credentialRenewal=await getKnownMath(page,stats);
    assert.notEqual(credentialRenewal.id,renewal.id);
    await page.waitForFunction(()=>document.activeElement.id==='password');
    assert.equal(await secret.inputValue(),fixturePassword,'Rejecting credentials keeps the user’s draft for correction');
    await secret.fill(fixturePassword+'-edit');
    assert.equal(await secret.getAttribute('aria-invalid'),null);
    assert.equal(await error.textContent(),'');
    assertGeometry(baseline,await readGeometry(),'corrected password');
    assert.equal(page.url(),url);
    assert.equal(stats.attempts,2);
    assert.equal(stats.authenticated,false);
    assert.deepEqual(stats.privateReads,{state:0,me:0});
    await seeNoLoginTransition(page,'Compact login errors');
    await assertDirectLoginOnly(page,stats,'Compact login');
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('PASS compact arithmetic sizes',width,baseline.viewport[1],JSON.stringify(mode),
      JSON.stringify(Object.fromEntries(['card','math','refresh','action'].map(k=>[k,baseline[k]]))),
      'zero layout drift, known fake answers only, native focus, password and arithmetic errors without sign-in');
  }finally{
    Object.values(gates).forEach(gate=>gate.release());await page.close();
  }
}


const altchaRun=process.argv.includes('--altcha'),altchaStaged=process.argv.includes('--altcha-staged'),qaOrigin='http://localhost:3010';
const aa=name=>process.argv.find(a=>a.startsWith('--'+name+'='))?.split('=')[1];
const qaAssets=new Map([
 ['/',['index.html','check-altcha-html.html','index']],['/space.css',['space.css','check-altcha-css.css','css']],
 ['/motion.js',['motion.js',null,'motion']],['/together.js',['together.js',null,'together']],['/diary.js',['diary.js',null,null]],
 ['/album-glass.js',['album-glass.js','check-altcha-glass.js','bundle']],['/lake.svg',['lake.svg',null,null]],
 ['/login-altcha.js',['login-altcha.js','check-altcha-verifier.js','adapter']],
 ['/altcha-local.js',['altcha-local.js','check-altcha-widget.js','official']],
]);
async function qaStatic(){
 const map=new Map();
 for(const [u,[disk,stage,key]] of qaAssets){
   const staged=altchaStaged&&stage;
   // Exact public assets only; every API, including the challenge, is always browser-local.
   const res=((release||altchaStaged)&&(!staged||!['/login-altcha.js','/altcha-local.js'].includes(u)))?
     await fetch(qaOrigin+u,{redirect:'error',signal:AbortSignal.timeout(8000)}):null;
   if(res)assert.equal(res.status,200,u);
   const body=staged?fs.readFileSync(path.join(candidateDir,stage)):res?Buffer.from(await res.arrayBuffer()):fs.readFileSync(path.join(root,disk));
   const sha=createHash('sha256').update(body).digest('hex'),want=key&&aa('expect-'+key);
   if(want)assert.equal(sha,want.toLowerCase(),u+' byte lock');
   const headers={'content-type':files[path.extname(disk)]};
   if(res?.headers.has('content-security-policy'))headers['content-security-policy']=res.headers.get('content-security-policy');
   map.set(u,{body,headers});if(key)console.log(staged?'Staged static':'Workspace/public static',u,sha);
 }
 return map;
}
const qaFakeWidget=`
window.$altcha={defaults:{set(){}}};
customElements.define('altcha-widget',class extends HTMLElement{
 connectedCallback(){queueMicrotask(()=>this.dispatchEvent(new Event('load')))}
 async configure(config){this.config=config;if(config.auto!=='off'||config.display!=='invisible'||config.verifyUrl!==null||config.setCookie!==null||config.workers!==1)throw Error('Unexpected fixture configuration')}
 reset(){this.state='unverified'}
 getState(){return this.state}
 async verify({controller,concurrency}){
   if(concurrency!==1||!controller?.signal)throw Error('unexpected mock verify options');
   const response=await this.config.fetch('/api/login/challenge');
   if(!response.ok||controller.signal.aborted)throw Error('fixture unavailable');
   const record=await response.json();
   if(controller.signal.aborted)throw Error('fixture cancelled');
   const payload=window.__qaAltchaEmpty?'':btoa('only-local-fixture:'+record.id);
   this.state='verified';this.dispatchEvent(new CustomEvent('verified',{detail:{payload}}));return {payload};
 }
});`;
const qaMount='[data-login-altcha-mount]',qaBusy='#loginActionSlot[data-login-verifying]';
const qaGetWidth=c=>c.width??1280;
async function qaOfficial(){
 const [{createChallenge,verifySolution},{deriveKey}]=await Promise.all([import('altcha-lib'),import('altcha-lib/algorithms/pbkdf2')]);
 // Generated only in this fake test issuer using unrelated ephemeral fixture keys.
 const hmacSignatureSecret=randomUUID(),hmacKeySignatureSecret=randomUUID();
 return {
  issue:()=>createChallenge({algorithm:'PBKDF2/SHA-256',cost:3,counter:2,deriveKey,hmacSignatureSecret,hmacKeySignatureSecret,expiresAt:new Date(Date.now()+65000)}),
  check:async(entry,p)=>(await verifySolution({challenge:entry.proof,solution:p.solution,deriveKey,hmacSignatureSecret,hmacKeySignatureSecret})).verified
 };
}
async function qaAltcha(browser,assets,c={}){
 const width=qaGetWidth(c),touch=width<500,hash=c.hash??'#memories';
 const context=await browser.newContext({viewport:{width,height:touch?740:850},isMobile:touch,hasTouch:touch,reducedMotion:c.reduced?'reduce':'no-preference',forcedColors:c.forced?'active':'none',serviceWorkers:'block'});
 const page=await context.newPage(),official=c.official?await qaOfficial():null;
 page.setDefaultTimeout(10000);
 const errors=[],unexpected=[],issued=[],stats={widget:0,get:0,post:0,state:0,me:0},steps=[];
 const gates=Object.fromEntries(['challenge','login','state','me'].map(k=>[k,deferred()]));
 for(const [k,g] of Object.entries(gates))if(!c.hold?.includes(k))g.release();
 let authed=!!c.restored;
 page.on('pageerror',e=>errors.push(e.message));
 await watchLoginTransition(page);
 if(c.empty)await context.addInitScript(()=>window.__qaAltchaEmpty=true);
 if(c.insecure)await context.addInitScript(()=>Object.defineProperty(window,'isSecureContext',{value:false}));
 await context.routeWebSocket('**/*',socket=>{unexpected.push('socket');return socket.close()});
 await context.route('**/*',async route=>{
   const q=route.request(),u=new URL(q.url()),p=u.pathname,m=q.method(),fake=(json,status=200)=>route.fulfill({json,status});
   const block=why=>{unexpected.push(why);return route.abort()};
   if(u.origin!==qaOrigin)return block('external '+u.origin);
   if(m==='GET'&&p==='/altcha-local.js'){
     ++stats.widget;if(c.badScript)return route.fulfill({status:503,contentType:'text/javascript',body:''});
     return route.fulfill(official?assets.get(p):{body:qaFakeWidget,contentType:'text/javascript'});
   }
   if(m==='GET'&&assets.has(p))return route.fulfill(assets.get(p));
   if(m==='GET'&&['/favicon.ico','/api/login-background','/api/site-logo'].includes(p))return fake({},404);
   if(m==='GET'&&p==='/api/login/challenge'){
     const id='qa-'+(++stats.get); await gates.challenge.wait;
     if(c.offline)return route.abort('internetdisconnected');
     const body=official?await official.issue():{id};
     issued.push({id,proof:body,used:false});
     try{return await fake(body)}catch(e){if(!c.hold?.includes('challenge'))throw e}
   }
   if(m==='POST'&&p==='/api/login'){
     const body=q.postDataJSON();++stats.post;steps.push('post');
     if(body.username!==fixtureUsername||body.password!==fixturePassword||Object.keys(body).sort().join(',')!=='altcha,password,username')return block('unsafe synthetic credential payload');
     let item;
     if(official){
       try{
         const proof=JSON.parse(Buffer.from(body.altcha,'base64').toString('utf8'));
         const found=issued.find(x=>!x.used&&x.proof.signature===proof.challenge?.signature);
         if(found&&await official.check(found,proof))item=found;
       }catch{/* unrelated proof is rejected */}
     }else item=issued.find(x=>!x.used&&Buffer.from('only-local-fixture:'+x.id).toString('base64')===body.altcha);
     if(!item)return block('invalid or reused synthetic proof');
     item.used=true;await gates.login.wait;
     if(stats.post===1&&c.badProof)return fake({code:'login-altcha-'+c.badProof,error:'合成请求需要重试'},c.badProof==='expired'?409:400);
     if(stats.post===1&&c.badPassword)return fake({error:'账号或暗号不正确'},401);
     authed=true;steps.push('accepted');return fake({ok:true});
   }
   if(m==='GET'&&(p==='/api/state'||p==='/api/me')){
     if(!authed)return fake({error:'合成未登录'},401);
     const k=p.split('/').at(-1);++stats[k];steps.push(k);
     await gates[k].wait;
     if(c.badGate===k)return fake({error:'合成未认证'},401);
     if(k==='state')return fake({settings:{},anniversaries:[],photos:[]});
     return fake({id:'altcha-fixture-member',username:fixtureUsername,displayName:'合成验证',role:'member'});
   }
   if(m==='GET'&&authed&&p==='/api/together')return fake({pair:null,partner:null,me:{id:'altcha-fixture-member'}});
   if(m==='GET'&&authed&&p==='/api/profile')return fake({id:'altcha-fixture-member',username:fixtureUsername,displayName:'合成验证',role:'member'});
   if(m==='GET'&&authed&&p==='/api/danmaku')return fake({paired:false,scope:null,messages:[],serverNow:Date.now()});
   return block(m+' '+p);
 });
 await gotoFixture(page,qaOrigin+'/'+hash);
 if(!c.restored){
   await page.locator('#login').waitFor();
   assert.equal(await page.locator(qaMount).count(),1);
   assert.equal(await page.locator('#loginMath,#loginMathImage,#loginMathAnswer,.captcha-tile').count(),0);
   assert.equal(await page.locator('#loginAltchaStatus').count(),1);
   assert.deepEqual([stats.widget,stats.get,stats.post],[0,0,0]);
 }
 const end=async()=>{
   Object.values(gates).forEach(g=>g.release());
   const cookies=await context.cookies();await context.close();
   assert.deepEqual(cookies,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 };
 return {page,context,stats,steps,gates,c,hash,touch,end};
}
async function qaUntil(fn,message){
 const end=Date.now()+10500;
 while(!fn()&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,25));assert.ok(fn(),message);
}
async function qaFill(page){
 await page.locator('#username').fill(fixtureUsername);await page.locator('#password').fill(fixturePassword);
}
async function qaSubmit(f){
 const button=f.page.locator('#loginBtn');
 if(f.touch)return button.tap();
 if(f.c.mouse)return button.click();
 await f.page.locator('#password').press('Enter');
}
async function qaGate(f,label){
 assert.equal(new URL(f.page.url()).hash,f.hash,label);
 assert.equal(await f.page.locator('#app').isVisible(),false,label);
 await seeNoLoginTransition(f.page,label);
}
async function qaError(p){await p.waitForFunction(()=>document.querySelector('#loginError')?.textContent.trim().length>0);}
async function qaHome(p){
 await p.locator('#app').waitFor();
 await p.waitForFunction(()=>location.hash===''&&document.activeElement===document.getElementById('siteSubtitle'));
 assert.equal(await p.locator('#password').inputValue(),'');
}
async function qaAltchaSuccess(browser,a,c){
 const f=await qaAltcha(browser,a,{...c,hold:['challenge','login','state','me']}),p=f.page;
 try{
  await qaFill(p);await qaSubmit(f);
  await p.locator(qaBusy).waitFor();
  await qaUntil(()=>f.stats.get===1,'Should fetch one synthetic challenge through the real glue');
  await p.waitForFunction(()=>/正在验证/.test(document.querySelector('#loginBtn')?.textContent??''));
  await p.locator('#password').press('Enter');await p.locator('#password').press('Enter');
  assert.deepEqual(Object.values(f.stats),[1,1,0,0,0]);await qaGate(f,'While proof waits');
  f.gates.challenge.release();await qaUntil(()=>f.stats.post===1,'Must send exactly one proof and credential POST');
  await qaGate(f,'While credentials wait');assert.deepEqual([f.stats.state,f.stats.me],[0,0]);f.gates.login.release();
  await qaUntil(()=>f.stats.state+f.stats.me>0,'Begin separate protected reads only after success');
  await qaGate(f,'While protected reads wait');f.gates.state.release();
  await qaUntil(()=>f.stats.me===1,'Other protected read must be required');
  await qaGate(f,'While protected profile waits');f.gates.me.release();await qaHome(p);
  assert.deepEqual(Object.values(f.stats),[1,1,1,1,1]);
  assert.ok(f.steps.indexOf('accepted')<f.steps.indexOf('state')&&f.steps.indexOf('accepted')<f.steps.indexOf('me'));
  if(c.reduced||c.forced)await seeNoLoginTransition(p,'Accessibility successful direct home');
  else assert.deepEqual(await p.evaluate(()=>window.__qaLoginSweep.events.map(x=>[x.active,x.secretCleared])),[[true,true],[false,true]]);
  const landing=p.locator('#siteSubtitle');
  assert.equal(await landing.evaluate(el=>getComputedStyle(el).outlineStyle),'none','Arrival focus must not outline the decorative heading');
  assert.equal(await landing.getAttribute('data-login-arrival-focus'),'');
  await p.keyboard.press('Tab');
  assert.equal(await landing.getAttribute('data-login-arrival-focus'),null,'Heading blur clears the arrival-only marker');
  const tabbed=await p.evaluate(()=>{const f=document.activeElement;return [f.matches('button, a[href], summary, input'),f.matches(':focus-visible'),getComputedStyle(f).outlineStyle,getComputedStyle(f).outlineWidth]});
  assert.ok(tabbed[0]&&tabbed[1]&&tabbed[2]!=='none'&&parseFloat(tabbed[3])>=1,JSON.stringify(tabbed));
  const home=p.locator('.space-nav a[href="#overview"]');
  await home.press('Enter');
  await p.waitForURL(/#overview$/);
  assert.equal(await p.locator('#overview').isVisible(),true);
  console.log('PASS',c.official?'official signed synthetic challenge':'mock interface challenge',qaGetWidth(c),'one submit, true double auth gate, direct homepage');
 }finally{await f.end()}
}

const qaBox=p=>p.evaluate(()=>['#login > .box','#loginActionSlot','#loginBtn'].map(s=>{
 const r=document.querySelector(s).getBoundingClientRect();return [r.x,r.y,r.width,r.height];
}));
function qaStable(box,after){for(let i=0;i<box.length;i++)for(let j=0;j<4;j++)assert.ok(Math.abs(box[i][j]-after[i][j])<=1,'Busy/error must not shift login card or CTA');}
async function qaAltchaFailure(browser,a,key){
 const cases={
  invalid:{badProof:'invalid'},expired:{badProof:'expired'},password:{badPassword:true},
  state:{badGate:'state'},me:{badGate:'me'},empty:{empty:true},offline:{offline:true},
  insecure:{insecure:true},backendTimeout:{hold:['challenge']},script:{badScript:true},
  edit:{hold:['challenge']},restored:{restored:true,hash:'#profile'},
 };
 assert.ok(cases[key]);
 const f=await qaAltcha(browser,a,{width:key==='invalid'?1280:390,reduced:true,...cases[key]}),p=f.page;
 try{
  if(key==='restored'){
   await p.locator('#profile').waitFor();assert.equal(new URL(p.url()).hash,'#profile');
   assert.deepEqual([f.stats.widget,f.stats.get,f.stats.post],[0,0,0]);await seeNoLoginTransition(p,'Restoring local fixture session');return;
  }
  await qaFill(p);const before=await qaBox(p);
  if(key==='backendTimeout')await p.clock.install();
  await qaSubmit(f);
  if(key==='edit'||key==='backendTimeout'){
    await p.locator(qaBusy).waitFor();
    await qaUntil(()=>f.stats.get===1,'Mock challenge is pending');qaStable(before,await qaBox(p));
    if(key==='edit'){await p.locator('#password').fill(fixturePassword+'-unsent');}
    else await p.clock.fastForward(13500);
  }
  if(key!=='edit')await qaError(p);
  await p.locator(qaBusy).waitFor({state:'detached'});
  await qaGate(f,key+' must remain logged out');qaStable(before,await qaBox(p));
  const rejected=['invalid','expired','state','me','password'].includes(key);
  assert.equal(f.stats.post,rejected?1:0);
  if(!['state','me'].includes(key))assert.deepEqual([f.stats.state,f.stats.me],[0,0]);
  if(key==='edit'||key==='backendTimeout'){
    f.gates.challenge.release();
    await p.waitForFunction(selector=>!document.querySelector(selector+' altcha-widget'),qaMount);
    assert.equal(f.stats.post,0,'Late mock challenge cannot submit an old credential');
  }
  if(key==='insecure')assert.equal(f.stats.widget,0);
  if(['script','insecure'].includes(key))assert.equal(f.stats.get,0);
  if(['expired','invalid','password'].includes(key)){
    assert.equal(await p.locator('#password').inputValue(),fixturePassword);
    assert.equal(f.stats.get,1,'No automatic invisible retry with credentials');
    await qaSubmit(f);await qaHome(p);
    assert.deepEqual([f.stats.post,f.stats.get],[2,2],'Fresh retry never reuses a failed proof');
    await seeNoLoginTransition(p,'Reduced motion only after explicit successful retry');
  }
 }finally{await f.end()}
 console.log('PASS synthetic login '+key+' gate');
}

async function qaAltchaMatrix(browser){
 const a=await qaStatic(),only=aa('altcha-only');
 if(!only||only==='official')await qaAltchaSuccess(browser,a,{width:390,official:true,reduced:true});
 if(!only||only==='success'){
   await qaAltchaSuccess(browser,a,{width:1280});
   await qaAltchaSuccess(browser,a,{width:1280,mouse:true});
   await qaAltchaSuccess(browser,a,{width:320,forced:true,hash:'#profile'});
 }
 if(!only||only==='failures')for(const key of ['expired','invalid','password','state','me','empty','offline','script','insecure','backendTimeout','edit','restored']){
  if(aa('altcha-case')&&aa('altcha-case')!==key)continue;
  await qaAltchaFailure(browser,a,key);
 }
}

async function main(){
  const browser = await chromium.launch(fs.existsSync(chromium.executablePath()) ? {} : {channel:'chrome'});
  try {
    if(altchaRun||(!preview&&!compact&&!candidate&&fs.readFileSync(path.join(root,'index.html'),'utf8').includes('data-login-altcha-mount'))){await qaAltchaMatrix(browser);return;}
    if(compact){
      const requested=process.argv.find(arg=>arg.startsWith('--width='));
      const widths=requested?[Number(requested.split('=')[1])]:[1280,320,344,390,430];
      assert.ok(widths.every(width=>[1280,320,344,390,430].includes(width)));
      for(const width of widths)await checkCompactMath(browser,width);
      if(!requested){
        await checkCompactMath(browser,320,{reduced:true});
        await checkCompactMath(browser,390,{forced:true});
      }
      if(!process.argv.includes('--compact-only')){
        await checkNewLoginNavigation(browser,1280,{mouse:true});
        await checkNewLoginNavigation(browser,390,{reduced:false});
        await checkFailedPrivateRead(browser,'state');
        await checkFailedPrivateRead(browser,'me');
      }
      return;
    }
    if(process.argv.includes('--only-http')){
      assert.ok(preview||release,'--only-http requires an HTTP test surface');
      await checkNewLoginNavigation(browser,1280);
      await checkNewLoginNavigation(browser,390,{reduced:false});
      if(process.argv.includes('--five-widths'))for(const width of [320,344,430])await checkNewLoginNavigation(browser,width);
      await checkFailedPrivateRead(browser,'state');
      await checkFailedPrivateRead(browser,'me');
      await checkCredentialRejection(browser,1280,401);
      await checkCredentialRejection(browser,1280,200);
      await checkCredentialRejection(browser,390,429);
      await checkRestoredNavigation(browser,1280,'#memories');
      await checkRestoredNavigation(browser,390,'#profile');
      await checkMathFailure(browser,1280,'wrong');
      await checkMathFailure(browser,390,'expired');
      await checkMathRefresh(browser);
      return;
    }
    await checkFirstPaint(browser,1280);
    await checkFirstPaint(browser,390);
    await check(browser,'light desktop',1280,false);
    await check(browser,'custom desktop',1280,true);
    await check(browser,'light mobile',320,false);
    await check(browser,'custom mobile',390,true);
    await check(browser,'stylesheet unavailable',390,true,true);
    await checkNewLoginNavigation(browser,1280);
    await checkNewLoginNavigation(browser,390);
    await checkNewLoginNavigation(browser,390,{reduced:false});
    await checkNewLoginNavigation(browser,1280,{forced:true});
    await checkNewLoginNavigation(browser,1280,{unsupported:true});
    await checkNewLoginNavigation(browser,1280,{mouse:true});
    await checkCredentialRejection(browser,1280,401);
    await checkCredentialRejection(browser,1280,429);
    await checkCredentialRejection(browser,1280,200);
    await checkCredentialRejection(browser,390,429);
    await checkFailedPrivateRead(browser,'state');
    await checkFailedPrivateRead(browser,'me');
    await checkRestoredNavigation(browser,1280,'#memories');
    await checkRestoredNavigation(browser,390,'#profile');
    await checkMathFailure(browser,1280,'wrong');
    await checkMathFailure(browser,390,'expired');
    await checkMathRefresh(browser);
  } finally { await browser.close() }
}
main().catch(error=>{console.error(error);process.exitCode=1});
