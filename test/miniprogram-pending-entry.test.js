'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readConfig,createApi}=require('../miniprogram-auth');
// Contract tests use a fresh Map for every case, with no sockets, SQLite, live AppID or keys.
const env={
 COUPLE_MINI_SCOPE:'existing-two-only',
 COUPLE_MINI_APP_ID:'wx'+'a'.repeat(16),
 COUPLE_MINI_APP_SECRET:'b'.repeat(32),
 COUPLE_MINI_BINDING_KEY_HEX:'c'.repeat(64),
 COUPLE_PUBLIC_ORIGIN:'https://test.invalid',
 COUPLE_MINI_PENDING_ENTRY:'enabled',COUPLE_MINI_BINDING:'enabled',COUPLE_MINI_REGISTRATION:'enabled',
};
function fixture(overrides={}){
 const config=readConfig({...env,...overrides});
 let time=100_000_000,sequence=0,registered=0;
 const codes=new Map(), identities=new Map();
 const users=new Map([['existing',{id:'existing',username:'test_existing',displayName:'合成账号',active:true,publicId:520}]]);
 const live=new Map([['browser-owner','existing'],['browser-other','existing']]);
 const store={
  userById:id=>users.get(id),identity:d=>identities.get(d),
  bound:id=>Array.from(identities.values()).find(x=>x.userId===id),
  bind(id,digest,version){
   if(this.bound(id)||identities.has(digest))return false;
   identities.set(digest,{userId:id,version});return true;
  }
 };
 const route=createApi({config,openStore:()=>store,clock:()=>time,
  exchange:async code=>{const openid=codes.get(code);codes.delete(code);return openid?{openid}:{invalid:true};},
  webSession:sid=>live.has(sid)?{sid,userId:live.get(sid)}:null,
  webSessionStillValid:s=>live.get(s.sid)===s.userId,
  registerAccount:async(_fields,digest,version,valid)=>{
   if(!valid())return null;
   const id='synthetic-'+(registered+1);if(!store.bind(id,digest,version))return null;
   registered++;return {id};
  },
  registrationAccount:id=>/^synthetic-\d+$/.test(id)?{id,username:'test_new',displayName:'合成新号'}:null,
 });
 const req=(path,body={},options={})=>route({path,method:options.method||'POST',headers:{
  host:config.host,origin:config.origin,'content-type':'application/json',
  ...(options.token?{authorization:'Bearer '+options.token}:{}),
 },body:async()=>body,request:options.sid});
 const login=(which,extra={})=>{const code='fixture-code-'+(++sequence);codes.set(code,'synthetic-openid-'+which);return req('login',{code,...extra});};
 const registration=(which,extra={})=>{const code='fixture-code-'+(++sequence);codes.set(code,'synthetic-openid-'+which);
  return req('register',{code,username:'test_new',displayName:'合成新号',password:'isolated-test-only-00',...extra});};
 return {req,login,registration,store,registered:()=>registered,advance:ms=>{time+=ms;}};
}
test('pending entry defaults off, and only verified new identities can reach it',async()=>{
 const off=fixture({COUPLE_MINI_PENDING_ENTRY:''});
 const [old,out]=await off.login('a');assert.equal(old,403);assert.equal(out.code,'mini-not-bound');
 const f=fixture();
 assert.notEqual((await f.req('login',{code:'fake-invalid-code'}))[0],202);
 const [status,p]=await f.login('a');
 assert.equal(status,202);assert.equal(p.pending,true);assert.equal(p.binding,true);assert.equal(p.registration,true);
 assert.match(p.pendingToken,/^[A-Za-z0-9_-]{43}$/);
 for(const k of ['token','openid','identity','userId','username','displayName'])assert.equal(Object.hasOwn(p,k),false,k);
 for(const path of ['me','album','anniversaries','personal/overview'])
  assert.equal((await f.req(path,{}, {method:'GET',token:p.pendingToken}))[0],401,path);
 assert.equal(f.registered(),0);assert.equal(f.store.bound('existing'),undefined);
});
test('an older payload or another verified WeChat cannot turn the pending page into a binding',async()=>{
 const f=fixture(),[,p]=await f.login('a'),[issued,{ticket}]=await f.req('web-bind',{}, {sid:'browser-owner'});
 assert.equal(issued,201);
 assert.equal((await f.login('a',{ticket}))[0],409);
 assert.equal((await f.login('b',{ticket,pendingToken:p.pendingToken}))[0],409);
 const [status,{confirmationCode,token}]=await f.login('a',{ticket,pendingToken:p.pendingToken});
 assert.equal(status,202);assert.equal(token,undefined);assert.match(confirmationCode,/^[A-Za-z0-9_-]{12}$/);
 assert.equal(f.store.bound('existing'),undefined);
 assert.notEqual((await f.req('web-confirm-bind',{ticket,proof:confirmationCode},{sid:'browser-other'}))[0],200);
 assert.equal((await f.req('web-confirm-bind',{ticket,proof:confirmationCode},{sid:'browser-owner'}))[0],200);
 const [entered,session]=await f.login('a');assert.equal(entered,200);assert.match(session.token,/^[A-Za-z0-9_-]{43}$/);
 assert.equal((await f.req('me',{},{method:'GET',token:session.token}))[0],200);
 assert.equal(f.registered(),0);
});
test('registration requires fresh matching WeChat and active pending intent; it returns no session',async()=>{
 const f=fixture(),[,first]=await f.login('a');
 assert.equal((await f.registration('b',{pendingToken:first.pendingToken}))[0],409);
 f.advance(10*60_000);
 assert.equal((await f.registration('a',{pendingToken:first.pendingToken}))[0],409);
 const [,fresh]=await f.login('a');
 const [status,result]=await f.registration('a',{pendingToken:fresh.pendingToken});
 assert.equal(status,201);assert.deepEqual(result,{ok:true});assert.equal(f.registered(),1);
 assert.notEqual((await f.registration('a',{pendingToken:fresh.pendingToken}))[0],201);
 const [entered,session]=await f.login('a');assert.equal(entered,200);assert.match(session.token,/^[A-Za-z0-9_-]{43}$/);
});
test('pending entry does not turn on binding or registration',async()=>{
 const f=fixture({COUPLE_MINI_BINDING:'',COUPLE_MINI_REGISTRATION:''});
 const [status,p]=await f.login('a');
 assert.equal(status,202);assert.equal(p.binding,false);assert.equal(p.registration,false);
 assert.equal((await f.registration('a',{pendingToken:p.pendingToken}))[0],404);
 assert.equal((await f.req('web-bind',{}, {sid:'browser-owner'}))[0],404);
});

test('same verified identity reuses the expiry and rotates only its pending intent',async()=>{
 const f=fixture(),[,a]=await f.login('a');
 f.advance(1000);
 const [,b]=await f.login('a');
 assert.equal(b.expiresAt,a.expiresAt);
 assert.notEqual(b.pendingToken,a.pendingToken);
 assert.equal((await f.registration('a',{pendingToken:a.pendingToken}))[0],409);
 assert.equal(f.registered(),0);
});

