'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const os=require('node:os'),{Readable,Writable}=require('node:stream'),{DatabaseSync}=require('node:sqlite'),{chromium}=require('playwright');
const root=path.join(__dirname,'..'),origin='http://match-three.test';
const mod=require('../match-three'),store=require('../match-three-leaderboard');
const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,display_name TEXT,active INTEGER)");
const scores=store(db);const users=new Map();
const apis={'/api/state':{settings:{},photos:[],anniversaries:[]},'/api/danmaku':{paired:false,messages:[],permanent:null,serverNow:Date.now()}};
let handler,time=0;
const box={__dirname:root,URL,Buffer,process:{env:{}},console,setInterval:()=>({unref(){}}),clearInterval,require(id){
 if(id==='node:http')return {createServer(fn){handler=fn;return{listen(){},once(){}}}};
 if(id==='./database')return {MEDIA_DIR:'never',IMAGE_EXTENSIONS:{},getUserById:id=>users.get(id)||null,matchThreeLeaderboard:scores};
 if(id==='./login-altcha')return {createLoginAltcha:()=>({})};
 if(id==='./match-three')return {createMatchThree:(leaderboard)=>mod.createMatchThree(leaderboard,{now:()=>Date.now()+time,seed:()=>73059})};
 return require(id);
}};
const sessions=vm.runInNewContext(fs.readFileSync(path.join(root,'server.js'),'utf8')+'\nsessions;',box);
async function proxy(url,method='GET',body,host='match-three.test',user){
 const req=Readable.from(body?[Buffer.from(body)]:[]);
 Object.assign(req,{url,method,headers:{cookie:'couple_session=test-'+user,host,...(body?{origin,'content-type':'application/json','content-length':String(Buffer.byteLength(body))}:{})}});
 const chunks=[],r={};
 const res=new Writable({write(chunk,enc,next){chunks.push(chunk);next();}});
 res.writeHead=(status,headers)=>Object.assign(r,{status,headers});
 const done=new Promise((resolve,reject)=>res.on('finish',resolve).on('error',reject));
 await handler(req,res);await done;
 return {...r,body:Buffer.concat(chunks)};
}
const key=p=>'/api/match-three/'+p;
function findSwap(game,match=true){ const {board,obstacles}=game;
 for(let a=0;a<64;a++)for(const b of [a%8<7?a+1:64,a+8]){
  if(b>=64||obstacles[a]||obstacles[b])continue;
  const arr=board.slice();[arr[a],arr[b]]=[arr[b],arr[a]];
  const passes=[board[a].special,board[b].special].every(Boolean)||[board[a].special,board[b].special].includes('rainbow')||mod.findRuns(arr).length>0;
  if(passes===match)return [a,b];
 }
 if(match)throw Error('No available match');
}

