import {createArcade} from './arcade-engine.js';
const cast=[{"name":"QQ","gender":"female","art":"/arcade-art/fighter-rose.webp","color":"#a8416b","hair":"#663a50","coat":"#efa0bc"},{"name":"粥粥","gender":"male","art":"/arcade-art/fighter-blue.webp","color":"#426caa","hair":"#344568","coat":"#92bbe8"}];
const duelArt='<svg xmlns="http://www.w3.org/2000/svg" class="arcade-backdrop" viewBox="0 0 960 460" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="arcadeSky" x2="0" y2="1"><stop stop-color="#b9a5db"/><stop offset=".69" stop-color="#f5c0ce"/><stop offset="1" stop-color="#ffe0b1"/></linearGradient><linearGradient id="arcadeSun" x2="0" y2="1"><stop stop-color="#fff6dc"/><stop offset="1" stop-color="#f9bb9b"/></linearGradient><linearGradient id="arcadeFloor" x2="0" y2="1"><stop stop-color="#766184"/><stop offset="1" stop-color="#423953"/></linearGradient><pattern id="arcadeFence" width="38" height="31" patternUnits="userSpaceOnUse"><path d="M5 30V1h28v29" fill="none" stroke="#a27da0" stroke-width="2.4"/></pattern></defs><path fill="url(#arcadeSky)" d="M0 0h960v460H0z"/><circle cx="694" cy="145" r="86" fill="url(#arcadeSun)"/><path opacity=".58" fill="#fff0e4" d="M-2 87q57-23 98-4 41-26 75 0 50-9 72 10H-2zm270 57q53-29 98-8 53-26 93 2 44-8 68 13H268zm502-70q45-20 82-3 53-34 105 0v14H770z"/><path d="M0 304v-54h36v-20h32v56h22v-52h28v-14h42v35h35v-57h40v41h35v-22h31v74h45v-38h34v-52h29v20h19v60h42v-37h45v-14h31v27h26v-71h49v51h22v-26h35v35h47v-57h27v-34h9v34h19v50h26v-47h48v64h32v-61h37v-22h40v85h38v-100h28v24h31v67z" fill="#a887a8"/><path d="M0 334v-48h70v9h41v-32h42v40h58v-26h47v20h59v-18h62v24h58v-42h45v28h45v-22h40v-21h7v21h28v36h39v-21h43v-21h42v14h42v24h32v-28h49v-14h44v21h38v-30h35v11h35v75z" fill="#887190" opacity=".9"/><path fill="url(#arcadeFence)" d="M0 301h960v39H0z"/><path d="M0 300h960M0 331h960" fill="none" stroke="#695370" stroke-width="5"/><path d="M0 338h960v122H0z" fill="url(#arcadeFloor)"/><path fill="none" stroke="#ba9ab2" stroke-opacity=".51" stroke-width="1.2" d="M0 355h960M0 378h960M0 416h960M0 339h960M85 339 5 460m155-121L99 460m132-121-50 121m121-121-33 121m119-121-22 121m111-121v121m98-121 21 121m64-121 34 121m44-121 50 121m26-121 61 121m14-121 80 121"/><path d="M18 365h131m662 0h131" stroke="#f0c1b8" stroke-width="2" opacity=".5"/><g fill="#fff3dd"><circle cx="142" cy="110" r="3"/><circle cx="416" cy="94" r="2"/><circle cx="578" cy="155" r="3"/><circle cx="874" cy="110" r="3"/></g></svg>';
function fallback(p){
 return '<svg viewBox="0 0 200 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M71 183h24l-1 42H61l3-12 3-26m40-5h23l2 31 7 11h-33z" fill="#473b53"/><path d="M69 127q26-27 60 0l23 42-22 13-17-23 12 27H71l15-30-21 25-18-14z" fill="'+p.coat+'" stroke="'+p.color+'" stroke-width="5"/><path d="M67 89V58q10-35 42-35 40 0 43 45l-6 35-25 26-27-2-25-17z" fill="#ffddbc"/><path d="M57 92q-12-33 4-58 16-28 55-21 45 6 39 74l-16 13q8-16-4-40-29 22-65 14l-3 31z" fill="'+p.hair+'"/><ellipse cx="86" cy="91" rx="5" ry="7" fill="#3f3547"/><ellipse cx="125" cy="91" rx="5" ry="7" fill="#3f3547"/><path d="M96 108q9 8 16-1" fill="none" stroke="#ad625f" stroke-width="3" stroke-linecap="round"/><path d="M48 165q-7-11-20 1t9 21q13 5 19-13m89-1q2-17 15-14t9 19q-4 15-21 8z" fill="#ffddbc"/></svg>';
}

const controlMap=[['left','A','向左'],['right','D','向右'],['jump','W','跳'],['crouch','S','蹲'],['light','J','拳'],['heavy','K','脚'],['guard','L','格挡'],['special','Q','必杀'],['kiss','I','飞吻']];
const keyboard={KeyA:'left',KeyD:'right',KeyW:'jump',KeyS:'crouch',KeyJ:'light',KeyK:'heavy',KeyL:'guard',KeyQ:'special',KeyI:'kiss'};

