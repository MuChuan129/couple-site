'use strict';

// Browser smoke test for the live project source with an isolated, in-memory API.
// Run from the project root: node tools/check-hero.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://localhost:3010';
const publicDir = path.join(__dirname,'..','public');
const assets = {
  '/':['index.html','text/html'],
  '/admin':['admin.html','text/html'],
  '/motion.js':['motion.js','text/javascript'],
  '/together.js':['together.js','text/javascript'],
  '/space.css':['space.css','text/css'],
  '/lake.svg':['lake.svg','image/svg+xml'],
  '/confirm.js':['confirm.js','text/javascript'],
  '/confirm.css':['confirm.css','text/css'],
};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/ydQAAAAASUVORK5CYII=','base64');
const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
const state = (patch={})=>({settings:{},photos:[],anniversaries:[{id:'event1',date:'2024-03-01',title:'相恋时间',note:''}],users:[],...patch});
const together = {me:{username:'testmember',name:'Fixture',active:true},incoming:[],outgoing:null,pair:null,canPair:true,
  pairEligibility:'unpaired',periodAccess:'write',sign:null,cityCount:0,enabled:false,sharing:false,mutual:false};
const partner={id:'mock-partner',username:'other-fixture',name:'Display name not shown',active:true};

async function fixture(browser, viewport, role, options={}) {
  const mobile = viewport < 500;
  const page = await browser.newPage({viewport:{width:viewport,height:mobile?800:940},
    isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Tokyo',reducedMotion:(options.reduced??mobile)?'reduce':'no-preference',serviceWorkers:'block'});
  page.setDefaultTimeout(4500);
  const spec = {data:state(),together,messages:[],scope:'qa-pair-scope',feedCalls:[],feedGate:null,image:null,mutations:[],errors:[],networkStatic:[]};
  page.on('pageerror',error=>spec.errors.push(error.message));
  await page.route('**/*', route => {
    const req=route.request(), url=new URL(req.url()), key=url.pathname, method=req.method();
    if(url.origin!==origin) {
      spec.errors.push('Unexpected external request: '+url.origin);
      return route.abort();
    }
    const fail=(error,status=404)=>route.fulfill({json:{error},status});
    const ok=(json={})=>route.fulfill({json});
    if(assets[key] && method==='GET') {
      if(options.live){spec.networkStatic.push(key);return route.continue();}
      const [file,type]=assets[key];
      return route.fulfill({path:path.join(publicDir,file),contentType:type+'; charset=utf-8'});
    }
    if(method==='GET' && key==='/api/state')return ok(spec.data);
    if(method==='GET' && key==='/api/me')return ok({username:'testmember',role});
    if(key==='/api/together')return ok(spec.together);
    if(method==='GET' && key==='/api/danmaku') {
      const response={paired:!!spec.together.pair,scope:spec.together.pair?spec.scope:null,serverNow:spec.serverNow??Date.now(),
        messages:[...spec.messages],permanent:spec.together.pair?(spec.permanent??null):null};
      spec.feedCalls.push(response.scope);
      // Capture an old snapshot before stalling it. An AbortController may
      // intentionally discard it on visibility/account changes.
      return spec.feedGate ? spec.feedGate.then(()=>ok(response)).catch(()=>{}) : ok(response);
    }
    if(method==='GET' && key==='/api/hero-image') {
      return spec.image ? route.fulfill({body:spec.image.buffer,contentType:spec.image.mimeType}) : fail('找不到背景图片');
    }
    if(key.startsWith('/api/admin/') && role!=='admin')return fail('只有管理员可以使用后台',403);
    if(method==='GET' && key==='/api/admin/overview')return ok(spec.data);
    if(method==='PATCH' && key==='/api/admin/settings') {
      const body=req.postDataJSON();
      spec.mutations.push({key,method,body});
      if(body.relationshipStart===null) {
        delete spec.data.settings.relationshipStart;
        delete spec.data.settings.relationshipTimezone;
      } else if(body.relationshipTimezone!=='America/New_York') {
        return fail('时区无效',400);
      } else {
        // Fixed winter date fixture, independently assert the exact submitted wall time.
        spec.data.settings.relationshipStart='2024-02-29T13:30:05.000Z';
        spec.data.settings.relationshipTimezone=body.relationshipTimezone;
      }
      return ok(spec.data.settings);
    }
    if(key==='/api/admin/hero-image' && (method==='POST'||method==='DELETE')) {
      if(method==='POST') {
        const body=req.postDataJSON();
        const data=body.data.match(/^data:(image\/(?:png|gif));base64,(.+)$/);
        if(!data)return fail('测试资料不是 PNG 或 GIF',400);
        spec.image={mimeType:data[1],buffer:Buffer.from(data[2],'base64')};
        spec.data.settings.heroImageUrl='/api/hero-image';
      } else {
        spec.image=null;
        delete spec.data.settings.heroImageUrl;
      }
      spec.mutations.push({key,method});
      return ok({ok:true,heroImageUrl:spec.data.settings.heroImageUrl||null});
    }
    if(method==='POST' && key==='/api/admin/users') {
      const {username,displayName,password}=req.postDataJSON();
      if(password.length<6)return fail('初始暗号至少 6 位',400);
      spec.mutations.push({key,method,passwordLength:password.length});
      const row={id:'synthetic',username,displayName,active:true,role:'user'};
      spec.data.users.push(row);
      return route.fulfill({json:row,status:201});
    }
    if(key==='/favicon.ico')return route.fulfill({status:204});
    spec.errors.push('Unexpected route: '+method+' '+key);
    return route.abort();
  });
  return {page,spec};
}


async function assertBubbleScene(page,reduced) {
  const layer=page.locator('.relationship-hearts[data-scene-ready="selected-a"]');
  await layer.waitFor({state:'attached'});
  const bubbles=layer.locator('.relationship-bubble');
  await bubbles.first().waitFor({state:'attached'});
  const depths=await bubbles.evaluateAll(items=>[...new Set(items.map(el=>el.dataset.depth))].sort());
  assert.deepEqual(depths,['far','mid','near'],'Bubble field must distinguish the three depth planes');
  await page.waitForFunction(()=>document.querySelector('.relationship-bubble-skin')?.naturalWidth>0);
  assert.equal(await layer.getAttribute('aria-hidden'),'true');
  const sizes=await bubbles.evaluateAll(items=>items.reduce((acc,el)=>{
    const depth=el.dataset.depth,size=parseFloat(el.style.getPropertyValue('--bubble-size'));
    (acc[depth]??=[]).push(size);return acc;
  },{}));
  assert.ok(Math.max(...sizes.near)>Math.min(...sizes.far)*1.25,'Near bubbles must read larger than far bubbles');
  if(reduced) {
    const timings=await bubbles.evaluateAll(items=>items.flatMap(el=>el.getAnimations({subtree:true})
      .map(a=>a.effect.getTiming())));
    assert.ok(timings.every(t=>t.iterations===1&&t.duration<=1750),'Reduced motion may only use a short one-shot');
    await page.waitForFunction(()=>[...document.querySelectorAll('.relationship-bubble')].every(el=>
      el.getAnimations({subtree:true}).every(a=>a.playState==='finished'||a.playState==='idle')));
    await page.locator('#timeline').scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>!document.querySelector('.relationship-hearts').hasAttribute('data-bubbles-active'));
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.waitForFunction(()=>document.querySelector('.relationship-hearts').hasAttribute('data-bubbles-active'));
    assert.ok(await bubbles.evaluateAll(items=>items.every(el=>el.getAnimations({subtree:true})
      .every(a=>a.playState==='finished'||a.playState==='idle'||a.playState==='paused'))),
      'A reduced-motion lift should not replay after return');
  } else {
    const burst=layer.locator('.relationship-bubble[data-burst]').first();
    await burst.waitFor({state:'attached'});
    assert.equal(await burst.locator('.relationship-wave').count(),1);
    assert.ok(await burst.locator('.relationship-spark').count()>=4);
    const fades=await burst.locator('.relationship-bubble-skin').evaluate(el=>
      el.getAnimations().some(a=>{const frames=a.effect.getKeyframes();return +frames[0].opacity===1&&+frames.at(-1).opacity===0}));
    assert.ok(fades,'Burst removes the visible bubble, not just an unrelated particle');
    const curves=await bubbles.evaluateAll(async items=>{
      const probes=items.flatMap(el=>el.getAnimations()
        .filter(a=>a.effect.target===el&&a.effect.getTiming().iterations===Infinity)
        .slice(0,1).map(a=>({el,a})));
      return Promise.all(probes.map(async ({el,a})=>{
        const {duration,delay}=a.effect.getTiming(),saved=a.currentTime;
        a.pause();
        const xyz=[];
        for(const q of [.13,.34,.56,.72]){
          a.currentTime=delay+q*duration;
          await new Promise(requestAnimationFrame);
          const b=el.getBoundingClientRect();
          xyz.push([b.x+b.width/2,b.y+b.height/2]);
        }
        a.currentTime=saved;
        a.play();
        return xyz;
      }));
    });
    assert.ok(curves.length>0,'Normal bubble field must play an infinite movement cycle');
    assert.ok(curves.some(points=>{
      const [x0,y0]=points[0],[x1,y1]=points.at(-1),dx=x1-x0,dy=y1-y0;
      if(dx<12||dy>-30)return false;
      return points.slice(1,-1).some(([x,y])=>Math.abs(dx*(y-y0)-dy*(x-x0))/Math.hypot(dx,dy)>3);
    }),'At least one visible trajectory should rise up/right and curve rather than follow a straight line: '+JSON.stringify(curves));
    await page.locator('#timeline').scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>!document.querySelector('.relationship-hearts').hasAttribute('data-bubbles-active'));
    const paused=await bubbles.evaluateAll(items=>items.flatMap(el=>el.getAnimations())
      .filter(a=>a.effect.getTiming().iterations===Infinity).every(a=>a.playState!=='running'));
    assert.ok(paused,'Stop decorative running animations when the hero leaves the viewport');
  }
}

