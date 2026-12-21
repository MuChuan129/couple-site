'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createArcadeOnline}=require('../arcade-online');
const {once}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const copyServer=require('../tools/test-server-sources.cjs');
const gameSource=path.resolve(__dirname,'../public/arcade-engine.js');

async function fixture(t){
  const {createArcade}=await import('data:text/javascript;base64,'+fs.readFileSync(gameSource).toString('base64'));
  let clock=1000;
  const person=(userId,sessionId='cookie-'+userId)=>({userId,sessionId});
  const a=person('a'),b=person('b'),c=person('c'),d=person('d'),alt=person('a','second-a');
  const sessions=new Map([a,b,c,d,alt].map(x=>[x.sessionId,x.userId]));
  const pair=new Map([
    ['a',{id:'ab',other:'b',gender:'female'}],['b',{id:'ab',other:'a',gender:'male'}],
    ['c',{id:'cd',other:'d',gender:'female'}],['d',{id:'cd',other:'c',gender:'male'}],
  ]);
  const api=createArcadeOnline({pairFor:id=>pair.get(id),sessionValid:x=>sessions.get(x.sessionId)===x.userId,
    createGame:()=>createArcade({mode:'local',seed:72}),now:()=>clock,startTimers:false});
  t.after(()=>api.close());
  function feed(actor){
    const updates=[];let closed=false;
    const un=api.subscribe(actor,{close:()=>{closed=true;},keep:()=>true,write:state=>{updates.push(state);return true;}});
    return {updates,un,get closed(){return closed;}};
  }
  const advance=(frames)=>{for(let i=0;i<frames;i++){clock+=1000/60;api.tick();}};
  return {a,b,c,d,alt,sessions,pair,api,feed,advance,skip:ms=>{clock+=ms;api.tick();}};
}
test('only partner can consent; exact auth session, authoritative synced state, and bounded stale controls',async t=>{
  const {a,b,c,alt,api,feed,advance}=await fixture(t);
  const af=feed(a),bf=feed(b),cf=feed(c);
  assert.equal(af.updates.at(-1).invite,null);
  await assert.rejects(api.act(a,'invite',{target:'c'}),{status:400});
  const invite=(await api.act(a,'invite',{})).invite;
  assert.equal(bf.updates.at(-1).invite.direction,'incoming');
  assert.equal(cf.updates.at(-1).invite,null);
  await assert.rejects(api.act(c,'accept',{id:invite.id}),{status:409});
  await assert.rejects(api.act(a,'accept',{id:invite.id}),{status:403});
  const accepted=(await api.act(b,'accept',{id:invite.id})).match;
  const id=accepted.id;
  assert.equal(accepted.side,1);assert.equal(af.updates.at(-1).match.side,0);
  assert.equal(api.state(alt).match,null);assert.equal(api.state(alt).busy,true);
  await assert.rejects(api.act(alt,'input',{id,seq:1,controls:{right:true}}),{status:403});
  await assert.rejects(api.act(a,'input',{id,seq:1,controls:{damage:500}}),{status:400});
  advance(118);
  await api.act(a,'input',{id,seq:1,controls:{right:true}});
  await api.act(b,'input',{id,seq:1,controls:{left:true}});
  advance(28);
  await api.act(a,'input',{id,seq:2,controls:{light:true}});
  await api.act(b,'input',{id,seq:2,controls:{guard:true}});
  advance(12);
  assert.deepEqual(api.state(a).match.game,api.state(b).match.game);
  assert.ok(api.state(a).match.game.events.some(e=>e.type==='block'&&e.eventId>0));
  assert.equal(api.state(a).match.game.fighters[1].hp,98);
  assert.equal(api.state(a).match.nextSeq,3);
  await api.act(a,'input',{id,seq:1,controls:{special:true}});
  advance(7);
  assert.equal(api.state(a).match.nextSeq,3);
  assert.equal(api.state(a).match.game.fighters[1].hp,98);
  assert.doesNotMatch(JSON.stringify(api.state(a)),/cookie-|sessionId|userId/);
});

test('invite expiry, temporary reconnect, final disconnect, and stale SSE scope',async t=>{
  const {a,b,api,feed,advance,skip,pair,sessions}=await fixture(t);
  let af=feed(a),bf=feed(b);
  const expired=(await api.act(a,'invite',{})).invite;
  skip(45_001);
  assert.equal(bf.updates.at(-1).invite,null);
  await assert.rejects(api.act(b,'accept',{id:expired.id}),{status:409});
  const invite=(await api.act(a,'invite',{})).invite;
  const id=(await api.act(b,'accept',{id:invite.id})).match.id;
  advance(140);
  bf.un();
  skip(1_701);
  const paused=api.state(a).match;
  assert.equal(paused.suspended,true);
  assert.equal(api.state(b,{passive:true}).match.suspended,true);
  skip(800);
  assert.equal(api.state(a).match.suspended,true);
  skip(7200);
  assert.equal(api.state(a).match.game.timeLeft,paused.game.timeLeft);
  bf=feed(b);advance(2);
  assert.equal(api.state(a).match.suspended,false);
  assert.equal(api.state(b).match.id,id);
  bf.un();skip(1_701);skip(15_001);
  assert.equal(api.state(a).match.reason,'disconnected');
  sessions.delete(a.sessionId);api.recheck();assert.equal(af.closed,true);
  const newFeed=feed(b);pair.delete(b.userId);api.recheck();
  assert.equal(newFeed.closed,true);
  assert.deepEqual(newFeed.updates.at(-1).match,null);
});