async function scenario(browser,width,mobile,reduce){
 const offline=width===360;
 const user='qa'+width, me={id:user,username:user,displayName:'蜜桃'+width,gender:'female',role:'user',active:true};
 db.prepare("INSERT INTO users VALUES (?, ?, 1)").run(user,me.displayName);
 sessions.set('test-'+user,{userId:user,expires:Date.now()+600000});users.set(user,me);
 const ctx=await browser.newContext({viewport:{width,height:830},hasTouch:mobile,isMobile:mobile,reducedMotion:reduce?'reduce':'no-preference'});
 const errors=[],page=await ctx.newPage();
 let game;
 const logged=[];
 page.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',async route=>{
  const r=route.request(),u=new URL(r.url()),a=u.pathname;
  if(u.origin!==origin){errors.push('outbound '+r.url());return route.abort();}
  if(a==='/api/me'||a==='/api/profile')return route.fulfill({json:me});
  if(a==='/api/together')return route.fulfill({json:{me,pair:null,partner:null,pairEligibility:'unpaired',mutual:false,periodAccess:'setup'}});
  if(Object.hasOwn(apis,a))return route.fulfill({json:apis[a]});
  if(a==='/favicon.ico')return route.fulfill({status:204});
  const ok=['/','/space.css','/motion.js','/album-glass.js','/together.js','/lake.svg','/altcha-local.js','/login-altcha.js','/match-three.js','/match-three.css','/arcade.js','/arcade-engine.js','/arcade.css'].includes(a)||a.startsWith('/api/match-three/');
  if(!ok||offline&&a===key('current'))return route.fulfill({status:404});
  const res=await proxy(a+u.search,r.method(),r.postData(),'match-three.test',user);
  if(a.startsWith('/api/match-three/')){
   const json=JSON.parse(res.body.toString());logged.push([a+u.search,res.status,json]);if(json.game)game=json.game;
  }
  return route.fulfill({status:res.status,headers:res.headers,body:res.body});
 });
 const idle=()=>page.waitForFunction(()=>document.querySelector('.match3-board')?.getAttribute('aria-busy')==='false');
 await page.goto(origin);const gameDialog=page.locator('#playDialog');
 const open=()=>page.locator('[data-play=match]').click();
 await open();await idle();
 if(offline){
  assert.equal(await page.locator('[data-start]').isDisabled(),true);
  assert.match(await page.locator('.match3-tip').textContent(),/不支持计时版/);
  await ctx.close();console.log('PASS old server gates game');return;
 }
 const duration=width===390?5:width===320?10:3;
 await page.locator('[data-duration="'+duration+'"]').click();await page.locator('[data-start]').click();await idle();
 await page.locator('[data-cell="63"]:enabled').waitFor();
 assert.equal(game.board.length,64);assert.equal(game.duration,duration);
 assert.equal(await page.locator('[data-duration="'+duration+'"]').isDisabled(),true);
 assert.ok(await page.locator('[data-ice="2"]').count());
 if(width===1280){
  const ice=game.obstacles.findIndex((o,i)=>o>0&&(i%8>0&&!game.obstacles[i-1]||i%8<7&&!game.obstacles[i+1]||!game.obstacles[i-8]||!game.obstacles[i+8]));
  const neighbor=[ice%8>0?ice-1:-1,ice%8<7?ice+1:-1,ice-8,ice+8].find(i=>i>=0&&i<64&&!game.obstacles[i]);
  assert.ok(ice>=0&&neighbor!==undefined);
  const tile=i=>page.locator('[data-cell="'+i+'"]'),moves=()=>logged.filter(([p])=>p===key('move')).length;
  const before=moves();
  await tile(ice).focus();await page.keyboard.press('Space');
  assert.equal(await tile(ice).getAttribute('aria-pressed'),'false');
  assert.equal(await tile(ice).getAttribute('aria-disabled'),'true');
  await page.waitForFunction(()=>document.querySelector('.match3-tip')?.textContent.includes('冰冻动物不能移动'));
  await tile(neighbor).click();await tile(ice).focus();await page.keyboard.press('Enter');
  assert.equal(moves(),before);await page.keyboard.press('Escape');
  const initialIce=game.obstacles.slice();
  const [a,b]=findSwap(game);await page.locator('[data-cell="'+a+'"]').click();await page.locator('[data-cell="'+b+'"]').click();await idle();
  assert.ok(game.score>0);assert.ok(logged.find(([p,,j])=>p===key('move')&&j.steps.some(s=>s.drops.some(d=>d.from==null))));
  for(let step=0;step<6&&!game.obstacles.some((o,i)=>o===0&&initialIce[i]>0);step++){const [x,y]=findSwap(game);await tile(x).click();await tile(y).click();await idle();}
  const melted=game.obstacles.findIndex((o,i)=>o===0&&initialIce[i]>0);assert.ok(melted>=0,'At least one frozen tile thawed');assert.equal(await tile(melted).getAttribute('aria-disabled'),'false');await tile(melted).click();assert.equal(await tile(melted).getAttribute('aria-pressed'),'true');await page.keyboard.press('Escape');
  const rejected=findSwap(game,false);
  if(rejected){const [c,d]=rejected,revision=game.revision;await page.locator('[data-cell="'+c+'"]').click();await page.locator('[data-cell="'+d+'"]').click();await idle();assert.equal(game.revision,revision);assert.match(await page.locator('.match3-tip').textContent(),/没有连成三个/);}
  const firstId=game.id;
  await page.keyboard.press('Escape');await gameDialog.waitFor({state:'hidden'});
  time=game.endsAt-Date.now()-3600;await open();await idle();assert.equal(game.id,firstId);
  await page.waitForFunction(()=>document.querySelector('[data-clock]')?.classList.contains('urgent'));
  await page.waitForFunction(()=>document.querySelector('.match3-tip')?.textContent.includes('已由服务器结算'));
  await page.waitForFunction(()=>document.querySelector('.match3-ranks ol')?.textContent.includes('蜜桃1280'));
  assert.equal(game.status,'finished');assert.equal(scores.read(3).find(x=>x.displayName===me.displayName).score,game.score);
  await page.locator('[data-rank="5"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-rank-status]')?.textContent.includes('还没有成绩'));
  assert.equal(scores.read(5).length,0);await page.locator('[data-rank="3"]').click();
  await page.waitForFunction(()=>document.querySelector('.match3-ranks ol')?.textContent.includes('蜜桃1280'));
  await page.locator('[data-start]').click();await idle();assert.notEqual(game.id,firstId);
  const shot=path.join(os.tmpdir(),'CoupleSite-MatchThree-Timed-Desktop.png');
  await gameDialog.screenshot({path:shot,animations:'disabled'});console.log('screenshot',shot);
 }else if(width===390){
  const [a,b]=findSwap(game),old=game.revision;
  const loc=async i=>{const s=await page.locator('[data-cell="'+i+'"]').boundingBox();return {x:Math.round(s.x+s.width/2),y:Math.round(s.y+s.height/2)};};
  const p=await loc(a),q=await loc(b),cdp=await ctx.newCDPSession(page);
  const ice=game.obstacles.findIndex((o,i)=>o>0&&(i%8>0&&!game.obstacles[i-1]||i%8<7&&!game.obstacles[i+1]||!game.obstacles[i-8]||!game.obstacles[i+8]));
  const next=[ice%8>0?ice-1:-1,ice%8<7?ice+1:-1,ice-8,ice+8].find(i=>i>=0&&i<64&&!game.obstacles[i]);
  const frozenPoint=await loc(ice),neighborPoint=await loc(next);
  async function touch(type,point){await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});}
  const sentBefore=logged.filter(([p])=>p===key('move')).length;
  await touch('touchStart',frozenPoint);await touch('touchMove',neighborPoint);assert.equal(await page.locator('.match3-cell.held').count(),0);await touch('touchEnd');
  await touch('touchStart',neighborPoint);await touch('touchMove',frozenPoint);
  assert.equal(await page.locator('.match3-cell.held').count(),1);await touch('touchEnd');
  await page.waitForFunction(()=>document.querySelector('.match3-tip')?.textContent.includes('冰冻动物不能移动'));
  assert.equal(logged.filter(([p])=>p===key('move')).length,sentBefore);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:(p.x+q.x)/2,y:(p.y+q.y)/2}]});
  await page.locator('.match3-cell.held .match3-piece[style*="translate3d"]').waitFor();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[q]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await idle();assert.equal(game.revision,old+1);
  await gameDialog.screenshot({path:path.join(os.tmpdir(),'CoupleSite-MatchThree-Timed-Mobile.png'),animations:'disabled'});
 }else{
  await page.locator('[data-cell="0"]').focus();await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.cell),'1');
  await page.keyboard.press('Space');assert.equal(await page.locator('[data-cell="1"]').getAttribute('aria-pressed'),'true');
  await page.keyboard.press('Escape');assert.equal(await page.locator('[data-cell="1"]').getAttribute('aria-pressed'),'false');assert.equal(await gameDialog.isVisible(),true);
 }
 assert.equal(await page.locator('.match3').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
 await page.keyboard.press('Escape');await gameDialog.waitFor({state:'hidden'});
 for(const kind of ['arcade','talk']){
  await page.locator('[data-play='+kind+']').click();
  await page.locator(kind==='arcade'?'#playStage button[data-arcade-action=cpu]':'#playStage [data-play-next]').first().waitFor();
  await page.keyboard.press('Escape');await gameDialog.waitFor({state:'hidden'});
 }
 assert.deepEqual(errors,[]);assert.ok(logged.some(([p,s])=>p===key('start')&&s===200));console.log('PASS',width,mobile?'touch':'desktop',reduce?'reduced-motion':'');
 await ctx.close();
}
(async()=>{const b=await chromium.launch({channel:"chrome",headless:true});try{await scenario(b,1280,false,false);await scenario(b,390,true,false);await scenario(b,320,true,true);await scenario(b,360,true,true);}finally{await b.close();db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
