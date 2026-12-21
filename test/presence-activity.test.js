'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const createTogether=require('../tools/test-together.cjs');
const DAY=86_400_000;
function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT,display_name TEXT,active INTEGER,gender TEXT,mini_account_only INTEGER GENERATED ALWAYS AS (0) VIRTUAL);
    INSERT INTO users VALUES('a','alice','A',1,'female'),('b','bob','B',1,'male'),('c','charlie','C',1,'male');
    CREATE TABLE visits(id INTEGER PRIMARY KEY,pair TEXT NOT NULL,owner TEXT NOT NULL,started INTEGER NOT NULL,seen INTEGER NOT NULL);`);
  let time=Date.parse('2026-12-17T15:59:52Z');
  const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{fn();db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}};
  const call=createTogether(db,tx,{clock:()=>time,autoPrune:false});
  const view=who=>call(who,undefined,'presence');
  const set=(who,action,data={},session)=>call(who,{pair:view(who).pair,action,...data},'presence',session);
  set('a','invite',{publicId:view('b').me.publicId});
  set('b','accept',{publicId:view('a').me.publicId});
  set('a','presence',{on:true});set('b','presence',{on:true});
  const consent=(who,on=true)=>set(who,'activityConsent',{on});
  const pulse=(session,tab,section,visible=true,who='a')=>set(who,'pulse',{activity:{tab,section,visible}},session);
  return {db,view,set,consent,pulse,end:call.endActivity,step:n=>{time+=n;},now:()=>time};
}
const summary=(key,ms)=>({key,ms});
test('granular consent is new, pair-bound, mutually explicit, and revocation clears but does not rewrite old timestamps',t=>{
  const {db,view,set,consent,pulse,now,step}=fixture(t);
  const old=db.prepare('INSERT INTO visits(pair,owner,started,seen) VALUES(?,?,?,?)');
  old.run(view('a').pair,'a',now()-DAY,now()-DAY+17);
  const tab=randomUUID(), session={};
  pulse(session,tab,'home');step(10_000);pulse(session,tab,'home');
  const initial=view('b');
  assert.equal(initial.mutual,true);assert.equal(initial.activityMutual,false);
  assert.ok(initial.presence[1].rows.every(row=>row.activeMs===0));
  consent('a');assert.equal(view('a').activityEnabled,true);assert.equal(view('b').activityMutual,false);
  consent('b');assert.ok(view('a').activityMutual);
  pulse(session,tab,'home');step(7_000);pulse(session,tab,'album');
  const recent=view('b').presence[1].rows[0];
  assert.deepEqual(recent.sections,[summary('home',7_000)]);
  assert.equal(view('b').presence[1].rows[1].activeMs,0);
  assert.equal(recent.activeMs,7_000);assert.equal(recent.active,true);
  assert.equal(Object.hasOwn(view('c'),'presence'),false);
  consent('b',false);
  assert.equal(view('a').presence[0].rows.length,2);
  assert.ok(view('a').presence[0].rows.every(row=>row.activeMs===0));
  assert.equal(db.prepare("SELECT count(*) AS n FROM visits WHERE sections_json<>'{}'").get().n,0);
  consent('b',true);assert.equal(view('a').presence[0].rows[0].activeMs,0);
  set('a','presence',{on:false});
  assert.equal(view('b').presence,null);assert.equal(db.prepare('SELECT count(*) AS n FROM visits').get().n,0);
  set('a','presence',{on:true});
  assert.equal(view('a').activityMutual,false);assert.equal(view('b').activityEnabled,false);
});

test('same login keeps exactly one row across tabs, midnight, hidden/offline and idle; re-login is distinct',t=>{
  const {db,view,set,consent,pulse,end,step}=fixture(t),tab=randomUUID(),otherTab=randomUUID(),session={};
  consent('a');consent('b');
  pulse(session,tab,'home');step(9_000);pulse(session,otherTab,'profile');
  step(6_000);pulse(session,tab,'album');
  assert.deepEqual(view('a').presence[0].rows[0].days,[
    {date:'2026-12-17',activeMs:8_000,sections:[summary('home',8_000)]},
    {date:'2026-12-18',activeMs:7_000,sections:[summary('home',7_000)]}
  ]);
  step(10_000);pulse(session,tab,'album');
  assert.deepEqual(view('a').presence[0].rows[0].sections,[summary('home',15_000),summary('album',10_000)]);
  step(3_000);pulse(session,tab,null,false);
  step(60_000);
  assert.equal(view('a').presence[0].rows[0].active,false);
  pulse(session,otherTab,'daily');
  assert.equal(view('a').presence[0].rows[0].active,true);
  assert.equal(view('a').presence[0].rows[0].activeMs,25_000);
  step(23_000);pulse(session,otherTab,'timeline');
  assert.equal(view('a').presence[0].rows[0].activeMs,25_000);
  step(8000);
  const {presence}=view('a');
  set('a','pulse',{activity:{tab:otherTab,section:'home',visible:true,resume:true}},session);
  assert.equal(view('a').presence[0].rows[0].activeMs,presence[0].rows[0].activeMs);
  assert.equal(db.prepare('SELECT count(*) AS n FROM visits').get().n,1);
  end(session);
  assert.equal(view('a').presence[0].rows[0].active,false);
  step(1);pulse({},tab,'home');
  assert.equal(view('a').presence[0].rows.length,2);
  assert.equal(view('a').presence[0].rows[0].active,true);
  const stored=JSON.stringify(db.prepare('SELECT * FROM visits').all());
  assert.ok(!stored.includes(tab)&&!stored.includes(otherTab));
  const projected=JSON.stringify(view('a').presence);
  assert.ok(!projected.includes('login_run')&&!projected.includes('sections_json'));
});

test('strict limits reject path/content metadata and trim old synthetic summaries at 72 hours',t=>{
  const {db,view,set,consent,pulse,now,step}=fixture(t), session={},tab=randomUUID();
  consent('a');consent('b');
  for(const invalid of [
    {tab,section:'/album?q=secret',visible:true},
    {tab,section:'admin',visible:true},
    {tab,section:'home',visible:true,url:'https://example.invalid/path'},
    {tab:'bad',section:'home',visible:true},
    {tab,section:'home',visible:false},
  ])assert.throws(()=>set('a','pulse',{activity:invalid},session),{status:400});
  assert.equal(db.prepare('SELECT count(*) AS n FROM visits').get().n,0);
  const add=db.prepare('INSERT INTO visits(pair,owner,started,seen) VALUES(?,?,?,?)');
  add.run(view('a').pair,'a',now()-DAY*4,now()-DAY*3);
  add.run(view('a').pair,'a',now()-DAY*4,now()-DAY*3+1);
  const old=view('a').presence[0].rows;
  assert.equal(old.length,1);assert.equal(old[0].started,now()-DAY*3);
  assert.equal(old[0].activeMs,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM visits').get().n,1);
  step(1);assert.equal(view('a').presence[0].rows.length,0);
  pulse(session,tab,'home');step(11_000);pulse(session,tab,'home');
  step(DAY*3-10_000);
  const crossing=view('a').presence[0].rows;
  assert.equal(crossing.length,1);
  assert.ok(crossing[0].started>=now()-DAY*3);
  assert.equal(crossing[0].activeMs,3001,'Old partial bucket is omitted but the following full bucket remains');
  const storedBuckets=JSON.parse(db.prepare('SELECT sections_json FROM visits').get().sections_json);
  assert.equal(Object.keys(storedBuckets).length,1);
  assert.ok(Number(Object.keys(storedBuckets)[0])>=now()-DAY*3);
  step(10_000);assert.equal(view('a').presence[0].rows.length,0);
});
