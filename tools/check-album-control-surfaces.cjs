'use strict';

// Only the original localhost:3010 public files and fully synthetic responses.
// Run: node tools/check-album-control-surfaces.cjs [--case=desktop|phone|reduced|forced|no-gpu]
// --caption-only runs steady/physical fold ink parity at 1280 / 640 / 390 / 320.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {createHash}=require('node:crypto');
const {chromium}=require('playwright');
const origin='http://localhost:3010';
const staticAssets=new Set(['/','/space.css','/together.js','/motion.js','/lake.svg','/album-glass.js']);
const deleteRoute=/^\/api\/photos\/(control-fixture-[1-7])$/;
const fixture=Array.from({length:6},(_,i)=>({id:'control-fixture-'+(i+1),name:'合成相册 '+(i+1),mime:'image/svg+xml',
  createdAt:new Date(Date.UTC(2026,4,23-i)).toISOString()}));
const hex=['#517956','#8d5f65','#597c92','#8e7247','#556699','#5d7055'];
const photos=fixture.map(({id},i)=>[
  id,'<svg xmlns="http://www.w3.org/2000/svg" width="'+(i%2?253:480)+'" height="'+(i%2?430:295)+'" viewBox="0 0 480 295" preserveAspectRatio="none"><rect width="480" height="295" fill="'+hex[i]+'"/><circle cx="370" cy="64" r="36" fill="#f4e3a9"/><path d="M0 295V198l101-59 70 55 109-75 200 130v46z" fill="#d9e1ca"/></svg>'
]);
const defined=Object.fromEntries(photos);
const left='#photos > .album-leaf.is-left',right='#photos > .album-leaf.is-right';
const remove=' button[data-space-delete="photo"]',rename=' button[data-space-rename="photo"]';
const stat='button#uploadPhoto',official=stat+'[data-official-album-upload]',ready=official+'[data-glass-ready]';
const choose=process.argv.find(s=>s.startsWith('--case='))?.split('=')[1];
const baselineOnly=process.argv.includes('--base-surfaces');
const captionOnly=process.argv.includes('--caption-only');
const dismiss=!baselineOnly||process.argv.includes('--dismiss');
const dismissOnly=process.argv.includes('--dismiss-only');
assert.ok(!dismissOnly||dismiss,'--dismiss-only accompanies --dismiss');
const eventNames=['合成纪念日甲','合成纪念日乙'];
const eventFixture=eventNames.map((title,index)=>({id:'dismiss-fixture-'+(index+1),title,date:'2020-06-'+(index+10),note:'合成说明'}));
const rawUploadName='test-synthetic-held-upload.png';
const rawUpload='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZM0AAAAASUVORK5CYII=';
const sha=key=>process.argv.find(s=>s.startsWith('--expect-'+key+'='))?.split('=')[1]?.toLowerCase();
const wantedIndex=sha('index'),wantedCss=sha('css'),wantedBundle=sha('bundle');
for(const h of [wantedIndex,wantedCss,wantedBundle])if(h!==undefined)assert.match(h,/^[0-9a-f]{64}$/);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

function deferred(){
  let release;
  const wait=new Promise(resolve=>{release=resolve;});
  return {wait,release};
}

async function observeActualFold(page){
  await page.addInitScript(()=>{
    const names=new WeakMap(),papers=new WeakSet(),P=window.Path2D;
    function TracedPath(path){
      const out=new P(path);
      if(typeof path==='string')names.set(out,path);
      return out;
    }
    Object.setPrototypeOf(TracedPath,P);TracedPath.prototype=P.prototype;
    window.Path2D=TracedPath;
    const C=CanvasRenderingContext2D.prototype,stroke=C.stroke,draw=C.drawImage,arc=C.arc,circles=new WeakMap();
    C.arc=function(x,y,r,...args){
      const result=Reflect.apply(arc,this,[...arguments]);
      const mat=this.getTransform(),point=new DOMPoint(x,y).matrixTransform(mat);
      const list=circles.get(this.canvas)||[];list.push({x:point.x,y:point.y,r,deviceR:r*Math.hypot(mat.a,mat.b)});circles.set(this.canvas,list.slice(-12));
      return result;
    };
    const log=window.__testFoldSurface={pattern:null,strokes:[],composited:0,projected:0};
    C.stroke=function(path,...args){
      const result=Reflect.apply(stroke,this,[...arguments]);
      if(!log.pattern||names.get(path)!==log.pattern||log.strokes.length>=6)return result;
      const mat=this.getTransform();
      const luma=(x,y)=>{
        const at=new DOMPoint(x,y).matrixTransform(mat);
        const xx=Math.max(0,Math.min(this.canvas.width-3,Math.floor(at.x)-1));
        const yy=Math.max(0,Math.min(this.canvas.height-3,Math.floor(at.y)-1));
        const sample=this.getImageData(xx,yy,3,3).data;
        let min=255,max=0;
        for(let j=0;j<sample.length;j+=4){const v=(sample[j]+sample[j+1]+sample[j+2])/3;min=Math.min(min,v);max=Math.max(max,v);}
        return {min,max};
      };
      const markCenter=new DOMPoint(12,12).matrixTransform(mat),circle=(circles.get(this.canvas)||[]).filter(c=>Math.hypot(c.x-markCenter.x,c.y-markCenter.y)<2).sort((a,b)=>b.deviceR-a.deviceR)[0];
      const shell=circle&&{r:circle.r,offset:Math.hypot(markCenter.x-circle.x,markCenter.y-circle.y),radiusCSS:circle.deviceR/Math.hypot(mat.a,mat.b)*14/24};
      log.strokes.push({color:String(this.strokeStyle),angle:Math.atan2(mat.b,mat.a),shell,
        ink:[[8,8],[16,16],[8,16],[16,8],[12,12]].map(([x,y])=>luma(x,y).min),
        paper:[[1,12],[23,12],[12,1],[12,23]].map(([x,y])=>luma(x,y).max),
        halo:[10,14,17,19,21,23,24,26,28].map(r=>({r,luma:[luma(12+r,12),luma(12-r,12),luma(12,12+r),luma(12,12-r)]}))});
      papers.add(this.canvas);
      return result;
    };
    C.drawImage=function(source,...args){
      const result=Reflect.apply(draw,this,[source,...args]);
      if(log.pattern&&source instanceof HTMLCanvasElement){
        if(papers.has(source))log.composited++;
        if(this.canvas.classList.contains('album-mesh'))log.projected++;
      }
      return result;
    };
  });
}

