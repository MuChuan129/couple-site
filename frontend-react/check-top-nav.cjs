'use strict';

// This browser test uses only the isolated classic preview and synthetic records.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium}=require('playwright');
const origin='http://glass-preview.localhost:3012';
const base='/classic-preview/';
const nav='#spaceHeader nav.space-nav';
const links=nav+' > a[href^="#"]';
const lens='canvas[data-space-nav-lens]';
const routes=['overview','daily','memories','timeline','play'];
const labels=['首页','日常','相册','时间线','一起玩'];
const api=new Set(['me','state','profile','together','danmaku'].map(x=>base+'api/'+x));
const photos=/^\/classic-preview\/api\/photos\/classic-photo-(?:[1-9]|1[01])$/;
const bundlePath=base+'assets/space-glass.js';
const localStatic=/^\/classic-preview\/assets\/(?:space\.css|motion\.js|together\.js|lake\.svg|album-glass-full\.(?:js|css)|(?:space-)?(?:top-)?nav-glass(?:-island)?\.(?:js|css)|glass-nav\.(?:js|css)|space-glass\.(?:js|css))$/;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const dates=Array.from({length:24},(_,i)=>({id:'fake-nav-event-'+(i+1),title:'合成日期 '+(i+1),
  date:'2026-04-'+String(i+1).padStart(2,'0'),note:'纯测试记录'}));

