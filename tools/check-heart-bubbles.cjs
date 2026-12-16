'use strict';

// Browser checks for the real home page source. Serve only public static files;
// all member-facing APIs are synthetic and no actual account or image is read.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://localhost:3010';
const publicDir=path.join(__dirname,'..','public');
const aliases={'/':'index.html'};
const extensions={'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml',
  '.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg'};
const settings={relationshipStart:'2024-03-01T00:00:00.000Z',relationshipTimezone:'UTC'};
const fakeUser={id:'synthetic',role:'user',username:'qa-only',name:'合成验收'};
const baseState={settings,anniversaries:[],photos:[]};
const daily={me:fakeUser,incoming:[],outgoing:null,pair:null,sign:null,cityCount:0,
  enabled:false,sharing:false,mutual:false,pairEligibility:'unpaired',periodAccess:'setup'};
const timeSample=(samples,p)=>samples[Math.floor(p*(samples.length-1))];
const quantize=n=>Number(n.toFixed(2));

async function fixture(browser,{width=1280,height=900,reducedMotion='no-preference'}={}) {
  const mobile=width<500;
  const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,
    reducedMotion,timezoneId:'Asia/Shanghai',serviceWorkers:'block'});
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),key=url.pathname;
    if(url.origin!==origin) {
      errors.push('Unexpected external request: '+url.origin);
      return route.abort();
    }
    if(req.method()==='GET'){
      const name=aliases[key] || key.slice(1);
      const mime=extensions[path.extname(name)];
      // Explicitly limit assets to public source and static artwork in public/.
      if(mime && /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.[a-z]+$/i.test(name)) {
        const file=path.join(publicDir,name);
        if(fs.existsSync(file)) return route.fulfill({path:file,contentType:mime});
      }
      if(key==='/api/state') return route.fulfill({json:baseState});
      if(key==='/api/me'||key==='/api/profile') return route.fulfill({json:fakeUser});
      if(key==='/api/together') return route.fulfill({json:daily});
      if(key==='/api/danmaku') return route.fulfill({json:{paired:false, scope:null, messages:[]}});
      if(key==='/favicon.ico') return route.fulfill({status:204});
    }
    errors.push('Unexpected route: '+req.method()+' '+key);
    return route.abort();
  });
  await page.goto(origin+'/');
  await page.locator('#relationshipHero').waitFor();
  return {page,errors};
}
const hero='#relationshipHero';
const scene=hero+' .relationship-hearts[data-scene-ready]';
const visibleBubble=scene+' .relationship-bubble';
async function geometry(browser) {
  const {page,errors}=await fixture(browser);
  try {
    await page.locator(scene).waitFor();
    const model=await page.locator(scene).evaluate(async layer=>{
      const all=[...layer.querySelectorAll('.relationship-bubble')];
      const moving=node=>node.getAnimations().find(a=>
        typeof a.effect?.getTiming().duration==='number' && a.effect.getTiming().iterations===Infinity);
      const shown=all.filter(node=>getComputedStyle(node).display!=='none' && moving(node));
      const hero=layer.getBoundingClientRect();
      const normalized=node=>{
        const r=node.getBoundingClientRect();
        return [(r.left+r.width/2-hero.left)/hero.width,r.top+r.height/2-hero.top,r.width];
      };
      const products=shown.map(node=>({depth:node.dataset.depth, dims:normalized(node)}));
      const candidate=shown.find(node=>node.dataset.depth==='near' && node.querySelector('.relationship-spark'))
        || shown.find(node=>node.querySelector('.relationship-spark'));
      if(!candidate)return {products,heroHeight:hero.height};
      const clocks=candidate.getAnimations({subtree:true});
      for(const animation of clocks)animation.pause();
      await Promise.all(clocks.map(animation=>animation.ready));
      const skin=candidate.querySelector('.relationship-bubble-skin');
      const wave=candidate.querySelector('.relationship-wave');
      const sparks=[...candidate.querySelectorAll('.relationship-spark')];
      const alpha=el=>el ? parseFloat(getComputedStyle(el).opacity):0;
      const fraction=p=>{
        for(const animation of clocks) {
          const t=animation.effect.getTiming();
          if(typeof t.duration==='number')animation.currentTime=t.delay+t.duration*p;
        }
        const [x,y,width]=normalized(candidate), opacity=alpha(candidate)*alpha(skin);
        const burst=wave||sparks[0];
        const burstLayer=burst?.closest('.relationship-burst');
        const carrier=alpha(candidate)*(burstLayer?alpha(burstLayer):1);
        const inside=y>-width && y<hero.height+width;
        return {x,y,width,opacity:inside?opacity:0,
          wave:inside?alpha(wave)*carrier:0, sparks:inside?sparks.map(p=>alpha(p)*carrier):[]};
      };
      const frames=Array.from({length:61},(_,i)=>fraction(i/60));
      const imageLoaded=skin instanceof HTMLImageElement && skin.complete && skin.naturalWidth>0;
      let texture={};
      if(imageLoaded) {
        const canvas=document.createElement('canvas');canvas.width=48;canvas.height=48;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        ctx.drawImage(skin,0,0,48,48);
        const pixels=ctx.getImageData(0,0,48,48).data;
        let clear=0,bright=0;
        for(let i=3;i<pixels.length;i+=4){clear+=pixels[i]<10;bright+=pixels[i]>120;}
        texture={origin:layer.dataset.sceneReady,png:skin.src.startsWith('data:image/png;')||/\.png(?:[?#]|$)/i.test(skin.src),
          width:skin.naturalWidth,height:skin.naturalHeight,clear:clear/2304,bright:bright/2304};
      }
      return {products,heroHeight:hero.height,imageLoaded,texture,frames,end:fraction(.999),restart:fraction(1.001),sparks:sparks.length};
    });
    assert.equal(model.products.length,17,'wide desktop must keep the denser 17-bubble pool');
    const sizes=(depth)=>model.products.filter(p=>p.depth===depth).map(p=>p.dims[2]);
    assert.ok(sizes('near').length&&sizes('far').length,'near and far layers missing');
    const ratio=Math.max(...sizes('near'))/Math.min(...sizes('far'));
    assert.ok(ratio>=1.45,'near and far look almost the same size');
    assert.ok(model.imageLoaded,'bubble skin is missing or broken');
    assert.equal(model.texture.origin,'selected-a');
    assert.equal(model.texture.png,true,'selected texture must load as PNG, not a fallback');
    assert.ok(model.texture.width>=64 && model.texture.height>=64,'selected texture unexpectedly tiny');
    assert.ok(model.texture.clear>.05 && model.texture.bright>.015,'expected real transparent space and visible material');
    assert.ok(model.frames?.length,'could not sample CSS/WAAPI bubble and burst');
    const start=timeSample(model.frames,.08), middle=timeSample(model.frames,.46), end=timeSample(model.frames,.78);
    const right=end.x;
    assert.ok(right>.63 && end.x>start.x+.22,'foreground bubble does not drift into the right-hand area');
    assert.ok(start.y>middle.y&&middle.y>end.y,'bubble did not rise consistently before bursting');
    const travel=start.y-end.y;
    assert.ok(travel>model.heroHeight*.2,'vertical travel was too short');
    const linear=start.x+(end.x-start.x)*(middle.y-start.y)/(end.y-start.y);
    const bend=Math.abs(middle.x-linear);
    assert.ok(bend>=.004,'bubble path looks straight');
    const largestJump=Math.max(...model.frames.slice(4,46).map((frame,i)=>Math.abs(frame.y-model.frames[i+3].y)));
    assert.ok(largestJump<model.heroHeight*.09,'bubble jumped within the visible part of its path');
    assert.ok(model.sparks>=3,'burst is missing its discrete specks');
    const reports=model.frames.map(frame=>[frame.wave,frame.sparks.filter(alpha=>alpha>.12).length]);
    assert.ok(reports.some(([wave,specks])=>wave>.08 && specks>=2),'no visible burst wave and specks were sampled');
    const early=reports.slice(0,39);
    assert.equal(early.some(([wave,specks])=>wave>.08||specks>=2),false,'burst appeared before the late rise phase');
    assert.ok(Math.max(model.end.opacity,model.restart.opacity,model.end.wave,model.restart.wave,
      ...model.end.sparks,...model.restart.sparks)<.1,'visible discontinuity at the loop boundary');
    assert.deepEqual(errors,[]);
    console.log('PASS geometry',JSON.stringify({count:model.products.length,nearFarScale:quantize(ratio),rightOfHero:quantize(right),verticalTravelPx:quantize(travel),bendAsHeroWidth:quantize(bend),sparkCount:model.sparks,textureSize:[model.texture.width,model.texture.height],transparentFraction:quantize(model.texture.clear)}));
  } finally {await page.close();}
}

async function lifecycle(browser,{width=1280,reducedMotion='no-preference'}={}) {
  const {page,errors}=await fixture(browser,{width,height:width<500?800:900,reducedMotion});
  try {
    await page.locator(scene).waitFor();
    const reduced=reducedMotion==='reduce';
    assert.equal(await page.locator(visibleBubble).count(),reduced?3:17);
    const mode=()=>page.locator(scene).evaluate(layer=>{
      const timings=layer.getAnimations({subtree:true}).map(a=>({play:a.playState,
        duration:a.effect.getTiming().duration,count:a.effect.getTiming().iterations,current:a.currentTime}));
      return timings;
    });
    const live=(infinite)=>{
      const node=document.querySelector('#relationshipHero .relationship-hearts[data-scene-ready]');
      return node?.getAnimations({subtree:true}).some(a=>a.playState==='running' &&
        (infinite ? a.effect.getTiming().iterations===Infinity : Number.isFinite(a.effect.getTiming().iterations)));
    };
    if(reduced) {
      await page.waitForFunction(live,false);
      const active=await mode();
      assert.ok(active.every(a=>a.count===1 && a.duration<=1750),'motion reduction left a loop or a long animation');
      await page.waitForFunction(()=>!document.querySelector('#relationshipHero .relationship-hearts')
        .getAnimations({subtree:true}).some(a=>a.playState==='running'));
    } else {
      await page.waitForFunction(live,true);
    }
    await page.locator('#timeline').scrollIntoViewIfNeeded();
    await page.waitForFunction(reduced=>{
      const hero=document.querySelector('#relationshipHero'), r=hero.getBoundingClientRect();
      return r.bottom<=0 && hero.querySelector('.relationship-hearts').getAnimations({subtree:true})
        .every(a=>!a.pending && (a.playState==='paused' || (reduced && a.playState==='finished')));
    },reduced);
    const offscreen=await mode();
    await page.mouse.move(26,190);
    await page.waitForTimeout(130);
    const after=await mode();
    assert.deepEqual(after.map(a=>a.current),offscreen.map(a=>a.current),'offscreen animations kept advancing');
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.locator(scene).evaluate(layer=>new Promise(resolve=>{
      const observer=new IntersectionObserver(([entry])=>{
        if(entry.isIntersecting){observer.disconnect();resolve();}
      });
      observer.observe(layer);
    }));
    if(reduced) {
      assert.ok((await mode()).every(a=>a.play!=='running'),'the short lift replayed after re-entering');
    } else {
      await page.waitForFunction(live,true);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',width,reducedMotion,'visible/offscreen lifecycle');
  } finally {await page.close();}
}

async function swipeByTouch(page,x,y,distance) {
  const cdp=await page.context().newCDPSession(page);
  try {
    const send=(type,point)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:point?[{x:point[0],y:point[1],id:17}]:[]});
    await send('touchStart',[x,y]);
    for(let i=1;i<=6;i++){
      await send('touchMove',[x,y-distance*i/6]);
      await page.waitForTimeout(16);
    }
    await send('touchEnd');
  } finally {await cdp.detach();}
}

async function parkBubble(page,forMouse=false) {
  return page.locator(scene).evaluate(async (layer,forMouse)=>{
    const nodes=[...layer.querySelectorAll('.relationship-bubble[data-bubble-id]')];
    const clocksFor=node=>node.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations===Infinity);
    const all=nodes.flatMap(clocksFor);
    for(const a of all)a.pause();
    await Promise.all(all.map(a=>a.ready));
    const seek=(node,progress)=>clocksFor(node).forEach(a=>{
      const t=a.effect.getTiming();
      a.currentTime=t.delay+t.duration*progress;
    });
    for(const node of nodes)seek(node,.998);
    const ranked=[...nodes].sort((a,b)=>Number(b.dataset.depth==='near')-Number(a.dataset.depth==='near'));
    const interactive='button,a,input,select,textarea,summary,label,[role=button],.relationship-inner';
    for(const node of ranked){
      for(const progress of [.76,.72,.66,.62,.55,.46,.34,.24,.16]){
        seek(node,progress);
        const r=node.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height*.43;
        const hit=document.elementFromPoint(x,y), guide=document.elementFromPoint(x+33,y-8);
        const skin=node.querySelector('.relationship-bubble-skin');
        if(hit && !hit.closest(interactive) && (!forMouse||(guide&&!guide.closest(interactive))) &&
           x>25 && x<innerWidth-40 && y>80 && y<innerHeight-50 && +getComputedStyle(node).opacity>.32 &&
           +getComputedStyle(skin).opacity>.45) {
          return {id:node.dataset.bubbleId,x,y,progress};
        }
      }
      seek(node,.998);
    }
    throw new Error('No bubble in an interactable area');
  },forMouse);
}
const choose=(page,id)=>page.locator(scene+' [data-bubble-id="'+id+'"]');
async function aimPoint(node) {
  return node.evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height*.43};});
}

