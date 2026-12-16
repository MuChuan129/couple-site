'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const pathLib = require('node:path');
const { chromium } = require('playwright');

// Run with the regular local server up: node tools/check-album.cjs
// A fresh context can reach only static application assets. All data is synthetic.
const origin = 'http://localhost:3010';
const makePhotos=count=>Array.from({length:count},(_,i)=>({
  id:'qa-'+i, name:'Scene '+(i+1), mime:'image/png',
  createdAt:new Date(Date.UTC(2026,3,20-i)).toISOString()
}));
const synthetic=makePhotos(7);
async function setup(browser,width,mode='slow',dpr=1,options={}) {
  const page=await browser.newPage({
    viewport:{width,height:options.height??(width<641?780:920)}, deviceScaleFactor:dpr, isMobile:width<641, hasTouch:width<641,
    reducedMotion:mode.includes('reduce')?'reduce':'no-preference', serviceWorkers:'block'
  });
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const requests=[];
  const seamFixture=mode.startsWith('seam');
  const deleteFixture=mode.startsWith('delete-');
  const adminDelete=mode.startsWith('delete-admin');
  const uploadFixture=mode.startsWith('upload-');
  const renameFixture=mode.startsWith('rename-');
  const rename={calls:[],unexpected:[],hold:null,failNext:false};
  const upload={calls:[],successful:[],hold:null,active:0,maxActive:0,stateReads:0,failNames:new Set(),media:new Map()};
  const deletion={calls:[],hold:null,failNext:false};
  const photos=options.photoCount?makePhotos(options.photoCount):mode==='filter-navigation'?synthetic.map((p,i)=>i<3?p:{...p,createdAt:new Date(Date.UTC(2026,2,20-i)).toISOString()}):mode==='empty'?[]:mode==='broken'||mode.startsWith('delete-last')?synthetic.slice(0,1):deleteFixture?synthetic.slice(0,3):seamFixture?synthetic.slice(0,5):renameFixture?synthetic.map(row=>({...row})):uploadFixture?synthetic.slice():synthetic;
  const colors=await page.evaluate(({seamFixture,uploadFixture})=>{
    const palette=seamFixture?['#db3355','#1360db','#385745','#24366a','#9c5a14']:
      uploadFixture?['#db3355','#1360db','#385745']:['#db3355','#1360db'];
    return palette.map((fill,i)=>{
      const c=document.createElement('canvas');
      c.width=seamFixture&&i%2===0?300:400; c.height=seamFixture&&i%2===0?428:300;
      const ctx=c.getContext('2d');
      ctx.scale(c.width/400,c.height/300);
      ctx.fillStyle=fill; ctx.fillRect(0,0,400,300);
      if(seamFixture){
        ctx.strokeStyle='#f7f994';ctx.lineWidth=2;
        for(let x=12;x<400;x+=23){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,300);ctx.stroke()}
        ctx.strokeStyle='#85fffd';
        for(let y=10;y<300;y+=19){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(400,y);ctx.stroke()}
        ctx.strokeStyle=i===4?'#05ff24':i===3?'#ff18fa':'#f8f8f8';ctx.lineWidth=7;
        ctx.beginPath();ctx.moveTo(305,0);ctx.lineTo(55,300);ctx.stroke();
        ctx.fillStyle='#102030';ctx.fillRect(13,12,82,74);
        ctx.fillStyle='white';ctx.font='bold 57px Arial';ctx.fillText(String(i+1),30,67);
      }
      return c.toDataURL().split(',')[1];
    });
  },{seamFixture,uploadFixture});
  const uploadFiles=uploadFixture?colors.map((b64,i)=>({
    name:'qa-upload-sample-'+(i+1)+'.png',mimeType:'image/png',buffer:Buffer.from(b64,'base64')
  })):[];
  let release;
  const gate=new Promise(resolve=>{release=resolve});
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url()), path=url.pathname;
    const method=route.request().method();
    if(url.origin!==origin) return route.abort();
    if(deleteFixture&&method==='DELETE'&&/^\/api\/photos\/qa-[0-6]$/.test(path)){
      const id=path.split('/').at(-1);
      deletion.calls.push(id);
      const failing=deletion.failNext;deletion.failNext=false;
      if(deletion.hold)await deletion.hold;
      if(failing)return route.fulfill({status:503,json:{error:'合成：网络失败，请重试'}});
      const index=photos.findIndex(photo=>photo.id===id);
      if(index<0)return route.fulfill({status:404,json:{error:'合成照片已删除'}});
      photos.splice(index,1);
      return route.fulfill({json:{ok:true}});
    }
    if(uploadFixture&&method==='POST'&&path==='/api/photos'){
      const body=route.request().postDataJSON();
      const source=uploadFiles.find(file=>file.name===body.name);
      if(!source||body.data!=='data:image/png;base64,'+source.buffer.toString('base64'))
        return route.fulfill({status:400,json:{error:'合成：仅允许本测试 PNG'}});
      upload.calls.push({name:body.name});
      upload.active++;upload.maxActive=Math.max(upload.maxActive,upload.active);
      try {
        if(upload.hold)await upload.hold;
        if(upload.failNames.delete(body.name))return route.fulfill({status:503,json:{error:'合成：这张没上传成功'}});
        const id='qa-upload-'+upload.successful.length;
        const item={id,name:body.name,mime:'image/png',createdAt:new Date(Date.now()+upload.successful.length*1000).toISOString()};
        upload.successful.push(body.name);
        upload.media.set(id,source.buffer);
        photos.unshift(item);
        return route.fulfill({status:201,json:item});
      }finally{upload.active--;}
    }
    if(renameFixture&&method==='PATCH'&& new RegExp('^/api/photos/qa-[0-6]$').test(path)){
      const id=path.split('/').at(-1),body=route.request().postDataJSON();
      rename.calls.push({id,body});
      const failing=rename.failNext;rename.failNext=false;
      if(rename.hold)await rename.hold;
      if(failing)return route.fulfill({status:503,json:{error:'合成：改名暂时失败'}});
      if(!body||Object.keys(body).length!==1||typeof body.name!=='string'||!body.name.trim()) {
        return route.fulfill({status:400,json:{error:'合成：照片名称必须是唯一的非空字段'}});
      }
      const index=photos.findIndex(photo=>photo.id===id);
      if(index<0)return route.fulfill({status:404,json:{error:'合成：照片不存在'}});
      photos[index]={...photos[index],name:body.name.trim().normalize('NFC')};
      return route.fulfill({json:photos[index]});
    }
    if(renameFixture&&method!=='GET')rename.unexpected.push({method,path});
    if(method!=='GET') return route.abort();
    if(adminDelete&&path==='/admin')return route.fulfill({
      path:pathLib.join(__dirname,'..','public','admin.html'),contentType:'text/html; charset=utf-8'
    });
    if(adminDelete&&path==='/api/admin/overview')return route.fulfill({json:{settings:{},photos,anniversaries:[],users:[]}});
    if(['/','/together.js','/motion.js','/space.css','/lake.svg'].includes(path)) return route.continue();
    if(path==='/api/state') {
      if(uploadFixture)upload.stateReads++;
      return route.fulfill({json:{settings:{},photos,anniversaries:[]}});
    }
    if(path==='/api/me') return route.fulfill({json:{role:adminDelete?'admin':'member'}});
    if(path==='/api/together') return route.fulfill({json:{}});
    if(uploadFixture&&/^\/api\/photos\/qa-upload-[0-2]$/.test(path)){
      const body=upload.media.get(path.split('/').at(-1));
      return body?route.fulfill({contentType:'image/png',body}):route.fulfill({status:404,json:{}});
    }
    const match=/^\/api\/photos\/qa-(\d+)$/.exec(path);
    if(match&&photos.some(photo=>photo.id==='qa-'+match[1])){
      const n=Number(match[1]); requests.push(n);
      if(((mode==='slow'||mode.startsWith('geometry')) && n<2)||(mode==='seam-pending-reduce' && n>=(width<641?1:2))) await gate;
      if(mode==='broken' && n===0) return route.fulfill({status:404,json:{}});
      return route.fulfill({contentType:'image/png', body:Buffer.from(colors[seamFixture?n:n%2],'base64')});
    }
    return route.fulfill({status:404,json:{}});
  });
  if(mode.startsWith('inner')||seamFixture||mode.startsWith('cover-palette')) await page.addInitScript(()=>{
    // Hold the fail-safe only while sampling paused frames. Production is unchanged.
    const timer=window.setTimeout;
    window.setTimeout=function(fn,delay,...args) {
      const measuring=window.__measureInner && delay>=800 && delay<=1800;
      return timer.call(window,fn,measuring?9000:delay,...args);
    };
  });
  if(adminDelete){
    await page.goto(origin+'/admin#photos',{waitUntil:'domcontentloaded'});
    await page.locator('[data-tab="photos"]').click();
    return {page,errors,requests,release,deletion,upload,uploadFiles,photos,rename};
  }
  await page.goto(origin+(options.url??'/'),{waitUntil:'domcontentloaded'});
  if(mode==='empty'){
    await page.locator('#albumEmpty').waitFor();
    return {page,errors,requests,release,deletion,upload,uploadFiles,photos,rename};
  }
  await page.locator('.album-open').waitFor();
  await page.locator('#albumBook').evaluate(el=>el.scrollIntoView({behavior:'instant',block:'center'}));
  return {page,errors,requests,release,deletion,upload,uploadFiles,photos,rename};
}
async function opened(page) {
  await page.locator('#albumVolume[data-book-shape="open"]:not([aria-busy])').waitFor();
}

