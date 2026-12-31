'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite');
const createDiary=require('../diary'),{createApi,createStore,readConfig}=require('../miniprogram-auth');
const env={COUPLE_MINI_BINDING:'enabled',COUPLE_MINI_SCOPE:'existing-two-only',COUPLE_MINI_APP_ID:'wx'+'c'.repeat(16),COUPLE_MINI_APP_SECRET:'d'.repeat(32),COUPLE_MINI_BINDING_KEY_HEX:'e'.repeat(64),COUPLE_PUBLIC_ORIGIN:'https://family.invalid'};
const versionClock=Date.parse('2026-12-17T15:59:59.999Z');
function fixture(t,{notes=false,enabled=true,writable=false}={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec("PRAGMA foreign_keys=ON;CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT, display_name TEXT, active INTEGER, gender TEXT); CREATE TABLE public_account_ids(owner TEXT,code INTEGER,retired INTEGER); CREATE TABLE anniversaries(id TEXT,title TEXT,date TEXT,note TEXT,sort_order INTEGER); CREATE TABLE pairs(id TEXT PRIMARY KEY,a TEXT REFERENCES users(id),b TEXT REFERENCES users(id)); INSERT INTO users VALUES('a','lyz','合成甲',1,'female'),('b','sqq','合成乙',1,'male'),('out','lyz','另一合成账号',1,'male'); INSERT INTO public_account_ids VALUES('a',521,0),('b',520,0),('out',300,0)");
 let time=versionClock;
 const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{fn();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}};
 const asWeb=createDiary(db,transaction,{now:()=>time});
 const webSession=userId=>userId?{sid:'fixture-browser-'+userId,userId}:null;
 const config=readConfig({...env,...(notes?{COUPLE_MINI_DIARY_NOTES:'enabled'}:{}),...(enabled?{COUPLE_MINI_DIARY:'enabled'}:{}),...(writable?{COUPLE_MINI_DIARY_WRITES:'enabled'}:{})});
 const handler=createApi({config,getPairAccess:id=>{
   const pair=db.prepare("SELECT id FROM pairs WHERE (a=? OR b=?) AND a IN ('a','b') AND b IN ('a','b')").get(id,id);
   return pair?{kind:'legacy',paired:true,pairId:pair.id}:null;
 },openStore:()=>createStore(db),diary:asWeb,webSession,webSessionStillValid:()=>true,clock:()=>time,
   exchange:async code=>({openid:'mock-open-'+code})});
 const call=(path,{token,web,method='GET',data={},body}={})=>handler({path,method,headers:{...(token&&method==='POST'?{'x-pair-id':'fixed-pair'}:{}),host:config.host,origin:config.origin,'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},request:web,body:body|| (async()=>data)});
 async function bind(id,code){
   const [s,x]=await call('web-bind',{method:'POST',web:id});assert.equal(s,201);
   const [pending,candidate]=await call('login',{method:'POST',data:{code,ticket:x.ticket}});
   assert.equal(pending,202);
   assert.equal((await call('web-confirm-bind',{method:'POST',web:id,data:{ticket:x.ticket,proof:candidate.confirmationCode}}))[0],200);
   const [r,v]=await call('login',{method:'POST',data:{code}});assert.equal(r,200);return v.token;
 }
 function put(who,date,text){const saved=time;time=Date.parse(date+'T01:00:00Z');try{return asWeb.save(who,{date,text}).entry;}finally{time=saved;}}
 function pair(a='a',b='b',id='fixed-pair'){db.prepare('INSERT INTO pairs(id,a,b) VALUES(?,?,?)').run(id,a,b);}
 return {db,call,asWeb,bind,put,pair,advance:n=>{time+=n;}};
}
test('diary defaults off even with write opt-in, website data stays independent, old page route is absent',async t=>{
 const f=fixture(t,{enabled:false,writable:true});f.pair();f.put('a','2026-12-13','彼此之前只在网页读过');
 const token=await f.bind('b','stub-first');
 assert.equal((await f.call('diary/calendar',{token}))[1].code,'mini-diary-disabled');
 assert.equal((await f.call('diary/entry/partner/2026-12-13',{token}))[0],403);
 assert.equal((await f.call('diary/save',{token,method:'POST',data:{date:'2026-12-17',text:'仅合成'}}))[0],403);
 assert.equal(f.asWeb.entry('b','2026-12-13','partner').entry.text,'彼此之前只在网页读过');
 assert.equal((await f.call('diary/entry/4772a387-25d5-42f8-a270-277ecf7a5fc6',{token}))[0],404);
});
test('current pair and exact UTC+08 boundary; locked data only exposes written/locked status keys',async t=>{
 const f=fixture(t);f.pair();
 for(const day of ['13','14','15','16','17'])f.put('a','2026-12-'+day,'虚构文字 '+day);
 const a=await f.bind('a','stub-first'),b=await f.bind('b','stub-second');
 assert.equal((await f.call('diary/calendar',{web:'a'}))[0],401);
 assert.equal((await f.call('web-bind',{method:'POST',web:'out'}))[0],403);
 const c=(await f.call('diary/calendar/2026-12',{token:b}))[1];
 assert.equal(c.today,'2026-12-17');assert.equal(c.unlocksThrough,'2026-12-13');assert.equal(c.writable,false);
 assert.doesNotMatch(JSON.stringify(c),/虚构文字|fixed-pair/);
 assert.deepEqual(c.days.find(d=>d.date==='2026-12-13'),{date:'2026-12-13',ownWritten:false,partnerWritten:true,partnerUnlocked:true});
 for(const day of ['14','15','16','17'])assert.deepEqual(await f.call('diary/entry/partner/2026-12-'+day,{token:b}),[200,{entry:null,written:true,locked:true}]);
 const past=(await f.call('diary/entry/partner/2026-12-13',{token:b}))[1];assert.equal(past.entry.text,'虚构文字 13');assert.equal(past.entry.editable,false);
 assert.equal((await f.call('diary/entry/own/2026-12-17',{token:a}))[1].entry.editable,false);
 assert.equal((await f.call('diary/entry/own/2026-12-17',{token:b}))[1].entry,null);
 f.advance(1);
 const opened=(await f.call('diary/entry/partner/2026-12-14',{token:b}))[1];assert.equal(opened.entry.text,'虚构文字 14');
 assert.deepEqual(await f.call('diary/entry/partner/2026-12-15',{token:b}),[200,{entry:null,written:true,locked:true}]);
});
test('unpaired and per-entry revoked cannot be read, reconnection does not restore old pair, native ignores non-family pairing',async t=>{
 const f=fixture(t);f.put('a','2026-12-12','只给自己');f.pair();
 const old=f.put('a','2026-12-13','旧配对条目');
 f.asWeb.addNote('a','comment',{entryId:old.id,text:'本人的历史批注'});
 f.asWeb.addNote('b','comment',{entryId:old.id,text:'只在仍共享时给小程序'});
 const a=await f.bind('a','stub-first'),b=await f.bind('b','stub-second');
 assert.deepEqual(await f.call('diary/entry/partner/2026-12-12',{token:b}),[200,{entry:null,written:false,locked:false}]);
 assert.equal((await f.call('diary/entry/own/2026-12-13',{token:a}))[1].entry.comments.length,2);
 f.db.prepare('UPDATE diary_entries SET revoked_at=? WHERE id=?').run(123,old.id);
 assert.deepEqual((await f.call('diary/entry/own/2026-12-13',{token:a}))[1].entry.comments.map(r=>r.text),['本人的历史批注']);
 assert.equal(f.asWeb.entry('a','2026-12-13','own').entry.comments.length,2);
 assert.deepEqual(await f.call('diary/entry/partner/2026-12-13',{token:b}),[200,{entry:null,written:false,locked:false}]);
 f.db.exec("DELETE FROM pairs WHERE id='fixed-pair'");f.pair('a','b','new-pair');
 assert.deepEqual(await f.call('diary/entry/partner/2026-12-13',{token:b}),[200,{entry:null,written:false,locked:false}]);
 f.db.exec("DELETE FROM pairs WHERE id='new-pair'");f.pair('a','out','outside');
 f.put('out','2026-12-13','外部配对仅网页原规则');
 assert.equal(f.asWeb.entry('a','2026-12-13','partner').entry.text,'外部配对仅网页原规则');
 assert.equal((await f.call('diary/entry/partner/2026-12-13',{token:a}))[0],403);
 assert.equal((await f.call('diary/calendar',{token:a}))[0],403);
});
test('only today and own by bearer; date and text limits, revoked token, and undefined writes cannot touch SQLite',async t=>{
 const f=fixture(t,{writable:true});f.pair();f.put('a','2026-12-16','不可覆盖');
 const a=await f.bind('a','stub-first'),b=await f.bind('b','stub-second');
 assert.equal((await f.call('diary/calendar',{token:b}))[1].writable,true);
 const save=(token,data,body)=>f.call('diary/save',{method:'POST',token,data,body});
 assert.equal((await save(a,{date:'2026-12-16',text:'修改旧日'}))[0],409);
 assert.equal((await save(a,{date:'2027-01-01',text:'未来'}))[0],400);
 assert.equal((await save(a,{date:'2026-12-17',text:'斜向尝试',id:'b'}))[0],400);
 assert.equal((await save(a,{date:'2026-12-17',text:'文'.repeat(4001)}))[0],400);
 const body='一'.repeat(3500),created=await save(a,{date:'2026-12-17',text:body});
 assert.equal(created[0],200);assert.equal(f.asWeb.entry('a','2026-12-17','own').entry.text,body);
 assert.equal((await f.call('diary/entry/partner/2026-12-17',{token:b}))[1].entry,null);
 assert.equal((await f.call('diary/reactions',{method:'POST',token:a}))[0],404);
 let release;
 const pending=save(a,null,()=>new Promise(r=>{release=r;}));
 assert.equal((await f.call('web-unbind',{method:'POST',web:'a'}))[0],200);
 release({date:'2026-12-17',text:'注销后不能写'});
 assert.equal((await pending)[0],401);
 assert.equal(f.asWeb.entry('a','2026-12-17','own').entry.text,body);
 assert.equal(f.asWeb.entry('a','2026-12-16','own').entry.text,'不可覆盖');
});


test('native comments, annotations and reactions require a shared unlocked entry',async t=>{
 const f=fixture(t,{notes:true});f.pair();
 const old=f.put('a','2026-12-13','两个人的合成日记');
 const locked=f.put('a','2026-12-14','锁定合成记录');
 const token=await f.bind('b','stub-second');
 const write=(kind,data)=>f.call('diary/'+kind,{token,method:'POST',data});
 const read=async()=> (await f.call('diary/entry/partner/2026-12-13',{token}))[1];
 assert.equal((await read()).allowNotes,true);
 assert.equal((await write('comment',{entryId:locked.id,text:'未解锁'}))[0],423);
 assert.equal((await write('comment',{entryId:old.id,text:'合成留言'}))[0],200);
 assert.equal((await write('annotation',{entryId:old.id,revision:old.revision,start:0,end:3,text:'合成批注'}))[0],200);
 const e=(await read()).entry;
 assert.equal(e.annotations[0].quote,'两个人');
 assert.equal((await write('reaction',{commentId:e.comments[0].id,key:'heart'}))[0],200);
 assert.equal((await read()).entry.comments[0].reactions[0].count,1);
 assert.equal((await write('save',{date:'2026-12-17',text:'没有写正文的权限'}))[0],403);
});
