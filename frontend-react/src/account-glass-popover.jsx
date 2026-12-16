
import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { GlassPopupAnchor, GlassPopupSurface, useGlassPopup } from './vendor/liquid-glass/glass-popup';
import { getGlassEngine, prepareAlbumGlassEngine } from './vendor/liquid-glass/engine';

const mounted = new WeakSet();

function AccountOptics({anchor,surface}) {
  // These canvases belong only to decorative siblings. The original summary,
  // form, photo and disclosure controller are not part of this React tree.
  const popup=useGlassPopup({opening:'morph',from:'top',tempo:'quick'});
  return <>{createPortal(<GlassPopupAnchor popup={popup}/>,anchor)}
    {createPortal(<GlassPopupSurface popup={popup}/>,surface)}</>;
}

// The native panel must stay a scroll container. Only the official surface's
// pixels in the space between the two boxes are mirrored outside that clip.
function createGlassNeck(header,summary,panel){
  if(!header)return null;
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d');
  if(!ctx)return null;
  canvas.hidden=true;canvas.inert=true;
  canvas.setAttribute('data-account-glass-bridge-paint','');
  canvas.setAttribute('aria-hidden','true');
  Object.assign(canvas.style,{position:'absolute',zIndex:'0',pointerEvents:'none',userSelect:'none',
    maxWidth:'none',maxHeight:'none',background:'transparent'});
  header.prepend(canvas);

  let source=null,unhook=null,frame=0,quiet=0,deadline=0,box='';
  const stop=()=>{
    deadline=0;cancelAnimationFrame(frame);frame=0;
    clearTimeout(quiet);quiet=0;canvas.hidden=true;
  };
  const draw=()=>{
    frame=0;
    if(!source||!deadline||performance.now()>deadline){stop();return;}
    const a=summary.getBoundingClientRect(),b=panel.getBoundingClientRect(),h=header.getBoundingClientRect();
    const top=Math.max(0,a.bottom-.5),bottom=Math.min(innerHeight,b.top+.5);
    const left=Math.max(0,Math.min(a.left,b.left)),right=Math.min(innerWidth,Math.max(a.right,b.right));
    const width=right-left,height=bottom-top;
    if(!b.height||width<2||height<2||height>112||width>490){canvas.hidden=true;return;}
    const s=source.getBoundingClientRect();
    if(!s.width||!s.height||!source.width||!source.height||s.bottom<=top||s.top>=bottom){canvas.hidden=true;return;}
    const dpr=Math.min(devicePixelRatio||1,1.5);
    const key=[left-h.left,top-h.top,width,height,dpr].map(v=>v.toFixed(2)).join('/');
    if(key!==box){
      box=key;
      canvas.style.left=(left-h.left)+'px';canvas.style.top=(top-h.top)+'px';
      canvas.style.width=width+'px';canvas.style.height=height+'px';
      const w=Math.ceil(width*dpr),t=Math.ceil(height*dpr);
      if(canvas.width!==w)canvas.width=w;if(canvas.height!==t)canvas.height=t;
    }
    // Copy only the clipped strip, not a page, backdrop, or any private DOM.
    const x1=Math.max(left,s.left),y1=Math.max(top,s.top);
    const x2=Math.min(right,s.right),y2=Math.min(bottom,s.bottom);
    const w=x2-x1,t=y2-y1;
    if(w<=0||t<=0){canvas.hidden=true;return;}
    const rx=source.width/s.width,ry=source.height/s.height;
    const dx=canvas.width/width,dy=canvas.height/height;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(source,(x1-s.left)*rx,(y1-s.top)*ry,w*rx,t*ry,
      (x1-left)*dx,(y1-top)*dy,w*dx,t*dy);
    canvas.hidden=false;
  };
  const repaint=()=>{if(deadline&&!frame)frame=requestAnimationFrame(draw);};
  const setSource=next=>{
    if(next===source)return;
    unhook?.();unhook=null;source=next;
    const painted=next?.getContext('2d');
    if(!painted)return;
    const own=Object.getOwnPropertyDescriptor(painted,'drawImage'),drawImage=painted.drawImage;
    const observed=function(...args){
      const result=Reflect.apply(drawImage,this,args);
      repaint();return result;
    };
    // Only this decorative Canvas instance; all other renderers are untouched.
    Object.defineProperty(painted,'drawImage',{value:observed,configurable:true,writable:true});
    unhook=()=>{
      if(painted.drawImage!==observed)return;
      if(own)Object.defineProperty(painted,'drawImage',own);
      else delete painted.drawImage;
    };
  };
  return {
    start(next){
      setSource(next);clearTimeout(quiet);
      deadline=performance.now()+480;
      quiet=setTimeout(stop,490);
      repaint();
    },
    stop,
    remove(){stop();unhook?.();source=null;canvas.remove();}
  };
}

