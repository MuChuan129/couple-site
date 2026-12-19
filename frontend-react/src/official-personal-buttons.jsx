import {createPortal,flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {GlassButton} from './vendor/liquid-glass/glass-button';
import {GlassCard} from './vendor/liquid-glass/glass-card';
import {getGlassEngine,prepareAlbumGlassEngine} from './vendor/liquid-glass/engine';
import {glassButtonProps,registerAlbumOptics} from './album-paper-optics';

// The existing button keeps its label and all event/submit/keyboard semantics. The
// official asChild branch supplies only the optical layer to that same native host.
function NativeButtonFace({source,children}){
  return createPortal(children,source);
}

const installed=new WeakSet();
const marker='button[data-official-glass-button]';
const variants=new Set(['primary','secondary','danger','icon']);
const cardHosts='.personal-home-feature-grid > [data-official-glass-card-host]';
const cardAction=':scope > button.personal-home-feature[data-official-glass-card]';
const cardStyle=Object.freeze({position:'absolute',inset:0,zIndex:-1,pointerEvents:'none',borderRadius:'inherit'});
const cardOptics=Object.freeze({cursorLight:false,reflection:0});
const personalSelector=[
  '.personal-home-intro__nav > button[data-personal-glass-button]',
  'form[data-personal="inviteForm"] > button[data-personal-glass-button]',
  'button[data-personal="reload"][data-personal-glass-button]',
].join(',');
const logoutSelector='button#miniAccountLogout[data-personal-glass-button]';
const timelineSelector='#eventEditorCancel[data-official-glass-button],button[type="submit"][data-official-glass-button]';
const adminSelector='#createUser[data-official-glass-button],#usersTable button[data-official-glass-button]:is([data-toggle],[data-issue-reset],[data-delete])';
const resetSelector='#adminResetClose[data-official-glass-button],#adminResetGenerate[data-official-glass-button]';

export function mountOfficialNativeButtons(){
  const body=document.body;
  if(!body||installed.has(body)||typeof IntersectionObserver!=='function')return;
  const admin=body.matches('#admin-workbench[data-glass-page="admin"]');
  const spacePage=body.dataset.glassPage==='space';
  const register=body.dataset.glassPage==='register'&&location.pathname==='/register';
  if(!admin&&!spacePage&&!register)return;
  const shell=spacePage?document.getElementById('miniAccountOnly'):null;
  const personal=shell?.querySelector('#privatePersonalSpace');
  const app=spacePage?document.getElementById('app'):null;
  const recovery=spacePage?document.getElementById('passwordResetDialog'):null;
  const registerForm=register?document.getElementById('registerForm'):null;
  const timelineDialog=app?document.querySelector('#eventDialog'):null;
  const timelineForm=timelineDialog?document.getElementById('eventEditor'):null;
  const adminLayout=admin?body.querySelector('main.layout'):null;
  const adminUsers=adminLayout?.querySelector('#users');
  const adminReset=adminUsers?document.getElementById('adminResetDialog'):null;
  if(!personal&&!timelineForm&&!adminUsers&&!recovery&&!registerForm)return;
  installed.add(body);
  const modes=['(forced-colors: active)','(prefers-reduced-motion: reduce)'].map(q=>matchMedia(q));
  const mounted=new Map(),observed=new Set(),near=new Set(),failed=new WeakSet();
  let frame=null,preparing=false,unavailable=false,timelineSurface=null,confirmDialog=null;
  const supported=()=>modes.every(mode=>!mode.matches);
  const visible=button=>button.isConnected&&!button.closest('[hidden]')&&button.getClientRects().length>0;
  const actionableDialog=dialog=>dialog instanceof HTMLDialogElement&&dialog.open&&!dialog.closest('[hidden],[inert]');
  const admittedAdmin=()=>Boolean(adminLayout&&!adminLayout.inert&&!adminLayout.closest('[hidden],[inert]'));

  // These are only the pre-existing, explicitly opted-in business controls.
  // Nothing here creates a button, reads an account, or determines permissions.
  function collect(){
    const result=new Map();
    function add(button,host,size,{legacy=false,waiting=null}={}){
      if(!(button instanceof HTMLButtonElement)||!visible(button)||button.hasAttribute('data-official-glass-card'))return;
      if(!legacy&&(!button.matches(marker)||!variants.has(button.dataset.officialGlassButton)))return;
      result.set(button,{kind:'button',host,size,legacy,waiting});
    }
    function addScope(scope,size,waiting){
      for(const button of scope.querySelectorAll(marker))add(button,scope,size,{waiting});
    }
    if(shell?.isConnected&&personal?.isConnected&&!shell.hidden&&!personal.hidden&&personal.classList.contains('personal-home')){
      const waiting=()=>personal.inert;
      const context={legacy:true,waiting};
      for(const button of personal.querySelectorAll(personalSelector))add(button,personal,'md',context);
      add(shell.querySelector(logoutSelector),personal,'md',context);
      for(const button of personal.querySelectorAll(marker)){
        const dialog=button.closest('dialog');
        if(dialog&&!actionableDialog(dialog))continue;
        if(!result.has(button))add(button,dialog||personal,'md',{waiting});
      }
      for(const host of personal.querySelectorAll(cardHosts)){
        const actions=host.querySelectorAll(cardAction);
        const action=actions.length===1?actions[0]:null;
        if(action&&visible(action))result.set(action,{kind:'card',host,waiting});
      }
    }
    if(actionableDialog(recovery))addScope(recovery,'md',()=>recovery.querySelector('form')?.getAttribute('aria-busy')==='true');
    if(registerForm&&!registerForm.closest('[hidden],[inert]')){
      // The already gated registration page controls visibility, disabled and busy.
      // Busy/disabled in flight stays with the same native submit control.
      const ready=registerForm.querySelector('#registerSubmit');
      if(ready&&(!ready.disabled||mounted.has(ready)))addScope(registerForm,'md',()=>registerForm.getAttribute('aria-busy')==='true');
    }
    if((spacePage||admittedAdmin())){
      const next=body.querySelector(':scope > dialog#siteConfirmDialog.site-confirm');
      if(next!==confirmDialog){
        confirmChanges.disconnect();
        confirmDialog=next;
        if(next)confirmChanges.observe(next,{subtree:true,childList:true,attributes:true,
          attributeFilter:['open','hidden','inert','data-official-glass-confirm','data-official-glass-button','data-glass-ready']});
      }
      if(actionableDialog(next)&&next.hasAttribute('data-official-glass-confirm')){
        for(const button of next.querySelectorAll('#siteConfirmCancel,#siteConfirmAccept'))add(button,next,'md');
      }
    }
    if(timelineForm){
      // The one real form moves between the existing top-layer dialog and the
      // official portal. Rebind only if its actual drawing surface changes.
      const next=timelineForm.closest('#eventDialog,#eventPopover');
      if(next!==timelineSurface){
        timelineChanges.disconnect();
        timelineSurface=next;
        if(next&&next!==timelineDialog)timelineChanges.observe(next,{attributes:true,
          attributeFilter:['data-open','hidden','inert','aria-hidden']});
      }
      const open=next===timelineDialog?next?.open:next?.matches('#eventPopover[data-open][data-ui-surface="glass-form"]:not([aria-hidden="true"])');
      if(open&&app?.getClientRects().length&&!timelineForm.closest('[hidden],[inert]')){
        const waiting=()=>timelineForm.getAttribute('aria-busy')==='true';
        for(const button of timelineForm.querySelectorAll(timelineSelector))add(button,next,'md',{waiting});
      }
    }
    // The actual admin app removes layout inert only after its own authorization.
    if(adminUsers?.classList.contains('active')&&admittedAdmin()){
      for(const button of adminUsers.querySelectorAll(adminSelector))add(button,adminUsers,'sm');
      if(adminReset?.open&&!adminReset.closest('[hidden],[inert]'))for(const button of adminReset.querySelectorAll(resetSelector))add(button,adminReset,'sm');
    }
    return result;
  }

  function schedule(){
    if(frame!==null)return;
    frame=requestAnimationFrame(()=>{frame=null;sync();});
  }
  function tearDown(button){
    const record=mounted.get(button);
    if(!record)return;
    mounted.delete(button);clearTimeout(record.timer);
    if(record.kind==='card'){
      delete record.host.dataset.officialGlassCardReady;
      delete record.host.dataset.officialGlassCardMounted;
    }else{
      if(record.legacy)delete button.dataset.personalGlassMounted;
      delete button.dataset.officialGlassMounted;
    }
    try{record.root.unmount();}catch{}
    record.release?.();
    if(record.kind==='button'){
      delete button.dataset.glassHost;
      delete button.dataset.glassReady;
    }
  }
  function fail(button,record){
    if(mounted.get(button)!==record)return;
    failed.add(button);
    tearDown(button);
  }
  function trackPaint(button,record){
    const ready=record.face.hasAttribute('data-glass-ready');
    if(record.kind==='card')record.host.toggleAttribute('data-official-glass-card-ready',ready);
    if(ready){
      record.painted=true;clearTimeout(record.timer);record.timer=null;
    }else if(!near.has(button)||document.hidden||record.waiting?.()){
      clearTimeout(record.timer);record.timer=null;
    }else if(record.timer===null){
      // The native style remains visible until the real renderer marks readiness.
      // Give transient context/remeasurement changes a moment to settle.
      record.timer=setTimeout(()=>{
        record.timer=null;
        if(near.has(button)&&visible(button)&&!document.hidden&&!record.waiting?.()&&!record.face.hasAttribute('data-glass-ready'))fail(button,record);
      },record.painted?220:3500);
    }
  }
  function enhance(button,context){
    if(button.hasAttribute('data-glass-host'))return;
    let record;
    try{
      const root=createRoot(document.createElement('div'),{onUncaughtError:()=>queueMicrotask(()=>fail(button,record))});
      record={...context,root,timer:null,painted:false,release:null,face:null};
      mounted.set(button,record);
      if(context.kind==='card'){
        // Only an inert, aria-hidden sibling is new. The interactive feature tile,
        // its label/content and its event target do not enter React or the renderer.
        const host=context.host;
        flushSync(()=>root.render(createPortal(
          <GlassCard data-official-glass-card-face="" className="official-glass-card-face"
            aria-hidden="true" inert material="clear" live={false} style={cardStyle} optics={cardOptics}/>,host
        )));
        record.face=host.querySelector(':scope > [data-official-glass-card-face]');
        if(!record.face)throw Error('Official card surface did not mount');
        record.release=registerAlbumOptics(record.face,{useSelf:true});
        host.dataset.officialGlassCardMounted='';
      }else{
        record.face=button;
        record.release=registerAlbumOptics(button,{useSelf:true});
        button.dataset.glassHost='';
        button.dataset.officialGlassMounted='';
        if(context.legacy)button.dataset.personalGlassMounted='';
        // Same optical component, same fixed synthetic paper, no native actions
        // or text passed into React.
        flushSync(()=>root.render(
          <GlassButton asChild size={context.size} {...glassButtonProps} pull={false}>
            <NativeButtonFace source={button}/>
          </GlassButton>
        ));
      }
      if(!record.face.querySelector(':scope > canvas[aria-hidden="true"]'))throw Error('Official glass layer did not mount');
      trackPaint(button,record);
    }catch{
      failed.add(button);
      if(record)tearDown(button);
    }
  }
  function warm(){
    if(preparing||unavailable)return;
    preparing=true;
    Promise.resolve().then(prepareAlbumGlassEngine).then(()=>{
      unavailable=!getGlassEngine();
    },()=>{unavailable=true;}).finally(()=>{
      preparing=false;schedule();
    });
  }
  function sync(){
    const candidates=collect();
    for(const button of observed)if(!candidates.has(button)){
      view.unobserve(button);observed.delete(button);near.delete(button);
    }
    for(const button of candidates.keys())if(!observed.has(button)){
      observed.add(button);view.observe(button);
    }
    for(const [button,record] of mounted){
      const next=candidates.get(button);
      if(next?.host!==record.host||next.kind!==record.kind||!supported()||!visible(button))tearDown(button);
      else trackPaint(button,record);
    }
    if(!supported()||document.hidden||unavailable)return;
    for(const [button,context] of candidates){
      if(!near.has(button)||mounted.has(button)||failed.has(button)||context.waiting?.())continue;
      if(getGlassEngine())enhance(button,context);
      else warm();
    }
  }

  const view=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(isIntersecting&&observed.has(target))near.add(target);
      else near.delete(target);
    }
    schedule();
  },{rootMargin:'80px 0px'});
  const changes=new MutationObserver(schedule),timelineChanges=new MutationObserver(schedule),confirmChanges=new MutationObserver(schedule);
  if(spacePage||admin)new MutationObserver(schedule).observe(body,{childList:true});
  const attrs=['hidden','inert','class','open','disabled','aria-busy','data-personal-glass-button','data-official-glass-button',
    'data-official-glass-card','data-official-glass-card-host','data-glass-ready'];
  for(const root of [shell,timelineForm,adminUsers,adminReset,recovery,registerForm])if(root)changes.observe(root,
    {subtree:true,childList:true,attributes:true,attributeFilter:attrs});
  if(timelineDialog)changes.observe(timelineDialog,{childList:true,attributes:true,attributeFilter:['open','hidden','inert']});
  if(app)changes.observe(app,{attributes:true,attributeFilter:['hidden','style','inert']});
  if(adminLayout)changes.observe(adminLayout,{attributes:true,attributeFilter:['hidden','inert']});
  for(const mode of modes)mode.addEventListener('change',schedule);
  document.addEventListener('visibilitychange',schedule);
  window.addEventListener('pagehide',()=>{
    if(frame!==null)cancelAnimationFrame(frame);
    frame=null;
    for(const button of mounted.keys())tearDown(button);
  });
  window.addEventListener('pageshow',schedule);
  schedule();
}