async function setup(browser,config){
  const context=await browser.newContext({viewport:{width:config.width,height:config.height},hasTouch:!!config.mobile,
    isMobile:!!config.mobile,reducedMotion:config.reduced?'reduce':'no-preference',serviceWorkers:'block'});
  await context.addCookies(['localhost','127.0.0.1'].map((host,i)=>({name:'fake-nav-session-'+i,
    value:'fixture-not-a-session',url:'http://'+host+':3010/',httpOnly:true})));
  const page=await context.newPage();
  page.setDefaultTimeout(8500);
  const blocked=[],requests=[],responses=[],errors=[];let bundle;
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname,method=req.method();
    if(url.origin!==origin||!['GET','HEAD'].includes(method)||!(
      path===base||path===base.slice(0,-1)||path==='/favicon.ico'||localStatic.test(path)||api.has(path)||photos.test(path)
    )){
      blocked.push([url.origin,path,method]);return route.abort();
    }
    requests.push(req);
    if(config.events&&path===base+'api/state'){
      // Node-side route.fetch does not share Chrome's .localhost hostname
      // handling. Use the same fixture identifiers and keep actual image GETs
      // served by the isolated preview; only the synthetic state is mocked.
      const photos=Array.from({length:11},(_,i)=>({id:'classic-photo-'+(i+1),name:'合成照片 '+(i+1),
        mime:'image/svg+xml',createdAt:new Date(Date.UTC(2026,3,i+1)).toISOString()}));
      return route.fulfill({status:200,json:{settings:{},photos,anniversaries:dates}});
    }
    return route.continue();
  });
  await context.routeWebSocket('**/*',ws=>{
    const u=new URL(ws.url());
    blocked.push([u.origin,'websocket']);return ws.close();
  });
  page.on('response',r=>{
    const location=new URL(r.url());
    if(location.pathname===bundlePath)bundle=r;
    responses.push({path:location.pathname,status:r.status(),mime:r.headers()['content-type']??''});
  });
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(selector=>{
    const capture=()=>{
      const all=[...document.querySelectorAll(selector)];
      if(all.length===5&&!window.__qaNavOriginal){
        window.__qaNavOriginal=all;
        observer.disconnect();
      }
    };
    const observer=new MutationObserver(capture);
    observer.observe(document,{childList:true,subtree:true});capture();
  },links);
  const finish=async()=>{
    assert.deepEqual(blocked,[],'No asset or API should leave the preview origin or its read-only fixture routes');
    assert.deepEqual(errors,[],'There should be no uncaught script errors');
    assert.equal((await context.cookies()).length,2,'Only deliberately synthetic old-host cookies exist');
    assert.deepEqual(await context.cookies(origin),[],'The separate preview host has no account cookie');
    for(const r of requests){
      const header=await r.allHeaders();
      assert.ok(!header.cookie&&!header.authorization,'No request sends a cookie or authentication header');
    }
    assert.ok(responses.some(r=>r.path===base+'api/state'&&r.status===200),'Actually read the isolated fixture state');
    assert.ok(!responses.some(r=>r.status>=400&&r.path!=='/favicon.ico'),
      'An asset or fixture failed: '+JSON.stringify(responses.filter(r=>r.status>=400)));
    for(const r of responses.filter(r=>r.path.endsWith('.css')&&r.status===200))assert.match(r.mime,/text\/css/);
    assert.equal(bundle?.status(),200,'Both comparisons serve the combined bundle to preserve the full existing album controls');
    assert.equal(digest(await bundle.body()),digest(fs.readFileSync(path.join(__dirname,'dist-space-glass','space-glass.js'))),
      'The browser must run the exact local shared official-lens/button build');
    const navCss=responses.find(r=>r.path===base+'assets/space-nav-glass.css');
    if(config.off)assert.equal(navCss,undefined,'The unstyled comparison does not load the navigation style');
    else assert.ok(navCss?.status===200&&navCss.mime.startsWith('text/css'),
      'The enabled preview must serve real navigation CSS, not HTML');
  };
  return {context,page,blocked,finish};
}
async function openPreview(test,cfg){
  const response=await test.page.goto(origin+base+(cfg.off?'?glass=nav-off':'?glass=nav')+'#'+(cfg.start??'overview'),
    {waitUntil:'domcontentloaded'});
  assert.equal(response.status(),200);
  await test.page.locator(nav).waitFor();
  await test.page.locator('#app').waitFor();
  if(cfg.events)await test.page.locator('#events > li').nth(23).waitFor();
  await test.page.waitForFunction(()=>document.querySelector('.space-nav a[aria-current]')!==null);
}
function link(page,id){return page.locator(nav+' > a[href="#'+id+'"]');}
async function structure(page,cfg){
  const details=await page.locator(nav).evaluate(el=>{
    const bounds=node=>node?.getBoundingClientRect().toJSON();
    const anchors=[...el.querySelectorAll(':scope > a[href^="#"]')].map(a=>{
      const text=a.querySelector(':scope > span:not([data-glass-highlight])'),r=bounds(a);
      return {id:a.hash.slice(1),label:text?.textContent.trim(),direct:a.parentElement===el,tag:a.tagName,
        same:window.__qaNavOriginal?.includes(a),index:a.tabIndex,role:a.getAttribute('role'),
        box:r,labelWidth:text?.clientWidth,labelScroll:text?.scrollWidth,icons:a.querySelectorAll('svg').length};
    });
    return {anchors,view:window.innerWidth,overflow:document.documentElement.scrollWidth-window.innerWidth,
      enhanced:el.hasAttribute('data-space-nav-glass'),nativeRole:el.getAttribute('role'),navLabel:el.getAttribute('aria-label'),
      account:bounds(document.querySelector('#accountIdentityToggle'))};
  });
  assert.deepEqual(details.anchors.map(a=>a.id),routes);
  assert.deepEqual(details.anchors.map(a=>a.label),labels);
  assert.ok(details.anchors.every(a=>a.direct&&a.same&&a.tag==='A'&&a.index>=0&&!a.role&&a.icons===1),
    'Keep the original direct native links, labels, icon and ordinary navigation roles: '+JSON.stringify(details.anchors));
  assert.match(details.navLabel,/导航/);
  assert.notEqual(details.nativeRole,'tablist','A navigation remains ordinary links, not an ARIA tab widget');
  assert.ok(details.overflow<=1,'The page should not overflow horizontally: '+details.overflow);
  if(!cfg.off){
    assert.ok(details.enhanced,'The original nav is the glass host');
    for(const a of details.anchors){
      assert.ok(a.box.x>=-1&&a.box.right<=details.view+1&&a.box.width>=34&&a.box.height>=38,
        'Keep each original destination comfortably clickable: '+JSON.stringify(a));
      assert.ok(a.labelWidth===0||a.labelScroll<=a.labelWidth+1,'Keep the full text of the original link legible: '+JSON.stringify(a));
    }
    if(cfg.mobile)assert.ok(details.anchors.every(a=>Math.abs(a.box.top-details.anchors[0].box.top)<=2),
      'Five enhanced mobile links fit in a single independent row');
  }
  assert.ok(details.account.width>=44&&details.account.height>=44,'The account avatar is still an independent hit target');
  return details;
}
async function active(page,id){
  await page.waitForFunction(({selector,id})=>{
    const marked=[...document.querySelectorAll(selector)].filter(a=>a.hasAttribute('aria-current'));
    return id===null?marked.length===0:marked.length===1&&marked[0].hash==='#'+id&&marked[0].getAttribute('aria-current')==='location';
  },{selector:links,id});
}
async function reach(page,id,{selected=true}={}){
  await page.waitForURL(url=>url.hash==='#'+id);
  await page.waitForFunction(id=>{
    const section=document.getElementById(id),header=document.getElementById('spaceHeader');
    if(!section||!header)return false;
    const r=section.getBoundingClientRect(),top=header.getBoundingClientRect().bottom;
    return r.bottom>top+3&&r.top<innerHeight-12;
  },id);
  if(selected)await active(page,id);
}
async function use(page,cfg,id,mouse=false){
  const target=link(page,id);
  if(cfg.mobile)await target.tap();
  else if(mouse)await target.click();
  else await target.press('Enter');
}
async function lensOn(page,id){
  const holder=page.locator(lens);
  await holder.waitFor({state:'attached',timeout:23000});
  const d=await holder.evaluate(el=>{
    const style=getComputedStyle(el);
    return {decorative:el.getAttribute('aria-hidden'),role:el.getAttribute('role'),
      tab:el.hasAttribute('tabindex'),pointer:style.pointerEvents,hit:el.closest('a')?.hash??null};
  });
  assert.equal(d.decorative,'true');
  assert.equal(d.role,null);assert.equal(d.tab,false);assert.equal(d.pointer,'none');assert.equal(d.hit,null);
  const marker=link(page,id).locator(':scope > [data-glass-highlight][aria-hidden="true"]');
  await marker.waitFor({state:'attached'});
  assert.equal(await page.locator(nav+' [data-glass-highlight]').count(),1,
    'There is one decorative selected plate, placed inside the current original link');
}