// Inspect a real frame, not merely the presence of a flip element. The sentinel
// colors are unique to the mock photos. No screenshots are saved to disk.
async function checkHinge(page) {
  const volume=page.locator('#albumVolume');
  const result=await volume.evaluate(el=>{
    const hinge=el.querySelector('.album-turning.cover-open');
    const animations=el.getAnimations({subtree:true}).filter(a=>a instanceof CSSAnimation);
    for(const a of animations){ a.pause(); a.currentTime=a.effect.getTiming().duration*.6; }
    const style=getComputedStyle(hinge);
    return {
      faces:hinge.querySelectorAll(':scope > .album-face').length,
      slope:Math.abs(new DOMMatrix(style.transform).m13),
      perspective:parseFloat(getComputedStyle(el).perspective)
    };
  });
  assert.equal(result.faces,2);
  assert.ok(result.slope>.01 && result.perspective>0,'Hinge must rotate out of plane');
  const frame=await volume.screenshot({timeout:2500});
  const area=await page.evaluate(async b64=>{
    const img=new Image(); img.src='data:image/png;base64,'+b64; await img.decode();
    const c=document.createElement('canvas'); c.width=img.width; c.height=img.height;
    const ctx=c.getContext('2d'); ctx.drawImage(img,0,0);
    const pixels=ctx.getImageData(0,0,c.width,c.height).data;
    let count=0;
    for(let i=0;i<pixels.length;i+=4) {
      const [r,g,b]=[pixels[i],pixels[i+1],pixels[i+2]];
      if((r>125 && r>g*2 && r>b*1.55) || (b>125 && b>r*2 && b>g*1.55)) count++;
    }
    return count/(img.width*img.height);
  },frame.toString('base64'));
  assert.ok(area>.03,'No photo surface visible under the moving cover: '+area);
  await volume.evaluate(el=>el.getAnimations({subtree:true}).forEach(a=>{if(a.playState==='paused')a.play()}));
}

async function checkSpread(page,first,width,photos=synthetic) {
  const stride=width<641?1:2;
  const displayed=photos.slice(first,first+stride);
  const status=(displayed.length===2?(first+1)+'–'+(first+2):String(first+1))+' / '+photos.length;
  await page.waitForFunction(expected=>{
    const el=document.querySelector('#albumVolume');
    return el.dataset.bookShape==='open' && !el.hasAttribute('aria-busy') &&
      document.querySelector('#albumPageStatus').textContent===expected;
  },status);
  // Nearby desktop previews may replace src with an already-decoded Blob.
  // Wait for the live image rather than requiring one superseded src to decode.
  await page.waitForFunction(count=>{
    const images=[...document.querySelectorAll('#photos img')];
    return images.length===count && images.every(img=>img.complete && img.naturalWidth>0);
  },displayed.length);
  const ids=await page.locator('#photos img').evaluateAll(imgs=>{
    const box=document.querySelector('#albumVolume').getBoundingClientRect();
    return imgs.map(img=>{
      const r=img.getBoundingClientRect();
      if(r.left<Math.max(0,box.left)-1 || r.right>Math.min(innerWidth,box.right)+1 ||
         r.top<box.top-1 || r.bottom>box.bottom+1 || r.width<80 || r.height<60){
        throw Error('Missing or clipped photo: '+img.dataset.albumPhoto);
      }
      return img.dataset.albumPhoto;
    });
  });
  assert.deepEqual(ids,displayed.map(p=>p.id));
  assert.equal(await page.locator('#albumVolume .album-turning, #albumVolume .album-mesh').count(),0);
}


async function assertFirstLeaf(page){
  assert.equal(await page.locator('#albumClose,#albumBook .album-close').count(),0,'No cover-closing control may remain, even hidden');
  const previous=page.locator('#albumPrev');
  assert.ok(await previous.isEnabled(),'The existing Previous button can close the first open spread');
  assert.match(await previous.getAttribute('aria-label'),/上一页.*合上/,
    'On the first spread this otherwise ordinary Previous button announces its close action');
  assert.equal(await page.locator('#photos .album-corner[data-album-turn="-1"]').count(),0,'The first open spread has no left page-turn corner');
  assert.equal(await page.locator('#photos .album-open').count(),0,'The cover cannot replace the open first page');
}
async function assertSettledCover(page){
  await page.locator('#albumVolume[data-book-shape="closed"]:not([aria-busy])').waitFor();
  assert.ok(await page.locator('#photos .album-open').isVisible());
  assert.ok(await page.locator('#albumPrev').isDisabled(),'Previous is disabled on the closed cover');
  assert.ok(await page.locator('#albumNext').isEnabled(),'The closed cover can be opened again');
  assert.equal(await page.locator('#albumVolume .album-turning, #photos img').count(),0,
    'No transient cover stage or inner images remain attached inside the closed volume');
}

async function pressBackWithoutAutoScroll(page,mobile){
  const book=page.locator('#albumBook');
  await book.evaluate(el=>el.focus({preventScroll:true}));
  await page.keyboard.press('ArrowLeft');
  if(!mobile)return;
  const surface=page.locator('#albumVolume');
  for(const [type,x] of [['pointerdown',70],['pointerup',240]]){
    await surface.dispatchEvent(type,{pointerId:3,pointerType:'touch',isPrimary:true,button:0,clientX:x,clientY:320});
  }
}


async function check(browser,width,mode) {
  const {page,errors,requests,release}=await setup(browser,width,mode);
  const mobile=width<641, reduced=mode==='reduce';
  const book=page.locator('#albumBook');
  const volume=page.locator('#albumVolume');
  try {
    if(mode==='empty'){
      assert.ok(await book.isHidden()); assert.deepEqual(requests,[]);
      return;
    }
    assert.ok(await book.locator('.album-stamp').isVisible());
    const open=page.locator('.album-open');
    if(mobile) await open.tap(); else await open.click();
    if(reduced){
      await page.locator('.album-turning.cover-open').waitFor({state:'attached'});
      assert.equal(await volume.getAttribute('data-book-shape'),'opening');
      const ms=await volume.evaluate(el=>parseFloat(getComputedStyle(el).getPropertyValue('--album-flip-time')));
      assert.ok(ms>=450 && ms<=720,'Reduced motion must still animate the cover');
    }
    if(mode==='slow'){
      // Hold longer than the 860ms opening animation so a blank commit would fail.
      await page.waitForTimeout(1300);
      assert.equal(await volume.getAttribute('data-book-shape'),'closed');
      assert.equal(await volume.getAttribute('aria-busy'),'true');
      assert.ok(requests.includes(0));
      release();
      await page.locator('.album-turning.cover-open').waitFor({state:'attached'});
      const ready=await volume.locator('img').evaluateAll(imgs=>imgs.map(img=>img.naturalWidth));
      assert.deepEqual(ready,mobile?[400]:[400,400]);
      await checkHinge(page);
    }
    await opened(page);
    if(mode==='broken'){
      const fallback=page.locator('#photos [data-load]');
      assert.match(await fallback.getAttribute('data-load'),/打不开|失败|不可用/);
      assert.notEqual(await fallback.evaluate(el=>getComputedStyle(el,'::after').content),'none');
      assert.ok(await page.locator('#albumNext').isDisabled());
    } else {
      await checkSpread(page,0,width);
      await book.focus();
      await page.keyboard.press('ArrowRight');
      await page.locator('.album-turning.next').waitFor({state:'attached'});
      await page.waitForTimeout(140);
      await page.keyboard.press('ArrowLeft');
      await checkSpread(page,0,width);
      if(mobile){
        // Match the direction and distance of a single-finger left swipe.
        for (const [type,x] of [['pointerdown',240],['pointerup',70]]) {
          await volume.dispatchEvent(type,{pointerId:2,pointerType:'touch',isPrimary:true,button:0,clientX:x,clientY:320});
        }
      } else await page.keyboard.press('ArrowRight');
      if(reduced) await page.locator('.album-turning.next.is-folding').waitFor({state:'attached'});
      await checkSpread(page,mobile?1:2,width);
      await book.press('ArrowLeft');
      await checkSpread(page,0,width);
    }
    await assertFirstLeaf(page);
    await pressBackWithoutAutoScroll(page,mobile);
    await opened(page);
    if(mode!=='broken')await checkSpread(page,0,width);
    await assertFirstLeaf(page);
    assert.ok(await book.evaluate(el=>el.contains(document.activeElement)));
    const previous=page.locator('#albumPrev');
    await previous.press(mode==='reduce'?'Space':'Enter');
    await volume.locator('.album-turning.cover-close').waitFor({state:'attached'});
    await assertSettledCover(page);
    assert.ok(await book.evaluate(el=>document.activeElement===el),
      'Trusted keyboard activation of Previous closes and returns focus to the book when Previous is disabled');
  } finally {
    release();
    await page.close();
    assert.deepEqual(errors,[]);
  }
}

async function checkNavigation(browser,width) {
  const {page,errors,release,photos}=await setup(browser,width,'navigation',1,{url:'/#memories'});
  const mobile=width<641;
  const tapOrClick=target=>mobile?target.tap():target.click();
  const before=structuredClone(photos),mutations=[];
  page.on('request',request=>{
    if(!['GET','HEAD'].includes(request.method()))mutations.push([request.method(),new URL(request.url()).pathname]);
  });
  const nav=page.locator('.space-nav a[href="#memories"]');
  const home=page.locator('.space-nav a[href="#overview"]');
  const cover=page.locator('#albumBook .album-open');
  const closed=page.locator('#albumVolume[data-book-shape="closed"]:not([aria-busy])');
  async function unopenedAlbum(){
    await page.waitForURL(url=>url.hash==='#memories');
    await closed.waitFor();
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.ok(await closed.isVisible(),'Navigation must leave the cover closed until explicitly opened');
    assert.ok(await cover.isVisible());
    assert.equal(await page.locator('#albumVolume .album-turning').count(),0);
  }
  try {
    await unopenedAlbum();
    await tapOrClick(home);
    await page.waitForURL(url=>url.hash==='#overview');
    assert.equal(await nav.count(),1,'The existing top navigation is the album entry');
    assert.equal(await page.locator('#heroAlbum,#overview a[href="#memories"]').count(),0,'No homepage album shortcut remains');

    await tapOrClick(nav);
    await unopenedAlbum();
    await tapOrClick(cover);
    await page.locator('.album-turning.cover-open').waitFor({state:'attached'});
    await checkHinge(page);
    await opened(page);
    await checkSpread(page,0,width);

    await tapOrClick(page.locator('#albumNext'));
    await page.locator('.album-turning.next').waitFor({state:'attached'});
    await checkSpread(page,mobile?1:2,width);
    await tapOrClick(page.locator('#albumPrev'));
    await checkSpread(page,0,width);
    await assertFirstLeaf(page);
    await tapOrClick(home);
    await page.waitForURL(url=>url.hash==='#overview');
    await tapOrClick(nav);
    await page.waitForURL(url=>url.hash==='#memories');
    await checkSpread(page,0,width);
    await assertFirstLeaf(page);
    await tapOrClick(page.locator('#albumPrev'));
    await page.locator('#albumVolume .album-turning.cover-close').waitFor({state:'attached'});
    await assertSettledCover(page);
    await tapOrClick(home);
    await page.waitForURL(url=>url.hash==='#overview');
    await tapOrClick(nav);
    await unopenedAlbum();
    await tapOrClick(cover);
    await checkSpread(page,0,width);
    await assertFirstLeaf(page);

    assert.deepEqual(photos,before,'Browsing does not modify synthetic photos, metadata or ordering');
    assert.deepEqual(mutations,[],'Navigation and page turns must not submit any writes');
  } finally {
    release();
    await page.close();
    assert.deepEqual(errors,[]);
  }
}



