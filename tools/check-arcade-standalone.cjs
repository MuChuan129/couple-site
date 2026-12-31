'use strict';
// Permanent arcade touch routing: actual public entry, real Chromium pointer
// events, and synthetic art/online sessions only. No real site or DB access.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{chromium}=require('playwright'),{pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'../public'),origin='https://arcade-touch-fixture.invalid';
const files=new Set(['index.html','space.css','motion.js','together.js','lake.svg','album-glass.js','pair-page.js','personal-space.css',
 'personal-space.js','arcade.js','arcade.css','arcade-engine.js','arcade-sprites.js','mobile-games.js','mobile-games.css','couple-wheel.js',
 'couple-wheel.css','glass-extra-controls.js','glass-runtime.js','glass-sheet-presentation.js','match-three.js','match-three.css']);
const art=new Map();
for(const [i,name]of ['rose','blue'].entries()){
 const color=i?'#90b6e9':'#e6a3c4';
 art.set('/arcade-art/fighter-'+name+'.webp','<svg xmlns="http://www.w3.org/2000/svg" width="384" height="650"><rect x="100" y="14" width="184" height="620" rx="38" fill="'+color+'"/></svg>');
 const shapes=Array.from({length:18},(_,j)=>'<rect x="'+(j%6*320+72+j%3)+'" y="'+(Math.floor(j/6)*320+18+j%5)+'" width="'+(160+j%4*8)+'" height="278" rx="30" fill="'+color+'"/>').join('');
 art.set('/arcade-art/'+(i?'zhou':'qq')+'-poses.webp','<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="960">'+shapes+'</svg>');
}
const member={id:'qa-a',username:'fixture',displayName:'Synthetic A',name:'Synthetic A',gender:'male',role:'user',active:true,pageContext:'a'.repeat(43),pairAccess:{paired:true,kind:'legacy',pairId:'qa-pair'}};
const together=()=>({me:member,pair:'qa-pair',partner:{id:'qa-b',name:'Synthetic B',gender:'female',active:true},pairEligibility:'active',incoming:[],outgoing:null,canPair:true,enabled:false,otherEnabled:false,mutual:false,activityMutual:false,periodAccess:'setup',partnerOnline:false,moodNow:Date.now()});
const mime=f=>f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const deferred=()=>{let release;return {wait:new Promise(r=>release=r),release:()=>release()}};
async function until(fn){for(let i=0;i<120;i++){if(fn())return;await delay(50);}throw Error('fixture did not see expected request');}
const mobile='#coupleMobileGame',dialog='#playDialog';
async function fixture(browser,{width=1024,height=720,touch=true,profile='native',holdMobile=false,failMobileCss=false,failMobileModule=false,incoming=false}={}){
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:touch?2:1,isMobile:touch,hasTouch:touch,serviceWorkers:'block',reducedMotion:'no-preference'});
 const mobileGate=deferred(),seen={mobile:false};let mobileFailures=0,invite=incoming,joined=false,nextSeq=0,serverNow=Date.now(),match=null;
 const reqs=[],unknown=[],errors=[],mobileURLs=[];
 let engine;
 if(incoming){
  const {createArcade}=await import(pathToFileURL(path.join(root,'arcade-engine.js')).href);
  engine=createArcade({mode:'local',seed:9156});for(let i=0;i<110;i++)engine.step(1/60,[{},{}]);
 }
 const snapshot=()=>{
  let m=null;
  if(joined){engine.step(1/30,[{},{}]);m={id:'qa-game',side:0,game:engine.state(),suspended:false,reason:null,winner:null,nextSeq,fighters:[{gender:'male'},{gender:'female'}]};}
  return {eligible:incoming,invite:invite?{id:'qa-invite',direction:'incoming',expiresAt:Date.now()+60000}:null,match:m,serverNow:++serverNow,busy:false};
 };
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),f=u.pathname==='/'?'index.html':u.pathname.slice(1),p=u.pathname,m=req.method();
  if(u.origin!==origin){unknown.push(u.origin);return route.abort();}
  if(p.startsWith('/api/arcade/')){
   const body=m==='POST'?req.postDataJSON():null;reqs.push({m,p,search:u.search,body});
   if(m==='GET'&&p==='/api/arcade/state')return route.fulfill({json:snapshot()});
   if(m==='GET'&&p==='/api/arcade/events')return route.fulfill({contentType:'text/event-stream',body:'event: state\ndata: '+JSON.stringify(snapshot())+'\n\n'});
   if(m==='POST'&&p==='/api/arcade/accept'&&invite){assert.deepEqual(body,{id:'qa-invite'});invite=false;joined=true;return route.fulfill({json:snapshot()});}
   if(m==='POST'&&p==='/api/arcade/input'&&joined){assert.equal(body.id,'qa-game');assert.ok(Number.isInteger(body.seq));nextSeq=body.seq+1;engine.step(1/30,[body.controls,{}]);return route.fulfill({json:snapshot()});}
   if(m==='POST'&&p==='/api/arcade/leave'&&joined){assert.deepEqual(body,{id:'qa-game'});joined=false;return route.fulfill({json:snapshot()});}
   unknown.push(m+' '+p);return route.abort();
  }
  if(m==='GET'&&files.has(f)){
   if(f==='mobile-games.js'){
    mobileURLs.push(u.searchParams.get('v'));seen.mobile=true;if(holdMobile)await mobileGate.wait;
    if(failMobileModule)return route.abort();
   }
   if(f==='mobile-games.css'&&failMobileCss&&!mobileFailures++){return route.fulfill({status:404,body:''});}
   return route.fulfill({contentType:mime(f),body:fs.readFileSync(path.join(root,f))});
  }
  if(m==='GET'&&art.has(p))return route.fulfill({contentType:'image/svg+xml',body:art.get(p)});
  if(m==='GET'&&['/api/me','/api/profile'].includes(p))return route.fulfill({json:member});
  if(m==='GET'&&p==='/api/state')return route.fulfill({json:{settings:{},photos:[],anniversaries:[]}});
  if(p==='/api/together'&&['GET','POST'].includes(m))return route.fulfill({json:together()});
  if(m==='GET'&&p==='/api/danmaku')return route.fulfill({json:{paired:false,messages:[],serverNow:Date.now()}});
  if(m==='GET'&&['/api/register/available','/api/password-reset/available','/api/wechat-web-login/available'].includes(p))return route.fulfill({json:{enabled:false}});
  if(m==='GET'&&['/api/site-logo','/api/login-background','/favicon.ico'].includes(p))return route.fulfill({status:404,body:''});
  if(m==='GET'&&p==='/api/match-three/current')return route.fulfill({json:{game:null}});
  if(m==='GET'&&p==='/api/match-three/leaderboard')return route.fulfill({json:{rows:[]}});
  unknown.push(m+' '+p);return route.abort();
 });
 await context.routeWebSocket('**/*',s=>{unknown.push('websocket');return s.close();});
 const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(({profile,incoming})=>{
  // Only simulated hybrid/pointer-none capabilities; taps and clicks below
  // are real browser Input events (untrusted synthetic clicks are not used).
  if(profile!=='native'){
   const native=window.matchMedia.bind(window);
   window.matchMedia=q=>{
    const result=native(q);if(q==='(pointer: coarse)')Object.defineProperty(result,'matches',{get:()=>false});
    if(q==='(hover: none)')Object.defineProperty(result,'matches',{get:()=>profile==='pointer-none'});
    return result;
   };
   if(navigator.maxTouchPoints===0)Object.defineProperty(navigator,'maxTouchPoints',{get:()=>5});
  }
  let counts={};window.qaReset=()=>counts={};window.qaSnapshot=()=>({...counts});
  const draw=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
   if(this.canvas.classList?.contains('arcade-sprite-canvas')&&this.globalCompositeOperation==='copy')counts.front=(counts.front||0)+1;
   if(source instanceof HTMLImageElement&&/\/arcade-art\/[^/]+-poses\.webp/.test(source.src))counts.atlas=(counts.atlas||0)+1;
   return draw.apply(this,[source,...args]);
  };
  window.qaClicks=[];document.addEventListener('click',e=>{
   if(e.target.closest?.('[data-play=arcade],.arcade-incoming [data-reply]'))window.qaClicks.push({trusted:e.isTrusted,pointer:e.pointerType,touch:e.sourceCapabilities?.firesTouchEvents});
  },true);
  // Polling path is sufficient for controlled two-account server-response
  // simulation; browser transport SSE is separately tested by arcade-online.
  if(incoming)Object.defineProperty(window,'EventSource',{value:undefined,configurable:true});
 },{profile,incoming});
 return {context,page,reqs,unknown,errors,seen,mobileGate,mobileURLs,width,height,touch,profile};
}
function clean(q){assert.deepEqual(q.unknown,[]);assert.deepEqual(q.errors,[]);}
async function ready(page){await page.waitForFunction(()=>window.CoupleMobileGames&&document.querySelector('#app')?.getClientRects().length>0);assert.equal(await page.evaluate(()=>typeof window.CoupleArcadeDiagnostic),'undefined');}
async function open(q,route,{tap=false}={}){
 const {page}=q,b=page.locator('[data-play=arcade]');if(tap)await b.tap();else await b.click();
 await page.waitForSelector(route+' .arcade-screen.sprite-ready');assert.equal(await page.locator(route===mobile?dialog:mobile).isVisible(),false);
 assert.equal(await page.locator(route+' .arcade-toolbar small').textContent(),'双人游戏厅 / 02');
 if(route===mobile){assert.equal(await page.locator(mobile+' h2').textContent(),'拳皇 PK');assert.equal(await page.evaluate(()=>location.hash),'#game-arcade');assert.equal(await page.evaluate(()=>document.querySelector('#coupleMobileGame').matches(':modal')),false);}
 else assert.equal(await page.evaluate(()=>document.querySelector('#playDialog').matches(':modal')),true);
}
async function close(q,route,{back=false,focus=false}={}){
 const {page}=q;
 if(route===mobile){if(back)await page.evaluate(()=>history.back());else await page.locator(mobile+' .mobile-game-back').click();}
 else await page.locator(dialog+' [data-close-dialog]').click();
 await page.locator(route).waitFor({state:'hidden'});
 if(route===mobile&&focus){await page.waitForFunction(()=>location.hash==='#play'&&document.activeElement?.matches('[data-play=arcade]'));}
}
async function fullCPU(q,route){
 const {page}=q;
 await page.locator(route+' [data-arcade-action=cpu]').click();await page.waitForFunction(()=>document.querySelector('.arcade-screen')?.dataset.phase==='fight');
 const fx=page.waitForSelector(route+' .arcade-kiss');await page.keyboard.press('i');await fx;
 await page.evaluate(()=>{window.qaReset();window.qaFrames=[];new MutationObserver(records=>{for(const r of records)if(r.target.dataset.spriteFrame!==undefined)window.qaFrames.push(r.target.dataset.spriteFrame)}).observe(document.querySelector('.arcade-screen'),{attributes:true,subtree:true,attributeFilter:['data-sprite-frame']});});
 const before=Number(await page.locator(route+' [data-clock]').textContent());
 const op=page.locator(route+' .arcade-fighter[data-fighter="1"]'),oldX=await op.evaluate(n=>n.style.getPropertyValue('--x'));
 await page.waitForTimeout(2200);
 const metrics=await page.evaluate(()=>({counts:window.qaSnapshot(),frames:[...new Set(window.qaFrames)]}));
 assert.ok(metrics.counts.atlas>0&&metrics.counts.front>0&&metrics.frames.length>=2);assert.ok(Number(await page.locator(route+' [data-clock]').textContent())<before);
 assert.notEqual(await op.evaluate(n=>n.style.getPropertyValue('--x')),oldX);
 const keys=await page.locator(route+' .arcade-controls button[data-key]').evaluateAll(ns=>ns.map(n=>{const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}));
 assert.equal(keys.length,9);assert.ok(keys.every(Boolean));
 await page.locator(route+' button[data-pause]').click();await page.waitForSelector(route+' .arcade-screen.paused');const paused=await page.locator(route+' [data-clock]').textContent();
 await page.waitForTimeout(1100);assert.equal(await page.locator(route+' [data-clock]').textContent(),paused);await page.locator(route+' button[data-pause]').click();
 assert.ok(q.reqs.some(r=>r.p==='/api/arcade/state'&&r.search==='')&&q.reqs.every(r=>r.m==='GET'),'ordinary single-player lookup not restored or unexpected action');
 console.log('PASS full CPU scenario',q.width,q.height,route,JSON.stringify(metrics));
}
async function tabletDelayed(browser){
 const q=await fixture(browser,{holdMobile:true}),{page,seen,mobileGate}=q;try{
  await page.goto(origin+'/#play',{waitUntil:'domcontentloaded'});await page.locator('[data-play=arcade]').waitFor();await until(()=>seen.mobile);
  // Primary touch route must wait for the same module even at the first tap.
  await page.locator('[data-play=arcade]').tap();await page.waitForTimeout(150);assert.equal(await page.locator(dialog).isVisible(),false);assert.equal(await page.locator(mobile).count(),0);
  mobileGate.release();await page.waitForSelector(mobile+' .arcade-screen.sprite-ready');
  const v=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'mobile-games.js'))).digest('hex').slice(0,12);
  assert.deepEqual([...new Set(q.mobileURLs)],[v]);await fullCPU(q,mobile);await close(q,mobile,{back:true,focus:true});clean(q);
  console.log('PASS wide tablet actual first tap waits module, original full animations, Back + focus');
 }finally{mobileGate.release();await q.context.close();}
}
async function hybrid(browser){
 const q=await fixture(browser,{profile:'hybrid'}),{page}=q;try{
  await page.goto(origin+'/#play');await ready(page);
  assert.deepEqual(await page.evaluate(()=>[matchMedia('(pointer: coarse)').matches,matchMedia('(hover: none)').matches,navigator.maxTouchPoints>0]),[false,false,true]);
  await open(q,dialog);await close(q,dialog);
  const mouse=await page.evaluate(()=>window.qaClicks.at(-1));assert.equal(mouse.trusted,true);assert.notEqual(mouse.pointer,'touch');
  await open(q,mobile,{tap:true});assert.ok(await page.evaluate(()=>{const e=window.qaClicks.at(-1);return e.trusted&&(e.pointer==='touch'||e.touch===true)}));
  await close(q,mobile,{back:true,focus:true});await page.evaluate(()=>history.forward());await page.waitForSelector(mobile+' .arcade-screen.sprite-ready');
  assert.equal(await page.locator(dialog).isVisible(),false);await close(q,mobile,{back:true,focus:true});
  await open(q,dialog);await close(q,dialog);
  // A manually typed game route with no owned state on this fine-pointer
  // hybrid must not open a shell merely because touch hardware exists.
  await page.evaluate(()=>{history.pushState(null,'','#game-arcade');window.dispatchEvent(new PopStateEvent('popstate',{state:null}));});
  await page.waitForTimeout(250);assert.equal(await page.locator(mobile).isVisible(),false);
  await page.evaluate(()=>history.replaceState(null,'','#play'));clean(q);
  console.log('PASS hybrid trusted touch versus mouse, owned Back/Forward and unowned route');
 }finally{await q.context.close();}
}
async function routeMatrix(browser){
 for(const spec of [{width:390,height:844,touch:true,route:mobile},{width:820,height:1180,touch:true,route:mobile},
  {width:1280,height:900,touch:true,profile:'pointer-none',route:mobile},{width:1280,height:900,touch:false,route:dialog},
  {width:500,height:844,touch:false,route:mobile}]){
  const q=await fixture(browser,spec),{page}=q;try{
   await page.goto(origin+'/#play');await ready(page);await open(q,spec.route,{tap:spec.touch&&spec.profile!=='pointer-none'});
   await close(q,spec.route,{focus:spec.route===mobile});
   if(spec.width===820||spec.width===390){await page.locator('[data-play=match]').click();const other=spec.width===390?mobile:dialog;await page.waitForSelector(other+' .match3');assert.equal(await page.locator(other===mobile?dialog:mobile).isVisible(),false);await close(q,other);}
   clean(q);console.log('PASS normal route matrix '+JSON.stringify(spec));
  }finally{await q.context.close();}
 }
}
async function failure(browser,spec){
 const q=await fixture(browser,spec),{page}=q;try{
  await page.goto(origin+'/#play');if(spec.failMobileModule){await page.locator('[data-play=arcade]').waitFor();await until(()=>q.seen.mobile);}else await ready(page);
  await page.locator('[data-play=arcade]').click();
  if(spec.legacy){
   await page.waitForSelector(dialog+' .arcade-screen.sprite-ready');assert.equal(await page.locator(mobile).isVisible(),false);await close(q,dialog);
  }else{
   await page.waitForFunction(()=>Array.from(document.querySelectorAll('#siteGlassToasts,#toast,#siteToastFallbackSpeech')).some(n=>n.textContent.includes('拳皇独立页暂时无法打开')));
   assert.equal(await page.locator(dialog).isVisible(),false);assert.equal(await page.locator(mobile).isVisible(),false);
   if(!spec.failMobileModule){await open(q,mobile);await close(q,mobile,{focus:true});}
  }
  clean(q);console.log('PASS failure contract '+JSON.stringify(spec));
 }finally{await q.context.close();}
}
async function incomingOnline(browser){
 const q=await fixture(browser,{profile:'hybrid',incoming:true}),{page,context,reqs}=q;try{
  await page.goto(origin+'/#play');await ready(page);await page.waitForSelector('.arcade-incoming [data-reply]');
  await page.locator('.arcade-incoming [data-reply]').tap();
  await page.waitForSelector(mobile+' [data-arcade-action=accept]');assert.equal(await page.locator(dialog).isVisible(),false);
  assert.ok(await page.evaluate(()=>{const e=window.qaClicks.at(-1);return e.trusted&&(e.pointer==='touch'||e.touch===true)}));
  await page.locator(mobile+' [data-arcade-action=accept]').tap();
  await page.waitForFunction(()=>document.querySelector('.arcade-screen')?.dataset.mode==='online'&&document.querySelector('.arcade-screen')?.dataset.phase==='fight');
  const box=await page.locator(mobile+' button[data-key=right]').boundingBox(),cdp=await context.newCDPSession(page);
  const point={x:box.x+box.width/2,y:box.y+box.height/2};await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  await page.waitForTimeout(180);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
  await until(()=>reqs.some(r=>r.p==='/api/arcade/input'&&r.body?.controls?.right===true));
  await page.locator(mobile+' .mobile-game-back').click();await page.waitForSelector('#siteConfirmDialog[open]');await page.locator('#siteConfirmCancel').click();
  await page.waitForSelector('#siteConfirmDialog',{state:'hidden'});assert.equal(await page.locator(mobile).isVisible(),true);assert.equal(reqs.filter(r=>r.p==='/api/arcade/leave').length,0);
  await page.locator(mobile+' .mobile-game-back').click();await page.waitForSelector('#siteConfirmDialog[open]');await page.locator('#siteConfirmAccept').click();
  await page.locator(mobile).waitFor({state:'hidden'});await until(()=>reqs.some(r=>r.p==='/api/arcade/leave'));
  assert.equal(reqs.filter(r=>r.p==='/api/arcade/accept').length,1);assert.equal(reqs.filter(r=>r.p==='/api/arcade/leave').length,1);
  clean(q);console.log('PASS hybrid tapped incoming invitation, normal accept/online input, cancel and confirmed leave');
 }finally{await q.context.close();}
}
async function noDiagnostics(browser){
 const q=await fixture(browser,{width:1280,height:900,touch:false}),{page}=q;try{
  await page.goto(origin+'/#arcade-diag-standalone');await ready(page);assert.equal(await page.evaluate(()=>typeof window.CoupleArcadeDiagnostic),'undefined');
  await open(q,dialog);assert.ok(q.reqs.some(r=>r.p==='/api/arcade/state'&&r.search===''));await close(q,dialog);clean(q);
  console.log('PASS former temporary fragment is inert; ordinary wide desktop and online lookup restored');
 }finally{await q.context.close();}
}
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader']});
try{await tabletDelayed(browser);await hybrid(browser);await routeMatrix(browser);
 await failure(browser,{width:1024,height:720,touch:true,failMobileCss:true});
 await failure(browser,{width:1024,height:720,touch:true,failMobileModule:true});
 await failure(browser,{width:500,height:844,touch:false,failMobileCss:true,legacy:true});
 await incomingOnline(browser);await noDiagnostics(browser);
}finally{await browser.close();}
console.log('PASS permanent arcade touch route regression.');
})().catch(e=>{console.error(e);process.exitCode=1;});

