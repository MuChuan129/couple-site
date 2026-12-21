'use strict';

// Exercise the actual handler and ALTCHA library with in-memory HTTP/DB fixtures.
// No port, service, browser, real account or live challenge is used. The signer
// derives a key once to build a deterministic synthetic challenge; keep that
// known test value instead of solving any challenge.
const assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto'),{Readable}=require('node:stream'), test=require('node:test');
const {createLoginAltcha}=require('../login-altcha');
const {deriveKey}=require('altcha-lib/algorithms/pbkdf2');
const source=fs.readFileSync(path.join(__dirname,'../server.js'),'utf8');
const accounts=new Map(), passwords=new Map(), held={}, knownKeys=new Map();
const HOST='localhost:3010', ORIGIN='http://'+HOST, COUNTER=1050;
const HALF_DAY=43200000, CHALLENGE_TIME=180000;
let now=Math.floor(Date.now()/1000)*1000;
class TestDate extends Date { static now(){return now;} }
const makeLoginAltcha=()=>createLoginAltcha({
 now:()=>now, random:()=>COUNTER, secret:'isolated-altcha-test-instance',
 async deriveKey(parameters,salt,password){
  const result=await deriveKey(parameters,salt,password);
  knownKeys.set(parameters.nonce,Buffer.from(result.derivedKey).toString('hex'));
  return result;
 }
});
for(const [id,role,active] of [['fixture-alice','user',true],['fixture-admin','admin',true],['fixture-disabled','user',false]]) {
 const password=crypto.randomBytes(16).toString('base64url');
 const salt=crypto.randomBytes(16).toString('hex');
 const hash=crypto.scryptSync(password,salt,64).toString('hex');
 accounts.set(id,{id,username:id,displayName:id,active,role,gender:null,salt,hash});
 passwords.set(id,password);
}
let credentialLookups=0;
const storeStub={
 getPairAccess:()=>({kind:'locked',paired:false,pairId:null}),
 listAdminAccounts:()=>[...accounts.values()],
 MEDIA_DIR:'fixture-data-never-touched',IMAGE_EXTENSIONS:{},
 getUserById:id=>accounts.get(id),
 findUserByUsername:username=>{credentialLookups++;return accounts.get(username);},
 getUserAvatar:()=>null,
 matchThreeLeaderboard:{settleExpired(){}},
 changeOwnProfile:(id,patch)=>Object.assign(accounts.get(id),patch),
 updateUser:(id,patch)=>Object.assign(accounts.get(id),patch),
 listUsers:()=>[...accounts.values()],
 readState:()=>({photos:[],anniversaries:[],settings:{}}),
};
const fakeHttp={createServer(fn){held.fn=fn;return {listen(){},once(){}}}};
const noDisk=new Proxy({},{get(){throw new Error('Unexpected disk access by auth-only fixture');}});
function installFixture(publicOrigin){
vm.runInNewContext(source,{__dirname:path.resolve(__dirname,'..'),Buffer,Date:TestDate,URL,setInterval:()=>({unref(){}}),clearInterval(){},setTimeout,clearTimeout,process:{env:{COUPLE_PORT:'0',COUPLE_PUBLIC_ORIGIN:publicOrigin}},console:{log(){}},
 require(spec){if(spec==='node:http')return fakeHttp;if(spec==='./database')return storeStub;if(['./login-altcha','./login-altcha.js'].includes(spec))return {createLoginAltcha:makeLoginAltcha};if(spec==='node:fs')return noDisk;if(['./game-routes','./couple-routes','./personal-space','./web-registration-fields','./miniprogram-web-login','./anniversary-fields','./profile-fields','./miniprogram-auth','./miniprogram-media','./miniprogram-link'].includes(spec))return require('..'+spec.slice(1));return require(spec);}},
 {filename:'server.js'});
}
installFixture();
function request(url,{method='GET',body,ip='127.0.0.2',encrypted=false,cookie,headers={}}={}) {
 return new Promise((resolve,reject)=>{
  const req=Readable.from(body===undefined?[]:[Buffer.from(typeof body==='string'?body:JSON.stringify(body))]);
  req.method=method;req.url=url;req.socket={remoteAddress:ip,encrypted};req.headers={host:HOST,...body!==undefined?{'content-type':'application/json'}:{},...headers,...cookie?{cookie}:{}};
  const result={headers:{}};
  const res={writeHead(status,headers={}){result.status=status;Object.assign(result.headers,Object.fromEntries(Object.entries(headers).map(([k,v])=>[k.toLowerCase(),v])));},
    setHeader(k,v){result.headers[k.toLowerCase()]=v;},
    end(data){result.body=data===undefined?null:JSON.parse(data);resolve(result);}};
  Promise.resolve(held.fn(req,res)).catch(reject);
 });
}
const member='fixture-alice', admin='fixture-admin', inactive='fixture-disabled';
const check=(r,status)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r};
const issue=async(ip,headers)=>check(await request('/api/login/challenge',{ip,headers}),200);
function payload(challenge,changes={}){
 const derivedKey=knownKeys.get(challenge.parameters.nonce);
 assert.match(derivedKey,/^[a-f0-9]{64}$/);
 const solution={counter:COUNTER,derivedKey,...changes};
 return Buffer.from(JSON.stringify({challenge,solution})).toString('base64');
}
const submit=(username,password,altcha,extra)=>request('/api/login',{method:'POST',body:{username,password,altcha},...extra});
const login=async(username,password,extra)=>submit(username,password,payload((await issue(extra?.ip)).body),extra);
const credentials=(name,ip)=>login(name,passwords.get(name),{ip});
const cookie=r=>r.headers['set-cookie']?.split(';')[0];
const noCookie=r=>assert.equal(r.headers['set-cookie'],undefined);
const refused=(r,status,code)=>{check(r,status);if(code)assert.equal(r.body.code,code);noCookie(r);return r};
test('actual login uses signed ALTCHA once before credentials and preserves private session rules', async()=>{
 noCookie(check(await request('/api/me'),401));
 assert.equal(check(await request('/admin'),302).headers.location,'/');
 const ip='127.0.0.6', before=credentialLookups;
 const sample=await issue(ip,{'sec-fetch-site':'same-origin',origin:ORIGIN});
 assert.deepEqual(Object.keys(sample.body).sort(),['parameters','signature']);
 assert.match(sample.body.signature,/^[0-9a-f]{64}$/);
 assert.match(sample.body.parameters.keySignature,/^[0-9a-f]{64}$/);
 assert.equal(sample.body.parameters.algorithm,'PBKDF2/SHA-256');
 assert.equal(sample.body.parameters.expiresAt,now/1000+180);
 assert.deepEqual(sample.body.parameters.data,{purpose:'couple-login'});
 assert.equal(sample.headers['cache-control'],'no-store');
 noCookie(sample);
 for(const headers of [{'sec-fetch-site':'same-site'},{'sec-fetch-site':'cross-site'},{origin:'null'},{origin:'https://'+HOST},{origin:'http://localhost:3012'}]){
  refused(await request('/api/login/challenge',{ip,headers}),403);
  refused(await submit(member,passwords.get(member),payload(sample.body),{ip,headers}),403);
 }
 refused(await submit(member,passwords.get(member),payload(sample.body),{ip,headers:{'content-type':'text/plain'}}),415);
 refused(await request('/api/login',{method:'POST',body:'{',ip}),400);
 refused(await request('/api/login',{method:'POST',body:'[]',ip}),400);
 const oversized=refused(await request('/api/login',{method:'POST',body:'{}',ip,headers:{'content-length':'8193'}}),413);
 assert.equal(oversized.headers.connection,'close');
 refused(await submit(member,passwords.get(member),'x'.repeat(4097),{ip}),400,'login-altcha-invalid');
 refused(await submit(member,passwords.get(member),null,{ip}),400,'login-altcha-invalid');
 refused(await submit(member,passwords.get(member),payload(sample.body),{ip:'127.0.0.16',headers:{'x-forwarded-for':ip}}),409,'login-altcha-expired');
 refused(await submit(member,passwords.get(member),payload(sample.body),{ip,headers:{host:'localhost:3012'}}),409,'login-altcha-expired');
 const tampered=structuredClone(sample.body);tampered.parameters.cost++;
 refused(await submit(member,passwords.get(member),payload(tampered),{ip}),400,'login-altcha-invalid');
 assert.equal(credentialLookups,before);
 const results=await Promise.all([1,2].map(()=>submit(member,passwords.get(member),payload(sample.body),{ip,headers:{'sec-fetch-site':'same-origin',origin:ORIGIN}})));
 assert.deepEqual(results.map(o=>o.status).sort(),[200,409]);
 noCookie(results.find(r=>r.status===409));
 assert.equal(credentialLookups,before+1);
 const wrongProof=await issue(ip), wrongCount=credentialLookups;
 refused(await submit(member,passwords.get(member),payload(wrongProof.body,{derivedKey:'00'.repeat(32)}),{ip}),400,'login-altcha-invalid');
 refused(await submit(member,passwords.get(member),payload(wrongProof.body),{ip}),409,'login-altcha-expired');
 assert.equal(credentialLookups,wrongCount);
 const timed=await issue(ip);now+=CHALLENGE_TIME;
 refused(await submit(member,passwords.get(member),payload(timed.body),{ip}),409,'login-altcha-expired');
 const failedPw=await issue(ip);
 const wrong=refused(await submit(member,'incorrect-fixture-secret',payload(failedPw.body),{ip}),401);
 refused(await submit(member,passwords.get(member),payload(failedPw.body),{ip}),409,'login-altcha-expired');
 for(const response of [wrong, refused(await login('fixture-missing','incorrect-fixture-secret',{ip}),401),refused(await credentials(inactive,ip),401)]){
  assert.deepEqual(response.body,wrong.body);
  assert.equal(response.headers['cache-control'],'no-store');
 }
 for(let i=0;i<11;i++) refused(await login(member,'incorrect-fixture-secret',{ip}),401);
 const afterWindow=check(await credentials(member,ip),200);
 assert.equal(afterWindow.body.ok,true);
 assert.match(afterWindow.body.pageContext,/^[A-Za-z0-9_-]{43}$/);
 assert.match(afterWindow.headers['set-cookie'],/^couple_session=[0-9a-f]{64};.*HttpOnly;.*Secure;.*SameSite=Strict;.*Path=\/;.*Max-Age=43200/i);
 assert.equal(afterWindow.headers['cache-control'],'no-store');
 assert.equal(check(await request('/api/me',{cookie:cookie(afterWindow)}),200).body.id,member);
 check(await request('/api/admin/overview',{cookie:cookie(afterWindow)}),403);
 assert.equal(check(await request('/admin',{cookie:cookie(afterWindow)}),302).headers.location,'/');
 const adminSession=check(await credentials(admin,'127.0.0.7'),200);
 const view=check(await request('/api/admin/overview',{cookie:cookie(adminSession)}),200).body;
 assert.ok(view.users.every(user=>!('hash' in user)&&!('salt' in user)));
 const old=await request('/api/login/verify',{method:'POST',body:{},ip:'127.0.0.8'});
 assert.ok([401,404,405,410].includes(old.status));
 noCookie(old);
 check(await request('/api/logout',{method:'POST',cookie:cookie(afterWindow),headers:{'x-couple-personal-page':afterWindow.body.pageContext}}),200);
 check(await request('/api/me',{cookie:cookie(afterWindow)}),401);
 const expires=check(await credentials(member,'127.0.0.9'),200);
 now+=HALF_DAY+1;
 check(await request('/api/me',{cookie:cookie(expires)}),401);
 const disabled=check(await credentials(member,'127.0.0.10'),200);
 accounts.get(member).active=false;
 check(await request('/api/me',{cookie:cookie(disabled)}),401);
 accounts.get(member).active=true;
 const keep=check(await credentials(member,'127.0.0.12'),200);
 const discard=check(await credentials(member,'127.0.0.13'),200);
 const next=crypto.randomBytes(16).toString('base64url');
 check(await request('/api/profile',{method:'PATCH',cookie:cookie(keep),headers:{'x-couple-personal-page':keep.body.pageContext},body:{currentPassword:passwords.get(member),newPassword:next}}),200);
 check(await request('/api/me',{cookie:cookie(discard)}),401);
 check(await request('/api/me',{cookie:cookie(keep)}),200);
 check(await credentials(member,'127.0.0.14'),401);
 passwords.set(member,next);
 const adminLater=check(await credentials(admin,'127.0.0.15'),200);
 const changeActive=active=>request('/api/admin/users/'+member,{method:'PATCH',cookie:cookie(adminLater),headers:{'x-couple-personal-page':adminLater.body.pageContext},body:{active}});
 check(await changeActive(false),200);
 check(await changeActive(true),200);
 check(await request('/api/me',{cookie:cookie(keep)}),401);
 const issuer='127.0.0.11', heldIssue=await issue(issuer);
 for(let i=1;i<80;i++)await issue(issuer);
 assert.equal(refused(await request('/api/login/challenge',{ip:issuer}),429).headers['retry-after'],'2');
 check(await submit(member,passwords.get(member),payload(heldIssue.body),{ip:issuer}),200);
});

