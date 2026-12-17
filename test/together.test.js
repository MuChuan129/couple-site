'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const createTogether = require('../together');

function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT,display_name TEXT,active INTEGER,gender TEXT);
    INSERT INTO users VALUES('1','alice','A',1,'female'),('2','bob','B',1,'male'),('3','charlie','C',1,'female');`);
  const call = createTogether(db,fn=>{
    db.exec('BEGIN');
    try {fn();db.exec('COMMIT')} catch(error){db.exec('ROLLBACK');throw error}
  });
  function as(id) {
    const read = view => call(id,undefined,view);
    const send = (action,props={},view) => call(id,{pair:read().pair,action,...props},view);
    return {read,send};
  }
  const a=as('1'),b=as('2'),c=as('3');
  function pair() {
    a.send('invite',{publicId:b.read().me.publicId});
    b.send('accept',{username:'alice'});
  }
  return {a,b,c,pair,db};
}

test('配对须经邀请和同意，解除后旧授权不可复用',t=>{
  const {a,b,c,pair}=setup(t);
  assert.throws(()=>b.send('accept',{username:'alice'}));
  pair();
  const previous=a.read().pair;
  assert.ok(previous);
  assert.equal(b.read().pair,previous);
  assert.throws(()=>c.send('invite',{publicId:a.read().me.publicId}));
  a.send('share',{on:true});
  b.send('unlink');
  pair();
  assert.notEqual(a.read().pair,previous);
  assert.equal(a.read().sharing,false);
  assert.throws(()=>a.send('share',{on:true,pair:previous}));
});

test('经期只向当前指定对象只读分享，撤回或停用立即停止返回',t=>{
  const {a,b,c,pair,db}=setup(t);
  const row={start:'2024-02-29',end:'2024-03-03',note:'record'};
  a.send('period',row);
  const id=a.read('period').periods[0].id;
  assert.throws(()=>a.send('period',{...row,start:'2024-02-30'}));
  assert.throws(()=>a.send('period',{...row,start:'2024-03-01'}));
  pair();
  assert.equal(b.read('period').shared,null);
  a.send('share',{on:true});
  assert.equal(b.read('period').shared[0].id,id);
  assert.equal(b.read().shared,null);
  assert.equal(c.read('period').shared,null);
  assert.throws(()=>b.send('removePeriod',{id}));
  assert.throws(()=>b.send('period',{id,...row}));
  db.exec("UPDATE users SET active=0 WHERE id='1'");
  assert.equal(b.read('period').shared,null);
  db.exec("UPDATE users SET active=1 WHERE id='1'");
  a.send('share',{on:false});
  assert.equal(b.read('period').shared,null);
  a.send('period',{id,...row,end:'2024-03-04'});
  assert.equal(a.read('period').periods[0].end,'2024-03-04');
});

test('在线记录须双方开启，合并连续活动，超时离线，任一方关闭都清空',t=>{
  const {a,b,c,pair,db}=setup(t);
  pair();
  a.send('presence',{on:true});
  a.send('pulse');
  assert.equal(db.prepare('SELECT count(*) n FROM visits').get().n,0);
  b.send('presence',{on:true});
  a.send('pulse');a.send('pulse');
  assert.equal(b.read('presence').presence[1].rows.length,1);
  assert.equal(b.read().partnerOnline,true);
  assert.equal(c.read('presence').presence,null);
  db.exec('UPDATE visits SET seen=seen-66000,started=started-66000');
  assert.equal(b.read().partnerOnline,false);
  a.send('pulse');
  assert.equal(b.read('presence').presence[1].rows.length,1);
  db.exec('UPDATE visits SET seen=seen-8*86400000');
  assert.equal(b.read('presence').presence[1].rows.length,0);
  b.send('presence',{on:false});
  assert.equal(db.prepare('SELECT count(*) n FROM visits').get().n,0);
});

test('旅行仅共享当前配对期间的记录，解除后各自保留，星座设置独立',t=>{
  const {a,b,c,pair}=setup(t);
  const item={city:'大理',visited:'2025-06-06',note:''};
  a.send('place',item);
  pair();
  a.send('place',{...item,city:'成都'});
  assert.equal(b.read('place').places.length,1);
  assert.equal(c.read('place').places.length,0);
  assert.throws(()=>b.send('removePlace',{id:b.read('place').places[0].id}));
  a.send('sign',{sign:0});
  assert.equal(b.read().otherSign,0);
  assert.throws(()=>b.send('sign',{sign:12}));
  b.send('unlink');
  assert.equal(b.read().otherSign,null);
  assert.equal(b.read().cityCount,0);
  assert.equal(a.read().cityCount,2);
  pair();
  assert.equal(b.read().cityCount,0);
});

test('暂停配对时新增旅行不检查或复制对方旅行',t=>{
  const {a,b,pair,db}=setup(t);
  pair();
  const place={city:'西湖',visited:'2025-06-06',note:'甲'};
  a.send('place',place);
  db.exec("UPDATE users SET gender=NULL WHERE id='2'");
  assert.equal(b.read('place').pairEligibility,'needs_gender');
  assert.equal(b.read('place').places.length,0);
  b.send('place',{...place,note:'乙'});
  assert.equal(b.read('place').places[0].note,'乙');
  assert.equal(a.read('place').places[0].note,'甲');
  assert.equal(db.prepare("SELECT pair FROM places WHERE owner='2'").get().pair,null);
});
