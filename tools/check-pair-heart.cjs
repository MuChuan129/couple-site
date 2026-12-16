'use strict';

// Browser contract using actual local public static files, never live identities or APIs.
// --candidate: assemble in memory. --baseline-short-heart: historical narrow SVG.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {createHash}=require('node:crypto');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const createTogether=require('../together');
const origin='http://localhost:3010';
const publicFiles=new Map([['/','index.html'],['/space.css','space.css'],['/motion.js','motion.js'],['/together.js','together.js'],['/lake.svg','lake.svg'],['/album-glass.js','album-glass.js']]);
const assets=new Map(),candidate=process.argv.includes('--candidate');
const colorCandidate=process.argv.includes('--color-candidate');
const wideRail=!process.argv.includes('--baseline-short-heart');
const retrigger=!process.argv.includes('--baseline-success-only');
const mergedHeart=!process.argv.includes('--baseline-electrical');
let arrowMode=false,paletteMode=false;
const actualPixels=!process.argv.includes('--no-pixels');
const hashes={};
const digest=b=>createHash('sha256').update(b).digest('hex');
const expected=Object.fromEntries(['index','css','together','bundle'].map(key=>[key,process.argv.find(a=>a.startsWith('--expect-'+key+'='))?.split('=')[1]]));
const cases=[
  {width:320,height:568,touch:true,theme:'happy'},
  {width:320,height:568,touch:true,admin:true,theme:'late'},
  {width:390,height:740,touch:true,theme:'late'},
  {width:667,height:375,touch:true,theme:'happy'},
  {width:1920,height:850,touch:false,dpr:1.25,theme:'happy'},
  {width:1280,height:850,touch:false,dpr:1.25,theme:'late'},
  {width:1280,height:420,touch:false,theme:'happy'},
  {width:320,height:568,touch:true,theme:'late',reduced:true},
  {width:390,height:740,touch:true,theme:'happy',forced:true},
  {width:1280,height:850,touch:false,theme:'happy',reduced:true},
];
const deferred=()=>{let release;const wait=new Promise(r=>{release=r});return {wait,release}};
const users=[
  {id:'qa-female',username:'river-user',displayName:'合成银河昵称',gender:'female',role:'member',active:true},
  {id:'qa-male',username:'harbor-user',displayName:'合成港湾昵称',gender:'male',role:'member',active:true}
];

async function loadStatic(){
  let staged=null;
  if(candidate){
    const build=await import(pathToFileURL(path.join(__dirname,'../frontend-react/build-pair-link.mjs')).href);
    staged=await build.assemblePairAssets();
  }
  for(const [url,file] of publicFiles){
    const key={'/':'index','/space.css':'css','/together.js':'together','/album-glass.js':'bundle'}[url];
    const type=file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':'text/javascript';
    let body,headers={};
    if(staged){
      body=staged[{'/':'html','/space.css':'css','/together.js':'together'}[url]]||fs.readFileSync(path.join(__dirname,'../public',file));
    }else{
      const res=await fetch(origin+url,{redirect:'error',signal:AbortSignal.timeout(9500)});
      assert.equal(res.status,200,'Only the exact public local asset '+url+' can be requested');
      body=Buffer.from(await res.arrayBuffer());
      headers=Object.fromEntries([...res.headers].filter(([key])=>/^(content-security-policy|x-content-type-options|referrer-policy|cross-origin-(embedder|opener|resource)-policy)$/.test(key)));
      assert.ok((res.headers.get('content-type')||'').includes(type.replace('text/javascript','javascript')));
    }
    if(colorCandidate&&(url==='/'||url==='/together.js'))body=fs.readFileSync(path.join(__dirname,'../frontend-react/dist-space-glass',url==='/'?'check-color-pair-html.html':'check-color-pair-together.js'));
    if(url==='/')arrowMode=/data-pair-heartbeat-closure d="[^"]*Z\s*M/.test(body.toString());
    if(url==='/together.js')paletteMode=body.includes('data-pair-pulse-tone');
    if(key){
      const hash=hashes[key]=digest(body);
      if(expected[key])assert.equal(hash,expected[key],'Exact '+(candidate?'candidate':'HTTP release')+ ' for '+url);
    }
    assets.set(url,{body,headers:{...headers,'content-type':type+'; charset=utf-8'}});
  }
  console.log('Exact '+(colorCandidate?'color candidate mixed with verified public statics':candidate?'isolated local source assembly':'actual HTTP')+' files:',JSON.stringify(hashes));
}

function pairFixture(paired){
  const db=new DatabaseSync(':memory:'),start=Date.now();
  let t=start;
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,active INTEGER,gender TEXT)');
  const insert=db.prepare('INSERT INTO users VALUES(?,?,?,?,?)');
  for(const user of users)insert.run(user.id,user.username,user.displayName,1,user.gender);
  const app=createTogether(db,doWork=>{
    db.exec('BEGIN');
    try { const output=doWork();db.exec('COMMIT');return output; }
    catch(e){db.exec('ROLLBACK');throw e;}
  },{clock:()=>t});
  const patch=(member,action,args={})=>app(member.id,{pair:app(member.id).pair,action,...args});
  if(paired){
    patch(users[0],'invite',{username:users[1].username});
    patch(users[1],'accept',{username:users[0].username});
  }
  return {db,app,patch,tick:amount=>{t+=amount}};
}
async function browserPage(browser,cfg,paired,user,fixture){
  const page=await browser.newPage({viewport:{width:cfg.width,height:cfg.height},deviceScaleFactor:cfg.dpr??1,isMobile:cfg.touch,hasTouch:cfg.touch,
    reducedMotion:cfg.reduced?'reduce':'no-preference',forcedColors:cfg.forced?'active':'none',serviceWorkers:'block'});
  page.setDefaultTimeout(7500);
  const controls={block:[],errors:[],posts:[],denyNext:null,busy:null,heldTake:null};
  const sessionPulse=assets.get('/together.js').body.includes('expectedUserId');
  const snapshot=body=>{
    const view=fixture.app(user.id,body),person=users.find(x=>x.username===view.partner?.username);
    return {...view,me:{...view.me,id:user.id},partner:view.partner?{...view.partner,id:person?.id}:null};
  };
  page.on('pageerror',e=>controls.errors.push(e.message));
  await page.addInitScript(()=>{
    const notices=window.__qaPokeEvents=[],groups=window.__qaPokeGroups=[];
    addEventListener('DOMContentLoaded',()=>{
      const app=document.getElementById('app');
      app.addEventListener('couple:poke-pulse',e=>notices.push({
        timestamp:Date.now(),target:e.target?.id,detail:e.detail==null?null:Object.keys(e.detail)
      }));
      app.addEventListener('couple:poke-pulse',()=>queueMicrotask(()=>{
        const g=app.querySelector('[data-pair-pulse-effect]');
        if(g)groups.push({paths:g.querySelectorAll('path').length,particles:g.querySelectorAll('circle').length,
          hidden:g.getAttribute('aria-hidden'),pointer:getComputedStyle(g).pointerEvents,animations:g.getAnimations({subtree:true}).length,
          tone:g.dataset.pairPulseTone??null,rail:g.ownerSVGElement.viewBox.baseVal.width,
          strokes:[...g.querySelectorAll('path')].map(el=>getComputedStyle(el).stroke),
          specks:[...g.querySelectorAll('circle[data-pair-pulse-particle]')].map(el=>{const t=el.getAnimations()[0].effect.getTiming(),style=getComputedStyle(el);return [el.dataset.pairPulseParticle,style.fill,style.stroke,t.duration,t.delay]}),
          ink:getComputedStyle(g.querySelector('circle')).fill});
      }));
    },{once:true});
  });
  await page.context().routeWebSocket('**/*',socket=>{controls.block.push('socket');return socket.close();});
  await page.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),p=u.pathname,method=req.method();
    const result=(json,status=200)=>route.fulfill({status,json});
    if(u.origin!==origin){controls.block.push(u.origin);return route.abort();}
    if(method==='GET'&&assets.has(p))return route.fulfill(assets.get(p));
    if(method==='GET'&&['/api/profile','/api/me'].includes(p))return result(user);
    if(method==='GET'&&p==='/api/state')return result({settings:{},photos:[],anniversaries:[]});
    if(method==='GET'&&p==='/api/danmaku')return result({paired,scope:paired?fixture.app(user.id).pair:null,
      serverNow:Date.now(),messages:[],permanent:null});
    if(method==='GET'&&p==='/api/together')return result(snapshot());
    if(method==='GET'&&['/api/login-background','/api/site-logo'].includes(p))return result({error:'合成素材未设置'},404);
    if(method==='GET'&&p==='/favicon.ico')return route.fulfill({status:204});
    if(method==='POST'&&p==='/api/together'){
      const body=req.postDataJSON(),action=body?.action;
      const allowed=action==='pulse'&&sessionPulse?['action','expectedUserId','pair']:action==='poke'||action==='pulse'?['action','pair']:action==='takePoke'?['action','id','pair']:null;
      if(!allowed||body.pair!==fixture.app(user.id).pair||(action==='pulse'&&sessionPulse&&body.expectedUserId!==user.id)||JSON.stringify(Object.keys(body).sort())!==JSON.stringify(allowed)){
        controls.block.push('unexpected synthetic mutation: '+action);return route.abort();
      }
      controls.posts.push(body);
      if(action==='poke'&&controls.busy)await controls.busy.wait;
      if(action==='takePoke'&&controls.heldTake)await controls.heldTake.wait;
      if(action==='poke'&&controls.denyNext){
        const deny=controls.denyNext;controls.denyNext=null;
        return result({error:deny.error??'只用于合成失败的响应'},deny.status??deny);
      }
      try{return result(snapshot(body));}
      catch(e){controls.errors.push(e.message);return result({error:'合成配对请求失败'},500);}
    }
    controls.block.push(method+' '+p);
    return route.abort();
  });
  await page.clock.install();
  return {page,controls,close:async()=>{
    controls.busy?.release();controls.heldTake?.release();await page.close();
    assert.deepEqual(controls.block,[]);assert.deepEqual(controls.errors,[]);
  }};
}

