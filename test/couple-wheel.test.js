'use strict';

const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const test=require('node:test');
const {once}=require('node:events');
const {DatabaseSync}=require('node:sqlite');
const copyTestServerSources=require('../tools/test-server-sources.cjs');
const createWheel=require('../couple-wheel');

function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const transaction=fn=>{
    db.exec('BEGIN IMMEDIATE');
    try{fn();db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
  };
  return {db,transaction,wheel:createWheel(db,transaction)};
}
const find=(snapshot,id)=>snapshot.themes.find(theme=>theme.id===id);
function forTheme(wheel,themeId,action,body={}){
  return wheel.change({action,themeId,version:find(wheel.admin(),themeId).version,...body});
}
function rejects(run,status,code){
  assert.throws(run,e=>e.status===status&&(!code||e.code===code));
}

test('four reference themes seed every clockwise slot with separate provenance and no storefront writes',t=>{
  const {wheel}=fixture(t);
  const player=wheel.player(),admin=wheel.admin();
  assert.deepEqual(player.themes.map(t=>[t.id,t.name,t.slots.length]),[
    ['neon','惩罚男友大作战',20],['castle','女友心事悄悄话',20],['dream','情侣小冒险',20],['mint','情侣闹翻天',20]
  ]);
  assert.ok(admin.themes.every(theme=>theme.version===0&&theme.enabled));
  assert.ok(admin.themes.every(theme=>new Set(theme.slots.map(slot=>slot.id)).size===20));
  assert.deepEqual(new Set(admin.themes.flatMap(t=>t.slots.map(slot=>slot.source))),new Set(['verified','completed','adapted']));
  for(const theme of player.themes){
    assert.equal(Object.hasOwn(theme,'version'),false);
    assert.deepEqual(theme.slots,find(admin,theme.id).slots.map(({id,fullText,source})=>{
      assert.ok(source);return {id,fullText};
    }));
    for(const slot of theme.slots){
      assert.deepEqual(Object.keys(slot).sort(),['fullText','id']);
      assert.ok([...slot.fullText].length<=160&&!/…|\.\.\./.test(slot.fullText));
    }
  }
  assert.deepEqual(find(player,'neon').slots.filter((_,i)=>[0,5,10,15].includes(i)).map(s=>s.fullText),
    ['给我买个小蛋糕','两个人愿意就牵着手散步一百米。不方便走路，就一起坐一会儿。','面壁思过10分钟','买一杯奶茶']);
  assert.deepEqual(find(player,'castle').slots.filter((_,i)=>[0,5,10,15].includes(i)).map(s=>s.fullText),
    ['有多喜欢我？','有没有内心想实践的小愿望，想不想和我一起实现？','愿不愿意在不同的地方约会？说一个想去的地方。','愿不愿意一直跟我在一起，慢慢实现我们的计划？']);
  assert.deepEqual(find(player,'dream').slots.filter((_,i)=>[0,5,10,15].includes(i)).map(s=>s.fullText),
    ['把饼干托在手里，给对方演一段夸张的饼干广告，别叼在嘴里。','双方都愿意就把被子松松披在肩上数十秒，不遮脸也不限制动作。','两个人都愿意的话，在对方手掌心用指尖画个小图，让对方猜。可以举手跳过。','用手传一张纸片，约好不说话，看能不能默契接住。不要把纸放进嘴里。']);
  assert.deepEqual(find(player,'mint').slots.filter((_,i)=>[0,5,10,15].includes(i)).map(s=>s.fullText),
    ['模仿电影中的动作','拿毛绒玩具向对方招手。对方愿意的话，可以轻碰一下手背。','播放一首音乐继续转','跪着深情的看着对方']);
  assert.equal(find(player,'mint').slots[9].fullText,'说出自己怕痒的地方让对方亲吻');
  assert.equal(find(admin,'neon').slots[6].source,'adapted');
  assert.ok(!Object.hasOwn(wheel,'spin'));
});

