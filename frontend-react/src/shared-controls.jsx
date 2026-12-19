// The source button, file picker or select remains the single owner of its action.
import {createRoot} from 'react-dom/client';
import {flushSync,createPortal} from 'react-dom';
import {GlassButton} from './vendor/liquid-glass/glass-button';
import {GlassCard} from './vendor/liquid-glass/glass-card';
import {GlassLayer} from './vendor/liquid-glass/glass-layer';
import {GlassInput} from './vendor/liquid-glass/glass-input';
import {GlassBadge} from './vendor/liquid-glass/pristine/glass-badge';
import {GlassActionButton} from './vendor/liquid-glass/glass-action-button';
import {prepareAlbumGlassEngine,getGlassEngine} from './vendor/liquid-glass/engine';
import {glassButtonProps,registerAlbumOptics} from './album-paper-optics';
import {bindOfficialSelect} from './official-album-controls';
import utilities from 'virtual:control-styles';
import css from './shared-controls.css?inline';

const selectors={
  card:'#daily > button,#homePlay',
  dialog:'#photoRenameDialog',
  select:'#profileGender,[data-personal=gender],#visitDay,#dbField,#dbSize',
  field:'#accountMoodCustom,[data-personal=displayName],[data-personal=inviteId]',
  input:'#registerUsername,#registerDisplayName,#registerInviteId,#profileUsername,#profileDisplayName,#sTitle,#sWelcome,#sSubtitle,#newUser,#newName,#dbQuery,#dbValue,#eventTitle,#eventTitleNew,#photoRenameInput,#wheelAdminName,[data-personal=annivTitle],.travel-edit-fields input,#dailyBody [data-action=invite] input,#dailyBody [data-action=period] input[name=note]',
  check:'#heroDanmakuPermanent,#adminResetConfirm',
  switch:'#accountMoodShare,#dailyBody button[role=switch]',
  tabs:'.diary-tabs,.match3-options,.arcade-roles,#homeCatTools div:has(>button[data-cat-view])',
  menu:'button[data-lg-menu]',
  popover:'.diary-reaction-add',
  group:'[data-lg-sort]',
  action:'[data-lg-action]',
  badge:'.travel-note-help,.travel-manage-privacy,#usersTable .badge,#database h2 .badge,.space-timeline .space-badge,#timeline .space-badge',
  date:'#eventDateNew,#eventDate,[data-personal=annivDate],#dailyBody input[type=date]',
  accordion:'details.tool-login,details.tool-presence-explainer,#database details',
  button:[
    '#login :is(a,#forgotPassword,#togglePassword)','#registerBack','#registerEnterHome',
    '#entryRetry','#miniAccountReload','#restrictedProfileLink','#restrictedAdminLink','#restrictedLinkWechat',
    '#profile :is(button,a)','#accountMoodSave','#pairLink','#app a[href="#overview"]:not(nav a)',
    '#heroDanmakuDialog button','#dailyDialog button:not([data-action=cycleDay],[role=switch])',
    '#diaryDialog :is(.diary-button,.diary-icon,[data-diary-close],.diary-reaction-chip)',
    '#travelChecklistDialog button:is(.travel-button,.travel-paper-export):not(.travel-paper-manage)',
    '.travel-edit button','#albumUploadRetry','#photoRenameDialog button','#photoViewer button',
    '#timeline .timeline-row-action',
    '#siteConfirmDialog:not([data-official-glass-confirm]) button',
    '#playDialog [data-close-dialog]','.mobile-game-back','.match3-ready button',
    '.arcade-lobby-buttons button','.arcade-tools button','[data-reply]','[data-decline-invite]','[data-hide-invite]',
    '#homeRoom :is([data-home-tools],[data-reset],[data-close-dialog],[data-cat-action],[data-cat-photo],[data-cat-pause],[data-cat-speed])',
    '#admin-workbench :is(.btn,#menuToggle,.bar a,#overview .quick a,#adminNav .tab,#dbTables button,#loadRetry)'
  ].join(',')
};
const keys=Object.keys(selectors);
const matches=keys.map(k=>selectors[k]).join(',');
const skip='.lg-kit:not(.lg-dialog,.lg-pane),[data-official-glass-button],[data-personal-glass-button],[data-lg-sort] button,.album-basic-select-slot,[data-album-basic-popup]';
const modes=matchMedia('(prefers-reduced-motion:reduce),(forced-colors:active)');
const attrFilter=['disabled','aria-label','aria-checked','aria-pressed','aria-busy','aria-disabled','open'];
const formLabel=el=>el.getAttribute('aria-label')||({profileGender:'性别',visitDay:'查看日期'})[el.id]||'性别';
const on=(el,type,fn)=>{el.addEventListener(type,fn);return ()=>el.removeEventListener(type,fn);};
function observe(el,fn,subtree=false){
  const watch=new MutationObserver(fn);
  watch.observe(el,{attributes:true,attributeFilter:attrFilter,subtree,childList:subtree});
  return ()=>watch.disconnect();
}
function Face({target,children}){return createPortal(children,target);}