async function setup(browser,cfg){
  const ctx=await browser.newContext({viewport:{width:cfg.width,height:cfg.mobile?820:900},
    hasTouch:!!cfg.mobile,isMobile:!!cfg.mobile,reducedMotion:cfg.reduced?'reduce':'no-preference',
    forcedColors:cfg.forced?'active':'none',serviceWorkers:'block'});
  const photoState=cfg.caption?captionFixture():fixture.map(x=>({...x}));
  const eventState=dismiss?eventFixture.map(x=>({...x})):[],timelineDeletes=[],eventHold=deferred();
  const errors=[],blocked=[],requests=[],deletes=[],photosRead=new Set();
  const hold=deferred(),uploadHold=deferred(),uploadPosts=[];
  const account={id:'only-fake-control-account',username:'fake-controls',displayName:'合成控件',gender:'female',active:true,role:cfg.member?'member':'admin'};
  const fakeGet=new Map([['/api/me',account],['/api/profile',account],
    ['/api/together',{me:account,pair:null,pairEligibility:'unpaired'}],
    ['/api/danmaku',{paired:false,messages:[],serverNow:Date.now()}]]);
  await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),pathname=u.pathname,m=req.method();
    requests.push([u.origin,pathname,m]);
    if(u.origin!==origin){blocked.push([m,u.origin,pathname]);return route.abort();}
    if(dismiss&&m==='DELETE'&&pathname==='/api/anniversaries/dismiss-fixture-2'){
      timelineDeletes.push('dismiss-fixture-2');await eventHold.wait;
      const at=eventState.findIndex(row=>row.id==='dismiss-fixture-2');
      if(at<0)return route.fulfill({status:404,json:{error:'合成纪念日已删除'}});
      eventState.splice(at,1);return route.fulfill({json:{ok:true}});
    }
    const match=deleteRoute.exec(pathname);
    if(m==='DELETE'&&match?.[1]==='control-fixture-2'){
      deletes.push(match[1]);
      await hold.wait;
      const at=photoState.findIndex(row=>row.id===match[1]);
      if(at<0)return route.fulfill({status:404,json:{error:'该合成照片已移除'}});
      photoState.splice(at,1);return route.fulfill({json:{ok:true}});
    }
    if(m==='POST'&&pathname==='/api/photos'&&!baselineOnly&&cfg.name==='desktop'){
      const body=req.postDataJSON();
      if(body?.name!==rawUploadName||body?.data!=='data:image/png;base64,'+rawUpload){
        blocked.push([m,u.origin,pathname]);return route.abort();
      }
      uploadPosts.push(body.name);await uploadHold.wait;
      return route.fulfill({status:503,json:{error:'只为合成故障验证，请重试'}});
    }
    if(m!=='GET'){blocked.push([m,u.origin,pathname]);return route.abort();}
    if(pathname==='/api/state')return route.fulfill({json:{settings:{},photos:photoState,anniversaries:eventState}});
    if(fakeGet.has(pathname))return route.fulfill({json:fakeGet.get(pathname)});
    if(match&&(Object.hasOwn(defined,match[1])||cfg.caption&&match[1]==='control-fixture-7')){
      photosRead.add(match[1]);
      return route.fulfill({contentType:'image/svg+xml',body:defined[match[1]]||captionLastSvg});
    }
    if(pathname==='/favicon.ico')return route.fulfill({status:204,body:''});
    if(staticAssets.has(pathname))return route.continue();
    blocked.push([m,u.origin,pathname]);return route.abort();
  });
  await ctx.routeWebSocket('**/*',socket=>{blocked.push(['websocket',socket.url()]);return socket.close();});
  const page=await ctx.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await (cfg.caption?observeCaptionTexture(page):observeActualFold(page));
  page.setDefaultTimeout(10000);
  return {ctx,page,photoState,deletes,hold,uploadHold,uploadPosts,blocked,errors,requests,photosRead,eventState,timelineDeletes,eventHold};
}

const action=(locator,cfg)=>{
  if(cfg.mobile)return locator.tap();
  if(cfg.key)return locator.press('Enter');
  return locator.click();
};

async function chooser(page,button,cfg,input,expectMultiple,mode=undefined){
  let opens=0;
  const count=()=>{opens++;};
  page.on('filechooser',count);
  try{
    const next=page.waitForEvent('filechooser');
    if(mode==='keyboard')await button.press('Space');
    else await action(button,cfg);
    const selection=await next;
    assert.equal(selection.isMultiple(),expectMultiple);
    assert.equal(await selection.element().evaluate(el=>el.id),input);
    await selection.setFiles([]); // Dismiss without any path, fixture unknown, or file upload.
    assert.equal(opens,1,'Single activation opens the same native file picker exactly once');
  }finally{page.off('filechooser',count);}
}

async function checkNeutralUploadSurface(page,button,canvas,cfg){
  // Sample the actual official canvas, not a ready flag: no private pixels.
  const painted=await canvas.evaluate(el=>{
    const ctx=el.getContext('2d'),w=el.width,h=el.height;const s=getComputedStyle(el);
    const host=getComputedStyle(el.parentElement);
    if(!ctx||w<12||h<12)return null;
    const pixels=ctx.getImageData(Math.floor(w*.42),Math.floor(h*.43),
      Math.max(2,Math.floor(w*.16)),Math.max(2,Math.floor(h*.14))).data;
    const chroma=[],opacity=[];
    for(let n=0;n<pixels.length;n+=4){
      const a=pixels[n+3]/255;
      if(a>.045){opacity.push(a*(+s.opacity)*(+host.opacity));chroma.push(Math.max(pixels[n],pixels[n+1],pixels[n+2])-Math.min(pixels[n],pixels[n+1],pixels[n+2]));}
    }
    const at=(array,frac)=>array.sort((a,b)=>a-b)[Math.floor(array.length*frac)]??0;
    return {count:opacity.length,opacity:at(opacity,.5),chroma:at(chroma,.85),
      background:host.backgroundColor,backgroundImage:host.backgroundImage};
  });
  assert.ok(painted&&painted.count>=6,'An official glass surface must really paint');
  assert.ok(painted.chroma<=15,'The upload lens is neutral gray, not teal or violet: '+JSON.stringify(painted));
  assert.ok(painted.opacity>.025&&painted.opacity<.8,'An actually transparent optical layer, not an opaque colored pill: '+JSON.stringify(painted));
  assert.equal(painted.backgroundImage,'none','No opaque gradient over the official layer');

  // Vary only a synthetic paper underlay, then compare the same visible
  // interior screenshot pixels. This rules out a hidden opaque host fill.
  const heading=page.locator('#memories > .space-heading');
  const old=await heading.evaluate(el=>({value:el.style.getPropertyValue('background-color'),
    priority:el.style.getPropertyPriority('background-color')}));
  const pics=[];
  try{
    await page.mouse.move(2,2);
    for(const tone of [235,118]){
      await heading.evaluate((el,tone)=>el.style.setProperty('background-color','rgb('+[tone,tone,tone].join(' ')+')','important'),tone);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      pics.push((await button.screenshot({scale:'css'})).toString('base64'));
    }
  }finally{
    await heading.evaluate((el,old)=>{if(old.value)el.style.setProperty('background-color',old.value,old.priority);
      else el.style.removeProperty('background-color');},old);
  }
  const delta=await page.evaluate(async shots=>{
    const fields=[];
    for(const png of shots){
      const im=new Image();im.src='data:image/png;base64,'+png;await im.decode();
      const art=document.createElement('canvas');art.width=im.naturalWidth;art.height=im.naturalHeight;
      const c=art.getContext('2d');c.drawImage(im,0,0);
      const {data}=c.getImageData(0,0,art.width,art.height),values=[];
      for(let y=Math.floor(art.height*.68);y<Math.ceil(art.height*.77);y++)for(let x=Math.floor(art.width*.46);x<Math.floor(art.width*.85);x++){
        const at=(y*art.width+x)*4;
        values.push((data[at]+data[at+1]+data[at+2])/3);
      }
      values.sort((a,b)=>a-b);fields.push(values[Math.floor(values.length/2)]);
    }
    return {lit:fields[0],dark:fields[1],step:fields[0]-fields[1]};
  },pics);
  assert.ok(delta.step>=17,'Synthetic paper underneath the actual official upload button must remain visible: '+JSON.stringify(delta));
  console.log('PASS gray neutral pixels and transparent upload glass over changed paper',cfg.width,
    JSON.stringify({opticalAlpha:painted.opacity,channelSpread:painted.chroma,underlayDelta:delta.step}));
}

