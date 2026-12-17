'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {once}=require('node:events');
const {createMatchThree,findRuns,hasMove,resolve}=require('../match-three');
const createBoardStore=require('../match-three-leaderboard');
const copyServer=require('../tools/test-server-sources.cjs');

const tile=(kind,special=null)=>({kind,special});
const base=()=>Array.from({length:64},(_,i)=>tile((i%8+2*Math.floor(i/8))%6));
function run(board,patch={}){return {board,obstacles:Array(64).fill(0),score:0,rng:83044,revision:0,status:'playing',...patch};}
function pairs(){return Array.from({length:64},(_,i)=>[i%8!==7?[i,i+1]:null,i<56?[i,i+8]:null]).flat().filter(Boolean);}
function matchingMove(board,obstacles){
  for(const [i,j] of pairs()){
    const result=resolve(run(board,obstacles?{obstacles}:{}),i,j);
    if(result)return [i,j];
  }
  throw new Error('no playable swap');
}
const input=(g,[from,to])=>({id:g.id,revision:g.revision,from,to});

function memoryStore(){
  const state=new Map(),settled=[];
  return {
    state,settled,load:id=>state.get(id),save:(id,run)=>state.set(id,run),
    settle(id,run){const finished={...run,status:'finished'};state.set(id,finished);settled.push(finished);return finished;},
  };
}
test('new boards have no pre-matches, a valid move, obstacles and deterministic seed output',()=>{
  for(let seed=1;seed<=120;seed++){
    const a=createMatchThree(memoryStore(),{seed:()=>seed,now:()=>5}).start('fixture',{duration:3}).game;
    const b=createMatchThree(memoryStore(),{seed:()=>seed,now:()=>5}).start('fixture',{duration:10}).game;
    assert.equal(a.board.length,64);
    assert.deepEqual(a.board,b.board);
    assert.equal(findRuns(a.board).length,0);
    assert.equal(hasMove(a.board,a.obstacles),true);
    assert.ok(a.board.every(t=>Number.isInteger(t.kind)&&t.kind>=0&&t.kind<=5&&!t.special));
    assert.equal(a.endsAt-5,180_000);
    assert.equal(b.endsAt-5,600_000);
    assert.equal(a.obstacles.filter(n=>n===2).length,4);
    assert.equal(a.obstacles.filter(n=>n===1).length,4);
    assert.deepEqual(a.obstacles,b.obstacles);
    assert.equal(a.rng,undefined);
  }
});
test('timed round validates swaps, checks deadline exactly, resumes and finishes only once',()=>{
  let now=10;
  const store=memoryStore(), init=()=>createMatchThree(store,{now:()=>now,seed:()=>1703});
  let api=init();
  for(const duration of ['3',1,4,null,0,300])assert.throws(()=>api.start('a',{duration}),{status:400});
  let g=api.start('a',{duration:3}).game;
  assert.deepEqual(api.start('a',{duration:10}),{game:g,resumed:true});
  assert.deepEqual(api.finish('a',{id:g.id}),{game:g,finished:false});
  const bad=pairs().find(([a,b])=>!resolve(run(g.board),a,b));
  const invalid=api.move('a',input(g,bad));
  assert.equal(invalid.accepted,false);assert.deepEqual(invalid.game,g);
  const frozenPairs=pairs().filter(([i,j])=>g.obstacles[i]||g.obstacles[j]);
  for(const edge of [frozenPairs[0],frozenPairs[0].slice().reverse()]){
    const blocked=api.move('a',input(g,edge));
    assert.deepEqual(blocked,{accepted:false,reason:'frozen',game:g,swap:null,steps:[]});
  }
  const good=matchingMove(g.board,g.obstacles), seed=input(g,good);
  assert.throws(()=>api.move('b',seed),{status:409});
  assert.throws(()=>api.move('a',{...seed,score:999999999}),{status:400});
  assert.throws(()=>api.move('a',{...seed,from:7,to:8}),{status:400});
  const moved=api.move('a',seed);
  assert.equal(moved.accepted,true);assert.equal(moved.game.revision,1);
  assert.ok(moved.game.score>0);assert.ok(moved.steps.length);
  assert.equal(findRuns(moved.game.board).length,0);
  assert.throws(()=>api.move('a',seed),{status:409});
  g=moved.game;
  now=g.endsAt-1;api=init();
  assert.equal(api.current('a').game.revision,1);
  assert.equal(api.finish('a',{id:g.id}).finished,false);
  now++;
  const expired=api.move('a',input(g,matchingMove(g.board,g.obstacles)));
  assert.equal(expired.game.status,'finished');assert.equal(expired.accepted,false);
  assert.equal(expired.game.score,g.score);
  assert.equal(api.finish('a',{id:g.id}).finished,true);
  assert.equal(store.settled.length,1);
});
test('four and five in a row and intersections produce specials; rainbow+rainbow clears the grid',()=>{
  let board=base();
  for(const i of [0,1,3,10])board[i]=tile(2);board[2]=tile(1);
  let m=resolve(run(board),10,2);
  assert.ok(m.steps[0].board.some(t=>t.special==='row'));
  board=base();
  for(const i of [0,1,3,4,10])board[i]=tile(2);board[2]=tile(1);
  m=resolve(run(board),10,2);
  assert.ok(m.steps[0].board.some(t=>t.special==='rainbow'));
  board=base();
  for(const i of [19,25,26,28,35])board[i]=tile(5);board[27]=tile(0);
  m=resolve(run(board),28,27);
  assert.ok(m.steps[0].board.some(t=>t.special==='bomb'));
  board=base();board[0]=tile(2,'rainbow');board[1]=tile(1,'rainbow');
  m=resolve(run(board,{movesLeft:1}),0,1);
  assert.equal(m.steps[0].cleared.length,64);
  assert.equal(m.state.status,'playing');
});
test('each timed duration archives its own best; due runs settle offline and old scores are retained',t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'couple-match-storage-')), file=path.join(folder,'scores.db');
  let db=new DatabaseSync(file);
  t.after(()=>{if(db.isOpen)db.close();fs.rmSync(folder,{recursive:true,force:true});});
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY,display_name TEXT,active INTEGER); INSERT INTO users VALUES('a','Alpha',1),('b','Beta',1),('c','Retired',0); CREATE TABLE match_three_scores(score INTEGER); INSERT INTO match_three_scores VALUES(1234)");
  const store=createBoardStore(db);
  const put=(person,duration,score,endsAt)=>store.save(person,{...run(base()),duration,score,endsAt});
  put('a',3,800,100);store.settleExpired(99);assert.deepEqual(store.read(3),[]);
  store.settleExpired(100);
  put('a',3,79,200);store.settleExpired(200);
  put('a',5,950,300);store.settleExpired(300);
  put('b',3,800,400);
  put('c',3,950,500);
  db.close();db=new DatabaseSync(file);db.exec('PRAGMA foreign_keys=ON;');
  const data=createBoardStore(db);
  assert.equal(data.load('b').score,800);
  data.settleExpired(500);data.settleExpired(501);
  assert.deepEqual(data.read(3),[
    {displayName:'Alpha',score:800,duration:3,achievedAt:new Date(100).toISOString()},
    {displayName:'Beta',score:800,duration:3,achievedAt:new Date(400).toISOString()}
  ]);
  assert.equal(data.read(5)[0].score,950);
  assert.deepEqual(data.read(10),[]);
  assert.equal(db.prepare('SELECT score FROM match_three_scores').get().score,1234);
  db.prepare("DELETE FROM users WHERE id='a'").run();
  assert.equal(data.read(5).length,0);
});
test('transition drops round-trip accurately; rainbow color, rows and columns clear whole targets',()=>{
  const cases=[['row',i=>Math.floor(i/8)===0],['column',i=>i%8===1],['rainbow',(_i,t)=>t.kind===1]];
  for(const [power,shouldClear] of cases){
    const board=base();
    board[0]=tile(2,power);board[1]=tile(1,power==='rainbow'?null:'bomb');
    const obstacles=Array(64).fill(1);obstacles[0]=obstacles[1]=0;
    const swap=power==='row'?[0,1]:[1,0];
    const m=resolve(run(board,{obstacles}),...swap), step=m.steps[0];
    const swapped=board.slice();[swapped[0],swapped[1]]=[swapped[1],swapped[0]];
    for(let i=0;i<64;i++)if(shouldClear(i,swapped[i]))assert.ok(step.cleared.includes(i));
    assert.ok(step.obstacleHits.length);
    assert.equal(new Set(step.obstacleHits.map(h=>h.index)).size,step.obstacleHits.length);
    assert.ok(step.obstacleHits.every(h=>h.remaining===0));
    for(const i of step.cleared)swapped[i]=null;
    for(const {index,tile} of step.created)swapped[index]=tile;
    const rebuilt=swapped.slice();
    for(const {from,to,tile} of step.drops){
      if(from!==null)assert.deepEqual(swapped[from],tile);
      rebuilt[to]=tile;
    }
    assert.deepEqual(rebuilt,step.board);
  }
});
test('remaining ice anchors the original tile during direct hit and column drops; thawed pieces can swap',()=>{
  const board=base();board[0]=tile(0,'rainbow');board[1]=tile(1);
  const obstacles=Array(64).fill(0);
  const at=25; // kind 1, aligned below column 1
  assert.equal(board[at].kind,1);
  obstacles[at]=2;
  const first=resolve(run(board,{obstacles}),0,1).steps[0];
  assert.ok(first.obstacleHits.some(h=>h.index===at&&h.remaining===1));
  assert.equal(first.cleared.includes(at),false);
  assert.deepEqual(first.board[at],board[at]);
  assert.ok(first.drops.every(d=>d.from!==at&&d.to!==at));
  assert.ok(first.drops.every(d=>d.from===null||d.from%8!==at%8||(d.from<at&&d.to<at)||(d.from>at&&d.to>at)));
  obstacles[at]=1;
  const thawed=resolve(run(board,{obstacles}),0,1).steps[0];
  assert.ok(thawed.obstacleHits.some(h=>h.index===at&&h.remaining===0));
  assert.equal(thawed.cleared.includes(at),true);
});
test('move detection excludes an iced-only action even when a special would otherwise swap',()=>{
  const board=base();board[9]=tile(4,'rainbow');
  assert.equal(hasMove(board),true);
  const obstacles=Array(64).fill(0);obstacles[9]=2;
  assert.equal(hasMove(board,obstacles),false);
  assert.equal(resolve(run(board,{obstacles}),9,10),null);
  assert.equal(resolve(run(board,{obstacles}),10,9),null);
});
test('a saved formerly valid iced-only position reshuffles once, preserves anchor and becomes playable',()=>{
  const board=base();board[9]=tile(4,'rainbow');
  const obstacles=Array(64).fill(0);obstacles[9]=2;
  const store=memoryStore();store.save('fixture',run(board,{obstacles,endsAt:500,duration:3}));
  const api=createMatchThree(store,{now:()=>1});
  const {game}=api.current('fixture');
  assert.equal(game.revision,1);assert.equal(game.obstacles[9],2);
  assert.deepEqual(game.board[9],board[9]);
  assert.equal(findRuns(game.board).length,0);
  assert.equal(hasMove(game.board,game.obstacles),true);
  assert.equal(api.current('fixture').game.revision,1);
});
test('actual loopback handler protects game JSON, rejects forgery and records a terminal fixture score',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'couple-match-http-'));
  let store,app;
  const debugPort=process.env.COUPLE_PORT;
  t.after(async()=>{
    if(app?.server.listening)await new Promise(resolve=>app.server.close(resolve));
    store?.closeFixture();fs.rmSync(dir,{recursive:true,force:true});
    if(debugPort===undefined)delete process.env.COUPLE_PORT;else process.env.COUPLE_PORT=debugPort;
  });
  copyServer(dir);
  fs.appendFileSync(path.join(dir,'database.js'),'\nmodule.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();};\n');
  const fixturePath=path.join(dir,'server.js'), fixtureText=fs.readFileSync(fixturePath,'utf8');
  fs.writeFileSync(fixturePath,fixtureText.replace("createMatchThree(store.matchThreeLeaderboard)","createMatchThree(store.matchThreeLeaderboard,{now:()=>fixtureTime,seed:()=>229})"));
  fs.appendFileSync(path.join(dir,'server.js'),'\nlet fixtureTime=Date.now();module.exports={server,setTime:t=>{fixtureTime=t;},seed:(id,userId)=>sessions.set(id,{userId,expires:Date.now()+60000})};\n');
  process.env.COUPLE_PORT='0';
  app=require(path.join(dir,'server.js'));
  store=require(path.join(dir,'database.js'));
  const suffix='/api/match-three/';
  for(const [id,displayName] of [['a','Fixture A'],['b','Fixture B']]){
    store.addUser({id,username:'fixture-'+id,displayName,role:'user',active:true,salt:'fixture',hash:'unused'});
    app.seed('session-'+id,id);
  }
  if(!app.server.listening)await once(app.server,'listening');
  const origin='http://127.0.0.1:'+app.server.address().port;
  async function request(action,{body,user,headers={}}={}){
    const res=await fetch(origin+suffix+action,{method:body?'POST':'GET',
      headers:{...user?{cookie:'couple_session=session-'+user}:{},...body?{'content-type':'application/json'}:{},...headers},
      body:body?JSON.stringify(body):undefined});
    assert.equal(res.headers.get('cache-control'),'no-store');
    return {status:res.status,body:await res.json()};
  }
  assert.equal((await request('leaderboard')).status,401);
  assert.equal((await request('start',{body:{duration:3}})).status,401);
  assert.equal((await request('start',{body:{duration:3},user:'a',headers:{'sec-fetch-site':'cross-site'}})).status,403);
  assert.equal((await request('start',{body:{duration:3},user:'a',headers:{'content-type':'text/plain'}})).status,415);
  let {body:{game}}=await request('start',{body:{duration:3},user:'a',headers:{origin}});
  const attack=input(game,matchingMove(game.board,game.obstacles));
  assert.equal((await request('move',{body:{...attack,score:1000000},user:'a'})).status,400);
  assert.equal((await request('move',{body:attack,user:'b'})).status,409);
  assert.equal((await request('leaderboard?duration=4',{user:'b'})).status,400);
  assert.equal((await request('leaderboard?duration=3&duration=5',{user:'b'})).status,400);
  assert.deepEqual((await request('leaderboard?duration=3',{user:'b'})).body,{duration:3,rows:[]});
  const played=await request('move',{body:attack,user:'a'});
  assert.equal(played.status,200);
  game=played.body.game;
  assert.ok(game.score>0);
  assert.equal((await request('finish',{body:{id:game.id},user:'a'})).body.finished,false);
  assert.equal((await request('current',{user:'a'})).body.game.id,game.id);
  app.setTime(game.endsAt);
  const result=await request('leaderboard?duration=3',{user:'b'});
  assert.equal(result.status,200);
  assert.equal(result.body.rows.length,1);
  assert.equal(result.body.rows[0].displayName,'Fixture A');
  assert.equal(result.body.rows[0].score,game.score);
  assert.deepEqual(Object.keys(result.body.rows[0]).sort(),['achievedAt','displayName','duration','score']);
  assert.equal((await request('finish',{body:{id:game.id},user:'a'})).body.finished,true);
  assert.equal((await request('move',{body:attack,user:'a'})).body.game.status,'finished');
  assert.deepEqual((await request('leaderboard?duration=5',{user:'b'})).body,{duration:5,rows:[]});
});