const pulse=f=>f.page.evaluate(()=>window.__qaPokeEvents);
const outgoing=f=>f.controls.posts.filter(e=>e.action==='poke');
const incoming=f=>f.controls.posts.filter(e=>e.action==='takePoke');
const peer=f=>f.page.locator('#partnerIdentity');
const sender=f=>f.page.locator('#pairPokeFloatText');
const receive=f=>f.page.locator('#pairNudgeText');
const bond=f=>f.page.locator('#spacePairBond');
const safeWait=(page,test,arg)=>page.waitForFunction(test,arg);
const open=async(f,theme)=>{
  const response=await f.page.goto(origin+'/',{waitUntil:'domcontentloaded'});assert.equal(response.status(),200);
  await f.page.locator('#app').waitFor();
  if(theme)await safeWait(f.page,theme=>document.getElementById('spaceHeader').dataset.moodTheme===theme,theme);
};
async function checkHeartGeometry(f,cfg,shown){
  if(!shown){assert.ok(await bond(f).isHidden());return;}
  await bond(f).waitFor();
  assert.equal(await bond(f).getAttribute('aria-hidden'),'true');
  const line=bond(f).locator('svg[data-pair-heartbeat]');
  assert.equal(await line.count(),1);
  const shape=line.locator('[data-pair-heartbeat-track]');
  assert.equal(await shape.count(),1);
  const draw=await shape.evaluate(el=>{
    const r=el.getBoundingClientRect(),s=getComputedStyle(el),wrap=el.closest('#spacePairBond'),
      left=document.querySelector('#accountIdentityToggle').getBoundingClientRect(),
      right=document.querySelector('#partnerIdentity').getBoundingClientRect();
    return {left:left.right,right:right.left,top:r.top,bottom:r.bottom,x1:r.left,x2:r.right,width:r.width,
      pointer:getComputedStyle(wrap).pointerEvents,stroke:s.stroke,ink:s.strokeOpacity,pathLength:el.getTotalLength(),view:[innerWidth,innerHeight],
      focusable:wrap.querySelectorAll('button,a,[tabindex]:not([tabindex="-1"])').length};
  });
  assert.ok(draw.width>=5&&draw.x1>=draw.left-1&&draw.x2<=draw.right+1&&draw.top>=0&&draw.bottom<=cfg.height+1,
    'Pulse drawing must fit between the real surrounding controls: '+JSON.stringify(draw));
  assert.equal(draw.pointer,'none');assert.equal(draw.focusable,0);
  const pinched=retrigger&&cfg.width<=360;
  assert.ok(draw.pathLength>=(pinched?9:20)&&draw.stroke!=='none'&&Number(draw.ink)>.5&&(!pinched||draw.bottom-draw.top>=(mergedHeart?2.2:4.9)),
    'Paint a real visible ECG stroke, including its recognizable center in the narrowest view: '+JSON.stringify(draw));
  console.log('PASS heartbeat geometry',cfg.width,cfg.height,cfg.theme||'neutral',JSON.stringify(draw));
}


async function pulseClip(f){
  return f.page.locator('#spacePairBond > svg[data-pair-heartbeat]').evaluate(el=>{
    const r=el.getBoundingClientRect();
    const left=document.querySelector('#accountIdentityToggle .identity-label').getBoundingClientRect().right;
    const right=document.querySelector('#partnerIdentity #accountPeer').getBoundingClientRect().left;
    const x=Math.max(0,Math.floor(r.left));
    const clip={x,y:Math.max(0,Math.floor(r.top)),width:Math.ceil(r.right)-x,
      height:Math.ceil(r.bottom)-Math.floor(r.top)};
    return {...clip,rail:[r.left,r.top,r.width,r.height],textGuard:[left,right]};
  });
}
async function grabPulseFrame(f,clip){
  const {x,y,width,height}=clip;
  return (await f.page.screenshot({clip:{x,y,width,height},scale:'device',animations:'allow',timeout:12000})).toString('base64');
}
async function differenceInActualPixels(f,quietShots,shots,clip){
  return f.page.evaluate(async ({quietShots,shots,clip})=>{
    const read=async b=>{
      const img=new Image();img.src='data:image/png;base64,'+b;await img.decode();
      const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
      const c=canvas.getContext('2d',{willReadFrequently:true});c.drawImage(img,0,0);
      return {width:canvas.width,height:canvas.height,data:c.getImageData(0,0,canvas.width,canvas.height).data};
    };
    const lines=[],decoded=await Promise.all(shots.map(read)),quiet=await Promise.all(quietShots.map(read));
    for(let k=0;k<decoded.length;k++){
      const a=decoded[k],ref=quiet[k];
      if(a.width!==ref.width||a.height!==ref.height)throw Error('Clip dimensions changed');
      let strong=0,count=0,weight=0,weightedX=0,xMin=Infinity,xMax=-Infinity,max=0,light=0,spill=0,ambient=0;
      for(let j=0;j<a.data.length;j+=4){
        const x=j/4%a.width,y=Math.floor(j/4/a.width);
        if(x===0||x===a.width-1||y<1||y>=a.height-1)continue;
        const [r,g,b]=[a.data[j]-ref.data[j],a.data[j+1]-ref.data[j+1],a.data[j+2]-ref.data[j+2]];
        const d=Math.abs(r)+Math.abs(g)+Math.abs(b);
        max=Math.max(max,d);
        const gain=r*.2126+g*.7152+b*.0722;
        if(d>=42&&gain<=16)ambient++;
        if(d>=42){
          count++;
          xMin=Math.min(xMin,x);xMax=Math.max(xMax,x);
          weight+=d;weightedX+=d*x;
          if(d>=75)strong++;
          if(gain>16)light++;
          const realX=clip.x+(x+.5)*clip.width/a.width;
          if(realX<clip.textGuard[0]-.7||realX>clip.textGuard[1]+.7)spill++;
        }
      }
      lines.push({width:a.width,height:a.height,count,strong,light,centroid:weight?weightedX/weight:null,
        left:count?xMin:null,right:count?xMax:null,max,spill,ambient});
    }
    return lines;
  },{quietShots,shots,clip});
}
async function checkMotionScreens(f,cfg,reference){
  const effect=f.page.locator('#spacePairBond [data-pair-pulse-effect]');
  const {clip}=reference;
  if(cfg.reduced||cfg.forced)return;
  await effect.waitFor({state:'attached'});
  // Freeze only this entirely synthetic page's timers. Moving real animations
  // to measured fractions keeps screenshots repeatable under machine load.
  const now=await f.page.evaluate(()=>Date.now());
  await f.page.clock.pauseAt(new Date(now+105));
  const frames=[],quietFrames=[];
  const narrow=clip.rail[2]<=16;
  const phases=narrow?[.18,.43,.66]:[.21,.49,.75];
  try{
    const info=await effect.evaluate(g=>{
      const a=g.getAnimations({subtree:true});
      const clock=a.find(x=>x.effect.target.matches('path'));
      window.__qaFrozenPairFloats=[...document.querySelector('#pairPokeFloat').getAnimations({subtree:true})];
      for(const v of window.__qaFrozenPairFloats)v.pause();
      for(const v of a){v.pause();v.currentTime=0;}
      const colors=[...g.querySelectorAll('path')].map(path=>getComputedStyle(path).stroke);
      return {duration:clock.effect.getTiming().duration,count:a.length,colors,tone:g.dataset.pairPulseTone};
    });
    await f.page.clock.runFor(34);
    if(paletteMode)assert.deepEqual(info.colors,approvedTones[info.tone][cfg.theme==='late'?'dark':'light'].slice(0,2).map(rgbHex));
    else if(retrigger)assert.deepEqual(info.colors,[cfg.theme==='late'?'rgb(255, 139, 176)':'rgb(187, 57, 95)','rgb(255, 244, 218)'],'Use the approved warm core and the correct bright/dark theme tint');
    for(const fraction of phases){
      await effect.evaluate((g,{fraction,duration})=>{
        for(const a of g.getAnimations({subtree:true}))a.currentTime=duration*fraction;
      },{fraction,duration:info.duration});
      await f.page.clock.runFor(34);
      const edges=await effect.evaluate(g=>[...g.children].map(el=>{
        const r=el.getBoundingClientRect(),stroke=parseFloat(getComputedStyle(el).strokeWidth)||0;
        return [r.left-stroke/2,r.right+stroke/2];
      }));
      assert.ok(edges.every(([l,r])=>l>=clip.textGuard[0]-.7&&r<=clip.textGuard[1]+.7),
        'Neither its actual stroke nor any moving spark reaches either name box: '+JSON.stringify({edges,clip}));
      frames.push(await grabPulseFrame(f,clip));
      // Same phase, same frozen UI, but only this synthetic decorative group is invisible.
      // This removes hover/reveal blur without masking a genuine disappearance in the visible sample.
      const saved=await effect.evaluate(g=>{
        const keep=[g.style.getPropertyValue('visibility'),g.style.getPropertyPriority('visibility')];
        g.style.setProperty('visibility','hidden','important');return keep;
      });
      try{quietFrames.push(await grabPulseFrame(f,clip));}
      finally{await effect.evaluate((g,[value,priority])=>value?g.style.setProperty('visibility',value,priority):g.style.removeProperty('visibility'),saved);}
    }
  }finally{
    await f.page.evaluate(()=>{
      for(const a of window.__qaFrozenPairFloats||[])a.play();
      window.__qaFrozenPairFloats=[];
    });
    await f.page.clock.resume();
  }
  const raster=await differenceInActualPixels(f,quietFrames,frames,clip);
  if(reference.silhouette){
    const shapes=await imageShapeWitness(f,reference.silhouette,frames);
    assert.ok(shapes.every(row=>Object.values(row).every(v=>v>=18)),
      'During every visible pulse the full single heart and end waves remain painted: '+JSON.stringify(shapes));
  }
  // The late tail on a 14px track is a small warm/rose glint. In a light
  // theme it can be visibly more saturated without being more luminous.
  const visible=narrow ? raster.slice(0,2).every(x=>x.count>=4&&x.strong>=1)&&
    raster[0].light+raster[1].light>=2&&raster[2].count>=1&&raster[2].max>=65 :
    raster.every(x=>x.count>=4&&x.strong>=2&&x.light>=2);
  assert.ok(visible,'The actual published pixels paint a progressing visible accent, including a tiny tail in the 14px slot: '+JSON.stringify(raster));
  // A few bright pixels on the right can dominate the centroid at 320px.
  // The directly observed retreat of the changed-light left edge is more
  // stable there, while the true mid/large raster keeps its centroid test.
  const advances=narrow ? raster[1].left>=raster[0].left-1&&raster[2].left>=raster[1].left+1&&raster[2].left>=raster[0].left+2 :
    raster[1].centroid>raster[0].centroid+1.1&&raster[2].centroid>raster[1].centroid+1.1;
  assert.ok(advances,'Visible energy travels from left to right in the actual rendered frames: '+JSON.stringify(raster));
  console.log('PASS actual PNG heartbeat raster',cfg.width,JSON.stringify(phases),JSON.stringify(raster));
}

