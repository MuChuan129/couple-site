'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../public');
const assets={'/':'index.html','/__layout-preview':'layout-preview.html','/diary.css':'diary.css','/arcade.js':'arcade.js','/arcade.css':'arcade.css','/arcade-engine.js':'arcade-engine.js','/diary.js':'diary.js','/album-glass.js':'album-glass.js','/space.css':'space.css','/motion.js':'motion.js',
  '/together.js':'together.js','/lake.svg':'lake.svg','/altcha-local.js':'altcha-local.js','/login-altcha.js':'login-altcha.js'};
const data={id:'fixture-me',username:'fixture',displayName:'Fixture',name:'Fixture',role:'admin',active:true,gender:'female'};
const partner={...data,id:'fixture-other',username:'other'};
const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/ydQAAAAASUVORK5CYII=';
(async()=>{
  const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
  try{for(const [width,mobile,role,reduced,photoW,photoH] of [[1280,false,'admin',true,1600,700],[1280,false,'admin',true,900,1400],[1280,true,'admin',true,1600,700],[1280,true,'admin',true,900,1400]]){
    const ctx=await browser.newContext({viewport:{width,height:960},hasTouch:mobile,isMobile:mobile,reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'});
    let posted=0,uploaded=0;const errs=[],unmatched=[];
    await ctx.route('**/*',async r=>{
      const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
      if(u.origin!=='http://localhost:3010'){unmatched.push(u.href);return r.abort();}
      if(p==='/__layout-preview'&&m==='HEAD')return r.fulfill({status:200,headers:{'X-Layout-Preview':'iphone15pro'}});
      if(p.startsWith('/api/arcade/'))return r.fulfill({status:404});
      if(m==='GET'&&assets[p]){const file=assets[p],s=file.split('.').at(-1),types={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'};return r.fulfill({path:path.join(root,file),contentType:types[s]+'; charset=utf-8'});}
      if(p==='/api/me'||p==='/api/profile')return r.fulfill({json:{...data,role}});
      if(p==='/api/state')return r.fulfill({json:{settings:{heroImageUrl:'/api/hero-image',welcome:'Mock welcome must not render'},photos:[],anniversaries:[{id:'one',title:'\u76f8\u604b\u65f6\u95f4',date:'2025-12-14'}]}});
      if(p==='/api/hero-image'){
        const face=(x,c)=>'<circle cx="'+(photoW*x)+'" cy="'+(photoH*.42)+'" r="26" fill="'+c+'"/>';
        return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+photoW+'" height="'+photoH+'"><rect width="100%" height="100%" fill="#305b52"/>'+face(.44,'#ffac20')+face(.56,'#e64391')+'</svg>'});
      }
      if(p==='/api/together')return r.fulfill({json:{me:data,pair:'fixture-pair',pairEligibility:'active',partner,incoming:[],outgoing:null}});
      if(p==='/api/danmaku'){
        if(m==='POST'){const j=r.request().postDataJSON();assert.equal(j.text,'Hello world');assert.equal(j.scope,'fixture-scope');posted++;}
        return r.fulfill({json:{paired:true,scope:'fixture-scope',serverNow:Date.now(),messages:[],permanent:null}});
      }
      if(p==='/api/admin/hero-image'&&m==='POST'){assert.match(r.request().postDataJSON().data,/^data:image\/png;base64,/);uploaded++;return r.fulfill({json:{ok:true,heroImageUrl:null}});}
      if(['/favicon.ico','/api/site-logo','/api/login-background','/api/hero-image'].includes(p)&&m==='GET')return r.fulfill({status:404,body:'not available'});
      unmatched.push(m+' '+p);return r.abort();
    });
    const p=await ctx.newPage();p.setDefaultTimeout(8500);p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:3010/'+(mobile?'__layout-preview':''));
    const fx=mobile?p.frameLocator('iframe'):p;
    const hero=fx.locator('#relationshipHero');
    await fx.locator('#heroBackground').waitFor();
    await fx.locator('#relationshipTimer').waitFor();
    await fx.locator('#relationshipPair').waitFor();
    for(const id of ['relationshipSince','relationshipStartLabel','relationshipBasis','welcomeText'])
      assert.equal(await fx.locator('#'+id).count(),0);
    for(const id of ['heroDanmaku','heroImageUpload','siteSubtitle','elapsedDays','elapsedHours','elapsedMinutes','elapsedSeconds'])
      assert.equal(await fx.locator('#'+id).isVisible(),true,id);
    const sizes=await hero.evaluate(el=>{
      const xy=(node)=>{const r=node.getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom,w:r.width,h:r.height};};
      const image=el.querySelector('img'),tmp=el.querySelector('.relationship-timer'),tools=el.querySelector('.relationship-tools');
      const bounds=xy(el), css=getComputedStyle(el),im=getComputedStyle(image);
      return {bounds,header:xy(document.querySelector('#spaceHeader')),after:xy(document.querySelector('#daily')),image:xy(image),timer:xy(tmp),tools:xy(tools),
       h:innerHeight,w:innerWidth,scrollW:document.documentElement.scrollWidth,clientW:document.documentElement.clientWidth,
       source:[image.naturalWidth,image.naturalHeight],fit:im.objectFit,position:im.objectPosition,corner:css.borderRadius,
       scrollbar:getComputedStyle(document.documentElement).scrollbarWidth};
    });
    const {bounds:b,header,after,image:im,timer,tools}=sizes;
    assert.equal(sizes.fit,'cover');
    assert.deepEqual(im,b,'No empty photo band within its CSS box');
    assert.deepEqual(sizes.source,[photoW,photoH]);
    assert.ok(timer.t>=b.t&&timer.b<tools.t&&tools.b<b.b,JSON.stringify(sizes));
    assert.equal(sizes.scrollW,sizes.clientW);
    if(mobile){
      assert.deepEqual([sizes.w,sizes.h,sizes.clientW,sizes.scrollbar],[393,852,393,'none']);
      assert.ok(b.l===0&&b.r===393&&b.h>=318&&b.h<=330&&Math.abs(b.t-header.b)<=.25&&Math.abs(after.t-b.b)<=.25,JSON.stringify(sizes));
      assert.equal(sizes.corner,'0px');assert.equal(sizes.position,'50% 38%');
    }else{
      assert.ok(b.h>=490&&b.h<=502&&b.l>=27&&b.r<=sizes.w-27&&b.t-header.b>=23,JSON.stringify(sizes));
      assert.equal(sizes.corner,'18px');assert.equal(sizes.position,'50% 50%');
    }
    const screenshot=(await hero.screenshot()).toString('base64');
    const f=mobile?p.frames().find(x=>x!==p.mainFrame()):p.mainFrame();
    const pixels=await f.evaluate(async ({screenshot,w,h,focus})=>{
      const pic=await createImageBitmap(await (await fetch('data:image/png;base64,'+screenshot)).blob());
      const canvas=document.createElement('canvas');canvas.width=pic.width;canvas.height=pic.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(pic,0,0);
      const scale=Math.max(pic.width/w,pic.height/h),oy=(h*scale-pic.height)*focus;
      const centerx=pic.width/2;
      const sample=x=>[...ctx.getImageData(Math.floor(centerx+w*(x-.5)*scale),Math.floor(h*.42*scale-oy),1,1).data];
      return [.44,.56].map(sample);
    },{screenshot,w:photoW,h:photoH,focus:mobile?.38:.5});
    assert.ok(pixels[0][0]>230&&pixels[0][1]>=145&&pixels[0][1]<200&&pixels[0][2]<65,JSON.stringify(pixels));
    assert.ok(pixels[1][0]>200&&pixels[1][1]<110&&pixels[1][2]>110,JSON.stringify(pixels));
    assert.deepEqual(errs,[]);assert.deepEqual(unmatched,[]);
    console.log('PASS compact hero',mobile?'393x852 framed':'1280 desktop',photoW+'x'+photoH,b.h,pixels);
    await ctx.close();
  }}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1;});
