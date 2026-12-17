import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {GlassToaster,GlassToast,GlassToastTitle,createToaster} from './vendor/liquid-glass/glass-toast';
import {registerAlbumOptics} from './album-paper-optics';
import {prepareAlbumGlassEngine} from './vendor/liquid-glass/engine';
import {useCallback,useRef} from 'react';

const queue=createToaster({duration:4300});
function Notice({item}){
  const cleanup=useRef(null);
  const optics=useCallback(node=>{
    cleanup.current?.();
    cleanup.current=node?registerAlbumOptics(node,{useSelf:true}):null;
  },[]);
  const received=item.data==='poke';
  return <GlassToast ref={optics} className="site-glass-toast-card" data-site-received={received?'':undefined}
    icon={<span className="site-glass-toast-icon" aria-hidden="true"><svg className="site-icon" width="18" height="18"><use href={received?'#site-heart':'#site-spark'}/></svg></span>}>
    <GlassToastTitle className="site-glass-toast-message"/>
  </GlassToast>;
}
export function mountOfficialSiteToasts(){
  const rootNode=document.getElementById('siteGlassToasts'),header=document.getElementById('spaceHeader');
  if(!rootNode)return;
  const place=()=>{if(header&&!header.closest('[hidden]'))document.documentElement.style.setProperty('--site-toast-mobile-top',Math.ceil(header.getBoundingClientRect().bottom+10)+'px');};
  if(header&&'ResizeObserver' in window)new ResizeObserver(place).observe(header);
  window.addEventListener('resize',place,{passive:true});place();
  const root=createRoot(rootNode,{onUncaughtError:()=>{delete window.CoupleGlassToast;queueMicrotask(()=>root.unmount());}});
  flushSync(()=>root.render(<GlassToaster toaster={queue} gather={false} side="top" align="end" offset={18}
    maxVisible={3} tint={.67} title="通知" aria-label="站内通知" labels={{less:'收起',clear:'清空'}}
    className="site-glass-toast-region">{item=><Notice item={item}/>}</GlassToaster>));
  window.CoupleGlassToast={
    show(message,{group,duration}={}){
      // The queue's status region is the only live announcer for this path.
      queue(message,{duration,data:group,priority:'polite'});
    },
    clearPoke(){
      for(const item of queue.toasts())if(item.data==='poke')queue.dismiss(item.id);
    }
  };
  document.dispatchEvent(new Event('couple:glass-toasts-ready'));
  prepareAlbumGlassEngine().catch(()=>{});
}