async function assessVisualPulse(f,cfg){
  const quiet=cfg.reduced||cfg.forced;
  const effect=f.page.locator('#spacePairBond [data-pair-pulse-effect]');
  const data=await f.page.evaluate(()=>window.__qaPokeGroups.at(-1));
  assert.ok(data&&data.hidden==='true'&&data.pointer==='none','An actual success paints one noninteractive, presentational SVG group');
  if(quiet){
    assert.equal(data.tone,null);
    assert.deepEqual([data.paths,data.particles,data.animations],[0,1,0],'Reduced and forced colors only show a single fixed feedback dot');
  }else{
    if(paletteMode)paletteCheck(data,cfg);else assert.deepEqual([data.paths,data.particles,data.animations],[2,5,7]);
    const scene=await effect.evaluate(async g=>{
      const moving=g.querySelector('path'),a=moving.getAnimations()[0];
      if(!a)return null;
      const time=a.currentTime,period=a.effect.getTiming().duration;
      a.pause();await a.ready;
      const states=[];
      for(const q of [.24,.5,.76]){
        a.currentTime=period*q;
        await new Promise(requestAnimationFrame);
        const s=getComputedStyle(moving);
        states.push({dash:parseFloat(s.strokeDashoffset),alpha:Number(s.opacity),stroke:s.stroke});
      }
      a.currentTime=time;a.play();
      return states;
    });
    assert.ok(scene?.length===3&&scene[0].dash>scene[1].dash+2&&scene[1].dash>scene[2].dash+2&&
      scene.every(s=>s.alpha>0&&s.stroke!=='none'),'Real rendered dash moves visibly along ECG path: '+JSON.stringify(scene));
  }
  await f.page.clock.fastForward(1200);
  await effect.waitFor({state:'detached'});
  console.log('PASS actual heartbeat paint and prompt cleanup',cfg.width,cfg.height,
    quiet?'fixed high-contrast/quiet dot':'moving highlight and sparks',JSON.stringify(data));
}

function modeAction(f,c,variant){
  if(variant==='keyboard')return peer(f).press('Enter');
  if(c.touch)return peer(f).tap();
  return peer(f).click();
}

async function checkTranslucentIdentity(f,cfg){
  if(cfg.reduced||cfg.forced)return;
  // Hold a short viewport so the outer and inner menu both genuinely scroll.
  await f.page.setViewportSize({width:cfg.width,height:cfg.width<=740?410:420});
  const toggle=f.page.locator('#accountIdentityToggle'),details=f.page.locator('#accountIdentity'),
    panel=details.locator('.identity-panel'),profile=panel.locator('#profileEntry');
  const focusAnchor=f.page.locator('.space-nav a[href="#overview"]');
  const drawColors=()=>f.page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const c=canvas.getContext('2d');
    return ['accountIdentityToggle','partnerIdentity'].map(id=>{
      const el=document.getElementById(id),s=getComputedStyle(el);
      c.clearRect(0,0,1,1);c.fillStyle=s.backgroundColor;c.fillRect(0,0,1,1);
      return {id,color:s.backgroundColor,pixel:[...c.getImageData(0,0,1,1).data],image:s.backgroundImage};
    });
  });
  const translucent=rows=>{
    assert.ok(rows.every(r=>r.pixel[3]>12&&r.pixel[3]<160&&r.image==='none'),
      'Both real card backgrounds remain translucent, with no opaque gradient plate: '+JSON.stringify(rows));
    return rows.map(r=>r.pixel[3]);
  };
  await f.page.mouse.move(cfg.width-2,235);
  await focusAnchor.focus();
  const idle=translucent(await drawColors());
  assert.ok(Math.abs(idle[0]-idle[1])<=1,'The quiet pair cards share the same tint: '+JSON.stringify(idle));
  let hover=null;
  if(!cfg.touch){
    await toggle.hover();
    await panel.locator('#accountMoodChoiceZone').waitFor();
    assert.equal(await details.getAttribute('data-identity-mode'),'hover');
    assert.ok(await focusAnchor.evaluate(el=>el===document.activeElement),'The real hover shelf must not steal focus');
    hover=translucent(await drawColors());
    assert.ok(hover[0]>idle[0]+4,'Part of the glass tint increases on actual mouse hover, never reaching opaque');
    // From a hover-open surface, a real click pins the same details.
    // Keyboard Enter on an already-open hover surface intentionally closes it.
    await toggle.click();
  }else await toggle.tap();
  await safeWait(f.page,()=>document.querySelector('#accountIdentity .identity-panel').dataset.phase==='open');
  assert.equal(await details.getAttribute('data-identity-mode'),'pinned');
  const opened=translucent(await drawColors());
  assert.ok(opened[0]>idle[0]+4,'Opening the real card uses a visible but translucent stronger tint');
  const geom=()=>panel.evaluate(el=>{
    const inner=el.querySelector('.identity-mood-groups'),a=el.getBoundingClientRect(),b=inner.getBoundingClientRect();
    return {outer:{top:a.top,bottom:a.bottom,left:a.left,right:a.right,y:el.scrollTop,room:el.scrollHeight-el.clientHeight},
      inner:{top:b.top,bottom:b.bottom,left:b.left,right:b.right,y:inner.scrollTop,room:inner.scrollHeight-inner.clientHeight},
      pageY:scrollY};
  });
  const before=await geom();
  assert.ok(before.outer.room>25&&before.inner.room>25,'Both real menu levels must be independently scrollable in a short screen: '+JSON.stringify(before));
  await f.page.mouse.move((before.inner.left+before.inner.right)/2,Math.max(before.outer.top+6,before.inner.top+12));
  await f.page.mouse.wheel(0,55);
  await safeWait(f.page,()=>document.querySelector('.identity-mood-groups').scrollTop>8);
  const inside=await geom();
  assert.equal(inside.outer.y,before.outer.y,'Scrolling choices cannot carry the native panel along');
  assert.equal(inside.pageY,before.pageY);
  await f.page.mouse.move(before.outer.right-5,before.outer.top+18);
  await f.page.mouse.wheel(0,80);
  await safeWait(f.page,()=>document.querySelector('#accountIdentity .identity-panel').scrollTop>8);
  const outside=await geom();
  assert.equal(outside.inner.y,inside.inner.y,'Outer scrolling cannot drag the nested choice list');
  assert.equal(outside.pageY,before.pageY);
  await profile.focus();
  assert.ok(await profile.evaluate(el=>document.activeElement===el));
  await f.page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  assert.ok(await toggle.evaluate(el=>document.activeElement===el),'Closing reuses the genuine original focus target');
  if(!cfg.touch){
    await f.page.mouse.move(cfg.width-2,235);
    await toggle.press('Enter');
    await safeWait(f.page,()=>document.querySelector('#accountIdentity .identity-panel').dataset.phase==='open');
    assert.equal(await details.getAttribute('data-identity-mode'),'pinned');
    await f.page.keyboard.press('Escape');
    await panel.waitFor({state:'hidden'});
  }
  console.log('PASS matched translucent surfaces, same original focus, separately scrolling panel and choices at',cfg.width,JSON.stringify({idle,hover,opened,scroll:outside}));
}




