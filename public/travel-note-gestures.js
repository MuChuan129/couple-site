const NOTE='button[data-travel-note]';
const ACTION_MS=3000;
const TOUCH_PICK_MS=500;
const MOVE_PX=9;

// The persistent root is the paper dialog's scroll shell. Notes re-render inside it.
export function mountTravelNoteGestures({root,enabled=()=>true,onEdit=()=>{},onMerge=()=>{},onSplit=()=>{},onSelect=()=>{}}){
  const doc=root.ownerDocument, win=doc.defaultView;
  const controller=new AbortController(), signal=controller.signal;
  let selected=null, anchor=null, touchPicking=false, press=null, menu=null, menuTrigger=null;
  let swallow=null, swallowTimer=0;
  const listen=(at,type,fn,opts={})=>at.addEventListener(type,fn,{...opts,signal});
  const sr=doc.createElement('span');
  sr.setAttribute('role','status');
  sr.style.cssText='position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;pointer-events:none';
  root.append(sr);

  function record(el){
    const button=el?.closest?.(NOTE);
    if(!button||!root.contains(button)||button.disabled)return null;
    const {category,start,end}=button.dataset;
    if(!category||start===undefined||end===undefined)return null;
    const a=Number(start),b=Number(end);
    return Number.isInteger(a)&&a>=0&&Number.isInteger(b)&&b>=a?
      {button,category,start:a,end:b}:null;
  }
  const owned=()=>[...root.querySelectorAll(NOTE)].map(record).filter(Boolean);
  function recordsFor(range){
    if(!range)return [];
    return owned().filter(r=>r.category===range.category&&r.start>=range.start&&r.end<=range.end)
      .sort((a,b)=>a.start-b.start);
  }
  function valid(range){
    const rows=recordsFor(range);
    let next=range?.start;
    return rows.length>1&&rows.every(r=>{
      if(r.start!==next)return false;
      next=r.end+1;return true;
    })&&next===range.end+1;
  }
  const includes=(range,r)=> Boolean(range&&r&&range.category===r.category&&r.start>=range.start&&r.end<=range.end);
  function paint(){
    for(const el of root.querySelectorAll(NOTE))el.toggleAttribute('data-travel-selected',includes(selected,record(el)));
  }
  function announce(text){
    if(!sr.isConnected)root.append(sr);
    sr.textContent=text;
  }
  function setRange(a,b){
    if(!a||!b||a.category!==b.category)return;
    selected={category:a.category,start:Math.min(a.start,b.start),end:Math.max(a.end,b.end)};
    paint();onSelect({...selected});
  }
  function clearRange(){
    const had=selected||anchor;
    selected=null;anchor=null;touchPicking=false;paint();
    if(had)onSelect(null);
  }
  function closeMenu(restore=false){
    if(!menu)return;
    const trigger=menuTrigger;
    menu.remove();menu=null;menuTrigger=null;
    if(restore&&trigger?.isConnected)trigger.focus({preventScroll:true});
  }
  function suppress(button){
    win.clearTimeout(swallowTimer);
    swallow=button;
    swallowTimer=win.setTimeout(()=>{swallow=null;},750);
  }
  function cancelTimer(){
    if(press){win.clearTimeout(press.timer);press.timer=0;}
  }
  function cancelPress(preventClick=false){
    if(!press)return;
    cancelTimer();
    if(preventClick)suppress(press.origin.button);
    press=null;
  }
  function choice(r){
    if(!r)return null;
    if(includes(selected,r)&&valid(selected))return 'merge';
    if(r.end>r.start)return 'split';
    return null;
  }
  function openMenu(r,kind){
    if(!enabled()||!r?.button.isConnected||!kind)return false;
    closeMenu();
    const snapshot=selected&&{...selected};
    const popup=doc.createElement('div');
    popup.className='travel-note-menu';
    popup.setAttribute('role','group');
    popup.setAttribute('aria-label','备注操作');
    popup.style.cssText='position:fixed;z-index:60;display:flex;gap:6px;max-width:calc(100vw - 16px);visibility:hidden';
    const run=doc.createElement('button'), cancel=doc.createElement('button');
    run.type=cancel.type='button';
    run.textContent=kind==='merge'?'合并':'拆分';
    cancel.textContent='取消';
    popup.append(run,cancel);root.append(popup);menu=popup;menuTrigger=r.button;
    const hit=r.button.getBoundingClientRect(), boxes=popup.getBoundingClientRect();
    const vv=win.visualViewport;
    const vx=vv?.offsetLeft??0,vy=vv?.offsetTop??0;
    const right=vx+(vv?.width??win.innerWidth),bottom=vy+(vv?.height??win.innerHeight);
    const gap=8;
    popup.style.left=Math.max(vx+gap,Math.min(right-boxes.width-gap,hit.left+(hit.width-boxes.width)/2))+'px';
    popup.style.top=Math.max(vy+gap,Math.min(bottom-boxes.height-gap,hit.bottom+gap+boxes.height<=bottom?hit.bottom+gap:hit.top-boxes.height-gap))+'px';
    popup.style.visibility='visible';
    // The pointer already down when the menu opened is never an action click.
    let armed=false;
    popup.addEventListener('pointerdown',()=>{armed=true;},{signal});
    popup.addEventListener('keydown',e=>{
      if(e.key==='Tab'){
        e.preventDefault();(doc.activeElement===run?cancel:run).focus();
      }
    },{signal});
    run.addEventListener('click',e=>{
      if((e.detail>0&&!armed)||!enabled()||!r.button.isConnected)return;
      if(kind==='merge'){
        if(!valid(snapshot)){closeMenu(true);return;}
        const buttons=recordsFor(snapshot).map(row=>row.button);
        closeMenu(true);clearRange();
        onMerge({...snapshot,categoryId:snapshot.category,trigger:r.button,buttons});
      }else{
        closeMenu(true);clearRange();onSplit(r.button);
      }
    },{signal});
    cancel.addEventListener('click',e=>{
      if(e.detail>0&&!armed)return;
      closeMenu(true);
    },{signal});
    run.focus({preventScroll:true});
    return true;
  }
  function scrollSnapshot(node){
    const offsets=[];
    for(let n=node;n;n=n.parentElement)offsets.push([n,n.scrollLeft,n.scrollTop]);
    return offsets;
  }
  function unchangedScroll(offsets){
    return offsets.every(([n,x,y])=>n.scrollLeft===x&&n.scrollTop===y);
  }
  function pointerDown(e){
    if(!enabled()||e.button!==0||e.isPrimary===false)return;
    const r=record(e.target);
    if(!r){if(menu&&!menu.contains(e.target))closeMenu();return;}
    if(menu)closeMenu();
    const existing=choice(r), touch=e.pointerType==='touch';
    const pending={id:e.pointerId,x:e.clientX,y:e.clientY,origin:r,touch,timer:0,
      started:win.performance.now(),existing,offsets:scrollSnapshot(r.button),drag:false,scrolled:false,consumed:false};
    press=pending;
    if(existing){
      pending.timer=win.setTimeout(()=>{
        if(press!==pending||!enabled()||!pending.origin.button.isConnected||!unchangedScroll(pending.offsets))return;
        const current=choice(pending.origin);
        if(current!==existing)return;
        pending.consumed=openMenu(pending.origin,existing);
      },ACTION_MS);
    }else if(touch&&!touchPicking){
      pending.timer=win.setTimeout(()=>{
        if(press!==pending||!enabled()||!pending.origin.button.isConnected||!unchangedScroll(pending.offsets))return;
        anchor=pending.origin;touchPicking=true;setRange(anchor,anchor);
        pending.consumed=true;
        announce('已选起点，请轻点同一分类的另一行，再按住选区 3 秒。');
      },TOUCH_PICK_MS);
    }
  }
  function pointerMove(e){
    const current=press;
    if(!current||e.pointerId!==current.id)return;
    if(Math.hypot(e.clientX-current.x,e.clientY-current.y)<=MOVE_PX&&!current.drag)return;
    cancelTimer();
    if(current.touch){
      if(current.consumed&&touchPicking)clearRange();
      current.scrolled=true;
      return;
    }
    if(current.consumed)return;
    current.drag=true;
    const other=record(doc.elementFromPoint(e.clientX,e.clientY));
    if(other?.category===current.origin.category){
      anchor=current.origin;touchPicking=false;setRange(anchor,other);
    }
  }
  function pointerUp(e){
    const current=press;
    if(!current||e.pointerId!==current.id)return;
    const end=record(doc.elementFromPoint(e.clientX,e.clientY));
    if(current.drag&&valid(selected))announce('已选备注范围，按住选区 3 秒，再选择合并。');
    const heldTooLong=Boolean(current.existing&&win.performance.now()-current.started>=TOUCH_PICK_MS);
    cancelPress(current.drag||current.consumed||current.scrolled||heldTooLong||end?.button!==current.origin.button);
  }
  function click(e){
    const r=record(e.target);
    if(!r)return;
    if(swallow===r.button){
      e.preventDefault();e.stopImmediatePropagation();swallow=null;return;
    }
    if(!enabled())return;
    if(touchPicking&&anchor){
      if(r.category!==anchor.category){
        clearRange();onEdit(r.button);return;
      }
      setRange(anchor,r);
      if(valid(selected)){
        touchPicking=false;anchor=null;
        announce('范围已选定，按住选区 3 秒，再选择合并。');
      }
      return;
    }
    clearRange();onEdit(r.button);
  }
  function key(e){
    if(!enabled())return;
    const r=record(e.target);
    if(e.key==='Escape'&&(menu||selected)){
      e.preventDefault();e.stopPropagation();
      closeMenu(true);clearRange();cancelPress();return;
    }
    if(!r)return;
    if((e.key==='ArrowUp'||e.key==='ArrowDown')&&e.shiftKey){
      const step=e.key==='ArrowUp'?-1:1;
      const siblings=owned().filter(row=>row.category===r.category).sort((a,b)=>a.start-b.start);
      const next=siblings[siblings.findIndex(row=>row.button===r.button)+step];
      e.preventDefault();
      if(next){
        if(!anchor||anchor.category!==r.category)anchor=r;
        setRange(anchor,next);next.button.focus();
        announce('备注范围已选定，按菜单键或 Shift+F10 查看操作。');
      }
    }else if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){
      const kind=choice(r);
      if(kind){e.preventDefault();openMenu(r,kind);}
    }
  }
  function onScroll(){
    cancelPress(true);
    if(menu)closeMenu(true);
  }
  listen(root,'pointerdown',pointerDown);
  listen(doc,'pointermove',pointerMove);
  listen(doc,'pointerup',pointerUp);
  listen(doc,'pointercancel',e=>{
    if(press?.id!==e.pointerId)return;
    if(press.consumed&&touchPicking)clearRange();
    cancelPress(true);
  });
  listen(root,'click',click,{capture:true});
  listen(root,'keydown',key);
  listen(root,'contextmenu',e=>{if(record(e.target))e.preventDefault();});
  listen(doc,'scroll',onScroll,{capture:true,passive:true});
  listen(win,'blur',()=>{cancelPress(true);closeMenu();});
  listen(doc,'visibilitychange',()=>{if(doc.hidden){cancelPress(true);closeMenu();}});
  function reset(){
    cancelPress();closeMenu();clearRange();
    swallow=null;win.clearTimeout(swallowTimer);sr.textContent='';
  }
  return {reset,active:()=>Boolean(press||menu||selected),destroy:()=>{
    reset();controller.abort();sr.remove();
  }};
}
