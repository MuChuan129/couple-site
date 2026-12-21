'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const copyServer=require('../tools/test-server-sources.cjs');

test('edit preserves anniversary identity, order and relationship setting, with member-only authorization',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'couple-anniversary-test-'));
  const oldPort=process.env.COUPLE_PORT;
  let app,store;
  t.after(async()=>{
    if(app?.server.listening)await new Promise(resolve=>app.server.close(resolve));
    store?.closeFixture();
    fs.rmSync(dir,{recursive:true,force:true});
    if(oldPort===undefined)delete process.env.COUPLE_PORT;else process.env.COUPLE_PORT=oldPort;
  });
  copyServer(dir,['member', 'admin']);
  fs.appendFileSync(path.join(dir,'database.js'),'\nmodule.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();};\n');
  fs.appendFileSync(path.join(dir,'server.js'),'\nmodule.exports={server,seed:(id,userId)=>sessions.set(id,{userId,expires:Date.now()+60000})};\n');
  process.env.COUPLE_PORT='0';
  app=require(path.join(dir,'server.js'));store=require(path.join(dir,'database.js'));
  for(const [id,role,active] of [['member','user',true],['admin','admin',true],['stale','user',false]]){
    if(!store.getUserById(id))store.addUser({id,role,active,username:'test-'+id,displayName:id,salt:'synthetic',hash:'unused'});
    app.seed(id,id);
  }
  store.updateSettings({relationshipStart:'2024-02-29T11:30:00.000Z',relationshipTimezone:'Asia/Shanghai'});
  store.addAnniversary({id:'legacy id',title:'First event',date:'2024-12-19',note:'early'});
  store.addAnniversary({id:'fixture-2',title:'Unrelated',date:'2026-04-01',note:''});
  if(!app.server.listening)await once(app.server,'listening');
  const origin='http://127.0.0.1:'+app.server.address().port;
  const endpoint='/api/anniversaries/';
  const put={title:'  Edited content  ',date:'2032-02-29',note:'first line\nsecond line  '};
  async function request(id,body,user,headers={}){
    const out=await fetch(origin+endpoint+id,{method:'PATCH',
      headers:{...await copyServer.headers(origin,user),'content-type':'application/json',...(user?{cookie:'couple_session='+user}:{}),...headers},body:JSON.stringify(body)});
    return [out.status,await out.json()];
  }
  const id=encodeURIComponent('legacy id');
  assert.equal((await request(id,put))[0],401);
  assert.equal((await request(id,put,'stale'))[0],401);
  assert.equal((await request(id,put,'member',{origin:'http://localhost:9999'}))[0],403);
  assert.equal((await request(id,put,'member',{'content-type':'text/plain'}))[0],415);
  assert.equal((await request('%E0%A4%A',put,'member'))[0],400);
  assert.equal((await request('not-present',put,'member'))[0],404);
  for(const patch of [{date:'2030-02-29'},{date:'2032-04-31'},{date:'0000-01-01'},{date:'2032-2-1'},
    {title:'x'.repeat(81)},{title:'  '},{note:'x'.repeat(301)},{note:[]},{id:'fixture-2'},{title:'hi\x00there'}]){
    assert.equal((await request(id,{...put,...patch},'member'))[0],400,JSON.stringify(patch));
  }
  const [status,result]=await request(id,put,'member',{origin});
  assert.equal(status,200);
  assert.deepEqual(result,{id:'legacy id',title:'Edited content',date:'2032-02-29',note:'first line\nsecond line'});
  assert.deepEqual(store.readState().anniversaries.map(item=>item.id),['legacy id','fixture-2']);
  assert.equal(store.readState().anniversaries[1].title,'Unrelated');
  assert.equal(store.getSettings().relationshipStart,'2024-02-29T11:30:00.000Z');
  // Duplicate dates are legal in the existing model; edit does not impose a new uniqueness policy.
  assert.equal((await request(id,{...put,date:'2026-04-01',note:''},'admin'))[0],200);
  assert.equal(store.readState().anniversaries.filter(item=>item.date==='2026-04-01').length,2);
  store.deleteAnniversary('legacy id');
  assert.equal((await request(id,put,'member'))[0],404);
  assert.equal(store.readState().anniversaries.length,1);
});
