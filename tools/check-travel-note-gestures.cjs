'use strict';

// Synthetic Chromium page; no requests go to the local or deployed site.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const source=fs.readFileSync(require('node:path').resolve(__dirname,'../public/travel-note-gestures.js'));
const origin='http://gesture-fixture.invalid';
const make=(category,n,last=n)=>'<button type="button" data-travel-note data-category="'+category+'" data-start="'+n+'" data-end="'+last+'" data-item="'+category+n+'">'+category+n+'</button>';
const html='<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><style>body{margin:0}#sheet{position:relative;overflow-y:auto;height:400px;width:310px;padding:10px}button{display:block;width:125px;height:42px;margin:3px;touch-action:pan-y;user-select:none}.travel-note-menu{background:white;border:1px solid black}.travel-note-menu button{width:62px}</style><div id="sheet">'+
  make('a',0)+make('a',1)+make('a',2)+make('a',3,4)+make('b',0)+
  '<button id="partner">Partner</button><div style="height:850px"></div></div><script type="module">import {mountTravelNoteGestures} from "/gestures.js";window.received=[];window.controls=mountTravelNoteGestures({root:document.querySelector("#sheet"),onEdit:b=>received.push(["edit",b.dataset.item]),onMerge:r=>received.push(["merge",r.category,r.start,r.end,r.buttons.map(b=>b.dataset.item)]),onSplit:b=>received.push(["split",b.dataset.item])});</script>';
async function main(){
  const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
  try{
    for(const mode of ['desktop','phone']){
      const phone=mode==='phone',context=await browser.newContext({viewport:{width:393,height:852},isMobile:phone,hasTouch:phone});
      try{
        await context.route('**/*',async r=>{
          if(r.request().url()===origin+'/')return r.fulfill({body:html,contentType:'text/html'});
          if(r.request().url()===origin+'/gestures.js')return r.fulfill({body:source,contentType:'text/javascript'});
          return r.abort();
        });
        const p=await context.newPage();
        await p.goto(origin+'/');await p.waitForFunction(()=>window.controls);
        await p.clock.install({time:new Date('2026-12-17T12:00:00Z')});await p.clock.pauseAt(new Date('2026-12-17T12:00:01Z'));
        const find=(category,n)=>p.locator('button[data-category="'+category+'"][data-start="'+n+'"]');
        const menu=p.locator('.travel-note-menu'),list=()=>p.evaluate(()=>received);
        const a=find('a',0), b=find('a',1), c=find('a',2), merged=find('a',3), partner=p.locator('#partner');
        const xy=async loc=>{const {x,y,width,height}=await loc.boundingBox();return {x:x+width/2,y:y+height/2};};
        const session=phone?await context.newCDPSession(p):null;
        const down=async loc=>{const point=await xy(loc);if(phone)await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});else{await p.mouse.move(point.x,point.y);await p.mouse.down();}};
        const up=async()=>phone?session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}):p.mouse.up();
        const press=async loc=>phone?loc.tap():loc.click();
        const tick=ms=>p.clock.runFor(ms);
        assert.equal(await menu.count(),0);
        await press(a);assert.deepEqual(await list(),[['edit','a0']]);
        await down(partner);await tick(3001);assert.equal(await menu.count(),0);await up();
        if(phone){
          await down(a);await tick(499);
          assert.equal(await a.getAttribute('data-travel-selected'),null);
          await tick(1);assert.notEqual(await a.getAttribute('data-travel-selected'),null);
          await up();await press(c);
        }else{
          await down(a);const end=await xy(c);await p.mouse.move(end.x,end.y,{steps:8});await up();
        }
        for(const r of [a,b,c])assert.notEqual(await r.getAttribute('data-travel-selected'),null);
        assert.equal(await merged.getAttribute('data-travel-selected'),null);
        await down(b);await tick(2999);assert.equal(await menu.count(),0);await tick(1);
        assert.equal(await menu.getByRole('button',{name:'合并',exact:true}).count(),1);
        assert.deepEqual(await list(),[['edit','a0']],'holding must not mutate');
        await up();await press(menu.getByRole('button',{name:'合并',exact:true}));
        assert.deepEqual((await list()).at(-1),['merge','a',0,2,['a0','a1','a2']]);
        assert.equal(await menu.count(),0);
        await down(merged);await tick(2999);await up();await tick(1000);assert.equal(await menu.count(),0);
        await down(merged);await tick(3000);await up();
        assert.equal(await menu.getByRole('button',{name:'拆分',exact:true}).count(),1);
        await press(menu.getByRole('button',{name:'拆分',exact:true}));
        assert.deepEqual((await list()).at(-1),['split','a3']);
        await down(merged);await tick(1500);await p.locator('#sheet').evaluate(e=>e.scrollTop=4);await tick(32);
        await tick(2000);assert.equal(await menu.count(),0);await up();
        if(phone){
          const sheet=p.locator('#sheet');
          await sheet.evaluate(e=>e.scrollTop=0);await tick(40);
          const point=await xy(merged);
          await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
          await tick(125);
          for(const n of [25,50,100]){
            await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x,y:point.y-n}]});
            await tick(60);
          }
          await up();await tick(3400);
          assert.equal(await menu.count(),0);
          assert.ok(await sheet.evaluate(e=>e.scrollTop>8),'A touch drag on the note still scrolls the paper');
        }else{
          await a.focus();await p.keyboard.press('Shift+ArrowDown');await p.keyboard.press('Shift+F10');
          assert.equal(await menu.getByRole('button',{name:'合并',exact:true}).count(),1);
          await p.keyboard.press('Escape');assert.equal(await menu.count(),0);
        }
        assert.equal((await list()).length,3);
        console.log('PASS',mode,'ordinary edit, only own rows, select, exact 3 s, explicit confirmation, scroll and early release cancellation');
      }finally{await context.close();}
    }
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
