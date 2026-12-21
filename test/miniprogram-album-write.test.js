'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),{DatabaseSync}=require('node:sqlite');
const {Readable}=require('node:stream'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {readConfig,createApi,createStore}=require('../miniprogram-auth');
const {MAX_PHOTO_BYTES,createWriter,readUpload}=require('../miniprogram-media');
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZz8AAAAASUVORK5CYII=','base64');
const env={COUPLE_MINI_SCOPE:'existing-two-only',COUPLE_MINI_APP_ID:'wx'+'a'.repeat(16),COUPLE_MINI_APP_SECRET:'b'.repeat(32),COUPLE_MINI_BINDING_KEY_HEX:'c'.repeat(64),COUPLE_PUBLIC_ORIGIN:'https://family.invalid'};
function fixture(t,writable=true){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'native-write-test-')),db=new DatabaseSync(':memory:');
 t.after(()=>{db.close();for(const name of fs.readdirSync(temp)){
    assert.match(name,/^[a-f0-9-]{36}\.png$/);
    const p=path.join(temp,name);assert.equal(path.dirname(p),temp);fs.unlinkSync(p);
  }fs.rmdirSync(temp);});
 db.exec("PRAGMA foreign_keys=ON;CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,active INTEGER);CREATE TABLE public_account_ids(owner TEXT,code INTEGER,retired INTEGER);CREATE TABLE anniversaries(id TEXT,title TEXT,date TEXT,note TEXT,sort_order INTEGER);CREATE TABLE photos(id TEXT PRIMARY KEY,name TEXT,mime TEXT,created_at TEXT,sort_order INTEGER);INSERT INTO users VALUES('fixture-a','lyz','合成甲',1),('fixture-b','sqq','合成乙',1),('fixture-other','lyz','同名合成账号',1);INSERT INTO public_account_ids VALUES('fixture-a',521,0),('fixture-b',520,0),('fixture-other',311,0)");
 const connect=createStore(db),config=readConfig({...env,COUPLE_MINI_BINDING:'enabled',...(writable?{COUPLE_MINI_ALBUM_WRITES:'enabled'}:{})});
 const mime=buf=>buf.subarray(0,8).equals(PNG.subarray(0,8))?'image/png':null;
 let counter=0,failDb=false;
 const insert=db.prepare('INSERT INTO photos(id,name,mime,created_at,sort_order) VALUES(?,?,?,?,?)');
 const writePhoto=createWriter(temp,mime,({id,name,mime,createdAt})=>{if(failDb)throw Error('synthetic commit failure');insert.run(id,name,mime,createdAt,-(++counter));});
 const rename=db.prepare('UPDATE photos SET name=? WHERE id=? RETURNING id,name,mime,created_at AS createdAt');
 const query=createApi({config,getPairAccess:id=>['fixture-a','fixture-b'].includes(id)?{kind:'legacy',paired:true,pairId:'album-test'}:null,openStore:()=>connect,webSession:id=>id?{sid:'synthetic-browser',userId:id}:null,webSessionStillValid:()=>true,
   exchange:async c=>({openid:'openid-for-'+c}),writePhoto,renamePhoto:(id,name)=>rename.get(name,id)});
 const call=(route,{data,token,method='POST',web,bytes,header={}}={})=>query({path:route,method,headers:{'x-pair-id':'album-test',host:config.host,origin:config.origin,'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...header},request:web,body:async()=>data??{},bytes});
 async function bind(id,code){
   const [s,x]=await call('web-bind',{web:id});assert.equal(s,201);
   const [pending,candidate]=await call('login',{data:{code,ticket:x.ticket}});
   assert.equal(pending,202);
   assert.equal((await call('web-confirm-bind',{web:id,data:{ticket:x.ticket,proof:candidate.confirmationCode}}))[0],200);
   const [r,v]=await call('login',{data:{code}});assert.equal(r,200);return v.token;
 }
 const upload=(token,{bytes=async()=>PNG,header={},data}={})=>call('album/upload',{token,header:{'content-type':'image/png',...header},bytes,data});
 return {db,temp,call,bind,upload,forceWriteError(){failDb=true;}};
}
test('writable scope must be explicitly enabled; no login or web cookie bypass and no removal route',async t=>{
 const f=fixture(t,false),token=await f.bind('fixture-a','one-id-123');
 assert.equal((await f.call('album',{method:'GET',token}))[1].writable,false);
 let opened=false;
 assert.equal((await f.upload(token,{bytes:async()=>{opened=true;return PNG;}}))[0],403);
 assert.equal((await f.call('album/rename/mock',{token,data:{name:'A'}}))[0],403);
 assert.equal((await f.upload(undefined,{bytes:async()=>{opened=true;return PNG;}}))[0],401);
 assert.equal((await f.call('web-bind',{web:'fixture-other'}))[0],403);
 assert.equal((await f.call('album/image/mock',{method:'DELETE',token}))[0],404);
 assert.equal(opened,false);assert.deepEqual(fs.readdirSync(f.temp),[]);
});
test('safe bytes and display names use same shared SQLite/media, duplicate retries and strict name only',async t=>{
 const f=fixture(t),a=await f.bind('fixture-a','one-id-123'),b=await f.bind('fixture-b','two-id-456');
 const [s,p]=await f.upload(a,{header:{'x-album-name':encodeURIComponent('合成照片')}});
 assert.equal(s,201);assert.match(p.id,/^[a-f0-9-]{36}$/);assert.equal(p.name,'合成照片');
 assert.deepEqual(fs.readFileSync(path.join(f.temp,p.id+'.png')),PNG);
 const again=await f.upload(a,{header:{'x-album-name':encodeURIComponent('合成照片')}});
 assert.equal(again[0],200);assert.equal(again[1].id,p.id);assert.equal(fs.readdirSync(f.temp).length,1);
 const result=await f.call('album',{method:'GET',token:b});assert.equal(result[1].writable,true);assert.equal(result[1].items[0].id,p.id);
 for(const bad of [{name:'OK',mime:'image/gif'},{name:'\u0000错'},{name:' '},{name:'文'.repeat(101)}])
   assert.equal((await f.call('album/rename/'+p.id,{token:b,data:bad}))[0],400);
 assert.equal((await f.call('album/rename/'+p.id,{token:b,data:{name:'  新名  '}}))[1].name,'新名');
 assert.equal(f.db.prepare('SELECT name FROM photos WHERE id=?').get(p.id).name,'新名');
 assert.equal((await f.call('album/rename/missing',{token:b,data:{name:'无效'}}))[0],404);
});
test('invalid type, wrong signature, oversize, failed index and revoked request cannot create files',async t=>{
 const f=fixture(t),a=await f.bind('fixture-a','one-id-123');
 assert.equal((await f.upload(a,{header:{'content-type':'application/octet-stream'}}))[0],415);
 assert.equal((await f.upload(a,{header:{'content-type':'image/gif'}}))[0],400);
 assert.equal((await f.upload(a,{header:{'x-album-name':'%00'}}))[0],400);
 assert.equal((await f.upload(a,{bytes:async()=>Buffer.alloc(MAX_PHOTO_BYTES+1)}))[0],413);
 f.forceWriteError();
 await assert.rejects(f.upload(a),/synthetic commit failure/);
 assert.deepEqual(fs.readdirSync(f.temp),[]);
 let done;
 const uploading=f.upload(a,{bytes:()=>new Promise(r=>{done=r;})});
 assert.equal((await f.call('web-unbind',{web:'fixture-a'}))[0],200);
 done(PNG);
 assert.equal((await uploading)[0],401);
 assert.deepEqual(fs.readdirSync(f.temp),[]);
});
test('bounded stream enforces caps for declared and chunked bodies without saving anything',async ()=>{
 const stream=(data,headers)=>Object.assign(Readable.from(data),{headers});
 assert.deepEqual(await readUpload(stream([PNG],{'content-length':String(PNG.length)})),PNG);
 await assert.rejects(readUpload(stream([],{'content-length':String(MAX_PHOTO_BYTES+1)})),e=>e.status===413);
 await assert.rejects(readUpload(stream([Buffer.alloc(MAX_PHOTO_BYTES),Buffer.from('x')],{})),e=>e.status===413);
 await assert.rejects(readUpload(stream([PNG],{'content-length':String(PNG.length+1)})),e=>e.status===400);
});

