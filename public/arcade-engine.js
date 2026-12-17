// Pure fixed-step engine: no DOM, timers, global input, network, or persistence.
export const ARENA_WIDTH=960;
export const TICK_RATE=60;
const DT=1/TICK_RATE, GROUND=0, GRAVITY=1740, LAUNCH=650, EDGE=50, BODY=72;
const ROUND_SECONDS=60, READY_TICKS=102, OVER_TICKS=138, MAX_HP=100, MAX_ENERGY=100;
const INPUTS=['left','right','jump','crouch','guard','light','heavy','special','kiss'];
const EDGES=['jump','light','heavy','special','kiss'];
const ALIASES={light:'punch',heavy:'kick',guard:'block'};
const KISS={start:7,active:1,recover:18};
const POSES={idle:'stand',light:'punch',heavy:'kick',guard:'block'};
const MOVES={
  light:{start:6,active:4,recover:12,damage:8,stun:12,block:7,range:132,low:81,high:124,push:130,cost:0,gain:12,lunge:24},
  heavy:{start:13,active:5,recover:20,damage:15,stun:19,block:11,range:154,low:37,high:116,push:218,cost:0,gain:16,lunge:38},
  special:{start:18,active:8,recover:26,damage:25,stun:25,block:14,range:244,low:25,high:158,push:290,cost:55,gain:0,lunge:52},
};
const length=m=>m.start+m.active+m.recover;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const controls=value=>Object.fromEntries(INPUTS.map(k=>[k,(value?.[k]===true || (ALIASES[k]!==undefined&&value?.[ALIASES[k]]===true))]));
const fighter=(id)=>({x:id===0?304:656,y:GROUND,vx:0,vy:0,facing:id===0?1:-1,hp:MAX_HP,energy:30,
  action:'idle',actionProgress:0,actionFrame:0,attack:null,kiss:null,stun:0,guard:false,crouch:false,buffer:null});
const seedOf=(seed)=>Number.isFinite(seed)?(seed>>>0)||1:((Date.now()>>>0)||1);