async function mouseInteraction(browser) {
  const {page,errors}=await fixture(browser);
  try{
    await page.locator(scene).waitFor();
    // A real control click must still reach its original handler through the decoration.
    await page.locator('#pairLink').click();
    await page.locator('#dailyDialog').waitFor();
    assert.equal(await page.locator(scene+' [data-popped]').count(),0);
    await page.keyboard.press('Escape');
    await page.locator('#dailyDialog').waitFor({state:'hidden'});
    const parked=await parkBubble(page,true), target=choose(page,parked.id);
    const probe=await target.elementHandle();
    const initial=await aimPoint(target);
    await page.mouse.move(initial.x+33,initial.y-8,{steps:5});
    const guide=await page.waitForFunction(id=>{
      const node=document.querySelector('[data-bubble-id="'+id+'"]');
      const delta=getComputedStyle(node).translate.split(' ').map(parseFloat);
      return delta[0]>2 ? delta.slice(0,2) : null;
    },parked.id);
    assert.ok((await guide.jsonValue())[0]<=42,'guidance teleported instead of staying bounded');
    const drift=await aimPoint(target);
    assert.ok(drift.x>initial.x+1,'computed guidance did not move the rendered bubble');

    await target.evaluate(node=>node.getAnimations({subtree:true}).forEach(a=>{
      if(a.effect.getTiming().iterations===Infinity) a.play();
    }));
    const point=await aimPoint(target);
    const heroHeight=await page.locator(scene).evaluate(el=>el.clientHeight);
    await page.mouse.click(point.x,point.y);
    await target.and(page.locator('[data-popped]')).waitFor({state:'attached'});
    const overlay=page.locator(scene+' [data-manual-burst="'+parked.id+'"]');
    await overlay.waitFor({state:'attached'});
    assert.equal(await page.locator(scene+' [data-popped]').count(),1,'a single hit may only affect one bubble');
    assert.equal(await overlay.locator('.relationship-wave').count(),1);
    assert.equal(await overlay.locator('.relationship-spark').count(),6);
    assert.equal(await probe.evaluate(el=>el.isConnected),true,'manual hit should not replace the staged bubble');
    const refill=await target.evaluate(el=>el.getAnimations().filter(a=>a.effect.getTiming().iterations===1)
      .map(a=>a.effect.getTiming().duration).find(ms=>typeof ms==='number'));
    assert.ok(refill>0 && refill<=860,'visible slot must be refilled within the same short burst cycle');
    await overlay.waitFor({state:'detached'});
    assert.notEqual(await target.getAttribute('data-popped'),null);
    // The clock kept running; restoration is exclusively the product's next cycle.
    await page.waitForFunction(id=>{
      const bubble=document.querySelector('[data-bubble-id="'+id+'"]');
      return bubble && !bubble.hasAttribute('data-popped') && +getComputedStyle(bubble).opacity>.12;
    },parked.id,{timeout:2200});
    const returned=await aimPoint(target);
    assert.ok(returned.y>point.y+heroHeight*.30,'same bubble should refill from below, not reappear at the click point');
    assert.equal(await page.evaluate(({id,el})=>document.querySelector('[data-bubble-id="'+id+'"]')===el,{id:parked.id,el:probe}),true);
    assert.deepEqual(errors,[]);
    console.log('PASS desktop pointer guidance, actual hit, isolated burst, same bubble refills from below',parked.id,refill+'ms');
  } finally {await page.close();}
}

