
'use strict';

// Presence regressions with synthetic accounts and clocks only.
// server.js is evaluated against an in-memory store, fake verifier and no actual socket/filesystem.
// The browser (below) only sees explicit public bytes and these synthetic routes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {EventEmitter}=require('node:events');
const crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const createTogether=require('../together');
const root=path.resolve(__dirname,'..');
const examplePassword='qa-presence-test-only',loginProof='qa-deterministic-stub-never-used-outside-fixtures';
const A={id:'presence-qa-a',username:'qa-river',displayName:'合成河流',gender:'female',role:'user',active:true};
const B={id:'presence-qa-b',username:'qa-harbor',displayName:'合成港湾',gender:'male',role:'user',active:true};
const C={id:'presence-qa-c',username:'qa-forest',displayName:'合成树林',gender:'male',role:'user',active:true};
const args=process.argv.slice(2),opt=key=>args.find(x=>x.startsWith('--'+key+'='))?.split('=')[1];
function snapshotHash(label,body,want){
 const hash=crypto.createHash('sha256').update(body).digest('hex');
 if(want)assert.equal(hash,want.toLowerCase(),'Exact '+label);
 return hash;
}
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,active INTEGER,gender TEXT)');
 const people=new Map();
 for(const u of [A,B,C]){
   db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(u.id,u.username,u.displayName,1,u.gender);
   const salt='presence-test-'+u.id;
   people.set(u.id,{...u,salt,hash:crypto.scryptSync(examplePassword,salt,64).toString('hex')});
 }
 let t=Date.now();
 const now=()=>t,tick=delta=>{t+=delta};
 const tx=fn=>{db.exec('BEGIN');try{const x=fn();db.exec('COMMIT');return x}catch(e){db.exec('ROLLBACK');throw e}};
 const together=createTogether(db,tx,{clock:now,autoPrune:false});
 const raw=(u,action,fields={})=>together(u.id,{pair:together(u.id).pair,action,...fields});
 function pair(x,y){raw(x,'invite',{publicId:together(y.id).me.publicId});raw(y,'accept',{username:x.username});}
 function consent(u,on=true){return raw(u,'presence',{on});}
 pair(A,B);consent(A);consent(B);
 const store=Object.freeze({
   MEDIA_DIR:'qa-no-media-access',IMAGE_EXTENSIONS:Object.freeze({}),
   together,matchThreeLeaderboard:{settleExpired(){}},findUserByUsername:name=>[...people.values()].find(u=>u.username===name),
   getUserById:id=>people.get(id),getUserAvatar:()=>null,
   getPairIdentity:id=>{const peer=together(id).partner;const link=db.prepare('SELECT a,b FROM pairs WHERE a=? OR b=?').get(id,id);return peer&&link?{...peer,id:link.a===id?link.b:link.a}:null;},
   getSettings:()=>({}),readState:()=>({settings:{},photos:[],anniversaries:[]}),
   listPhotos:()=>[],heroMessages:{list:()=>({paired:false,scope:null,messages:[],serverNow:now()})},
 });
 return {db,raw,pair,consent,store,now,tick};
}
function service(source,fx){
 let route;
 class Clock extends Date{
   constructor(...p){super(...(p.length?p:[fx.now()]));}
   static now(){return fx.now()}
 }
 const mockedHttp={createServer(handler){assert.equal(route,undefined);route=handler;return {listen(){/* No port is bound */},once(){}}}};
 const denyFs=new Proxy({}, {get(){throw Error('unexpected fixture filesystem access')}});
 const allowed=new Map([['node:http',mockedHttp],['node:fs',denyFs],['node:path',path],['node:crypto',crypto],
   ['./database',fx.store],['./login-altcha',{createLoginAltcha:()=>({verify:(_source,proof)=>proof===loginProof?'ok':'invalid',issue:()=>{throw Error('no challenge issuing allowed')}})}]]);
 const sandbox={require:module=>{assert.ok(allowed.has(module),'Unapproved fixture module '+module);return allowed.get(module);},
   __dirname:'qa-no-real-data-root',URL,Buffer,Date:Clock,process:{env:{COUPLE_PORT:'1'}},Map,Set,
   console:{log(){},error(){}},setInterval:()=>({unref(){}}),setTimeout,clearTimeout};
 vm.runInNewContext(source,sandbox,{filename:'server.js (all I/O replaced by a synthetic fixture)'});
 assert.equal(typeof route,'function');
 async function request(method,url,cookie,body){
   assert.match(url,/^\/api\/(?:together(?:\?view=presence)?|logout|login|state|profile|me|danmaku)$/);
   let code=0,output,headers={};
   const req=new EventEmitter();
   req.method=method;req.url=url;req.socket={remoteAddress:'127.0.0.203'};
   req.headers={host:'localhost:3010',origin:'http://localhost:3010','sec-fetch-site':'same-origin',cookie:cookie||'',
     'content-type':'application/json'};
   const res={headersSent:false,setHeader(key,value){headers[key.toLowerCase()]=value},writeHead(status,extra){code=status;
     for(const[k,v] of Object.entries(extra||{}))headers[k.toLowerCase()]=v;this.headersSent=true},end(text){output=text?JSON.parse(text):null},destroy(e){throw e}};
   const pending=route(req,res);if(body!==undefined){req.emit('data',Buffer.from(JSON.stringify(body)));req.emit('end');}
   await pending;assert.ok(code>0,url+' gives a real response');return {code,headers,body:output};
 }
 async function login(person,previous){
   const r=await request('POST','/api/login',previous,{username:person.username,password:examplePassword,altcha:loginProof});
   assert.equal(r.code,200,'Only locally mocked credentials used');
   const cookie=r.headers['set-cookie']?.split(';')[0];
   assert.match(cookie,/^couple_session=[a-f0-9]{64}$/);return cookie;
 }
 const pulse=(cookie,user,other)=>request('POST','/api/together',cookie,
   {action:'pulse',pair:fx.store.together(user.id).pair,expectedUserId:(other||user).id});
 const view=(cookie,history=false)=>request('GET','/api/together'+(history?'?view=presence':''),cookie);
 const logout=cookie=>request('POST','/api/logout',cookie);
 return {request,login,pulse,view,logout};
}
const eye=(view,expected,label)=>{assert.equal(view.code,200,label);assert.equal(view.body.partnerOnline,expected,label)};
async function backend(source){
 const f=fixture();
 try{
   let api=service(source,f);
   const a=await api.login(A);
   f.raw(B,'pulse'); // A persisted legacy visit, but there has never been a live authenticated session for B.
   assert.equal(f.store.together(A.id,undefined,'presence').partnerOnline,true,'Negative control: base historical store would report online');
   eye(await api.view(a,true),false,'A recent historical record cannot make a never-signed-in account look online');
   const b1=await api.login(B);
   const start=await api.view(a,true);
   eye(start,false,'Even a new session with no verified pulse remains offline');
   assert.ok(start.body.presence[1].rows.length>=1,'Preserve the real synthetic online log separately from live state');
   const wrong=await api.pulse(b1,B,A);
   assert.equal(wrong.code,409);assert.equal(wrong.body.code,'presence-session-changed');
   eye(await api.view(a),false,'A stale tab cannot pulse under a different account');
   assert.equal((await api.pulse(a,A)).code,200);assert.equal((await api.pulse(b1,B)).code,200);
   eye(await api.view(a),true,'An independently authenticated partner pulse makes the other account online');
   eye(await api.view(b1),true,'Real pulses from both authenticated accounts show mutual live presence');
   const b2=await api.login(B);assert.notEqual(b1,b2);
   assert.equal((await api.pulse(b2,B)).code,200);
   await api.logout(b1);eye(await api.view(a),true,'Logging out one of two active cookies does not log the other out');
   assert.equal((await api.pulse(b1,B)).code,401);
   await api.logout(b2);eye(await api.view(a),false,'Last authenticated session logout flips the API immediately');
   const past=await api.view(a,true);assert.ok(past.body.presence[1].rows.length>=1);
   const b3=await api.login(B),bSeparate=await api.login(B);
   assert.equal((await api.pulse(b3,B)).code,200);assert.equal((await api.pulse(bSeparate,B)).code,200);
   const switched=await api.login(C,b3);
   assert.equal((await api.view(b3)).code,401,'On account replacement old browser cookie is invalidated');
   const stale=await api.pulse(switched,C,B);
   assert.equal(stale.code,409);assert.equal(stale.body.code,'presence-session-changed');
   eye(await api.view(a),true,'Replacing one browser cookie does not remove an independent live device');
   await api.logout(bSeparate);eye(await api.view(a),false,'Switched-away browser cannot continue representing the old partner');
   const fresh=await api.login(B);assert.equal((await api.pulse(fresh,B)).code,200);
   f.tick(29000);eye(await api.view(a),true,'A fresh lease still counts before its actual ~30s limit');
   f.tick(2000);eye(await api.view(a),false,'Closing/no more input cannot leave old green status after TTL');
   assert.equal((await api.pulse(fresh,B)).code,200);eye(await api.view(a),true,'The revocation regression starts from a genuinely live lease');
   assert.equal((await api.request('POST','/api/together',fresh,{pair:f.store.together(B.id).pair,action:'presence',on:false})).code,200);
   assert.equal((await api.pulse(fresh,B)).code,200);
   const blocked=await api.view(a,true);
   assert.equal(blocked.body.mutual,false);assert.equal(blocked.body.presence,null);
   assert.notEqual(blocked.body.partnerOnline,true,'Unconsented presence may never be disclosed as live');
   assert.equal((await api.request('POST','/api/together',fresh,{pair:f.store.together(B.id).pair,action:'presence',on:true})).code,200);
   eye(await api.view(a),false,'Consent restoration does not resurrect old or muted lease');
   f.raw(A,'unlink');
   f.pair(A,C);f.consent(A);f.consent(C);
   eye(await api.view(a),false,'New partner cannot inherit the previous pair lease or log');
   assert.equal((await api.pulse(switched,C)).code,200);eye(await api.view(a),true,'New pair starts only with its own valid/authenticated heartbeat');
   api=service(source,f);
   assert.equal((await api.view(a)).code,401,'A restart does not resurrect server sessions');
   const restored=await api.login(A);
   eye(await api.view(restored,true),false,'Restart + persisted recent rows must not repaint a partner green');
   console.log('PASS real API handler isolated: never-signed-in history, both users, cookie replacement, last logout, TTL, consent, changed relationship and restart');
 }finally{f.db.close()}
}
function serverSource(){
 const bytes=fs.readFileSync(path.join(root,'server.js'));
 console.log('Exact server source under fully mocked I/O',snapshotHash('server.js',bytes,opt('expect-server')));
 return bytes.toString();
}

