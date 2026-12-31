'use strict';

// Original local entry only; every API and photo is fulfilled with synthetic data.
// Run node tools/check-album-compact-spread.cjs [--width=320].
const assert=require('node:assert/strict');
const fs=require('node:fs'),{createHash}=require('node:crypto');
const {chromium}=require('playwright');
const origin='http://localhost:3010';
const staticPaths=new Set(['/','/space.css','/motion.js','/together.js','/lake.svg','/album-glass.js','/pair-page.js','/personal-space.css','/arcade.js','/arcade-engine.js','/arcade-sprites.js','/mobile-games.js','/couple-wheel.js','/glass-extra-controls.js','/glass-runtime.js','/glass-sheet-presentation.js']);
const widths=[320,344,390,430,1280];
const expectedHtml=process.argv.find(s=>s.startsWith('--expect-html='))?.split('=')[1]?.toLowerCase();
if(expectedHtml!==undefined)assert.match(expectedHtml,/^[a-f0-9]{64}$/);
const naturalSizes=[[520,285],[420,310],[620,285],[235,580],[275,510],[515,310],[240,540],[300,485],[410,300],[280,510],[490,340]];
const fixture=naturalSizes.map(([w,h],i)=>({id:'spread-fixture-'+(i+1),name:i===4?'合成长照片名用于检验两个操作仍在卡片内':'合成照片 '+(i+1),
  mime:'image/svg+xml',createdAt:new Date(Date.UTC(2026,4,27-i)).toISOString(),w,h}));
const ink=['#fb1737','#19f721','#e12eff','#06edfb'];
const primary=ink.map(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)));
const spreadList=['1–2 / 11','3–4 / 11','5–6 / 11','7–8 / 11','9–10 / 11','11 / 11'];
const direction=({w,h})=>w>=h?'H':'V';
const near=(a,b,tol,what)=>assert.ok(Math.abs(a-b)<=tol,what+' ('+a+' vs '+b+')');

function photoSvg({w,h},i){
  const marks=[[.02,.02],[.84,.02],[.02,.84],[.84,.84]];
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 1000 1000" preserveAspectRatio="none"><rect width="1000" height="1000" fill="'+(i%2?'#6e415b':'#386459')+'"/>'+
    marks.map(([x,y],n)=>'<rect x="'+x*1000+'" y="'+y*1000+'" width="140" height="140" fill="'+ink[n]+'"/>').join('')+'</svg>';
}

async function setup(browser,w){
  const mobile=w<641;
  const ctx=await browser.newContext({viewport:{width:w,height:800},isMobile:mobile,hasTouch:mobile,
    reducedMotion:w===390?'no-preference':'reduce',serviceWorkers:'block'});
  const errors=[],blocked=[],media=new Set();
  const member={id:'synthetic-album',username:'fixture',displayName:'合成用户',gender:'female',role:'user',active:true,pageContext:'a'.repeat(43),pairAccess:{paired:true,kind:'legacy',pairId:'test'}};
  const mock=new Map([['/api/state',{settings:{},photos:fixture.map(({w,h,...row})=>row),anniversaries:[]}],
    ['/api/me',member],['/api/profile',member],['/api/together',{me:member,pair:'test',partner:{id:'test2',name:'小星星',username:'test2',gender:'male',active:true},pairEligibility:'active',paired:true,mutual:false}],
    ['/api/danmaku',{paired:false,messages:[],serverNow:Date.now()}]]);
  await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),p=u.pathname;
    if(u.origin===origin&&req.method()==='HEAD'&&p==='/__layout-preview')return route.fulfill({status:404});
    if(u.origin!==origin||req.method()!=='GET'){blocked.push([req.method(),u.origin,p]);return route.abort();}
    if(mock.has(p))return route.fulfill({json:mock.get(p)});
    const match=/^\/api\/photos\/spread-fixture-([1-9]|1[01])$/.exec(p);
    if(match){media.add(+match[1]);return route.fulfill({contentType:'image/svg+xml',body:photoSvg(fixture[+match[1]-1],+match[1])});}
    if(['/api/register/available','/api/password-reset/available','/api/wechat-web-login/available','/api/arcade/state'].includes(p))return route.fulfill({json:{enabled:false}});
    if(staticPaths.has(p))return route.fulfill({path:require('node:path').join(__dirname,'../public',p==='/'?'index.html':p.slice(1))});
    if(p==='/favicon.ico')return route.fulfill({status:204,body:''});
    blocked.push([req.method(),u.origin,p]);return route.abort();
  });
  await ctx.routeWebSocket('**/*',ws=>{blocked.push(['websocket',ws.url()]);return ws.close();});
  const page=await ctx.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  return {page,ctx,errors,blocked,media,mobile};
}