test('real HTTP paired streams and input are scoped to synthetic cookies; unlink and logout close feeds',async t=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'couple-arcade-http-'));
  let app,store;
  const oldPort=process.env.COUPLE_PORT;
  t.after(async()=>{
    if(app?.server.listening){app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));}
    store?.closeFixture();
    fs.rmSync(temp,{recursive:true,force:true});
    if(oldPort===undefined)delete process.env.COUPLE_PORT;else process.env.COUPLE_PORT=oldPort;
  });
  copyServer(temp);
  fs.mkdirSync(path.join(temp,'public'));fs.copyFileSync(gameSource,path.join(temp,'public','arcade-engine.js'));
  fs.appendFileSync(path.join(temp,'database.js'),'\nmodule.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();}; module.exports.fixtureDB=db;\n');
  fs.appendFileSync(path.join(temp,'server.js'),'\nmodule.exports={server,seed:(id,userId)=>sessions.set(id,{userId,expires:Date.now()+60000})};\n');
  process.env.COUPLE_PORT='0';
  app=require(path.join(temp,'server.js'));store=require(path.join(temp,'database.js'));
  for(const [sid,gender] of [['a','female'],['b','male'],['c','female'],['d','male']]){
    store.addUser({id:sid,username:'fixture-'+sid,displayName:sid,role:'user',active:true,salt:'fixture',hash:'unused'});
    store.fixtureDB.prepare('UPDATE users SET gender=? WHERE id=?').run(gender,sid);
    app.seed(sid,sid);
  }
  store.fixtureDB.prepare('INSERT INTO pairs(id,a,b) VALUES(?,?,?),(?,?,?)').run('pair-ab','a','b','pair-cd','c','d');
  if(!app.server.listening)await once(app.server,'listening');
  const origin='http://127.0.0.1:'+app.server.address().port;
  const request=async(suffix,user,body,headers={})=>fetch(origin+suffix,{method:body?'POST':'GET',
    headers:{...await copyServer.headers(origin,user),...(user?{cookie:'couple_session='+user}:{}),...(body?{'content-type':'application/json'}:{}),...headers},
    ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(7000)});
  const url='/api/arcade/';
  async function open(user){
    const stream=await request(url+'events',user,null,{accept:'text/event-stream'});
    assert.equal(stream.status,200);assert.equal(stream.headers.get('cache-control'),'private, no-store');
    const reader=stream.body.getReader();const decoder=new TextDecoder();let buffer='';
    return {
      async next(){
        for(;;){
          const end=buffer.indexOf('\n\n');
          if(end>=0){const piece=buffer.slice(0,end);buffer=buffer.slice(end+2);if(piece.startsWith('event: state'))return JSON.parse(piece.split('data: ')[1]);continue;}
          const chunk=await reader.read();
          if(chunk.done)return null;
          buffer+=decoder.decode(chunk.value,{stream:true});
        }
      },
    };
  }
  assert.equal((await request(url+'state')).status,401);
  assert.equal((await request(url+'events','a',null,{accept:'text/event-stream',origin:'https://example.invalid'})).status,403);
  const a=await open('a'),b=await open('b');
  assert.equal((await a.next()).invite,null);assert.equal((await b.next()).invite,null);
  const sent=await (await request(url+'invite','a',{})).json();
  assert.equal((await a.next()).invite.direction,'outgoing');
  assert.equal((await b.next()).invite.direction,'incoming');
  assert.equal((await request(url+'accept','c',{id:sent.invite.id})).status,409);
  const accepted=await (await request(url+'accept','b',{id:sent.invite.id})).json();
  const duel=accepted.match.id;
  assert.equal((await a.next()).match.id,duel);assert.equal((await b.next()).match.id,duel);
  assert.equal((await request(url+'input','a',{id:duel,seq:1,controls:{right:true}})).status,200);
  assert.equal((await request('/api/together','a',{action:'unlink',pair:'pair-ab'})).status,200);
  async function closed(g){for(let i=0;i<15;i++){const state=await g.next();if(!state)return true;}return false;}
  assert.equal(await closed(a),true);assert.equal(await closed(b),true);
  const c=await open('c');assert.equal((await c.next()).eligible,true);
  assert.equal((await request('/api/logout','c',{})).status,200);
  assert.equal(await c.next(),null);
});