test('publishing is atomic, optimistic, persistent, ordered, and keeps published source honest',t=>{
  const {db,transaction,wheel}=fixture(t);
  let scene=forTheme(wheel,'mint','renameTheme',{name:'  合成晚安游戏  '});
  assert.equal(find(scene,'mint').name,'合成晚安游戏');
  rejects(()=>forTheme(wheel,'mint','toggleTheme',{version:0,enabled:false}),409,'couple-wheel-conflict');
  forTheme(wheel,'mint','toggleTheme',{enabled:false});
  assert.equal(find(wheel.player(),'mint'),undefined);
  assert.equal(find(wheel.admin(),'mint').enabled,false);
  forTheme(wheel,'mint','toggleTheme',{enabled:true});
  const theme=find(wheel.admin(),'neon');
  const original=theme.slots[0];
  let candidate=forTheme(wheel,'neon','updateSlot',{slotId:original.id,fullText:original.fullText});
  assert.equal(find(candidate,'neon').version,theme.version);
  assert.equal(find(candidate,'neon').slots[0].source,'verified');
  candidate=forTheme(wheel,'neon','updateSlot',{slotId:original.id,fullText:'这是合成测试结果'});
  assert.deepEqual(find(candidate,'neon').slots[0],{id:original.id,fullText:'这是合成测试结果',source:'custom'});
  const creation=forTheme(wheel,'neon','createSlot',{fullText:'合成换行一\n合成换行二'});
  const inserted=find(creation,'neon').slots.at(-1);
  assert.equal(inserted.source,'custom');
  const ids=find(creation,'neon').slots.map(s=>s.id);
  rejects(()=>forTheme(wheel,'neon','reorderSlots',{slotIds:ids.slice(0,-1).concat(ids[0])}),400);
  rejects(()=>forTheme(wheel,'neon','createSlot',{fullText:'太'.repeat(161)}),400);
  rejects(()=>forTheme(wheel,'neon','createSlot',{fullText:'合成\u0000文本'}),400);
  rejects(()=>forTheme(wheel,'neon','updateSlot',{slotId:'mint-01',fullText:'错误范围'}),404);
  const rearranged=forTheme(wheel,'neon','reorderSlots',{slotIds:ids.slice().reverse()});
  assert.deepEqual(find(rearranged,'neon').slots.map(s=>s.id),ids.slice().reverse());
  assert.equal(find(wheel.player(),'neon').slots[0].id,inserted.id);
  const ordered=wheel.admin().themes.map(t=>({id:t.id,version:t.version})).reverse();
  const stale=ordered.map(x=>({...x}));
  stale[2].version=999;
  rejects(()=>wheel.change({action:'reorderThemes',themes:stale}),409,'couple-wheel-conflict');
  assert.deepEqual(wheel.player().themes.map(t=>t.id),['neon','castle','dream','mint']);
  wheel.change({action:'reorderThemes',themes:ordered});
  assert.deepEqual(wheel.player().themes.map(t=>t.id),ordered.map(t=>t.id));
  for(const {id:slotId} of find(wheel.admin(),'mint').slots)forTheme(wheel,'mint','deleteSlot',{slotId});
  const persisted=createWheel(db,transaction);
  assert.equal(find(persisted.admin(),'mint').slots.length,0);
  assert.equal(find(persisted.player(),'mint'),undefined);
  assert.equal(find(persisted.admin(),'mint').name,'合成晚安游戏');
  assert.equal(find(persisted.player(),'neon').slots[0].id,inserted.id);
});