export function mountAccountGlassPopover() {
  const details=document.querySelector('#app #spaceHeader #accountIdentity[data-account-glass-bridge]');
  const summary=details?.querySelector(':scope > #accountIdentityToggle');
  const panel=details?.querySelector(':scope > .identity-panel');
  const header=details?.closest('#spaceHeader');
  if(!details||!summary||!panel||!header||mounted.has(details)||typeof IntersectionObserver!=='function')return;
  mounted.add(details);
  const app=details.closest('#app');
  const preferences=['(prefers-reduced-motion: reduce)','(forced-colors: active)'].map(q=>matchMedia(q));
  let near=false,preparing=false,ready=false,failed=false;
  let root=null,anchor=null,surface=null,clip=null,watch=null,layout=null,neck=null,frame=0;
  let geometryFrame=0,geometryUntil=0,lastPhase=null;
  const nativeOnly=()=>preferences.some(query=>query.matches);
  const shown=()=>near&&!document.hidden&&!details.closest('[hidden],[inert]');

  // A sibling of the entire scrollbox, never a transformed descendant. Its
  // paint extent therefore cannot contribute to native panel.scrollHeight.
  const copyPanelBounds=()=>{
    if(!clip||!details.open||clip.hidden)return;
    const p=panel.getBoundingClientRect(),h=header.getBoundingClientRect(),style=getComputedStyle(panel);
    if(!p.width||!p.height)return;
    const px=value=>value.toFixed(2)+'px';
    for(const [key,value] of Object.entries({
      x:px(p.left-h.left-header.clientLeft),y:px(p.top-h.top-header.clientTop),
      w:px(p.width),h:px(p.height),radius:style.borderRadius,alpha:style.opacity
    })){
      const prop='--account-glass-clip-'+key;
      if(clip.style.getPropertyValue(prop)!==value)clip.style.setProperty(prop,value);
    }
  };
  function geometryTick(now){
    geometryFrame=0;
    if(!clip||!details.open||clip.hidden)return;
    copyPanelBounds();
    if(now<geometryUntil)geometryFrame=requestAnimationFrame(geometryTick);
  }
  function scheduleGeometry(followMotion=false){
    if(!clip||!details.open||clip.hidden)return;
    if(followMotion===true)geometryUntil=performance.now()+230;
    if(!geometryFrame)geometryFrame=requestAnimationFrame(geometryTick);
  }
  const stopGeometry=()=>{cancelAnimationFrame(geometryFrame);geometryFrame=0;geometryUntil=0;};
  const remove=()=>{
    watch?.disconnect();watch=null;layout?.disconnect();layout=null;
    stopGeometry();lastPhase=null;
    neck?.remove();neck=null;
    delete details.dataset.accountGlassEnhanced;
    delete details.dataset.accountGlassVisible;
    const instance=root;
    root=null;instance?.unmount();
    anchor?.remove();clip?.remove();anchor=surface=clip=null;
  };
  const syncPaint=()=>{
    if(!surface||!anchor||!clip)return;
    const phase=panel.dataset.phase;
    const inputOpen=details.open&&phase!=='closing';
    const changes=inputOpen!==surface.hasAttribute('data-open');
    if(details.open){
      if(clip.hidden){clip.hidden=false;copyPanelBounds();}
      if(lastPhase!==phase)scheduleGeometry(true);
    }else{
      clip.hidden=true;
      stopGeometry();
    }
    lastPhase=phase;
    surface.toggleAttribute('data-open',inputOpen);
    surface.toggleAttribute('data-ending-style',details.open&&phase==='closing');
    const canvas=surface.querySelector('canvas');
    if(!details.open)neck?.stop();
    else if(changes&&canvas)neck?.start(canvas);
    const canPaint=details.open&&anchor.hasAttribute('data-glass-ready')&&!surface.hasAttribute('data-glass-off')&&
      canvas?.hasAttribute('width')&&canvas.width>0&&canvas.height>0;
    details.toggleAttribute('data-account-glass-visible',Boolean(canPaint));
  };
  function addOptics(){
    if(root||details.open||failed)return;
    const fake=document.createElement('span');
    fake.setAttribute('data-account-glass-origin','');fake.setAttribute('aria-hidden','true');fake.inert=true;
    const holder=document.createElement('div');
    holder.setAttribute('data-account-glass-clip','');
    holder.setAttribute('aria-hidden','true');holder.inert=true;holder.hidden=true;
    const sheet=document.createElement('div');
    sheet.setAttribute('data-account-glass-surface','');sheet.setAttribute('data-glass-popup','');
    sheet.setAttribute('aria-hidden','true');sheet.setAttribute('data-side','bottom');sheet.inert=true;
    holder.append(sheet);summary.prepend(fake);header.append(holder);
    anchor=fake;surface=sheet;clip=holder;
    root=createRoot(document.createElement('div'),{onUncaughtError:()=>{failed=true;queueMicrotask(remove);}});
    try {
      flushSync(()=>root.render(<AccountOptics anchor={fake} surface={sheet}/>));
      details.setAttribute('data-account-glass-enhanced','');
      neck=createGlassNeck(header,summary,panel);
      watch=new MutationObserver(syncPaint);
      watch.observe(anchor,{attributes:true,attributeFilter:['data-glass-ready']});
      watch.observe(surface,{attributes:true,subtree:true,attributeFilter:['data-glass-off','width','height']});
      if(typeof ResizeObserver==='function'){
        layout=new ResizeObserver(scheduleGeometry);
        layout.observe(panel);layout.observe(header);
      }
      syncPaint();
    } catch {
      failed=true;
      remove();
    }
  }
  function warmOrSync(){
    if(nativeOnly()||failed){if(root)remove();return;}
    if(root){syncPaint();return;}
    if(!shown())return;
    if(ready){addOptics();return;}
    if(preparing)return;
    preparing=true;
    const warm=()=>{
      if(!shown()||nativeOnly()){preparing=false;return;}
      prepareAlbumGlassEngine().then(()=>{
        preparing=false;ready=Boolean(getGlassEngine());failed=!ready;
        requestSync();
      },()=>{preparing=false;failed=true;});
    };
    if('requestIdleCallback' in window)requestIdleCallback(warm,{timeout:1000});else setTimeout(warm,0);
  }
  function requestSync(){
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;warmOrSync();});
  }
  // The mirror never participates in disclosure, form events or either scrollbar.
  const phase=new MutationObserver(()=>{
    if(root&&!nativeOnly())syncPaint();
    else requestSync();
  });
  phase.observe(details,{attributes:true,attributeFilter:['open']});
  phase.observe(panel,{attributes:true,attributeFilter:['data-phase']});
  const appAvailability=new MutationObserver(requestSync);
  if(app)appAvailability.observe(app,{attributes:true,attributeFilter:['hidden','inert']});
  document.addEventListener('visibilitychange',requestSync);
  window.addEventListener('resize',scheduleGeometry,{passive:true});
  window.addEventListener('scroll',event=>{
    if(!(event.target instanceof Node)||!panel.contains(event.target))scheduleGeometry();
  },{capture:true,passive:true});
  window.visualViewport?.addEventListener('resize',scheduleGeometry,{passive:true});
  preferences.forEach(query=>query.addEventListener('change',requestSync));
  const observer=new IntersectionObserver(([entry])=>{near=entry.isIntersecting;requestSync();},{rootMargin:'80px'});
  observer.observe(summary);
}