async function albumGeometry(page){
  return page.evaluate(()=>{
    const rect=el=>el?el.getBoundingClientRect().toJSON():null;
    const hit=el=>{
      const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
      return x>=0&&x<innerWidth&&y>=0&&y<innerHeight&&el.contains(document.elementFromPoint(x,y));
    };
    const volume=document.querySelector('#albumVolume'),bar=document.querySelector('.album-toolbar');
    const pages=[...document.querySelectorAll('#photos > .album-leaf')].map(leaf=>{
      const card=leaf.querySelector(':scope > figure.album-photo');
      const picture=card?.querySelector('img[data-album-photo]');
      const frame=picture?.parentElement;
      return {side:leaf.classList.contains('is-right')?'right':'left',leaf:rect(leaf),card:rect(card),frame:rect(frame),
        picture:rect(picture),src:picture?.dataset.albumPhoto??null,
        natural:picture?[picture.naturalWidth,picture.naturalHeight]:null,fit:picture?getComputedStyle(picture).objectFit:null,
        label:card?.querySelector('figcaption .album-photo-name')?.textContent??null,
        hidden:leaf.getAttribute('aria-hidden'),focusables:leaf.querySelectorAll('button,a,[tabindex],input').length,
        actions:[...leaf.querySelectorAll('figcaption button')].map(el=>({r:rect(el),hit:hit(el)})),
        corners:[...leaf.querySelectorAll('button.album-corner')].map(el=>({r:rect(el),hit:hit(el)}))};
    });
    const toolbar=[...bar.querySelectorAll('button')].map(rect);
    return {volume:rect(volume),bar:rect(bar),toolbar,pages,viewport:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth};
  });
}

async function checkCornerPixels(page,spread,w){
  // The four ink fiducials sit almost against each source image corner. Merely
  // checking object-fit is not enough when a parent clips the actual artwork.
  const png=await page.locator('#photos').screenshot({scale:'css',timeout:7000});
  const counts=await page.evaluate(async({png,primary})=>{
    const image=new Image();
    image.src='data:image/png;base64,'+png;await image.decode();
    const c=document.createElement('canvas');c.width=image.naturalWidth;c.height=image.naturalHeight;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0);
    const {data}=ctx.getImageData(0,0,c.width,c.height),mid=Math.floor(c.width/2);
    const found=Array.from({length:2},()=>[0,0,0,0]);
    for(let i=0;i<data.length;i+=4){
      const offset=(i/4)%c.width,leaf=offset<mid?0:1;
      for(let n=0;n<4;n++){
        if(primary[n].every((value,ch)=>Math.abs(data[i+ch]-value)<=19))found[leaf][n]++;
      }
    }
    return found;
  },{png:png.toString('base64'),primary});
  spread.forEach((sample,i)=>{
    if(sample)assert.ok(counts[i].every(ink=>ink>=4),'All four original image corners visibly paint '+w+' '+sample.id+' '+JSON.stringify(counts[i]));
    else assert.deepEqual(counts[i],[0,0,0,0],'Odd tail has an actually blank right page');
  });
  return counts;
}

