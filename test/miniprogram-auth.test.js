'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),{DatabaseSync}=require('node:sqlite');
const {readConfig,provider,createStore,createApi}=require('../miniprogram-auth');
const env={COUPLE_MINI_SCOPE:'existing-two-only',COUPLE_MINI_APP_ID:'wx'+'a'.repeat(16),COUPLE_MINI_APP_SECRET:'b'.repeat(32),COUPLE_MINI_BINDING_KEY_HEX:'c'.repeat(64),COUPLE_PUBLIC_ORIGIN:'https://family.invalid'};
function setup(){
 const d=new DatabaseSync(':memory:');
 d.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,active INTEGER); CREATE TABLE anniversaries (id TEXT,title TEXT,date TEXT,note TEXT,sort_order INTEGER); INSERT INTO users VALUES('test-a','lyz','虚构甲',1),('test-b','sqq','虚构乙',1),('test-c','other','虚构外人',1); INSERT INTO anniversaries VALUES('test-event','合成纪念日','2026-11-30','虚构资料',0)");
 d.exec("CREATE TABLE public_account_ids (owner TEXT PRIMARY KEY,code INTEGER NOT NULL UNIQUE,retired INTEGER NOT NULL DEFAULT 0); INSERT INTO public_account_ids(owner,code) VALUES ('test-a',521),('test-b',520),('test-c',522)");
 const c=readConfig({...env,COUPLE_MINI_BINDING:"enabled"}),s=createStore(d), live=new Map([['web-a','test-a'],['web-b','test-b'],['web-c','test-c']]);
 let now=1_886_000_000_000,calls=0;
 const valid=new Map([['code-abc-first','openid-fake-abc'],['code-abc-next','openid-fake-abc'],['code-xyz-first','openid-fake-xyz'],['code-registered','openid-fake-outside']]);
 const route=createApi({config:c,getPairAccess:()=>({paired:true,kind:'legacy',pairId:'test'}),openStore:()=>s,clock:()=>now,
  exchange:async(code)=>{calls++;const openid=valid.get(code);valid.delete(code);return openid?{openid}:{invalid:true};},
  webSession:sid=>live.has(sid)?{sid,userId:live.get(sid)}:null,webSessionStillValid:w=>live.get(w.sid)===w.userId});
 const req=(path,{data,token,web,origin='https://family.invalid',method='POST',host='family.invalid',extra={}}={})=>route({path,method,headers:{'x-pair-id':'test',host,origin,'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...extra},body:async()=>data??{},request:web});
 async function pair(web='web-a',code='code-abc-first'){const [s,b]=await req('web-bind',{web});assert.equal(s,201);const candidate=await req('login',{data:{code,ticket:b.ticket}});
   if(candidate[0]!==202)return candidate;
   assert.equal((await req('web-confirm-bind',{web,data:{ticket:b.ticket,proof:candidate[1].confirmationCode}}))[0],200);
   valid.set('fresh-login',code==='code-xyz-first'?'openid-fake-xyz':'openid-fake-abc');
   return req('login',{data:{code:'fresh-login'}});}
 return {d,s,req,pair,live,valid,calls:()=>calls,advance:t=>now+=t};
}
test('feature disabled unless explicitly configured; disabled does not touch SQLite/provider',async()=>{
 for(const bad of [
  {},{...env,COUPLE_MINI_SCOPE:'everyone'},{...env,COUPLE_MINI_BINDING_KEY_HEX:'x'},{...env,COUPLE_PUBLIC_ORIGIN:'http://family.invalid'},
 ])assert.equal(readConfig(bad),null);
 let called=false;const h=createApi({config:null,openStore:()=>{called=true;},exchange:()=>{called=true;}});
 assert.equal((await h({path:'login'}))[0],503);assert.equal(called,false);
});
test('provider targets only WeChat, times out, disables redirects, and strips returned secrets',async()=>{
 const cfg=readConfig(env);
 let captured;
 const fetcher=async(u,o)=>{captured={u,o};return {ok:true,json:async()=>({openid:'mock-demo-user',session_key:'never-output', unionid:'never-output'})};};
 assert.deepEqual(await provider(cfg,fetcher)('code-fake-123'),{openid:'mock-demo-user'});
 assert.equal(captured.u.origin,'https://api.weixin.qq.com');assert.equal(captured.u.pathname,'/sns/jscode2session');assert.equal(captured.u.searchParams.get('grant_type'),'authorization_code');
 assert.equal(captured.u.searchParams.get('js_code'),'code-fake-123');assert.equal(captured.o.redirect,'error');assert.ok(captured.o.signal instanceof AbortSignal);
 assert.deepEqual(await provider(cfg,async()=>({ok:true,json:async()=>({errcode:40029})}))('fake00'),{invalid:true});
 assert.deepEqual(await provider(cfg,async()=>{throw Error('never leaked');})('fake00'),{});
});
test('unauthenticated, wrong origin, wrong host and non-family users cannot bind or see data',async()=>{
 const m=setup();
 assert.equal((await m.req('web-bind',{web:'web-a',origin:'https://other.invalid'}))[0],403);
 assert.equal((await m.req('web-bind',{web:'web-b',host:'other.invalid'}))[0],403);
 assert.equal((await m.req('web-bind',{web:'web-c'}))[0],403);
 assert.equal((await m.req('web-bind'))[0],403);
 assert.equal((await m.req('link',{method:'GET',web:'web-c'}))[0],403);
 for(const key of ['openid','username','password','userId'])assert.equal((await m.req('login',{data:{code:'code-abc-first',[key]:'fake'}}))[0],400);
 m.d.prepare('UPDATE users SET username=? WHERE id=?').run('sqq','test-c');
 assert.equal((await m.req('web-bind',{web:'web-c'}))[0],403);
 assert.equal(m.calls(),0);
 assert.equal((await m.req('login',{data:{code:'code-registered'}}))[0],403);
 assert.equal((await m.req('me',{method:'GET',web:'web-a'}))[0],401);
 assert.equal((await m.req('anniversaries',{method:'GET',web:'web-a'}))[0],401);
 for(const path of ['state','photos','admin/database','anniversaries/item','web-unbind'])assert.equal((await m.req(path,{method:'GET'}))[0],404);
});
test('same SQLite explicit binding, identity verification, native read-only data, logout and restart discipline',async()=>{
 const m=setup();
 const [status,response]=await m.pair();assert.equal(status,200);
 const {token}=response;assert.deepEqual(Object.keys(response).sort(),['expiresAt','token']);
 assert.deepEqual(await m.req('me',{method:'GET',token}),[200,{pairAccess:{paired:true,kind:'legacy',pairId:'test'},accountOnly:false,personalSpace:false,ownAvatar:{read:false,write:false,mime:null},legacyAccount:true,allowOwnProfile:false,username:'lyz',displayName:'虚构甲'}]);
 assert.deepEqual(await m.req('anniversaries',{method:'GET',token}),[200,{items:[{id:'test-event',title:'合成纪念日',date:'2026-11-30',note:'虚构资料'}],hasMore:false,writable:false}]);
 assert.equal((await m.req('anniversaries',{token}))[0],404);
 const stored=m.d.prepare('SELECT * FROM mini_identity_bindings').get();
 assert.equal(stored.user_id,'test-a');assert.match(stored.openid_digest,/^[0-9a-f]{64}$/);assert.notEqual(stored.openid_digest,'openid-fake-abc');
 assert.deepEqual(await m.req('link',{method:'GET',web:'web-a'}),[200,{bound:true,bindingEnabled:true}]);
 m.d.prepare('UPDATE anniversaries SET note=? WHERE id=?').run('网页端合成更新','test-event');
 assert.equal((await m.req('anniversaries',{method:'GET',token}))[1].items[0].note,'网页端合成更新');
 const [s2,r2]=await m.req('login',{data:{code:'code-abc-next'}});assert.equal(s2,200);
 assert.equal((await m.req('me',{method:'GET',token}))[0],401);
 assert.equal((await m.req('logout',{token:r2.token}))[0],200);
 assert.equal((await m.req('me',{method:'GET',token:r2.token}))[0],401);
});
test('five-minute tickets cannot replay, survive logout, or overwrite an existing binding',async()=>{
 const m=setup();const [_,first]=await m.req('web-bind',{web:'web-a'});
 m.advance(300_001);assert.equal((await m.req('login',{data:{code:'code-abc-first',ticket:first.ticket}}))[0],403);
 const [__,v]=await m.req('web-bind',{web:'web-a'});
 m.live.delete('web-a');assert.equal((await m.req('login',{data:{code:'code-abc-first',ticket:v.ticket}}))[0],403);
 m.live.set('web-a','test-a');const [___,current]=await m.req('web-bind',{web:'web-a'});
 assert.equal((await m.req('login',{data:{code:'code-abc-first',ticket:current.ticket}}))[0],202);
 assert.equal((await m.req('login',{data:{code:'code-xyz-first',ticket:current.ticket}}))[0],403);
 const [ok]=await m.pair('web-a','code-abc-next');assert.equal(ok,200);
 m.valid.set('another-code','openid-fake-abc');
 const [st]=await m.pair('web-b','another-code');assert.equal(st,409);
 assert.deepEqual(await m.req('link',{method:'GET',web:'web-b'}),[200,{bound:false,bindingEnabled:true}]);
});
test('real-time user permission checks, unlink, and 30-minute bearer expiry',async()=>{
 const m=setup(),a=(await m.pair())[1],b=(await m.pair('web-b','code-xyz-first'))[1];
 m.d.prepare('UPDATE users SET active=0 WHERE id=?').run('test-a');
 assert.equal((await m.req('me',{method:'GET',token:a.token}))[0],401);
 assert.equal((await m.req('web-unbind',{web:'web-b'}))[0],200);
 assert.equal((await m.req('me',{method:'GET',token:b.token}))[0],401);
 m.d.prepare('UPDATE users SET active=1 WHERE id=?').run('test-a');
 const next=(await m.req('login',{data:{code:'code-abc-next'}}))[1];
 m.advance(1_800_001);
 assert.equal((await m.req('anniversaries',{method:'GET',token:next.token}))[0],401);
});

