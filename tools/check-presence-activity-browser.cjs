
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {Readable,Writable}=require('node:stream'),{DatabaseSync}=require('node:sqlite'),{chromium}=require('playwright');
const origin='http://activity.test',root=path.join(__dirname,'..');
const now0=Date.parse('2026-12-17T15:59:50Z');
const A={id:'qa-activity-a',username:'tester_a',displayName:'测试蓝',gender:'female',role:'user',active:true};
const B={id:'qa-activity-b',username:'tester_b',displayName:'测试粉',gender:'male',role:'user',active:true};
const apis={'/api/state':{settings:{},photos:[],anniversaries:[]},'/api/me':A,'/api/profile':A,
 '/api/danmaku':{paired:false,messages:[],permanent:null,serverNow:now0}};
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,active INTEGER,gender TEXT);');
 for(const x of [A,B])db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(x.id,x.username,x.displayName,1,x.gender);
 const tx=fn=>{db.exec('BEGIN');try{const x=fn();db.exec('COMMIT');return x;}catch(e){db.exec('ROLLBACK');throw e;}};
 let current=now0, handler;
 function tick(ms){current+=ms;}
 const together=require('../together')(db,tx,{clock:()=>current,autoPrune:false});
 const op=(actor,action,fields)=>together(actor.id,{action,pair:together(actor.id).pair,...fields});
 op(A,'invite',{publicId:together(B.id).me.publicId});op(B,'accept',{publicId:together(A.id).me.publicId});
 op(A,'presence',{on:true});op(B,'presence',{on:true});
 const pair=together(A.id).pair;
 const users=new Map([[A.id,A],[B.id,B]]);
 class Clock extends Date{constructor(...p){super(...(p.length?p:[current]));}static now(){return current;}}
 const box={__dirname:root,URL,Date:Clock,Buffer,process:{env:{}},console,setInterval:()=>({unref(){}}),clearInterval,require(id){
  if(id==='node:http')return {createServer(fn){handler=fn;return {listen(){},once(){}}}};
  if(id==='./database')return {MEDIA_DIR:'never',IMAGE_EXTENSIONS:{},getUserById:id=>users.get(id)||null,getUserAvatar:()=>null,getPairIdentity:id=>id===A.id?{...B,name:B.displayName}:{...A,name:A.displayName},together,matchThreeLeaderboard:{settleExpired(){}}};
  if(id==='./login-altcha')return {createLoginAltcha:()=>({})};
  return require(id);
 }};
 const sessions=vm.runInNewContext(fs.readFileSync(path.join(root,'server.js'),'utf8')+'\nsessions;',box);
 sessions.set('synthetic-a',{userId:A.id,expires:current+999999});sessions.set('synthetic-b',{userId:B.id,expires:current+999999});
 async function request(url,method='GET',body,actor='a'){
  const req=Readable.from(body?[Buffer.from(body)]:[]);Object.assign(req,{url,method,headers:{cookie:'couple_session=synthetic-'+actor,host:'activity.test',...(body?{origin,'content-type':'application/json','content-length':String(Buffer.byteLength(body))}:{})}});
  const chunks=[],r={},res=new Writable({write(chunk,enc,next){chunks.push(chunk);next();}});
  res.writeHead=(status,headers)=>Object.assign(r,{status,headers});const done=new Promise((resolve,reject)=>res.on('finish',resolve).on('error',reject));
  await handler(req,res);await done;
  return {...r,body:Buffer.concat(chunks)};
 }
 return {db,tick,request,op,pair};
}
const client=['/','/space.css','/motion.js','/album-glass.js','/together.js','/lake.svg','/login-altcha.js','/altcha-local.js','/diary.js','/diary.css'];
async function scenario(browser,width,compact=false,rose=''){
 const f=fixture(), errors=[], sent=[];
 if(compact){ f.op(A,'presence',{on:false}); f.op(A,'mood',{value:'happy'}); }
 const ctx=await browser.newContext({viewport:{width,height:820},reducedMotion:width===1280&&compact?'no-preference':'reduce',isMobile:width<500,hasTouch:width<500});
 const page=await ctx.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{let hidden=false;Object.defineProperty(document,'hidden',{get:()=>hidden});window.setSyntheticHidden=value=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'));};});
 await ctx.route('**/*',async route=>{
  const q=route.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==origin){errors.push('OUTBOUND');return route.abort();}
  if(rose&&p==='/api/state')return route.fulfill({json:{...apis[p],anniversaries:[{id:'qa-rose-event',date:'2026-06-14',title:'合成纪念日',note:'',recurring:true}]}});
  if(Object.hasOwn(apis,p))return route.fulfill({json:apis[p]});
  if(!client.includes(p)&&p!=='/api/together')return route.fulfill({status:404});
  const body=q.postData();
  if(p==='/api/together'&&body){
   const value=JSON.parse(body);sent.push(value);
   if(width===390&&value.activity?.visible===false)return route.abort();
  }
  const r=await f.request(p+u.search,q.method(),body);
  if(p==='/api/together'&&r.status!==200)errors.push('API '+r.status+' '+r.body.toString());
  if(rose==='before'&&p==='/space.css'){const css=r.body.toString('utf8'),i=css.indexOf('/* Neutral control pigment:');assert.ok(i>0);return route.fulfill({status:r.status,contentType:'text/css; charset=utf-8',body:css.slice(0,i)});}
  return route.fulfill({status:r.status,headers:r.headers,body:r.body});
 });
 try{
  await page.goto(origin);
  const modal=page.locator('#dailyDialog'),history=modal.locator('#history'),mine=history.locator('.tool-activity-member').first();
  const open=async()=>{await page.locator('[data-tool=presence]').click();await modal.getByRole('heading',{name:'板块访问明细'}).waitFor();};
  const pause=async()=>{await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});};
  const activity=()=>sent.flatMap(s=>s.activity?[s.activity]:[]);
  const waitLocal=async (check,limit=9000)=>{const end=Date.now()+limit;while(!check()){if(Date.now()>end)throw Error('Waiting for pulse '+JSON.stringify(sent));await new Promise(r=>setTimeout(r,55));}};
  await open();
  if(rose){
   const palette={};const measure=(selector,field='backgroundColor')=>page.locator(selector).first().evaluate((el,field)=>getComputedStyle(el)[field],field);
   const press=loc=>width<500?loc.tap():loc.click();
   const shot=process.env.HEADER_QA_DIR;
   palette.presenceTrackOff=await measure('[data-action=activityConsent] .couple-switch-track','backgroundImage');
   palette.presenceTrackOn=await measure('[data-action=presence] .couple-switch-track','backgroundImage');
   palette.presenceRule=await measure('.tool-presence-row','borderTopColor');
   palette.online=await measure('#accountOnline','color');
   if(shot&&rose==='after')await page.screenshot({path:path.join(shot,'rose-presence-'+width+'.png')});
   await pause();
   await page.locator('#accountMoodTrigger').press('Enter');
   await page.locator('#accountMoodPanel').waitFor();
   palette.moodOff=await measure('#accountMoodShare .couple-switch-track','backgroundImage');
   palette.moodPanelRule=await measure('#accountMoodPanel .identity-mood-heading','borderBottomColor');
   await page.keyboard.press('Escape');
   await page.locator('#accountMoodPanel').waitFor({state:'hidden'});
   f.op(A,'mood',{value:'calm'});
   await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   await page.waitForFunction(()=>document.querySelector('#spaceHeader')?.dataset.moodTheme==='calm');
   palette.greenMood=await page.locator('#spaceHeader').evaluate(el=>getComputedStyle(el).getPropertyValue('--mood-base'));
   await page.locator('.space-nav a[href="#timeline"]').press('Enter');
   await page.locator('#events .space-event time').waitFor();
   palette.eventDate=await measure('#events .space-event time');
   const add=page.locator('#addEvent');
   palette.add=await add.evaluate(el=>{const c=getComputedStyle(el);return [c.color,c.backgroundColor,c.backgroundImage,c.borderTopColor]});
   const pencil=page.locator('#events button[data-event-edit]');
   await press(pencil);
   await page.locator('#eventTitleNew').waitFor();
   palette.eventField=await measure('#eventTitleNew','borderTopColor');
   palette.eventSave=await measure('#eventEditor button[type=submit]');
   if(shot&&rose==='after')await page.screenshot({path:path.join(shot,'rose-timeline-'+width+'.png')});
   await page.keyboard.press('Escape');
   await page.locator('#eventTitleNew').waitFor({state:'hidden'});
   await page.locator('#profileEntry').press('Enter');
   await page.locator('#profileSummary').waitFor();
   palette.profileRule=await measure('.profile-property-list','borderTopColor');
   palette.profileButton=await measure('#profileEdit','color');
   await press(page.locator('#profileEdit'));
   await page.locator('#profileDisplayName').waitFor();
   palette.profileField=await measure('#profileDisplayName','borderTopColor');
   await page.locator('#profileDisplayName').press('Tab');
   const focus=await page.evaluate(()=>getComputedStyle(document.activeElement).outlineColor);
   if(rose==='after')assert.equal(focus,'rgb(139, 78, 104)');
   if(shot&&rose==='after')await page.screenshot({path:path.join(shot,'rose-profile-'+width+'.png')});
   assert.deepEqual(errors,[]);
   return palette;
  }
  if(compact){
   const basic=modal.getByRole('switch',{name:'基础在线状态'}),detail=modal.getByRole('switch',{name:'板块访问明细'});
   const legend=modal.locator('.tool-presence-settings'),summary=modal.locator('.tool-presence-explainer summary');
   const confirm=page.locator('#siteConfirmAccept'),cancel=page.locator('#siteConfirmCancel');
   const dismiss=async()=>{await cancel.click();await page.locator('#siteConfirmDialog').waitFor({state:'hidden'});};
   const state=(node,on)=>page.waitForFunction(({sel,on})=>document.querySelector(sel)?.getAttribute('aria-checked')===String(on),{sel:'button[data-action="'+node+'"]',on});
   const counts=()=>['presence','activityConsent'].map(action=>sent.filter(s=>s.action===action).length);
   assert.equal(await basic.getAttribute('aria-checked'),'false');
   assert.equal(await detail.isDisabled(),true);
   assert.equal(await modal.locator('.well').count(),0);
   assert.match(await legend.textContent(),/双方开启后互看.*双方另行同意/s);
   const geo=await legend.evaluate(e=>{const boxes=[...e.querySelectorAll('[role=switch]')].map(b=>{const r=b.getBoundingClientRect(),t=b.firstElementChild.getBoundingClientRect();return {right:r.right,h:b.offsetHeight,tx:b.firstElementChild.offsetWidth,ty:b.firstElementChild.offsetHeight}});return {fit:e.scrollWidth<=e.clientWidth,height:e.offsetHeight,boxes};});
   assert.ok(geo.fit&&geo.height<220&&geo.boxes.every(box=>box.h===44&&box.tx===50&&box.ty===22)&&Math.abs(geo.boxes[0].right-geo.boxes[1].right)<=1, JSON.stringify(geo));
   await summary.press('Enter');assert.equal(await summary.evaluate(e=>e.parentElement.open),true);
   await summary.press('Enter');
   await basic.press('Space');await state('presence',true);
   assert.equal(await detail.isEnabled(),true);
   assert.equal(await basic.evaluate(e=>document.activeElement===e),true);
   if(width===1280)await detail.press('Space');else await detail.tap();
   await confirm.waitFor(); const beforeOpt=counts();
   await dismiss();
   assert.deepEqual(counts(),beforeOpt);
   await detail.press('Enter');await confirm.click();await state('activityConsent',true);
   assert.deepEqual(counts(),[1,1]);
   assert.equal(f.op(B,'activityConsent',{on:true}).activityMutual,true);
   await detail.press('Enter');await confirm.waitFor();await dismiss();await state('activityConsent',true);
   assert.deepEqual(counts(),[1,1],'cancel cannot revoke or clear');
   await detail.press('Enter');await confirm.click();await state('activityConsent',false);
   assert.equal(f.op(A,'pulse').activityMutual,false);
   await detail.press('Space');await confirm.click();await state('activityConsent',true);
   const output=process.env.HEADER_QA_DIR;
   if(output){await page.waitForFunction(()=>!document.querySelector('[data-just-switched]')||matchMedia('(prefers-reduced-motion: reduce)').matches);await page.screenshot({path:path.join(output,'presence-switch-'+width+'.png')});}
   await basic.press('Enter');await confirm.waitFor();await dismiss();await state('presence',true);
   assert.deepEqual(counts(),[1,3]);
   await basic.press('Space');await confirm.click();await state('presence',false);
   assert.equal(await detail.isDisabled(),true);
   assert.equal(f.op(A,'pulse').activityEnabled,false);
   await pause();
   await page.locator('#accountMoodTrigger').press('Enter');
   const privacy=page.getByRole('switch',{name:'分享心情给另一半'});
   await privacy.waitFor();
   assert.equal(await privacy.getAttribute('aria-checked'),'false');
   if(output){await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('#accountMoodPanel')).opacity)>.98);await page.screenshot({path:path.join(output,'mood-switch-'+width+'.png')});}
   await privacy.press('Space');await page.waitForFunction(()=>document.querySelector('#accountMoodShare')?.getAttribute('aria-checked')==='true');
   assert.equal(f.op(B,'pulse').partnerMood?.value,'happy');
   if(width===1280)await privacy.click();else await privacy.tap();
   await page.waitForFunction(()=>document.querySelector('#accountMoodShare')?.getAttribute('aria-checked')==='false');
   assert.equal(f.op(B,'pulse').partnerMood,null);
   assert.deepEqual(errors,[]);
   console.log('PASS compact switches, keyboard/touch, clear guards, reconsent, mood privacy',width,geo.height);
   return;
  }
  assert.match(await modal.textContent(),/双方另行同意/);
  await waitLocal(()=>sent.some(s=>s.action==='pulse'));assert.equal(activity().length,0);
  const option=modal.locator('button[data-action=activityConsent]');
  await option.click();await page.locator('#siteConfirmAccept').click();
  await page.waitForFunction(()=>document.querySelector('[data-action=activityConsent]')?.getAttribute('aria-checked')==='true');
  assert.equal(activity().length,0);
  f.op(B,'activityConsent',{on:true});
  await pause();
  await page.evaluate(()=>window.scrollTo(0,0));
  await waitLocal(()=>activity().some(a=>a.section==='home'));
  const track=async (anchor,section)=>{
   await page.locator('.space-nav a[href="#'+anchor+'"]').click();
   await waitLocal(()=>activity().some(a=>a.section===section&&a.visible===true));
  };
  f.tick(6500);await track('memories','album');
  f.tick(8400);await track('play','play');
  const baseline=activity().length;
  f.tick(4000);await page.evaluate(()=>window.setSyntheticHidden(true));
  await waitLocal(()=>activity().some(a=>!a.visible));
  assert.deepEqual(Object.keys(activity().at(-1)).sort(),['section','tab','visible']);
  assert.equal(activity().at(-1).section,null);assert.equal(activity().length,baseline+1);
  f.tick(11000);
  await page.evaluate(()=>window.setSyntheticHidden(false));
  await waitLocal(()=>activity().length>baseline+1);
  assert.equal(activity().at(-1).section,'play');assert.equal(activity().at(-1).resume,true);
  f.tick(3300);await open();
  await waitLocal(()=>activity().some(a=>a.section==='daily'));
  await mine.locator('details').first().waitFor();
  assert.equal(await mine.locator('details').count(),1);
  const row=mine.locator('details summary');
  await row.click();
  await mine.getByText('首页',{exact:true}).waitFor();
  const durations=await mine.locator('dl div').evaluateAll(rows=>Object.fromEntries(rows.map(r=>[r.firstElementChild.textContent,r.lastElementChild.textContent])));
  assert.match(durations['首页'],/6 秒/);assert.match(durations['相册'],/8 秒/);assert.match(durations['一起玩'],/3 秒/);
  assert.equal(await mine.locator('details').evaluate(n=>n.open),true);
  const aTab=require('node:crypto').randomUUID();
  assert.equal((await f.request('/api/together','POST',JSON.stringify({action:'pulse',pair:f.pair,expectedUserId:B.id,activity:{tab:aTab,section:'timeline',visible:true}}),'b')).status,200);
  await history.locator('.tool-activity-member').nth(1).locator('details').waitFor();
  assert.equal(await mine.locator('details').evaluate(n=>n.open),true);
  const filter=modal.locator('#visitDay');await filter.selectOption('2026-12-17');
  assert.equal(await mine.locator('details').count(),1);assert.equal(await mine.locator('details').evaluate(n=>n.open),true);
  await mine.getByText('所选日累计',{exact:false}).waitFor();
  await filter.selectOption('2026-12-18');
  assert.equal(await mine.locator('details').count(),1);assert.equal(await mine.locator('details').evaluate(n=>n.open),true);assert.equal(await mine.getByText('首页',{exact:true}).count(),0);
  await filter.selectOption('');assert.equal(await mine.locator('details').count(),1);
  assert.equal(await modal.evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);
  await option.click();await page.locator('#siteConfirmAccept').click();
  await page.waitForFunction(()=>document.querySelector('[data-action=activityConsent]')?.getAttribute('aria-checked')==='false');
  const concealed=await f.request('/api/together?view=presence');
  assert.equal(JSON.parse(concealed.body).presence[0].rows[0].sections.length,0);
  assert.equal(await mine.locator('details').count(),1);
  assert.deepEqual(errors,[]);console.log('PASS ACTIVITY',width,'consent, short transitions, hidden suspension, grouped duration, date filter, revoke');
 }finally{await ctx.close();f.db.close();}
}
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});try{if(process.argv.includes('--rose')){for(const width of [1280,393]){const before=await scenario(b,width,false,'before'),after=await scenario(b,width,false,'after');for(const key of ['presenceTrackOff','presenceTrackOn','presenceRule','moodOff','moodPanelRule','eventDate','eventField','eventSave','profileRule','profileButton','profileField'])assert.notEqual(before[key],after[key],key);for(const k of ['online','greenMood','add'])assert.deepEqual(before[k],after[k],k+' must keep original semantic or official optics');console.log('PASS restrained rose + unchanged mood/online/official controls',width,JSON.stringify({before,after}));}}else if(process.argv.includes('--compact')){for(const width of [1280,390,320])await scenario(b,width,true);}else{await scenario(b,1280);await scenario(b,390);}}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