async function checkFilterKeepsAlbumOpen(browser,width){
  const {page,errors,release,photos}=await setup(browser,width,'filter-navigation');
  const month=page.locator('#photoPeriod'),cover=page.locator('#photos .album-open'),book=page.locator('#albumBook');
  const volume=page.locator('#albumVolume'),mobile=width<=640;
  const first=photos.filter(p=>p.createdAt.startsWith('2026-04'));
  const second=photos.filter(p=>p.createdAt.startsWith('2026-03'));
  try{
    await month.selectOption('2026-03');
    assert.ok(await cover.isVisible(),'Choosing a month before opening still lets the reader open the cover');
    assert.ok(await page.locator('#albumPrev').isDisabled());
    if(mobile)await cover.tap();else await cover.click();
    await checkSpread(page,0,width,second);
    await assertFirstLeaf(page);
    await book.press('ArrowRight');
    await checkSpread(page,mobile?1:2,width,second);
    await month.selectOption('2026-04');
    await checkSpread(page,0,width,first);
    await assertFirstLeaf(page);
    assert.equal(await volume.locator('.album-turning').count(),0,'Filtering resets the open spread without a second cover transition');
    await month.selectOption('');
    await checkSpread(page,0,width,photos);
    await assertFirstLeaf(page);
    assert.equal(await month.inputValue(),'');
    console.log('PASS album filter and clear retain open state on the relevant first page',width);
  }finally{release();await page.close();assert.deepEqual(errors,[]);}
}


async function sampleFold(page,fraction) {
  const volume=page.locator('#albumVolume');
  return volume.evaluate(async(el,fraction)=>{
    const canvas=el.querySelector('canvas.album-mesh');
    if (!canvas) throw Error('No intermediate paper canvas');
    const [animation]=canvas.getAnimations();
    if (!animation) throw Error('No canvas clock');
    animation.pause();
    const duration=animation.effect.getTiming().duration;
    animation.currentTime=duration*fraction;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const ctx=canvas.getContext('2d');
    const {width:w,height:h}=canvas;
    const pixels=ctx.getImageData(0,0,w,h).data;
    const scale=w/canvas.clientWidth, base=Math.round(scale*-parseFloat(canvas.style.top));
    const nearTop=[], topEdge=new Int32Array(w).fill(h);
    let count=0, above=0, ink=0, left=w,right=0,top=h,bottom=0;
    for(let y=0;y<h;y++){
      for(let x=0;x<w;x++){
        const i=(y*w+x)*4;
        if(pixels[i+3]<230) continue; // Shadow and antialiasing are not the paper.
        count++; left=Math.min(left,x); right=Math.max(right,x);
        top=Math.min(top,y); bottom=Math.max(bottom,y);
        topEdge[x]=Math.min(topEdge[x],y);
        if(y<base-2*scale) above++;
        const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
        if((r>1.7*g && r>1.4*b)||(b>1.65*r&&b>1.55*g)) ink++;
      }
    }
    for(let i=0;i<9;i++){
      const x=Math.round(left+(right-left)*(.1+i*.1));
      nearTop.push(topEdge[x]===h?null:Math.round((base-topEdge[x])/scale));
    }
    return {
      fraction,duration,counter:document.querySelector('#albumPageStatus').textContent,
      progress:+canvas.dataset.progress,
      paper:Math.round(count/scale**2),lifted:Math.round(above/scale**2),
      ink:Math.round(ink/scale**2),rise:Math.round((base-top)/scale),
      width:Math.round((right-left)/scale),height:Math.round((bottom-top)/scale),nearTop
    };
  },fraction);
}

async function checkInnerCurl(browser,width,reduced) {
  const {page,errors,release}=await setup(browser,width,reduced?'inner-reduce':'inner');
  const stride=width<=640?1:2;
  try{
    assert.equal(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches),reduced);
    const storage=await page.evaluate(()=>Object.entries(localStorage).sort());
    await page.locator('.album-open').click();
    await page.locator('.album-turning.cover-open').waitFor({state:'attached'});
    await checkSpread(page,0,width);
    const counter=page.locator('#albumPageStatus');
    const volume=page.locator('#albumVolume');
    await page.evaluate(()=>{window.__measureInner=true});
    for (const [button,selector,target] of [['#albumNext','next',stride],['#albumPrev','prev',0]]) {
      const before=await counter.textContent();
      if(width<=640) await page.locator(button).tap();
      else await page.locator(button).click();
      await volume.locator('.album-turning.'+selector+'.is-folding').waitFor({state:'attached'});
      await volume.locator('canvas.album-mesh').waitFor();
      const frames=[];
      for (const fraction of [.25,.5,.75]) {
        const sample=await sampleFold(page,fraction);
        assert.equal(sample.counter,before,'Page must not be committed during the fold');
        assert.ok(Math.abs(sample.progress-fraction)<.01,'Animation must render the intended intermediate position');
        frames.push(sample);
      }
      const diagnostic=JSON.stringify(frames);
      const [early,middle,late]=frames;
      assert.ok(frames.every(frame=>{
        return frame.duration>=(reduced?600:900) && frame.duration<=(reduced?850:1300) &&
          frame.width>75 && frame.height>100 && frame.paper>12000;
      }),'The paper must remain physically visible in every phase: '+diagnostic);
      assert.ok(early.ink>10000 && middle.ink>5000,'Photo texture should travel on the front of the moving sheet: '+diagnostic);
      assert.ok(early.paper>middle.paper*1.1 && middle.paper>late.paper*1.12,'The exposed sheet must change during the turn: '+diagnostic);
      assert.ok(early.rise<8 && middle.rise>5 && late.rise>50 && late.lifted>5000,
        'A corner must lift progressively off the starting page: '+diagnostic);
      const edge=late.nearTop.filter(x=>x!==null);
      assert.ok(Math.max(...edge)-Math.min(...edge)>25,'The lifted edge should be diagonal, not flat: '+diagnostic);
      if(width<=640) assert.ok(late.ink<1000,'The turned single-page reverse should be plain paper: '+diagnostic);
      console.log('PASS diagonal inner fold',width,reduced?'reduced':'default',selector,diagnostic);
      await volume.evaluate(el=>el.querySelector('canvas.album-mesh').getAnimations()[0].play());
      await checkSpread(page,target,width);
    }
    assert.deepEqual(await page.evaluate(()=>Object.entries(localStorage).sort()),storage,'Motion must not need localStorage changes');
  } finally {
    release();
    await page.close();
    assert.deepEqual(errors,[]);
  }
}


async function waitAlbumStatus(page,status) {
  await page.waitForFunction(expected=>{
    const el=document.querySelector('#albumVolume'),imgs=[...document.querySelectorAll('#photos img')];
    return document.querySelector('#albumPageStatus').textContent===expected&&!el.hasAttribute('aria-busy')&&
      imgs.length>0&&imgs.every(img=>img.complete&&img.naturalWidth>0);
  },status);
}

async function readTextureFrame(page,fraction) {
  return page.locator('#albumVolume').evaluate(async(el,fraction)=>{
    const canvas=el.querySelector('canvas.album-mesh'),clock=canvas.getAnimations()[0];
    clock.pause(); clock.currentTime=clock.effect.getTiming().duration*fraction;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const {width:w,height:h}=canvas,scale=w/canvas.clientWidth;
    const data=canvas.getContext('2d').getImageData(0,0,w,h).data;
    const marks=[new Uint8Array(w*h),new Uint8Array(w*h)], area=[0,0];
    // Turning backward lands the reverse print on the right sheet. Observe its
    // interior, excluding round corners/spine and independent of Canvas DPR.
    const padX=-parseFloat(canvas.style.left),padY=-parseFloat(canvas.style.top);
    const left=(padX+el.clientWidth*.5+16)*scale,right=(padX+el.clientWidth-16)*scale;
    const top=(padY+16)*scale,bottom=(padY+el.clientHeight-16)*scale;
    let cover=0,expected=0;
    for(let y=1;y<h-1;y++){
      for(let x=1;x<w-1;x++){
        const k=w*y+x,i=k*4,opaque=data[i+3]>220;
        if(x>=left&&x<right&&y>=top&&y<bottom){expected++;if(opaque)cover++;}
        if(!opaque)continue;
        const r=data[i],g=data[i+1],b=data[i+2];
        if(g>100&&g>r*1.75&&g>b*1.75){marks[0][k]=1;area[0]++;}
        if(r>100&&b>100&&r>g*1.75&&b>g*1.75){marks[1][k]=1;area[1]++;}
      }
    }
    // The only saturated green/magenta mark on its assigned face is a single
    // diagonal line. Connected component mass catches broken/doubled stripes.
    const largest=marks.map(mask=>{
      let size=0;
      for(let i=w+1;i<mask.length-w-1;i++) if(mask[i]){
        const queue=[i];mask[i]=0;
        for(let q=0;q<queue.length;q++){
          const p=queue[q];
          for(const dy of [-1,0,1])for(const dx of [-1,0,1]){
            const next=p+w*dy+dx;
            if(mask[next]){queue.push(next);mask[next]=0;}
          }
        }
        size=Math.max(size,queue.length);
      }
      return size;
    });
    return {fraction,progress:+canvas.dataset.progress,
      counter:document.querySelector('#albumPageStatus').textContent,
      cover:+(cover/expected).toFixed(3), area:area.map(n=>Math.round(n/scale**2)),
      continuous:largest.map((n,i)=>area[i]?+(n/area[i]).toFixed(3):0)};
  },fraction);
}

