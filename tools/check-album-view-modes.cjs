
'use strict';

// Test only the original local static site, with no user session, uploads or data.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {createHash}=require('node:crypto');
const {chromium}=require('playwright');
const ORIGIN='http://localhost:3010';
const publicFiles=new Map([['/','text/html'],['/space.css','text/css'],['/motion.js','text/javascript'],
  ['/together.js','text/javascript'],['/album-glass.js','text/javascript'],['/lake.svg','image/svg+xml']]);
const statics=new Map(),hashByRoute={'/':'index','/space.css':'css','/motion.js':'motion','/together.js':'together','/album-glass.js':'bundle'};
const arg=name=>process.argv.find(v=>v.startsWith('--'+name+'='))?.split('=')[1];
const baseline=process.argv.includes('--book-baseline');
const staging=process.argv.includes('--staged');
const stagePrefix='frontend-react/dist-space-glass/check-album-view-modes'+(arg('stage')==='release'?'-release':arg('stage')==='final'?'-final':'');
const stageFiles=new Map([['/',stagePrefix+'.html'],['/space.css',stagePrefix+'.css'],['/motion.js',stagePrefix+'-motion.js']]);
const dimensions=[[480,300],[288,460],[392,392],[520,259],[292,455],[315,470],[560,345]];
const names=['小雨','山顶的云与午后在长路散步的记忆','I','An afternoon very long album caption for wide previews','旧街','Quiet water','末页星光'];
const dates=['2026-06-28','2026-06-25','2026-05-14','2026-05-09','2026-04-25','2026-04-20','2026-03-07'];
const photoID=i=>'test-album-mode-'+(i+1);
const expectedOrder=names.map((_,i)=>photoID(i));
const photoRows=names.map((name,index)=>({id:photoID(index),name,mime:'image/svg+xml',createdAt:dates[index]+'T12:00:00Z'}));
const shuffle=[3,0,4,1,6,2,5];
const fixtures={
  zero:[],one:[photoRows[0]],multi:shuffle.map(i=>photoRows[i]),
};
const assetImage=i=>{
  const [w,h]=dimensions[i],u=Math.round(Math.min(w,h)*.09),colors=['#ef4268','#1ad9d1','#61ed4c','#3e61ff'];
  const corners=[[0,0],[w-u,0],[0,h-u],[w-u,h-u]].map(([x,y],k)=>
    '<rect x="'+x+'" y="'+y+'" width="'+u+'" height="'+u+'" fill="'+colors[k]+'"/>').join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'">'+
    '<rect width="'+w+'" height="'+h+'" fill="'+['#42656d','#866175','#658255','#7d6e49','#4a6c91','#66587a','#346858'][i]+'"/>'+corners+
    '<circle cx="'+w*.59+'" cy="'+h*.41+'" r="'+Math.round(Math.min(w,h)*.15)+'" fill="#f8e7ad"/></svg>';
};
const imagePNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZM0AAAAASUVORK5CYII=';
const localPhotos=new Map(expectedOrder.map((id,i)=>[id,assetImage(i)]));
const CHROME=x=>fs.existsSync(x.executablePath())?{}:{channel:'chrome'};
async function readPublic(){
  for(const [pathname,type] of publicFiles){
    const response=await fetch(ORIGIN+pathname,{redirect:'error',signal:AbortSignal.timeout(9000)});
    assert.equal(response.status,200);
    const body=staging&&stageFiles.has(pathname)?fs.readFileSync(stageFiles.get(pathname)):Buffer.from(await response.arrayBuffer()),key=hashByRoute[pathname],sha=createHash('sha256').update(body).digest('hex');
    const strict=key&&arg('expect-'+key);
    if(strict)assert.equal(sha,strict.toLowerCase(),'Read exact real 3010 '+pathname);
    const headers=Object.fromEntries([...response.headers].filter(([key])=>/^(content-security-policy|x-content-type-options|referrer-policy|cross-origin-(embedder|opener|resource)-policy)$/.test(key)));
    statics.set(pathname,{body,headers:{...headers,'content-type':type+'; charset=utf-8'}});
    if(key)console.log(staging&&stageFiles.has(pathname)?'Exact staged asset':'Exact public asset',key,sha);
  }
}
async function setup(browser,cfg,data='multi'){
  const context=await browser.newContext({viewport:{width:cfg.width,height:cfg.height??850},forcedColors:cfg.forced?'active':'none',
    hasTouch:!!cfg.touch,isMobile:!!cfg.touch,reducedMotion:cfg.reduced?'reduce':'no-preference',
    deviceScaleFactor:cfg.dpr??1,serviceWorkers:'block'});
  const photos=fixtures[data].map(row=>({...row})),errors=[],blocked=[],mutations=[],reads=[];
  const member={id:'synthetic-album-mode-user',username:'fake-view-mode',displayName:'合成相册用户',
    gender:'female',role:cfg.admin?'admin':'member',active:true};
  const fakeMutation={allow:!!cfg.allow,uploadIndex:0};
  let releaseMedia;const heldMedia=new Promise(resolve=>{releaseMedia=resolve});
  await context.routeWebSocket('**/*',socket=>{blocked.push('unexpected websocket');return socket.close();});
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),method=req.method(),p=url.pathname;
    const fail=msg=>{blocked.push(msg);return route.abort()};
    if(url.origin!==ORIGIN)return fail('cross-source '+url.origin);
    if(method==='GET'&&statics.has(p))return route.fulfill(statics.get(p));
    if(method==='GET'&&['/diary.js','/arcade.js','/travel-checklist.js','/mobile-games.js','/couple-wheel.js'].includes(p))return route.fulfill({status:200,contentType:'text/javascript',body:''}); // Outside this synthetic album fixture.
    if(method==='GET'&&p==='/favicon.ico')return route.fulfill({status:204,body:''});
    if(method==='GET'&&p==='/__layout-preview'&&cfg.wrapper)return route.fulfill({status:200,body:fs.readFileSync('public/layout-preview.html'),contentType:'text/html; charset=utf-8'});
    if(method==='HEAD'&&p==='/__layout-preview')return route.fulfill(cfg.wrapper?{status:200,headers:{'X-Layout-Preview':'iphone15pro'}}:{status:404,body:''});
    const res=(json,status=200)=>route.fulfill({status,json});
    if(method==='GET'){
      if(p==='/api/state')return cfg.anonymous?res({error:'合成未登录'},401):res({settings:{},anniversaries:cfg.anniversaries||[],photos});
      if(p==='/api/me'||p==='/api/profile')return cfg.anonymous?res({error:'合成未登录'},401):res(member);
      if(p==='/api/together')return res({me:member,pair:null,partner:null,pairEligibility:'unpaired'});
      if(p==='/api/danmaku')return res({paired:false,scope:null,messages:[],serverNow:Date.now(),permanent:null});
      if(['/api/login-background','/api/site-logo'].includes(p))return res({},404);
      if(p==='/api/login/challenge'&&cfg.anonymous)return res({id:'1'.padStart(48,'0'),image:'data:image/png;base64,'+imagePNG});
      const id=p.match(/^\/api\/photos\/(test-album-mode-\d+|mock-mode-upload-[12])$/)?.[1];
      if(id&&(localPhotos.has(id)||id.startsWith('mock-mode-upload-'))){
        reads.push(id);
        if(id===cfg.delayPhoto)await heldMedia;
        return localPhotos.has(id)?route.fulfill({contentType:'image/svg+xml',body:localPhotos.get(id)}):
          route.fulfill({contentType:'image/png',body:Buffer.from(imagePNG,'base64')});
      }
      return fail(method+' '+p);
    }
    if(!fakeMutation.allow||cfg.anonymous)return fail(method+' '+p);
    const id=p.match(/^\/api\/photos\/(test-album-mode-[1-7]|mock-mode-upload-[12])$/)?.[1];
    const photo=id&&photos.find(item=>item.id===id);
    if(method==='POST'&&p==='/api/photos'){
      const content=req.postDataJSON();
      if(!/^mode-fixture-[12]\.png$/.test(content?.name)||content.data!=='data:image/png;base64,'+imagePNG)
        return fail('non-fixture upload');
      const record={id:'mock-mode-upload-'+(++fakeMutation.uploadIndex),name:content.name,mime:'image/png',
        createdAt:'2026-07-0'+fakeMutation.uploadIndex+'T12:00:00Z'};
      mutations.push({method,id:record.id,name:record.name});photos.unshift(record);
      return res({ok:true,...record});
    }
    if(method==='PATCH'&&photo){
      const payload=req.postDataJSON();
      if(typeof payload?.name!=='string'||!payload.name.startsWith('合成更名'))return fail('non-fixture rename');
      photo.name=payload.name;mutations.push({method,id,name:photo.name});return res({id,name:photo.name,mime:photo.mime,createdAt:photo.createdAt});
    }
    if(method==='DELETE'&&photo){
      mutations.push({method,id});photos.splice(photos.indexOf(photo),1);return res({ok:true});
    }
    return fail(method+' '+p);
  });
  if(cfg.noCanvas)await context.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,options){
      return type==='2d'&&options?.alpha===false?null:original.apply(this,arguments);
    };
  });
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(11000);
  const end=async()=>{
    const cookies=await context.cookies();await context.close();
    assert.deepEqual(cookies,[],'Shared user sign-in sessions are not used by fixtures');
    assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
  };
  let inner=page;
  if(cfg.wrapper){
    await page.goto(ORIGIN+'/__layout-preview');
    const handle=await page.locator('iframe').elementHandle();
    inner=await handle.contentFrame();
    await inner.locator('html[data-local-iphone-frame]').waitFor({state:'attached'});
    await inner.locator('#uploadPhoto').waitFor();
    assert.deepEqual(await inner.evaluate(()=>[innerWidth,innerHeight]),[393,852]);
    await inner.locator('.space-nav a[href="#memories"]').click();
  }
  return {page:inner,context,cfg,photos,reads,mutations,end,releaseMedia};
}
const firstPage=(page)=>page.locator('#albumVolume[data-book-shape="open"]:not([aria-busy])');
const action=(f,loc)=>f.cfg.touch?loc.tap():f.cfg.keys?loc.press('Enter'):loc.click();
const deck=(page)=>page.locator('#photos > .album-leaf .album-photo img[data-album-photo]');
const ids=(page)=>deck(page).evaluateAll(images=>images.map(e=>e.dataset.albumPhoto));
async function openFixture(f){
  const response=await f.page.goto(ORIGIN+'/#memories',{waitUntil:'domcontentloaded'});
  assert.equal(response.status(),200);
  await f.page.locator(f.cfg.anonymous?'#login':'#app').waitFor();
  if(!f.cfg.anonymous)await f.page.locator('#uploadPhoto').waitFor();
}
async function spread(f,status,expected){
  await f.page.waitForFunction(expected=>document.querySelector('#albumVolume').matches('[data-book-shape="open"]:not([aria-busy])')&&
    document.querySelector('#albumPageStatus')?.textContent===expected&&[...document.querySelectorAll('#photos .album-photo img')].every(im=>im.complete&&im.naturalWidth>0),status);
  assert.deepEqual(await ids(f.page),expected);
}
async function inspectShowSource(f,index){
  const p=f.page;
  await p.waitForFunction(source=>{
    const el=document.querySelector('#viewerImage');return el.complete&&el.naturalWidth>0&&new URL(el.src).pathname===source;
  },'/api/photos/'+photoID(index));
  const fact=await p.locator('#viewerImage').evaluate(e=>({w:e.naturalWidth,h:e.naturalHeight,fit:getComputedStyle(e).objectFit}));
  assert.deepEqual([fact.w,fact.h],dimensions[index]);assert.equal(fact.fit,'contain');
}
async function chooserOnce(f){
  const p=f.page;
  const count={n:0},bump=()=>count.n++;
  p.on('filechooser',bump);
  try{
    const wait=p.waitForEvent('filechooser');
    await action(f,p.locator('#uploadPhoto'));
    const picker=await wait;
    assert.ok(picker.isMultiple());assert.equal(await picker.element().evaluate(e=>e.id),'file');
    await picker.setFiles([]);
    assert.equal(count.n,1);
  }finally{p.off('filechooser',bump);}
}
async function confirmCanceledOnBook(f){
  const p=f.page,photo=deck(p).first(),loc=p.locator('#photos .album-photo').first();
  const edit=loc.locator('[data-space-rename="photo"]');
  const rowTitle=await loc.locator('.album-photo-name').textContent();
  await action(f,edit);
  const dialog=p.locator('#photoRenameDialog[open]');
  await dialog.waitFor();
  assert.equal(await p.locator('#photoRenameInput').inputValue(),rowTitle);
  await action(f,p.locator('#photoRenameCancel'));await dialog.waitFor({state:'detached'});
  if(f.cfg.touch)await loc.locator('[data-space-delete="photo"]').tap();
  else {
    await edit.focus();await p.keyboard.press('Tab');await p.keyboard.press('Enter');
  }
  const confirm=p.locator('#siteConfirmDialog[open]');
  await confirm.waitFor();
  assert.equal(await p.evaluate(()=>document.activeElement.id),'siteConfirmCancel');
  await action(f,p.locator('#siteConfirmCancel'));await confirm.waitFor({state:'detached'});
  assert.ok(await photo.isVisible());
  assert.deepEqual(f.mutations,[]);
}
async function bookOriginal(browser,cfg,data){
  const f=await setup(browser,cfg,data),p=f.page;
  try{
    await openFixture(f);
    if(data==='zero'){
      await p.locator('#albumEmpty').waitFor();
      assert.equal(await p.locator('#albumBook').isVisible(),false);
      assert.equal(f.reads.length,0);
      await chooserOnce(f);console.log('PASS original empty album and one native multiple chooser',cfg.width);return;
    }
    const volume=p.locator('#albumVolume'),next=p.locator('#albumNext'),prev=p.locator('#albumPrev'),book=p.locator('#albumBook');
    await volume.locator('.album-cover').waitFor();
    assert.equal(await volume.getAttribute('data-book-shape'),'closed');
    assert.ok(await prev.isDisabled());assert.equal(await p.locator('#albumNextLabel').textContent(),'翻开相册');
    assert.equal(await p.locator('#albumClose').count(),0,'A separate close-book control must not return');
    if(baseline) assert.equal(await p.locator('[data-album-mode],#albumViewModes').count(),0,'Baseline has only the original book interface');
    assert.equal(await p.locator('#photos .album-cover svg.album-stamp').count(),1);
    await action(f,next);
    if(data==='one'){
      await spread(f,'1 / 1',expectedOrder.slice(0,1));
      assert.ok(await next.isDisabled());
      assert.ok(await p.locator('#photos > .album-leaf.is-right').isVisible());
      assert.equal(await p.locator('#photos > .album-leaf.is-right img').count(),0);
      await action(f,prev);await p.locator('#albumVolume[data-book-shape="closed"]').waitFor();
      assert.deepEqual(f.mutations,[]);
      console.log('PASS original single picture and empty literal second sheet',cfg.width);return;
    }
    await spread(f,'1–2 / 7',expectedOrder.slice(0,2));
    const original=p.locator('#photos > .album-leaf.is-left button[data-view-photo]');
    await action(f,original);await p.locator('#photoViewer[open]').waitFor();await inspectShowSource(f,0);
    await action(f,p.locator('#nextPhoto'));await inspectShowSource(f,1);
    await p.keyboard.press('Escape');await p.locator('#photoViewer[open]').waitFor({state:'detached'});
    await p.waitForFunction(()=>document.activeElement.matches('#photos [data-view-photo="1"]')); // Motion returns focus to the photo just viewed, not necessarily the original opener.
    await book.press('ArrowRight');await spread(f,'3–4 / 7',expectedOrder.slice(2,4));
    await action(f,next);await spread(f,'5–6 / 7',expectedOrder.slice(4,6));
    await action(f,next);await spread(f,'7 / 7',expectedOrder.slice(6));
    assert.ok(await next.isDisabled(),'End does not close or wrap');
    await basicSelect(f,'photoPeriod','2026-05');
    await spread(f,'1–2 / 2',expectedOrder.slice(2,4));
    await confirmCanceledOnBook(f);
    await action(f,prev);await p.locator('#albumVolume[data-book-shape="closed"]').waitFor();
    assert.equal(await p.locator('#photoPeriod').inputValue(),'2026-05');
    await chooserOnce(f);assert.deepEqual(f.mutations,[]);
    assert.equal(new URL(p.url()).hash,'#memories');
    console.log('PASS existing book sort, month, last leaf, view, keyboard, rename/delete cancel, and upload chooser',cfg.width);
  }finally{await f.end();}
}
async function basicSelect(f,id,value) {
  const p=f.page,native=p.locator('#'+id);
  const box=p.locator('#'+(id==='photoPeriod'?'memories':'timeline')+' .album-basic-select [role=combobox]');
  if(f.cfg.reduced||f.cfg.forced){await native.selectOption(value);return;}
  const label=await native.locator('option').evaluateAll((options,v)=>options.find(o=>o.value===v)?.textContent,value);
  await box.waitFor({timeout:14000});
  await action(f,box);
  const item=p.locator('[data-album-basic-popup]').getByRole('option',{name:label,exact:true});
  await item.waitFor();
  const opened=await box.evaluate(async (target)=>{
    const result=[];
    for(let i=0;i<12;i++){
      await new Promise(requestAnimationFrame);
      const popup=document.querySelector('[data-album-basic-popup][data-open]');
      if(!popup)continue;
      const list=popup.querySelector('[role=listbox]');
      const choices=[...popup.querySelectorAll('[role=option]:not([data-disabled])')];
      result.push([getComputedStyle(target).borderTopColor,getComputedStyle(list).opacity,Math.min(...choices.map(e=>+getComputedStyle(e).opacity))]);
    }
    return result;
  });
  assert.ok(opened.length>=10 && opened.every(([border,list,options])=>border==='rgba(0, 0, 0, 0)'&&+list===1&&options===1),JSON.stringify(opened));
  await action(f,item);
  await p.waitForFunction(([id,v])=>document.getElementById(id)?.value===v,[id,value]);
  await p.locator('[data-album-basic-popup]:visible').waitFor({state:'hidden'});
}

