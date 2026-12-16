import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { GlassLens } from './vendor/liquid-glass/glass-lens';
import { prepareAlbumGlassEngine } from './vendor/liquid-glass/engine';
import { DESTINATIONS, allowNavigationOptics, dropNavigationOptics } from './nav-track-optics';

const nav = document.querySelector('#app #spaceHeader nav.space-nav[data-space-nav-glass]');
if (nav) {
  const links=Array.from(nav.children).filter(node=>node instanceof HTMLAnchorElement);
  if(allowNavigationOptics(nav,links)) loadForNav(nav,links);
}

function loadForNav(nav,links) {
  const mode=['(prefers-reduced-motion: reduce)','(forced-colors: active)'].map(q=>matchMedia(q));
  const activeMarker=document.createElement('span');
  activeMarker.className='space-nav-glass-marker';
  activeMarker.setAttribute('data-glass-highlight','');
  activeMarker.setAttribute('aria-hidden','true');
  let frame, visible=false, preparing=false, ready=false, canvasRoot;
  let renderedValue;
  const update = () => {
    if (!canvasRoot) return;
    const current=links.find(link=>link.getAttribute('aria-current')==='location');
    const value=current ? DESTINATIONS[links.indexOf(current)] : null;
    if(value===renderedValue) return;
    renderedValue=value;
    if(current) current.prepend(activeMarker);
    else activeMarker.remove();
    // Portal adds only the official lens canvas. The original links, URL
    // navigation and aria-current values are not recreated or reassigned.
    canvasRoot.render(createPortal(<GlassLens value={value} orientation="horizontal"/>,nav));
  };
  const states=new MutationObserver(update);
  const reconcile = () => {
    if(mode.some(q=>q.matches)) {
      if(!canvasRoot)return;
      states.disconnect();canvasRoot.unmount();canvasRoot=undefined;
      renderedValue=undefined;
      activeMarker.remove();
      dropNavigationOptics(nav);
      return;
    }
    if(!visible || canvasRoot) return;
    if(!ready) {
      if(preparing) return;
      preparing=true;
      const prepare=() => {
        if(mode.some(q=>q.matches)){preparing=false;return;}
        prepareAlbumGlassEngine().finally(()=>{ready=true;reconcile();});
      };
      if('requestIdleCallback' in window) requestIdleCallback(prepare,{timeout:2200});
      else setTimeout(prepare,0);
      return;
    }
    if(!allowNavigationOptics(nav,links))return;
    canvasRoot=createRoot(document.createElement('i'));
    links.forEach(link=>states.observe(link,{attributes:true,attributeFilter:['aria-current']}));
    update();
  };
  mode.forEach(q=>q.addEventListener('change',reconcile));
  if('IntersectionObserver' in window){
    frame=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting))return;
      frame.disconnect();visible=true;reconcile();
    });
    frame.observe(nav);
  }else{visible=true;reconcile();}
}
