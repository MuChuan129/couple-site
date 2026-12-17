
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const {Readable,Writable}=require('node:stream'),{chromium}=require('playwright');
const project=path.resolve(__dirname,'..'),local='http://localhost:3010',production='https://production-fixture.test';
const mock={id:'layout-qa',username:'layout_tester',displayName:'布局测试',role:'user',gender:'female',active:true,salt:'synthetic-fixture-salt'};
mock.hash=crypto.scryptSync('synthetic-layout-only',mock.salt,64).toString('hex');
const files=new Set(['public/index.html','public/layout-preview.html','public/space.css','public/motion.js','public/album-glass.js','public/together.js','public/lake.svg','public/login-altcha.js','public/altcha-local.js','public/arcade.js','public/arcade.css','public/arcade-engine.js','public/diary.js','public/diary.css']);
const fixtureFs=new Proxy({}, {get(_,key){
 if(key!=='createReadStream')throw Error('Unexpected fixture filesystem operation: '+String(key));
 return p=>{const name=path.relative(project,p).replaceAll(path.sep,'/');if(!files.has(name))throw Error('Unexpected file: '+name);return fs.createReadStream(p);};
}});
function fixture(){
 let handler;
 const store={MEDIA_DIR:'never',IMAGE_EXTENSIONS:{},matchThreeLeaderboard:{settleExpired(){}},getUserById:id=>id===mock.id?mock:null,findUserByUsername:name=>name===mock.username?mock:null,getUserAvatar:()=>null,getPairIdentity:()=>null,getArcadePair:()=>null,
 together:()=>({me:{...mock,name:mock.displayName},pair:null,partner:null,pairEligibility:'unpaired',mutual:false,periodAccess:'setup',sign:null}),
 getSettings:()=>({}),getHeroImage:()=>null,heroMessages:{list:()=>({paired:false,messages:[],permanent:null,serverNow:Date.now()})},
 readState:()=>({settings:{title:'布局测试空间'},photos:[],anniversaries:[
  {id:'a',title:'相恋时间',date:'2025-05-22',note:'虚构纪念日'},
  {id:'b',title:'湖边散步',date:'2027-06-02',note:'虚构纪念日'},
  {id:'c',title:'第一次看雪',date:'2025-12-16',note:'虚构纪念日'}
 ]})};
 const box={__dirname:project,URL,Buffer,process:{env:{}},console,setInterval:()=>({unref(){}}),clearInterval,require(name){
  if(name==='node:http')return {createServer(fn){handler=fn;return {listen(){},once(){}}}};
  if(name==='node:fs')return fixtureFs;
  if(name==='./database')return store;
  if(name==='./login-altcha')return {createLoginAltcha:()=>({verify:(_source,proof)=>proof==='synthetic-verifier-result'?'ok':'invalid'})};
  return require(name);
 }};
 vm.runInNewContext(fs.readFileSync(path.join(project,'server.js'),'utf8'),box);
 async function run({url,method='GET',headers={},body,remote='127.0.0.1'}){
  const parsed=new URL(url),req=Readable.from(body?[Buffer.from(body)]:[]),r={},chunks=[];
  Object.assign(req,{url:parsed.pathname+parsed.search,method,socket:{remoteAddress:remote},headers:{host:parsed.host,...headers}});
  const res=new Writable({write(chunk,_,next){chunks.push(chunk);next();}});
  res.writeHead=(status,headers)=>Object.assign(r,{status,headers:{...r.headers,...headers}});
  res.setHeader=(name,v)=>{r.headers={...r.headers,[name]:v};};
  const done=new Promise((resolve,reject)=>res.on('finish',resolve).on('error',reject));
  await handler(req,res);await done;return {...r,body:Buffer.concat(chunks)};
 }
 return {run};
}
async function verifyShortcutRow(scope,mobile){
 const daily=scope.locator('#daily'),tiles=daily.locator(':scope > button');
 await daily.getByRole('button',{name:/\u65e5\u8bb0\u672c/}).waitFor();
 const state=await tiles.evaluateAll(rows=>rows.map(row=>{
   const labels=[...row.querySelectorAll(':scope > span > small')];
   const cy=(node)=>{const r=node.getBoundingClientRect();return (r.top+r.bottom)/2;};
   return {title:row.querySelector('b').innerText,secondary:labels.filter(el=>getComputedStyle(el).display!=='none').map(el=>el.innerText),
   iconDelta:Math.abs(cy(row.querySelector('svg'))-cy(row)),
    titleDelta:Math.abs(cy(row.querySelector('b'))-cy(row))};
 }));
 assert.equal(state.length,4);
 assert.equal(state[3].title,mobile?'\u7ad9\u5185\u6d3b\u52a8':'\u8fd1 3 \u5929 \u00b7 \u7ad9\u5185\u6d3b\u52a8');
 if(mobile)assert.ok(state.every(tile=>!tile.secondary.length&&tile.iconDelta<1&&tile.titleDelta<1),JSON.stringify(state));
 else assert.ok(state.every(tile=>tile.secondary.some(Boolean)),JSON.stringify(state));
 const layout=await daily.evaluate(el=>{
   const rect=el.getBoundingClientRect(), buttons=[...el.querySelectorAll(':scope > button')];
   return {width:innerWidth,height:rect.height,rows:buttons.map(x=>x.getBoundingClientRect().height),
     clips:buttons.map(x=>{const b=x.querySelector('b');return b.scrollWidth>b.clientWidth;})};
 });
 assert.equal(layout.height,mobile?96:120,JSON.stringify(layout));
 assert.ok(layout.rows.every(h=>h===(mobile?44:68))&&!layout.clips.some(Boolean),JSON.stringify(layout));
 console.log('Daily shortcuts',layout);
 return {daily,tiles};
}
async function browserCase(browser,fx){
 const ctx=await browser.newContext({viewport:{width:1280,height:760},reducedMotion:'reduce'});
 const errors=[],page=await ctx.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname;
  if(![local,production].includes(u.origin))return route.abort();
  if(p==='/favicon.ico'||p==='/api/login-background'||p==='/api/site-logo')return route.fulfill({status:404});
  if(p==='/login-altcha.js')return route.fulfill({contentType:'text/javascript',body:"export function createLoginAltcha(){return {verify:async()=> 'synthetic-verifier-result'}}"});
  if(p.startsWith('/api/arcade/'))return route.fulfill({status:404});
  const requestHeaders=await req.allHeaders();delete requestHeaders.host;
  const response=await fx.run({url:req.url(),method:req.method(),headers:requestHeaders,body:req.postData()});
  return route.fulfill({status:response.status,headers:response.headers,body:response.body});
 });
 await page.goto(local);await page.locator('#login').waitFor();await page.locator('#localLayoutPreview').click();
 await page.waitForURL(local+'/__layout-preview');
 await page.evaluate(()=>window.postMessage({type:'couple-local-layout-exit'},location.origin));
 assert.equal(page.url(),local+'/__layout-preview');
 const inner=page.frameLocator('iframe');
 await inner.locator('#login').waitFor();assert.equal(page.frames().length,2);
 const viewportScrollbars=()=>inner.locator('html').evaluate(html=>({
  marker:html.hasAttribute('data-local-iphone-frame'),width:getComputedStyle(html).scrollbarWidth,
  webkit:getComputedStyle(html,'::-webkit-scrollbar').display,viewport:innerWidth,client:html.clientWidth
 }));
 assert.deepEqual(await viewportScrollbars(),{marker:true,width:'none',webkit:'none',viewport:393,client:393});
 assert.deepEqual(await inner.locator('body').evaluate(()=>[innerWidth,innerHeight,matchMedia('(max-width:420px)').matches]),[393,852,true]);
 assert.equal(await inner.locator('#localLayoutPreview').count(),0);
 await inner.locator('#username').fill(mock.username);await inner.locator('#password').fill('synthetic-layout-only');
 await inner.locator('#loginBtn').click();const nav=inner.locator('.space-nav');await nav.waitFor();
 await page.mouse.move(1,1);
 const mobileTiles=await verifyShortcutRow(inner,true);
 await mobileTiles.tiles.nth(3).click();
 const presenceDialog=inner.locator('#dailyDialog');
 await presenceDialog.waitFor();
 assert.match(await presenceDialog.locator('#dailyTitle').innerText(),/3/,'Modal still shows the original activity period');
 await presenceDialog.locator('[data-close-dialog]').click();
 await presenceDialog.waitFor({state:'hidden'});

 assert.deepEqual(await viewportScrollbars(),{marker:true,width:'none',webkit:'none',viewport:393,client:393});
 await inner.locator('body').evaluate(()=>window.scrollTo(0,0));
 const frameBox=await page.locator('iframe').boundingBox();
 await page.mouse.move(frameBox.x+frameBox.width*.5,frameBox.y+frameBox.height*.62);
 await page.mouse.wheel(0,420);
 const child=page.frames().find(f=>f!==page.mainFrame());
 await child.waitForFunction(()=>scrollY>100);
 await inner.locator('body').press('PageDown');
 await child.waitForFunction(()=>scrollY>490);
 await inner.locator('body').evaluate(()=>window.scrollTo(0,0));
 const touch=await ctx.newCDPSession(page);
 try{
  await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  const x=frameBox.x+frameBox.width*.55,y=frameBox.y+frameBox.height*.78;
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  for(let i=1;i<=7;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*30}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await child.waitForFunction(()=>scrollY>80);
 }finally{
  await touch.send('Emulation.setTouchEmulationEnabled',{enabled:false});await touch.detach();
 }

 for(const name of ['overview','daily','memories','timeline','play']){
  await nav.locator('[href="#'+name+'"]').click();
  await inner.locator('body').evaluate((_,hash)=>new Promise(resolve=>{
   if(location.hash===hash)return resolve();addEventListener('hashchange',resolve,{once:true});
  }),'#'+name);
 }
 const cookies=await ctx.cookies();assert.equal(cookies.filter(c=>c.name==='couple_session').length,1);
 await page.reload();await inner.locator('.space-nav').waitFor();
 assert.deepEqual(await inner.locator('body').evaluate(()=>[innerWidth,innerHeight]),[393,852]);
 await page.getByRole('button',{name:'返回网页版'}).click();await page.waitForURL(local+'/');
 await page.locator('.space-nav').waitFor();
 assert.equal(page.frames().length,1);assert.equal(await page.evaluate(()=>matchMedia('(max-width:420px)').matches),false);
 const desktopTiles=await verifyShortcutRow(page,false);
 await desktopTiles.tiles.nth(0).press('Enter');
 await page.locator('#dailyDialog').waitFor();
 await page.locator('#dailyDialog [data-close-dialog]').click();
 await page.locator('#dailyDialog').waitFor({state:'hidden'});
 await page.setViewportSize({width:320,height:820});
 await page.mouse.move(1,1);
 const narrowTiles=await verifyShortcutRow(page,true);
 await narrowTiles.tiles.nth(2).press('Enter');
 await page.locator('#dailyDialog').waitFor();
 await page.locator('#dailyDialog [data-close-dialog]').click();
 await page.locator('#dailyDialog').waitFor({state:'hidden'});
 await page.setViewportSize({width:1280,height:760});

 assert.deepEqual(await page.locator('html').evaluate(e=>[e.hasAttribute('data-local-iphone-frame'),getComputedStyle(e).scrollbarWidth]),[false,'auto']);
 await page.goto(local+'/?__iphone_layout=1');await page.locator('.space-nav').waitFor();
 assert.equal(await page.locator('html').getAttribute('data-local-iphone-frame'),null);
 await page.goto(local);await page.locator('.space-nav').waitFor();
 await page.locator('.space-nav [href="#timeline"]').click();
 await page.waitForFunction(()=>location.hash==='#timeline'&&scrollY>600);
 const old=await page.evaluate(()=>({scroll:scrollY,url:location.href}));
 await page.locator('#localLayoutPreview').click();await inner.locator('.space-nav').waitFor();
 assert.equal(await inner.locator('body').evaluate(()=>location.hash),'#timeline');
 await page.keyboard.press('Escape');await page.waitForURL(old.url);
 await page.waitForFunction(y=>Math.abs(scrollY-y)<2,old.scroll);
 assert.equal(await page.locator('#app:visible').count(),1);
 await page.evaluate(()=>sessionStorage.setItem('couple.local-layout-preview.v1',JSON.stringify({url:'//elsewhere.test/#play',x:0,y:0,time:Date.now()})));
 await page.goto(local+'/__layout-preview');await inner.locator('.space-nav').waitFor();
 assert.equal(await inner.locator('body').evaluate(()=>location.origin),local);
 await page.getByRole('button',{name:'返回网页版'}).click();await page.waitForURL(local+'/');
 await page.goto(production);await page.locator('#login').waitFor();
 assert.equal(await page.locator('#localLayoutPreview').count(),0);
 assert.deepEqual(errors,[]);await ctx.close();
 console.log('PASS hidden 0px gutter, wheel/keyboard/touch scroll, one framed app, real 393×852 media query, synthetic auth shared with Web and after refresh, all five anchors, Web/Esc URL and scroll restoration, production no launcher');
}
(async()=>{
 const f=fixture();
 for(const denied of [{url:production+'/__layout-preview'},{url:local+'/__layout-preview',remote:'203.0.113.3'},{url:local+'/__layout-preview',headers:{'x-forwarded-host':'abc.test'}},{url:local+'/__layout-preview',headers:{'sec-fetch-site':'cross-site'}}]){
  const r=await f.run(denied);assert.equal(r.status,404);assert.equal(r.headers['X-Layout-Preview'],undefined);
 }
 const r=await f.run({url:local+'/__layout-preview',method:'HEAD'});
 assert.equal(r.status,200);assert.equal(r.headers['X-Layout-Preview'],'iphone15pro');assert.equal(r.body.length,0);
 const wrapping=await f.run({url:local+'/__layout-preview'}),original=await f.run({url:local+'/'});
 assert.equal(wrapping.headers['X-Frame-Options'],'DENY');assert.match(wrapping.headers['Content-Security-Policy'],/frame-ancestors 'none'/);assert.equal(original.headers['X-Frame-Options'],undefined);
 const b=await chromium.launch({channel:'chrome',headless:true});try{await browserCase(b,f);}finally{await b.close();}
 console.log('PASS route is loopback-only; original security headers unchanged');
})().catch(e=>{console.error(e);process.exitCode=1;});
