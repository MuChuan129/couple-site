
const catalog=Object.freeze({
 match:{title:'开心三消',hash:'#game-match',load:()=>import('/match-three.js').then(m=>m.mountMatchThree)},
 arcade:{title:'拳皇 PK',hash:'#game-arcade',load:()=>import('/arcade.js').then(m=>m.mountArcade)},
});
const isMobile=matchMedia('(max-width: 600px), (max-height: 550px) and (orientation: landscape) and (hover: none) and (pointer: coarse)');
// Arcade touch entry uses the same full-screen game shell at wider viewports.
// Existing games and actual mouse entry on hybrid devices keep their old rule.
const coarsePointer=matchMedia('(pointer: coarse)'),noHover=matchMedia('(hover: none)');
function arcadeTouchShell(kind,{touchInput=false,fromRoute=false}={}){
 if(kind!=='arcade')return false;
 const state=history.state,owned=fromRoute&&state?.coupleMobileGame==='arcade'&&Number.isSafeInteger(state?.session);
 return touchInput===true||coarsePointer.matches||(navigator.maxTouchPoints>0&&noHover.matches)||(owned&&!isMobile.matches);
}
const blockedHash=(h)=>Object.keys(catalog).find(key=>catalog[key].hash===h);
let installed=false,page,stage,title,back,active=null,pendingReturn=null,styleTask,broken=false,serial=0;
function loadStyle(){
 if(styleTask)return styleTask;
 styleTask=new Promise((resolve,reject)=>{
  const style=document.createElement('link');style.rel='stylesheet';style.href='/mobile-games.css';
  style.onload=resolve;style.onerror=()=>{style.remove();styleTask=null;reject(Error('Mobile game style unavailable'));};
  document.head.append(style);
 });
 return styleTask;
}
function launcher(kind){return document.querySelector('#app [data-play="'+kind+'"]');}
function makeShell(app){
 const root=document.createElement('section');root.dataset.gameShell='';root.id='coupleMobileGame';
 root.hidden=true;root.setAttribute('aria-labelledby','coupleMobileGameTitle');
 root.innerHTML='<header class="mobile-game-bar"><button type="button" class="mobile-game-back" data-ui-button="secondary"><svg viewBox="0 0 20 20" aria-hidden="true" width="18" height="18"><path d="m12 4-6 6 6 6M6 10h11" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg><span>返回</span></button><h2 id="coupleMobileGameTitle" tabindex="-1"></h2></header><div class="mobile-game-stage" data-game-stage></div>';
 app.append(root);return root;
}
function isOurState(state,round){return state?.coupleMobileGame===round.kind&&state?.session===round.id;}
function currentKind(){return blockedHash(location.hash);}
function makeVisible(round){
 if(active!==round||round.controller.signal.aborted)return;
 const siblings=[...page.parentElement.children].filter(n=>n!==page&&n.tagName!=='DIALOG');
 for(const node of siblings)if(!node.inert){node.inert=true;round.inerted.push(node);}
 title.textContent=catalog[round.kind].title;page.dataset.gameKind=round.kind;
 document.body.classList.add('couple-mobile-game-open');page.hidden=false;page.scrollTop=0;
 const note=document.createElement('p');note.className='mobile-game-message';note.role='status';note.textContent='正在打开游戏…';
 stage.replaceChildren(note);title.focus({preventScroll:true});
}
function restoreLaunch(round){
 if(!round)return;
 requestAnimationFrame(()=>{
  // Browser Back can finish after the game shell is hidden. Restore only once the
  // history entry has settled and do not steal focus from another game or dialog.
  if(active||pendingReturn!==round||currentKind())return;
  pendingReturn=null;
  if(document.querySelector('dialog[open]')||document.body.classList.contains('couple-wheel-standalone'))return;
  if(round.restoreScroll)window.scrollTo({left:round.x,top:round.y,behavior:'instant'});
  const opener=round.opener?.isConnected?round.opener:launcher(round.kind);
  opener?.focus({preventScroll:true});
 });
}
function cleanup(round){
 if(active!==round)return;
 active=null;round.controller.abort();stage.replaceChildren();page.hidden=true;delete page.dataset.gameKind;
 document.body.classList.remove('couple-mobile-game-open');
 for(const node of round.inerted)node.inert=false;
 pendingReturn=round;restoreLaunch(round);
}
function exit(round){
 if(active!==round)return;
 const expected=location.hash===catalog[round.kind].hash&&isOurState(history.state,round);
 cleanup(round);
 if(expected&&round.ownsHistory)history.back();
 else if(currentKind())history.replaceState(null,'','#play');
}
async function requestLeave(){
 const round=active;if(!round||round.asking)return;
 const policy=round.mount?.leaveWarning?.();
 if(!policy){exit(round);return;}
 round.asking=true;round.mount?.beforeLeaveConfirm?.();
 try{
  const service=window.SpaceConfirm;
  if(!service?.open)return;
  const accepted=await service.open({...policy,trigger:back,fallback:()=>round.opener,run:async()=>{}});
  if(accepted)exit(round);
 }finally{round.asking=false;}
}
async function launch(round){
 try{
  await loadStyle();
  if(active!==round)return;
  makeVisible(round);
  const mount=await catalog[round.kind].load();
  if(active!==round)return;
  round.mount=await mount(stage,round.controller.signal);
 }catch{
  if(active!==round)return;
  if(page.hidden){
   if(round.touchArcade){
    if(isOurState(history.state,round))history.replaceState(null,'','#play');
    cleanup(round);
    (round.onTouchFailure??(()=>window.toast?.('拳皇独立页暂时无法打开，请刷新页面后重试。')))();return;
   }
   broken=true;
   if(isOurState(history.state,round)){history.replaceState(null,'','#play');}
   cleanup(round);round.opener?.click();return;
  }
  const note=document.createElement('p');note.className='mobile-game-message';note.role='status';note.textContent='游戏还没加载，请返回重试。';
  stage.replaceChildren(note);back.focus({preventScroll:true});
 }
}
function begin(kind,{fromRoute=false,touchInput=false,onTouchFailure}={}){
 const touchArcade=arcadeTouchShell(kind,{fromRoute,touchInput});
 if(!installed||broken||!Object.hasOwn(catalog,kind))return false;
 if(active)return true;
 if(!isMobile.matches&&!touchArcade)return false;
 const state=history.state,owned=fromRoute&&state?.coupleMobileGame===kind&&Number.isSafeInteger(state?.session);
 const op=launcher(kind);
 const round={kind,touchArcade,onTouchFailure:touchArcade?onTouchFailure:undefined,id:owned?state.session:++serial,controller:new AbortController(),opener:op,
  x:window.scrollX,y:window.scrollY,ownsHistory:!fromRoute||owned,restoreScroll:!fromRoute,inerted:[],mount:null,asking:false};
 if(!fromRoute)history.pushState({coupleMobileGame:kind,session:round.id},'',catalog[kind].hash);
 pendingReturn=null;active=round;void launch(round);return true;
}
function syncRoute(){
 if(!installed)return;
 const target=currentKind();
 if(!active){if(target&&(isMobile.matches||arcadeTouchShell(target,{fromRoute:true})))begin(target,{fromRoute:true});else restoreLaunch(pendingReturn);return;}
 const round=active;
 if(target===round.kind)return;
 if(!round.mount?.leaveWarning?.()){cleanup(round);if(target&&(isMobile.matches||arcadeTouchShell(target,{fromRoute:true})))begin(target,{fromRoute:true});return;}
 // Back/swipe already changed the address. Reinstate this in-document entry
 // while the same accessible confirmation asks whether to leave.
 history.pushState({coupleMobileGame:round.kind,session:round.id},'',catalog[round.kind].hash);
 round.ownsHistory=true;
 void requestLeave();
}
export function installMobileGames(){
 if(installed)return;
 const app=document.getElementById('app');if(!app)return;
 page=makeShell(app);stage=page.querySelector('[data-game-stage]');title=page.querySelector('h2');back=page.querySelector('button');
 installed=true;
 window.CoupleMobileGames=Object.freeze({open:begin});
 back.addEventListener('click',()=>void requestLeave());
 document.addEventListener('keydown',e=>{
  if(!active||page.hidden||e.key!=='Escape'||e.defaultPrevented||document.querySelector('dialog[open]'))return;
  e.preventDefault();void requestLeave();
 });
 window.addEventListener('popstate',syncRoute);
 window.addEventListener('hashchange',syncRoute);
 syncRoute();
}