const {chromium}=require('playwright');
const origin='http://localhost:3010';
const themeRoute=new Map([
 ['/', ['index.html','text/html','index','check-presence-html.html']],
 ['/space.css',['space.css','text/css','css']],
 ['/motion.js',['motion.js','text/javascript','motion']],
 ['/together.js',['together.js','text/javascript','together','check-presence-together.js']],
 ['/album-glass.js',['album-glass.js','text/javascript','bundle']],
 ['/lake.svg',['lake.svg','image/svg+xml','lake']],
]);
async function loadBrowserAssets(){
 const list=new Map(),staged=args.includes('--staged');
 for(const [route,[disk,mime,label,overlay]] of themeRoute){
   const res=await fetch(origin+route,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8500)});
   assert.equal(res.status,200);
   const body=staged&&overlay?fs.readFileSync(path.join(root,'frontend-react','dist-space-glass',args.includes('--history-stage')?overlay.replace('check-presence-','check-presence-history-'):overlay)):Buffer.from(await res.arrayBuffer());
   const hash=snapshotHash(label,body,opt('expect-'+label));
   const headers={'content-type':mime+'; charset=utf-8'};
   if(res.headers.has('content-security-policy'))headers['content-security-policy']=res.headers.get('content-security-policy');
   list.set(route,{body,headers});console.log(staged&&overlay?'Exact staged static':'Exact public static',route,hash);
 }
 return list;
}
async function observer(browser,assets,api,cookie,width=390){
 const context=await browser.newContext({viewport:{width,height:width<500?740:850},hasTouch:width<500,isMobile:width<500,
   reducedMotion:'reduce',serviceWorkers:'block'});
 const page=await context.newPage(),test={context,page,cookie,offline:false,calls:[],blocked:[],errors:[]};
 page.on('pageerror',e=>test.errors.push(e.message));page.setDefaultTimeout(9500);
 await context.routeWebSocket('**/*',socket=>{test.blocked.push('unexpected socket');return socket.close()});
 await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),m=req.method(),p=u.pathname;
   if(u.origin!==origin){test.blocked.push('external '+u.origin);return route.abort();}
   if(m==='GET'&&assets.has(p))return route.fulfill(assets.get(p));
   if(m==='GET'&&['/favicon.ico','/api/site-logo','/api/login-background'].includes(p))return route.fulfill({status:404,json:{}});
   if(m==='GET'&&p==='/api/state')return route.fulfill({json:{photos:[],anniversaries:[],settings:{}}});
   if(m==='GET'&&p==='/api/danmaku')return route.fulfill({json:{paired:false,scope:null,messages:[],serverNow:Date.now()}});
   if(m==='GET'&&p==='/api/together'||m==='POST'&&p==='/api/together'||
      m==='GET'&&(p==='/api/me'||p==='/api/profile')||m==='POST'&&p==='/api/logout'){
     const body=m==='POST'&&p==='/api/together'?req.postDataJSON():undefined;
     if(body&&body.action!=='pulse'&&body.action!=='takePoke'){
       test.blocked.push('unrequested action '+body.action);return route.abort();
     }
     const suffix=p==='/api/together'&&u.searchParams.get('view')==='presence'?'?view=presence':'';
     const call={p,m,at:Date.now(),body};test.calls.push(call);
     if(test.offline&&p==='/api/together'){call.code=0;return route.abort('internetdisconnected');}
     const answer=await api.request(m,p+suffix,test.cookie,body);call.code=answer.code;
     if(p==='/api/together')call.online=answer.body.partnerOnline;
     return route.fulfill({status:answer.code,json:answer.body});
   }
   test.blocked.push(m+' '+p);return route.abort();
 });
 await page.goto(origin+'/',{waitUntil:'domcontentloaded'});await page.locator('#app').waitFor();
 test.end=async()=>{const state=await context.storageState();await context.close();assert.deepEqual(state.cookies,[]);
   assert.deepEqual(test.errors,[]);assert.deepEqual(test.blocked,[]);};
 return test;
}
const indicator='#accountPeerOnline';
async function displayed(test,match){
 if(match!==null)await test.page.locator(indicator+'[data-connected="'+match+'"]').waitFor();
 else await test.page.waitForFunction(s=>{
   const el=document.querySelector(s);
   return !el||el.hidden||(!el.hasAttribute('data-connected')&&!/当前不在线/.test(el.textContent));
 },indicator);
 if(match===true)assert.match(await test.page.locator(indicator).textContent(),/当前在线/);
 if(match===false)assert.match(await test.page.locator(indicator).textContent(),/当前不在线/);
}
async function focusNetwork(page,event='visibilitychange'){
 await page.evaluate(ev=>(ev==='visibilitychange'?document:window).dispatchEvent(new Event(ev)),event);
}
const waitMs=ms=>new Promise(r=>setTimeout(r,ms));

