const MODES = Object.freeze({book:'相册本',swipe:'拖甩卡片',ink:'墨水轮播'});
const mounted = new WeakMap();
const identity = row => row?.id ?? null;
const allow = () => true;

function originFor(origin) {
  if(!Number.isFinite(origin?.x) || !Number.isFinite(origin?.y)) return null;
  return {x:Math.max(0,Math.min(1,origin.x)),y:Math.max(0,Math.min(1,origin.y))};
}

function albumRows(input) {
  const rows=[], ids=new Set();
  for(const source of Array.isArray(input)?input:[]) {
    if(typeof source?.id!=='string' || !source.id || ids.has(source.id)) continue;
    let path;
    try {path='/api/photos/'+encodeURIComponent(source.id);}
    catch {continue;}
    if(source.src!==path) continue;
    ids.add(source.id);
    rows.push(Object.freeze({id:source.id,name:typeof source.name==='string'&&source.name?source.name:'相册照片',src:path}));
  }
  return Object.freeze(rows);
}

// Only an enhancement failure uses this basic native picture, not a second gallery.
function mountPlainGallery({host,onAvailability}) {
  let entry=null;
  return {
    update({photos,index}) {
      const row=photos[index];
      // Retain a settled identical picture on metadata-only updates.
      if(row&&entry?.id===row.id&&entry.src===row.src) {
        entry.name=row.name;
        entry.picture.alt=row.name;
        if(entry.failed)entry.notice.textContent='暂时无法预览「'+row.name+'」。';
        onAvailability(entry.settled,row.id);
        return;
      }
      entry=null;
      onAvailability(false);
      host.replaceChildren();
      if(!row)return;
      const picture=host.ownerDocument.createElement('img'),notice=host.ownerDocument.createElement('p');
      picture.className='album-mode-fallback-image';
      picture.decoding='async';picture.alt=row.name;picture.hidden=true;
      notice.className='album-mode-empty';notice.setAttribute('role','status');notice.textContent='正在加载照片…';
      const target={id:row.id,src:row.src,name:row.name,picture,notice,settled:false,failed:false};
      entry=target;
      const finish=ok=>{
        if(entry!==target||target.settled)return;
        target.settled=true;target.failed=!ok;
        picture.hidden=!ok;
        if(ok)notice.hidden=true;
        else notice.textContent='暂时无法预览「'+target.name+'」。';
        onAvailability(true,target.id);
      };
      picture.addEventListener('load',()=>finish(true),{once:true});
      picture.addEventListener('error',()=>finish(false),{once:true});
      host.append(picture,notice);
      picture.src=target.src;
      if(picture.complete&&picture.naturalWidth>0)finish(true);
    },
    destroy(){entry=null;host.replaceChildren();}
  };
}