async function animatedHop(page,cfg){
  await lensOn(page,'overview');
  const before=await link(page,'overview').boundingBox(),after=await link(page,'daily').boundingBox();
  const a=before.x+before.width/2,b=after.x+after.width/2;
  await page.evaluate(({nav,lens})=>{
    const frames=[];
    let raf;
    const sample=()=>{
      const raw=document.querySelector(lens),host=document.querySelector(nav);
      if(raw&&host?.hasAttribute('data-glass-moving')){
        const r=raw.getBoundingClientRect(),track=host.getBoundingClientRect(),ctx=raw.getContext('2d');
        if(ctx&&r.width>2&&r.height>2&&raw.width>4&&raw.height>4){
          const cy=Math.max(1,Math.min(raw.height-2,Math.round((track.top+track.height/2-r.top)*raw.height/r.height)));
          const stroke=ctx.getImageData(0,cy-1,raw.width,3).data;
          let mass=0,xmass=0,n=0;
          for(let i=3;i<stroke.length;i+=4)if(stroke[i]>25){
            const weight=stroke[i]*stroke[i],x=(i/4|0)%raw.width;
            mass+=weight;xmass+=x*weight;n++;
          }
          if(mass>0)frames.push({center:r.left+(xmass/mass+.5)*r.width/raw.width,paint:n,
            traveling:host.hasAttribute('data-glass-traveling')});
        }
      }
      raf=requestAnimationFrame(sample);
    };
    sample();window.__qaReadNavFrames=()=>{cancelAnimationFrame(raf);return frames;};
  },{nav,lens});
  await use(page,cfg,'daily',true);
  await reach(page,'daily');
  await lensOn(page,'daily');
  await page.waitForTimeout(440);
  const frames=await page.evaluate(()=>window.__qaReadNavFrames());
  const lower=Math.min(a,b),upper=Math.max(a,b);
  const moving=frames.filter(f=>f.paint>12);
  assert.ok(moving.length>=4&&moving.some(f=>f.center>lower+5&&f.center<upper-5),
    'The actual official canvas has visible intermediate painted positions under the moving marker: '+JSON.stringify({a,b,frames:frames.slice(0,24)}));
}