async function filtersAndVisibility(browser,assets,api,fx){
 const a=await api.login(A),b=await api.login(B);
 await api.pulse(b,B);const obs=await observer(browser,assets,api,a,opt('width')?Number(opt('width')):390);
 try{
  const p=obs.page;await displayed(obs,true);
  await p.locator('button[data-tool="presence"]').press('Enter');
  await p.locator('#dailyDialog[open] #visitDay').waitFor();
  await p.locator('#history .line').filter({hasText:B.displayName}).locator('.live').waitFor();
  assert.ok(await p.locator('#visitDay option').count()>1);
  await p.locator('#visitDay').selectOption({index:1});
  // A real network disturbance drops live paint but leaves the history filter mounted.
  obs.offline=true;await focusNetwork(p,'online');await displayed(obs,null);
  await p.locator('#history').filter({hasText:'暂时无法获取在线状态'}).waitFor();
  await p.locator('#visitDay').selectOption({index:0});await p.locator('#visitDay').selectOption({index:1});
  const kept=await p.locator('#visitDay').inputValue();
  const afterFilter=await p.locator('#history').textContent();
  assert.match(afterFilter,/暂时无法获取在线状态|正在确认在线状态/,'Local filter must not redraw a stale green or fake offline: '+afterFilter);
  assert.equal(await p.locator('#history .live').count(),0);
  obs.offline=false;await focusNetwork(p,'online');await displayed(obs,true);
  await p.locator('#history .line').filter({hasText:B.displayName}).locator('.live').waitFor();
  assert.equal(await p.locator('#visitDay').inputValue(),kept,'Fresh snapshots preserve original date selection');
  await p.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await displayed(obs,null);
  const hiddenCount=obs.calls.length;await waitMs(4550);
  assert.equal(obs.calls.length,hiddenCount,'Background visibility pauses all periodic presence requests');
  await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
  await displayed(obs,true);
  await waitMs(120);
  const attempts=obs.calls.length;
  await p.evaluate(()=>{for(let i=0;i<8;i++)window.dispatchEvent(new Event('online'))});
  await displayed(obs,true);
  const newCalls=obs.calls.slice(attempts).filter(c=>c.p==='/api/together');
  assert.ok(newCalls.length>0&&newCalls.length<=4);
  assert.ok(newCalls.filter(c=>c.body?.action==='pulse').length<=1,'Rapid triggers cannot run a heartbeat for each event');
  obs.cookie=await api.login(C,obs.cookie);
  await focusNetwork(p,'online');
  await p.locator('#accountNickname').filter({hasText:C.displayName}).waitFor();
  await displayed(obs,null);
  assert.equal(await p.locator('#partnerIdentity').isVisible(),false,'Switching accounts refreshes UI and cannot leave the former other half green');
  console.log('PASS filter stays unknown and selected across network failure, visibility, rapid events, and account switch reload');
 }finally{await obs.end()}
}

