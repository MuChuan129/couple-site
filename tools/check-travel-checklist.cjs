'use strict';

// Run against a new temporary production server, never 3010 or the real database.
const A = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const copySources = require('./test-server-sources.cjs');
const project = path.resolve(__dirname, '..');

async function fixture(run) {
  const parent = fs.realpathSync(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(parent, 'couple-travel-ui-'));
  const oldPort = process.env.COUPLE_PORT;
  let app, store, browser;
  try {
    copySources(dir);
    const pub = path.join(dir, 'public');
    fs.mkdirSync(pub);
    for (const name of ['index.html','space.css','together.js','motion.js','album-glass.js',
      'lake.svg','arcade.css','arcade.js','arcade-engine.js','arcade-rig.js','arcade-sprites.js',
      'match-three.css','match-three.js','diary.js','diary.css','login-altcha.js','altcha-local.js','layout-preview.html',
      'travel-checklist.js','travel-checklist.css','travel-note-gestures.js','travel-checklist-manage.js','travel-checklist-manage.css','couple-wheel.js','mobile-games.js']) {
      const src = path.join(project, 'public', name);
      if (fs.existsSync(src)) fs.copyFileSync(src,path.join(pub,name),fs.constants.COPYFILE_EXCL);
    }
    fs.appendFileSync(path.join(dir,'database.js'),
      '\nmodule.exports.setFixtureGender=(id,gender)=>db.prepare("UPDATE users SET gender=? WHERE id=?").run(gender,id);'+
      '\nmodule.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();};\n');
    fs.appendFileSync(path.join(dir,'server.js'),
      '\nmodule.exports={server,seed:(id)=>sessions.set(id,{userId:id,expires:Date.now()+600000})};\n');
    process.env.COUPLE_PORT = '0';
    app = require(path.join(dir,'server.js'));
    store = require(path.join(dir,'database.js'));
    for (const [id,gender,displayName] of [['fixture_male','male','合成甲'],['fixture_female','female','合成乙'],['fixture_outside','female','合成丙']]) {
      store.addUser({ id, username:id, displayName, role:'user', active:true, salt:'fixture', hash:'not-a-password' });
      store.setFixtureGender(id,gender);
      app.seed(id);
    }
    const one = 'fixture_male', two = 'fixture_female';
    store.together(one,{action:'invite',pair:null,publicId:store.together(two).me.publicId});
    store.together(two,{action:'accept',pair:null,username:one});
    A.ok(store.together(one).pair);
    if (!app.server.listening) await once(app.server,'listening');
    const origin = 'http://127.0.0.1:'+app.server.address().port;
    browser = await chromium.launch({channel:'chrome',headless:true});
    async function pageAs(id,width) {
      const context = await browser.newContext({
        viewport:{width,height:852},hasTouch:width<500,isMobile:width<500,serviceWorkers:'block'
      });
      await context.addCookies([{name:'couple_session',value:id,url:origin,httpOnly:true,sameSite:'Strict'}]);
      await context.route('**/*', route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      const page = await context.newPage();
      await page.goto(origin);
      return page;
    }
    await run({origin,one,two,pageAs});
  } finally {
    await browser?.close();
    if (app?.server.listening) await new Promise(resolve=>app.server.close(resolve));
    store?.closeFixture();
    const relative=path.relative(parent,fs.realpathSync(dir));
    A.match(relative,/^couple-travel-ui-[a-zA-Z0-9]+$/);
    fs.rmSync(dir,{recursive:true,force:true});
    if (oldPort===undefined) delete process.env.COUPLE_PORT;
    else process.env.COUPLE_PORT=oldPort;
  }
}

async function verify({origin,one,two,pageAs}) {
  const endpoint=origin+'/api/travel-checklist';
  const fetchAs=(user,body)=>fetch(endpoint,{
    method:body?'POST':'GET',
    headers:{...(user?{Cookie:'couple_session='+user}:{}),...(body?{Origin:origin,'Content-Type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  A.equal((await fetchAs()).status,401);
  const initial=await (await fetchAs(one)).json();
  A.ok(initial.preset);
  A.equal(initial.preset.categories.length,7);
  A.equal(initial.preset.categories.flatMap(c=>c.items).length,54);
  A.deepEqual(initial.trips,[]);
  const desktop=await pageAs(one,1280), mobile=await pageAs(two,393);
  const modal=p=>p.locator('#travelChecklistDialog');
  const paper=p=>modal(p).locator('.travel-paper');
  const manager=p=>modal(p).locator('[data-travel-management]');
  const group=p=>paper(p).locator('.travel-category-card').filter({hasText:'测试用品'});
  const managingGroup=p=>manager(p).locator('.travel-manage-category').filter({hasText:'测试用品'});
  const btn=(p,name)=>p.getByRole('button',{name,exact:true});
  const visible=loc=>loc.waitFor({state:'visible'});
  const hidden=loc=>loc.waitFor({state:'hidden'});
  const name='合成周末小旅行';
  async function edit(p,op,label,value){
    await btn(p,op).click();
    await p.getByLabel(label,{exact:true}).fill(value);
    await btn(p,'保存').click();
    await hidden(btn(p,'保存'));
  }
  const begin=p=>btn(p,'管理清单').click();
  const back=p=>btn(p,'返回清单').click();

  // Preset opens like an A4 document immediately; exact structure, real synthetic
  // pair identities, no example comments, and no spreadsheet controls on paper.
  await desktop.locator('#travelChecklistOpen').click();
  await visible(paper(desktop).getByText('身份证',{exact:true}));
  A.equal(await paper(desktop).locator('.travel-item').count(),54);
  A.equal(await paper(desktop).locator('button').count(),0);
  A.equal(await paper(desktop).locator('[data-travel-participants]').count(),1);
  A.match(await paper(desktop).locator('[data-travel-participants]').innerText(),/合成甲[\s\S]*合成乙/);
  await begin(desktop);
  await visible(manager(desktop));await hidden(paper(desktop));
  await edit(desktop,'使用出行模板','行程名称',name);
  await visible(manager(desktop).getByText('身份证',{exact:true}));
  const draft=await (await fetchAs(one)).json();
  A.equal(draft.trips.length,1);
  A.equal(draft.trips[0].shared,false);
  A.equal(draft.trips[0].name,name);
  A.deepEqual(draft.trips[0].notes.mine.groups,[]);
  await mobile.locator('#travelChecklistOpen').tap();
  await visible(paper(mobile).getByText('身份证',{exact:true}));
  A.equal(await mobile.locator('select[aria-label="切换行程"] option').filter({hasText:name}).count(),0);

  await edit(desktop,'添加分类','分类名称','测试用品');
  for(const entry of ['第一件','第二件','第三件']){
    await managingGroup(desktop).getByRole('button',{name:'添加项目',exact:true}).click();
    await desktop.getByLabel('项目名称',{exact:true}).fill(entry);
    await btn(desktop,'保存').click();await hidden(btn(desktop,'保存'));
  }
  await btn(desktop,'管理行程').click();
  await btn(desktop,'与另一半共享').click();
  await btn(desktop,'共享').click();
  await back(desktop);
  await visible(group(desktop).getByText('第一件',{exact:true}));
  const tripChoice=mobile.locator('select[aria-label="切换行程"]');
  // Exercise the visible control. The authenticated business path is the native change event in either mode.
  if(await tripChoice.isVisible())await tripChoice.selectOption({label:name});
  else {await modal(mobile).getByRole('combobox').tap();await modal(mobile).getByRole('option',{name,exact:true}).tap();}
  await visible(group(mobile).getByText('第一件',{exact:true}));
  A.equal((await (await fetchAs('fixture_outside')).json()).trips.length,0);
  for(const p of [mobile,desktop]){
    A.equal(await paper(p).getByRole('button',{name:/添加项目|管理项目|合并所选|拆分$/}).count(),0);
  }
  await edit(desktop,'编辑我的备注：第一件','备注','男方第一条');
  await edit(desktop,'编辑我的备注：第二件','备注','男方第二条');
  await edit(mobile,'编辑我的备注：第二件','备注','女方第二条');
  await edit(mobile,'编辑我的备注：第三件','备注','女方第三条');

  // Use native mobile touch delivery, not mouse actions on a "mobile" page.
  const cdp=await mobile.context().newCDPSession(mobile);
  async function touchHold(target,ms){
    await target.scrollIntoViewIfNeeded();
    const p=await target.boundingBox();A.ok(p);
    const touchPoints=[{x:p.x+p.width/2,y:p.y+p.height/2}];
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints});
    await new Promise(resolve=>setTimeout(resolve,ms));
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
  const control=(p,item)=>btn(p,'编辑我的备注：'+item);
  const menu=p=>modal(p).locator('.travel-note-menu');
  await touchHold(control(mobile,'第二件'),580);
  await control(mobile,'第三件').tap();
  await visible(group(mobile).locator('[data-travel-selected]').first());
  A.equal(await menu(mobile).count(),0);
  await touchHold(control(mobile,'第二件'),3120);
  await menu(mobile).getByRole('button',{name:'合并',exact:true}).tap();
  const female=group(mobile).locator('td.travel-col-female[rowspan="2"]');
  await visible(female);
  A.match(await female.innerText(),/女方第二条[\s\S]*女方第三条/);

  const first=control(desktop,'第一件'),second=control(desktop,'第二件');
  async function mouseHold(target,ms){
    await target.scrollIntoViewIfNeeded();
    const p=await target.boundingBox();A.ok(p);
    await desktop.mouse.move(p.x+p.width/2,p.y+p.height/2);
    await desktop.mouse.down();
    await new Promise(resolve=>setTimeout(resolve,ms));
    await desktop.mouse.up();
  }
  await first.scrollIntoViewIfNeeded();await second.scrollIntoViewIfNeeded();
  const start=await first.boundingBox(),end=await second.boundingBox();
  A.ok(start&&end);
  await desktop.mouse.move(start.x+start.width/2,start.y+start.height/2);
  await desktop.mouse.down();
  await desktop.mouse.move(end.x+end.width/2,end.y+end.height/2,{steps:10});
  await desktop.mouse.up();
  A.equal(await group(desktop).locator('[data-travel-selected]').count(),2);
  await mouseHold(first,180);
  A.equal(await menu(desktop).count(),0,'release before 3 seconds cannot reveal action');
  await mouseHold(first,3120);
  await menu(desktop).getByRole('button',{name:'合并',exact:true}).click();
  const male=group(desktop).locator('td.travel-col-male[rowspan="2"]');
  await visible(male);
  A.match(await male.innerText(),/男方第一条[\s\S]*男方第二条/);
  await visible(group(mobile).locator('td[data-note-owner="partner"][rowspan="2"]').getByText(/男方第一条/));
  for(const p of [desktop,mobile])A.equal(await paper(p).locator('td[data-note-owner="partner"] button').count(),0);

  const small=await pageAs(two,320);
  await small.locator('#travelChecklistOpen').tap();
  for(const p of [mobile,small]){
    const table=paper(p).locator('table.travel-table').first();
    await visible(table);
    A.deepEqual(await table.locator('col').evaluateAll(nodes=>nodes.map(n=>n.className)),['travel-col-items','travel-col-male','travel-col-female']);
    A.equal(await modal(p).evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);
    A.equal(await table.evaluate(n=>n.getBoundingClientRect().right<=innerWidth+1),true);
  }

  await edit(desktop,'编辑合并备注：第一件','合并备注','两件统一带上');
  await mouseHold(btn(desktop,'编辑合并备注：第一件'),3120);
  await menu(desktop).getByRole('button',{name:'拆分',exact:true}).click();
  await visible(control(desktop,'第一件'));
  A.match(await control(desktop,'第一件').innerText(),/两件统一带上/);
  await visible(female);

  const mirror=await pageAs(one,1280);
  await mirror.locator('#travelChecklistOpen').click();
  await control(desktop,'第一件').click();
  const scratch=desktop.getByLabel('备注',{exact:true});
  await scratch.fill('保留尚未保存的草稿');
  await edit(mirror,'编辑我的备注：第一件','备注','另一页刚保存');
  await new Promise(resolve=>setTimeout(resolve,3700));
  await btn(desktop,'保存').click();
  await visible(desktop.locator('.travel-edit-error').getByText(/草稿仍在/));
  A.equal(await scratch.inputValue(),'保留尚未保存的草稿');
  await btn(desktop,'取消').click();
  await visible(group(desktop).getByText('另一页刚保存',{exact:true}));
  await mirror.context().close();

  await begin(mobile);
  await visible(manager(mobile));await hidden(paper(mobile));
  await btn(mobile,'管理项目：第三件').tap();
  await edit(mobile,'改名','项目名称','第三件已改');
  await back(mobile);
  await visible(group(desktop).getByText('第三件已改',{exact:true}));
  await begin(desktop);
  await btn(desktop,'管理行程').click();
  await btn(desktop,'取消共享').click();
  await btn(desktop,'取消共享').click();
  await hidden(group(mobile));
  console.log('PASS real isolated 2-user A4: ordered immutable 54 rows, separate management, actual touch/mouse 3s, independent notes/split, 393/320, cross-tab conflict + revoke');
}
fixture(verify).catch(error=>{console.error(error);process.exitCode=1;});
