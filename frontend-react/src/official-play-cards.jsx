import {glassButtonProps,registerAlbumOptics} from './album-paper-optics';

import {createPortal,flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {GlassButton} from './vendor/liquid-glass/glass-button';
import {getGlassEngine,prepareAlbumGlassEngine} from './vendor/liquid-glass/engine';

// Stable launcher keys; the existing third key is reserved for the wheel.
const kinds=['match','arcade','talk'];

export function mountOfficialPlayCards(){
  const deck=document.querySelector('#app #play > .space-games');
  const dialog=document.querySelector('#app #playDialog');
  if(!deck||!dialog||typeof IntersectionObserver!=='function')return;
  const original=[...deck.children];
  if(original.length!==3||original.some((b,i)=>!b.matches('button[type=button][data-play="'+kinds[i]+'"]')))return;
  const pref=['(prefers-reduced-motion: reduce)','(forced-colors: active)'].map(q=>matchMedia(q));
  const children=original.map(b=>[...b.childNodes]);
  let near=false,preparing=false,available=false,failed=false,root=null,next=[];
  let busyPointer=null,busyKeys=0,scheduled=0,fallback=0,painted=false;
  let observed=null;
  // Each game must retain its live opener (including the mobile shell and the wheel's own dialog).
  const modalled=()=>dialog.classList.contains('closing')||Boolean(document.querySelector('dialog[open]'))||
    document.body.matches('.couple-mobile-game-open,.couple-wheel-standalone')||
    /^#(?:game-(?:match|arcade)|couple-wheel)$/.test(location.hash);
  const nowBlocked=()=>busyPointer!==null||busyKeys||modalled();
  const defer=()=>{if(!scheduled)scheduled=requestAnimationFrame(()=>{scheduled=0;sync()})};

  const restore=()=>{
    if(!root)return;
    const focused=next.indexOf(document.activeElement);
    clearTimeout(fallback);observed?.disconnect();observed=null;
    for(let i=0;i<original.length;i++){original[i].append(...children[i]);deck.append(original[i]);}
    const previous=root;root=null;next=[];
    previous.unmount();
    if(focused>=0)original[focused].focus({preventScroll:true});
  };
  const browserFallback=()=>{
    failed=true;
    if(!nowBlocked())restore();
  };
  function checkReady(){
    const pending=next.some(b=>!b.hasAttribute('data-glass-ready'));
    if(!pending){painted=true;clearTimeout(fallback);return;}
    if(painted){clearTimeout(fallback);fallback=setTimeout(browserFallback,300);}
  }
  const build=()=>{
    registerAlbumOptics(deck);
    const focused=original.indexOf(document.activeElement);
    root=createRoot(document.createElement('div'),{onUncaughtError:()=>queueMicrotask(browserFallback)});
    flushSync(()=>root.render(createPortal(kinds.map((kind,i)=>
      <GlassButton key={kind} type="button" {...glassButtonProps} pull={false}
        className="official-play-card rounded-xl" data-play={kind} data-official-play-card="">
        <span data-play-glass-content=""/>
      </GlassButton>
    ),deck)));
    next=[...deck.querySelectorAll(':scope > button[data-official-play-card]')];
    if(next.length!==3||next.some((b,i)=>b.dataset.play!==kinds[i]||!b.querySelector('[data-play-glass-content]'))){
      browserFallback();
      return;
    }
    for(let i=0;i<original.length;i++){
      next[i].querySelector('[data-play-glass-content]').append(...children[i]);
      original[i].remove();
    }
    if(focused>=0)next[focused].focus({preventScroll:true});
    painted=false;
    observed=new MutationObserver(checkReady);
    for(const b of next)observed.observe(b,{attributes:true,attributeFilter:['data-glass-ready']});
    fallback=setTimeout(browserFallback,3200);
    checkReady();
  };
  function sync(){
    if(nowBlocked())return;
    if(pref.some(q=>q.matches)||failed){restore();return;}
    if(!near||document.hidden||deck.closest('#app')?.inert||root)return;
    if(available){build();return;}
    if(preparing)return;
    preparing=true;
    const warm=()=>Promise.resolve().then(prepareAlbumGlassEngine).then(()=>{
      preparing=false;
      available=Boolean(getGlassEngine());
      if(!available)failed=true;
      sync();
    },()=>{preparing=false;failed=true;sync()});
    if('requestIdleCallback' in window)requestIdleCallback(warm,{timeout:1000});
    else setTimeout(warm,0);
  }
  const release=e=>{if(e.pointerId===busyPointer){busyPointer=null;defer()}};
  const cancel=()=>{busyPointer=null;busyKeys=0;defer()};
  deck.addEventListener('pointerdown',e=>{
    if(e.isPrimary&&e.button===0&&e.target.closest('button[data-play]'))busyPointer=e.pointerId;
  },{passive:true});
  window.addEventListener('pointerup',release,{passive:true});
  window.addEventListener('pointercancel',release,{passive:true});
  window.addEventListener('blur',cancel);
  const bit=key=>key==='Enter'?1:key===' '?2:0;
  deck.addEventListener('keydown',e=>{busyKeys|=bit(e.key)});
  window.addEventListener('keyup',e=>{if(bit(e.key)){busyKeys&=~bit(e.key);defer()}});
  const attrs=new MutationObserver(defer);
  attrs.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
  const gameView=new MutationObserver(defer);
  gameView.observe(document.body,{attributes:true,attributeFilter:['class']});
  gameView.observe(dialog,{attributes:true,attributeFilter:['class']});
  window.addEventListener('hashchange',defer);
  attrs.observe(deck.closest('#app'),{attributes:true,attributeFilter:['inert']});
  dialog.addEventListener('close',defer);
  document.addEventListener('visibilitychange',defer);
  pref.forEach(q=>q.addEventListener('change',defer));
  const view=new IntersectionObserver(entries=>{near=entries.some(e=>e.isIntersecting);sync()},{rootMargin:'80px'});
  view.observe(deck);
}