async function checkLastPageTexture(browser,width,dpr,reduced) {
  const {page,errors,release}=await setup(browser,width,reduced?'seam-reduce':'seam',dpr);
  const mobile=width<=640, stride=mobile?1:2, book=page.locator('#albumVolume');
  const pick=id=>mobile?page.locator(id).tap():page.locator(id).click();
  try{
    await pick('.album-open');
    await book.locator('.album-turning.cover-open').waitFor({state:'attached'});
    await waitAlbumStatus(page,mobile?'1 / 5':'1–2 / 5');
    for(let number=1;number<5;number+=stride){
      await pick('#albumNext');
      const next=number+stride, status=mobile||next===5?next+' / 5':next+'–'+(next+1)+' / 5';
      await waitAlbumStatus(page,status);
    }
    assert.ok(await page.locator('#albumNext').isDisabled(),'Next remains disabled at the very last page');
    assert.doesNotMatch(await page.locator('#albumPrev').getAttribute('aria-label'),/合上/,
      'Previous goes back, not to the cover, when it is used on the last page');
    await page.locator('#albumBook').press('ArrowRight');
    await page.waitForTimeout(130);
    await waitAlbumStatus(page,'5 / 5');
    assert.equal(await book.locator('.album-turning.cover-close').count(),0,
      'A next-direction key cannot close the book on its final page');
    assert.ok(await page.locator('#albumNext').isDisabled());
    await page.evaluate(()=>{window.__measureInner=true});
    await pick('#albumPrev');
    await book.locator('canvas.album-mesh').waitFor();
    const samples=[];
    for(const fraction of [.015,.25,.52,.73,.93,.985]){
      const frame=await readTextureFrame(page,fraction);
      assert.equal(frame.counter,'5 / 5','The old page counter must remain until commit');
      assert.ok(Math.abs(frame.progress-fraction)<.01);
      samples.push(frame);
    }
    const diagnostic=JSON.stringify({width,dpr,reduced,samples});
    for(const early of samples.slice(0,3)){
      assert.ok(early.area[0]>250 && early.continuous[0]>.985 && early.area[1]<15,
        'The old front photo split or got replaced during the first half: '+diagnostic);
    }
    if(mobile){
      assert.ok(samples.slice(3).every(frame=>frame.area[0]<15 && frame.area[1]<15),
        'The single-page reverse should be plain paper, not a stale photo: '+diagnostic);
    } else {
      assert.ok(samples.slice(3).every(frame=>frame.area[0]<15 && frame.area[1]>350 && frame.continuous[1]>.985),
        'The incoming reverse photo split/leaked through the wrong face: '+diagnostic);
      assert.ok(samples[4].cover>.74 && samples[5].cover>.95,
        'The moving reverse must occupy its landing leaf before commit, not pop into view at the end: '+diagnostic);
    }
    console.log('PASS album texture continuity',diagnostic);
    await book.evaluate(el=>el.querySelector('canvas.album-mesh').getAnimations()[0].play());
    await waitAlbumStatus(page,mobile?'4 / 5':'3–4 / 5');
    const landed=await page.locator('#photos img').evaluateAll(imgs=>imgs.map(img=>img.dataset.albumPhoto));
    assert.deepEqual(landed,mobile?['qa-3']:['qa-2','qa-3']);
  } finally {
    release();
    await page.close();
    assert.deepEqual(errors,[]);
  }
}

async function checkPendingInner(browser,width){
  const {page,errors,release}=await setup(browser,width,'seam-pending-reduce');
  const mobile=width<641,volume=page.locator('#albumVolume'),wanted=mobile?['qa-1']:['qa-2','qa-3'];
  const use=id=>mobile?page.locator(id).tap():page.locator(id).click();
  try {
    await use('.album-open');
    await waitAlbumStatus(page,mobile?'1 / 5':'1–2 / 5');
    await use('#albumNext');
    await volume.locator('canvas.album-mesh').waitFor();
    const old=await volume.locator('.album-face.front img').evaluate(img=>({
      id:img.dataset.albumPhoto,ready:img.naturalWidth>0
    }));
    assert.deepEqual(old,{id:mobile?'qa-0':'qa-1',ready:true});
    await volume.locator('.album-turning').waitFor({state:'detached'});
    const data=await volume.locator('#photos img').evaluateAll(imgs=>imgs.map(img=>({
      id:img.dataset.albumPhoto, decoded:img.naturalWidth>0, label:img.parentElement.dataset.load
    })));
    assert.deepEqual(data.map(photo=>photo.id),wanted);
    assert.ok(data.every(photo=>!photo.decoded&&/加载中/.test(photo.label)),
      'The incoming photo must show its own pending state, not the old image or a blank: '+JSON.stringify(data));
    release();
    await waitAlbumStatus(page,mobile?'2 / 5':'3–4 / 5');
    await page.waitForFunction(()=>!document.querySelector('#photos [data-load]'));
    console.log('PASS album pending images do not substitute stale photos',width);
  }finally{release();await page.close();assert.deepEqual(errors,[]);}
}


function deleteControl(page,id){
  return page.locator('#photos [data-space-delete="photo"][data-item="'+id+'"]');
}
function photoControl(page,id){
  return page.locator('#photos figure').filter({has:page.locator('[data-space-delete="photo"][data-item="'+id+'"]')}).locator('[data-view-photo]');
}
async function assertAlbumViewer(page,id,caption) {
  const opener=photoControl(page,id);
  await opener.press('Enter');
  const viewer=page.locator('#photoViewer');
  await viewer.waitFor();
  assert.equal(await viewer.locator('[data-space-delete="photo"]').count(),0,'Do not create an extra deletion control inside the photo viewer');
  assert.match(await viewer.locator('#viewerCaption').textContent(),caption);
  assert.equal(await viewer.locator('#viewerImage').getAttribute('src'),'/api/photos/'+id);
  await page.keyboard.press('Escape');
  await viewer.waitFor({state:'hidden'});
  assert.ok(await opener.evaluate(el=>el===document.activeElement),'Photo viewer focus returns to the original photo');
}

async function checkDeleteConfirmation(browser,width,last=false){
  const {page,errors,release,deletion}=await setup(browser,width,last?'delete-last-reduce':'delete-many-reduce');
  const cancel=page.locator('#siteConfirmCancel'),accept=page.locator('#siteConfirmAccept');
  const confirmation=page.locator('#siteConfirmDialog'),error=page.locator('#siteConfirmError');
  const trigger=deleteControl(page,'qa-0');
  let resolveRequest;
  try{
    await page.locator('.album-open').click();
    await opened(page);
    await assertAlbumViewer(page,'qa-0',/Scene 1/);
    const initialCounter=await page.locator('#albumPageStatus').textContent();

    // Return is intentionally safe as soon as the destructive confirmation opens.
    await trigger.press('Enter');
    await confirmation.waitFor();
    assert.ok(await cancel.evaluate(el=>el===document.activeElement),'The default focus must be Cancel, never Delete');
    await page.keyboard.press('Enter');
    await confirmation.waitFor({state:'hidden'});
    assert.equal(deletion.calls.length,0,'Confirm was not requested; an accidental Enter must make no DELETE call');
    assert.ok(await trigger.evaluate(el=>el===document.activeElement),'Cancel restores the original photo delete control');
    assert.equal(await page.locator('#albumPageStatus').textContent(),initialCounter);
    await trigger.click();
    await confirmation.waitFor();
    await page.keyboard.press('Escape');
    await confirmation.waitFor({state:'hidden'});
    assert.equal(deletion.calls.length,0);
    assert.ok(await trigger.evaluate(el=>el===document.activeElement),'Escape restores the focused delete control');

    await trigger.press('Enter');
    await confirmation.waitFor();
    if(!last){
      deletion.hold=new Promise(resolve=>{resolveRequest=resolve});
      deletion.failNext=true;
      await accept.press('Enter');
      for(let i=0;i<30&&!deletion.calls.length;i++)await new Promise(resolve=>setTimeout(resolve,25));
      assert.deepEqual(deletion.calls,['qa-0'],'Exactly one DELETE request for the selected synthetic photo');
      assert.ok(await accept.isDisabled(),'The accept action must be unavailable while a request is already running');
      await page.keyboard.press('Enter');
      await accept.dispatchEvent('click');
      for(let i=0;i<3;i++)await page.evaluate(()=>new Promise(requestAnimationFrame));
      assert.deepEqual(deletion.calls,['qa-0'],'Repeated Enter or click may not duplicate an in-flight deletion');
      resolveRequest();resolveRequest=null;deletion.hold=null;
      await error.filter({hasText:'合成：网络失败，请重试'}).waitFor();
      assert.ok(await confirmation.isVisible(),'Leave the same confirmation visible with its failure and retry option');
      await page.waitForFunction(()=>!document.querySelector('#siteConfirmAccept').disabled);
      assert.equal(await page.locator('#albumPageStatus').textContent(),initialCounter);
      assert.equal(await trigger.count(),1,'No optimistic removal while deletion failed');
    }
    await accept.press('Enter');
    await confirmation.waitFor({state:'hidden'});
    assert.deepEqual(deletion.calls,last?['qa-0']:['qa-0','qa-0']);
    await trigger.waitFor({state:'detached'});
    if(last){
      await page.locator('#albumEmpty').waitFor();
      await page.waitForFunction(()=>document.activeElement?.id==='uploadPhoto');
      assert.ok(await page.locator('#albumBook').isHidden(),'Removing the last synthetic photo leads to the normal empty state');
    } else {
      await opened(page);
      await waitAlbumStatus(page,width<641?'1 / 2':'1–2 / 2');
      await page.waitForFunction(()=>document.activeElement?.matches('#photos [data-view-photo]'));
      assert.ok(await photoControl(page,'qa-1').evaluate(el=>el===document.activeElement),
        'Restore focus to the first surviving photo, not a detached destructive control');
      await assertAlbumViewer(page,'qa-1',/Scene 2/);
    }
    console.log('PASS album delete safe default, focus, request de-dup and viewer continuity',width,last?'last photo':'retry + remaining photos');
  }finally{
    if(resolveRequest)resolveRequest();
    release();await page.close();assert.deepEqual(errors,[]);
  }
}


