'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const pub=path.resolve(__dirname,'../public');
const origin='http://wheel-admin-synthetic.test';
const theme=(id,name)=>({id,name,enabled:true,version:1,slots:[]});
let themes=[theme('neon','甲主题'),theme('castle','乙主题'),theme('dream','丙主题'),theme('mint','丁主题')];
themes[0].slots=[{id:'fixture-1',fullText:'<img src=x onerror=alert(1)>',source:'verified'},
  {id:'fixture-2',fullText:'第二个结果',source:'adapted'}];
const logs=[];
let conflict=false;
function update(command){
  if(conflict){conflict=false;return {status:409,data:{error:'配置已改变',code:'couple-wheel-conflict'}};}
  const t=themes.find(t=>t.id===command.themeId);
  if(command.action==='reorderThemes'){
    assert.ok(command.themes.every(x=>themes.some(t=>t.id===x.id&&t.version===x.version)));
    themes=command.themes.map(x=>themes.find(t=>t.id===x.id));
  } else {
    assert.equal(command.version,t.version);
    assert.equal(Object.hasOwn(command,'shortLabel'),false);
    const {name,enabled,slotId,fullText}=command;
    const slot=t.slots.find(x=>x.id===slotId);
    if(command.action==='renameTheme')t.name=name;
    else if(command.action==='toggleTheme')t.enabled=enabled;
    else if(command.action==='updateSlot')Object.assign(slot,{fullText,source:'custom'});
    else if(command.action==='createSlot')t.slots.push({id:'fixture-new',fullText,source:'custom'});
    else if(command.action==='deleteSlot')t.slots=t.slots.filter(s=>s.id!==slotId);
    else if(command.action==='reorderSlots')t.slots=command.slotIds.map(id=>t.slots.find(s=>s.id===id));
    else assert.fail('unexpected action '+command.action);
    t.version++;
  }
  return {status:200,data:{themes}};
}
(async()=>{
  const samples=[];
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    for(const width of [1280,375,320]){
      const context=await browser.newContext({viewport:{width,height:790},reducedMotion:'reduce',forcedColors:width===320?'active':'none',hasTouch:width<600,serviceWorkers:'block'});
      const page=await context.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',async route=>{
        const req=route.request(),u=new URL(req.url());
        assert.equal(u.origin,origin,'No external network');
        if(u.pathname==='/admin')return route.fulfill({contentType:'text/html; charset=utf-8',body:fs.readFileSync(path.join(pub,'admin.html'))});
        if(u.pathname==='/space.css')return route.fulfill({contentType:'text/css; charset=utf-8',body:fs.readFileSync(path.join(pub,'space.css'))});
        if(['/motion.js','/pair-page.js','/admin-couple-wheel.js'].includes(u.pathname))return route.fulfill({contentType:'text/javascript; charset=utf-8',body:fs.readFileSync(path.join(pub,u.pathname.slice(1)))});
        if(u.pathname==='/api/me')return route.fulfill({json:{id:'test',role:'admin',pageContext:'A'.repeat(43),pairAccess:{kind:'legacy',paired:true,pairId:'test'}}});
        if(u.pathname==='/api/admin/overview')return route.fulfill({json:{users:[],photos:[],anniversaries:[],settings:{}}});
        if(u.pathname==='/api/admin/couple-wheel'){
          const post=req.method()==='POST';
          const command=post?req.postDataJSON():null;
          if(command)logs.push(command.action);
          const {status,data}=post?update(command):{status:200,data:{themes}};
          return route.fulfill({status,json:data});
        }
        return route.fulfill({status:404,body:'fixture route unavailable'});
      });
      await page.goto(origin+'/admin');
      const tab=page.locator('[data-tab="couple-wheel"]');
      if(width<600)await page.locator('#menuToggle').click();
      await tab.click();
      await page.locator('#wheelAdminWorkspace').waitFor({state:'visible'});
      assert.equal(await page.locator('#wheelAdminThemes .wheel-admin-theme-row').count(),4);
      assert.equal(await page.locator('#couple-wheel .wheel-admin-slot img').count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      // The editor and regular workbench fields use the same surface and accessible focus treatment.
      const same=await page.evaluate(()=>{
        const pick=id=>{const s=getComputedStyle(document.getElementById(id));return [s.fontFamily,s.fontSize,s.backgroundColor,s.color,s.borderTopColor,s.borderTopStyle,s.borderRadius,s.paddingLeft,s.paddingTop];};
        return [pick('sTitle'),pick('wheelAdminName'),pick('wheelAdminPrompt')];
      });
      samples.push({width,kind:"workbench fields",same});
      assert.equal(await page.locator('#couple-wheel [data-ui-field]').count(),2);
      if(width<600){
        await page.locator('#wheelAdminNew').click();
        await page.getByLabel('题面',{exact:true}).waitFor({state:'visible'});
        assert.equal(await page.locator('#wheelAdminEditor input,#wheelAdminEditor textarea').count(),1);
        const modalBox=await page.locator('#wheelAdminEditor').boundingBox();assert.ok(modalBox.x>=0&&modalBox.x+modalBox.width<=width);
        assert.equal(await page.locator('#wheelAdminEditor').evaluate(d=>d.matches(':modal')),true);
        assert.equal(await page.locator('#wheelAdminPrompt').evaluate(e=>e===document.activeElement),true);
        await page.getByLabel('题面',{exact:true}).fill('关闭前的草稿');
        const before=logs.length;
        await page.keyboard.press('Escape');
        assert.equal(logs.length,before,'Escape must not publish the draft');
        assert.equal(await page.locator('#wheelAdminNew').evaluate(b=>b===document.activeElement),true);
        assert.equal(await page.locator('#wheelAdminEditor').isVisible(),false);
        assert.deepEqual(errors,[]);
        await context.close();continue;
      }
      await page.locator('#wheelAdminName').fill('已发布标题');
      await page.getByRole('button',{name:'发布标题',exact:true}).click();
      await page.locator('#wheelAdminThemeTitle').filter({hasText:'已发布标题'}).waitFor();
      await page.getByRole('button',{name:'下移主题 已发布标题',exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('#wheelAdminThemes .wheel-admin-select').textContent==='乙主题');
      await page.getByRole('button',{name:'上移 第二个结果',exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('#wheelAdminSlots h3').textContent.includes('第二个结果'));
      await page.getByRole('button',{name:'编辑 <img src=x onerror=alert(1)>',exact:true}).click();
      assert.equal(await page.locator('#wheelAdminEditor input,#wheelAdminEditor textarea').count(),1);
      assert.equal(await page.getByLabel('题面',{exact:true}).inputValue(),'<img src=x onerror=alert(1)>');
      // First publish races with a different editor. Preserve the unsent draft and focus on dismiss.
      const prompt=page.getByLabel('题面',{exact:true});
      const multiline='第一行草稿\n第二行草稿';
      await prompt.fill(multiline);
      assert.equal(logs.includes('updateSlot'),false);
      conflict=true;
      await page.getByRole('button',{name:'发布内容',exact:true}).click();
      await page.locator('#wheelAdminEditorStatus[data-error]').waitFor();
      assert.equal(await prompt.inputValue(),multiline);
      assert.equal(await prompt.evaluate(t=>t.readOnly&&!t.disabled),true);
      assert.equal(await page.getByRole('button',{name:'发布内容',exact:true}).isDisabled(),true);
      await page.locator('#wheelAdminEditorCancel').click();
      assert.equal(await page.locator('#wheelAdminSlots [data-wheel-focus="slot:fixture-1"]').evaluate(b=>b===document.activeElement),true);
      await page.locator('#wheelAdminRefresh').click();
      await page.locator('#wheelAdminStatus[data-error]').waitFor({state:'detached'});
      await page.locator('#wheelAdminSlots [data-wheel-focus="slot:fixture-1"]').click();
      await prompt.fill('新题面第一行\n第二行');

      await page.getByRole('button',{name:'发布内容',exact:true}).click();
      await page.locator('#wheelAdminEditor').waitFor({state:'hidden'});
      assert.ok(themes.find(t=>t.id==='neon').slots.some(slot=>slot.fullText==='新题面第一行\n第二行'));
      await page.getByRole('button',{name:'删除 新题面第一行 第二行',exact:true}).click();
      const modalSkins=await page.evaluate(()=>['wheelAdminEditor','siteConfirmDialog'].map(id=>{
        const d=document.getElementById(id),s=getComputedStyle(d);return [s.backgroundColor,s.borderColor,s.borderRadius,s.boxShadow,getComputedStyle(d,'::backdrop').backgroundColor];
      }));samples.push({width,kind:"dialog skins",same:modalSkins});
      await page.locator('#siteConfirmCancel').click();
      assert.equal(logs.filter(x=>x==='deleteSlot').length,0);
      await page.getByRole('button',{name:'删除 新题面第一行 第二行',exact:true}).click();
      await page.locator('#siteConfirmAccept').click();
      await page.locator('#wheelAdminSlots [data-wheel-focus="slot:fixture-1"]').waitFor({state:'detached'});
      await page.locator('#wheelAdminNew').click();
      await page.getByLabel('题面',{exact:true}).fill('新条目的题面');
      await page.getByRole('button',{name:'发布内容',exact:true}).click();
      await page.getByRole('button',{name:'编辑 新条目的题面',exact:true}).waitFor();
      await page.locator('#wheelAdminToggle').click();
      await page.locator('#siteConfirmAccept').click();
      await page.getByRole('button',{name:'启用主题',exact:true}).waitFor();
      conflict=true;
      await page.getByRole('button',{name:'启用主题',exact:true}).click();
      await page.locator('#wheelAdminStatus[data-error]').waitFor();
      await page.locator('#wheelAdminRefresh').click();
      await page.locator('#wheelAdminStatus[data-error]').waitFor({state:'detached'});
      assert.deepEqual(errors,[]);
      await context.close();
    }
    assert.deepEqual(logs,['renameTheme','reorderThemes','reorderSlots','updateSlot','updateSlot','deleteSlot','createSlot','toggleTheme','toggleTheme']);
    for(const {width,kind,same} of samples)for(const s of same.slice(1))assert.deepEqual(s,same[0],kind+' at '+width+'px');
    console.log('PASS protected wheel admin fixture: 1280/375/320, shared workbench fields/dialog skin, keyboard focus + Esc, forced colors/reduced motion, multiline 409 draft retention, theme/slot reorder, CRUD, destructive confirmation and stale refresh');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