async function checkUpload(page,cfg){
  const btn=page.locator(stat);
  assert.equal(await page.locator('#memories #uploadPhoto').count(),1);
  assert.equal(await btn.evaluate(el=>el instanceof HTMLButtonElement&&el.type==='button'),true);
  assert.equal(await page.getByRole('button',{name:/上传照片/}).count(),1);
  const input=page.locator('#memories input[type=file]#file[multiple]');
  assert.equal(await input.count(),1);
  assert.match(await input.getAttribute('accept'),/image\/jpeg,image\/png,image\/webp,image\/gif/);
  await btn.scrollIntoViewIfNeeded();
  if(baselineOnly||cfg.reduced||cfg.forced||cfg.noGpu){
    if(cfg.noGpu)await page.waitForTimeout(1100); // Let the attempted enhancement settle on native fallback.
    assert.equal(await page.locator(official).count(),0,'Restricted modes keep the original native uploader');
  }else{
    await page.locator(ready).waitFor({timeout:24000});
    const c=btn.locator(':scope > canvas[aria-hidden="true"]');
    assert.equal(await c.count(),1);
    assert.equal(await c.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
    const painted=await c.evaluate(el=>{
      const c=el.getContext('2d'),w=el.width,h=el.height;
      if(!c||w<3||h<3)return 0;
      return c.getImageData(Math.floor(w*.45),Math.floor(h*.45),Math.max(1,Math.floor(w*.1)),Math.max(1,Math.floor(h*.1)))
        .data.reduce((n,v,i)=>n+(i%4===3&&v>32?1:0),0);
    });
    assert.ok(painted>=3,'A genuine official canvas must have painted pixels');
    await checkNeutralUploadSurface(page,btn,c,cfg);
  }
  const box=await btn.boundingBox();
  assert.ok(box&&box.width>=44&&box.height>=43.8,'Keep the native uploader’s hit size across modes');
  await chooser(page,btn,cfg,'file',true);
  if(!cfg.mobile&&!cfg.key){await chooser(page,btn,cfg,'file',true,'keyboard');}
  const home=page.locator('#overview #heroImageUpload');
  assert.equal(await home.count(),1);
  assert.equal(await page.locator('#overview input[type=file]#heroImageFile:not([multiple])').count(),1);
  assert.equal(await home.getAttribute('data-official-album-upload'),null,'Album styling does not enroll other uploaders');
  assert.equal(await home.locator('canvas').count(),0);
  assert.equal(await home.isVisible(),!cfg.member);
  if(!cfg.member)await chooser(page,home,cfg,'heroImageFile',false);
  console.log('PASS one original multiple album chooser and unchanged single-image administrator home uploader',cfg.width,cfg.label);
}

async function checkBusyUpload(t,cfg){
  const {page,uploadHold,uploadPosts}=t,btn=page.locator(ready);
  await page.locator(stat).scrollIntoViewIfNeeded();
  await btn.waitFor({timeout:24000});
  await btn.evaluate(el=>{window.__qaUploadStart=el;});
  let opened=0;
  const onOpen=()=>{opened++;};
  page.on('filechooser',onOpen);
  try{
    const pendingChooser=page.waitForEvent('filechooser');
    await action(btn,cfg);
    const picker=await pendingChooser;
    await picker.setFiles([{name:rawUploadName,mimeType:'image/png',buffer:Buffer.from(rawUpload,'base64')}]);
    // The existing batch controller must disable the live official button,
    // not its detached predecessor, before the simulated receipt arrives.
    await page.locator(official+':disabled[aria-busy="true"]').waitFor({timeout:5000});
    await page.locator('#albumUploadProgress').waitFor();
    assert.ok(await btn.evaluate(el=>el===window.__qaUploadStart),'The official node cannot be replaced while selecting or uploading');
    const rect=await btn.boundingBox();
    await page.mouse.click(rect.x+rect.width/2,rect.y+rect.height/2);
    assert.equal(opened,1,'A busy upload cannot open another chooser');
    assert.deepEqual(uploadPosts,[rawUploadName]);
    uploadHold.release();
    await page.locator('#albumUploadFailures').filter({hasText:rawUploadName}).waitFor();
    await page.locator(stat+':enabled:not([aria-busy])').waitFor();
    assert.equal(await page.locator('#albumUploadRetry').isVisible(),true,'The original transient-failure feedback can retry');
    console.log('PASS one fake picked file, busy state on the official button, and original retry feedback',cfg.width);
  }finally{uploadHold.release();page.off('filechooser',onOpen);}
}

async function buttonInk(page,button,label){
  const props=await button.evaluate(el=>{
    const s=getComputedStyle(el),r=el.getBoundingClientRect(),path=el.querySelector('svg path');
    return {bg:s.backgroundColor,image:s.backgroundImage,border:s.borderTopColor,shadow:s.boxShadow,
      svg:path?.getAttribute('d'),stroke:path?getComputedStyle(path).stroke:null,outline:s.outlineStyle,
      focus:el.matches(':focus-visible'),width:r.width,height:r.height};
  });
  assert.equal(props.bg,'rgba(0, 0, 0, 0)',label+' cannot have a filled chip');
  assert.equal(props.image,'none',label+' cannot have a gradient plate');
  assert.equal(props.border,'rgba(0, 0, 0, 0)',label+' has no badge border');
  assert.equal(props.shadow,'none',label+' has no button shadow');
  assert.ok(props.width>=43.7&&props.height>=43.7,label+' preserves at least 44 CSS-pixel fit');
  assert.ok(props.svg&&props.stroke,label+' uses actual vector ink with accessible labeled button');
  if(label.includes('focus'))assert.ok(props.focus&&props.outline!=='none','Keep keyboard focus visibly outlined');
  const png=await button.screenshot({scale:'css'});
  const p=await page.evaluate(async png=>{
    const img=new Image();img.src='data:image/png;base64,'+png;await img.decode();
    const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
    const c=canvas.getContext('2d',{willReadFrequently:true});c.drawImage(img,0,0);
    const {data}=c.getImageData(0,0,canvas.width,canvas.height);
    const pix=(x,y)=>{
      const i=4*(Math.floor(y*canvas.height)*canvas.width+Math.floor(x*canvas.width));
      return [data[i],data[i+1],data[i+2]];
    };
    let ink=0;
    for(let i=0;i<canvas.width;i++)for(let j=0;j<canvas.height;j++){
      if(Math.abs(i-canvas.width/2)>7||Math.abs(j-canvas.height/2)>7)continue;
      const k=4*(j*canvas.width+i);
      if(data[k]+data[k+1]+data[k+2]<610)ink++;
    }
    return {ink,paper:[[.2,.5],[.8,.5],[.5,.2],[.5,.8]].map(([x,y])=>pix(x,y))};
  },png.toString('base64'));
  assert.ok(p.ink>=12,label+' screenshot retains the printed × ('+p.ink+')');
  assert.ok(p.paper.every(pixel=>pixel[0]>211&&pixel[1]>198&&pixel[2]>180),label+' screenshot reads warm paper, not a solid gray chip');
  return props;
}

function asRgb(value){
  if(value.startsWith('#'))return [1,3,5].map(i=>parseInt(value.slice(i,i+2),16));
  return value.match(/\d+(\.\d+)?/g)?.slice(0,3).map(Number);
}

async function foldPixels(page,next,cfg,staticInk){
  await page.evaluate(path=>{
    const sample=window.__testFoldSurface;
    sample.pattern=path;sample.strokes.length=sample.composited=sample.projected=0;
  },staticInk.svg);
  await action(next,cfg);
  const mesh=page.locator('canvas.album-mesh');
  await mesh.waitFor({state:'attached'});
  const cells=await mesh.evaluate(async image=>{
    const clock=image.getAnimations()[0];clock.pause();
    const total=+clock.effect.getTiming().duration;
    const c=image.getContext('2d',{willReadFrequently:true}),w=image.width,h=image.height,result=[];
    const step=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    for(const interval of [.24,.64]){
      clock.currentTime=total*interval;await step();
      const rgba=c.getImageData(0,0,w,h).data;
      let solid=0,dark=0,signature=0;
      for(let j=0;j<rgba.length;j+=16)if(rgba[j+3]>198){
        solid++;
        if(rgba[j]+rgba[j+1]+rgba[j+2]<630)dark++;
        signature=(signature+rgba[j]*(j%251)+rgba[j+1])%999983;
      }
      result.push({progress:Number(image.getAttribute('data-progress')),solid,dark,signature,
        hidden:image.getAttribute('aria-hidden'),pointer:getComputedStyle(image).pointerEvents});
    }
    clock.play();
    return result;
  });
  assert.ok(cells.every(c=>c.progress>0&&c.progress<1&&c.solid>400&&c.dark>40&&c.hidden==='true'&&c.pointer==='none'),
    'Both intermediate real projected canvas frames contain drawn media and remain noninteractive: '+JSON.stringify(cells));
  assert.notEqual(cells[0].signature,cells[1].signature);
  const captured=await page.evaluate(()=>({...window.__testFoldSurface}));
  assert.ok(captured.projected>=2,'The sheet has two painted and projected intermediate frames');
  if(staticInk.dismiss&&staticInk.omit)assert.deepEqual(captured.strokes,[],'Idle mouse-only × is not baked on the moving sheet');
  else assert.ok(captured.strokes.length>=2&&captured.composited>=2,
    'The actual front/back press-free printing is baked and projected onto the folded page: '+JSON.stringify(captured));
  for(const row of captured.strokes){
    assert.deepEqual(asRgb(row.color),asRgb(staticInk.stroke),'Use the same base ink for the static and baked ×');
    if(staticInk.dismiss){
      // The warm 28px face has a visible border, the optical inside remains light.
      const rim=row.halo.some(x=>x.r>=17&&x.r<=26&&x.luma.filter(v=>v.min<=224&&v.max>=174).length>=2);
      assert.ok(rim&&row.shell&&Math.abs(row.shell.radiusCSS-14)<.6&&row.shell.offset<2,
        'The touch-visible 28px circle is concentric with actual × page ink: '+JSON.stringify(row));
    }
    assert.ok(row.ink.filter(v=>v<188).length>=3&&row.paper.every(v=>v>212),
      'Actual fold texture has the sharp mark and bright transparent surroundings, not a gray chip: '+JSON.stringify(row));
  }
  console.log('PASS both live fold frames and their actual undecorated × paper pixels',cfg.width,JSON.stringify(cells.map(({progress,dark})=>({progress,dark}))));
}

async function checkConfirm(t,cfg){
  const {page,deletes,hold,photoState}=t;
  const leftDelete=page.locator(left+remove),rightDelete=page.locator(right+remove);
  await action(page.locator(left+rename),cfg);
  await page.locator('#photoRenameDialog[open]').waitFor();
  assert.equal(await page.locator('#photoRenameInput').inputValue(),'合成相册 1','The pencil remains its own original action');
  await action(page.locator('#photoRenameCancel'),cfg);
  await page.locator('#photoRenameDialog[open]').waitFor({state:'detached'});

  if(dismiss&&!cfg.mobile&&!cfg.key)await page.locator(left+' .album-photo').hover();
  await action(leftDelete,cfg);
  const dialog=page.locator('#siteConfirmDialog[open]'),cancel=page.locator('#siteConfirmCancel'),accept=page.locator('#siteConfirmAccept');
  await dialog.waitFor();
  assert.equal(await dialog.getAttribute('data-variant'),'danger');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'siteConfirmCancel');
  assert.match(await page.locator('#siteConfirmCopy').textContent(),/合成相册 1/);
  assert.deepEqual(deletes,[]);
  await dialog.evaluate(el=>{
    window.__qaConfirmedCancelClosed=false;
    el.addEventListener('close',()=>{window.__qaConfirmedCancelClosed=true;},{once:true});
  });
  await action(cancel,cfg);
  await dialog.waitFor({state:'detached'});
  await page.waitForFunction(()=>window.__qaConfirmedCancelClosed);
  assert.deepEqual(deletes,[],'Cancel never sends a request');
  if(!cfg.mobile)assert.ok(await leftDelete.evaluate(el=>el===document.activeElement),'Cancel returns focus to the same ×');

  if(dismiss&&!cfg.mobile&&!cfg.key)await page.locator(right+' .album-photo').hover();
  await action(rightDelete,cfg);
  await dialog.waitFor();
  assert.match(await page.locator('#siteConfirmCopy').textContent(),/合成相册 2/);
  assert.equal(await page.locator('#siteConfirmDialog[open]').count(),1);
  await action(accept,cfg);
  await page.waitForFunction(()=>document.querySelector('#siteConfirmAccept').matches(':disabled[aria-busy="true"]'));
  const rect=await accept.boundingBox();
  if(cfg.mobile){
    await page.touchscreen.tap(rect.x+rect.width/2,rect.y+rect.height/2);
    await page.touchscreen.tap(rect.x+rect.width/2,rect.y+rect.height/2);
  }else{
    await page.mouse.click(rect.x+rect.width/2,rect.y+rect.height/2);
    await page.keyboard.press('Enter');
  }
  assert.deepEqual(deletes,['control-fixture-2'],'One native confirmation makes exactly one synthetic request even when reactivated while busy');
  hold.release();
  await dialog.waitFor({state:'detached'});
  await page.waitForFunction(()=>document.querySelector('#albumPageStatus').textContent==='1–2 / 5');
  assert.equal(photoState.length,5);
  assert.equal(await page.locator('#photos [data-item="control-fixture-2"]').count(),0);
  assert.equal(await page.locator('#photoViewer[open]').count(),0);
  console.log('PASS distinct rename/delete, default cancel, focus, and one fake confirmed delete',cfg.width,cfg.label);
}