async function verifyGlassFrame(page, bounds, tag){
  const noFill=await page.locator(modePick).evaluate(rail=>{
    const selected=rail.querySelector('[aria-pressed=true]'),moving=rail.hasAttribute('data-glass-moving');
    const edges=[getComputedStyle(rail,'::before'),getComputedStyle(selected,'::before')];
    if(getComputedStyle(selected).backgroundColor!=='rgba(0, 0, 0, 0)')return false;
    return edges[0].content==='none' &&
      (!(moving||rail.hasAttribute('data-glass-resting'))||edges[1].opacity==='0');
  });
  assert.equal(noFill,true,'Independent white marker at '+tag);
  const png=await page.screenshot({clip:{x:bounds.x+2,y:bounds.y+4,width:bounds.width-4,height:bounds.height-8}});
  if(arg('evidence'))fs.writeFileSync(arg('evidence')+'-frame-'+tag.toLowerCase().replaceAll(/[^a-z0-9]+/g,'-')+'.png',png);
  const counts=await page.evaluate(async bytes=>{
    const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],{type:'image/png'}));
    const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext('2d');
    ctx.drawImage(bitmap,0,0);
    const data=ctx.getImageData(0,0,bitmap.width,bitmap.height).data;
    let dark=0, green=0, solidWhite=0;
    const n=bitmap.width>240?3:1;
    const ink=Array.from({length:n},()=>[]), lights=Array.from({length:n},()=>[]);
    const linear=v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4;
    const luminance=(r,g,b)=>.2126*linear(r)+.7152*linear(g)+.0722*linear(b);
    for(let i=0;i<data.length;i+=4){
      if(Math.max(data[i],data[i+1],data[i+2])<105)dark++; if(Math.min(data[i],data[i+1],data[i+2])>=250)solidWhite++;
      if(data[i+1]>=224&&data[i+1]-data[i]>=6&&data[i+1]-data[i+2]>=5)green++;
      const segment=Math.min(n-1,Math.floor(((i/4)%bitmap.width)*n/bitmap.width)),r=data[i],g=data[i+1],b=data[i+2];
      const pixelY=Math.floor(i/4/bitmap.width); if(Math.max(r,g,b)<150&&pixelY>bitmap.height*.24&&pixelY<bitmap.height*.77)ink[segment].push(luminance(r,g,b));
      if(Math.min(r,g,b)>165)lights[segment].push(luminance(r,g,b));
    }
    const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
    const labels=ink.map((points,i)=>({glyphPixels:points.length,contrast:points.length&&lights[i].length?(median(lights[i])+.05)/(median(points)+.05):0}));
    return {dark,green,solidWhite,labels,whole:data.length/4};
  },png.toString('base64'));
  assert.ok(counts.dark/counts.whole<.095,'Black glass band at '+tag+' '+JSON.stringify(counts));
  assert.ok(counts.green/counts.whole<.14,'Separate pale-green selection background at '+tag+' '+JSON.stringify(counts));
  assert.ok(counts.solidWhite/counts.whole<(bounds.width>240?.32:.84),'Opaque white optical fill at '+tag+' '+JSON.stringify(counts));
  assert.ok(counts.labels.every(x=>x.glyphPixels>=8&&x.contrast>=4.5),'Unreadable tab glyph in '+tag+' '+JSON.stringify(counts));
}
async function verifyToolbar(page, mode, width){
  const panel=await page.locator(modeGallery).evaluate(root=>{
    const nav=root.querySelector('[data-album-gallery-controls]'),stage=root.querySelector('[data-album-gallery-stage]');
    const box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height}};
    const std=box(root),controls=box(nav),image=box(stage);
    return {std,controls,image,buttons:[...nav.querySelectorAll(':scope > button:not([hidden])')].map(el=>({r:box(el),step:!!el.dataset.albumGalleryStep,pos:getComputedStyle(el).position,name:el.getAttribute('aria-label')||el.textContent,ws:getComputedStyle(el).whiteSpace}))};
  });
  const {std,controls,image,buttons}=panel,row=mode==='ink'?buttons.filter(b=>!b.step):buttons;
  assert.equal(row.length,mode==='ink'?3:5,JSON.stringify(panel));
  assert.ok(controls.y>=image.bottom-.5,JSON.stringify(panel));
  for(const [idx,b] of row.entries()){
    const prior=row[idx-1]?.r;
    assert.ok(Math.abs(b.r.y-row[0].r.y)<1&&b.r.x>=std.x-.5&&b.r.right<=std.right+.5&&b.r.right<=width&&b.r.w>=43.5&&b.r.h>=41.5&&(!prior||b.r.x>prior.right),JSON.stringify(panel));
    if(width<=560){assert.equal(b.ws,'nowrap');assert.ok(b.r.h>=43.5,JSON.stringify(panel));}
  }
  if(mode==='ink'){
    assert.equal(buttons.filter(b=>b.step).length,2);
    for(const arrow of buttons.filter(b=>b.step)){
      assert.equal(arrow.pos,'absolute');
      assert.ok(arrow.r.y>image.y&&arrow.r.bottom<image.bottom&&arrow.r.w>=43.5&&arrow.name.length>0,JSON.stringify(panel));
    }
  }
}
async function verifyUploadPosition(f){
  const {page:p,cfg}=f;
  const row=p.locator('#memories > [data-album-filter-row]'),upload=row.locator('#uploadPhoto');
  await row.scrollIntoViewIfNeeded();
  const visualFilter=cfg.reduced||cfg.forced?row.locator('#photoPeriod'):row.locator('[role=combobox]');
  await visualFilter.waitFor();
  if(!cfg.reduced&&!cfg.forced)await row.locator('#uploadPhoto[data-official-album-upload][data-glass-ready]').waitFor();
  assert.equal(await p.locator('#uploadPhoto').count(),1);
  assert.equal(await p.locator('#memories > .space-heading #uploadPhoto').count(),0);
  const geometry=await upload.evaluate(el=>{
    const row=el.parentElement,filter=row.querySelector('[role=combobox]')||row.querySelector('#photoPeriod');
    const count=row.querySelector('#photoCount'),css=getComputedStyle(count);
    const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,cy:(r.top+r.bottom)/2,h:r.height}};
    return {button:rect(el),filter:rect(filter),row:rect(row),count:{clip:css.clipPath,text:count.textContent,w:count.offsetWidth},input:row.querySelector('#file').multiple};
  });
  assert.ok(geometry.button.left>geometry.filter.right&&geometry.button.right<=geometry.row.right+.5&&geometry.button.h>=43.5&&Math.abs(geometry.button.cy-geometry.filter.cy)<2,JSON.stringify(geometry));
  assert.equal(geometry.count.clip,'inset(50%)');
  assert.equal(geometry.count.w,1);
  assert.match(geometry.count.text,/7 张照片/);
  assert.equal(geometry.input,true);
  const [chooser]=await Promise.all([p.waitForEvent('filechooser'),cfg.touch?upload.tap():upload.press('Enter')]);
  assert.equal(chooser.isMultiple(),true);
  await chooser.setFiles([]);
  await upload.evaluate(e=>e.blur());
}
async function glassControls(browser,cfg) {
  const f=await setup(browser,{...cfg,anniversaries:[{id:'mid',title:'2023 event',date:'2023-07-02',createdAt:'2026-05-01'},{id:'new',title:'2024 event',date:'2024-08-05',createdAt:'2024-08-05'},{id:'old',title:'2021 event',date:'2021-06-20',createdAt:'2026-08-10'}]}),p=f.page;
  await p.clock.setFixedTime(new Date('2026-06-15T12:00:00Z'));
  try {
    await openFixture(f);
    await verifyUploadPosition(f);
    await chooseMode(p,'swipe').waitFor();
    if(!cfg.forced&&!cfg.reduced){
      await p.locator(modePick+' > canvas[data-space-nav-lens]').waitFor({state:'attached',timeout:16000});
    }
    if(!cfg.touch&&!cfg.forced&&!cfg.reduced) {
      await p.locator(modePick+'[data-glass-resting]').waitFor({state:'attached',timeout:16000});
      if(arg('nav-gesture')){
        const nav=p.locator('nav[data-space-nav-glass]');
        const first=nav.locator('a[href="#memories"]'),target=nav.locator('a[href="#timeline"]');
        const [a,b]=await Promise.all([first.boundingBox(),target.boundingBox()]);
        const save=async name=>{const bounds=await nav.boundingBox();await p.screenshot({path:arg('nav-gesture')+'-'+name+'.png',clip:bounds});};
        await save('rest');
        await p.mouse.move(a.x+a.width*.5,a.y+a.height*.5);await p.mouse.down();
        await p.mouse.move(b.x+b.width*.5,b.y+b.height*.5,{steps:8});
        await save('held');
        await p.mouse.up();
        for(let frame=1;frame<=6;frame++)await save('release-'+frame);
        assert.equal(await p.evaluate(()=>location.hash),'#timeline');
        await first.click();await p.waitForFunction(()=>location.hash==='#memories');
        await p.locator(modePick+'[data-glass-resting]').waitFor({state:'attached'});
      }
      const first=chooseMode(p,'book'),target=chooseMode(p,'swipe');
      await first.scrollIntoViewIfNeeded();
      const frameBounds=await p.locator(modePick).boundingBox();
      if(arg('raw-lens')){
        await p.locator('nav[data-space-nav-glass][data-glass-resting]').waitFor({state:'attached'});
        const raw=await p.evaluate(()=>[document.querySelector('nav[data-space-nav-glass]'),document.querySelector('[data-album-mode-picker]')].map(rail=>{
          const canvas=rail.querySelector('canvas'),s=rail.querySelector('[aria-current],[aria-pressed="true"]'),b=s.getBoundingClientRect(),c=canvas.getBoundingClientRect(),ctx=canvas.getContext('2d');
          return {width:b.width,ready:rail.hasAttribute('data-glass-resting'),samples:[.25,.5,.75].map(place=>Array.from(ctx.getImageData((b.x+b.width*place-c.x)*canvas.width/c.width,(b.y+b.height*.34-c.y)*canvas.height/c.height,1,1).data))};
        }));
        const appearance=await p.evaluate(()=>{
          const rails=[document.querySelector('nav[data-space-nav-glass]'),document.querySelector('[data-album-mode-picker]')];
          return rails.map(rail=>{
            const track=getComputedStyle(rail),canvas=getComputedStyle(rail.querySelector('canvas'));
            return [track.backgroundColor,track.borderRadius,track.getPropertyValue('--glass-nav-pill'),track.getPropertyValue('--glass-nav-ring'),canvas.filter,canvas.mixBlendMode,canvas.opacity,canvas.zIndex];
          });
        });
        assert.deepEqual(appearance[0],appearance[1], 'Both rails use the same tokens and canvas compositing');
        assert.ok(raw.every(({samples})=>samples.every(px=>px.slice(0,3).every(channel=>channel>210))),JSON.stringify(raw));
        console.log('Shared style and raw nav/album',JSON.stringify({appearance,raw}));
      }
      await verifyGlassFrame(p,frameBounds,'first display');
      assert.equal(await p.locator(modePick+' > canvas').evaluate(e=>getComputedStyle(e).mixBlendMode),'normal');
      const [a,b]=await Promise.all([first.boundingBox(),target.boundingBox()]);
      await p.mouse.move(a.x+a.width*.5,a.y+a.height*.5);
      await p.mouse.down();
      for(let step=1;step<=6;step++){
        await p.mouse.move(a.x+a.width*.5+(b.x+b.width*.5-a.x-a.width*.5)*step/6,b.y+b.height*.5);
        await verifyGlassFrame(p,frameBounds,'drag '+step);
      }
      await p.mouse.up();
      for(let frame=1;frame<=6;frame++)await verifyGlassFrame(p,frameBounds,'released '+frame);
      await mode(p,'swipe');
      assert.equal(await target.evaluate(e=>e===document.activeElement),true);
      const modeInk=chooseMode(p,'ink');
      await modeInk.click(); await p.locator(modePick+'[data-glass-resting]:not([data-glass-moving])').waitFor();
      await first.click();
      await verifyGlassFrame(p,await first.boundingBox(),'early destination after real click');
      await modeInk.click();
      await verifyGlassFrame(p,await modeInk.boundingBox(),'early reverse destination');
      await target.click();
      await mode(p,'swipe');
    }else {
      const track=p.locator(modePick);
      await track.scrollIntoViewIfNeeded();
      const frameBounds=await track.boundingBox();
      await verifyGlassFrame(p,frameBounds,'touch initial');
      await action(f,chooseMode(p,'swipe'));
      for(let frame=1;frame<=5;frame++)await verifyGlassFrame(p,await track.boundingBox(),'touch switch '+frame);
      await mode(p,'swipe');
    }
    await focusIndex(f,0);
    assert.equal(await p.locator(modePick+' [aria-pressed=true]').getAttribute('data-album-mode'),'swipe');
    await verifyToolbar(p,'swipe',cfg.width);
    if(!cfg.forced&&!cfg.reduced){
      const idle=p.locator(modePick+' button[aria-pressed=true]');
      await idle.waitFor();
      await p.locator(modePick+'[data-glass-resting]:not([data-glass-moving])').waitFor({state:'attached'});
      assert.equal(await p.locator(modePick+' > canvas').evaluate(e=>getComputedStyle(e).visibility),'visible');
      if(arg('evidence')&&cfg.width===1280)await idle.screenshot({path:arg('evidence')+'-resting.png'});
    }
    if(!cfg.forced&&!cfg.reduced) {
      await p.locator(modeGallery+' [data-album-glass-action] > canvas').first().waitFor({state:'attached',timeout:16000});
      assert.equal(await p.locator(modeGallery+' [data-album-glass-action]').count(),5);
      await p.locator(modeGallery+' [data-album-gallery-controls]').scrollIntoViewIfNeeded();
      await p.locator(modeGallery+' [data-album-glass-action][data-glass-ready]').first().waitFor({state:'attached'});
    }
    if(arg('evidence')&&cfg.width===1280){
      await p.locator(modePick).screenshot({path:arg('evidence')+'-lens.png'});
      await p.locator(modeGallery+' [data-album-gallery-controls]').screenshot({path:arg('evidence')+'-buttons.png'});
      const filter=p.locator('#memories .album-basic-select [role=combobox]');
      await filter.click();
      const popup=p.locator('[data-album-basic-popup][data-open]');
      await popup.waitFor();
      await popup.screenshot({path:arg('evidence')+'-select.png'});
      await p.keyboard.press('Escape');
      await popup.waitFor({state:'detached'});
    }
    await basicSelect(f,'photoPeriod','2026-05');
    await basicSelect(f,'photoPeriod','');
    await pick(f,'ink',cfg.touch?'primary':'keys');
    await focusIndex(f,2);
    await verifyToolbar(p,'ink',cfg.width);
    const pin=p.locator(modeGallery+' '+modeStep('next'));
    await action(f,pin);await focusIndex(f,3);
    const toolbar=p.locator(modeGallery+' [data-album-gallery-controls]');
    await action(f,toolbar.locator(modeOpen));
    await p.locator('#photoViewer[open]').waitFor();
    await p.keyboard.press('Escape');
    await p.locator('#photoViewer[open]').waitFor({state:'detached'});
    await action(f,toolbar.locator('[data-space-rename="photo"]'));
    await p.locator('#photoRenameDialog[open]').waitFor();
    await action(f,p.locator('#photoRenameCancel'));
    await p.locator('#photoRenameDialog[open]').waitFor({state:'detached'});
    const deleteButton=p.locator(modeGallery+' [data-space-delete="photo"]');
    if(await deleteButton.isVisible()){await action(f,deleteButton);await p.locator('#siteConfirmDialog').waitFor();await p.keyboard.press('Escape');}
    assert.deepEqual(f.mutations,[]);
    await p.locator('#timeline').scrollIntoViewIfNeeded();
    const orderDates=()=>p.locator('#events time').evaluateAll(times=>times.map(t=>t.dateTime));
    assert.equal(await p.locator('#eventOrder option[value=original]').textContent(),'最新记录日期');
    await basicSelect(f,'eventOrder','original');
    assert.deepEqual(await orderDates(),['2024-08-05','2023-07-02','2021-06-20']);
    await basicSelect(f,'eventOrder','upcoming');
    assert.deepEqual(await orderDates(),['2021-06-20','2023-07-02','2024-08-05']);
    if(!cfg.forced&&!cfg.reduced){
      const sort=p.locator('#timeline .album-basic-select [role=combobox]');
      await sort.press('Enter');
      await p.locator('[data-album-basic-popup][data-open]').waitFor();
      await p.keyboard.press('Escape');
      await p.locator('[data-album-basic-popup][data-open]').waitFor({state:'detached'});
      assert.equal(await sort.evaluate(e=>e===document.activeElement),true);
    }
    console.log('PASS real glass lens, clear buttons, linked album/timeline selects, navigation/confirmation',cfg.width);
  } catch(error) {
    console.log('Geometry',await p.evaluate(()=>[...document.querySelectorAll('body *')].map(e=>({tag:e.tagName,id:e.id,attrs:e.getAttributeNames().filter(k=>k.startsWith('data-')),class:String(e.className),r:e.getBoundingClientRect().right,l:e.getBoundingClientRect().left})).filter(r=>r.r>innerWidth+1||r.l< -1).slice(-20)));
    throw error;
  } finally {await f.end();}
}

