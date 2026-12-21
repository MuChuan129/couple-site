'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),{Readable}=require('node:stream');
const fs=require('node:fs'),vm=require('node:vm'),os=require('node:os'),path=require('node:path');
const copy=require('../tools/test-server-sources.cjs');
const actual=require('../miniprogram-auth');
async function setup(t,{read=true,write=false}={}){
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'couple-native-profile-it-'))),parent=fs.realpathSync(os.tmpdir());
 let store;
 t.after(()=>{
  store?.closeFixture();
  const rel=path.relative(parent,root);
  assert.match(rel,/^couple-native-profile-it-[A-Za-z0-9]+$/);
  fs.rmSync(root,{recursive:true,force:true});
 });
 copy(root);fs.mkdirSync(path.join(root,'data'));
 const initial=new DatabaseSync(path.join(root,'data','site.db'));
 initial.exec("CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT NOT NULL COLLATE NOCASE UNIQUE,display_name TEXT NOT NULL,role TEXT NOT NULL,active INTEGER NOT NULL,salt TEXT NOT NULL,password_hash TEXT NOT NULL,gender TEXT); INSERT INTO users VALUES('a','lyz','合成甲','user',1,'fixture-only','fixture-hash','female'),('b','sqq','合成乙','admin',1,'fixture-only','fixture-hash','female'),('z','other','无效身份','user',1,'fixture-only','fixture-hash',NULL)");
 initial.close();
 fs.appendFileSync(path.join(root,'database.js'),'\nmodule.exports.fixtureDb=db;module.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();};\n');
 store=require(path.join(root,'database.js'));
 const env={COUPLE_MINI_BINDING:'enabled',COUPLE_PUBLIC_ORIGIN:'https://family.invalid',COUPLE_MINI_SCOPE:'existing-two-only',COUPLE_MINI_APP_ID:'wx'+'a'.repeat(16),COUPLE_MINI_APP_SECRET:'b'.repeat(32),COUPLE_MINI_BINDING_KEY_HEX:'c'.repeat(64),
  ...(read?{COUPLE_MINI_PROFILE:'enabled'}:{}),...(write?{COUPLE_MINI_PROFILE_WRITES:'enabled'}:{})};
 let handle,clock=Date.now();
 const here=fs.readFileSync(path.join(root,'server.js'),'utf8');
 vm.runInNewContext(here+"\nfor(const id of ['a','b','z'])sessions.set('fixture-cookie-'+id,{userId:id,personalPageContext:id.repeat(43),expires:Date.now()+60000});",{
   require(name){
    if(name==='node:http')return {createServer(fn){handle=fn;return {once(){},listen(){}};}};
    if(name==='./database')return store;
    if(name==='./miniprogram-auth')return {...actual,readConfig:()=>actual.readConfig(env),createApi:o=>actual.createApi({...o,clock:()=>clock,exchange:async code=>({openid:code})})};
    if(name.startsWith('./'))return require(path.join(root,name));
    return require(name);
   },process:{env},__dirname:root,Buffer,URL,console,setInterval:()=>({unref(){}}),clearInterval(){}
 });
 async function request(route,{method='GET',token,web,data,origin='https://family.invalid'}={}){
  const input=data===undefined?[]:[Buffer.from(JSON.stringify(data))];
  const req=Object.assign(Readable.from(input),{method,url:route,socket:{remoteAddress:'127.0.0.1'},headers:{
    host:'family.invalid',origin,...(token?{authorization:'Bearer '+token}:{}),...(web?{'x-couple-personal-page':web.repeat(43),cookie:'couple_session=fixture-cookie-'+web}:{}),...(data?{'content-type':'application/json'}:{})}});
  const result={headers:{},body:null,status:0,setHeader(k,v){this.headers[k]=v;},writeHead(status,h){this.status=status;Object.assign(this.headers,h);},end(body){this.body=JSON.parse(body);}};
  await handle(req,result);return result;
 }
 const API='/api/miniprogram/';
 const call=(route,o)=>request(API+route,o);
 async function bind(web){
  const started=await call('web-bind',{method:'POST',web,data:{}});assert.equal(started.status,201);
  const ticket=started.body.ticket,code='fixture-open-id-'+web;
  const pending=await call('login',{method:'POST',data:{ticket,code}});
  assert.equal(pending.status,202);
  assert.equal((await call('web-confirm-bind',{method:'POST',web,data:{ticket,proof:pending.body.confirmationCode}})).status,200);
  const auth=await call('login',{method:'POST',data:{code}});assert.equal(auth.status,200);
  return auth.body.token;
 }
 return {store,db:store.fixtureDb,request,call,bind,advance:n=>{clock+=n;},save:(token,data)=>call('profile/save',{method:'POST',token,data})};
}
test('reads and writes default closed separately; an account token cannot reach web/private/admin endpoints',async t=>{
 const off=await setup(t,{read:false,write:true}),locked=await setup(t,{read:true});
 const a=await off.bind('a'),b=await locked.bind('b');
 assert.equal((await off.call('profile',{token:a})).body.code,'mini-profile-disabled');
 assert.equal((await off.save(a,{displayName:'尝试更名'})).body.code,'mini-profile-disabled');
 assert.deepEqual((await off.call('me',{token:a})).body,{displayName:'合成甲',username:'lyz',legacyAccount:true,ownAvatar:{read:false,write:false,mime:null},pairAccess:{paired:false,kind:'locked',pairId:null},accountOnly:true,personalSpace:false,allowOwnProfile:false});
 assert.equal((await locked.call('profile',{web:'b'})).status,401);
 assert.equal((await locked.request('/api/profile',{token:b})).status,401);
 assert.equal((await locked.call('profile/a',{token:b})).status,404);
 assert.equal((await locked.call('profile/avatar',{token:b})).status,404);
 assert.equal((await locked.call('web-bind',{method:'POST',web:'z',data:{}})).status,403);
 const publicData=await locked.call('profile',{token:b});
 assert.deepEqual(publicData.body,{displayName:'合成乙',publicId:520,gender:'female',writable:false,genderEditable:false,wechatBound:true,avatarMime:null,avatarWritable:false});
 assert.match(publicData.headers['Cache-Control'],/private, no-store/);
 assert.equal((await locked.save(b,{displayName:'写不能通过'})).body.code,'mini-profile-readonly');
});
test('write uses exact own profile and canonical fields; paused and active pairs cannot be changed or have consent affected',async t=>{
 const f=await setup(t,{write:true}),a=await f.bind('a'),b=await f.bind('b');
 assert.deepEqual((await f.call('profile',{token:a})).body,{displayName:'合成甲',publicId:521,gender:'female',writable:true,genderEditable:true,wechatBound:true,avatarMime:null,avatarWritable:false});
 for(const [key,value]of [['username','new'],['newPassword','x'],['currentPassword','x'],['publicId',520],['role','admin'],['avatarUrl','secret'],['id','b'],['mood','happy'],['paired',false]]){
  assert.equal((await f.save(a,{displayName:'不能部分更新',[key]:value})).body.code,'mini-profile-invalid');
 }
 assert.equal((await f.save(a,{displayName:'文'.repeat(61)})).body.code,'mini-profile-invalid');
 assert.equal((await f.save(a,{gender:'guess'})).body.code,'mini-profile-invalid');
 f.db.exec("INSERT INTO pairs(id,a,b) VALUES('paused-pair','a','b');INSERT INTO pair_consent(pair,owner,periods,presence) VALUES('paused-pair','a',1,1)");
 assert.equal((await f.call('profile',{token:a})).body.genderEditable,false);
 const both=await f.save(a,{displayName:'不可部分保存',gender:'male'});
 assert.equal(both.status,409);assert.equal(both.body.code,'mini-profile-gender-locked');
 assert.equal(f.db.prepare("SELECT display_name FROM users WHERE id='a'").get().display_name,'合成甲');
 assert.equal(f.db.prepare("SELECT periods FROM pair_consent WHERE owner='a'").get().periods,1);
 assert.equal((await f.save(a,{displayName:'超频不能部分写'})).status,429);
 f.advance(60_001);
 const renamed=await f.save(a,{displayName:'  本人昵称  '});
 assert.deepEqual(renamed.body,{displayName:'本人昵称',publicId:521,gender:'female',writable:true,genderEditable:false,wechatBound:true,avatarMime:null,avatarWritable:false});
 const web=await f.request('/api/profile',{web:'a'});
 assert.equal(web.body.displayName,'本人昵称');assert.equal(web.body.username,'lyz');assert.equal(web.body.publicId,521);
 assert.equal((await f.call('profile',{token:b})).body.displayName,'合成乙');
 f.db.exec("UPDATE users SET gender='male' WHERE id='b'");
 assert.equal((await f.call('profile',{token:a})).body.genderEditable,false);
 assert.equal((await f.save(a,{gender:null})).body.code,'mini-profile-gender-locked');
});
test('unpaired self-selected gender may remain unset; POST cannot continue after revoke or same-name reassignment',async t=>{
 const f=await setup(t,{write:true}),a=await f.bind('a');
 assert.equal((await f.save(a,{gender:null})).body.gender,null);
 assert.equal((await f.save(a,{gender:'male'})).body.gender,'male');
 const web=f.db.prepare("SELECT username,password_hash,role FROM users WHERE id='a'").get();
 assert.deepEqual({...web},{username:'lyz',password_hash:'fixture-hash',role:'user'});
 assert.equal((await f.call('web-unbind',{method:'POST',web:'a',data:{}})).status,200);
 assert.equal((await f.save(a,{displayName:'已解绑不能写'})).status,401);
 const a2=await f.bind('a');
 f.db.exec("UPDATE users SET active=0 WHERE id='a'");
 assert.equal((await f.call('profile',{token:a2})).status,401);
 assert.equal((await f.save(a2,{gender:'female'})).status,401);
 const row=f.db.prepare("SELECT gender FROM users WHERE id='a'").get();
 assert.equal(row.gender,'male');
});

