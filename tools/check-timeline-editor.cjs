'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../public');
const assets={'/':'index.html','/__layout-preview':'layout-preview.html','/diary.css':'diary.css','/mobile-games.js':'mobile-games.js','/couple-wheel.js':'couple-wheel.js','/travel-checklist.js':'travel-checklist.js','/arcade.js':'arcade.js','/arcade.css':'arcade.css','/arcade-engine.js':'arcade-engine.js','/diary.js':'diary.js','/album-glass.js':'album-glass.js','/space.css':'space.css','/motion.js':'motion.js',
  '/together.js':'together.js','/lake.svg':'lake.svg','/altcha-local.js':'altcha-local.js','/login-altcha.js':'login-altcha.js'};
const data={id:'fixture-me',username:'fixture',displayName:'Fixture',name:'Fixture',role:'admin',active:true,gender:'female'};
const partner={...data,id:'fixture-other',username:'other'};
const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/ydQAAAAASUVORK5CYII=';
(async()=>{
  const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
  try{for(const [width,mobile,role,reduced] of (process.env.TIMELINE_QA_MOOD?[[1280,false,'member',false],[1280,true,'member',false]]:[[1280,false,'member',false],[1280,true,'member',false],[320,false,'member',false],[320,false,'member',true]])){
    const ctx=await browser.newContext({viewport:{width,height:960},hasTouch:mobile||width<500,isMobile:width<500,reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'});
    let posted=0,uploaded=0,patches=[],deletes=0,releasePatch;const holdPatch=new Promise(resolve=>{releasePatch=resolve;});const errs=[],unmatched=[];
    const longTitle='\u8fd9\u662f\u4e00\u4e2a\u5f88\u957f\u5f88\u957f\u7684\u7eaa\u5ff5\u65e5\u6807\u9898'.repeat(3);
    const original={id:'17',title:longTitle,date:'2021-03-18',note:'Original private fixture note'};
    let records=[original];
    await ctx.route('**/*',async r=>{
      const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
      if(u.origin!=='http://localhost:3010'){unmatched.push(u.href);return r.abort();}
      if(p==='/__layout-preview'&&m==='HEAD')return r.fulfill({status:200,headers:{'X-Layout-Preview':'iphone15pro'}});
      if(p.startsWith('/api/arcade/'))return r.fulfill({status:404});
      if(m==='GET'&&assets[p]){const file=assets[p],s=file.split('.').at(-1),types={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'};return r.fulfill({path:path.join(root,file),contentType:types[s]+'; charset=utf-8'});}
      if(p==='/api/me'||p==='/api/profile')return r.fulfill({json:{...data,role}});
      if(p==='/api/state')return r.fulfill({json:{settings:{},photos:[],anniversaries:records}});
      if(p==='/api/anniversaries/17'&&m==='PATCH'){
        const body=r.request().postDataJSON();patches.push(body);
        if(patches.length===1)return r.fulfill({status:400,json:{error:'Synthetic validation rejected'}});
        await holdPatch;records=[{id:'17',...body}];
        return r.fulfill({json:records[0]});
      }
      if(p==='/api/anniversaries/17'&&m==='DELETE'){deletes++;records=[];return r.fulfill({json:{ok:true}});}
      if(p==='/api/together')return r.fulfill({json:{me:data,pair:'fixture-pair',pairEligibility:'active',partner,incoming:[],outgoing:null,moodNow:Date.now(),mood:process.env.TIMELINE_QA_MOOD?{value:mobile?'hero':'happy',expiresAt:Date.now()+3600000,sharing:false}:null}});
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
    if(process.env.TIMELINE_QA_MOOD)await fx.locator('#spaceHeader[data-mood-theme="'+(mobile?'hero':'happy')+'"]').waitFor();
    await fx.locator('.space-nav [href="#timeline"]').click();
    const add=fx.locator('#timeline #addEvent');
    if(!reduced)await fx.locator('#timeline #addEvent[data-event-popover-trigger]').waitFor();
    const row=fx.locator('#events .space-event'),edit=row.locator('[data-event-edit]'),del=row.locator('[data-space-delete=event]');
    const touch=mobile||width<500,act=el=>touch?el.tap():el.click();
    await row.waitFor();
    const rowStats=await row.evaluate(e=>{
      const size=el=>{const b=el.getBoundingClientRect();return {w:b.width,h:b.height,x:b.left,y:b.top,r:b.right,cy:(b.top+b.bottom)/2};};
      const time=e.querySelector('time'),title=e.querySelector('b'),badge=e.querySelector('.space-badge');
      const trash=e.querySelector('[data-space-delete=event]'),pencil=e.querySelector('[data-event-edit]');
      return {width:innerWidth,doc:document.documentElement.scrollWidth,row:size(e),time:size(time),title:size(title),badge:size(badge),
        edit:size(pencil),del:size(trash),titleValue:title.textContent,tooltip:title.title,accessible:pencil.getAttribute('aria-label'),
        ellipsis:getComputedStyle(title).textOverflow,clipped:title.scrollWidth>title.clientWidth,
        opacity:getComputedStyle(trash).opacity,pointer:getComputedStyle(trash).pointerEvents};
    });
    assert.equal(rowStats.doc,rowStats.width,JSON.stringify(rowStats));
    assert.equal(rowStats.titleValue,longTitle);
    assert.equal(rowStats.tooltip,longTitle);
    assert.ok(rowStats.accessible.endsWith(longTitle));
    assert.ok(rowStats.edit.w>=44&&rowStats.edit.h>=44&&rowStats.del.w>=44&&rowStats.del.h>=44&&rowStats.edit.r<=rowStats.del.x,JSON.stringify(rowStats));
    if(touch){
      assert.ok(rowStats.row.h<55&&rowStats.ellipsis==='ellipsis'&&rowStats.clipped&&rowStats.opacity==='1'&&rowStats.pointer==='auto',JSON.stringify(rowStats));
      assert.ok(Math.max(rowStats.time.cy,rowStats.title.cy,rowStats.badge.cy)-Math.min(rowStats.time.cy,rowStats.title.cy,rowStats.badge.cy)<1.5,JSON.stringify(rowStats));
    }
    const popup=fx.locator(reduced?'#eventDialog[open]':'#eventPopover[data-open]');
    const title=popup.locator('#eventTitleNew'),date=popup.locator('#eventDateNew'),note=popup.locator('#eventNoteNew');
    const frame=mobile?p.frames().find(f=>f!==p.mainFrame()):p.mainFrame();
    const restore=()=>frame.waitForFunction(()=>document.activeElement?.matches('[data-event-edit][data-item="17"]'));
    const buttonLook=()=>add.evaluate(el=>{
      const st=getComputedStyle(el);
      return {background:st.backgroundColor,ring:st.boxShadow,border:st.borderColor,expanded:el.getAttribute('aria-expanded'),
        open:el.hasAttribute('data-open'),selected:el.hasAttribute('data-selected'),controls:el.getAttribute('aria-controls')};
    });
    await p.mouse.move(1,1);
    const lens=add.locator(':scope > canvas');
    const measureLens=()=>add.evaluate(el=>{
      const c=el.querySelector('canvas'),r=c?.getBoundingClientRect(),b=el.getBoundingClientRect();
      const ctx=c?.getContext('2d');
      if(!ctx||!r?.width||!r.height||!c.width||!c.height)return null;
      const x=k=>Math.max(0,Math.min(c.width-1,Math.floor((b.left+b.width*k-r.left)*c.width/r.width)));
      const y=k=>Math.max(0,Math.min(c.height-1,Math.floor((b.top+b.height*k-r.top)*c.height/r.height)));
      return {alpha:[.12,.35,.65,.88].flatMap(i=>[.18,.46,.79].map(j=>ctx.getImageData(x(i),y(j),1,1).data[3])),
        visible:getComputedStyle(c).visibility==='visible'&&Number(getComputedStyle(c).opacity)>.9};
    });
    if(!reduced){
      await frame.waitForFunction(()=>{
        const c=document.querySelector('#addEvent > canvas');
        return c?.width>0&&c.getBoundingClientRect().width>0&&Number(getComputedStyle(c).opacity)>.9;
      });
      const original=(await add.screenshot()).toString('base64');
      const flatStyle=await frame.addStyleTag({content:'#addEvent{background:rgb(250 247 240/.85)!important;border-color:#b2c2b7!important;box-shadow:inset 0 1px 1px rgb(255 255 255/.8)!important}#addEvent>canvas{opacity:0!important}'});
      const flat=(await add.screenshot()).toString('base64');
      await flatStyle.evaluate(el=>el.remove());
      await frame.waitForFunction(()=>{const s=getComputedStyle(document.getElementById("addEvent"));return [s.backgroundColor,s.borderTopColor].every(c=>c==="rgba(0, 0, 0, 0)")&&s.boxShadow==="none";});
      const delta=await frame.evaluate(async ([one,two])=>{
        const images=await Promise.all([one,two].map(async s=>createImageBitmap(await (await fetch('data:image/png;base64,'+s)).blob())));
        const cv=document.createElement('canvas');cv.width=images[0].width;cv.height=images[0].height;
        const cx=cv.getContext('2d');const data=images.map(img=>{cx.clearRect(0,0,cv.width,cv.height);cx.drawImage(img,0,0);return cx.getImageData(0,0,cv.width,cv.height).data;});
        let changed=0;
        for(let i=0;i<data[0].length;i+=4)if([0,1,2].some(j=>Math.abs(data[0][i+j]-data[1][i+j])>5))changed++;
        return changed/(cv.width*cv.height);
      },[original,flat]);
      assert.ok(delta>.045,'Rendered glass over the prior flat state, changed fraction: '+delta);
      const optics=await measureLens();
      assert.ok(optics?.visible&&optics.alpha.some(x=>x>70),JSON.stringify(optics));
      console.log('Add resting glass pixel delta',rowStats.width,delta,optics.alpha);
    }
    const relaxed=await buttonLook();
    if(!reduced)assert.deepEqual([relaxed.expanded,relaxed.open,relaxed.selected],['false',false,false]);
    await act(edit);
    await popup.waitFor();
    await p.mouse.move(1,1);
    assert.deepEqual(await buttonLook(),relaxed,'Opening edit must not recolor nor mark Add open');
    if(!reduced){const optics=await measureLens();assert.ok(optics?.visible&&optics.alpha.some(x=>x>70),'Add lens stays lit while pencil owns the edit glass');}

    await frame.waitForFunction(()=>document.activeElement?.id==='eventTitleNew');
    assert.match(await popup.locator('h2').innerText(),/\u7f16\u8f91/);
    assert.equal(await title.inputValue(),longTitle);
    assert.equal(await date.inputValue(),original.date);
    assert.equal(await note.inputValue(),original.note);
    assert.equal(await edit.getAttribute('aria-expanded'),'true');
    if(!reduced){
      await frame.waitForFunction(()=>{
        const el=document.getElementById('eventPopover'),p=document.querySelector('[data-event-edit]');
        const r=el.getBoundingClientRect(),a=p.getBoundingClientRect();
        return r.left>=10&&r.right<=innerWidth-10&&r.top>=10&&r.bottom<=innerHeight-10&&a.right>=r.left&&a.left<=r.right&&Math.min(Math.abs(r.top-a.bottom),Math.abs(r.bottom-a.top))<63;
      });
    }
    assert.equal(await edit.getAttribute('data-ui-button'),'icon');
    assert.equal(await del.getAttribute('data-ui-button'),'danger');
    assert.equal(await popup.locator('#eventEditorCancel').getAttribute('data-ui-button'),'secondary');
    assert.equal(await popup.locator('button[type=submit]').getAttribute('data-ui-button'),'primary');
    assert.equal(await title.getAttribute('aria-describedby'),'eventError');
    await title.fill('   ');await act(popup.locator('button[type=submit]'));
    await popup.locator('#eventError[data-ui-error]:not(:empty)').waitFor();
    assert.equal(await title.getAttribute('aria-invalid'),'true');
    assert.equal(await title.evaluate(el=>el===document.activeElement),true);assert.equal(patches.length,0);
    await title.fill('A discarded edit');
    assert.equal(await title.getAttribute('aria-invalid'),null);assert.equal(await popup.locator('#eventError').innerText(),'');
    await act(popup.locator('#eventEditorCancel'));
    await popup.waitFor({state:'hidden'});await restore();
    assert.equal(await row.locator('b').textContent(),longTitle);assert.equal(patches.length,0);
    await edit.press('Enter');await popup.waitFor();
    assert.equal(await title.inputValue(),longTitle);
    await title.fill('Edited anniversary');await date.fill('2022-01-09');await note.fill('Saved fixture note');
    await act(popup.locator('button[type=submit]'));
    await popup.getByRole('alert').filter({hasText:'Synthetic validation rejected'}).waitFor();
    assert.equal(await title.inputValue(),'Edited anniversary');
    await act(popup.locator('button[type=submit]'));
    await popup.locator('#eventEditor[aria-busy=true]').waitFor();
    assert.deepEqual(await buttonLook(),relaxed,'While edit saves, ordinary Add stays idle');
    releasePatch();
    await popup.waitFor({state:'hidden'});await restore();
    await p.mouse.move(1,1);
    assert.deepEqual(await buttonLook(),relaxed,'Closing edit must not leave stale Add state');
    assert.deepEqual(patches,[{title:'Edited anniversary',date:'2022-01-09',note:'Saved fixture note'},{title:'Edited anniversary',date:'2022-01-09',note:'Saved fixture note'}]);
    await row.locator('b').filter({hasText:'Edited anniversary'}).waitFor();
    await restore();
    await act(add);await popup.waitFor();
    if(!reduced){const active=await buttonLook();assert.equal(active.expanded,'true');assert.equal(active.open,true);assert.equal(active.controls,'eventPopover');}
    assert.match(await popup.locator('h2').innerText(),/\u6dfb\u52a0/);
    assert.equal(await title.inputValue(),'');
    await p.keyboard.press('Escape');await popup.waitFor({state:'hidden'});
    await act(del);await fx.locator('#siteConfirmCancel').waitFor();
    await act(fx.locator('#siteConfirmCancel'));
    assert.equal(deletes,0);await row.waitFor();
    await act(del);await fx.locator('#siteConfirmAccept').waitFor();
    await act(fx.locator('#siteConfirmAccept'));
    await row.waitFor({state:'hidden'});assert.equal(deletes,1);
    assert.deepEqual(unmatched,[]);assert.deepEqual(errs,[]);
    console.log('PASS timeline edit and delete',rowStats.width,reduced?'native fallback':'anchored Glass',rowStats.row.h);
    await ctx.close();
  }}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1;});