async function assertClearPhoto(page,spec) {
  const swatch=await page.evaluate(()=>{
    const c=document.createElement('canvas'); c.width=c.height=16;
    const ctx=c.getContext('2d');ctx.fillStyle='rgb(44,145,185)';ctx.fillRect(0,0,16,16);
    return c.toDataURL().split(',')[1];
  });
  spec.image={mimeType:'image/png',buffer:Buffer.from(swatch,'base64')};
  await page.reload();
  await page.locator('#heroBackground').waitFor();
  const hero=page.locator('#relationshipHero');
  const shot=await hero.screenshot();
  const coverage=await page.evaluate(async b64=>{
    const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    const {data}=ctx.getImageData(0,0,c.width,c.height);
    let same=0;
    for(let i=0;i<data.length;i+=4){
      if(Math.abs(data[i]-44)<3&&Math.abs(data[i+1]-145)<3&&Math.abs(data[i+2]-185)<3)same++;
    }
    return same/(data.length/4);
  },shot.toString('base64'));
  assert.ok(coverage>.64,'Background photo must remain visible and unmuted; intact swatch coverage='+coverage);
}


async function assertNoPointerSelection(page,first,last=first) {
  await first.scrollIntoViewIfNeeded();
  const points=await page.evaluate(({first,last})=>{
    const a=document.querySelector(first),b=document.querySelector(last);
    if(!a||!b)throw Error('Missing text targets: '+first+' '+last);
    function textBox(node,tail){
      const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
      const words=[];
      for(let leaf=walker.nextNode();leaf;leaf=walker.nextNode())if(leaf.data.trim()){
        const range=new Range();range.selectNodeContents(leaf);
        words.push(...[...range.getClientRects()].filter(r=>r.width>5&&r.height>3));
      }
      const r=tail?words.at(-1):words[0];
      if(!r)throw Error('No painted text box at '+node.id);
      return {x:tail?r.right-Math.min(2,r.width*.18):r.left+Math.min(2,r.width*.18),y:r.top+r.height*.48};
    }
    return {start:textBox(a,false),end:textBox(b,true)};
  },{first:await first.evaluate(el=>'#'+el.id),last:await last.evaluate(el=>'#'+el.id)});
  const off=()=>page.evaluate(()=>document.getSelection().removeAllRanges());
  const read=()=>page.evaluate(()=>document.getSelection().toString());
  await off();
  await page.mouse.move(points.start.x,points.start.y);
  await page.mouse.down();
  await page.mouse.move(points.end.x,points.end.y,{steps:9});
  await page.mouse.up();
  assert.equal(await read(),'','Dragging the actual displayed text should not select it: '+JSON.stringify(points));
  await off();
  await page.mouse.dblclick(points.start.x,points.start.y);
  assert.equal(await read(),'','Double-clicking the displayed text should not select a word');
}

