import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {GlassButton} from './vendor/liquid-glass/glass-button';
import {prepareAlbumGlassEngine,getGlassEngine} from './vendor/liquid-glass/engine';
import {glassButtonProps,registerAlbumOptics} from './album-paper-optics';
import {bindOfficialSelect} from './official-album-controls';

// The authenticated feature owns the only action listener, native form controls and close/return policy.
// This optional layer never receives the checklist model and never inspects the paper or any avatar.
let installed=false;
export function startTravelControls(){
  if(installed)return;installed=true;
  const forced=matchMedia('(forced-colors: active)'),gentle=matchMedia('(prefers-reduced-motion: reduce)');
  let dialog=null,field=null,adapter=null,button=null,serial=0,pending=null,unavailable=false;
  const allowed=()=>!forced.matches&&!gentle.matches;
  function clearSelect(){const was=adapter;adapter=null;field=null;was?.destroy();}
  function clearButton(){
    ++serial;pending=null;
    if(!button)return;
    const {host,source,root,slot,release,observer,timer,face}=button;button=null;
    const wasFocused=face===document.activeElement;
    observer.disconnect();clearTimeout(timer);delete host.dataset.travelButtonEnhanced;
    release();try{root.unmount();}finally{slot.remove();}
    if(wasFocused&&dialog?.open&&!source.disabled&&!host.hidden)source.focus({preventScroll:true});
  }
  function clearAll(){clearSelect();clearButton();dialog=null;}
  function connectButton(){
    const source=dialog?.querySelector('[data-travel-manage-source]'),host=source?.parentElement;
    if(!source||!dialog.open||!allowed()||unavailable){clearButton();return;}
    // A management round trip hides the toolbar; keep its already painted constant
    // button so Back returns focus to the same surface, not a short-lived fallback.
    if(host.hidden||source.hidden){if(!button||dialog.dataset.travelView!=='manage')clearButton();return;}
    if(button?.source===source||pending===source||document.activeElement===source)return;
    clearButton();const token=serial;pending=source;
    Promise.resolve().then(prepareAlbumGlassEngine).then(()=>{
      if(serial!==token)return;
      pending=null;
      if(!getGlassEngine()||!allowed()||!dialog?.open||!host.isConnected||source.hidden||host.hidden||document.activeElement===source)return;
      const slot=document.createElement('span');slot.className='travel-official-button-slot';host.append(slot);
      const root=createRoot(slot);let release=null;
      try{
        flushSync(()=>root.render(<GlassButton type="button" size="sm" {...glassButtonProps} pull={false}
          className="travel-official-manage" aria-label="管理清单" onClick={()=>{
            if(dialog?.open&&!source.disabled&&!source.hidden&&!host.hidden)source.click();
          }}>管理清单</GlassButton>));
        const face=slot.querySelector('button[data-glass-host]');if(!face)throw Error('button unavailable');
        release=registerAlbumOptics(face,{useSelf:true});
        const update=()=>{face.disabled=source.disabled;};
        const observer=new MutationObserver(update);observer.observe(source,{attributes:true,attributeFilter:['disabled']});
        // Fallback is still usable when an initialized renderer loses its context.
        const timer=setTimeout(()=>{
          if(button?.face===face&&dialog?.open&&!host.hidden&&!face.hasAttribute('data-glass-ready')){
            unavailable=true;clearButton();
          }
        },3500);
        button={host,source,root,slot,face,release,observer,timer};
        update();host.dataset.travelButtonEnhanced='';
      }catch{
        release?.();root.unmount();slot.remove();delete host.dataset.travelButtonEnhanced;unavailable=true;
      }
    }).catch(()=>{if(serial===token){pending=null;unavailable=true;}});
  }
  function sync(el){
    if(!el?.open)return;
    if(dialog&&dialog!==el)clearAll();
    dialog=el;connectButton();
    const next=el.querySelector('.travel-select-field select[data-travel-select]');
    if(next===field){adapter?.refresh();return;}
    clearSelect();if(!next)return;
    field=next;adapter=bindOfficialSelect(next,{variant:'travel',label:next.getAttribute('aria-label')});
  }
  document.addEventListener('couple:travel-controls',event=>{
    const el=event.target;
    if(!(el instanceof HTMLDialogElement)||el.id!=='travelChecklistDialog')return;
    const {op,source}=event.detail||{};
    if(op==='stop'&&el===dialog){clearAll();return;}
    if(op==='reset'&&el===dialog){clearSelect();return;}
    if(op==='sync'){sync(el);return;}
    if(op==='focus'&&el===dialog&&source){
      if(field===source&&adapter){adapter.focus();event.preventDefault();}
      else if(button?.source===source){button.face.focus({preventScroll:true});event.preventDefault();}
    }
  });
  document.addEventListener('focusout',event=>{
    if(event.target?.matches?.('[data-travel-manage-source]'))queueMicrotask(connectButton);
  });
  for(const mode of [forced,gentle])mode.addEventListener('change',()=>{if(dialog?.open)connectButton();});
  const open=document.querySelector('#travelChecklistDialog[open]');if(open)sync(open);
}
