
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
    if(method==='GET'&&p==='/favicon.ico')return route.fulfill({status:204,body:''});
    const res=(json,status=200)=>route.fulfill({status,json});
    if(method==='GET'){
      if(p==='/api/state')return cfg.anonymous?res({error:'合成未登录'},401):res({settings:{},anniversaries:[],photos});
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
  return {page,context,cfg,photos,reads,mutations,end,releaseMedia};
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
    await p.locator('#photoPeriod').selectOption('2026-05');
    await spread(f,'1–2 / 2',expectedOrder.slice(2,4));
    await confirmCanceledOnBook(f);
    await action(f,prev);await p.locator('#albumVolume[data-book-shape="closed"]').waitFor();
    assert.equal(await p.locator('#photoPeriod').inputValue(),'2026-05');
    await chooserOnce(f);assert.deepEqual(f.mutations,[]);
    assert.equal(new URL(p.url()).hash,'#memories');
    console.log('PASS existing book sort, month, last leaf, view, keyboard, rename/delete cancel, and upload chooser',cfg.width);
  }finally{await f.end();}
}
async function main(){
  await readPublic();
  const browser=await chromium.launch(CHROME(chromium));
  try{
    const cases=[{width:1280},{width:390,touch:true},{width:320,touch:true,reduced:true,admin:true}];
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
      w:e.getBoundingClientRect().width,doc:document.documentElement.scrollWidth,view:document.documentElement.clientWidth}));
    assert.ok(bounds.w>100&&bounds.l>=-1&&bounds.r<=bounds.view+1,JSON.stringify(bounds));
    assert.ok(bounds.doc<=bounds.view+1,'No horizontal page overflow '+JSON.stringify(bounds));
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
    await p.locator('#photoPeriod').selectOption('2026-05');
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
    await p.locator('#photoPeriod').selectOption('');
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
