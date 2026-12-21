'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createApi,createStore,readConfig}=require('../miniprogram-auth');
const link=require('../miniprogram-link');
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,gender TEXT,active INTEGER); CREATE TABLE public_account_ids(owner TEXT,code INTEGER,retired INTEGER);CREATE TABLE anniversaries(id TEXT,title TEXT,date TEXT,note TEXT,sort_order INTEGER);INSERT INTO users VALUES('one','lyz','隔离测试甲','female',1),('two','sqq','隔离测试乙','male',1),('out','out','不合资格','male',1);INSERT INTO public_account_ids VALUES('one',521,0),('two',520,0),('out',802,0);");
 const config=readConfig({COUPLE_MINI_LOCAL_BRIDGE:'enabled'});
 let now=300000,webActive=true;
 const fn=createApi({config,getPairAccess:()=>({paired:true,kind:'legacy',pairId:'test'}),openStore:o=>createStore(db,o),clock:()=>now,exchange:()=>assert.fail('local may never use remote WeChat exchange'),
   webSession:req=>req.actor?{sid:'fixture-cookie',userId:req.actor}:null,
   webSessionStillValid:slot=>webActive&&slot.sid==='fixture-cookie'});
 const call=(path,{method='GET',data={},token,actor,remote='127.0.0.1',host='localhost:3010',origin='http://localhost:3010',extra={}}={})=>
  fn({path,method,headers:{'x-pair-id':'test',host,origin,'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...extra},
   request:{actor,socket:{remoteAddress:remote}},body:async()=>data});
 const issue=actor=>call('web-bind',{method:'POST',actor});
 const redeem=ticket=>call('login',{method:'POST',data:{ticket}});
 return {db,config,call,issue,redeem,advance:ms=>{now+=ms;},webOut:()=>{webActive=false;}};
}
test('local access is explicit and loopback-only; production config or remote headers cannot open it',async t=>{
 assert.equal(readConfig({}),null);
 for(const env of [{NODE_ENV:'production'},{COUPLE_PORT:'3011'},{COUPLE_PUBLIC_ORIGIN:'http://localhost:3010'},{COUPLE_MINI_APP_SECRET:'unrelated'}])
  assert.equal(readConfig({COUPLE_MINI_LOCAL_BRIDGE:'enabled',...env}),null);
 const f=fixture(t);assert.ok(f.config.localBridge);assert.equal(f.config.origin,'http://localhost:3010');
 assert.equal(f.config.homeMoodWrites,false);assert.equal(f.config.homeDanmakuWrites,false);assert.equal(f.config.homeHeroWrites,false);
 const enabled=readConfig({COUPLE_MINI_LOCAL_BRIDGE:'enabled',COUPLE_MINI_LOCAL_HOME_WRITES:'enabled'});
 assert.equal(enabled.homeMoodWrites,true);assert.equal(enabled.homeDanmakuWrites,true);assert.equal(enabled.homeHeroWrites,true);
 assert.equal(enabled.albumWrites,undefined);assert.equal(enabled.profileWrites,undefined);
 assert.equal((await f.call('link',{actor:'one',remote:'192.0.2.2'}))[1].code,'mini-local-only');
 assert.equal((await f.call('link',{actor:'one',host:'0.0.0.0:3010'}))[1].code,'mini-host');
 for(const k of ['forwarded','x-forwarded-for','x-real-ip','via'])assert.equal((await f.call('link',{actor:'one',extra:{[k]:'fake'}}))[1].code,'mini-local-only');
 assert.equal((await f.call('web-bind',{method:'POST',actor:'one',origin:'http://another.invalid'}))[1].code,'mini-origin');
 assert.equal((await f.issue('out'))[0],403);assert.equal((await f.issue(undefined))[0],403);
 assert.match(link.page('synthetic',false,true),/本机小程序登录|一分钟/);
});
test('only authenticated web one-time code can issue read-only local bearer; no DB binding is created',async t=>{
 const f=fixture(t);
 assert.equal((await f.call('me',{actor:'one'}))[0],401);
 const [status,issued]=await f.issue('one');assert.equal(status,201);assert.equal(issued.expiresAt,360000);
 assert.equal((await f.call('login',{method:'POST',data:{ticket:issued.ticket,code:'fake-identity'}}))[0],400);
 const [ok,auth]=await f.redeem(issued.ticket);assert.equal(ok,200);
 assert.equal(auth.expiresAt,900000);assert.equal((await f.redeem(issued.ticket))[0],403);
 assert.deepEqual(await f.call('me',{token:auth.token}),[200,{pairAccess:{paired:true,kind:'legacy',pairId:'test'},accountOnly:false,personalSpace:false,ownAvatar:{read:false,write:false,mime:null},legacyAccount:true,allowOwnProfile:true,username:'lyz',displayName:'隔离测试甲'}]);
 assert.equal((await f.call('anniversaries',{token:auth.token}))[1].writable,false);
 assert.equal((await f.call('anniversaries/add',{method:'POST',token:auth.token}))[0],403);
 assert.equal((await f.call('web-unbind',{method:'POST',actor:'one'}))[0],404);
 assert.equal(f.db.prepare("SELECT name FROM sqlite_master WHERE name='mini_identity_bindings'").get(),undefined);
 f.webOut();assert.equal((await f.call('me',{token:auth.token}))[0],401);
});
test('expired code, account deactivation and replacement authorization revoke local access',async t=>{
 const f=fixture(t),first=(await f.issue('one'))[1];f.advance(60001);assert.equal((await f.redeem(first.ticket))[0],403);
 const a=(await f.redeem((await f.issue('one'))[1].ticket))[1];
 const b=(await f.redeem((await f.issue('one'))[1].ticket))[1];
 assert.equal((await f.call('me',{token:a.token}))[0],401);
 assert.equal((await f.call('me',{token:b.token}))[0],200);
 f.db.exec("UPDATE users SET active=0 WHERE id='one'");
 assert.equal((await f.call('me',{token:b.token}))[0],401);assert.equal((await f.issue('one'))[0],403);
});
