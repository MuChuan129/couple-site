'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {once}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const createDiary=require('../diary');
const copyServer=require('../tools/test-server-sources.cjs');

const clock0=Date.parse('2026-12-17T15:59:59.999Z');
const exactLocked={entry:null,written:true,locked:true};
function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY, display_name TEXT, active INTEGER, gender TEXT); "+
          "INSERT INTO users VALUES('a','A writer',1,'female'),('b','B partner',1,'male'),('z','Z new',1,'male');"+
          "CREATE TABLE pairs(id TEXT PRIMARY KEY,a TEXT REFERENCES users(id) ON DELETE CASCADE,b TEXT REFERENCES users(id) ON DELETE CASCADE); "+
          "INSERT INTO pairs VALUES('pair-v1','a','b'); CREATE TABLE journeys(private_text TEXT); INSERT INTO journeys VALUES('fixture archive');");
  let time=clock0;
  const transaction=callback=>{db.exec('BEGIN IMMEDIATE');try{callback();db.exec('COMMIT');}catch(err){db.exec('ROLLBACK');throw err;}};
  const d=createDiary(db,transaction,{now:()=>time});
  function legacy(author,{date,text,stickers=[]}){
    const original=time;
    try{
      time=Date.parse(date+'T08:00:00Z');
      const {entry}=d.save(author,{date,text});
      db.prepare('UPDATE diary_entries SET stickers_json=? WHERE id=?').run(JSON.stringify(stickers),entry.id);
      return {entry};
    }finally{time=original;}
  }
  return {db,d,legacy,time:+time,advance:n=>{time+=n;}};

}

test('UTC+08 cutoff changes precisely at local midnight; locked entry and calendar expose written flags only',t=>{
  const {d,legacy,advance}=fixture(t);
  for(const date of ['2026-12-13','2026-12-14','2026-12-15','2026-12-16','2026-12-17']){
    const {entry}=legacy('a',{date,text:'sole private body '+date,stickers:[{key:'heart',offset:3}]});
    const current=d.entry('a',date,'own').entry, unlocked=date<='2026-12-13';
    assert.equal(current.editable,date.endsWith('17'));assert.equal(current.shared,true);assert.equal(current.interactionsOpen,unlocked);
    if(unlocked)assert.equal(d.entry('b',date,'partner').entry.text,'sole private body '+date);
    else{
      assert.deepEqual(d.entry('b',date,'partner'),exactLocked);
      assert.throws(()=>d.addNote('b','comment',{entryId:entry.id,text:'try locked'}),{status:423});
      assert.throws(()=>d.addNote('a','comment',{entryId:entry.id,text:'still locked'}),{status:423});
    }
  }
  const c=d.calendar('b',null);
  assert.equal(c.today,'2026-12-17');assert.equal(c.unlocksThrough,'2026-12-13');
  assert.equal(c.ownGender,'male');assert.equal(c.partnerGender,'female');
  assert.deepEqual(c.days.find(x=>x.date==='2026-12-13'),
    {date:'2026-12-13',ownWritten:false,partnerWritten:true,partnerUnlocked:true});
  assert.deepEqual(c.days.find(x=>x.date==='2026-12-14'),
    {date:'2026-12-14',ownWritten:false,partnerWritten:true,partnerUnlocked:false});
  const first=d.entry('b','2026-12-13','partner').entry;
  const posted=d.addNote('b','comment',{entryId:first.id,text:'exact cutoff'}).entry.comments[0];
  assert.equal(d.react('a',{commentId:posted.id,key:'heart'}).entry.comments[0].myReaction,'heart');
  assert.equal(c.days.length,31);
  assert.equal(d.calendar('b','2024-02').days.length,29);
  assert.doesNotMatch(JSON.stringify(c),/sole private|heart|pair-v1/);
  advance(1);
  assert.equal(d.calendar('b',null).unlocksThrough,'2026-12-14');
  const newlyOpen=d.entry('b','2026-12-14','partner').entry;
  assert.equal(newlyOpen.text,'sole private body 2026-12-14');
  assert.deepEqual(d.entry('b','2026-12-15','partner'),exactLocked);
  const newComment=d.addNote('b','comment',{entryId:newlyOpen.id,text:'opens at local midnight'}).entry.comments[0];
  assert.equal(d.react('a',{commentId:newComment.id,key:'laugh'}).entry.comments[0].myReaction,'laugh');
  assert.throws(()=>d.entry('a','2026-02-29','own'),{status:400});
  assert.throws(()=>d.save('a',{date:'2026-12-19',text:'future'}),{status:400});
  assert.throws(()=>d.calendar('b','2026-13'),{status:400});
});

