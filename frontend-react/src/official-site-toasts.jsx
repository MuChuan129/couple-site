import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {GlassToaster,GlassToast,GlassToastTitle,GlassToastDescription,GlassToastAction,createToaster} from './vendor/liquid-glass/pristine/glass-toast';
import {registerAlbumOptics} from './album-paper-optics';
import {prepareAlbumGlassEngine,getGlassEngine} from './vendor/liquid-glass/engine';
import {useCallback,useRef} from 'react';

const queue=createToaster({duration:4300});
function Notice({item}){
  const cleanup=useRef(null);
  const optics=useCallback(node=>{
    cleanup.current?.();
    cleanup.current=node?registerAlbumOptics(node,{useSelf:true}):null;
    const close=node?.querySelector(':scope > button[aria-label="Close"]');
    if(close){close.setAttribute('aria-label','关闭通知');close.classList.add('site-glass-toast-close');}
  },[]);
  const received=item.data==='poke';
  const icon=received?<span className="site-glass-toast-icon" aria-hidden="true">
    <svg className="site-icon" width="18" height="18"><use href="#site-heart"/></svg>
  </span>:null;
  return <GlassToast ref={optics} className="site-glass-toast-card" data-site-received={received?'':undefined} icon={icon}>
    <div className="site-glass-toast-copy">
      <GlassToastTitle className="site-glass-toast-title"/>
      {item.description!=null&&<GlassToastDescription className="site-glass-toast-description"/>}
    </div>
    {item.action&&<GlassToastAction className="site-glass-toast-action"/>}
  </GlassToast>;
}
export function mountOfficialSiteToasts(){
  const rootNode=document.getElementById('siteGlassToasts'),header=document.getElementById('spaceHeader');
  if(!rootNode)return;
  const place=()=>{if(header&&!header.closest('[hidden]'))document.documentElement.style.setProperty('--site-toast-mobile-top',Math.ceil(header.getBoundingClientRect().bottom+10)+'px');};
  if(header&&'ResizeObserver' in window)new ResizeObserver(place).observe(header);
  if(header){window.addEventListener('resize',place,{passive:true});place();}
  const root=createRoot(rootNode,{onUncaughtError:()=>{delete window.CoupleGlassToast;queueMicrotask(()=>root.unmount());}});
  const render=ready=>root.render(<GlassToaster toaster={queue} gather={false} side="top" align="end" offset={18}
    maxVisible={3} title="通知" aria-label="站内通知" labels={{less:'收起',clear:'清空'}}
    className="lg-kit site-glass-toast-region">{item=><Notice key={String(ready)} item={item}/>}</GlassToaster>);
  const ready=!!getGlassEngine();
  flushSync(()=>render(ready));
  window.CoupleGlassToast={
    show(message,{group,duration,description,action}={}){
      // The queue's status region is the only live announcer for this path.
      const options={duration,data:group,priority:'polite'};
      if(typeof description==='string'&&description.trim())options.description=description;
      // A pill is shown only for a real operation provided by a caller.
      if(typeof action?.label==='string'&&action.label.trim()&&typeof action.onAction==='function')
        options.action={label:action.label.trim(),onAction:action.onAction};
      queue(message,options);
    },
    clearPoke(){
      for(const item of queue.toasts())if(item.data==='poke')queue.dismiss(item.id);
    }
  };
  document.dispatchEvent(new Event('couple:glass-toasts-ready'));
  if(!ready)prepareAlbumGlassEngine().then(()=>{if(window.CoupleGlassToast&&getGlassEngine())render(true);});
}
