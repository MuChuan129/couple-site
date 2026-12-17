// Left-mouse-only adapter for the official GlassLens animation.
// Native anchor clicks, modifiers, keyboard and all touch gestures remain native.
export function bindNavigationDrag(root, {available, follow, release}) {
  let session, blockUntil = 0;
  const selector=root.hasAttribute('data-album-mode-picker')?'button[data-album-mode]':'a[href^="#"]';
  const links=()=>Array.from(root.children).filter(node=>node.matches(selector));
  const modified=e=>e.ctrlKey||e.metaKey||e.shiftKey||e.altKey;
  const here=(e, r=root.getBoundingClientRect())=>({x:e.clientX-r.left, y:e.clientY-r.top});
  const inside=(e, r=root.getBoundingClientRect())=>e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;
  const atPoint = e => {
    const hit=root.ownerDocument.elementFromPoint(e.clientX,e.clientY)?.closest(selector);
    return links().includes(hit) ? hit : null;
  };
  function onClick(e) {
    if(!e.isTrusted || !e.detail || e.button!==0 || modified(e) || performance.now()>=blockUntil)return;
    blockUntil=0;
    e.preventDefault(); e.stopImmediatePropagation();
  }
  function nativeDrag(e) { if(session) e.preventDefault(); }
  function onDown(e) {
    if(session)return;
    blockUntil=0;
    if(!e.isTrusted||!e.isPrimary||e.pointerType!=='mouse'||e.button!==0||modified(e)||!available())return;
    const anchor=e.target instanceof Element ? e.target.closest(selector) : null;
    if(!anchor || !links().includes(anchor))return;
    session={id:e.pointerId, origin:here(e), sx:e.clientX, sy:e.clientY, dragging:false};
    window.addEventListener('pointermove',onMove,{passive:false});
    window.addEventListener('pointerup',onUp);
    window.addEventListener('pointercancel',cancel);
  }
  function onMove(e) {
    if(!session||session.id!==e.pointerId)return;
    if(!(e.buttons&1)||modified(e)){finish(false);return;}
    const dx=e.clientX-session.sx,dy=e.clientY-session.sy;
    if(!session.dragging) {
      if(Math.abs(dy)>7&&Math.abs(dy)>Math.abs(dx)){finish(false);return;}
      if(Math.abs(dx)<5)return;
      session.dragging=true;
      root.dataset.spaceNavDragging='';
      // Start capture only after intentional horizontal drag; ordinary clicks
      // still hit the original anchor and native default navigation.
      try{root.setPointerCapture(e.pointerId);}catch{}
    }
    if(e.cancelable)e.preventDefault();
    follow(here(e),session.origin);
  }
  function finish(commit, e) {
    if(!session)return;
    const last=session;session=null;
    window.removeEventListener('pointermove',onMove);
    window.removeEventListener('pointerup',onUp);
    window.removeEventListener('pointercancel',cancel);
    if(!last.dragging)return;
    delete root.dataset.spaceNavDragging;
    // Prevent the one trusted native click produced by pointer release.
    // A fresh physical pointerdown clears this guard even within this interval.
    blockUntil=performance.now()+280;
    const hit=commit&&e&&inside(e) ? atPoint(e) : null;
    const destination=hit&&!hit.hasAttribute('aria-current')&&hit.getAttribute('aria-pressed')!=='true'&&!modified(e) ? hit : null;
    release(destination);
    try{if(root.hasPointerCapture(last.id)) root.releasePointerCapture(last.id);}catch{}
    if(destination&&destination.isConnected){
      destination.focus({preventScroll:true});
      destination.click();
    }
  }
  function onUp(e) {
    if(!session || session.id!==e.pointerId)return;
    finish(e.button===0,e);
  }
  function cancel(e) {
    if(e instanceof PointerEvent && session && e.pointerId!==session.id)return;
    finish(false);
  }
  function hide(){if(document.hidden)cancel();}
  function escape(e){if(e.key==='Escape'&&session)cancel();}
  root.addEventListener('pointerdown',onDown);
  root.addEventListener('dragstart',nativeDrag);
  root.addEventListener('lostpointercapture',cancel);
  root.addEventListener('click',onClick,true);
  window.addEventListener('blur',cancel);
  window.addEventListener('pagehide',cancel);
  window.addEventListener('keydown',escape);
  document.addEventListener('visibilitychange',hide);
  return ()=>{
    finish(false);
    root.removeEventListener('pointerdown',onDown);
    root.removeEventListener('dragstart',nativeDrag);
    root.removeEventListener('lostpointercapture',cancel);
    root.removeEventListener('click',onClick,true);
    window.removeEventListener('blur',cancel);
    window.removeEventListener('pagehide',cancel);
    window.removeEventListener('keydown',escape);
    document.removeEventListener('visibilitychange',hide);
  };
}