test('comments and text annotations follow the original relationship and the exact current revision',t=>{
  const {d,db,legacy}=fixture(t);
  const date='2026-12-10';
  const {entry:a}=legacy('a',{date,text:'🌸secret\n正文',stickers:[{key:'cat',offset:2}]});
  const b=d.entry('b',date,'partner').entry;
  assert.equal(b.id,a.id);assert.equal(b.editable,false);assert.equal(b.revision,0);
  assert.deepEqual(d.entry('z',date,'partner'),{entry:null,written:false,locked:false});
  assert.throws(()=>d.addNote('z','comment',{entryId:a.id,text:'try other scope'}),{status:404});
  assert.throws(()=>d.addNote('b','annotation',{entryId:a.id,revision:0,start:1,end:2,text:'surrogate'}),{status:400});
  const valid={entryId:a.id,revision:0,start:2,end:8,text:'原句'};
  assert.deepEqual(d.addNote('b','annotation',valid).entry.annotations.map(x=>x.quote),['secret']);
  const posted=d.addNote('a','comment',{entryId:a.id,text:'test response'}).entry;
  assert.equal(posted.comments[0].byMe,true);
  assert.throws(()=>d.removeNote('b','comment',posted.comments[0].id),{status:404});
  assert.throws(()=>d.save('a',{date,text:'history is read only'}),{status:409});
  db.prepare('UPDATE diary_entries SET content=?,revision=revision+1 WHERE id=?').run('synthetic legacy changed body',a.id);
  assert.throws(()=>d.addNote('b','annotation',valid),{status:409});
  const stale=d.entry('b',date,'partner').entry.annotations[0];
  assert.deepEqual([stale.start,stale.end,stale.quote,stale.stale],[null,null,null,true]);
  assert.equal(d.entry('a',date,'own').entry.annotations[0].quote,'secret');
  d.removeNote('b','annotation',stale.id);
  assert.equal(d.entry('a',date,'own').entry.annotations.length,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM diary_notes WHERE deleted_at IS NOT NULL').get().n,1);
  assert.throws(()=>d.save('a',{date:'2026-12-17',text:'test',stickers:[{key:'<img src=bad>',offset:0}]}),{status:400});
  assert.throws(()=>d.save('a',{date:'2026-12-17',text:'test',stickers:[{key:'heart',offset:5}]}),{status:400});
  assert.throws(()=>d.save('a',{date:'2026-12-17',text:'a'.repeat(4001),stickers:[]}),{status:400});
});

test('orphaned drafts, restored users and repaired pairs never expose old entries; explicit deletion retains backup rows',t=>{
  const {d,db,legacy,advance}=fixture(t);
  const isolated='2026-12-12', shared='2026-12-11';
  const made=legacy('a',{date:shared,text:'historical sole scope'}).entry;
  db.prepare("UPDATE users SET active=0 WHERE id='b'").run();
  db.prepare("UPDATE users SET active=1 WHERE id='b'").run();
  assert.equal(d.entry('b',shared,'partner').written,false);
  db.prepare("DELETE FROM pairs WHERE id='pair-v1'").run();
  assert.equal(legacy('a',{date:isolated,text:'old private'}).entry.shared,false);
  db.prepare("INSERT INTO pairs VALUES('pair-v2','a','b')").run();
  assert.throws(()=>d.save('a',{date:isolated,text:'historical edit'}),{status:409});
  for(const date of [shared,isolated])assert.equal(d.entry('b',date,'partner').written,false);
  db.prepare("DELETE FROM pairs WHERE id='pair-v2'").run();
  db.prepare("INSERT INTO pairs VALUES('pair-v3','a','z')").run();
  assert.throws(()=>d.addNote('z','comment',{entryId:made.id,text:'replacement test'}),{status:404});
  assert.throws(()=>d.remove('z',shared),{status:404});
  assert.equal(d.entry('a',shared,'own').entry.text,'historical sole scope');
  d.remove('a',shared);
  assert.equal(d.entry('a',shared,'own').written,false);
  assert.equal(db.prepare('SELECT content FROM diary_entries WHERE id=?').get(made.id).content,'historical sole scope');
  assert.throws(()=>d.save('a',{date:shared,text:'past deleted remains read-only'}),{status:409});
  const newDate='2026-12-17';
  const newEntry=d.save('a',{date:newDate,text:'explicit new entry in new relationship'}).entry;
  assert.notEqual(newEntry.id,made.id);
  assert.deepEqual(d.entry('z',newDate,'partner'),exactLocked);
  advance(4*86_400_000);
  assert.equal(d.entry('z',newDate,'partner').entry.text,'explicit new entry in new relationship');
  advance(120*86_400_000);
  db.prepare("DELETE FROM users WHERE id='a'").run();
  assert.equal(db.prepare('SELECT count(*) AS n FROM diary_entries').get().n,3);
  assert.equal(db.prepare('SELECT private_text FROM journeys').get().private_text,'fixture archive');
});

test('server midnight makes prior drafts read-only; unchanged text does not write or reshare',t=>{
  const {d,db,legacy,advance}=fixture(t);
  const date='2026-12-17', text='unchanged fixture text';
  db.exec("DELETE FROM pairs WHERE id='pair-v1'");
  const {entry}=legacy('a',{date,text,stickers:[{key:'cat',offset:2}]});
  const select=()=>db.prepare('SELECT partner,pair,content,revision,updated_at,stickers_json FROM diary_entries WHERE id=?').get(entry.id);
  const original=select();
  db.exec("INSERT INTO pairs VALUES('pair-v2','a','b')");
  assert.equal(d.save('a',{date,text,stickers:[]}).entry.revision,0);
  assert.deepEqual(select(),original);
  const changed=d.save('a',{date,text:text+' updated'}).entry;
  assert.equal(changed.shared,false);assert.equal(changed.revision,1);
  assert.deepEqual(changed.stickers,[{key:'cat',offset:2}]);
  const beforeMidnight=select();
  advance(1);
  assert.equal(d.entry('a',date,'own').entry.editable,false);
  assert.throws(()=>d.save('a',{date,text:'edit after midnight'}),{status:409});
  assert.throws(()=>d.save('a',{date:'2026-12-16',text:'backfill'}),{status:409});
  assert.deepEqual(select(),beforeMidnight);
  assert.equal(d.save('a',{date:'2026-12-18',text:'new day'}).entry.editable,true);
});

test('shared unlocked comment reactions toggle and switch per participant only; revoke hides and retains',t=>{
  const {d,db,legacy}=fixture(t);
  const date='2026-12-11';
  const {entry}=legacy('a',{date,text:'shared old text'});
  const result=d.addNote('b','comment',{entryId:entry.id,text:'nice'});
  const commentId=result.entry.comments[0].id;
  const comment=v=>v.entry.comments[0];
  const put=(actor,key)=>d.react(actor,{commentId,key});
  assert.deepEqual(comment(put('a','heart')).reactions,[{key:'heart',count:1}]);
  assert.equal(comment(d.entry('b',date,'partner')).myReaction,null);
  assert.equal(comment(put('b','heart')).myReaction,'heart');
  assert.deepEqual(comment(d.entry('a',date,'own')).reactions,[{key:'heart',count:2}]);
  assert.deepEqual(comment(put('b','laugh')).reactions,[{key:'heart',count:1},{key:'laugh',count:1}]);
  assert.equal(comment(put('a','heart')).myReaction,null);
  assert.throws(()=>put('z','heart'),{status:404});
  assert.throws(()=>put('a','<img>'),{status:400});
  const annotation=d.addNote('a','annotation',{entryId:entry.id,revision:0,start:0,end:5,text:'note'}).entry.annotations[0];
  assert.throws(()=>d.react('a',{commentId:annotation.id,key:'heart'}),{status:404});
  db.exec("DELETE FROM pairs WHERE id='pair-v1'; INSERT INTO pairs VALUES('pair-v2','a','b')");
  assert.deepEqual(comment(d.entry('a',date,'own')).reactions,[]);
  assert.equal(d.entry('b',date,'partner').entry,null);
  assert.throws(()=>put('a','heart'),{status:404});
  assert.throws(()=>put('b','heart'),{status:404});
  assert.equal(db.prepare('SELECT count(*) AS n FROM diary_comment_reactions').get().n,1);
});

test('real HTTP handler persists diary in isolated SQLite and enforces auth and same-origin on mutations',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'couple-diary-http-'));
  let store,app;
  const oldPort=process.env.COUPLE_PORT;
  t.after(async()=>{
    if(app?.server.listening)await new Promise(resolve=>app.server.close(resolve));
    store?.closeFixture();fs.rmSync(dir,{recursive:true,force:true});
    if(oldPort===undefined)delete process.env.COUPLE_PORT;else process.env.COUPLE_PORT=oldPort;
  });
  copyServer(dir);
  fs.appendFileSync(path.join(dir,'database.js'),'\nmodule.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();}; module.exports.fixtureDB=db;\n');
  fs.appendFileSync(path.join(dir,'server.js'),'\nmodule.exports={server,seed:(id,userId)=>sessions.set(id,{userId,expires:Date.now()+60000})};\n');
  process.env.COUPLE_PORT='0';app=require(path.join(dir,'server.js'));store=require(path.join(dir,'database.js'));
  for(const [sid,gender] of [['a','female'],['b','male']]){
    store.addUser({id:sid,username:'fixture-'+sid,displayName:sid,role:'user',active:true,salt:'fixture',hash:'unused'});
    store.fixtureDB.prepare('UPDATE users SET gender=? WHERE id=?').run(gender,sid);
    app.seed(sid,sid);
  }
  store.fixtureDB.prepare('INSERT INTO pairs(id,a,b) VALUES(?,?,?)').run('http-pair','a','b');
  if(!app.server.listening)await once(app.server,'listening');
  const origin='http://127.0.0.1:'+app.server.address().port;
  async function req(url,{method='GET',body,user,headers={}}={}){
    if(user){
      const me=await (await fetch(origin+'/api/me',{headers:{cookie:'couple_session='+user}})).json();
      headers={'x-couple-personal-page':me.pageContext,'x-pair-id':me.pairAccess.pairId,...headers};
    }
    const res=await fetch(origin+'/api/diary/'+url,{method,headers:{
      ...user?{cookie:'couple_session='+user}:{},...body?{'content-type':'application/json'}:{},...headers},
      body:body?JSON.stringify(body):undefined});
    assert.equal(res.headers.get('cache-control'),'no-store');
    return {status:res.status,body:await res.json()};
  }
  const date=store.diary.calendar('a').today, body={date,text:'<b>fixture plaintext only</b>'};
  assert.equal((await req('calendar')).status,401);
  assert.equal((await req('entry',{method:'PUT',user:'a',body,headers:{origin:'http://localhost:9991'}})).status,403);
  assert.equal((await req('entry',{method:'PUT',user:'a',body,headers:{'sec-fetch-site':'cross-site'}})).status,403);
  assert.equal((await req('entry',{method:'PUT',user:'a',body,headers:{origin,'content-type':'text/plain'}})).status,415);
  const wrote=await req('entry',{method:'PUT',user:'a',body,headers:{origin}});
  assert.equal(wrote.status,200);assert.equal(wrote.body.entry.text,body.text);
  const canRead=await req('entry?side=partner&date='+date,{user:'b'});
  assert.deepEqual(canRead.body,exactLocked);
  const prior='2020-01-01';
  assert.equal((await req('entry',{method:'PUT',user:'a',body:{...body,date:prior},headers:{origin}})).status,409);
  store.fixtureDB.prepare('UPDATE diary_entries SET day=? WHERE id=?').run(prior,wrote.body.entry.id);
  const note=(await req('comments',{method:'POST',user:'b',body:{entryId:wrote.body.entry.id,text:'comment'},headers:{origin}})).body.entry.comments[0];
  assert.equal((await req('reactions',{method:'POST',body:{commentId:note.id,key:'fire'}})).status,401);
  assert.equal((await req('reactions',{method:'POST',user:'a',headers:{origin:'http://localhost:9991'},body:{commentId:note.id,key:'fire'}})).status,403);
  const reacted=await req('reactions',{method:'POST',user:'a',body:{commentId:note.id,key:'fire'}});
  assert.equal(reacted.body.entry.comments[0].myReaction,'fire');
  store.fixtureDB.prepare('UPDATE diary_entries SET day=? WHERE id=?').run(date,wrote.body.entry.id);
  assert.equal((await req('reactions',{method:'POST',user:'a',body:{commentId:note.id,key:'fire'}})).status,423);
  assert.equal(store.fixtureDB.prepare('SELECT content FROM diary_entries WHERE owner=?').get('a').content,body.text);
  assert.equal((await req('entry?date='+date,{method:'DELETE',user:'b'})).status,404);
  assert.equal((await req('entry?date='+date,{method:'DELETE',user:'a',headers:{'sec-fetch-site':'cross-site'}})).status,403);
  assert.equal((await req('entry?date='+date,{method:'DELETE',user:'a',headers:{origin}})).status,200);
  assert.equal((await req('entry?side=partner&date='+date,{user:'b'})).body.written,false);
});