'use strict';
// Production handlers with generated accounts and a fresh SQLite file, never the live site.
const assert=require('node:assert/strict');
const {once}=require('node:events');
const path=require('node:path'), os=require('node:os'), fs=require('node:fs');
const {chromium}=require('playwright');
const copySources=require('./test-server-sources.cjs');
const root=path.resolve(__dirname,'..');
const names=['惩罚男友大作战','女友心事悄悄话','情侣小冒险','情侣闹翻天'];
const keys=['neon','castle','dream','mint'];
async function fixture(run){
  const parent=fs.realpathSync(os.tmpdir()), dir=fs.mkdtempSync(path.join(parent,'couple-wheel-ui-'));
  const oldPort=process.env.COUPLE_PORT;
  let app,db,browser;
  try{
    copySources(dir);
    const src=path.join(root,'public'), pub=path.join(dir,'public');
    fs.mkdirSync(pub);
    for(const ent of fs.readdirSync(src,{withFileTypes:true})){
      if(ent.isFile()&&/\.(?:html|css|js|mjs|svg)$/.test(ent.name))fs.copyFileSync(path.join(src,ent.name),path.join(pub,ent.name),fs.constants.COPYFILE_EXCL);
    }
    fs.mkdirSync(path.join(pub,'couple-wheel-art'));
    for(const key of keys)fs.copyFileSync(path.join(src,'couple-wheel-art',key+'.webp'),path.join(pub,'couple-wheel-art',key+'.webp'),fs.constants.COPYFILE_EXCL);
    fs.appendFileSync(path.join(dir,'server.js'),'\nmodule.exports={server,seed:id=>sessions.set(id,{userId:id,expires:Date.now()+900000})};\n');
    fs.appendFileSync(path.join(dir,'database.js'),'\nmodule.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close()};\n');
    process.env.COUPLE_PORT='0';
    app=require(path.join(dir,'server.js'));db=require(path.join(dir,'database.js'));
    for(const [id,role] of [['synthetic-player','user'],['synthetic-admin','admin']]){
      db.addUser({id,username:id,displayName:id,role,active:true,salt:'synthetic',hash:'unused'});app.seed(id);
    }
    if(!app.server.listening)await once(app.server,'listening');
    const origin='http://127.0.0.1:'+app.server.address().port;
    browser=await chromium.launch({channel:'chrome',headless:true});
    async function pageAt(width,motion='reduce',configure=null){
      const ctx=await browser.newContext({viewport:{width,height:852},hasTouch:width<500,isMobile:width<500,reducedMotion:motion,serviceWorkers:'block'});
      await ctx.addCookies([{name:'couple_session',value:'synthetic-player',url:origin,httpOnly:true,sameSite:'Strict'}]);
      await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
      const page=await ctx.newPage();
      await page.addInitScript(()=>{Crypto.prototype.getRandomValues=function(a){a.fill(7);return a;};});
      if(configure)await configure(page);
      await page.goto(origin+'/#play',{waitUntil:'domcontentloaded'});
      return page;
    }
    await run({origin,pageAt});
  }finally{
    await browser?.close();
    if(app?.server.listening)await new Promise(resolve=>app.server.close(resolve));
    db?.closeFixture();
    assert.match(path.relative(parent,fs.realpathSync(dir)),/^couple-wheel-ui-[a-zA-Z0-9]+$/);
    fs.rmSync(dir,{recursive:true,force:true});
    if(oldPort===undefined)delete process.env.COUPLE_PORT;else process.env.COUPLE_PORT=oldPort;
  }
}
const visible=e=>e.waitFor({state:'visible'});
const hidden=e=>e.waitFor({state:'hidden'});
async function verify({origin,pageAt}){
  const game='/api/couple-wheel', admin='/api/admin/couple-wheel';
  const request=(url,who,body)=>fetch(origin+url,{method:body?'POST':'GET',headers:{
    ...(who?{cookie:'couple_session='+who}:{}),
    ...(body?{origin,'content-type':'application/json'}:{})
  },...(body?{body:JSON.stringify(body)}:{})});
  assert.equal((await request(game)).status,401);
  const player='synthetic-player', manager='synthetic-admin';
  const cfg=await (await request(game,player)).json();
  assert.deepEqual(cfg.themes.map(t=>t.name),names);
  for(const t of cfg.themes)assert.equal(t.slots.length,20);
  const draft=await (await request(admin,manager)).json();
  const t=draft.themes[0],slot=t.slots[7];
  const revision={action:'updateSlot',themeId:t.id,version:t.version,slotId:slot.id,fullText:'这条题面由合成管理员发布，在转盘和结果里须完全一样。'};
  assert.equal((await request(admin,player,revision)).status,403);
  const changed=await request(admin,manager,revision);
  assert.equal(changed.status,200);
  for(const key of keys){
    const image=await fetch(origin+'/couple-wheel-art/'+key+'.webp');
    assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/webp');
    const bytes=new Uint8Array(await image.arrayBuffer());assert.equal(Buffer.from(bytes.slice(8,12)).toString(),'WEBP');
  }
  const desktop=await pageAt(1280);
  const trigger=p=>p.locator('#play [data-play=talk]');
  await desktop.getByText('情侣大转盘',{exact:true}).first().waitFor();
  await trigger(desktop).click();
  await visible(desktop.locator('#coupleWheelDialog[open]'));
  await hidden(desktop.locator('#coupleWheelPage'));
  const go=p=>p.getByRole('button',{name:'开始转盘',exact:true});
  await go(desktop).click();
  await visible(desktop.locator('.wheel-result-full')); assert.equal((await desktop.locator('.wheel-result-full').innerText()).replace(/^任务[:：]\s*/,''),revision.fullText);
  assert.equal(await desktop.locator('.wheel-disk text').count(),20);
  assert.equal(await desktop.locator('.wheel-disk text').nth(7).textContent(),revision.fullText);

  const phone=await pageAt(393,'no-preference');
  await phone.getByText('情侣大转盘',{exact:true}).first().waitFor();
  await trigger(phone).tap();
  await visible(phone.locator('#coupleWheelPage'));
  assert.match(phone.url(),/#couple-wheel$/);
  await hidden(phone.locator('#coupleWheelDialog[open]'));
  const stage=phone.locator('.wheel-stage');
  assert.equal(await stage.evaluate(n=>n.getBoundingClientRect().width<=innerWidth+1 && innerWidth===393),true);
  const chooser=phone.getByRole('button',{name:/换个转盘|切换转盘主题/});
  for(let i=0;i<4;i++){
    await chooser.tap();
    await visible(phone.locator('#coupleWheelThemes'));
    assert.equal(await phone.locator('.wheel-theme-choice').count(),4);
    await phone.getByRole('button',{name:names[i],exact:true}).tap();
    await hidden(phone.locator('#coupleWheelThemes'));
    assert.equal(await stage.getAttribute('data-wheel-skin'),keys[i]);
  }
  const allSectorTexts=await phone.locator('.wheel-disk text').allTextContents();
  assert.deepEqual(allSectorTexts,cfg.themes[3].slots.map(slot=>slot.fullText));
  const goPhone=go(phone);
  await goPhone.tap();
  await phone.waitForFunction(()=>document.querySelector('.wheel-go').getAttribute('aria-busy')==='true');
  const moving=await phone.locator('.wheel-disk').getAttribute('style');
  await phone.waitForFunction(v=>document.querySelector('.wheel-disk').getAttribute('style')!==v,moving);
  await visible(phone.locator('.wheel-result-full')); assert.equal((await phone.locator('.wheel-result-full').innerText()).replace(/^任务[:：]\s*/,''),cfg.themes[3].slots[7].fullText);
  const rotation=Number((await phone.locator('.wheel-disk').getAttribute('style')).match(/rotate\(([-.\d]+)deg\)/)[1]);
  const selected=((Math.round(-rotation/18)%20)+20)%20;
  assert.equal(selected,7,'Displayed result must match angle under the stationary pointer');
  await phone.getByRole('button',{name:'返回一起玩',exact:true}).tap();
  await hidden(phone.locator('#coupleWheelPage'));
  assert.match(phone.url(),/#play$/);
  for(const [kind,key] of [['match','match'],['arcade','arcade']]){
    await phone.locator('#play [data-play='+kind+']').tap();
    const gameShell=phone.locator('#coupleMobileGame[data-game-kind='+key+']');
    await visible(gameShell);
    await hidden(phone.locator('#playDialog[open]'));
    await gameShell.getByRole('button',{name:'返回',exact:true}).tap();
    await hidden(gameShell);
  }
  console.log('PASS real isolated site: 4×20 presets, manager-only publish and full result, desktop dialog, mobile no backdrop, 4 skins local artwork, moving disk settles on matching sector, three top-left Back routes.');
}
module.exports={fixture};
if(require.main===module)fixture(verify).catch(e=>{console.error(e);process.exitCode=1;});
