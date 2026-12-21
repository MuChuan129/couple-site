'use strict';

const copyTestServerSources = require('../tools/test-server-sources.cjs');

// Synthetic pair/account IDs and controlled time; never opens the project's private database.
const assert=require('node:assert/strict');
const test=require('node:test');
const {DatabaseSync}=require('node:sqlite');
const {once}=require('node:events');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const createTogether=require('../tools/test-together.cjs');

const START=Date.UTC(2025,3,5,10,0,0);
const WAIT=30_000, LIFE=86_400_000;
const ENDPOINT='/api/together';
const unrelatedId='01234567-89ab-4def-8abc-0123456789ab';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMPTY={incoming:null,pending:false,retryAt:null};
const actorRows=[
  ['a','alice','A',1,'female'],['b','bob','B',1,'male'],
  ['c','carol','C',1,'female'],['d','dylan','D',1,'male'],
  ['e','emma','E',1,'female'],
];
const usernames=Object.fromEntries(actorRows.map(([id,name])=>[id,name]));

function fixture(t) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT, display_name TEXT, active INTEGER, gender TEXT,mini_account_only INTEGER GENERATED ALWAYS AS (0) VIRTUAL);');
  const insert=db.prepare('INSERT INTO users VALUES (?,?,?,?,?)');
  for(const row of actorRows) insert.run(...row);
  let now=START;
  const transaction=work=>{
    db.exec('BEGIN IMMEDIATE');
    try { const result=work(); db.exec('COMMIT'); return result; }
    catch(error) { db.exec('ROLLBACK'); throw error; }
  };
  const clock=()=>now;
  const together=createTogether(db,transaction,{clock,autoPrune:false});
  const act=(actor,action,extra={})=>together(actor,{pair:together(actor).pair,action,...extra});
  const pair=(a,b)=>{
    act(a,'invite',{publicId:together(b).me.publicId});
    act(b,'accept',{username:usernames[a]});
    return together(a).pair;
  };
  const get=(actor,view)=>together(actor,undefined,view);
  const send=(actor,extra={})=>act(actor,'poke',extra);
  const take=(actor,id,extra={})=>act(actor,'takePoke',{id,...extra});
  return {db,act,pair,get,send,take,clock,advance:ms=>{now+=ms;},
    reopen:()=>createTogether(db,transaction,{clock,autoPrune:false})};
}

test('互戳只送给会话所属的另一半；伪造收发人、旧范围和猜测的回执不能读取或改写',t=>{
  const {db,pair,get,send,take}=fixture(t);
  assert.deepEqual(get('a').poke,undefined);
  assert.throws(()=>send('a'),{status:403});
  assert.throws(()=>take('a',unrelatedId),{status:403});
  const ab=pair('a','b'), cd=pair('c','d');
  assert.throws(()=>send('a',{pair:cd}),{status:409});
  assert.throws(()=>send('a',{pair:null}),{status:409});
  assert.throws(()=>send('e',{pair:ab}),{status:403});

  const response=send('a',{
    sender:'c',senderId:'c',receiver:'d',recipient:'d',recipientId:'d',username:'carol',
    userId:'c',role:'admin',createdAt:1,expiresAt:2,recipientUsername:'dylan',
  });
  assert.deepEqual(response.poke,{incoming:null,pending:true,retryAt:START+WAIT});
  assert.equal(response.receivedPoke??null,null);
  const id=get('b').poke.incoming;
  assert.match(id,uuid);
  for(const view of [undefined,'presence','pair','period','place','sign']) {
    const state=get('b',view);
    assert.deepEqual(state.poke,{incoming:id,pending:false,retryAt:null});
    assert.equal(state.receivedPoke??null,null,'ordinary reads must not consume or reveal event content');
    assert.equal(get('a',view).poke.incoming,null);
  }
  for(const actor of ['c','d']) assert.deepEqual(get(actor).poke,EMPTY);
  assert.equal(get('e').poke,undefined);
  assert.equal(take('a',id,{recipient:'b',recipientId:'b',userId:'b'}).receivedPoke,null);
  assert.equal(take('c',id).receivedPoke,null);
  assert.throws(()=>take('c',id,{pair:ab}),{status:409});
  assert.equal(take('b',unrelatedId).receivedPoke,null);
  for(const malformed of [null,'',0,{},'fixture-not-a-uuid',id+' ',undefined]) {
    assert.throws(()=>take('b',malformed),{status:400});
  }
  assert.equal(get('b').poke.incoming,id);
  assert.deepEqual(take('b',id,{sender:'c',username:'carol',createdAt:0}).receivedPoke,{id,createdAt:START,username:'alice'});
  assert.equal(take('b',id).receivedPoke,null);
  assert.equal(get('b').poke.incoming,null);
  assert.equal(get('a').poke.pending,false);
  assert.equal(get('a').poke.retryAt,START+WAIT,'consuming an event does not reset or release the rate limit');
  assert.equal(get('a','presence').mutual,false);
  assert.equal(get('b','presence').presence,null);
  for(const table of ['visits','pair_consent','current_moods','period_log','places']) {
    assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,0,table);
  }
});