async function galleryHeights(browser,cfg){
  const f=await setup(browser,cfg),p=f.page;
  const take=mode=>p.evaluate(mode=>{
    const get=selector=>document.querySelector(selector),rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}};
    const book=get('#albumBook'),gallery=get('[data-album-gallery]'),mem=get('#memories'),timeline=get('#timeline');
    const panel=mode==='book'?book:gallery;
    const article=mode==='book'?get('#albumVolume'):get('[data-album-gallery-stage]');
    const panelRect=rect(panel),art=rect(article);
    const action=rect(mode==='book'?get('.album-toolbar'):get('[data-album-gallery-controls]'));
    const images=[...panel.querySelectorAll('img')].filter(e=>e.complete&&e.naturalWidth&&e.getClientRects().length).map(e=>({r:rect(e),fit:getComputedStyle(e).objectFit,ratio:e.naturalWidth/e.naturalHeight}));
    const cards=[...panel.querySelectorAll('.album-swipe-card:not([hidden])')].map(rect);
    const front=panel.querySelector('.album-swipe-card[data-swipe-front]');
    return {mode,panel:panelRect.h,all:rect(mem).h,timelineGap:rect(timeline).y-rect(mem).y,art,action,images,cards,front:front?rect(front):null,viewport:innerWidth};
  },mode);
  try{
    if(!cfg.wrapper)await openFixture(f);
    await chooseMode(p,'book').waitFor();
    const modes=[];
    modes.push(await take('book'));
    await action(f,p.locator('#albumNext'));
    await p.locator('#albumVolume[data-book-shape="open"] .album-leaf').first().waitFor();
    modes.push(await take('book'));
    assert.equal(await p.locator('#albumVolume .album-leaf').count(),2);
    for(const mode of ['swipe','ink']){
      await pick(f,mode,'primary');await focusIndex(f,0);
      await p.locator(modeGallery+' img').first().waitFor();
      await p.waitForFunction(()=>[...document.querySelectorAll('[data-album-gallery] img')].some(e=>e.complete&&e.naturalWidth));
      const layout=await take(mode);
      modes.push(layout);
      if(mode==='ink'){
        assert.ok(layout.images.some(img=>img.ratio>1),'Landscape reaches ink viewport');
        await action(f,p.locator(modeGallery+' '+modeStep('next')));
        await focusIndex(f,1);
        await p.waitForFunction(()=>[...document.querySelectorAll('[data-album-ink-image]')].some(e=>e.complete&&e.naturalHeight>e.naturalWidth));
        const portrait=await take(mode);
        assert.ok(portrait.images.some(img=>img.ratio<1&&img.fit==='contain'&&img.r.bottom<=portrait.art.bottom+1),'Portrait also remains contained');
        modes.push(portrait);
      }
    }
    console.log('Mode Geometry',cfg.width,JSON.stringify(modes.map(x=>[x.mode,x.panel,x.all,x.timelineGap,x.art.h,x.action.h,x.front&&[x.front.w,x.front.h,x.front.y-x.art.y,x.art.bottom-x.front.bottom]])));
    if(arg('baseline-height'))return;
    if(cfg.width<=640){
      const init=modes[0];
      for(const layout of modes){
        for(const key of ['panel','all','timelineGap'])assert.ok(Math.abs(layout[key]-init[key])<1.5,JSON.stringify(modes));
        assert.ok(layout.art.bottom<=layout.action.y+1 && layout.action.h>=41,JSON.stringify(layout));
        assert.ok(layout.images.every(x=>x.fit==='contain'),JSON.stringify(layout));
        assert.ok(layout.cards.every(c=>c.y>=layout.art.y-.5&&c.bottom<=layout.art.bottom+.5&&c.x>=layout.art.x-.5&&c.right<=layout.art.right+.5),JSON.stringify(layout));
      }
      assert.ok(modes.slice(1).every(x=>x.images.length),JSON.stringify(modes));
    }
  }finally{await f.end();}
}
async function swipePhoneGeometry(browser,cfg){
  const f=await setup(browser,cfg);
  const p=f.page, browserPage=cfg.wrapper?p.page():p, front=p.locator('[data-swipe-front]');
  async function shape(){
    return front.evaluate(el=>{
      const m=new DOMMatrix(getComputedStyle(el).transform), w=el.offsetWidth,h=el.offsetHeight;
      const pts=[[0,0],[w,0],[w,h],[0,h]].map(([x,y])=>m.transformPoint(new DOMPoint(x,y)));
      const r=el.getBoundingClientRect(),stage=el.closest('[data-album-gallery-stage]').getBoundingClientRect();
      const controls=el.closest('[data-album-gallery]').querySelector('[data-album-gallery-controls]').getBoundingClientRect();
      const y=(p)=>p.y/p.w, left=y(pts[3])-y(pts[0]),right=y(pts[2])-y(pts[1]);
      return {w:r.width,h:r.height,top:y(pts[1])-y(pts[0]),bottom:y(pts[2])-y(pts[3]),left,right,
        covered:r.top>=stage.top-.5&&r.bottom<=stage.bottom+.5&&r.bottom<=controls.top,
        fit:getComputedStyle(el.querySelector('img')).objectFit, perspective:getComputedStyle(el.parentElement).perspective};
    });
  }
  const assertUpright=rect=>{assert.ok(Math.abs(rect.top)<.15&&Math.abs(rect.bottom)<.15&&Math.abs(rect.left-rect.right)<.15,JSON.stringify(rect));};
  try{
    if(!cfg.wrapper)await openFixture(f);
    await pick(f,'swipe','primary');await focusIndex(f,0);
    await inspectRealPhoto(p,'[data-swipe-front] img',0);
    const initial=await shape();
    assert.equal(initial.fit,'contain');
    if(cfg.width<=640){
      assertUpright(initial);assert.ok(initial.covered);
      assert.equal(initial.perspective,'none');
      if(cfg.width===393)assert.ok(initial.w>=145&&initial.w<=150&&initial.h>=193&&initial.h<=200,JSON.stringify(initial));
      const back=await p.locator('[data-swipe-card]:not([data-swipe-front])').evaluateAll(cards=>cards.filter(e=>!e.hasAttribute('data-swipe-leaving')).map(e=>new DOMMatrix(getComputedStyle(e).transform).a));
      assert.ok(back.every((n,i)=>n<1&&(i===0||n<back[i-1])));
    }else{
      assert.ok(initial.top>18&&initial.perspective==='920px',JSON.stringify(initial));
    }
    await front.evaluate(el=>el.scrollIntoView({behavior:'instant',block:'center'}));
    const r=await front.boundingBox();
    if(process.env.ALBUM_QA_DIR)await browserPage.screenshot({path:require('node:path').join(process.env.ALBUM_QA_DIR,'swipe-upright-'+cfg.width+'.png')});
    const x=r.x+r.width*.64,y=r.y+r.height*.44;
    await browserPage.mouse.move(x,y);await browserPage.mouse.down();
    await browserPage.mouse.move(x-17,y+1,{steps:4});
    assert.ok(await front.evaluate(el=>el.hasAttribute('data-swipe-dragging')));
    let moving=await shape();
    if(cfg.width<=640)assert.ok(Math.abs(moving.top)>1&&Math.abs(moving.top)<14);
    await browserPage.mouse.up();await focusIndex(f,0);
    if(cfg.width<=640){
      await p.waitForFunction(()=>Math.abs(new DOMMatrix(getComputedStyle(document.querySelector('[data-swipe-front]')).transform).b)<.0005);
      assertUpright(await shape());
    }
    await browserPage.mouse.move(x,y);await browserPage.mouse.down();await browserPage.mouse.move(x-78,y+4,{steps:7});
    moving=await shape();
    if(cfg.width<=640)assert.ok(Math.abs(moving.top)>3&&Math.abs(moving.top)<initial.w*.091);
    const flying=p.evaluate(()=>new Promise(resolve=>{
      const mark=performance.now();
      const observe=()=>{
        const e=document.querySelector('[data-swipe-leaving]'),anim=e?.getAnimations().find(a=>a.effect?.getKeyframes().some(k=>Number(k.opacity)===.04));
        if(anim)return resolve(anim.effect.getKeyframes().at(-1).transform);
        if(performance.now()-mark>1100)return resolve(null);
        requestAnimationFrame(observe);
      };observe();
    }));
    await browserPage.mouse.up();await focusIndex(f,1);
    const flight=await flying;
    if(!cfg.reduced){
      assert.ok(flight);
      if(cfg.width<=640){assert.doesNotMatch(flight,/skew/);assert.match(flight,/rotate\(-6deg\)/);}
      else assert.match(flight,/skewY\(6deg\) rotate\(-9deg\)/);
    }
    await inspectRealPhoto(p,'[data-swipe-front] img',1);
    if(cfg.width<=640)assertUpright(await shape());
    console.log('PASS swipe upright geometry + follow, bounce, one fling',cfg.width,JSON.stringify(initial),flight);
  }finally{await f.end();}
}
async function inkStickyHeader(browser,cfg){
  const f=await setup(browser,cfg),p=f.page;
  try{
    if(!cfg.wrapper)await openFixture(f);
    await pick(f,'ink','primary');await focusIndex(f,0);
    const probe=target=>p.evaluate(target=>{
      const header=document.querySelector('#spaceHeader');
      const arrows=[...document.querySelectorAll('[data-album-gallery] button[data-album-gallery-step]')];
      const center=arrow=>{const r=arrow.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]};
      const h=header.getBoundingClientRect();
      const [,y]=center(arrows[0]);
      window.scrollBy({top:y-(h.bottom+target),behavior:'instant'});
      const bottom=header.getBoundingClientRect().bottom;
      return arrows.map(arrow=>{
        const [x,y]=center(arrow), hit=document.elementFromPoint(x,y);
        return {underHeader:y<bottom,headerHit:!!hit?.closest('#spaceHeader'),arrowHit:hit?.closest('button')===arrow};
      });
    },target);
    const overlapped=await probe(-11);
    assert.ok(overlapped.every(x=>x.underHeader&&x.headerHit&&!x.arrowHit),JSON.stringify(overlapped));
    const clear=await probe(51);
    assert.ok(clear.every(x=>!x.underHeader&&x.arrowHit),JSON.stringify(clear));
    await action(f,p.locator(modeGallery+' '+modeStep('next')));
    await focusIndex(f,1);
    console.log('PASS ink arrows stay underneath sticky nav and work below it:',cfg.width,cfg.wrapper?'iPhone frame':'viewport');
  }finally{await f.end();}
}