async function assertHeroSelectionBoundary(page,width) {
  const target=selector=>page.locator(selector);
  for(const id of ['#siteSubtitle','#relationshipTimer']) {
    const node=target(id);
    await node.waitFor();
    assert.equal(await node.evaluate(el=>getComputedStyle(el).userSelect),'none',
      'Only the designated presentation text should suppress selection: '+id);
  }
  await assertNoPointerSelection(page,target('#elapsedDays'),target('#elapsedSeconds'));
  for(const id of ['#siteSubtitle'])
    await assertNoPointerSelection(page,target(id));

  const pair=target('#pairLink');
  await pair.click();
  const daily=target('#dailyDialog');
  await daily.waitFor();
  await page.keyboard.press('Escape');
  await daily.waitFor({state:'hidden'});
  const identity=target('#accountIdentityToggle'),details=target('#accountIdentity');
  if(width<500)await identity.press('Enter'); else await identity.click();
  assert.ok(await details.evaluate(el=>el.open),'The avatar control must still open normally');
  await target('#profileEntry').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#accountIdentity').open);
  assert.ok(await identity.evaluate(el=>el===document.activeElement),'Escape restores avatar focus');

  assert.equal(await target('.relationship-foot,#heroAlbum,#nextDayTitle,#countText').count(),0,'Home no longer renders a duplicate shortcut row');
  const album=target('.space-nav a[href="#memories"]');
  await album.press('Enter');
  await page.waitForURL(url=>url.hash==='#memories');
  await target('#albumEmpty').waitFor();
  assert.ok(await page.evaluate(()=>{
    const focus=document.activeElement;
    return focus===document.body||focus===document.querySelector('#memories')||
      Boolean(focus&&focus.getClientRects().length&&!focus.closest('[hidden],[inert]'));
  }),'The browser may focus the fragment or its link, but not an invisible shortcut');
}


