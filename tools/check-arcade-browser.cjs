
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),http=require('node:http'),os=require('node:os');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const users=[{id:'arcade-a',username:'synthetic_m',displayName:'测试甲',gender:'male',role:'user',active:true},{id:'arcade-b',username:'synthetic_f',displayName:'测试乙',gender:'female',role:'user',active:true},{id:'arcade-c',username:'synthetic_unknown',displayName:'测试丙',gender:null,role:'user',active:true}];
const allowed=new Set(['public/index.html','public/space.css','public/motion.js','public/album-glass.js','public/together.js','public/lake.svg','public/login-altcha.js','public/altcha-local.js','public/arcade.js','public/arcade.css','public/arcade-engine.js','public/arcade-sprites.js','public/diary.js','public/diary.css','data/arcade-art/fighter-rose.webp','data/arcade-art/fighter-blue.webp','data/arcade-art/qq-poses.webp','data/arcade-art/zhou-poses.webp']);
const fixtureFiles=new Proxy({}, {get(_o,key){if(key==='promises'){const only=(open,file,args)=>{const rel=path.relative(root,file).split(path.sep).join('/');if(!allowed.has(rel)||!rel.startsWith('data/arcade-art/'))throw Error('Unapproved fixture promise: '+rel);if(process.env.COUPLE_ARCADE_APPROVED_ART!=='1'||rel.endsWith('-poses.webp')&&process.env.COUPLE_ARCADE_APPROVED_FRAMES!=='1')return Promise.reject(Object.assign(new Error('Synthetic missing art'),{code:'ENOENT'}));return fs.promises[open](file,...args);};return {realpath:(file,...args)=>only('realpath',file,args),open:(file,...args)=>only('open',file,args)};}if(key!=='createReadStream'&&key!=='existsSync')throw Error('Unexpected fixture filesystem access: '+String(key));return file=>{
 const rel=path.relative(root,file).split(path.sep).join('/');if(!allowed.has(rel))throw Error('Unapproved fixture read: '+rel);
 if(rel.startsWith('data/arcade-art/')&&process.env.COUPLE_ARCADE_APPROVED_ART!=='1'){
  if(key==='existsSync')return true;
  const color=rel.includes('rose')?'#eba4c2':'#8ba8e1';
  return require('node:stream').Readable.from(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 384 650"><ellipse fill="'+color+'" cx="190" cy="173" rx="105" ry="118"/><path d="M118 315h146l37 244-70 57-34-91-31 91-84-61Z" fill="'+color+'"/></svg>']);
 }
 return fs[key](file);
 };}});
async function local(){
 const {createArcade}=await import(pathToFileURL(path.join(root,'public/arcade-engine.js')).href);
 const {createArcadeOnline}=require('../arcade-online');
 let bound,summaryExit;
 let accel=1;
 const module={createArcadeOnline(opts){
  const api=createArcadeOnline({...opts,createGame:async()=>{const g=createArcade({mode:'local',seed:9156});return {...g,step:(dt,input)=>g.step(Math.min(.22,accel*dt),input)};}});summaryExit=api.close;
  return api;
 }};
 const store={
  MEDIA_DIR:'fixture-only-never',IMAGE_EXTENSIONS:{},getUserById:id=>users.find(x=>x.id===id)||null,getUserAvatar:()=>null,
  getArcadePair:id=>id===users[0].id?{id:'pair-fixture',other:users[1].id,gender:'male'}:id===users[1].id?{id:'pair-fixture',other:users[0].id,gender:'female'}:null,
  getPairIdentity:id=>{const other=users.find(u=>u.id!==id&&u.gender);return other&&id!==users[2].id?{...other,name:other.displayName}:null;},
  together:id=>{const who=users.find(u=>u.id===id),paired=id!==users[2].id;return {me:{...who,name:who.displayName},pair:paired?'pair-fixture':null,partner:paired?true:null,pairEligibility:paired?'active':'unpaired',mutual:false,periodAccess:'setup'};},
  getSettings:()=>({}),readState:()=>({settings:{},photos:[],anniversaries:[]}),getHeroImage:()=>null,
  heroMessages:{list:()=>({paired:false,messages:[],permanent:null,serverNow:Date.now()})},matchThreeLeaderboard:{settleExpired(){}}
 };
 const box={__dirname:root,URL,Buffer,process:{env:{}},console,setInterval,clearInterval,require(name){
  if(name==='node:http')return {createServer(handler){
   bound=http.createServer((req,res)=>handler(req,res));return {listen(){},once:(...x)=>bound.once(...x)};
  }};
  if(name==='node:fs')return fixtureFiles;
  if(name==='./database')return store;
  if(name==='./arcade-online')return module;
  if(name==='./login-altcha')return {createLoginAltcha:()=>({})};
  return require(name);
 }};
 const sessions=vm.runInNewContext(fs.readFileSync(path.join(root,'server.js'),'utf8')+'\nsessions;',box);
 users.forEach((u,i)=>sessions.set('qa-arcade-'+i,{userId:u.id,expires:Date.now()+300_000}));
 await new Promise(r=>bound.listen(0,'127.0.0.1',r));
 return {origin:'http://127.0.0.1:'+bound.address().port,accel:n=>{accel=n;},async close(){summaryExit?.();bound.closeAllConnections();await new Promise(r=>bound.close(r));}};
}
async function browserPage(browser,host,id,width=1280,reduce=false){
 const context=await browser.newContext({viewport:{width,height:810},isMobile:width<500,hasTouch:width<500,reducedMotion:reduce?'reduce':'no-preference'});
 await context.addCookies([{name:'couple_session',value:'qa-arcade-'+id,url:host.origin}]);
 const page=await context.newPage(),errors=[],sent=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(r.url().includes('/api/arcade/input'))sent.push(r.postDataJSON());});
 await context.route('**/*',async r=>new URL(r.request().url()).origin===host.origin?r.continue():r.abort());
 await page.goto(host.origin);
 const dialog=page.locator('#playDialog'), screen=dialog.locator('.arcade-screen');
 const field=sel=>dialog.locator(sel),player=i=>screen.locator('[data-user="'+i+'"]'),actor=i=>screen.locator('[data-fighter="'+i+'"]');
 const open=async()=>{await page.locator('[data-play=arcade]').click();await screen.waitFor();};
 const wait=()=>page.waitForFunction(()=>document.querySelector('.arcade-screen')?.dataset.phase==='fight');
 const x=async i=>actor(i).evaluate(n=>parseFloat(n.style.getPropertyValue('--x')));
 const hp=async i=>Number(await player(i).locator('.arcade-hp').getAttribute('aria-valuenow'));
 const myName=async()=>{const list=await screen.locator('.arcade-player').evaluateAll(p=>p.map(n=>({role:n.querySelector('small').textContent,name:n.querySelector('b').textContent})));return list.find(n=>n.role==='我')?.name;};
 return {page,context,screen,dialog,errors,sent,field,player,actor,open,wait,x,hp,myName};
}
const waitAfter=async(ms)=>new Promise(r=>setTimeout(r,ms));

