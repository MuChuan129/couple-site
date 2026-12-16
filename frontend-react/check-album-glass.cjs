'use strict';

// Independent check for the two proposed album controls. The live 3010 origin is never requested.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium}=require('playwright');
const originalStaticOnly=process.argv.includes('--legacy-static');
const compareLayerOnly=process.argv.includes('--layer-negative');
const smoke=process.argv.includes('--smoke');
const coldOnly=process.argv.includes('--cold-only');
const fullOfficial=!originalStaticOnly&&!compareLayerOnly;
const origin=originalStaticOnly?'http://localhost:3010':'http://glass-preview.localhost:3012';
const prefix=originalStaticOnly?'/':'/classic-preview/';
const assetPrefix=prefix+(originalStaticOnly?'':'assets/');
const bundleName=fullOfficial?'album-glass-full.js':'album-glass.js';
const buildDirectory=fullOfficial?'dist-album-glass-full':'dist-album-glass';
const bundlePath=assetPrefix+bundleName;
const pureAssets=new Set(['space.css','motion.js','together.js','lake.svg',bundleName].map(file=>assetPrefix+file));
if(fullOfficial)pureAssets.add(assetPrefix+'album-glass-full.css');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function assertOfficialRegistry(){
  const root=path.join(__dirname,'src','vendor','liquid-glass');
  const locked=JSON.parse(fs.readFileSync(path.join(root,'registry-lock.json'),'utf8'));
  for(const name of ['glass-button.tsx','glass-layer.tsx','engine.ts','dom-snapshot.ts']){
    assert.ok(locked.sha256[name],'Registry provenance for '+name+' must be pinned');
    assert.equal(digest(fs.readFileSync(path.join(root,name))),locked.sha256[name],
      'Use the unchanged official registry source for '+name);
  }
}
const apis=new Set(['me','state','profile','together','danmaku'].map(id=>prefix+'api/'+id));
const fakePhoto=new RegExp('^'+prefix+'api/photos/classic-photo-(?:[1-9]|1[01])$');
const fakeAccount={id:'qa-static-only',username:'sample-user',displayName:'合成测试',role:'member',gender:'female',active:true};
const fakeColors=['#b96868','#d88f60','#e2bd78','#9e6749','#a76982','#bc9566','#c98173','#b4875b','#847260','#cc786a','#e2b18d'];
function fulfillLegacyApi(route,p){
  if(fakePhoto.test(p)){
    const index=Number(p.split('-').at(-1))-1;
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="'+fakeColors[index]+'"/><circle cx="352" cy="95" r="42" fill="#f6daae"/></svg>';
    return route.fulfill({status:200,contentType:'image/svg+xml; charset=utf-8',body:svg});
  }
  const key=p.split('/').at(-1);
  const photos=fakeColors.map((_,i)=>({id:'classic-photo-'+(i+1),name:'合成照片 '+(i+1),mime:'image/svg+xml',
    createdAt:new Date(Date.UTC(2026,3,1+i)).toISOString()}));
  const response={me:fakeAccount,profile:fakeAccount,state:{settings:{},photos,anniversaries:[]},
    together:{me:fakeAccount,pair:null,partner:null,pairEligibility:'unpaired',mutual:false},
    danmaku:{paired:false,messages:[],permanent:null}}[key];
  return route.fulfill({status:200,json:response});
}
const controls=['albumPrev','albumNext'];
const selector='#albumPrev,#albumNext';
const activeMarker=fullOfficial?'data-couple-album-full':'data-couple-album-glass';
const readySelector='['+activeMarker+'][data-glass-ready]';
const monthCount=11;
const stillClose='#albumVolume[data-book-shape="closed"]:not([aria-busy])';
const settledOpen='#albumVolume[data-book-shape="open"]:not([aria-busy])';