async function actionGeometry(browser,width) {
  const {page,spec}=await fixture(browser,width,'admin');
  spec.data.settings={title:'模拟网站',welcome:'模拟说明',subtitle:'我们在一起的时间'};
  spec.together={...together,partner,pair:'qa-pair',pairEligibility:'active'};
  spec.messages=Array.from({length:5},(_,i)=>({id:'msg-'+i,username:i%2?'testmember':'other-fixture',
    text:'合成弹幕 '+i,createdAt:Date.now()+i,expiresAt:Date.now()+i+7_200_000}));
  try{
    await page.goto(origin+'/');
    await page.locator('#relationshipPair').waitFor();
    await page.locator('#relationshipTimer').waitFor();
    await page.locator('#relationshipDanmaku .hero-danmaku-message').first().waitFor({state:'attached'});
    assert.equal(await page.locator('[data-tool=pair],[data-action=pair],#pairLink').count(),1);
    assert.equal(await page.locator('#pairSelf').textContent(),'@testmember');
    assert.equal(await page.locator('#pairOther').textContent(),'@other-fixture');
    const decorative=page.locator('#relationshipPair [aria-hidden="true"]').first();
    assert.ok(await decorative.isVisible(),'Paired names keep a visual divider without adding it to spoken labels');
    assert.equal(await page.getByRole('button',{name:/@testmember.*@other-fixture/}).getAttribute('id'),'pairLink');
    for(const [name,id] of [[/^发弹幕$/,'heroDanmaku'],[/^上传图片$/,'heroImageUpload']]) {
      const action=page.getByRole('button',{name});
      assert.equal(await action.getAttribute('id'),id,'Decorative art must preserve a clear accessible action name');
      const icon=action.locator('svg').first();
      assert.ok(await icon.isVisible());
      assert.equal(await icon.getAttribute('aria-hidden'),'true');
    }
    const visual=await page.locator('#relationshipHero').evaluate(hero=>{
      const box=el=>el.getBoundingClientRect();
      const bounds=box(hero), text=box(hero.querySelector('.relationship-inner'));
      const timer=box(hero.querySelector('#relationshipTimer'));
      const tools=[...hero.querySelectorAll('.relationship-tools button:not([hidden])')].map(el=>({id:el.id,...box(el).toJSON()}));
      const messages=[...hero.querySelectorAll('.hero-danmaku-message')].map(el=>({id:el.dataset.messageId,...box(el).toJSON()}));
      return {bounds:bounds.toJSON(),text:text.toJSON(),timer:timer.toJSON(),tools,messages};
    });
    assert.ok(visual.timer.top>visual.bounds.top+visual.bounds.height*.35,'Timer belongs toward lower part of hero');
    for(const button of visual.tools){
      assert.ok(button.width>=44&&button.height>=44,button.id+' touch target too small');
      assert.ok(button.left>=visual.bounds.left&&button.right<=visual.bounds.right+1);
      assert.ok(button.top>=visual.text.bottom-1&&button.bottom<=visual.bounds.bottom+1,
        button.id+' must be in the bottom toolbar, below the text/timer');
    }
    assert.ok(visual.bounds.right-Math.max(...visual.tools.map(b=>b.right))<35,'Hero action group should hug the bottom right');
    for(const row of visual.messages)assert.ok(row.bottom<=visual.text.top-1,
      'Danmaku cannot cover the timer, pair, or other central copy: '+JSON.stringify({width,row,text:visual.text}));
    const composer=page.locator('#heroDanmakuDialog');
    await page.getByRole('button',{name:/^发弹幕$/}).press('Enter');
    await composer.waitFor();
    assert.match(await page.locator('#heroDanmakuRecent').textContent(),/@other-fixture/);
    await page.keyboard.press('Escape');
    await composer.waitFor({state:'hidden'});
    assert.ok(await page.locator('#heroDanmaku').evaluate(el=>el===document.activeElement));
    assert.deepEqual(spec.errors,[]);
    await assertHeroSelectionBoundary(page,width);
    console.log('PASS',width,'hero inscription ignores mouse selection; pair, identity, keyboard, separate danmaku lanes and album entry');
  }finally{await page.close();}
}


function feedRows(ids) {
  return ids.map((id,i)=>({id,username:i%2?'testmember':'other-fixture',text:'合成弹幕 '+id,createdAt:Date.now()+i,expiresAt:Date.now()+i+7_200_000}));
}
function seedFeed(spec,ids,scope='qa-pair-scope') {
  spec.together={...together,partner,pair:scope,pairEligibility:'active'};
  spec.scope=scope;spec.messages=feedRows(ids);
}
const feedStage='#relationshipDanmaku';
const feedItem=feedStage+' .hero-danmaku-message';
async function settleFeed(page,id) {
  await page.locator(feedStage+' [data-message-id="'+id+'"]').waitFor({state:'attached'});
}

const frame = ms => new Promise(resolve=>setTimeout(resolve,ms));

async function assertPaintedSeam(page,id) {
  const stage=page.locator(feedStage), row=stage.locator('[data-message-id="'+id+'"]');
  // Freeze the document's existing animations for two consecutive PNGs:
  // first the untouched production seam, then a reference with only the
  // selected pair of clips hidden. Layout and all other paints stay put.
  const scan=await row.evaluateAll(async nodes=>{
    const all=document.getAnimations();
    for(const animation of all)animation.pause();
    await Promise.all(all.map(animation=>animation.ready));
    for(const node of nodes) {
      const {repeatMs,flightMs}=node.dataset;
      const repeat=Number(repeatMs),flight=Number(flightMs);
      node.getAnimations()[0].currentTime=repeat+(flight-repeat)/2;
    }
    await new Promise(requestAnimationFrame);
    const source=nodes[0].parentElement.getBoundingClientRect();
    const rect=nodes[0].getBoundingClientRect();
    const bySide=[...nodes].sort((a,b)=>a.getBoundingClientRect().left-b.getBoundingClientRect().left);
    return {y:rect.top+(rect.height*.5)-source.top,
      left:bySide[0].getBoundingClientRect().right-source.left,
      right:source.right-bySide[1].getBoundingClientRect().left};
  });
  const full=(await stage.screenshot({scale:'css',animations:'allow'})).toString('base64');
  await row.evaluateAll(nodes=>nodes.forEach(el=>{el.style.visibility='hidden';}));
  const blank=(await stage.screenshot({scale:'css',animations:'allow'})).toString('base64');
  const paint=await page.evaluate(async ({full,blank,scan})=>{
    async function pixels(b64) {
      const image=new Image(); image.src='data:image/png;base64,'+b64; await image.decode();
      const cvs=document.createElement('canvas');cvs.width=image.width;cvs.height=image.height;
      const ctx=cvs.getContext('2d');ctx.drawImage(image,0,0);
      return ctx.getImageData(0,0,cvs.width,cvs.height);
    }
    const [visible,reference]=await Promise.all([pixels(full),pixels(blank)]);
    const {width,height}=visible;
    function stripe(a,b) {
      let strong=0,usable=0;
      for(let y=Math.max(0,Math.floor(scan.y)-4);y<Math.min(height,Math.ceil(scan.y)+4);y++){
        for(let x=Math.max(1,a);x<Math.min(width-1,b);x++) {
          const at=(y*width+x)*4;
          let distance=0;
          for(let c=0;c<3;c++)distance+=Math.abs(visible.data[at+c]-reference.data[at+c]);
          if(distance>35)strong++;
          usable++;
        }
      }
      return {strong,usable};
    }
    return [stripe(1,Math.floor(scan.left)-1),
      stripe(width-Math.floor(scan.right)+1,width-1)];
  },{full,blank,scan});
  await row.evaluateAll(nodes=>nodes.forEach(el=>{el.style.removeProperty('visibility');}));
  assert.ok(paint.every(edge=>edge.strong>=6&&edge.strong>=edge.usable*.4),
    'Both simultaneous edge pieces must actually paint, beyond a positive clip rectangle: '+JSON.stringify({scan,paint}));
  return paint.map(edge=>edge.strong);
}