export function createArcade(options={}){
  let mode,phase,phaseTicks,remaining,round,wins,winner,roundWinner,result,fighters,rng,storedSeed;
  let elapsed=0, ticks=0, held=[controls(),controls()], queued=[{},{}], cpu={},events=[];
  const record=(event)=>events.push({...event,tick:ticks});
  function random(){
    rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return (rng>>>0)/4294967296;
  }
  function stage(name,ticks=0){
    phase=name;phaseTicks=ticks;record({type:'phase',phase:name,round,winner,roundWinner,result});
  }
  function ready(){
    remaining=ROUND_SECONDS*TICK_RATE;
    fighters=[fighter(0),fighter(1)];
    roundWinner=null;result=null;
    cpu={delay:14,hold:0,back:0};
    queued=[{},{}];
    stage('ready',READY_TICKS);
  }
  function reset(next={}){
    mode=next.mode==='local'?'local':next.mode==='cpu'?'cpu':mode||'cpu';
    storedSeed=next.seed===undefined?(storedSeed??seedOf(options.seed)):seedOf(next.seed);
    rng=storedSeed;
    elapsed=0;ticks=0;held=[controls(),controls()];queued=[{},{}];events=[];
    round=1;wins=[0,0];winner=null;ready();
    return snapshot();
  }
  function snapshot(){
    return {
      mode,phase,tick:ticks,phaseTime:phaseTicks/TICK_RATE,timeLeft:remaining/TICK_RATE,
      round,wins:wins.slice(),winner,roundWinner,result,
      fighters:fighters.map((f,i)=>{
        const {x,y,vx,vy,facing,hp,energy,action,actionProgress,actionFrame,stun,crouch}=f;
        const terminal=phase==='matchEnd'||phase==='roundEnd';
        const won=phase==='matchEnd'?winner:roundWinner;
        const outcome=!terminal?null:won===null?'draw':won===i?'victory':'defeat';
        const move=f.attack?MOVES[f.attack.name]:f.kiss?KISS:null;
        const age=f.attack?.age??f.kiss?.age??0;
        const pose=action==='ko'?'ko':outcome||POSES[action]||action;
        const actionPhase=terminal||!move?pose:age<move.start?'startup':age<move.start+move.active?'active':'recovery';
        return {x,y,vx,vy,facing,hp,energy,action,actionProgress,actionFrame,actionPhase,pose,outcome,crouch,stun:stun/TICK_RATE};
      }),
      events:events.map(event=>({...event})),
    };
  }
  function cpuInput(){
    const me=fighters[1], other=fighters[0], dir=other.x>=me.x?1:-1;
    const gap=Math.abs(other.x-me.x), input={};
    const walk=d=>input[d===1?'right':'left']=true;
    if(cpu.hold>0){cpu.hold--;input.guard=true;}
    if(cpu.back>0){cpu.back--;walk(-dir);}
    if(--cpu.delay<=0){
      cpu.delay=10+Math.floor(random()*14);
      if(other.attack&&gap<180&&random()<0.66&&me.y===0){
        cpu.hold=12+Math.floor(random()*16);input.guard=true;
      }else if(gap<236&&me.energy>=MOVES.special.cost&&random()<0.30){
        input.special=true;
      }else if(gap<151&&other.y<120){
        const decision=random();
        if(decision<0.37)input.light=true;
        else if(decision<0.68)input.heavy=true;
        else if(decision<0.79)input.jump=true;
        else {cpu.back=10;walk(-dir);}
      }else if(gap>235&&other.attack&&random()<0.12)input.jump=true;
    }
    if(!input.guard&&!cpu.back&&gap>108)walk(dir);
    return input;
  }
  function changeEnergy(f,amount){f.energy=clamp(f.energy+amount,0,MAX_ENERGY);}
  function beginAttack(f,i,name){
    const m=MOVES[name];
    if(f.energy<m.cost)return false;
    changeEnergy(f,-m.cost);
    f.attack={name,age:0,spent:false};
    f.guard=false;f.buffer=null;
    record({type:'attack',attacker:i,move:name,x:f.x,y:f.y});
    return true;
  }
  function moveFighter(f,i,input){
    const opponent=fighters[1-i];
    const d=Number(!!input.right)-Number(!!input.left),grounded=f.y===GROUND;
    if(!f.attack&&!f.stun&&(d || (mode==='cpu'&&i===1&&Math.abs(f.x-opponent.x)>8))){
      f.facing=mode==='cpu'&&i===1?(f.x<opponent.x?1:-1):d;
    }
    const button=input.special&&f.energy>=MOVES.special.cost?'special':input.heavy?'heavy':input.light?'light':null;
    if(button)f.buffer={name:button,life:7};
    if(f.buffer&&--f.buffer.life<0)f.buffer=null;
    if(f.stun>0)f.stun--;
    if(f.attack&&++f.attack.age>=length(MOVES[f.attack.name]))f.attack=null;
    if(!f.attack&&f.stun===0&&f.buffer)beginAttack(f,i,f.buffer.name);
    f.guard=!!input.guard&&grounded&&!f.attack&&f.stun===0;
    f.crouch=!!input.crouch&&grounded&&!f.attack&&!f.stun;
    if(input.jump&&grounded&&!f.guard&&!f.attack&&!f.stun&&!f.crouch){f.y=0.01;f.vy=LAUNCH;}
    if(f.kiss&&++f.kiss.age>=length(KISS))f.kiss=null;
    if(f.kiss&&(f.attack||f.stun||f.guard||f.crouch||d||f.y>0))f.kiss=null;
    if(input.kiss&&!f.kiss&&!f.attack&&!f.stun&&!f.guard&&!f.crouch&&!d&&f.y===0)f.kiss={age:0};
    if(f.kiss?.age===KISS.start)record({type:'kiss',attacker:i,move:'kiss',direction:f.facing,x:f.x,y:f.y+98});
    if(f.stun)f.vx*=0.93;
    else if(f.attack){
      const m=MOVES[f.attack.name];
      f.vx=f.attack.age>=m.start-3&&f.attack.age<m.start+m.active?f.facing*m.lunge:0;
    }else if(f.guard)f.vx=d*75;
    else if(f.crouch)f.vx=d*70;
    else f.vx=d*(f.y>0?185:265);
    f.x=clamp(f.x+f.vx*DT,EDGE,ARENA_WIDTH-EDGE);
    if(f.y>0||f.vy>0){
      f.vy-=GRAVITY*DT;
      f.y+=f.vy*DT;
      if(f.y<=0){f.y=0;f.vy=0;}
    }
  }
  function collide(){
    const [a,b]=fighters;
    const dx=b.x-a.x;
    if(Math.abs(a.y-b.y)>75||Math.abs(dx)>=BODY)return;
    const sign=dx===0?(a.facing===1?1:-1):Math.sign(dx);
    const half=(BODY-Math.abs(dx))/2;
    a.x=clamp(a.x-sign*half,EDGE,ARENA_WIDTH-EDGE);
    b.x=clamp(b.x+sign*half,EDGE,ARENA_WIDTH-EDGE);
    const extra=BODY-Math.abs(b.x-a.x);
    if(extra>0){
      if(a.x===EDGE||a.x===ARENA_WIDTH-EDGE)b.x=clamp(b.x+sign*extra,EDGE,ARENA_WIDTH-EDGE);
      else a.x=clamp(a.x-sign*extra,EDGE,ARENA_WIDTH-EDGE);
    }
  }
  function attack(i){
    const a=fighters[i], b=fighters[1-i], atk=a.attack;
    if(!atk||atk.spent)return null;
    const m=MOVES[atk.name], dx=(b.x-a.x)*a.facing;
    const hurtLow=b.y+12,hurtHigh=b.y+(b.crouch?66:125);
    if(atk.age<m.start||atk.age>=m.start+m.active||dx<0||dx>m.range||a.y+m.high<hurtLow||a.y+m.low>hurtHigh)return null;
    atk.spent=true;
    const guarded=b.guard && (a.x-b.x)*b.facing>=0;
    return {i,move:atk.name,guarded,damage:guarded?Math.ceil(m.damage*0.2):m.damage,
      stun:guarded?m.block:m.stun,push:m.push*(guarded?0.65:1),direction:a.facing,gain:m.gain};
  }
  function impact(hit){
    const {i,move,guarded,damage,stun,push,direction,gain}=hit;
    const a=fighters[i], b=fighters[1-i];
    b.hp=Math.max(0,b.hp-damage);
    b.stun=Math.max(b.stun,stun);
    b.kiss=null;b.crouch=false;
    if(!guarded){b.attack=null;b.buffer=null;}
    b.vx=direction*push;
    changeEnergy(a,guarded?Math.ceil(gain/2):gain);
    changeEnergy(b,guarded?7:10);
    record({type:guarded?'block':'hit',attacker:i,defender:1-i,move,damage,x:(a.x+b.x)/2,y:(a.y+b.y)/2+78});
  }
  function projectActions(){
    for(const f of fighters){
      const before=f.action;
      if(!f.hp)f.action='ko';
      else if(f.stun&&!f.guard)f.action='hit';
      else if(f.attack)f.action=f.attack.name;
      else if(f.guard)f.action='guard';
      else if(f.y>0)f.action='jump';
      else if(f.crouch)f.action='crouch';
      else if(f.kiss)f.action='kiss';
      else f.action=Math.abs(f.vx)>1?'walk':'idle';
      const age=f.attack?.age??f.kiss?.age;
      f.actionFrame=age??(before===f.action?f.actionFrame+1:0);
      f.actionProgress=f.attack?clamp(f.attack.age/length(MOVES[f.attack.name]),0,1):f.kiss?f.kiss.age/length(KISS):0;
    }
  }
  function endRound(reason){
    const [a,b]=fighters;
    roundWinner=a.hp===b.hp?null:a.hp>b.hp?0:1;
    if(roundWinner!==null)wins[roundWinner]++;
    result=roundWinner===null?'draw':reason;
    if(wins.some(n=>n===2)||round===3){
      winner=wins[0]===wins[1]?null:wins[0]>wins[1]?0:1;
      stage('matchEnd');return;
    }
    stage('roundEnd',OVER_TICKS);
  }
  function tick(input){
    if(phase==='matchEnd')return;
    ticks++;
    if(phase==='ready'){
      if(--phaseTicks<=0)stage('fight');
      return;
    }
    if(phase==='roundEnd'){
      if(--phaseTicks<=0){round++;ready();}
      return;
    }
    const second=mode==='cpu'?cpuInput():input[1];
    moveFighter(fighters[0],0,input[0]);moveFighter(fighters[1],1,second);
    collide();
    const hits=[attack(0),attack(1)].filter(Boolean);
    for(const hit of hits)impact(hit);
    projectActions();
    remaining--;
    if(fighters.some(f=>!f.hp))endRound('ko');
    else if(remaining<=0)endRound('timeout');
  }
  function step(seconds,inputs=[]){
    events=[];
    for(const side of [0,1]){
      const input=controls(inputs?.[side]);
      for(const k of EDGES)if(input[k]&&!held[side][k])queued[side][k]=true;
      held[side]=input;
    }
    if(Number.isFinite(seconds)&&seconds>0)elapsed+=Math.min(0.25,seconds);
    while(elapsed+1e-9>=DT){
      elapsed-=DT;
      const input=held.map(({left,right,guard,crouch},i)=>({left,right,guard,crouch,...queued[i]}));
      queued=[{},{}];
      tick(input);
    }
    return snapshot();
  }
  reset(options);
  return Object.freeze({step,state:snapshot,reset});
}