async function prepare(browser,{width,height,touch,reduced,forced,off,holdShader}){
  const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,
    reducedMotion:reduced?'reduce':'no-preference',forcedColors:forced?'active':'none',serviceWorkers:'block'});
  if(!originalStaticOnly)await context.addCookies(['localhost','127.0.0.1'].map((host,i)=>({
    name:'fake-old-site-'+i,value:'synthetic-only',url:'http://'+host+':3010/',httpOnly:true
  })));
  if(holdShader)await context.addInitScript(()=>{
    const proto=window.WebGL2RenderingContext?.prototype;
    if(!proto)return;
    const query=proto.getProgramParameter,extend=proto.getExtension;
    let waiting=true,polls=0,completion;
    proto.getExtension=function(name){
      const ext=extend.call(this,name);
      if(name==='KHR_parallel_shader_compile'&&ext)completion=ext.COMPLETION_STATUS_KHR;
      return ext;
    };
    proto.getProgramParameter=function(program,param){
      if(waiting&&completion!==undefined&&param===completion){polls++;return false;}
      return query.call(this,program,param);
    };
    window.__qaGlassShaderWait={get polls(){return polls;},release(){waiting=false;}};
  });
  const page=await context.newPage();page.setDefaultTimeout(8500);
  const denied=[],requests=[],responses=[],errors=[];let bundle;
  await context.route('**/*',route=>{
    const request=route.request(),u=new URL(request.url()),p=u.pathname;
    if(u.origin!==origin||!['GET','HEAD'].includes(request.method())||
       !(p===prefix||p===prefix.slice(0,-1)||p==='/favicon.ico'||pureAssets.has(p)||apis.has(p)||fakePhoto.test(p))){
      denied.push([request.method(),u.origin,p]);return route.abort();
    }
    requests.push(request);
    if(originalStaticOnly&&(apis.has(p)||fakePhoto.test(p)))return fulfillLegacyApi(route,p);
    if(originalStaticOnly&&p==='/favicon.ico')return route.fulfill({status:204});
    return route.continue();
  });
  await context.routeWebSocket('**/*',socket=>{
    const u=new URL(socket.url());
    if(originalStaticOnly||u.protocol!=='ws:'||u.host!==new URL(origin).host){denied.push(['WS',u.origin]);return socket.close();}
    socket.connectToServer();
  });
  page.on('response',r=>{
    const location=new URL(r.url());if(location.pathname===bundlePath)bundle=r;
    responses.push({path:location.pathname,status:r.status(),mime:r.headers()['content-type']??''});
  });
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(ids=>{
    const scan=()=>{
      const nodes=ids.map(id=>document.getElementById(id));
      if(!nodes.every(Boolean)||window.__qaAlbumNative)return;
      window.__qaAlbumNative=nodes;observer.disconnect();
    };
    const observer=new MutationObserver(scan);observer.observe(document,{childList:true,subtree:true});scan();
  },controls);
  const finish=async()=>{
    assert.deepEqual(denied,[],'Preview may only fetch its synthetic local GET routes');
    assert.deepEqual(errors,[]);
    assert.deepEqual(await context.cookies(origin),[],'Classic preview did not inherit nor set a cookie');
    assert.equal((await context.cookies()).length,originalStaticOnly?0:2,
      'Original-static verification sends no cookies; the preview uses only two deliberately synthetic old-host cookies');
    for(const r of requests){
      const untrusted=await r.allHeaders();
      assert.ok(!untrusted.cookie&&!untrusted.authorization,'Do not send old session or authorization traffic');
    }
    assert.ok(responses.some(r=>r.path===prefix+'api/state'&&r.status===200));
    assert.ok(responses.some(r=>fakePhoto.test(r.path)&&r.status===200&&/^image\//.test(r.mime)),
      'The test sees actual generated image responses from the preview, not HTTP mocks');
    assert.ok(!responses.some(r=>r.status>=400&&r.path!=='/favicon.ico'),
      'The preview must not lose any fixture or JS/CSS resource: '+JSON.stringify(responses.filter(r=>r.status>=400)));
    const expectedBundle=!off&&(!originalStaticOnly||!reduced);
    assert.equal(Boolean(bundle),expectedBundle,'Only eligible album-on visits activate the in-project glass bundle');
    if(bundle){
      assert.equal(bundle.status(),200);
      assert.match(bundle.headers()['content-type'],/javascript/);
      const actual=digest(await bundle.body());
      const local=digest(fs.readFileSync(path.join(__dirname,buildDirectory,bundleName)));
      assert.equal(actual,local,'The preview has to run the actual built official album-glass bundle');
      if(originalStaticOnly)assert.equal(local,digest(fs.readFileSync(path.join(__dirname,'..','public',bundleName))),
        'The staged derivative and local-site asset must match exactly');
    }
    for(const name of fullOfficial?['space.css','album-glass-full.css']:['space.css']){
      const styles=responses.find(r=>r.path===assetPrefix+name);
      assert.ok(styles?.status===200&&styles.mime.startsWith('text/css'),
        'The stylesheet must really load as CSS, not an HTML fallback: '+JSON.stringify({name,styles}));
    }
  };
  return {context,page,denied,finish};
}