async function imageShapeWitness(f,reference,frames){
  const {clip,clean,points}=reference;
  return f.page.evaluate(async ({clip,clean,points,frames})=>{
    async function rgba(b){
      const img=new Image();img.src='data:image/png;base64,'+b;await img.decode();
      const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);
      return {data:ctx.getImageData(0,0,canvas.width,canvas.height).data,w:canvas.width,h:canvas.height};
    }
    const under=await rgba(clean),checks=[];
    for(const frame of frames){
      const im=await rgba(frame),dx=im.w/clip.width,dy=im.h/clip.height;
      if(im.w!==under.w||im.h!==under.h)throw Error('Heart crop changed');
      const hits={};
      for(const [point,p] of Object.entries(points)){
        const x=(p.x-clip.x)*dx,y=(p.y-clip.y)*dy,r=Math.max(1,Math.round(.85*Math.max(dx,dy)));
        let max=0;
        for(let u=Math.max(0,Math.round(x)-r);u<Math.min(im.w,Math.round(x)+r+1);u++)
          for(let v=Math.max(0,Math.round(y)-r);v<Math.min(im.h,Math.round(y)+r+1);v++){
            const k=(v*im.w+u)*4;
            const d=Math.abs(im.data[k]-under.data[k])+Math.abs(im.data[k+1]-under.data[k+1])+Math.abs(im.data[k+2]-under.data[k+2]);
            max=Math.max(max,d);
          }
        hits[point]=max;
      }
      checks.push(hits);
    }
    return checks;
  },{clip,clean,points,frames});
}

async function measureOpenArrow(f,cfg){
 const svg=f.page.locator('#spacePairBond > svg[data-pair-heartbeat]');
 const sample=await svg.evaluate(e=>{
   const a=e.querySelector('[data-pair-heartbeat-track]'),b=e.querySelector('[data-pair-heartbeat-closure]');
   if(!a||!b)return null;
   const use=p=>Array.from({length:901},(_,i)=>p.getPointAtLength(i*p.getTotalLength()/900).matrixTransform(a.getScreenCTM()));
   const line=use(a),fig=e.getBoundingClientRect(),mid=(fig.left+fig.right)/2,axis=line[0].y;
   const wings=b.getAttribute('d').match(/M[^M]+/g).map(segment=>{
     const temporary=document.createElementNS('http://www.w3.org/2000/svg','path');temporary.setAttribute('d',segment);return use(temporary);
   });
   const nearest=(from,points)=>Math.min(...points.map(p=>Math.hypot(p.x-from.x,p.y-from.y)));
   const lobe=(x,y)=>line.filter(p=>p.x>x&&p.x<y).reduce((s,p)=>p.y<s.y?p:s);
   const range=Math.min(7.5,fig.width*.25);
   const l=lobe(mid-range,mid-.45),r=lobe(mid+.45,mid+range);
   const notch=line.filter(p=>Math.abs(p.x-mid)<.3).reduce((s,p)=>p.y<s.y?p:s);
   const wingPoint=pts=>pts.reduce((s,p)=>p.y<s.y?p:s), xy=p=>({x:p.x,y:p.y});
   const ySpan=pts=>Math.max(...pts.map(p=>p.y))-Math.min(...pts.map(p=>p.y));
   return {joins:[nearest(line[0],wings[0]),nearest(line.at(-1),wings[1])],wingWidths:wings.map(ySpan),
     endpoints:[...e.querySelectorAll('[data-pair-heartbeat-endpoint]')].map(x=>Number(x.getAttribute('r'))),
     shape:{leftLobe:xy(l),rightLobe:xy(r),tail:xy(wingPoint(wings[0])),tip:xy(wingPoint(wings[1]))},
     open:!line.some(p=>Math.abs(p.x-mid)<.38&&p.y>=axis-.5),
     notch:{x:notch.x,y:notch.y},width:fig.width,axis,ink:getComputedStyle(a).stroke};
 });
 assert.ok(sample&&sample.open&&sample.endpoints.length===2&&sample.endpoints.every(x=>x===0),'One open heart connected to arrow, not an extra closed heart or dots');
 assert.ok(sample.joins.every(x=>x<.45)&&sample.wingWidths.every(x=>x>=2.35),'Actual fletching and tip touch shaft and have readable wings '+JSON.stringify(sample));
 assert.ok(sample.notch.y>Math.max(sample.shape.leftLobe.y,sample.shape.rightLobe.y)+.30&&sample.ink!=='none','Both lobes remain differentiated at narrow widths');
 if(!actualPixels)return null;
 const clip=await pulseClip(f);
 const drawn=await grabPulseFrame(f,clip);
 const mark=await svg.evaluate(e=>{const p=e.style.visibility;e.style.visibility='hidden';return p});
 let clean;try{clean=await grabPulseFrame(f,clip)}finally{await svg.evaluate((e,previous)=>e.style.visibility=previous,mark);}
 const reference={clip,clean,points:sample.shape};
 const [hits]=await imageShapeWitness(f,reference,[drawn]);
 assert.ok(Object.values(hits).every(x=>x>=18),'True painted outline shows both lobes, fletching and tip '+JSON.stringify(hits));
 console.log('PASS genuinely open arrow, named sides and painted lobe/wing tips',cfg.width,Math.round(sample.width),hits);
 return reference;
}