function buttonFace(el,card,draw){
  const release=registerAlbumOptics(el,{useSelf:true});
  el.dataset.lgFace=getComputedStyle(el).position==='static'?'static':'placed';
  if(card){
    draw(createPortal(<GlassCard aria-hidden="true" inert className="lg-kit lg-card" live={false} tint={.42}/>,el));
  }else{
    el.dataset.glassHost='';
    draw(<GlassButton asChild {...glassButtonProps} pull={false}><Face target={el}/></GlassButton>);
  }
  // Some business handlers update textContent. Keep the one existing surface.
  const face=el.querySelector(card?':scope > .lg-card':':scope > canvas');
  const watch=new MutationObserver(()=>{if(face&&!face.parentNode&&el.isConnected)el.prepend(face);});
  watch.observe(el,{childList:true});
  return ()=>{
    watch.disconnect();release();
    if(face&&!face.parentNode)el.prepend(face);
    delete el.dataset.lgFace;
    if(!card){delete el.dataset.glassHost;delete el.dataset.glassReady;}
  };
}

// Only ordinary fields looked up by the form are eligible. No duplicate value,
// password, private form mirror, or second named field is kept in the document.
function textField(el,slot,draw){
  const focus=el===document.activeElement;
  const range=focus?[el.selectionStart,el.selectionEnd]:null;
  if(el.tagName!=='INPUT'||!['text','search'].includes(el.type))throw Error('unsupported field');
  const props={type:el.type,readOnly:el.readOnly,id:el.id||undefined,name:el.name||undefined,required:el.required,disabled:el.disabled,
    maxLength:el.maxLength>0?el.maxLength:undefined,placeholder:el.placeholder,defaultValue:el.value,
    autoComplete:el.autocomplete||'off',pattern:el.pattern||undefined,inputMode:el.inputMode||undefined,
    minLength:el.minLength>0?el.minLength:undefined};
  const liveHeight=el.offsetHeight;
  if(liveHeight)slot.style.setProperty('--field-h',liveHeight+'px');
  draw(<GlassInput {...props} clearable={false} className="lg-field w-full" size="sm"/>);
  const field=slot.querySelector('input');
  for(const {name,value} of el.attributes)if(/^(data-|aria-|title$|autocapitalize$|spellcheck$)/.test(name))field.setAttribute(name,value);
  field.defaultValue=el.defaultValue;field.value=el.value;
  el.replaceWith(slot);
  if(focus){field.focus({preventScroll:true});field.setSelectionRange(...range);}
  return ()=>{
    const active=field===document.activeElement;
    el.value=field.value;el.disabled=field.disabled;el.readOnly=field.readOnly;el.placeholder=field.placeholder;
    for(const name of ['aria-invalid','aria-describedby'])if(field.hasAttribute(name))el.setAttribute(name,field.getAttribute(name));else el.removeAttribute(name);
    slot.replaceWith(el);if(active)el.focus({preventScroll:true});
  };
}

function command(el,slot,draw){
  const sync=()=>draw(<GlassActionButton size="md" {...glassButtonProps} className="lg-command"
    pendingLabel={el.dataset.lgAction==='保存'?'保存中…':'发布中…'} successLabel={'已'+el.dataset.lgAction}
    resetAfter={1100} disabled={el.disabled} onAction={async()=>{
      if(el.disabled||!el.isConnected)throw Error('unavailable');
      el.glassResult=null;el.click();
      const result=el.glassResult;el.glassResult=null;
      if(!result||!await result)throw Error('not saved');
    }}>{el.textContent.trim()}</GlassActionButton>);
  sync();return observe(el,sync);
}

