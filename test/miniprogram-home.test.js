'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),{Readable}=require('node:stream');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),vm=require('node:vm');
const copy=require('../tools/test-server-sources.cjs'),actual=require('../miniprogram-auth');
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZz8AAAAASUVORK5CYII=','base64');
const HERO='hero-12345678-0000-4000-8000-012345678901.png', SERVER_TIME=Date.parse('2026-12-18T15:00:00Z');
function fixture(t,{extras=false,daily=false,home=true,hero=true,activity=false,diary=false,homeTools=false,homeWrites=false,local=false}={}){
 const folder=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'couple-mini-home-it-'))),parent=fs.realpathSync(os.tmpdir());
 let store;
 t.after(()=>{
  store?.closeFixture();
  assert.match(path.relative(parent,folder),/^couple-mini-home-it-[A-Za-z0-9]+$/);
  fs.rmSync(folder,{recursive:true,force:true});
 });
 copy(folder);fs.mkdirSync(path.join(folder,'data'));
 const initial=new DatabaseSync(path.join(folder,'data','site.db'));
 initial.exec("CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT NOT NULL COLLATE NOCASE UNIQUE,display_name TEXT NOT NULL,role TEXT NOT NULL,active INTEGER NOT NULL,salt TEXT NOT NULL,password_hash TEXT NOT NULL,gender TEXT);INSERT INTO users VALUES('a','lyz','合成甲','user',1,'test-salt','test-hash','male'),('b','sqq','合成乙','user',1,'test-salt','test-hash','female'),('z','not-member','合成外人','user',1,'test-salt','test-hash',NULL)");
 initial.close();
 fs.appendFileSync(path.join(folder,'database.js'),'\nmodule.exports.fixtureDb=db;module.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();};\n');
 store=require(path.join(folder,'database.js'));
 const media=store.MEDIA_DIR,db=store.fixtureDb;
 db.exec("INSERT INTO pairs VALUES('valid-pair','a','b')");
 const env=local?{COUPLE_MINI_LOCAL_BRIDGE:'enabled',...(homeWrites?{COUPLE_MINI_LOCAL_HOME_WRITES:'enabled'}:{})}:{COUPLE_MINI_BINDING:'enabled',COUPLE_PUBLIC_ORIGIN:'https://family.invalid',COUPLE_MINI_SCOPE:'existing-two-only',COUPLE_MINI_APP_ID:'wx'+'a'.repeat(16),COUPLE_MINI_APP_SECRET:'b'.repeat(32),COUPLE_MINI_BINDING_KEY_HEX:'c'.repeat(64),
  ...(extras?{COUPLE_MINI_PROFILE:'enabled',COUPLE_MINI_TRAVEL:'enabled',COUPLE_MINI_TRAVEL_MANAGE:'enabled'}:{}),...(daily?{COUPLE_MINI_DAILY:'enabled',COUPLE_MINI_DAILY_WRITES:'enabled'}:{}),...(home?{COUPLE_MINI_HOME:'enabled'}:{}),...(hero?{COUPLE_MINI_HOME_HERO:'enabled'}:{}),...(activity?{COUPLE_MINI_HOME_ACTIVITY:'enabled',COUPLE_MINI_ALBUM_WRITES:'enabled',COUPLE_MINI_TIMELINE_WRITES:'enabled'}:{}),...(diary?{COUPLE_MINI_DIARY:'enabled'}:{}),...(homeTools?{COUPLE_MINI_HOME_MOOD:'enabled',COUPLE_MINI_HOME_DANMAKU:'enabled'}:{}),...(homeWrites?{COUPLE_MINI_HOME_MOOD_WRITES:'enabled',COUPLE_MINI_HOME_DANMAKU_WRITES:'enabled',COUPLE_MINI_HOME_HERO_WRITES:'enabled'}:{})};
 let dispatch,presentationReads=0,heroReads=0;
 let actionAt=SERVER_TIME-100;
 const stamp=fn=>(...args)=>{
  const old=Date.now,flag=process.env.COUPLE_MINI_HOME_ACTIVITY;
  if(activity)process.env.COUPLE_MINI_HOME_ACTIVITY='enabled';else delete process.env.COUPLE_MINI_HOME_ACTIVITY;
  Date.now=()=>actionAt;
  try{return fn(...args);}
  finally{Date.now=old;if(flag===undefined)delete process.env.COUPLE_MINI_HOME_ACTIVITY;else process.env.COUPLE_MINI_HOME_ACTIVITY=flag;}
 };
 const data={...store,addAnniversary:stamp(store.addAnniversary),addPhoto:stamp(store.addPhoto),getMiniHomePresentation(){presentationReads++;return store.getMiniHomePresentation();},getHeroImage(){heroReads++;return store.getHeroImage();}};
 vm.runInNewContext(fs.readFileSync(path.join(folder,'server.js'),'utf8')+"\nfor(const id of ['a','b','z'])sessions.set('fixture-cookie-'+id,{userId:id,personalPageContext:id.repeat(43),expires:Date.now()+60000});",{
   require(name){
    if(name==='node:http')return {createServer(fn){dispatch=fn;return {once(){},listen(){}};}};
    if(name==='./database')return data;
    if(name==='./miniprogram-auth')return {...actual,readConfig:()=>actual.readConfig(env),createApi:o=>actual.createApi({...o,clock:()=>SERVER_TIME,exchange:async code=>({openid:code})})};
    if(name.startsWith('./'))return require(path.join(folder,name));
    return require(name);
   },process:{env},__dirname:folder,Buffer,URL,console,setInterval:()=>({unref(){}}),clearInterval(){}
 });
 async function request(route,{method='GET',token,web,data,raw,mime,onRead}={}){
  const body=raw?(async function*(){onRead?.();yield raw;})():data===undefined?[]:[Buffer.from(JSON.stringify(data))];
  const req=Object.assign(Readable.from(body),{method,url:route,socket:{remoteAddress:'127.0.0.1'},headers:{
    host:local?'localhost:3010':'family.invalid',origin:local?'http://localhost:3010':'https://family.invalid',...((token||web)&&store.getPairAccess('a').paired?{'x-pair-id':store.getPairAccess('a').pairId}:{}),...(token?{authorization:'Bearer '+token}:{}),...(web?{'x-couple-personal-page':web.repeat(43),cookie:'couple_session=fixture-cookie-'+web}:{}),
    ...(raw?{'content-type':mime,'content-length':String(raw.length)}:data?{'content-type':'application/json'}:{})}});
  const r={headers:{},data:null,status:0,setHeader(k,v){this.headers[k]=v;},writeHead(status,h){this.status=status;Object.assign(this.headers,h);},end(body){this.data=Buffer.isBuffer(body)?body:JSON.parse(body);}};
  await dispatch(req,r);return r;
 }
 const call=(r,o)=>request('/api/miniprogram/'+r,o);
 async function bind(who){
  const b=await call('web-bind',{web:who,method:'POST',data:{}});
  assert.equal(b.status,201);
  const code='fixture-code-'+who,ticket=b.data.ticket;
  if(!local){
    const pending=await call('login',{method:'POST',data:{code,ticket}});
    assert.equal(pending.status,202);
    assert.equal((await call('web-confirm-bind',{web:who,method:'POST',data:{ticket,proof:pending.data.confirmationCode}})).status,200);
  }
  const a=await call('login',{method:'POST',data:local?{ticket}:{code}});
  assert.equal(a.status,200);return a.data.token;
 }
 return {db,store,call,request,bind,media,setActionAt:value=>{actionAt=value;},reads:()=>[presentationReads,heroReads]};
}
test('homepage and image switch independently disabled; anonymous, cookie and unknown binds cannot trigger protected reads',async t=>{
 const off=fixture(t,{home:false,hero:true}),a=await off.bind('a');
 assert.equal((await off.call('home',{token:a})).data.code,'mini-home-disabled');
 assert.equal((await off.call('home/hero',{token:a})).status,403);
 assert.deepEqual(off.reads(),[0,0]);
 const noImage=fixture(t,{home:true,hero:false}),b=await noImage.bind('b');
 noImage.store.setHeroImage(HERO);
 assert.equal((await noImage.call('home',{web:'b'})).status,401);
 assert.equal((await noImage.call('home/hero')).status,401);
 assert.equal((await noImage.call('web-bind',{web:'z',method:'POST',data:{}})).status,403);
 assert.deepEqual(noImage.reads(),[0,0]);
 assert.equal((await noImage.call('home',{token:b})).data.heroMime,null);
 assert.equal((await noImage.call('home/hero',{token:b})).status,404);
 assert.deepEqual(noImage.reads(),[1,0]);
});
test('site title, canonical UTC start, exact single dated fallback, and no unrelated fields',async t=>{
 const f=fixture(t),token=await f.bind('a');
 f.store.updateSettings({title:'合成的家庭首页',subtitle:'不得带出',welcome:'勿带出',relationshipStart:'2025-01-02T12:00:00.000Z',relationshipTimezone:'Asia/Shanghai'});
 f.store.addAnniversary({id:'one',title:'相恋时间',date:'2025-02-03',note:'绝不从首页读取备注'});
 const first=await f.call('home',{token});
 assert.equal(first.status,200);assert.deepEqual(first.data,{title:'合成的家庭首页',relationshipStart:'2025-01-02T12:00:00.000Z',serverNow:SERVER_TIME,heroMime:null});
 assert.match(first.headers['Cache-Control'],/private, no-store/);
 f.store.updateSettings({relationshipStart:null,relationshipTimezone:null});
 const fallback=await f.call('home',{token});assert.equal(fallback.data.relationshipStart,'2025-02-02T16:00:00.000Z');
 f.store.addAnniversary({id:'two',title:'相恋时间',date:'2025-02-17',note:'不得出现第二笔'});
 assert.equal((await f.call('home',{token})).data.relationshipStart,null);
 assert.equal((await f.request('/api/state',{token})).status,401);
 assert.equal((await f.call('home',{method:'POST',token,data:{title:'不允许'} })).status,404);
});
test('home recent sessions require both existing consents, preserve three-day cutoff, and expose at most two real rows',async t=>{
 const off=fixture(t),c=await off.bind('a');
 assert.equal((await off.call('home/activity',{token:c})).data.code,'mini-home-activity-disabled');
 const f=fixture(t,{activity:true}),a=await f.bind('a');
 assert.equal((await f.call('home/activity',{web:'a'})).status,401);
 assert.equal((await f.call('home/activity?owner=b',{token:a})).status,400);
 assert.equal((await f.call('home/activity',{token:a,method:'POST',data:{}})).status,404);
 const result=async()=>await f.call('home/activity',{token:a});
 assert.deepEqual((await result()).data,{sessions:[],actions:[],serverNow:SERVER_TIME});
 f.db.exec("INSERT INTO pair_consent(pair,owner,presence,activity) VALUES('valid-pair','a',1,1),('valid-pair','b',1,0)");
 const put=f.db.prepare("INSERT INTO visits(pair,owner,started,seen,login_run,closed,sections_json) VALUES('valid-pair',?,?,?,?,1,?)");
 const base=SERVER_TIME-30*60_000;
 const buckets=JSON.stringify({[base]:{album:2000,home:4000,period:5000,deviceId:'ignored'}});
 put.run('a',base,base+10_000,'login-one',buckets);
 put.run('b',base,base+8000,'login-two',buckets);
 put.run('a',base,base+7000,'login-three',buckets);
 put.run('b',base,base+15_000,null,buckets); // Old ungrouped online record.
 put.run('a',base,SERVER_TIME+1,'future',buckets);
 put.run('b',SERVER_TIME-4*86_400_000,SERVER_TIME-3*86_400_000,'too-old',buckets);
 assert.deepEqual((await result()).data.sessions,[]);
 f.db.exec("UPDATE pair_consent SET activity=1 WHERE owner='b'");
 const r=await result();
 assert.equal(r.status,200);assert.equal(r.headers['Cache-Control'],'private, no-store');
 assert.deepEqual(r.data.sessions,[
  {actor:'self',startedAt:base,seenAt:base+10_000,activeMs:6000,sections:[{key:'home',ms:4000},{key:'album',ms:2000}]},
  {actor:'partner',startedAt:base,seenAt:base+8000,activeMs:6000,sections:[{key:'home',ms:4000},{key:'album',ms:2000}]}]);
 assert.doesNotMatch(JSON.stringify(r.data),/deviceId|period|login-one|valid-pair|owner/);
 f.db.exec("UPDATE pair_consent SET presence=0 WHERE owner='b'");
 assert.deepEqual((await result()).data.sessions,[]);
 assert.throws(()=>f.db.exec("INSERT INTO pairs VALUES('ambiguous','a','z')"),/membership/);
 assert.deepEqual((await result()).data.sessions,[]);
});
test('dedicated activity history keeps 60 real recent sessions and never broadens home-sharing permissions',async t=>{
 const f=fixture(t,{activity:true,diary:true}),a=await f.bind('a'),b=await f.bind('b');
 const empty={sessions:[],serverNow:SERVER_TIME,hasMore:false};
 const path='home/activity/history';
 const detail=token=>f.call(path,{token});
 assert.equal((await detail()).status,401);
 assert.equal((await f.call(path,{web:'a'})).status,401);
 assert.equal((await f.call(path+'?owner=b',{token:a})).status,400);
 assert.equal((await f.call(path,{token:a,method:'POST',data:{}})).status,404);
 assert.deepEqual((await detail(a)).data,empty);
 f.db.exec("INSERT INTO pair_consent(pair,owner,presence,activity) VALUES('valid-pair','a',1,1),('valid-pair','b',1,0)");
 const put=f.db.prepare("INSERT INTO visits(pair,owner,started,seen,login_run,closed,sections_json) VALUES('valid-pair',?,?,?,?,1,?)");
 const base=SERVER_TIME-30*60000, section=JSON.stringify({[base]:{home:100,travel:600,deviceId:'private'}});
 for(let i=0;i<63;i++)put.run(i%2?'a':'b',base,base+10000+i,'test-login-'+i,section);
 put.run('z',base,base+20000,'unknown-owner',section);
 put.run('a',base,base+23000,null,section);
 put.run('b',base,SERVER_TIME+1,'unusable-future',section);
 put.run('a',SERVER_TIME-4*86_400_000,SERVER_TIME-3*86_400_000,'unusable-old',section);
 assert.deepEqual((await detail(a)).data,empty);
 f.db.exec("UPDATE pair_consent SET activity=1 WHERE owner='b'");
 const result=await detail(a);
 assert.equal(result.status,200);assert.equal(result.headers['Cache-Control'],'private, no-store');
 assert.equal(result.data.hasMore,true);assert.equal(result.data.sessions.length,60);
 assert.deepEqual(result.data.sessions[0],{actor:'partner',startedAt:base,seenAt:base+10062,activeMs:100,sections:[{key:'home',ms:100}]});
 assert.equal(result.data.sessions.at(-1).seenAt,base+10003);
 const page2=(await f.call(path+'/2',{token:a})).data;
 assert.equal(page2.hasMore,false);assert.deepEqual(page2.sessions.map(x=>x.seenAt),[10002,10001,10000].map(n=>base+n));
 assert.equal(new Set([...result.data.sessions,...page2.sessions].map(x=>x.seenAt)).size,63);
 assert.deepEqual((await f.call(path+'/3',{token:a})).data,empty);
 for(const invalid of ['/0','/1','/02','/2.0','/100','/999999','/2/3'])
  assert.equal((await f.call(path+invalid,{token:a})).status,404);
 assert.equal((await detail(b)).data.sessions[0].actor,'self');
 // Across a page boundary two start/last-seen stamps can be identical.
 // The underlying row-id tie-break keeps distinct sessions in stable order.
 f.db.prepare("UPDATE visits SET seen=? WHERE login_run='test-login-2'").run(base+10003);
 const tied1=(await detail(a)).data.sessions.at(-1);
 const tied2=(await f.call(path+'/2',{token:a})).data.sessions[0];
 assert.equal(tied1.seenAt,tied2.seenAt);
 assert.equal(tied1.actor,'self');assert.equal(tied2.actor,'partner');
 assert.deepEqual((await detail(a)).data.sessions.at(-1),tied1);
 assert.deepEqual((await f.call('home/activity',{token:a})).data.sessions,result.data.sessions.slice(0,2));
 assert.doesNotMatch(JSON.stringify(result.data),/deviceId|travel|test-login-|actions|owner|valid-pair|period/);
 f.db.exec("UPDATE pair_consent SET presence=0 WHERE owner='a'");
 assert.deepEqual((await detail(a)).data,empty);
 assert.deepEqual((await f.call(path+'/2',{token:a})).data,empty);
 assert.throws(()=>f.db.exec("INSERT INTO pairs VALUES('ambiguous','b','z')"),/membership/);
 assert.deepEqual((await detail(a)).data,empty);
 assert.equal((await f.call('web-unbind',{web:'a',method:'POST',data:{}})).status,200);
 assert.equal((await detail(a)).status,401);
});
test('home actions only expose recorded common-space additions and the requesting user’s existing diary timestamp',async t=>{
 const f=fixture(t,{activity:true,diary:true}),a=await f.bind('a'),b=await f.bind('b');

 const photo={id:'old-import',name:'旧导入标题，不应该出现在动态',mime:'image/png',createdAt:new Date(SERVER_TIME-10).toISOString()};
 f.store.addPhoto(photo); // The already-present timestamp is not reliable provenance.
 f.store.addAnniversary({id:'old-event',title:'旧纪念日',date:'2026-12-18',note:'绝不暴露'});
 f.setActionAt(SERVER_TIME-200);
 const ann=await f.call('anniversaries/add',{token:a,method:'POST',data:{title:'不应出现在动态的名称',date:'2019-01-01',note:'不应出现在动态的内容'}});
 assert.equal(ann.status,201);
 assert.equal(ann.data.date,'2019-01-01');
 f.setActionAt(SERVER_TIME-100);
 const upload=await f.request('/api/photos',{method:'POST',web:'b',data:{name:'不得带照片名称',data:'data:image/png;base64,'+PNG.toString('base64')}});
 assert.equal(upload.status,201);
 await f.request('/api/anniversaries',{method:'POST',web:'z',data:{title:'非家庭用户时间',date:'2026-12-18'}});
 f.store.diary.calendar('a','2026-12');
 const insert=f.db.prepare("INSERT INTO diary_entries(id,owner,day,partner,pair,content,stickers_json,created_at,updated_at,deleted_at) VALUES(?,?,?,?,?,?,'[]',?,?,?)");
 insert.run('own-diary','a','2026-12-18','b','valid-pair','我的私密正文',SERVER_TIME-40,SERVER_TIME-30,null);
 insert.run('peer-diary','b','2026-12-18','a','valid-pair','另一半锁定正文',SERVER_TIME-30,SERVER_TIME-20,null);
 insert.run('deleted-diary','a','2026-12-17','b','valid-pair','撤销内容',SERVER_TIME-40,SERVER_TIME-10,SERVER_TIME-1);
 f.db.exec("INSERT INTO period_log(id,owner,start,end,note) VALUES('medical','b','2026-12-17',NULL,'健康字段绝不能返回')");
 const result=(await f.call('home/activity',{token:a})).data;
 assert.deepEqual(result.actions,[{kind:'diary-save',at:SERVER_TIME-30},{kind:'photo-upload',at:SERVER_TIME-100},{kind:'anniversary-create',at:SERVER_TIME-200}]);
 assert.deepEqual((await f.call('home/activity',{token:b})).data.actions.map(x=>x.at),[SERVER_TIME-20,SERVER_TIME-100,SERVER_TIME-200]);
 assert.doesNotMatch(JSON.stringify(result),/正文|标题|健康|medical|日期|owner|照片名称|peer-diary|old-import/);
 f.db.exec("DELETE FROM pairs WHERE id='valid-pair'");
 assert.equal((await f.call('home/activity',{token:a})).status,403);
 assert.equal((await f.call('logout',{token:a,method:'POST'})).status,200);
 assert.equal((await f.call('home/activity',{token:a})).status,401);
});
test('personal home mood is opt-in and only self can read/save; a native save withdraws prior sharing',async t=>{
 const off=fixture(t),no=await off.bind('a');
 assert.equal((await off.call('home/mood',{token:no})).data.code,'mini-home-mood-disabled');
 const seen=fixture(t,{homeTools:true}),read=await seen.bind('a');
 assert.equal((await seen.call('home/mood',{token:read})).data.writable,false);
 assert.equal((await seen.call('home/mood/save',{token:read,method:'POST',data:{value:'calm'}})).data.code,'mini-home-mood-readonly');
 const f=fixture(t,{homeTools:true,homeWrites:true}),a=await f.bind('a'),b=await f.bind('b');
 assert.equal((await f.call('home/mood',{web:'a'})).status,401);
 f.db.exec("DELETE FROM pairs; INSERT INTO pairs VALUES('current-pair','a','b')");
 const initial=f.store.together('a',{action:'mood',pair:'current-pair',value:'happy'}).mood;
 f.store.together('a',{action:'moodShare',pair:'current-pair',on:true,revision:initial.revision});
 assert.equal(f.store.together('b').partnerMood.value,'happy');
 const save=(token,data)=>f.call('home/mood/save',{method:'POST',token,data});
 const privateValue=await save(a,{value:'custom',customText:'只有本人可读'});
 assert.equal(privateValue.status,200);assert.equal(privateValue.data.customText,'只有本人可读');assert.equal(privateValue.data.writable,true);
 assert.equal(privateValue.data.expiresAt-privateValue.data.serverNow,24*60*60*1000);
 assert.equal(f.store.together('b').partnerMood,null);
 const partner=await f.call('home/mood',{token:b});assert.equal(partner.data.value,null);assert.equal(partner.data.customText,null);
 assert.equal((await save(b,{value:'rest',userId:'a'})).status,400);
 assert.equal((await save(a,{value:'custom',customText:'<img>'})).status,400);
 assert.equal((await save(a,{value:'private-tracking'})).status,400);
 assert.equal((await f.call('home/mood',{token:a})).data.value,'custom');
 assert.equal((await save(a,{value:null})).data.value,null);
 assert.equal((await f.call('home/mood',{token:a})).data.expiresAt,null);
});
test('paired temporary danmaku uses existing send/expiry policy and never returns names, extra actors or revoked data',async t=>{
 const f=fixture(t,{homeTools:true,homeWrites:true}),a=await f.bind('a'),b=await f.bind('b');
 const get=token=>f.call('home/danmaku',{token});
 const send=(token,data)=>f.call('home/danmaku/send',{method:'POST',token,data});
 assert.equal((await f.call('home/danmaku',{web:'a'})).status,401);
 f.db.exec('DELETE FROM pairs');
 assert.equal((await get(a)).status,403);
 assert.equal((await send(a,{text:'无法发送'})).status,403);
 f.db.exec("DELETE FROM pairs; INSERT INTO pairs VALUES('current-pair','a','b')");
 f.store.heroMessages.send('b',{scope:'current-pair',text:'伴侣主动写的文字',permanent:true});
 assert.equal((await send(a,{text:'禁止替换',permanent:true})).status,400);
 assert.equal((await send(a,{text:'<img>'})).status,400);
 const posted=await send(a,{text:'会过期的新消息'});
 assert.equal(posted.status,200);assert.equal(posted.data.messages[0].own,true);
 assert.equal(posted.data.messages[0].expiresAt-posted.data.messages[0].createdAt,2*60*60*1000);
 assert.equal((await send(a,{text:'重复发送'})).status,429);
 const partner=(await get(b)).data;
 assert.equal(partner.messages[0].text,'会过期的新消息');assert.equal(partner.messages[0].own,false);
 assert.equal(partner.permanent.text,'伴侣主动写的文字');assert.equal(partner.permanent.own,true);
 assert.doesNotMatch(JSON.stringify(partner),/username|current-pair|lyz|sqq|sender|scope/);
 f.db.prepare("INSERT INTO hero_messages VALUES('forbidden-other','current-pair','z','非配对者文本',?)").run(Date.now()-30);
 assert.doesNotMatch(JSON.stringify((await get(a)).data),/非配对者文本/);
 assert.throws(()=>f.db.exec("INSERT INTO pairs VALUES('ambiguous','a','z')"),/membership/);
 f.db.exec("DELETE FROM pairs WHERE id='current-pair'");
 assert.equal((await get(a)).status,403);
 assert.equal((await get(b)).status,403);
});
test('changing the shared hero is a single authorized admin action; role revoked during raw read cannot replace it',async t=>{
 const f=fixture(t,{homeTools:true,homeWrites:true}),a=await f.bind('a'),b=await f.bind('b'),path='home/hero/upload';
 const read=token=>f.call('home/hero/permission',{token});
 const upload=(token,opts={})=>f.call(path,{token,method:'POST',raw:PNG,mime:'image/png',...opts});
 assert.deepEqual((await read(b)).data,{writable:false});
 assert.equal((await upload(b)).status,403);
 f.db.exec("UPDATE users SET role='admin' WHERE id='b'");
 assert.deepEqual((await read(b)).data,{writable:true});
 assert.deepEqual((await read(a)).data,{writable:false});
 assert.equal((await f.call(path,{web:'b',method:'POST',raw:PNG,mime:'image/png'})).status,401);
 assert.equal((await upload(b,{mime:'image/jpeg'})).data.code,'mini-photo-format');
 assert.equal((await upload(b,{raw:Buffer.alloc(6*1024*1024+1)})).status,413);
 assert.deepEqual((await upload(b)).data,{ok:true});const stored=f.store.getHeroImage();
 assert.match(stored,/^hero-[a-f0-9-]+\.png$/);
 assert.deepEqual((await f.call('home/hero',{token:a})).data,PNG);
 assert.equal((await upload(b,{onRead:()=>f.db.exec("UPDATE users SET role='user' WHERE id='b'")})).status,403);
 assert.equal(f.store.getHeroImage(),stored);
 assert.equal((await upload(b)).status,403);
 assert.equal((await f.call('home/hero',{token:b,method:'DELETE'})).status,404);
});
test('local pilot uses existing browser login grant and enables only the chosen homepage writes',async t=>{
 const f=fixture(t,{local:true,homeWrites:true}),a=await f.bind('a');
 assert.equal((await f.call('home/mood',{token:a})).data.writable,true);
 assert.equal((await f.call('home/mood/save',{method:'POST',token:a,data:{value:'happy'}})).data.value,'happy');
 f.db.exec('DELETE FROM pairs');
 assert.equal((await f.call('home/danmaku/send',{method:'POST',token:a,data:{text:'未配对不可发送'}})).status,403);
 f.db.exec("INSERT INTO pairs VALUES('local-current','a','b')");
 assert.deepEqual((await f.call('home/hero/permission',{token:a})).data,{writable:false});
 f.db.exec("UPDATE users SET role='admin' WHERE id='a'");
 assert.deepEqual((await f.call('home/hero/permission',{token:a})).data,{writable:true});
 assert.equal((await f.call('home/danmaku/send',{method:'POST',token:a,data:{text:'合成本机配对弹幕'}})).status,200);
 assert.equal((await f.call('home/hero/upload',{method:'POST',token:a,raw:PNG,mime:'image/png'})).status,200);
 assert.equal((await f.call('anniversaries',{token:a})).data.writable,false);
 assert.equal((await f.call('album',{token:a})).data.writable,false);
 assert.equal(f.db.prepare("SELECT 1 FROM sqlite_master WHERE name='mini_identity_bindings'").get(),undefined);
 const off=fixture(t,{local:true}),b=await off.bind('b');
 assert.equal((await off.call('home/mood/save',{method:'POST',token:b,data:{value:'happy'}})).status,403);
 assert.deepEqual((await off.call('home/hero/permission',{token:b})).data,{writable:false});
});
test('homepage image reads exactly current canonical file, no path/query/album fallback, verified type/size and revoke',async t=>{
 const f=fixture(t),token=await f.bind('a');
 const candidate=path.join(f.media,HERO);fs.writeFileSync(candidate,PNG);
 f.store.setHeroImage(HERO);
 const home=await f.call('home',{token});assert.equal(home.data.heroMime,'image/png');assert.doesNotMatch(JSON.stringify(home.data),/hero-|\.png/);
 const img=await f.call('home/hero',{token});assert.equal(img.status,200);assert.deepEqual(img.data,PNG);
 assert.equal(img.headers['Content-Type'],'image/png');assert.equal(img.headers['Content-Length'],PNG.length);
 assert.match(img.headers['Cache-Control'],/private, no-store/);
 const fail=route=>f.call(route,{token});
 assert.equal((await fail('home/hero?name='+HERO)).status,400);
 assert.equal((await fail('home/hero/'+HERO)).status,404);
 assert.equal((await fail('album/image/'+HERO.split('.')[0])).status,404);
 f.db.prepare('UPDATE site_settings SET hero_image=? WHERE id=1').run('other-photo.png');assert.equal((await fail('home/hero')).status,404);
 f.store.setHeroImage(HERO);
 fs.writeFileSync(candidate,Buffer.alloc(50));assert.equal((await fail('home/hero')).status,404);
 fs.truncateSync(candidate,6*1024*1024+1);assert.equal((await fail('home/hero')).status,404);
 f.store.setHeroImage(null);assert.equal((await fail('home/hero')).status,404);
 assert.equal((await f.call('web-unbind',{web:'a',method:'POST',data:{}})).status,200);
 assert.equal((await fail('home')).status,401);
});


