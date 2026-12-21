'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite');
const createTravel=require('../travel-checklist'),{createApi,createStore,readConfig}=require('../miniprogram-auth');
const env={COUPLE_MINI_SCOPE:'existing-two-only',COUPLE_MINI_APP_ID:'wx'+'d'.repeat(16),COUPLE_MINI_APP_SECRET:'a'.repeat(32),COUPLE_MINI_BINDING_KEY_HEX:'b'.repeat(64),COUPLE_PUBLIC_ORIGIN:'https://family.invalid'};
function fixture(t,enabled=true,writes=false){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec("PRAGMA foreign_keys=ON;CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,gender TEXT,active INTEGER);CREATE TABLE public_account_ids(owner TEXT PRIMARY KEY,code INTEGER,retired INTEGER); CREATE TABLE anniversaries(id TEXT,title TEXT,date TEXT,note TEXT,sort_order INTEGER); CREATE TABLE pairs(id TEXT PRIMARY KEY,a TEXT REFERENCES users(id),b TEXT REFERENCES users(id)); INSERT INTO users VALUES('a','lyz','合成女方','female',1),('b','sqq','合成男方','male',1),('x','out','非家庭身份','male',1); INSERT INTO public_account_ids VALUES('a',521,0),('b',520,0),('x',800,0)");
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{fn();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}};
 const service=createTravel(db,tx),config=readConfig({...env,COUPLE_MINI_BINDING:'enabled',...(enabled?{COUPLE_MINI_TRAVEL:'enabled'}:{}),...(writes?{COUPLE_MINI_TRAVEL_NOTE_WRITES:'enabled'}:{})});
 const pair=(id='current',a='a',b='b')=>db.prepare('INSERT INTO pairs VALUES(?,?,?)').run(id,a,b);
 const write=(id,action,args={})=>service.mutate(id,{pair:service.read(id).pair,expectedUserId:id,action,...args});
 function change(owner,tripId,action,args){
  const trip=service.read(owner).trips.find(x=>x.id===tripId);
  return write(owner,action,{tripId,structureVersion:trip?.structureVersion,noteVersion:trip?.notes.mine.version,...args});
 }
 function newTrip(owner,name,notes){
  const id=write(owner,'createFromPreset',{name}).selectedTripId;
  const trip=service.read(owner).trips.find(x=>x.id===id);
  if(notes) change(owner,id,'setNote',{itemId:trip.categories[0].items[0].id,text:notes});
  return id;
 }
 let reads=0;
 const fakeApi=createApi({config,getPairAccess:id=>{
   const row=db.prepare("SELECT id FROM pairs WHERE (a=? OR b=?) AND a IN ('a','b') AND b IN ('a','b')").get(id,id);
   return row?{kind:'legacy',paired:true,pairId:row.id}:null;
  },openStore:()=>createStore(db),travelChecklist:{...service,readNative(...args){reads++;return service.readNative(...args);}},
  exchange:async code=>({openid:'synthetic-'+code}),webSession:userId=>userId?{sid:'fixture-browser',userId}:null,webSessionStillValid:()=>true});
 const call=(path,{method='GET',token,web,data={},body}={})=>fakeApi({path,method,headers:{'x-pair-id':db.prepare('SELECT id FROM pairs').get()?.id,host:config.host,origin:config.origin,'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:body||(()=>Promise.resolve(data)),request:web});
 async function bind(id){
  const [s,y]=await call('web-bind',{method:'POST',web:id});assert.equal(s,201);
  const code='synthetic-code-'+id,ticket=y.ticket;
  const [pending,candidate]=await call('login',{method:'POST',data:{code,ticket}});
  assert.equal(pending,202);
  assert.equal((await call('web-confirm-bind',{method:'POST',web:id,data:{ticket,proof:candidate.confirmationCode}}))[0],200);
  const [v,r]=await call('login',{method:'POST',data:{code}});assert.equal(v,200);return r.token;
 }
 return {db,service,pair,newTrip,change,call,bind,reads:()=>reads,sheet:token=>call('travel-checklist',{token})};
}
test('native travel is disabled by default, requires bearer and rejects the generic web write surface',async t=>{
 const f=fixture(t,false);f.pair();f.newTrip('a','合成私有清单','不应读到');
 const a=await f.bind('a');
 assert.equal((await f.sheet())[0],401);
 assert.equal((await f.call('travel-checklist',{web:'a'}))[0],401);
 assert.deepEqual(await f.sheet(a),[403,{error:'小程序出行清单尚未开放',code:'mini-travel-disabled'}]);
 for(const method of ['POST','PATCH','DELETE'])assert.equal((await f.call('travel-checklist',{method,token:a,data:{action:'setShared'}}))[0],404);
 assert.equal((await f.call('travel-checklist/note',{method:'POST',token:a}))[1].code,'mini-travel-disabled');
 assert.equal(f.reads(),0);
});
test('same fixed pair contributes zero fake trips, private notes stay single-user, shared notes and members are projected',async t=>{
 const f=fixture(t);f.pair();
 const a=await f.bind('a'),b=await f.bind('b');
 assert.deepEqual(await f.sheet(a),[200,{paired:true,trips:[]}]);
 const own=f.newTrip('a','合成私人','我的独有备注'),other=f.newTrip('b','别人的私人','不得泄露'),shared=f.newTrip('a','共享旅行','女方测试备注');
 f.change('a',shared,'setShared',{shared:true});
 const picked=f.service.read('b').trips.find(x=>x.id===shared).categories[0].items[1].id;
 f.change('b',shared,'setNote',{itemId:picked,text:'男方测试备注'});
 const [_,av]=await f.sheet(a),[__,bv]=await f.sheet(b);
 assert.deepEqual(av.trips.map(t=>t.id),[shared,own]);assert.deepEqual(bv.trips.map(t=>t.id),[shared,other]);
 const privateTrip=av.trips.find(t=>t.id===own),twin=bv.trips[0];
 assert.equal(privateTrip.members.mine.name,'合成女方');assert.equal(privateTrip.members.partner,null);
 assert.equal(privateTrip.notes.mine.groups[0].text,'我的独有备注');assert.equal(privateTrip.notes.partner,null);
 assert.equal(twin.members.mine.name,'合成男方');assert.equal(twin.members.partner.name,'合成女方');
 assert.equal(twin.notes.mine.groups[0].text,'男方测试备注');assert.equal(twin.notes.partner.groups[0].text,'女方测试备注');
 assert.deepEqual(twin.categories.map(cat=>cat.items.length),[4,7,8,7,6,7,15]);
 assert.deepEqual(Object.keys(twin.categories[0].items[0]).sort(),['id','name']);
 for(const v of [av,bv])assert.doesNotMatch(JSON.stringify(v),/username|avatarUrl|expectedUserId|structureVersion|selectedTripId|"preset"|"current"/);
 f.change('a',shared,'setShared',{shared:false});
 const ai=(await f.sheet(a))[1].trips.find(t=>t.id===shared);
 assert.equal(ai.notes.partner,null);assert.equal(ai.members.partner,null);
 assert.equal((await f.sheet(b))[1].trips.some(trip=>trip.id===shared),false);
 assert.equal(Object.hasOwn(ai,'noteEditTag'),false);
 assert.equal((await f.call('travel-checklist/note',{method:'POST',token:a}))[1].code,'mini-travel-readonly');
});
test('old pair read revokes immediately, re-pair never restores, and no broader web-pair or invalid account disclosure',async t=>{
 const f=fixture(t);f.pair();
 const a=await f.bind('a'),b=await f.bind('b');
 const id=f.newTrip('a','旧合成清单','旧作用域');
 f.change('a',id,'setShared',{shared:true});
 assert.equal((await f.sheet(b))[1].trips[0].name,'旧合成清单');
 f.db.exec("DELETE FROM pairs WHERE id='current'");
 assert.equal((await f.sheet(b))[0],403);
 f.pair('next');
 assert.deepEqual(await f.sheet(b),[200,{paired:true,trips:[]}]);
 f.db.exec("DELETE FROM pairs WHERE id='next'");f.pair('outside','a','x');
 const x=f.newTrip('x','网页外部范围','不进入小程序');
 f.change('x',x,'setShared',{shared:true});
 assert.equal(f.service.read('a').trips[0].name,'网页外部范围');
 assert.equal((await f.sheet(a))[0],403);
 assert.equal((await f.call('web-bind',{method:'POST',web:'x'}))[0],403);
 assert.equal(f.db.prepare('SELECT count(*) AS n FROM travel_checklist_trips').get().n,2);
});
const sendNote=(f,token,data,body)=>f.call('travel-checklist/note',{method:'POST',token,data,body});
const shape=(trip,index,text)=>({tripId:trip.id,itemId:trip.categories[0].items[index].id,text,noteEditTag:trip.noteEditTag});
const sheet=async(f,token,id)=>(await f.sheet(token))[1].trips.find(x=>x.id===id);
test('native opted-in edit updates only own column and preserves established merged structure and normalization',async t=>{
 const f=fixture(t,true,true);f.pair();const a=await f.bind('a'),b=await f.bind('b');
 const id=f.newTrip('a','两人共享','女方网页原值');
 f.change('a',id,'setShared',{shared:true});
 const base=await sheet(f,a,id),[first,second]=base.categories[0].items.map(x=>x.id);
 f.change('b',id,'setNote',{itemId:first,text:'男方原值'});
 f.change('a',id,'mergeNotes',{itemIds:[first,second]});
 const av=await sheet(f,a,id),bv=await sheet(f,b,id);
 assert.match(av.noteEditTag,/^[A-Za-z0-9_-]{43}$/);assert.notEqual(av.noteEditTag,bv.noteEditTag);
 assert.equal((await sendNote(f,a,shape(av,1,'不应改')))[1].code,'mini-travel-note-invalid');
 const data=shape(av,0,'换成新备注\r\n第二行');
 const [status,result]=await sendNote(f,a,data);
 assert.equal(status,200);const saved=result.trips[0];assert.notEqual(saved.noteEditTag,av.noteEditTag);
 assert.deepEqual(saved.notes.mine.groups,[{itemIds:[first,second],text:'换成新备注\n第二行'}]);
 assert.deepEqual(saved.notes.partner.groups,[{itemIds:[first],text:'男方原值'}]);
 const web=f.service.read('b').trips[0];assert.deepEqual(web.notes.partner.groups,saved.notes.mine.groups);
 assert.equal((await sendNote(f,a,data))[1].code,'mini-travel-stale');
 assert.equal((await sendNote(f,b,shape(av,0,'跨会话重放')))[1].code,'mini-travel-stale');
 assert.doesNotMatch(JSON.stringify(result),/username|avatarUrl|expectedUserId|structureVersion|selectedTripId|"preset"|"current"/);
});
test('writes cannot set a column, spoof an owner, cross trip IDs, guess a row or reach another private checklist',async t=>{
 const f=fixture(t,true,true);f.pair();const a=await f.bind('a'),b=await f.bind('b');
 const privateA=f.newTrip('a','只给甲','甲私密'),privateB=f.newTrip('b','只给乙','乙私密'),
   shared=f.newTrip('a','公开给已有另一半','甲共享');
 f.change('a',shared,'setShared',{shared:true});
 const av=await sheet(f,a,privateA),bv=await sheet(f,b,privateB),publicB=await sheet(f,b,shared),data=shape(publicB,0,'合成编辑');
 assert.equal((await sendNote(f,undefined,data))[0],401);
 for(const key of ['ownerId','column','userId','partnerId','action','notes']){
  assert.equal((await sendNote(f,b,{...data,[key]:'a'}))[1].code,'mini-travel-note-invalid');
 }
 assert.equal((await sendNote(f,b,shape(av,0,'越权私单')))[1].code,'mini-travel-missing');
 assert.equal((await sendNote(f,b,{...data,tripId:privateB,itemId:bv.categories[0].items[0].id}))[1].code,'mini-travel-stale');
 assert.equal((await sendNote(f,a,{...shape(av,0,'未知事项'),itemId:'not-a-known-row'}))[1].code,'mini-travel-missing');
 assert.equal((await sendNote(f,b,shape(publicB,0,'猫'.repeat(2001))))[1].code,'mini-travel-note-invalid');
 const [good,view]=await sendNote(f,a,shape(av,0,'甲改自己的私单'));
 assert.equal(good,200);const mine=view.trips.find(x=>x.id===privateA);
 assert.equal(mine.notes.partner,null);assert.equal(mine.members.partner,null);
 assert.equal(await sheet(f,b,privateA),undefined);
 assert.equal(f.service.read('b').trips.find(x=>x.id===privateB).notes.mine.groups[0].text,'乙私密');
});
test('pending native save rechecks revoked sharing, current pair, logout, and stale web edits before writing',async t=>{
 const f=fixture(t,true,true);f.pair();const a=await f.bind('a'),b=await f.bind('b');
 const id=f.newTrip('a','等待请求期间变化','原始');
 f.change('a',id,'setShared',{shared:true});
 let trip=await sheet(f,b,id),data=shape(trip,0,'旧状态不得写'),finish;
 const delayed=()=>new Promise(resolve=>{finish=()=>resolve(data);});
 let pending=sendNote(f,b,data,delayed);
 f.change('a',id,'setShared',{shared:false});finish();
 assert.equal((await pending)[1].code,'mini-travel-missing');
 f.change('a',id,'setShared',{shared:true});
 assert.equal((await sendNote(f,b,data))[1].code,'mini-travel-stale');
 trip=await sheet(f,b,id);data=shape(trip,0,'也不得覆盖网页');
 f.change('b',id,'setNote',{itemId:data.itemId,text:'后来网页保存'});
 assert.equal((await sendNote(f,b,data))[1].code,'mini-travel-stale');
 assert.equal(f.service.read('b').trips[0].notes.mine.groups[0].text,'后来网页保存');
 data=shape(await sheet(f,b,id),0,'等待期间退出');
 pending=sendNote(f,b,data,delayed);
 assert.equal((await f.call('logout',{method:'POST',token:b}))[0],200);finish();
 assert.equal((await pending)[0],401);
 data=shape(await sheet(f,a,id),0,'等待期间换关系');
 pending=sendNote(f,a,data,delayed);
 f.db.exec("DELETE FROM pairs WHERE id='current'");f.pair('different');
 finish();assert.equal((await pending)[1].code,'mini-session-required');
 assert.deepEqual(await f.sheet(a),[200,{paired:true,trips:[]}]);
});