const poseSheets=Object.freeze({rose:'/arcade-art/qq-poses.webp',blue:'/arcade-art/zhou-poses.webp'});
let spritePackTask;
function loadPoseSheet(url){
 return new Promise((resolve,reject)=>{
  const image=new Image();image.decoding='async';
  image.onload=()=>image.naturalWidth===1920&&image.naturalHeight===960?resolve(image):reject(new Error('Unknown pose sheet size'));
  image.onerror=()=>reject(new Error('Pose sheet unavailable'));
  image.src=url;
 });
}
function loadSpritePack(){
 if(spritePackTask)return spritePackTask;
 spritePackTask=import('./arcade-sprites.js').then(async mod=>{
  if(typeof mod.createFighterSprite!=='function')throw Error('Frame animator missing');
  const [rose,blue]=await Promise.all([loadPoseSheet(poseSheets.rose),loadPoseSheet(poseSheets.blue)]);
  return {create:mod.createFighterSprite,atlas:{rose,blue}};
 }).catch(()=>{spritePackTask=null;return null;});
 return spritePackTask;
}
const byGender=gender=>cast.find(p=>p.gender===gender);
const allControlKeys=new Set(controlMap.map(([key])=>key));
async function onlineOp(op,body,signal){
 const response=await fetch('/api/arcade/'+op,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,credentials:'same-origin',cache:'no-store',signal});
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data)throw Object.assign(new Error(typeof data?.error==='string'?data.error:'对战服务暂时不可用。'),{status:response.status});
 return data;
}
let cssReady;
function ensureStyle(){
 if(cssReady)return cssReady;
 const link=document.createElement('link');link.rel='stylesheet';link.href='/arcade.css?v=6e31d890b38f';link.dataset.arcadeStyle='1';
 cssReady=new Promise((resolve,reject)=>{
  link.onload=resolve;link.onerror=()=>{link.remove();cssReady=null;reject(new Error('Arcade stylesheet unavailable'));};
  document.head.append(link);
 });
 return cssReady;
}
const lobby={profile:null,open:null,active:0,incoming:null,suppressed:null,notice:null,loop:0,install:false,checking:false,supported:null};
function publishInvite(s){
 if(s?.invite?.direction==='incoming')lobby.incoming=s.invite;
 else lobby.incoming=null;
 const existing=lobby.notice, wanted=lobby.incoming&&lobby.suppressed!==lobby.incoming.id&&!lobby.active&&!document.hidden&&typeof lobby.open==='function';
 if(!wanted){if(existing)existing.hidden=true;return;}
 if(existing){existing.hidden=false;return;}
 if(!document.getElementById('app')||document.getElementById('app').hidden)return;
 const n=document.createElement('aside');n.className='arcade-incoming';n.setAttribute('role','region');n.setAttribute('aria-label','站内对战邀请');
 n.innerHTML='<p role="status">另一半邀请你打对战。</p><button type="button" data-ui-button="primary" data-reply>查看邀请</button><button type="button" data-ui-button="secondary" data-decline-invite>婉拒</button><button type="button" data-ui-button="icon" data-dismiss aria-label="暂时隐藏对战邀请">×</button>';
 n.querySelector('[data-reply]').onclick=e=>lobby.open(e);
 n.querySelector('[data-decline-invite]').onclick=async e=>{const id=lobby.incoming?.id;if(!id)return;const b=e.currentTarget;b.disabled=true;try{publishInvite(await onlineOp('decline',{id}));}catch{n.querySelector('p').textContent='暂时无法婉拒。'}finally{b.disabled=false;}};
 n.querySelector('[data-dismiss]').onclick=()=>{lobby.suppressed=lobby.incoming?.id;n.hidden=true;};
 document.getElementById('app').append(n);lobby.notice=n;void ensureStyle().catch(()=>{});
}
export function installArcadeLobby({profile,open}={}){
 if(profile)lobby.profile=profile;if(open)lobby.open=open;
 if(lobby.install)return;lobby.install=true;
 const tick=async()=>{
  clearTimeout(lobby.loop);
  if(lobby.active||document.hidden||lobby.checking)return;
  if(document.getElementById('app')?.hidden){lobby.loop=setTimeout(tick,1600);return;}
  lobby.checking=true;
  try{const next=await onlineOp('state?passive=1');lobby.supported=true;publishInvite(next);}
  catch(e){if(e.status===404){lobby.supported=false;publishInvite(null);}if(e.status===401){publishInvite(null);return;}}
  finally{lobby.checking=false;}
  if(!document.hidden)lobby.loop=setTimeout(tick,lobby.supported===false?30_000:8000);
 };
 document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(lobby.loop);publishInvite(lobby.incoming?{invite:lobby.incoming}:null);}else void tick();});
 window.addEventListener('online',()=>void tick());lobby.kick=tick;
 void tick();
}
function player(i){
 return '<section class="arcade-player" data-user="'+i+'"><div class="arcade-player-name"><small></small><b></b><span data-round-wins aria-label="赢局数"></span></div><div class="arcade-hp" role="meter" aria-label="体力" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><i></i></div><div class="arcade-energy" role="meter" aria-label="能量" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div></section>';
}
function actor(i){
 return '<div class="arcade-fighter" data-fighter="'+i+'"><i class="arcade-shadow"></i><div class="arcade-body"><div class="arcade-pose"><div class="arcade-substitute"></div><img alt="" draggable="false" hidden></div></div></div>';
}
function controlsMarkup(){
 return '<section class="arcade-controls" aria-label="触屏控制"><p><b>移动和招式</b><span>WASD · J K L Q I</span></p><div>'+controlMap.map(([key,k,label])=>'<button type="button" data-key="'+key+'" aria-label="'+label+'（'+k+'）"><b aria-hidden="true">'+k+'</b><small aria-hidden="true">'+label+'</small></button>').join('')+'</div></section>';
}
export async function mountArcade(stage,signal){
 await ensureStyle();if(signal.aborted)return;
 const dialog=stage.closest('dialog,[data-game-shell]');dialog.classList.add('arcade-dialog');lobby.active++;if(lobby.notice)lobby.notice.hidden=true;
 stage.innerHTML='<div class="arcade-app"><div class="arcade-toolbar"><div><small>双人游戏厅 / 02</small><h3>糖果擂台</h3></div><div class="arcade-tools"><button type="button" data-invite-alert hidden>查看邀请</button><button type="button" data-pause hidden>暂停</button><button type="button" data-menu hidden>返回</button></div></div><div class="arcade-screen" tabindex="0" aria-label="2.5D 横版格斗场地">'+duelArt+'<div class="arcade-hud">'+player(0)+'<div class="arcade-clock"><span data-round>第 1 局</span><strong data-clock>60</strong></div>'+player(1)+'</div>'+actor(0)+actor(1)+'<canvas class="arcade-sprite-canvas" aria-hidden="true"></canvas><div class="arcade-effects" aria-hidden="true"></div><div class="arcade-brief" data-announcement role="status" aria-live="polite"></div><div class="arcade-start"><div><small data-venue>放学后的天台</small><h4 data-headline>切磋一局？</h4><p data-lobby-note></p><div class="arcade-roles" role="group" aria-label="我要扮演"></div><div class="arcade-lobby-buttons"></div></div></div></div><div class="arcade-inputs">'+controlsMarkup()+'</div><p class="arcade-foot">A/D 转身并移动 · W 跳 / S 蹲 · J 拳 / K 脚 / L 格挡 · Q 必杀 / I 飞吻（不扣血）</p></div>';
 const q=s=>stage.querySelector(s),screen=q('.arcade-screen'),effects=q('.arcade-effects'),brief=q('[data-announcement]'),app=q('.arcade-app'),overlay=q('.arcade-start');
 const buttons=q('.arcade-lobby-buttons'),roleList=q('.arcade-roles');
 const players=[0,1].map(i=>q('[data-user="'+i+'"]')),parts=[0,1].map(i=>q('[data-fighter="'+i+'"]')),canvas=q('canvas'),ctx=canvas.getContext('2d',{alpha:true});
 const engine=createArcade({mode:'cpu'}),motion=matchMedia('(prefers-reduced-motion: reduce)');
 let sprites=null,spritePack=null,size={w:1,h:1,dpr:1},rendRoster=[],renders=[],raf=0,prev=0,running=false,paused=false,cpu=false,view='menu',menuError='',voluntaryRole=null,
  online=null,eligible=null,joined=null,matchId=null,side=0,nextSeq=0,lastInput='',lastSent=0,loop=0,stream=null,streamOK=false,inFlight=false,pollFlight=false,focusSignature='',sim=null,renderState=null,renderAt=0,lastFrame=-1,eventTick=-1,roundKey='',busy=false,connected=true,leavePending=false,ignoreMatch=null;
 let onlineTime=0,lastEvent=-1,lastServerAt=0,endTimer=0;
 const air=[false,false];
 const keys=new Map(),pointers=new Map(),pulses=new Set(),held=new Set();
 const keyButtons=new Map([...stage.querySelectorAll('button[data-key]')].map(b=>[b.dataset.key,b]));
 let spriteBuffer=null,presented=null;
 const setData=(node,key,value)=>{value=String(value);if(node.dataset[key]!==value)node.dataset[key]=value;};
 const setStyle=(node,key,value)=>{value=String(value);if(node.style.getPropertyValue(key)!==value)node.style.setProperty(key,value);};
 const setFlag=(node,key,on)=>{if(node.classList.contains(key)!==on)node.classList.toggle(key,on);};
 const setFront=on=>{
  setFlag(screen,'sprite-ready',on);
  const visibility=on?'visible':'hidden';
  if(canvas.style.visibility!==visibility)canvas.style.visibility=visibility;
 };
 setFront(false);
 function spriteBufferContext(w,h){
  spriteBuffer??=document.createElement('canvas');
  if(spriteBuffer.width!==w)spriteBuffer.width=w;
  if(spriteBuffer.height!==h)spriteBuffer.height=h;
  const back=spriteBuffer.getContext('2d',{alpha:true});
  if(!back)throw Error('Sprite buffer unavailable');
  back.setTransform(1,0,0,1,0,0);
  back.clearRect(0,0,w,h);
  return back;
 }
 function presentSprites(w,h){
  // The visible layer receives a complete frame in one operation, including
  // transparency. Never clear the front and paint the two fighters separately.
  ctx.save();
  try{
   ctx.setTransform(1,0,0,1,0,0);ctx.globalCompositeOperation='copy';
   ctx.drawImage(spriteBuffer,0,0,w,h);
  }finally{ctx.restore();}
 }
 const resize=()=>{
  if(signal.aborted)return;
  const w=Math.max(1,screen.clientWidth),h=Math.max(1,screen.clientHeight),dpr=Math.min(2,window.devicePixelRatio||1);
  const pw=Math.max(1,Math.round(w*dpr)),ph=Math.max(1,Math.round(h*dpr));
  size={w,h,dpr};
  // Assigning either backing dimension clears the canvas, even for the same value.
  if(canvas.width===pw&&canvas.height===ph){ctx?.setTransform(dpr,0,0,dpr,0,0);return;}
  presented=null;
  let captured=false;
  if(ctx&&screen.classList.contains('sprite-ready')){
   try{
    const snapshot=spriteBufferContext(canvas.width,canvas.height);
    snapshot.drawImage(canvas,0,0);captured=true;
   }catch{setFront(false);}
  }
  if(canvas.width!==pw)canvas.width=pw;
  if(canvas.height!==ph)canvas.height=ph;
  if(ctx){
   // ResizeObserver can run after RAF. Keep the last painted frame visible until
   // the next regular render; don't advance the engine, animation or effects here.
   try{if(captured)presentSprites(pw,ph);}
   catch{setFront(false);ctx.clearRect(0,0,pw,ph);}
   finally{ctx.setTransform(dpr,0,0,dpr,0,0);}
  }
 };
 const resizeWatcher=new ResizeObserver(resize);resizeWatcher.observe(screen);
 window.addEventListener('resize',resize,{passive:true,signal});resize();
 function roster(people){
  if(people.every((g,i)=>g===rendRoster[i]))return;
  rendRoster=people.slice();renders=people.map((gender,i)=>{
   const p=byGender(gender)||cast[i],node=parts[i],img=node.querySelector('img'),placeholder=node.querySelector('.arcade-substitute');
   players[i].querySelector('b').textContent=p.name;
   placeholder.innerHTML=fallback(p);placeholder.hidden=false;img.hidden=true;
   img.src=p.art;img.alt=p.name;
   const item={p,img,placeholder};return item;
  });
  showStatic();
  renders.forEach(item=>{
   const loaded=()=>{if(item.img.getAttribute('src')!==item.p.art||!item.img.naturalWidth)return;
    item.img.hidden=false;item.placeholder.hidden=true;prepare();
   };
   item.img.onload=loaded;if(item.img.complete)loaded();
  });prepare();
 }

 function showStatic(){
  sprites=null;presented=null;setFront(false);for(const part of parts)delete part.dataset.spriteFrame;ctx?.clearRect(0,0,size.w,size.h);
 }
 function prepare(){
  if(!ctx||!spritePack||renders.length!==2||renders.some(p=>!p.img.complete||!p.img.naturalWidth))return;
  try{
   sprites=renders.map(p=>{const variant=p.p.gender==='female'?'rose':'blue';return spritePack.create(p.img,{variant,atlas:spritePack.atlas[variant]});});presented=null;
  }catch{showStatic();}
 }
 void loadSpritePack().then(pack=>{if(!signal.aborted&&pack){spritePack=pack;prepare();}});
 function getDefault(){return byGender(lobby.profile?.gender)?.gender||voluntaryRole;}
 function previewRoster(){const self=getDefault()||'female';roster([self,self==='female'?'male':'female']);players[0].querySelector('small').textContent=getDefault()?'我':'角色一';players[1].querySelector('small').textContent='对手';}
 function actionButton(text,fn,attrs={}){
  const b=document.createElement('button');b.type='button';b.textContent=text;b.disabled=attrs.disabled||false;
  for(const [k,v] of Object.entries(attrs))if(k!=='disabled')b.setAttribute(k,v);
  b.addEventListener('click',fn,{signal});return b;
 }
 function status(copy){menuError=copy;showMenu();}
 function lobbyText(){
  const inv=online?.invite;
  if(view==='result'&&!inv){
   const s=sim,winner=joined?.winner??s?.winner,won=winner===side,draw=winner==null;
   return {key:'result:'+won+':'+draw+':'+joined?.reason,heading:joined?.reason==='left'||joined?.reason==='disconnected'?(won?'对方已离开 · 你赢了':'对局已中断'):draw?'平局':won?'你赢了！':'这一局输了',note:s?'比分 '+s.wins.join(' : ')+'。还可以再来。':'可以返回重新邀请。',tone:draw?'draw':won?'win':'loss'};
  }
  if(inv?.direction==='incoming')return {key:'in:'+inv.id,heading:'另一半邀请你',note:'接受后进入对战，或者婉拒。'};
  if(inv?.direction==='outgoing')return {key:'out:'+inv.id,heading:'等另一半应战',note:'邀请仅在本站显示，你可以随时取消。'};
  return {key:'menu',heading:'切磋一局？',note:eligible===null?'正在确认联机状态…':eligible?'邀请另一半或先和电脑练习。':'当前无法邀请另一半，可以与电脑练习。'};
 }
 function showMenu(){
  if(signal.aborted||running||view==='ending')return;
  const copy=lobbyText(),sig=[copy.key,menuError,eligible,busy,getDefault(),lobby.profile?.gender].join('|');
  if(sig===focusSignature)return;focusSignature=sig;
  const target=document.activeElement?.dataset.arcadeAction;
  overlay.hidden=false;overlay.dataset.tone=copy.tone||'neutral';q('[data-headline]').textContent=copy.heading;q('[data-lobby-note]').textContent=menuError||copy.note;
  buttons.replaceChildren();roleList.replaceChildren();
  const choose=!byGender(lobby.profile?.gender)&&view!=='result'&&!online?.invite;
  roleList.hidden=!choose;
  if(choose){
   for(const p of cast){const option=actionButton(p.name,()=>{voluntaryRole=p.gender;previewRoster();showMenu();},{'aria-pressed':String(getDefault()===p.gender),'data-arcade-action':'role-'+p.gender});roleList.append(option);}
  }
  const inv=online?.invite;
  if(view==='result'&&!inv){
   if(cpu)buttons.append(actionButton('再打一局',startCPU,{'data-arcade-action':'cpu'}));
   else if(eligible)buttons.append(actionButton('再战邀请',()=>void perform('invite',{}),{'data-arcade-action':'invite',disabled:busy}));
   buttons.append(actionButton('回到大厅',goMenu,{'data-arcade-action':'back'}));
  }else if(inv?.direction==='incoming'){
   buttons.append(actionButton('接受邀请',()=>void perform('accept',{id:inv.id}),{'data-arcade-action':'accept',disabled:busy}),actionButton('婉拒',()=>void perform('decline',{id:inv.id}),{'data-arcade-action':'decline',disabled:busy}));
  }else if(inv?.direction==='outgoing'){
   buttons.append(actionButton('取消邀请',()=>void perform('cancel',{id:inv.id}),{'data-arcade-action':'cancel',disabled:busy}));
  }else{
   buttons.replaceChildren(actionButton('单人打电脑',startCPU,{'data-arcade-action':'cpu',disabled:!getDefault()}));
   if(eligible)buttons.prepend(actionButton('邀请另一半',()=>void perform('invite',{}),{'data-arcade-action':'invite',disabled:busy}));
  }
  if(target){const same=[...overlay.querySelectorAll('[data-arcade-action]')].find(b=>b.dataset.arcadeAction===target&&!b.disabled);same?.focus({preventScroll:true});}
 }
 function clearInputs(){
  keys.clear();pointers.clear();pulses.clear();held.clear();for(const b of keyButtons.values())b.classList.remove('pressed');
 }
 function rebuild(){
  held.clear();for(const token of [...keys.values(),...pointers.values()])held.add(token);
  for(const [key,b] of keyButtons)b.classList.toggle('pressed',held.has(key));
 }
 function acceptInput(key){if(key!=='left'&&key!=='right'&&key!=='guard'&&key!=='crouch')pulses.add(key);}
 function startCPU(){
  if(!getDefault())return;
  clearTimeout(endTimer);air.fill(false);clearInputs();cpu=true;running=true;paused=false;side=0;view='play';renderAt=0;lastFrame=-1;eventTick=-1;roundKey='';
  screen.classList.remove('paused');screen.dataset.mode='cpu';overlay.hidden=true;q('[data-pause]').hidden=false;q('[data-menu]').hidden=false;
  players[0].querySelector('small').textContent='我';players[1].querySelector('small').textContent='CPU';
  previewRoster();players[1].querySelector('small').textContent='CPU';q('[data-menu]').textContent='返回';sim=engine.reset({mode:'cpu'});screen.focus({preventScroll:true});
 }
 async function perform(op,body){
  if(busy||signal.aborted)return;
  busy=true;menuError='';showMenu();
  try{const s=await onlineOp(op,body,signal);if(!signal.aborted){if(op==='invite'){view='menu';cpu=false;ignoreMatch=matchId;}absorb(s);}}
  catch(e){if(!signal.aborted)status(e.message);}
  finally{busy=false;if(!signal.aborted){focusSignature='';showMenu();}}
 }
 function goMenu(){
  clearTimeout(endTimer);air.fill(false);const id=matchId;if(!cpu&&running&&id)void leave(id);
  if(id)ignoreMatch=id;matchId=null;joined=null;cpu=false;running=false;paused=false;view='menu';brief.textContent='';
  clearInputs();screen.classList.remove('paused');q('[data-invite-alert]').hidden=true;q('[data-pause]').hidden=true;q('[data-menu]').hidden=true;
  previewRoster();sim=engine.reset({mode:'cpu'});focusSignature='';showMenu();overlay.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
 }
 function startOnline(next){
  if(cpu&&running){clearInputs();}
  if(joined?.suspended!==next.suspended&&next.suspended)clearInputs();
  if(next.id!==matchId){
   nextSeq=Number(next.nextSeq)||0;eventTick=-1;lastEvent=-1;lastFrame=-1;lastInput='';lastSent=0;clearInputs();
   screen.focus({preventScroll:true});
  }else nextSeq=Math.max(nextSeq,Number(next.nextSeq)||0);
  cpu=false;joined=next;matchId=next.id;side=next.side;running=true;paused=next.suspended;view='play';overlay.hidden=true;
  screen.dataset.mode='online';screen.classList.toggle('paused',paused);
  q('[data-pause]').hidden=true;q('[data-menu]').hidden=false;q('[data-menu]').textContent='退出对局';
  players.forEach((p,i)=>p.querySelector('small').textContent=i===side?'我':'对方');
  if(next.fighters?.length===2)roster(next.fighters.map(p=>p.gender));
  sim=next.game;onlineTime=performance.now();
  if(next.reason||sim?.phase==='matchEnd')settle();
 }

 function settle(){
  if(view==='result'||view==='ending')return;
  running=false;view='ending';clearInputs();brief.textContent='';q('[data-pause]').hidden=true;
  const finish=()=>{
   endTimer=0;
   if(signal.aborted||view!=='ending')return;
   view='result';focusSignature='';showMenu();
   overlay.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
  };
  // On a completed round, leave the intact final poses visible before the result card.
  endTimer=setTimeout(finish,motion.matches||joined?.reason&&joined.reason!=='finished'?80:570);
 }
 function absorb(next){
  if(!next||typeof next.eligible!=='boolean'||(Number.isFinite(next.serverNow)&&next.serverNow<lastServerAt))return;
  lastServerAt=next.serverNow||lastServerAt;
  online=next;eligible=next.eligible;connected=true;publishInvite(next);if(eligible&&!document.hidden)connectStream();
  q('[data-invite-alert]').hidden=!(cpu&&running&&next.invite?.direction==='incoming');
  if(cpu&&running)return;
  if(next.match&&next.match.id!==ignoreMatch){
   if((view==='result'||view==='ending')&&matchId===next.match.id){joined=next.match;sim=next.match.game;if(view==='result')showMenu();return;}
   startOnline(next.match);
  }else if(!cpu&&running&&matchId&&!next.match&&!leavePending){
   joined={reason:'disconnected'};settle();
  }
  if(!running&&view!=='ending')showMenu();
 }
 async function leave(id){
  if(leavePending)return;
  leavePending=true;ignoreMatch=id;
  try{await fetch('/api/arcade/leave',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({id}),keepalive:true});}
  catch{}finally{leavePending=false;}
 }
 function refresh(){
  clearTimeout(loop);
  if(signal.aborted||document.hidden)return;
  if(!pollFlight){
   pollFlight=true;void onlineOp('state',undefined,signal).then(absorb).catch(e=>{
    if(signal.aborted)return;
    if(e.status===404){eligible=false;showMenu();}
    else{connected=false;if(!running&&eligible===null){eligible=false;showMenu();}}
   }).finally(()=>{pollFlight=false;});
  }
  loop=setTimeout(refresh,streamOK?3500:running&&!cpu?250:eligible===false?8500:1100);
 }
 function connectStream(){
  if(stream||eligible!==true||typeof EventSource!=='function'||signal.aborted)return;
  stream=new EventSource('/api/arcade/events');
  stream.addEventListener('state',e=>{if(signal.aborted)return;try{const next=JSON.parse(e.data);streamOK=true;absorb(next);}catch{}});
  stream.addEventListener('error',()=>{streamOK=false;refresh();});
 }
 function sendInput(now){
  if(!running||cpu||paused||!matchId||!connected||inFlight||document.hidden)return;
  const desired=[...new Set([...held,...pulses])].filter(k=>allControlKeys.has(k)).sort(), encoded=desired.join(',');
  if(encoded===lastInput&&(!encoded||now-lastSent<220))return;
  pulses.clear();lastInput=encoded;lastSent=now;inFlight=true;
  const id=matchId,seq=nextSeq++;
  void onlineOp('input',{id,seq,controls:Object.fromEntries(desired.map(k=>[k,true]))},signal).catch(()=>{
   lastInput='';if(!signal.aborted)refresh();
  }).finally(()=>{inFlight=false;});
 }
 function togglePause(){
  if(!cpu||!running)return;
  paused=!paused;clearInputs();prev=0;screen.classList.toggle('paused',paused);q('[data-pause]').textContent=paused?'继续':'暂停';brief.textContent=paused?'已暂停':phaseText(sim);
 }
 const clickable=e=>e.target.closest?.('button,textarea,input,select,[contenteditable]');
 document.addEventListener('keydown',e=>{
  if((dialog.tagName==='DIALOG'?!dialog.open:dialog.hidden||!dialog.isConnected||document.querySelector('#siteConfirmDialog[open]'))||!running||e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.code==='Space'&&!clickable(e)&&cpu){e.preventDefault();if(!e.repeat)togglePause();return;}
  if(paused||!keyboard[e.code])return;
  e.preventDefault();
  if(!keys.has(e.code)){const k=keyboard[e.code];keys.set(e.code,k);acceptInput(k);rebuild();}
 },{signal});
 document.addEventListener('keyup',e=>{if(keys.delete(e.code))rebuild();},{signal});
 window.addEventListener('blur',()=>{clearInputs();if(cpu&&!paused)togglePause();},{signal});
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){clearInputs();if(cpu&&!paused)togglePause();stream?.close();stream=null;streamOK=false;clearTimeout(loop);}
  else{connectStream();refresh();}
 },{signal});
 for(const [key,b] of keyButtons){
  b.addEventListener('contextmenu',e=>e.preventDefault(),{signal});
  b.addEventListener('pointerdown',e=>{
   if(!running||paused||e.button!==0)return;
   e.preventDefault();b.setPointerCapture(e.pointerId);pointers.set(e.pointerId,key);acceptInput(key);rebuild();
  },{signal});
  for(const name of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(name,e=>{if(pointers.delete(e.pointerId))rebuild();},{signal});
  b.addEventListener('click',e=>{
   if(!running||paused||e.detail!==0)return;
   const temp=Symbol(key);keys.set(temp,key);acceptInput(key);rebuild();
   setTimeout(()=>{if(keys.delete(temp))rebuild();},115);
  },{signal});
 }
 q('[data-pause]').addEventListener('click',()=>{togglePause();screen.focus({preventScroll:true});},{signal});
 q('[data-menu]').addEventListener('click',goMenu,{signal});
 q('[data-invite-alert]').addEventListener('click',goMenu,{signal});
 function phaseText(s){
  if(!s)return '';
  if(s.phase==='ready')return '第 '+s.round+' 局 · 准备';
  if(s.phase==='roundEnd')return s.roundWinner==null?'本局平手':s.roundWinner===side?'你拿下一局！':'对方拿下一局';
  return '';
 }

 function fx(e,poses){
  if(!['hit','block','attack','kiss','land'].includes(e.type)||!Number.isFinite(e.x)||!Number.isFinite(e.y))return;
  if(e.type==='attack'&&e.move!=='special')return;
  const el=document.createElement('i'),tag=e.type==='attack'?'burst':e.type;
  const attack=poses[e.attacker],defend=poses[e.defender],direction=attack?.facing<0?-1:1;
  let x=e.x/960*size.w,y=size.h*.826-e.y/460*size.h;
  if(tag==='hit'||tag==='block'){
   if(defend){
    x=defend.x-direction*defend.height*(tag==='block'?.16:.12);
    y=defend.y-defend.height*(e.move==='heavy'?.40:.55);
   }
  }else if(attack&&tag!=='land'){
   x=attack.x+direction*attack.height*(tag==='kiss'?.16:.19);
   y=attack.y-attack.height*(tag==='kiss'?.73:.53);
  }
  el.className='arcade-fx arcade-'+tag;el.dataset.contact=tag;
  el.style.left=Math.max(3,Math.min(size.w-3,x))+'px';el.style.top=Math.max(7,Math.min(size.h-7,y))+'px';
  if(tag==='kiss'){
   el.dataset.dir=direction<0?'left':'right';
   el.innerHTML='<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M31 51C23 44 9 36 9 23c0-12 15-16 22-5 8-11 23-7 23 5 0 13-14 21-23 28Z"/><path d="M47 20c1-6 7-8 11-4 3 4 0 8-4 10Z"/></svg>';
  }else if(tag==='land'){
   el.innerHTML='<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M7 41q5-7 14-3 7-6 17-1 12-6 20 2-7 8-23 8-16 2-28-6Z"/></svg>';
  }else el.innerHTML='<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 3 37 23 57 11 46 30 63 34 43 40 51 58 34 49 22 62 19 44 3 51 12 34 1 20 20 21Z"/></svg>';
  effects.append(el);
  el.addEventListener('animationend',()=>el.remove(),{once:true,signal});
  setTimeout(()=>el.remove(),motion.matches?145:740);
 }
 function gauge(p,key,val){
  const m=p.querySelector('.arcade-'+key),v=String(Math.round(val));if(m.getAttribute('aria-valuenow')===v)return;
  m.style.setProperty('--fill',val+'%');m.setAttribute('aria-valuenow',v);
 }
 function draw(s,t){
  if(!s)return;
  const now=performance.now(), ticker=s.tick??now, active=running||view==='ending'||view==='result';
  setData(screen,'phase',active?s.phase:'menu');
  const time=String(Math.max(0,Math.ceil(s.timeLeft))).padStart(2,'0');
  if(q('[data-clock]').textContent!==time)q('[data-clock]').textContent=time;
  const round='第 '+s.round+' 局';if(q('[data-round]').textContent!==round)q('[data-round]').textContent=round;
  const nextBrief=running&&!cpu&&!connected?'网络中断，正在重连…':paused&&running?(cpu?'已暂停':'等待对方重连…'):running?phaseText(s):'';
  if(brief.textContent!==nextBrief)brief.textContent=nextBrief;
  const trigger=ticker!==eventTick&&active&&!paused;eventTick=ticker;
  const fresh=trigger?(s.events||[]).filter(e=>{if(cpu||!Number.isFinite(e.eventId))return true;if(e.eventId<=lastEvent)return false;lastEvent=e.eventId;return true;}):[];
  if(!renderState||ticker!==lastFrame){renderState={from:renderState?.at||s.fighters.map(f=>({x:f.x,y:f.y})),to:s.fighters,at:s.fighters.map(f=>({x:f.x,y:f.y}))};lastFrame=ticker;renderAt=t;}
  const reduceMotion=motion.matches;
  let back=null;const paintKey=[canvas.width,canvas.height,size.w,size.h,size.dpr,reduceMotion];
  if(sprites){
   try{back=spriteBufferContext(canvas.width,canvas.height);back.setTransform(size.dpr,0,0,size.dpr,0,0);}
   catch{showStatic();}
  }
  const k=cpu||reduceMotion||!active?1:Math.min(1,(t-renderAt)/58);
  const z=size.h/460, ground=size.h*.826, figHeight=size.h*(size.w<480?.56:.59);
  const poses=[];const grounded=[];
  s.fighters.forEach((f,i)=>{
   const p=players[i],n=parts[i],x=renderState.from[i].x+(f.x-renderState.from[i].x)*k,y=renderState.from[i].y+(f.y-renderState.from[i].y)*k;
   renderState.at[i]={x,y};setStyle(n,'--x',x/960*100+'%');setStyle(n,'--rise',y*z+'px');setStyle(n,'--face',f.facing);setData(n,'action',f.action);setData(n,'pose',f.pose||f.action);
   setData(n,'damage',100-Math.round(f.hp));setFlag(n,'air',f.y>1);
   const wins=p.querySelector('[data-round-wins]'),points=Array.from({length:2},(_,j)=>j<s.wins[i]?'◆':'◇').join(' ');if(wins.textContent!==points)wins.textContent=points;
   gauge(p,'hp',f.hp);gauge(p,'energy',f.energy);
   if(i===side)setFlag(keyButtons.get('special'),'charged',f.energy>=55);
   const rendX=x/960*size.w,rendY=ground-y*z;
   poses[i]={x:rendX,y:rendY,height:figHeight,facing:f.facing};
   if(active&&!paused&&!motion.matches){if(air[i]&&y<1)grounded.push({type:'land',x,y:0});air[i]=y>=1;}
   if(!sprites||!back)return;
   try{
    const sprite=sprites[i],painted=sprite.draw(back,{...poses[i],state:f.pose||f.action,phase:f.actionProgress,actionPhase:f.actionPhase,actionFrame:f.actionFrame,time:(s.tick??t/16.67)/60,damage:(100-f.hp)/100,flash:f.action==='hit',reduceMotion});
    if(!painted||sprite.frame<0){showStatic();return;}
    setData(n,'spriteFrame',sprite.frame);
    // drawWhole is the selected atlas frame and its exact transform. The
    // sprite still evaluates every tick (including its internal landing latch).
    paintKey.push(sprite.frame,rendX,rendY,figHeight,f.facing);
   }
   catch{showStatic();}
  });
  if(sprites&&back){
   const identical=presented?.sprites===sprites&&presented.key.length===paintKey.length&&paintKey.every((value,i)=>Object.is(value,presented.key[i]));
   if(!identical||!screen.classList.contains('sprite-ready')){
    try{presentSprites(canvas.width,canvas.height);presented={sprites,key:paintKey};setFront(true);}
    catch{showStatic();}
   }
  }
  for(const e of [...fresh,...grounded])fx(e,poses);
 }
 function frame(t){
  if(signal.aborted)return;
  if(cpu&&running&&!paused&&prev){
   const input=Object.fromEntries([...held,...pulses].map(key=>[key,true]));pulses.clear();
   sim=engine.step(Math.min(.05,(t-prev)/1000),[input]);if(sim.phase==='matchEnd')settle();
  }
  if(!cpu&&running)sendInput(t);
  draw(sim,t);prev=t;raf=requestAnimationFrame(frame);
 }
 signal.addEventListener('abort',()=>{
  if(!cpu&&running&&matchId)void leave(matchId);clearInputs();stream?.close();clearTimeout(loop);clearTimeout(endTimer);cancelAnimationFrame(raf);resizeWatcher.disconnect();spriteBuffer=null;presented=null;
  dialog.classList.remove('arcade-dialog');lobby.active=Math.max(0,lobby.active-1);lobby.kick?.();
 },{once:true});
 previewRoster();sim=engine.state();showMenu();overlay.querySelector('button:not(:disabled)')?.focus({preventScroll:true});connectStream();refresh();raf=requestAnimationFrame(frame);
 return {beforeLeaveConfirm:clearInputs,leaveWarning:()=>!cpu&&running&&matchId?{title:'退出正在进行的联机对局？',copy:'退出后本局结束，对方获胜。你也可以继续当前对局。',accept:'退出对局'}:null};
}