async function dismissMetrics(button){
  return button.evaluate(el=>{
    const s=getComputedStyle(el),face=getComputedStyle(el,'::before'),r=el.getBoundingClientRect(),path=el.querySelector('svg path');
    const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return {opacity:+s.opacity,pointer:s.pointerEvents,hit:!!hit&&el.contains(hit),
      rootBg:s.backgroundColor,rootShadow:s.boxShadow,outline:s.outlineStyle,outlineColor:s.outlineColor,
      faceBg:face.backgroundColor,faceBorder:face.borderTopColor,faceW:face.width,faceH:face.height,
      faceShape:face.borderRadius,facePointer:face.pointerEvents,faceBox:face.boxSizing,faceBW:[face.borderLeftWidth,face.borderRightWidth].map(parseFloat),faceBH:[face.borderTopWidth,face.borderBottomWidth].map(parseFloat),color:s.color,width:r.width,height:r.height,
      focus:el.matches(':focus-visible'),path:path?.getAttribute('d'),stroke:path?getComputedStyle(path).stroke:null};
  });
}
async function checkDismissSurface(page,first,second,firstScope,secondScope,keyboardFrom){
  const modes=await page.evaluate(()=>({
    fine:matchMedia('(hover: hover) and (pointer: fine)').matches,
    coarse:matchMedia('(any-pointer: coarse)').matches,
    forced:matchMedia('(forced-colors: active)').matches,
  }));
  const fineOnly=modes.fine&&!modes.coarse&&!modes.forced;
  const testOpacity=async (btn,visible)=>{
    await btn.evaluate((el,visible)=>new Promise((resolve,reject)=>{
      const start=performance.now();const sample=()=>{
        const s=getComputedStyle(el),expected=visible?+s.opacity>.999:+s.opacity<.001;
        if(expected&&s.pointerEvents===(visible?'auto':'none'))resolve();
        else if(performance.now()-start>1600)reject(new Error('Wrong dismissal state '+JSON.stringify([el.outerHTML,s.opacity,s.pointerEvents,visible])));
        else requestAnimationFrame(sample);
      };sample();
    }),visible);
    const surface=await dismissMetrics(btn);
    assert.match(surface.rootBg,/^rgba\(\d+, \d+, \d+, 0\)$/, 'The 44px hit itself must be transparent, including system-colored alpha zero');
    assert.equal(surface.rootShadow,'none');
    assert.ok(surface.width>=43.75&&surface.height>=43.75,'Preserve 44 CSS-pixel targets');
    const outer=(value,borders)=>parseFloat(value)+(surface.faceBox==='border-box'?0:borders[0]+borders[1]);
    assert.deepEqual([outer(surface.faceW,surface.faceBW),outer(surface.faceH,surface.faceBH),surface.faceShape,surface.facePointer],[28,28,'50%','none']);
    if(!visible)assert.equal(surface.hit,false,'Idle mouse-only control must not intercept clicks');
    if(!modes.forced)assert.match(surface.faceBg,/^rgba\(255, 254, 249, (?:0\.62|0\.85)\)$/,'Only neutral warm white translucent glass');
    if(visible&&surface.path)assert.ok(surface.stroke,'Album × is genuinely vector');
    return surface;
  };
  await first.scrollIntoViewIfNeeded();
  await page.mouse.move(2,2);
  await page.evaluate(()=>document.activeElement.blur());
  const idle=await testOpacity(first,!fineOnly);await testOpacity(second,!fineOnly);
  if(fineOnly){
    const inScope=async locator=>{
      await locator.scrollIntoViewIfNeeded();
      const point=await locator.evaluate(el=>{
        const r=el.getBoundingClientRect();
        for(const v of [0.55,0.35,0.72,0.88,0.18])for(const u of [.37,.62,.18,.81]){
          const x=r.left+r.width*u,y=r.top+r.height*v,hit=document.elementFromPoint(x,y);
          if(hit&&el.contains(hit)&&!hit.closest('button[data-space-delete]'))return {x,y};
        }
        return null;
      });
      assert.ok(point,'Find a genuine painted photo/row hit, not a sticky-header overlap');
      await page.mouse.move(point.x,point.y);
    };
    await inScope(firstScope);
    const firstShown=await testOpacity(first,true);
    assert.equal(firstShown.faceBg,idle.faceBg,'Card hover reveals the original neutral face');
    await testOpacity(second,false);
    await inScope(secondScope);
    await testOpacity(first,false);await testOpacity(second,true);
    await page.mouse.move(2,2);
  }
  await keyboardFrom.focus();
  // Real browser Tab traversal, not an injected keyboard event or click.
  let focused=false;
  for(let i=0;i<9;i++){
    await page.keyboard.press('Tab');
    if(await first.evaluate(el=>el===document.activeElement)){focused=true;break;}
  }
  assert.equal(focused,true,'The same native button must remain Tab-reachable even while mouse-only hidden');
  const focusedStyle=await testOpacity(first,true);
  assert.ok(focusedStyle.focus&&focusedStyle.outline!=='none'&&focusedStyle.outlineColor!==focusedStyle.faceBg,'Visible keyboard focus outline');
  if(fineOnly)await testOpacity(second,false);
  await page.evaluate(()=>document.activeElement.blur());
  await page.mouse.move(2,2);
  await testOpacity(first,!fineOnly);
  return {fineOnly,modes,metrics:idle};
}