async function seamAndHeldPoll(browser,width,one=false) {
  // The allowlisted static files for this scenario really come from :3010;
  // no CSS overrides or mocked layout. Every API and photo remains synthetic.
  const {page,spec}=await fixture(browser,width,'user',{reduced:false,live:true});
  const messages=[
    {id:'alpha',username:'other-fixture',text:'合成测试：纸船从左边出发'},
    {id:'beta',username:'other-fixture',text:'合成微风：远处的街灯亮了'},
    {id:'gamma',username:'other-fixture',text:'合成回声：这条弹幕也在循环'}
  ].slice(0,one?1:3).map((row,i)=>({...row,createdAt:Date.now()+i,expiresAt:Date.now()+i+7_200_000}));
  const ids=messages.map(row=>row.id);
  seedFeed(spec,ids);
  spec.messages=messages;
  let release;
  try {
    await page.goto(origin+'/');
    const visible=await page.waitForFunction(expected=>{
      const stage=document.querySelector('#relationshipDanmaku'),b=stage.getBoundingClientRect();
      const items=[...stage.querySelectorAll('.hero-danmaku-message')];
      return expected.every(id=>items.some(el=>{
        if(el.dataset.messageId!==id)return false;
        const a=el.getBoundingClientRect();
        return Math.min(a.right,b.right)-Math.max(a.left,b.left)>12 && +getComputedStyle(el).opacity>.5;
      }));
    },ids);
    await visible.dispose();
    assert.ok(spec.networkStatic.includes('/')&&spec.networkStatic.includes('/space.css'),
      'Homepage and CSS must be served by the actual preview, not by the test');
    const launchGeometry=await page.locator(feedStage).evaluate(stage=>{
      const s=stage.getBoundingClientRect(),heading=document.querySelector('.relationship-inner').getBoundingClientRect();
      const rows=[...stage.querySelectorAll('.hero-danmaku-message')].map(el=>{
        const a=el.getBoundingClientRect(),c=getComputedStyle(el);
        return {id:el.dataset.messageId,copy:el.dataset.danmakuCopy,lane:el.dataset.danmakuLane,
          text:el.textContent,top:a.top,bottom:a.bottom,display:c.display,visibility:c.visibility};
      });
      return {s:s.toJSON(),heading:heading.toJSON(),overflow:getComputedStyle(stage).overflowX,rows};
    });
    assert.match(launchGeometry.overflow,/^(clip|hidden)$/,'Viewport CSS must actually clip the two copies');
    assert.equal(launchGeometry.rows.length,2*ids.length,'Exactly two visual copies per logical message');
    const lanes=[];
    for(const message of messages) {
      const group=launchGeometry.rows.filter(el=>el.id===message.id);
      assert.deepEqual(group.map(el=>el.copy).sort(),['0','1']);
      assert.ok(group.every(el=>el.text==='@'+message.username+' '+message.text&&el.display!=='none'&&el.visibility==='visible'),
        'The two copies must show the authentic same sender and exact same message');
      assert.equal(group[0].lane,group[1].lane);
      assert.ok(group[0].lane!==undefined);
      assert.ok(group[0].top>=launchGeometry.s.top&&group[0].bottom<=launchGeometry.s.bottom+.75);
      assert.ok(group[0].bottom<=launchGeometry.heading.top-1,'Do not cover relationship copy');
      lanes.push(group[0]);
    }
    assert.equal(new Set(lanes.map(row=>row.lane)).size,ids.length,
      'Different message ids from the same username must all be represented, independently');
    lanes.sort((a,b)=>a.top-b.top);
    for(let i=1;i<lanes.length;i++)assert.ok(lanes[i-1].bottom+1<lanes[i].top,'Danmaku rows must not overlap: '+JSON.stringify(lanes));

    spec.feedGate=new Promise(resolve=>{release=resolve});
    const calls=spec.feedCalls.length;
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    for(let i=0;i<45&&spec.feedCalls.length<=calls;i++)await frame(30);
    assert.ok(spec.feedCalls.length>calls,'The simulated pending GET must really start');

    const seams=await page.locator(feedStage).evaluate(async (stage,expected)=>{
      const raf=()=>new Promise(requestAnimationFrame);
      const nodes=[...stage.querySelectorAll('.hero-danmaku-message')].map(el=>({
        el,clock:el.getAnimations()[0],id:el.dataset.messageId,copy:el.dataset.danmakuCopy,
        repeat:Number(el.dataset.repeatMs),flight:Number(el.dataset.flightMs)
      }));
      for(const row of nodes) {
        if(!row.clock)throw Error('Missing live clock on '+row.id+' copy '+row.copy);
        row.clock.pause();
      }
      await Promise.all(nodes.map(row=>row.clock.ready));
      const clip=stage.getBoundingClientRect(), probes=[];
      for(const id of expected) {
        const rows=nodes.filter(row=>row.id===id);
        const {repeat,flight}=rows[0],overlap=flight-repeat;
        if(!(repeat>0&&overlap>0))throw Error('No intentional overlap on '+id);
        const phases=[];
        // Sample early, middle and late in a single genuine left/right handoff.
        for(const q of [.22,.5,.78]) {
          for(const row of nodes) {
            row.clock.currentTime=row.id===id?repeat+q*overlap:row.repeat*.48;
          }
          await raf();
          const measure=(row)=>{
            const x=row.el.getBoundingClientRect(),style=getComputedStyle(row.el);
            return {left:x.left,right:x.right,top:x.top,bottom:x.bottom,opacity:+style.opacity,
              inside:Math.min(clip.right,x.right)-Math.max(clip.left,x.left)};
          };
          const widths=rows.map(measure);
          const left=widths.find(value=>value.left<clip.left&&value.right>clip.left);
          const right=widths.find(value=>value.left<clip.right&&value.right>clip.right);
          const parallel=expected.filter(other=>other!==id).every(other=>nodes.some(row=>
            row.id===other&&measure(row).inside>12&&measure(row).opacity>.5));
          phases.push({left,right,parallel});
        }
        probes.push({id,repeat,flight,clipWidth:clip.width,phases,
          infinite:rows.every(row=>row.clock.effect.getTiming().iterations===Infinity)});
      }
      // Exercise the actual clocks (not just sought frames) through two full
      // wraps while the pending GET is still held. Rate acceleration is test
      // only; it preserves production keyframes and geometry.
      for(const row of nodes){
        row.clock.currentTime=row.repeat*.45;
        row.clock.updatePlaybackRate(16);
        row.clock.play();
      }
      await Promise.all(nodes.map(row=>row.clock.ready));
      const started=performance.now();
      let laps;
      do {
        await raf();
        laps=nodes.map(row=>({id:row.id,copy:row.copy,attached:row.el.isConnected,
          laps:(Number(row.clock.currentTime)-row.repeat*.45)/row.repeat}));
      } while(laps.some(row=>row.attached&&row.laps<2.12)&&performance.now()-started<3650);
      return {probes,laps};
    },ids);
    for(const row of seams.probes){
      assert.ok(row.infinite,'Each copy should loop without a feed refresh: '+row.id);
      assert.ok(row.flight>row.repeat,'Old left piece and new right piece must overlap in time');
      for(const {left,right,parallel} of row.phases) {
        assert.ok(left&&right&&left.inside>.5&&right.inside>.5&&left.opacity>.5&&right.opacity>.5,
          'Both clipped ends of this exact message must be visible at once: '+JSON.stringify(row));
        assert.ok(Math.abs(left.top-right.top)<1&&left.inside+right.inside<row.clipWidth*.45,
          'Copies must only peek at the opposite edges of the same lane: '+JSON.stringify(row));
        assert.ok(parallel,'Other messages must keep their own parallel lanes during a seam');
      }
    }
    assert.ok(seams.laps.every(row=>row.attached&&row.laps>=2),JSON.stringify(seams.laps));
    assert.equal(await page.locator(feedItem).count(),2*ids.length);
    assert.ok(spec.feedCalls.length>calls&&release,'Playback reached the third lap without allowing the stalled response');
    const painted=await assertPaintedSeam(page,ids[0]);

    release();release=null;spec.feedGate=null;
    await page.locator('#timeline').scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>document.querySelector('#relationshipDanmaku').getAnimations({subtree:true})
      .every(animation=>animation.playState!=='running'));
    assert.deepEqual(spec.errors,[]);
    console.log('PASS danmaku real :3010 CSS',width,'tracks',ids.length,'handoff pixels',
      seams.probes.map(row=>row.phases[1]).map(({left,right})=>[Math.round(left.inside),Math.round(right.inside)]),
      'painted edge samples',painted,'while GET blocked, each copy completed 2 laps');
  }finally{if(release)release();await page.close();}
}