test('30 秒短限频按发送账号独立；重复不排队，忘记撤回的旧回执不能消费后来的互戳',t=>{
  const {db,pair,get,send,take,advance,reopen}=fixture(t);
  const row=id=>db.prepare('SELECT claimed FROM pair_pokes WHERE id=?').get(id);
  pair('a','b');
  send('a');
  const ab=get('b').poke.incoming;
  assert.throws(()=>send('a',{retryAt:0,now:START+WAIT+1}),{status:429});
  advance(1);
  send('b');
  const ba=get('a').poke.incoming;
  assert.match(ba,uuid);
  assert.notEqual(ba,ab);
  assert.deepEqual(take('a',ba).receivedPoke,{id:ba,createdAt:START+1,username:'bob'});
  assert.equal(get('a').poke.pending,true);
  assert.equal(row(ba)?.claimed,1,'consumed items can only retain the remaining short cooldown');
  assert.equal(db.prepare('SELECT count(*) AS n FROM pair_pokes').get().n,2);
  advance(WAIT-2);
  assert.throws(()=>send('a'),{status:429});
  advance(1);
  assert.throws(()=>send('a'),{status:409},'a pending event cannot be replaced or stacked even after 30s');
  assert.throws(()=>send('b'),{status:429},'the second account still has 1ms left');
  assert.equal(get('b').poke.incoming,ab);
  assert.deepEqual(take('b',ab).receivedPoke,{id:ab,createdAt:START,username:'alice'});
  send('a');
  const next=get('b').poke.incoming;
  assert.match(next,uuid);
  assert.notEqual(next,ab);
  assert.equal(take('b',ab).receivedPoke,null);
  assert.equal(get('b').poke.incoming,next);
  advance(1);
  reopen();
  assert.equal(row(ba),undefined,'a consumed marker is not retained as history');
  assert.doesNotThrow(()=>send('b'));
});

