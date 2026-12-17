'use strict';

// Browser integration for the real checklist module. No server, session,
// credentials, database, media, or third-party hosts are accessed by this test.
const A = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const origin = 'http://trip-fixture.test';
const pub = path.resolve(__dirname, '../public');
const allowed = new Set([
  'travel-checklist.js', 'travel-checklist.css', 'travel-note-gestures.js',
  'travel-checklist-manage.js', 'travel-checklist-manage.css'
]);
const fixtureHtml = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<main id="app"><button id="opener">打开合成清单</button><p>NOT_ON_SHEET_home</p></main>
<script type="module">import {openTravelChecklist} from '/travel-checklist.js';
const opener=document.querySelector('#opener');opener.onclick=()=>openTravelChecklist(opener);</script></html>`;

function snapshot(){
  const ids=['a','b','c'];
  const trip={
    id:'exportable', name:'合成 · 山中散步', shared:true, owned:true, structureVersion:1,
    categories:[
      {id:'docs',name:'合成证件',items:ids.map((id,i)=>({id,name:['身份证','驾驶证','护照'][i]}))},
      {id:'last',name:'行李',items:[{id:'z',name:'清单末行'}]}
    ],
    notes:{
      mine:{version:1,groups:[{itemIds:['a','b'],text:'合成联合备注\n两份带齐'}, {itemIds:['z'],text:'<b>行尾原样</b>'}]},
      partner:{version:1,groups:[{itemIds:['b','c'],text:'合成同行备注'}]}
    }
  };
  const other={...trip,id:'other',name:'另一份合成清单',shared:false,
    categories:[{id:'else',name:'另一份分类',items:[{id:'q',name:'另一份项目'}]}],
    notes:{mine:{version:1,groups:[{itemIds:['q'],text:'另一份备注'}]},partner:null}
  };
  return {pair:'fixture_pair',me:{id:'a1',gender:'male',displayName:'合成甲'},
    partner:{id:'b2',gender:'female',displayName:'合成乙'},
    trips:[trip,other],preset:{id:'preset',name:'只读合成预设',categories:[{id:'base',name:'常用物品',items:[{id:'lastpreset',name:'充电线'}]}],notes:{}}};
}

async function check(browser,width){
  const context=await browser.newContext({
    viewport:{width,height:800},isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'
  });
  const requests=[],forbidden=[],errors=[];
  let data=snapshot(), status=200, gate=null;
  // Only the production static modules above and our synthetic snapshot exist.
  await context.route('**/*',async route=>{
    const req=route.request(), u=new URL(req.url()), file=u.pathname.slice(1);
    requests.push(req.method()+' '+u.pathname);
    if(u.origin===origin&&req.method()==='GET'){
      if(!file)return route.fulfill({contentType:'text/html; charset=utf-8',body:fixtureHtml});
      if(u.pathname==='/api/travel-checklist'){
        const reply={status,json:status===200?structuredClone(data):{error:'拒绝访问'}};
        if(gate){const g=gate;gate=null;g.mark();await g.wait;}
        return route.fulfill(reply).catch(e=>{if(!/closed|abort|cancell|handled/i.test(e.message))throw e;});
      }
      if(allowed.has(file))return route.fulfill({contentType:file.endsWith('.js')?'text/javascript':'text/css',
        body:fs.readFileSync(path.join(pub,file))});
    }
    forbidden.push(req.method()+' '+u.origin+u.pathname);return route.abort();
  });
  await context.addInitScript(()=>{
    // Pause periodic authorization checks only, so new export traffic cannot hide
    // behind legitimate polling. A later assertion explicitly drives a check.
    const nativeInterval=window.setInterval;
    window.setInterval=function(fn,ms,...args){
      if(ms===3300){window.__verifyTrip=fn;return 0;}
      return nativeInterval.call(window,fn,ms,...args);
    };
    window.__prints=[];
    window.print=()=>{
      const sheet=document.querySelector('body[data-travel-printing] > .travel-print-sheet');
      const button=Array.from(document.querySelectorAll('dialog button')).find(b=>/导出\s*PDF/i.test(b.getAttribute('aria-label')||b.innerText));
      window.__prints.push(sheet?{
        text:sheet.textContent,html:sheet.innerHTML,bodyCopies:document.querySelectorAll('body > .travel-print-sheet').length,
        views:sheet.querySelectorAll('button,input,textarea,select,img[src],a[href],iframe,script,[contenteditable=true]').length,
        rows:[...sheet.querySelectorAll('tbody tr')].map(tr=>[...tr.cells].map(c=>[c.tagName,c.rowSpan,c.textContent]))
      }:null);
      // Double activation *inside* a print job must neither start another job
      // nor create another sheet even when events are delivered programmatically.
      if(window.__reenter&&button){window.__reenter=false;button.click();}
      if(window.__printAction==='throw')throw Error('Synthetic print failure');
      if(window.__printAction==='close')document.querySelector('#travelChecklistDialog').close();
      // Native afterprint is dispatched on cancel and after Save as PDF alike.
      if(window.__printAction==='cancel')window.dispatchEvent(new Event('afterprint'));
    };
    window.__printAction='cancel';
    window.addEventListener('error',e=>{window.__error=e.message;});
  });
  try{
    const page=await context.newPage();page.setDefaultTimeout(6000);
    page.on('pageerror',e=>errors.push(e.message));
    const button=page.getByRole('button',{name:/导出\s*PDF/i});
    const dialog=page.locator('#travelChecklistDialog'), opener=page.locator('#opener');
    const sheet='body > .travel-print-sheet';
    const activate=async loc=>{if(width<500)await loc.tap();else await loc.click();};
    const idle=()=>page.waitForFunction(()=>!document.body.hasAttribute('data-travel-printing')&&!document.querySelector('body > .travel-print-sheet'));
    const testPrint=async (mode='cancel',double=false)=>{
      const beforeReq=requests.length,n=await page.evaluate(()=>window.__prints.length);
      await page.evaluate(([mode,double])=>{window.__printAction=mode;window.__reenter=double;},[mode,double]);
      await activate(button);await page.waitForFunction(n=>window.__prints.length>n,n);
      const prints=await page.evaluate(n=>window.__prints.slice(n),n);
      A.equal(prints.length,1,'one activation/reentrant click must start one job');
      A.ok(prints[0],'body print marker and detached print sheet exist during print');
      A.equal(prints[0].bodyCopies,1);A.equal(prints[0].views,0,'paper only: no controls or loadable URLs');
      await idle();
      A.deepEqual(requests.slice(beforeReq),['GET /api/travel-checklist'],'export may only recheck existing same-origin authorization once');
      return prints[0];
    };
    await page.goto(origin);await activate(opener);
    await dialog.locator('.travel-paper-title').waitFor();
    A.equal(await dialog.locator('.travel-paper-title').textContent(),data.trips[0].name);
    A.equal(await page.locator(sheet).count(),0);
    // Put the reading dialog below the first section, not at the beginning of a viewport capture.
    await dialog.locator('.travel-scroll').evaluate(e=>{e.style.maxHeight='250px';e.scrollTop=e.scrollHeight;});
    const layout=await button.evaluate(b=>{
      const r=b.getBoundingClientRect(),d=b.closest('dialog').getBoundingClientRect();
      return r.width>0&&r.height>0&&r.left>=0&&r.right<=innerWidth+1&&d.right<=innerWidth+1;
    });
    A.equal(layout,true,'export action is visible and fits viewport');
    const first=await testPrint('cancel',true);
    for(const s of [data.trips[0].name,'合成甲','合成乙','身份证','驾驶证','护照','清单末行','合成联合备注','两份带齐','合成同行备注','<b>行尾原样</b>'])
      A.ok(first.text.includes(s),'missing visible content: '+s);
    for(const s of ['NOT_ON_SHEET_home','另一份合成清单','另一份项目','另一份备注','只读合成预设','管理清单','切换行程'])
      A.ok(!first.text.includes(s),'non-sheet content in print: '+s);
    A.ok(!first.html.includes('<b>行尾原样</b>'),'notes must remain text, not markup');
    A.deepEqual(first.rows.map(row=>row.length),[3,2,2,3],'real independent rowspans');
    A.equal(first.rows[0][1][1],2);A.equal(first.rows[1][1][1],2);
    A.equal(await button.evaluate(b=>document.activeElement===b),true,'cancel restores focus');
    await testPrint('throw');
    A.equal(await button.evaluate(b=>document.activeElement===b),true,'print failure restores focus');
    await dialog.getByRole('combobox',{name:'切换行程'}).selectOption('other');
    const second=await testPrint();
    A.ok(second.text.includes('另一份备注'));A.ok(!second.text.includes('合成同行备注'));A.ok(!second.text.includes('合成 · 山中散步'));
    // Simulate an established authorized view becoming unverifiable. The source
    // has an intentionally stale visually-hidden column header in this case.
    await dialog.getByRole('combobox',{name:'切换行程'}).selectOption('exportable');
    status=503;
    await page.evaluate(async()=>{
      const realNow=Date.now;
      try{Date.now=()=>realNow()+16000;await window.__verifyTrip();}finally{Date.now=realNow;}
    });
    await dialog.locator('.travel-status').getByText(/隐藏另一半/).waitFor();
    A.match(await dialog.locator('.travel-paper .travel-sr').first().textContent(),/合成乙/);
    A.ok(!(await dialog.locator('.travel-paper').innerText()).includes('合成同行备注'));
    if(await button.isVisible()&&await button.isEnabled()){
      const before=await page.evaluate(()=>window.__prints.length), previous=requests.length;
      const failed=page.waitForResponse(r=>r.url()===origin+'/api/travel-checklist'&&r.status()===503);
      await activate(button);await failed;
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      A.equal(await page.evaluate(()=>window.__prints.length),before,'unverifiable trip must never enter print');
      A.equal(await page.locator(sheet).count(),0);
      A.deepEqual(requests.slice(previous),['GET /api/travel-checklist']);
    }
    status=200;
    await activate(page.getByRole('button',{name:'关闭出行清单',exact:true}));
    await dialog.waitFor({state:'hidden'});await activate(opener);
    await dialog.locator('.travel-paper').getByText('合成同行备注',{exact:true}).waitFor();
    const printCount=await page.evaluate(()=>window.__prints.length);
    await activate(page.getByRole('button',{name:'管理清单',exact:true}));
    await page.locator('[data-travel-management]').waitFor();
    A.equal(await button.isVisible(),false,'no export action in management view');
    await activate(page.getByRole('button',{name:'返回清单',exact:true}));
    await testPrint('close');
    await dialog.waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement===document.querySelector('#opener'));
    await activate(opener);await dialog.locator('.travel-paper-title').waitFor();
    // Permission disappears between the on-screen rendering and the click.
    status=403;const denied=page.waitForResponse(r=>r.url()===origin+'/api/travel-checklist'&&r.status()===403);
    await activate(button);await denied;
    await dialog.locator('.travel-paper').waitFor({state:'detached'});
    A.ok(!(await button.isVisible())||!(await button.isEnabled()),'no export after access denied');
    A.equal(await page.evaluate(()=>window.__prints.length),printCount+1);
    // One formerly shared trip disappears, but the other readable trip remains.
    async function restore(){
      if(await dialog.isVisible()){await activate(page.getByRole('button',{name:'关闭出行清单',exact:true}));await dialog.waitFor({state:'hidden'});}
      status=200;data=snapshot();await activate(opener);await dialog.locator('.travel-paper-title').waitFor();
    }
    async function settle(){
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    }
    await restore();data.trips=data.trips.slice(1);
    const reads=await page.evaluate(()=>window.__prints.length);
    const gone=page.waitForResponse(r=>r.url()===origin+'/api/travel-checklist');
    await activate(button);await gone;await settle();
    A.equal(await page.evaluate(()=>window.__prints.length),reads,'revoked selected trip must not print another available trip as a replacement');
    A.equal(await page.locator(sheet).count(),0);

    // Trigger real UI events while the same-origin permission recheck is pending.
    for(const action of ['close','switch']){
      await restore();
      let release,announce;const waiting=new Promise(r=>{announce=r;});
      gate={mark:announce,wait:new Promise(r=>{release=r;})};
      await activate(button);await waiting;
      try{
        if(action==='close'){
          await activate(page.getByRole('button',{name:'关闭出行清单',exact:true}));
        }else{
          const selector=dialog.getByRole('combobox',{name:'切换行程'});
          if(await selector.isEnabled())await selector.selectOption('other');
          else await dialog.evaluate(e=>e.close());
        }
      }finally{release();}
      // The response may be aborted because the source view went away.
      await settle();await settle();
      A.equal(await page.evaluate(()=>window.__prints.length),reads,'pending '+action+' printed stale data');
      A.equal(await page.locator(sheet).count(),0);
    }
    if(await dialog.isVisible()){await activate(page.getByRole('button',{name:'关闭出行清单',exact:true}));await dialog.waitFor({state:'hidden'});}
    data=snapshot();data.trips=[];await activate(opener);await dialog.locator('.travel-paper-title').waitFor();
    const preset=await testPrint();
    A.ok(preset.text.includes('只读合成预设')&&preset.text.includes('充电线'));
    A.ok(!preset.text.includes('合成同行备注'),'preset has no copied notes');
    // Missing/cached-old print isolation must fail closed. Without those rules,
    // browser print would include the surrounding private site, not just the sheet.
    const safeCount=await page.evaluate(()=>window.__prints.length);
    await page.evaluate(()=>document.querySelector('#travelChecklistStyle').remove());
    await activate(button);
    await page.waitForFunction(()=>document.querySelector('#travelChecklistDialog .travel-status')?.textContent.trim());
    await settle();
    A.equal(await page.evaluate(()=>window.__prints.length),safeCount,'never invoke printing without current isolation CSS');
    A.equal(await page.locator(sheet).count(),0);
    A.equal(await page.evaluate(()=>document.body.hasAttribute('data-travel-printing')),false);
    A.deepEqual(forbidden,[]);A.deepEqual(errors,[]);
    A.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0],'no web-storage changes');
    console.log('PASS '+width+'px: real export click, full selected paper, independent merged notes, only same-origin authorization GET, no writes, double trigger/cancel/error/close, focus, management, revocation, preset, missing-CSS guard');
  }finally{await context.close();}
}
(async()=>{
  const b=await chromium.launch({channel:'chrome',headless:true});
  try{for(const width of [1280,393,320])await check(b,width);}finally{await b.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
