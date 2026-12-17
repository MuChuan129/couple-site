'use strict';
const A=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),os=require('node:os');
const {Readable,Writable}=require('node:stream'),{DatabaseSync}=require('node:sqlite'),{chromium}=require('playwright');
const root=path.join(__dirname,'..'),origin='http://diary.test',db=new DatabaseSync(':memory:');
db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,display_name TEXT,username TEXT,gender TEXT,active INTEGER); CREATE TABLE pairs(id TEXT PRIMARY KEY,a TEXT,b TEXT); INSERT INTO users VALUES('qa','日记测试甲','qa','male',1),('other','日记测试乙','other','female',1); INSERT INTO pairs VALUES('synthetic','qa','other')");
const transaction=fn=>{db.exec('BEGIN');try{const x=fn();db.exec('COMMIT');return x;}catch(e){db.exec('ROLLBACK');throw e;}};
let localOffset=0;const diary=require('../diary')(db,transaction,{now:()=>Date.now()+localOffset*86400000});
const local=(offset=0)=>new Date(Date.now()+8*3600000+offset*86400000).toISOString().slice(0,10);
const today=local(),older=local(-3),recent=local(-2),month=today.slice(0,7);
const me={id:'qa',username:'qa',displayName:'日记测试甲',gender:'male',role:'user',active:true};
localOffset=-3;
diary.save('other',{date:older,text:'供测试的可读旧日记。'});
diary.save('qa',{date:older,text:'我的旧记录。'});
localOffset=-2;
diary.save('other',{date:recent,text:'RECENT_PRIVATE_BODY_MUST_NOT_LOAD'});
localOffset=0;
let handler;
const box={__dirname:root,URL,Buffer,process:{env:{}},console,setInterval:()=>({unref(){}}),clearInterval,require(id){
 if(id==='node:http')return {createServer(fn){handler=fn;return{listen(){},once(){}}}};
 if(id==='./database')return {MEDIA_DIR:'never',IMAGE_EXTENSIONS:{},getUserById:id=>id===me.id?me:null,diary,matchThreeLeaderboard:{settleExpired(){}}};
 if(id==='./login-altcha')return {createLoginAltcha:()=>({})};
 return require(id);
}};
vm.runInNewContext(fs.readFileSync(path.join(root,'server.js'),'utf8')+'\nsessions.set("test-only",{userId:"qa",expires:Date.now()+600000});',box);
async function proxy(url,method='GET',body,auth=true,testOrigin=origin){
 const req=Readable.from(body?[Buffer.from(body)]:[]);
 Object.assign(req,{url,method,socket:{remoteAddress:'127.0.0.1'},headers:{cookie:auth?'couple_session=test-only':'',host:new URL(testOrigin).host,...(body?{origin:testOrigin,'content-type':'application/json','content-length':String(Buffer.byteLength(body))}:{})}});
 const chunks=[],r={};
 const res=new Writable({write(chunk,enc,next){chunks.push(chunk);next();}});
 res.writeHead=(status,headers)=>Object.assign(r,{status,headers});
 const done=new Promise((resolve,reject)=>res.on('finish',resolve).on('error',reject));
 await handler(req,res);await done;
 return {...r,body:Buffer.concat(chunks)};
}
const apis={'/api/state':{settings:{},photos:[],anniversaries:[]},'/api/me':me,'/api/profile':me,
 '/api/together':{me,pair:null,partner:null,pairEligibility:'unpaired',mutual:false,periodAccess:'setup'},
 '/api/danmaku':{paired:false,messages:[],permanent:null,serverNow:Date.now()}};
