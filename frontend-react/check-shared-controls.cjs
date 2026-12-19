'use strict';
// Synthetic HTML only; every request except these audited static resources is blocked.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const site=path.resolve(__dirname,'../public'),base='http://shared-controls.test';
const html=`<!doctype html><html><meta charset=utf-8><link rel="stylesheet" href="/space.css"><body data-glass-page="space">
<main id=app><section id=memories></section><button id=open type=button>Open</button></main><dialog id=travelChecklistDialog><button id=close type=button autofocus>Close</button><form id=trip>
<div class=travel-select-field><label for=tripField>选择行程</label><select id=tripField name=trip data-travel-select aria-label="选择行程"><option value=a>第一趟</option><option value=b>第二趟</option><option disabled value=c>Unavailable</option></select></div>
<button id=secondary type=button data-ui-button=secondary>Secondary</button><button id=primary type=button data-ui-button=primary>Primary</button>
</form></dialog><script>
const d=document.querySelector('dialog');let changes=0;
window.fire=(op)=>d.dispatchEvent(new CustomEvent('couple:travel-controls',{bubbles:true,detail:{op}}));
document.querySelector('#open').onclick=()=>{d.showModal();fire('sync')};
document.querySelector('#close').onclick=()=>{fire('stop');d.close()};
document.addEventListener('change',e=>{if(e.target.id==='tripField')changes++});
window.readTest=()=>({value:new FormData(document.querySelector('form')).get('trip'),changes});
</script><script type="module" src="/album-glass.js"></script></body></html>`;
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader']});
 try{
  for(const mode of ['desktop','touch','reduced','forced','no-webgl']){
   const ctx=await browser.newContext({viewport:{width:mode==='desktop'?1280:390,height:844},hasTouch:mode==='touch',reducedMotion:mode==='reduced'?'reduce':'no-preference',forcedColors:mode==='forced'?'active':'none',serviceWorkers:'block'});
   if(mode==='no-webgl')await ctx.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...args){return /^webgl/.test(kind)?null:get.call(this,kind,...args);};});
   const errors=[],rejected=[];
   await ctx.route('**/*',r=>{
    const {origin,pathname}=new URL(r.request().url());if(origin!==base||r.request().method()!=='GET'){rejected.push(pathname);return r.abort();}
    if(pathname==='/')return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
    if(['/space.css','/album-glass.js','/glass-extra-controls.js','/glass-runtime.js','/glass-sheet-presentation.js'].includes(pathname))return r.fulfill({contentType:pathname.endsWith('.css')?'text/css':'text/javascript',body:fs.readFileSync(path.join(site,pathname.slice(1)))});
    rejected.push(pathname);return r.abort();
   });
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/');await page.locator('#open').click();
   const d=page.locator('dialog'),native=page.locator('#tripField'),face=d.locator('[role=combobox]:not(select)');
   if(mode==='desktop'||mode==='touch'){
    try{await face.waitFor({timeout:20000});}catch(e){console.error('Fixture select:',await d.evaluate(el=>({markup:el.querySelector('.ui-select-slot--travel')?.outerHTML,active:document.activeElement?.outerHTML,native:el.querySelector('select').getBoundingClientRect().toJSON(),parallel:!!document.createElement('canvas').getContext('webgl2')?.getExtension('KHR_parallel_shader_compile')})),errors);throw e;}assert.equal(await native.isVisible(),false);
    if(mode==='desktop')await face.press('Enter');else await face.tap();
    const options=d.getByRole('option',{name:'第二趟'});await options.waitFor({timeout:6000});
    assert.equal(await d.getByRole('option',{name:'Unavailable'}).getAttribute('aria-disabled'),'true');
    if(mode==='desktop'){await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');}
    else await options.tap();
    await page.waitForFunction(()=>readTest().value==='b');
    assert.deepEqual(await page.evaluate(()=>readTest()),{value:'b',changes:1});
    await face.press('Enter');await options.waitFor();await page.keyboard.press('Escape');
    assert.equal(await d.evaluate(e=>e.open),true,'first Escape must close only the selector');
    await page.waitForFunction(()=>!document.querySelector('dialog [role=listbox]')||!document.querySelector('dialog [role=listbox]').getClientRects().length);
    await face.focus();await page.emulateMedia({forcedColors:'active'});await native.waitFor({state:'visible'});
    assert.equal(await native.evaluate(el=>document.activeElement===el),true,'restore focus to native field');
   }else{
    if(mode==='no-webgl')await page.waitForTimeout(600);
    assert.equal(await native.isVisible(),true);assert.equal(await face.count(),0);
    await native.selectOption('b');assert.deepEqual(await page.evaluate(()=>readTest()),{value:'b',changes:1});
   }
   await page.locator('#close').click();assert.equal(await d.evaluate(e=>e.open),false);
   assert.equal(await page.locator('.ui-select-slot--travel').count(),0);assert.equal(await page.locator('[data-travel-basic-popup]').count(),0);
   await page.locator('#open').click();assert.equal(await native.inputValue(),'b');
   assert.deepEqual(errors,[]);assert.deepEqual(rejected,[]);
   console.log('PASS synthetic shared controls:',mode);await ctx.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
