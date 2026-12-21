'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const { DatabaseSync }=require('node:sqlite');
const { initializeAccountIds,validPublicId }=require('../account-ids');
const createTogether=require('../together');

function setup(t,rows) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`PRAGMA foreign_keys=ON; CREATE TABLE users (
    id TEXT PRIMARY KEY,username TEXT UNIQUE COLLATE NOCASE,display_name TEXT,active INTEGER,gender TEXT,mini_account_only INTEGER GENERATED ALWAYS AS (0) VIRTUAL
  );`);
  function tx(job) {
    db.exec('BEGIN IMMEDIATE');
    try {job();db.exec('COMMIT')} catch(e){db.exec('ROLLBACK');throw e;}
  }
  const user=(id,username,gender='female')=>db.prepare('INSERT INTO users VALUES (?,?,?,1,?)').run(id,username,username,gender);
  for(const row of rows) user(...row);
  return {db,tx,user};
}

test('migration reserves exact legacy accounts by immutable identifier, not by display name or future username',t=>{
  const {db,tx,user}=setup(t,[['old-a','sqq'],['old-b','lyz','male'],['move','other','male']]);
  let ids=initializeAccountIds(db,tx);
  assert.equal(ids.get('old-a'),520); assert.equal(ids.get('old-b'),521);
  const extra=ids.get('move'); assert.ok(validPublicId(extra)&&extra!==520&&extra!==521);
  db.exec("UPDATE users SET username='renamed' WHERE id='old-a'");
  user('new-a','sqq'); tx(()=>ids.allocate('new-a'));
  assert.notEqual(ids.get('new-a'),520);
  ids=initializeAccountIds(db,tx);
  assert.equal(ids.get('old-a'),520); assert.equal(ids.get('move'),extra);
  assert.throws(()=>db.exec("UPDATE public_account_ids SET code=100 WHERE owner='old-a'"),/immutable/);
  assert.throws(()=>db.exec("DELETE FROM public_account_ids WHERE code=520"),/cannot be deleted/);
  db.exec("DELETE FROM users WHERE id='old-a'");
  assert.equal(ids.get('old-a'),null); assert.equal(ids.resolve(520),undefined);
  user('old-a','recycled_internal_id');
  assert.throws(()=>tx(()=>ids.allocate('old-a')),/Invalid public account ID allocation/);
  assert.throws(()=>db.exec("UPDATE public_account_ids SET retired=0 WHERE code=520"),/immutable/);
  assert.throws(()=>db.exec("INSERT OR REPLACE INTO public_account_ids VALUES (520,'old-a',0)"),/Invalid public account ID allocation/);
  for(const value of [100,999]) assert.ok(validPublicId(value));
  for(const value of [99,1000,'520',520.5,null,{}]) assert.equal(validPublicId(value),false);
});

test('three digits exhaust explicitly and cannot be reused after deletion; absent reserved accounts stay unallocated',t=>{
  const {db,tx,user}=setup(t,[]);
  const ids=initializeAccountIds(db,tx);
  tx(()=>{for(let i=0;i<898;i++){user('u'+i,'u'+i);ids.allocate('u'+i);}});
  const codes=db.prepare('SELECT code FROM public_account_ids').all().map(r=>r.code);
  assert.equal(new Set(codes).size,898);
  assert.equal(codes[0],100); assert.equal(codes.at(-1),999);
  assert.ok(!codes.includes(520)&&!codes.includes(521));
  db.exec("DELETE FROM users WHERE id='u1'");
  assert.throws(()=>tx(()=>{user('overflow','overflow');ids.allocate('overflow')}),e=>e.status===409);
  assert.equal(db.prepare("SELECT id FROM users WHERE id='overflow'").get(),undefined);
});

test('reserved migration refuses a conflicting historical allocation without partial backfill',t=>{
  const {db,tx,user}=setup(t,[]);
  initializeAccountIds(db,tx);
  user('wrong','wrong'); user('intended','sqq'); user('other','lyz','male'); 
  db.exec("INSERT INTO public_account_ids VALUES(520,'wrong',0); DELETE FROM app_migrations WHERE name='public_account_ids_v1'");
  assert.throws(()=>initializeAccountIds(db,tx),/migration rolled back/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM public_account_ids').get().n,1);
  assert.equal(db.prepare("SELECT name FROM app_migrations WHERE name='public_account_ids_v1'").get(),undefined);
});

test('account ID invitations require exact value and consent; failures are generic and attempts persist',t=>{
  const {db,tx}=setup(t,[['a','sqq'],['b','lyz','male'],['c','charlie']]);
  let now=1_800_000;
  const init=()=>createTogether(db,tx,{clock:()=>now,autoPrune:false});
  let call=init();
  const send=(user,body)=>call.pairingAction(user,{pairId:call.pairAccess(user).pairId,...body},()=>true);
  const failure=(user,body)=>{
    try {send(user,body);} catch(e) {return [e.status,e.message];}
    assert.fail('expected rejection');
  };
  const invalid={action:'invite',publicId:'521'};
  const baseline=failure('a',invalid);
  assert.equal(baseline[0],400);
  assert.deepEqual(failure('a',{action:'invite',username:'lyz'}),baseline);
  assert.equal(failure('a',{action:'invite',publicId:520})[0],409);
  const unavailable={action:'invite',publicId:call('c').me.publicId};
  const missing=db.prepare('WITH RECURSIVE codes(n) AS (VALUES(100) UNION ALL SELECT n+1 FROM codes WHERE n<999) SELECT n FROM codes WHERE n NOT IN (SELECT code FROM public_account_ids) LIMIT 1').get().n;
  const generic=failure('a',unavailable);
  assert.deepEqual(failure('a',{action:'invite',publicId:missing}),generic);
  assert.deepEqual(failure('c',{action:'accept',publicId:521}),failure('c',{action:'accept',publicId:missing}));
  const invite=send('a',{action:'invite',publicId:521});
  assert.equal(invite.outgoing.publicId,521);
  assert.equal(call('b').incoming[0].publicId,520);
  const unrelated=call('c'); assert.equal(unrelated.partner,null); assert.deepEqual(unrelated.incoming,[]);
  assert.equal(send('b',{action:'accept',publicId:520}).partner.publicId,520);
  send('a',{action:'unlink'});
  for(let i=0;i<4;i++) assert.deepEqual(failure('a',unavailable),generic);
  call=init();
  assert.equal(failure('a',unavailable)[0],429);
  now+=1_800_000;
  assert.equal(send('a',{action:'invite',publicId:521}).outgoing.publicId,521);
});