async function scenario(browser,width,old=false,framed=false,landscape=false){
 const mobile=width<500||landscape,testOrigin=framed?'http://localhost:3010':origin;
 const ctx=await browser.newContext({viewport:framed?{width:1280,height:916}:{width,height:landscape?390:820},hasTouch:mobile,isMobile:mobile&&!framed,reducedMotion:mobile?'reduce':'no-preference'});
 let writes=0,forceFail=false;
 const errors=[],page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),a=u.pathname;
  if(u.origin!==testOrigin){errors.push('outbound '+req.url());return route.abort();}
  if(Object.hasOwn(apis,a))return route.fulfill({json:apis[a]});
  if(a==='/favicon.ico')return route.fulfill({status:204});
  if(old&&a==='/diary.js')return route.fulfill({status:404,body:'not available'});
  const ok=['/','/space.css','/motion.js','/album-glass.js','/together.js','/lake.svg','/altcha-local.js','/login-altcha.js','/diary.js','/diary.css','/__layout-preview'].includes(a)||a.startsWith('/api/diary/');
  if(!ok)return route.fulfill({status:404});
  if(a==='/api/diary/entry'&&req.method()==='GET')await new Promise(r=>setTimeout(r,150));
  if(a==='/api/diary/entry'&&req.method()==='PUT'){
   writes++;await new Promise(r=>setTimeout(r,100));
   if(forceFail){forceFail=false;return route.fulfill({status:500,json:{error:'synthetic retry'}});}
  }
  const res=await proxy(a+u.search,req.method(),req.postData(),true,testOrigin);
  if(a.startsWith('/api/diary/'))A.equal(res.body.toString().includes('RECENT_PRIVATE_BODY_MUST_NOT_LOAD'),false);
  return route.fulfill({status:res.status,headers:res.headers,body:res.body});
 });
 await page.goto(testOrigin);
 if(framed){await page.locator('#localLayoutPreview').click();await page.waitForURL(testOrigin+'/__layout-preview');}
 const scope=framed?page.frameLocator('iframe'):page;
 if(framed)A.deepEqual(await scope.locator('body').evaluate(()=>[innerWidth,innerHeight]),[393,852]);
 if(old){
  await page.locator('[data-tool=place]').waitFor();A.equal((await page.locator('[data-tool=place]').textContent()).includes('点亮旅行地'),true);
  A.equal(await page.getByRole('button',{name:/日记本/}).count(),0);await ctx.close();return;
 }

 const entry=scope.locator('#daily button[aria-controls=diaryDialog]');
 await entry.click();await scope.locator('.diary-day').first().waitFor();
 const modal=scope.locator('#diaryDialog'),day=d=>scope.locator('[data-date="'+d+'"]'),side=p=>scope.locator('[data-side='+p+']');
 const area=scope.locator('#diaryWriting'),save=modal.getByRole('button',{name:'保存日记'});

 const book=()=>modal.evaluate((m,phone)=>[m,m.querySelector('.diary-spread'),m.querySelector('.diary-page'),m.querySelector('.diary-page-head'),m.querySelector('.diary-tabs')].map(e=>{
  const r=e.getBoundingClientRect(),range=phone?[r.x,r.y+(e===m?0:m.scrollTop),r.width]:[r.x,r.y,r.width,r.height];
  return range.map(n=>Math.round(n*100)/100);
 }),mobile);
 await area.waitFor();await scope.locator('.diary-content[aria-busy=false]').waitFor();
 const baseline=await book();A.equal(await modal.evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);
 if(mobile){
  const anatomy=await modal.evaluate(m=>{
   const list=sel=>m.querySelector(sel),mode=el=>getComputedStyle(el);
   const today=list('.diary-today').getBoundingClientRect(),legend=list('.diary-legend').getBoundingClientRect(),foot=list('.diary-index .diary-note').getBoundingClientRect();
   return {main:mode(m).overflowY,thumb:mode(m).scrollbarWidth,pane:['.diary-index','.diary-content','.diary-page'].map(s=>mode(list(s)).overflowY),
    spine:mode(list('.diary-page')).backgroundImage,rule:mode(list('.diary-paper')).backgroundImage,font:mode(list('.diary-editor')).fontSize,
    footer:legend.top>=today.bottom&&foot.top>=legend.bottom};
  });
  A.equal(anatomy.main,'auto');A.equal(anatomy.thumb,'none');A.deepEqual(anatomy.pane,['visible','visible','visible']);
  A.equal(anatomy.spine,'none');A.match(anatomy.rule,/repeating-linear-gradient/);A.doesNotMatch(anatomy.rule,/90deg/);
  A.equal(anatomy.font,'16px');A.equal(anatomy.footer,true);
  await area.focus();
  await modal.evaluate(m=>{
   Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>Math.min(410,innerHeight-75)});
   visualViewport.dispatchEvent(new Event('resize'));
  });
  const compact=await modal.evaluate(m=>({h:m.clientHeight,full:m.scrollHeight,thumb:getComputedStyle(m).scrollbarWidth}));
  A.ok(compact.h<410&&compact.full>compact.h);A.equal(compact.thumb,'none');
  await save.scrollIntoViewIfNeeded();
  A.equal(await modal.evaluate(m=>m.scrollTop>0),true);
  const header=await modal.locator('.diary-head').evaluate(h=>h.getBoundingClientRect().top);
  await modal.evaluate(m=>m.scrollTop=0);
  const xy=await modal.boundingBox();
  await page.mouse.move(xy.x+xy.width*.53,xy.y+xy.height*.62);await page.mouse.wheel(0,210);
  await modal.evaluate(m=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  A.equal(await modal.evaluate(m=>m.scrollTop>0&&m.querySelector('.diary-content').scrollTop===0&&m.querySelector('.diary-index').scrollTop===0),true);
  A.equal(await modal.locator('.diary-head').evaluate(h=>h.getBoundingClientRect().top),header);
  const waitForScroll=()=>modal.evaluate(m=>new Promise(done=>{
   const stop=performance.now()+1000;const next=()=>{if(m.scrollTop>0||performance.now()>=stop)done(m.scrollTop>0);else requestAnimationFrame(next);};next();
  }));
  await modal.evaluate(m=>m.scrollTop=0);
  const cdp=await ctx.newCDPSession(page),touch=(type,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:y===undefined?[]:[{x:Math.round(xy.x+xy.width*.51),y:Math.round(y)}]});
  await touch('touchStart',xy.y+xy.height*.79);
  await touch('touchMove',xy.y+xy.height*.60);
  await touch('touchMove',xy.y+xy.height*.42);
  await touch('touchEnd');
  A.equal(await waitForScroll(),true);
  await modal.locator('#diaryTitle').focus();await modal.evaluate(m=>m.scrollTop=0);
  await page.keyboard.press('PageDown');
  A.equal(await waitForScroll(),true);

  await modal.evaluate(m=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'));m.scrollTop=0;});
  A.deepEqual(await book(),baseline);
 }
 A.equal(await save.isDisabled(),true);A.equal(await modal.locator('.diary-palette').count(),0);
 await area.fill('   ');A.equal(await save.isDisabled(),true);
 const text='今天记下一笔。\n小猫在窗边。';
 await area.fill(text+'?');A.equal(await save.isEnabled(),true);
 if(width===1280){
  forceFail=true;await save.click();await modal.getByRole('status').filter({hasText:'synthetic retry'}).waitFor();
  A.equal(await area.inputValue(),text+'?');A.equal(await save.isEnabled(),true);A.deepEqual(await book(),baseline);
  await area.fill(text);
  const ref=await area.elementHandle(),start=writes;
  await modal.locator('form.diary-edit').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
  await modal.getByRole('status').filter({hasText:'这一页已保存'}).waitFor();
  A.equal(writes,start+1);A.equal(await ref.evaluate(n=>n===document.querySelector('#diaryWriting')),true);
  A.equal(diary.entry('qa',today,'own').entry.text,text);A.equal(diary.entry('qa',today,'own').entry.stickers.length,0);
  A.equal(await save.isDisabled(),true);A.deepEqual(await book(),baseline);
 }
 const prev=modal.getByRole('button',{name:'前一天日记'});
 await prev.click();
 await modal.locator('.diary-loading').waitFor();A.deepEqual(await book(),baseline);
 await modal.locator('.diary-empty').filter({hasText:'不能补写'}).waitFor();
 A.equal(await area.count(),0);A.equal(await prev.evaluate(n=>n===document.activeElement),true);
 await modal.getByRole('button',{name:'后一天日记'}).click();
 await area.waitFor();if(width!==1280)A.equal(await area.inputValue(),text+'?');
 async function go(d){while(await day(d).count()===0)await modal.getByRole('button',{name:'上个月'}).click();await day(d).click();}
 await go(recent);await modal.locator('.diary-content[aria-busy=false]').waitFor();
 A.equal(await area.count(),0);await side('partner').click();
 await modal.locator('.diary-empty').filter({hasText:'正文还没解锁'}).waitFor();A.deepEqual(await book(),baseline);
 await go(older);
 await modal.locator('.diary-text').filter({hasText:'我的旧记录'}).waitFor();
 A.equal(await area.count(),0);A.equal(await day(older).locator('svg').count(),2);
 await side('partner').click();
 const paper=modal.locator('.diary-text').filter({hasText:'可读旧日记'});
 await paper.waitFor();A.deepEqual(await book(),baseline);
 if(width===1280){
  await paper.evaluate(n=>{const t=n.firstChild,r=document.createRange();r.setStart(t,2);r.setEnd(t,5);const s=getSelection();s.removeAllRanges();s.addRange(r);});
  await modal.getByRole('button',{name:'批注所选文字'}).click();
  await modal.locator('.diary-note-mode').filter({hasText:'批注'}).waitFor();
  await modal.locator('#diaryNote').fill('合成批注');await modal.getByRole('button',{name:'发送',exact:true}).click();
  await modal.locator('blockquote').waitFor();A.equal(diary.entry('qa',older,'partner').entry.annotations[0].text,'合成批注');
  await modal.locator('#diaryNote').fill('合成留言');await modal.getByRole('button',{name:'发送',exact:true}).click();
  await modal.getByText('合成留言').waitFor();A.deepEqual(await book(),baseline);
 }
 const toggle=modal.locator('.diary-reaction-add').first();
 const press=async b=>width<500?b.tap():b.click();
 const picker=modal.locator('.diary-reaction-picker:visible');
 await press(toggle);await picker.waitFor();
 await press(picker.locator('[data-reaction=heart]'));await modal.locator('.diary-reaction-chip[data-reaction=heart]').waitFor();
 const getComment=()=>diary.entry('qa',older,'partner').entry.comments[0];
 A.deepEqual(getComment().reactions,[{key:'heart',count:1}]);
 await press(toggle);await press(picker.locator('[data-reaction=laugh]'));
 const laugh=modal.locator('.diary-reaction-chip[data-reaction=laugh]');await laugh.waitFor();A.deepEqual(getComment().reactions,[{key:'laugh',count:1}]);
 if(width===1280){const shot=path.join(os.tmpdir(),'CoupleSite-Diary-Reactions.png');await modal.screenshot({path:shot,animations:'disabled'});console.log('screenshot',shot);}
 await press(laugh);await laugh.waitFor({state:'detached'});A.deepEqual(getComment().reactions,[]);
 A.deepEqual(await book(),baseline);
 if(mobile){
   await modal.getByRole('button',{name:'回到今天'}).click();await area.waitFor();
   await area.fill('手机保存测试：'+width);await save.click();
   await modal.getByRole('status').filter({hasText:'这一页已保存'}).waitFor();
   A.equal(diary.entry('qa',today,'own').entry.text,'手机保存测试：'+width);
 }
 if(width===1280||width===390||framed){
   await modal.getByRole('button',{name:'回到今天'}).click();await area.waitFor();
   const shot=path.join(os.tmpdir(),'CoupleSite-Diary-Stable-'+(framed?'iPhone-'+width:width)+'.png');await modal.screenshot({path:shot,animations:'disabled'});console.log('screenshot',shot);
 }
 await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
 A.equal(await entry.evaluate(n=>n===document.activeElement),true);
 A.deepEqual(errors,[]);await ctx.close();console.log('PASS',width);
}
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});try{
 A.equal((await proxy('/api/diary/calendar','GET',undefined,false)).status,401);
 await scenario(b,1280);await scenario(b,390);await scenario(b,320);await scenario(b,393,false,true);await scenario(b,844,false,false,true);await scenario(b,1280,true);console.log('PASS old-host fallback');
}finally{await b.close();db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});