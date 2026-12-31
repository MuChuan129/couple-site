'use strict';
// Real HTTP through the app handler, bound only to an ephemeral loopback port.
// All sources/data are copied into an exclusive synthetic temporary fixture.
// The local QR is decoded independently; no WeChat/provider or real app access.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),http=require('node:http'),{execFileSync}=require('node:child_process');
const copy=require('../tools/test-server-sources.cjs');
const env={
 COUPLE_PUBLIC_ORIGIN:'https://family.invalid',COUPLE_MINI_SCOPE:'existing-two-only',
 COUPLE_MINI_APP_ID:'wx'+'a'.repeat(16),COUPLE_MINI_APP_SECRET:'b'.repeat(32),COUPLE_MINI_BINDING_KEY_HEX:'c'.repeat(64),
 COUPLE_MINI_BINDING:'enabled',COUPLE_MINI_PENDING_ENTRY:'enabled'
};
async function fixture(t,enabled){
 const parent=fs.realpathSync(os.tmpdir()),folder=fs.realpathSync(fs.mkdtempSync(path.join(parent,'couple-qr-http-')));
 assert.match(path.relative(parent,folder),/^couple-qr-http-[A-Za-z0-9]+$/);
 let db,httpServer;
 t.after(async()=>{
  if(httpServer){httpServer.closeAllConnections?.();await new Promise(resolve=>httpServer.close(resolve));}
  db?.closeFixture?.();
  assert.match(path.relative(parent,folder),/^couple-qr-http-[A-Za-z0-9]+$/);
  fs.rmSync(folder,{recursive:true,force:true});
 });
 copy(folder,['synthetic-a','synthetic-b']);
 fs.appendFileSync(path.join(folder,'database.js'),'\nmodule.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();};\n');
 db=require(path.join(folder,'database.js'));
 const native=require(path.join(folder,'miniprogram-auth.js'));
 const config={...env,...(enabled?{COUPLE_MINI_QR_BINDING:'enabled',COUPLE_MINI_QR_MODE:'internal',COUPLE_MINI_QR_ENV_VERSION:'develop'}:{})};
 let dispatch,exchangeCalls=0;
 const code=fs.readFileSync(path.join(folder,'server.js'),'utf8')+
  "\nfor(const [sid,id,ctx] of [['fixture-web-a','synthetic-a','a'],['fixture-web-a2','synthetic-a','c'],['fixture-web-b','synthetic-b','b']])sessions.set(sid,{userId:id,authEpoch:webAuthEpoch(id),personalPageContext:ctx.repeat(43),expires:Date.now()+10*60000});";
 vm.runInNewContext(code,{
  require(name){
   if(name==='node:http')return {createServer(fn){dispatch=fn;return {once(){},listen(){}};}};
   if(name==='./database')return db;
   if(name==='./miniprogram-auth')return {...native,readConfig:()=>native.readConfig(config),createApi:o=>native.createApi({...o,exchange:async()=>{exchangeCalls++;assert.fail('QR issuance/cancel may never call WeChat');}})};
   if(name.startsWith('./'))return require(path.join(folder,name));
   return require(name);
  },process:{env:config},__dirname:folder,Buffer,URL,console,setInterval:()=>({unref(){}}),clearInterval(){},setTimeout,clearTimeout
 });
 assert.equal(typeof dispatch,'function');
 httpServer=http.createServer(dispatch);
 await new Promise((resolve,reject)=>{httpServer.once('error',reject);httpServer.listen(0,'127.0.0.1',resolve);});
 const port=httpServer.address().port,base='http://127.0.0.1:'+port+'/api/miniprogram/';
 const context={a:'a',a2:'c',b:'b'};
 const call=(route,{method='GET',web,data,origin='https://family.invalid',pageHeader=true,extra={}}={})=>{
  const headers={Host:'family.invalid',Origin:origin,...(web?{Cookie:'couple_session=fixture-web-'+web,...(pageHeader?{'X-Couple-Personal-Page':context[web].repeat(43)}:{})}:{}),...(data?{'Content-Type':'application/json'}:{}),...extra};
  return new Promise((resolve,reject)=>{
   const req=http.request(base+route,{method,headers},res=>{
    const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('error',reject);res.on('end',()=>{
     const body=Buffer.concat(chunks);
     resolve({status:res.statusCode,headers:{get:name=>res.headers[name.toLowerCase()]??null},json:async()=>JSON.parse(body.toString('utf8')),arrayBuffer:async()=>body});
    });
   });req.on('error',reject);req.end(data?JSON.stringify(data):undefined);
  });
 };
 return {call,folder,exchangeCalls:()=>exchangeCalls};
}
test('QR-enabled real HTTP: scoped CSP, authenticated page, private GIF headers, actual decode, status/cancel and replay fences',async t=>{
 const f=await fixture(t,true),q=f.call;
 let r=await q('auth-options');assert.equal(r.status,200);assert.deepEqual(await r.json(),{binding:true,registration:false,pending:true,qrBinding:true,qrMode:'internal'});
 r=await q('link');assert.equal(r.status,403);await r.arrayBuffer();
 r=await q('link',{web:'a'});assert.equal(r.status,200);
 const csp=r.headers.get('content-security-policy');assert.match(csp,/img-src blob:/);assert.match(csp,/default-src 'none'/);assert.match(csp,/frame-ancestors 'none'/);assert.match(csp,/script-src 'nonce-[^']+'/);assert.doesNotMatch(csp,/img-src[^;]*data:/);await r.arrayBuffer();
 const issue=o=>q('web-qr-issue',{method:'POST',data:{},...o});
 for(const opt of [{},{web:'a',pageHeader:false},{web:'a',origin:'https://other.invalid'},{web:'a',extra:{'Sec-Fetch-Site':'cross-site'}}]){
  r=await issue(opt);assert.ok([403,409].includes(r.status));assert.ok(!(r.headers.get('content-type')||'').startsWith('image/'));await r.arrayBuffer();
 }
 r=await q('web-qr-issue',{web:'a'});assert.equal(r.status,404);await r.arrayBuffer();
 r=await issue({web:'a'});assert.equal(r.status,201);assert.equal(r.headers.get('content-type'),'image/gif');
 const attemptId=r.headers.get('x-couple-qr-attempt'),expiresAt=Number(r.headers.get('x-couple-qr-expires'));
 assert.match(attemptId,/^[A-Za-z0-9_-]{22}$/);assert.ok(expiresAt>Date.now()&&expiresAt<=Date.now()+300_000);
 assert.equal(r.headers.get('x-couple-qr-mode'),'internal');assert.match(r.headers.get('cache-control'),/no-store/);
 assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin');
 const image=Buffer.from(await r.arrayBuffer());assert.equal(image.length,Number(r.headers.get('content-length')));assert.ok(['GIF87a','GIF89a'].includes(image.subarray(0,6).toString('ascii')));
 const file=path.join(f.folder,'synthetic-qr.gif');fs.writeFileSync(file,image,{flag:'wx'});
 const decoded=execFileSync('python',['-c',"from PIL import Image;import cv2,numpy as np,sys; im=np.array(Image.open(sys.argv[1]).convert('RGB')); txt,pts,_=cv2.QRCodeDetector().detectAndDecode(im); print(txt)",file],{encoding:'utf8',timeout:10000}).trim();
 assert.match(decoded,/^couple-bind:v1:b_[A-Za-z0-9_-]{22}$/);assert.ok(!decoded.includes(attemptId));
 const expected={state:'issued',expiresAt,displayCode:null,reviewId:null};
 const web=(name,who='a')=>q(name,{method:'POST',web:who,data:{attemptId}});
 r=await web('web-qr-status');assert.equal(r.status,200);assert.deepEqual(await r.json(),expected);
 for(const who of ['a2','b']){r=await web('web-qr-status',who);assert.equal(r.status,410);await r.arrayBuffer();}
 r=await web('web-qr-cancel');assert.equal(r.status,200);assert.deepEqual(await r.json(),{...expected,state:'cancelled'});
 r=await web('web-qr-status');assert.equal(r.status,200);assert.deepEqual(await r.json(),{...expected,state:'cancelled'});
 r=await q('qr-claim',{method:'POST',data:{scene:decoded.slice('couple-bind:v1:'.length),code:'synthetic-no-provider'}});assert.equal(r.status,410);await r.arrayBuffer();
 assert.equal(f.exchangeCalls(),0);
});
test('QR-off real HTTP: old binding page policy and exact options stay unchanged',async t=>{
 const f=await fixture(t,false);let r=await f.call('auth-options');assert.equal(r.status,200);assert.deepEqual(await r.json(),{binding:true,registration:false,pending:true});
 r=await f.call('link',{web:'a'});assert.equal(r.status,200);assert.doesNotMatch(r.headers.get('content-security-policy'),/img-src blob:/);await r.arrayBuffer();
 r=await f.call('web-qr-issue',{method:'POST',web:'a',data:{}});assert.equal(r.status,404);await r.arrayBuffer();assert.equal(f.exchangeCalls(),0);
});
