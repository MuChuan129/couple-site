
'use strict';
// Runs only against a disposable isolated fixture, never a running 3010.
const fs0=require('node:fs'),p0=require('node:path'),Module=require('node:module');
const stub=p0.resolve(__dirname,'check-arcade-browser.cjs');
let source=fs0.readFileSync(stub,'utf8');source=source.slice(0,source.lastIndexOf('(async()=>{'));
const routeFlag="'public/arcade-engine.js',";
if(!source.includes(routeFlag))throw Error('Fixture asset map changed');
source=source.replace(routeFlag,()=>routeFlag+"'public/mobile-games.js','public/mobile-games.css','public/match-three.js','public/match-three.css',");
source=source.replace("if(!allowed.has(rel)||!rel.startsWith('data/arcade-art/'))throw",()=>"if(allowed.has(rel)&&/^public\\/mobile-games\\.(?:js|css)$/.test(rel))return fs.promises[open](file,...args);if(!allowed.has(rel)||!rel.startsWith('data/arcade-art/'))throw");
const stateFlag=" const store={";
if(!source.includes(stateFlag))throw Error('Fixture auth store changed');
source=source.replace(stateFlag,()=>String.raw` const syntheticRuns=new Map();
 const matchThreeLeaderboard={settleExpired(){},load:owner=>syntheticRuns.get(owner),save:(owner,entry)=>syntheticRuns.set(owner,entry),read:()=>[],
  settle(owner,entry){const done={...entry,status:'finished'};syntheticRuns.set(owner,done);return done;}};
 const store={`).replace("matchThreeLeaderboard:{settleExpired(){}}","matchThreeLeaderboard");
