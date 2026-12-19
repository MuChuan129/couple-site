import {createRoot} from 'react-dom/client';
import {GlassButton} from './vendor/liquid-glass/glass-button';
import {GlassCard} from './vendor/liquid-glass/glass-card';
import {glassButtonProps,registerAlbumOptics} from './album-paper-optics';
import {prepareAlbumGlassEngine,getGlassEngine} from './vendor/liquid-glass/engine';

const dialogOptics={borderColor:'#000',borderAlpha:.08,borderWidth:.3,frostMix:.89,frostEdge:1.15,bendDepth:.7,bendCurve:12,
  dark:{tintColor:'#000',borderColor:'#fff',borderAlpha:.79}};

export function mountHeroGlassControls(){
  const app=document.querySelector('#app');
  const dialog=document.querySelector('#heroDanmakuDialog');
  const media=[matchMedia('(forced-colors: active)'),matchMedia('(prefers-reduced-motion: reduce)')];
  const attach=(owner,ready,visual)=>{
    if(!owner)return;
    let root, layer, unbind, serial=0;
    const clear=()=>{unbind?.();unbind=null;const old=root;root=null;old?.unmount();layer?.remove();layer=null;};
    const allowed=()=>ready()&&!document.hidden&&media.every(m=>!m.matches);
    const sync=async()=>{
      const ticket=++serial;
      if(!allowed()){if(root)clear();return;}
      if(root)return;
      await prepareAlbumGlassEngine();
      if(ticket!==serial||!allowed()||!getGlassEngine())return;
      layer=document.createElement('span');
      layer.className='hero-glass-optics';layer.setAttribute('aria-hidden','true');
      owner.prepend(layer);
      root=createRoot(layer,{onUncaughtError:()=>queueMicrotask(clear)});
      root.render(visual(node=>{unbind?.();unbind=node?registerAlbumOptics(node,{useSelf:true}):null;}));
    };
    const watcher=new MutationObserver(sync);
    for(const node of [owner,app,owner.closest('#overview')])if(node)watcher.observe(node,{attributes:true,attributeFilter:['hidden','open','inert']});
    for(const mode of media)mode.addEventListener('change',sync);
    document.addEventListener('visibilitychange',sync);
    sync();
  };
  for(const id of ['heroImageUpload','heroDanmaku']){
    const button=document.getElementById(id);
    attach(button,()=>!button.closest('[hidden],[inert]'),ref=>
      <GlassButton asChild {...glassButtonProps} pull={false} className="hero-glass-button-layer"><span ref={ref}/></GlassButton>);
  }
  attach(dialog,()=>dialog.open,ref=>
    <GlassCard ref={ref} className="hero-glass-pane-layer" material="clear" tint={.6} blur={10.25} optics={dialogOptics}/>);
}