test('ALTCHA bounds CPU and state without evicting a browser’s still valid signed challenge',async()=>{
 let id=0, unblock;
 const waiting=new Promise(resolve=>{unblock=resolve;});
 let queued=true;
 const fixture=createLoginAltcha({
  now:()=>now, secret:'another-isolated-altcha-instance',deriveKey:()=>{},
  lib:{
   async createChallenge(opts){
    const signature=(++id).toString(16).padStart(64,'0');
    if(queued)await waiting;
    return {signature,parameters:{data:opts.data,expiresAt:opts.expiresAt,keySignature:'a'.repeat(64),nonce:signature}};
   },
   async verifySolution(){return {verified:true};}
  }
 });
 const firstWave=Array.from({length:8},(_,i)=>fixture.issue('independent-early-fixture-source-'+i));
 assert.equal(await fixture.issue('busy'),null);
 queued=false;unblock();
 assert.equal((await Promise.all(firstWave)).filter(Boolean).length,8);
 const original=await fixture.issue('original-source');
 assert.ok(original);
 for(let i=0;i<503;i++)assert.ok(await fixture.issue('independent-fixture-source-'+Math.floor(i/75)));
 assert.equal(await fixture.issue('one-more-source'),null);
 const proof=Buffer.from(JSON.stringify({challenge:original,solution:{counter:1000,derivedKey:'a'.repeat(64)}})).toString('base64');
 assert.equal(await fixture.verify('original-source',proof),'ok');
 assert.ok(await fixture.issue('replacement-after-a-slot-is-free'));
});