export function mountAlbumModes({
  root, readPhotos, openPhoto, canSwitch=allow, canRename=allow, canDelete=allow, adapters={},
}={}) {
  const book=root?.querySelector(':scope > #albumBook');
  if(!book || typeof readPhotos!=='function' || typeof openPhoto!=='function') return null;
  if(mounted.has(root)) return mounted.get(root);

  const doc=root.ownerDocument, initialView=root.getAttribute('data-album-view');
  const life=new AbortController(),{signal}=life;
  const make=(tag,className,data,label) => {
    const node=doc.createElement(tag);
    node.className=className;
    if(data) node.setAttribute(data,'');
    if(label) node.textContent=label;
    return node;
  };
  const button=(label,data) => {
    const node=make('button','space-button quiet album-mode-button',data,label);
    node.type='button';
    return node;
  };
  const picker=make('div','album-mode-picker','data-album-mode-picker');
  picker.setAttribute('role','group');
  picker.setAttribute('aria-label','相册浏览模式');
  const choices={};
  for(const [key,label] of Object.entries(MODES)) {
    choices[key]=button(label,'data-album-mode');
    choices[key].dataset.albumMode=key;
    picker.append(choices[key]);
  }
  const gallery=make('section','album-mode-panel','data-album-gallery');
  gallery.hidden=true;
  const stage=make('div','album-mode-stage','data-album-gallery-stage');
  stage.setAttribute('role','group');
  const empty=make('p','album-mode-empty','data-album-mode-empty','这个相册还没有照片。');
  const position=make('p','album-mode-position','data-album-gallery-position');
  position.setAttribute('role','status');
  position.setAttribute('aria-atomic','true');
  const controls=make('div','album-mode-controls','data-album-gallery-controls');
  controls.setAttribute('role','group');
  controls.setAttribute('aria-label','照片操作');
  function stepButton(label,key,iconName) {
    const node=button('','data-album-gallery-step');
    node.dataset.albumGalleryStep=key;
    node.setAttribute('aria-label',label);
    const ns='http://www.w3.org/2000/svg', icon=doc.createElementNS(ns,'svg');
    icon.setAttribute('class','site-icon');
    icon.setAttribute('viewBox','0 0 24 24');
    icon.setAttribute('width','16');icon.setAttribute('height','16');
    icon.setAttribute('aria-hidden','true');icon.setAttribute('focusable','false');
    const use=doc.createElementNS(ns,'use');use.setAttribute('href','#site-'+iconName);icon.append(use);
    const text=make('span','album-mode-step-label',null,label);
    if(key==='previous')node.append(icon,text);else node.append(text,icon);
    return node;
  }
  const prev=stepButton('上一张','previous','left'),next=stepButton('下一张','next','right');
  const view=button('查看原图','data-album-mode-open');
  const edit=button('编辑','data-space-rename'),remove=button('删除','data-space-delete');
  edit.dataset.spaceRename='photo';remove.dataset.spaceDelete='photo';
  controls.append(prev,view,edit,remove,next);
  gallery.append(stage,empty,position,controls);
  book.before(picker);book.after(gallery);

  let current='book',photos=Object.freeze([]),index=-1,selectedId=null;
  let renderer=null,renderToken=0,visibleId=null;
  let queued=null,retryTimer=0,until=0;
  const selected=()=>photos[index];

  function syncControls() {
    const row=selected(),nav=photos.length>1,actionReady=Boolean(row&&row.id===visibleId);
    stage.tabIndex=row?0:-1;
    empty.hidden=Boolean(row);
    prev.disabled=next.disabled=!nav;
    view.disabled=!actionReady;
    if(actionReady) {
      view.dataset.item=row.id;
      view.setAttribute('aria-label','查看原图：'+row.name);
    } else {
      delete view.dataset.item;
      view.removeAttribute('aria-label');
    }
    for(const [control,check,verb] of [[edit,canRename,'重命名'],[remove,canDelete,'删除']]) {
      const offered=Boolean(row && (typeof check==='function'?check(row):check===true));
      control.hidden=Boolean(row&&!offered);
      control.disabled=!offered||!actionReady;
      if(!control.disabled) {
        control.dataset.item=row.id;
        control.setAttribute('aria-label',verb+'照片：'+row.name);
      } else {
        delete control.dataset.item;
        control.removeAttribute('aria-label');
      }
    }
    const text=(index+1)+' / '+photos.length;
    if(position.textContent!==text) position.textContent=text;
  }

  function deactivate() {
    const old=renderer;
    renderer=null;visibleId=null;
    renderToken++;
    try {old?.destroy();}
    catch { /* A damaged optional renderer never strands the book. */ }
    finally {stage.replaceChildren();}
  }

  function activate(nativeOnly=false) {
    const token=++renderToken;
    let ready=false;
    const args={
      host:stage,requestStep:(delta,origin)=>ready&&token===renderToken&&step(delta,origin),
      onAvailability(available,id) {
        if(signal.aborted||current==='book'||token!==renderToken)return;
        if(available===true){
          if(typeof id!=='string'||id!==selectedId)return;
          visibleId=id;
        }else{
          if(id!=null&&id!==selectedId)return;
          visibleId=null;
        }
        syncControls();
      },
    };
    const factory=nativeOnly?null:adapters[current];
    if(typeof factory==='function') {
      try {
        const active=factory(args);
        if(typeof active?.update==='function'&&typeof active?.destroy==='function'){
          renderer=active;ready=true;
          return;
        }
        active?.destroy?.();
      } catch {
        // The authenticated album and its shared controls remain usable.
      }
    }
    stage.replaceChildren();
    renderer=mountPlainGallery(args);
  }

  function show(reason,direction=0,origin=null) {
    // The target index can change before the visible card has changed. Keep
    // mutations detached from both IDs until the renderer confirms the target.
    if(reason!=='data'||visibleId!==selectedId)visibleId=null;
    syncControls();
    if(current==='book') return;
    if(!renderer) activate();
    const state={photos,index,direction,origin,reason};
    try {renderer.update(state);}
    catch {
      deactivate();activate(true);renderer.update(state);
    }
  }

  function sync() {
    if(signal.aborted) return;
    const incoming=albumRows(readPhotos());
    const same=incoming.length===photos.length&&incoming.every((row,i)=>{
      const last=photos[i];return row.id===last.id&&row.name===last.name&&row.src===last.src;
    });
    if(!same) {
      const kept=incoming.findIndex(row=>row.id===selectedId);
      const nearest=Math.max(0,Math.min(index,incoming.length-1));
      photos=incoming;
      index=incoming.length?(kept<0?nearest:kept):-1;
      selectedId=identity(selected());
      show('data');
    } else syncControls();
    if(queued&&canSwitch(queued)) flushSelection();
  }

  function navigate(to,direction,origin) {
    if(current==='book'||!photos[to]||to===index||signal.aborted) return false;
    index=to;selectedId=identity(selected());
    show('navigation',direction,originFor(origin));
    return true;
  }

  function step(delta,origin=null) {
    const n=photos.length;
    if(n<2||(delta!==-1&&delta!==1)) return false;
    return navigate((index+delta+n)%n,delta,origin);
  }

  function clearSelection() {
    queued=null;
    clearTimeout(retryTimer);retryTimer=0;
  }

  function applyMode(mode) {
    const focusWasInGallery=gallery.contains(doc.activeElement)||(mode!=='book'&&book.contains(doc.activeElement));
    deactivate();
    current=mode;
    root.dataset.albumView=mode;
    gallery.hidden=mode==='book';
    gallery.setAttribute('aria-label',MODES[mode]);
    stage.setAttribute('aria-label',MODES[mode]+'照片。可用左右方向键浏览。');
    for(const [key,node] of Object.entries(choices)) node.setAttribute('aria-pressed',String(key===mode));
    if(!gallery.hidden) show('init');
    if(focusWasInGallery) choices[mode].focus({preventScroll:true});
    return true;
  }

  function flushSelection() {
    if(!queued||signal.aborted) return;
    if(canSwitch(queued)){
      const mode=queued;clearSelection();applyMode(mode);
      return;
    }
    if(Date.now()>=until){clearSelection();return;}
    if(!retryTimer)retryTimer=setTimeout(()=>{retryTimer=0;flushSelection();},80);
  }

  function select(mode) {
    if(signal.aborted||!Object.hasOwn(MODES,mode)) return false;
    clearSelection();
    if(mode===current)return true;
    if(canSwitch(mode))return applyMode(mode);
    // Never cancel, remount, or hide the real paper while its turn is ongoing.
    queued=mode;until=Date.now()+3000;
    flushSelection();
    return false;
  }

  function focusTarget(kind,id) {
    if(current==='book'||signal.aborted)return null;
    if(id!=null&&selectedId===String(id)){
      const specific=kind==='rename'?edit:kind==='delete'?remove:null;
      if(specific&&!specific.hidden&&!specific.disabled)return specific;
    }
    return view.disabled?choices[current]:view;
  }

  const keyboardEvent=event=>!event.defaultPrevented&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey;
  const on=(node,type,fn)=>node.addEventListener(type,fn,{signal});
  on(picker,'click',event=>{
    const key=event.target.closest?.('[data-album-mode]')?.dataset.albumMode;
    if(key)select(key);
  });
  on(picker,'keydown',event=>{
    if(!keyboardEvent(event))return;
    const keys=Object.keys(MODES),from=keys.indexOf(event.target.dataset.albumMode);
    if(from<0)return;
    let to;
    if(event.key==='ArrowLeft')to=(from+keys.length-1)%keys.length;
    else if(event.key==='ArrowRight')to=(from+1)%keys.length;
    else if(event.key==='Home')to=0;
    else if(event.key==='End')to=keys.length-1;
    else return;
    event.preventDefault();
    choices[keys[to]].focus({preventScroll:true});select(keys[to]);
  });
  on(gallery,'keydown',event=>{
    if(!keyboardEvent(event)||event.target.closest?.('input,select,textarea,[contenteditable]'))return;
    const delta=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0;
    if(delta&&step(delta,stepOrigin(delta)))event.preventDefault();
  });
  function stepOrigin(delta,event) {
    if(current!=='ink')return null;
    const box=stage.getBoundingClientRect(), x=event?.clientX, y=event?.clientY;
    if(event?.detail>0&&box.width>0&&box.height>0&&x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom){
      return {x:(x-box.left)/box.width,y:(y-box.top)/box.height};
    }
    return {x:delta<0?0:1,y:.5};
  }
  on(prev,'click',event=>step(-1,stepOrigin(-1,event)));
  on(next,'click',event=>step(1,stepOrigin(1,event)));
  on(view,'click',()=>{if(!view.disabled&&current!=='book'&&selectedId!==null)openPhoto(selectedId,view);});
  const volume=book.querySelector('#albumVolume');
  if(volume)on(volume,'album-turn-settled',flushSelection);

  function destroy() {
    if(signal.aborted)return;
    life.abort();clearSelection();
    try {deactivate();}
    finally {
      picker.remove();gallery.remove();mounted.delete(root);
      if(initialView===null)root.removeAttribute('data-album-view');
      else root.setAttribute('data-album-view',initialView);
    }
  }

  const controller=Object.freeze({sync,mode:()=>current,select,focusTarget,destroy});
  mounted.set(root,controller);
  applyMode('book');sync();
  return controller;
}