async function measureMergedHeart(f,cfg){
  if(arrowMode)return measureOpenArrow(f,cfg);
  if(!mergedHeart)return null;
  const metric=await f.page.evaluate(()=>{
    const b=document.getElementById('spacePairBond'),svg=b.firstElementChild;
    const top=svg.querySelector('path[data-pair-heartbeat-track]'),
      bottom=svg.querySelector('path[data-pair-heartbeat-closure]');
    if(!top||!bottom)return {missing:true};
    const dots=[...svg.querySelectorAll('[data-pair-heartbeat-endpoint]')];
    const sample=p=>{
      const m=p.getScreenCTM(),len=p.getTotalLength();
      return Array.from({length:1401},(_,i)=>p.getPointAtLength(len*i/1400).matrixTransform(m))
        .map(point=>({x:point.x,y:point.y}));
    };
    const all=sample(top),under=sample(bottom),box=p=>p.getBoundingClientRect().toJSON(),
      tops=box(top),lower=box(bottom),svgBox=box(svg),dotBoxes=dots.map(box);
    const span={left:Math.min(...under.map(p=>p.x)),right:Math.max(...under.map(p=>p.x))},mid=(span.left+span.right)/2;
    const first=under[0],last=under.at(-1),distance=p=>Math.min(...all.map(q=>Math.hypot(p.x-q.x,p.y-q.y)));
    const [left,right]=[all.filter(p=>p.x>=span.left-.25&&p.x<mid),all.filter(p=>p.x>mid&&p.x<=span.right+.25)];
    const highest=pts=>pts.length?pts.reduce((a,b)=>a.y<b.y?a:b):null;
    const bottomApex=under.reduce((a,b)=>a.y>b.y?a:b);
    const lobeL=highest(left),lobeR=highest(right),notch=all.reduce((a,b)=>Math.abs(a.x-mid)<Math.abs(b.x-mid)?a:b);
    const outerLeft=all.filter(p=>p.x<span.left-.18),outerRight=all.filter(p=>p.x>span.right+.18);
    const wave=(seq,end)=>{
      if(!seq.length||!end)return null;
      const y=end.top+end.height/2;
      const pick=seq.reduce((a,b)=>Math.abs(a.y-y)>Math.abs(b.y-y)?a:b);
      return {point:pick,amp:Math.abs(pick.y-y),w:Math.max(...seq.map(p=>p.x))-Math.min(...seq.map(p=>p.x))};
    };
    const waves=[wave(outerLeft,dotBoxes[0]),wave(outerRight,dotBoxes[1])];
    const lineStyle=getComputedStyle(top),closureStyle=getComputedStyle(bottom);
    return {tops,lower,svgBox,shapeWidth:span.right-span.left,mid,dist:[distance(first),distance(last)],
      joins:[first,last],numClosures:svg.querySelectorAll('[data-pair-heartbeat-closure]').length,
      dotBoxes,waves,notch,lobeL,lobeR,bottomApex,
      topInk:lineStyle.stroke,bottomInk:closureStyle.stroke,
      lowerAlpha:Number(closureStyle.strokeOpacity),artHidden:svg.getAttribute('aria-hidden'),
      leftText:document.querySelector('#accountIdentityToggle .identity-label').getBoundingClientRect().right,
      rightText:document.querySelector('#partnerIdentity #accountPeer').getBoundingClientRect().left};
  });
  assert.ok(!metric.missing&&metric.numClosures===1&&metric.dotBoxes.length===2,'One merged heart and two original end dots');
  assert.ok(metric.dist.every(d=>d<.52),'The lower contour must actually join both upper heart shoulders: '+JSON.stringify(metric));
  assert.ok(metric.topInk===metric.bottomInk&&metric.topInk!=='none'&&metric.lowerAlpha>.35&&metric.artHidden==='true');
  assert.ok(metric.lobeL&&metric.lobeR&&metric.notch.y-Math.max(metric.lobeL.y,metric.lobeR.y)>.35,
    'Two painted heart lobes are separated by a central indentation: '+JSON.stringify(metric));
  assert.ok(metric.bottomApex.y>Math.max(metric.joins[0].y,metric.joins[1].y)+.8&&
    Math.abs(metric.bottomApex.x-metric.mid)<1.0,'Single heart has a real centered lower point');
  assert.ok(metric.waves.every(w=>w&&w.amp>=.48&&w.w>=.5),'Each endpoint retains one visible short ECG wave: '+JSON.stringify(metric));
  assert.ok(metric.svgBox.left>=metric.leftText-1&&metric.svgBox.right<=metric.rightText+1);
  const points={leftWave:metric.waves[0].point,rightWave:metric.waves[1].point,leftLobe:metric.lobeL,rightLobe:metric.lobeR,
    heartPoint:metric.bottomApex};
  const clip=await pulseClip(f);
  const real=await grabPulseFrame(f,clip);
  const target=f.page.locator('#spacePairBond > [data-pair-heartbeat]');
  const saved=await target.evaluate(el=>{
    const saved=[el.style.getPropertyValue('visibility'),el.style.getPropertyPriority('visibility')];
    el.style.setProperty('visibility','hidden','important');return saved;
  });
  let clean;
  try{clean=await grabPulseFrame(f,clip);}
  finally{
    await target.evaluate((el,[css,importance])=>{
      if(css)el.style.setProperty('visibility',css,importance);else el.style.removeProperty('visibility');
    },saved);
  }
  const reference={clip,clean,points};
  const [witness]=await imageShapeWitness(f,reference,[real]);
  assert.ok(Object.values(witness).every(d=>d>=22),
    'The actual screenshot paints both lobes, both short waves, and the lower point, without chopping the heart: '+JSON.stringify(witness));
  console.log('PASS closed single heart, two real ECG waves and visible idle contour at',cfg.width,
    JSON.stringify({width:metric.shapeWidth,waves:metric.waves.map(w=>w.amp),joins:metric.dist,witness}));
  return reference;
}
async function checkLastOfflineCharacter(f,cfg){
  if(!mergedHeart)return;
  const word=f.page.locator('#accountPeerOnlineText');
  const info=await word.evaluate(el=>{
    const node=el.firstChild,text=node?.textContent;
    if(!text?.endsWith('线'))return null;
    const range=document.createRange();range.setStart(node,text.length-1);range.setEnd(node,text.length);
    const r=range.getBoundingClientRect();
    return {value:text,x:Math.max(0,Math.floor(r.left)),y:Math.max(0,Math.floor(r.top)),
      width:Math.ceil(r.right)-Math.floor(r.left),height:Math.ceil(r.bottom)-Math.floor(r.top),dpr:devicePixelRatio};
  });
  assert.ok(info&&info.width>=5&&info.height>=7);
  const props=await word.evaluate(el=>['visibility','text-shadow'].map(key=>[key,el.style.getPropertyValue(key),el.style.getPropertyPriority(key)]));
  const front=await grabPulseFrame(f,info);
  await word.evaluate(el=>{el.style.setProperty('visibility','hidden','important');el.style.setProperty('text-shadow','none','important');});
  let blank;
  try{blank=await grabPulseFrame(f,info);}
  finally{await word.evaluate((el,props)=>props.forEach(([key,value,priority])=>value?el.style.setProperty(key,value,priority):el.style.removeProperty(key)),props);}
  const shape=await f.page.evaluate(async ({front,blank})=>{
    const bytes=async b=>{
      const img=new Image();img.src='data:image/png;base64,'+b;await img.decode();
      const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
      const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);
      return {w:c.width,h:c.height,pixels:ctx.getImageData(0,0,c.width,c.height).data};
    };
    const a=await bytes(front),b=await bytes(blank);
    let count=0,l=Infinity,r=-1,t=Infinity,bt=-1;
    for(let j=0;j<a.pixels.length;j+=4){
      const amount=Math.abs(a.pixels[j]-b.pixels[j])+Math.abs(a.pixels[j+1]-b.pixels[j+1])+Math.abs(a.pixels[j+2]-b.pixels[j+2]);
      if(amount<36)continue;
      const x=j/4%a.w,y=Math.floor(j/4/a.w);
      count++;l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);bt=Math.max(bt,y);
    }
    return {ink:count,width:r-l+1,height:bt-t+1,frame:[a.w,a.h]};
  },{front,blank});
  assert.ok(shape.ink>=7&&shape.width/info.dpr>=3&&shape.height/info.dpr>=4.3,
    'The visible pixels include the last offline character 线, not an ellipsis: '+JSON.stringify({info,shape}));
  console.log('PASS actual visible full 当前不在线 glyph, final 线',cfg.width,info.dpr,JSON.stringify(shape));
}

async function measureActualCardShape(f,cfg,peerOnline=false){
  if(!retrigger)return;
  const stats=await f.page.evaluate(peerOnline=>{
    const names=['accountNickname','accountPeerName'];
    const order=['borderTopLeftRadius','borderTopRightRadius','borderBottomRightRadius','borderBottomLeftRadius'];
    const all=['accountIdentityToggle','partnerIdentity'].map((id,i)=>{
      const el=document.getElementById(id),r=el.getBoundingClientRect(),style=getComputedStyle(el);
      const name=document.getElementById(names[i]),nameBox=name.closest(i?'#accountPeer':'.identity-label');
      const textBox=nameBox.getBoundingClientRect(),avatar=el.querySelector('.identity-avatar').getBoundingClientRect();
      const raw=order.map(key=>style[key].split(/\s+/)).map(row=>[row[0],row[1]||row[0]].map((part,index)=>{
        const value=Number.parseFloat(part);return part.endsWith('%')?value*(index?r.height:r.width)/100:value;
      }));
      const factor=Math.min(1,r.width/(raw[0][0]+raw[1][0]),r.width/(raw[3][0]+raw[2][0]),
        r.height/(raw[0][1]+raw[3][1]),r.height/(raw[1][1]+raw[2][1]));
      const normalized=raw.map(pair=>pair.map(v=>v*factor));
      const online=document.getElementById(i?'accountPeerOnlineText':'accountOnlineText');
      let words=null;
      if(i===0||peerOnline){
        const text=document.createRange();text.selectNodeContents(online);
        const visible=text.getBoundingClientRect(),probe=online.getBoundingClientRect();
        let left=r.left,right=r.right;
        for(let n=online;n&&n!==el;n=n.parentElement){
          const s=getComputedStyle(n),b=n.getBoundingClientRect();
          if(['hidden','clip','auto','scroll'].includes(s.overflowX)){
            left=Math.max(left,b.left);right=Math.min(right,b.right);
          }
        }
        words={value:online.textContent,width:visible.width,left,right,textLeft:visible.left,textRight:visible.right,
          clipped:Math.max(0,left-visible.left)+Math.max(0,visible.right-right),rendered:probe.height>0&&visible.width>0,
        };
      }
      return {raw,normalized,factor,r:r.toJSON(),text:textBox.toJSON(),avatar:avatar.toJSON(),
        net:i?textBox.left-r.left:r.right-textBox.right,words,
        padding:i?style.paddingInlineStart:style.paddingInlineEnd};
    });
    return {all,dpr:devicePixelRatio,rail:document.querySelector('#spacePairBond path[data-pair-heartbeat-track]').getBoundingClientRect().width};
  },peerOnline);
  const [l,r]=stats.all,edge=cfg.width>=1101?12:cfg.width>740?10:5.2;
  assert.ok(l.net>=edge-.6&&r.net>=edge-.6&&Math.abs(l.net-r.net)<=1.4,
    'Both name boxes keep a genuine mirrored inner gutter: '+JSON.stringify(stats));
  assert.ok(l.avatar.right<=l.text.left+1&&r.avatar.left>=r.text.right-1,'Never wrap the avatar into the text or hide it behind the opposite edge');
  assert.ok(stats.all.filter(c=>c.words).every(c=>c.words.rendered&&c.words.clipped<=.9),
    'The online/offline text itself remains fully visible, not merely retained in aria: '+JSON.stringify(stats));
  const almost=(a,b)=>Math.abs(a-b)<=.9;
  const outer=[l.normalized[0][1],l.normalized[3][1],r.normalized[1][1],r.normalized[2][1]];
  const inner=[l.normalized[1][1],l.normalized[2][1],r.normalized[0][1],r.normalized[3][1]];
  // CSS scales all four corners whenever oversized neighboring radii would
  // overlap. Checking their computed "6px" alone misses an almost-square edge.
  assert.ok(outer.every(x=>x>=17&&x<=27)&&outer.every(x=>almost(x,outer[0])),
    'Mirror the true larger outer round corners: '+JSON.stringify(stats));
  if(retrigger){
    assert.ok(inner.every(x=>x>=3.8&&x<=7.1)&&inner.every(x=>almost(x,inner[0])),
      'The true small inner corners must still look rounded in the final border box: '+JSON.stringify(stats));
  }
  console.log('Pair cards actual silhouette and online text',cfg.width,stats.dpr,
    JSON.stringify({net:[l.net,r.net],inner,outer,rail:stats.rail,words:stats.all.map(c=>c.words)}));
}

