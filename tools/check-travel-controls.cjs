'use strict';
// Serve only the shipped presentation modules, one synthetic response, and no actual site or DB.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const pub=path.join(__dirname,'../public'),origin='http://travel-ui.test';
const files=new Set(['space.css','album-glass.js','travel-checklist.js','travel-checklist.css','travel-checklist-manage.js','travel-checklist-manage.css','travel-note-gestures.js']);
const pageHtml='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/space.css"><body data-glass-page="space"><main id="app"><section id="memories"></section><button id="go">打开测试清单</button></main><script type="module" src="/album-glass.js"></script><script type="module">import {openTravelChecklist} from "/travel-checklist.js"; const b=document.querySelector("#go");b.onclick=()=>openTravelChecklist(b);window.switches=0;window.managePresses=0;document.addEventListener("change",e=>{if(e.target.matches("select[data-travel-select]"))window.switches++});document.addEventListener("click",e=>{if(e.target.matches("[data-travel-manage-source]"))window.managePresses++});</script></body></html>';
const trip=(id,name)=>({id,name,shared:true,owned:true,categories:[{id:'a',name:'行李',items:[{id:'1',name:'水杯'},{id:'2',name:'钥匙'}]}],notes:{mine:{version:1,groups:[]},partner:{version:1,groups:[]}}});
const state={pair:'fake',me:{id:'fixture1',gender:'male',displayName:'合成甲'},partner:{id:'fixture2',gender:'female',displayName:'合成乙'},trips:[trip('a','山间周末'),trip('b','海边小假')],preset:null};
async function scenario(browser,width,mode){
 const ctx=await browser.newContext({viewport:{width,height:760},serviceWorkers:'block',hasTouch:width===320,isMobile:width===320,
  reducedMotion:mode==='reduce'?'reduce':'no-preference',forcedColors:mode==='contrast'?'active':'none'});
 if(mode==='nogpu')await ctx.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){return /^webgl/.test(type)?null:original.call(this,type,...args);};});
 const bad=[],errors=[];
 try{
  await ctx.route('**/*',r=>{
   const u=new URL(r.request().url()),n=u.pathname.slice(1);if(r.request().method()!=='GET'||u.origin!==origin){bad.push('forbidden');return r.abort();}
   if(!n)return r.fulfill({body:pageHtml,contentType:'text/html; charset=utf-8'});
   if(n==='api/travel-checklist')return r.fulfill({json:state});
   if(n==='favicon.ico')return r.fulfill({status:204});
   if(!files.has(n)){bad.push(n);return r.abort();}
   return r.fulfill({body:fs.readFileSync(path.join(pub,n)),contentType:n.endsWith('.js')?'text/javascript':'text/css'});
  });
  const p=await ctx.newPage();p.setDefaultTimeout(8500);p.on('pageerror',e=>errors.push(e.message));
  await p.goto(origin);await p.locator('#go').click();const d=p.locator('#travelChecklistDialog[open]'),shown=d.locator('.travel-paper-title'),manage=d.getByRole('button',{name:'管理清单',exact:true}),native=d.locator('[data-travel-select]'),combo=d.getByRole('combobox'),proxy=d.locator('.travel-official-manage');
  const press=locator=>width===320?locator.tap():locator.click();
  await shown.waitFor();assert.equal(await shown.innerText(),'山间周末');
  assert.equal(await d.evaluate(e=>e.scrollWidth<=e.clientWidth+1 && [...e.querySelectorAll('.travel-head,.travel-toolbar')].every(x=>x.scrollWidth<=x.clientWidth+1)),true);
  if(mode==='glass'){
   try{await proxy.waitFor();}catch(e){
    console.error('enhancement diag',mode,{bad,errors},await p.evaluate(()=>({bundle:performance.getEntriesByType('resource').filter(e=>/glass/.test(e.name)).map(e=>e.name),
    gl:!!document.createElement('canvas').getContext('webgl2'),focused:document.activeElement?.tagName,manageHost:document.querySelector('.travel-manage-host')?.outerHTML,slots:document.querySelectorAll('.ui-select-slot--travel').length})));
    throw e;
   }await d.locator('button[role=combobox]').waitFor();await d.locator('.travel-official-manage[data-glass-ready]').waitFor();
   assert.equal(await d.getByRole('combobox').count(),1);
   await native.evaluate(n=>{n.disabled=true;});await p.waitForFunction(()=>document.querySelector('button[role=combobox]')?.matches(':disabled,[aria-disabled=true]'));
   await native.evaluate(n=>{n.disabled=false;});await p.waitForFunction(()=>!document.querySelector('button[role=combobox]')?.matches(':disabled,[aria-disabled=true]'));
   const source=d.locator('[data-travel-manage-source]');await source.evaluate(n=>{n.disabled=true;});await p.waitForFunction(()=>document.querySelector('.travel-official-manage')?.disabled);
   await source.evaluate(n=>{n.disabled=false;});await p.waitForFunction(()=>!document.querySelector('.travel-official-manage')?.disabled);
   await press(combo);const list=d.getByRole('listbox');
   await list.waitFor();assert.equal(await list.getByRole('option').count(),2);await p.keyboard.press('Escape');await list.waitFor({state:'hidden'});
   assert.equal(await d.isVisible(),true);await p.waitForFunction(()=>document.activeElement?.matches('[role=combobox]'));
   await press(combo);await press(list.getByRole('option',{name:'海边小假',exact:true}));
   await p.waitForFunction(()=>document.activeElement?.matches('[role=combobox]'));
   assert.equal(await native.inputValue(),'b');assert.equal(await p.evaluate(()=>window.switches),1);
  }else{
   await p.waitForTimeout(250);assert.equal(await proxy.count(),0);
   assert.equal(await native.isVisible(),true);await native.focus();await native.press('End');
   await p.waitForFunction(()=>document.querySelector('.travel-paper-title')?.textContent==='海边小假');assert.equal(await p.evaluate(()=>window.switches),1);
  }
  assert.equal(await shown.innerText(),'海边小假');await press(manage);
  assert.equal(await p.evaluate(()=>window.managePresses),1);const back=d.getByRole('button',{name:'返回清单',exact:true});await back.waitFor();
  assert.equal(await back.evaluate(e=>document.activeElement===e),true);assert.equal(await d.locator('#travelExportPdf').isVisible(),false);
  if(mode==='glass'){
   await d.locator('button[role=combobox]').waitFor();await combo.focus();await combo.press('ArrowDown');await d.getByRole('listbox').waitFor();await p.keyboard.press('Home');await p.keyboard.press('Enter');await p.waitForFunction(()=>document.activeElement?.matches('[role=combobox]'));
  }else{await native.focus();await native.press('Home');}
  assert.equal(await native.inputValue(),'a');assert.equal(await p.evaluate(()=>window.switches),2);
  await back.press('Enter');await shown.waitFor();assert.equal(await shown.innerText(),'山间周末');
  assert.equal(await manage.evaluate(e=>document.activeElement===e),true);if(mode==='glass')assert.equal(await proxy.isVisible(),true);assert.equal(await d.locator('#travelExportPdf').isVisible(),true);
  await p.keyboard.press('Escape');await d.waitFor({state:'hidden'});assert.equal(await p.locator('#go').evaluate(e=>document.activeElement===e),true);
  await p.waitForFunction(()=>!document.querySelector('.ui-select-slot--travel,.travel-official-button-slot'));
  await p.locator('#go').click();await shown.waitFor();assert.equal(await shown.innerText(),'山间周末');
  if(mode==='glass')await proxy.waitFor();
  assert.equal(await combo.count(),1);await d.getByRole('button',{name:'关闭出行清单',exact:true}).click();
  await p.waitForFunction(()=>!document.querySelector('.ui-select-slot--travel,.travel-official-button-slot'));
  assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);console.log('PASS',width,mode,'read/manage choice + exactly one change/action, close/focus, PDF visibility, no overflow or stale mounts');
 }finally{await ctx.close();}
}
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader']});try{for(const [width,mode] of [[1280,'glass'],[320,'glass'],[320,'reduce'],[1280,'contrast'],[320,'nogpu']])await scenario(b,width,mode);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});