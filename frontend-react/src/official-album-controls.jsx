import {useLayoutEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {GlassLayer} from './vendor/liquid-glass/glass-layer';
import {GlassSelect} from './vendor/liquid-glass/glass-select';
import {getGlassEngine,prepareAlbumGlassEngine} from './vendor/liquid-glass/engine';
import {glassButtonProps,registerAlbumOptics} from './album-paper-optics';
import {mountAlbumModeLens} from './space-nav-glass';
import css from './album-control-glass.css?raw';

const forced=matchMedia('(forced-colors: active)');
const gentle=matchMedia('(prefers-reduced-motion: reduce)');

function bindGallery(controls){
  const buttons=[...controls.querySelectorAll(':scope > button')];
  if(buttons.length!==5)return;
  let root,dispose=[];
  const sync=async()=>{
    if (forced.matches||gentle.matches) {
      root?.unmount();root=undefined;
      dispose.forEach(fn=>fn());dispose=[];
      for(const b of buttons) {delete b.dataset.glassHost;delete b.dataset.albumGlassAction;}
      return;
    }
    await prepareAlbumGlassEngine();
    if(root||!getGlassEngine()||forced.matches||gentle.matches||!controls.isConnected)return;
    root=createRoot(document.createElement('span'));
    for(const b of buttons){
      b.dataset.glassHost='';b.dataset.albumGlassAction='';
      dispose.push(registerAlbumOptics(b,{useSelf:true}));
    }
    // GlassButton's exact official Layer, on the original native elements:
    // the album keeps ownership of disabled, photo ID, accessible name and activation.
    root.render(buttons.map((b,i)=>createPortal(<GlassLayer {...glassButtonProps} pull={false}/>,b,i)));
  };
  const io=new IntersectionObserver(entries=>{
    if(!entries.some(e=>e.isIntersecting))return;
    io.disconnect();sync();
    forced.addEventListener('change',sync);gentle.addEventListener('change',sync);
  },{rootMargin:'30px'});
  io.observe(controls);
}

// One official Select adapter; the original native field owns each submitted value.
const bridges=new WeakMap();
function ensureControlStyles(){
  if(document.getElementById('couple-official-control-style'))return;
  const s=document.createElement('style');s.id='couple-official-control-style';s.textContent=css;document.head.append(s);
}
function Filter({native,label,variant,slot,ready}){
  const read=()=>({
    index:native.selectedIndex,disabled:native.matches(':disabled'),
    rows:Array.from(native.options,(o,i)=>({value:'choice-'+i,label:o.label,
      disabled:o.disabled||!!o.closest('optgroup:disabled')})),
  });
  const [data,setData]=useState(read);
  const [sideOffset,setSideOffset]=useState(0);
  useLayoutEffect(()=>{
    const sync=()=>setData(read());
    const reset=()=>queueMicrotask(sync);
    const mo=new MutationObserver(sync);
    mo.observe(native,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['label','disabled','selected','value']});
    const fieldset=native.closest('fieldset');if(fieldset)mo.observe(fieldset,{attributes:true,attributeFilter:['disabled']});
    native.addEventListener('change',sync);native.addEventListener('couple:select-refresh',sync);
    native.form?.addEventListener('reset',reset);ready();
    const trigger=slot.querySelector('button[role="combobox"]');
    const measure=()=>{
      // Use the unscaled closed control height, not its temporary glass swell.
      const height=trigger?.offsetHeight;
      if(!height)return;
      // Run overlap as part of SDK collision placement: the panel edge sits on
      // the trigger edge; the existing list padding stays inside the panel.
      setSideOffset(-height);
    };
    measure();
    const sizing=trigger&&typeof ResizeObserver==='function'?new ResizeObserver(measure):null;
    sizing?.observe(trigger,{box:'border-box'});window.addEventListener('resize',measure);
    return ()=>{
      sizing?.disconnect();window.removeEventListener('resize',measure);
      mo.disconnect();native.removeEventListener('change',sync);native.removeEventListener('couple:select-refresh',sync);native.form?.removeEventListener('reset',reset);
    };
  },[native,slot,ready]);
  return <GlassSelect label={label} sideOffset={sideOffset} container={native.closest('dialog')||undefined}
    travel={variant==='travel'} className={'album-basic-select'+(variant==='travel'?' ui-select--travel':'')}
    options={data.rows} value={data.rows[data.index]?.value??null} disabled={data.disabled}
    onValueChange={key=>{
      if(native.matches(':disabled'))return;
      const i=data.rows.findIndex(r=>r.value===key),o=native.options[i];
      if(!o||o.disabled||o.closest('optgroup:disabled')||i===native.selectedIndex)return;
      native.selectedIndex=i;
      native.dispatchEvent(new Event('change',{bubbles:true}));
    }}/>;
}

