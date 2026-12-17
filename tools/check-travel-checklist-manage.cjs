'use strict';
// Exercise the structural workbench alone with synthetic records and network interception.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const repo=path.resolve(__dirname,'..');
const files=new Map([
  ['/travel-checklist-manage.js',['travel-checklist-manage.js','text/javascript']],
  ['/travel-checklist-manage.css',['travel-checklist-manage.css','text/css']],
  ['/travel-checklist.css',['travel-checklist.css','text/css']],
]);
const origin='http://checklist-workbench.test';
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/travel-checklist.css"><dialog class="travel-dialog"><div class="travel-scroll"></div></dialog>
<output hidden></output><script type="module">
import {renderTravelManagement} from '/travel-checklist-manage.js';
const own={id:'own-a',name:'我的测试计划',owned:true,shared:false,categories:[{id:'first',name:'衣物与雨具',items:[{id:'rain',name:'轻便雨衣'},{id:'socks',name:'袜子 <b>测试</b>'}]},{id:'other',name:'日常用品',items:[]}]};
const peer={id:'peer-a',name:'对方的测试计划',owned:false,shared:true,categories:[{id:'peer-first',name:'共享项目',items:[]}]};
let selected='own-a';
const snap={pair:'synthetic',preset:{name:'出行带什么'},trips:[own,peer]}, dialog=document.querySelector('dialog');
const events=window.fixtureEvents=[];
const record=(...args)=>events.push(args);
function node(tag,cls,copy){const e=document.createElement(tag);if(cls)e.className=cls;if(copy!==undefined)e.textContent=copy;return e}
function btn(text,fn,label,cls){const b=node('button',cls,text);b.type='button';if(fn)b.addEventListener('click',fn);if(text!==label)b.setAttribute('aria-label',label);return b}
function remember(el,key){el.dataset.travelFocus=key;return el}
function render(){
 dialog.firstElementChild.replaceChildren(renderTravelManagement({
  node,btn,remember,snap,selected,getSelected:()=>selected,trip:snap.trips.find(x=>x.id===selected),
  back:()=>record('back'), selectTrip:id=>{selected=id;render()},
  nameDialog:(...args)=>record('name',...args),
  quietSend:(...args)=>record('quiet',...args),
  send:(...args)=>record('send',...args),
  destructive:(...args)=>record('destructive',args[3],args[4]),
  confirmThen:(title,copy,accept,trigger,run)=>{record('confirm',title,accept);run()},
  editor:(title,{actions})=>{
   const area=node('dialog','travel-dialog travel-subdialog');
   area.append(node('h3','',title),...actions.map(action=>{
    const el=btn(action.text,()=>{area.close();area.remove();action.run()},action.text,'travel-button');
    el.disabled=Boolean(action.disabled);return el;
   }));
   document.body.append(area);area.showModal();area.querySelector('button:enabled')?.focus();
  }
 }));
}
render();dialog.showModal();
</script></html>`;
(async ()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const width of [320,393,960]){
      const context=await browser.newContext({viewport:{width,height:700},hasTouch:width<500,isMobile:width<500,serviceWorkers:'block'});
      try{
        await context.route('**/*',async route=>{
          const u=new URL(route.request().url());
          if(u.origin!==origin)return route.abort();
          if(u.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
          const hit=files.get(u.pathname);
          if(!hit)return route.fulfill({status:404,body:''});
          return route.fulfill({contentType:hit[1]+'; charset=utf-8',body:fs.readFileSync(path.join(repo,'public',hit[0]))});
        });
        const page=await context.newPage();
        const errors=[];page.on('pageerror',e=>errors.push(e.message));
        await page.goto(origin+'/');
        await page.locator('[data-travel-management]').waitFor();
        await page.waitForFunction(()=>Boolean(document.querySelector('#travelChecklistManageStyle')?.sheet));
        const button=name=>page.getByRole('button',{name,exact:true});
        assert.equal(await page.locator('[data-travel-management]').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
        assert.ok((await button('管理项目：轻便雨衣').boundingBox()).height>=43.9);
        assert.equal(await page.locator('[data-travel-management] b').count(),0);
        await button('返回清单').press('Enter');
        await button('新建行程').click();
        await button('使用出行模板').click();
        await button('添加分类').click();
        await button('添加项目').first().click();
        await button('管理行程').click();
        await button('与另一半共享').click();
        await button('管理项目：轻便雨衣').press('Enter');
        assert.equal(await button('上移').isDisabled(),true);
        await button('下移').press('Enter');
        await button('管理分类：衣物与雨具').click();
        await button('删除分类').click();
        await page.getByRole('combobox',{name:'要管理的行程'}).selectOption('peer-a');
        await button('管理行程').click();
        assert.equal(await button('与另一半共享').count(),0);
        assert.equal(await button('删除行程').count(),0);
        assert.equal(await button('复制清单').count(),1);
        const events=await page.evaluate(()=>window.fixtureEvents);
        assert.deepEqual(events.map(e=>e[0]),['back','name','name','name','name','confirm','send','quiet','destructive']);
        assert.deepEqual(events.filter(e=>e[0]==='name').map(e=>e[2]),['createTrip','createFromPreset','createCategory','createItem']);
        assert.equal(events[3][2],'createCategory');
        assert.equal(events[4][3].categoryId,'first');
        assert.equal(events[6][1],'setShared');
        assert.equal(events[7][2].direction,1);
        assert.equal(events[8][1],'deleteCategory');
        assert.deepEqual([events[3][3],events[4][3],events[6][2],events[7][2],events[8][2]].map(f=>f.expectedTripId),Array(5).fill('own-a'));
        assert.deepEqual(errors,[]);
        console.log('PASS workbench layout, keyboard, template and paired permissions at '+width+'px');
      }finally{await context.close();}
    }
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