async function main(){
  await readPublic();
  const browser=await chromium.launch(CHROME(chromium));
  try{
    const cases=[{width:1280},{width:390,touch:true},{width:320,touch:true,reduced:true,admin:true}];
    if(arg('only')==='ink-header'){for(const cfg of [{width:393,touch:true,wrapper:true},{width:390,touch:true},{width:320,touch:true}])await inkStickyHeader(browser,cfg);return;}
    if(arg('only')==='swipe-geometry'){for(const cfg of [{width:393,touch:true,wrapper:true},{width:320,touch:true},{width:1280}])if(!arg('width')||cfg.width===Number(arg('width')))await swipePhoneGeometry(browser,cfg);return;}
    if(arg('only')==='height'){cases.splice(1,0,{width:393,touch:true,wrapper:true});for(const cfg of cases)if(!arg('width')||cfg.width===Number(arg('width')))await galleryHeights(browser,cfg);return;}
    if(arg('only')==='glass')cases.splice(1,0,{width:393,touch:true});
    if(arg('only')==='glass'){for(const cfg of cases)if(!arg('width')||cfg.width===Number(arg('width')))await glassControls(browser,cfg);return;}
    if(!baseline&&arg('filter')==='forced')cases.splice(0,cases.length,{width:390,touch:true,forced:true});
    if(!baseline&&arg('filter')==='no-canvas')cases.splice(0,cases.length,{width:1280,noCanvas:true});
    if(!baseline&&(arg('only')==='queue'|| !arg('width')&&!arg('count')&&!arg('only')&&!arg('filter'))){
      await bookTurnThenSwitch(browser);if(arg('only')==='queue')return;
    }
    if(!baseline&&(arg('only')==='slow'|| !arg('width')&&!arg('count')&&!arg('only')&&!arg('filter'))){
      if(arg('only')!=='slow')await noSession(browser);
      await availableWhileReading(browser,'swipe');await availableWhileReading(browser,'ink');
      if(arg('only')==='slow')return;
    }
    for(const cfg of cases){
      if(arg('width')&&cfg.width!==Number(arg('width')))continue;

      for(const data of (arg('count')?[arg('count')]:['zero','one','multi'])){
        if(baseline||arg('only')!=='alternatives')await bookOriginal(browser,cfg,data);
        if(!baseline&&arg('only')!=='book')await testAlternatives(browser,cfg,data);
      }
    }
  }finally{await browser.close();}
}