source=source.replace("  if(name==='./arcade-online')return module;",()=>"  if(name==='./arcade-online')return module;\n  if(name==='./match-three')return require('../match-three');");
source+=String.raw`
const virtual='http://localhost:3010';
async function makeSession(browser,host,id,{phone=false,iframe=false}={}){
 const context=await browser.newContext({viewport:iframe?{width:1280,height:955}:phone?{width:393,height:852}:{width:1280,height:820},hasTouch:phone,reducedMotion:'reduce'});
 await context.addCookies([{name:'couple_session',value:'qa-arcade-'+id,url:virtual}]);
 const page=await context.newPage(), errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>Object.defineProperty(window,'EventSource',{value:undefined,configurable:true}));
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),p=url.pathname;
  if(url.origin!==virtual)return route.abort();
  if(/^\/(?:travel-checklist|couple-wheel)\.(?:js|css)$/.test(p))return route.fulfill({status:404});
  if(p==='/__layout-preview'){
   const headers={'Content-Type':'text/html','X-Layout-Preview':'iphone15pro','Referrer-Policy':'same-origin'};
   return route.fulfill({status:200,headers,body:req.method()==='HEAD'?'':fs.readFileSync(path.join(root,'public/layout-preview.html'))});
  }
  const h=await req.allHeaders();delete h.host;delete h.referer;if(h.origin)h.origin=host.origin;
  try{const response=await route.fetch({url:host.origin+p+url.search,headers:h,maxRedirects:0});return route.fulfill({response});}
  catch{return route.fulfill({status:502});}
 });
 await page.goto(virtual+'/#play');
 let view=page;
 if(iframe){
  await page.locator('#localLayoutPreview').click();await page.waitForURL(virtual+'/__layout-preview');view=page.frameLocator('iframe');
  assert.deepEqual(await view.locator('body').evaluate(()=>[innerWidth,innerHeight]),[393,852]);
 }
 await view.locator('body').evaluate(()=>new Promise((resolve,reject)=>{
  const until=performance.now()+3500;
  function at(){if(window.CoupleMobileGames)resolve();else if(performance.now()>=until)reject(Error('Mobile games installer is missing'));else requestAnimationFrame(at);}
  at();
 }));
 const shell=view.locator('#coupleMobileGame'),back=shell.getByRole('button',{name:'返回',exact:true});
 const card=kind=>view.locator('[data-play="'+kind+'"]');
 const ask=()=>view.locator('#siteConfirmDialog');
 const mounted=key=>shell.locator(key);
 return {context,page,view,shell,back,card,ask,mounted,errors};
}
async function rightDialog(p,kind,title){
 await p.card(kind).click();const dialog=p.view.locator('#playDialog');
 await dialog.waitFor();await dialog.locator(kind==='arcade'?'.arcade-app':'.match3').waitFor();
 assert.match(await dialog.textContent(),new RegExp(title));
 assert.equal(await p.shell.isVisible(),false);return dialog;
}
async function visibleShell(p,kind){
 await p.card(kind).click();await p.shell.waitFor();
 assert.equal(await p.view.locator('body').evaluate(()=>location.hash),'#game-'+kind);
 assert.equal(await p.view.locator('#playDialog').isVisible(),false);
 assert.equal(await p.shell.evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);
 assert.equal(await p.shell.getAttribute('role'),null); // A page, not a confirm modal.
}
async function verify(browser,host){
 const a=await makeSession(browser,host,0,{phone:true,iframe:true}),b=await makeSession(browser,host,1);
 try{
  await visibleShell(a,'match');
  await a.mounted('[data-start]').click();await a.mounted('[data-cell="0"]').waitFor();

  const readRun=async()=>{const r=await fetch(host.origin+'/api/match-three/current',{headers:{cookie:'couple_session=qa-arcade-0'}});assert.equal(r.status,200);return (await r.json()).game;};
  const initial=await readRun(),match=require('../match-three');
  let suggested;
  for(let a=0;a<64&&!suggested;a++)for(const b of [a%8<7?a+1:64,a+8]){
   if(b>=64||initial.obstacles[a]||initial.obstacles[b])continue;
   const moved=initial.board.slice();[moved[a],moved[b]]=[moved[b],moved[a]];
   if(match.findRuns(moved).length){suggested=[a,b];break;}
  }
  assert.ok(suggested);
  for(const i of suggested)await a.mounted('[data-cell="'+i+'"]').click();
  await a.mounted('[data-score]').filter({hasText:/^[1-9]/}).waitFor();
  const scored=await readRun();assert.equal(scored.id,initial.id);assert.ok(scored.score>0);
  await a.view.locator('body').evaluate(()=>new Promise(r=>setTimeout(r,100)));
  const pos=await a.shell.boundingBox();
  await a.page.mouse.click(pos.x+2,pos.y+pos.height-4);
  assert.equal(await a.shell.isVisible(),true);
  await a.back.click();
  await a.ask().getByText('离开正在进行的三消？',{exact:true}).waitFor();
  await a.ask().locator('#siteConfirmCancel').click();
  assert.equal(await a.shell.isVisible(),true);
  await a.view.locator('body').evaluate(()=>history.back());
  await a.ask().getByText('离开正在进行的三消？',{exact:true}).waitFor();
  assert.equal(await a.view.locator('body').evaluate(()=>location.hash),'#game-match');
  await a.ask().locator('#siteConfirmAccept').click();await a.shell.waitFor({state:'hidden'});
  await a.view.locator('body').evaluate(()=>new Promise((resolve,reject)=>{const stop=performance.now()+2000;function next(){if(location.hash==='#play')resolve();else if(performance.now()>stop)reject(Error('Unrestored hash'));else requestAnimationFrame(next);}next();}));
  await visibleShell(a,'match');await a.mounted('.match3-ready').waitFor({state:'hidden'});
  assert.equal(await a.mounted('[data-cell="63"]').isEnabled(),true);
  const resumed=await readRun();assert.equal(resumed.id,scored.id);assert.equal(resumed.score,scored.score);
  await a.back.click();await a.ask().locator('#siteConfirmAccept').click();await a.shell.waitFor({state:'hidden'});
  const desktop=await rightDialog(b,'match','开心三消');await b.page.keyboard.press('Escape');await desktop.waitFor({state:'hidden'});
  await visibleShell(a,'arcade');await a.mounted('[data-arcade-action=invite]').click();
  const desktopArcade=await rightDialog(b,'arcade','糖果擂台');
  await desktopArcade.locator('[data-arcade-action=accept]').click();
  await a.mounted('.arcade-screen[data-phase=fight]').waitFor();await desktopArcade.locator('.arcade-screen[data-phase=fight]').waitFor();
  const oldX=Number(await a.mounted('[data-fighter="0"]').evaluate(n=>parseFloat(n.style.getPropertyValue('--x'))));
  await a.mounted('.arcade-screen').focus();await a.page.keyboard.down('d');
  await a.mounted('[data-fighter="0"]').evaluate((n,old)=>new Promise((resolve,reject)=>{const until=performance.now()+4000;function run(){if(parseFloat(n.style.getPropertyValue('--x'))>old+2)resolve();else if(performance.now()>until)reject(Error('Page keyboard is disabled'));else requestAnimationFrame(run);}run();}),oldX);
  await a.page.keyboard.up('d');
  await a.back.click();await a.ask().getByText('退出正在进行的联机对局？',{exact:true}).waitFor();
  await a.ask().locator('#siteConfirmCancel').click();
  assert.equal(await a.shell.isVisible(),true);
  await a.back.click();await a.ask().locator('#siteConfirmAccept').click();await a.shell.waitFor({state:'hidden'});
  await desktopArcade.locator('[data-headline]').filter({hasText:'你赢了'}).waitFor();
  await b.page.keyboard.press('Escape');await desktopArcade.waitFor({state:'hidden'});
  assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);
  console.log('PASS real 393×852 layout, mobile routes, no blank-dismiss, Back + browser Back prompt, match resume, arcade keyboard, PvP quit/remote win, desktop dialogs unchanged');
 }finally{await a.context.close();await b.context.close();}
}
(async()=>{
 const host=await local(),browser=await chromium.launch({channel:'chrome',headless:true});
 try{await verify(browser,host);}finally{await browser.close();await host.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
`;
const m=new Module(stub);m.filename=stub;m.paths=Module._nodeModulePaths(p0.dirname(stub));m._compile(source,stub);