async function checkTimelineDismiss(t,cfg){
  const {page,timelineDeletes,eventHold,eventState}=t;
  const initialAlbum=await page.locator('#albumPageStatus').textContent();
  await page.locator('.space-nav a[href="#timeline"]').click();
  await page.waitForURL('**/#timeline');
  const firstRow=page.locator('#events .space-event').filter({hasText:eventNames[0]});
  const otherRow=page.locator('#events .space-event').filter({hasText:eventNames[1]});
  const first=firstRow.getByRole('button',{name:'删除纪念日：'+eventNames[0]});
  const other=otherRow.getByRole('button',{name:'删除纪念日：'+eventNames[1]});
  // Make the order independent of which month the suite is run in.
  await page.locator('#eventOrder').selectOption('original');
  assert.deepEqual(await page.locator('#events .space-event b').allTextContents(),eventNames);
  const visuals=await checkDismissSurface(page,first,other,firstRow,otherRow,page.locator('#eventOrder'));
  const dialog=page.locator('#siteConfirmDialog[open]'),cancel=page.locator('#siteConfirmCancel'),accept=page.locator('#siteConfirmAccept');
  if(visuals.fineOnly&&!cfg.key)await firstRow.hover();
  await action(first,cfg);
  await dialog.waitFor();
  assert.match(await page.locator('#siteConfirmCopy').textContent(),new RegExp(eventNames[0]));
  assert.equal(await page.evaluate(()=>document.activeElement.id),'siteConfirmCancel');
  assert.deepEqual(timelineDeletes,[]);
  await dialog.evaluate(el=>{
    window.__qaDismissCancel=false;
    el.addEventListener('close',()=>{window.__qaDismissCancel=true;},{once:true});
  });
  if(cfg.mobile)await cancel.tap();else await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});await page.waitForFunction(()=>window.__qaDismissCancel);
  assert.deepEqual(timelineDeletes,[]);
  if(!cfg.mobile)assert.ok(await first.evaluate(el=>el===document.activeElement),'Cancel returns focus to same timeline button');
  if(visuals.fineOnly&&!cfg.key)await otherRow.hover();
  await action(other,cfg);
  await dialog.waitFor();
  assert.match(await page.locator('#siteConfirmCopy').textContent(),new RegExp(eventNames[1]));
  assert.equal(await page.locator('#siteConfirmDialog[open]').count(),1);
  await action(accept,cfg);
  await page.waitForFunction(()=>document.querySelector('#siteConfirmAccept').matches(':disabled[aria-busy="true"]'));
  const a=await accept.boundingBox();
  if(cfg.mobile){
    await page.touchscreen.tap(a.x+a.width/2,a.y+a.height/2);await page.touchscreen.tap(a.x+a.width/2,a.y+a.height/2);
  }else{
    await page.mouse.click(a.x+a.width/2,a.y+a.height/2);await page.keyboard.press('Enter');
  }
  assert.deepEqual(timelineDeletes,['dismiss-fixture-2'],'Only one synthetic DELETE even while being pressed repeatedly');
  eventHold.release();
  await dialog.waitFor({state:'detached'});
  await otherRow.waitFor({state:'detached'});
  assert.deepEqual(eventState.map(e=>e.title),[eventNames[0]]);
  assert.deepEqual(await page.locator('#events .space-event b').allTextContents(),[eventNames[0]]);
  assert.equal(await page.locator('#eventOrder').inputValue(),'original');
  assert.equal(await page.locator('#albumPageStatus').textContent(),initialAlbum,'Timeline deletion cannot reset an opened album spread');
  assert.equal(await page.locator('#photoViewer[open]').count(),0);
  console.log('PASS neutral timeline dismiss, not neighboring item, native keyboard/touch, one synthetic confirm',
    cfg.width,cfg.label,JSON.stringify(visuals.modes));
}