test('native daily uses current pair and consent without exposing other tools',async t=>{
 const off=fixture(t),token=await off.bind('a');
 assert.equal((await off.call('daily/period',{token})).status,403);
 const f=fixture(t,{daily:true,activity:true}),a=await f.bind('a'),b=await f.bind('b');
 const call=(view,token,data)=>f.call('daily/'+view,{token,...(data?{method:'POST',data}:{})});
 assert.equal((await call('period')).status,401);
 const peer=await call('people',a);
 assert.equal(peer.status,200);
 assert.equal(peer.data.partner,'合成乙');
 assert.deepEqual(Object.keys(peer.data).sort(),['canPoke','detail','incoming','mood','partner','serverNow','track']);
 assert.equal((await call('signal',a,{action:'poke'})).status,200);
 const incoming=(await call('people',b)).data.incoming;
 assert.ok(incoming);
 assert.equal((await call('signal',b,{action:'takePoke',id:incoming})).data.received,true);
 assert.equal((await call('signal',b,{action:'takePoke',id:incoming})).data.received,false);
 const row={action:'period',start:'2026-10-01',end:'2026-10-04',note:'合成记录'};
 assert.equal((await call('period',a,row)).status,403);
 const mine=await call('period',b,row);
 assert.equal(mine.status,200);
 const id=mine.data.records[0].id;
 assert.equal((await call('period',a)).data.records,null);
 assert.equal((await call('period',b,{action:'share',on:true})).status,200);
 assert.equal((await call('period',a)).data.records[0].note,row.note);
 assert.equal((await call('period',a,{action:'removePeriod',id})).status,403);
 assert.equal((await call('period',b,{action:'unlink'})).status,400);
 await call('period',b,{action:'share',on:false});
 assert.equal((await call('period',a)).data.records,null);
 assert.equal((await call('period',b,{action:'removePeriod',id})).data.records.length,0);
 const pulse=()=>call('signal',a,{action:'pulse',visible:true,section:'daily'});
 assert.equal((await pulse()).data.mutual,false);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM visits').get().n,0);
 assert.equal((await call('presence',a,{action:'presence',on:true})).data.mutual,false);
 const both=await call('presence',b,{action:'presence',on:true});
 assert.equal(both.data.mutual,true);
 assert.equal('records' in both.data,false);
 assert.equal((await pulse()).data.detail,false);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM visits').get().n,1);
 await call('presence',a,{action:'activityConsent',on:true});
 assert.equal((await pulse()).data.detail,false);
 await call('presence',b,{action:'activityConsent',on:true});
 assert.equal((await pulse()).data.detail,true);
 assert.equal((await call('presence',b,{action:'presence',on:false})).data.mutual,false);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM visits').get().n,0);
});

