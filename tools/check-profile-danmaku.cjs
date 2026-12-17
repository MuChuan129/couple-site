'use strict';

// Synthetic identities and comments only. Serve the ordinary app at localhost:3010.
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const { chromium } = require('playwright');
const createTogether = require('../together');
const origin = 'http://localhost:3010';
const staticAssets = new Set(['/', '/space.css', '/motion.js', '/together.js', '/lake.svg','/confirm.js','/confirm.css','/diary.js','/album-glass.js']);

function pairFixture(paired, {aliceGender='female', bobGender='male',clock=Date.now}={}) {
  const storage = new DatabaseSync(':memory:');
  storage.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT, display_name TEXT, active INTEGER, gender TEXT)`);
  const insert=storage.prepare('INSERT INTO users VALUES (?,?,?,?,?)');
  insert.run('alice-id','alice','旧昵称',1,aliceGender);
  insert.run('bob-id','bob','对方昵称',1,bobGender);
  const together = createTogether(storage, work => {
    storage.exec('BEGIN');
    try { work(); storage.exec('COMMIT'); }
    catch (error) { storage.exec('ROLLBACK'); throw error; }
  },{clock});
  if(paired){
    const act=(id,action,username)=>together(id,{pair:together(id).pair,action,username});
    together('alice-id',{pair:null,action:'invite',publicId:together('bob-id').me.publicId}); act('bob-id','accept','alice');
  }
  return {together,storage};
}
const pairingControls = '[data-tool="pair"], [data-action="pair"], #pairLink';
async function assertPairEntry(page,paired) {
  const home=page.locator('#pairLink'), dialog=page.locator('#dailyDialog'), body=page.locator('#dailyBody');
  const close=async()=>{
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.querySelector('#dailyBody').childElementCount===0);
  };
  await home.waitFor();
  assert.equal(await page.locator(pairingControls).count(),1,'Only one pairing entry on the entire homepage');
  if(paired){
    await page.waitForFunction(()=>document.querySelector('#pairOther')?.textContent.includes('bob'));
    assert.match(await page.locator('#pairSelf').textContent(),/alice/);
    assert.doesNotMatch(await home.textContent(),/旧昵称|对方昵称/);
  } else assert.match(await home.textContent(),/另一半/);
  assert.doesNotMatch((await home.textContent())+' '+(await home.getAttribute('aria-label')),/配对/,'Do not expose old terminology on the homepage entry');
  await home.press('Enter');
  await dialog.waitFor();
  await body.locator(paired?'[data-action="unlink"]':'form[data-action="invite"]').waitFor();
  await close();
  for(const [tool,ready] of [['period','.tool-calendar'],['place','form[data-action="place"]'],['sign','[name="sign"]'],['presence','p']]){
    await page.locator('[data-tool="'+tool+'"]').press('Enter');
    await dialog.waitFor();
    await body.locator(ready).first().waitFor();
    assert.equal(await body.locator(pairingControls).count(),0,tool+' contains a duplicate pairing entry');
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),tool+' modal overflows');
    await close();
  }
}

async function setup(browser,width,paired,options={}) {
  const mobile=width<500;
  const page=await browser.newPage({viewport:{width,height:options.height??(mobile?820:900)},isMobile:mobile,hasTouch:mobile,
    reducedMotion:options.reduced?'reduce':'no-preference',timezoneId:'Asia/Shanghai',serviceWorkers:'block'});
  page.setDefaultTimeout(4500);
  const {together,storage}=options.shared||pairFixture(paired,options);
  const {id,username,displayName,gender}=storage.prepare(
    'SELECT id,username,display_name AS displayName,gender FROM users WHERE id=?'
  ).get(options.actor||'alice-id');
  const user={id,username,displayName,gender,role:options.role||'member',
    avatarUrl:options.avatar?'/api/profile/avatar/'+id+'?v=fixture':null};
  if(options.publicId!=null)user.publicId=options.publicId;
  let failure=null;
  const logs=[], errors=[], extra={loggedOut:false};
  page.on('pageerror',e=>errors.push(e.message));
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR4nGM4519BU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULAOPAVFvPF4q8AAAAAElFTkSuQmCC','base64');
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname,method=req.method();
    if(url.origin!==origin){errors.push('Unexpected cross-origin URL: '+url.origin);return route.abort();}
    if(method==='GET' && staticAssets.has(path))return route.continue();
    if(method==='GET' && path==='/admin' && user.role==='admin')return route.fulfill({
      contentType:'text/html; charset=utf-8',body:'<!doctype html><title>合成后台终点</title><h1>此处验证后台入口路径</h1>'
    });
    if(method==='GET' && path==='/favicon.ico')return route.fulfill({status:204});
    if(path.startsWith('/api/')) {
      const body=req.postData()?req.postDataJSON():null;
      if(method!=='GET')logs.push({method,path,body});
      if(failure?.path===path&&failure.method===method){
        const result=failure;failure=null;
        return route.fulfill({status:result.status,json:{error:result.message}});
      }
      const respond=(json,status=200)=>route.fulfill({status,json});
      if(path==='/api/login-background'||path==='/api/site-logo')return respond({error:'测试未设置登录素材'},404);
      if(method==='POST'&&path==='/api/logout'){
        if(Object.keys(body||{}).length) return respond({error:'测试退出不需要请求字段'},400);
        extra.loggedOut=true;return respond({ok:true});
      }
      if(extra.loggedOut) return respond({error:'请先登录'},401);
      if(path==='/api/state'&&method==='GET')return respond({settings:{},photos:extra.photos??[],anniversaries:extra.anniversaries??[]});
      if(path==='/api/me'&&method==='GET')return respond(user);
      if(method==='GET'&&(/^fixture-(?:scroll-photo|poke-photo-[0-4])$/).test(path.split('/').at(-1))&&
         path.startsWith('/api/photos/')&&extra.photos?.some(row=>'/api/photos/'+row.id===path))
        return route.fulfill({contentType:'image/png',body:png});
      if(path==='/api/together'){
        if(method==='GET'&&extra.pauseTogether)return route.abort();
        if(method==='GET'&&extra.holdTogether)await extra.holdTogether;
        if(method==='POST'&&body?.action==='poke'&&extra.holdPoke)await extra.holdPoke;
        if(method==='POST'&&body?.action==='takePoke'&&extra.holdTakePoke)await extra.holdTakePoke;
        if(method==='POST'&&body?.action==='moodShare'&&extra.holdMoodShare)await extra.holdMoodShare;
        try {
          const state=method==='GET'&&extra.staleTogether?structuredClone(extra.staleTogether):together(user.id,extra.freezePulse&&body?.action==='pulse'?undefined:body||undefined,url.searchParams.get('view'));
          state.me={...state.me,id:user.id,avatarUrl:user.avatarUrl};
          if(state.partner){
            const other=user.id==='alice-id'?'bob-id':'alice-id';
            state.partner={...state.partner,id:other,avatarUrl:options.peerAvatar?'/api/profile/avatar/'+other+'?v=fixture':null};
          }
          return respond(state);
        }catch(error){return respond({error:error.message},error.status||500);}
      }
      if(path==='/api/profile'&&method==='GET')return respond(user);
      if(path==='/api/profile'&&method==='PATCH'){
        if(extra.holdProfilePatch)await extra.holdProfilePatch;
        const sensitive=Object.hasOwn(body,'username')||Object.hasOwn(body,'newPassword');
        if(sensitive&&body.currentPassword!=='synthetic-current')return respond({error:'模拟：当前暗号不正确'},403);
        if(body.displayName)user.displayName=body.displayName.trim();
        if(body.username)user.username=body.username.trim().toLowerCase();
        if(Object.hasOwn(body,'gender')){
          if(!['female','male',null].includes(body.gender))return respond({error:'模拟：性别选项无效'},400);
          const state=together(user.id);
          if(state.pairEligibility==='active'&&body.gender!==user.gender){
            return respond({error:'模拟：请先解除配对再修改性别'},409);
          }
          if(user.gender!==body.gender && state.pair) {
            storage.prepare('UPDATE pair_consent SET periods=0,presence=0 WHERE pair=?').run(state.pair);
            storage.prepare('DELETE FROM visits WHERE pair=?').run(state.pair);
          }
          user.gender=body.gender;
        }
        storage.prepare('UPDATE users SET username=?, display_name=?, gender=? WHERE id=?').run(user.username,user.displayName,user.gender,user.id);
        return respond(user);
      }
      if(path==='/api/profile/avatar'&&method==='POST'){
        user.avatarUrl='/api/profile/avatar/alice-id?v=synthetic';return respond(user);
      }
      if(path==='/api/profile/avatar'&&method==='DELETE'){
        user.avatarUrl=null;return respond(user);
      }
      if(method==='GET'&&(path==='/api/profile/avatar/'+user.id||options.peerAvatar&&
        ['/api/profile/avatar/alice-id','/api/profile/avatar/bob-id'].includes(path))){
        return route.fulfill({contentType:'image/png',body:png});
      }
      const extraResponse=extra.endpoints?.get(path);
      if(extraResponse) return extraResponse({path,url,method,body,user,respond});
      if(path==='/api/hero-image'&&method==='GET'){
        return extra.heroImage?route.fulfill({contentType:'image/png',body:png}):respond({error:'未配置测试主图'},404);
      }
      if(path==='/api/admin/hero-image'&&method==='POST'){
        if(user.role!=='admin')return respond({error:'管理员权限'},403);
        extra.heroImage=true;return respond({heroImageUrl:'/api/hero-image'});
      }
      if(path==='/api/danmaku'&&extra.api)return extra.api({path,url,method,body,user,respond});
      errors.push('Unexpected API: '+method+' '+path);
      return respond({error:'未知测试路由'},404);
    }
    errors.push('Unexpected route: '+method+' '+path);
    return route.abort();
  });
  return {page,user,logs,errors,extra,png,fail:(path,method,status,message)=>{failure={path,method,status,message}},
    finish:async()=>{await page.close();if(!options.shared)storage.close();assert.deepEqual(errors,[]);}};
}

async function openApp(page) {
  const response=await page.goto(origin+'/');
  assert.equal(response.status(),200);
  await page.locator('#app').waitFor();
  assert.ok(await page.locator('#login').isHidden());
}


async function showIdentityMenu(page,method='keyboard') {
  const panel=page.locator('details#accountIdentity'), opener=page.locator('#accountMoodTrigger');
  await opener.waitFor();
  if(!await panel.evaluate(el=>el.open)){
    if(method==='pointer')await opener.click();
    else await opener.press('Enter');
  }
  await page.waitForFunction(()=>document.querySelector('#accountIdentity')?.open===true&&
    document.querySelector('#accountIdentity .identity-panel')?.dataset.phase==='open');
  return panel;
}

async function navigateProfile(page) {
  await page.locator('#profileEntry').press('Enter');
  await page.locator('section#profile').waitFor();
  await page.waitForFunction(()=>document.querySelector('#accountIdentity')?.open===false);
  assert.equal(await page.locator('#accountIdentity').evaluate(el=>el.open),false,
    'Selecting the personal profile should close the dropdown');
}


async function assertEditableSelection(page,field,replacement) {
  const sample='Edit these words';
  await field.fill(sample);
  await field.scrollIntoViewIfNeeded();
  const {x,y,end,userSelect}=await field.evaluate(el=>{
    const box=el.getBoundingClientRect(),style=getComputedStyle(el),num=value=>parseFloat(value)||0;
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.font=style.font||style.fontSize+' '+style.fontFamily;
    const left=box.left+num(style.borderLeftWidth)+num(style.paddingLeft);
    return {x:left+1,end:Math.min(box.right-5,left+ctx.measureText(el.value).width+5),
      y:el.tagName==='TEXTAREA'?box.top+num(style.borderTopWidth)+num(style.paddingTop)+num(style.fontSize)*.66:box.top+box.height/2,
      userSelect:style.userSelect};
  });
  assert.notEqual(userSelect,'none','Prevention of selection must not escape the hero presentation area');
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(end,y,{steps:9});
  await page.mouse.up();
  assert.ok(await field.evaluate(el=>el.selectionEnd-el.selectionStart>1),
    'A real pointer drag must select visible draft text in the editable control');
  await field.press('Control+A');
  const events=await field.evaluate((el,paste)=>{
    const selection=el.value.slice(el.selectionStart,el.selectionEnd);
    function probe(type,data){
      // Synthetic clipboard payloads stay entirely inside this isolated tab.
      // Neither the test nor the browser reads or overwrites the desktop clipboard.
      const buffer=new DataTransfer();buffer.setData('text/plain',data);
      const event=new ClipboardEvent(type,{bubbles:true,composed:true,cancelable:true,clipboardData:buffer});
      return el.dispatchEvent(event)&&event.clipboardData.getData('text/plain')===data;
    }
    return {selection,copy:probe('copy',selection),paste:probe('paste',paste)};
  },replacement);
  assert.deepEqual(events,{selection:sample,copy:true,paste:true},'The page must not cancel copying or pasting editable text');
  // insertText uses the browser edit path on the actual selection, with no
  // dependency on the system clipboard or shared machine state.
  await page.keyboard.insertText(replacement);
  assert.equal(await field.inputValue(),replacement);
}


async function assertProfile(fixture, expectedPair) {
  const {page,user,logs,png,fail,extra}=fixture;
  const profile=page.locator('section#profile');
  const home=page.locator('#spaceHome'), get=id=>profile.locator('#'+id);
  fail('/api/profile','GET',503,'模拟：暂时无法读取资料');
  await navigateProfile(page);
  await profile.getByText('模拟：暂时无法读取资料',{exact:true}).waitFor();
  assert.ok(await get('profileSummary').isHidden(),'Failed profile load may not expose stale summary');
  await get('profileRetry').press('Enter');
  assert.equal(new URL(page.url()).hash,'#profile');
  assert.ok(await home.isHidden());
  const nickname=get('profileDisplayName'), username=get('profileUsername'), current=get('profileCurrentPassword'), replacement=get('profileNewPassword');
  await get('profileSummary').waitFor();
  assert.ok(await page.locator('#spaceHeader').isHidden());
  const edge=await profile.evaluate(el=>{
    const a=getComputedStyle(el,'::before'), b=getComputedStyle(el,'::after');
    return {wide:innerWidth>=720, a:a.content,b:b.content,width:a.width,height:parseFloat(a.height),pointer:a.pointerEvents,
      symmetric:a.right===b.left, thin:a.backgroundSize.includes('1px'), overflow:document.documentElement.scrollWidth>innerWidth};
  });
  assert.equal(edge.overflow,false);
  if(edge.wide)assert.ok(edge.a!=='none'&&edge.b!=='none'&&edge.width==='5px'&&edge.height>500&&edge.pointer==='none'&&edge.symmetric&&edge.thin);
  else assert.deepEqual([edge.a,edge.b],['none','none']);
  const back=profile.getByRole('link',{name:'返回首页'});
  assert.equal(await back.textContent(),'');
  assert.equal(await back.locator('use').getAttribute('href'),'#site-left');
  const [arrowRect,headingRect]=await Promise.all([back.boundingBox(),get('profileTitle').boundingBox()]);
  assert.ok(arrowRect.height>=44&&arrowRect.width>=44&&arrowRect.y+arrowRect.height<headingRect.y);
  await get('profileTitle').focus();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await back.evaluate(el=>el===document.activeElement));
  await page.reload({waitUntil:'domcontentloaded',timeout:18000});
  await get('profileSummary').waitFor();
  assert.equal(new URL(page.url()).hash,'#profile');
  assert.ok(await page.locator('#spaceHeader').isHidden());
  assert.deepEqual(await profile.locator('.profile-property-list > div:not([hidden]) dt').allTextContents(),
    ['头像','登录账号','昵称','性别',...(user.publicId!=null?['我的 ID']:[])]);
  assert.ok(await profile.locator('.profile-property-list').evaluate(el=>{
    const r=el.getBoundingClientRect(), edit=document.querySelector('#profileEdit').getBoundingClientRect();
    const rows=[...el.children].filter(child=>!child.hidden).map(child=>child.getBoundingClientRect());
    return Math.abs(edit.left-r.left)<2 && rows.every((row,i)=>row.width===rows[0].width && (!i||row.top>=rows[i-1].bottom-1));
  }));
  await get('profileGrid').waitFor({state:'hidden'});
  assert.equal(await get('profileSummaryNickname').textContent(),'旧昵称');
  assert.equal(await profile.locator('input:visible, select:visible').count(),0);
  await get('profileEdit').press('Enter');
  await get('profileGrid').waitFor();
  assert.ok(await get('profileEditDialog').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;}));
  await page.waitForFunction(()=>document.querySelector('#profileUsername')?.value==='alice');
  assert.equal(await nickname.inputValue(),'旧昵称');
  assert.equal(await username.inputValue(),user.username);
  assert.equal(await current.getAttribute('type'),'password');
  assert.equal(await replacement.getAttribute('type'),'password');
  if(user.publicId!=null){
    await get('profilePublicIdRow').waitFor();assert.equal(await get('profilePublicId').textContent(),String(user.publicId));
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.qaCopiedId=value;}}}));
    await get('profileEditClose').click();
    await get('profileEditDialog').waitFor({state:'hidden'});
    await page.locator('#profileCopyPublicId').press('Enter');
    await get('profileEdit').click();
    assert.equal(await page.evaluate(()=>window.qaCopiedId),String(user.publicId));
  }
  else assert.ok(await get('profilePublicIdRow').isHidden());

  assert.equal(await profile.locator('#profileGrid.profile-sheet').count(),1);
  assert.equal(await profile.locator('.profile-block').count(),0);
  const gender=get('profileGender');
  if(expectedPair)await page.waitForFunction(()=>document.querySelector('#profileGender').disabled);
  const canEdit=!(await gender.isDisabled());
  if(typeof expectedPair==='boolean')assert.equal(canEdit,!expectedPair);
  let nextGender=null;
  if(canEdit){nextGender=(await gender.inputValue())==='male'?'female':'male';await gender.selectOption(nextGender);}
  else assert.match(await get('profileGenderHelp').textContent(),/不能更改/);
  assert.equal(await current.getAttribute('required'),null);
  assert.equal(await current.isHidden(),true);
  assert.equal(await profile.locator('#profileGrid button[type=submit]').count(),1);
  await assertEditableSelection(page,nickname,'模拟新昵称');
  assert.equal(await get('profileSummaryNickname').textContent(),'旧昵称');
  let release; extra.holdProfilePatch=new Promise(r=>release=r);
  try{
    await get('profileSaveDisplay').press('Enter');
    await page.waitForFunction(()=>document.querySelector('#profileGrid').getAttribute('aria-busy')==='true');
    await page.keyboard.press('Escape');
    assert.equal(await get('profileEditDialog').evaluate(el=>el.open),true);
    assert.equal(await get('profileSummaryNickname').textContent(),'旧昵称');
  }finally{release();delete extra.holdProfilePatch;}
  await page.waitForFunction(()=>document.querySelector('#profileSaveDisplay')?.disabled===false);
  assert.equal(user.displayName,'模拟新昵称');
  assert.equal(await get('profileSummaryNickname').textContent(),'模拟新昵称');
  const display=logs.find(entry=>entry.method==='PATCH'&&entry.path==='/api/profile');
  assert.deepEqual(display.body,canEdit?{displayName:'模拟新昵称',gender:nextGender}:{displayName:'模拟新昵称'});
  assert.equal(await username.inputValue(),'alice');

  const changesBefore=logs.filter(entry=>entry.method==='PATCH'&&entry.path==='/api/profile').length;
  await get('profileSaveDisplay').press('Enter');
  await profile.getByText('资料没有变化。',{exact:true}).waitFor();
  assert.equal(logs.filter(entry=>entry.method==='PATCH'&&entry.path==='/api/profile').length,changesBefore);
  await username.fill('verified-sender');
  await current.waitFor();
  assert.equal(await current.evaluate(el=>el.required),true);
  await get('profileSaveDisplay').press('Enter');
  assert.equal(logs.filter(entry=>entry.method==='PATCH'&&entry.path==='/api/profile').length,changesBefore);
  await current.fill('synthetic-wrong');
  await get('profileSaveDisplay').press('Enter');
  await profile.getByText('模拟：当前暗号不正确',{exact:true}).waitFor();
  assert.equal(user.username,'alice','Failed sensitive edits must not change the visible account identity');
  assert.deepEqual(logs.filter(entry=>entry.method==='PATCH'&&entry.path==='/api/profile').at(-1).body,
    {username:'verified-sender',currentPassword:'synthetic-wrong'});
  await username.fill('verified-sender');
  await current.fill('synthetic-current');
  await get('profileSaveDisplay').press('Enter');
  await page.waitForFunction(()=>document.querySelector('#profileCurrentPassword')?.value==='');
  assert.equal(user.username,'verified-sender');
  assert.deepEqual(logs.filter(entry=>entry.method==='PATCH'&&entry.path==='/api/profile').at(-1).body,
    {username:'verified-sender',currentPassword:'synthetic-current'});
  assert.equal(await username.inputValue(),'verified-sender');
  assert.ok(await page.locator('#login').isHidden(),'Current session remains in use after own account change');

  const shot=process.env.PROFILE_QA_DIR;
  if(shot){await page.locator('.profile-edit-scroll').evaluate(el=>el.scrollTop=0);await page.screenshot({path:require('node:path').join(shot,'profile-editor-'+page.viewportSize().width+'.png')});}
  await get('profileAvatarFile').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});
  await get('profileAvatarPreview').waitFor().catch(async e=>{throw Error((await get('profileEditStatus').textContent())+' '+e.message);});
  assert.equal(logs.filter(entry=>entry.method==='POST'&&entry.path==='/api/profile/avatar').length,0);
  await get('profileDiscardAvatar').press('Enter');
  await get('profileAvatarPreview').waitFor({state:'hidden'});
  assert.equal(await get('profileChooseAvatar').evaluate(el=>document.activeElement===el),true);
  fail('/api/profile/avatar','POST',400,'模拟：头像上传失败');
  await get('profileAvatarFile').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});
  await get('profileSaveAvatar').press('Enter');
  await profile.getByText('模拟：头像上传失败',{exact:true}).waitFor();
  assert.equal(user.avatarUrl,null);
  await get('profileAvatarPreview').waitFor();
  await get('profileSaveAvatar').press('Enter');
  await get('profileAvatarImage').waitFor();
  await page.waitForFunction(()=>document.querySelector('#profileAvatarImage')?.naturalWidth===32);
  assert.ok(await get('profileAvatarImage').evaluate(el=>parseFloat(getComputedStyle(el.closest('.profile-avatar')).borderTopWidth)>0),
    'The separate profile avatar keeps its original frame');
  const upload=logs.filter(entry=>entry.method==='POST'&&entry.path==='/api/profile/avatar').at(-1);
  assert.deepEqual(Object.keys(upload.body),['data']);
  assert.match(upload.body.data,/^data:image\/png;base64,/);
  await get('profileRemoveAvatar').press('Enter');
  await page.locator('#siteConfirmAccept').click();
  await get('profileAvatarImage').waitFor({state:'hidden'});
  assert.equal(user.avatarUrl,null);
  assert.ok(logs.some(entry=>entry.method==='DELETE'&&entry.path==='/api/profile/avatar'));
  await nickname.fill('discard-me');
  await replacement.fill('synthetic-unused');
  await current.fill('synthetic-secret');
  await page.keyboard.press('Escape');
  await page.locator('#siteConfirmAccept').waitFor();
  await page.locator('#siteConfirmAccept').click();
  await get('profileEditDialog').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement?.id==='profileEdit');
  assert.equal(await get('profileSummaryNickname').textContent(),'模拟新昵称');
  assert.equal(await current.inputValue(),'');
  if(shot)await page.screenshot({path:require('node:path').join(shot,'profile-summary-'+page.viewportSize().width+'.png'),fullPage:true});
  await get('profileEdit').click();
  assert.equal(await nickname.inputValue(),'模拟新昵称');
  await page.keyboard.press('Escape');
  await get('profileEditDialog').waitFor({state:'hidden'});
  await back.press('Enter');
  await home.waitFor();
  assert.ok(await profile.isHidden());
  await page.locator('#spaceHeader').waitFor();
  assert.equal(new URL(page.url()).hash,'#overview');
  await page.goBack();
  await get('profileSummary').waitFor();
  assert.equal(new URL(page.url()).hash,'#profile');
  assert.ok(await page.locator('#spaceHeader').isHidden());
  await page.goForward();
  await home.waitFor();
  await page.locator('#spaceHeader').waitFor();
  assert.equal(new URL(page.url()).hash,'#overview');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
}

const danmakuScope='qa-pair-scope';
const seedDanmaku={id:'partner-note',username:'bob',text:'保持字面：<em>并不渲染</em>',createdAt:new Date().toISOString(),expiresAt:Date.now()+7_200_000};
function mockDanmaku(f,paired,seeded) {
  const messages=seeded?[seedDanmaku]:[];
  const calls=[];
  f.extra.api=({method,body,user,respond})=>{
    calls.push(method);
    if(method==='GET')return respond({paired,scope:paired?danmakuScope:null,serverNow:Date.now(),messages,permanent:null});
    if(!paired||body.scope!==danmakuScope)return respond({error:'模拟：配对已变化'},409);
    messages.push({id:'own-note-'+messages.length,username:user.username,text:body.text,createdAt:new Date().toISOString(),expiresAt:Date.now()+7_200_000});
    return respond({paired,scope:danmakuScope,serverNow:Date.now(),messages,permanent:null},201);
  };
  return {messages,calls};
}
async function assertDanmaku(fixture,config) {
  const {page,user,logs,fail}=fixture;
  const {paired,seeded,reduced}=config;
  const dialog=page.locator('#heroDanmakuDialog'),opener=page.locator('#heroDanmaku'),layer=page.locator('#relationshipDanmaku');
  const text=page.locator('#heroDanmakuText'), send=page.locator('#heroDanmakuSend'),status=page.locator('#heroDanmakuStatus');
  const recent=page.locator('#heroDanmakuRecent'),recentBox=page.locator('#heroDanmakuRecentBox');
  await opener.scrollIntoViewIfNeeded();
  if(seeded){
    const copies=layer.locator('[data-message-id="partner-note"]');
    const expected='@bob '+seedDanmaku.text;
    const note=reduced?copies:layer.locator('[data-message-id="partner-note"][data-danmaku-copy="0"]');
    await note.waitFor({state:'attached'});
    assert.deepEqual(await copies.allTextContents(),reduced?[expected]:[expected,expected],
      'All visual copies retain the server username and literal content; reduced motion uses one');
    assert.equal(await copies.locator('em').count(),0,'Use literal comment text, never markup');
    if(!reduced){
      assert.deepEqual(await copies.evaluateAll(rows=>rows.map(row=>row.dataset.danmakuCopy)),['0','1']);
      const positions=await note.evaluate(async el=>{
        const animation=el.getAnimations()[0],flight=Number(el.dataset.flightMs);
        const beforeProbe=animation.currentTime;
        animation.pause();await animation.ready;
        const points=[];
        for(const progress of [.24,.70]){
          animation.currentTime=flight*progress;
          await new Promise(requestAnimationFrame);
          points.push({x:el.getBoundingClientRect().x,opacity:+getComputedStyle(el).opacity});
        }
        animation.currentTime=beforeProbe;
        animation.play();
        return points;
      });
      assert.ok(positions[0].x-positions[1].x>100&&positions.every(p=>p.opacity>.5),
        'A visible comment must travel from right to left');
    } else {
      assert.match(await note.getAttribute('class'),/\bstatic\b/);
      assert.equal(await note.evaluate(el=>el.getAnimations().length),0);
    }
  }
  assert.ok(await layer.evaluate(el=>el.getAttribute('aria-hidden')==='true'));
  await opener.press('Enter');
  await dialog.waitFor();
  assert.equal(await status.getAttribute('role'),'status');
  if(!paired){
    assert.ok(await text.isDisabled()); assert.ok(await send.isDisabled());
    assert.match(await status.textContent(),/另一半|关联/);
    assert.doesNotMatch(await status.textContent(),/配对/);
    assert.ok(await recentBox.isHidden());
    assert.equal(logs.filter(entry=>entry.path==='/api/danmaku'&&entry.method==='POST').length,0);
  } else {
    await page.waitForFunction(()=>!document.querySelector('#heroDanmakuSend')?.disabled);
    assert.equal(await text.evaluate(el=>el===document.activeElement),true);
    if(seeded){
      assert.deepEqual(await recent.locator('li').allTextContents(),['@bob '+seedDanmaku.text],
        'Two animation copies remain a single accessible composer history entry');
      assert.equal(await recent.locator('em').count(),0);
    } else assert.ok(await recentBox.isHidden(),'An empty history should not show phantom messages');
    await text.fill('   ');
    await send.press('Enter');
    await page.waitForFunction(value=>document.querySelector('#heroDanmakuStatus')?.textContent===value,'请输入 1–60 个字。');
    assert.equal(logs.filter(entry=>entry.path==='/api/danmaku'&&entry.method==='POST').length,0);
    fail('/api/danmaku','POST',429,'模拟：先歇一会再发');
    await assertEditableSelection(page,text,'  测试留言含有 <b>文字</b>  ');
    await send.press('Enter');
    await page.waitForFunction(value=>document.querySelector('#heroDanmakuStatus')?.textContent===value,'模拟：先歇一会再发');
    assert.match(await text.inputValue(),/测试留言/,'Failed send keeps the draft for retry');
    assert.doesNotMatch(await recent.textContent(),/测试留言/,'Failed send may not show as delivered');
    await send.press('Enter');
    await page.waitForFunction(value=>document.querySelector('#heroDanmakuStatus')?.textContent===value,'已发送。');
    const sendBody=logs.filter(entry=>entry.path==='/api/danmaku'&&entry.method==='POST').at(-1).body;
    assert.deepEqual(sendBody,{scope:danmakuScope,text:'测试留言含有 <b>文字</b>'});
    assert.match(await recent.textContent(),new RegExp('@'+user.username));
    assert.equal(await recent.locator('b').count(),0);
    assert.equal(await text.inputValue(),'');
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await opener.evaluate(el=>el===document.activeElement),true,'Escape must restore focus to the sole hero composer launcher');
  await page.waitForFunction(()=>!document.querySelector('#heroDanmakuRecent li'));
}

async function assertHeroImage(fixture,role) {
  const {page,logs,png}=fixture;
  const upload=page.locator('#heroImageUpload');
  if(role!=='admin'){
    assert.ok(await upload.isHidden());
    await page.locator('#heroImageFile').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});
    assert.equal(logs.filter(entry=>entry.path==='/api/admin/hero-image').length,0);
    return;
  }
  await upload.waitFor();
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),upload.press('Enter')]);
  await chooser.setFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});
  await page.waitForFunction(()=>document.querySelector('#heroBackground')?.naturalWidth===32);
  const requests=logs.filter(entry=>entry.path==='/api/admin/hero-image');
  assert.equal(requests.length,1,'Admin quick entry uses one direct upload');
  assert.deepEqual(Object.keys(requests[0].body),['data']);
  assert.equal(new URL(page.url()).hash,'','Do not navigate away from the hero to select an image');
}

async function closeDaily(page) {
  const dialog=page.locator('#dailyDialog');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('#dailyBody').childElementCount===0);
}
async function openDaily(page,tool,ready) {
  const selector=tool==='pair'?'#pairLink':'[data-tool="'+tool+'"]';
  await page.locator(selector).press('Enter');
  const body=page.locator('#dailyBody');
  await page.locator('#dailyDialog').waitFor();
  if(ready)await body.locator(ready).first().waitFor();
  assert.equal(await page.locator(pairingControls).count(),1,'Keep only the single homepage pairing button');
  assert.equal(await body.locator(pairingControls).count(),0,tool+' contains a second pairing button');
  return body;
}
const readOnlyPeriod='.tool-period-readonly';
const writePeriod='form[data-action="period"]';
function roleDanmaku(fixture,shared) {
  const calls=[];
  fixture.extra.api=({user,method,respond})=>{
    calls.push(method);
    const paired=shared?.together(user.id).pairEligibility==='active';
    return respond({paired,scope:paired?danmakuScope:null,serverNow:Date.now(),messages:[],permanent:null});
  };
  return calls;
}
const periodWrites='form[data-action="period"], [data-action="edit"], [data-action="removePeriod"], [data-action="share"], [data-action="finish"], [data-action="newCycle"]';
async function assertMaleReadOnly(page,sharedNote) {
  const body=await openDaily(page,'period',readOnlyPeriod);
  assert.equal(await body.locator(periodWrites).count(),0,'Male dashboard must have no period author, delete, or sharing controls');
  const contents=await body.textContent();
  if(sharedNote)assert.ok(contents.includes(sharedNote),'The female partner explicitly shared her data');
  else assert.ok(!contents.includes('仅测试两人经期角色'),'Private notes must not appear in the male read-only view');
  await closeDaily(page);
}

async function exerciseCompatiblePair(browser) {
  const shared=pairFixture(false,{aliceGender:'female',bobGender:'male'});
  const alice=await setup(browser,1200,false,{shared,actor:'alice-id'});
  const bob=await setup(browser,390,false,{shared,actor:'bob-id',reduced:true});
  const aliceFeed=roleDanmaku(alice,shared),bobFeed=roleDanmaku(bob,shared);
  try{
    await Promise.all([openApp(alice.page),openApp(bob.page)]);
    const invite=(await openDaily(bob.page,'pair','form[data-action="invite"]')).locator('form[data-action="invite"]');
    await invite.locator('[name="username"]').fill('alice');
    await invite.locator('[type="submit"]').press('Enter');
    await bob.page.locator('#dailyBody [data-action="cancel"]').waitFor();
    await closeDaily(bob.page);
    const accept=await openDaily(alice.page,'pair','[data-action="accept"]');
    await accept.locator('[data-action="accept"][data-value="bob"]').press('Enter');
    await accept.locator('[data-action="unlink"]').waitFor();
    await closeDaily(alice.page);
    await openDaily(bob.page,'pair','[data-action="unlink"]');
    await closeDaily(bob.page);
    await alice.page.waitForFunction(()=>document.querySelector('#pairOther')?.textContent.includes('bob'));
    await bob.page.waitForFunction(()=>document.querySelector('#pairOther')?.textContent.includes('alice'));
    const paired=shared.together('alice-id');
    assert.ok(paired.pair,'Opposite self-declared genders can pair after both people accept');
    assert.equal(paired.pairEligibility,'active');
    assert.equal(paired.periodAccess,'write');
    assert.equal(shared.together('bob-id').periodAccess,'read');
    assert.equal(shared.together('bob-id').pair,paired.pair);
    await alice.page.locator('#heroDanmaku').press('Enter');
    await alice.page.waitForFunction(()=>!document.querySelector('#heroDanmakuSend').disabled);
    await alice.page.keyboard.press('Escape');
    await alice.page.locator('#heroDanmakuDialog').waitFor({state:'hidden'});
    await bob.page.locator('#heroDanmaku').press('Enter');
    await bob.page.waitForFunction(()=>!document.querySelector('#heroDanmakuSend').disabled);
    await bob.page.keyboard.press('Escape');
    await bob.page.locator('#heroDanmakuDialog').waitFor({state:'hidden'});
    assert.ok(aliceFeed.includes('GET')&&bobFeed.includes('GET'),'Only an active pair can activate the feed');

    const place=await openDaily(alice.page,'place','form[data-action="place"]');
    await place.locator('[name="city"]').fill('模拟共同足迹');
    await place.locator('form[data-action="place"] button[type="submit"]').press('Enter');
    await place.locator('[data-place-row]').getByText('模拟共同足迹',{exact:true}).waitFor();
    await closeDaily(alice.page);
    const peerPlace=await openDaily(bob.page,'place','[data-place-row]');
    await peerPlace.locator('[data-place-row]').getByText('模拟共同足迹',{exact:true}).waitFor();
    assert.equal(await peerPlace.locator('[data-place-row] [data-action="removePlace"]').count(),0);
    await closeDaily(bob.page);

    const note='仅测试两人经期角色';
    const period=await openDaily(alice.page,'period',writePeriod);
    const form=period.locator(writePeriod);
    await form.locator('[name="note"]').fill(note);
    await form.locator('[type="submit"]').press('Enter');
    await period.getByText(note,{exact:true}).waitFor();
    await assertMaleReadOnly(bob.page,null);
    const unseen=shared.together('bob-id',undefined,'period');
    assert.ok(!JSON.stringify(unseen).includes(note),'Shared API also keeps the female note private by default');
    assert.throws(()=>shared.together('bob-id',{pair:paired.pair,action:'period',start:'2026-01-02',note:'测试不应保存'},'period'),
      error=>[400,403,409].includes(error.status),'Actual feature logic rejects readonly writes even without GUI');

    const allow=period.locator('[data-action="share"][data-value="on"]');
    await allow.press('Enter');
    await alice.page.locator('#siteConfirmAccept').click();
    await period.locator('[data-action="share"][data-value="off"]').waitFor();
    await assertMaleReadOnly(bob.page,note);
    assert.ok(JSON.stringify(shared.together('bob-id',undefined,'period')).includes(note));
    await period.locator('[data-action="share"][data-value="off"]').press('Enter');
    await period.locator('[data-action="share"][data-value="on"]').waitFor();
    await assertMaleReadOnly(bob.page,null);
    await closeDaily(alice.page);

    await navigateProfile(alice.page);
    await alice.page.locator('#profileGender').waitFor();
    const locked=alice.page.locator('#profileGender');
    assert.equal(await locked.inputValue(),'female');
    const status=await alice.page.locator('#profile').textContent();
    assert.ok(await locked.isDisabled() || /解除关联.*改|关联期间.*改|关联生效.*改/.test(status),
      'Existing valid pairing must prevent incompatible reclassification');
    console.log('PASS compatible pair, male read-only, explicit female sharing and immediate withdrawal');
  }finally{
    await Promise.all([alice.finish(),bob.finish()]);
    shared.storage.close();
  }
}

async function exerciseIncompatibleInvite(browser,aliceGender,bobGender){
  const f=await setup(browser,390,false,{aliceGender,bobGender,reduced:true});
  const feed=roleDanmaku(f);
  try{
    await openApp(f.page);
    const body=await openDaily(f.page,'pair','form[data-action="invite"]');
    const form=body.locator('form[data-action="invite"]');
    await form.locator('[name="username"]').fill('bob');
    await form.locator('[type="submit"]').press('Enter');
    await f.page.waitForFunction(()=>/无法完成此邀请|核对对方账号/.test(document.querySelector('#dailyMessage')?.textContent||''));
    assert.doesNotMatch(await f.page.locator('#dailyMessage').textContent(),/未设置性别|同性别|男|女/,
      'Invitation errors must not disclose another account’s declared gender');
    assert.equal(await body.locator('[data-action="cancel"],[data-action="unlink"]').count(),0,
      'Invalid invite must not create a waiting invitation or a pairing');
    assert.equal(f.logs.filter(entry=>entry.path==='/api/together'&&entry.body?.action==='invite').length,1);
    await closeDaily(f.page);
    assert.equal(feed.length,0,'Rejected invitation may not open a private feed');
    console.log('PASS rejected incompatible invite',aliceGender,bobGender);
  }finally{await f.finish()}
}

async function exerciseUndeclared(browser) {
  const f=await setup(browser,320,false,{aliceGender:null,bobGender:'male',reduced:true});
  const feed=roleDanmaku(f);
  try{
    await openApp(f.page);
    const body=await openDaily(f.page,'pair','p');
    assert.equal(await body.locator('form[data-action="invite"]').count(),0,'Undeclared users cannot start an invite');
    assert.match(await body.textContent(),/性别/);
    await closeDaily(f.page);
    const readOnly=await openDaily(f.page,'period',readOnlyPeriod);
    assert.equal(await readOnly.locator(periodWrites).count(),0);
    assert.match(await readOnly.textContent(),/个人资料|性别/);
    await closeDaily(f.page);

    await navigateProfile(f.page);
    await f.page.locator('#profileEdit').press('Enter');
    const select=f.page.locator('#profileGender');
    await select.waitFor();
    await select.selectOption('female');
    await f.page.locator('#profileSaveDisplay').press('Enter');
    await f.page.waitForFunction(()=>/已|成功/.test(document.querySelector('#profileStatus').textContent));
    assert.deepEqual(f.logs.filter(entry=>entry.path==='/api/profile'&&entry.method==='PATCH').at(-1).body,{gender:'female'});
    await f.page.locator('#profileEditClose').press('Enter');
    await f.page.locator('section#profile a[href="#overview"]').press('Enter');
    await f.page.locator('#spaceHome').waitFor();
    await openDaily(f.page,'period',writePeriod);
    await closeDaily(f.page);
    await openDaily(f.page,'pair','form[data-action="invite"]');
    await closeDaily(f.page);
    assert.equal(feed.length,0,'Self declaration alone does not grant feed access');
    console.log('PASS undeclared only has setup, profile self declaration enables applicable features');
  }finally{await f.finish()}
}

async function exerciseLegacyPair(browser) {
  const shared=pairFixture(true,{aliceGender:'female',bobGender:'male'});
  // Simulates historical mismatched metadata before enforcement; no actual account is touched.
  const old=shared.together('alice-id');
  shared.together('alice-id',{pair:old.pair,action:'period',start:'2026-01-02',end:'2026-01-04',note:'旧配对的本地模拟记录'},'period');
  shared.together('alice-id',{pair:old.pair,action:'share',on:true},'period');
  shared.together('bob-id',{pair:old.pair,action:'place',city:'旧配对足迹模拟',visited:'2026-01-02',note:'模拟对方私有上下文'},'place');
  shared.storage.prepare('UPDATE users SET gender=? WHERE id=?').run('female','bob-id');
  assert.equal(shared.together('alice-id').pairEligibility,'incompatible');
  assert.equal(shared.together('bob-id',undefined,'period').shared,null);
  const f=await setup(browser,390,true,{shared,actor:'alice-id',reduced:true});
  const feed=roleDanmaku(f,shared);
  try{
    await openApp(f.page);
    const body=await openDaily(f.page,'pair','[data-action="unlink"]');
    assert.match(await body.textContent(),/男、女|性别|条件/);
    assert.equal(await body.locator('form[data-action="invite"]').count(),0);
    assert.ok(await f.page.locator('#relationshipPair').isHidden(),'Do not show two valid paired identities for suspended historical data');
    await closeDaily(f.page);
    await f.page.locator('#heroDanmaku').press('Enter');
    await f.page.locator('#heroDanmakuDialog').waitFor();
    assert.ok(await f.page.locator('#heroDanmakuSend').isDisabled());
    assert.equal(feed.length,0,'Inactive/suspended pairs must not request a private feed');
    await f.page.keyboard.press('Escape');
    await f.page.locator('#heroDanmakuDialog').waitFor({state:'hidden'});
    const period=await openDaily(f.page,'period',writePeriod);
    assert.equal(await period.locator('[data-action="share"]').count(),0,'Suspended legacy pairing may not expose female sharing');
    assert.match(await period.textContent(),/旧配对的本地模拟记录/);
    await closeDaily(f.page);
    const travel=await openDaily(f.page,'place','form[data-action="place"]');
    assert.doesNotMatch(await travel.textContent(),/模拟对方私有上下文/);
    await travel.locator('[name="city"]').fill('旧配对足迹模拟');
    await travel.locator('[name="visited"]').fill('2026-01-02');
    await travel.locator('form[data-action="place"] button[type="submit"]').press('Enter');
    await travel.locator('[data-place-row]').getByText('旧配对足迹模拟',{exact:true}).waitFor();
    assert.match(await travel.locator('[data-place-row]').textContent(),/仅自己可见/);
    assert.doesNotMatch(await travel.textContent(),/模拟对方私有上下文/,'Suspended partner record must not block own identical city/date or become visible');
    await closeDaily(f.page);
    assert.ok(shared.together('alice-id').pair,'Keep historical link until explicitly unlinked; do not delete records during reads');
    console.log('PASS suspended incompatible legacy pair preserves access to unlink and local data');
  }finally{await f.finish();shared.storage.close()}
}


const snapshotRefresh=page=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
async function waitHeaderText(page,selector,match) {
  await page.waitForFunction(({selector,source})=>
    new RegExp(source).test(document.querySelector(selector)?.textContent||''),{selector,source:match.source});
}
async function clearIdentityMenu(page,via='Escape'){
  const panel=page.locator('#accountIdentity'),opener=page.locator('#accountMoodTrigger');
  if(via==='Escape')await page.keyboard.press('Escape');
  else await page.locator('header.space-top').click({position:{x:2,y:6}});
  await page.waitForFunction(()=>document.querySelector('#accountIdentity')?.open===false);
  if(via==='Escape')assert.ok(await opener.evaluate(el=>document.activeElement===el),
    'Escape from an open disclosure restores focus to the avatar control');
  return panel;
}
const ownMoodActions=(logs,action)=>logs.filter(e=>e.path==='/api/together'&&e.body?.action===action);
const moodFields=({value,sharing})=>({value,sharing});

function moodOption(page,value) {
  return page.locator(value?'#accountMood [data-mood="'+value+'"]':'#accountMood label').filter({
    has:page.locator('input[type=radio][value="'+value+'"]')
  });
}
async function moodChoiceText(page,value){
  const option=moodOption(page,value);
  return (await option.innerText()).trim();
}
async function assertMoodPalette(page){
  const chooser=page.locator('#accountMood');
  assert.equal(await chooser.evaluate(el=>el.tagName),'FIELDSET','Use the native radio group semantic');
  assert.ok(await chooser.locator('legend').isVisible());
  assert.equal(await chooser.getByRole('button',{name:/保存/}).getAttribute('id'),'accountMoodSave',
    'The illustrated save control keeps a readable accessible name');
  const chips=chooser.locator('label.identity-mood-option');
  const rows=await chips.evaluateAll(items=>items.map(label=>{
    const input=label.querySelector('input[type=radio]'),svg=label.querySelector('svg');
    const box=svg?.getBoundingClientRect(),use=svg?.querySelector('use')?.getAttribute('href');
    const shapes=[...(svg?.querySelectorAll('path,circle,rect,line,polygon,ellipse')??[])];
    return {value:input?.value,name:input?.name,label:label.innerText.trim(),embedded:input?.labels?.[0]===label,
      svgWidth:box?.width,svgHeight:box?.height,decorative:svg?.getAttribute('aria-hidden')==='true',
      artwork:use?.startsWith('#')?use:shapes.map(n=>n.outerHTML).join('')};
  }));
  assert.ok(rows.length>=7,'Include the actual moods and an unset option');
  assert.equal(new Set(rows.map(x=>x.value)).size,rows.length,'Every mood option must have its own value');
  assert.equal(new Set(rows.map(x=>x.name)).size,1,'All controls form a single native radio group');
  assert.ok(rows.every(x=>x.embedded&&x.label&&x.artwork&&x.svgWidth>=14&&x.svgHeight>=14&&x.decorative),
    'Each radio must have distinct, visible SVG art with a readable label and decorative accessibility semantics: '+JSON.stringify(rows));
  assert.equal(new Set(rows.map(x=>x.artwork)).size,rows.length,'Do not reuse a generic icon for different labels');
  for(const mood of rows) {
    const radio=chooser.getByRole('radio',{name:mood.label,exact:true});
    assert.equal(await radio.getAttribute('value'),mood.value);
  }
  const checked=chooser.locator('input[type=radio]:checked');
  assert.equal(await checked.count(),1);
  assert.equal(await checked.getAttribute('value'),'');
  await checked.focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await checked.count(),1);
  assert.notEqual(await checked.getAttribute('value'),'','Native ArrowRight must choose the following radio');
  assert.ok(await checked.evaluate(el=>el===document.activeElement),'Focus follows the keyboard selection');
  assert.ok(await checked.evaluate(el=>el.matches(':focus-visible')),'Keyboard selection has a native focus-visible target');
  assert.ok(await checked.evaluate(el=>{
    const face=el.closest('label')?.querySelector('.identity-mood-face');
    const style=face&&getComputedStyle(face);
    return style&&style.outlineStyle!=='none'&&parseFloat(style.outlineWidth)>=1;
  }),'The focused tile must visibly indicate keyboard focus');
  await page.keyboard.press('Tab');
  assert.ok(await page.locator('#accountMoodSave').evaluate(el=>el===document.activeElement),
    'The next Tab reaches Save rather than every radio in the group');
  return rows;
}
async function assertMoodArtwork(page,selector,label) {
  const cluster=page.locator(selector);
  await cluster.waitFor();
  assert.ok((await cluster.innerText()).includes(label));
  const icon=cluster.locator('.self-mood-badge-native svg').first();
  assert.match(await icon.locator('use').getAttribute('href'),/^#mood-/);
  assert.equal(await icon.getAttribute('aria-hidden'),'true','The readable mood text is the sole accessible description');
}
async function recordMood(page,value) {
  const radio=moodOption(page,value).locator('input[type=radio]'),save=page.locator('#accountMoodSave');
  if(!await radio.isChecked())await moodOption(page,value).click();
  assert.ok(await radio.isChecked(),'Clicking the visible mood card must select its real input');
  assert.equal(await page.locator('#accountMood input[type=radio]:checked').count(),1);
  await save.press('Enter');
}

async function menuGeometry(page) {
  const box=await page.locator('#accountIdentity').evaluate(el=>{
    const opener=el.querySelector('summary'), avatar=el.querySelector('.identity-avatar'), popup=el.querySelector('.identity-panel');
    const geometry=x=>x.getBoundingClientRect().toJSON();
    const css=getComputedStyle(avatar);
    const bar=el.closest('.space-bar'), nav=bar?.querySelector('.space-nav');
    return {opener:geometry(opener),avatar:geometry(avatar),popup:geometry(popup),bar:geometry(bar),
      nav:geometry(nav),radius:css.borderRadius,border:css.borderWidth,padding:css.padding,
      shadow:css.boxShadow,avatarClip:css.overflow,viewport:innerWidth,
      inHeader:!!el.closest('header'),placement:bar.dataset.identityPlacement,edge:el.dataset.edge,
      first:bar.firstElementChild.contains(el),visibleBrand:[...bar.querySelectorAll('.space-brand')].some(x=>x.getClientRects().length),
      session:!!bar.querySelector('#spaceSession')};
  });
  assert.ok(box.inHeader,'Account identity must live in the site header');
  assert.equal(box.placement,'left');
  assert.equal(box.edge,'start');
  assert.ok(box.first && !box.visibleBrand && box.session,
    'Keep own avatar in the former logo slot and session actions separately at the right: '+JSON.stringify(box));
  assert.ok(box.opener.left>=box.bar.left-1 && box.opener.left<box.bar.left+16);
  assert.ok(box.opener.right<=box.nav.left+1 || box.opener.bottom<=box.nav.top+1,'Avatar must precede without covering navigation');
  assert.ok(box.opener.height>=44&&box.opener.width>=44,'At least a 44px hit area');
  assert.ok(Math.abs(box.avatar.width-box.avatar.height)<1.5&&parseFloat(box.radius)>=50&&box.avatarClip==='hidden',
    'Keep the avatar circular and clipped: '+JSON.stringify(box));
  assert.deepEqual([box.border,box.padding,box.shadow],['0px','0px','none'],
    'The upper avatar must not have a border, gap or external white ring');
  assert.ok(box.popup.left>=0 && box.popup.right<=box.viewport+1,'Dropdown must remain within the viewport');
}


const navMoodKeys=['happy','calm','down','ward','miss','rest','study','meeting','game','slack','late','idle','busy','meal','hero','tired','stomach','sleepy','headache'];
const darkNavMoods=new Set(['rest','late','hero']);
async function assertNavTheme(page,mood=null){
  const header=page.locator('#spaceHeader'),art=page.locator('#spaceMoodArtwork');
  await header.waitFor();
  if(mood) {
    await page.waitForFunction(mood=>document.querySelector('#spaceHeader')?.dataset.moodTheme===mood,mood);
    await art.waitFor();
  } else {
    await page.waitForFunction(()=>!document.querySelector('#spaceHeader').hasAttribute('data-mood-theme'));
    await art.waitFor({state:'hidden'});
  }
  const state=await header.evaluate(el=>{
    const bar=el.querySelector('.space-bar'),board=document.querySelector('#relationshipHero');
    const artwork=el.querySelector('#spaceMoodArtwork'),motif=el.querySelector('#spaceMoodMotif');
    function paint(node){
      return [null,'::before','::after'].flatMap(pseudo=>{
        const s=getComputedStyle(node,pseudo);
        return [s.backgroundColor,s.backgroundImage];
      });
    }
    const use=motif?.matches('use')?motif:motif?.querySelector('use');
    return {theme:el.dataset.moodTheme??null,tone:el.dataset.moodTone??null,
      motif:use?.getAttribute('href')??motif?.dataset.motif??motif?.innerHTML??'',
      decorative:artwork?.getAttribute('aria-hidden')==='true',
      uses:[...artwork?.querySelectorAll('use')??[]].map(use=>use.getAttribute('href')),
      hitThrough:getComputedStyle(artwork).pointerEvents==='none',
      paint:[...paint(el),...paint(bar)],
      board:paint(board),
      nav:[...el.querySelectorAll('.space-nav a')].map(a=>a.textContent.trim())};
  });
  assert.equal(state.theme,mood);
  assert.equal(state.tone,mood?(darkNavMoods.has(mood)?'dark':'light'):null);
  if(mood){
    assert.ok(state.motif&&state.decorative&&state.hitThrough,'Each saved preset renders one decorative motif that cannot block controls');
    assert.deepEqual(state.uses,['#spaceMoodMotif','#spaceMoodMotif']);
  }
  assert.deepEqual(state.nav,['首页','日常','相册','时间线','一起玩']);
  assert.equal(await page.locator('#accountMoodSummary').count(),0,'The former decorative mood chip must not exist');
  return state;
}

async function checkAllNavThemes(browser) {
  const shared=pairFixture(true);
  const f=await setup(browser,1280,true,{shared,role:'member',avatar:false,reduced:true});
  const {page}=f;
  mockDanmaku(f,true,false);
  try{
    await openApp(page);
    await waitHeaderText(page,'#accountOnline',/当前在线/);
    const neutral=await assertNavTheme(page),motifs=new Set(),backgrounds=new Set();
    for(const value of navMoodKeys){
      shared.together('alice-id',{pair:shared.together('alice-id').pair,action:'mood',value});
      await snapshotRefresh(page);
      const actual=await assertNavTheme(page,value);
      assert.notDeepEqual(actual.paint,neutral.paint,value+': the whole header must paint a preset, not just the motif');
      assert.deepEqual(actual.board,neutral.board,value+': theme must not leak into the main scene below');
      motifs.add(actual.motif);
      backgrounds.add(JSON.stringify(actual.paint));
    }
    assert.equal(motifs.size,19,'All 19 preset illustrations should be independently drawn');
    assert.ok(backgrounds.size>=15,'The full bar must have a real palette variation, not a repeated default background');
    console.log('PASS all 19 real header themes, distinct motifs, dark/light tone and unchanged controls/scene');
  }finally{await f.finish();shared.storage.close();}
}



const moodSharing=page=>page.locator('button#accountMoodShare');
async function waitMoodShare(page,pressed,disabled=false){
  await page.waitForFunction(({pressed,disabled})=>{
    const button=document.querySelector('button#accountMoodShare');
    return button?.getAttribute('aria-checked')===String(pressed)&&button.disabled===disabled;
  },{pressed,disabled});
}
async function assertMoodPanelFrame(page) {
  const section=page.locator('#accountIdentity .identity-mood');
  const head=section.locator('.identity-mood-heading'),choice=section.locator('#accountMoodChoiceZone');
  const operation=section.locator('#accountMoodOperationZone'),button=head.locator('button#accountMoodShare');
  await head.waitFor();await choice.waitFor();await operation.waitFor();
  assert.equal((await head.locator('p').textContent()).trim(),'保存后有效 24 小时。');
  assert.match(await section.locator('#accountMood legend').textContent(),/选择.*状态/);
  assert.equal((await operation.getByRole('heading',{name:'保存与分享',exact:true}).textContent()).trim(),'保存与分享');
  assert.equal(await section.locator('#accountMoodShare').count(),1,'Only one real share control exists');
  assert.equal(await button.getAttribute('aria-describedby'),'accountMoodVisibility accountMoodPrivacy');
  assert.equal(await head.locator('#accountMoodVisibility').count(),1);
  assert.equal(await operation.locator('#accountMoodShare,input[type=checkbox],button[aria-pressed],[role=switch]').count(),0,
    'The old bottom share checkbox and any duplicate toggle are absent');
  for(const id of ['accountMoodSave','accountMoodPrivacy','accountMoodExpiry','accountMoodStatus'])
    assert.equal(await operation.locator('#'+id).count(),1);
  assert.equal(await operation.locator('input[name=accountMood][value=""]').count(),1);
  const geom=await section.evaluate(el=>{
    const q=s=>el.querySelector(s),rect=s=>q(s).getBoundingClientRect().toJSON(),style=s=>getComputedStyle(q(s));
    const list=q('.identity-mood-groups');
    return {choice:rect('#accountMoodChoiceZone'),actions:rect('#accountMoodOperationZone'),
      title:rect('#accountMoodTitle'),share:rect('#accountMoodShare'),
      choiceInk:style('#accountMoodChoiceZone').backgroundColor,actionInk:style('#accountMoodOperationZone').backgroundColor,
      rail:style('.identity-mood-groups').scrollbarWidth,scrollable:list.scrollHeight>list.clientHeight,
      bareNote:parseFloat(style('#accountMoodPrivacy').fontSize)};
  });
  assert.ok(geom.actions.top>geom.choice.bottom&&geom.choiceInk!==geom.actionInk,
    'The selector and actions should read as two distinct stacked surfaces: '+JSON.stringify(geom));
  assert.ok(geom.share.left>=geom.title.right-2&&geom.share.top<=geom.title.bottom,
    'The active toggle sits at the top right, by the heading');
  assert.ok(geom.scrollable&&geom.rail==='thin','The original inner list still scrolls with its own visible track');
  assert.ok(geom.bareNote<=13.5,'The lower explanation remains visually secondary');
}


async function checkAccountMood(browser) {
  const shared=pairFixture(true);
  const a=await setup(browser,390,true,{shared,role:'member',avatar:true,reduced:true});
  const {page,user,logs,fail}=a;
  const post=(id,action,fields={})=>shared.together(id,{pair:shared.together(id).pair,action,...fields});
  const mine=()=>shared.together('alice-id'),peer=()=>shared.together('bob-id');
  const share=moodSharing(page);
  let releaseShare;
  const peerMood=page.locator('#partnerMoodBadge'),peerOnline=page.locator('#accountPeerOnline');
  mockDanmaku(a,true,false);
  try{
    // The partner has a real mock mood, but hasn't allowed the caller to read it.
    post('bob-id','mood',{value:'tired'});
    await openApp(page);
    assert.ok(await page.locator('#profileEntry').isHidden()&&await page.locator('#spaceSession #logout').isVisible(),
      'Own profile remains in the avatar; logout belongs to the separate top-right controls');
    await page.locator('#accountAvatar').waitFor();
    await page.waitForFunction(()=>document.querySelector('#accountAvatar')?.naturalWidth===32);
    assert.equal(await page.locator('#accountNickname').textContent(),user.displayName);
    await waitHeaderText(page,'#accountOnline',/当前在线/);
    const neutral=await assertNavTheme(page);
    const gender=await page.locator('#accountGender').evaluate(el=>[el.textContent,el.title,el.getAttribute('aria-label')].join(' '));
    assert.match(gender,/♀|女/);
    await showIdentityMenu(page,'pointer');
    await menuGeometry(page);
    await assertMoodPanelFrame(page);
    assert.ok(await page.locator('#adminLink').isHidden(),'Member must not expose the admin action');
    const tired=await moodChoiceText(page,'tired'),happy=await moodChoiceText(page,'happy');
    assert.ok(!(await peerMood.textContent()).includes(tired),'Do not show a partner mood before consent');
    await waitMoodShare(page,false,true);
    assert.match(await page.locator('#accountMoodVisibility').innerText(),/仅自己可见/);
    assert.equal(await peerMood.locator('input,button,select').count(),0,'Partner mood is strictly read-only');
    await assertMoodPalette(page);
    assert.equal(ownMoodActions(logs,'mood').length,0,'Moving selection with the keyboard must not send any mood');
    await waitMoodShare(page,false,true);
    assert.deepEqual((await assertNavTheme(page)).paint,neutral.paint,'Do not theme an unsaved selection');
    await clearIdentityMenu(page,'outside');
    await showIdentityMenu(page);
    await page.locator('#accountMood input[type=radio]:checked').focus();
    await clearIdentityMenu(page);
    await showIdentityMenu(page);

    fail('/api/together','POST',503,'模拟：这次心情没保存');
    await recordMood(page,'happy');
    await waitHeaderText(page,'#accountIdentity',/模拟：这次心情没保存/);
    assert.equal(mine().mood.value,null,'A rejected save must not silently publish the draft');
    await assertNavTheme(page);
    assert.ok(await moodOption(page,'happy').locator('input').isChecked(),'Failed save leaves the chosen radio ready to retry');
    await recordMood(page,'happy');
    await waitHeaderText(page,'#accountMoodStatus',/已保存/);
    const sunny=await assertNavTheme(page,'happy');
    assert.notDeepEqual(sunny.paint,neutral.paint,'Saving a preset changes the whole bar');
    assert.deepEqual(sunny.board,neutral.board);
    const identityName=await page.locator('#accountMoodTrigger').getAttribute('aria-label');
    assert.ok(identityName?.includes('我的心情')&&identityName?.includes(happy));
    assert.ok((await page.locator('#profileEntry').getAttribute('aria-label')).includes(user.displayName));
    assert.deepEqual(ownMoodActions(logs,'mood').at(-1).body,{pair:mine().pair,action:'mood',value:'happy'});
    assert.deepEqual(moodFields(mine().mood),{value:'happy',sharing:false});
    assert.equal(peer().partnerMood,null,'Partner cannot fetch privately saved mood automatically');
    await page.reload();
    assert.deepEqual((await assertNavTheme(page,'happy')).paint,sunny.paint,'Refresh must restore the same preset theme');
    await showIdentityMenu(page);
    assert.ok(await moodOption(page,'happy').locator('input').isChecked());

    await waitMoodShare(page,false);
    await moodOption(page,'tired').click();
    await waitMoodShare(page,false,true);
    assert.match(await page.locator('#accountMoodPrivacy').textContent(),/先保存新状态/);
    await clearIdentityMenu(page);
    await showIdentityMenu(page);
    await moodOption(page,'happy').click();
    await waitMoodShare(page,false);
    assert.match(await page.locator('#accountMoodPrivacy').textContent(),/换新状态需重新分享/);

    fail('/api/together','POST',503,'合成：分享没切换');
    let shareCount=ownMoodActions(logs,'moodShare').length;
    await share.click();
    await waitHeaderText(page,'#accountMoodStatus',/合成：分享没切换/);
    await waitMoodShare(page,false);
    assert.equal(peer().partnerMood,null);
    assert.equal(ownMoodActions(logs,'moodShare').length,shareCount+1,'One click attempts only one change');

    shareCount=ownMoodActions(logs,'moodShare').length;
    a.extra.holdMoodShare=new Promise(resolve=>{releaseShare=resolve});
    await share.click();
    await waitMoodShare(page,false,true);
    assert.equal(await share.getAttribute('aria-busy'),'true');
    await share.dispatchEvent('click');
    for(let i=0;i<25&&ownMoodActions(logs,'moodShare').length===shareCount;i++)
      await new Promise(resolve=>setTimeout(resolve,25));
    assert.equal(ownMoodActions(logs,'moodShare').length,shareCount+1);
    assert.equal(peer().partnerMood,null,'The new setting is not published while the request is waiting');
    releaseShare();releaseShare=null;a.extra.holdMoodShare=null;
    await waitMoodShare(page,true);
    assert.ok(await share.evaluate(el=>el===document.activeElement),'Restored button focus after one successful toggle');
    assert.match(await share.innerText(),/已分享给另一半/);
    assert.equal((await page.locator('#accountMoodStatus').textContent()).trim(),'','Do not echo the sharing switch at the bottom');
    assert.deepEqual(ownMoodActions(logs,'moodShare').at(-1).body,{pair:mine().pair,action:'moodShare',on:true,revision:mine().mood.revision});
    assert.equal(peer().partnerMood?.value,'happy');

    post('bob-id','moodShare',{on:true,revision:peer().mood.revision});
    await snapshotRefresh(page);
    await page.waitForFunction(label=>document.querySelector('#partnerMoodBadge')?.textContent.includes(label),tired);
    await assertMoodArtwork(page,'#partnerMoodBadge',tired);
    assert.deepEqual((await assertNavTheme(page,'happy')).paint,sunny.paint,'Your partner mood must not theme your header');
    const independent=await peerOnline.textContent();
    assert.doesNotMatch(independent.trim(),/^(?:当前)?(?:在线|离线|不在线)$/,
      'Sharing mood alone must not reveal actual online or offline status');
    post('alice-id','presence',{on:true});
    post('bob-id','presence',{on:true});
    post('bob-id','pulse');
    await snapshotRefresh(page);
    await waitHeaderText(page,'#accountPeerOnline',/在线/);
    assert.doesNotMatch(await peerOnline.textContent(),/未开启|未共享|离线/);

    await moodOption(page,'tired').click();
    await waitMoodShare(page,true);
    assert.equal(mine().mood.value,'happy','The unsaved draft does not replace the still-shared saved mood');
    fail('/api/together','POST',503,'合成：关闭分享失败');
    await share.press('Enter');
    await waitHeaderText(page,'#accountMoodStatus',/合成：关闭分享失败/);
    await waitMoodShare(page,true);
    assert.equal(peer().partnerMood?.value,'happy','A failed disable does not revoke the saved sharing');
    shareCount=ownMoodActions(logs,'moodShare').length;
    await share.press('Enter');
    await waitMoodShare(page,false,true);
    assert.ok(await moodOption(page,'tired').locator('input').isChecked(),'Revoking an earlier share preserves the new draft');
    assert.equal(ownMoodActions(logs,'moodShare').length,shareCount+1);
    assert.equal((await page.locator('#accountMoodStatus').textContent()).trim(),'');
    assert.deepEqual(ownMoodActions(logs,'moodShare').at(-1).body,{pair:mine().pair,action:'moodShare',on:false});
    assert.equal(peer().partnerMood,null,'Revocation takes effect on the next authorised snapshot');
    assert.equal(mine().partnerMood?.value,'tired','Withdrawing own consent does not revoke the partner’s separate choice');
    assert.match(await peerOnline.textContent(),/在线/,'Withdrawing mood consent does not change online consent');

    await recordMood(page,'');
    await waitHeaderText(page,'#accountMoodStatus',/已清除/);
    await waitMoodShare(page,false,true);
    assert.deepEqual((await assertNavTheme(page)).paint,neutral.paint,'Clearing your mood returns the original bar, even while a partner preset is shared');
    assert.deepEqual(ownMoodActions(logs,'mood').at(-1).body,{pair:mine().pair,action:'mood',value:null});
    assert.deepEqual(mine().mood,{value:null,sharing:false,expiresAt:null,revision:null});

    await navigateProfile(page);
    await page.locator('section#profile a[href="#overview"]').press('Enter');
    await page.locator('#spaceHome').waitFor();
    await page.locator('.space-nav a[href="#memories"]').press('Enter');
    assert.equal(new URL(page.url()).hash,'#memories');
    await showIdentityMenu(page,'pointer');
    await page.locator('#logout').press('Enter');
    await page.locator('#login').waitFor();
    assert.ok(await page.locator('#app').isHidden());
    assert.equal(logs.filter(e=>e.path==='/api/logout'&&e.method==='POST').length,1);
    console.log('PASS avatar mouse/keyboard/focus, round unframed header avatar, private/share/unshare/clear mood, independent peer presence, profile/album/logout');
  } finally {if(releaseShare)releaseShare();await a.finish();shared.storage.close();}
}



async function checkMoodExpiry(browser) {
  const ttl=86_400_000;
  let serverNow=Date.now();
  const shared=pairFixture(true,{clock:()=>serverNow});
  const a=await setup(browser,390,true,{shared,avatar:true,reduced:true});
  const b=await setup(browser,320,true,{shared,actor:'bob-id',reduced:true});
  const mine=()=>shared.together('alice-id'),other=()=>shared.together('bob-id');
  const share=a.page.locator('#accountMoodShare'),expiryNote=a.page.locator('#accountMoodExpiry');
  const partner=b.page.locator('#partnerMoodBadge');
  mockDanmaku(a,true,false);mockDanmaku(b,true,false);
  try {
    for(const {page} of [a,b]) {
      await page.clock.install({time:new Date(serverNow)});
      await openApp(page);
      await showIdentityMenu(page);
    }
    const neutralA=await assertNavTheme(a.page),neutralB=await assertNavTheme(b.page);
    const options=a.page.locator('#accountMood');
    for(const title of [/情绪|想法/,/在.*什么|做什么/,/身体状态/,/更多/]){
      assert.ok(await options.getByText(title).filter({visible:true}).first().isVisible(),
        'The example groups have a visible heading: '+title);
    }
    const study=await moodChoiceText(a.page,'study'),tired=await moodChoiceText(a.page,'tired');
    assert.notEqual(study,tired);
    await recordMood(a.page,'study');
    const studying=await assertNavTheme(a.page,'study');
    assert.notDeepEqual(studying.paint,neutralA.paint,'A preset paints the entire navigation, not just an icon');
    assert.deepEqual(studying.board,neutralA.board,'The theme is scoped to the header');
    assert.equal(mine().mood.expiresAt,serverNow+ttl);
    assert.equal(mine().mood.sharing,false);
    assert.equal(other().partnerMood,null);
    await share.click();
    await waitMoodShare(a.page,true);
    await snapshotRefresh(b.page);
    await b.page.waitForFunction(value=>document.querySelector('#partnerMoodBadge')?.textContent.includes(value),study);
    await assertMoodArtwork(b.page,'#partnerMoodBadge',study);
    assert.deepEqual((await assertNavTheme(b.page)).paint,neutralB.paint,'A shared partner preset is visible only within the menu');
    assert.equal(await partner.locator('input,button,select').count(),0,'Recipient cannot edit or reshare the sender state');
    const priorRevision=mine().mood.revision;
    assert.equal(typeof priorRevision,'string');
    assert.equal(other().partnerMood.revision,undefined,'Partner cannot see the authorization revision token');

    serverNow+=12_345;
    await recordMood(a.page,'tired');
    const tiring=await assertNavTheme(a.page,'tired');
    assert.notDeepEqual(tiring.paint,studying.paint);
    assert.notEqual(tiring.motif,studying.motif,'Two presets have their own artwork, not one recolored shape');
    assert.equal(mine().mood.expiresAt,serverNow+ttl,'Second group clears earlier publication and has its own deadline');
    assert.equal(mine().mood.sharing,false);
    assert.equal(other().partnerMood,null,'A new status must never inherit consent for a prior shared status');
    assert.throws(()=>shared.together('alice-id',{pair:mine().pair,action:'moodShare',on:true,revision:priorRevision}),
      error=>error.status===409,'A stale consent cannot expose the newly saved status');
    await snapshotRefresh(b.page);
    await b.page.waitForFunction(value=>!document.querySelector('#partnerMoodBadge')?.textContent.includes(value),study);
    await waitMoodShare(a.page,false);

    await moodOption(a.page,'custom').click();
    const custom=a.page.locator('#accountMoodForm').getByRole('textbox');
    await custom.waitFor();
    assert.ok(await a.page.locator('#accountMoodSave').isDisabled(),'Do not submit a blank custom status');
    await custom.fill('测试<em>标签</em>');
    await a.page.locator('#accountMoodSave').press('Enter');
    await waitHeaderText(a.page,'#accountMoodStatus',/不用换行或标签|可见字符/);
    assert.equal(mine().mood.value,'tired','Invalid custom markup cannot replace the saved status');
    assert.equal(await custom.inputValue(),'测试<em>标签</em>');
    await assertNavTheme(a.page,'tired');
    const value='合成：今晚读三页 🌙';
    await custom.fill('  '+value+'  ');
    await a.page.locator('#accountMoodSave').press('Enter');
    await waitHeaderText(a.page,'#accountMoodStatus',/已保存/);
    assert.equal(await custom.inputValue(),value);
    assert.deepEqual((await assertNavTheme(a.page)).paint,neutralA.paint,'A saved custom status returns the header to its original neutral design');
    assert.match(await expiryNote.textContent(),/有效至/);
    assert.ok((await a.page.locator('#accountMoodTrigger').getAttribute('aria-label')).includes(value),
      'Keep current status readable for the owner without a visible badge');
    assert.deepEqual(ownMoodActions(a.logs,'mood').at(-1).body,{pair:mine().pair,action:'mood',value:'custom',customText:value});
    const expiry=mine().mood.expiresAt;
    assert.equal(expiry,serverNow+ttl);
    assert.equal(mine().mood.customText,value);
    assert.equal(other().partnerMood,null);

    await share.click();
    await waitMoodShare(a.page,true);
    await snapshotRefresh(b.page);
    await b.page.waitForFunction(value=>document.querySelector('#partnerMoodBadge')?.textContent.includes(value),value);
    await assertMoodArtwork(b.page,'#partnerMoodBadge',value);
    assert.equal(await partner.locator('em').count(),0,'A shared custom status remains literal for the recipient');
    await assertNavTheme(b.page);
    await recordMood(b.page,'late');
    const nighttime=await assertNavTheme(b.page,'late');
    assert.notDeepEqual(nighttime.paint,neutralB.paint);
    assert.equal(other().mood.expiresAt,expiry,'Both test statuses have the same expiry bound');

    serverNow+=30_000;
    await Promise.all([a.page.reload(),b.page.reload()]);
    await assertNavTheme(b.page,'late');
    assert.deepEqual((await assertNavTheme(a.page)).paint,neutralA.paint);
    await Promise.all([showIdentityMenu(a.page),showIdentityMenu(b.page)]);
    await custom.waitFor();
    assert.equal(await custom.inputValue(),value,'Reload keeps the owner custom status in the menu');
    assert.equal(mine().mood.expiresAt,expiry,'Reload must not renew a status');
    assert.equal(other().partnerMood.expiresAt,expiry,'Sharing must not renew a status');

    // Keep both pages open and withhold further snapshots. Their own clocks
    // must remove both the decorative theme and the separately shared mood.
    a.extra.pauseTogether=true;b.extra.pauseTogether=true;
    serverNow=expiry-180_000;
    a.extra.staleTogether=mine();b.extra.staleTogether=other();
    await Promise.all([a.page.clock.fastForward(ttl-180_000),b.page.clock.fastForward(ttl-180_000)]);
    assert.ok(await expiryNote.isVisible(),'Status is still active shortly before its 24-hour boundary');
    await assertNavTheme(b.page,'late');
    assert.match(await partner.textContent(),/合成：今晚读/);
    serverNow=expiry;
    assert.equal(mine().mood.value,null,'Sender state expires at the exact 24-hour boundary');
    assert.equal(other().mood.value,null,'The other owner’s preset expires at the same boundary');
    assert.equal(other().partnerMood,null,'Recipient must never fetch an expired state');
    await Promise.all([a.page.clock.fastForward(225_000),b.page.clock.fastForward(225_000)]);
    await expiryNote.waitFor({state:'hidden'});
    assert.deepEqual((await assertNavTheme(b.page)).paint,neutralB.paint,'The original header must return without a GET at expiry');
    await b.page.waitForFunction(value=>!document.querySelector('#partnerMoodBadge')?.textContent.includes(value),value);
    assert.ok(await b.page.locator('#partnerMoodBadge .self-mood-badge-native svg').isHidden(),'An expired shared icon must also disappear');
    a.extra.pauseTogether=false;b.extra.pauseTogether=false;
    const staleArrives=[a,b].map(f=>f.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/together' && r.ok()));
    await Promise.all([snapshotRefresh(a.page),snapshotRefresh(b.page),...staleArrives]);
    await Promise.all([a,b].map(f=>f.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))));
    assert.deepEqual((await assertNavTheme(b.page)).paint,neutralB.paint,'An older snapshot cannot bring back the expired theme');
    assert.ok(await expiryNote.isHidden(),'An older snapshot must not revive the owner status');
    assert.doesNotMatch(await partner.textContent(),/合成：今晚读/,'An older response must not revive a partner status');
    a.extra.staleTogether=null;b.extra.staleTogether=null;
    await snapshotRefresh(a.page);await snapshotRefresh(b.page);
    assert.ok(await share.isDisabled());
    await waitMoodShare(a.page,false,true);
    console.log('PASS saved header themes, custom remains neutral, resets at 24h while offline, stale and partner snapshots never tint it');
  } finally { await a.finish(); await b.finish(); shared.storage.close(); }
}


async function checkPermanentComposer(browser) {
  const now=Date.now(),ttl=7_200_000;
  const shared=pairFixture(true);
  const a=await setup(browser,1280,true,{shared,role:'member'});
  const b=await setup(browser,390,true,{shared,actor:'bob-id',role:'admin',reduced:true});
  const rows=[];
  let permanent=null,seq=0,staleGate=null,releaseStale;
  const response=user=>({paired:true,scope:danmakuScope,serverNow:now,
    messages:rows.map(({owner,...row})=>row),
    permanent:permanent?{id:permanent.id,username:permanent.username,text:permanent.text,
      createdAt:permanent.createdAt,expiresAt:null,own:permanent.owner===user.id}:null});
  for(const fixture of [a,b])fixture.extra.api=({user,method,body,respond})=>{
    if(method==='GET')return user.id==='bob-id'&&staleGate ? staleGate.then(()=>respond(response(user))).catch(()=>{}) : respond(response(user));
    if(body.scope!==danmakuScope)return respond({error:'模拟：配对已变化'},409);
    if(body.action==='removePermanent'){
      if(!permanent||permanent.owner!==user.id||permanent.id!==body.id)
        return respond({error:'模拟：只能撤下自己的永久弹幕'},409);
      permanent=null;
      return respond(response(user));
    }
    if(body.permanent&&(permanent?.owner!==user.id||body.replaceId!==permanent?.id)&&permanent)
      return respond({error:'模拟：另一半已有永久弹幕'},409);
    const row={id:'synthetic-row-'+(++seq),owner:user.id,username:user.username,text:body.text,createdAt:now,
      expiresAt:body.permanent?null:now+ttl};
    if(body.permanent)permanent=row;
    else rows.push(row);
    return respond(response(user),201);
  };
  const composer=page=>({
    dialog:page.locator('#heroDanmakuDialog'),text:page.locator('#heroDanmakuText'),
    send:page.locator('#heroDanmakuSend'),toggle:page.locator('#heroDanmakuPermanent'),
    remove:page.locator('#heroDanmakuRemovePermanent'),slot:page.locator('#heroDanmakuPermanentText')
  });
  const alice=composer(a.page),bob=composer(b.page);
  const enter=async (controls,text,forever=false)=>{
    await controls.text.fill(text);
    if(forever&&!await controls.toggle.isChecked())await controls.toggle.check();
    await controls.send.press('Enter');
  };
  const posts=fixture=>fixture.logs.filter(e=>e.path==='/api/danmaku'&&e.method==='POST').map(e=>e.body);
  try {
    for(const f of [a,b]) {
      await openApp(f.page);
      await f.page.locator('#heroDanmaku').press('Enter');
      await f.page.waitForFunction(()=>!document.querySelector('#heroDanmakuSend')?.disabled);
    }
    assert.ok(!await alice.toggle.isChecked(),'Permanent mode must always be explicit');
    await enter(alice,'默认短暂合成弹幕');
    await a.page.waitForFunction(()=>document.querySelector('#heroDanmakuRecent')?.textContent.includes('默认短暂合成弹幕'));
    assert.equal(rows[0].expiresAt,now+ttl);
    assert.equal(permanent,null);
    assert.notEqual(posts(a)[0].permanent,true,'Default send must not reserve the permanent slot');

    staleGate=new Promise(resolve=>{releaseStale=resolve});
    await enter(alice,'女方的合成永久弹幕',true);
    await a.page.waitForFunction(()=>document.querySelector('#heroDanmakuPermanentText')?.textContent.includes('女方的合成永久弹幕'));
    assert.deepEqual(posts(a).at(-1),{scope:danmakuScope,text:'女方的合成永久弹幕',permanent:true});
    assert.equal(permanent.expiresAt,null);
    assert.ok(await alice.remove.isVisible(),'Permanent author must be offered the remove action');
    const selfFirst=permanent.id;
    await enter(bob,'不能占用的合成留言',true);
    await b.page.waitForFunction(()=>document.querySelector('#heroDanmakuStatus')?.textContent.includes('另一半已有永久弹幕'));
    assert.equal(permanent.id,selfFirst,'Stale competing requests cannot overwrite another author');
    releaseStale();releaseStale=null;staleGate=null;
    await snapshotRefresh(b.page);
    await b.page.waitForFunction(()=>document.querySelector('#heroDanmakuPermanentText')?.textContent.includes('女方的合成永久弹幕'));
    assert.ok(await bob.toggle.isDisabled()&&await bob.remove.isHidden(),
      'The admin role does not grant editing another member’s permanent status');
    assert.match(await bob.slot.textContent(),/@alice/);

    await enter(alice,'完全替换它的合成文本',true);
    await a.page.waitForFunction(()=>document.querySelector('#heroDanmakuPermanentText')?.textContent.includes('完全替换它的合成文本'));
    assert.deepEqual(posts(a).at(-1),{scope:danmakuScope,text:'完全替换它的合成文本',permanent:true,replaceId:selfFirst});
    assert.notEqual(permanent.id,selfFirst);
    assert.doesNotMatch(await alice.slot.textContent(),/女方的合成永久弹幕/);
    const second=permanent.id;
    await alice.remove.click();
    await a.page.locator('#siteConfirmAccept').click();
    await a.page.waitForFunction(()=>!document.querySelector('#heroDanmakuPermanentText')?.textContent.includes('完全替换它的合成文本'));
    assert.deepEqual(posts(a).at(-1),{scope:danmakuScope,action:'removePermanent',id:second});
    assert.equal(permanent,null);
    await snapshotRefresh(b.page);
    await b.page.waitForFunction(()=>!document.querySelector('#heroDanmakuPermanent')?.disabled);
    await enter(bob,'撤下后男方可主动设置',true);
    await b.page.waitForFunction(()=>document.querySelector('#heroDanmakuPermanentText')?.textContent.includes('撤下后男方可主动设置'));
    assert.equal(permanent.owner,'bob-id');
    console.log('PASS composer: normal 2h default, explicit one permanent slot, author-only replace and remove, stale partner blocked even if admin');
  } finally {if(releaseStale)releaseStale();await a.finish();await b.finish();shared.storage.close();}
}




async function assertAvatarDisclosureWithoutArrow(page){
  const toggle=page.locator('#accountIdentityToggle');
  const cue=()=>toggle.evaluate(el=>{
    const after=getComputedStyle(el,'::after');
    const css=getComputedStyle(el),native=getComputedStyle(el,'::-webkit-details-marker');
    return {isDrawn:after.display!=='none'&&after.content!=='none'&&after.content!=='normal',
      nativeMarker:css.display==='list-item'&&css.listStyleType!=='none'&&native.display!=='none'};
  });
  assert.deepEqual(await cue(),{isDrawn:false,nativeMarker:false},
    'Remove the visual arrow, including the browser fallback, but keep the disclosure control');
  await showIdentityMenu(page,'keyboard');
  await page.locator('#profileEntry').waitFor();
  assert.deepEqual(await cue(),{isDrawn:false,nativeMarker:false},'Do not revive the arrow when the dropdown is open');
  await clearIdentityMenu(page);
}

async function assertPairBond(page,paired) {
  const mark=page.locator('#spacePairBond');
  if(!paired){
    await mark.waitFor({state:'hidden'});
    assert.equal(await mark.count(),1);
    assert.ok(await mark.evaluate(el=>el.hasAttribute('hidden')),
      'Do not show a false relationship symbol for an unassociated account');
    return;
  }
  await mark.waitFor();
  const b=await mark.evaluate(el=>{
    const svg=el.querySelector(':scope > svg[data-pair-heartbeat]');
    const track=svg?.querySelector(':scope > path[data-pair-heartbeat-track]');
    const ends=[...(svg?.querySelectorAll(':scope > circle[data-pair-heartbeat-endpoint]')||[])];
    const trackLength=track?.getTotalLength()||0, trackStyle=track&&getComputedStyle(track);
    const point=q=>{const p=track?.getPointAtLength(q);return p&&{x:p.x,y:p.y};};
    const start=point(0),last=point(trackLength),bounds=el.getBoundingClientRect();
    const self=document.querySelector('#accountIdentityToggle').getBoundingClientRect();
    const partner=document.querySelector('#partnerIdentity').getBoundingClientRect();
    const x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2,hit=document.elementFromPoint(x,y);
    return {mark:bounds.toJSON(),self:self.toJSON(),partner:partner.toJSON(),
      aria:el.getAttribute('aria-hidden'),tab:el.tabIndex,events:getComputedStyle(el).pointerEvents,
      focusable:el.querySelectorAll('a[href],button,input,select,[tabindex]:not([tabindex="-1"])').length,
      heartbeat:{bounds:svg?.getBoundingClientRect().toJSON(),length:trackLength,rise:track?.getBBox().height,
        start,last,stroke:trackStyle?.stroke,strokeWidth:parseFloat(trackStyle?.strokeWidth),opacity:parseFloat(trackStyle?.strokeOpacity),
        ends:ends.map(dot=>({x:dot.cx.baseVal.value,y:dot.cy.baseVal.value,r:dot.r.baseVal.value}))},
      x,y,hitControl:hit?.closest('button,a,summary')?.id??null};
  });
  const beat=b.heartbeat;
  assert.ok(beat.bounds?.width>0&&beat.bounds.height>0&&beat.bounds.left>=b.mark.left-1&&beat.bounds.right<=b.mark.right+1,
    'The heartbeat occupies the original visible connector slot');
  assert.ok(beat.length>0&&beat.rise>0&&beat.stroke!=='none'&&beat.strokeWidth>0&&beat.opacity>0,
    'Render a visible heartbeat stroke with nonzero path length and rise');
  assert.equal(beat.ends.length,2,'Use two static endpoints, not animated particles');
  assert.ok(beat.start.x<beat.last.x&&beat.ends.every((dot,i)=>{
    const point=i===0?beat.start:beat.last;
    return dot.r>0&&Math.hypot(dot.x-point.x,dot.y-point.y)<.5;
  }),'The endpoints align with the drawn path from the current user to the partner');
  assert.equal(b.aria,'true');
  assert.equal(b.tab,-1);
  assert.equal(b.focusable,0);
  assert.equal(b.events,'none');
  assert.equal(b.hitControl,null,'The decoration is not covering a hidden hit target');
  assert.ok(b.self.right<=b.mark.left+1 && b.mark.right<=b.partner.left+1 &&
    b.y>=Math.max(b.self.top,b.partner.top)-1&&b.y<=Math.min(b.self.bottom,b.partner.bottom)+1,
    'Place the quiet connecting mark between the two reachable cards: '+JSON.stringify(b));
  return {x:b.x,y:b.y};
}


async function assertMirroredCards(page,self,peer){
  const header=page.locator('#spaceHeader'),card=header.locator('#partnerIdentity');
  await card.waitFor();
  await page.waitForFunction(()=>['#accountAvatar','#accountPeerAvatar'].every(id=>document.querySelector(id)?.naturalWidth===32));
  assert.equal(await header.locator('#accountNickname').textContent(),self.displayName);
  assert.equal(await card.locator('#accountPeerName').textContent(),peer.displayName);
  const readable=selector=>header.locator(selector).evaluate(el=>[el.textContent,el.title,el.getAttribute('aria-label')].join(' '));
  assert.match(await readable('#accountGender'),self.gender==='female'?/女|♀/:/男|♂/);
  assert.ok(await card.locator('#accountPeerGender').isVisible());
  assert.equal(await card.locator('#accountPeerGender use').getAttribute('href'),'#site-'+peer.gender);
  assert.match(await card.getAttribute('aria-label'),peer.gender==='female'?/女/:/男/,
    'The card announces the gender once; its visible SVG is decorative');
  assert.ok((await card.locator('#accountPeerAvatar').getAttribute('src')).includes('/api/profile/avatar/'+peer.id));
  const bounds=await header.evaluate(el=>{
    const box=s=>el.querySelector(s)?.getBoundingClientRect().toJSON(),style=s=>getComputedStyle(el.querySelector(s));
    const session=box('#spaceSession');
    return {bar:box('.space-bar'),self:box('#accountIdentityToggle'),peer:box('#partnerIdentity'),
      selfFace:box('#accountAvatar'),peerFace:box('#accountPeerAvatar'),selfName:box('#accountNickname'),
      peerName:box('#accountPeerName'),nav:box('.space-nav'),session,view:innerWidth,
      selfRadius:style('#accountAvatar').borderRadius,peerRadius:style('.peer-avatar').borderRadius,
      faceFrames:['.identity-avatar','.peer-avatar'].map(s=>{
        const css=style(s);return [css.borderWidth,css.padding,css.boxShadow,css.overflow];
      })};
  });
  assert.ok(bounds.selfFace.x<bounds.selfName.x&&bounds.peerFace.x>bounds.peerName.x,
    'Keep current user left of their copy, and opposite avatar right of their copy: '+JSON.stringify(bounds));
  assert.ok(Math.abs(bounds.selfFace.width-bounds.peerFace.width)<=4,'Two avatars should have the same visual weight');
  assert.ok(parseFloat(bounds.peerRadius)>=40,'The partner avatar should be rounded like the current one');
  assert.deepEqual(bounds.faceFrames,[['0px','0px','none','hidden'],['0px','0px','none','hidden']],
    'Both portrait crops meet their round edge without an external frame');
  assert.ok(bounds.peer.height>=44&&bounds.peer.width>=44,'Partner card remains an accessible pointer target');
  for(const name of ['self','peer','nav','session']){
    const box=bounds[name];
    assert.ok(box.width>0&&box.left>=-1&&box.right<=bounds.view+1,
      name+' must fit viewport: '+JSON.stringify(bounds));
  }
  function overlap(a,b){
    return Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2;
  }
  for(const [a,b] of [['self','peer'],['self','nav'],['peer','nav'],['peer','session'],['session','nav']]){
    assert.ok(!overlap(bounds[a],bounds[b]),a+' and '+b+' must remain independently clickable');
  }
  if(bounds.view>950){
    assert.ok(bounds.self.left<bounds.peer.left&&bounds.peer.left<bounds.nav.left,
      'Desktop groups self and mirrored partner in the left slot before the nav');
    assert.ok(bounds.session.left>=bounds.peer.right-2&&bounds.bar.right-bounds.session.right<35,
      'The session actions sit at the far right, not inside an avatar card');
  }
  assert.equal(await header.locator('#spaceSession #logout').count(),1);
  assert.ok(await header.locator('#spaceSession #logout svg[aria-hidden=true]').isVisible());
}


async function observeAnchoredNudge(page,mode='still') {
  const note=page.locator('#pairNudgeToast');
  await note.waitFor();
  const report=await note.evaluate(async (el,mode)=>{
    const header=document.querySelector('#spaceHeader'),target=document.querySelector('#partnerIdentity');
    const initial=getComputedStyle(el);
    const read=()=>{
      const rect=el.getBoundingClientRect(),st=getComputedStyle(el);
      const matrix=st.transform==='none'?new DOMMatrix():new DOMMatrix(st.transform);
      return {left:rect.left,top:rect.top,right:rect.right,cx:(rect.left+rect.right)/2,w:rect.width,
        y:matrix.m42,scale:matrix.m11,opacity:+st.opacity};
    };
    const animation=el.getAnimations().find(a=>a.effect?.target===el);
    const points=[];
    if(mode==='motion'&&animation){
      const {duration,delay}=animation.effect.getTiming(),old=animation.currentTime;
      animation.pause();await animation.ready;
      for(const q of [0,.12,.40,.96]){
        animation.currentTime=delay+q*duration;
        await new Promise(requestAnimationFrame);
        points.push(read());
      }
      animation.currentTime=old;
      animation.play();
    }else{
      points.push(read());
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      points.push(read());
    }
    const a=target.getBoundingClientRect();
    return {points,name:initial.animationName,background:initial.backgroundColor,shadow:initial.boxShadow,
      border:parseFloat(initial.borderTopWidth),pointer:initial.pointerEvents,
      headerBottom:header.getBoundingClientRect().bottom,viewport:innerWidth,anchor:(a.left+a.right)/2,
      dialogOpen:!!document.querySelector('dialog[open]'),hidden:el.getAttribute('aria-hidden')};
  },mode);
  assert.ok(report.background==='transparent'||report.background==='rgba(0, 0, 0, 0)',
    'The feedback must be floating text, not a panel: '+JSON.stringify(report));
  assert.equal(report.shadow,'none');
  assert.equal(report.border,0);
  assert.equal(report.pointer,'none');
  assert.equal(report.hidden,'true','The aria-live announcement separately exposes the text once');
  assert.equal(report.dialogOpen,false,'An ephemeral poke must not open a modal');
  for(const point of report.points){
    const min=point.w/2+12,max=report.viewport-point.w/2-12;
    const ideal=Math.min(Math.max(report.anchor,min),max);
    assert.ok(Math.abs(point.cx-ideal)<12&&point.left>=-1&&point.right<=report.viewport+1,
      'Feedback should track the partner card’s midpoint, clamped only at the viewport: '+JSON.stringify(report));
    assert.ok(point.top>=report.headerBottom-1,
      'Feedback must not float across the dashboard’s navigation row: '+JSON.stringify(report));
  }
  if(mode==='motion'){
    assert.ok(report.name==='space-nudge-float'&&report.points.length===4,'Normal motion uses the new sampled nudge animation');
    const [early,pop,middle,late]=report.points;
    assert.ok(early.top-pop.top>4&&middle.top-pop.top>2&&late.opacity<pop.opacity-.25,
      'The real text should rise on entry, settle and then fade away: '+JSON.stringify(report));
  }else if(mode==='reduce'){
    assert.ok(['none','space-nudge-settle'].includes(report.name)&&report.points.every(p=>Math.abs(p.y)<.1&&Math.abs(p.scale-1)<.02),
      'Reduced motion retains the same placement without lifting or scaling: '+JSON.stringify(report));
  }
  return report;
}



async function observeLocalPoke(page, count, feedback, point=null, checkAnimation=false){
  const panel=page.locator('#pairPokeFloat');
  await panel.filter({hasText:'@bob +'+count+'次'}).waitFor();
  assert.equal(await page.locator('#pairPokeFloatText').textContent(),'@bob +'+count+'次');
  if(feedback)await page.waitForFunction(feedback=>document.querySelector('#pairPokeFloat')?.dataset.feedback===feedback,feedback);
  const subline=page.locator('#pairPokeFloatState');
  if(feedback==='failed'){
    assert.ok(await subline.isVisible());
    assert.match(await subline.textContent(),/这次没有发出/);
  }else{
    assert.ok(await subline.isHidden(),'Checking, normal, and duplicate clicks display just the primary line');
    assert.equal((await subline.textContent()).trim(),'','No leftover pending copy in normal feedback');
  }
  const geometry=await panel.evaluate(async(el,sample)=>{
    const card=document.querySelector('#partnerIdentity').getBoundingClientRect();
    const header=document.querySelector('#spaceHeader').getBoundingClientRect();
    const style=getComputedStyle(el),width=el.offsetWidth;
    const actual={x:header.left+parseFloat(el.style.getPropertyValue('--poke-x')),
      y:header.top+parseFloat(el.style.getPropertyValue('--poke-y'))};
    const clock=el.getAnimations().find(a=>a.effect?.target===el);
    const frames=[];
    if(sample&&clock){
      const {duration}=clock.effect.getTiming(),saved=clock.currentTime;
      clock.pause();await clock.ready;
      for(const q of [0,.16,.97]){
        clock.currentTime=duration*q;
        await new Promise(requestAnimationFrame);
        const box=el.getBoundingClientRect();
        frames.push({y:box.top,opacity:+getComputedStyle(el).opacity});
      }
      clock.currentTime=saved;clock.play();
    }
    return {actual,card:card.toJSON(),header:header.toJSON(),width,vp:innerWidth,
      pointer:style.pointerEvents,background:style.backgroundColor,frames};
  },checkAnimation);
  const ideal=point?.x??(geometry.card.left+geometry.card.width/2),sign=count%2?1:-1,half=geometry.width/2;
  const clamped=Math.max(half+12,Math.min(geometry.vp-half-12,ideal+sign*7));
  assert.ok(Math.abs(geometry.actual.x-clamped)<=2,'Follow the actual mouse origin or keyboard card center: '+JSON.stringify(geometry));
  assert.ok(Number.isFinite(geometry.actual.y)&&geometry.actual.y>=geometry.header.top);
  assert.equal(geometry.pointer,'none');
  assert.ok(['transparent','rgba(0, 0, 0, 0)'].includes(geometry.background));
  if(checkAnimation)assert.ok(geometry.frames.length===3&&geometry.frames[2].y<geometry.frames[0].y-5&&
    geometry.frames[2].opacity<.25,'Actual WAAPI geometry lifts and fades: '+JSON.stringify(geometry));
  return geometry.actual;
}


async function checkPartnerHeaderPoke(browser) {
  const stamp=Date.now();
  let backendClock=stamp;
  const shared=pairFixture(true,{clock:()=>backendClock});
  const a=await setup(browser,1200,true,{shared,actor:'alice-id',avatar:true,peerAvatar:true,reduced:false,role:'member'});
  const b=await setup(browser,390,true,{shared,actor:'bob-id',avatar:true,peerAvatar:true,reduced:true,role:'admin'});
  const note=f=>f.page.locator('#pairNudgeToast');
  const card=f=>f.page.locator('#partnerIdentity');
  const pokeCalls=(f,action)=>f.logs.filter(r=>r.path==='/api/together'&&r.body?.action===action).map(r=>r.body);
  const paired=()=>shared.together('alice-id').pair;
  const photos=Array.from({length:5},(_,i)=>({id:'fixture-poke-photo-'+i,name:'合成相册图 '+(i+1),
    mime:'image/png',createdAt:new Date(Date.UTC(2026,3,20-i)).toISOString()}));
  for(const f of [a,b]){
    f.extra.photos=photos.slice();
    mockDanmaku(f,true,false);
    await f.page.clock.install({time:new Date(stamp)});
  }
  let release,releaseTake;
  try{
    await openApp(a.page);
    await assertMirroredCards(a.page,a.user,b.user);
    const center=await assertPairBond(a.page,true);
    await a.page.mouse.click(center.x,center.y);
    assert.deepEqual(pokeCalls(a,'poke'),[],'Only the other person card can send a poke; the paired-heart decoration never does');
    await assertAvatarDisclosureWithoutArrow(a.page);
    assert.ok(await a.page.locator('#spaceSession #adminLink').isHidden(),'A partner’s administrator role cannot surface my admin link');
    assert.doesNotMatch((await a.page.locator('#accountPeerOnline').textContent()).trim(),/^(?:当前)?(?:在线|离线|不在线)$/,
      'A mirrored card does not reveal presence until both people consent');
    assert.ok(await a.page.locator('#profileEntry').isHidden(),'Own profile remains in the own-card disclosure');

    assert.equal(await a.page.locator('#heroAlbum,.relationship-foot').count(),0,
      'Remove the entire redundant row, not a hidden duplicate link');
    await a.page.locator('.space-nav a[href="#memories"]').press('Enter');
    await a.page.waitForURL(url=>url.hash==='#memories');
    const book=a.page.locator('#albumBook'),pageStatus=a.page.locator('#albumPageStatus');
    assert.equal(await a.page.locator('#albumVolume').getAttribute('data-book-shape'),'closed');
    await a.page.locator('.album-open').press('Enter');
    await a.page.locator('#albumVolume[data-book-shape="open"]:not([aria-busy])').waitFor();
    await book.press('ArrowRight');
    await pageStatus.filter({hasText:'3–4 / 5'}).waitFor();
    const prior=await pageStatus.textContent();


    a.extra.holdPoke=new Promise(resolve=>{release=resolve});
    const first=await card(a).boundingBox();
    const p1={x:Math.round(first.x+first.width*.27),y:Math.round(first.y+first.height*.62)};
    const p2={x:Math.round(first.x+first.width*.72),y:Math.round(first.y+first.height*.62)};
    await a.page.mouse.click(p1.x,p1.y);
    const firstFloat=await observeLocalPoke(a.page,1,'checking',p1);
    for(let i=0;i<40&&!pokeCalls(a,'poke').length;i++)await new Promise(resolve=>setTimeout(resolve,25));
    assert.deepEqual(pokeCalls(a,'poke'),[{pair:paired(),action:'poke'}],
      'Derive the recipient from the pair and never trust a client-supplied username');
    await a.page.mouse.click(p2.x,p2.y);
    const secondFloat=await observeLocalPoke(a.page,2,'checking',p2);
    assert.ok(secondFloat.x>firstFloat.x+10,'The floating count follows the actual new click');
    await card(a).press('Enter');
    await observeLocalPoke(a.page,3,'checking',null,true);
    assert.equal((await a.page.locator('#pairPokeAnnouncement').textContent()).trim(),'','Do not announce each individual click');
    assert.equal(pokeCalls(a,'poke').length,1,'One pending streak performs at most one POST');
    assert.equal(shared.together('bob-id').poke?.incoming,null);
    release();release=null;a.extra.holdPoke=null;
    await observeLocalPoke(a.page,3,'sent');
    assert.ok(await card(a).evaluate(el=>el===document.activeElement),'Local count feedback never moves keyboard focus');
    assert.equal(new URL(a.page.url()).hash,'#memories');
    assert.equal(await pageStatus.textContent(),prior);
    const incoming=shared.together('bob-id').poke?.incoming;
    assert.equal(typeof incoming,'string','The other client gets only one stored notice');
    assert.equal(pokeCalls(a,'takePoke').length,0);
    await a.page.clock.fastForward(2_200);
    await a.page.locator('#pairPokeFloat').waitFor({state:'hidden'});
    assert.equal((await a.page.locator('#pairPokeAnnouncement').textContent()).trim(),'@bob +3次','One live summary after the click streak quiets');

    const beforeRepeat=pokeCalls(a,'poke').length;
    await card(a).press('Enter');
    await observeLocalPoke(a.page,1,'pending');
    assert.equal((await a.page.locator('#pairPokeAnnouncement').textContent()).trim(),'');
    assert.equal(shared.together('bob-id').poke?.incoming,incoming);
    assert.equal(pokeCalls(a,'poke').length,beforeRepeat,'A still-pending notice cannot add a second POST or a second row');
    assert.ok(await note(a).isHidden(),'Sender does not use the receiver toast anymore');


    b.extra.holdTakePoke=new Promise(resolve=>{releaseTake=resolve});
    const response=await b.page.goto(origin+'/#memories');
    assert.equal(response.status(),200);
    await b.page.locator('#app').waitFor();
    await assertMirroredCards(b.page,b.user,a.user);
    await assertPairBond(b.page,true);
    await assertAvatarDisclosureWithoutArrow(b.page);
    assert.ok(await b.page.locator('#spaceSession #adminLink').isVisible());
    assert.equal(await b.page.locator('#spaceSession #adminLink').getAttribute('href'),'/admin');
    assert.ok(await b.page.locator('#spaceSession #adminLink svg[aria-hidden=true]').isVisible());
    for(let i=0;i<45&&!pokeCalls(b,'takePoke').length;i++)await new Promise(resolve=>setTimeout(resolve,25));
    assert.equal(pokeCalls(b,'takePoke').length,1,'The pending claim starts without navigating');
    const claimed=b.page.waitForResponse(r=>{
      const req=r.request();
      return new URL(r.url()).pathname==='/api/together'&&req.method()==='POST'&&req.postDataJSON()?.action==='takePoke';
    });
    await showIdentityMenu(b.page);
    releaseTake();releaseTake=null;b.extra.holdTakePoke=null;
    await claimed;
    await b.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.ok(await note(b).isHidden(),'An already-open avatar disclosure must not be covered by any queued feedback');
    assert.equal((await b.page.locator('#pairNudgeAnnouncement').textContent()).trim(),'','Do not announce a queued notice before the menu closes');
    await b.page.setViewportSize({width:320,height:820});
    const compose=b.page.locator('#heroDanmaku'),modal=b.page.locator('#heroDanmakuDialog');
    await compose.press('Enter');
    await modal.waitFor();
    await b.page.waitForFunction(()=>!document.querySelector('#accountIdentity').open);
    assert.ok(await note(b).isHidden(),'The same pending notice still waits while an ordinary dialog is open');
    assert.ok(await modal.locator('#heroDanmakuText').evaluate(el=>el===document.activeElement));
    await b.page.keyboard.press('Escape');
    await modal.waitFor({state:'hidden'});
    await note(b).filter({hasText:/@alice\s*@\s*了你/}).waitFor();
    assert.match(await b.page.locator('#pairNudgeAnnouncement[role=status]').textContent(),/@alice\s*@\s*了你/);
    await observeAnchoredNudge(b.page,'reduce');
    assert.ok(await b.page.locator('#pairPokeFloat').isHidden(),'A recipient sees the original single line and never sees the sender click count.');
    assert.ok(await compose.evaluate(el=>el===document.activeElement),
      'A queued receive notice must preserve the dialog trigger focus restored by Escape');
    assert.deepEqual(pokeCalls(b,'takePoke'),[{pair:paired(),action:'takePoke',id:incoming}],
      'On the next visible login the recipient claims only the queued event by ID');
    assert.equal(shared.together('bob-id').poke?.incoming,null);
    assert.equal(new URL(b.page.url()).hash,'#memories');
    assert.equal(await b.page.locator('#albumVolume').getAttribute('data-book-shape'),'closed',
      'A queued notice does not open or turn an album reached through an existing deep link');
    await b.page.clock.fastForward(2_600);
    await note(b).waitFor({state:'hidden'});
    const sync=b.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/together' && r.ok());
    await b.page.reload();
    await sync;
    await b.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(new URL(b.page.url()).hash,'#memories');
    assert.ok(await note(b).isHidden(),'Reload may not replay an already-claimed notice');
    assert.equal(pokeCalls(b,'takePoke').length,1);
    await b.page.setViewportSize({width:320,height:820});
    await assertMirroredCards(b.page,b.user,a.user);
    await assertPairBond(b.page,true);
    await assertAvatarDisclosureWithoutArrow(b.page);


    backendClock+=31_000;
    await a.page.clock.fastForward(31_000);
    const noPending=a.page.waitForResponse(async response=>{
      if(new URL(response.url()).pathname!=='/api/together'||response.request().method()!=='GET'||!response.ok())return false;
      const snapshot=await response.json();
      return snapshot.poke?.pending===false&&snapshot.poke.retryAt===null;
    });
    await snapshotRefresh(a.page);
    await noPending;
    await a.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    a.fail('/api/together','POST',503,'合成：这次请求没送到');
    await card(a).press('Enter');
    await observeLocalPoke(a.page,1,'failed');
    assert.equal(shared.together('bob-id').poke?.incoming,null,'A true failure must not create a receiver notice');


    const withPresence=(actor,action,fields={})=>shared.together(actor,{pair:paired(),action,...fields});
    withPresence('alice-id','presence',{on:true});
    const oneSided=a.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/together' && r.ok());
    await snapshotRefresh(a.page);
    await oneSided;
    await a.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.doesNotMatch((await a.page.locator('#accountPeerOnline').textContent()).trim(),/^(?:当前)?(?:在线|离线|不在线)$/,
      'One-sided permission still does not expose the peer online state');
    withPresence('bob-id','presence',{on:true});
    withPresence('bob-id','pulse');
    await snapshotRefresh(a.page);
    await waitHeaderText(a.page,'#accountPeerOnline',/^(?:当前)?在线$/);
    assert.equal(await pageStatus.textContent(),prior);

    await navigateProfile(a.page);
    assert.ok(await a.page.locator('#profileDisplayName').isVisible());
    assert.equal(await a.page.locator('#accountIdentity').evaluate(el=>el.open),false);
    console.log('PASS mouse and keyboard count streak, main-line-only repeat, genuine failure, one receiver notice and stable navigation');
  }finally{if(release)release();if(releaseTake)releaseTake();await a.finish();await b.finish();shared.storage.close();}
}


async function checkAdminIdentity(browser,width) {
  const f=await setup(browser,width,false,{role:'admin',avatar:false});
  mockDanmaku(f,false,false);
  try{
    await openApp(f.page);
    const topAdmin=f.page.locator('#spaceSession #adminLink');
    await topAdmin.waitFor();
    assert.ok(await topAdmin.locator('svg[aria-hidden=true]').isVisible());
    assert.ok(await f.page.locator('#partnerIdentity').isHidden(),'Unassociated accounts have no partner card');
    await assertPairBond(f.page,false);
    await assertAvatarDisclosureWithoutArrow(f.page);
    const panel=await showIdentityMenu(f.page);
    await menuGeometry(f.page);
    assert.equal(await panel.locator('#adminLink,#logout').count(),0,'Session actions should not duplicate inside the dropdown');
    assert.equal(await topAdmin.getAttribute('href'),'/admin');
    assert.ok(await panel.locator('#accountMoodShare').isDisabled(),'Unpaired can keep only private moods');
    await assertMoodPanelFrame(f.page);
    await recordMood(f.page,'study');
    await waitHeaderText(f.page,'#accountMoodStatus',/已保存/);
    await waitMoodShare(f.page,false,true);
    assert.ok(await f.page.locator('#accountAvatar').isHidden(),'Unset avatar uses a framed fallback');
    assert.ok((await f.page.locator('#accountNickname').textContent()).includes(f.user.displayName));
    await topAdmin.press('Enter');
    await f.page.waitForURL(origin+'/admin');
    assert.equal(await f.page.title(),'合成后台终点');
    console.log('PASS avatar admin link role-gating, admin navigation, unset avatar, unpaired sharing disabled',width);
  } finally {await f.finish();}
}


async function measureScrollRail(target) {
  return target.evaluate(el=>{
    const style=getComputedStyle(el),legacy=getComputedStyle(el,'::-webkit-scrollbar');
    return {width:style.scrollbarWidth,legacy:legacy.display,overflow:style.overflowY,
      height:el.clientHeight,scrollHeight:el.scrollHeight,top:el.scrollTop};
  });
}
async function assertOuterRailHidden(target) {
  await target.waitFor();
  const state=await measureScrollRail(target);
  assert.ok(state.width==='none'||state.legacy==='none',
    'Only the real outer scroll container must hide its track: '+JSON.stringify(state));
  assert.match(state.overflow,/^(auto|scroll)$/,'A visually untracked outer container still scrolls');
}
async function scrollSurface(page,target,gesture='wheel',delta=115) {
  const snapshot=await target.evaluate((el,isTouch)=>{
    const b=el.getBoundingClientRect();
    const style=getComputedStyle(el);
    const safeTop=Math.max(b.top,0),safeBottom=Math.min(b.bottom,innerHeight);
    const x=Math.min(innerWidth-3,b.left+Math.max(10,parseFloat(style.paddingLeft||0)*.55));
    const y=safeTop+(safeBottom-safeTop)*(isTouch ? .8 : .28);
    const hit=document.elementFromPoint(x,y);
    return {x,y,top:safeTop,start:el.scrollTop,can:el.scrollHeight-el.clientHeight,
      hit:hit?.id||hit?.className,inside:el.contains(hit)};
  },gesture==='touch');
  assert.ok(snapshot.inside&&snapshot.can>snapshot.start+4,
    'Pick a painted scrollable viewport, not a child listener or static element: '+JSON.stringify(snapshot));
  if(gesture==='wheel') {
    await page.mouse.move(snapshot.x,snapshot.y);
    await page.mouse.wheel(0,delta);
  } else {
    const cdp=await page.context().newCDPSession(page);
    const n=8,travel=Math.min(delta,snapshot.y-snapshot.top-12);
    const point=y=>({x:snapshot.x,y,id:0,radiusX:3,radiusY:3,force:1});
    try {
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(snapshot.y)]});
      for(let i=1;i<=n;i++){
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(snapshot.y-travel*i/n)]});
        await new Promise(resolve=>setTimeout(resolve,21));
      }
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }finally{await cdp.detach();}
  }
  const handle=await target.elementHandle();
  await page.waitForFunction(({el,start})=>el.scrollTop>start+4,{el:handle,start:snapshot.start});
  await handle.dispose();
}
async function closeScrolledDialog(page,dialog,trigger) {
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.ok(await trigger.evaluate(el=>el===document.activeElement),
    'After Escape, focus returns to the original control');
}

async function checkOuterScrollbars(browser) {
  const shared=pairFixture(true);
  const f=await setup(browser,390,true,{shared,avatar:true,reduced:true,height:410});
  const {page,extra}=f;
  const qaPhoto={id:'fixture-scroll-photo',name:'合成长图滚动说明示例'.repeat(13),mime:'image/png',
    createdAt:new Date().toISOString()};
  extra.photos=[qaPhoto];
  extra.anniversaries=[{id:'fixture-timeline-entry',date:'2026-01-03',title:'合成纪念日记录',note:'只用于入口和表单验证'}];
  for(let i=1;i<=5;i++)shared.together('alice-id',{pair:shared.together('alice-id').pair,
    action:'place',city:'合成城市 '+i,visited:'2026-01-0'+i,note:'只用于横向长图测试'},'place');
  const simulation=mockDanmaku(f,true,true);
  const now=Date.now();
  simulation.messages.push(...Array.from({length:7},(_,i)=>({id:'scroll-note-'+i,username:'bob',
    text:'滚动回归合成内容'.repeat(5)+' '+i,createdAt:now+i,expiresAt:now+7_200_000+i})));
  try{
    await openApp(page);
    const menu=await showIdentityMenu(page,'pointer');
    const outer=menu.locator('.identity-panel'),inner=menu.locator('.identity-mood-groups');
    await assertOuterRailHidden(outer);
    assert.equal((await measureScrollRail(inner)).width,'thin','The mood sublist keeps its actual thin rail');
    await scrollSurface(page,outer);
    await outer.evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));
    await scrollSurface(page,inner,'wheel',77);
    assert.ok(await outer.evaluate(el=>el.scrollTop<2),'Wheel in the mood sublist should not pull its enclosing popup');
    await inner.locator('input[value="study"]').focus();
    assert.ok(await inner.locator('input[value="study"]').evaluate(el=>el===document.activeElement));
    await clearIdentityMenu(page);

    const heroButton=page.locator('#heroDanmaku'),composer=page.locator('#heroDanmakuDialog');
    await heroButton.press('Enter');
    await composer.locator('#heroDanmakuRecent li').first().waitFor();
    await assertOuterRailHidden(composer);
    const text=composer.locator('#heroDanmakuText');
    assert.ok(await text.evaluate(el=>el===document.activeElement));
    await composer.evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));
    await scrollSurface(page,composer);
    await text.fill(Array(12).fill('一行合成样本').join('\n'));
    await text.scrollIntoViewIfNeeded();
    await text.evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));
    assert.notEqual((await measureScrollRail(text)).width,'none','A scrolling textarea keeps its native scrollbar policy');
    const parentBefore=await composer.evaluate(el=>el.scrollTop);
    await scrollSurface(page,text,'wheel',61);
    assert.ok(Math.abs((await composer.evaluate(el=>el.scrollTop))-parentBefore)<2,'Wheel scrolling a textarea stays in the textarea');
    await closeScrolledDialog(page,composer,heroButton);

    const period=page.locator('[data-tool="period"]'),daily=page.locator('#dailyDialog');
    await openDaily(page,'period','.tool-calendar');
    await assertOuterRailHidden(daily);
    await daily.evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));
    await scrollSurface(page,daily,'touch',139);
    await closeScrolledDialog(page,daily,period);
    await openDaily(page,'place','.trail');
    assert.notEqual((await measureScrollRail(daily.locator('.trail'))).width,'none',
      'The inner horizontal travel map is not a hidden-rail modal');
    await closeScrolledDialog(page,daily,page.locator('[data-tool="place"]'));

    await page.setViewportSize({width:390,height:296});
    assert.equal(await page.locator('#heroAlbum,.relationship-foot').count(),0);
    await page.locator('.space-nav a[href="#timeline"]').press('Enter');
    await page.waitForURL(url=>url.hash==='#timeline');
    await page.locator('#timeline').getByText('合成纪念日记录',{exact:true}).waitFor();
    const eventButton=page.locator('#addEvent'),event=page.locator('#eventDialog');
    await eventButton.press('Enter');
    await assertOuterRailHidden(event);
    assert.ok(await event.locator('#eventTitleNew').evaluate(el=>el===document.activeElement));
    await event.evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));
    await scrollSurface(page,event);
    await event.locator('#eventNoteNew').focus();
    assert.ok(await event.locator('#eventNoteNew').evaluate(el=>el===document.activeElement));
    await closeScrolledDialog(page,event,eventButton);

    const gameButton=page.locator('[data-play="match"]'),game=page.locator('#playDialog');
    await gameButton.press('Enter');
    await assertOuterRailHidden(game);
    await closeScrolledDialog(page,game,gameButton);

    await page.locator('.space-nav a[href="#memories"]').press('Enter');
    await page.waitForURL(url=>url.hash==='#memories');
    assert.equal(await page.locator('#albumVolume').getAttribute('data-book-shape'),'closed');
    await page.locator('.album-open').press('Enter');
    await page.locator('#albumVolume[data-book-shape="open"]:not([aria-busy])').waitFor();
    const preview=page.locator('#photos [data-view-photo]').first(),viewer=page.locator('#photoViewer');
    await preview.click();
    await assertOuterRailHidden(viewer);
    await page.waitForFunction(()=>document.querySelector('#viewerImage').naturalWidth===32);
    await viewer.evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));
    await scrollSurface(page,viewer);
    await closeScrolledDialog(page,viewer,preview);

    assert.notEqual((await measureScrollRail(page.locator('#modal'))).width,'none','The unrelated access dialog is not in the large content modal rule');
    await navigateProfile(page);
    await page.locator('#profileGrid').waitFor();
    const document=page.locator('html');
    assert.notEqual((await measureScrollRail(document)).width,'none','Standalone personal profile keeps page scrollbar behavior');
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.mouse.move(320,Math.min(220,(await page.viewportSize()).height-25));
    await page.mouse.wheel(0,142);
    await page.waitForFunction(()=>window.scrollY>20);
    await page.locator('#profileUsername').focus();
    assert.ok(await page.locator('#profileUsername').evaluate(el=>el===window.document.activeElement));
    console.log('PASS hidden native outer rails, own wheel/touch scrolling, real inner rails and focus for avatar, composer, daily tools, event, game, photo and standalone profile; header links still reach the real album and anniversary without the removed row');
  }finally{await f.finish();shared.storage.close();}
}



async function assertSummaryContrast(page) {
  const data=await page.locator('#accountIdentityToggle').evaluate(toggle=>{
    const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d',{willReadFrequently:true});
    const stack=[];
    for(let node=toggle;node;node=node.parentElement)stack.unshift(getComputedStyle(node).backgroundColor);
    const luma=([r,g,b])=>[r,g,b].map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
      .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const rgba=()=>[...ctx.getImageData(0,0,1,1).data];
    const mix=color=>{ctx.fillStyle=color;ctx.fillRect(0,0,1,1);};
    return ['#accountNickname','#accountOnlineText'].map(selector=>{
      ctx.clearRect(0,0,1,1);mix('#fff');stack.forEach(mix);
      const bg=luma(rgba()),style=getComputedStyle(toggle.querySelector(selector));
      mix(style.color);
      const fg=luma(rgba());
      return {selector,color:style.color,ratio:(Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05)};
    });
  });
  assert.ok(data.every(row=>row.ratio>=4.5),'Avatar text must stay readable when hovered: '+JSON.stringify(data));
}
async function waitIdentityPhase(page,phase){
  await page.waitForFunction(phase=>document.querySelector('#accountIdentity .identity-panel')?.dataset.phase===phase,phase);
}
async function assertPanelMotion(page,phase){
  await page.waitForFunction(phase=>{
    const panel=document.querySelector('#accountIdentity .identity-panel');
    return (phase!=='closing'||panel?.dataset.phase==='closing')&&
      panel?.getAnimations().some(animation=>animation.effect?.target===panel&&animation.effect.getTiming().duration>0);
  },phase);
  const panel=page.locator('#accountIdentity .identity-panel');
  const frames=await panel.evaluate(async panel=>{
    const animations=panel.getAnimations().filter(a=>
      a.effect?.target===panel&&Number.isFinite(a.effect.getTiming().duration)&&a.effect.getTiming().duration>0);
    if(!animations.length){
      await new Promise(requestAnimationFrame);
      animations.push(...panel.getAnimations().filter(a=>a.effect?.target===panel&&a.effect.getTiming().duration>0));
    }
    const times=animations.map(a=>a.currentTime);
    for(const animation of animations)animation.pause();
    await Promise.all(animations.map(a=>a.ready));
    const pictures=[];
    for(const fraction of [.11,.8]){
      for(const animation of animations){
        const {delay,duration}=animation.effect.getTiming();
        animation.currentTime=delay+fraction*duration;
      }
      await new Promise(requestAnimationFrame);
      const style=getComputedStyle(panel),box=panel.getBoundingClientRect();
      const matrix=style.transform==='none'?new DOMMatrix():new DOMMatrix(style.transform);
      pictures.push({opacity:+style.opacity,height:box.height,top:box.top,scale:matrix.m22,clip:style.clipPath});
    }
    animations.forEach((animation,i)=>{animation.currentTime=times[i];animation.play();});
    return {duration:animations.map(a=>a.effect.getTiming().duration),pictures};
  });
  assert.ok(frames.duration.length&&frames.duration.every(ms=>ms>=90&&ms<=500),
    'A real short panel transition must exist: '+JSON.stringify(frames));
  const [from,to]=frames.pictures;
  const sign=phase==='opening'?1:-1;
  assert.ok(sign*(to.opacity-from.opacity)>.09,
    'The real opening and closing should be continuous, not a visibility jump: '+JSON.stringify(frames));
  assert.ok(Math.abs(to.height-from.height)>2||Math.abs(to.top-from.top)>1||
    Math.abs(to.scale-from.scale)>.006||from.clip!==to.clip,
    'The panel must extend or contract, rather than just change color: '+JSON.stringify(frames));
}
async function checkAvatarHover(browser){
  for(const width of [1280,390,320]){
    const f=await setup(browser,width,true,{avatar:true,reduced:width===320});
    const {page,logs}=f;
    mockDanmaku(f,true,false);
    const trigger=page.locator('#accountMoodTrigger'), profile=page.locator('#profileEntry');
    const details=page.locator('#accountIdentity'), panel=page.locator('#accountMoodPanel');
    try{
      await openApp(page);
      assert.equal(await profile.getAttribute('href'),'#profile');
      assert.equal(await trigger.getAttribute('aria-expanded'),'false');
      assert.equal(await panel.locator('a[href="#profile"]').count(),0);
      const a=await trigger.boundingBox(), b=await profile.boundingBox();
      assert.ok(a.width>=44&&a.height>=16&&b.width>=44&&b.height>=44&&a.y+a.height/2<b.y+b.height/2);
      assert.ok(await page.evaluate(()=>['#accountMoodTrigger','#profileEntry'].every(selector=>{const el=document.querySelector(selector),r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})));
      assert.ok(await page.evaluate(()=>{const r=document.querySelector('#accountIdentityToggle').getBoundingClientRect(),l=document.querySelector('#profileEntry').getBoundingClientRect();return l.right<=r.right+.5;}),'self label must fit within its painted surface');
      if(process.env.HEADER_QA_DIR){
        await page.screenshot({path:require('node:path').join(process.env.HEADER_QA_DIR,'header-targets-'+width+'.png'),clip:{x:0,y:0,width,height:120}});
      }
      assert.equal(await trigger.evaluate(el=>el.contains(document.getElementById('profileEntry'))),false);
      if(width===1280){
        await trigger.hover();await page.waitForTimeout(175);assert.equal(await details.evaluate(el=>el.open),false);
        await profile.hover();await page.waitForTimeout(175);assert.equal(await details.evaluate(el=>el.open),false);
        await trigger.click();
      }else await trigger.tap();
      await waitIdentityPhase(page,'open');
      assert.equal(await trigger.getAttribute('aria-expanded'),'true');
      assert.equal(new URL(page.url()).hash,'');
      await page.locator('.identity-mood-option[data-mood=happy] input').focus();
      await clearIdentityMenu(page);
      assert.equal(await trigger.getAttribute('aria-expanded'),'false');
      await trigger.press('Enter');
      await waitIdentityPhase(page,'open');
      if(width===1280)await profile.click(); else await profile.tap();
      await page.locator('#profileSummary').waitFor();
      assert.equal(await profile.getAttribute('aria-current'),'page');
      await details.evaluate(el=>el.open) && await panel.waitFor({state:'hidden'});
      assert.equal(await panel.isHidden(),true);
      await page.locator('section#profile a[href="#overview"]').press('Enter');
      await page.locator('#spaceHome').waitFor();
      await page.locator('.space-nav a[href="#memories"]').press('Enter');
      assert.equal(new URL(page.url()).hash,'#memories');
      const peer=page.locator('#partnerIdentity');
      await peer.waitFor();
      const bond=await page.locator('#spacePairBond').boundingBox();
      if(bond&&bond.width>0){
        if(width===1280)await page.mouse.click(bond.x+bond.width/2,bond.y+bond.height/2);
        else await page.touchscreen.tap(bond.x+bond.width/2,bond.y+bond.height/2);
        assert.equal(logs.filter(x=>x.body?.action==='poke').length,0);
        assert.equal(await details.evaluate(el=>el.open),false);
      }
      if(width===1280)await peer.click();else await peer.tap();
      await page.waitForFunction(()=>document.querySelector('#pairPokeFloatText').textContent.includes('+1'));
      assert.ok(logs.some(x=>x.path==='/api/together'&&x.body?.action==='poke'));
      assert.equal(await details.evaluate(el=>el.open),false);
      console.log('PASS dedicated mood badge + profile pill + partner touch: '+width);
    }finally{await f.finish();}
  }
}


async function presenceState(page,who,expected,text){
  const ids=who==='self'?['accountOnline','accountOnlineText']:['accountPeerOnline','accountPeerOnlineText'];
  await page.waitForFunction(({ids,expected,text})=>{
    const row=document.getElementById(ids[0]),label=document.getElementById(ids[1]);
    return row&&label&&row.getAttribute('data-connected')===expected&&label.textContent.trim()===text&&
      row.hidden===(ids[0]==='accountPeerOnline'&&expected===null);
  },{ids,expected,text});
  const row=page.locator('#'+ids[0]),label=page.locator('#'+ids[1]);
  if(who==='peer'){
    const aria=await page.locator('#partnerIdentity').getAttribute('aria-label');
    if(expected===null){
      assert.ok(await row.isHidden());
      assert.doesNotMatch(aria??'',/当前(?:不)?在线|连接中断/,'An unshared peer state is neither rendered nor announced as offline');
      return;
    }
    assert.ok(aria?.includes(text),'Companion card must announce the same permitted state');
  }
  assert.ok(await label.isVisible(),'Presence stays perceivable in words, not only by color');
}

async function readPresencePaint(page,who){
  const selector=who==='self'?'#accountOnlineText':'#accountPeerOnlineText';
  const text=page.locator(selector);
  const specimens=await text.evaluate(node=>{
    const item=(el,type)=>{
      if(!el || getComputedStyle(el).display==='none')return null;
      const box=el.getBoundingClientRect(),style=getComputedStyle(el);
      const x=Math.ceil(box.left+scrollX), y=Math.ceil(box.top+scrollY);
      const w=Math.floor(box.right+scrollX)-x,h=Math.floor(box.bottom+scrollY)-y;
      if(w<2||h<2)return null;
      return {type,clip:{x,y,width:w,height:h},color:style.color,opacity:Number(style.opacity),
        fits:type==='text'?el.scrollWidth<=el.clientWidth+1:true, background:style.backgroundColor};
    };
    return [item(node,'text'),item(node.parentElement.querySelector('svg'),'icon')].filter(Boolean);
  });
  assert.ok(specimens.some(s=>s.type==='text'),'Visible status text should have a measurable painted area');
  const result={};
  for(const shot of specimens){
    assert.ok(shot.fits,who+' presence text is cut off');
    assert.ok(shot.opacity>=.99,who+' '+shot.type+' uses opacity that can wash out its text contrast');
    const layer=shot.type==='text'?text:text.locator('..').locator('svg');
    const rendered=shot.type==='icon'?await page.screenshot({clip:shot.clip,scale:'css'}):null;
    const old=await layer.evaluate(el=>{const before=el.style.visibility;el.style.visibility='hidden';return before;});
    let buf;
    try{buf=await page.screenshot({clip:shot.clip,scale:'css'});}
    finally{await layer.evaluate((el,old)=>{el.style.visibility=old;},old);}
    result[shot.type]=await page.evaluate(async ({png,rendered,color})=>{
      const load=async png=>{
        const photo=new Image();photo.src='data:image/png;base64,'+png;await photo.decode();return photo;
      };
      const photo=await load(png),canvas=document.createElement('canvas');
      canvas.width=photo.width;canvas.height=photo.height;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      const draw=img=>{ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0);
        return ctx.getImageData(0,0,canvas.width,canvas.height).data;};
      const pixels=draw(photo),visible=rendered?draw(await load(rendered)):null;
      ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
      const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;
      const lin=v=>v/255<=.04045?v/255/12.92:((v/255+.055)/1.055)**2.4;
      const lum=(r,g,b)=>.2126*lin(r)+.7152*lin(g)+.0722*lin(b);
      const ratio=(fg,bg)=>(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
      let min=Infinity,bestPixel=1,visiblePixels=0;
      for(let i=0;i<pixels.length;i+=4){
        const x=pixels[i],y=pixels[i+1],z=pixels[i+2],bg=lum(x,y,z),p=a/255;
        const fg=lum(p*r+(1-p)*x,p*g+(1-p)*y,p*b+(1-p)*z);
        min=Math.min(min,ratio(fg,bg));
        if(visible){
          const painted=ratio(lum(visible[i],visible[i+1],visible[i+2]),bg);
          if(painted>=3)visiblePixels++;
          bestPixel=Math.max(bestPixel,painted);
        }
      }
      return {rgb:[r,g,b],contrast:min,...(visible?{visiblePixels,bestPixel}:{})};
    },{png:buf.toString('base64'),rendered:rendered?.toString('base64'),color:shot.color});
  }
  return result;
}


async function inspectCompactPeerMark(page,state){
  const avatar=page.locator('#partnerIdentity .peer-avatar');
  const replica=await avatar.evaluate(el=>{
    const draw=getComputedStyle(el,'::after'),bounds=el.getBoundingClientRect();
    const line=el.closest('#partnerIdentity').querySelector('#accountPeerOnline');
    const real=getComputedStyle(line.querySelector('svg')).display;
    return {real,content:draw.content,color:draw.backgroundColor,
      clip:{x:Math.floor(bounds.right+scrollX)-12,y:Math.floor(bounds.bottom+scrollY)-12,width:12,height:12}};
  });
  if(state===null){
    assert.ok(replica.content==='none'||replica.content==='normal','No badge can reveal an unshared/unknown peer: '+JSON.stringify(replica));
    return;
  }
  assert.equal(replica.real,'none','Compact cards use the avatar marker, not a duplicate inline icon');
  assert.doesNotMatch(replica.content,/^(?:none|normal)$/,'Compact cards need their real status mark');
  const png=await page.screenshot({clip:replica.clip,scale:'css'});
  const hits=await page.evaluate(async ({png,color})=>{
    const photo=new Image();photo.src='data:image/png;base64,'+png;await photo.decode();
    const canvas=document.createElement('canvas');canvas.width=photo.width;canvas.height=photo.height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(photo,0,0);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
    const [r,g,b]=ctx.getImageData(0,0,1,1).data;
    let n=0;
    for(let i=0;i<pixels.length;i+=4){
      if(Math.max(Math.abs(r-pixels[i]),Math.abs(g-pixels[i+1]),Math.abs(b-pixels[i+2]))<=8)n++;
    }
    return {rgb:[r,g,b],count:n};
  },{png:png.toString('base64'),color:replica.color});
  assert.ok(hits.count>=3,'The compact marker must visibly paint inside the avatar corner: '+JSON.stringify({replica,hits}));
  const [r,g,b]=hits.rgb;
  if(state==='true')assert.ok(g-r>=18&&g-b>=12,'The compact online marker must actually paint green');
  else assert.ok(Math.max(r,g,b)-Math.min(r,g,b)<=18,'The compact offline marker must actually paint neutral');
}


async function checkPresencePalette(browser){
  let now=Date.UTC(2026,3,30,10);
  const shared=pairFixture(true,{clock:()=>now});
  const a=await setup(browser,1200,true,{shared,actor:'alice-id',avatar:true,peerAvatar:true});
  const b=await setup(browser,390,true,{shared,actor:'bob-id',avatar:true,peerAvatar:true,reduced:true});
  for(const f of [a,b]){
    mockDanmaku(f,true,false);
    f.extra.freezePulse=true;
  }
  let release;
  a.extra.holdTogether=new Promise(done=>{release=done;});
  const pair=shared.together('alice-id').pair;
  const set=(who,action,fields={})=>shared.together(who,{pair,action,...fields});
  const sync=async(f,match)=>{
    const response=f.page.waitForResponse(async r=>{
      if(!r.ok()||new URL(r.url()).pathname!=='/api/together')return false;
      return match(await r.json());
    });
    await snapshotRefresh(f.page);
    await response;
    await f.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
  const palettes=[];
  const observe=async(f,who,value,text,theme)=>{
    await presenceState(f.page,who,value,text);
    const paint=await readPresencePaint(f.page,who);
    const diagnostic=JSON.stringify({width:f.page.viewportSize().width,who,value,theme,paint});
    assert.ok(paint.text.contrast>=4.5,'Status small text requires 4.5:1 on its actual backdrop: '+diagnostic);
    if(paint.icon&&value!==null){
      const [r,g,b]=paint.icon.rgb;
      if(value==='true')assert.ok(g-r>=18&&g-b>=12,'Online glyph must be green: '+diagnostic);
      else assert.ok(Math.max(r,g,b)-Math.min(r,g,b)<=18,'Offline glyph must be a dark neutral, not green: '+diagnostic);
      assert.ok(paint.icon.visiblePixels>=3,'The rendered glyph (including its outline) needs visible 3:1 contrast: '+diagnostic);
    }
    palettes.push({width:f.page.viewportSize().width,who,value,theme,paint});
    return paint;
  };
  const offline=on=>a.page.context().setOffline(on);
  try{
    await Promise.all([openApp(a.page),openApp(b.page)]);
    const neutral=await observe(a,'self',null,'已登录',null);
    await presenceState(b.page,'self','true','当前在线');
    await presenceState(b.page,'peer',null,'');
    release();release=null;delete a.extra.holdTogether;
    await presenceState(a.page,'self','true','当前在线');
    await presenceState(a.page,'peer',null,'');
    set('alice-id','presence',{on:true});
    await Promise.all([sync(a,state=>state.enabled&&!state.mutual),sync(b,state=>state.otherEnabled&&!state.mutual)]);
    for(const f of [a,b])await presenceState(f.page,'peer',null,'');

    set('bob-id','presence',{on:true});
    set('alice-id','pulse');set('bob-id','pulse');
    await Promise.all([sync(a,state=>state.mutual&&state.partnerOnline),sync(b,state=>state.mutual&&state.partnerOnline)]);
    for(const theme of [null,'happy','late']){
      if(theme)for(const f of [a,b])set(f.user.id,'mood',{value:theme});
      await Promise.all([sync(a,s=>s.mutual&&s.partnerOnline&&s.mood?.value===theme),
        sync(b,s=>s.mutual&&s.partnerOnline&&s.mood?.value===theme)]);
      for(const f of [a,b]){
        await assertNavTheme(f.page,theme);
        await observe(f,'self','true','当前在线',theme);
        await observe(f,'peer','true','当前在线',theme);
      }
      // Use the browser's actual offline state for self, but let the remote peer
      // become offline only when its real 65 s server heartbeat expires.
      await offline(true);
      await observe(a,'self','false','连接中断',theme);
      now+=65001;
      set('bob-id','pulse');
      await sync(b,state=>state.mutual&&!state.partnerOnline);
      await observe(b,'peer','false','当前不在线',theme);
      await offline(false);
      await b.page.context().setOffline(true);
      await observe(b,'self','false','连接中断',theme);
      await presenceState(a.page,'self','true','当前在线');
      now+=65001;
      set('alice-id','pulse');
      await sync(a,state=>state.mutual&&!state.partnerOnline);
      await observe(a,'peer','false','当前不在线',theme);
      await b.page.context().setOffline(false);
      set('bob-id','pulse');
      await Promise.all([sync(a,s=>s.mutual&&s.partnerOnline),sync(b,s=>s.mutual&&s.partnerOnline)]);
    }

    for(const row of palettes.filter(r=>r.value==='true')){
      const matching=palettes.find(r=>r.width===row.width&&r.who===row.who&&r.theme===row.theme&&r.value==='false');
      assert.ok(matching,'Every online swatch needs its offline comparison');
      assert.notDeepEqual(row.paint.text.rgb,matching.paint.text.rgb,'The status text paints differently for online and offline');
      if(row.paint.icon&&matching.paint.icon)
        assert.notDeepEqual(row.paint.icon.rgb,matching.paint.icon.rgb,'The status glyph paints differently for online and offline');
    }
    const ownOnline=palettes.find(r=>r.width===1200&&r.who==='self'&&r.value==='true'&&!r.theme);
    assert.notDeepEqual(neutral.text.rgb,ownOnline.paint.text.rgb,'Awaiting a snapshot must not falsely look online');
    await a.page.setViewportSize({width:1040,height:900});
    await b.page.setViewportSize({width:320,height:820});
    for(const f of [a,b]){
      await observe(f,'peer','true','当前在线','late');
      await inspectCompactPeerMark(f.page,'true');
    }
    now+=65001;
    await Promise.all([sync(a,s=>s.mutual&&!s.partnerOnline),sync(b,s=>s.mutual&&!s.partnerOnline)]);
    for(const f of [a,b]){
      await observe(f,'peer','false','当前不在线','late');
      await inspectCompactPeerMark(f.page,'false');
    }
    set('bob-id','presence',{on:false});
    await Promise.all([sync(a,s=>!s.mutual&&!s.otherEnabled),sync(b,s=>!s.mutual&&!s.enabled)]);
    for(const f of [a,b]){
      await presenceState(f.page,'peer',null,'');
      await inspectCompactPeerMark(f.page,null);
      await presenceState(f.page,'self','true','当前在线');
    }
    const minimum=Math.min(...palettes.map(r=>r.paint.text.contrast));
    console.log('PASS real presence colors and actual backdrop contrast (min '+minimum.toFixed(2)+':1), two accounts in both directions, neutral/light/dark, no permission/single consent/revocation privacy');
  }finally{
    release?.();
    await Promise.all([a.finish(),b.finish()]);
    shared.storage.close();
  }
}


async function checkMoodBadgeVectors(browser){
  const codes='happy calm down ward miss rest study meeting game slack late idle busy meal hero tired stomach sleepy headache custom unset'.split(' ');
  const svgSource=fs.readFileSync('public/index.html','utf8');
  const {moodBadgeGlyph}=await import('../frontend-react/src/mood-badge-glyphs.js');
  for(const mood of codes){
    const {href,source}=moodBadgeGlyph(mood);
    assert.equal(href,'#mood-'+mood);
    const original=svgSource.match(new RegExp('<symbol id="mood-'+mood+'" viewBox="0 0 28 28">(.*?)</symbol>'))?.[1];
    assert.ok(original&&decodeURIComponent(source).includes(original),'Exact original static vector for '+mood);
  }
  const out=process.env.HEADER_QA_DIR;
  for(const width of [1280,390,320]){
    const shared=pairFixture(true), actor='alice-id', other='bob-id';
    const action=(id,action,payload={})=>shared.together(id,{pair:shared.together(id).pair,action,...payload});
    action(actor,'mood',{value:'happy'});
    action(other,'mood',{value:'calm'});
    action(other,'moodShare',{on:true,revision:shared.together(other).mood.revision});
    const f=await setup(browser,width,true,{shared,actor,reduced:width===320});
    const {page}=f;
    if(process.argv.includes('--require-gpu'))await page.addInitScript(()=>{
      // Test-only software Chrome may omit the asynchronous completion extension.
      // Use actual synchronous shader link status; do not stub WebGL drawing.
      const proto=WebGL2RenderingContext.prototype, original=proto.getExtension;
      proto.getExtension=function(name){
        const native=original.call(this,name);
        if(name!=='KHR_parallel_shader_compile'||native)return native;
        window.__badgeSyncShaderLink=true;
        return {COMPLETION_STATUS_KHR:this.LINK_STATUS};
      };
    });
    mockDanmaku(f,true,false);
    const own=page.locator('#selfMoodBadge'),peer=page.locator('#partnerMoodBadge');
    try{
      await openApp(page);
      await page.waitForFunction(()=>document.querySelector('#partnerMoodBadge').dataset.moodGlyph==='calm');
      assert.equal(await page.locator('#accountPeerMood').count(),0);
      assert.equal(await own.locator('.self-mood-badge-native use').getAttribute('href'),'#mood-happy');
      assert.equal(await peer.locator('.self-mood-badge-native use').getAttribute('href'),'#mood-calm');
      assert.equal(await peer.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
      assert.equal((await page.locator('#partnerIdentity').getAttribute('aria-label')).split('悠哉哉').length,2);
      assert.equal((await page.locator('#accountMoodTrigger').getAttribute('aria-label')).split('元气满满').length,2);
      const size=async badge=>{const r=await badge.boundingBox();return [r.width,r.height];};
      const initial=[await size(own),await size(peer)];
      for(const badge of [own,peer]){
        if(width===320){
          assert.equal(await badge.locator('.self-mood-badge-native svg').isVisible(),true);
        }else{
          const gl=badge.locator('.self-mood-badge-optic');
          await gl.waitFor();
          await badge.locator('[data-glass-marquee] svg use').first().waitFor({state:'attached'});
          await badge.evaluate(el=>{window.__moodGpu??=new Set();new MutationObserver(()=>{if(el.querySelector('[data-glass-glyph-visible]'))window.__moodGpu.add(el);}).observe(el,{subtree:true,childList:true,attributes:true,attributeFilter:['data-glass-glyph-visible']});});
          if(await gl.evaluate(el=>el.hasAttribute('data-glass-ready'))||process.argv.includes('--require-gpu')){
            await page.waitForFunction(el=>el.querySelector('[data-glass-glyph-visible]')||window.__moodGpu?.has(el),await badge.elementHandle(),{timeout:24000}).catch(async error=>{console.log('GPU badge state',width,await gl.evaluate(el=>({attrs:el.getAttributeNames(),canvas:Array.from(el.querySelectorAll('canvas'),c=>[c.width,c.height]),actual:!!document.createElement('canvas').getContext('webgl2'),fallback:window.__badgeSyncShaderLink})));throw error;});
            const stats=await gl.locator('canvas').evaluate(canvas=>{
              const ctx=canvas.getContext('2d'), p=ctx.getImageData(0,0,canvas.width,canvas.height).data;
              let samples=0;const unique=new Set();
              for(let i=0;i<p.length;i+=4){if(p[i+3]>160){samples++;unique.add((p[i]<<16)|(p[i+1]<<8)|p[i+2]);}}
              return [canvas.width,canvas.height,samples,unique.size];
            });
            assert.ok(stats[0]>16 && stats[1]>12 && stats[2]>30 && stats[3]>20,'Pixels must come from the real local glass canvas');
            console.log('GPU icon painted',width,await badge.getAttribute('id'),stats);
          }else assert.equal(await badge.locator('[data-glass-marquee] svg use').count(),4);
        }
      }
      if(out)await page.screenshot({path:require('node:path').join(out,'mood-vector-'+width+'.png'),clip:{x:0,y:0,width,height:100},scale:'css'});
      action(actor,'mood',{value:'custom',customText:'很长的合成文字只用来检查标签的固定尺寸'});
      await snapshotRefresh(page); await page.waitForFunction(()=>document.querySelector('#selfMoodBadge').dataset.moodGlyph==='custom');
      assert.deepEqual([await size(own),await size(peer)],initial);
      if(width===1280)await page.locator('#accountMoodTrigger').click();else await page.locator('#accountMoodTrigger').tap();
      await page.locator('#accountMoodPanel').waitFor();
      await clearIdentityMenu(page);
      action(other,'moodShare',{on:false,revision:shared.together(other).mood.revision});
      await snapshotRefresh(page); await peer.waitFor({state:'hidden'});
      assert.doesNotMatch(await page.locator('#partnerIdentity').getAttribute('aria-label'),/悠哉哉/);
      console.log('PASS one row per identity, static glyph and privacy',width,initial);
    }finally{await f.finish();shared.storage.close();}
  }
}

async function main(){
  const options=fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'};
  if(process.argv.includes('--require-gpu'))options.args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'];
  const browser=await chromium.launch(options);
  try{
    if(process.argv.includes('--mood-badges-only')){await checkMoodBadgeVectors(browser);return;}
    if(process.argv.includes('--profile-only')){
      for(const config of [{width:1280,paired:true,role:'admin'},{width:390,paired:true,role:'member',publicId:271},{width:320,paired:false,role:'member'}]){
        const f=await setup(browser,config.width,config.paired,config);
        mockDanmaku(f,config.paired,false);
        try{
          await openApp(f.page);
          await assertProfile(f,config.paired);
          console.log('PASS profile sheet: '+config.width+', paired='+config.paired);
        }finally{await f.finish();}
      }
      return;
    }
    if(process.argv.includes('--permanent-only')){await checkPermanentComposer(browser);return;}
    if(process.argv.includes('--outer-scroll-only')){await checkOuterScrollbars(browser);return;}
    if(process.argv.includes('--partner-header-only')){await checkPartnerHeaderPoke(browser);return;}
    if(process.argv.includes('--hover-only')){await checkAvatarHover(browser);return;}
    if(process.argv.includes('--presence-only')){await checkPresencePalette(browser);return;}
    if(process.argv.includes('--mood-share-only')){await checkAccountMood(browser);await checkMoodExpiry(browser);await checkAdminIdentity(browser,320);return;}
    if(!process.argv.some(arg=>arg==='--roles-only'||arg==='--identity-only'))for(const config of [
      {width:1200,paired:true,seeded:true,reduced:false,role:'admin'},
      {width:390,paired:true,seeded:true,reduced:true,role:'member'},
      {width:390,paired:true,seeded:false,reduced:true,role:'member'},
      {width:320,paired:false,seeded:false,reduced:true,role:'member'}
    ]){
      const f=await setup(browser,config.width,config.paired,config);
      const simulation=mockDanmaku(f,config.paired,config.seeded);
      try{
        await openApp(f.page);
        await assertHeroImage(f,config.role);
        await assertDanmaku(f,config);
        await assertPairEntry(f.page,config.paired);
        if(config.seeded)await assertProfile(f);
        if(!config.paired)assert.equal(simulation.calls.length,0,'Unaffiliated feed must be not requested');
        console.log('PASS profile, pairing and danmaku',config);
      }finally{await f.finish();}
    }
    if(!process.argv.some(arg=>arg==='--ui-only'||arg==='--identity-only')){
      await exerciseCompatiblePair(browser);
      for(const [alice,bob] of [['female','female'],['male','male'],['female',null]]){
        await exerciseIncompatibleInvite(browser,alice,bob);
      }
      await exerciseUndeclared(browser);
      await exerciseLegacyPair(browser);
    }
    if(!process.argv.some(arg=>arg==='--roles-only'||arg==='--ui-only')){
      await checkAccountMood(browser);
      await checkMoodExpiry(browser);
      await checkAllNavThemes(browser);
      await checkPartnerHeaderPoke(browser);
      await checkAvatarHover(browser);
      await checkPresencePalette(browser);
      if(!process.argv.includes('--identity-only'))await checkPermanentComposer(browser);
      for(const width of [1200,320])await checkAdminIdentity(browser,width);
      if(!process.argv.includes('--identity-only'))await checkOuterScrollbars(browser);
    }
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1});