async function checkAdminDeleteConfirmation(browser) {
  const {page,errors,release,deletion}=await setup(browser,1280,'delete-admin-reduce');
  const target=page.locator('#photoGrid [data-photo="qa-0"]'),confirmation=page.locator('#siteConfirmDialog');
  const accept=page.locator('#siteConfirmAccept'),cancel=page.locator('#siteConfirmCancel');
  try{
    await target.waitFor();
    await target.press('Enter');
    await confirmation.waitFor();
    assert.ok(await cancel.evaluate(el=>el===document.activeElement),'Admin album uses the same safe custom confirmation');
    await page.keyboard.press('Enter');
    await confirmation.waitFor({state:'hidden'});
    assert.deepEqual(deletion.calls,[]);
    assert.ok(await target.evaluate(el=>el===document.activeElement));
    await target.click();
    await confirmation.waitFor();
    await accept.press('Enter');
    await confirmation.waitFor({state:'hidden'});
    await target.waitFor({state:'detached'});
    assert.deepEqual(deletion.calls,['qa-0']);
    assert.equal(await page.locator('#photoGrid [data-photo]').count(),2,'Only the selected mock photo was removed');
    console.log('PASS admin album reuses safe custom photo deletion dialog');
  }finally{release();await page.close();assert.deepEqual(errors,[]);}
}



async function checkBatchPhotoUpload(browser,width) {
  const {page,errors,release,upload,uploadFiles,photos}=await setup(browser,width,'upload-multi-reduce');
  const button=page.locator('#uploadPhoto'),input=page.locator('#file'),book=page.locator('#albumBook');
  const uploadBox=page.locator('#albumUploadFeedback'),status=page.locator('#albumUploadStatus');
  const failed=page.locator('#albumUploadFailures'),retry=page.locator('#albumUploadRetry');
  const names=uploadFiles.map(file=>file.name),filter=page.locator('#photoPeriod');
  const oldMonth=width<641?'2026-04':'',visibleTotal=total=>oldMonth?7:total;
  let unblockFirst;
  try{
    if(oldMonth)await filter.selectOption(oldMonth);
    await page.locator('.album-open').click();
    await opened(page);
    await checkSpread(page,0,width);
    await book.press('ArrowRight');
    await checkSpread(page,width<641?1:2,width);
    const anchor=await page.locator('#photos img[data-album-photo]').first().getAttribute('data-album-photo');
    const initialReads=upload.stateReads;
    assert.equal(await input.evaluate(el=>el.multiple),true,'The existing gallery chooser must allow selecting several files in one interaction');

    upload.failNames.add(names[1]);
    upload.hold=new Promise(resolve=>{unblockFirst=resolve});
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),button.press('Enter')]);
    await picker.setFiles(uploadFiles);
    await uploadBox.waitFor();
    for(let i=0;i<45&&upload.calls.length===0;i++)await new Promise(resolve=>setTimeout(resolve,25));
    assert.deepEqual(upload.calls.map(row=>row.name),[names[0]],
      'Only the first application request can begin while its server response is pending');
    assert.equal(upload.active,1);
    await page.locator('#albumUploadProgress').waitFor();
    assert.ok(await button.isDisabled(),'A second batch should not start during the first');
    unblockFirst();unblockFirst=null;upload.hold=null;

    await retry.waitFor();
    await failed.getByText(names[1],{exact:false}).first().waitFor();
    assert.doesNotMatch(await failed.textContent(),new RegExp(names[0]+'|'+names[2]));
    assert.deepEqual(upload.calls.map(row=>row.name),names,
      'Run files in selection order and continue with the third after the second fails');
    assert.deepEqual(upload.successful,[names[0],names[2]]);
    assert.equal(upload.maxActive,1,'Multi-selection still uploads only one file at a time');
    await page.waitForFunction(total=>document.querySelector('#albumPageStatus')?.textContent.endsWith('/ '+total),visibleTotal(9));
    assert.equal(await filter.inputValue(),oldMonth,'Do not clear the selected month when refreshing after upload');
    await page.locator('#photos img[data-album-photo="'+anchor+'"]').waitFor();
    assert.equal(upload.stateReads,initialReads+1,'One state reload at the end of the first batch, not one per photo');
    assert.equal(photos.length,9);

    await retry.press('Enter');
    await status.filter({hasText:/已上传 3 张照片/}).waitFor();
    await page.waitForFunction(total=>document.querySelector('#albumPageStatus')?.textContent.endsWith('/ '+total),visibleTotal(10));
    await page.waitForFunction(()=>document.querySelector('#albumUploadRetry')?.hidden ||
      !document.querySelector('#albumUploadRetry')?.getClientRects().length);
    assert.deepEqual(upload.calls.map(row=>row.name),[...names,names[1]],'Retry only the prior failed photo');
    assert.deepEqual(upload.successful,[names[0],names[2],names[1]]);
    assert.equal(upload.maxActive,1);
    assert.equal(await input.inputValue(),'','Clear the chooser so the same filename can be selected again later');
    assert.equal(photos.length,new Set(photos.map(photo=>photo.id)).size);
    assert.equal(await filter.inputValue(),oldMonth);
    assert.equal(upload.stateReads,initialReads+2,'Retry also has one state refresh, no repeated per-photo reads');
    await page.locator('#photos img[data-album-photo="'+anchor+'"]').waitFor();
    assert.ok((await status.textContent()).trim(),'Finished batch leaves legible feedback');

    await opened(page);
    const earlier=await page.locator('#albumPageStatus').textContent();
    const next=page.locator('#albumNext'),prev=page.locator('#albumPrev');
    const forward=await next.isEnabled();
    await book.press(forward?'ArrowRight':'ArrowLeft');
    await page.waitForFunction(previous=>document.querySelector('#albumPageStatus')?.textContent!==previous,earlier);
    await opened(page);
    assert.ok((await page.locator('#albumPageStatus').textContent()).endsWith('/ '+visibleTotal(10)));
    if(forward)assert.ok(await prev.isEnabled(),'After uploading, album still navigates from a consistent seek position');
    if(oldMonth){
      await filter.selectOption('');
      await waitAlbumStatus(page,'1 / 10');
      await assertFirstLeaf(page);
      await page.locator('#photos img[data-album-photo="qa-upload-2"]').waitFor();
    }
    console.log('PASS batch upload, ordered one-at-a-time, partial failure only retries failed photo; book still turns',width);
  }finally{
    if(unblockFirst)unblockFirst();
    release();await page.close();assert.deepEqual(errors,[]);
  }
}



async function checkPhotoRename(browser,width) {
  const {page,errors,release,rename,photos}=await setup(browser,width,'rename-photo-reduce');
  const filter=page.locator('#photoPeriod'),book=page.locator('#albumBook');
  const first=width<641?1:2,id='qa-'+first,old=photos.find(row=>row.id===id);
  const names=page.locator('#photos .album-photo-name');
  const edit=page.locator('#photos [data-space-rename="photo"][data-item="'+id+'"]');
  const del=deleteControl(page,id);
  const figure=page.locator('#photos figure').filter({has:page.locator('[data-space-rename="photo"][data-item="'+id+'"]')});
  const caption=figure.locator('.album-photo-name'),img=figure.locator('img');
  const dialog=page.locator('#photoRenameDialog'),input=page.locator('#photoRenameInput');
  const save=page.locator('#photoRenameSave'),cancel=page.locator('#photoRenameCancel');
  let restoreNetwork;
  const pencilFocus=()=>page.waitForFunction(target=>{
    const node=document.activeElement;
    return node?.dataset.spaceRename==='photo'&&node.dataset.item===target;
  },id);
  const snapshot=()=>img.evaluate(el=>{
    const canvas=document.createElement('canvas');canvas.width=1;canvas.height=1;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(el,0,0,1,1);
    return {id:el.dataset.albumPhoto,url:el.currentSrc,width:el.naturalWidth,height:el.naturalHeight,
      swatch:[...ctx.getImageData(0,0,1,1).data]};
  });
  try{
    await filter.selectOption('2026-04');
    await page.locator('.album-open').click();
    await opened(page);
    await book.press('ArrowRight');
    await checkSpread(page,first,width);
    await names.first().waitFor();
    await img.waitFor();
    await page.waitForFunction(target=>document.querySelector('#photos img[data-album-photo="'+target+'"]')?.naturalWidth>0,id);
    assert.equal((await caption.textContent()).trim(),old.name);
    const initialCounter=await page.locator('#albumPageStatus').textContent(),before=await snapshot();
    // Desktop album pages can display a decoded in-memory preview; the
    // viewer must still resolve the stable original API image URL by ID.
    assert.ok(before.url.startsWith('blob:')||before.url.endsWith('/api/photos/'+id));
    const paired=await edit.evaluate(el=>{
      const next=el.nextElementSibling, a=el.getBoundingClientRect(),b=next?.getBoundingClientRect();
      return {sibling:next?.dataset.spaceDelete,item:next?.dataset.item,
        horizontal:a.right<=b?.left+1,aligned:Math.abs(a.top-b?.top)<7};
    });
    assert.deepEqual(paired,{sibling:'photo',item:id,horizontal:true,aligned:true},
      'The pencil is immediately to the left of the existing delete control');
    const vector=edit.locator('svg').first();
    assert.ok(await vector.isVisible());
    assert.equal(await vector.getAttribute('aria-hidden'),'true');
    assert.match(await edit.getAttribute('aria-label'),/重命名|编辑/);
    assert.ok(await del.isVisible(),'Keep the existing separate delete action');
    await caption.scrollIntoViewIfNeeded();
    const target=await caption.evaluate(el=>{
      const range=new Range();range.selectNodeContents(el);
      const r=range.getBoundingClientRect();
      document.getSelection().removeAllRanges();
      return {x0:r.left+2,x1:r.right-2,y:r.top+r.height/2};
    });
    assert.ok(target.x1-target.x0>13);
    await page.mouse.move(target.x0,target.y);
    await page.mouse.down();
    await page.mouse.move(target.x1,target.y,{steps:8});
    await page.mouse.up();
    assert.equal(await page.evaluate(()=>getSelection().toString()),'','The visible static photo caption cannot be dragged into a selection');
    await page.mouse.dblclick(target.x0+4,target.y);
    assert.equal(await page.evaluate(()=>getSelection().toString()),'','Static captions should also resist double-click selection');

    await edit.press('Enter');
    await dialog.waitFor();
    assert.equal(await input.inputValue(),old.name);
    assert.ok(await input.evaluate(el=>el===document.activeElement));
    assert.notEqual(await input.evaluate(el=>getComputedStyle(el).userSelect),'none','Only static captions suppress selection');
    await input.fill('取消这次合成改名');
    await cancel.press('Enter');
    await dialog.waitFor({state:'hidden'});
    await pencilFocus();
    assert.equal(rename.calls.length,0);
    assert.equal((await caption.textContent()).trim(),old.name);

    await edit.click();
    await dialog.waitFor();
    await input.fill('用 Esc 放弃');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await pencilFocus();
    assert.equal(rename.calls.length,0);

    await edit.press('Enter');
    await dialog.waitFor();
    await input.fill('  ');
    if(await save.isEnabled()){
      await save.press('Enter');
      await dialog.locator('#photoRenameError').filter({hasText:/名称|文字|字符/}).waitFor();
    }
    assert.equal(rename.calls.length,0,'Blank names must not contact the endpoint');
    const next='合成新标题 <b>湖边</b> 🌙';
    await input.fill('  '+next+'  ');
    rename.failNext=true;
    rename.hold=new Promise(resolve=>{restoreNetwork=resolve});
    await save.press('Enter');
    for(let i=0;i<40&&!rename.calls.length;i++)await new Promise(resolve=>setTimeout(resolve,25));
    assert.deepEqual(rename.calls,[{id,body:{name:next}}],'Submit only a trimmed display name, never original file metadata');
    assert.ok(await save.isDisabled(),'Do not allow an overlapping PATCH while a rename is pending');
    await page.keyboard.press('Enter');
    assert.equal(rename.calls.length,1);
    restoreNetwork();restoreNetwork=null;rename.hold=null;
    await dialog.locator('#photoRenameError').filter({hasText:'合成：改名暂时失败'}).waitFor();
    assert.ok(await dialog.isVisible());
    assert.match(await input.inputValue(),/合成新标题/,'A failed rename keeps the draft for retry');
    assert.equal((await caption.textContent()).trim(),old.name,'Keep the original title until a confirmed save');
    assert.equal(await page.locator('#albumPageStatus').textContent(),initialCounter);

    await save.press('Enter');
    await dialog.waitFor({state:'hidden'});
    await pencilFocus();
    await caption.filter({hasText:next}).waitFor();
    assert.equal((await caption.textContent()).trim(),next);
    assert.equal(await caption.locator('b').count(),0,'Treat the name as text, not rendered markup');
    assert.deepEqual(rename.calls,[{id,body:{name:next}},{id,body:{name:next}}]);
    assert.deepEqual(rename.unexpected,[],'Rename never uploads/replaces/deletes a photo');
    assert.deepEqual(photos.find(row=>row.id===id),{...old,name:next});
    assert.deepEqual(await snapshot(),before,'ID, photo URL, resolution and painted original image remain identical');
    assert.equal(await page.locator('#albumPageStatus').textContent(),initialCounter);
    assert.equal(await filter.inputValue(),'2026-04');

    await book.press('ArrowRight');
    await checkSpread(page,width<641?2:4,width);
    await book.press('ArrowLeft');
    await checkSpread(page,first,width);
    await caption.filter({hasText:next}).waitFor();
    assert.equal(await filter.inputValue(),'2026-04');
    await assertAlbumViewer(page,id,/湖边/);
    console.log('PASS photo rename: static caption, pencil order, safe cancel, 503 replay, only name changed, page, filter and original-image continuity',width);
  }finally{
    if(restoreNetwork)restoreNetwork();
    release();await page.close();assert.deepEqual(errors,[]);
  }
}



