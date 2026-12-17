const API='/api/match-three/';
const animals=[
 ['狐狸','<path d="M8 21 7 6l14 7m5 0L41 6l-1 15M9 24q1 14 15 17 14-3 15-17"/><path fill="#fff1ce" stroke="none" d="M8 26q12-3 16 13 5-16 16-13v5q-5 8-16 10Q11 38 8 31Z"/>'],
 ['小熊','<circle cx="11" cy="13" r="7"/><circle cx="37" cy="13" r="7"/><rect x="7" y="13" width="34" height="28" rx="14"/><ellipse fill="#f8e1be" stroke="none" cx="24" cy="32" rx="9" ry="7"/>'],
 ['兔子','<path d="M13 24Q5 4 13 4q7-1 9 17m4 0Q28 3 35 4q8 1 0 20"/><path d="M7 30q0-11 17-11t17 11q0 12-17 12T7 30Z"/>'],
 ['青蛙','<path d="M8 23q-4-14 6-14 6 0 8 7h4q2-7 8-7 10 0 6 14 6 12-4 16-12 6-24 0Q2 35 8 23Z"/><path fill="#e9f7b7" stroke="none" d="M12 33q10 3 12-1 2 4 12 1v4q-12 6-24 0Z"/>'],
 ['小猫','<path d="m9 21 1-14 13 8h3l12-8 1 14q5 4 3 11-2 11-18 11T6 32q-2-7 3-11Z"/><path fill="#f7e7fb" stroke="none" d="M11 31q9-4 13 3 4-7 13-3 1 7-13 10-14-3-13-10Z"/>'],
 ['小鸡','<path d="M18 14q-4-7 3-8l4 5q5-8 10-3l-4 8m-7-2Q8 14 7 29T24 42q17 0 17-13T24 14Z"/><path fill="#f58a43" stroke="none" d="m19 31 5-3 6 3-6 5Z"/>'],
];
const specials={row:['↔','横排'],column:['↕','竖排'],bomb:['✦','爆破'],rainbow:['✺','彩虹']};
const eyes='<g fill="#302435" stroke="none"><ellipse cx="17" cy="26" rx="2" ry="2.6"/><ellipse cx="31" cy="26" rx="2" ry="2.6"/></g><path d="M21 32q3 3 6 0" fill="none" stroke="#613753" stroke-width="1.6" stroke-linecap="round"/>';
function request(op, body, signal){
 return fetch(API+op,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store',signal}).then(async r=>{
  if(!r.ok||!r.headers.get('content-type')?.includes('application/json')) throw Object.assign(new Error('request'),{code:r.ok?404:r.status});
  return r.json();
 });
}
function styles(){
 const old=document.querySelector('link[data-match3]');
 if(old)return;
 const el=document.createElement('link');el.rel='stylesheet';el.href='/match-three.css';el.dataset.match3='1';document.head.append(el);
}