async function checkResizedHeartAndOriginalCards(f,cfg){
  // Real path width must settle with the host, not just the CSS wrapper.
  await f.page.waitForFunction(()=>{
    const bond=document.getElementById('spacePairBond'),svg=bond?.querySelector('[data-pair-heartbeat]');
    return bond&&svg&&Math.abs(bond.getBoundingClientRect().width-svg.viewBox.baseVal.width)<.75;
  },null,{timeout:850});
  const measure=await f.page.evaluate(()=>{
    const get=(query,node=document)=>{const e=node.querySelector(query);return e?e.getBoundingClientRect().toJSON():null};
    const l=document.getElementById('accountIdentityToggle'),r=document.getElementById('partnerIdentity');
    const svg=document.querySelector('#spacePairBond > svg[data-pair-heartbeat]'),
      track=svg.querySelector('[data-pair-heartbeat-track]'),m=track.getScreenCTM(),len=track.getTotalLength();
    const endpoints=[...svg.querySelectorAll('[data-pair-heartbeat-endpoint]')].map(e=>{
      const s=getComputedStyle(e);return {bounds:e.getBoundingClientRect().toJSON(),paint:s.fill,alpha:Number(s.fillOpacity)};
    });
    const baseline=endpoints.map(e=>e.bounds.top+e.bounds.height/2).reduce((a,b)=>a+b)/2;
    const trace=Array.from({length:1201},(_,i)=>track.getPointAtLength(i*len/1200).matrixTransform(m));
    const line=track.getBoundingClientRect().toJSON(),threshold=Math.min(.2,line.height*.08);
    const core=trace.filter(p=>Math.abs(p.y-baseline)>threshold);
    const peak=core.length?{left:Math.min(...core.map(p=>p.x)),right:Math.max(...core.map(p=>p.x)),
      top:Math.min(...core.map(p=>p.y)),bottom:Math.max(...core.map(p=>p.y))}:null;
    const cards=[l,r].map((e,i)=>{
      const box=e.querySelector(i?'#accountPeer':'.identity-label'),
        name=e.querySelector(i?'#accountPeerName':'#accountNickname'),
        avatar=e.querySelector('.identity-avatar'),
        s=getComputedStyle(name),rect=box.getBoundingClientRect(),hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
      return {control:e.getBoundingClientRect().toJSON(),box:rect.toJSON(),name:name.getBoundingClientRect().toJSON(),
        tag:e.tagName,accessible:e.getAttribute('aria-label'),avatar:avatar.getBoundingClientRect().toJSON(),title:name.textContent,
        hit:e.contains(hit),nameVisibility:s.visibility,color:s.color};
    });
    return {line,peak,baseline,endpoints,cards,top:get('#spaceHeader'),nav:get('.space-nav'),
      originalButtons:[...document.querySelectorAll('#spaceHeader .space-nav > a')].map(a=>a.getAttribute('href')),
      over:document.documentElement.scrollWidth-innerWidth};
  });
  const {line,peak,endpoints,cards}=measure,[left,right]=cards;
  assert.deepEqual(cards.map(c=>c.tag),['SUMMARY','BUTTON'],'Preserve the original native pointer and keyboard controls');
  assert.deepEqual(cards.map(c=>c.title),users.map(u=>u.displayName),'Resize the real name boxes, never replace names with placeholder text');
  assert.ok(cards.every(c=>c.accessible?.includes(c.title)),'Both original controls announce their own names even if the text ellipsizes');
  assert.ok(cards.every(c=>c.control.width>=44&&c.control.height>=39&&c.box.width>=22&&c.name.width>=14&&
    c.avatar.width>=18&&c.hit&&c.nameVisibility==='visible'&&c.box.top>=c.control.top-1&&c.box.bottom<=c.control.bottom+1),
    'The original names, pictures and controls remain legible and clickable: '+JSON.stringify(cards));
  assert.ok(left.box.left>=left.avatar.right-1&&right.box.right<=right.avatar.left+1,
    'Each information box still sits inside its own original card, apart from its avatar');
  assert.ok(left.box.right<right.box.left&&measure.over<=1,
    'Neither original text box is clipped into the other or out of the viewport');
  assert.deepEqual(measure.originalButtons,['#overview','#daily','#memories','#timeline','#play']);
  assert.ok(line.left>=left.box.right-1&&line.right<=right.box.left+1&&
    endpoints.every(e=>(arrowMode?e.bounds.width===0:e.bounds.width>=1)&&e.paint!=='none'&&e.alpha>0),
    'Both arrow endpoints or dots sit between rather than blocking the two name boxes: '+JSON.stringify(measure));
  if(cfg.width>=1000){
    assert.ok(line.width>=(retrigger?95:105)&&line.width<=(cfg.width>=1600?146:132),'The 1280px view renders a roughly 140px physical path (not merely a wider SVG): '+line.width);
    if(!mergedHeart)assert.ok(peak&&peak.right-peak.left>=6&&peak.right-peak.left<=12&&peak.bottom-peak.top>=4.1&&peak.bottom-peak.top<=6.1,
      'The vertical heartbeat wave stays compact; only the straight side rails gain width: '+JSON.stringify({peak,line}));
  }else{
    assert.ok(line.width>=(cfg.width<=360?(retrigger?9:19):(retrigger?18:21))&&line.width<=155,'Shorter rails still leave a substantially visible heartbeat on narrow/landscape view: '+line.width);
    if(!mergedHeart)assert.ok(peak&&peak.bottom-peak.top>=1.3,'The actual middle spike survives responsive shortening');
  }
  assert.ok(Math.abs((line.left+line.right)/2-(left.control.right+right.control.left)/2)<=2,
    'The ECG is centered between intact left and right controls');
  assert.ok(endpoints[0].bounds.right<line.left+line.width/3&&endpoints[1].bounds.left>line.right-line.width/3,
    'Position the endpoint dots at opposite ends, not inside the central spike');
  assert.ok(measure.baseline>=Math.max(left.control.top,right.control.top)-2&&measure.baseline<=Math.min(left.control.bottom,right.control.bottom)+2,
    'Keep the painted heartbeat aligned with the existing people row');
  console.log('PASS resized original name boxes and physical ECG width',cfg.width,cfg.height,
    JSON.stringify({nameWidths:cards.map(c=>c.box.width),controls:cards.map(c=>c.control.width),line:line.width,peakWidth:peak?peak.right-peak.left:null,peakHeight:peak?peak.bottom-peak.top:null}));
}


async function inspectConfirmedRepeat(f,cfg){
  if(!retrigger)return;
  const selector='#spacePairBond [data-pair-pulse-effect]',old=await f.page.locator(selector).elementHandle();
  const previous=await pulse(f);
  const mutations=outgoing(f).length;
  await modeAction(f,cfg,'keyboard');
  await sender(f).filter({hasText:'@'+users[1].username+' +3次'}).waitFor();
  await safeWait(f.page,n=>window.__qaPokeEvents.length===n,previous.length+1);
  assert.equal(outgoing(f).length,mutations,'A confirmed streak replays immediately with no new POST');
  await f.page.locator(selector).waitFor({state:'attached'});
  assert.equal(await f.page.locator(selector).count(),1,'Fast repeats replace, not accumulate, visual groups');
  if(old)assert.equal(await old.evaluate(el=>el.isConnected),false,'Previous visual is disposed before the replacement becomes active');
  if(old)await old.dispose();
  if(paletteMode&&!cfg.reduced&&!cfg.forced){
    const [a,b]=await f.page.evaluate(()=>window.__qaPokeGroups.slice(-2));
    paletteCheck(b,cfg);assert.notEqual(a.tone,b.tone,'A repeat genuinely paints another RGB tone');
  }
}