test('native paired avatar and travel structure stay scoped to authorized accounts',async t=>{
 const f=fixture(t,{extras:true}),a=await f.bind('a'),b=await f.bind('b');
 const avatar='avatar-12345678-0000-4000-8000-012345678901.png';
 fs.mkdirSync(f.media,{recursive:true});fs.writeFileSync(path.join(f.media,avatar),PNG);
 f.store.setUserAvatar('b',avatar);
 assert.equal((await f.call('daily/people',{token:a})).data.peerMime,'image/png');
 assert.deepEqual((await f.call('daily/avatar',{token:a})).data,PNG);
 assert.equal((await f.call('daily/avatar',{token:b})).status,404);
 const change=(token,data)=>f.call('travel-checklist/manage',{method:'POST',token,data});
 const sheet=async token=>(await f.call('travel-checklist',{token})).data;
 const created=await change(a,{action:'createTrip',name:'测试清单'});
 assert.equal(created.status,200);
 const tripId=created.data.selectedTripId;
 assert.equal((await sheet(b)).trips.length,0);
 const version=async()=>(await sheet(a)).trips[0].structureVersion;
 const fields={tripId,structureVersion:await version(),action:'createCategory',name:'测试分类'};
 assert.equal((await change(a,fields)).status,200);
 assert.equal((await change(a,fields)).status,409);
 const categoryId=(await sheet(a)).trips[0].categories[0].id;
 assert.equal((await change(a,{tripId,categoryId,structureVersion:await version(),action:'createItem',name:'测试条目'})).status,200);
 assert.equal((await change(a,{tripId,structureVersion:await version(),action:'setShared',shared:true})).status,200);
 assert.equal((await sheet(b)).trips[0].categories[0].items[0].name,'测试条目');
 assert.equal((await change(b,{...fields,structureVersion:await version()})).status,200);
 assert.equal((await change(b,{action:'setShared',tripId,shared:false,structureVersion:await version()})).status,403);
 assert.equal((await change(a,{tripId,action:'deleteTrip'})).status,400);
 f.db.exec('DELETE FROM pairs');
 assert.notEqual((await f.call('daily/avatar',{token:a})).status,200);
});
