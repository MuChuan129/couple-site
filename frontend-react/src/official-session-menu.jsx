import {useLayoutEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {GlassMenu,GlassMenuTrigger,GlassMenuContent,GlassMenuItem} from './vendor/liquid-glass/glass-menu';
import {prepareAlbumGlassEngine} from './vendor/liquid-glass/engine';

const DotIcon=()=> <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="5" cy="12" r="1.65"/><circle cx="12" cy="12" r="1.65"/><circle cx="19" cy="12" r="1.65"/></svg>;
const RowIcon=({name})=><svg className="site-icon" aria-hidden="true" viewBox="0 0 24 24" width="16" height="16"><use href={'#site-'+name}/></svg>;

function guardEarlyActivation(event){
  if(event.type==='keydown'&&event.key!=='Enter'&&event.key!==' ')return;
  const surface=event.currentTarget;
  if(!event.target.closest('[role=menuitem]'))return;
  const list=surface.querySelector('[data-glass-list]');
  if(surface.matches('[data-open]:is([data-glass-off],[data-session-rows-ready])')&&list&&Number(getComputedStyle(list).opacity)>.05)return;
  event.preventDefault();event.stopPropagation();
}

const MENU_PADDING=5;
const MENU_ROW_HEIGHT=40;
const menuGeometry=Object.freeze({
  '--session-menu-padding':MENU_PADDING+'px',
  '--session-menu-row-height':MENU_ROW_HEIGHT+'px',
});

function SessionMenu({admin,logout,share,closedHeight}){
  const [canManage,setCanManage]=useState(!admin.hidden);
  const triggerRef=useRef(null);
  const [triggerHeight,setTriggerHeight]=useState(closedHeight);
  useLayoutEffect(()=>{
    const trigger=triggerRef.current;
    if(!trigger)return;
    const measure=()=>{
      // The native border box ignores the brief swelling of the original GlassMenu.
      const height=trigger.offsetHeight;
      if(height)setTriggerHeight(height);
    };
    measure();
    const sizing=typeof ResizeObserver==='function'?new ResizeObserver(measure):null;
    sizing?.observe(trigger,{box:'border-box'});
    window.addEventListener('resize',measure);
    return ()=>{sizing?.disconnect();window.removeEventListener('resize',measure);};
  },[]);
  useLayoutEffect(()=>{
    const update=()=>setCanManage(!admin.hidden);
    const watch=new MutationObserver(update);
    watch.observe(admin,{attributes:true,attributeFilter:['hidden']});
    update();
    return ()=>watch.disconnect();
  },[admin]);
  // The center of the nearest row meets the ellipsis center. The SDK owns edge
  // collision; the original GlassMenu still grows from the real trigger.
  const sideOffset=-(triggerHeight/2+MENU_PADDING+MENU_ROW_HEIGHT/2);
  return <GlassMenu>
    <GlassMenuTrigger ref={triggerRef} className="space-session-trigger" aria-label="更多操作"><DotIcon/></GlassMenuTrigger>
    <GlassMenuContent className="space-session-menu" data-session-guard="" align="center" sideOffset={sideOffset} style={menuGeometry}
      onClickCapture={guardEarlyActivation} onKeyDownCapture={guardEarlyActivation}>
      {canManage && <GlassMenuItem className="space-session-menu-row" data-glass-item="" onSelect={()=>{if(!admin.hidden)admin.click()}}><RowIcon name="admin"/>后台</GlassMenuItem>}
      <GlassMenuItem className="space-session-menu-row" data-glass-item="" onSelect={()=>share.click()}><RowIcon name="upper"/>分享网址</GlassMenuItem>
      <GlassMenuItem className="space-session-menu-row" data-glass-item="" onSelect={()=>logout.click()}><RowIcon name="logout"/>退出</GlassMenuItem>
    </GlassMenuContent>
  </GlassMenu>;
}

export function mountOfficialSessionMenu(){
  const owner=document.getElementById('spaceSession');
  const fallback=owner?.querySelector('details');
  const admin=owner?.querySelector('#adminLink'), logout=owner?.querySelector('#logout');
  const slot=owner?.querySelector('.space-session-official');
  const share=owner?.querySelector('#shareSiteUrl');
  if(!fallback||!admin||!logout||!share||!slot)return;
  const forced=matchMedia('(forced-colors: active)');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let root=null;
  const native=()=>{
    const focused=slot.contains(document.activeElement)||document.activeElement?.closest('.space-session-menu');
    slot.hidden=true;fallback.hidden=false;const old=root;root=null;old?.unmount();
    if(focused)fallback.querySelector('summary').focus({preventScroll:true});
  };
  const enabled=()=>!forced.matches&&!reduced.matches;
  const sync=async()=>{
    if(!enabled()){if(root)native();return;}
    if(root||fallback.open||fallback.contains(document.activeElement))return;
    await prepareAlbumGlassEngine();
    if(!enabled()||root||fallback.open||fallback.contains(document.activeElement))return;
    try{
      root=createRoot(slot,{onUncaughtError:()=>queueMicrotask(native)});
      const closedHeight=fallback.querySelector('summary')?.offsetHeight||0;
      flushSync(()=>root.render(<SessionMenu admin={admin} logout={logout} share={share} closedHeight={closedHeight}/>));
      if(!slot.querySelector('button'))throw Error('The menu trigger is unavailable');
      slot.hidden=false;fallback.hidden=true;
    }catch{native();}
  };
  for(const query of [forced,reduced])query.addEventListener('change',sync);
  fallback.addEventListener('toggle',sync);
  fallback.addEventListener('focusout',()=>queueMicrotask(sync));
  sync();
}