test('canonical content reads existing disk rows without migration, and never publishes a second label',t=>{
  const {db,transaction,wheel}=fixture(t);
  const tag='旧版短名（不再显示）', sentence='之前管理员修改过的完整文案。\n这一行也保留。', original=find(wheel.admin(),'neon');
  const slots=original.slots.map(s=>({...s,shortLabel:tag}));
  slots[0].fullText=sentence;slots[0].source='custom';
  db.prepare('UPDATE couple_wheel_themes SET name=?,enabled=0,sort_order=?,version=?,slots_json=? WHERE id=?')
    .run('之前已保存的主题',8,42,JSON.stringify(slots),'neon');
  const raw=()=>db.prepare('SELECT id,name,enabled,sort_order,version,slots_json FROM couple_wheel_themes WHERE id=?').get('neon');
  const prior=raw();
  const installed=createWheel(db,transaction);
  const saved=find(installed.admin(),'neon');
  assert.equal(saved.name,prior.name);
  assert.equal(saved.version,42);
  assert.equal(saved.enabled,false);
  assert.equal(installed.admin().themes.at(-1).id,'neon');
  assert.equal(find(installed.player(),'neon'),undefined);
  assert.deepEqual(saved.slots.map(s=>s.id),slots.map(s=>s.id));
  assert.deepEqual(saved.slots[0],{id:slots[0].id,fullText:sentence,source:'custom'});
  assert.deepEqual(raw(),prior,'Opening existing data does not write or reseed anything');
  rejects(()=>forTheme(installed,'neon','updateSlot',{slotId:slots[0].id,shortLabel:'旧的另一个标签',fullText:sentence}),400);
  assert.deepEqual(raw(),prior);
  forTheme(installed,'neon','toggleTheme',{enabled:true});
  assert.deepEqual(find(installed.player(),'neon').slots[0],{id:slots[0].id,fullText:sentence});
  forTheme(installed,'neon','updateSlot',{slotId:slots[0].id,fullText:'后续修改：两处都用这一段。'});
  const revised=JSON.parse(raw().slots_json);
  assert.equal(revised[0].shortLabel,tag,'Unsent legacy field is not physically removed');
  assert.equal(revised[0].fullText,'后续修改：两处都用这一段。');
  assert.equal(find(installed.player(),'neon').slots[0].fullText,revised[0].fullText);
  const newText='兼容的相同文字';
  const compat=forTheme(installed,'neon','createSlot',{shortLabel:newText,fullText:newText});
  const tail=find(compat,'neon').slots.at(-1);
  assert.equal(tail.fullText,newText);
  assert.equal(Object.hasOwn(JSON.parse(raw().slots_json).at(-1),'shortLabel'),false);
});