async function dragNavigation(page){
  await lensOn(page,'overview');
  const state=()=>page.evaluate(selector=>({
    hash:location.hash,history:history.length,
    current:document.querySelector(selector+'[aria-current="location"]')?.hash
  }),links);
  const box=async id=>{
    const r=await link(page,id).boundingBox();
    assert.ok(r,'Visible drag handle '+id);
    return {x:r.x+r.width/2,y:r.y+r.height/2};
  };
  const down=async p=>{await page.mouse.move(p.x,p.y);await page.mouse.down();};
  const move=(p,steps=1)=>page.mouse.move(p.x,p.y,{steps});
  const up=()=>page.mouse.up();
  const glassAt=(point,tolerance,phase)=>page.waitForFunction(({nav,lens,point,tolerance,phase})=>{
    const draw=document.querySelector(lens),host=document.querySelector(nav);
    if(!draw||!host?.hasAttribute('data-glass-'+phase)||draw.height<3||draw.width<4)return false;
    const p=draw.getBoundingClientRect(),h=host.getBoundingClientRect();
    if(p.width<2||p.height<2)return false;
    const ctx=draw.getContext('2d');
    if(!ctx)return false;
    const y=Math.max(1,Math.min(draw.height-2,Math.round((h.top+h.height/2-p.top)*draw.height/p.height)));
    const pixels=ctx.getImageData(0,y-1,draw.width,3).data;
    let mass=0,moment=0;
    for(let i=3;i<pixels.length;i+=4){
      if(pixels[i]<=25)continue;
      const w=pixels[i]*pixels[i];
      mass+=w;moment+=(Math.floor(i/4)%draw.width)*w;
    }
    return mass>0&&Math.abs(p.left+(moment/mass+.5)*p.width/draw.width-point.x)<tolerance;
  },{nav,lens,point,tolerance,phase},{timeout:6500});
  const a=await box('overview'),b=await box('daily'),c=await box('memories'),d=await box('timeline');
  assert.ok(a.x<b.x&&b.x<c.x&&c.x<d.x);
  await glassAt(a,12,'resting');
  const initial=await state();
  await page.evaluate(()=>{
    window.__qaDragHashes=[];
    window.__qaDragFocus=[];
    addEventListener('focusin',event=>window.__qaDragFocus.push(event.target.hash));
    addEventListener('hashchange',()=>window.__qaDragHashes.push(location.hash));
  });
  const hashes=()=>page.evaluate(()=>[...window.__qaDragHashes]);
  await down(a);
  const across={x:b.x+.29*(c.x-b.x),y:b.y};
  await move(across,8);
  // A hold between links must show the rendered lens following the cursor,
  // not merely jump to the item under it or repaint after navigation.
  await glassAt(across,Math.max(6,(across.x-b.x)*.68),'moving');
  assert.deepEqual(await state(),initial,'Crossing another link is preview only; URL, selection, and history are unchanged');
  await move(d,9);
  await glassAt(d,12,'moving');
  assert.deepEqual(await state(),initial,'Even over the drop destination, holding must not navigate');
  assert.deepEqual(await hashes(),[],'No intermediate hashchange may escape the drag');
  await up();
  await reach(page,'timeline');
  await lensOn(page,'timeline');
  await glassAt(d,12,'resting');
  assert.deepEqual(await state(),{hash:'#timeline',current:'#timeline',history:initial.history+1},
    'One gesture adds exactly one native history entry, to its release link');
  assert.deepEqual(await hashes(),['#timeline']);
  assert.ok((await page.evaluate(()=>window.__qaDragFocus)).includes('#timeline'),
    'The drop activates the original target link before native fragment navigation repositions focus');
  await page.goBack();await reach(page,'overview');
  await page.goForward();await reach(page,'timeline');

  const stable=await state();
  const savedEvents=await hashes();
  const from=await box('timeline'),over=await box('daily');
  const backward={x:over.x+.30*(c.x-over.x),y:over.y};
  for(const stop of ['escape','outside','same']){
    await down(from);
    await move(backward,9);
    await glassAt(backward,Math.max(6,(backward.x-over.x)*.68),'moving');
    assert.deepEqual(await state(),stable,'Reverse drag is visual-only before release ('+stop+')');
    if(stop==='escape')await page.keyboard.press('Escape');
    if(stop==='outside'){
      const bounds=await page.locator(nav).boundingBox();
      await move({x:over.x,y:bounds.y+bounds.height+20},5);
    }
    if(stop==='same')await move(from,9);
    await up();
    await glassAt(from,12,'resting');
    await lensOn(page,'timeline');
    assert.deepEqual(await state(),stable,'Canceling or dropping back to the same original link must not navigate: '+stop);
    assert.deepEqual(await hashes(),savedEvents);
  }
  await use(page,{},'overview',true);await reach(page,'overview');
  console.log('PASS official lens paints stationary and follows free cursor x, one release/entry, focus, back/forward, Escape/outside/same no navigation');
}

