
import {useContext,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal,flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {
  GlassPopover,GlassPopoverTrigger,GlassPopoverContent,GlassPopoverTitle,GlassPopoverClose
} from './vendor/liquid-glass/glass-popover';
import {GlassPopupAnchor,GlassPopupContext} from './vendor/liquid-glass/glass-popup';
import {getGlassEngine,prepareAlbumGlassEngine} from './vendor/liquid-glass/engine';

const installed=new WeakSet();
const symbol=(id)=><svg className="site-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><use href={'#site-'+id}/></svg>;


function keepTimelineInView(panel,editTarget){
  let x=0,y=0,frame=0,height=0,layoutTimer=0;
  const viewport=window.visualViewport;
  const margin=12;
  const fit=(start,size,min,max)=>Math.max(min,Math.min(start,Math.max(min,max-size)))-start;
  function align(){
    frame=0;
    if(!panel.isConnected||!panel.matches('[data-open]'))return;
    const viewX=viewport?.offsetLeft||0,viewY=viewport?.offsetTop||0;
    const viewW=viewport?.width||window.innerWidth,viewH=viewport?.height||window.innerHeight;
    if(Math.abs(height-viewH)>.5){
      height=viewH;
      panel.style.setProperty('--timeline-visible-height',height.toFixed(1)+'px');
    }
    const r=panel.getBoundingClientRect();
    if(!r.width||!r.height)return;
    const nx=Math.round(fit(r.left-x,r.width,viewX+margin,viewX+viewW-margin));
    const ny=Math.round(fit(r.top-y,r.height,viewY+margin,viewY+viewH-margin));
    if(nx!==x){x=nx;panel.style.setProperty('--timeline-offset-x',x+'px');}
    if(ny!==y){y=ny;panel.style.setProperty('--timeline-offset-y',y+'px');}
  }
  const next=()=>{if(!frame)frame=requestAnimationFrame(align);};
  const afterLayout=()=>{
    next();clearTimeout(layoutTimer);
    layoutTimer=setTimeout(next,90);
  };
  const onScroll=event=>{if(!(event.target instanceof Node)||!panel.contains(event.target))afterLayout();};
  const boundary=new IntersectionObserver(afterLayout,{threshold:[0,.85,1]});
  boundary.observe(panel);
  const trigger=editTarget||document.getElementById('addEvent');
  if(trigger)boundary.observe(trigger);
  const resize=new ResizeObserver(next);
  const position=new MutationObserver(next);
  resize.observe(panel);
  position.observe(panel,{attributes:true,attributeFilter:['style','data-side','data-open']});
  window.addEventListener('scroll',onScroll,{capture:true,passive:true});
  window.addEventListener('resize',next,{passive:true});
  viewport?.addEventListener('resize',next,{passive:true});
  viewport?.addEventListener('scroll',next,{passive:true});
  next();
  return ()=>{
    cancelAnimationFrame(frame);clearTimeout(layoutTimer);
    resize.disconnect();position.disconnect();boundary.disconnect();
    window.removeEventListener('scroll',onScroll,true);window.removeEventListener('resize',next);
    viewport?.removeEventListener('resize',next);viewport?.removeEventListener('scroll',next);
  };
}

function TimelineEditorSlot({form,editTarget}){
  const slot=useRef(null);
  useLayoutEffect(()=>{
    const parent=form.parentNode,after=form.nextSibling;
    const host=slot.current;
    if(!host||!parent)return;
    host.append(form);
    const panel=host.closest('#eventPopover');
    const stop=panel?keepTimelineInView(panel,editTarget):()=>{};
    // A pencil opens a new portal already open, without a second trigger.
    const focus=editTarget?requestAnimationFrame(()=>{
      if(panel?.matches('[data-open]')&&!form.contains(document.activeElement))
        form.querySelector('#eventTitleNew')?.focus({preventScroll:true});
    }):0;
    return ()=>{
      cancelAnimationFrame(focus);
      stop();
      if(after?.parentNode===parent)parent.insertBefore(form,after);
      else parent.append(form);
    };
  },[form,editTarget]);
  return <div ref={slot} data-event-editor-slot=""/>;
}

function EditorOpticalAnchor({target}){
  const popup=useContext(GlassPopupContext);
  if(!popup)return null;
  const layer=<GlassPopupAnchor popup={popup}/>;
  return target?createPortal(layer,target):layer;
}
function TimelinePopover({form,notify}){
  const [editTarget,setEditTarget]=useState(null);
  const activePencil=useRef(null);
  const [open,setOpen]=useState(false);
  const state=useRef({open:false,after:[],fallback:0});
  const err=form.querySelector('#eventError');
  const submit=form.querySelector('button[type=submit]');
  const closeDone=(isEdit=Boolean(activePencil.current))=>{
    if(state.current.open||isEdit!==Boolean(activePencil.current))return;
    clearTimeout(state.current.fallback);
    const target=activePencil.current;
    if(target){
      activePencil.current=null;
      target.setAttribute('aria-expanded','false');target.removeAttribute('aria-controls');
      form.dispatchEvent(new Event('couple:timeline-edit-closed'));
      setEditTarget(null);
      requestAnimationFrame(()=>{if(target.isConnected&&!state.current.open)target.focus({preventScroll:true});});
    }
    notify(false);
    const when=state.current.after.splice(0);
    when.forEach(done=>done());
  };
  function change(next,details,confirmed=false,pencil=null){
    if(next===state.current.open)return;
    if(!next&&submit?.disabled&&!confirmed){details?.cancel?.();return;}
    if(next){
      clearTimeout(state.current.fallback);
      const previous=state.current.after.splice(0);previous.forEach(done=>done());
      if(!pencil){
        const previous=activePencil.current;
        if(previous){previous.setAttribute('aria-expanded','false');previous.removeAttribute('aria-controls');activePencil.current=null;setEditTarget(null);}
        form.dispatchEvent(new Event('couple:timeline-add'));
      }
      if(err)err.textContent='';
      notify(true);
    }else{
      clearTimeout(state.current.fallback);
      state.current.fallback=setTimeout(closeDone,1100);
    }
    state.current.open=next;
    setOpen(next);
  }
  useEffect(()=>{
    const dismiss=event=>{
      if(event.target!==form||typeof event.detail?.waitFor!=='function'||!state.current.open)return;
      event.detail.waitFor(new Promise(resolve=>state.current.after.push(resolve)));
      change(false,null,true);
    };
    const edit=event=>{
      const trigger=event.detail?.trigger;
      if(event.target!==form||!(trigger instanceof HTMLButtonElement)||!trigger.isConnected||state.current.open||form.hasAttribute('aria-busy'))return;
      event.preventDefault();
      const previous=activePencil.current;
      if(previous&&previous!==trigger){previous.setAttribute('aria-expanded','false');previous.removeAttribute('aria-controls');}
      trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls','eventPopover');
      activePencil.current=trigger;
      setEditTarget(trigger);
      change(true,null,false,trigger);
    };
    const hideForOtherSection=()=>{if(state.current.open)change(false,null);};
    form.addEventListener('couple:timeline-dismiss',dismiss);
    form.addEventListener('couple:timeline-edit-open',edit);
    window.addEventListener('hashchange',hideForOtherSection);
    return ()=>{
      clearTimeout(state.current.fallback);
      state.current.after.splice(0).forEach(done=>done());
      form.removeEventListener('couple:timeline-dismiss',dismiss);
      form.removeEventListener('couple:timeline-edit-open',edit);
      window.removeEventListener('hashchange',hideForOtherSection);
    };
  },[form]);
  function editorSurface(target){
    return <GlassPopoverContent id="eventPopover" className="timeline-glass-surface" data-ui-surface="glass-form" over="edge" side="top" align="end"
      sideOffset={-44} collisionPadding={12} initialFocus="#eventTitleNew" anchor={target||undefined}
      finalFocus={target||"#addEvent"}>
      <div className="timeline-glass-heading">
        <GlassPopoverTitle>{target?'\u7f16\u8f91\u7eaa\u5ff5\u65e5':'\u6dfb\u52a0\u7eaa\u5ff5\u65e5'}</GlassPopoverTitle>
        <GlassPopoverClose type="button" data-event-popover-close="" className="timeline-glass-close" data-ui-button="icon" aria-label="\u5173\u95ed\u7eaa\u5ff5\u65e5\u8868\u5355">
          {symbol('x')}
        </GlassPopoverClose>
      </div>
      <TimelineEditorSlot form={form} editTarget={target}/>
    </GlassPopoverContent>;
  }
  // Keep the original Add lens mounted and independently closed while editing.
  return <>
    <GlassPopover modal from="top" open={open&&!editTarget} onOpenChange={change} onOpenChangeComplete={isOpen=>{if(!isOpen)closeDone(false)}}>
      <GlassPopoverTrigger id="addEvent" type="button" className="space-button primary timeline-glass-trigger" data-ui-button="primary" data-event-popover-trigger="">
        {symbol('plus')}{'\u6dfb\u52a0\u7eaa\u5ff5\u65e5'}
      </GlassPopoverTrigger>
      {!editTarget&&editorSurface(null)}
    </GlassPopover>
    {editTarget&&<GlassPopover modal from="top" open={open} onOpenChange={change}
      onOpenChangeComplete={isOpen=>{if(!isOpen)closeDone(true)}}>
      <EditorOpticalAnchor target={editTarget}/>
      {editorSurface(editTarget)}
    </GlassPopover>}
  </>;
}

export function mountOfficialTimelinePopover(){
  const section=document.querySelector('#app #timeline[data-event-popover-bridge]');
  const native=section?.querySelector('#addEvent'),stage=native?.parentElement;
  const nativeDialog=document.getElementById('eventDialog');
  const form=nativeDialog?.querySelector('#eventEditor');
  if(!section||!stage||!native||!form||!nativeDialog||typeof IntersectionObserver!=='function'||installed.has(section))return;
  installed.add(section);
  const preferences=['(prefers-reduced-motion: reduce)','(forced-colors: active)'].map(q=>matchMedia(q));
  let near=false,starting=false,prepared=false,failed=false,root=null,current=null;
  let inPopover=false,busyPointer=false,calendarKeys=0;
  const allowed=()=>near&&!document.hidden&&section.isConnected&&preferences.every(q=>!q.matches);
  const notify=active=>{inPopover=active;if(!active)queueMicrotask(sync)};
  const blocked=()=>inPopover||nativeDialog.open||busyPointer||calendarKeys||form.querySelector('[type=submit]')?.disabled;
  function restore(){
    if(!root||blocked())return;
    const focused=document.activeElement===current;
    if(current)current.removeAttribute('id');
    root.unmount();root=current=null;
    stage.append(native);
    if(focused)native.focus({preventScroll:true});
  }
  function unavailable(){
    failed=true;
    queueMicrotask(restore);
  }
  function sync(){
    if(blocked())return;
    if(failed||preferences.some(q=>q.matches)){restore();return;}
    if(!allowed()||root)return;
    if(!prepared){
      if(starting)return;
      starting=true;
      const cold=()=>prepareAlbumGlassEngine().then(()=>{
        prepared=Boolean(getGlassEngine());starting=false;
        if(!prepared)unavailable();else sync();
      },unavailable);
      if('requestIdleCallback' in window)requestIdleCallback(cold,{timeout:1000});
      else setTimeout(cold,0);
      return;
    }
    // A native focus, press, or dialog stays with its original button in flight.
    if(document.activeElement===native)return;
    root=createRoot(document.createElement('div'),{onUncaughtError:unavailable});
    const wasId=native.id;native.removeAttribute('id');
    flushSync(()=>root.render(createPortal(<TimelinePopover form={form} notify={notify}/>,stage)));
    current=stage.querySelector('button[data-event-popover-trigger]');
    if(!current){
      native.id=wasId;root.unmount();root=null;unavailable();return;
    }
    native.remove();native.id=wasId;
  }
  const refresh=()=>requestAnimationFrame(sync);
  const keyBit=k=>k==='Enter'?1:k===' '?2:0;
  stage.addEventListener('pointerdown',e=>{if(e.isPrimary&&e.button===0&&e.target.closest('#addEvent'))busyPointer=true;},{passive:true});
  for(const name of ['pointerup','pointercancel'])window.addEventListener(name,()=>{busyPointer=false;refresh()},{passive:true});
  window.addEventListener('blur',()=>{busyPointer=false;calendarKeys=0;refresh()},{passive:true});
  stage.addEventListener('keydown',e=>{if(e.target.closest('#addEvent'))calendarKeys|=keyBit(e.key);});
  window.addEventListener('keyup',e=>{const bit=keyBit(e.key);if(bit){calendarKeys&=~bit;refresh();}});
  stage.addEventListener('focusout',refresh);
  nativeDialog.addEventListener('close',refresh);
  preferences.forEach(q=>q.addEventListener('change',refresh));
  document.addEventListener('visibilitychange',()=>{if(document.hidden){busyPointer=false;calendarKeys=0;}refresh();});
  new IntersectionObserver(entries=>{near=entries.some(e=>e.isIntersecting);sync();},{rootMargin:'120px'}).observe(native);
}