const art='<svg class="match3-doodle" viewBox="0 0 230 100" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M81 69q-9-3-8-16t9-16q-7-24 2-28 8-4 16 22 10-2 21 1 12-24 19-20 7 5-2 29 10 11 4 23-5 11-30 12-19 1-31-7Z"/><path d="M88 52q3-5 7 0m24 0q3-5 7 0m-22 7q4 5 8 0M74 70q-15-7-23 4-3 5 7 8-9 6-5 10 6 6 25-8m63-9q13-15 22-6 4 4-5 10 12 3 10 9-4 8-28-1M25 47q7-11 12 0 3-12 11-5 8 8-11 21-15-8-12-16Zm145-21h12m-6-6v12m29 12h8m-4-4v8m-37 11h12m-6-6v12M56 23h8m-4-4v8M16 78l7 7m0-7-7 7"/></g></svg>';
const sprite=(tile)=>{
 const special=specials[tile.special];
 return '<span class="match3-piece" data-kind="'+tile.kind+'" data-special="'+(special?tile.special:'')+'"><svg aria-hidden="true" viewBox="0 0 48 48" stroke-width="1.7" stroke-linejoin="round">'+animals[tile.kind][1]+eyes+'</svg>'+(special?'<i aria-hidden="true">'+special[0]+'</i>':'')+'</span>';
};
const durations=[3,5,10];
const adjacent=(a,b)=>a>=0&&a<64&&b>=0&&b<64&&Math.abs(a%8-b%8)+Math.abs(Math.floor(a/8)-Math.floor(b/8))===1;
const choices=attr=>durations.map(n=>'<button type="button" data-ui-button="secondary" '+attr+'="'+n+'" aria-pressed="'+(n===3)+'">'+n+' 分钟</button>').join('');
export function mountMatchThree(stage,signal){
 styles();
 const dialog=stage.closest('dialog,[data-game-shell]');dialog.classList.add('match3-dialog');
 stage.innerHTML='<div class="match3"><header class="match3-banner">'+art+'<div><small>一起玩 / 双人小站</small><h3>开心三消</h3><p>软绵绵的动物，热热闹闹的限时派对。</p></div></header><div class="match3-layout"><section class="match3-play"><div class="match3-hud"><div><span>剩余时间</span><strong data-clock>03:00</strong></div><div><span>本局得分</span><strong data-score>0</strong></div></div><progress max="180" value="180" aria-label="剩余时间"></progress><div class="match3-frame"><div class="match3-board" role="group" aria-label="八乘八三消棋盘"></div><div class="match3-ready"><p data-intro>选好时长，就来试试手气。</p><button type="button" data-ui-button="primary" data-start disabled>开始游戏</button></div></div><p class="match3-tip" role="status" aria-live="polite"></p></section><aside><section><h4>这局玩多久？</h4><div class="match3-options" role="group" aria-label="游戏时长">'+choices('data-duration')+'</div><p class="match3-guide">点选相邻动物，或按住拖动。三个连成线就消除。关掉窗口仍会计时。</p></section><section class="match3-ranks" aria-label="计时排行榜"><h4>本站排行榜</h4><div class="match3-options" role="group" aria-label="排行榜时长">'+choices('data-rank')+'</div><p data-rank-status role="status"></p><ol></ol></section><section class="match3-legend"><h4>棋盘小抄</h4><p><span class="ice-icon"></span> 冰霜可由本格或相邻格消除敲碎</p><p><b>↔</b> 横行　<b>↕</b> 竖列　<b>✦</b> 范围　<b>◉</b> 同色</p></section></aside></div></div>';
 const q=s=>stage.querySelector(s),board=q('.match3-board'),tip=q('.match3-tip'),ranks=q('ol');
 let game=null,chosen=-1,cursor=0,selected=3,rankMode=3,busy=false,ready=false,drag=null,suppress=0,deadline=0,rankToken=0,finishRetry=0;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const tiles=Array.from({length:64},(_,i)=>{
  const b=document.createElement('button');b.type='button';b.dataset.cell=i;b.className='match3-cell';b.tabIndex=i?-1:0;board.append(b);return b;
 });
 const wait=ms=>reduced.matches?Promise.resolve():new Promise(resolve=>setTimeout(resolve,ms));
 function paint(fields,obstacles){
  tiles.forEach((b,i)=>{
   const tile=fields?.[i],ice=obstacles?.[i]||0;
   b.disabled=!tile;b.dataset.ice=ice;b.setAttribute('aria-disabled',String(!tile||ice>0));
   b.classList.toggle('chosen',chosen===i);b.setAttribute('aria-pressed',String(chosen===i));b.tabIndex=i===cursor?0:-1;
   if(!tile||!animals[tile.kind]){b.replaceChildren();delete b.dataset.sprite;return;}
   const special=specials[tile.special];
   b.setAttribute('aria-label',(Math.floor(i/8)+1)+'行 '+(i%8+1)+'列 '+animals[tile.kind][0]+(special?'，'+special[1]+'特效':'')+(ice?'，'+ice+'层冰霜，冻结不可移动':''));
   const key=tile.kind+':'+tile.special;
   if(b.dataset.sprite!==key){b.dataset.sprite=key;b.innerHTML=sprite(tile);}
  });
 }
 function tick(){
  const remaining=game?.status==='playing'?Math.max(0,Math.ceil((deadline-performance.now())/1000)):game?.status==='finished'?0:selected*60;
  const clock=q('[data-clock]');clock.textContent=String(Math.floor(remaining/60)).padStart(2,'0')+':'+String(remaining%60).padStart(2,'0');
  clock.classList.toggle('urgent',Boolean(game?.status==='playing'&&remaining<=15));
  const bar=q('progress');bar.max=(game?.duration||selected)*60;bar.value=remaining;
  if(game?.status==='playing'&&!remaining&&!busy&&performance.now()>=finishRetry)void finish();
 }
 function pressed(attr,value){stage.querySelectorAll('['+attr+']').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.getAttribute(attr))===value)));}
 function sync(g,received=performance.now()){
  game=g;
  if(g){selected=g.duration;deadline=received+Math.max(0,g.endsAt-g.serverNow);}
  if(!g||g.status!=='playing'){chosen=-1;resetDrag();}
  paint(g?.board,g?.obstacles);q('[data-score]').textContent=g?.score||0;
  const active=g?.status==='playing';
  q('.match3-ready').hidden=active;
  q('[data-start]').textContent=g?.status==='finished'?'再玩一局':'开始游戏';
  q('[data-intro]').textContent=g?.status==='finished'?'时间到！本局 '+g.score+' 分。':'任选一个时长，手气好就多来几局。';
  busyState(busy);tick();
 }
 function busyState(yes){
  busy=yes;board.setAttribute('aria-busy',String(yes));
  q('[data-start]').disabled=!ready||yes;
  stage.querySelectorAll('[data-duration]').forEach(b=>b.disabled=!ready||yes||game?.status==='playing');pressed('data-duration',selected);
 }
 const help='拖动或点选相邻动物，凑齐三个。也可用方向键移动焦点。';
 function error(e){if(signal.aborted)return;tip.textContent=e.code===401?'请重新登录后再玩。':e.code===404?'当前本地服务还不支持计时版，没有写入成绩。':e.code===429?'操作太快，稍等一下再试。':'暂时连不上游戏服务器，未确认的分数不会上榜。';}
 const valid=g=>g&&durations.includes(g.duration)&&Number.isFinite(g.endsAt)&&Number.isFinite(g.serverNow);
 async function rank(){
  const token=++rankToken,mode=rankMode,status=q('[data-rank-status]');
  pressed('data-rank',mode);ranks.replaceChildren();status.textContent='正在读取榜单…';
  try{
   const {rows}=await request('leaderboard?duration='+mode,undefined,signal);if(signal.aborted||token!==rankToken)return;
   const entries=rows.filter(r=>r.duration===mode);
   status.textContent=entries.length?'':'此时长还没有成绩。';
   for(const row of entries){const li=document.createElement('li'),name=document.createElement('span'),score=document.createElement('b');
    name.textContent=row.displayName;score.textContent=String(row.score);li.append(name,score);ranks.append(li);}
  }catch{if(!signal.aborted&&token===rankToken)status.textContent='暂时无法读取。';}
 }
 async function current(){
  const {game:g}=await request('current',undefined,signal);
  if(signal.aborted)return;
  if(g&&!valid(g))throw Object.assign(new Error('unsupported'),{code:404});
  ready=true;if(g)rankMode=g.duration;sync(g);void rank();
 }
 async function start(){
  if(busy||!ready||game?.status==='playing')return;
  busyState(true);tip.textContent='正在摆盘…';
  try{const {game:g}=await request('start',{duration:selected},signal);if(signal.aborted)return;if(!valid(g))throw Object.assign(new Error('unsupported'),{code:404});
   chosen=-1;cursor=0;sync(g);tip.textContent=help;rankMode=g.duration;void rank();
   tiles[0].focus({preventScroll:true});
  }catch(e){error(e);}finally{if(!signal.aborted)busyState(false);}
 }
 async function finish(){
  busyState(true);
  try{
   const {game:g}=await request('finish',{id:game.id},signal);if(signal.aborted)return;sync(g);
   if(g.status==='finished'){tip.textContent='本局已由服务器结算。';void rank();}
  }catch(e){finishRetry=performance.now()+2500;error(e);}finally{if(!signal.aborted)busyState(false);}
 }
 function movePiece(i,keys,opts){
  const el=tiles[i]?.firstElementChild;if(el&&!reduced.matches)return el.animate(keys,opts);
 }
 function offset(from,to){
  const a=tiles[from].getBoundingClientRect(),b=tiles[to].getBoundingClientRect();
  return {x:b.left-a.left,y:b.top-a.top};
 }
 const transform=(x=0,y=0,scale=1)=>'translate3d('+x+'px,'+y+'px,0) scale('+scale+')';
 const anim=(duration,easing='cubic-bezier(.2,.72,.27,1)')=>({duration,easing});
 function puff(i){
  if(reduced.matches)return;
  const puff=document.createElement('span');puff.className='match3-puff';puff.setAttribute('aria-hidden','true');
  for(let j=0;j<5;j++){const dot=document.createElement('i');dot.style.setProperty('--a',j*72+'deg');puff.append(dot);}
  tiles[i].append(puff);
 }
 async function swap(a,b,held=null){
  if(busy||game?.status!=='playing'||performance.now()>=deadline||!adjacent(a,b))return;
  if(frozen(a)||frozen(b)){icedHint();return;}
  chosen=-1;busyState(true);paint(game.board,game.obstacles);
  const dx=held?.x||0,dy=held?.y||0,d=offset(a,b),result=request('move',{id:game.id,revision:game.revision,from:a,to:b},signal).then(res=>({res,received:performance.now()}),e=>({e}));
  const goA=movePiece(a,[{transform:transform(dx,dy,held?1.08:1)},{transform:transform(d.x,d.y)}],{...anim(135),fill:'forwards'});
  const goB=movePiece(b,[{transform:transform()},{transform:transform(-d.x,-d.y)}],{...anim(135),fill:'forwards'});
  tiles[a].classList.add('moving');tiles[b].classList.add('moving');
  try{
   const [{res,e,received}]=await Promise.all([result,wait(135)]);
   if(signal.aborted)return;
   if(e)throw e;
   if(!res.accepted){
    if(res.game.status!=='finished'){
     movePiece(a,[{transform:transform(d.x,d.y)},{transform:transform(-d.x*.09,-d.y*.09),offset:.78},{transform:transform()}],anim(200));
     movePiece(b,[{transform:transform(-d.x,-d.y)},{transform:transform(d.x*.09,d.y*.09),offset:.78},{transform:transform()}],anim(200));
     goA?.cancel();goB?.cancel();await wait(200);
    }
    sync(res.game,received);
    tip.textContent=res.game.status==='finished'?'时间到，本局已结算。':'没有连成三个，再换一对试试。';
    if(res.reason==='frozen')icedHint();
    if(res.game.status==='finished')void rank();
    return;
   }
   goA?.cancel();goB?.cancel();
   const swapped=game.board.slice();[swapped[a],swapped[b]]=[swapped[b],swapped[a]];paint(swapped,game.obstacles);
   for(const [i,step] of res.steps.entries()){
    if(signal.aborted)return;
    tip.textContent=step.reshuffled?'没有可用走法，棋盘已重新洗牌。':step.activated?.length?'特殊动物触发！':i>0?'连消 ×'+(i+1):'消除成功！';
    for(const j of step.cleared||[]){tiles[j].classList.add('popping');puff(j);}
    for(const hit of step.obstacleHits||[])tiles[hit.index]?.classList.add('cracking');
    await wait(150);if(signal.aborted)return;
    tiles.forEach(t=>{t.classList.remove('popping','cracking');t.querySelector('.match3-puff')?.remove();});
    paint(step.board,step.obstacles);
    const pitch=offset(0,8).y;
    const spawns=new Map();
    for(const drop of step.drops||[])if(drop.from==null)spawns.set(drop.to%8,(spawns.get(drop.to%8)||0)+1);
    for(const drop of step.drops||[]){
     const delta=drop.from==null?{x:0,y:-(spawns.get(drop.to%8)||1)*pitch}:offset(drop.to,drop.from);
     movePiece(drop.to,[{transform:transform(delta.x,delta.y),opacity:drop.from==null?.25:1},{transform:transform(),opacity:1}],anim(200,'cubic-bezier(.35,.05,.63,1.12)'));
    }
    if(step.reshuffled&&!reduced.matches)board.animate([{opacity:.67},{opacity:1}],anim(180));
    q('[data-score]').textContent=step.score;await wait(200);
   }
   if(signal.aborted)return;
   sync(res.game,received);
   if(game.status==='finished'){tip.textContent='本局已由服务器结算。';void rank();}
  }catch(e){if(!signal.aborted){if(e.code===409){try{await current();tip.textContent='已同步棋盘，请继续。';}catch(f){error(f);}}else {error(e);paint(game.board,game.obstacles);}}}
  finally{goA?.cancel();goB?.cancel();tiles[a].classList.remove('moving');tiles[b].classList.remove('moving');if(!signal.aborted)busyState(false);}
 }
 const frozen=i=>Boolean(game?.obstacles?.[i]);
 const icedHint=()=>{tip.textContent='冰冻动物不能移动，先消除它周围的动物。';};
 function select(i){
  if(busy||game?.status!=='playing')return;
  if(frozen(i)){icedHint();return;}
  if(chosen!==-1&&adjacent(chosen,i)){void swap(chosen,i);return;}
  chosen=chosen===i?-1:i;paint(game.board,game.obstacles);
 }
 const cell=t=>Number(t.closest?.('[data-cell]')?.dataset.cell??-1);
 board.addEventListener('click',e=>{const i=cell(e.target);if(i>=0&&(e.detail===0||Date.now()>suppress)){cursor=i;select(i);}});
 function resetDrag(){
  if(!drag)return;
  const old=drag;drag=null;
  const tile=tiles[old.i];tile.classList.remove('held');tile.firstElementChild?.style.removeProperty('transform');
  if(tile.hasPointerCapture?.(old.id))tile.releasePointerCapture(old.id);
  return old;
 }
 board.addEventListener('pointerdown',e=>{
  const i=cell(e.target);
  if(i<0||!e.isPrimary||e.button!==0||busy||drag||game?.status!=='playing'||performance.now()>=deadline)return;
  if(frozen(i)){icedHint();return;}
  const tile=tiles[i];tile.setPointerCapture(e.pointerId);tile.classList.add('held');
  drag={id:e.pointerId,i,startX:e.clientX,startY:e.clientY,x:0,y:0};
 });
 board.addEventListener('pointermove',e=>{
  if(drag?.id!==e.pointerId)return;
  const {i,startX,startY}=drag,dx=e.clientX-startX,dy=e.clientY-startY;
  const horizontal=Math.abs(dx)>Math.abs(dy),size=tiles[i].offsetWidth*.76;
  const limit=v=>Math.sign(v)*Math.min(size,Math.abs(v)*.8);
  drag.x=horizontal?limit(dx):0;drag.y=horizontal?0:limit(dy);
  if(!reduced.matches)tiles[i].firstElementChild.style.transform=transform(drag.x,drag.y,1.08);
 });
 board.addEventListener('pointercancel',resetDrag);
 board.addEventListener('lostpointercapture',resetDrag);
 board.addEventListener('pointerup',e=>{
  if(drag?.id!==e.pointerId)return;
  const {i,startX,startY,x,y}=resetDrag(),dx=e.clientX-startX,dy=e.clientY-startY;
  if(Math.max(Math.abs(dx),Math.abs(dy))<Math.max(12,tiles[i].offsetWidth*.32)){
   movePiece(i,[{transform:transform(x,y,1.08)},{transform:transform()}],anim(150));return;
  }
  const j=i+(Math.abs(dx)>Math.abs(dy)?Math.sign(dx):8*Math.sign(dy));
  suppress=Date.now()+400;
  if(adjacent(i,j)&&!frozen(j)){cursor=j;void swap(i,j,{x,y});}
  else {if(adjacent(i,j)&&frozen(j))icedHint();movePiece(i,[{transform:transform(x,y,1.08)},{transform:transform(-x*.12,-y*.12),offset:.78},{transform:transform()}],anim(180));}
 });
 board.addEventListener('keydown',e=>{
  const i=cell(e.target);if(i<0)return;
  if(e.key==='Escape'&&chosen!==-1){e.stopPropagation();e.preventDefault();chosen=-1;paint(game.board,game.obstacles);return;}
  const n={ArrowLeft:-1,ArrowRight:1,ArrowUp:-8,ArrowDown:8}[e.key];
  if(n===undefined)return;e.preventDefault();
  const j=i+n;if(!adjacent(i,j))return;
  tiles[cursor].tabIndex=-1;cursor=j;tiles[j].tabIndex=0;tiles[j].focus({preventScroll:true});
 });
 stage.querySelectorAll('[data-duration]').forEach(b=>b.addEventListener('click',()=>{selected=Number(b.dataset.duration);if(game?.status==='finished')sync(null);pressed('data-duration',selected);tick();}));
 stage.querySelectorAll('[data-rank]').forEach(b=>b.addEventListener('click',()=>{rankMode=Number(b.dataset.rank);if(ready)void rank();else pressed('data-rank',rankMode);}));
 q('[data-start]').addEventListener('click',()=>{void start();});
 const clock=setInterval(tick,200);
 signal.addEventListener('abort',()=>{clearInterval(clock);resetDrag();dialog.classList.remove('match3-dialog');},{once:true});
 busyState(true);paint();tip.textContent='正在连接游戏服务…';
 current().then(()=>{if(signal.aborted)return;busyState(false);tip.textContent=game?.status==='playing'?help:'选好时长就能开局。';if(game?.status!=='playing')q('[data-start]').focus({preventScroll:true});}).catch(e=>{busyState(false);error(e);});
 return {leaveWarning:()=>game?.status==='playing'?{title:'离开正在进行的三消？',copy:'离开页面后本局会继续计时。时间到时服务器会按本局已有积分结算。',accept:'离开三消'}:null};
}
