'use strict';
const {randomInt,randomUUID}=require('node:crypto');
const N=8, COUNT=N*N, K=6;
const DURATIONS=Object.freeze([3,5,10]);
const validDuration=value=>DURATIONS.includes(value);
const tiles=Array.from({length:K},(_,kind)=>Object.freeze({kind,special:null}));
const x=i=>i%N,y=i=>Math.floor(i/N);
const index=i=>Number.isInteger(i)&&i>=0&&i<COUNT;
const near=(i,j)=>Math.abs(x(i)-x(j))+Math.abs(y(i)-y(j))===1;
const kindOf=t=>t&&t.special!=='rainbow'?t.kind:-1;
const fault=(status,message)=>Object.assign(new Error(message),{status});
const exact=(b,keys)=>b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).length===keys.length&&keys.every(k=>Object.hasOwn(b,k));
function random(g){
  let n=g.rng;
  n^=n<<13;n^=n>>>17;n^=n<<5;
  g.rng=n>>>0;return g.rng%K;
}
function findRuns(board){
  const runs=[];
  for(let a=0;a<N;a++) for(const axis of ['row','column']){
    const at=b=>axis==='row'?a*N+b:b*N+a;
    for(let b=0;b<N;){
      const kind=kindOf(board[at(b)]);let end=b+1;
      while(kind>=0&&end<N&&kindOf(board[at(end)])===kind)end++;
      if(end-b>=3)runs.push({axis,cells:Array.from({length:end-b},(_,delta)=>at(b+delta))});
      b=end;
    }
  }
  return runs;
}
function hasMove(board,obstacles=[]){
  for(let i=0;i<COUNT;i++)for(const j of [x(i)<N-1?i+1:-1,y(i)<N-1?i+N:-1]){
    if(j<0||obstacles[i]>0||obstacles[j]>0)continue;
    const a=board[i],b=board[j];
    if(a.special==='rainbow'||b.special==='rainbow'||(a.special&&b.special))return true;
    if(a.kind===b.kind)continue;
    board[i]=b;board[j]=a;
    const legal=findRuns(board).length>0;
    board[i]=a;board[j]=b;
    if(legal)return true;
  }
  return false;
}
function newBoard(state,preserved=[]){
  const ice=state.obstacles||[];
  let board;
  function make(forceMove){
    const result=Array.from({length:COUNT},(_,i)=>ice[i]>0?preserved[i]:null);
    // The outer rows are never iced. Reserve a no-match A B A A setup there as a fallback:
    // swapping its first two cells guarantees a legal match without moving an anchor.
    if(forceMove)for(const [i,kind] of [[0,1],[1,0],[2,1],[3,1]])result[i]=tiles[kind];
    const clashes=(i,kind)=>{
      for(const [axis,pos] of [[1,x(i)],[N,y(i)]])for(let offset=-2;offset<=0;offset++){
        if(pos+offset<0||pos+offset+2>=N)continue;
        const peers=[offset,offset+1,offset+2].filter(n=>n!==0);
        if(peers.every(n=>kindOf(result[i+n*axis])===kind))return true;
      }
      return false;
    };
    for(let i=0;i<COUNT;i++){
      if(result[i])continue;
      const start=random(state);
      for(let j=0;j<K;j++){
        const kind=(start+j)%K;
        if(!clashes(i,kind)){result[i]=tiles[kind];break;}
      }
      if(!result[i])return null;
    }
    return result;
  }
  for(let attempt=0;attempt<12;attempt++){
    board=make(false);
    if(board&&!findRuns(board).length&&hasMove(board,ice))return board;
  }
  board=make(true);
  if(!board||findRuns(board).length||!hasMove(board,ice))throw new Error('Unable to build a playable match-three board');
  return board;
}
function collect(board,runs,preferred,obstacles){
  const groups=[],cells=new Set(),created=new Map();
  for(const run of runs){
    const group={cells:new Set(run.cells),lines:[run]};
    for(const other of groups.filter(g=>run.cells.some(i=>g.cells.has(i)))){
      for(const i of other.cells)group.cells.add(i);
      group.lines.push(...other.lines);groups.splice(groups.indexOf(other),1);
    }
    groups.push(group);
  }
  for(const group of groups){
    for(const i of group.cells)cells.add(i);
    const line=group.lines.reduce((a,b)=>a.cells.length>=b.cells.length?a:b);
    const intersection=line.cells.find(i=>group.lines.some(l=>l.axis!==line.axis&&l.cells.includes(i)));
    const special=line.cells.length>=5?'rainbow':intersection!==undefined?'bomb':line.cells.length===4?line.axis:null;
    if(!special)continue;
    const i=[...preferred,intersection,line.cells[Math.floor(line.cells.length/2)],...group.cells]
      .find(i=>group.cells.has(i)&&!board[i].special&&!obstacles[i]);
    if(i!==undefined)created.set(i,Object.freeze({kind:board[i].kind,special}));
  }
  return {cells,created};
}
function expand(board,cells,created,choices,obstacles){
  const queue=[...cells];let activated=0;
  const add=i=>{created.delete(i);if(!cells.has(i)){cells.add(i);queue.push(i);}};
  for(let q=0;q<queue.length;q++){
    const i=queue[q],cell=board[i],special=cell?.special;
    if(!special||created.has(i)||obstacles[i]>1)continue;
    activated++;
    if(special==='row'){for(let col=0;col<N;col++)add(y(i)*N+col);}
    if(special==='column'){for(let row=0;row<N;row++)add(row*N+x(i));}
    if(special==='bomb'){for(let j=0;j<COUNT;j++)if(Math.abs(x(j)-x(i))<=1&&Math.abs(y(j)-y(i))<=1)add(j);}
    if(special==='rainbow'){
      const chosen=choices.get(i)??cell.kind;
      for(let j=0;j<COUNT;j++)if(chosen===-1||kindOf(board[j])===chosen)add(j);
    }
  }
  return activated;
}
function gravity(board,g){
  const drops=[];
  for(let col=0;col<N;col++){
    let bottom=N-1;
    // Ice divides a column; pieces can fall within but never through an occupied frozen cell.
    for(let top=N-1;top>=-1;top--){
      if(top>=0&&!g.obstacles[top*N+col])continue;
      let write=bottom;
      for(let row=bottom;row>top;row--){
        const from=row*N+col,tile=board[from];
        if(!tile)continue;
        const to=write*N+col;
        board[to]=tile;
        if(from!==to)drops.push({from,to,tile});
        write--;
      }
      for(;write>top;write--){
        const to=write*N+col,tile=tiles[random(g)];
        board[to]=tile;drops.push({from:null,to,tile});
      }
      bottom=top-1;
    }
  }
  return drops;
}
function resolve(run,from,to){
  if(run.obstacles?.[from]>0||run.obstacles?.[to]>0)return null;
  const g={...run,revision:run.revision+1,board:run.board.slice(),obstacles:(run.obstacles||Array(COUNT).fill(0)).slice()},board=g.board;
  [board[from],board[to]]=[board[to],board[from]];
  const a=board[from],b=board[to],rainbow=a.special==='rainbow'||b.special==='rainbow';
  let runs=findRuns(board);
  if(!runs.length&&!rainbow&&!(a.special&&b.special))return null;
  const steps=[];
  for(let combo=1;combo<=18;combo++){
    const {cells,created}=collect(board,runs,combo===1?[to,from]:[],g.obstacles);
    const choices=new Map();
    if(combo===1&&(rainbow||(a.special&&b.special))){
      cells.add(from);cells.add(to);created.delete(from);created.delete(to);
      if(a.special==='rainbow')choices.set(from,b.special==='rainbow'?-1:b.kind);
      if(b.special==='rainbow')choices.set(to,a.special==='rainbow'?-1:a.kind);
    }
    if(!cells.size)break;
    const activated=expand(board,cells,created,choices,g.obstacles);
    const targets=[...cells].filter(i=>!created.has(i));
    const affected=new Set();
    for(const i of targets)for(const j of [i,x(i)>0?i-1:-1,x(i)<N-1?i+1:-1,i-N,i+N])
      if(index(j)&&g.obstacles[j]>0)affected.add(j);
    const obstacleHits=[...affected].sort((a,b)=>a-b).map(index=>({index,remaining:--g.obstacles[index]}));
    const cleared=targets.filter(i=>!g.obstacles[i]).sort((i,j)=>i-j);
    for(const i of cleared)board[i]=null;
    for(const [i,t] of created)board[i]=t;
    const gained=cleared.length*(24+10*(combo-1))+created.size*36+activated*32+
      obstacleHits.reduce((points,hit)=>points+(hit.remaining?12:48),0);
    g.score+=gained;
    const drops=gravity(board,g);
    steps.push({cleared,created:[...created].map(([index,tile])=>({index,tile})),drops,obstacleHits,
      obstacles:g.obstacles.slice(),board:board.slice(),score:g.score,combo,gained,activated});
    runs=findRuns(board);
    if(!runs.length)break;
  }
  if(runs.length||!hasMove(board,g.obstacles)){
    g.board=newBoard(g,board);
    steps.push({cleared:[],board:g.board.slice(),score:g.score,obstacles:g.obstacles.slice(),reshuffled:true});
  }
  return {state:g,steps};
}
function placeObstacles(g){
  const candidates=[];
  for(let row=1;row<N-1;row++)for(let col=1;col<N-1;col++)candidates.push(row*N+col);
  const obstacles=Array(COUNT).fill(0);
  for(let i=0;i<8;i++){
    random(g);
    const slot=g.rng%candidates.length;
    const location=candidates.splice(slot,1)[0];
    obstacles[location]=i<4?2:1;
  }
  return obstacles;
}
function visible(g,serverNow){
  if(!g)return null;
  const {id,revision,board,obstacles,score,status,duration,endsAt}=g;
  return {id,revision,width:N,height:N,board:board.slice(),obstacles:obstacles.slice(),score,status,duration,endsAt,serverNow};
}
function createMatchThree(storage,{now=Date.now,seed=()=>randomInt(1,2**32)}={}){
  const accounts=new Map(),ttl=30*60_000;
  const operationId=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id);
  function slot(user){
    const time=now();
    for(const [id,item] of accounts)if(item.expires<=time)accounts.delete(id);
    if(!accounts.has(user)){
      if(accounts.size>=512)throw fault(503,'小游戏暂时忙，请稍后再试');
      accounts.set(user,{start:[6,time],move:[16,time]});
    }
    const item=accounts.get(user);item.expires=time+ttl;return item;
  }
  function charge(bucket,capacity,interval){
    const time=now();
    bucket[0]=Math.min(capacity,bucket[0]+Math.max(0,time-bucket[1])/interval);
    bucket[1]=time;
    if(bucket[0]<1)throw fault(429,'操作太快，请稍等一下');
    bucket[0]--;
  }
  function activeRun(user,time){
    const g=storage.load(user);
    if(g?.status!=='playing')return g;
    if(time>=g.endsAt)return storage.settle(user,g);
    if(!g.frozenRules){
      g.frozenRules=true;
      if(!hasMove(g.board,g.obstacles)){
        g.board=newBoard(g,g.board);
        g.revision++;
      }
      storage.save(user,g);
    }
    return g;
  }
  return {
    start(user,body){
      if(!exact(body,['duration'])||!validDuration(body.duration))throw fault(400,'请选择 3、5 或 10 分钟');
      charge(slot(user).start,6,5000);
      const time=now(),prior=activeRun(user,time);
      if(prior?.status==='playing')return {game:visible(prior,time),resumed:true};
      const run={id:randomUUID(),duration:body.duration,revision:0,rng:(seed()>>>0)||1,
        score:0,status:'playing',frozenRules:true,endsAt:time+body.duration*60_000};
      run.board=newBoard(run);run.obstacles=placeObstacles(run);
      if(!hasMove(run.board,run.obstacles))run.board=newBoard(run,run.board);
      storage.save(user,run);
      return {game:visible(run,time),resumed:false};
    },
    current(user){
      const time=now();
      return {game:visible(activeRun(user,time),time),serverNow:time};
    },
    move(user,body){
      if(!exact(body,['id','revision','from','to'])||!operationId(body.id)||
         !Number.isInteger(body.revision)||body.revision<0||!index(body.from)||!index(body.to)||!near(body.from,body.to))throw fault(400,'只能交换相邻位置');
      charge(slot(user).move,16,180);
      const time=now(),run=activeRun(user,time);
      if(!run||run.id!==body.id)throw fault(409,'本局已失效，请重新进入');
      if(run.status==='finished')return {accepted:false,game:visible(run,time),swap:null,steps:[]};
      if(run.revision!==body.revision)throw fault(409,'棋盘已更新，请同步后继续');
      if(run.obstacles[body.from]>0||run.obstacles[body.to]>0)
        return {accepted:false,reason:'frozen',game:visible(run,time),swap:null,steps:[]};
      const result=resolve(run,body.from,body.to);
      if(!result)return {accepted:false,game:visible(run,now()),swap:null,steps:[]};
      let {state,steps}=result;
      storage.save(user,state);
      const serverNow=now();
      if(serverNow>=state.endsAt)state=storage.settle(user,state);
      return {accepted:true,game:visible(state,serverNow),swap:{from:body.from,to:body.to},steps};
    },
    finish(user,body){
      if(!exact(body,['id'])||!operationId(body.id))throw fault(400,'对局信息无效');
      const time=now(),run=activeRun(user,time);
      if(!run||run.id!==body.id)throw fault(409,'本局已失效');
      return {game:visible(run,time),finished:run.status==='finished'};
    },
    leaderboard(duration){
      if(!validDuration(duration))throw fault(400,'请选择 3、5 或 10 分钟');
      storage.settleExpired(now());
      return {duration,rows:storage.read(duration)};
    },
  };
}
module.exports={createMatchThree,findRuns,hasMove,resolve,validDuration};