async function inspectSpread(page,w,first,bookHeight){
  const compact=w<641,expected=[fixture[first],fixture[first+1]??null],count=expected.filter(Boolean).length;
  await page.waitForFunction(count=>{
    const images=[...document.querySelectorAll('#photos > .album-leaf > figure img')];
    return images.length===count&&images.every(img=>img.complete&&img.naturalWidth>0&&
      !img.parentElement.hasAttribute('data-load'));
  },count);
  await page.locator('#albumVolume').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const g=await albumGeometry(page);
  if(w>=641){
    // Desktop delete targets are enabled only while their own card is hovered or focused.
    for(const [i,leaf] of g.pages.entries()){
      if(!leaf.card)continue;
      await page.locator('#photos > .album-leaf').nth(i).locator('figure').hover();
      leaf.actions=(await albumGeometry(page)).pages[i].actions;
    }
  }
  assert.equal(g.pages.length,2,'A spread always keeps two equal physical leaves');
  assert.deepEqual(g.pages.map(p=>p.side),['left','right']);
  const [left,right]=g.pages;
  assert.ok(left.leaf.x<right.leaf.x);
  near(left.leaf.y,right.leaf.y,.15,'Same leaf top');
  near(left.leaf.width,right.leaf.width,.15,'Same leaf width');
  near(left.leaf.height,right.leaf.height,.15,'Same leaf height');
  near(left.leaf.right,right.leaf.left,.15,'Leafs meet at the spine without overlap');
  near(left.leaf.width+right.leaf.width,g.volume.width,.2,'Paper fills full open book width');
  near(g.volume.height,bookHeight,.15,'Book and toolbar do not jump while changing spread');
  near(g.bar.height,44,.25,'The bottom toolbar keeps its 44-pixel height');
  assert.ok(g.toolbar.length>=2&&g.toolbar.every(r=>r.width>=44&&r.height>=43.9));
  assert.ok(g.overflow<=1&&g.volume.left>=-1&&g.volume.right<=g.viewport+1,'No horizontal document or spread overflow');
  const spaces=[];
  const intersects=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>.1&&
    Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.1;
  for(let i=0;i<2;i++){
    const leaf=g.pages[i],img=expected[i];
    if(!img){
      assert.equal(leaf.card,null);assert.equal(leaf.src,null);assert.equal(leaf.hidden,'true');
      assert.equal(leaf.focusables,0,'Blank right paper has no invisible or focusable controls');
      continue;
    }
    assert.equal(leaf.src,img.id);
    assert.equal(leaf.label,img.name);
    // The app can predecode to a smaller canvas; preserve orientation and aspect, not its raw resolution.
    near(leaf.natural[0]/leaf.natural[1],img.w/img.h,.012,'No aspect stretch after optional decode scaling');
    assert.equal(leaf.fit,'contain');
    const outer=leaf.leaf,card=leaf.card;
    assert.ok(card&&leaf.frame&&leaf.picture);
    const gaps=[card.top-outer.top,outer.bottom-card.bottom,card.left-outer.left,outer.right-card.right];
    assert.ok(gaps.every(x=>x>=-.3),'Photo card is wholly on its own leaf '+w+' '+img.id+' '+JSON.stringify(gaps));
    if(compact){
      near(gaps[0],gaps[1],2,'Upper and lower card gaps are centered at '+w+' '+img.id);
      near(gaps[2],gaps[3],2,'Card is centered between its outer and spine edges at '+w+' '+img.id);
    } else {
      near(card.width,314.726,1,'Desktop original card width');
      near(card.height,278.869,1,'Desktop original card height');
      near(gaps[0],83.066,1,'Desktop original vertical position');
    }
    assert.equal(leaf.actions.length,2);
    leaf.actions.forEach(({r,hit})=>{
      assert.ok(r.width>=43.9&&r.height>=43.9&&hit,'Rename/delete remain real 44px hit targets on their own cards');
      assert.ok(r.left>=outer.left&&r.right<=outer.right&&r.top>=outer.top&&r.bottom<=outer.bottom);
    });
    if(compact)leaf.corners.forEach(({r,hit})=>{
      assert.ok(r.width>=24&&r.height>=24&&hit,'Compact corner remains a reachable at-least-24px button: '+JSON.stringify({w,r,hit}));
      assert.ok(leaf.actions.every(x=>!intersects(x.r,r)),'No fold corner floats above an album rename/delete');
    });
    spaces.push(gaps.map(x=>+x.toFixed(2)));
  }
  if(count===2)for(const field of ['card','frame','picture'])for(const dimension of ['width','height']){
    near(left[field][dimension],right[field][dimension],2,'Matching rendered '+field+' '+dimension+' for '+expected.map(direction).join(''));
  }
  const pixels=await checkCornerPixels(page,expected,w);
  console.log('PASS spread',w,spreadList[first/2],expected.map(img=>img?direction(img):'–').join(''),
    'gaps(top,bottom,left,right)',JSON.stringify(spaces),'photo-corners=',JSON.stringify(pixels));
  return g;
}

