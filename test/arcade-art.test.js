'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const copyServer=require('../tools/test-server-sources.cjs');

test('only canonical WebP URLs serve isolated portrait bytes to authenticated users',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'couple-arcade-art-'));
  let app,store;
  const oldPort=process.env.COUPLE_PORT;
  t.after(async()=>{
    if(app?.server.listening)await new Promise(resolve=>app.server.close(resolve));
    store?.closeFixture();
    fs.rmSync(dir,{recursive:true,force:true});
    if(oldPort===undefined)delete process.env.COUPLE_PORT;else process.env.COUPLE_PORT=oldPort;
  });
  copyServer(dir);
  fs.appendFileSync(path.join(dir,'database.js'),'\nmodule.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();};\n');
  fs.appendFileSync(path.join(dir,'server.js'),'\nmodule.exports={server,seed:(id,userId)=>sessions.set(id,{userId,expires:Date.now()+60000})};\n');
  const art=path.join(dir,'data','arcade-art'), pub=path.join(dir,'public');
  fs.mkdirSync(art,{recursive:true}); fs.mkdirSync(pub);
  const dummy=Buffer.from('5249464610000000574542505650384c04000000deadbeef','hex');
  fs.writeFileSync(path.join(art,'fighter-rose.webp'),dummy);
  fs.writeFileSync(path.join(art,'fighter-blue.webp'),Buffer.from('not-a-webp'));
  fs.writeFileSync(path.join(art,'unlisted.webp'),dummy);
  fs.writeFileSync(path.join(art,'qq-poses.webp'),dummy);
  fs.writeFileSync(path.join(art,'zhou-poses.webp'),dummy);
  fs.writeFileSync(path.join(art,'qq-poses-source.webp'),dummy);
  for(const name of ['arcade.css','arcade.js','arcade-engine.js','arcade-sprites.js'])fs.writeFileSync(path.join(pub,name),'/* fixture */');
  process.env.COUPLE_PORT='0';
  app=require(path.join(dir,'server.js'));store=require(path.join(dir,'database.js'));
  store.addUser({id:'art-test',username:'art-test',displayName:'Art fixture',role:'user',active:true,salt:'fixture',hash:'fixture'});
  app.seed('art-session','art-test');
  if(!app.server.listening)await once(app.server,'listening');
  const port=app.server.address().port;
  function get(url,authed){
    return new Promise((resolve,reject)=>{
      const req=http.get({hostname:'127.0.0.1',port,path:url,headers:authed?{Cookie:'couple_session=art-session'}:{}},res=>{
        const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(chunks)}));
        res.on('error',reject);
      });
      req.on('error',reject);
    });
  }
  const row='/arcade-art/fighter-rose.webp',blue='/arcade-art/fighter-blue.webp';
  assert.equal((await get(row,false)).status,401);
  const file=await get(row+'?v=fixture',true);
  assert.equal(file.status,200);
  assert.deepEqual(file.bytes,dummy);
  assert.equal(file.headers['content-type'],'image/webp');
  assert.equal(file.headers['cache-control'],'private, no-store');
  assert.equal(file.headers['cross-origin-resource-policy'],'same-origin');
  assert.equal(file.headers['x-content-type-options'],'nosniff');
  assert.equal(file.headers.vary,'Cookie');
  assert.equal((await get(blue,true)).status,404);
  fs.writeFileSync(path.join(art,'fighter-blue.webp'),dummy);
  assert.deepEqual((await get(blue,true)).bytes,dummy);
  for(const name of ['qq-poses.webp','zhou-poses.webp']){
    const spriteUrl='/arcade-art/'+name;
    assert.equal((await get(spriteUrl,false)).status,401);
    const sprite=await get(spriteUrl,true);
    assert.equal(sprite.status,200);
    assert.deepEqual(sprite.bytes,dummy);
    assert.equal(sprite.headers['content-type'],'image/webp');
    assert.equal(sprite.headers['cache-control'],'private, no-store');
  }
  for(const url of ['/arcade-art/QQ-poses.webp','/arcade-art/zhou-poses.WEBP','/arcade-art/qq-poses-source.webp','/arcade-art/%71q-poses.webp','/arcade-art/unlisted.webp','/arcade-art/test/../fighter-rose.webp','/arcade-art/%2e/fighter-rose.webp','/data/arcade-art/fighter-rose.webp']){
    assert.equal((await get(url,true)).status,404,url);
  }
  for(const name of ['arcade.js','arcade-engine.js','arcade.css','arcade-sprites.js']){
    const code=await get('/'+name,false);
    assert.equal(code.status,200);
    assert.match(code.headers['content-type'],name.endsWith('.js')?/^text\/javascript;/:/^text\/css;/);
  }
});
