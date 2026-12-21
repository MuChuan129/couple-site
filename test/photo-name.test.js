'use strict';

const copyTestServerSources = require('../tools/test-server-sources.cjs');

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const test = require('node:test');

test('album rename shares existing access and modifies metadata only', async () => {
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'couple-photo-name-test-'));
  const prior=process.env.COUPLE_PORT;
  let fixture, store;
  try {
    // Real application modules and ephemeral synthetic database only; never copy data/.
    copyTestServerSources(work,['member', 'manager']);
    fs.appendFileSync(path.join(work,'database.js'),'\nmodule.exports.fixtureDb=db; module.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();};\n');
    fs.appendFileSync(path.join(work,'server.js'),'\nmodule.exports={server,seed:(sid,userId)=>sessions.set(sid,{userId,expires:Date.now()+60000})};\n');
    process.env.COUPLE_PORT='0';
    fixture=require(path.join(work,'server.js'));
    store=require(path.join(work,'database.js'));
    for(const [id,role,active] of [['member','user',true],['manager','admin',true],['disabled','user',false]]){
      if(!store.getUserById(id))store.addUser({id,username:id,displayName:id,role,active,salt:'fixture',hash:'unused'});
      fixture.seed(id,id);
    }
    if(!fixture.server.listening) await once(fixture.server,'listening');
    const root='http://127.0.0.1:'+fixture.server.address().port;
    const req=async(url,key,method='GET',body)=>fetch(root+url,{method, headers:{...await copyTestServerSources.headers(root,key),
      ...(key ? {cookie:'couple_session='+key} : {}),...(body!==undefined ? {'content-type':'application/json'} : {})
    }, ...(body===undefined ? {} : {body:JSON.stringify(body)})});

    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/ydQAAAAASUVORK5CYII=','base64');
    const upload=async name=>{
      const response=await req('/api/photos','member','POST',{name,data:'data:image/png;base64,'+png.toString('base64')});
      assert.equal(response.status,201);
      return response.json();
    };
    const original=await upload('合成照片甲');
    const second=await upload('合成照片乙');
    const route='/api/photos/'+encodeURIComponent(original.id);
    const file=path.join(work,'data','media',original.id+'.png');
    const originalStat=fs.statSync(file).mtimeMs;
    const priorFiles=fs.readdirSync(path.dirname(file));
    const priorOrder=store.readState().photos.map(row=>row.id);
    const patch=(body,key='member')=>req(route,key,'PATCH',body);

    assert.equal((await patch({name:'未授权'},null)).status,401);
    assert.equal((await patch({name:'停用'},'disabled')).status,401);
    for(const body of [null, [], {}, {name:4}, {name:'  '}, {name:'line\nbreak'},
      {name:'b\u202Ehidden'}, {name:'\u200B'}, {name:'𠮷'.repeat(101)},
      {name:'有效字符',mime:'image/gif'}, {name:'有效字符',id:second.id}]){
      assert.equal((await patch(body)).status,400,JSON.stringify(body));
    }
    assert.equal((await req('/api/photos/unknown-photo','member','PATCH',{name:'有效名称'})).status,404);
    assert.deepEqual(store.getPhoto(original.id),original);
    const response=await patch({name:'  Cafe\u0301，<京都> & 冒险 👩‍👧  '});
    assert.equal(response.status,200);
    const renamed=await response.json();
    assert.deepEqual(renamed,{...original,name:'Café，<京都> & 冒险 👩‍👧'});
    assert.deepEqual(store.getPhoto(second.id),second);
    assert.deepEqual(store.readState().photos.map(row=>row.id),priorOrder);
    assert.deepEqual(fs.readdirSync(path.dirname(file)),priorFiles);
    assert.equal(fs.statSync(file).mtimeMs,originalStat);
    assert.deepEqual(fs.readFileSync(file),png);
    const image=await req(route,'member');
    assert.equal(image.headers.get('cache-control'),'private, no-store');
    assert.equal(image.headers.get('content-type'),'image/png');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);

    const max='𠮷'.repeat(100);
    const manager=await patch({name:max},'manager');
    assert.equal(manager.status,200);
    assert.deepEqual(await manager.json(),{...original,name:max});
    store.fixtureDb.exec("CREATE TRIGGER fail_fixture_rename BEFORE UPDATE OF name ON photos BEGIN SELECT RAISE(ABORT,'test only'); END;");
    const failed=await patch({name:'不应保存'});
    assert.equal(failed.status,500);
    assert.equal(store.getPhoto(original.id).name,max);
    assert.equal(fs.statSync(file).mtimeMs,originalStat);
    assert.deepEqual(fs.readFileSync(file),png);
  } finally {
    if(prior===undefined) delete process.env.COUPLE_PORT; else process.env.COUPLE_PORT=prior;
    if(fixture?.server.listening) await new Promise(resolve=>fixture.server.close(resolve));
    store?.closeFixture();
    const target=fs.realpathSync(work), parent=fs.realpathSync(os.tmpdir());
    if(path.dirname(target)!==parent || !path.basename(target).startsWith('couple-photo-name-test-')) throw new Error('Refusing to clean unexpected fixture directory');
    fs.rmSync(target,{recursive:true,force:true});
  }
});