async function expiringFeed(browser) {
  const start=Date.now(),ttl=7_200_000,expires=start+24_000;
  const {page,spec}=await fixture(browser,390,'user',{reduced:false,live:true});
  seedFeed(spec,['ends-soon','still-valid']);
  spec.serverNow=start;
  spec.messages=[
    {id:'ends-soon',username:'other-fixture',text:'旧的合成弹幕即将到期',createdAt:expires-ttl,expiresAt:expires},
    {id:'still-valid',username:'testmember',text:'较新的合成弹幕依然有效',createdAt:start-1000,expiresAt:start+ttl-1000}
  ];
  spec.permanent={id:'fixture-permanent',username:'other-fixture',text:'永久保留的合成弹幕',own:false,createdAt:start-ttl*3,expiresAt:null};
  let release;
  try {
    await page.clock.install({time:new Date(start)});
    await page.goto(origin+'/');
    const select=id=>page.locator(feedStage+' [data-message-id="'+id+'"]');
    for(const id of ['ends-soon','still-valid','fixture-permanent'])await select(id).first().waitFor({state:'attached'});
    assert.equal(await select('ends-soon').count(),2,'Temporary items use the ordinary continuous two-copy motion until expiry');

    spec.feedGate=new Promise(resolve=>{release=resolve});
    const before=spec.feedCalls.length;
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    for(let i=0;i<45&&spec.feedCalls.length<=before;i++)await frame(30);
    assert.ok(spec.feedCalls.length>before,'A real response with the before-expiry server time is held');
    await page.clock.fastForward(25_000);
    await page.waitForFunction(()=>!document.querySelector('#relationshipDanmaku [data-message-id="ends-soon"]'));
    assert.ok(release,'No server response was released at expiry');
    for(const id of ['still-valid','fixture-permanent']) {
      await select(id).first().waitFor({state:'attached'});
      assert.equal(await select(id).count(),2);
      assert.ok(await select(id).first().evaluate(el=>el.getAnimations().some(a=>
        a.effect.getTiming().iterations===Infinity&&a.playState==='running')));
    }

    // Even a queued response generated before the deadline cannot replay it.
    const response=page.waitForResponse(res=>new URL(res.url()).pathname==='/api/danmaku'&&res.status()===200);
    release();release=null;spec.feedGate=null;
    await response;
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await select('ends-soon').count(),0,'The earlier server snapshot must not revive an expired comment');
    await page.locator('#heroDanmaku').press('Enter');
    await page.locator('#heroDanmakuDialog').waitFor();
    assert.doesNotMatch(await page.locator('#heroDanmakuRecent').textContent(),/旧的合成弹幕/);
    assert.match(await page.locator('#heroDanmakuPermanentText').textContent(),/永久保留的合成弹幕/);
    assert.deepEqual(spec.errors,[]);
    console.log('PASS temporary danmaku expires by its own 2h clock, even with stalled and stale poll; younger and permanent tracks still loop');
  }finally{if(release)release();await page.close();}
}