async function observeCaptionTexture(page){
  await page.addInitScript(()=>{
    const C=CanvasRenderingContext2D.prototype,N=window.Path2D;
    const fillText=C.fillText,fillRect=C.fillRect,fill=C.fill,stroke=C.stroke,arc=C.arc,roundRect=C.roundRect;
    const paths=new WeakMap(),pictures=new WeakMap(),positions=new WeakMap(),shapes=new WeakMap();
    const snapshot=window.__qaCaptionTexture={enabled:false,titles:[],pencil:null,rows:[]};

    const rectOf=Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect=function(){
      const box=Reflect.apply(rectOf,this,[...arguments]);
      if(snapshot.enabled&&this.matches('figure.album-photo')){
        const name=this.querySelector('.album-photo-name')?.textContent;
        if(snapshot.titles.includes(name))snapshot.lastPaperName=name;
      }
      return box;
    };
    function Tracked(p){const path=new N(p);if(typeof p==='string')paths.set(path,p);return path;}
    Object.setPrototypeOf(Tracked,N);Tracked.prototype=N.prototype;window.Path2D=Tracked;
    function topShape(ctx,x,y,rx,ry){
      if(!snapshot.enabled)return;
      const m=ctx.getTransform(),point=new DOMPoint(x,y).matrixTransform(m);
      const shapesNow=shapes.get(ctx.canvas)||[];
      shapesNow.push({x:point.x,y:point.y,r:Math.max(rx,ry)*Math.hypot(m.a,m.b)});
      shapes.set(ctx.canvas,shapesNow.slice(-15));
    }
    C.arc=function(x,y,r,...rest){topShape(this,x,y,r,r);return Reflect.apply(arc,this,[...arguments]);};
    if(roundRect)C.roundRect=function(x,y,w,h,...rest){
      topShape(this,x+w/2,y+h/2,w/2,h/2);return Reflect.apply(roundRect,this,[...arguments]);
    };
    C.fillRect=function(x,y,w,h){
      const out=Reflect.apply(fillRect,this,[...arguments]);
      if(snapshot.enabled&&String(this.fillStyle).toLowerCase()==='#ece0dd'&&w>15&&h>20)
        pictures.set(this.canvas,{bottom:y+h,matrix:this.getTransform(),source:snapshot.lastPaperName});
      return out;
    };

    function atPixel(ctx,x,y){
      if(x<0||y<0||x>=ctx.canvas.width||y>=ctx.canvas.height)return null;
      return [...ctx.getImageData(Math.floor(x),Math.floor(y),1,1).data];
    }
    C.fill=function(path,...rest){
      const pad=snapshot.enabled&&positions.has(this.canvas)&&shapes.get(this.canvas)?.at(-1);
      const before=pad&&atPixel(this,pad.x,pad.y);
      const done=Reflect.apply(fill,this,[...arguments]);
      if(before){
        const after=atPixel(this,pad.x,pad.y);
        pad.toneDelta=Math.max(pad.toneDelta||0,after.reduce((sum,x,j)=>sum+Math.abs(x-before[j]),0));
      }
      return done;
    };
    const exportPoint=(p,m)=>new DOMPoint(p[0],p[1]).matrixTransform(m);
    function pixelStats(ctx,left,top,right,bottom,mat){
      const bounds=[[left,top],[right,top],[right,bottom],[left,bottom]].map(p=>exportPoint(p,mat));
      const l=Math.max(0,Math.floor(Math.min(...bounds.map(p=>p.x)))),
        t=Math.max(0,Math.floor(Math.min(...bounds.map(p=>p.y)))),
        r=Math.min(ctx.canvas.width,Math.ceil(Math.max(...bounds.map(p=>p.x)))),
        b=Math.min(ctx.canvas.height,Math.ceil(Math.max(...bounds.map(p=>p.y))));
      if(l>=r||t>=b)return {dark:0,bounds:[l,t,r,b]};
      const image=ctx.getImageData(l,t,r-l,b-t).data;
      let dark=0,light=0,minimum=255;
      for(let i=0;i<image.length;i+=4){
        const avg=(image[i]+image[i+1]+image[i+2])/3;minimum=Math.min(minimum,avg);
        dark+=avg<183?1:0;light+=avg>218?1:0;
      }
      return {bounds:[l,t,r,b],dark,light,minimum};
    }
    C.fillText=function(value,x,y,max){
      const out=Reflect.apply(fillText,this,[...arguments]);
      const photo=snapshot.enabled&&pictures.get(this.canvas),mat=this.getTransform();
      if(!photo)return out;
      const prefix=String(value).replace(/…$/,'');
      const source=photo.source&&photo.source.startsWith(prefix)?photo.source:
        snapshot.titles.find(name=>prefix.length>=2&&name.startsWith(prefix));
      if(!source)return out;
      const text=String(value),m=this.measureText(text);
      const stop=x+Math.min(m.width,max||Infinity);
      const focalY=this.textBaseline==='middle'?y:y+(m.fontBoundingBoxDescent-m.fontBoundingBoxAscent)/2;
      const sourceY=new DOMPoint(0,photo.bottom).matrixTransform(photo.matrix).matrixTransform(mat.inverse()).y;
      const box={name:source,text,x,y,textCenter:focalY,imageBottom:sourceY,
        max:max||null,width:m.width,font:this.font,color:String(this.fillStyle),baseline:String(this.textBaseline),
        yGap:focalY-sourceY,pixels:pixelStats(this,x,focalY-9,stop,focalY+9,mat)};
      const prev={mat,box};positions.set(this.canvas,prev);
      snapshot.rows.push(box);
      return out;
    };
    C.stroke=function(path,...rest){
      const out=Reflect.apply(stroke,this,[...arguments]);
      if(!snapshot.enabled||!snapshot.pencil||paths.get(path)!==snapshot.pencil)return out;
      const prev=positions.get(this.canvas);if(!prev)return out;
      const m=this.getTransform(),c=new DOMPoint(12,12).matrixTransform(m);
      const local=c.matrixTransform(prev.mat.inverse());
      const outer=(shapes.get(this.canvas)||[]).filter(b=>Math.hypot(b.x-c.x,b.y-c.y)<2.5);
      prev.box.pencil={x:local.x,y:local.y,separation:local.y-prev.box.imageBottom,
        color:String(this.strokeStyle),containingRadius:Math.max(0,...outer.map(s=>s.r/Math.hypot(prev.mat.a,prev.mat.b))),
        tintDelta:Math.max(0,...outer.map(s=>s.toneDelta||0)),
        pixels:pixelStats(this,4,4,20,20,m)};
      return out;
    };
  });
}

async function inspectCaptionDom(page){
  return page.evaluate(()=>{
    return [...document.querySelectorAll('#photos > .album-leaf > figure.album-photo')].map(figure=>{
      const leaf=figure.parentElement,name=figure.querySelector('.album-photo-name'),
        image=figure.querySelector('img'),holder=image.parentElement,edit=figure.querySelector('[data-space-rename]'),
        remove=figure.querySelector('[data-space-delete]'),stroke=edit.querySelector('svg path');
      const css=getComputedStyle(name),paper=figure.getBoundingClientRect(),style=getComputedStyle(figure);
      const transform=style.transform==='none'?null:new DOMMatrix(style.transform);
      const angle=transform?Math.atan2(transform.b,transform.a):((parseFloat(style.rotate)||0)*Math.PI/180);
      const xy=e=>{
        const b=e.getBoundingClientRect(),x=b.x+b.width/2-(paper.x+paper.width/2),
          y=b.y+b.height/2-(paper.y+paper.height/2);
        return {x:x*Math.cos(angle)+y*Math.sin(angle),y:-x*Math.sin(angle)+y*Math.cos(angle),w:e.offsetWidth,h:e.offsetHeight};
      };
      const cssFont=(node)=>{
        const cs=getComputedStyle(node),ctx=document.createElement('canvas').getContext('2d');
        ctx.font=[cs.fontStyle,cs.fontWeight,cs.fontSize,cs.fontFamily].join(' ');
        const chars=Array.from(node.textContent),fullWidth=ctx.measureText(node.textContent).width;
        let visible=chars.length;
        if(fullWidth>node.clientWidth+1){
          while(visible>0&&ctx.measureText(chars.slice(0,visible).join('')+'…').width>node.clientWidth)visible--;
        }
        return {norm:ctx.font,raw:cs.font,fullWidth,visible};
      };
      const imgBottom=xy(holder).y+holder.offsetHeight/2;
      return {side:leaf.classList.contains('is-right')?'right':'left',id:edit.dataset.item,
        name:name.textContent,capWidth:name.clientWidth,fullWidth:cssFont(name).fullWidth,font:cssFont(name).norm,
        rawFont:cssFont(name).raw,visibleChars:cssFont(name).visible,color:css.color,overflow:css.textOverflow,overflowX:css.overflowX,select:css.userSelect,
        textGap:xy(name).y-imgBottom,editGap:xy(edit).y-imgBottom,textX:xy(name).x-name.offsetWidth/2,
        pencilX:xy(edit).x,pencil:stroke.getAttribute('d'),pencilColor:getComputedStyle(stroke).stroke,
        rename:xy(edit),remove:xy(remove),imageBox:xy(holder)};
    });
  });
}