async function stableFirst(page,mobile){
  await page.locator(settledOpen).waitFor();
  const prev=page.locator('#albumPrev');
  assert.ok(await prev.isEnabled());
  assert.match(await prev.getAttribute('aria-label'),/上一页.*合上/);
  assert.equal(await page.locator('#albumClose,#photos .album-corner[data-album-turn="-1"]').count(),0);
  await page.locator('#albumPageStatus').filter({hasText:mobile?'1 / 11':'1–2 / 11'}).waitFor();
}
async function snap(page){
  return page.locator('#albumBook').evaluate(shell=>{
    const r=n=>n.getBoundingClientRect(),survey=(...cols)=>cols.map(n=>Math.round(n*100)/100);
    const volume=r(shell.querySelector('#albumVolume')), bar=r(shell.querySelector('.album-toolbar'));
    const counter=r(shell.querySelector('#albumPageStatus')),scroll=window.scrollY;
    const controls=['albumPrev','albumNext'].map(id=>{
      const el=document.getElementById(id),box=r(el),style=getComputedStyle(el);
      const source=window.__qaAlbumNative?.find(n=>n.id===id);
      return {id,text:el.innerText.trim(),type:el.type,
        layout:survey(box.left+box.width/2-bar.left,box.top+box.height/2-bar.top,el.offsetWidth,el.offsetHeight),
        same:el===source,sourceDetached:source!==undefined&&!source.isConnected,
        official:el.hasAttribute('data-couple-album-full'),singular:document.querySelectorAll('#'+id).length===1,
        color:style.color,background:style.backgroundColor,radius:style.borderTopLeftRadius};
    });
    return {controls,bar:survey(bar.top+scroll,bar.height,counter.top+scroll,counter.height),volume:survey(volume.top+scroll,volume.height),
      scroll,root:document.documentElement.scrollWidth-window.innerWidth};
  });
}
function assertSame(before,after,message){
  assert.ok(before.length===after.length&&before.every((v,i)=>Math.abs(v-after[i])<=1.1),
    message+': '+JSON.stringify({before,after}));
}
function validControls(m){
  assert.ok(m.root<=1);
  assert.ok(m.controls.every(el=>el.singular&&el.type==='button'&&el.layout[2]>=44&&el.layout[3]>=44&&
    (el.same||(fullOfficial&&el.official&&el.sourceDetached))),
    'One native button per old ID, with no hidden duplicate and at least a 44px target: '+JSON.stringify(m.controls));
  assert.ok(Math.abs(m.bar[1]-44)<=1.1,'The now-fixed toolbar footprint stays 44px: '+JSON.stringify(m.bar));
}
async function verifyGlass(page,mode,cfg){
  const fullCssFallback=fullOfficial&&mode==='fallback'&&!cfg.off&&!cfg.reduced&&!cfg.forced;
  if(mode==='painted')await page.waitForFunction(selector=>
    [...document.querySelectorAll(selector)].filter(el=>el.id.startsWith('album')).length===2,readySelector,{timeout:18500});
  else if(fullCssFallback)await page.waitForFunction(()=>document.querySelectorAll('[data-couple-album-full]').length===2);
  const data=await page.locator(selector).evaluateAll(buttons=>buttons.map(button=>{
    const s=getComputedStyle(button),canvas=button.querySelector(':scope > canvas'),own=[...button.children];
    const ctx=canvas?.width>12&&canvas?.height>12?canvas.getContext('2d'):null;
    const pixels=ctx?ctx.getImageData(Math.floor(canvas.width/2)-4,Math.floor(canvas.height/2)-4,8,8).data:null;
    let opaque=0,purple=0;
    if(pixels)for(let i=0;i<pixels.length;i+=4){
      const [r,g,b,a]=pixels.slice(i,i+4);if(a<24)continue;
      opaque++;if(r>g+18&&b>g+20)purple++;
    }
    const probe=document.createElement('canvas');probe.width=probe.height=1;
    const p=probe.getContext('2d',{willReadFrequently:true});
    p.fillStyle=s.backgroundColor;p.fillRect(0,0,1,1);
    const fill=[...p.getImageData(0,0,1,1).data];
    return {id:button.id,ready:button.hasAttribute('data-glass-ready'),alphaPixels:opaque,purple,fill,
      tone:button.getAttribute('data-glass-tone'),bg:s.backgroundColor,radius:s.borderTopLeftRadius,
      official:button.hasAttribute('data-couple-album-full'),glassHost:button.hasAttribute('data-glass-host'),
      sourceDetached:window.__qaAlbumNative?.find(n=>n.id===button.id)?.isConnected===false,
      original:window.__qaAlbumNative?.find(n=>n.id===button.id)===button,
      builtInClasses:['inline-flex','font-semibold','whitespace-nowrap'].every(name=>button.classList.contains(name)),
      arrows:[...button.querySelectorAll('svg[aria-hidden="true"] path')].map(part=>part.getAttribute('d')),
      native:own[0]===canvas,ghost:canvas?.getAttribute('aria-hidden')==='true',
      passClicks:!canvas||getComputedStyle(canvas).pointerEvents==='none'};
  }));
  assert.ok(data.every(el=>el.passClicks),'The glass must never swallow a native click');
  if(mode==='painted'){
    assert.ok(data.every(el=>el.ready&&el.native&&el.ghost&&el.alphaPixels>8&&el.purple<=el.alphaPixels*.1&&
      el.fill[3]<180&&!(el.fill[3]>10&&el.fill[0]>el.fill[1]+18&&el.fill[2]>el.fill[1]+20)),
    'Both real native controls need visibly rendered non-purple glass and truly transparent host fills: '+JSON.stringify(data));
    assert.ok(data.every(el=>parseFloat(el.radius)>14),'Both glass contours are rounded, not square capsules');
    if(fullOfficial)assert.ok(data.every(el=>el.official&&el.glassHost&&el.sourceDetached&&el.builtInClasses&&
      el.arrows.length===2&&el.arrows[0]===(el.id==='albumPrev'?'M5.5 12.002H19':'M18.5 12L4.99997 12')&&
      (el.tone==='light'||el.tone==='dark')),
      'The complete official clear GlassButton must replace the original native node, retain one arrow, and set the real clear-render tone: '+JSON.stringify(data));
    else assert.ok(data.every(el=>!el.official&&!el.sourceDetached),'The old canvas-on-native path is the negative control, never the full component');
  }else if(mode==='fallback'){
    assert.ok(data.every(el=>!el.ready&&el.alphaPixels===0),'Fallback must never leave a stale glass bitmap running: '+JSON.stringify(data));
    if(fullCssFallback)assert.ok(data.every(el=>el.official&&el.sourceDetached&&el.builtInClasses&&el.native),
      'Without WebGL the official native GlassButton still works with its clear CSS fallback: '+JSON.stringify(data));
    if(fullOfficial&&!fullCssFallback)assert.ok(data.every(el=>el.original&&!el.official),
      'Off, reduced motion, and forced colors retain the original native buttons: '+JSON.stringify(data));
  }
  const marks=await page.locator('['+activeMarker+']').evaluateAll(nodes=>nodes.map(el=>el.id).sort());
  assert.ok(marks.length===0||JSON.stringify(marks)===JSON.stringify(controls.slice().sort()),'Only the requested two controls are touched');
  return data;
}
async function actualRose(page){
  const face=page.locator('#photos .album-cover');
  assert.equal(await face.locator('.album-stamp path[d^="M60 121"],.album-stamp path[d^="M92 121"],.album-stamp path[d^="M92 26"]').count(),3);
  if(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches))return 'system colors';
  const bound=await face.boundingBox();
  const x=Math.floor(bound.x+bound.width*.72),y=Math.floor(bound.y+bound.height*.16);
  const rgb=await page.evaluate(async b64=>{
    const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    return [...ctx.getImageData(2,2,1,1).data].slice(0,3);
  },(await page.screenshot({clip:{x,y,width:5,height:5},scale:'css'})).toString('base64'));
  assert.ok(rgb[0]>rgb[1]+18&&rgb[0]>rgb[2]+9,'The cover still paints actual warm rose: '+rgb);
  return rgb;
}
async function traceBook(page){
  await page.evaluate(()=>{
    const bar=document.querySelector('.album-toolbar'),pageStatus=document.querySelector('#albumPageStatus'),
      volume=document.querySelector('#albumVolume');
    const frames=[];let raf;
    const capture=()=>{
      const b=bar.getBoundingClientRect(),label=pageStatus.getBoundingClientRect(),v=volume.getBoundingClientRect();
      frames.push({shape:volume.dataset.bookShape,
        painted:[b.top+scrollY,b.height,label.top+scrollY,label.height,v.top+scrollY,v.height,scrollY]});
      raf=requestAnimationFrame(capture);
    };
    capture();
    window.__albumGlassTrace=()=>{cancelAnimationFrame(raf);return frames;};
  });
}
async function stableDuring(page,phase){
  const frames=await page.evaluate(()=>window.__albumGlassTrace());
  assert.ok(frames.length>=7&&frames.some(f=>f.shape===phase),'The trace sampled genuine opening/closing motion');
  for(const frame of frames)assertSame(frames[0].painted,frame.painted,'The glass controls, page number and book may not push layout while '+phase);
}

