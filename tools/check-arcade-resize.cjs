'use strict';
// Isolated Canvas rendering regression: public source only; synthetic artwork and offline API.
// Never load a running couple-site server, authenticate, or touch the project's data directory.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),origin='https://arcade-resize-fixture.invalid';
const files=new Set(['arcade.js','arcade-engine.js','arcade-sprites.js','arcade.css','mobile-games.js','mobile-games.css']);
const art=new Map();
for(const [i,name]of ['rose','blue'].entries()){
  const color=i?'#90b6e9':'#e6a3c4';
  art.set('/arcade-art/fighter-'+name+'.webp','<svg xmlns="http://www.w3.org/2000/svg" width="384" height="650"><rect x="100" y="14" width="184" height="620" rx="38" fill="'+color+'"/></svg>');
  const shapes=Array.from({length:18},(_,j)=>'<rect x="'+(j%6*320+72)+'" y="'+(Math.floor(j/6)*320+18)+'" width="180" height="278" rx="30" fill="'+color+'"/>').join('');
  art.set('/arcade-art/'+(i?'zhou':'qq')+'-poses.webp','<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="960">'+shapes+'</svg>');
}
const head='<!doctype html><html data-glass-page="space"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}#app{width:100%;height:100%;font:14px system-ui}#playDialog{position:fixed;inset:0;margin:auto;max-width:none}</style>';
const scripts='import {mountArcade,installArcadeLobby} from "/arcade.js";installArcadeLobby({profile:{gender:"male"}});';
const mobile=head+'<div id="app"><button id="opener" data-play="arcade">拳皇 PK</button></div><script type="module">'+scripts+'import {installMobileGames} from "/mobile-games.js";installMobileGames();document.querySelector("#opener").onclick=()=>window.CoupleMobileGames.open("arcade");window.ready=true;</script></html>';
const tablet=head+'<div id="app"><button id="opener">拳皇 PK</button><dialog id="playDialog"><div class="space-dialog-head"><h2 id="playDialogTitle">拳皇 PK</h2><button id="close" data-close-dialog>关闭</button></div><div id="stage"></div></dialog></div><script type="module">'+scripts+'let run;const d=document.querySelector("dialog"),stage=document.querySelector("#stage");document.querySelector("#opener").onclick=()=>{run=new AbortController();d.showModal();void mountArcade(stage,run.signal)};document.querySelector("#close").onclick=()=>d.close();d.addEventListener("close",()=>{run?.abort();stage.replaceChildren()});window.ready=true;</script></html>';
const variants=[
  {name:'mobile',dpr:3,portrait:{width:390,height:844},landscape:{width:844,height:390},heightChange:{width:844,height:410}},
  {name:'tablet-dialog',dpr:2,portrait:{width:768,height:1024},landscape:{width:1024,height:768}},
];
const failures=[];
function check(ok,message){if(!ok)failures.push(message);}
function visibleFrame(s){return s.alpha>0&&s.spriteReady&&s.front==='visible'&&s.fallback==='hidden';}
async function probe(browser,spec){
  const context=await browser.newContext({viewport:spec.portrait,deviceScaleFactor:spec.dpr,isMobile:true,hasTouch:true,serviceWorkers:'block'});
  try{
    const page=await context.newPage(),errors=[],blocked=[];
    page.on('pageerror',e=>errors.push(e.message));
    await context.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin){blocked.push(u.host);return route.abort();}
      if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:spec.name==='mobile'?mobile:tablet});
      const file=u.pathname.slice(1);
      if(files.has(file))return route.fulfill({contentType:file.endsWith('.css')?'text/css':'text/javascript',body:fs.readFileSync(path.join(root,'public',file))});
      if(art.has(u.pathname))return route.fulfill({contentType:'image/svg+xml',body:art.get(u.pathname)});
      if(u.pathname==='/api/arcade/state')return route.fulfill({status:404,contentType:'application/json',body:'{"error":"synthetic offline"}'});
      blocked.push(u.pathname);return route.abort();
    });
    await page.addInitScript(()=>{
      window.qaBackingWrites=0;window.qaFailCapture=false;window.qaCaptureFailures=0;window.qaFallbackTransitions=[];
      window.qaVisibleClears=0;window.qaVisibleCopies=0;window.qaVisiblePrimitive=0;window.qaBackClears=0;
      window.qaMaxFrameCopies=0;window.qaFrameCopies=0;window.qaInFrame=false;window.qaPixelProbe=true;window.qaPixelReports=[];window.qaFastRaf=false;
      const nativeRaf=window.requestAnimationFrame.bind(window),nativeCancel=window.cancelAnimationFrame.bind(window),timers=new Map();
      let requestId=-1;
      const frame=(callback,t)=>{
        window.qaInFrame=true;window.qaFrameCopies=0;
        try{callback(t);}finally{window.qaMaxFrameCopies=Math.max(window.qaMaxFrameCopies,window.qaFrameCopies);window.qaInFrame=false;}
      };
      // High-rate logical callback stress, not a claim about the host GPU's refresh.
      window.requestAnimationFrame=callback=>{
        if(!window.qaFastRaf)return nativeRaf(t=>frame(callback,t));
        const id=requestId--,timer=setTimeout(()=>{timers.delete(id);frame(callback,performance.now());},8);
        timers.set(id,timer);return id;
      };
      window.cancelAnimationFrame=id=>{if(timers.has(id)){clearTimeout(timers.get(id));timers.delete(id);}else if(id>=0)nativeCancel(id);};
      const nativeClear=CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect=function(...args){
        if(this.canvas.classList.contains('arcade-sprite-canvas'))window.qaVisibleClears++;
        else if(!this.canvas.isConnected)window.qaBackClears++;
        return nativeClear.apply(this,args);
      };

      for(const key of ['width','height']){
        const desc=Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,key);
        Object.defineProperty(HTMLCanvasElement.prototype,key,{...desc,set(value){
          if(this.classList.contains('arcade-sprite-canvas'))window.qaBackingWrites++;
          desc.set.call(this,value);
        }});
      }
      const before=CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
        if(window.qaFailCapture&&source instanceof HTMLCanvasElement&&source.classList.contains('arcade-sprite-canvas')&&this.canvas!==source){
          window.qaCaptureFailures++;throw new Error('Synthetic snapshot allocation failure');
        }
        const front=this.canvas.classList.contains('arcade-sprite-canvas');
        const wholeCopy=front&&source instanceof HTMLCanvasElement&&this.globalCompositeOperation==='copy';
        if(front){
          if(wholeCopy){window.qaVisibleCopies++;if(window.qaInFrame)window.qaFrameCopies++;}
          else window.qaVisiblePrimitive++;
        }
        const result=before.call(this,source,...args);
        if(wholeCopy&&window.qaPixelProbe&&source.width===this.canvas.width&&source.height===this.canvas.height){
          window.qaPixelProbe=false;
          const w=source.width,h=source.height,a=source.getContext('2d').getImageData(0,0,w,h).data,b=this.getImageData(0,0,w,h).data;
          window.qaPixelReports.push(a.length===b.length&&a.every((value,i)=>value===b[i]));
        }
        return result;
      };
    });
    await page.goto(origin);await page.waitForFunction(()=>window.ready===true);
    const open=async()=>{
      await page.locator('#opener').click();
      await page.waitForFunction(()=>document.querySelector('.arcade-screen.sprite-ready'));
      if(spec.name==='mobile')assert.equal(await page.locator('#coupleMobileGame .arcade-screen').count(),1);
      else assert.equal(await page.locator('#playDialog[open] .arcade-screen').count(),1);
    };
    await open();
    await page.evaluate(()=>{
      const screen=document.querySelector('.arcade-screen'),canvas=screen.querySelector('canvas');
      window.qaSamples=[];window.qaMutationCount=0;
      window.qaMutationObserver=new MutationObserver(records=>{
        window.qaMutationCount+=records.length;
        if(window.qaFailCapture&&!screen.classList.contains('sprite-ready'))window.qaFallbackTransitions.push({
          spriteReady:false,fallback:getComputedStyle(screen.querySelector('.arcade-body')).visibility,
          front:getComputedStyle(canvas).visibility,
        });
      });
      window.qaMutationObserver.observe(screen,{subtree:true,attributes:true,attributeFilter:['style','class','data-phase','data-action','data-pose','data-damage','data-sprite-frame']});
      window.qaSample=label=>{
        const w=canvas.width,h=canvas.height,ctx=canvas.getContext('2d'),data=ctx.getImageData(0,0,w,h).data;
        let alpha=0,right=0;
        for(let i=3;i<data.length;i+=4)if(data[i]){alpha++;const at=(i-3)/4;if(at%w>w*.55&&Math.floor(at/w)>h*.4)right++;}
        const transform=ctx.getTransform();
        return {label,view:[innerWidth,innerHeight],screen:[screen.clientWidth,screen.clientHeight],backing:[w,h],
          spriteReady:screen.classList.contains('sprite-ready'),fallback:getComputedStyle(screen.querySelector('.arcade-body')).visibility,front:getComputedStyle(canvas).visibility,alpha,right,
          writes:window.qaBackingWrites,dpr:[transform.a,transform.d],phase:screen.dataset.phase,
          clears:window.qaVisibleClears,copies:window.qaVisibleCopies,primitive:window.qaVisiblePrimitive,backClears:window.qaBackClears,mutations:window.qaMutationCount};
      };
      window.qaObserver=new ResizeObserver(()=>window.qaSamples.push(window.qaSample('resize-observer')));
      window.qaObserver.observe(screen);
    });
    const sample=label=>page.evaluate(label=>window.qaSample(label),label);
    const count=()=>page.evaluate(()=>window.qaSamples.length);
    const takeResize=async(label,change)=>{
      const start=await count();
      await change();
      await page.waitForFunction(n=>window.qaSamples.length>n,start);
      const states=await page.evaluate(n=>window.qaSamples.slice(n),start);
      await page.waitForTimeout(100);
      const settled=await sample(label+' settled');
      return {states,settled};
    };
    const checkResize=(label,result,requireRight=true)=>{
      for(const s of result.states){
        check(visibleFrame(s),spec.name+' '+label+' cleared Canvas during ResizeObserver: '+JSON.stringify(s));
        if(requireRight)check(s.right>0,spec.name+' '+label+' lost right side: '+JSON.stringify(s));
        check(s.dpr.every(n=>n===Math.min(2,spec.dpr)),spec.name+' '+label+' DPR transform not restored');
      }
      check(visibleFrame(result.settled),spec.name+' '+label+' did not settle');
      console.log(spec.name,label,JSON.stringify(result));
    };
    await page.waitForTimeout(140);
    const idle=await sample('idle');
    check(visibleFrame(idle)&&idle.right>0,spec.name+' initial idle not painted');
    await page.waitForTimeout(180);
    const controls=await page.locator('.arcade-controls').boundingBox();
    const staticIdle=await sample('idle settled');
    check(visibleFrame(staticIdle)&&staticIdle.writes===idle.writes,spec.name+' idle cleared or resized backing store');
    check(staticIdle.clears===idle.clears&&staticIdle.copies===idle.copies&&staticIdle.primitive===idle.primitive,spec.name+' repeated a visible paint with identical idle frame');
    check(staticIdle.mutations===idle.mutations,spec.name+' repeatedly wrote unchanged game screen attributes');
    await page.evaluate(()=>window.qaFastRaf=true);
    await page.waitForFunction(before=>window.qaBackClears>=before+25,staticIdle.backClears,{polling:20});
    const rapid=await sample('rapid idle');
    await page.evaluate(()=>window.qaFastRaf=false);
    check(rapid.backClears-staticIdle.backClears>=25,spec.name+' insufficient synthetic rapid frames');
    check(rapid.clears===staticIdle.clears&&rapid.copies===staticIdle.copies&&rapid.primitive===staticIdle.primitive,spec.name+' front painted unchanged rapid frames');
    check(rapid.mutations===staticIdle.mutations,spec.name+' rapid unchanged DOM mutation');
    check(JSON.stringify(await page.locator('.arcade-controls').boundingBox())===JSON.stringify(controls),spec.name+' stable controls layout changed');
    console.log(spec.name,'rapid identical rendered frames',rapid.backClears-staticIdle.backClears,'front copies',rapid.copies-staticIdle.copies,'DOM mutations',rapid.mutations-staticIdle.mutations);

    const fractional=await takeResize('same logical size',()=>page.evaluate(()=>{
      const s=document.querySelector('.arcade-screen'),box=s.getBoundingClientRect(),width=box.width,rounded=Math.round(width);
      s.style.height=box.height+'px';
      s.style.width=(rounded+(width===rounded?.125:0))+'px';
    }));
    checkResize('fractional resize',fractional);
    check(fractional.states.every(s=>JSON.stringify(s.backing)===JSON.stringify(idle.backing)&&s.writes===idle.writes),spec.name+' reset backing store despite unchanged rounded dimensions');
    await takeResize('clear fractional resize',()=>page.evaluate(()=>{const s=document.querySelector('.arcade-screen');s.style.width='';s.style.height='';}));

    checkResize('landscape',await takeResize('landscape',()=>page.setViewportSize(spec.landscape)));
    if(spec.heightChange)checkResize('dynamic height',await takeResize('dynamic height',()=>page.setViewportSize(spec.heightChange)));
    checkResize('portrait return',await takeResize('portrait return',()=>page.setViewportSize(spec.portrait)));

    await page.locator('[data-arcade-action=cpu]').click();
    await page.waitForFunction(()=>document.querySelector('.arcade-screen').dataset.phase==='fight');
    const beforeJump=await sample('before touch move');
    await page.evaluate(()=>window.qaPixelProbe=true);
    await page.locator('.arcade-controls [data-key=jump]').tap();
    await page.waitForFunction(()=>document.querySelector('[data-fighter="0"]').dataset.pose==='jump');
    await page.waitForFunction(start=>window.qaVisibleCopies>start,beforeJump.copies);
    const afterJump=await sample('after touch move');
    check(afterJump.clears===beforeJump.clears&&afterJump.primitive===beforeJump.primitive,spec.name+' touched fight painted front in multiple primitives');
    check(afterJump.copies>beforeJump.copies,spec.name+' touch did not present a changed frame');
    const paintMetrics=await page.evaluate(()=>({pixelReports:window.qaPixelReports,maxCopies:window.qaMaxFrameCopies}));
    check(paintMetrics.maxCopies===1,spec.name+' must present at most one whole frame per renderer callback');
    check(paintMetrics.pixelReports.length>=2&&paintMetrics.pixelReports.every(Boolean),spec.name+' whole-frame pixels differed from offscreen renderer');
    console.log(spec.name,'atomic front metrics',JSON.stringify(paintMetrics));
    await page.locator('[data-pause]').click();
    assert.equal(await page.locator('.arcade-screen.paused').count(),1);
    checkResize('paused fight in landscape',await takeResize('paused landscape',()=>page.setViewportSize(spec.landscape)),false);
    assert.equal(await page.locator('.arcade-screen.paused').count(),1);
    // If the snapshot itself fails, the fallback body must cover that transition.
    await page.evaluate(()=>window.qaFailCapture=true);
    const failure=await takeResize('snapshot failure',()=>page.setViewportSize(spec.portrait));
    const rejected=await page.evaluate(()=>window.qaCaptureFailures);
    check(rejected>0,spec.name+' failed to cover synthetic snapshot-failure path');
    const transitions=await page.evaluate(()=>window.qaFallbackTransitions);
    check(transitions.some(s=>s.fallback==='visible'&&s.front==='hidden'&&!s.spriteReady),spec.name+' fallback hidden or stale front visible at snapshot failure');
    check(failure.states.every(s=>visibleFrame(s)||(s.fallback==='visible'&&s.front==='hidden'&&!s.spriteReady)),spec.name+' failure exposed blank canvas with hidden fallback');
    check(visibleFrame(failure.settled),spec.name+' did not recover the sprite layer on next frame');
    console.log(spec.name,'snapshot failure visible fallback transitions',JSON.stringify(transitions));
    await page.evaluate(()=>{window.qaFailCapture=false;window.qaObserver.disconnect();window.qaMutationObserver.disconnect()});
    await page.locator('[data-pause]').click();
    assert.equal(await page.locator('.arcade-screen.paused').count(),0);
    if(spec.name==='mobile'){
      await page.locator('#coupleMobileGame .mobile-game-back').click();
      await page.locator('#coupleMobileGame').waitFor({state:'hidden'});
    }else{
      await page.locator('#close').click();
      await page.locator('#playDialog').waitFor({state:'hidden'});
    }
    // Reopening neither duplicates a canvas nor leaves a stale sprite layer.
    await open();
    assert.equal(await page.locator('.arcade-sprite-canvas').count(),1);
    check(errors.length===0,spec.name+' page errors '+JSON.stringify(errors));
    check(blocked.length===0,spec.name+' unexpected requests '+JSON.stringify(blocked));
    console.log(spec.name,'touch pause/resize/fallback/reopen checks complete');
  }finally{await context.close();}
}
// Full entry-point composition check: actual index, stylesheet and component bridge,
// entirely synthetic responses/art. A desktop Chrome compositor is not a phone GPU.
const compositionFiles=new Set(['index.html','space.css','motion.js','together.js','lake.svg','album-glass.js',
 'pair-page.js','personal-space.css','personal-space.js','arcade.js','arcade.css','arcade-engine.js','arcade-sprites.js',
 'mobile-games.js','mobile-games.css','couple-wheel.js','couple-wheel.css','match-three.js','match-three.css',
 'glass-extra-controls.js','glass-runtime.js','glass-sheet-presentation.js']);
