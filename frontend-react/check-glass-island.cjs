'use strict';

// Test the isolated synthetic classic preview, never the owner's site or account.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');
const origin='http://glass-preview.localhost:3012';
const prefix='/classic-preview/';
const games={match:'默契盲选',date:'约会抽签',talk:'聊一张卡'};
const buttons='#play .space-games > button[data-play]';
const apiOK=new Set(['me','state','profile','together','danmaku'].map(name=>prefix+'api/'+name));
const originalAssets=new Set(['space.css','motion.js','together.js','lake.svg'].map(name=>prefix+'assets/'+name));
const devAsset=path=>path==='/favicon.ico'||path==='/src/native-glass-island.jsx'||path==='/src/native-glass-island.css'||
  /^\/(?:src\/vendor\/liquid-glass\/|node_modules\/\.vite\/deps\/|@id\/|@vite\/)/.test(path);

async function newSample(browser,{width,touch,reduced=false,off=false}){
  const context=await browser.newContext({viewport:{width,height:touch?800:950},hasTouch:touch,isMobile:touch,
    reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'});
  await context.addCookies(['127.0.0.1','localhost'].map((host,i)=>({
    name:'fake-classic-session-'+i,value:'fixture-only',url:'http://'+host+':3010/',httpOnly:true
  })));
  const page=await context.newPage();
  const blocked=[],requests=[],responses=[],errors=[];
  page.setDefaultTimeout(7500);
  await context.route('**/*', route=>{
    const request=route.request(),location=new URL(request.url()),method=request.method(),path=location.pathname;
    if(location.origin!==origin||!['GET','HEAD'].includes(method)||
       !(path===prefix||path===prefix.slice(0,-1)||originalAssets.has(path)||apiOK.has(path)||devAsset(path))){
      blocked.push({source:location.origin,path,method});return route.abort();
    }
    requests.push(request);
    return route.continue();
  });
  await context.routeWebSocket('**/*', socket=>{
    const ws=new URL(socket.url());
    if(ws.protocol!=='ws:'||ws.host!==new URL(origin).host){
      blocked.push({source:ws.origin,method:'WS'});return socket.close();
    }
    socket.connectToServer();
  });
  page.on('response',response=>responses.push({
    path:new URL(response.url()).pathname,status:response.status(),mime:response.headers()['content-type']??''
  }));
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(selector=>{
    const capture=()=>{
      const controls=[...document.querySelectorAll(selector)];
      if(controls.length!==3||window.__nativeGameButtons)return;
      window.__nativeGameButtons=Object.fromEntries(controls.map(el=>[el.dataset.play,el]));
      observer.disconnect();
    };
    const observer=new MutationObserver(capture);
    observer.observe(document,{childList:true,subtree:true});
    capture();
  },buttons);
  return {page,blocked,close:()=>context.close(),finish:async()=>{
    assert.deepEqual(blocked,[],'No request may contact 3010, an external site, a real private path, or a mutation');
    assert.deepEqual(errors,[],'Synthetic original page had a JavaScript error');
    assert.deepEqual(await context.cookies(origin),[],'The preview host must not receive or set old-site cookies');
    assert.equal((await context.cookies()).length,2,'Only the two intentionally seeded fake old-site cookies should exist');
    for(const request of requests){
      const headers=await request.allHeaders();
      assert.ok(!headers.cookie&&!headers.authorization,'All preview network traffic is anonymous');
    }
    assert.ok(responses.some(r=>r.path===prefix+'api/state'&&r.status===200),
      'Use the real synthetic endpoint rather than intercepting and fabricating its response in the test');
    assert.ok(!responses.some(r=>r.status>=400&&r.path!=='/favicon.ico'),
      'All selected preview assets and synthetic responses must load: '+JSON.stringify(responses.filter(r=>r.status>=400)));
    const css=responses.find(r=>r.path==='/src/native-glass-island.css');
    assert.ok(css?.status===200&&css.mime.startsWith('text/css'),
      'The new island stylesheet must actually load as CSS (not a 200 HTML catch-all): '+JSON.stringify(css));
    const modules=responses.filter(r=>r.status===200).map(r=>r.path);
    assert.equal(modules.includes('/src/native-glass-island.jsx'),!off,'The off comparison never loads the island JavaScript');
    assert.equal(modules.includes('/src/vendor/liquid-glass/glass-layer.tsx'),!off,
      'The on mode must import the official native glass layer');
  }};
}

async function inspectButtons(page,expected,off){
  const list=page.locator(buttons);
  assert.equal(await list.count(),3);
  const actual=await list.evaluateAll(controls=>controls.map(el=>{
    const box=el.getBoundingClientRect(),parent=el.parentElement.getBoundingClientRect(),style=getComputedStyle(el);
    const canvas=el.querySelector(':scope > canvas'),context=canvas?.getContext('2d');
    const backing=canvas?.width>10&&canvas?.height>10;
    const pixels=backing&&context?context.getImageData(Math.floor(canvas.width/2)-3,Math.floor(canvas.height/2)-3,6,6).data:null;
    return {kind:el.dataset.play,same:window.__nativeGameButtons?.[el.dataset.play]===el,type:el.type,tab:el.tabIndex,
      name:el.querySelector('b').textContent,copy:el.querySelector('small').textContent,
      box:[box.left-parent.left,box.top-parent.top,box.width,box.height],color:style.color,
      ready:el.hasAttribute('data-glass-ready'),glassy:el.hasAttribute('data-couple-glass-island'),
      canvasFirst:el.firstElementChild===canvas,hideDecor:canvas?.getAttribute('aria-hidden')==='true',
      nonInteractive:canvas?getComputedStyle(canvas).pointerEvents==='none':true,
      painted:pixels?[...pixels].filter((a,i)=>i%4===3&&a>5).length:0};
  }));
  assert.deepEqual(actual.map(el=>el.kind),Object.keys(games));
  assert.ok(actual.every(el=>el.same&&el.type==='button'&&el.tab>=0&&el.box[2]>=44&&el.box[3]>=44),
    'Exactly the existing native buttons remain in the original keyboard and pointer grid: '+JSON.stringify(actual));
  assert.deepEqual(actual.map(el=>el.name),Object.values(games));
  if(expected==='drawn'){
    assert.ok(actual.every(el=>el.glassy&&el.ready&&el.painted>6&&el.canvasFirst&&el.hideDecor&&el.nonInteractive),
      'All three actual classic controls have rendered official original glass canvas, not cosmetic wrappers: '+JSON.stringify(actual));
  }else{
    assert.ok(actual.every(el=>!el.ready&&el.painted===0&&el.nonInteractive)&&(!off||actual.every(el=>!el.glassy)),
      'Original controls work with no shader in the off/WebGL fallback cases: '+JSON.stringify(actual));
  }
  const scoped=await page.locator('[data-couple-glass-island]').evaluateAll(els=>els.map(el=>el.dataset.play));
  assert.ok(scoped.length===0||JSON.stringify(scoped)===JSON.stringify(Object.keys(games)),
    'Only the three surfaces in the game area may get the glass island');
  return {buttons:actual,unrelated:await page.evaluate(()=>{
    const css=selector=>{const el=document.querySelector(selector),s=getComputedStyle(el);
      return [s.backgroundImage,s.backgroundColor,s.color,s.fontFamily];};
    return [css('#relationshipHero'),css('#uploadPhoto'),css('.space-nav a[href="#memories"]')];
  })};
}

async function exerciseGames(page,touch) {
  const button=kind=>page.locator(buttons+'[data-play="'+kind+'"]');
  const dialog=page.locator('#playDialog'),prompt=dialog.locator('.space-play-prompt');
  const choose=async(kind,index)=>{
    const control=button(kind);
    if(touch)await control.tap();
    else if(index===0){await control.focus();await page.keyboard.press('Enter');}
    else if(index===1){await page.keyboard.press('Tab');assert.ok(await control.evaluate(el=>el===document.activeElement));await page.keyboard.press('Space');}
    else{await page.keyboard.press('Tab');assert.ok(await control.evaluate(el=>el===document.activeElement));await page.keyboard.press('Enter');}
    await dialog.waitFor();
    assert.equal(await dialog.locator('#playDialogTitle').textContent(),games[kind]);
    await page.waitForFunction(()=>document.activeElement?.classList.contains('space-play-prompt'));
  };
  const leave=async(kind)=>{
    if(touch)await dialog.getByRole('button',{name:'关闭小游戏'}).tap();
    else await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(kind=>document.activeElement?.dataset.play===kind,kind);
  };
  await choose('match',0);
  assert.match(await prompt.textContent(),/突然空出一个下午/);
  await dialog.getByRole('button',{name:'窝在家里慢慢休息',exact:true}).press('Enter');
  assert.match(await prompt.textContent(),/轮到第二位/);
  await leave('match');

  await choose('date',1);
  assert.match(await prompt.textContent(),/待在家.*出门/);
  await dialog.getByRole('button',{name:'在家',exact:true}).press('Enter');
  assert.doesNotMatch(await prompt.textContent(),/今天想待在家/);
  await dialog.getByRole('button',{name:'再抽一个在家计划',exact:true}).waitFor();
  await leave('date');

  await choose('talk',2);
  assert.match(await prompt.textContent(),/最近哪件小事/);
  await dialog.getByRole('button',{name:'翻下一张',exact:true}).press('Enter');
  assert.match(await prompt.textContent(),/再做一次/);
  await leave('talk');
}

function assertSameLayout(a,b) {
  assert.deepEqual(a.unrelated,b.unrelated,'The hero, upload and navigation styles must not be edited by the island');
  for(let i=0;i<a.buttons.length;i++){
    const start=a.buttons[i],candidate=b.buttons[i];
    assert.deepEqual([start.name,start.copy,start.color],[candidate.name,candidate.copy,candidate.color],
      'The old copy and ink must be unchanged on '+start.kind);
    assert.ok(start.box.every((v,j)=>Math.abs(v-candidate.box[j])<=1.5),
      'The same native button must keep its grid position/size: '+JSON.stringify({start,candidate}));
  }
}

async function verify(browser,config,expected){
  const test=await newSample(browser,config),{page}=test;
  try {
    const uri=origin+prefix+(config.off?'?glass=off':'')+'#play';
    const response=await page.goto(uri,{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200);
    assert.equal(new URL(page.url()).origin,origin);
    assert.equal(new URL(page.url()).hash,'#play');
    assert.ok((await response.allHeaders())['content-security-policy']?.includes("form-action 'none'"),
      'The preview boundary disallows actual form submissions');
    await page.getByLabel('合成预览说明').getByText(/合成数据/).waitFor();
    await page.locator(buttons).first().scrollIntoViewIfNeeded();
    if(expected==='drawn')await page.waitForFunction(selector=>
      [...document.querySelectorAll(selector)].filter(el=>el.hasAttribute('data-glass-ready')).length===3,buttons);
    const actual=await inspectButtons(page,expected,config.off);
    await exerciseGames(page,config.touch);
    await test.finish();
    console.log('PASS classic synthetic game controls',config.width,config.touch?'touch':'keyboard',
      config.off?'original':expected,config.reduced?'reduced':'normal');
    return actual;
  }catch(error){
    if(test.blocked.length)error.message+='; blocked requests: '+JSON.stringify(test.blocked);
    if(expected==='drawn')error.message+='; synthetic glass diagnostics: '+JSON.stringify(await page.locator(buttons).evaluateAll(els=>
      els.map(e=>({game:e.dataset.play,host:e.hasAttribute('data-glass-host'),active:e.hasAttribute('data-glass-ready'),
        display:getComputedStyle(e).display,background:getComputedStyle(e).backgroundColor,
        canvas:[...e.querySelectorAll('canvas')].map(c=>[c.width,c.height])}))).catch(()=>[]));
    throw error;
  }finally{await test.close();}
}

async function main(){
  const launch=fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'};
  const browser=await chromium.launch(launch);
  const desk={width:1200,touch:false},phone={width:390,touch:true};
  let base;
  try {
    for(const config of [desk,phone]) {
      const off=await verify(browser,{...config,off:true},'fallback');
      const on=await verify(browser,config,'drawn');
      assertSameLayout(off,on);
      if(!config.touch)base=off;
    }
  }finally{await browser.close();}
  const fallback=await chromium.launch({...launch,args:['--disable-webgl']});
  try {
    const data=await verify(fallback,{...desk,reduced:true},'fallback');
    assertSameLayout(base,data);
  }finally{await fallback.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