async function preserveTouchSwipe(page){
  const client=await page.context().newCDPSession(page);
  try{
    const target=await link(page,'overview').boundingBox();
    assert.ok(target&&target.y+target.height/2>24,'The touch gesture starts on the actual visible nav link');
    const x=Math.round(target.x+target.width/2),y=Math.round(target.y+target.height/2);
    const touch=(type,point)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
    const before=await page.evaluate(()=>({hash:location.hash,history:history.length,y:scrollY}));
    await touch('touchStart',{x,y,id:1});
    for(const f of [.22,.42,.60,.82,1])await touch('touchMove',{x,y:y-Math.round(f*Math.min(90,y-4)),id:1});
    await touch('touchEnd');
    await page.waitForFunction(y=>scrollY>y+15,before.y);
    assert.deepEqual(await page.evaluate(()=>({hash:location.hash,history:history.length})),
      {hash:before.hash,history:before.history},'A vertical touch on a nav link still scrolls the page without navigation');

  }finally{await client.detach();}
}

async function manualScroll(page,id){
  await page.evaluate(id=>{
    const h=document.querySelector('#spaceHeader').getBoundingClientRect().bottom;
    const section=document.getElementById(id);
    const dst=section.getBoundingClientRect().top+window.scrollY-h-18;
    window.scrollTo({top:Math.max(0,dst),behavior:'instant'});
  },id);
  await active(page,id);
}