const captionTitles=[
  '春雾','那年初夏在雨后散步遇见一条很少人走过的小路然后看到很多月光',
  'I','A very long notebook title near the quiet footpath in late October or early November',
  '树影','Quiet blue','最后一页也要保持同样位置不能因为右边空页而打断图下注释'
];
const captionLastSvg='<svg xmlns="http://www.w3.org/2000/svg" width="323" height="455" viewBox="0 0 323 455"><rect width="323" height="455" fill="#547d7e"/><circle cx="140" cy="85" r="30" fill="#f6dd9a"/><path d="M0 455V210l120 70 48-54 155 93v136z" fill="#e1e2ca"/></svg>';
function captionFixture(){
  return captionTitles.map((name,i)=>({id:'control-fixture-'+(i+1),name,mime:'image/svg+xml',
    createdAt:new Date(Date.UTC(2026,4,23-i)).toISOString()}));
}
async function checkCaptionCase(browser,cfg){
  const mode={...cfg,caption:true};
  const t=await setup(browser,mode),{page,ctx}=t;
  const css=page.waitForResponse(r=>new URL(r.url()).pathname==='/space.css').catch(e=>e);
  try{
    const response=await page.goto(origin+'/#memories',{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200);
    if(wantedIndex)assert.equal(digest(await response.body()),wantedIndex,'Read exact caption source');
    const style=await css;
    if(style instanceof Error)throw style;
    assert.equal(style.status(),200);
    if(wantedCss)assert.equal(digest(await style.body()),wantedCss);
    await page.locator('#albumBook').waitFor();
    const next=page.locator('#albumNext'),prev=page.locator('#albumPrev');
    await action(next,mode);
    async function waitSpread(status){
      await page.waitForFunction(text=>document.querySelector('#albumVolume').matches('[data-book-shape="open"]:not([aria-busy])')&&
        document.querySelector('#albumPageStatus').textContent===text&&[...document.querySelectorAll('#photos .album-photo img')].every(im=>im.complete&&im.naturalWidth>0),status);
    }
    let state='1–2 / 7';
    await waitSpread(state);
    const allDom=new Map(),frames=[];
    async function remember(){
      await page.evaluate(()=>document.fonts.ready.then(()=>true));
      const photos=await inspectCaptionDom(page);
      assert.ok(photos.length>0);
      for(const row of photos){
        assert.equal(row.select,'none');
        assert.ok(row.rename.w>=44&&row.rename.h>=44&&row.remove.w>=44&&row.remove.h>=44);
        assert.ok(row.rename.x<row.remove.x,'Pencil stays left of the original ×');
        assert.ok(row.capWidth>0&&row.overflow==='ellipsis'&&row.overflowX==='hidden');
        allDom.set(row.name,row);
      }
      return photos;
    }
    const initial=await remember();
    assert.deepEqual(initial.map(r=>[r.side,r.name]),[['left',captionTitles[0]],['right',captionTitles[1]]]);
    await page.evaluate(({titles,pencil})=>Object.assign(window.__qaCaptionTexture,{enabled:true,titles,pencil,rows:[]}),
      {titles:captionTitles,pencil:initial[0].pencil});
    async function flip(control,target,expectPairs){
      await page.evaluate(()=>window.__qaCaptionTexture.rows.length=0);
      await action(control,mode);
      const mesh=page.locator('canvas.album-mesh');
      await mesh.waitFor({state:'attached'});
      const optical=await mesh.evaluate(async image=>{
        const move=image.getAnimations()[0],last=move.currentTime,duration=+move.effect.getTiming().duration;
        move.pause();await move.ready;
        const c=image.getContext('2d',{willReadFrequently:true}),signature=[];
        for(const ratio of [.24,.64]){
          move.currentTime=duration*ratio;
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          const data=c.getImageData(0,0,image.width,image.height).data;
          let ink=0,dark=0;
          for(let i=0;i<data.length;i+=28)if(data[i+3]>197){
            ink=(ink+data[i]*(i%239)+data[i+2])%999983;
            if(data[i]+data[i+1]+data[i+2]<632)dark++;
          }
          signature.push({ink,dark,ratio,progress:+image.dataset.progress});
        }
        move.currentTime=last;move.play();
        return signature;
      });
      assert.ok(optical.every(frame=>frame.dark>20&&Math.abs(frame.progress-frame.ratio)<.02)&&optical[0].ink!==optical[1].ink,
        'Both physically painted page-turn frames remain alive and show nonblank content');
      const got=await page.evaluate(()=>window.__qaCaptionTexture.rows);
      const mapped=got.filter(row=>expectPairs.includes(row.name));
      assert.deepEqual([...new Set(mapped.map(row=>row.name))].sort(),expectPairs.slice().sort(),
        'The measured texture rendered both source captions for this actual fold: '+JSON.stringify(got));
      frames.push(...mapped);
      await waitSpread(target);await remember();
    }
    await flip(next,'3–4 / 7',captionTitles.slice(1,3));
    await flip(prev,state,captionTitles.slice(1,3));
    await flip(next,'3–4 / 7',captionTitles.slice(1,3));
    await flip(next,'5–6 / 7',captionTitles.slice(3,5));
    await flip(next,'7 / 7',captionTitles.slice(5,7));
    assert.ok(await page.locator('#albumNext').isDisabled(),'Odd tail cannot wrap or close');
    assert.equal(await page.locator(right+' .album-photo-name').count(),0,'Odd tail paper has no phantom caption');
    assert.equal(allDom.get(captionTitles[6]).side,'left');
    const evidence=frames.map(row=>{
      const dom=allDom.get(row.name);assert.ok(dom,'There is a matching live photo for '+row.name);
      const tooLong=dom.fullWidth>dom.capWidth+1;
      return {name:dom.name,side:dom.side,live:[dom.textGap,dom.editGap,dom.capWidth],baked:[row.yGap,row.pencil?.separation,Math.min(row.width,row.max||Infinity)],
        expectedFont:dom.font,renderFont:row.font,expectedColor:dom.color,renderColor:row.color,
        expectedStroke:dom.pencilColor,renderStroke:row.pencil?.color,end:row.text,tooLong,
        titlePixels:row.pixels.dark,pencilPixels:row.pencil?.pixels.dark,shell:row.pencil?.containingRadius,
        shellTint:row.pencil?.tintDelta,visibleChars:dom.visibleChars,
        expectedX:dom.textX,actualX:row.x,expectedPencilX:dom.pencilX,actualPencilX:row.pencil?.x};
    });
    console.log('Caption measurements',cfg.width,JSON.stringify(evidence.filter((row,i,a)=>a.findIndex(x=>x.name===row.name)===i)));
    for(const row of evidence){
      assert.ok(Math.abs(row.baked[0]-row.live[0])<=2.2&&Math.abs(row.baked[1]-row.live[1])<=2.2,
        'Match both caption and pencil height relative to their own picture: '+JSON.stringify(row));
      assert.match(row.expectedFont,/\d/);assert.equal(row.renderFont,row.expectedFont,'Use the live computed face, size and weight');
      assert.deepEqual(asRgb(row.renderColor),asRgb(row.expectedColor),'Keep actual title ink color in the paper raster');
      assert.deepEqual(asRgb(row.renderStroke),asRgb(row.expectedStroke),'Keep the real pencil stroke in the paper raster');
      assert.ok(row.titlePixels>3&&row.pencilPixels>3&&row.shell>5&&row.shellTint>=2,'Actual title pixels and the light button surround its pencil during fold');
      assert.ok(Math.abs(row.actualX-row.expectedX)<=2.2&&Math.abs(row.actualPencilX-row.expectedPencilX)<=2.2,
        'Same horizontal beginning of the live caption and center of the pencil on the paper: '+JSON.stringify(row));
      assert.ok(row.baked[2]<=row.live[2]+1.5,'Drawn caption never overprints the action buttons');
      if(row.tooLong){
        assert.ok(row.end.endsWith('…')&&row.name.startsWith(row.end.slice(0,-1))&&
          Math.abs(Array.from(row.end.slice(0,-1)).length-row.visibleChars)<=1,
          'Long captions show exactly one real ellipsis in the baked paper, never a wider title: '+JSON.stringify(row));
      }else assert.equal(row.end,row.name,'A title that fits is shown in full');
    }
    const tail=page.locator(left+rename);
    await action(tail,mode);
    const editor=page.locator('#photoRenameDialog[open]');
    await editor.waitFor();
    assert.equal(await page.locator('#photoRenameInput').inputValue(),captionTitles[6],'Editing still gives full original title instead of an ellipsis');
    await action(page.locator('#photoRenameCancel'),mode);
    await editor.waitFor({state:'detached'});
    if(!mode.mobile)await page.waitForFunction(()=>document.activeElement.matches('[data-space-rename]'));
    const cutoff=page.locator(left+remove);
    if(mode.mobile)await cutoff.tap();
    else {await tail.focus();await page.keyboard.press('Tab');await page.keyboard.press('Enter');}
    await page.locator('#siteConfirmDialog[open]').waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'siteConfirmCancel');
    await action(page.locator('#siteConfirmCancel'),mode);
    await page.locator('#siteConfirmDialog[open]').waitFor({state:'detached'});
    assert.deepEqual(t.requests.filter(([,p,m])=>m!=='GET'),[],'Never delete or rename even a synthetic photo in this layout test');
    assert.equal(await page.locator('#albumPageStatus').textContent(),'7 / 7');
    assert.deepEqual(t.errors,[]);assert.deepEqual(t.blocked,[]);assert.deepEqual(await ctx.cookies(),[]);
    console.log('PASS live and projected left/right caption metrics, long/short CJK and Latin, odd page, original edit, × and keyboard',cfg.width,cfg.label);
  }finally{t.hold.release();t.uploadHold.release();t.eventHold.release();await ctx.close();}
}