const modeGallery='[data-album-gallery]',modeStage='[data-album-gallery-stage]',modePick='[data-album-mode-picker]';
const modeOpen='[data-album-mode-open]',modePosition='[data-album-gallery-position]';
const modeStep=direction=>'button[data-album-gallery-step="'+direction+'"]';
const chooseMode=(page,key)=>page.locator(modePick+' button[data-album-mode="'+key+'"]');
async function mode(p,key){
  await p.waitForFunction(key=>document.querySelector('#memories')?.dataset.albumView===key,key);
  const group=p.locator(modePick);
  await group.waitFor();
  const controls=group.locator('button[data-album-mode]');
  assert.equal(await controls.count(),3,'Only three original-album mode buttons');
  assert.deepEqual(await controls.evaluateAll(es=>es.map(e=>e.dataset.albumMode)),['book','swipe','ink']);
  assert.match(await chooseMode(p,'book').textContent(),/相册本/);
  assert.match(await chooseMode(p,'swipe').textContent(),/拖甩卡片/);
  assert.match(await chooseMode(p,'ink').textContent(),/墨水轮播/);
  const active=group.locator('button[data-album-mode][aria-pressed="true"]');
  assert.equal(await active.count(),1);
  assert.equal(await active.getAttribute('data-album-mode'),key);
  assert.equal(new URL(p.url()).hash,'#memories','Modes do not add history or replace the album path');
  assert.equal(await p.locator('#uploadPhoto').count(),1,'No second upload control');
  assert.equal(await p.locator('#photoPeriod').count(),1,'No second filter');
  assert.equal(await p.locator('#photoViewer').count(),1,'Only the original viewer dialog');
  if(key==='book'){
    assert.equal(await p.locator(modeGallery).isVisible(),false);
  }else{
    assert.equal(await p.locator('#albumBook').isVisible(),false);
    assert.equal(await p.locator('#albumPrev').isVisible(),false);
    assert.equal(await p.locator('#albumNext').isVisible(),false);
    const stage=p.locator(modeStage);
    assert.equal(await stage.count(),1);
    if(!(await stage.isVisible())) { await p.locator(modeGallery+' [data-album-mode-empty]').waitFor(); return; }
    const bounds=await stage.evaluate(e=>({r:e.getBoundingClientRect().right, l:e.getBoundingClientRect().left,
      w:e.getBoundingClientRect().width,doc:document.documentElement.scrollWidth,view:document.documentElement.clientWidth,
      overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1?[...document.querySelectorAll('body *')].filter(n=>n.getBoundingClientRect().right>=innerWidth+2).map(n=>({tag:n.tagName,p:n.parentElement?.outerHTML.slice(0,160),r:n.getBoundingClientRect().right})).slice(-12):[]}));
    assert.ok(bounds.w>100&&bounds.l>=-1&&bounds.r<=bounds.view+1,JSON.stringify(bounds));
    if(arg('only')==='glass' && bounds.doc>bounds.view+1) console.warn('Document-level overflow, album still fits',bounds);
    else assert.ok(bounds.doc<=bounds.view+1,'No horizontal page overflow '+JSON.stringify(bounds));
  }
}
async function pick(f,key,by='primary'){
  const p=f.page,b=chooseMode(p,key);
  if(by==='keys') await b.press('Space');
  else await action(f,b);
  await mode(p,key);
  if(by==='keys') assert.equal(await b.evaluate(e=>e===document.activeElement),true,'Mode button preserves keyboard focus');
}
async function focusedPhoto(f,id,index,count){
  const p=f.page,g=p.locator(modeGallery);
  await p.waitForFunction(({id,pick,stage,position,wanted})=>{
    const info=document.querySelector(position),open=document.querySelector(pick);
    return info?.textContent.trim()===wanted && (id ? open?.dataset.item===id : !open?.dataset.item) &&
      !!document.querySelector(stage)?.getClientRects().length;
  },{id,pick:modeOpen,stage:modeStage,position:modePosition,wanted:index+' / '+count});
  if(!id)return;
  for(const [selector,label] of [[modeOpen,'open original'],['[data-space-rename="photo"]','rename'],['[data-space-delete="photo"]','delete']]){
    const button=g.locator(selector);
    assert.equal(await button.count(),1,'One current-image '+label);
    await button.waitFor();
    assert.equal(await button.getAttribute('data-item'),id);
  }
}
async function inspectZero(f){
  const p=f.page,g=p.locator(modeGallery),status=g.locator(modePosition);
  assert.equal(await g.locator(modeOpen).isEnabled().catch(()=>false),false,'No original is openable in empty mode');
  for(const dir of ['previous','next'])assert.equal(await g.locator(modeStep(dir)).isEnabled().catch(()=>false),false);
  for(const selector of [modeOpen,'[data-space-rename="photo"]','[data-space-delete="photo"]']){
    const loc=g.locator(selector);assert.ok(await loc.count()===0||!await loc.isVisible()||!await loc.isEnabled());
  }
  assert.ok(await p.locator('#albumEmpty').isVisible()||await status.isVisible(),'Empty feedback remains available');
  assert.deepEqual(f.reads,[]);
}
async function media(f){
  const p=f.page,g=p.locator(modeGallery),stage=p.locator(modeStage);
  const visible=await stage.locator('img,canvas').evaluateAll(es=>es.filter(e=>{
    const r=e.getBoundingClientRect(),s=getComputedStyle(e);
    return r.width>10&&r.height>10&&s.visibility!=='hidden'&&s.display!=='none'&&s.opacity!=='0';
  }).map(e=>{
    const r=e.getBoundingClientRect(),s=getComputedStyle(e),im=e.tagName==='IMG';
    return {tag:e.tagName,fit:s.objectFit,src:im?new URL(e.currentSrc||e.src).pathname:null,
      loaded:im?e.complete&&e.naturalWidth>0:e.width>0&&e.height>0,r:{w:r.width,h:r.height}};
  }));
  assert.ok(visible.some(item=>item.loaded),'A loaded synthetic image or canvas is actually shown');
  for(const photo of visible.filter(item=>item.src))assert.match(photo.src,/^\/api\/photos\/(test-album-mode-[1-7]|mock-mode-upload-[12])$/);
  assert.ok(await g.locator(modeOpen).isVisible());
}
async function preparePhoto(f){
  // Wait for a real image or a painted renderer surface before taking optical measurements.
  await f.page.waitForFunction(selector=>[...(document.querySelector(selector)?.querySelectorAll('img,canvas')??[])].some(e=>{
    const rect=e.getBoundingClientRect(),s=getComputedStyle(e);
    return rect.width>10&&rect.height>10&&s.display!=='none'&&s.visibility!=='hidden'&&
      (e.tagName==='IMG'?e.complete&&e.naturalWidth>0:e.width>0&&e.height>0);
  }),modeStage);
  await media(f);
}
async function viewerInMode(f,key,visibleIndex,nextIndex){
  const p=f.page,g=p.locator(modeGallery),open=g.locator(modeOpen);
  const openerID=await open.getAttribute('data-item');
  await action(f,open);
  await p.locator('#photoViewer[open]').waitFor();
  await inspectShowSource(f,visibleIndex);
  if(nextIndex!==undefined){
    await p.locator('#photoViewer').press(nextIndex>visibleIndex?'ArrowRight':'ArrowLeft');
    await inspectShowSource(f,nextIndex);
  }
  await p.keyboard.press('Escape'); await p.locator('#photoViewer[open]').waitFor({state:'detached'});
  await mode(p,key);
  await p.waitForFunction(selector=>document.activeElement===document.querySelector(selector),modeOpen);
  assert.equal(await open.getAttribute('data-item'),openerID,'Viewer navigation never moves the actual gallery selection');
}
async function galleryMutations(f){
  const p=f.page,g=p.locator(modeGallery),rename=g.locator('[data-space-rename="photo"]'),del=g.locator('[data-space-delete="photo"]');
  const current=await g.locator(modeOpen).getAttribute('data-item'),row=f.photos.find(row=>row.id===current);
  assert.ok(row);
  const oldTitle=row.name;let count=f.mutations.length;
  await action(f,rename);
  let dialog=p.locator('#photoRenameDialog[open]');await dialog.waitFor();
  const input=p.locator('#photoRenameInput');
  assert.equal(await input.inputValue(),oldTitle);
  await input.fill('合成更名 不保存');
  await p.keyboard.press('Escape');await dialog.waitFor({state:'detached'});assert.equal(row.name,oldTitle);
  assert.equal(f.mutations.length,count);
  await action(f,rename);await dialog.waitFor();
  const newTitle='合成更名 & <双页> — Quiet';
  await input.fill(newTitle);await p.locator('#photoRenameSave').press('Enter');
  await dialog.waitFor({state:'detached'});
  assert.equal(row.name,newTitle);assert.equal(f.mutations.length,++count);
  assert.deepEqual(f.mutations.at(-1),{method:'PATCH',id:current,name:newTitle});
  assert.equal(await g.locator(modeOpen).getAttribute('data-item'),current);
  await action(f,g.locator(modeOpen));await p.locator('#photoViewer[open]').waitFor();
  await p.waitForFunction(title=>document.querySelector('#viewerCaption').textContent.includes(title),newTitle);
  await p.keyboard.press('Escape');await p.locator('#photoViewer[open]').waitFor({state:'detached'});
  await action(f,del);dialog=p.locator('#siteConfirmDialog[open]');await dialog.waitFor();
  assert.equal(await p.evaluate(()=>document.activeElement.id),'siteConfirmCancel','Default safe cancellation');
  await p.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
  assert.equal(f.mutations.length,count);assert.ok(f.photos.includes(row));
  await action(f,del);await dialog.waitFor();await action(f,p.locator('#siteConfirmAccept'));await dialog.waitFor({state:'detached'});
  await p.waitForFunction(({selector,id})=>document.querySelector(selector)?.dataset.item!==id,{selector:modeOpen,id:current});
  assert.equal(f.mutations.length,++count);assert.deepEqual(f.mutations.at(-1),{method:'DELETE',id:current});
  assert.ok(!f.photos.includes(row));
}
async function safeUploadFromGallery(f,key){
  const p=f.page,start=f.mutations.length;let n=0;
  const listener=()=>n++;
  p.on('filechooser',listener);
  try{
    const pending=p.waitForEvent('filechooser');
    await action(f,p.locator('#uploadPhoto'));
    const chooser=await pending;
    assert.ok(chooser.isMultiple());assert.equal(await chooser.element().evaluate(e=>e.id),'file');
    await chooser.setFiles([1,2].map(i=>({name:'mode-fixture-'+i+'.png',mimeType:'image/png',buffer:Buffer.from(imagePNG,'base64')})));
    await p.waitForFunction(()=>!document.querySelector('#uploadPhoto').disabled &&
      (document.querySelector('#albumUploadStatus')?.textContent??'').includes('2'),null,{timeout:12000});
    assert.equal(n,1);
  }finally{p.off('filechooser',listener)}
  await mode(p,key);
  assert.deepEqual(f.mutations.slice(start).map(x=>[x.method,x.name]),[['POST','mode-fixture-1.png'],['POST','mode-fixture-2.png']]);
}

