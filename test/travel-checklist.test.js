'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {Readable}=require('node:stream');
const createTravel=require('../travel-checklist');

const A='fixture-user-a',B='fixture-user-b',C='fixture-user-c';
const PAIR='fixture-first-pair';
function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT, display_name TEXT, gender TEXT, active INTEGER);
    CREATE TABLE pairs(id TEXT PRIMARY KEY,a TEXT REFERENCES users(id),b TEXT REFERENCES users(id));
  `);
  const user=db.prepare('INSERT INTO users VALUES(?,?,?,?,?)');
  user.run(A,'fixture-alice','合成春','female',1);
  user.run(B,'fixture-bob','合成山','male',1);
  user.run(C,'fixture-other','合成旅人','male',1);
  db.prepare('INSERT INTO pairs VALUES(?,?,?)').run(PAIR,A,B);
  const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{fn();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}};
  const service=createTravel(db,tx);
  const raw=(me,body)=>service.mutate(me,{pair:service.read(me).pair,expectedUserId:me,...body});
  const getTrip=(me,tripId)=>service.read(me).trips.find(trip=>trip.id===tripId);
  const write=(me,tripId,action,args={})=>{
    const view=getTrip(me,tripId);
    return raw(me,{tripId,action,structureVersion:view?.structureVersion,noteVersion:view?.notes.mine.version,...args});
  };
  function structure(me=A){
    const tripId=raw(me,{action:'createTrip',name:'两天一夜'}).selectedTripId;
    for(const name of ['行前','途中'])write(me,tripId,'createCategory',{name});
    const [start,trip]=getTrip(me,tripId).categories.map(c=>c.id);
    for(const name of ['证件','车票','耳机','充电器'])write(me,tripId,'createItem',{name,categoryId:start});
    write(me,tripId,'createItem',{name:'地图',categoryId:trip});
    const [a,b,c,d]=getTrip(me,tripId).categories[0].items.map(i=>i.id);
    const e=getTrip(me,tripId).categories[1].items[0].id;
    return {tripId,start,trip,a,b,c,d,e};
  }
  return {db,tx,service,raw,getTrip,write,structure};
}
function denied(run,status,code){
  let error;
  assert.throws(run,e=>{error=e;return e.status===status&&(!code||e.code===code);});
  return error;
}

test('immutable reference checklist is immediately visible and copies into a private fresh draft',t=>{
  const {db,service,raw,getTrip,write,structure}=fixture(t);
  const source=service.read(A);
  const preview=source.preset;
  assert.equal(preview.id,'travel-beijing-preset');
  assert.equal(preview.name,'出行带什么');
  assert.equal(preview.readOnly,true);
  assert.equal(preview.owned,false);
  assert.equal(preview.shared,false);
  assert.deepEqual(preview.notes,{mine:{version:0,groups:[]},partner:null});
  assert.equal(service.read(C).preset,null);
  assert.deepEqual(service.read(B).preset,preview);
  assert.equal(db.prepare('SELECT count(*) AS n FROM travel_checklist_trips').get().n,0);
  assert.deepEqual(preview.categories.map(c=>c.name),['证件类','洗漱用品（小样）','化妆护肤','服饰类','电子产品','其他','北京景点']);
  assert.deepEqual(preview.categories.map(c=>c.items.length),[4,7,8,7,6,7,15]);
  assert.deepEqual(preview.categories[0].items.map(x=>x.name),['身份证','驾驶证','少量现金','护照']);
  assert.deepEqual(preview.categories[6].items.slice(10).map(x=>x.name),['颐和园','圆明园','圆明园','清华北大','环球影城']);
  const ids=trip=>new Set(trip.categories.flatMap(c=>[c.id,...c.items.map(i=>i.id)]));
  assert.equal(ids(preview).size,61);
  denied(()=>raw(C,{action:'createFromPreset'}),403,'travel-no-pair');
  denied(()=>raw(A,{action:'createFromPreset',name:''}),400);
  denied(()=>write(A,preview.id,'setNote',{itemId:preview.categories[0].items[0].id,text:'不能变更原预设'}),404);
  const {tripId:oldTrip,a}=structure();
  write(A,oldTrip,'setNote',{itemId:a,text:'保留既有私人备注'});
  const first=raw(A,{action:'createFromPreset'});
  const created=getTrip(A,first.selectedTripId);
  const second=raw(A,{action:'createFromPreset',name:'自定义北京行'});
  assert.equal(created.name,preview.name);
  assert.equal(created.owned,true);
  assert.equal(created.shared,false);
  assert.equal(created.readOnly,undefined);
  assert.equal(getTrip(B,created.id),undefined);
  assert.deepEqual(created.notes,preview.notes);
  const namesOf=trip=>trip.categories.map(c=>[c.name,c.items.map(i=>i.name)]);
  assert.deepEqual(namesOf(created),namesOf(preview));
  assert.deepEqual(namesOf(getTrip(A,second.selectedTripId)),namesOf(preview));
  assert.equal(getTrip(A,second.selectedTripId).name,'自定义北京行');
  for(const key of ids(created))assert.ok(!ids(preview).has(key)&&!ids(getTrip(A,second.selectedTripId)).has(key));
  write(A,created.id,'renameCategory',{categoryId:created.categories[0].id,name:'我自己的分类'});
  write(A,created.id,'setNote',{itemId:created.categories[0].items[0].id,text:'自己的备注'});
  assert.deepEqual(service.read(A).preset,preview);
  assert.equal(getTrip(A,oldTrip).notes.mine.groups[0].text,'保留既有私人备注');
  assert.equal(db.prepare('SELECT count(*) AS n FROM travel_checklist_trips').get().n,3);
});

test('travel checklist drafts, shared edits, scoped snapshots and structure-only copies',t=>{
  const {db,tx,service,raw,getTrip,write,structure}=fixture(t);
  assert.deepEqual(service.read(A).trips,[]);
  assert.equal(service.read(A).partner.id,B);
  assert.equal(service.read(C).pair,null);
  assert.equal(service.read(C).partner,null);
  denied(()=>service.read('fixture-anonymous'),401);
  denied(()=>raw(C,{action:'createTrip',name:'越权'}),403,'travel-no-pair');
  const {tripId,trip,start,a, b}=structure();
  write(A,tripId,'setNote',{itemId:a,text:'私人单列'});
  assert.equal(getTrip(A,tripId).notes.partner,null);
  assert.deepEqual(service.read(B).trips,[]);
  denied(()=>write(B,tripId,'copyTrip'),404);
  write(A,tripId,'setShared',{shared:true});
  assert.equal(getTrip(B,tripId).owned,false);
  assert.deepEqual(getTrip(B,tripId).notes.partner.groups,[{itemIds:[a],text:'私人单列'}]);
  denied(()=>write(B,tripId,'setShared',{shared:false}),403);
  denied(()=>write(B,tripId,'deleteTrip'),403);
  write(B,tripId,'renameTrip',{name:'海边周末'});
  write(B,tripId,'renameCategory',{categoryId:trip,name:'旅途中'});
  write(B,tripId,'renameItem',{itemId:b,name:'往返车票'});
  write(B,tripId,'moveCategory',{categoryId:trip,direction:-1});
  assert.deepEqual(getTrip(A,tripId).categories.map(c=>c.id),[trip,start]);
  assert.equal(getTrip(A,tripId).categories[1].items[1].name,'往返车票');
  write(B,tripId,'moveItem',{itemId:b,direction:-1});
  assert.deepEqual(getTrip(A,tripId).categories[1].items.slice(0,2).map(i=>i.id),[b,a]);
  write(B,tripId,'setNote',{itemId:b,text:'另一列'});
  const copy=write(B,tripId,'copyTrip',{name:'复制旅行'}).selectedTripId;
  const copied=getTrip(B,copy);
  assert.equal(copied.name,'复制旅行');
  assert.equal(copied.owned,true);
  assert.equal(copied.shared,false);
  assert.ok(copied.categories.every(c=>![trip,start].includes(c.id)));
  assert.deepEqual(copied.categories.map(c=>c.items.map(i=>i.name)),
    getTrip(B,tripId).categories.map(c=>c.items.map(i=>i.name)));
  assert.deepEqual(copied.notes,{mine:{version:0,groups:[]},partner:null});
  assert.equal(getTrip(A,copy),undefined);
  write(A,tripId,'setShared',{shared:false});
  assert.equal(getTrip(B,tripId),undefined);
  assert.equal(getTrip(A,tripId).notes.partner,null);
  denied(()=>write(B,tripId,'setNote',{itemId:a,text:'不能并入私密草稿'}),404);
  write(A,tripId,'setShared',{shared:true});
  assert.equal(getTrip(A,tripId).notes.partner.groups[0].text,'另一列');
  assert.equal(createTravel(db,tx).read(A).trips[0].name,'海边周末');
  db.prepare('UPDATE users SET active=0 WHERE id=?').run(B);
  assert.deepEqual(service.read(A).trips,[]);
  denied(()=>service.read(B),401);
  db.prepare('UPDATE users SET active=1 WHERE id=?').run(B);
  db.prepare('DELETE FROM pairs WHERE id=?').run(PAIR);
  assert.deepEqual(service.read(A).trips,[]);
  db.prepare('INSERT INTO pairs VALUES(?,?,?)').run('fixture-second-pair',A,B);
  assert.deepEqual(service.read(A).trips,[]);
  assert.deepEqual(service.read(B).trips,[]);
  denied(()=>raw(A,{pair:PAIR,action:'createTrip',name:'过期连接'}),409,'travel-conflict');
  assert.equal(db.prepare('SELECT count(*) AS n FROM travel_checklist_trips').get().n,2);
});

test('only each column writes; independent versions, contiguous merges and split preserve current text',t=>{
  const {getTrip,write,raw,structure}=fixture(t);
  const {tripId,trip,a,b,c,e}=structure();
  write(A,tripId,'setShared',{shared:true});
  const seenA=getTrip(A,tripId), seenB=getTrip(B,tripId);
  const a0=seenA.notes.mine.version, b0=seenB.notes.mine.version;
  write(A,tripId,'setNote',{itemId:a,text:'带好证件',noteVersion:a0});
  write(B,tripId,'setNote',{itemId:a,text:'另一半的独立备注',noteVersion:b0});
  denied(()=>write(A,tripId,'setNote',{itemId:b,text:'旧写入',noteVersion:a0}),409,'travel-conflict');
  denied(()=>write(A,tripId,'setNote',{itemId:b,text:'不可以',ownerId:B}),403);
  denied(()=>write(A,tripId,'setNote',{itemId:b,text:'不可以',expectedUserId:B}),409,'travel-session-changed');
  assert.equal(getTrip(A,tripId).notes.partner.groups[0].text,'另一半的独立备注');
  write(A,tripId,'setNote',{itemId:b,text:'纸票'});
  denied(()=>write(A,tripId,'mergeNotes',{itemIds:[a,c]}),400);
  denied(()=>write(A,tripId,'mergeNotes',{itemIds:[c,e]}),400);
  denied(()=>write(A,tripId,'mergeNotes',{itemIds:[b,a]}),400);
  write(A,tripId,'mergeNotes',{itemIds:[a,b]});
  assert.deepEqual(getTrip(A,tripId).notes.mine.groups,[{itemIds:[a,b],text:'带好证件\n纸票'}]);
  denied(()=>write(A,tripId,'mergeNotes',{itemIds:[b,c]}),400);
  denied(()=>write(B,tripId,'moveItem',{itemId:b,direction:1}),409,'travel-merged-order');
  const ownVersion=getTrip(A,tripId).notes.mine.version;
  write(B,tripId,'renameTrip',{name:'另一视图的结构更新'});
  write(A,tripId,'setNote',{itemId:b,text:'改后首行\n改后尾行',noteVersion:ownVersion,structureVersion:seenA.structureVersion});
  write(A,tripId,'splitNote',{itemId:b});
  assert.deepEqual(getTrip(A,tripId).notes.mine.groups,[{itemIds:[a],text:'改后首行\n改后尾行'}]);
  assert.deepEqual(getTrip(B,tripId).notes.mine.groups,[{itemIds:[a],text:'另一半的独立备注'}]);
  write(B,tripId,'moveItem',{itemId:b,direction:1});
  denied(()=>write(A,tripId,'renameTrip',{name:'不会盖掉新结构',structureVersion:seenA.structureVersion}),409,'travel-conflict');
  write(A,tripId,'setNote',{itemId:e,text:'第二分类的备注'});
  const untouchedColumn=getTrip(A,tripId).notes.mine.version;
  write(B,tripId,'moveCategory',{categoryId:trip,direction:-1});
  write(B,tripId,'deleteItem',{itemId:c});
  assert.equal(getTrip(A,tripId).notes.mine.version,untouchedColumn,'No metadata-only revision in the untouched column');
  assert.equal(getTrip(A,tripId).notes.mine.groups[0].itemIds[0],e);
  denied(()=>write(A,tripId,'setNote',{itemId:a,text:'太'.repeat(2001)}),400);
  denied(()=>raw(A,{action:'createTrip',name:'\u0001无效'}),400);
});

test('destructive confirmation covers both columns and rejects prior tokens after intervening edits',t=>{
  const {getTrip,write,structure}=fixture(t);
  const {tripId,a,b,start}=structure();
  write(A,tripId,'setShared',{shared:true});
  write(B,tripId,'setNote',{itemId:a,text:'另一半先写的东西'});
  write(A,tripId,'setNote',{itemId:a,text:'主侧'});
  write(A,tripId,'mergeNotes',{itemIds:[a,b]});
  const challenge=denied(()=>write(A,tripId,'deleteItem',{itemId:a}),409,'travel-delete-confirmation');
  assert.equal(challenge.noteCount,2);
  assert.match(challenge.confirmToken,/^[0-9a-f]{64}$/);
  assert.equal(getTrip(A,tripId).categories[0].items[0].id,a);
  write(B,tripId,'setNote',{itemId:a,text:'确认期间编辑了注意事项'});
  const refreshed=denied(()=>write(A,tripId,'deleteItem',{itemId:a,confirmToken:challenge.confirmToken}),409,'travel-delete-confirmation');
  assert.notEqual(refreshed.confirmToken,challenge.confirmToken);
  write(A,tripId,'deleteItem',{itemId:a,confirmToken:refreshed.confirmToken});
  assert.deepEqual(getTrip(A,tripId).notes.mine.groups,[{itemIds:[b],text:'主侧'}]);
  assert.deepEqual(getTrip(B,tripId).notes.mine.groups,[]);
  const cat=denied(()=>write(B,tripId,'deleteCategory',{categoryId:start}),409,'travel-delete-confirmation');
  write(B,tripId,'deleteCategory',{categoryId:start,confirmToken:cat.confirmToken});
  assert.equal(getTrip(A,tripId).categories.some(c=>c.id===start),false);
  assert.deepEqual(getTrip(A,tripId).notes.mine.groups,[]);
  write(A,tripId,'deleteTrip');
  assert.equal(getTrip(A,tripId),undefined);
});

test('actual HTTP handler fences origin, session, optimistic version, token and private response',async t=>{
  const {service}=fixture(t);
  const source=fs.readFileSync(path.join(__dirname,'../server.js'),'utf8');
  const accounts=new Map([[A,{id:A,active:true,role:'user'}],[B,{id:B,active:true,role:'user'}]]);
  const fakeHttp={createServer(handle){return {handle,listen(){},once(){}};}};
  const store={getPairAccess:()=>({kind:"legacy",pairId:PAIR,paired:true}),travelChecklist:service,getUserById:id=>accounts.get(id),getUserAvatar:()=>null,
    MEDIA_DIR:'memory-fixture',IMAGE_EXTENSIONS:{},matchThreeLeaderboard:{settleExpired(){}}};
  const handled=vm.runInNewContext(source+`
    sessions.set('fixture-session-a',{userId:'fixture-user-a',personalPageContext:'a'.repeat(43),expires:Date.now()+60000});
    sessions.set('fixture-session-b',{userId:'fixture-user-b',personalPageContext:'a'.repeat(43),expires:Date.now()+60000});
    server.handle;
  `,{__dirname:path.resolve(__dirname,'..'),Buffer,URL,Date,
    process:{env:{COUPLE_PORT:'0'}},setInterval:()=>({unref(){}}),clearInterval(){},console,
    require(spec){
      if(spec==='node:http')return fakeHttp;
      if(spec==='./database')return store;
      if(spec==='./login-altcha')return {createLoginAltcha:()=>({})};
      if(['./game-routes','./couple-routes','./personal-space','./web-registration-fields','./miniprogram-web-login','./anniversary-fields','./profile-fields','./miniprogram-auth','./miniprogram-media','./miniprogram-link'].includes(spec))return require('..'+spec.slice(1));
      return require(spec);
    }
  },{filename:'server.js'});
  const go=(cookie,body,headers={})=>new Promise((resolve,reject)=>{
    const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);
    req.url='/api/travel-checklist';
    req.method=body===undefined?'GET':'POST';
    req.headers={host:'localhost:3010','x-pair-id':PAIR,'x-couple-personal-page':'a'.repeat(43),...(cookie?{cookie:'couple_session='+cookie}:{}),
      ...(body===undefined?{}:{'content-type':'application/json'}),...headers};
    req.socket={remoteAddress:'127.0.0.2'};
    const result={};
    Promise.resolve(handled(req,{writeHead(status,meta){result.status=status;result.headers=meta;},
      end(value){result.body=JSON.parse(value);resolve(result);}})).catch(reject);
  });
  assert.equal((await go()).status,401);
  const alpha='fixture-session-a', beta='fixture-session-b';
  const draft={action:'createTrip',pair:PAIR,expectedUserId:A,name:'真实处理器的合成旅行'};
  assert.equal((await go(alpha,draft,{'sec-fetch-site':'cross-site'})).status,403);
  assert.equal((await go(alpha,draft,{'content-type':'text/plain'})).status,415);
  assert.equal((await go(alpha,draft,{'content-length':String(32769)})).status,413);
  assert.equal((await go(alpha)).body.trips.length,0);
  const wrong=await go(beta,draft);
  assert.equal(wrong.status,409);
  assert.equal(wrong.body.code,'travel-session-changed');
  const open=await go(alpha,draft,{origin:'http://localhost:3010','sec-fetch-site':'same-origin'});
  assert.equal(open.status,200);
  assert.equal(open.headers['Cache-Control'],'private, no-store');
  assert.equal(open.headers.Vary,'Cookie');
  assert.equal(open.body.me.id,A);
  assert.equal(open.body.partner.id,B);
  assert.equal(open.body.trips[0].id,open.body.selectedTripId);
  assert.deepEqual((await go(beta)).body.trips,[]);
});
