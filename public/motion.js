'use strict';
const Motion = (() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const root = getComputedStyle(document.documentElement);
  const timing = token => ({duration:parseFloat(root.getPropertyValue('--'+token)),easing:root.getPropertyValue('--ease').trim()});
  const running = new WeakMap();
  function animate(node,frames,token='state') {
    running.get(node)?.cancel();
    if(reduced.matches || !node.animate) return;
    const animation=node.animate(frames,timing(token));
    running.set(node,animation);
    return animation;
  }
  function reveal(node) {
    animate(node,[{transform:'translateY(7px)',opacity:.55},{transform:'none',opacity:1}]);
  }
  function layout(parent,key) {
    const before = new Map([...parent.children].map(el=>[key(el),el.getBoundingClientRect()]));
    return () => {
      for(const el of parent.children) {
        const old=before.get(key(el)), rect=el.getBoundingClientRect();
        if(old) animate(el,[{transform:'translateY('+(old.top-rect.top)+'px)'},{transform:'none'}],'layout');
        else reveal(el);
      }
    };
  }
  function frame(dialog) {
    if(dialog.id==='photoViewer') {
      const thumb=document.querySelector('[data-view-photo="'+space.viewerIndex+'"] img');
      if(thumb) {
        const a=thumb.getBoundingClientRect(), b=dialog.getBoundingClientRect();
        const pic=document.querySelector('#viewerImage').getBoundingClientRect();
        const ratio=(thumb.naturalWidth||4)/(thumb.naturalHeight||3);
        const scale=Math.min(a.width,a.height*ratio)/Math.min(pic.width,pic.height*ratio);
        const x=a.left+a.width/2-b.left-b.width/2-(pic.left+pic.width/2-b.left-b.width/2)*scale;
        const y=a.top+a.height/2-b.top-b.height/2-(pic.top+pic.height/2-b.top-b.height/2)*scale;
        if(scale>0 && Number.isFinite(scale)) return {transform:'translate('+x+'px,'+y+'px) scale('+scale+')',opacity:.35,borderRadius:'4px'};
      }
    }
    return {transform:'translateY(18px) scale(.98)',opacity:0};
  }
  function open(dialog) {
    dialog.classList.remove('closing');
    dialog.showModal();
    animate(dialog,[frame(dialog),{transform:'none',opacity:1,borderRadius:'16px'}],dialog.id==='photoViewer'?'layout':'modal');
  }
  async function close(dialog) {
    if (!dialog.open || dialog.classList.contains('closing')) return;
    dialog.classList.add('closing');
    if(dialog.id==='photoViewer' && !document.querySelector('[data-view-photo="'+space.viewerIndex+'"]')) {
      book.page=space.viewerIndex;
      renderPhotos();
    }
    const style=getComputedStyle(dialog);
    const from={transform:style.transform,opacity:style.opacity,borderRadius:style.borderRadius};
    const motion=animate(dialog,[from,frame(dialog)],dialog.id==='photoViewer'?'layout':'modal');
    if(motion) await motion.finished.catch(()=>{});
    dialog.close();
    dialog.classList.remove('closing');
    if(dialog.id==='photoViewer') document.querySelector('[data-view-photo="'+space.viewerIndex+'"]')?.focus({preventScroll:true});
  }
  document.querySelectorAll('dialog').forEach(d=>{
    d.addEventListener('cancel',e=>{e.preventDefault();close(d)});
    d.addEventListener('click',e=>{
      if(e.target!==d) return;
      const r=d.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) close(d);
    });
  });
  const links=document.querySelectorAll('.space-nav a');
  function active() {
    const top=document.querySelector('.space-top').getBoundingClientRect().bottom+65;
    let current=links[0];
    for(const link of links) if(document.querySelector(link.hash).getBoundingClientRect().top<=top) current=link;
    if(innerHeight+scrollY>=document.documentElement.scrollHeight-2 && scrollY>0) current=links[links.length-1];
    for(const link of links) {
      if(link===current) link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    }
  }
  if(links.length) {
    let tick=false;
    addEventListener('scroll',()=>{if(!tick) requestAnimationFrame(()=>{tick=false;active()});tick=true},{passive:true});
    addEventListener('resize',active);
    active();
  }
  return {open,close,reveal,layout,reduced,active};
})();