async function checkPendingCases(browser){
  if(!retrigger)return;
  const fixtures=[
    {cfg:{width:390,height:740,touch:true,theme:'late'},kind:'preexisting'},
    {cfg:{width:1280,height:850,touch:false,dpr:1.25,theme:'happy'},kind:'409'},
  ];
  for(const {cfg,kind} of fixtures){
    const s=pairFixture(true),f=await browserPage(browser,cfg,true,users[0],s);
    const other=users[1],me=users[0];
    try{
      s.patch(me,'mood',{value:cfg.theme});
      if(kind==='preexisting')s.patch(me,'poke');
      const previous=s.app(other.id).poke.incoming;
      await open(f,cfg.theme);await checkHeartGeometry(f,cfg,true);
      const shape=actualPixels&&mergedHeart?await measureMergedHeart(f,cfg):null;
      assert.equal(outgoing(f).length,0);assert.deepEqual(await pulse(f),[]);
      if(kind==='409')f.controls.denyNext={status:409,error:'上一条戳一戳还在等另一半收取'};
      await modeAction(f,cfg);
      await sender(f).filter({hasText:'@'+other.username+' +1次'}).waitFor();
      await safeWait(f.page,()=>window.__qaPokeEvents.length===1);
      assert.equal(outgoing(f).length,kind==='preexisting'?0:1);
      assert.equal(s.app(other.id).poke.incoming,previous,'Local echo never creates another notification for the other side');
      if(shape)await checkMotionScreens(f,cfg,{clip:shape.clip,silhouette:shape});
      await modeAction(f,cfg,'keyboard');
      await sender(f).filter({hasText:'@'+other.username+' +2次'}).waitFor();
      await safeWait(f.page,()=>window.__qaPokeEvents.length===2);
      assert.equal(outgoing(f).length,kind==='preexisting'?0:1);
      await f.page.locator('#spacePairBond [data-pair-pulse-effect]').waitFor({state:'attached'});
      assert.equal(await f.page.locator('[data-pair-pulse-effect]').count(),1);
      const phase=await f.page.evaluate(()=>window.__qaPokeGroups.at(-1));
      assert.ok(phase&&phase.paths===2&&phase.hidden==='true'&&phase.pointer==='none');
      assert.equal(s.app(other.id).poke.incoming,previous);
      console.log('PASS known pending local feedback only',kind,cfg.width,'POSTs',outgoing(f).length);
    }finally{await f.close();s.db.close();}
  }
}

async function checkCase(browser,cfg){
  const fixture=pairFixture(true);
  for(const u of users)fixture.patch(u,'mood',{value:cfg.theme});
  const a=await browserPage(browser,cfg,true,cfg.admin?{...users[0],role:'admin'}:users[0],fixture);
  const otherCfg={width:390,height:740,touch:true,reduced:true,theme:cfg.theme};
  const b=await browserPage(browser,otherCfg,true,users[1],fixture);
  try{
    await open(a,cfg.theme);await checkHeartGeometry(a,cfg,true);
    if(wideRail)await checkResizedHeartAndOriginalCards(a,cfg);
    await peer(a).waitFor();
    assert.equal(await a.page.locator('#adminLink').isVisible(),Boolean(cfg.admin));
    await measureActualCardShape(a,cfg);
    const silhouette=await measureMergedHeart(a,cfg);
    assert.notEqual(users[1].username,users[1].displayName);
    assert.equal(await a.page.locator('#accountPeerName').textContent(),users[1].displayName);
    const icon=await bond(a).boundingBox();
    if(cfg.touch)await a.page.touchscreen.tap(icon.x+icon.width/2,icon.y+icon.height/2);
    else await a.page.mouse.click(icon.x+icon.width/2,icon.y+icon.height/2);
    assert.deepEqual(outgoing(a),[]);assert.deepEqual(await pulse(a),[]);
    const clip=await pulseClip(a);
    const base=actualPixels?await grabPulseFrame(a,clip):null;
    const injected=deferred();a.controls.busy=injected;
    await modeAction(a,cfg);
    await sender(a).filter({hasText:'@'+users[1].username+' +1次'}).waitFor();
    assert.equal(await sender(a).textContent(),'@'+users[1].username+' +1次');
    assert.deepEqual(await pulse(a),[],'A local click or pending network reply is not a completed pulse');
    await modeAction(a,cfg,'keyboard');
    await sender(a).filter({hasText:'@'+users[1].username+' +2次'}).waitFor();
    assert.equal(await sender(a).textContent(),'@'+users[1].username+' +2次');
    assert.equal(outgoing(a).length,1,'Both activation methods share one in-flight mutation');
    injected.release();a.controls.busy=null;
    await safeWait(a.page,()=>window.__qaPokeEvents.length===1);
    const events=await pulse(a);
    assert.deepEqual(events.map(({target,detail})=>({target,detail})),[{target:'app',detail:null}]);
    if(base)await checkMotionScreens(a,cfg,{clip: silhouette?.clip||clip,base,silhouette});
    await inspectConfirmedRepeat(a,cfg);
    await assessVisualPulse(a,cfg);
    await a.page.clock.fastForward(2150);
    await modeAction(a,cfg,'keyboard');
    await sender(a).filter({hasText:'@'+users[1].username+' +1次'}).waitFor();
    assert.equal(outgoing(a).length,1,'A notice still awaiting the other user is not another mutation');
    if(retrigger)await safeWait(a.page,()=>window.__qaPokeEvents.length===3);
    assert.equal((await pulse(a)).length,retrigger?3:1,'A known pending state may give local visual feedback but cannot submit again');

    await open(b,cfg.theme);
    await receive(b).filter({hasText:/@river-user\s*@\s*了你/}).waitFor();
    assert.doesNotMatch(await receive(b).textContent(),/次|\+|\d|银河昵称/);
    assert.equal(incoming(b).length,1);
    assert.equal(await sender(b).isVisible(),false);
    assert.deepEqual(await pulse(b),[],'Receiving cannot replay the sender pulse');
    assert.equal(await b.page.locator('[data-pair-pulse-effect]').count(),0);
    console.log('PASS account rather than nickname, +1/+2/reset, one POST plus qualifying local replays, one count-free received notice',cfg.width,cfg.height);
    if(!process.argv.includes('--skip-glass'))await checkTranslucentIdentity(a,cfg);
  }finally{await a.close();await b.close();fixture.db.close();}
}
async function checkNoSuccess(browser){
  const cfg={width:1280,height:850,touch:false,theme:null};
  for(const denied of [null,503,429,409]){
    const paired=denied!==null;
    const fixture=pairFixture(paired),a=await browserPage(browser,cfg,paired,users[0],fixture);
    try{
      await open(a);await checkHeartGeometry(a,cfg,paired);
      if(!paired){
        assert.ok(await peer(a).isHidden());assert.deepEqual(outgoing(a),[]);
        assert.deepEqual(await pulse(a),[]);
      }else{
        a.controls.denyNext={status:denied,error:denied===429?'刚戳过，请稍后再试。':denied===409?'合成提醒待收，但不是当前的已确认回执':'只用于合成失败的响应'};
        await modeAction(a,cfg,'keyboard');
        await safeWait(a.page,expected=>document.getElementById('pairPokeFloat').dataset.feedback===expected,denied===429||denied===409?'pending':'failed');
        assert.equal(outgoing(a).length,1);
        await modeAction(a,cfg,'keyboard');
        await sender(a).filter({hasText:'@'+users[1].username+' +2次'}).waitFor();
        assert.equal(outgoing(a).length,1,'Repeating a denied streak does not start another request');
        assert.deepEqual(await pulse(a),[],'A synthetic failure, ordinary 429 or unrecognized conflict cannot appear successful');
        assert.equal(await a.page.locator('[data-pair-pulse-effect]').count(),0);
        assert.equal(fixture.app(users[1].id).poke.incoming,null);
      }
    }finally{await a.close();fixture.db.close();}
  }
  console.log('PASS unpaired and failed cannot emit a pulse');
}