test('real loopback policy: auth-only reads, admin-only edits, missing and non-allowlisted static files',async t=>{
  const parent=fs.realpathSync(os.tmpdir());
  const target=fs.mkdtempSync(path.join(parent,'couple-wheel-test-'));
  const resolved=fs.realpathSync(target);
  assert.match(path.relative(parent,resolved),/^couple-wheel-test-[\w-]+$/);
  const prior=process.env.COUPLE_PORT;
  let app,store;
  t.after(async()=>{
    if(app?.server.listening) await new Promise((resolve,reject)=>app.server.close(error=>error?reject(error):resolve()));
    store?.closeFixture();
    if(prior===undefined)delete process.env.COUPLE_PORT;else process.env.COUPLE_PORT=prior;
    assert.match(path.relative(parent,fs.realpathSync(target)),/^couple-wheel-test-[\w-]+$/);
    fs.rmSync(target,{recursive:true,force:true});
  });
  copyTestServerSources(target);
  fs.appendFileSync(path.join(target,'database.js'),'\nmodule.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();};\n');
  fs.appendFileSync(path.join(target,'server.js'),'\nmodule.exports={server,seed:(sid,userId)=>sessions.set(sid,{userId,expires:Date.now()+60000})};\n');
  const pub=path.join(target,'public');
  fs.mkdirSync(path.join(pub,'couple-wheel-art'),{recursive:true});
  const marker='// synthetic fixture asset only';
  for(const file of ['couple-wheel.js','admin-couple-wheel.js','mobile-games.js','mobile-games.css','couple-wheel.css'])
    fs.writeFileSync(path.join(pub,file),marker);
  const image=Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/vuUAAA=','base64');
  for(const file of ['castle.webp','unlisted.webp'])fs.writeFileSync(path.join(pub,'couple-wheel-art',file),image);
  fs.writeFileSync(path.join(pub,'couple-wheel-art','dream.webp'),'not a WebP');
  process.env.COUPLE_PORT='0';
  store=require(path.join(target,'database.js'));
  for(const [id,role] of [['wheel-member','user'],['wheel-admin','admin']])store.addUser({id,username:id,
    displayName:'合成转盘测试',role,active:true,salt:'unused-test-only',hash:'unused-test-only'});
  app=require(path.join(target,'server.js'));
  if(!app.server.listening)await once(app.server,'listening');
  app.seed('fixture-wheel-member','wheel-member');app.seed('fixture-wheel-admin','wheel-admin');
  const origin='http://127.0.0.1:'+app.server.address().port;
  const ordinary='/api/couple-wheel',admin='/api/admin/couple-wheel';
  const get=(route,role)=>fetch(origin+route,{headers:role?{cookie:'couple_session=fixture-wheel-'+role}:{}});
  const post=(route,role,body,extra={})=>fetch(origin+route,{method:'POST',headers:{'content-type':'application/json',
    origin,...(role?{cookie:'couple_session=fixture-wheel-'+role}:{}),...extra},body:JSON.stringify(body)});
  const rename={action:'renameTheme',themeId:'neon',version:0,name:'当前已发布的合成标题'};
  assert.equal((await get(ordinary)).status,401);
  assert.equal((await get(admin)).status,401);
  assert.equal((await get(admin,'member')).status,403);
  assert.equal((await post(ordinary,'member',rename)).status,405);
  assert.equal((await post(admin,'member',rename)).status,403);
  assert.equal((await post(admin,'admin',rename,{'sec-fetch-site':'cross-site'})).status,403);
  assert.equal((await post(admin,'admin',rename,{origin:'https://wrong.invalid'})).status,403);
  assert.equal((await post(admin,'admin',rename,{'content-type':'text/plain'})).status,415);
  const initial=await get(ordinary,'member');
  assert.equal(initial.headers.get('cache-control'),'private, no-store');
  assert.equal(initial.headers.get('vary'),'Cookie');
  assert.equal((await initial.json()).themes[0].name,'惩罚男友大作战');
  const result=await post(admin,'admin',rename);
  assert.equal(result.status,200);
  assert.equal((await result.json()).themes[0].slots[0].source,'verified');
  const conflict=await post(admin,'admin',rename);
  assert.equal(conflict.status,409);
  assert.equal((await conflict.json()).code,'couple-wheel-conflict');
  assert.equal((await (await get(ordinary,'member')).json()).themes[0].name,rename.name);
  const savedText='真实 HTTP 合成内容：两个位置用同一句。';
  const write=await post(admin,'admin',{action:'createSlot',themeId:'neon',version:1,fullText:savedText});
  assert.equal(write.status,200);
  const adminSlot=(await write.json()).themes[0].slots.at(-1);
  const playerSlot=(await (await get(ordinary,'member')).json()).themes[0].slots.at(-1);
  assert.deepEqual(adminSlot,{id:playerSlot.id,fullText:savedText,source:'custom'});
  assert.deepEqual(playerSlot,{id:adminSlot.id,fullText:savedText});
  for(const file of ['/couple-wheel.js','/admin-couple-wheel.js','/mobile-games.js','/mobile-games.css','/couple-wheel.css']){
    const asset=await get(file);
    assert.equal(asset.status,200);
    assert.equal(await asset.text(),marker);
  }
  const art=await get('/couple-wheel-art/castle.webp');
  assert.equal(art.headers.get('content-type'),'image/webp');
  assert.deepEqual(Buffer.from(await art.arrayBuffer()),image);
  for(const file of ['unlisted.webp','dream.webp','mint.webp'])
    assert.equal((await get('/couple-wheel-art/'+file,'member')).status,404);
  assert.equal((await get('/health')).status,200);
});