const swipeFront='[data-album-swipe] button[data-swipe-card][data-swipe-front]';
const inkPress='[data-album-ink] button[data-album-ink-press]';
const inkImage=inkPress+' img[data-album-ink-image]';
async function inspectRealPhoto(p,selector,index){
  const el=p.locator(selector);
  await p.waitForFunction(({selector,wanted})=>{
    const e=document.querySelector(selector);
    return e?.complete&&e.naturalWidth>0&&e.currentSrc&&new URL(e.currentSrc).pathname===wanted;
  },{selector,wanted:'/api/photos/'+photoID(index)});
  const spec=await el.evaluate(e=>({fit:getComputedStyle(e).objectFit,w:e.naturalWidth,h:e.naturalHeight,source:new URL(e.currentSrc).pathname}));
  assert.equal(spec.fit,'contain','Use the whole photo, not a crop');
  assert.deepEqual([spec.w,spec.h],dimensions[index],'Keep synthetic landscape, portrait and square dimensions');
}
const focusIndex=(f,index,count=7,position=index+1)=>focusedPhoto(f,photoID(index),position,count);
async function touchMove(p,points,{release=true}={}){
  const session=await p.context().newCDPSession(p);
  try{
    for(const [i,[x,y]] of points.entries()) {
      await session.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{x,y,id:1,radiusX:1,radiusY:1}]});
    }
    if(release)await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }finally{await session.detach()}
}
async function swipeGesture(f){
  const p=f.page,front=p.locator(swipeFront);
  await inspectRealPhoto(p,swipeFront+' img',0);
  await front.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  const at=await front.boundingBox(), x=at.x+at.width*.59,y=at.y+at.height*.45;
  if(f.cfg.touch){
    const initial=await p.evaluate(()=>scrollY);
    await touchMove(p,[[x,y],[x,y-18],[x,y-53],[x,y-85],[x,y-124]]);
    await p.waitForFunction(initial=>scrollY>initial+25,initial);
    await focusIndex(f,0);
    assert.equal(await p.locator('#photoViewer[open]').count(),0,'Vertical swipe scrolls rather than presenting a photo');
    await front.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
    const rect=await front.boundingBox(),gx=rect.x+rect.width*.62,gy=rect.y+rect.height*.43;
    await touchMove(p,[[gx,gy],[gx-15,gy],[gx-44,gy+1],[gx-68,gy+2],[gx-88,gy+2]]);
    await focusIndex(f,1);
    assert.equal(await p.locator('#photoViewer[open]').count(),0);
  }else{
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x-17,y,{steps:4});
    assert.equal(await p.locator(swipeFront+'[data-swipe-dragging]').count(),1);
    const mid=await front.boundingBox();
    assert.ok(Math.abs(mid.x-at.x)>6,'Short drag follows the actual pointer');
    await p.mouse.up();
    await focusIndex(f,0);
    await p.waitForFunction(selector=>!document.querySelector(selector+'[data-swipe-dragging]'),swipeFront);
    assert.equal(await p.locator('#photoViewer[open]').count(),0);
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x-96,y+6,{steps:9});
    const farther=await front.boundingBox();
    assert.ok(at.x-farther.x>55,'A good horizontal drag visibly translates the real card before release');
    // Trap the actual fragile 200ms outgoing frame before the finger releases.
    const flying=p.evaluate(()=>new Promise(resolve=>{
      const elapsed=performance.now(),tick=()=>{
        const e=document.querySelector('[data-swipe-leaving]');
        if(e&&e.getAnimations().length){
          const rect=e.getBoundingClientRect(), a=e.getAnimations()[0], track=a.effect.getKeyframes();
          return resolve({w:rect.width,opacity:Number(getComputedStyle(e).opacity),travel:track.map(k=>k.transform)});
        }
        if(performance.now()-elapsed>1200)return resolve(null);
        requestAnimationFrame(tick);
      };
      tick();
    }));
    await p.mouse.up();
    await focusIndex(f,1);
    if(!f.cfg.reduced){
      const rendered=await flying;
      assert.ok(rendered?.w>80&&rendered.opacity>0&&rendered.travel[0]!==rendered.travel.at(-1),'Release moves the existing card through real visible intermediate frames');
    }else void await flying;
  }
  await inspectRealPhoto(p,swipeFront+' img',1);
  assert.equal(await p.locator('#photoViewer[open]').count(),0,'The compatibility click did not also open a dialog');
  assert.deepEqual(f.mutations,[]);
}
async function inkSpread(f,from,to,count=7){
  const p=f.page,press=p.locator(inkPress),root=p.locator('[data-album-ink]');
  await inspectRealPhoto(p,inkImage,from);
  await press.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  await p.locator('[data-album-ink][data-ink-state="ready"]').waitFor();
  const cssColors=['#42656d','#866175','#658255','#7d6e49','#4a6c91','#66587a','#346858'];
  const probe=await p.evaluate(({expectedA,expectedB})=>{
    window.__inkAlbumModeProbe=new Promise(resolve=>{
      const start=performance.now(),samples=[];
      const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)), A=rgb(expectedA),B=rgb(expectedB);
      const close=(pix,rgb)=>Math.abs(pix[0]-rgb[0])+Math.abs(pix[1]-rgb[1])+Math.abs(pix[2]-rgb[2])<=12;
      const tick=()=>{
        const node=document.querySelector('[data-album-ink]'),c=node?.querySelector('canvas[data-album-ink-canvas]');
        const progress=Number(node?.dataset.inkProgress);
        if(c&&node?.dataset.inkState==='spreading'&&progress>=.17&&progress<=.63&&samples.length<20){
          const ctx=c.getContext('2d'),d=ctx.getImageData(0,0,c.width,c.height).data;
          let a=0,b=0,stroke=0;
          for(let sy=8;sy<c.height-8;sy+=11)for(let sx=8;sx<c.width-8;sx+=11){
            const k=(sy*c.width+sx)*4,pix=[d[k],d[k+1],d[k+2]];
            if(close(pix,A))++a;else if(close(pix,B))++b;
            if(d[k+3]>245)++stroke;
          }
          samples.push({a,b,stroke,w:c.width,h:c.height,origin:[+node.dataset.inkOriginX,+node.dataset.inkOriginY],progress});
        }
        if(performance.now()-start>1500||samples.length>1&&samples.at(-1).progress-samples[0].progress>.16&&samples.some(r=>r.a>5&&r.b>5))return resolve(samples);
        requestAnimationFrame(tick);
      };
      tick();
    });
    return true;
  },{expectedA:cssColors[from],expectedB:cssColors[to]});
  assert.ok(probe);
  const pos=await press.boundingBox(),at={x:Math.round(pos.width*.31),y:Math.round(pos.height*.42)};
  if(f.cfg.touch)await press.tap({position:at});else await press.click({position:at});
  await focusIndex(f,to,count,count===7?to+1:1);
  const samples=await p.evaluate(()=>window.__inkAlbumModeProbe);
  if(f.cfg.reduced||f.cfg.forced||f.cfg.noCanvas){
    assert.deepEqual(samples,[],'No Canvas transition with accessibility fallback');
  }else{
    assert.ok(samples.some(frame=>frame.a>5&&frame.b>5&&frame.stroke>100),'The same actual canvas frame has opaque old and new photo regions: '+JSON.stringify(samples));
    const seen=samples.find(frame=>frame.a>5&&frame.b>5);
    assert.ok(Math.abs(seen.origin[0]-.31)<.02&&Math.abs(seen.origin[1]-.42)<.02,'Ink radiates from actual mouse/touch down '+JSON.stringify(seen));
    const [earlier,later]=[samples[0],samples.at(-1)];
    assert.ok(later.progress>earlier.progress+.10,'Ink advances over several real frames');
    console.log('  real ink mixed preceding / target pixels',f.cfg.width,seen.a,seen.b,seen.origin,earlier.progress,later.progress);
  }
  await root.locator('[data-album-ink-canvas]').waitFor({state:'detached'});
  await inspectRealPhoto(p,inkImage,to);
}
async function testAlternatives(browser,cfg,data){
  const f=await setup(browser,{...cfg,allow:data==='multi'},data),p=f.page,g=p.locator(modeGallery);
  try{
    await openFixture(f);await mode(p,'book');
    const history=await p.evaluate(()=>history.length);
    if(data==='zero'){
      for(const key of ['swipe','ink']){
        await pick(f,key);await inspectZero(f);await chooserOnce(f);
      }
      await pick(f,'book');await p.locator('#albumEmpty').waitFor();
      assert.equal(await p.evaluate(()=>history.length),history);
      console.log('PASS empty book/swipe/ink and no actionable stale photo',cfg.width);
      return;
    }
    if(data==='one'){
      for(const [key,hook] of [['swipe',swipeFront+' img'],['ink',inkImage]]){
        await pick(f,key);await focusedPhoto(f,photoID(0),1,1);
        await inspectRealPhoto(p,hook,0);
        assert.ok(await g.locator(modeStep('previous')).isDisabled());
        assert.ok(await g.locator(modeStep('next')).isDisabled());
        await viewerInMode(f,key,0);
      }
      await pick(f,'book');assert.ok(await p.locator('#albumVolume[data-book-shape="closed"]').isVisible());
      assert.equal(await p.evaluate(()=>history.length),history);
      console.log('PASS a single original in all modes; no accidental looping',cfg.width);
      return;
    }
    // Change the authentic book before touching either of the optional views.
    await action(f,p.locator('#albumNext'));await spread(f,'1–2 / 7',expectedOrder.slice(0,2));
    await action(f,p.locator('#albumNext'));await spread(f,'3–4 / 7',expectedOrder.slice(2,4));
    await pick(f,'swipe',cfg.touch?'primary':'keys');
    await focusIndex(f,0);await preparePhoto(f);
    await swipeGesture(f);await focusIndex(f,1);
    // Leave time for a human to lift and move to the separate mode chip. At 320px
    // Chrome's synthetic 0ms follow-up can omit the compat click after a pan.
    if(cfg.touch)await p.waitForTimeout(480);
    await pick(f,'ink',cfg.touch?'primary':'keys');await focusIndex(f,1);
    await inkSpread(f,1,2);
    const stage=p.locator(modeStage);
    await stage.press('Control+ArrowRight');await focusIndex(f,2);
    await stage.press('ArrowLeft');await focusIndex(f,1);
    await stage.press('ArrowRight');await focusIndex(f,2);
    await inspectRealPhoto(p,inkImage,2);
    // Both mode selectors are on the original anchor and retain the exact same photo.
    await pick(f,'swipe');await focusIndex(f,2);
    await inspectRealPhoto(p,swipeFront+' img',2);
    await basicSelect(f,'photoPeriod','2026-05');
    await focusIndex(f,2,2,1);
    await action(f,g.locator(modeStep('next')));
    await focusIndex(f,3,2,2);
    await action(f,g.locator(modeStep('next')));
    await focusIndex(f,2,2,1);
    await action(f,g.locator(modeStep('previous')));
    await focusIndex(f,3,2,2);
    await viewerInMode(f,'swipe',3,2);
    // Whatever the viewer's internal navigation, the source filter and original module stay in sync.
    assert.equal(await p.locator('#photoPeriod').inputValue(),'2026-05');
    await basicSelect(f,'photoPeriod','');
    await pick(f,'ink');await preparePhoto(f);
    await pick(f,'book');
    // The existing month filter restarts book page as it always did.
    await spread(f,'1–2 / 7',expectedOrder.slice(0,2));
    await action(f,p.locator('#albumNext'));await spread(f,'3–4 / 7',expectedOrder.slice(2,4));
    await pick(f,'swipe');await pick(f,'ink');await pick(f,'book');
    await spread(f,'3–4 / 7',expectedOrder.slice(2,4));
    await pick(f,'ink');await galleryMutations(f);
    await safeUploadFromGallery(f,'ink');
    assert.equal(await p.evaluate(()=>history.length),history,'Modes, rendering, filtering, and overlays add no routes');
    await p.reload({waitUntil:'domcontentloaded'});await p.locator('#app').waitFor();await mode(p,'book');
    assert.ok(await p.locator('#albumVolume[data-book-shape="closed"]').isVisible(),'Refresh restores the closed default book, not another user preference');
    console.log('PASS book/swipe/ink sorting, matching ratios and id, mode edits/confirm, 2 uploads and reset',cfg.width);
  }finally{await f.end()}
}
async function noSession(browser){
  const f=await setup(browser,{width:390,touch:true,anonymous:true},'multi');
  try{
    await openFixture(f);
    assert.equal(await f.page.locator('#app').isVisible(),false);
    assert.equal(await f.page.locator('#uploadPhoto').isVisible(),false);
    assert.equal(await f.page.locator(modePick).isVisible(),false);
    assert.equal(await f.page.locator('#photoViewer[open]').count(),0);
    assert.deepEqual(f.reads,[]);assert.deepEqual(f.mutations,[]);
    console.log('PASS synthetic unauthenticated browser has no displayed album and no API/media reads');
  }finally{await f.end()}
}