async function pressOfficialButton(page,button){
  await button.scrollIntoViewIfNeeded();
  const frame=await button.boundingBox();
  const x=frame.x+frame.width*.5,y=frame.y+frame.height*.5;
  await page.mouse.move(x,y);
  await page.waitForFunction(()=>{const el=document.querySelector('#albumNext[data-glass-ready]');
    return el&&el.getBoundingClientRect().width/el.offsetWidth>1.006;},null,{timeout:1800});
  await page.waitForTimeout(180);
  const hover=await button.evaluate(el=>el.getBoundingClientRect().width/el.offsetWidth);
  await page.mouse.down();
  let press;
  try {
    await page.waitForFunction(baseline=>{
      const el=document.querySelector('#albumNext[data-glass-ready]');
      return el&&el.getBoundingClientRect().width/el.offsetWidth>baseline+.012;
    },hover,{timeout:1800});
    press=await button.evaluate(el=>el.getBoundingClientRect().width/el.offsetWidth);
  }finally{await page.mouse.up();}
  assert.ok(press>hover+.012,'Pointer down actually swells the official button beyond its hover optics');
  return {hover:+hover.toFixed(3),press:+press.toFixed(3)};
}

async function check(browser,cfg,mode,{long=true}={}){
  const test=await prepare(browser,cfg),{page}=test;
  const volume=page.locator('#albumVolume'),toolbar=page.locator('.album-toolbar'),counter=page.locator('#albumPageStatus');
  const next=page.locator('#albumNext'),prev=page.locator('#albumPrev'),cover=page.locator('#photos .album-open');
  const use=target=>cfg.touch?target.tap():target.press('Enter');
  const waitFrame=async()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const stage=(shape,pathname)=>volume.locator('.album-turning.'+shape+pathname);
  const mounted=()=>page.locator('#albumBook').evaluate(el=>el.scrollIntoView({behavior:'instant',block:'center'}));
  try{
    const variant=fullOfficial?'album-full':'album';
    const launch=origin+prefix+(originalStaticOnly?'':'?glass='+variant+(cfg.off?'-off':''))+'#memories';
    const response=await page.goto(launch,{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200);
    await page.locator(stillClose).waitFor();
    await toolbar.scrollIntoViewIfNeeded();
    await mounted();
    const rose=await actualRose(page);
    const coverBackground=await page.locator('#photos .album-cover').evaluate(el=>getComputedStyle(el).backgroundImage);
    assert.ok(await prev.isDisabled()&&await next.isEnabled());
    const initial=await snap(page);validControls(initial);
    await traceBook(page);
    await use(next);
    await stage('next','.cover-open').waitFor({state:'attached'});
    await stableFirst(page,cfg.touch);
    await stableDuring(page,'opening');
    const open=await snap(page);validControls(open);
    assertSame(initial.bar,open.bar,'Opening does not shift the toolbar or page number');
    assertSame(initial.volume,open.volume,'Opening does not shift/resize the vertical book footprint');
    const paint=await verifyGlass(page,mode,cfg);
    let pressPhysics;
    if(long){
      const stride=cfg.width<=640?1:2;
      for(let first=1;first<monthCount;first+=stride){
        if(first===1&&fullOfficial&&mode==='painted'&&!cfg.touch)pressPhysics=await pressOfficialButton(page,next);
        else await use(next);
        await volume.locator('canvas.album-mesh').waitFor();
        const firstNext=first+stride,lastNext=Math.min(firstNext+stride-1,monthCount);
        const label=(lastNext===firstNext?String(firstNext):firstNext+'–'+lastNext)+' / '+monthCount;
        await counter.filter({hasText:label}).waitFor();
        await page.locator(settledOpen).waitFor();
      }
      assert.ok(await next.isDisabled()&&await prev.isEnabled(),'Last page keeps Next disabled rather than closing');
      await page.locator('#albumBook').press('ArrowRight');
      await waitFrame();
      await page.locator(settledOpen).waitFor();
      assert.match(await counter.textContent(),/^11 \/ 11$/);
      for(let first=monthCount;first>1;first-=stride){
        await use(prev);await volume.locator('canvas.album-mesh').waitFor();await page.locator(settledOpen).waitFor();
      }
      await stableFirst(page,cfg.touch);
    }
    await traceBook(page);
    await use(prev);
    const returning=stage('prev','.cover-close');
    await returning.waitFor({state:'attached'});
    assert.equal(await returning.locator('.album-face.front .album-cover').evaluate(el=>getComputedStyle(el).backgroundImage),
      coverBackground,'The returning cover stays the original rose, not the new glass material');
    await page.locator(stillClose).waitFor();
    await stableDuring(page,'closing');
    const end=await snap(page);validControls(end);
    assertSame(open.bar,end.bar,'Closing does not shift the 44px toolbar or page number');
    assertSame(open.volume,end.volume,'Closing does not shift the vertical book footprint');
    assert.ok(await prev.isDisabled()&&await cover.isVisible());
    await page.waitForFunction(()=>document.activeElement===document.querySelector('#albumBook'));
    await mounted();
    await actualRose(page);
    await use(next);await stableFirst(page,cfg.touch);
    await page.locator('#albumBook').press('ArrowLeft');
    await waitFrame();
    await stableFirst(page,cfg.touch);
    assert.equal(await page.locator('#play [data-couple-album-glass],#play [data-couple-album-full]').count(),0,
      'Album mode does not enhance other games or actions');
    await test.finish();
    console.log('PASS album glass, 44px geometry, rose cover and legacy controls',cfg.width,mode,
      originalStaticOnly?'3010 static + synthetic APIs':cfg.off?'switch off':'3012 album only',
      JSON.stringify({rose,paint,pressPhysics,bar:open.bar}));
    return open;
  }catch(e){
    if(test.denied.length)e.message+='; blocked: '+JSON.stringify(test.denied);
    throw e;
  }finally{await test.context.close();}
}
async function verifyNativeWhilePreparing(browser){
  const cfg={width:1280,height:900,touch:false,holdShader:true};
  const test=await prepare(browser,cfg),{page}=test;
  const book=page.locator('#albumBook'),volume=page.locator('#albumVolume');
  const next=page.locator('#albumNext'),prev=page.locator('#albumPrev');
  try {
    const url=origin+prefix+'?glass=album-full#memories';
    const response=await page.goto(url,{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200);
    await page.locator(stillClose).waitFor();
    await page.locator('.album-toolbar').scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>window.__qaGlassShaderWait?.polls>1,null,{timeout:12000});
    assert.equal(await page.locator('[data-couple-album-full]').count(),0,
      'While real KHR work is pending, the prior controls must stay mounted');
    assert.ok(await next.evaluate(el=>window.__qaAlbumNative.find(node=>node.id===el.id)===el&&!el.disabled));
    await next.press('Enter');
    await volume.locator('.album-turning.cover-open').waitFor({state:'attached'});
    await stableFirst(page,false);
    assert.ok(await prev.evaluate(el=>window.__qaAlbumNative.find(node=>node.id===el.id)===el&&!el.disabled));
    await prev.press('Enter');
    await volume.locator('.album-turning.cover-close').waitFor({state:'attached'});
    assert.equal(await page.locator('[data-couple-album-full]').count(),0);
    await page.evaluate(()=>window.__qaGlassShaderWait.release());
    await page.locator(stillClose).waitFor();
    await page.waitForFunction(()=>document.activeElement===document.querySelector('#albumBook'));
    await page.waitForFunction(()=>document.querySelectorAll('[data-couple-album-full]').length===2,null,{timeout:18500});
    await next.press('Enter');
    await stableFirst(page,false);
    await verifyGlass(page,'painted',cfg);
    await test.finish();
    console.log('PASS cold official shader held pending: original controls open/close/focus, then usable complete official glass');
  }catch(e){
    if(test.denied.length)e.message+='; blocked: '+JSON.stringify(test.denied);
    throw e;
  }finally{await test.context.close();}
}
async function main(){
  assertOfficialRegistry();
  const launch=fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'};
  const browser=await chromium.launch(launch);
  const desk={width:1280,height:900,touch:false},standard={width:390,height:820,touch:true},compact={width:320,height:740,touch:true};
  try{
    if(compareLayerOnly){
      await check(browser,desk,'painted',{long:false});
      return;
    }
    if(coldOnly){
      assert.ok(fullOfficial,'The cold setup requires the isolated complete component');
      await verifyNativeWhilePreparing(browser);
      return;
    }
    const base=originalStaticOnly?null:await check(browser,{...desk,off:true},'fallback',{long:false});
    const glass=await check(browser,desk,'painted',{long:!smoke});
    if(base){
      assertSame(base.bar,glass.bar,'Toolbar stays in its original place with the transparent island');
      for(let i=0;i<2;i++)assertSame(base.controls[i].layout,glass.controls[i].layout,'Native button position in off/on desktop comparison');
    }
    await check(browser,standard,'painted',{long:!smoke});
    await check(browser,compact,'painted',{long:!smoke});
    await check(browser,{...compact,reduced:true},'fallback',{long:false});
    if(fullOfficial)await check(browser,{...compact,forced:true},'fallback',{long:false});
  }finally{await browser.close();}
  const noGPU=await chromium.launch({...launch,args:['--disable-webgl']});
  try{await check(noGPU,standard,'fallback',{long:false});}
  finally{await noGPU.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
