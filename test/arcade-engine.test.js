'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const engine=import('../public/arcade-engine.js');
const dt=1/60;
function ticks(e,n,first={},second={}){
  let state;const events=[];
  for(let i=0;i<n;i++){state=e.step(dt,[first,second]);events.push(...state.events);}
  return {...state,events};
}
function ready(e){return ticks(e,102);}
function close(e){return ticks(e,42,{right:true},{left:true});}

test('fixed timestep returns isolated snapshots and precise timeout draws across best of three',async()=>{
  const {createArcade}=await engine;
  const e=createArcade({mode:'local',seed:19});
  assert.equal(e.state().phase,'ready');
  const initial=ready(e);
  assert.equal(initial.phase,'fight');
  initial.fighters[0].hp=1;
  assert.equal(e.state().fighters[0].hp,100);
  for(let n=1;n<=3;n++){
    const before=ticks(e,3599);
    assert.equal(before.round,n);assert.equal(before.timeLeft,dt);
    const ended=ticks(e,1);
    assert.equal(ended.timeLeft,0);assert.equal(ended.roundWinner,null);
    assert.deepEqual(ended.wins,[0,0]);assert.equal(ended.result,'draw');
    assert.equal(ended.phase,n===3?'matchEnd':'roundEnd');
    assert.ok(ended.fighters.every(f=>f.outcome==='draw'&&f.pose==='draw'));
    if(n<3){assert.equal(ticks(e,138).phase,'ready');ready(e);}
  }
  assert.equal(e.state().winner,null);
  assert.equal(e.reset().round,1);
});

test('walking collides, jumping has natural ascent/landing, and held attack is not an autofire',async()=>{
  const {createArcade}=await engine;
  const e=createArcade({mode:'local',seed:9});ready(e);
  const walking=close(e);
  assert.ok(walking.fighters[1].x-walking.fighters[0].x>=72-1e-6);
  const jumping=ticks(e,14,{jump:true});
  assert.ok(jumping.fighters[0].y>90);
  const landed=ticks(e,55);
  assert.equal(landed.fighters[0].y,0);
  const attacked=ticks(e,90,{light:true},{guard:true});
  assert.equal(attacked.events.filter(v=>v.type==='attack').length,1);
  assert.ok(attacked.events.some(v=>v.type==='block'));
  assert.equal(attacked.fighters[1].hp,98);
  assert.ok(attacked.fighters[0].energy>30);
});

test('subframe press-release is preserved, special spends charge, and hits cannot be counted twice',async()=>{
  const {createArcade}=await engine;
  const e=createArcade({mode:'local',seed:1});ready(e);close(e);
  e.step(dt/4,[{light:true},{}]);e.step(dt/4,[{light:false},{}]);
  const buffered=e.step(dt/2,[{},{}]);
  assert.equal(buffered.fighters[0].action,'light');
  const first=ticks(e,23);
  assert.deepEqual(first.events.filter(v=>v.type==='hit').map(v=>v.damage),[8]);
  close(e);
  const second=ticks(e,46,{heavy:true});
  assert.equal(second.events.filter(v=>v.type==='hit').length,1);
  assert.ok(second.fighters[0].energy>=55);
  close(e);
  const charged=ticks(e,1,{special:true});
  assert.equal(charged.fighters[0].energy,3);
  const special=ticks(e,60);
  assert.deepEqual(special.events.filter(v=>v.type==='hit').map(v=>v.damage),[25]);
});

test('simultaneous hits trade, and two KO wins end the match without a third round',async()=>{
  const {createArcade}=await engine;
  const e=createArcade({mode:'local',seed:229});ready(e);close(e);
  const trade=ticks(e,8,{light:true},{light:true});
  assert.deepEqual(trade.events.filter(v=>v.type==='hit').map(v=>v.attacker),[0,1]);
  assert.deepEqual(trade.fighters.map(v=>v.hp),[92,92]);
  function win(){
    for(let n=0;n<8&&e.state().phase==='fight';n++){
      close(e);ticks(e,43,{heavy:true});
    }
    return e.state();
  }
  const r1=win();
  assert.equal(r1.phase,'roundEnd');assert.equal(r1.result,'ko');
  assert.deepEqual(r1.wins,[1,0]);
  ticks(e,138);ready(e);
  const r2=win();
  assert.equal(r2.phase,'matchEnd');assert.equal(r2.winner,0);assert.equal(r2.round,2);
  assert.deepEqual(r2.fighters.map(f=>[f.pose,f.outcome]),[['victory','victory'],['ko','defeat']]);
});