async function checkAuthorizedStateInResizedHeader(browser){
  for(const cfg of [
    {width:320,height:568,touch:true,theme:'happy'}, {width:320,height:568,touch:true,admin:true,theme:'late'},
    {width:390,height:410,touch:true,theme:'late'},
    {width:1280,height:420,touch:false,dpr:1.25,theme:'late'},
  ]){
    const fixture=pairFixture(true);
    const me=users[0],partner=users[1];
    fixture.patch(me,'presence',{on:true});
    fixture.patch(me,'mood',{value:cfg.theme});
    fixture.patch(partner,'mood',{value:'calm'});
    const f=await browserPage(browser,cfg,true,cfg.admin?{...me,role:'admin'}:me,fixture);
    const presence=f.page.locator('#accountPeerOnline'),mood=f.page.locator('#accountPeerMood');
    const heading=f.page.locator('#accountOnlineText');
    try{
      await open(f,cfg.theme);
      await heading.filter({hasText:'当前在线'}).waitFor();
      assert.ok(await presence.isHidden()&&await mood.isHidden(),'One-sided online consent and no mood sharing must never leak partner data');
      fixture.patch(partner,'presence',{on:true});
      fixture.patch(partner,'pulse');
      fixture.patch(partner,'moodShare',{on:true,revision:fixture.app(partner.id).mood.revision});
      await f.page.reload({waitUntil:'domcontentloaded'});
      await f.page.locator('#accountPeerOnline[data-connected="true"]').waitFor();
      await mood.filter({hasText:'悠哉哉'}).waitFor();
      assert.match(await presence.textContent(),/在线/);
      assert.equal(await f.page.locator('#accountPeerMoodText').textContent(),'悠哉哉');
      await measureActualCardShape(f,cfg,true);
      if(wideRail)await checkResizedHeartAndOriginalCards(f,cfg);
      assert.deepEqual(await pulse(f),[],'Authorization/presence refresh cannot ignite a poke effect');
      assert.equal(outgoing(f).length,0);
      fixture.tick(70_000);
      await f.page.reload({waitUntil:'domcontentloaded'});
      await f.page.locator('#accountPeerOnline[data-connected="false"]').waitFor();
      assert.match(await presence.textContent(),/不在线/,'A stale authorized partner must retain a readable offline indicator');
      await measureActualCardShape(f,cfg,true);
      await checkLastOfflineCharacter(f,cfg);
      await mood.filter({hasText:'悠哉哉'}).waitFor();
      fixture.patch(partner,'presence',{on:false});
      fixture.patch(partner,'moodShare',{on:false});
      await f.page.reload({waitUntil:'domcontentloaded'});
      await peer(f).waitFor();
      assert.ok(await presence.isHidden()&&await mood.isHidden(),'Revocation restores private visibility in resized cards');
      assert.equal(outgoing(f).length,0);
      console.log('PASS only authorized peer online/offline/mood, withdrawal stays hidden, original card at',cfg.width);
    }finally{await f.close();fixture.db.close();}
  }
}


async function checkResponsiveCleanup(browser){
  const large={width:1280,height:420,touch:false,theme:'happy'};
  const thin={width:390,height:420,touch:false,theme:'happy'};
  const fixture=pairFixture(true),actor=await browserPage(browser,large,true,users[0],fixture);
  try{
    fixture.patch(users[0],'mood',{value:large.theme});
    await open(actor,large.theme);
    await checkResizedHeartAndOriginalCards(actor,large);
    await peer(actor).press('Enter');
    const effect=actor.page.locator('#spacePairBond [data-pair-pulse-effect]');
    await effect.waitFor({state:'attached'});
    await actor.page.setViewportSize({width:thin.width,height:thin.height});
    await effect.waitFor({state:'detached'});
    await actor.page.waitForFunction(w=>{
      const me=document.querySelector('#accountIdentityToggle .identity-label')?.getBoundingClientRect(),peer=document.querySelector('#partnerIdentity #accountPeer')?.getBoundingClientRect();
      return innerWidth===w&&document.documentElement.scrollWidth<=w+1&&me&&peer&&me.right<peer.left;
    },thin.width,{timeout:1200});
    await actor.page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await checkResizedHeartAndOriginalCards(actor,thin);
    assert.equal(outgoing(actor).length,1);
    assert.equal((await pulse(actor)).length,1,'Resize only changes the rail; it cannot play a second acknowledgment');
    console.log('PASS a genuine in-flight decorative pulse cleans up on width change without replay or more POSTs');
  }finally{await actor.close();fixture.db.close();}
}


const approvedTones={
 orange:{light:['#b54821','#fff1d9','#ff9b62'],dark:['#ffc99d','#fff4df','#ffd1a6']},
 green:{light:['#1d764b','#edffda','#7ce19a'],dark:['#a4f3ad','#f0ffdf','#b9ffc3']},
 amber:{light:['#886119','#fff4c4','#ffc755'],dark:['#ffdb80','#fff5c9','#ffe39a']},
 violet:{light:['#7048af','#f5eaff','#c49bff'],dark:['#ebccff','#fbf0ff','#ebc2ff']},
};
const rgbHex=hex=>'rgb('+[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).join(', ')+')';
function paletteCheck(data,cfg){
 assert.ok(approvedTones[data.tone],'An actual normal pulse uses one selected visual family');
 const variant=cfg.theme==='late'?'dark':'light';
 const values=approvedTones[data.tone][variant];
 assert.deepEqual(data.strokes,values.slice(0,2).map(rgbHex),'The actual selected edge and core use the matching real tone, not a metadata-only change');
 const n=data.rail<30?10:data.rail<85?11:12;
 assert.deepEqual([data.paths,data.particles,data.animations],[2,n,n+2]);
 assert.equal(new Set(data.specks.map(a=>a[0])).size,4);
 for(const [tone,fill,rim,life,delay] of data.specks){
   const row=approvedTones[tone][variant];
   assert.deepEqual([fill,rim],[rgbHex(row[2]),rgbHex(row[0])]);
   assert.ok(life>45&&delay>=0&&life+delay<=835,'Local decorative lifetime must remain bounded');
 }
 assert.ok(new Set(data.specks.map(a=>a[4])).size>=8,'Particle timings do not fire all at once');
}
async function checkColorDraws(browser){
 for(const cfg of [{width:390,height:740,touch:true,theme:'late'},{width:1280,height:850,touch:false,dpr:1.25,theme:'happy'}]){
   const s=pairFixture(true),other=users[1],f=await browserPage(browser,cfg,true,users[0],s);
   try{
     s.patch(users[0],'mood',{value:cfg.theme});s.patch(users[0],'poke');
     const existing=s.app(other.id).poke.incoming;
     await open(f,cfg.theme);await peer(f).waitFor();
     const first=await bond(f).locator('[data-pair-heartbeat-track]').evaluate(e=>({d:e.getAttribute('d'),stroke:getComputedStyle(e).stroke}));
     const tones=[];
     for(let i=0;i<10;i++){
       await modeAction(f,cfg,i===1?'keyboard':undefined);
       await safeWait(f.page,n=>window.__qaPokeGroups.length===n,i+1);
       const drawn=await f.page.evaluate(()=>window.__qaPokeGroups.at(-1));
       paletteCheck(drawn,cfg);
       const set=f.page.locator('#spacePairBond [data-pair-pulse-effect]');
       assert.equal(await set.count(),1);
       if(i)assert.notEqual(drawn.tone,tones.at(-1),'Each consecutive accepted local feedback must change color');
       tones.push(drawn.tone);
       assert.equal(outgoing(f).length,0,'Pending color effect is local, no new poke');
     }
     assert.ok(new Set(tones).size>=3,'Do not silently alternate between just two fixed tones '+JSON.stringify(tones));
     assert.equal(s.app(other.id).poke.incoming,existing);
     await f.page.clock.fastForward(1130);
     await f.page.locator('[data-pair-pulse-effect]').waitFor({state:'detached'});
     assert.deepEqual(await bond(f).locator('[data-pair-heartbeat-track]').evaluate(e=>({d:e.getAttribute('d'),stroke:getComputedStyle(e).stroke})),first,'Color draws do not redraw the resting arrow or change its rose');
     console.log('PASS pending true pointer/keyboard color feedback, 0 new requests, one unchanged notice',cfg.width,tones.join(','));
   }finally{await f.close();s.db.close();}
 }
}

async function main(){
  await loadStatic();
  const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
  try{
    const width=Number(process.argv.find(arg=>arg.startsWith('--width='))?.split('=')[1]||0);
    if(process.argv.includes('--only-colors')){assert.ok(paletteMode);await checkColorDraws(browser);return;}
    const faults=[];
    const run=async(label,fn)=>{try{await fn();}catch(error){faults.push(error);console.error('FAIL '+label+': '+error.message);}};
    for(const cfg of cases)if(!width||cfg.width===width)await run(JSON.stringify(cfg),()=>checkCase(browser,cfg));
    await run('no promotion of rejected or unpaired attempts',()=>checkNoSuccess(browser));
    await run('known pending local echoes',()=>checkPendingCases(browser));
    if(wideRail&&!width){
      await run('authorized name and status pixels',()=>checkAuthorizedStateInResizedHeader(browser));
      await run('responsive cleanup',()=>checkResponsiveCleanup(browser));
    }
    if(paletteMode&&!width)await run('true colored pending feedback',()=>checkColorDraws(browser));
    if(faults.length)throw new AggregateError(faults,faults.length+' pair checks failed');
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1});