export function startSharedControls(){
  const style=document.createElement('style');
  style.textContent=utilities+'\n'+css;document.head.append(style);
  if(!window.IntersectionObserver)return;
  const alive=new Map(),failed=new WeakSet();
  let loading;
  function stop(el){
    const item=alive.get(el);if(!item)return;
    alive.delete(el);
    view.unobserve(item.slot);item.clean?.();
    const focused=item.slot.contains(document.activeElement);
    item.root?.unmount();item.slot.remove();
    delete el.dataset.lgHidden;
    if(focused&&el.isConnected&&!el.disabled)el.focus({preventScroll:true});
  }
  function mount(el,type){
    if(!el.isConnected||alive.has(el)||modes.matches||failed.has(el)||!getGlassEngine())return;
    const slot=document.createElement(['accordion','tabs','date'].includes(type)?'div':'span');
    slot.className='lg-kit lg-'+type;
    const item={slot,anchor:el};
    alive.set(el,item);
    const fail=()=>{failed.add(el);queueMicrotask(()=>stop(el));};
    const draw=jsx=>{
      if(!alive.has(el))return;
      item.root??=createRoot(slot,{onUncaughtError:fail});
      flushSync(()=>item.root.render(jsx));
    };
    try{
      if(type==='select'){
        const api=bindOfficialSelect(el,{label:formLabel(el),variant:'field'});
        if(api)item.clean=api.destroy;
        return;
      }
      if(type==='button'||type==='card'){item.clean=buttonFace(el,type==='card',draw);return;}
      if(type==='field'){
        const active=el===document.activeElement;
        // Keep the live control and all validation, autofill and selection state.
        slot.dataset.glassHost='';
        el.before(slot);
        draw(<GlassLayer material="clear" tint={.3} swell={false}/>);
        slot.append(el);if(active)el.focus({preventScroll:true});
        item.anchor=slot;item.clean=()=>slot.before(el);
        return;
      }
      if(type==='input'){item.clean=textField(el,slot,draw);item.anchor=slot;return;}
      if(type==='badge'){
        const name=el.textContent.trim();
        if(!name||name.length>9){alive.delete(el);return;}
        slot.style.setProperty('--marker-w',Math.max(52,Math.min(112,el.offsetWidth))+'px');
        // The optical layer has no scrolling ink. Use real text once, above it.
        draw(<><GlassBadge className="lg-marker" speed={0} dotColor="transparent">{''}</GlassBadge>
          <span className="lg-status-text">{name}</span></>);
      }else if(type==='action')item.clean=command(el,slot,draw);
      else{
        const adapter=extras[type];
        if(!adapter)throw Error(type);
        item.clean=adapter(el,slot,draw,{observe,on});
        if(type==='dialog')el.addEventListener('close',()=>stop(el),{once:true});
      }
      if(type!=='date'&&type!=='dialog'){
        const focused=el.contains(document.activeElement);
        el.after(slot);
        el.dataset.lgHidden='';
        if(type==='badge')view.observe(slot);
        if(focused)slot.querySelector('[aria-checked=true],button,[tabindex]')?.focus({preventScroll:true});
      }
    }catch{fail();}
  }

  let extras;
  const show=async el=>{
    if(modes.matches||alive.has(el)||failed.has(el)||!el.isConnected||el.closest(skip))return;
    const type=keys.find(k=>el.matches(selectors[k]));
    if(!type||el.matches('[data-glass-host]'))return;
    await prepareAlbumGlassEngine();
    if(!getGlassEngine()||!el.isConnected||modes.matches)return;
    if(!['card','button','select','badge','input','field','action'].includes(type)){
      try{extras??=await (loading??=import('./extra-controls.jsx'));}catch{loading=null;return;}
    }
    if(!el.getClientRects().length||el.matches('.arcade-roles:empty')||el.closest('[hidden]')||el.closest(skip))return;
    mount(el,type);
  };
  const view=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(target.matches('.lg-badge')){
        if(!isIntersecting&&target.previousElementSibling)stop(target.previousElementSibling);
      }else if(isIntersecting)void show(target);
      else if(target.hasAttribute('data-lg-face')&&!target.matches(':focus-visible'))stop(target);
    }
  },{rootMargin:'56px'});
  function add(el){
    if(el.closest(skip)||el.closest('.diary-tabs,.arcade-roles,.match3-options')&&el.matches('button'))return;
    view.observe(el);
  }
  function scan(el){
    if(el.nodeType!==1||el.matches('canvas,svg,path,option,tr:empty,.lg-kit')||el.closest('.lg-kit,.match3-board,.arcade-controls'))return;
    if(el.matches(matches))add(el);
    if(el.childElementCount)el.querySelectorAll(matches).forEach(add);
  }
  function sweep(){
    for(const [el,item] of alive)if(!item.anchor.isConnected){view.unobserve(el);stop(el);}
  }
  let pending=false;
  new MutationObserver(records=>{
    for(const {target,addedNodes,removedNodes} of records){
      if(target.closest('.lg-kit,.match3-board,#heroTrack,.arcade-controls,#dbRows,#dbSchema')||!addedNodes.length&&!removedNodes.length)continue;
      for(const node of addedNodes)scan(node);
      if(target.matches('.arcade-roles')){if(target.hidden||!target.childElementCount)stop(target);else view.observe(target);}
      if(!pending&&removedNodes.length&&Array.from(removedNodes).some(n=>n.nodeType===1&&n.tagName!=='CANVAS')){
        pending=true;queueMicrotask(()=>{pending=false;sweep();});
      }
    }
  }).observe(document.body,{childList:true,subtree:true});
  modes.addEventListener('change',()=>{
    view.disconnect();
    if(modes.matches){for(const el of [...alive.keys()])stop(el);}
    else document.querySelectorAll(matches).forEach(el=>{if(!el.closest(skip))view.observe(el);});
  });
  scan(document.body);
}
