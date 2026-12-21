'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const createTogether = require('../tools/test-together.cjs');
const createHeroMessages = require('../hero-messages');

const LIFE = 2 * 60 * 60 * 1000;
function fixture(t) {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT, display_name TEXT, active INTEGER, gender TEXT,mini_account_only INTEGER GENERATED ALWAYS AS (0) VIRTUAL);
    INSERT INTO users VALUES ('a','alice','A',1,'female'),('b','bob','B',1,'male'),('c','carol','C',1,'female'),('d','dylan','D',1,'male');`);
  const transaction = callback => {
    db.exec('BEGIN IMMEDIATE');
    try { callback(); db.exec('COMMIT'); }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const together = createTogether(db,transaction);
  let now = Date.UTC(2024,0,1,12);
  const advance = ms => { now+=ms; };
  const storage = () => createHeroMessages(db,transaction,{clock:()=>now,autoPrune:false});
  const hero = storage();
  const mutate = (user,action,props={}) =>
    together(user,{pair:together(user).pair,action,...props});
  function pair(a,b,bUsername,aUsername) {
    mutate(a,'invite',{publicId:together(b).me.publicId});
    mutate(b,'accept',{username:aUsername});
    return together(a).pair;
  }
  const send = (user,text,extra={})=>hero.send(user,{scope:hero.list(user).scope,text,...extra});
  const count = () => db.prepare('SELECT count(*) AS n FROM hero_messages').get().n;
  t.after(()=>{hero.close();db.close();});
  return {db,hero,storage,advance,pair,mutate,send,count,clock:()=>now};
}

test('弹幕仅当前配对双方可读，显示已登录账号名，不接受伪造身份或旧配对',t=>{
  const {db,hero,pair,mutate,send,count} = fixture(t);
  const empty = {paired:false,scope:null,serverNow:Date.UTC(2024,0,1,12),messages:[],permanent:null};
  assert.deepEqual(hero.list('a'),empty);
  assert.throws(()=>send('a','未配对'),{status:409});
  const first=pair('a','b','bob','alice');
  const unrelated=pair('c','d','dylan','carol');
  assert.throws(()=>send('a','错误配对',{scope:unrelated}),{status:409});
  assert.throws(()=>hero.send('a',{text:'缺少配对校验'}),{status:409});
  const result=send('a','晚安，明天见 👩‍❤️‍👨',{username:'bob',sender:'b',createdAt:0});
  const [message]=result.messages;
  assert.deepEqual(Object.keys(message).sort(),['createdAt','expiresAt','id','text','username']);
  assert.equal(message.username,'alice');
  assert.equal(message.text,'晚安，明天见 👩‍❤️‍👨');
  assert.equal(message.createdAt,Date.UTC(2024,0,1,12));
  assert.equal(message.expiresAt,message.createdAt+LIFE);
  assert.deepEqual(hero.list('b'),result);
  assert.deepEqual(hero.list('c'),{paired:true,scope:unrelated,serverNow:empty.serverNow,messages:[],permanent:null});
  db.exec("UPDATE users SET active=0 WHERE id='b'");
  assert.deepEqual(hero.list('a'),empty);
  assert.deepEqual(hero.list('b'),empty);
  assert.throws(()=>send('b','停用后'),{status:409});
  db.exec("UPDATE users SET active=1 WHERE id='b'");
  for(const gender of [null,'female']) {
    db.prepare("UPDATE users SET gender=? WHERE id='b'").run(gender);
    assert.deepEqual(hero.list('a'),empty);
    assert.deepEqual(hero.list('b'),empty);
    assert.throws(()=>send('a','旧配对资格未确认',{scope:first}),{status:409});
  }
  db.exec("UPDATE users SET gender='male' WHERE id='b'");
  mutate('b','unlink');
  assert.equal(count(),0,'pair deletion must cascade to stored messages');
  assert.deepEqual(hero.list('a'),empty);
  const next=pair('a','b','bob','alice');
  assert.notEqual(next,first);
  assert.deepEqual(hero.list('b').messages,[]);
  assert.throws(()=>send('a','旧页面未刷新',{scope:first}),{status:409});
  assert.throws(()=>send('a','重新配对也不能跳过频率限制'),{status:429});
});

test('合法中文与 emoji 可发送，空白、控制、标签与超过 60 字符被拦截',t=>{
  const {hero,pair,send,advance}=fixture(t);
  pair('a','b','bob','alice');
  for (const invalid of [undefined,42,'  ','\u200B','<b>测试</b>','单\n行','末尾换行\n','\t起始制表','末尾换行\n','\t起始制表','前\u202E后','\ud800','汉'.repeat(61)]) {
    assert.throws(()=>send('a',invalid),{status:400});
  }
  const value='汉'.repeat(59)+'𠮷';
  assert.equal(send('a',value).messages[0].text,value);
  assert.throws(()=>send('a','连续发送'),{status:429});
  advance(5999);
  assert.throws(()=>send('a','还差一毫秒'),{status:429});
  // Each account has its own limit.
  assert.equal(send('b','  e\u0301  ').messages.at(-1).text,'é');
  advance(1);
  const newest=send('a','六秒后可以继续').messages.at(-1);
  assert.equal(newest.username,'alice');
  assert.equal(hero.list('b').messages.length,3);
});

test('弹幕存储有独立上限，读取只返回最近两小时的 30 条',t=>{
  const {hero,storage,pair,send,count,advance}=fixture(t);
  pair('a','b','bob','alice');
  for(let i=0;i<123;i++) {
    send('a','测试'+i);
    advance(6000);
  }
  assert.equal(count(),120);
  const reloaded=storage(), result=reloaded.list('b').messages;
  assert.equal(result.length,30);
  assert.equal(result[0].text,'测试93');
  assert.equal(result.at(-1).text,'测试122');
  assert.equal(count(),120);
  advance(LIFE);
  assert.deepEqual(hero.list('b').messages,[]);
  assert.equal(count(),120);
  send('a','超期已清理');
  assert.equal(count(),1);
  assert.equal(reloaded.list('b').messages[0].text,'超期已清理');
  reloaded.close();
});

test('两小时精确边界由服务器检查，重复读取不延长普通弹幕',t=>{
  const {hero,pair,send,advance,count,clock}=fixture(t);
  pair('a','b','bob','alice');
  const created=clock();
  const [first]=send('a','只展示两小时').messages;
  assert.equal(first.createdAt,created);
  assert.equal(first.expiresAt,created+LIFE);
  advance(LIFE-1);
  assert.equal(hero.list('b').serverNow,created+LIFE-1);
  assert.deepEqual(hero.list('a').messages,[first]);
  assert.deepEqual(hero.list('b').messages,[first]);
  advance(1);
  assert.equal(hero.list('a').serverNow,created+LIFE);
  assert.deepEqual(hero.list('a').messages,[]);
  assert.deepEqual(hero.list('b').messages,[]);
  assert.equal(count(),1,'读取不会更新过期数据');
  const [newRow]=send('b','新普通弹幕').messages;
  assert.equal(count(),1,'写入维护将已过期记录清理');
  assert.equal(newRow.createdAt,created+LIFE);
});

test('每对一条永久弹幕只能由作者确认替换；撤下不受发送限速阻挡',t=>{
  const {db,hero,pair,send,advance,clock}=fixture(t);
  const scope=pair('a','b','bob','alice');
  pair('c','d','dylan','carol');
  const start=clock();
  const pin=send('a','⭐ 永久的约定',{permanent:true,owner:'b',username:'bob'}).permanent;
  assert.deepEqual(Object.keys(pin).sort(),['createdAt','expiresAt','id','own','text','username']);
  assert.equal(pin.own,true);
  assert.equal(pin.username,'alice');
  assert.equal(pin.text,'⭐ 永久的约定');
  assert.equal(pin.createdAt,start);
  assert.equal(pin.expiresAt,null);
  assert.deepEqual(hero.list('b').permanent,{...pin,own:false});
  assert.equal(hero.list('c').permanent,null);
  assert.equal(hero.list('d').permanent,null);
  assert.deepEqual(hero.list('a').messages,[]);
  assert.throws(()=>send('a','本账号仍需等待'),{status:429});
  assert.throws(()=>send('a','没确认替换',{permanent:true}),{status:409});
  assert.throws(()=>send('a','限频内不能替换',{permanent:true,replaceId:pin.id}),{status:429});
  assert.throws(()=>send('b','覆盖伴侣永久弹幕',{permanent:true,replaceId:pin.id,sender:'a'}),{status:409});
  assert.throws(()=>hero.send('b',{scope,action:'removePermanent',id:pin.id,sender:'a'}),{status:403});
  advance(6000);
  const next=send('a','本人确认后的新约定',{permanent:true,replaceId:pin.id}).permanent;
  assert.notEqual(next.id,pin.id);
  assert.equal(next.createdAt,start+6000);
  assert.equal(db.prepare('SELECT count(*) AS n FROM hero_permanent_messages').get().n,1);
  assert.throws(()=>hero.send('a',{scope,action:'removePermanent',id:pin.id}),{status:409});
  assert.throws(()=>send('a','旧窗口不能覆盖新内容',{permanent:true,replaceId:pin.id}),{status:409});
  const removed=hero.send('a',{scope,action:'removePermanent',id:next.id});
  assert.equal(removed.permanent,null);
  assert.equal(hero.list('b').permanent,null);
  assert.throws(()=>send('a','撤下后迟到的替换',{permanent:true,replaceId:next.id}),{status:409});
  assert.throws(()=>send('a','撤下不重置限速'),{status:429});
  const other=send('b','另一半可另设一条永久弹幕',{permanent:true}).permanent;
  assert.equal(other.username,'bob');
  assert.equal(hero.list('a').permanent.own,false);
});

test('永久弹幕不延过期也不继承旧配对；两小时后仍可读但解绑级联删除',t=>{
  const {db,hero,pair,mutate,send,advance}=fixture(t);
  const oldScope=pair('a','b','bob','alice');
  const pin=send('a','保留到我们主动撤下',{permanent:true}).permanent;
  send('b','这是普通弹幕');
  advance(LIFE*10);
  const state=hero.list('b');
  assert.deepEqual(state.messages,[]);
  assert.deepEqual(state.permanent,{...pin,own:false});
  db.prepare("UPDATE users SET gender=NULL WHERE id='b'").run();
  assert.equal(hero.list('a').permanent,null);
  assert.equal(hero.list('b').permanent,null);
  assert.throws(()=>hero.send('a',{scope:oldScope,action:'removePermanent',id:pin.id}),{status:409});
  db.prepare("UPDATE users SET gender='male' WHERE id='b'").run();
  mutate('a','unlink');
  assert.equal(db.prepare('SELECT count(*) AS n FROM hero_permanent_messages').get().n,0);
  const newScope=pair('a','d','dylan','alice');
  assert.notEqual(oldScope,newScope);
  assert.equal(hero.list('a').permanent,null);
  assert.equal(hero.list('d').permanent,null);
  assert.throws(()=>send('a','带有旧配对权限的人',{scope:oldScope,permanent:true}),{status:409});
  assert.throws(()=>send('a','不为旧位替换',{permanent:true,replaceId:pin.id}),{status:409});
});