async function preserveRealAlbum(page,cfg){
  await use(page,cfg,'memories');
  await reach(page,'memories');
  const book=page.locator('#albumBook');await book.scrollIntoViewIfNeeded();
  const volume=page.locator('#albumVolume');
  assert.equal(await volume.getAttribute('data-book-shape'),'closed');
  const prev=page.locator('#albumPrev'),next=page.locator('#albumNext');
  const act=async el=>cfg.mobile?el.tap():el.press('Enter');
  await act(next);
  await volume.locator('.album-turning.cover-open').waitFor({state:'attached'});
  const opened=page.locator('#albumVolume[data-book-shape="open"]:not([aria-busy])');
  await opened.waitFor();
  if(!cfg.reduced){
    await page.waitForFunction(()=>document.querySelectorAll('#albumBook [data-couple-album-full][data-glass-ready]').length===2,
      null,{timeout:20000});
    assert.equal(await page.locator('#albumBook #albumPrev canvas[aria-hidden],#albumBook #albumNext canvas[aria-hidden]').count(),2,
      'The already approved complete official album GlassButtons still render and operate');
  }
  await page.locator('#albumPageStatus').filter({hasText:cfg.mobile?'1 / 11':'1–2 / 11'}).waitFor();
  await act(next);
  await volume.locator('canvas.album-mesh').waitFor();
  await page.locator('#albumPageStatus').filter({hasText:cfg.mobile?'2 / 11':'3–4 / 11'}).waitFor();
  await act(prev);
  await page.locator('#albumPageStatus').filter({hasText:cfg.mobile?'1 / 11':'1–2 / 11'}).waitFor();
  await act(prev);
  await volume.locator('.album-turning.cover-close').waitFor({state:'attached'});
  await page.locator('#albumVolume[data-book-shape="closed"]:not([aria-busy])').waitFor();
  assert.equal(await page.locator('#albumClose').count(),0);
  assert.equal(new URL(page.url()).hash,'#memories','Preserved album turn actions are not navigation history');
}