async function startBookTrace(page){
  await page.evaluate(()=>{
    window.__albumGeometry?.stop();
    const volume=document.querySelector('#albumVolume'),shell=document.querySelector('#albumBook');
    const toolbar=shell.querySelector('.album-toolbar'),timeline=document.querySelector('#timeline');
    const live=shell.querySelector('#albumPageStatus'),prev=shell.querySelector('#albumPrev');
    const frames=[];
    let raf=0,active=true;
    const measure=()=>{
      const shellBox=shell.getBoundingClientRect(),book=volume.getBoundingClientRect();
      const controls=toolbar.getBoundingClientRect(),next=timeline.getBoundingClientRect();
      const label=live.getBoundingClientRect(),y=window.scrollY;
      const hinge=volume.querySelector('.album-turning.cover-open,.album-turning.cover-close');
      const canvas=volume.querySelector('canvas.album-mesh');
      const transform=hinge?getComputedStyle(hinge).transform:'none';
      const roll=transform==='none'?0:new DOMMatrix(transform).m13;
      frames.push({
        shape:volume.dataset.bookShape,busy:volume.hasAttribute('aria-busy'),y:y,
        shellTop:shellBox.top+y,shellH:shellBox.height,volumeTop:book.top+y,volumeH:book.height,
        volumeWidth:book.width,barTop:controls.top+y,barH:controls.height,timelineTop:next.top+y,
        labelTop:label.top+y,labelH:label.height,text:live.textContent,prevDisabled:prev.disabled,
        roll,coverRate:hinge?.getAnimations()[0]?.playbackRate??null,
        progress:canvas?+canvas.dataset.progress:null
      });
    };
    const step=()=>{if(active){measure();raf=requestAnimationFrame(step);}};
    window.__albumGeometry={stop(){active=false;cancelAnimationFrame(raf);measure();return frames;}};
    step();
  });
}
async function finishBookTrace(page,description){
  const frames=await page.evaluate(async ()=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const frames=window.__albumGeometry.stop();
    delete window.__albumGeometry;
    return frames;
  });
  assert.ok(frames.length>8,'Expected sampled live motion, not only before/after: '+description);
  const drift={};
  for(const key of ['shellTop','shellH','volumeTop','volumeH','barTop','barH','timelineTop','labelTop','labelH','y']){
    const values=frames.map(frame=>frame[key]);
    drift[key]=Math.round((Math.max(...values)-Math.min(...values))*100)/100;
  }
  const faults=Object.entries(drift).filter(([,px])=>px>1);
  const important=frames.filter((frame,i)=>i===0||i===frames.length-1||frame.shape!==frames[i-1]?.shape||
    frame.busy!==frames[i-1]?.busy);
  assert.deepEqual(faults,[],'No vertical reflow or scroll during '+description+': '+JSON.stringify({drift,frames:important}));
  return {frames,drift};
}