async function checkWidth(browser,w){
  const t=await setup(browser,w),{page:p,ctx,mobile}=t;
  try{
    if(process.argv.includes('--dark')){
      await p.emulateMedia({colorScheme:'dark'});
      await (await ctx.newCDPSession(p)).send('Emulation.setAutoDarkModeOverride',{enabled:true});
    }
    const r=await p.goto(origin+'/#memories',{waitUntil:'domcontentloaded'});
    assert.equal(r.status(),200);
    if(expectedHtml){
      const actual=createHash('sha256').update(await r.body()).digest('hex');
      assert.equal(actual,expectedHtml,'Test the exact HTML response, not a cached or earlier release');
    }
    await p.locator('#albumBook').waitFor();
    await p.locator('.album-toolbar').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    if(w===390)await p.waitForFunction(()=>document.querySelectorAll('.album-toolbar button[data-couple-album-full][data-glass-ready]').length===2,
      null,{timeout:24000});
    const prev=p.locator('#albumPrev'),next=p.locator('#albumNext');
    const press=l=>mobile?l.tap():l.press('Enter');
    const settled=number=>p.waitForFunction(number=>{
      const volume=document.querySelector('#albumVolume');
      return volume.dataset.bookShape==='open'&&!volume.hasAttribute('aria-busy')&&document.querySelector('#albumPageStatus').textContent===number;
    },number);
    const cover=await albumGeometry(p);
    assert.equal(await prev.isDisabled(),true);
    await press(next);await settled(spreadList[0]);
    const layout=await p.evaluate(()=>{
      const peer=document.querySelector('#accountPeerName'),status=document.querySelector('#accountOnlineText');
      return {visible:peer.clientWidth>0,clipped:peer.scrollWidth>peer.clientWidth,
        available:status.clientWidth,required:status.scrollWidth,statusClipped:status.scrollWidth>status.clientWidth,scheme:getComputedStyle(document.querySelector('#albumVolume')).colorScheme};
    });
    assert.ok(layout.visible&&!layout.clipped&&!layout.statusClipped,JSON.stringify(layout));
    assert.match(layout.scheme,/only light|light only/);
    const first=await inspectSpread(p,w,0,cover.volume.height);
    near(cover.volume.width*2,first.volume.width,.2,'The closed cover is exactly one leaf wide');
    await p.evaluate(()=>{
      window.__foldSeen=false;
      const target=document.querySelector('#albumVolume');
      new MutationObserver(()=>{if(target.querySelector('canvas.album-mesh'))window.__foldSeen=true;})
        .observe(target,{subtree:true,childList:true});
    });
    if(w===390){
      const cdp=await ctx.newCDPSession(p);
      try{
        const b=await p.locator('#albumVolume').boundingBox();
        const x=Math.round(b.x+b.width*.78),y=Math.round(b.y+b.height*.45);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
        for(let i=1;i<=7;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-i*15,y,id:1}]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      }finally{await cdp.detach();}
    }else await press(next);
    await settled(spreadList[1]);
    assert.equal(await p.evaluate(()=>window.__foldSeen),true,'The shortcut cannot skip the real paper fold');
    await inspectSpread(p,w,2,cover.volume.height);
    for(let i=2;i<spreadList.length;i++){
      await press(next);await settled(spreadList[i]);await inspectSpread(p,w,i*2,cover.volume.height);
    }
    assert.equal(await next.isDisabled(),true);
    await p.locator('#albumBook').press('ArrowRight');
    await settled(spreadList.at(-1));
    if(w===344||w===390){
      for(let i=spreadList.length-2;i>=0;i--){await press(prev);await settled(spreadList[i]);}
      const right=p.locator('#photos .album-leaf.is-right');
      await right.locator('button[data-view-photo]').tap();
      await p.locator('#photoViewer[open]').waitFor();
      assert.match(await p.locator('#viewerCaption').innerText(),/^2 \/ 11/);
      await p.locator('#photoViewer button[data-close-dialog]').tap();
      await p.locator('#photoViewer[open]').waitFor({state:'detached'});
      await right.locator('button[data-space-rename]').tap();
      await p.locator('#photoRenameDialog[open]').waitFor();
      await p.locator('#photoRenameCancel').tap();
      await p.locator('#photoRenameDialog[open]').waitFor({state:'detached'});
      await right.locator('button[data-space-delete]').tap();
      await p.locator('#siteConfirmDialog[open]').waitFor();
      await p.locator('#siteConfirmCancel').tap();
      await p.locator('#siteConfirmDialog[open]').waitFor({state:'detached'});
      if(w===390){
        await p.locator('#albumVolume').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await p.locator('#albumBook').focus();
        const corner=right.locator('button.album-corner[data-album-turn="1"]');
        const points=await corner.evaluate(el=>{
          const r=el.getBoundingClientRect(),x=Math.round(r.left+r.width/2);
          const inside=Math.round(r.top+3),outside=Math.round(r.top-3);
          const hits=y=>el.contains(document.elementFromPoint(x,y));
          return {x,inside,outside,valid:!hits(outside)&&hits(inside)};
        });
        assert.ok(points.valid,'The outside probe is physically plain paper, the inside probe on the real right corner');
        const input=await ctx.newCDPSession(p);
        const tap=async y=>{
          await input.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:points.x,y,id:1}]});
          await input.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        };
        try{
          await p.evaluate(()=>{window.__foldSeen=false;});
          await tap(points.outside);
          await p.waitForTimeout(420); // Allow Chromium's native tap adjustment and click to finish.
          assert.equal(await p.locator('#albumPageStatus').textContent(),spreadList[0]);
          assert.equal(await p.evaluate(()=>window.__foldSeen),false,'Paper three pixels above the corner cannot start a turn');
          assert.equal(await p.evaluate(()=>document.activeElement.id),'albumBook','The adjusted outside tap must not move focus');
          await tap(points.inside);await settled(spreadList[1]);
          assert.equal(await p.evaluate(()=>window.__foldSeen),true,'Three pixels inside the same corner keeps the actual interaction');
          await press(prev);await settled(spreadList[0]);
          console.log('PASS CDP true touch ±3px outside/inside right corner and focus',w);
        }finally{await input.detach();}
      }
      assert.equal(await prev.getAttribute('aria-label'),'上一页，合上相册');
      await press(prev);
      await p.waitForFunction(()=>document.querySelector('#albumVolume').matches('[data-book-shape="closed"]:not([aria-busy])'));
      near((await albumGeometry(p)).volume.height,cover.volume.height,.15,'First toolbar previous closes without shifting height');
    }
    assert.equal(t.media.size,fixture.length,'Only the full synthetic image fixture was exercised');
    assert.deepEqual(t.errors,[]);
    assert.deepEqual(t.blocked,[],'No private, cross-origin or modifying calls');
    assert.deepEqual(await ctx.cookies(),[]);
  }finally{await ctx.close();}
}

async function main(){
  const arg=process.argv.find(s=>s.startsWith('--width='));
  const test=arg?[Number(arg.split('=')[1])]:widths;
  assert.ok(test.every(w=>widths.includes(w)));
  const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome',headless:true});
  try{for(const w of test)await checkWidth(browser,w);}
  finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