async function knockOut(a,b){
 const getPose=async (p,id,pose)=>p.actor(id).and(p.page.locator('[data-pose="'+pose+'"]')).waitFor();
 for(let round=1;round<=2;round++){
  await a.page.waitForFunction(round=>document.querySelector('[data-round]').textContent.includes(String(round))&&document.querySelector('.arcade-screen').dataset.phase==='fight',round);
  for(let count=0;count<8&&await b.hp(1)>0;count++){
   await getPose(a,0,'stand');
   await a.page.keyboard.down('d');
   const key=await a.page.waitForFunction(()=>{const [x,y]=[...document.querySelectorAll('[data-fighter]')].map(n=>parseFloat(n.style.getPropertyValue('--x')));return Math.abs(y-x)<12;});
   await key.dispose();await a.page.keyboard.up('d');
   const hp=await b.hp(1);
   await a.page.keyboard.press('k');
   await b.page.waitForFunction(hp=>Number(document.querySelector('[data-user="1"] .arcade-hp').getAttribute('aria-valuenow'))<hp,hp);
  }
  await Promise.all([getPose(a,1,'ko'),getPose(b,1,'ko')]);
  if(process.env.COUPLE_ARCADE_APPROVED_FRAMES==='1')for(const p of [a,b])assert.equal(await p.actor(1).getAttribute('data-sprite-frame'),'17');
  assert.equal(await b.field('.arcade-start').isVisible(),false);
 }
 await b.field('[data-headline]').filter({hasText:'输了'}).waitFor();
 await a.field('[data-headline]').filter({hasText:'你赢了'}).waitFor();
 console.log('PASS full KO poses on 1280 and 390, then outcome');
}