async function checkStableGeometry(browser,{width,height,reduced}){
  const {page,errors,requests,release,photos}=await setup(browser,width,reduced?'geometry-reduce':'geometry',1,{height,photoCount:11});
  const checkFace=first=>checkSpread(page,first,width,photos);
  const mobile=width<=640, stride=mobile?1:2, volume=page.locator('#albumVolume'),book=page.locator('#albumBook');
  const cover=page.locator('#photos .album-open');
  const preparePointer=async target=>{
    await target.scrollIntoViewIfNeeded();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const rect=await target.boundingBox(),view=page.viewportSize();
    assert.ok(rect,'Expected a visible native album control');
    const x=Math.max(4,Math.min(view.width-4,rect.x+rect.width/2));
    const y=Math.max(4,Math.min(view.height-4,rect.y+rect.height/2));
    assert.ok(await target.evaluate((el,point)=>el.contains(document.elementFromPoint(point.x,point.y)),{x,y}),
      'The tracked trigger should be the actual clickable element, without auto scroll during the trace');
    return ()=>mobile?page.touchscreen.tap(x,y):page.mouse.click(x,y);
  };
  const label=()=>width+'×'+height+' '+(reduced?'reduced':'normal');
  try {
    const open=await preparePointer(cover);
    assert.equal(await page.locator('#albumClose,#albumBook .album-close').count(),0);
    assert.ok(await page.locator('#albumPrev').isDisabled(),'Previous disabled before opening');
    assert.match(await page.locator('#albumPageStatus').textContent(),/封面.*11/);
    await startBookTrace(page);
    await open();
    await page.waitForFunction(()=>document.querySelector('#albumVolume[data-book-shape="closed"][aria-busy]'));
    await page.locator('#albumPageStatus').filter({hasText:/准备|加载/}).waitFor();
    assert.ok(await page.locator('#albumPrev').isDisabled(),'Previous disabled while a slow first photo loads');
    await pressBackWithoutAutoScroll(page,mobile);
    await page.waitForTimeout(870);
    assert.equal(await volume.getAttribute('aria-busy'),'true','Back must not cancel preparation');
    assert.ok(requests.includes(0),'Opening should wait on the actual requested photo');
    assert.equal(await volume.getAttribute('data-book-shape'),'closed','A slow preload must keep the stationary cover in place');
    release();
    await volume.locator('.album-turning.cover-open').waitFor({state:'attached'});
    await page.waitForFunction(()=>+(document.querySelector('.album-turning.cover-open')?.getAnimations()[0]?.currentTime??0)>100);
    assert.ok(await page.locator('#albumPrev').isDisabled(),'Previous disabled during the first opening motion');
    await pressBackWithoutAutoScroll(page,mobile);
    await checkFace(0);
    await assertFirstLeaf(page);
    const opening=await finishBookTrace(page,'slow cover opening at '+label());
    assert.ok(opening.frames.every(f=>(f.shape==='open'||f.prevDisabled)&&f.shape!=='closing'&&(f.coverRate===null||f.coverRate>=0)),
      'Neither keys nor a back swipe may start a physical rewind when preparing or opening the cover');
    assert.ok(opening.frames.some(f=>f.busy&&f.shape==='closed'&&/准备|加载/.test(f.text)),
      'The 11-photo count, the prep message, and the opened page count are real sampled UI states');
    assert.ok(opening.frames.some(f=>f.shape==='opening'&&Math.abs(f.roll)>.14)&&
      opening.frames.some(f=>f.shape==='closed'&&f.busy),'Keep a genuine three-dimensional cover opening after slow decode');
    if(!mobile){
      const closed=opening.frames[0],open=opening.frames.at(-1);
      assert.ok(open.volumeWidth>1.8*closed.volumeWidth,'The desktop cover is one leaf wide and opens to two');
    }

    await book.evaluate(el=>el.focus({preventScroll:true}));
    await startBookTrace(page);
    await page.keyboard.press('ArrowRight');
    await volume.locator('canvas.album-mesh').waitFor();
    await page.waitForFunction(()=>+(document.querySelector('canvas.album-mesh')?.dataset.progress??0)>.35);
    await page.keyboard.press('ArrowLeft');
    await checkFace(0);
    const reversing=await finishBookTrace(page,'interrupted keyboard turn at '+label());
    const excursion=reversing.frames.map(f=>f.progress).filter(Number.isFinite);
    assert.ok(excursion.some((p,i)=>p>.28&&excursion.slice(i+1).some(later=>later<p-.15)),
      'Reverse must genuinely bend the same paper back, not replace it abruptly: '+JSON.stringify(excursion));
    assert.ok(await book.evaluate(el=>document.activeElement===el),'Reverse leaves keyboard focus on the book');

    await startBookTrace(page);
    await page.keyboard.press('ArrowRight');
    await checkFace(stride);
    const turn=await finishBookTrace(page,'successful keyboard turn at '+label());
    assert.ok(turn.frames.some(f=>f.progress>.42&&f.progress<.85),'The committed turn still physically animates');

    await startBookTrace(page);
    await page.keyboard.press('ArrowLeft');
    await volume.locator('canvas.album-mesh').waitFor();
    await page.waitForFunction(()=>+(document.querySelector('canvas.album-mesh')?.dataset.progress??0)>.35);
    await page.keyboard.press('ArrowRight');
    await checkFace(stride);
    const restoredNext=await finishBookTrace(page,'interrupted backward turn at '+label());
    const rewind=restoredNext.frames.map(f=>f.progress).filter(Number.isFinite);
    assert.ok(rewind.some((p,i)=>p>.28&&rewind.slice(i+1).some(later=>later<p-.15)),
      'An already-open page must still be able to reverse a backward turn: '+JSON.stringify(rewind));

    await startBookTrace(page);
    await page.keyboard.press('ArrowLeft');
    await checkFace(0);
    const backwards=await finishBookTrace(page,'completed back turn at '+label());
    assert.ok(backwards.frames.some(f=>f.progress>.42&&f.progress<.85),'The reverse direction still physically animates');
    assert.ok(await book.evaluate(el=>document.activeElement===el));

    await assertFirstLeaf(page);
    await startBookTrace(page);
    await pressBackWithoutAutoScroll(page,mobile);
    await page.waitForTimeout(240);
    await checkFace(0);
    await assertFirstLeaf(page);
    const firstLeaf=await finishBookTrace(page,'ignored directional back at first page '+label());
    assert.ok(firstLeaf.frames.every(f=>f.shape==='open'&&!f.busy&&!f.prevDisabled&&f.progress===null),
      'ArrowLeft or a backward swipe stop on page one; only officially activating the Previous button may close it');
    assert.ok(await book.evaluate(el=>el.contains(document.activeElement)),'Directional back stops without losing focus');

    const previous=page.locator('#albumPrev');
    const startClose=await preparePointer(previous);
    await startBookTrace(page);
    await startClose();
    await volume.locator('.album-turning.cover-close').waitFor({state:'attached'});
    await page.waitForFunction(()=>+(document.querySelector('.album-turning.cover-close')?.getAnimations()[0]?.currentTime??0)>130);
    await book.evaluate(el=>el.focus({preventScroll:true}));
    await page.keyboard.press('ArrowRight');
    await checkFace(0);
    await assertFirstLeaf(page);
    const interruptedClose=await finishBookTrace(page,'reversed close at '+label());
    assert.ok(interruptedClose.frames.some(f=>f.shape==='closing'&&f.coverRate<0),
      'A forward key can physically reverse the closing board back to the still-open first spread');

    const commitClose=await preparePointer(previous);
    await startBookTrace(page);
    await commitClose();
    await volume.locator('.album-turning.cover-close').waitFor({state:'attached'});
    await assertSettledCover(page);
    const closing=await finishBookTrace(page,'physical close from toolbar at '+label());
    assert.ok(closing.frames.some(f=>f.shape==='closing'&&Math.abs(f.roll)>.14&&f.progress===null),
      'Use the true hinged cover and not the flexible inner sheet when closing with Previous');
    assert.ok(await book.evaluate(el=>el.contains(document.activeElement)),'Closed Previous activation preserves focus in the book');
    if(!mobile)assert.ok(closing.frames[0].volumeWidth>1.8*closing.frames.at(-1).volumeWidth,
      'The spread closes back to the one-leaf book width');
    const reopen=await preparePointer(cover);
    await reopen();
    await checkFace(0);
    await assertFirstLeaf(page);
    console.log('PASS stable geometry, first-page Previous close/reverse/reopen and bidirectional inner reversal',label(),
      JSON.stringify({opening:opening.drift,reversing:reversing.drift,closing:closing.drift}));
  }finally{
    release();
    await page.close();
    assert.deepEqual(errors,[]);
  }
}


const geometryCases=[
  {width:1200,height:920,reduced:false},
  {width:1440,height:600,reduced:true},
  {width:1280,height:420,reduced:true},
  {width:390,height:780,reduced:false},
  {width:320,height:680,reduced:true}
];

async function elementPaint(page,locator,positions,{hideInk=false}={}){
  const probe=await locator.evaluate((el,positions)=>{
    const r=el.getBoundingClientRect(),style=getComputedStyle(el);
    const clip={x:Math.ceil(r.left+1),y:Math.ceil(r.top+1),
      width:Math.floor(r.right-1)-Math.ceil(r.left+1),
      height:Math.floor(r.bottom-1)-Math.ceil(r.top+1)};
    if(clip.width<4||clip.height<4)throw Error('Element has no real paint bounds: '+el.className);
    return {positions,clip,color:style.color};
  },positions);
  const old=hideInk?await locator.evaluate(el=>{const before=el.style.visibility;el.style.visibility='hidden';return before;}):null;
  let png;
  try{png=await page.screenshot({clip:probe.clip,scale:'css'});}
  finally{if(hideInk)await locator.evaluate((el,old)=>{el.style.visibility=old;},old);}
  return page.evaluate(async ({b64,positions,color})=>{
    const photo=new Image();photo.src='data:image/png;base64,'+b64;await photo.decode();
    const canvas=document.createElement('canvas');canvas.width=photo.width;canvas.height=photo.height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(photo,0,0);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    const samples=positions.map(([nx,ny])=>{
      const x=Math.floor(nx*(canvas.width-1)),y=Math.floor(ny*(canvas.height-1));
      const rgb=[[],[],[]];
      for(let j=Math.max(0,y-3);j<=Math.min(canvas.height-1,y+3);j++){
        for(let i=Math.max(0,x-3);i<=Math.min(canvas.width-1,x+3);i++){
          const offset=(j*canvas.width+i)*4;
          for(let k=0;k<3;k++)rgb[k].push(pixels[offset+k]);
        }
      }
      return rgb.map(channel=>channel.sort((a,b)=>a-b)[Math.floor(channel.length/2)]);
    });
    ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
    const ink=[...ctx.getImageData(0,0,1,1).data].slice(0,3);
    const lin=v=>v/255<=.04045?v/255/12.92:((v/255+.055)/1.055)**2.4;
    const luma=([r,g,b])=>.2126*lin(r)+.7152*lin(g)+.0722*lin(b);
    const contrast=samples.map(rgb=>{
      const a=luma(ink),b=luma(rgb);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    });
    const gold=[[Math.round(canvas.width*.06+11),12],[canvas.width-40,canvas.height-40]].map(([sx,sy])=>{
      let count=0;
      for(let y=Math.max(0,sy);y<Math.min(canvas.height,sy+29);y++)for(let x=Math.max(0,sx);x<Math.min(canvas.width,sx+29);x++){
        const i=(y*canvas.width+x)*4,r=pixels[i],g=pixels[i+1],b=pixels[i+2];
        if(r>224&&g>179&&g-b>4&&r-b>27)count++;
      }
      return count;
    });
    return {samples,ink,contrast,gold};
  },{b64:png.toString('base64'),positions:probe.positions,color:probe.color});
}
function assertRosePaint(ink,stage){
  const rose=([r,g,b])=>r>g+18&&r>b+9&&b>=g-4;
  assert.ok(ink.samples.filter(rose).length>=Math.ceil(ink.samples.length*.66),
    'The real cover surface must paint warm rose pink '+stage+': '+JSON.stringify(ink.samples));
}
function assertCream(rgb,stage){
  const [r,g,b]=rgb;
  assert.ok(r>=210&&g>=185&&b>=160&&r>=g&&g>=b-4&&r-g<32&&g-b<35,
    'The existing inner paper must stay cream rather than inheriting the pink cover at '+stage+': '+JSON.stringify(rgb));
}
async function assertCoverArt(cover){
  const title=cover.getByRole('heading',{name:'我们的相册'}),stamp=cover.locator('svg.album-stamp');
  assert.ok(await title.isVisible());
  assert.equal(await stamp.getAttribute('aria-hidden'),'true','Decorative foil stamp is not announced as part of the button');
  const original=await stamp.evaluate(svg=>{
    const paths=[...svg.querySelectorAll('path')];
    return ['M60 121','M92 121','M92 26'].map(prefix=>{
      const path=paths.find(el=>el.getAttribute('d').startsWith(prefix));
      if(!path)return null;
      const bounds=path.getBBox(),css=getComputedStyle(path);
      return {width:bounds.width,height:bounds.height,fill:css.fill};
    });
  });
  assert.ok(original.every(path=>path&&path.width>8&&path.height>6&&path.fill!=='none'),
    'Keep two painted cat silhouettes and the original crescent: '+JSON.stringify(original));
  return cover.locator('h3');
}
async function seekPaintedCoverFace(moving,direction){
  await moving.waitFor({state:'attached'});
  return moving.evaluate(async(el,direction)=>{
    const all=[...el.closest('#albumVolume').getAnimations({subtree:true})].filter(a=>a instanceof CSSAnimation);
    for(const a of all)a.pause();
    await Promise.all(all.map(a=>a.ready));
    let matrix,chosen;
    // Sample the outer cloth only while the true 3D front still faces the viewer.
    for(const openTime of [.26,.19,.13,.08,.045]){
      const fraction=direction==='close'?1-openTime:openTime;
      for(const a of all)a.currentTime=a.effect.getTiming().duration*fraction;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      matrix=new DOMMatrix(getComputedStyle(el.closest('.album-turning')).transform);
      chosen=fraction;
      if(matrix.m11>.74&&Math.abs(matrix.m13)>.015)break;
    }
    const style=getComputedStyle(el);
    if(direction==='close')window.__albumReturningCover=el;
    return {same:el===window.__albumClearCover,paint:style.backgroundImage,border:style.borderTopColor,
      fraction:chosen,facing:matrix.m11,slope:Math.abs(matrix.m13)};
  },direction);
}

