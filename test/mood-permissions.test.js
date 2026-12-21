'use strict';

const copyTestServerSources = require('../tools/test-server-sources.cjs');

// All identifiers, timestamps, and databases in these permission regressions are synthetic.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {once}=require('node:events');
const {DatabaseSync}=require('node:sqlite');
const test=require('node:test');
const createTogether=require('../tools/test-together.cjs');

const DAY=86_400_000;
const START=Date.UTC(2025,3,5,10,0,0);
const PRESETS=['happy','calm','down','ward','miss','rest','study','meeting','game','slack','late','idle','busy','meal','hero','tired','stomach','sleepy','headache'];
const fakeActor={owner:'a',sender:'a',userId:'a',username:'alice',gender:'female',role:'admin'};
const status=code=>({status:code});
const RENDERABLE=['value','customText','sharing','expiresAt'];
const select=(object,keys)=>Object.fromEntries(keys.filter(key=>Object.hasOwn(object,key)).map(key=>[key,object[key]]));
function assertOwn(state,value,sharing,expiresAt,customText) {
  assert.deepEqual(select(state.mood,RENDERABLE),{value,sharing,expiresAt,...(customText===undefined?{}:{customText})});
  if(value===null) assert.equal(state.mood.revision,null);
  else assert.ok(typeof state.mood.revision==='string' && state.mood.revision.length>=8,'own mood revision must be opaque');
}
function assertPeer(state,value,expiresAt,customText) {
  assert.deepEqual(state.partnerMood,{value,expiresAt,...(customText===undefined?{}:{customText})});
}