async function touchInteraction(browser,reduced=false) {
  const {page,errors}=await fixture(browser,{width:390,height:800,reducedMotion:reduced?'reduce':'no-preference'});
  try{
    await page.locator(scene).waitFor();
    assert.equal(await page.locator(visibleBubble).count(),reduced?3:13);
    if(reduced){
      await page.waitForFunction(()=>!document.querySelector('.relationship-hearts').getAnimations({subtree:true}).some(a=>a.playState==='running'));
      const near=page.locator(scene+' .relationship-bubble[data-depth="near"]').first();
      const point=await aimPoint(near);
      await page.touchscreen.tap(point.x,point.y);
      assert.equal(await page.locator(scene+' [data-popped],[data-manual-burst]').count(),0);
      assert.equal(await near.evaluate(el=>getComputedStyle(el).translate),'none');
    } else {
      let parked=await parkBubble(page);
      await swipeByTouch(page,parked.x,parked.y,130);
      await page.waitForFunction(()=>window.scrollY>45);
      assert.equal(await page.locator(scene+' [data-popped],[data-manual-burst]').count(),0,'scroll gesture popped a bubble');
      await page.waitForTimeout(180);
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      await page.waitForFunction(()=>window.scrollY===0);
      parked=await parkBubble(page);
      const near=choose(page,parked.id), pos=await aimPoint(near);
      await page.touchscreen.tap(pos.x,pos.y);
      await page.locator(scene+' [data-manual-burst="'+parked.id+'"]').waitFor({state:'attached'});
      assert.equal(await page.locator(scene+' [data-popped]').count(),1);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS mobile',reduced?'reduced motion ignores tap':'swipe scrolls without popping, short tap pops actual bubble');
  } finally {await page.close();}
}

async function middleDensity(browser) {
  const {page,errors}=await fixture(browser,{width:820,height:900});
  try{
    await page.locator(scene).waitFor();
    const actualWidth=await page.locator(scene).evaluate(el=>el.clientWidth);
    assert.ok(actualWidth>=520 && actualWidth<900);
    assert.equal(await page.locator(visibleBubble).count(),15);
    assert.deepEqual(errors,[]);
    console.log('PASS middle density',actualWidth+'px',15+' bubbles');
  } finally{await page.close();}
}

(async()=>{
  const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
  try {
    await geometry(browser);
    await middleDensity(browser);
    await lifecycle(browser);
    await lifecycle(browser,{width:390,reducedMotion:'reduce'});
    await mouseInteraction(browser);
    await touchInteraction(browser);
    await touchInteraction(browser,true);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