async function checkRoseCover(browser,width,reduced){
  const {page,errors,release}=await setup(browser,width,reduced?'cover-palette-reduce':'cover-palette');
  const mobile=width<=640,volume=page.locator('#albumVolume'),book=page.locator('#albumBook');
  const cover=page.locator('#photos .album-cover');
  const facePositions=[[.25,.16],[.52,.16],[.77,.16],[.27,.79],[.53,.82],[.75,.77]];
  try{
    const title=await assertCoverArt(cover);
    const panel=await elementPaint(page,cover,facePositions);
    assertRosePaint(panel,'at rest');
    const titlePaint=await elementPaint(page,title,[[.14,.5],[.5,.5],[.86,.5]],{hideInk:true});
    const smallPaint=await elementPaint(page,cover.locator('small'),[[.14,.5],[.5,.5],[.86,.5]],{hideInk:true});
    assert.ok(Math.min(...titlePaint.contrast)>=3&&Math.min(...smallPaint.contrast)>=4.5,
      'The album name and photo count stay readable on pink cloth: '+JSON.stringify({titlePaint,smallPaint}));
    const cloth=await cover.evaluate(el=>{
      window.__albumClearCover=el;window.__measureInner=true;
      const s=getComputedStyle(el),before=getComputedStyle(el,'::before'),after=getComputedStyle(el,'::after');
      return {paint:s.backgroundImage,border:s.borderTopColor,
        corners:[before.backgroundImage,after.backgroundImage],
        decorative:[before.pointerEvents,after.pointerEvents]};
    });
    assert.equal((cloth.corners[0].match(/url\(/g)||[]).length,2,'The chosen corner elements are two self-contained accents');
    assert.deepEqual(cloth.decorative,['none','none'],'Book ornaments never block the cover button');
    assert.ok(panel.gold.every(pixels=>pixels>5),'The real cover paints gold in its two opposing corners: '+panel.gold);
    const under=await page.locator('#photos').evaluate(el=>getComputedStyle(el).backgroundColor);
    assertRosePaint({samples:[under.match(/\d+(?:\.\d+)?/g).slice(0,3).map(Number)]},'under the closed cover');
    const button=cover.getByRole('button',{name:'翻开我们的相册'});
    if(mobile){
      const highlight=await button.evaluate(el=>getComputedStyle(el).webkitTapHighlightColor);
      assert.match(highlight,/^(?:transparent|rgba\(0,\s*0,\s*0,\s*0\))$/,
        'The native mobile highlight must not flash blue over the pink cover');
      await button.tap();
    }else await button.press('Enter');
    const moving=volume.locator('.album-turning.cover-open .album-face.front .album-cover');
    const geometry=await seekPaintedCoverFace(moving,'open');
    assert.ok(geometry.same&&geometry.facing>.74&&geometry.slope>.015&&geometry.paint===cloth.paint&&geometry.border===cloth.border,
      'Opening must turn the same actual pink foil cover, in perspective, with no frame swap: '+JSON.stringify({cloth,geometry}));
    const movingPaint=await elementPaint(page,moving,facePositions);
    assertRosePaint(movingPaint,'while visibly opening');
    await volume.evaluate(el=>el.getAnimations({subtree:true}).forEach(a=>{if(a.playState==='paused')a.play();}));
    await checkSpread(page,0,width);
    await assertFirstLeaf(page);
    for(const [i,photo] of (await page.locator('#photos img').all()).entries()){
      const pixel=(await elementPaint(page,photo,[[.5,.5]])).samples[0];
      const expected=i===0?[219,51,85]:[19,96,219];
      assert.ok(pixel.every((channel,j)=>Math.abs(channel-expected[j])<8),'Static photos must retain exact synthetic swatches: '+pixel);
    }
    for(const leaf of await page.locator('#photos .album-leaf').all()){
      const paper=await elementPaint(page,leaf,[[.22,.045],[.62,.95]]);
      for(const rgb of paper.samples)assertCream(rgb,'a stationary leaf margin');
    }

    await book.press('ArrowRight');
    await volume.locator('canvas.album-mesh').waitFor();
    const ink=await volume.locator('canvas.album-mesh').evaluate(async(canvas,mobile)=>{
      const clock=canvas.getAnimations()[0];clock.pause();
      clock.currentTime=clock.effect.getTiming().duration*.035;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const scale=canvas.width/canvas.clientWidth,volume=canvas.closest('#albumVolume');
      const x=Math.round((-parseFloat(canvas.style.left)+volume.clientWidth*(mobile?.075:.55))*scale);
      const y=Math.round((-parseFloat(canvas.style.top)+volume.clientHeight*.06)*scale);
      const sample=canvas.getContext('2d').getImageData(x,y,1,1).data;
      return [...sample];
    },mobile);
    assert.ok(ink[3]>240,'The moving leaf must paint its own material');
    assertCream(ink.slice(0,3),'the moving inner leaf');
    await volume.locator('canvas.album-mesh').evaluate(canvas=>canvas.getAnimations()[0].play());
    await checkSpread(page,mobile?1:2,width);
    await book.press('ArrowLeft');
    await checkSpread(page,0,width);
    await assertFirstLeaf(page);

    await book.evaluate(el=>el.scrollIntoView({behavior:'instant',block:'center'}));
    const previous=page.locator('#albumPrev');
    if(mobile)await previous.tap();else await previous.press('Enter');
    const returning=volume.locator('.album-turning.cover-close .album-face.front .album-cover');
    const closeAngle=await seekPaintedCoverFace(returning,'close');
    assert.ok(closeAngle.facing>.74&&closeAngle.slope>.015&&closeAngle.paint===cloth.paint&&closeAngle.border===cloth.border,
      'The genuine rotating closing board is the same warm rose design, not a legacy green frame: '+JSON.stringify(closeAngle));
    assert.equal(await returning.locator('.album-stamp path[d^="M60 121"],.album-stamp path[d^="M92 121"],.album-stamp path[d^="M92 26"]').count(),3,
      'Both cats and the crescent remain on the moving close face');
    const closingPaint=await elementPaint(page,returning,facePositions);
    assertRosePaint(closingPaint,'while visibly closing');
    await volume.evaluate(el=>el.getAnimations({subtree:true}).forEach(a=>{if(a.playState==='paused')a.play();}));
    await assertSettledCover(page);
    assert.ok(await cover.evaluate(el=>el===window.__albumReturningCover),
      'The painted closing node becomes the settled cover with no last-frame replacement');
    const settledPaint=await elementPaint(page,cover,facePositions);
    assertRosePaint(settledPaint,'after the close settles');
    console.log('PASS rose double-cat cover opening and returning, untouched photo and paper',width,
      JSON.stringify({closed:panel.samples[0],opening:movingPaint.samples[0],closing:closingPaint.samples[0],
        settled:settledPaint.samples[0],movingInner:ink.slice(0,3),gold:panel.gold,contrast:Math.min(...smallPaint.contrast).toFixed(2)}));
  }finally{release();await page.close();assert.deepEqual(errors,[]);}
}


async function main(){
  const executable=fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'};
  if(process.argv.includes('--cover-palette-only')){
    const browser=await chromium.launch(executable);
    try {await checkRoseCover(browser,1200,false);await checkRoseCover(browser,390,true);await checkRoseCover(browser,320,false);}
    finally {await browser.close();}
    return;
  }
  if(process.argv.includes('--geometry-only')){
    const browser=await chromium.launch(executable);
    try {for(const config of geometryCases)await checkStableGeometry(browser,config);}
    finally {await browser.close();}
    return;
  }
  if(process.argv.includes('--rename-only')){
    const browser=await chromium.launch(executable);
    try {for(const width of [1200,390])await checkPhotoRename(browser,width);}
    finally {await browser.close();}
    return;
  }
  if(process.argv.includes('--upload-only')){
    const browser=await chromium.launch(executable);
    try {for(const width of [1200,390])await checkBatchPhotoUpload(browser,width);}
    finally {await browser.close();}
    return;
  }
  if(process.argv.includes('--delete-only')){
    const browser=await chromium.launch(executable);
    try {
      for(const width of [1200,390])await checkDeleteConfirmation(browser,width);
      await checkDeleteConfirmation(browser,390,true);
      await checkAdminDeleteConfirmation(browser);
    }finally{await browser.close();}
    return;
  }
  if(!process.argv.some(arg=>arg==='--inner-only'||arg==='--texture-only')){
    const browser=await chromium.launch(executable);
    try {
      for (const width of [1200,390]) {
        await checkNavigation(browser,width);
        console.log('PASS top-nav album entry, explicit cover and page turns',width);
      }
      for(const width of [1200,390])await checkFilterKeepsAlbumOpen(browser,width);
      if(process.argv.includes('--navigation-only'))return;
      await checkRoseCover(browser,1200,false);await checkRoseCover(browser,390,true);await checkRoseCover(browser,320,false);
      for(const config of geometryCases)await checkStableGeometry(browser,config);
      for(const width of [1200,390])await checkDeleteConfirmation(browser,width);
      await checkDeleteConfirmation(browser,390,true);
      await checkAdminDeleteConfirmation(browser);
      for(const width of [1200,390])await checkBatchPhotoUpload(browser,width);
      for(const width of [1200,390])await checkPhotoRename(browser,width);
      for (const mode of ['slow','reduce','broken','empty']){
        for (const width of [1200,390]){
          await check(browser,width,mode);
          console.log('PASS album',mode,width);
        }
      }
    } finally { await browser.close() }
  }
  const fallback=await chromium.launch({...executable,args:['--disable-webgl']});
  try{
    if(!process.argv.includes('--texture-only')) for (const reduced of [false,true]) {
      for(const width of [1200,390]) await checkInnerCurl(fallback,width,reduced);
    }
    if(!process.argv.includes('--inner-only')){
      for(const [width,dpr,reduced] of [[1920,1,true],[1920,1.25,true],[1920,1.5,true],[1920,2,true],[1200,2,false],[390,2,true]]){
        await checkLastPageTexture(fallback,width,dpr,reduced);
      }
      for(const width of [1920,390]) await checkPendingInner(fallback,width);
    }
  } finally { await fallback.close() }
}
main().catch(error=>{console.error(error);process.exitCode=1});
