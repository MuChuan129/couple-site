'use strict';
// Original public app, synthetic fixture only. No real services are accessed.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const origin='http://wheel.test';
const project=path.resolve(__dirname,'../public');
const allowed=new Map([
  ['/','index.html'],['/space.css','space.css'],['/motion.js','motion.js'],['/together.js','together.js'],
  ['/album-glass.js','album-glass.js'],['/couple-wheel.js','couple-wheel.js'],['/couple-wheel.css','couple-wheel.css'],
  ['/layout-preview.html','layout-preview.html'],['/lake.svg','lake.svg'],
  ...['neon','castle','dream','mint'].map(s=>['/couple-wheel-art/'+s+'.webp','couple-wheel-art/'+s+'.webp'])
]);
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.webp':'image/webp'};
const me={id:'fixture-wheel',username:'wheel_fixture',displayName:'合成玩家',role:'user',active:true,gender:'male'};
const skins=[['neon','惩罚男友大作战'],['castle','女友心事悄悄话'],['dream','情侣小冒险'],['mint','情侣闹翻天']];
const db=new (require('node:sqlite').DatabaseSync)(':memory:');
const presets=require('../couple-wheel')(db,fn=>fn()).player().themes;
db.close();
const themes=process.env.WHEEL_USE_PRESETS==='1'?presets:skins.map(([id,name])=>({id,name,enabled:true,slots:['抱一下','喝点水','说句好听的','唱一小段','给个拥抱','去散步',...Array.from({length:14},(_,i)=>'合成扇区 '+(i+7))].map((shortLabel,i)=>({id:id+'-'+i,...(id==='neon'?{shortLabel:'OLD LABEL '+i}:{}),fullText:name+'：'+shortLabel+'，一起认真完成抽中的小任务。'}))}));
async function fixture(browser,width,{reducedMotion='not-reduced',wrapper=false,fallback=false}={}){
 const context=await browser.newContext({viewport:{width,height:852},reducedMotion:reducedMotion==='not-reduced'?'no-preference':'reduce',isMobile:width<700,hasTouch:width<700,serviceWorkers:'block'});
 let errors=[],wheelReads=0;
 await context.addInitScript(()=>{
   const original=crypto.getRandomValues;
   crypto.getRandomValues=function(a){if(a instanceof Uint32Array&&a.length===1){a[0]=2;return a;}return original.call(this,a);};
 });
 await context.route('**/*',async route=>{
   const req=route.request(),URLS=new URL(req.url()),p=URLS.pathname;
   if(URLS.origin!==origin){errors.push('egress');return route.abort();}
   if(p==='/__layout-preview'&&wrapper){
     if(req.method()==='HEAD')return route.fulfill({status:200,headers:{'X-Layout-Preview':'iphone15pro'}});
     return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(project,'layout-preview.html'))});
   }
   if(req.method()==='HEAD'&&p==='/__layout-preview')return route.fulfill({status:404});
   if(req.method()!=='GET'){errors.push('unexpected write '+p);return route.abort();}
   if(p==='/api/state')return route.fulfill({json:{settings:{},photos:[],anniversaries:[]}});
   if(p==='/api/me'||p==='/api/profile')return route.fulfill({json:me});
   if(p==='/api/together')return route.fulfill({json:{me,pair:null,pairEligibility:'unpaired',partner:null}});
   if(p==='/api/danmaku')return route.fulfill({json:{paired:false,messages:[],permanent:null,serverNow:Date.now()}});
   if(p==='/api/couple-wheel'){wheelReads++;return route.fulfill({json:{themes}});}
   if(p==='/couple-wheel.js'&&fallback)return route.fulfill({status:404});
   if(allowed.has(p)){
     const file=path.join(project,allowed.get(p));
     if(!fs.existsSync(file))return route.fulfill({status:404});
     return route.fulfill({contentType:types[path.extname(file)],body:fs.readFileSync(file)});
   }
   if(['/travel-checklist.js','/diary.js','/arcade.js','/game-shells.js','/mobile-games.js','/api/login-background','/api/site-logo','/favicon.ico','/api/hero-image'].includes(p))
     return route.fulfill({status:404});
   errors.push('unexpected '+p);return route.abort();
 });
 const outer=await context.newPage();outer.on('pageerror',e=>errors.push(e.message));
 await outer.goto(origin+(wrapper?'/__layout-preview':'/#play'),{waitUntil:'domcontentloaded'});
 const page=wrapper?await (await outer.locator('iframe').elementHandle()).contentFrame():outer;
 if(wrapper){await page.locator('#play').waitFor();assert.equal(await page.evaluate(()=>innerWidth),393);}
 return {page,outer,context,requestCount:()=>wheelReads,end:async()=>{await context.close();assert.deepEqual(errors,[]);}};
}
async function run(browser,width,opts={}){
 const f=await fixture(browser,width,opts),p=f.page;
 const entry=p.locator('#coupleWheelEntry');
 const open=()=>width<700?entry.tap():entry.click();
 const button=(name)=>p.getByRole('button',{name,exact:true});
 const out=process.env.WHEEL_QA_DIR;
 try{
  if(opts.fallback){assert.equal(await entry.textContent(),'聊一张卡');await open();await p.locator('#playDialog[open]').waitFor();assert.equal(f.requestCount(),0);return;}
  await p.waitForFunction(()=>document.getElementById('coupleWheelEntry')?.textContent==='情侣大转盘');
  assert.equal(f.requestCount(),0);
  await open();
  const frame=p.locator(width<700?'#coupleWheelPage .wheel-stage':'#coupleWheelDialog[open] .wheel-stage');
  await frame.getByRole('heading',{name:skins[0][1]}).waitFor();
  assert.equal(f.requestCount(),1);
  const measurements=await frame.evaluate(e=>{
    const b=e.getBoundingClientRect(),w=e.querySelector('.wheel-chassis').getBoundingClientRect(),t=e.querySelector('.wheel-title').getBoundingClientRect(),r=e.querySelector('.wheel-result').getBoundingClientRect(),s=e.querySelector('.wheel-theme-button').getBoundingClientRect();
    return {width:b.width,wheel:w.width,height:b.height,t:t.bottom,r:r.top,rb:r.bottom,wt:w.top,wb:w.bottom,s:s.top,scroll:e.scrollWidth};
  });
  if(width===393)assert.ok(measurements.wheel>=350&&measurements.wheel<=368);
  assert.ok(measurements.t<measurements.r&&measurements.rb<measurements.wt&&measurements.wb<measurements.s);
  assert.ok(measurements.scroll<=measurements.width+1);
  if(width<700){
    assert.equal(await p.locator('#app').isHidden(),true);
    assert.equal(await p.evaluate(()=>location.hash),'#couple-wheel');
  }else assert.equal(await p.evaluate(()=>location.hash),'#play');
  assert.equal(await frame.locator('svg.wheel-disk path').count(),20);
  const exactLabels=themes[0].slots.map(slot=>slot.fullText);
  assert.deepEqual(await frame.locator('.wheel-segment-label').allTextContents(),exactLabels);
  await frame.locator('.wheel-disk').press('ArrowRight');
  assert.equal(await frame.locator('.wheel-result').textContent(),exactLabels[0]);
  await frame.locator('.wheel-disk').press('ArrowRight');
  assert.equal(await frame.locator('.wheel-result').textContent(),exactLabels[1]);
  const go=button('开始转盘');
  await frame.locator('.wheel-result').evaluate(el=>{window.__wheelLabels=new Set();new MutationObserver(()=>window.__wheelLabels.add(el.textContent)).observe(el,{childList:true,subtree:true});});
  const restingGo=await go.boundingBox();
  await go.press('Enter');
  if(opts.reducedMotion==='reduce')assert.equal(await go.getAttribute('aria-busy'),null);
  else{
    await p.waitForFunction(()=>document.querySelector('.wheel-go').getAttribute('aria-busy')==='true');
    assert.equal(await go.evaluate(el=>getComputedStyle(el,'::after').content),'none');
    assert.equal(await go.evaluate(el=>getComputedStyle(el).opacity),'1');
    assert.deepEqual(await go.boundingBox(),restingGo,'busy must not shift GO from center');
    await p.waitForFunction(()=>window.__wheelLabels.size>=3,undefined,{timeout:3500});
    assert.notEqual(await frame.locator('.wheel-disk').evaluate(el=>el.style.transform),'rotate(0deg)');
    const rolling=await p.evaluate(()=>Array.from(window.__wheelLabels));
    assert.ok(rolling.length>=3&&rolling.every(text=>exactLabels.includes(text)));
    assert.equal(await button('换个转盘').isDisabled(),true);
  }
  const expected='任务：'+themes[0].slots[2].fullText;
  await frame.locator('.wheel-result-full').waitFor();
  assert.equal(await frame.locator('.wheel-result').textContent(),expected);
  assert.equal(await frame.locator('.wheel-sr').textContent(),'抽中：'+themes[0].slots[2].fullText);
  assert.equal(await p.locator('dialog[open]').count(),width<700?0:1);
  for(const [id,name] of skins){
    await button('换个转盘').press('Enter');
    const panel=p.getByRole('dialog',{name:'选择转盘'});
    await panel.waitFor();
    assert.equal(await panel.locator('.wheel-theme-choice').count(),4);
    await panel.getByRole('button',{name,exact:true}).press('Enter');
    await frame.getByRole('heading',{name}).waitFor();
    assert.equal(await frame.getAttribute('data-wheel-skin'),id);
    assert.equal(await panel.isHidden(),true);
    const asset=await frame.evaluate(async (stage,key)=>{
      const url=getComputedStyle(stage.querySelector('.wheel-scenery')).backgroundImage;
      if(!url.includes('/couple-wheel-art/'+key+'.webp'))return false;
      const i=new Image();i.src='/couple-wheel-art/'+key+'.webp';await i.decode().catch(()=>{});return i.naturalWidth>0;
    },id);
    assert.equal(asset,true,id+' must display real local art');
    if(out&&width===393)await outerShot(f,out,'wheel-'+id+'-393.png');
  }
  await button('换个转盘').press('Enter');
  if(out&&width===393)await outerShot(f,out,'wheel-theme-sheet-393.png');
  await f.outer.keyboard.press('Escape');
  assert.ok(await p.getByRole('dialog',{name:'选择转盘'}).isHidden());
  await button('返回一起玩').press('Enter');
  await frame.waitFor({state:'hidden'});
  assert.equal(await p.locator('#app').isHidden(),false);
  await p.waitForFunction(()=>Boolean(document.activeElement?.contains(document.querySelector('#coupleWheelEntry'))));
  console.log('PASS wheel',width,opts.wrapper?'393×852 frame':'native viewport',JSON.stringify(measurements));
 }finally{await f.end();}
}
async function outerShot(f,dir,name){await f.outer.screenshot({path:path.join(dir,name)});}
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{
  await run(browser,1280);
  await run(browser,393,{wrapper:true,reducedMotion:'reduce'});
  await run(browser,320,{reducedMotion:'reduce'});
  await run(browser,1280,{fallback:true});
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});