export function bindOfficialSelect(native,{label,variant='album',wrapper=native}={}){
  if(!(native instanceof HTMLSelectElement)||!wrapper?.isConnected||native.multiple||native.size>1)return;
  if(bridges.has(native))return bridges.get(native);
  ensureControlStyles();
  const originalHidden=wrapper.hidden;
  // A disabled or aria-disabled control stays disabled; permissions/hidden are never inferred.
  if(originalHidden)return;
  const slot=document.createElement('div');
  slot.className='album-basic-select-slot ui-select-slot--'+variant;slot.hidden=true;wrapper.after(slot);
  let root,dead=false,visible=false,returning=false;
  const btn=()=>slot.querySelector('[role=combobox]');
  const ready=()=>{if(!dead&&btn()){
    const giveBack=returning&&document.activeElement===native;
    slot.hidden=false;wrapper.hidden=true;returning=false;
    if(giveBack&&!native.matches(':disabled'))btn().focus({preventScroll:true});
  }};
  const teardown=()=>{
    const button=btn(),list=document.getElementById(button?.getAttribute('aria-controls')||'');
    const focused=slot.contains(document.activeElement)||list?.contains(document.activeElement);
    root?.unmount();root=undefined;slot.hidden=true;wrapper.hidden=originalHidden;
    if(focused&&native.isConnected&&!native.matches(':disabled'))native.focus({preventScroll:true});
  };
  const supported=()=>!forced.matches&&!gentle.matches&&typeof IntersectionObserver==='function';
  async function sync(){
    if(dead)return;
    if(!supported()){teardown();return;}
    if(root||!visible||(document.activeElement===native&&!returning))return;
    try{await prepareAlbumGlassEngine();}catch{return;}
    if(dead||root||!supported()||!getGlassEngine()||!native.isConnected||(document.activeElement===native&&!returning))return;
    root=createRoot(slot);root.render(<Filter native={native} label={label} variant={variant} slot={slot} ready={ready}/>);
  }
  const io=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    if(entries.some(e=>e.isIntersecting)){visible=true;io.disconnect();sync();}
  },{rootMargin:'60px'}):null;
  io?.observe(wrapper);
  const labels=[...(native.labels||[])].filter(l=>l!==wrapper);
  const focusFromLabel=e=>{if(!slot.hidden&&btn()&&!native.matches(':disabled')){e.preventDefault();btn().focus();}};
  for(const l of labels)l.addEventListener('click',focusFromLabel);
  native.addEventListener('blur',sync);forced.addEventListener('change',sync);gentle.addEventListener('change',sync);
  const api={
    refresh(){native.dispatchEvent(new Event('couple:select-refresh'));sync();},
    focus(options={preventScroll:true}){if(slot.hidden){returning=true;native.focus(options);sync();}else (btn()||native).focus(options);},
    destroy(){if(dead)return;dead=true;io?.disconnect();native.removeEventListener('blur',sync);
      forced.removeEventListener('change',sync);gentle.removeEventListener('change',sync);
      for(const l of labels)l.removeEventListener('click',focusFromLabel);
      teardown();slot.remove();bridges.delete(native);},
  };
  bridges.set(native,api);return api;
}
function bindFilter(id,label){
  const native=document.getElementById(id),parent=native?.closest('label');
  if(parent?.matches('.space-tools > label'))bindOfficialSelect(native,{label,wrapper:parent});
}

export function mountOfficialAlbumControls(){
  const album=document.getElementById('memories');
  if(!album||typeof IntersectionObserver!=='function')return;
  ensureControlStyles();
  bindFilter('photoPeriod','上传时间');
  bindFilter('eventOrder','排序');
  let marked;
  const sync=()=>{
    const picker=album.querySelector(':scope > [data-album-mode-picker]');
    const controls=album.querySelector(':scope > [data-album-gallery] > [data-album-gallery-controls]');
    if(!picker||!controls||marked===picker)return;
    marked=picker;
    mountAlbumModeLens(picker);
    bindGallery(controls);
  };
  const mo=new MutationObserver(sync);
  mo.observe(album,{childList:true});
  sync();
}