async function reducedAndPairChange(browser) {
  const {page,spec}=await fixture(browser,390,'user',{reduced:true});
  seedFeed(spec,['original-scope']);
  let release;
  try {
    await page.goto(origin+'/');
    await settleFeed(page,'original-scope');
    const old=page.locator(feedStage+' [data-message-id="original-scope"]');
    assert.match(await old.getAttribute('class'),/\bstatic\b/);
    assert.equal(await old.evaluate(el=>el.getAnimations().length),0);
    const polls=spec.feedCalls.length;
    spec.feedGate=new Promise(resolve=>{release=resolve});
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    for(let i=0;i<30&&spec.feedCalls.length<=polls;i++)await new Promise(resolve=>setTimeout(resolve,30));
    assert.ok(spec.feedCalls.length>polls,'The prior pair refresh must actually be in flight');
    // Next API snapshot changes actual Together state; old in-flight comments
    // should never leak into the replacement context.
    spec.feedGate=null;
    seedFeed(spec,['new-scope'],'qa-second-pair');
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await settleFeed(page,'new-scope');
    release();release=null;
    assert.equal(await old.count(),0);
    assert.equal(await page.locator(feedItem).count(),1);
    spec.together={...together};
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(()=>document.querySelectorAll('#relationshipDanmaku .hero-danmaku-message').length===0);
    await page.locator('#heroDanmaku').press('Enter');
    await page.locator('#heroDanmakuDialog').waitFor();
    assert.ok(await page.locator('#heroDanmakuSend').isDisabled());
    assert.doesNotMatch(await page.locator('#heroDanmakuRecent').textContent(),/original-scope|new-scope/);
    assert.deepEqual(spec.errors,[]);
    console.log('PASS reduced static, stale refresh ignored, pair-change isolation and clear on unlink');
  } finally {if(release)release();await page.close();}
}

async function assertHeroTimerStart(page,expected){
  const snapshot=await page.evaluate(()=>{
    const parts=['Days','Hours','Minutes','Seconds'].map(id=>Number(document.getElementById('elapsed'+id).textContent.replace(/[^0-9]/g,'')));
    return [Date.now(),parts[0]*86400+parts[1]*3600+parts[2]*60+parts[3]];
  });
  assert.ok(Math.abs(Math.floor((snapshot[0]-Date.parse(expected))/1000)-snapshot[1])<3,JSON.stringify({expected,snapshot}));
  assert.equal(await page.locator('#relationshipSince,#relationshipBasis,#relationshipStartLabel,#welcomeText').count(),0);
}
async function landing(browser,width) {
  const {page,spec}=await fixture(browser,width,'user');
  try {
    await page.goto(origin+'/');
    await page.locator('#relationshipTimer').waitFor();
    await assertHeroTimerStart(page,'2024-02-29T16:00:00.000Z');
    assert.equal(await page.locator('#adminLink').isVisible(),false);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const seconds=page.locator('#elapsedSeconds');
    const reduced=width<500;
    await page.locator('.relationship-hearts[data-bubbles-active]').waitFor({state:'attached'});
    const before=await seconds.textContent();
    await page.waitForFunction(value=>document.querySelector('#elapsedSeconds').textContent!==value,before);
    await assertBubbleScene(page,reduced);
    spec.data.settings={relationshipStart:'2024-02-29T13:30:05.000Z',
      relationshipTimezone:'America/New_York',heroImageUrl:'/api/hero-image'};
    let image=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/hero-image');
    await page.reload();
    assert.equal((await image).status(),404);
    await page.locator('#relationshipTimer').waitFor();
    await assertHeroTimerStart(page,'2024-02-29T13:30:05.000Z');
    assert.equal(await page.locator('#heroBackground').isVisible(),false);
    assert.ok(await page.locator('#relationshipHero').isVisible());
    spec.image={mimeType:'image/png',buffer:png};
    await page.reload();
    await page.locator('#heroBackground').waitFor();
    assert.ok(await page.locator('#heroBackground').evaluate(el=>el.naturalWidth>0));
    await assertClearPhoto(page,spec);

    spec.data.settings={};
    spec.data.anniversaries.push({...spec.data.anniversaries[0],id:'event2',date:'2024-03-02'});
    await page.reload();
    await page.locator('#relationshipStatus').waitFor();
    await assertNoPointerSelection(page,page.locator('#relationshipStatus'));
    assert.equal(await page.locator('#relationshipTimer').isVisible(),false);
    assert.deepEqual(spec.errors,[]);
    console.log('PASS',width,'hero fallback UTC+8, explicit time zone, ticks, motion, missing and available image, ambiguous anniversaries, member-only view');
  } finally { await page.close(); }
}