async function availableWhileReading(browser,key){
  const f=await setup(browser,{width:1280,delayPhoto:photoID(1),allow:true},'multi'),p=f.page,g=p.locator(modeGallery);
  try{
    await openFixture(f);await mode(p,'book');
    await pick(f,key,'keys');await focusIndex(f,0);
    await inspectRealPhoto(p,key==='ink'?inkImage:swipeFront+' img',0);
    await action(f,g.locator(modeStep('next')));
    await p.waitForFunction(selector=>document.querySelector(selector)?.textContent.trim()==='2 / 7',modePosition);
    const targets=g.locator([modeOpen,'[data-space-rename="photo"]','[data-space-delete="photo"]'].join(','));
    const before=await targets.evaluateAll(list=>list.map(e=>({disabled:e.disabled,id:e.dataset.item??null})));
    assert.deepEqual(before,Array(3).fill({disabled:true,id:null}),'Slow photo cannot operate on an unseen id or the old displayed image');
    assert.ok(await g.locator(modeStep('next')).isEnabled(),'A slow image does not disable navigation');
    for(const target of await targets.all())await target.evaluate(e=>e.click());
    assert.deepEqual(f.mutations,[]);assert.equal(await p.locator('#photoViewer[open],#photoRenameDialog[open],#siteConfirmDialog[open]').count(),0);
    f.releaseMedia();
    await focusIndex(f,1);
    await inspectRealPhoto(p,key==='ink'?inkImage:swipeFront+' img',1);
    console.log('PASS slow '+key+' picture gates open/edit/delete until matching ID is really visible');
  }finally{f.releaseMedia();await f.end()}
}


