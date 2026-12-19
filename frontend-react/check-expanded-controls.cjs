// Offline only. Browser requests (including writes) never reach the user's service.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const files=new Set('index.html match-three.js match-three.css couple-wheel.css admin.html register.html pair-page.js motion.js space.css personal-space.js personal-space.css together.js lake.svg diary.js diary.css arcade.js arcade.css arcade-engine.js travel-checklist.js travel-checklist-manage.js travel-checklist-manage.css travel-checklist.css travel-note-gestures.js couple-wheel.js mobile-games.js mobile-games.css album-glass.js glass-extra-controls.js glass-runtime.js glass-sheet-presentation.js login-altcha.js altcha-local.js admin-couple-wheel.js'.split(' '));
const base='https://glass.synthetic.test';
async function scenario(browser,width,admin){
  const mobile=width<600;
  const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width,height:850},colorScheme:mobile?'dark':'light',isMobile:mobile,hasTouch:mobile});
  const me={id:'synthetic',username:'demo',displayName:'测试',publicId:123,role:'admin',active:true,gender:'female',
    pageContext:'A'.repeat(43),pairAccess:{kind:'legacy',paired:true,pairId:'test'}};
  const partner={...me,id:'other',role:'member',gender:'male',publicId:456};
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
  const themes=['甲','乙'].map((name,i)=>({id:'t'+i,name,enabled:true,version:1,slots:[{id:'s'+i,fullText:'例子'+i,source:'custom'}]}));
  const mock={
    '/api/me':me,'/api/profile':me,'/api/state':{settings:{},photos:[{id:'mock1',name:'mock',createdAt:new Date().toISOString()}],anniversaries:[]},
    '/api/together':{me,partner,pair:'test',pairEligibility:'active',presence:[],enabled:true,otherEnabled:true,mutual:true,activityEnabled:false,periodAccess:'write',periods:[],shared:[]},
    '/api/danmaku':{paired:true,scope:'test',messages:[],serverNow:Date.now()},'/api/arcade/state':{invite:null,active:null},
    '/api/password-reset/available':{},'/api/register/available':{},'/api/wechat-web-login/available':{},'/api/miniprogram/link-status':{},
    '/api/diary/calendar':{today,days:[],paired:true},'/api/diary/entry':{entry:null},
    '/api/travel-checklist':{trips:[{id:'demo',name:'合成清单',owned:true,shared:false,categories:[],notes:{}}],pair:'test',me,partner},
    '/api/match-three/current':{game:null},'/api/match-three/leaderboard':{rows:[]},
    '/api/admin/overview':{settings:{},users:[me,{...partner,canIssuePasswordReset:true}],photos:[{id:'mock1',name:'合成图'}],anniversaries:[]},
    '/api/couple-wheel':{themes},'/api/admin/couple-wheel':{themes},'/api/admin/settings':{ok:true}
  };
  const errors=[],requests=[],writes=[];
  await ctx.route('**/*',r=>{
    const req=r.request(),u=new URL(req.url()),k=u.pathname;
    if(u.origin!==base){errors.push('external request');return r.abort();}
    requests.push(k);
    if(req.method()!=='GET'){
      if(k==='/api/diary/entry')mock[k]={entry:{text:req.postDataJSON().text}};
      if(k!=='/api/together')writes.push(k);
    }
    const f=({'/':'index.html','/admin':'admin.html'})[k]||k.slice(1);
    if(files.has(f))return r.fulfill({path:path.join(__dirname,'../public',f)});
    if(k.startsWith('/couple-wheel-art/'))return r.fulfill({status:204,body:''});
    if(k==='/api/photos/mock1'||k==='/api/admin/content/photos/mock1')return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="36" height="24"/>'});
    if(Object.hasOwn(mock,k))return r.fulfill({json:mock[k]});
    errors.push(k);return r.abort();
  });
  await ctx.routeWebSocket('**/*',s=>s.close());
  const p=await ctx.newPage();
  p.setDefaultTimeout(14000);p.on('pageerror',e=>errors.push(e.message));
  const click=s=>p.locator(s).first().click();
  const show=s=>p.locator(s).first().waitFor({state:'visible'});
  const gone=s=>p.locator(s).first().waitFor({state:'hidden'});
  const fit=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const field=async selector=>{
    const n=p.locator(selector);await n.focus();
    assert.ok(await n.evaluate(el=>{
      const inner=getComputedStyle(el),outer=getComputedStyle(el.parentElement);
      return inner.borderWidth==='0px'&&inner.boxShadow==='none'&&inner.outlineStyle==='none'&&outer.outlineStyle==='solid';
    }),selector+' has one focus ring');
  };
  const fitsLabel=async selector=>{
    await p.waitForFunction(selector=>{
      const host=document.querySelector(selector);
      const text=host?.querySelector('.box-content > span:last-child')?.getBoundingClientRect();
      const icon=host?.querySelector('[data-glass-drop]')?.getBoundingClientRect();
      return text?.width>10&&icon?.left>text.right+4&&text.left>host.getBoundingClientRect().left;
    },selector);
  };
  const go=async id=>{await p.evaluate(id=>location.hash='#'+id,id);await show('#'+id+'.active');};
  await p.goto(base+(admin?'/admin':'/'));
  if(admin){
    await show('[data-admin-official-stat-card][data-glass-ready]');
    await go('site');await p.locator('#saveSite').evaluate(n=>n.parentElement.scrollIntoView({block:'center'}));
    await show('#saveSite + .lg-action button');await p.fill('#sTitle','示例站点');
    await field('#sTitle');await fitsLabel('#saveSite + .lg-action button');
    await click('#saveSite + .lg-action button');await show('.site-glass-toast-card');await fit();
    await go('users');await show('#usersTable .lg-status-text');await show('.lg-input #newUser');await field('#newUser');
    assert.ok(await p.locator('#usersTable .lg-status-text').evaluateAll(ns=>ns.every(n=>n.innerText.trim()&&n.scrollWidth<=n.clientWidth+1)));
    await go('content');await show('.lg-field #eventTitle');await field('#eventTitle');
    assert.ok(await p.evaluate(()=>{
      const style=el=>{const s=getComputedStyle(el);return [s.backgroundColor,s.borderColor,s.borderRadius].join('/')};
      return style(document.querySelector('#eventTitle').closest('.lg-field'))===style(document.querySelector('#eventNote'));
    }));
    await go('photos');if(!mobile)await p.locator('.photo').first().hover();
    assert.ok(await p.locator('.photo-delete').evaluate(n=>n.offsetWidth>=44&&n.offsetHeight>=44&&!n.querySelector('canvas')&&getComputedStyle(n,'::before').content==='none'));
    await click('.photo-delete');await show('#siteConfirmDialog');await p.keyboard.press('Escape');await gone('#siteConfirmDialog');
    await go('couple-wheel');await show('#wheelAdminThemes .lg-group button');
    await show('#wheelAdminSlots .lg-group button');
    const kept=await p.locator('#wheelAdminThemes button,#wheelAdminThemes canvas,#wheelAdminSlots .lg-group button').elementHandles();
    const second=p.locator('.wheel-admin-select').nth(1);
    await second.click();await show('#wheelAdminSlots .lg-group [aria-label="上移 例子1"]');
    assert.equal(await p.locator('#wheelAdminName').inputValue(),'乙');
    await p.fill('#wheelAdminName','未发布草稿');await second.click();
    assert.equal(await p.locator('#wheelAdminName').inputValue(),'未发布草稿');
    await click('.wheel-admin-select');assert.equal(await p.locator('#wheelAdminName').inputValue(),'甲');
    assert.ok(await p.evaluate(nodes=>nodes.every(n=>n.isConnected),kept),'switch keeps existing controls and their glass layers');
    const arrows=p.locator('.lg-group button');
    assert.equal(await arrows.first().getAttribute('aria-disabled'),'true');
    await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/admin/couple-wheel')&&r.request().method()==='POST'),arrows.nth(1).click()]);
    await fit();
    assert.deepEqual(writes,['/api/admin/settings','/api/admin/couple-wheel']);
  }else{
    await show('#diaryOpen .lg-card');await fit();
    assert.ok(!requests.some(k=>/^\/(diary|glass-extra-controls|travel-checklist)\.js$/.test(k)));
    await p.evaluate(()=>{toast('操作完成',{duration:30000});toast('测试提醒',{group:'poke',duration:30000});});
    const front='.site-glass-toast-card[data-front]';
    await show(front+'[data-glass-ready]');
    assert.match(await p.locator(front).textContent(),/收到站内提醒测试提醒/);
    assert.match(await p.locator(front).evaluate(el=>getComputedStyle(el).transition),/height/);
    assert.ok(await p.locator(front).evaluate(el=>{
      const b=el.getBoundingClientRect(),c=el.querySelector('.site-glass-toast-close').getBoundingClientRect();
      const icon=el.querySelector('.site-glass-toast-close svg path').getBoundingClientRect();
      return c.x>b.x&&c.y>b.y&&c.right<=b.right-6&&c.bottom<b.bottom&&
        Math.abs(icon.left+icon.right-c.left-c.right)<1&&Math.abs(icon.top+icon.bottom-c.top-c.bottom)<1;
    }));
    await click(front);await show('.site-glass-toast-region[data-listed]');
    await click('.site-glass-toast-region [aria-label=收起]');await gone('.site-glass-toast-region[data-listed]');
    await click(front);await click('.site-glass-toast-region [aria-label=清空]');await gone('.site-glass-toast-card');
    await click('#heroDanmaku');await click('.lg-check button');assert.ok(await p.isChecked('#heroDanmakuPermanent'));
    await p.keyboard.press('Escape');await gone('#heroDanmakuDialog');
    await click('#diaryOpen');await show('.diary-dialog .lg-action button');await p.fill('#diaryWriting','测试日记');
    await fitsLabel('.diary-dialog .lg-command');
    assert.equal(await p.locator('.diary-dialog .lg-highlight').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(251, 225, 233)');
    await click('.diary-dialog .lg-action button');await show('.diary-status:has-text("已保存")');
    await p.locator('.diary-dialog .lg-tabs [role=radio]').last().click();
    await p.waitForSelector('[data-side=partner][aria-pressed=true]',{state:'attached'});
    await click('[data-diary-close]');await gone('#diaryDialog');
    await click('[data-tool=presence]');await show('#dailyBody .lg-switch [aria-labelledby=presenceBasicTitle]');
    assert.ok(await p.locator('#dailyBody .lg-switch').first().evaluate(n=>n.offsetWidth<=60));
    await click('.lg-accordion button');await p.waitForSelector('details.tool-presence-explainer[open]',{state:'attached'});
    await p.keyboard.press('Escape');await gone('#dailyDialog');
    await click('#travelChecklistOpen');await p.getByRole('button',{name:'管理清单',exact:true}).first().click();
    await click('.lg-menu button');await click('.lg-popup [role=menuitem]');await show('.travel-edit .lg-input input');
    await field('.travel-edit .lg-input input');
    assert.ok(await p.locator('.travel-edit').evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.scrollHeight<=n.clientHeight+1));
    await p.keyboard.press('Escape');await gone('.travel-edit');await p.keyboard.press('Escape');await gone('#travelChecklistDialog');
    await click('#albumNext');await show('[data-space-rename=photo][data-item]');
    assert.equal(await p.locator('.album-photo-actions canvas').count(),0);
    await click('[data-space-rename=photo][data-item]');await show('#photoRenameDialog .lg-pane');
    await p.fill('#photoRenameInput',' ');await click('#photoRenameSave');await show('#photoRenameInput[aria-invalid=true]');
    await p.keyboard.press('Escape');await gone('#photoRenameDialog');assert.equal(await p.locator('#photoRenameForm').count(),1);
    await click('#addEvent');await show('#eventEditor .lg-input input');await p.locator('#eventDateNew').press('Alt+ArrowDown');
    await click('.lg-date button:has-text("确定")');assert.match(await p.inputValue('#eventDateNew'),/^\d{4}-\d\d-\d\d$/);
    await fit();await p.keyboard.press('Escape');await gone('#eventPopover');
    await click('#play [data-play=talk]');await click('.wheel-theme-button');await show('.wheel-theme-sheet');
    assert.ok(await p.locator('.wheel-theme-sheet').evaluate(n=>n.scrollWidth===n.clientWidth));
    assert.equal(await p.locator('.wheel-theme-button canvas,.wheel-sheet-close canvas').count(),0);
    await click('.wheel-sheet-close');await gone('.wheel-theme-sheet');
    await fit();assert.deepEqual(writes,['/api/diary/entry']);
  }
  assert.deepEqual(errors,[]);
  await ctx.close();
  console.log('PASS',admin?'admin':'space',width);
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  try{for(const width of [1280,390])for(const admin of [false,true])await scenario(browser,width,admin);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