async function checkFeatures(browser,cfg){
  const t=await setup(browser,{...cfg,events:true});
  const {page}=t;
  try{
    await openPreview(t,{...cfg,events:true});
    await structure(page,cfg);
    await reach(page,cfg.start??'overview');
    if(cfg.start&&cfg.start!=='overview'){
      await use(page,cfg,'overview');await reach(page,'overview');
    }
    if(!cfg.mobile){
      const first=link(page,'overview'),second=link(page,'daily');
      await first.focus();await page.keyboard.press('Tab');
      assert.ok(await second.evaluate(e=>e===document.activeElement),'Normal Tab follows all original anchors');
      await page.keyboard.press('Shift+Tab');
      assert.ok(await first.evaluate(e=>e===document.activeElement));
    }
    if(!cfg.reduced&&!cfg.mobile)await dragNavigation(page);
    if(!cfg.reduced)await animatedHop(page,cfg);
    else{await use(page,cfg,'daily');await reach(page,'daily');}
    for(const id of ['memories','timeline','play']){
      await use(page,cfg,id);await reach(page,id);
      if(!cfg.reduced)await lensOn(page,id);
    }
    await page.goBack();
    await reach(page,'timeline');
    await page.goForward();
    await reach(page,'play');
    const saved=await page.evaluate(()=>({hash:location.hash,history:history.length}));
    for(const id of ['daily','memories','timeline']){
      await manualScroll(page,id);
      if(!cfg.reduced)await lensOn(page,id);
    }
    assert.deepEqual(await page.evaluate(()=>({hash:location.hash,history:history.length})),saved,
      'Passive page scroll only changes aria-current, not the URL or native browser history');
    if(cfg.profile){
      await page.locator('#accountIdentityToggle').press('Enter');
      await page.locator('#profileEntry').press('Enter');
      await page.waitForURL(url=>url.hash==='#profile');await active(page,null);
      await use(page,cfg,'overview');await reach(page,'overview');
    }
    if(cfg.album)await preserveRealAlbum(page,cfg);
    if(cfg.mobile&&!cfg.reduced){
      await use(page,cfg,'overview');await reach(page,'overview');
      await page.evaluate(()=>new Promise(resolve=>{
        let y=scrollY,stable=0;
        const sample=()=>{
          const next=scrollY;
          stable=Math.abs(y-next)<.5?stable+1:0;y=next;
          if(stable>=8)resolve();else requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }));
      // Real touch has inertia. Keep this after the deterministic tap/keyboard
      // navigation checks rather than letting the next tap stop the fling.
      await preserveTouchSwipe(page);
    }
    if(cfg.reduced)assert.equal(await page.locator(lens).count(),0,'Reduced motion remains on the flat native navigation');
    await t.finish();
    console.log('PASS native five-way navigation, lens, history, deep links, scroll and unchanged album',cfg.width,cfg.mobile?'touch':'keyboard',cfg.reduced?'reduced':'normal');
  }catch(e){if(t.blocked.length)e.message+='; blocked '+JSON.stringify(t.blocked);throw e;}
  finally{await t.context.close();}
}

async function emptyTimelineBaseline(browser,offOnly=false){
  const all=[];
  for(const off of offOnly?[true]:[true,false]){
    const cfg={width:1280,height:900,off,start:'timeline',events:false};
    const t=await setup(browser,cfg),{page}=t;
    try{
      await openPreview(t,cfg);
      await reach(page,'timeline',{selected:false});
      await page.waitForTimeout(250);
      const compare=()=>page.evaluate(selector=>{
        const section=document.getElementById('timeline').getBoundingClientRect();
        return {current:document.querySelector(selector+'[aria-current]')?.hash,hash:location.hash,
          atBottom:innerHeight+scrollY>=document.documentElement.scrollHeight-2,
          sectionVisible:section.bottom>document.getElementById('spaceHeader').getBoundingClientRect().bottom&&section.top<innerHeight};
      },links);
      const direct=await compare();
      await use(page,cfg,'overview');await reach(page,'overview');
      await use(page,cfg,'timeline');await reach(page,'timeline',{selected:false});
      await page.waitForTimeout(450);
      const activated=await compare();
      const before=await page.evaluate(()=>({hash:location.hash,history:history.length}));
      await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
      await active(page,'play');
      assert.deepEqual(await page.evaluate(()=>({hash:location.hash,history:history.length})),before);
      all.push({direct,activated});
      await t.finish();
    }catch(e){if(t.blocked.length)e.message+='; blocked '+JSON.stringify(t.blocked);throw e;}
    finally{await t.context.close();}
  }
  if(!offOnly)assert.deepEqual(all[0],all[1],'With an empty timeline at the bottom, use the original scrollspy behavior; do not invent an active/hash lock');
  console.log('PASS empty timeline overlaps end: unchanged native anchors/history and original view-based active item',JSON.stringify(all.at(-1)));
}

async function main(){
  const vendor=path.join(__dirname,'src','vendor','liquid-glass');
  const lock=JSON.parse(fs.readFileSync(path.join(vendor,'registry-lock.json'),'utf8'));
  assert.equal(digest(fs.readFileSync(path.join(vendor,'glass-lens.tsx'))),lock.sha256['glass-lens.tsx'],
    'The original published GlassLens file remains unchanged');
  const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
  try{
    const cases={
      desktop:{width:1280,height:900,profile:true,album:true},
      phone:{width:390,height:820,mobile:true,album:true},
      compact:{width:320,height:740,mobile:true,start:'memories',album:true},
      reduced:{width:320,height:740,mobile:true,reduced:true,start:'timeline'}
    };
    const selected=process.argv.find(arg=>arg.startsWith('--case='))?.slice(7);
    if(selected==='empty'||selected==='empty-off')return await emptyTimelineBaseline(browser,selected==='empty-off');
    if(selected){
      assert.ok(cases[selected],'Unknown navigation test case: '+selected);
      return await checkFeatures(browser,cases[selected]);
    }
    for(const cfg of Object.values(cases))await checkFeatures(browser,cfg);
    await emptyTimelineBaseline(browser);
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