async function checkCase(browser,cfg){
  const t=await setup(browser,cfg),{page,ctx}=t;
  try{
    const css=page.waitForResponse(r=>new URL(r.url()).pathname==='/space.css').catch(error=>error);
    const bundle=!dismissOnly&&wantedBundle&&!cfg.reduced&&!cfg.forced&&!cfg.noGpu&&!baselineOnly?
      page.waitForResponse(r=>new URL(r.url()).pathname==='/album-glass.js',{timeout:24000}).catch(error=>error):null;
    const response=await page.goto(origin+'/#memories',{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200);
    if(wantedIndex)assert.equal(digest(await response.body()),wantedIndex,'Read exact release HTML');
    const style=await css;
    if(style instanceof Error)throw style;
    assert.equal(style.status(),200);
    if(wantedCss)assert.equal(digest(await style.body()),wantedCss,'Read exact release CSS');
    await page.locator('#albumBook').waitFor();
    if(!dismissOnly)await checkUpload(page,cfg);
    if(bundle){
      const asset=await bundle;if(asset instanceof Error)throw asset;
      assert.equal(asset.status(),200);
      assert.equal(digest(await asset.body()),wantedBundle,'Read the exact official component bundle');
    }
    if(!dismissOnly&&!baselineOnly&&cfg.name==='desktop')await checkBusyUpload(t,cfg);
    const next=page.locator('#albumNext'),prev=page.locator('#albumPrev');
    await action(next,cfg);
    const spread=count=>page.waitForFunction(count=>document.querySelector('#albumVolume')
      .matches('[data-book-shape="open"]:not([aria-busy])')&&document.querySelector('#albumPageStatus').textContent===count,count);
    await spread('1–2 / 6');
    await page.waitForFunction(()=>document.querySelectorAll('#photos > .album-leaf img').length===2&&
      [...document.querySelectorAll('#photos > .album-leaf img')].every(el=>el.complete&&el.naturalWidth>0));
    const crossLeft=page.locator(left+remove),crossRight=page.locator(right+remove);
    let print;
    if(dismiss){
      const visual=await checkDismissSurface(page,crossLeft,crossRight,page.locator(left+' .album-photo'),
        page.locator(right+' .album-photo'),page.locator('#albumBook'));
      print={...visual.metrics,svg:visual.metrics.path,omit:visual.fineOnly,dismiss:true};
      console.log('PASS neutral album dismiss only revealed on same item, focus, or touch',cfg.width,cfg.label,JSON.stringify(visual.modes));
    }else if(!cfg.forced){
      print=await buttonInk(page,crossLeft,'left rest');
      assert.equal((await buttonInk(page,crossRight,'right rest')).svg,print.svg);
      if(!cfg.mobile){
        await crossLeft.hover();
        await buttonInk(page,crossLeft,'left hover');
        await page.mouse.move(3,4);
        await page.locator(left+rename).focus();
        await page.keyboard.press('Tab');
        await buttonInk(page,crossLeft,'left keyboard focus');
      }
    }else{
      assert.equal(await crossRight.getAttribute('aria-label'),'删除照片：合成相册 2');
    }
    if((!cfg.forced&&(cfg.name==='desktop'||cfg.name==='phone'||cfg.name==='reduced'||cfg.name==='narrow'))||(dismiss&&cfg.forced)){
      // Blur the test-focused button so the fold only inherits the resting printed ink.
      await page.locator('#albumBook').focus();
      await foldPixels(page,next,cfg,print);
      await spread('3–4 / 6');
      await action(prev,cfg);await spread('1–2 / 6');
    }
    await checkConfirm(t,cfg);
    if(dismiss)await checkTimelineDismiss(t,cfg);
    assert.ok(t.photosRead.size>=2);
    assert.deepEqual(t.errors,[]);assert.deepEqual(t.blocked,[]);
    assert.equal(t.requests.filter(([,p,m])=>m!=='GET').length,
      (dismiss?1:0)+(!dismissOnly&&!baselineOnly&&cfg.name==='desktop'?2:1));
    assert.deepEqual(await ctx.cookies(),[]);
  }finally{t.hold.release();t.uploadHold.release();t.eventHold.release();await ctx.close();}
}

const cases={
  desktop:{name:'desktop',width:1280,label:'mouse + keyboard'},
  phone:{name:'phone',width:390,mobile:true,label:'native touch'},
  compact:{name:'compact',width:640,mobile:true,label:'compact tablet native touch'},
  reduced:{name:'reduced',width:320,mobile:false,key:true,reduced:true,member:true,label:'keyboard reduced'},
  narrow:{name:'narrow',width:320,mobile:true,reduced:true,member:true,label:'native touch reduced'},
  forced:{name:'forced',width:390,mobile:true,forced:true,label:'forced colors'},
  'no-gpu':{name:'no-gpu',width:390,mobile:true,noGpu:true,label:'WebGL unavailable'},
};
async function main(){
  if(choose)assert.ok(Object.hasOwn(cases,choose),'Unknown case '+choose);
  const enabled=captionOnly?[cases.desktop,cases.compact,cases.phone,cases.narrow]:Object.values(cases).filter(c=>c.name!=='compact'&&(dismiss||c.name!=='narrow'));
  for(const cfg of choose?[cases[choose]]:enabled){
    const launch=fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'};
    if(cfg.noGpu)launch.args=['--disable-webgl','--disable-webgl2'];
    const browser=await chromium.launch(launch);
    try{await (captionOnly?checkCaptionCase(browser,cfg):checkCase(browser,cfg));}finally{await browser.close();}
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