async function online(browser,host){
 const a=await browserPage(browser,host,0), b=await browserPage(browser,host,1,390);
 await a.open();
 assert.equal(await a.myName(),'粥粥');assert.equal(await b.dialog.isVisible(),false);
 assert.equal(await a.field('[data-arcade-action=role-male]').count(),0);
 await a.field('[data-arcade-action=invite]').click();
 await a.field('[data-arcade-action=cancel]').waitFor();
 await b.page.locator('.arcade-incoming').waitFor({timeout:15000});
 await b.page.locator('.arcade-incoming [data-decline-invite]').click();
 await a.field('[data-arcade-action=invite]').waitFor({timeout:10000});await b.page.locator('.arcade-incoming').waitFor({state:'hidden'});
 await waitAfter(4650);
 await b.open();await b.field('[data-arcade-action=cpu]').click();await b.wait();
 await a.field('[data-arcade-action=invite]').click();await a.field('[data-arcade-action=cancel]').waitFor();
 const interruption=b.field('[data-invite-alert]');await interruption.waitFor();
 assert.equal(await b.screen.getAttribute('data-mode'),'cpu');assert.equal(await b.field('.arcade-start').isVisible(),false);
 await interruption.click();await b.field('[data-arcade-action=accept]').waitFor();
 assert.equal(await b.myName(),'QQ');
 await b.field('[data-arcade-action=accept]').click();
 await Promise.all([a.wait(),b.wait()]);
 const motionFrames=process.env.COUPLE_ARCADE_APPROVED_FRAMES==='1';
 if(motionFrames)for(const p of [a,b]){
  await p.page.waitForFunction(()=>document.querySelector('.arcade-screen').classList.contains('sprite-ready'));
  await p.page.evaluate(()=>{window.qaFrameTrail=[[],[]];new MutationObserver(records=>{
   for(const r of records){const k=Number(r.target.dataset.fighter),value=Number(r.target.dataset.spriteFrame);if(Number.isFinite(value))window.qaFrameTrail[k].push(value);}
  }).observe(document.querySelector('.arcade-screen'),{attributes:true,subtree:true,attributeFilter:['data-sprite-frame']});});
 }
 assert.equal(await a.myName(),'粥粥');assert.equal(await b.myName(),'QQ');
 assert.equal(await a.player(0).locator('b').textContent(),'粥粥');assert.equal(await b.player(0).locator('b').textContent(),'粥粥');
 assert.equal(await a.player(1).locator('b').textContent(),'QQ');assert.equal(await b.player(1).locator('b').textContent(),'QQ');
 const x0=await a.x(0);await a.page.keyboard.down('d');await a.page.waitForFunction(x=>parseFloat(document.querySelector('[data-fighter="0"]').style.getPropertyValue('--x'))>x+10,x0);await a.page.keyboard.up('d');
 await b.page.waitForFunction(x=>parseFloat(document.querySelector('[data-fighter="0"]').style.getPropertyValue('--x'))>x+10,x0);
 await a.page.keyboard.down('s');await a.actor(0).and(a.page.locator('[data-pose=crouch]')).waitFor();await a.page.keyboard.up('s');
 await a.page.keyboard.press('w');await a.actor(0).and(a.page.locator('[data-pose=jump]')).waitFor();await a.actor(0).and(a.page.locator('[data-pose=stand]')).waitFor();
 await a.page.keyboard.press('i');await Promise.all([a.screen.locator('.arcade-kiss').waitFor(),b.screen.locator('.arcade-kiss').waitFor()]);
 assert.equal(await b.hp(1),100);assert.equal(await b.hp(0),100);assert.ok(a.sent.some(p=>p.controls.kiss));

 if(motionFrames){
  const mobile=b;const cdp=await mobile.context.newCDPSession(mobile.page);
  const stable=()=>mobile.actor(1).and(mobile.page.locator('[data-pose=stand]')).waitFor();
  const box=await mobile.field('[data-key=crouch]').boundingBox();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});
  await mobile.actor(1).and(mobile.page.locator('[data-pose=crouch]')).waitFor();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await stable();
  for(const [key,pose] of [['jump','jump'],['light','punch'],['heavy','kick'],['kiss','kiss']]){
   const wait=mobile.actor(1).and(mobile.page.locator('[data-pose="'+pose+'"]')).waitFor();
   await mobile.field('[data-key="'+key+'"]').tap();await wait;await stable();
  }
  assert.equal(await mobile.hp(0),100);assert.equal(await mobile.hp(1),100);
  for(const frame of [3,4,6,7,8,9,12,13])assert.ok(await mobile.page.evaluate(n=>window.qaFrameTrail[1].includes(n),frame),'Missing touch-authored pose '+frame);
 }
 await a.page.keyboard.down('d');await a.page.waitForFunction(()=>{const [x,y]=[...document.querySelectorAll('[data-fighter]')].map(n=>parseFloat(n.style.getPropertyValue('--x')));return Math.abs(y-x)<11;});await a.page.keyboard.up('d');
 await a.page.keyboard.press('j');await b.page.waitForFunction(()=>Number(document.querySelector('[data-user="1"] .arcade-hp').getAttribute('aria-valuenow'))<100);
 assert.ok(a.sent.some(p=>p.controls.light));
 await a.actor(0).and(a.page.locator('[data-pose=stand]')).waitFor();
 await a.page.keyboard.down('d');
 await a.page.waitForFunction(()=>{const [x,y]=[...document.querySelectorAll('[data-fighter]')].map(n=>parseFloat(n.style.getPropertyValue('--x')));return Math.abs(y-x)<11;});
 await a.page.keyboard.up('d');await a.page.keyboard.press('k');
 await a.field('[data-key=special].charged').waitFor();
 await a.actor(0).and(a.page.locator('[data-pose=stand]')).waitFor();
 await a.page.keyboard.press('e');await waitAfter(250);
 assert.equal(a.sent.some(p=>p.controls.special),false);
 assert.match(await a.field('[data-key=special]').getAttribute('aria-label'),/Q/);
 await a.page.keyboard.press('q');
 await a.actor(0).and(a.page.locator('[data-pose=special]')).waitFor();
 assert.ok(a.sent.some(p=>p.controls.special));
 assert.ok(await b.actor(1).evaluate(n=>Number(n.dataset.damage)>0));
 assert.equal(await b.dialog.evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);
 if(motionFrames)for(const p of [a,b]){
  await p.page.waitForFunction(()=>window.qaFrameTrail[0].includes(11));
  for(const frame of [3,4,6,7,8,9,11,12,13])assert.ok(await p.page.evaluate(n=>window.qaFrameTrail[0].includes(n),frame),'Missing authored pose '+frame);
 }
 if(process.env.COUPLE_ARCADE_APPROVED_ART==='1'){
const frames=process.env.COUPLE_ARCADE_APPROVED_FRAMES==='1';
  for(const p of [a,b]){
   await p.page.waitForFunction(()=>[...document.querySelectorAll('.arcade-pose img')].every(n=>n.complete&&n.naturalWidth===384&&n.naturalHeight===650));
   if(frames){
    await p.page.waitForFunction(()=>document.querySelector('.arcade-screen').classList.contains('sprite-ready'));
    assert.equal(await p.screen.locator('[data-sprite-frame]').count(),2);
    assert.equal(await p.screen.locator('canvas').evaluate(c=>{
     const kd=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
     let opaque=0;for(let i=3;i<kd.length;i+=4*127)if(kd[i]>127)opaque++;
     return opaque>25;
    }),true);
   }else{
    assert.equal(await p.screen.evaluate(n=>n.classList.contains('sprite-ready')),false);
    assert.equal(await p.screen.locator('.arcade-pose img:visible').count(),2);
    assert.equal(await p.screen.locator('canvas').evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.every(n=>n===0)),true);
   }
  }

  const stamp=process.env.COUPLE_ARCADE_PRIVATE_SHOTS==='1';
  if(stamp)for(const [p,tag] of [[a,'Desktop'],[b,'Mobile']]){const file=path.join(os.tmpdir(),'CoupleSite-Arcade-Online-'+tag+'.png');await p.dialog.screenshot({path:file,animations:'disabled'});console.log('local screenshot',file);}
 }
 if(process.env.COUPLE_ARCADE_KO==='1')await knockOut(a,b);else await a.field('[data-menu]').click();
 if(process.env.COUPLE_ARCADE_KO!=='1'){await b.field('[data-headline]').filter({hasText:'你赢了'}).waitFor();
 await b.field('[data-arcade-action=invite]').waitFor();
 assert.equal(await b.field('.arcade-start').getAttribute('data-tone'),'win');}
 assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);
 await a.context.close();await b.context.close();
 console.log('PASS two separate authenticated browsers: passive invite/decline/accept, male/female roles, mirrored controls and damage, non-damage synchronized hearts, withdraw and replay interface');
}

