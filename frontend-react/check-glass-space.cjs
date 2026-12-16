'use strict';

// Run only against the isolated local stock-template preview. The browser is
// denied all non-whitelisted network requests and sees synthetic fixtures.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');

const origin='http://glass-preview.localhost:3012';
const base='/classic-preview';
const staticAssets=new Set(['space.css','motion.js','together.js','lake.svg','space-glass.js',
  'space-nav-glass.css','login-action-style.css'].map(file=>base+'/assets/'+file));
const photoRoute=/^\/classic-preview\/api\/photos\/classic-photo-(?:[1-9]|1[01])$/;
const pictures=Array.from({length:11},(_,i)=>({id:'classic-photo-'+(i+1),name:'合成照片 '+(i+1),
  mime:'image/svg+xml',createdAt:new Date(Date.UTC(2026,3,i+1)).toISOString()}));
const anniversaries=[
  {id:'space-test-april',title:'合成纪念日 A',date:'2024-04-01',note:'测试文本 A'},
  {id:'space-test-may',title:'合成纪念日 B',date:'2025-05-12',note:'测试文本 B'},
];

async function checkInventory(){
  const {spaceGlassInventory:rows}=await import('./src/glass-inventory-space.js');
  assert.ok(Object.isFrozen(rows));
  const keys=new Set();
  const modes=new Set(['official','lens','native-adapter','not-applicable']);
  const statuses=new Set(['existing','planned','excluded']);
  for(const row of rows){
    assert.ok(Object.isFrozen(row));
    assert.deepEqual(Object.keys(row),['key','page','selector','official','mode','status','preserve','note']);
    assert.equal(row.page,'space');
    assert.ok(row.key.startsWith('space.')&&!keys.has(row.key),row.key);
    keys.add(row.key);
    assert.ok(modes.has(row.mode)&&statuses.has(row.status),row.key);
    assert.equal(typeof row.selector,'string');
    assert.ok(!/#spaceHeader|(?:^| )body(?: |$)|#admin|#profile|#accountMood|#login/i.test(row.selector),
      'Do not claim topbar, account, login, admin, or ambient page selectors: '+row.key);
    assert.ok(row.preserve,row.key);
    if(row.mode==='official'||row.mode==='lens')assert.match(row.official,/^Glass/);
  }
  for(const section of ['home','daily','album','timeline','play','shared'])assert.ok(rows.some(row=>row.key.startsWith('space.'+section+'.')));
  assert.deepEqual(rows.filter(row=>row.mode==='official'&&row.status==='existing').map(row=>row.key),
    ['space.album.previous','space.album.next'],'Do not mislabel planned work as existing official controls');
  for(const key of ['space.home.private-media','space.daily.forms','space.album.cover-and-page','space.play.answers']){
    assert.equal(rows.find(row=>row.key===key)?.status,'excluded','Never run optics on dynamic private media, fields or answers');
  }
  console.log('PASS immutable space inventory and explicit privacy exclusions',rows.length);
}

async function setup(browser,width,mobile){
  const context=await browser.newContext({viewport:{width,height:mobile?810:890},isMobile:mobile,hasTouch:mobile,
    serviceWorkers:'block',reducedMotion:'no-preference'});
  const errors=[],unexpected=[],writes=[],privateSamples=[];
  const member={id:'qa-space-this',username:'qa-space',displayName:'合成空间',name:'合成空间',
    gender:'female',active:true,role:mobile?'member':'admin'};
  const reading=new Map([
    ['/state',{photos:pictures,anniversaries,settings:{}}],
    ['/me',member],['/profile',member],
    ['/together',{me:member,pair:null,partner:null,pairEligibility:'unpaired',mutual:false,periodAccess:'setup',
      incoming:[],outgoing:null,cityCount:0,sign:null,otherSign:null,enabled:false}],
    ['/danmaku',{paired:false,scope:null,messages:[],permanent:null,serverNow:Date.now()}],
  ]);
  await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),p=u.pathname,m=req.method();
    if(u.origin!==origin){unexpected.push([m,u.origin,p]);return route.abort();}
    if(p.startsWith(base+'/api/')){
      if(m!=='GET'){writes.push([m,p]);return route.fulfill({status:405,json:{error:'这里只能用假资料验收'}});}
      if(photoRoute.test(p)){privateSamples.push(p);return route.continue();}
      const data=reading.get(p.slice((base+'/api').length));
      if(data)return route.fulfill({json:data});
      unexpected.push([m,p]);return route.abort();
    }
    if(m==='GET'&&(p===base+'/'||staticAssets.has(p)))return route.continue();
    if(m==='GET'&&p==='/favicon.ico')return route.fulfill({status:204,body:''});
    unexpected.push([m,p]);return route.abort();
  });
  await context.routeWebSocket('**/*',ws=>{unexpected.push(['WebSocket',ws.url()]);return ws.close();});
  const page=await context.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror',error=>errors.push(error.message));
  return {context,page,errors,unexpected,writes,privateSamples};
}