test('离线留下一次互戳；恰好 24 小时到期，查看、重发或无效回执都不续期',t=>{
  const {db,pair,get,send,take,advance,clock,reopen}=fixture(t);
  pair('a','b');
  pair('c','d');
  send('a');
  send('c',{createdAt:START+LIFE,expiresAt:START+LIFE*2});
  const hidden=get('d').poke.incoming;
  advance(LIFE-1);
  // First request from b after being offline for the duration of the event.
  const id=get('b','presence').poke.incoming;
  assert.match(id,uuid);
  assert.match(hidden,uuid);
  assert.equal(get('d','presence').poke.incoming,hidden);
  assert.throws(()=>send('c'),{status:409});
  assert.equal(take('d',unrelatedId).receivedPoke,null);
  assert.deepEqual(take('b',id).receivedPoke,{id,createdAt:START,username:'alice'});
  advance(1);
  assert.equal(clock(),START+LIFE);
  assert.equal(get('d','presence').poke.incoming,null);
  assert.equal(take('d',hidden).receivedPoke,null);
  assert.deepEqual(get('c').poke,EMPTY);
  reopen(); // Startup maintenance must also physically purge expired pending entries.
  assert.equal(db.prepare('SELECT count(*) AS n FROM pair_pokes').get().n,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM visits').get().n,0);
  assert.doesNotThrow(()=>send('c'));
  const next=get('d').poke.incoming;
  assert.notEqual(next,hidden);
  assert.deepEqual(take('d',next).receivedPoke,{id:next,createdAt:START+LIFE,username:'carol'});
});

test('停用、旧关联性别不相容和解除必须清空双向互戳，恢复或更换另一半不继承',t=>{
  const {db,act,pair,get,send,take,advance}=fixture(t);
  const old=pair('a','b');
  const set=(key,value)=>db.prepare('UPDATE users SET '+key+"=? WHERE id='b'").run(value);
  for(const [key,off,on] of [['active',0,1],['gender',null,'male'],['gender','female','male']]) {
    send('a');
    send('b');
    const prevA=get('a').poke.incoming, prevB=get('b').poke.incoming;
    assert.match(prevA,uuid); assert.match(prevB,uuid);
    set(key,off);
    assert.deepEqual(get('a').poke,undefined);
    if(key==='active')assert.throws(()=>get('b'),{status:401});
    else assert.equal(get('b').poke,undefined);
    assert.throws(()=>send('a'),{status:403});
    assert.throws(()=>send('b'),{status:key==='active'?401:403});
    assert.throws(()=>take('a',prevA),{status:403});
    assert.throws(()=>take('b',prevB),{status:key==='active'?401:403});
    set(key,on);
    assert.equal(get('a').pair,old);
    assert.equal(get('b').poke.incoming,null);
    assert.equal(get('a').poke.pending,false);
    assert.equal(get('a').poke.incoming,null);
    assert.equal(get('b').poke.pending,false);
    assert.equal(take('a',prevA).receivedPoke,null);
    assert.equal(take('b',prevB).receivedPoke,null);
    advance(WAIT);
  }
  send('a');
  send('b');
  const id=get('b').poke.incoming;
  act('b','unlink');
  assert.deepEqual(get('a').poke,undefined);
  assert.deepEqual(get('b').poke,undefined);
  assert.throws(()=>take('b',id,{pair:old}),{status:403});
  const next=pair('a','d');
  assert.notEqual(old,next);
  assert.equal(get('a').poke.incoming,null);
  assert.equal(get('d').poke.incoming,null);
  assert.throws(()=>send('a',{pair:old}),{status:409});
  assert.equal(take('d',id).receivedPoke,null);
  advance(WAIT);
  send('a');
  assert.match(get('d').poke.incoming,uuid);
  assert.equal(get('b').poke,undefined);
});

test('真实 HTTP 并发只产生一次提示和领取；匿名、其他关联和非互戳端点看不到通知',async t=>{
  const parent=fs.realpathSync(os.tmpdir());
  const root=fs.mkdtempSync(path.join(parent,'couple-poke-test-'));
  let app,store;
  const oldPort=process.env.COUPLE_PORT;
  t.after(async()=>{
    try {
      if(app?.server.listening) await new Promise((resolve,reject)=>app.server.close(error=>error?reject(error):resolve()));
      store?.closeFixture();
    } finally {
      const target=fs.realpathSync(root);
      assert.equal(path.dirname(target),parent,'fixture cleanup must stay in the system temp directory');
      assert.ok(path.basename(target).startsWith('couple-poke-test-'));
      fs.rmSync(target,{recursive:true,force:true});
    }
  });
  copyTestServerSources(root);
  // Actual cookie auth on loopback; seed temporary sessions only in this synthetic module copy.
  fs.appendFileSync(path.join(root,'server.js'),
    '\nmodule.exports={server,seedFixtureSession:(key,userId)=>sessions.set(key,{userId,expires:Date.now()+60000})};\n');
  fs.appendFileSync(path.join(root,'database.js'),
    '\nmodule.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();};\n');
  process.env.COUPLE_PORT='0';
  try { app=require(path.join(root,'server.js')); }
  finally { if(oldPort===undefined) delete process.env.COUPLE_PORT; else process.env.COUPLE_PORT=oldPort; }
  store=require(path.join(root,'database.js'));
  for(const [actor,username,displayName,active] of actorRows) {
    store.addUser({id:actor,username,displayName,active:!!active,role:actor==='e'?'admin':'user',salt:'synthetic-only',hash:'not-a-login'});
    app.seedFixtureSession('synthetic-session-'+actor,actor);
  }
  if(!app.server.listening) await once(app.server,'listening');
  const origin='http://127.0.0.1:'+app.server.address().port;
  async function req(actor,route=ENDPOINT,body,method=body?'POST':'GET') {
    const response=await fetch(origin+route,{
      method,
      headers:{origin,...await copyTestServerSources.headers(origin,actor&&'synthetic-session-'+actor),...(actor?{cookie:'couple_session=synthetic-session-'+actor}:{}),...(body?{'content-type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined,
    });
    return {status:response.status,json:await response.json(),cache:response.headers.get('cache-control')};
  }
  async function ok(...args) {
    const result=await req(...args);
    assert.equal(result.status,200,JSON.stringify(result.json));
    assert.equal(result.cache,'no-store');
    return result.json;
  }
  const act=(id,pair,action,extra={})=>ok(id,ENDPOINT,{action,pair,...extra});
  async function pair(a,b) {
    const result=await copyTestServerSources.pair(req,a,b);
    assert.equal(result.status,200);
    return result.json.pairId;
  }
  for(const [actor,,,,gender] of actorRows) await ok(actor,'/api/profile',{gender},'PATCH');
  const ab=await pair('a','b'), cd=await pair('c','d');
  for(const unauthenticated of [null,'nonexistent']) {
    assert.equal((await req(unauthenticated)).status,401);
    assert.equal((await req(unauthenticated,ENDPOINT,{pair:ab,action:'poke',sender:'a'})).status,401);
  }
  const before=Date.now();
  const body={pair:ab,action:'poke',sender:'c',recipient:'d',actorId:'c',creator:'alice',sentAt:42};
  const sends=await Promise.all([req('a',ENDPOINT,body),req('a',ENDPOINT,body)]);
  assert.deepEqual(sends.map(x=>x.status).sort(),[200,429]);
  const recipient=(await ok('b',ENDPOINT+'?view=presence')).poke;
  const id=recipient.incoming;
  assert.match(id,uuid);
  assert.ok(!(await ok('a')).poke.incoming);
  assert.equal((await req('e')).status,403);
  for(const otherActor of ['c','d']) assert.deepEqual((await ok(otherActor)).poke,EMPTY);
  assert.equal((await act('c',cd,'takePoke',{id})).receivedPoke,null);
  assert.equal((await req('c',ENDPOINT,{pair:ab,action:'takePoke',id})).status,409);
  for(const [actor,route] of [
    ['a','/api/state'],['b','/api/profile'],['b','/api/danmaku'],['e','/api/admin/overview'],
    ['e','/api/admin/database?table=pair_pokes'],
  ]) {
    const response=await req(actor,route);
    const serialized=JSON.stringify(response.json);
    assert.equal(serialized.includes(id),false,route);
    assert.doesNotMatch(serialized,/"(?:poke|receivedPoke|pair_pokes|claimed)"/,route);
  }
  const takes=await Promise.all([
    act('b',ab,'takePoke',{id,username:'dylan'}),act('b',ab,'takePoke',{id,recipient:'c'}),
  ]);
  const delivered=takes.filter(response=>response.receivedPoke);
  assert.equal(delivered.length,1);
  assert.deepEqual(Object.keys(delivered[0].receivedPoke).sort(),['createdAt','id','username']);
  assert.equal(delivered[0].receivedPoke.id,id);
  assert.equal(delivered[0].receivedPoke.username,'alice');
  assert.ok(delivered[0].receivedPoke.createdAt>=before && delivered[0].receivedPoke.createdAt<=Date.now());
  assert.equal((await ok('b')).poke.incoming,null);

  await act('b',ab,'poke');
  const fromB=(await ok('a')).poke.incoming;
  assert.match(fromB,uuid);
  await act('b',ab,'unlink');
  assert.equal((await req('a')).status,403);
  assert.equal((await req('a',ENDPOINT,{pair:ab,action:'takePoke',id:fromB})).status,403);
  store.updateUser('b',{active:false});
  assert.equal((await req('b')).status,401);
});