function fixture(t,{legacy=false}={}) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT, display_name TEXT, active INTEGER, gender TEXT,mini_account_only INTEGER GENERATED ALWAYS AS (0) VIRTUAL);
    INSERT INTO users VALUES ('a','alice','A',1,'female'),('b','bob','B',1,'male'),
      ('c','carol','C',1,'female'),('d','dylan','D',1,'male');`);
  if(legacy) db.exec(`
    CREATE TABLE pairs(id TEXT PRIMARY KEY, a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, CHECK(a<>b));
    INSERT INTO pairs VALUES ('legacy-pair','a','b');
    CREATE TABLE current_moods(owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      value TEXT NOT NULL,shared_pair TEXT REFERENCES pairs(id) ON DELETE SET NULL);
    INSERT INTO current_moods VALUES ('a','rest','legacy-pair');
  `);
  let now=START;
  const together=createTogether(db,fn=>{
    db.exec('BEGIN IMMEDIATE');
    try {fn();db.exec('COMMIT');} catch(error){db.exec('ROLLBACK');throw error;}
  },{clock:()=>now,autoPrune:false});
  const read=(actor,view)=>together(actor,undefined,view);
  const act=(actor,action,patch={},view)=>together(actor,{action,pair:read(actor).pair,...patch},view);
  const share=(actor,on,patch={})=>act(actor,'moodShare',{on,...shareVersion(read(actor).mood),...patch});
  const connect=(a,b)=>{
    act(a,'invite',{publicId:read(b).me.publicId});
    act(b,'accept',{publicId:read(a).me.publicId});
    return read(a).pair;
  };
  const count=table=>{
    assert.ok(['current_moods','period_log','places','visits','pair_requests','pair_consent','pairs'].includes(table));
    return db.prepare('SELECT count(*) AS n FROM '+table).get().n;
  };
  return {db,read,act,share,connect,count,advance:ms=>{now+=ms},clock:()=>now};
}

function shareVersion(mood){return {revision:mood.revision};}

test('心情预设与自定义只保存一条；未配对不可分享；没有在线或其他记录副作用',t=>{
  const {read,act,share,count,advance,clock,connect}=fixture(t);
  assert.equal(read('a').mood,undefined);
  assert.throws(()=>act('a','moodShare',{on:true}),status(403));
  connect('a','b');
  assertOwn(read('a'),null,false,null);
  assert.equal(read('a').partnerMood,null);
  assert.equal(read('a').moodNow,START);
  assert.throws(()=>act('a','moodShare',{on:true,pair:'stale'}),status(409));
  for(const value of ['unknown',' 开心 ',{},42,'',undefined,'HAPPY']) {
    assert.throws(()=>act('a','mood',{value}),status(400));
  }
  for(const on of [1,'true',null,undefined]) assert.throws(()=>share('a',on),status(400));
  for(const value of PRESETS){
    advance(9);
    act('a','mood',{value});
    assertOwn(read('a'),value,false,clock()+DAY);
    assert.equal(read('b').partnerMood,null);
    assert.equal(count('current_moods'),1);
  }
  for(const customText of [null,'','  ','你'.repeat(25),'换\n行','换\r行','\u202e逆','\ud800',42]) {
    assert.throws(()=>act('a','mood',{value:'custom',customText}),status(400));
  }
  assert.throws(()=>act('a','mood',{value:'custom'}),status(400));

  const long='你'.repeat(23)+'𠮷';
  advance(11);
  act('a','mood',{value:'custom',customText:'  '+long+'  '});
  assertOwn(read('a'),'custom',false,clock()+DAY,long);
  assert.equal(read('b').partnerMood,null);
  assert.equal(count('current_moods'),1);
  assert.throws(()=>act('a','moodShare',{on:true,pair:'stale'}),status(409));
  for(const table of ['period_log','places','visits','pair_requests','pair_consent'])assert.equal(count(table),0,table);
  act('a','mood',{value:null});
  assertOwn(read('a'),null,false,null);
  assert.equal(count('current_moods'),0);
});

test('24 小时边界同时隐藏本人和配对；持续刷新及反复共享不续期',t=>{
  const {read,act,share,connect,advance,clock,count}=fixture(t);
  connect('a','b');
  connect('c','d');
  assert.throws(()=>share('a',true),status(409));
  act('a','mood',{value:'custom',customText:'  合成心情  '});
  const expires=START+DAY;
  assertOwn(read('a'),'custom',false,expires,'合成心情');
  assert.equal(read('b').partnerMood,null);

  advance(3_600_000);
  for(const view of [undefined,'presence','place','period','sign','pair']) {
    assert.equal(read('a',view).moodNow,clock());
    assertOwn(read('a',view),'custom',false,expires,'合成心情');
  }
  assert.throws(()=>act('a','moodShare',{on:true}),status(409));
  assert.throws(()=>share('a',true,{revision:'forged-fixture-revision'}),status(409));
  share('a',true);
  assertOwn(read('a'),'custom',true,expires,'合成心情');
  for(const view of [undefined,'presence','place','period','sign','pair']) {
    assertPeer(read('b',view),'custom',expires,'合成心情');
    assert.equal(read('c',view).partnerMood,null);
    assert.equal(read('d',view).partnerMood,null);
  }
  assert.equal(count('visits'),0);
  act('a','presence',{on:true});
  act('b','presence',{on:true});
  act('b','presence',{on:false});
  assert.equal(read('a','presence').presence,null);
  assertPeer(read('b','presence'),'custom',expires,'合成心情');
  act('a','moodShare',{on:false});
  assert.equal(read('b').partnerMood,null);
  assertOwn(read('a'),'custom',false,expires,'合成心情');
  advance(expires-clock()-1);
  share('a',true);
  assertPeer(read('b'),'custom',expires,'合成心情');
  assertOwn(read('a'),'custom',true,expires,'合成心情');
  advance(1);
  assert.equal(read('a').moodNow,expires);
  assertOwn(read('a'),null,false,null);
  assert.equal(read('b').partnerMood,null);
  assert.throws(()=>share('a',true),status(409));
  assert.doesNotThrow(()=>share('a',false));
  act('a','mood',{value:'rest'});
  assertOwn(read('a'),'rest',false,expires+DAY);
  assert.equal(read('b').partnerMood,null);
});

test('换心情撤回旧同意；换人和伪造身份不能继承或改写授权',t=>{
  const {read,act,share,connect,advance,count}=fixture(t);
  const old=connect('a','b');
  act('a','mood',{value:'happy'});
  const grant=shareVersion(read('a').mood);
  share('a',true);
  act('b','mood',{value:'down'});
  share('b',true);
  assertPeer(read('b'),'happy',START+DAY);

  advance(10);
  act('a','mood',{value:'calm'});
  assertOwn(read('a'),'calm',false,START+DAY+10);
  assert.equal(read('b').partnerMood,null);
  assert.notEqual(shareVersion(read('a').mood).revision,grant.revision);
  assert.throws(()=>share('a',true,grant),status(409));
  share('a',true);
  const exactSameTime=shareVersion(read('a').mood);
  act('a','mood',{value:'calm'});
  assert.notEqual(shareVersion(read('a').mood).revision,exactSameTime.revision);
  assert.equal(read('b').partnerMood,null);
  assert.throws(()=>share('a',true,exactSameTime),status(409));
  share('a',true);
  assertPeer(read('b'),'calm',START+DAY+10);
  assertPeer(read('a'),'down',START+DAY);
  assert.equal(count('current_moods'),2);

  act('a','unlink');
  assert.equal(read('b').partnerMood,undefined);
  assert.equal(read('a').mood,undefined);
  assert.equal(read('b').mood,undefined);
  const current=connect('a','d');
  assert.notEqual(current,old);
  assert.equal(read('d').partnerMood,null);
  assert.throws(()=>share('a',true,{pair:old}),status(409));
  assert.throws(()=>act('b','mood',{value:'tired',pair:current,...fakeActor}),status(403));
  assert.throws(()=>act('b','moodShare',{on:true,pair:current,...fakeActor}),status(403));
  assertOwn(read('a'),'calm',false,START+DAY+10);
  act('d','mood',{value:'miss',...fakeActor});
  share('d',true,fakeActor);
  assertPeer(read('a'),'miss',START+DAY+10);
  assert.equal(read('d').partnerMood,null);
  assert.equal(read('b').partnerMood,undefined);
  share('a',true);
  assertPeer(read('d'),'calm',START+DAY+10);
  assert.equal(read('b').partnerMood,undefined);
});

test('无时间的旧数据和已过期授权都不能被恢复、重签或曝光',t=>{
  const {db,read,act,share,advance}=fixture(t,{legacy:true});
  assert.equal(read('a').pair,'legacy-pair');
  const stored=db.prepare("SELECT value,expires_at,shared_pair,revision FROM current_moods WHERE owner='a'").get();
  assert.deepEqual({...stored},{value:'rest',expires_at:null,shared_pair:null,revision:null});
  assertOwn(read('a'),null,false,null);
  assert.equal(read('b').partnerMood,null);
  assert.throws(()=>share('a',true),status(409));
  act('a','mood',{value:'happy'});
  assertOwn(read('a'),'happy',false,START+DAY);
  assert.equal(read('b').partnerMood,null);
  share('a',true);
  assertPeer(read('b'),'happy',START+DAY);
  advance(DAY+1);
  assertOwn(read('a'),null,false,null);
  assert.equal(read('b').partnerMood,null);
  act('a','mood',{value:'custom',customText:'过期之后的新心情'});
  assertOwn(read('a'),'custom',false,START+2*DAY+1,'过期之后的新心情');
  assert.equal(read('b').partnerMood,null);
});

test('真实 HTTP 登录身份、停用/恢复及旧配对自声明保持心情私密',async()=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'couple-mood-test-'));
  const oldPort=process.env.COUPLE_PORT;
  let app,store;
  try {
    copyTestServerSources(base);
    // Test-only sessions and a legacy gender fixture in the isolated source copy.
    fs.appendFileSync(path.join(base,'server.js'),'\nmodule.exports = {server, seedFixtureSession: (key,userId) => sessions.set(key,{userId,expires:Date.now()+60000})};\n');
    fs.appendFileSync(path.join(base,'database.js'),'\nmodule.exports.closeFixture = () => { module.exports.heroMessages.close(); db.close(); }; module.exports.markLegacyGender = (id,value) => db.prepare("UPDATE users SET gender=? WHERE id=?").run(value,id);\n');
    process.env.COUPLE_PORT='0';
    app=require(path.join(base,'server.js'));
    store=require(path.join(base,'database.js'));
    for(const [id,role] of [['alice','user'],['bob','user'],['adminfixture','admin']]) {
      store.addUser({id,username:id,displayName:id,active:true,role,salt:'test-only',hash:'unused'});
      app.seedFixtureSession('initial-'+id,id);
    }
    if(!app.server.listening)await once(app.server,'listening');
    const origin='http://127.0.0.1:'+app.server.address().port;
    const cookies=new Map(['alice','bob','adminfixture'].map(id=>[id,'initial-'+id]));
    async function req(actor,url,body,method) {
      const key=cookies.get(actor), response=await fetch(origin+url,{
        method:method || (body ? 'POST' : 'GET'),
        headers:{origin,...await copyTestServerSources.headers(origin,key),...(key?{cookie:'couple_session='+key}:{}),...(body?{'content-type':'application/json'}:{})},
        body:body ? JSON.stringify(body) : undefined
      });
      return {status:response.status,json:await response.json()};
    }
    const endpoint='/api/together?view=presence';
    const mood=(actor)=>req(actor,endpoint);
    const act=(actor,action,pair,extra={})=>req(actor,endpoint,{action,pair,...extra});
    const share=async(actor,on,pair)=>act(actor,'moodShare',pair,{on,...shareVersion((await mood(actor)).json.mood)});
    const ownSummary=async actor=>select((await mood(actor)).json.mood,['value','sharing']);
    const partner=async actor=>(await mood(actor)).json.partnerMood;
    const declare=(actor,gender)=>req(actor,'/api/profile',{gender},'PATCH');
    assert.equal((await mood()).status,401);
    assert.equal((await declare('alice','female')).status,200);
    assert.equal((await declare('bob','male')).status,200);
    const accept=await copyTestServerSources.pair(req,'alice','bob');
    assert.equal(accept.status,200);
    const pair=accept.json.pairId;
    assert.equal((await act('alice','mood',pair,{value:'down'})).status,200);
    assert.equal((await act('bob','mood',pair,{value:'rest',id:'alice',owner:'alice',userId:'alice'})).status,200);
    assert.deepEqual(await ownSummary('alice'),{value:'down',sharing:false});
    assert.deepEqual(await ownSummary('bob'),{value:'rest',sharing:false});
    assert.equal((await mood('bob')).json.partnerMood,null);
    assert.equal((await share('alice',true,pair)).status,200);
    assert.equal((await partner('bob')).value,'down');
    assert.equal((await share('bob',true,pair)).status,200);
    assert.equal((await partner('alice')).value,'rest');

    for(const [actor,url] of [['alice','/api/state'],['alice','/api/profile'],['adminfixture','/api/admin/overview'],['adminfixture','/api/admin/database?table=current_moods']]) {
      const data=await req(actor,url);
      assert.doesNotMatch(JSON.stringify(data.json),/"(?:mood|partnerMood|shared_pair|down|rest)"/);
    }
    assert.equal((await mood('adminfixture')).status,403);

    store.updateUser('bob',{active:false});
    assert.equal((await mood('bob')).status,401);
    assert.equal((await mood('alice')).status,403);
    store.updateUser('bob',{active:true});
    app.seedFixtureSession('restored-bob','bob');
    cookies.set('bob','restored-bob');
    assert.equal((await mood('bob')).json.partnerMood,null);
    assert.equal((await mood('alice')).json.partnerMood,null);
    assert.deepEqual(await ownSummary('alice'),{value:'down',sharing:false});
    assert.deepEqual(await ownSummary('bob'),{value:'rest',sharing:false});

    assert.equal((await share('alice',true,pair)).status,200);
    assert.equal((await partner('bob')).value,'down');
    store.markLegacyGender('bob',null);
    assert.equal((await mood('alice')).status,403);
    assert.equal((await mood('bob')).status,403);
    assert.equal((await declare('bob','male')).status,200);
    assert.equal((await mood('bob')).json.pair,pair);
    assert.equal((await mood('bob')).json.partnerMood,null);
    assert.deepEqual(await ownSummary('alice'),{value:'down',sharing:false});
    assert.equal((await share('alice',true,pair)).status,200);
    assert.equal((await partner('bob')).value,'down');
  } finally {
    if(oldPort===undefined) delete process.env.COUPLE_PORT; else process.env.COUPLE_PORT=oldPort;
    if(app?.server.listening) await new Promise(resolve=>app.server.close(resolve));
    store?.closeFixture();
    const target=fs.realpathSync(base), parent=fs.realpathSync(os.tmpdir());
    if(path.dirname(target)!==parent || !path.basename(target).startsWith('couple-mood-test-')) {
      throw new Error('Unexpected test fixture directory');
    }
    fs.rmSync(target,{recursive:true,force:true});
  }
});