test('same seed and elapsed fixed time produce same fair CPU sequence across frame rates',async()=>{
  const {createArcade}=await engine;
  const a=createArcade({mode:'cpu',seed:7}),b=createArcade({mode:'cpu',seed:7});
  const eventTypes=[];
  for(let n=0;n<360;n++)eventTypes.push(...a.step(1/60,[{},{}]).events.map(v=>v.type));
  for(let n=0;n<180;n++)b.step(1/30,[{},{}]);
  const squash=({events,...state})=>state;
  assert.deepEqual(squash(a.state()),squash(b.state()));
  assert.ok(eventTypes.includes('hit'));
  assert.ok(a.state().fighters[0].hp<100);
});
test('directions turn fighters, punches miss behind and pass over crouch, kicks still connect',async()=>{
  const {createArcade}=await engine;
  const e=createArcade({mode:'local',seed:31});ready(e);close(e);
  const turned=ticks(e,1,{left:true});
  assert.equal(turned.fighters[0].pose,'walk');
  assert.equal(turned.fighters[0].facing,-1);
  assert.ok(turned.fighters[0].vx<0);
  assert.ok(!ticks(e,25,{punch:true}).events.some(v=>v.type==='hit'));
  close(e);
  const low=ticks(e,1,{punch:true},{crouch:true});
  assert.equal(low.fighters[0].pose,'punch');
  assert.equal(low.fighters[0].actionPhase,'startup');
  assert.equal(low.fighters[0].actionFrame,0);
  assert.equal(low.fighters[1].pose,'crouch');
  const startup=ticks(e,6,{},{crouch:true});
  assert.equal(startup.fighters[0].actionPhase,'active');
  assert.equal(startup.fighters[0].actionFrame,6);
  assert.ok(!startup.events.some(v=>v.type==='hit'));
  assert.ok(!ticks(e,23,{},{crouch:true}).events.some(v=>v.type==='hit'));
  const kicking=ticks(e,1,{kick:true},{crouch:true});
  assert.equal(kicking.fighters[0].pose,'kick');
  assert.equal(kicking.fighters[0].actionPhase,'startup');
  const kick=ticks(e,13,{},{crouch:true});
  assert.equal(kick.fighters[0].actionPhase,'active');
  assert.deepEqual(kick.events.filter(v=>v.type==='hit').map(v=>v.damage),[15]);
});

test('kiss emits once for held input and has identical combat position, energy and damage to idle',async()=>{
  const {createArcade}=await engine;
  const a=createArcade({mode:'local',seed:31}),b=createArcade({mode:'local',seed:31});
  ready(a);ready(b);close(a);close(b);
  const start=ticks(a,1,{kiss:true});ticks(b,1);
  assert.deepEqual([start.fighters[0].pose,start.fighters[0].actionPhase],['kiss','startup']);
  const burst=ticks(a,7,{kiss:true});ticks(b,7);
  const particle=burst.events.find(v=>v.type==='kiss');
  assert.equal(particle.attacker,0);assert.equal(particle.tick,burst.tick);
  assert.equal(burst.fighters[0].actionPhase,'active');
  const later=ticks(a,60,{kiss:true});ticks(b,60);
  assert.equal(later.events.length,0);
  assert.equal(later.fighters[0].pose,'stand');
  const gameplay=f=>[f.x,f.y,f.vx,f.vy,f.facing,f.hp,f.energy,f.stun];
  assert.deepEqual(later.fighters.map(gameplay),b.state().fighters.map(gameplay));
  assert.equal(later.timeLeft,b.state().timeLeft);
});