async function browserPresence(source){
 const assets=await loadBrowserAssets();
 const f=fixture(),api=service(source,f);
 const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
 try{
  if(args.includes('--filter-only')){await filtersAndVisibility(browser,assets,api,f);return;}
  const a=await api.login(A),obs=await observer(browser,assets,api,a,opt('width')?Number(opt('width')):390);
  try{
    f.raw(B,'pulse');
    await displayed(obs,false);
    const measurements=[];
    // Real wall time, distributed across a four-second idle poll. No fake clocks
    // or forced polling are used between logout acknowledgement and repaint.
    for(const intended of [200,1150,2150,3300]){
      const b=await api.login(B);assert.equal((await api.pulse(b,B)).code,200);
      await focusNetwork(obs.page);
      await displayed(obs,true);
      const anchor=obs.calls.findLast(c=>c.p==='/api/together'&&c.online===true);
      assert.ok(anchor,'A real page status sync prepares each latency sample');
      await waitMs(Math.max(0,anchor.at+intended-Date.now()));
      const phase=Date.now()-anchor.at;
      const out=await api.logout(b),start=Date.now();
      assert.equal(out.code,200);
      eye(await api.view(a),false,'Call scoped to the authenticated observer, before UI polls');
      await displayed(obs,false);
      measurements.push({phase,latency:Date.now()-start});
    }
    const order=measurements.map(x=>x.latency).sort((l,r)=>l-r),p50=(order[1]+order[2])/2,max=order.at(-1);
    assert.ok(max<=5900,'Observed logout should clear promptly while visible and mutually enabled: '+JSON.stringify(measurements));
    assert.ok(measurements.every(s=>s.phase<4050),'Each sampled logout happens within the intended current poll: '+JSON.stringify(measurements));
    assert.ok(Math.max(...measurements.map(x=>x.phase))-Math.min(...measurements.map(x=>x.phase))>=2200,'Four genuine phases in different parts of the actual polling window');
    console.log('PASS real browser visible logout sample (ms)',JSON.stringify({measurements,p50,max}));
    const b=await api.login(B);await api.pulse(b,B);await focusNetwork(obs.page);await displayed(obs,true);
    const previous=obs.calls.length;obs.offline=true;await focusNetwork(obs.page);
    await obs.page.waitForFunction(s=>document.querySelector(s)?.dataset.connected!=='true',indicator,{timeout:8500});
    await displayed(obs,null);
    assert.ok(obs.calls.slice(previous).some(call=>call.code===0),'Real page made one of the synthetic failed network requests');
    obs.offline=false;const resume=Date.now();await focusNetwork(obs.page,'online');await displayed(obs,true);
    assert.ok(Date.now()-resume<2600,'An online/focus event restores checked state promptly');
    await api.request('POST','/api/together',b,{pair:f.store.together(B.id).pair,action:'presence',on:false});
    await focusNetwork(obs.page);await displayed(obs,null);
    const forbidden=await api.view(a,true);
    assert.ok(!forbidden.body.mutual&&forbidden.body.presence===null);
    assert.ok(obs.calls.some(c=>c.m==='POST'&&c.body?.action==='pulse'&&c.body.expectedUserId===A.id),
      'The actual frontend attaches the ID of its rendered signed-in account to pulses');
    console.log('PASS real browser unauthorized/failed transport hides green without bogus offline; focus and online restore actual mutual status');
  }finally{await obs.end()}
  if(!args.includes('--timing-only')){
    const isolated=fixture();
    try{await filtersAndVisibility(browser,assets,service(source,isolated),isolated);}finally{isolated.db.close();}
  }
 }finally{await browser.close();f.db.close()}
}

async function main(){const source=serverSource();if(!args.includes('--browser-only'))await backend(source);if(args.includes('--browser')||args.includes('--browser-only'))await browserPresence(source);}
main().catch(e=>{console.error(e);process.exitCode=1});