const action=(page,mobile,target)=>mobile?page.locator(target).tap():page.locator(target).press('Enter');
async function gotoSection(page,mobile,id){
  if(mobile)await page.locator('.space-nav > a[href="#'+id+'"]').tap();
  else await page.locator('.space-nav > a[href="#'+id+'"]').press('Enter');
  await page.waitForURL(url=>url.hash==='#'+id);
  const section=page.locator('#'+id);
  await section.waitFor();
  await section.scrollIntoViewIfNeeded();
}
async function openDialog(page,mobile,trigger,dialog){
  await action(page,mobile,trigger);
  const modal=page.locator(dialog+'[open]');
  await modal.waitFor();
  assert.ok(await modal.evaluate(el=>el instanceof HTMLDialogElement&&el.contains(document.activeElement)),
    'Focus moved into the original dialog '+dialog);
}
async function closeDialog(page,mobile,trigger,dialog,close='button[data-close-dialog]'){
  if(mobile)await page.locator(dialog+' '+close).tap();
  else await page.keyboard.press('Escape');
  await page.locator(dialog).waitFor({state:'hidden'});
  if(!mobile)await page.waitForFunction(s=>document.querySelector(s)===document.activeElement,trigger);
}

async function checkFixture(browser,width,mobile){
  const t=await setup(browser,width,mobile),{page}=t;
  try{
    const response=await page.goto(origin+base+'/?glass=nav#overview',{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200);
    await page.locator('#app').waitFor();
    assert.equal(await page.locator('#overview #pairLink').count(),1,'Keep one original relationship entry and its semantics');
    assert.equal(await page.locator('#heroImageUpload').isVisible(),!mobile,'Only the synthetic admin sees the original hero uploader');
    if(!mobile){
      const notice=page.waitForEvent('filechooser');
      await action(page,mobile,'#heroImageUpload');
      const chooser=await notice;
      assert.equal(chooser.isMultiple(),false);
      await chooser.setFiles([]); // Never access a real path.
    }
    await openDialog(page,mobile,'#heroDanmaku','#heroDanmakuDialog');
    assert.equal(await page.locator('#heroDanmakuSend').isDisabled(),true,
      'An unpaired account still cannot send to a private relationship scope');
    assert.equal(await page.locator('#heroDanmakuPermanent').isDisabled(),true);
    await closeDialog(page,mobile,'#heroDanmaku','#heroDanmakuDialog');
    await openDialog(page,mobile,'#pairLink','#dailyDialog');
    await closeDialog(page,mobile,'#pairLink','#dailyDialog');

    await gotoSection(page,mobile,'daily');
    assert.deepEqual(await page.locator('#daily > button').evaluateAll(all=>all.map(el=>el.dataset.tool)),
      ['period','place','sign','presence']);
    for(const kind of ['period','place','sign','presence']){
      const source='#daily > button[data-tool="'+kind+'"]';
      await openDialog(page,mobile,source,'#dailyDialog');
      assert.ok((await page.locator('#dailyTitle').textContent()).trim(),'The actual daily tool opens with a title');
      assert.equal(await page.locator('#dailyDialog').getAttribute('aria-labelledby'),'dailyTitle');
      await closeDialog(page,mobile,source,'#dailyDialog');
    }

    await gotoSection(page,mobile,'memories');
    const upload=page.waitForEvent('filechooser');
    await action(page,mobile,'#uploadPhoto');
    const chooser=await upload;
    assert.equal(chooser.isMultiple(),true,'The original upload supports choosing several photos');
    await chooser.setFiles([]);
    const book=page.locator('#albumBook');
    await book.scrollIntoViewIfNeeded();
    await page.locator('#albumVolume[data-book-shape="closed"]').waitFor();
    assert.equal(await page.locator('#albumVolume svg.album-stamp').count(),1,'Original double-cat cover remains');
    await action(page,mobile,'#albumNext');
    await page.locator('#albumVolume .album-turning.cover-open').waitFor({state:'attached'});
    await page.locator('#albumVolume[data-book-shape="open"]:not([aria-busy])').waitFor();
    await page.waitForFunction(()=>document.querySelectorAll('#albumBook button[data-couple-album-full][data-glass-ready]').length===2,
      null,{timeout:21000});
    for(const id of ['albumPrev','albumNext']){
      const btn=page.locator('#'+id),box=await btn.boundingBox();
      assert.equal(await btn.count(),1);
      assert.equal(await btn.locator('canvas[aria-hidden="true"]').count(),1);
      assert.ok(box.height>=43.8&&box.width>=44);
    }
    const pageCount=page.locator('#albumPageStatus');
    await pageCount.filter({hasText:mobile?'1 / 11':'1–2 / 11'}).waitFor();
    const first='#albumVolume button[data-view-photo="0"]';
    await openDialog(page,mobile,first,'#photoViewer');
    assert.equal(await page.locator('#prevPhoto').isDisabled(),true);
    await action(page,mobile,'#nextPhoto');
    await page.locator('#viewerCaption').filter({hasText:'2 / 11'}).waitFor();
    // The original viewer returns to the current thumbnail, not the opener
    // after going forward. On a phone that thumbnail is on the next sheet.
    await closeDialog(page,mobile,'#albumVolume button[data-view-photo="1"]','#photoViewer');
    if(mobile){
      await pageCount.filter({hasText:'2 / 11'}).waitFor();
      await action(page,mobile,'#albumPrev');
      await pageCount.filter({hasText:'1 / 11'}).waitFor();
    }
    await action(page,mobile,'#albumNext');
    await page.locator('#albumVolume canvas.album-mesh').waitFor();
    await pageCount.filter({hasText:mobile?'2 / 11':'3–4 / 11'}).waitFor();
    await action(page,mobile,'#albumPrev');
    await pageCount.filter({hasText:mobile?'1 / 11':'1–2 / 11'}).waitFor();
    await action(page,mobile,'#albumPrev');
    await page.locator('#albumVolume .album-turning.cover-close').waitFor({state:'attached'});
    await page.locator('#albumVolume[data-book-shape="closed"]:not([aria-busy])').waitFor();

    await gotoSection(page,mobile,'timeline');
    const sorter=page.locator('#eventOrder');
    assert.equal(await sorter.evaluate(el=>el.tagName),'SELECT');
    await sorter.selectOption('original');
    assert.equal(await sorter.inputValue(),'original');
    assert.equal(await page.locator('#events > li').count(),2);
    await openDialog(page,mobile,'#addEvent','#eventDialog');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'eventTitleNew');
    const title=page.locator('#eventTitleNew');
    await title.fill('合成表单');
    await title.evaluate(el=>el.setSelectionRange(0,el.value.length));
    assert.equal(await title.evaluate(el=>el.selectionEnd-el.selectionStart),4,'Dialog content stays a genuine selectable form input');
    await closeDialog(page,mobile,'#addEvent','#eventDialog');
    const remove='#events button[data-space-delete="event"][data-item="space-test-april"]';
    await action(page,mobile,remove);
    await page.locator('#siteConfirmDialog[open]').waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'siteConfirmCancel',
      'Cancel, not delete, remains the confirmation default');
    await action(page,mobile,'#siteConfirmCancel');
    await page.locator('#siteConfirmDialog').waitFor({state:'hidden'});
    if(!mobile)await page.waitForFunction(selector=>document.querySelector(selector)===document.activeElement,remove);
    assert.equal(await page.locator('#events > li').count(),2);

    await gotoSection(page,mobile,'play');
    for(const kind of ['match','date','talk']){
      const source='#play .space-games > button[data-play="'+kind+'"]';
      await openDialog(page,mobile,source,'#playDialog');
      assert.ok(await page.locator('#playStage button[data-play-next]').count()>0,'Keep the original '+kind+' game actions');
      await closeDialog(page,mobile,source,'#playDialog');
    }
    assert.ok(t.privateSamples.length>0,'Actually loaded only the synthetic photo fixture');
    assert.deepEqual(t.writes,[],'No dialog, upload chooser, cancelled delete or game wrote synthetic or real data');
    assert.deepEqual(t.unexpected,[],'The browser never requests the live site or an unapproved address');
    assert.deepEqual(t.errors,[]);
    assert.equal((await t.context.cookies()).length,0,'No account cookies exist in the isolated context');
    console.log('PASS existing home, four daily tools, full official album buttons, timeline confirm and three original game dialogs',width,mobile?'touch':'keyboard');
  }finally{await t.context.close();}
}

async function main(){
  await checkInventory();
  if(process.argv.includes('--inventory'))return;
  const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
  try{
    if(!process.argv.includes('--only-mobile'))await checkFixture(browser,1280,false);
    if(!process.argv.includes('--only-desktop'))await checkFixture(browser,390,true);
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