async function admin(browser) {
  const {page,spec}=await fixture(browser,1280,'admin');
  try {
    await page.goto(origin+'/admin#site');
    await page.locator('#loadStatus').filter({hasText:'已连接'}).waitFor();
    assert.equal(await page.locator('#relationshipZone').inputValue(),'Asia/Tokyo');
    assert.equal(await page.locator('#clearRelationship').isVisible(),false);
    assert.equal(await page.locator('#clearHeroImage').isVisible(),false);
    await page.locator('#relationshipInput').fill('2024-02-29T08:30:05');
    await page.locator('#relationshipZone').fill('Fake/Zone');
    await page.locator('#saveRelationship').click();
    await page.locator('#relationshipFeedback').filter({hasText:'时区无效'}).waitFor();
    assert.equal(await page.locator('#relationshipInput').inputValue(),'2024-02-29T08:30:05');
    await page.locator('#relationshipZone').fill('America/New_York');
    await page.locator('#saveRelationship').click();
    await page.locator('#clearRelationship').waitFor();
    assert.deepEqual(spec.mutations.at(-1).body,{relationshipStart:'2024-02-29T08:30:05',relationshipTimezone:'America/New_York'});
    assert.equal(await page.locator('#relationshipInput').inputValue(),'2024-02-29T08:30:05');
  await page.locator('#clearRelationship').click();
    await page.locator('#siteConfirmAccept').click();
    await page.locator('#clearRelationship').waitFor({state:'hidden'});
    assert.deepEqual(spec.mutations.at(-1).body,{relationshipStart:null});

    const choose=page.locator('#heroImageFile'), upload=page.locator('#saveHeroImage'), preview=page.locator('#heroImagePreview');
    await upload.click();
    await page.locator('#heroImageFeedback').filter({hasText:'请先选择'}).waitFor();
    await choose.setInputFiles({name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from('qa')});
    await upload.click();
    await page.locator('#heroImageFeedback').filter({hasText:'请选择 JPG'}).waitFor();
    for(const [name,mimeType,buffer] of [['first.png','image/png',png],['new.gif','image/gif',gif]]) {
      await choose.setInputFiles({name,mimeType,buffer});
      assert.equal(await choose.evaluate(input=>input.files[0].name),name);
      const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/hero-image');
      await upload.click();
      assert.equal((await response).headers()['content-type'],mimeType);
      await page.locator('#heroImageFeedback').filter({hasText:'已设置首页背景'}).waitFor();
      assert.ok(await preview.isVisible());
      assert.deepEqual(spec.image.buffer,buffer);
    }
    spec.image=null;
    await page.reload();
    await page.locator('#heroImageFeedback').filter({hasText:'背景无法预览'}).waitFor();
    assert.equal(await preview.isVisible(),false);
  await page.locator('#clearHeroImage').click();
    await page.locator('#siteConfirmAccept').click();
    await page.locator('#clearHeroImage').waitFor({state:'hidden'});
    assert.deepEqual(spec.mutations.filter(m=>m.key==='/api/admin/hero-image').map(m=>m.method),['POST','POST','DELETE']);
    assert.equal(await preview.isVisible(),false);

    await page.locator('[data-tab=users]').click();
    await page.locator('#newUser').fill('testmember2');
    await page.locator('#newName').fill('模拟用户');
    assert.equal(await page.locator('#newPass').getAttribute('minlength'),'6');
    await page.locator('#newPass').fill('abcde');
    await page.locator('#createUser').click();
    await page.locator('#toast').filter({hasText:'至少需要 6 位'}).waitFor();
    assert.equal(spec.mutations.filter(m=>m.key==='/api/admin/users').length,0);
    await page.locator('#newPass').fill('abcdef');
    await page.locator('#createUser').click();
    await page.locator('#usersTable').filter({hasText:'testmember2'}).waitFor();
    assert.equal(spec.mutations.at(-1).passwordLength,6);

    await page.goto(origin+'/');
    await page.locator('#spaceSession #adminLink').waitFor();
    assert.ok(await page.locator('#spaceSession #logout').isVisible());
    assert.equal(await page.locator('#accountIdentity #adminLink,#accountIdentity #logout').count(),0);
    assert.deepEqual(spec.errors,[]);
    console.log('PASS admin clock edit/validation/clear, image choose/upload/replace/failure/delete, six-character minimum, admin link');
  } finally { await page.close(); }
}

(async()=>{
  const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
  try {
    if(process.argv.includes('--danmaku-expiry-only')) {await expiringFeed(browser);return;}
    if(process.argv.includes('--danmaku-only')) {
      await seamAndHeldPoll(browser,390,true);
      for(const width of [1280,390,320])await seamAndHeldPoll(browser,width);
      await expiringFeed(browser);
      await reducedAndPairChange(browser);
      return;
    }
    for(const width of [1280,390])await landing(browser,width);
    for(const width of [1280,390])await actionGeometry(browser,width);
    await seamAndHeldPoll(browser,390,true);
    for(const width of [1280,390,320])await seamAndHeldPoll(browser,width);
    await expiringFeed(browser);
    await reducedAndPairChange(browser);
    await admin(browser);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