async function bookTurnThenSwitch(browser){
  const f=await setup(browser,{width:1280},'multi'),p=f.page;
  try{
    await openFixture(f);await mode(p,'book');
    // Physical page-turn must finish before the new renderer can hide it.
    await action(f,p.locator('#albumNext'));await spread(f,'1–2 / 7',expectedOrder.slice(0,2));
    const track=p.evaluate(()=>new Promise(resolve=>{
      const volume=document.querySelector('#albumVolume'),root=document.querySelector('#memories');
      let click=null;
      const capture=event=>{
        if(!event.target.closest('[data-album-mode=ink]'))return;
        click={trusted:event.isTrusted,busy:volume.getAttribute('aria-busy'),mode:root.dataset.albumView};
      };
      document.addEventListener('click',capture,true);
      volume.addEventListener('album-turn-settled',()=>{
        document.removeEventListener('click',capture,true);
        resolve({click,shape:volume.dataset.bookShape,positions:document.querySelector('#albumPageStatus').textContent});
      },{once:true});
      setTimeout(()=>resolve(null),5200);
    }));
    await action(f,p.locator('#albumNext'));await p.locator('#albumVolume[aria-busy="true"]').waitFor();
    await chooseMode(p,'ink').press('Space');await mode(p,'ink');
    const saw=await track;
    assert.deepEqual(saw?.click,{trusted:true,busy:'true',mode:'book'},'A physical action actually occurred during an original book turn');
    assert.equal(saw.shape,'open');assert.equal(saw.positions,'3–4 / 7');
    await pick(f,'book','keys');await spread(f,'3–4 / 7',expectedOrder.slice(2,4));
    console.log('PASS optional mode selected during the original paper turn waits until its spread settles');
  }finally{await f.end()}
}

main().catch(e=>{console.error(e);process.exitCode=1});
