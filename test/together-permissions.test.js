'use strict';

const copyTestServerSources = require('../tools/test-server-sources.cjs');

const assert = require('node:assert/strict');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const createTogether = require('../together');

const sample = {start:'2024-04-01',end:'2024-04-03',note:'合成经期记录'};
const untouched = {userId:'a',owner:'a',actor:'a',username:'alice',gender:'female',me:{gender:'female'}};
const rejected = error => Number.isInteger(error?.status) && [400,403,409].includes(error.status);

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT, display_name TEXT, active INTEGER, gender TEXT);
    INSERT INTO users VALUES ('a','alice','A',1,'female'),('b','bob','B',1,'male'),
        ('c','carol','C',1,'female'),('d','dylan','D',1,'male'),('e','unselected','E',1,NULL);`);
  const call = createTogether(db,callback=>{
    db.exec('BEGIN IMMEDIATE');
    try {callback(); db.exec('COMMIT');}
    catch(error){db.exec('ROLLBACK');throw error;}
  });
  const read=(who,view)=>call(who,undefined,view);
  const send=(who,action,body={},view)=>call(who,{action,pair:read(who).pair,...body},view);
  const gender=(user,value)=>db.prepare('UPDATE users SET gender=? WHERE id=?').run(value,user);
  const active=(user,value)=>db.prepare('UPDATE users SET active=? WHERE id=?').run(value,user);
  const pair=(woman='a',man='b')=>{
    send(woman,'invite',{publicId:read(man).me.publicId});
    send(man,'accept',{username:read(woman).me.username});
    return read(woman).pair;
  };
  const periodRecord=(user,id)=>db.prepare('SELECT * FROM period_log WHERE owner=? AND id=?').get(user,id);
  return {db,read,send,gender,active,pair,periodRecord};
}

test('配对邀请与接受均重新校验男女和已声明的性别', t=>{
  const {db,read,send,gender,active,pair} = fixture(t);
  for(const [who,target] of [['a','carol'],['b','dylan'],['a','unselected'],['e','alice']]) {
    assert.throws(()=>send(who,'invite',{...untouched,publicId:db.prepare('SELECT code FROM public_account_ids JOIN users ON owner=id WHERE username=?').get(target)?.code}),rejected);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM pair_requests').get().n,0);
  send('a','invite',{publicId:read('b').me.publicId});
  assert.equal(read('b').incoming[0].username,'alice');
  gender('b','female');
  assert.throws(()=>send('b','accept',{username:'alice',senderGender:'female',gender:'male'}),rejected);
  assert.equal(read('a').pair,null);
  gender('b',null);
  assert.throws(()=>send('b','accept',{username:'alice',gender:'male'}),rejected);
  gender('b','male');
  send('b','accept',{username:'alice'});
  assert.equal(typeof read('a').pair,'string');
  assert.equal(read('a').pair,read('b').pair);
  send('a','unlink');
  assert.ok(pair());
});

test('女方只能管理自己的经期；男方只有女方自愿分享后的只读权并且无法冒充',t=>{
  const {db,read,send,pair,periodRecord}=fixture(t);
  send('a','period',sample);
  const id=read('a','period').periods[0].id;
  const oldPair=pair();
  assert.equal(read('a','period').periodAccess,'write');
  assert.equal(read('b','period').periodAccess,'read');
  assert.equal(read('e','period').periodAccess,'setup');
  assert.equal(read('b','period').pairEligibility,'active');
  assert.equal(read('b','period').shared,null);
  assert.deepEqual(read('b','period').periods,[]);
  assert.throws(()=>send('b','period',{...sample,...untouched}),rejected);
  assert.throws(()=>send('b','period',{...sample,...untouched,id,end:'2024-04-04'}),rejected);
  assert.throws(()=>send('b','removePeriod',{id,...untouched}),rejected);
  assert.throws(()=>send('b','share',{on:true,...untouched}),rejected);
  assert.throws(()=>send('c','period',{...sample,id,owner:'a'}),error=>rejected(error) || error?.status===404);
  assert.equal(periodRecord('a',id).end,sample.end);
  send('a','period',{...sample,id,end:'2024-04-04',owner:'b'});
  assert.equal(periodRecord('a',id).end,'2024-04-04');
  assert.equal(periodRecord('b',id),undefined);
  send('a','share',{on:true});
  assert.equal(read('b','period').shared[0].id,id);
  assert.equal(read('b','period').shared[0].note,sample.note);
  for(const view of [undefined,'pair','place','presence','sign'])assert.equal(read('b',view).shared,null);
  assert.equal(read('d','period').shared,null);
  assert.throws(()=>send('b','period',{...sample,id,end:'2024-04-05',...untouched}),rejected);
  assert.throws(()=>send('b','removePeriod',{id,...untouched}),rejected);
  send('a','share',{on:false});
  assert.equal(read('b','period').shared,null);
  assert.equal(periodRecord('a',id).note,sample.note);
  send('a','share',{on:true});
  send('b','unlink');
  assert.equal(read('b','period').shared,null);
  const nextPair=pair('a','d');
  assert.notEqual(nextPair,oldPair);
  assert.equal(read('d','period').shared,null);
  assert.throws(()=>send('a','share',{on:true,pair:oldPair}),{status:409});
  assert.throws(()=>send('b','share',{on:true,pair:nextPair,...untouched}),rejected);
  send('a','share',{on:true});
  assert.equal(read('d','period').shared[0].id,id);
  assert.equal(read('b','period').shared,null);
  assert.equal(db.prepare('SELECT count(*) AS n FROM period_log').get().n,1);
});

test('旧同类配对与历史数据仍保存，但不再泄露经期；停用对象立即失去读取',t=>{
  const {db,read,send,gender,active,pair,periodRecord}=fixture(t);
  send('a','period',sample);
  const id=read('a','period').periods[0].id;
  const link=pair();
  send('a','share',{on:true});
  assert.equal(read('b','period').shared[0].id,id);
  active('b',0);
  assert.equal(read('a','period').pairEligibility,'inactive');
  active('b',1);
  gender('b','female');
  assert.equal(read('b','period').shared,null);
  assert.equal(read('a','period').pairEligibility,'incompatible');
  assert.equal(read('a','period').partner,null);
  assert.throws(()=>send('a','share',{on:true}),rejected);
  assert.equal(read('a','period').periods[0].id,id);
  assert.equal(db.prepare('SELECT id FROM pairs WHERE a=? OR b=?').get('a','a').id,link);
  assert.equal(periodRecord('a',id).start,sample.start);
  const legacyId='legacy-period-from-before-policy';
  db.prepare('INSERT INTO period_log(id,owner,start,end,note) VALUES (?,?,?,?,?)')
    .run(legacyId,'d','2023-12-01','2023-12-03','必须保留而非泄露');
  assert.ok(!read('d','period').periods.some(row=>row.id===legacyId));
  assert.equal(periodRecord('d',legacyId).note,'必须保留而非泄露');
});


test('HTTP 使用登录会话确定操作者，后台身份和请求体不能越权读取或改写', async()=>{
  const work = fs.mkdtempSync(path.join(os.tmpdir(),'couple-permissions-'));
  const oldPort=process.env.COUPLE_PORT;
  let app,store;
  try {
    copyTestServerSources(work);
    // Test-only session fixture. There are no login attempts or real accounts.
    fs.appendFileSync(path.join(work,'server.js'),'\nmodule.exports = {server, seedFixtureSession: (key,userId) => sessions.set(key,{userId,expires:Date.now()+60000})};\n');
    fs.appendFileSync(path.join(work,'database.js'),'\nmodule.exports.closeFixture = () => { module.exports.heroMessages.close(); db.close(); }; module.exports.markLegacyGender = (id,value) => db.prepare("UPDATE users SET gender=? WHERE id=?").run(value,id);\n');
    process.env.COUPLE_PORT='0';
    app=require(path.join(work,'server.js')); store=require(path.join(work,'database.js'));
    for(const [id,role] of [['alice','user'],['bob','admin'],['carol','user']]) {
      store.addUser({id,username:id,displayName:id,role,active:true,salt:'test-only',hash:'unused'});
      app.seedFixtureSession('fixture-'+id,id);
    }
    if(!app.server.listening) await once(app.server,'listening');
    const origin = 'http://127.0.0.1:'+app.server.address().port;
    async function req(who,url,body,method) {
      const response=await fetch(origin+url,{
        method:method || (body?'POST':'GET'),
        headers:{...(who?{cookie:'couple_session=fixture-'+who}:{}),...(body?{'content-type':'application/json'}:{})},
        body:body ? JSON.stringify(body) : undefined
      });
      return {status:response.status,json:await response.json()};
    }
    const view='/api/together?view=period';
    const read=who=>req(who,view);
    const send=(who,action,pair,extra={})=>req(who,view,{action,pair,...extra});
    const declare=(who,gender,extra={})=>req(who,'/api/profile',{gender,...extra},'PATCH');
    assert.equal((await read()).status,401);
    assert.equal((await read('alice')).json.periodAccess,'setup');
    assert.equal((await declare('alice','female')).status,200);
    assert.equal((await declare('bob','male',{userId:'alice'})).status,400);
    assert.equal((await declare('bob','male')).status,200);
    assert.equal((await req('alice','/api/profile')).json.gender,'female');
    assert.equal((await req('bob','/api/profile')).json.gender,'male');
    assert.equal((await declare('carol','female')).status,200);
    assert.equal((await send('alice','invite',null,{publicId:(await read('carol')).json.me.publicId})).status,409);
    assert.equal((await send('alice','period',null,sample)).status,200);
    assert.equal((await send('alice','invite',null,{publicId:(await read('bob')).json.me.publicId})).status,200);
    const accepts=await send('bob','accept',null,{username:'alice'});
    assert.equal(accepts.status,200);
    const pair=accepts.json.pair, id=(await read('alice')).json.periods[0].id;
    const spoof={...untouched,id,partner:'alice'};
    for(const [action,body] of [['share',{on:true}],['period',{...sample,end:'2024-04-05'}],['removePeriod',{}]]) {
      const denied=await send('bob',action,pair,{...body,...spoof});
      assert.equal(denied.status,403,action+' should not be editable by a male account, even an admin');
    }
    assert.equal((await read('bob')).json.shared,null);
    assert.equal((await declare('bob','female')).status,409);
    assert.equal((await req('bob','/api/profile')).json.gender,'male');
    assert.equal((await send('alice','share',pair,{on:true})).status,200);
    assert.equal((await read('bob')).json.shared[0].id,id);
    assert.deepEqual((await read('bob')).json.periods,[]);
    assert.equal((await read('carol')).json.shared,null);
    assert.equal((await req('bob','/api/together')).json.shared,null);
    store.updateUser('bob',{active:false});
    assert.equal((await read('bob')).status,401);
    assert.equal((await read('alice')).json.partner,null);
    store.updateUser('bob',{active:true});
    store.markLegacyGender('bob',null);
    assert.equal((await read('alice')).json.pairEligibility,'needs_gender');
    assert.equal((await read('bob')).json.shared,null);
    assert.equal((await declare('bob','male')).status,200);
    assert.equal((await read('bob')).json.pair,pair);
    assert.equal((await read('bob')).json.shared,null,'confirming gender must not restore earlier permission');
    assert.equal((await send('alice','share',pair,{on:true})).status,200);
    assert.equal((await read('bob')).json.shared[0].id,id);
    assert.equal((await send('alice','share',pair,{on:false})).status,200);
    assert.equal((await read('bob')).json.shared,null);
    assert.equal((await send('bob','unlink',pair)).status,200);
    assert.equal((await send('alice','share',pair,{on:true})).status,409);
    assert.equal((await read('alice')).json.periods[0].note,sample.note);
  } finally {
    if(oldPort===undefined) delete process.env.COUPLE_PORT;else process.env.COUPLE_PORT=oldPort;
    if(app?.server.listening) await new Promise(resolve=>app.server.close(resolve));
    store?.closeFixture();
    const target = fs.realpathSync(work), parent=fs.realpathSync(os.tmpdir());
    if(path.dirname(target)!==parent || !path.basename(target).startsWith('couple-permissions-')) {
      throw new Error('Unexpected test fixture directory');
    }
    fs.rmSync(target,{recursive:true,force:true});
  }
});