test('TLS-terminating proxy uses the pinned HTTPS origin for challenge and login',async()=>{
 const saved=held.fn, production='https://release.example',host='release.example',ip='127.0.0.1';
 try {
  installFixture(production);
  const issued=await issue(ip,{host});
  const headers={host,origin:production,'sec-fetch-site':'same-origin'};
  for(const rejected of [{...headers,origin:'http://'+host},{...headers,origin:'https://unrelated.example'},
    {...headers,host:'unrelated.example'},{...headers,origin:'https://unrelated.example','x-forwarded-host':'unrelated.example','x-forwarded-proto':'https'},
    {...headers,'sec-fetch-site':'cross-site'}]){
   refused(await submit(member,passwords.get(member),payload(issued.body),{ip,headers:rejected}),403);
  }
  const accepted=check(await submit(member,passwords.get(member),payload(issued.body),{ip,headers}),200);
  assert.match(accepted.headers['set-cookie'],/; Secure; SameSite=Strict;/);
  assert.equal(check(await request('/api/me',{cookie:cookie(accepted),headers:{host}}),200).body.id,member);
  for(const invalid of ['http://release.example','https://release.example/path','https://u:p@release.example']){
   assert.throws(()=>installFixture(invalid),/canonical HTTPS origin/);
  }
 } finally {held.fn=saved;}
});