const compositionCases=[
 [390,844,3,true,'mobile'],[844,390,2,true,'mobile'],[611,341,2,true,'mobile'],[764,540,2,true,'mobile'],
 [768,1024,2,true,'mobile'],[1024,768,2,true,'mobile'],[1024,560,2,true,'mobile'],
 [720,400,1,false,'dialog'],[1280,350,1,false,'dialog'],[1280,900,1,false,'dialog']
];
async function probeComposition(browser,[width,height,dpr,touch,kind]){
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:dpr,isMobile:touch,
  hasTouch:touch,reducedMotion:'no-preference',serviceWorkers:'block'});
 const unknown=[],errors=[];
 const qa={id:'qa-arcade-a',username:'fixture-a',displayName:'Synthetic A',name:'Synthetic A',gender:'male',
  role:'user',active:true,pageContext:'a'.repeat(43),pairAccess:{paired:true,kind:'legacy',pairId:'qa-pair'}};
 const state=()=>({me:qa,pair:'qa-pair',partner:{id:'qa-arcade-b',name:'Synthetic B',gender:'female',active:true},
  pairEligibility:'active',incoming:[],outgoing:null,canPair:true,enabled:false,otherEnabled:false,mutual:false,
  activityMutual:false,periodAccess:'setup',partnerOnline:false,moodNow:Date.now()});
 const mime=f=>f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html';
 const styleSHA=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'public','arcade.css'))).digest('hex').slice(0,12);
 const label=kind+' '+width+'x'+height+' DPR'+dpr;
 try{
  await context.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname,f=p==='/'?'index.html':p.slice(1),method=req.method();
   if(url.origin!==origin){unknown.push(url.origin);return route.abort();}
   if(method==='GET'&&compositionFiles.has(f))return route.fulfill({contentType:mime(f),body:fs.readFileSync(path.join(root,'public',f))});
   if(art.has(p)&&method==='GET')return route.fulfill({contentType:'image/svg+xml',body:art.get(p)});
   if(['/api/me','/api/profile'].includes(p)&&method==='GET')return route.fulfill({json:qa});
   if(p==='/api/state'&&method==='GET')return route.fulfill({json:{settings:{},photos:[],anniversaries:[]}});
   if(p==='/api/together'&&['GET','POST'].includes(method))return route.fulfill({json:state()});
   if(p==='/api/danmaku'&&method==='GET')return route.fulfill({json:{paired:false,messages:[],serverNow:Date.now()}});
   if(p==='/api/arcade/state'&&method==='GET')return route.fulfill({status:404,json:{error:'synthetic offline'}});
   if(p==='/api/match-three/current'&&method==='GET')return route.fulfill({json:{game:null}});
   if(p==='/api/match-three/leaderboard'&&method==='GET')return route.fulfill({json:{rows:[]}});
   if(['/api/register/available','/api/password-reset/available','/api/wechat-web-login/available'].includes(p)&&method==='GET')return route.fulfill({json:{enabled:false}});
   unknown.push(method+' '+p);return route.abort();
  });
  await context.routeWebSocket('**/*',s=>{unknown.push('websocket');return s.close();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/#play');await page.waitForFunction(()=>window.CoupleMobileGames&&!document.querySelector('#app').hidden);
  await page.locator('[data-play=arcade]').click();await page.waitForSelector('.arcade-screen.sprite-ready');
  const shell=kind==='mobile'?'#coupleMobileGame':'#playDialog';
  assert.equal(await page.locator(shell+'.arcade-dialog').isVisible(),true,label+' wrong entry');
  assert.equal(await page.locator('link[data-arcade-style]').getAttribute('href'),'/arcade.css?v='+styleSHA,label+' stale stylesheet URL');
  const read=()=>page.evaluate(shell=>{
   const r=document.querySelector(shell),s=r.querySelector('#playStage,.mobile-game-stage'),screen=r.querySelector('.arcade-screen'),css=n=>getComputedStyle(n);
   const rect=n=>{const b=n.getBoundingClientRect();return [b.x,b.y,b.width,b.height]};
   return {root:{background:css(r).backgroundColor,image:css(r).backgroundImage,filter:css(r).backdropFilter,overflow:css(r).overflow,
     transform:css(r).transform,opacity:css(r).opacity,scroll:r.scrollTop,client:r.clientHeight,total:r.scrollHeight,box:rect(r)},
    stage:{overflow:css(s).overflow,scroll:s.scrollTop,client:s.clientHeight,total:s.scrollHeight,box:rect(s)},
    screen:{paint:css(screen).contain,clip:css(screen).overflow,container:css(screen).containerType,box:rect(screen)},
    artZ:css(r.querySelector('.arcade-backdrop')).zIndex,canvasZ:css(r.querySelector('.arcade-sprite-canvas')).zIndex,
    hudZ:css(r.querySelector('.arcade-hud')).zIndex,fxZ:css(r.querySelector('.arcade-effects')).zIndex,
    overlay:{z:css(r.querySelector('.arcade-start')).zIndex,blur:css(r.querySelector('.arcade-start>div')).backdropFilter},
    actorFilter:css(r.querySelector('.arcade-fighter')).filter,shadowFilter:css(r.querySelector('.arcade-shadow')).filter,
    inputs:{isolate:css(r.querySelector('.arcade-inputs')).isolation,box:rect(r.querySelector('.arcade-inputs'))},
    controlColor:css(r.querySelector('.arcade-controls')).backgroundColor,
    bar:r.querySelector('.mobile-game-bar')?{filter:css(r.querySelector('.mobile-game-bar')).backdropFilter,background:css(r.querySelector('.mobile-game-bar')).backgroundColor}:null};
  },shell);
  let v=await read();
  assert.equal(v.overlay.blur,'none',label+' menu blur still composited');assert.equal(v.overlay.z,'8');assert.equal(v.hudZ,'5');
  assert.equal(v.fxZ,'3');assert.equal(v.artZ,'0');assert.equal(v.canvasZ,'2');assert.equal(v.screen.paint,'paint');
  assert.equal(v.screen.clip,'hidden');assert.equal(v.screen.container,'inline-size');assert.equal(v.actorFilter,'none');assert.equal(v.shadowFilter,'none');
  assert.equal(v.inputs.isolate,'isolate');assert.match(v.controlColor,/^rgb\(/);
  if(kind==='mobile'){assert.equal(v.root.overflow,'auto');assert.equal(v.bar.filter,'none');assert.match(v.bar.background,/^rgb\(/);}
  else {assert.equal(v.root.overflow,'visible');assert.equal(v.root.image,'none');assert.equal(v.root.background,'rgb(255, 240, 237)');
   assert.equal(v.stage.overflow,'auto');assert.ok(v.root.total<=v.root.client+1,label+' modal outer still scrolling');}
  const cpu=page.locator('[data-arcade-action=cpu]');await cpu.click();
  await page.waitForFunction(()=>document.querySelector('.arcade-screen')?.dataset.phase==='fight');
  await page.waitForTimeout(180);v=await read();
  assert.equal(v.root.transform,'none');assert.equal(v.root.opacity,'1');
  assert.equal(v.screen.box[0],v.inputs.box[0]);assert.equal(v.screen.box[2],v.inputs.box[2]);
  assert.ok(v.screen.box[1]+v.screen.box[3]<=v.inputs.box[1]+.5,label+' game/controls overlap');
  // Keyboard focus remains visible within the new inner scrollport.
  await page.keyboard.press('Tab');await page.locator('.arcade-screen').focus();
  const focus=await page.locator('.arcade-screen').evaluate(n=>{const c=getComputedStyle(n);return{active:document.activeElement===n,style:c.outlineStyle,outline:c.outlineWidth,offset:Number.parseFloat(c.outlineOffset)}});
  assert.equal(focus.active,true);assert.equal(focus.style,'solid');assert.ok(parseFloat(focus.outline)>=2);
  if(kind==='dialog')assert.ok(focus.offset<0,label+' focus ring clipped outside inner scrollport');
  // A real mouse wheel or touch swipe crosses the new scroll owner when height is tight.
  const scrollSelector=kind==='mobile'?shell:'#playDialog #playStage';
  const scroll=page.locator(scrollSelector);
  await scroll.evaluate(n=>n.scrollTop=0);
  const canScroll=await scroll.evaluate(n=>n.scrollHeight>n.clientHeight+1);
  if(canScroll){
    const r=await scroll.boundingBox(),x=r.x+r.width*.76,y=Math.min(height-26,r.y+r.height-28);
    if(touch){
      const cdp=await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      for(let i=1;i<=5;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*18}]});await page.waitForTimeout(20);}
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
    }else {await page.mouse.move(x,y);await page.mouse.wheel(0,180);}
    await page.waitForFunction(sel=>document.querySelector(sel).scrollTop>0,scrollSelector);
  }
  const keys=page.locator('.arcade-controls button[data-key]');assert.equal(await keys.count(),9);
  for(let i=0;i<9;i++){
   const key=keys.nth(i);await key.scrollIntoViewIfNeeded();
   assert.ok(await key.evaluate(n=>{const r=n.getBoundingClientRect();return r.width>0&&r.height>0&&n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),label+' unclickable control '+i);
  }
  for(const k of ['left','jump','kiss']){
   const button=page.locator('.arcade-controls button[data-key="'+k+'"]');if(touch)await button.tap();else await button.click();
  }
  // Sample the synthetic arena's lower-right floor in stable-sized tall views;
  // the dark tiled layer must not be covered by the flat pale parent surface.
  const point=await page.locator('.arcade-screen').evaluate(n=>{const r=n.getBoundingClientRect();return r.bottom>innerHeight||r.top<0||r.width/r.height>2.25?null:{x:Math.floor(r.x+r.width*.84),y:Math.floor(r.y+r.height*.94)}});
  if(point){const png=await page.screenshot({scale:'css',animations:'allow'});const pix=await page.evaluate(async({png,point})=>{
    const img=new Image();img.src='data:image/png;base64,'+png;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return [...ctx.getImageData(point.x,point.y,1,1).data];
   },{png:png.toString('base64'),point});assert.ok(pix[0]+pix[1]+pix[2]<585,label+' lower-right floor covered by pale layer '+pix);}
  const closer=page.locator(kind==='mobile'?shell+' .mobile-game-back':shell+' [data-close-dialog]');
  assert.ok(await closer.evaluate(n=>{const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),label+' close hit area lost');
  if(width%2===0&&height>=560)await page.keyboard.press('Escape');else await closer.click();
  await page.locator(shell).waitFor({state:'hidden'});assert.equal(await page.locator(shell+'.arcade-dialog').count(),0);
  if(width===390||width===1024&&height===768){
    const matchShell=width===390?'#coupleMobileGame':'#playDialog';
    await page.locator('[data-play=match]').click();await page.waitForSelector(matchShell+' .match3');
    assert.equal(await page.locator(matchShell+'.arcade-dialog').count(),0,label+' leaked arcade style to match3');
    const other=await page.locator(matchShell).evaluate(n=>({overflow:getComputedStyle(n).overflow,bar:n.querySelector('.mobile-game-bar')?getComputedStyle(n.querySelector('.mobile-game-bar')).backdropFilter:null}));
    if(matchShell==='#coupleMobileGame')assert.notEqual(other.bar,'none');else assert.notEqual(other.overflow,'visible');
  }
  assert.deepEqual(unknown,[],label+' unapproved network');assert.deepEqual(errors,[],label+' page errors');
  console.log('PASS arcade composition',label,JSON.stringify({scroll:canScroll,layer:[v.artZ,v.canvasZ,v.fxZ,v.hudZ,v.overlay.z],root:v.root.overflow,stage:v.stage.overflow,keys:9,syntheticFloor:!!point}));
 }finally{await context.close();}
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{for(const spec of variants)await probe(browser,spec);for(const spec of compositionCases)await probeComposition(browser,spec);}
  finally{await browser.close();}
  assert.deepEqual(failures,[],'Arcade resize regression: '+failures.join('\n'));
  console.log('PASS mobile and tablet resize: no transparent frames while sprites hide the fallback; DPR/controls/reopen intact.');
})().catch(error=>{console.error(error);process.exitCode=1;});