async function results(browser,host){
 const a=await browserPage(browser,host,0),b=await browserPage(browser,host,1,390);
 await a.open();await b.open();
 function begin(){return Promise.all([a.wait(),b.wait()]);}
 async function replay(){
  await a.field('[data-arcade-action=invite]').click();
  await b.field('[data-arcade-action=accept]').click();
  await begin();
 }
 async function land(){
  await a.page.keyboard.down('d');
  await a.page.waitForFunction(()=>{const [x,y]=[...document.querySelectorAll('[data-fighter]')].map(n=>parseFloat(n.style.getPropertyValue('--x')));return Math.abs(y-x)<11;});
  await a.page.keyboard.up('d');await a.page.keyboard.press('k');
  await b.page.waitForFunction(()=>Number(document.querySelector('[data-user="1"] .arcade-hp').getAttribute('aria-valuenow'))<100);
 }
 host.accel(30);await replay();
 await a.field('[data-headline]').filter({hasText:'平局'}).waitFor();
 await b.field('[data-headline]').filter({hasText:'平局'}).waitFor();
 assert.equal(await a.field('.arcade-start').getAttribute('data-tone'),'draw');
 assert.equal(await b.field('.arcade-start').getAttribute('data-tone'),'draw');
 host.accel(1);await replay();await land();
 host.accel(30);
 await a.page.waitForFunction(()=>document.querySelector('[data-round]').textContent.includes('2')&&document.querySelector('.arcade-screen').dataset.phase==='fight');
 host.accel(1);await land();host.accel(30);
 await a.field('[data-headline]').filter({hasText:'你赢了'}).waitFor();
 await b.field('[data-headline]').filter({hasText:'输了'}).waitFor();
 assert.equal(await a.field('.arcade-start').getAttribute('data-tone'),'win');
 assert.equal(await b.field('.arcade-start').getAttribute('data-tone'),'loss');
 assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);
 await a.context.close();await b.context.close();console.log('PASS actual engine timeout draw, replay from previous result, two winning rounds, opposite victory and defeat');
}
async function narrow(browser,host){
 const p=await browserPage(browser,host,2,320,true);await p.open();
 assert.equal(await p.field('[data-arcade-action=invite]').count(),0);
 assert.equal(await p.field('[data-arcade-action=cpu]').isDisabled(),true);
 await p.field('[data-arcade-action=role-female]').tap();
 await p.field('[data-arcade-action=cpu]').tap();await p.wait();
 assert.equal(await p.myName(),'QQ');
 const jumping=p.field('[data-key=jump]');await jumping.tap();await p.actor(0).and(p.page.locator('[data-pose=jump]')).waitFor();
 assert.equal(await p.dialog.evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);
 await p.page.keyboard.press('Escape');await p.dialog.waitFor({state:'hidden'});
 await p.page.locator('[data-play=talk]').click();await p.field('[data-play-next=next]').click();
 assert.deepEqual(p.errors,[]);await p.context.close();console.log('PASS 320 reduced-motion: explicit unconfirmed-role choice, CPU-only fallback, touch jump, cleanup, chat entry intact');
}
(async()=>{
 const host=await local(),b=await chromium.launch({channel:'chrome',headless:true});
 try{await online(b,host);await narrow(b,host);if(process.env.COUPLE_ARCADE_RESULTS==='1')await results(b,host);}
 finally{await b.close();await host.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
