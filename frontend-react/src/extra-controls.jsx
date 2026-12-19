import {glassButtonProps} from './album-paper-optics';
import {useState} from 'react';
import {GlassTabs} from './vendor/liquid-glass/glass-tabs';
import {Checkbox} from './vendor/liquid-glass/controls/Checkbox';
import {Switch} from './vendor/liquid-glass/controls/Switch';
import {GlassButtonGroup,GlassButtonGroupItem} from './vendor/liquid-glass/glass-button-group';
import {GlassDropdownMenu,GlassDropdownMenuTrigger,GlassDropdownMenuContent,GlassDropdownMenuItem} from './vendor/liquid-glass/glass-dropdown-menu';
import {GlassPopover,GlassPopoverTrigger,GlassPopoverContent} from './vendor/liquid-glass/glass-popover';
import {GlassAccordion,GlassAccordionList,GlassAccordionItem,GlassAccordionTrigger,GlassAccordionContent} from './vendor/liquid-glass/glass-accordion';
import {GlassDateReel} from './vendor/liquid-glass/glass-date-reel';
import {GlassDialog,GlassDialogContent} from './vendor/liquid-glass/glass-dialog';
import {GlassButton} from './vendor/liquid-glass/glass-button';

const label=el=>el.getAttribute('aria-label')||el.textContent.trim();
const buttons=el=>[...el.querySelectorAll(':scope > button')];
function toggle(el,slot,draw,{on,observe}){
  const check=el.type==='checkbox',Control=check?Checkbox:Switch;
  const checked=()=>check?el.checked:el.getAttribute('aria-checked')==='true';
  const name=el.getAttribute('aria-label')||el.labels?.[0]?.textContent.trim()||'分享';
  function sync(){
    draw(<Control label="" color="#bf4c77" checked={checked()} disabled={el.disabled||el.getAttribute('aria-disabled')==='true'} size="sm"
      onChange={next=>{if(next!==checked()&&!el.disabled)el.click();}}/>);
    const b=slot.querySelector('[role=switch],[role=checkbox],button');
    b?.setAttribute('aria-label',name);
    if(el.hasAttribute('aria-labelledby'))b?.setAttribute('aria-labelledby',el.getAttribute('aria-labelledby'));
    if(el.hasAttribute('aria-describedby'))b?.setAttribute('aria-describedby',el.getAttribute('aria-describedby'));
  }
  sync();
  const off=[observe(el,sync),on(el,'change',()=>queueMicrotask(sync)),on(el,'couple:check-refresh',sync)];
  return ()=>off.forEach(f=>f());
}
export {toggle as switch,toggle as check};

export function tabs(el,slot,draw,{observe}){
  function sync(){
    const list=buttons(el);if(!list.length)return;
    const active=list.findIndex(b=>b.getAttribute('aria-pressed')==='true'||b.getAttribute('aria-selected')==='true');
    slot.inert=list.every(b=>b.disabled);
    draw(<GlassTabs className="lg-segments" highlightClassName="lg-highlight" size="sm" aria-label={el.getAttribute('aria-label')||'视角'}
      options={list.map((b,i)=>({value:String(i),label:b.textContent.trim()}))}
      value={active<0?null:String(active)} onValueChange={i=>list[i]?.click()}/>);
    slot.querySelectorAll('[role=radio]').forEach((b,i)=>b.setAttribute('aria-disabled',String(!!list[i]?.disabled)));
  }
  sync();return observe(el,sync,true);
}
export function group(el,slot,draw,{observe}){
  const sync=()=>draw(<GlassButtonGroup {...glassButtonProps} size="sm" aria-label="调整顺序">
    {buttons(el).map((b,i)=><GlassButtonGroupItem key={i} aria-label={label(b)} disabled={b.disabled}
      onClick={()=>b.click()}>{b.textContent}</GlassButtonGroupItem>)}
  </GlassButtonGroup>);
  sync();return observe(el,sync,true);
}
export function menu(el,slot,draw,{observe}){
  const sync=()=>draw(<GlassDropdownMenu>
    <GlassDropdownMenuTrigger disabled={el.disabled} aria-label={label(el)} className={el.matches('.travel-manage-more')?'lg-more':''}>{el.textContent}</GlassDropdownMenuTrigger>
    <GlassDropdownMenuContent className="lg-kit lg-popup" container={el.closest('dialog')} align="end">
      {el.glassItems(el).map(({text,variant,disabled},i)=><GlassDropdownMenuItem key={text}
        disabled={disabled} destructive={variant==='danger'} onSelect={()=>queueMicrotask(()=>{
          if(el.isConnected)el.glassItems(slot.querySelector('button'))[i]?.run();
        })}>{text}</GlassDropdownMenuItem>)}
    </GlassDropdownMenuContent>
  </GlassDropdownMenu>);
  sync();return observe(el,sync);
}
function Reactions({el,disabled}){
  const [open,setOpen]=useState(false);
  return <GlassPopover open={open} onOpenChange={setOpen}>
    <GlassPopoverTrigger aria-label={label(el)} className="lg-more" disabled={disabled}>{el.textContent}</GlassPopoverTrigger>
    <GlassPopoverContent aria-label="选择表情回应" className="lg-kit lg-popup lg-emoji" over="edge" sideOffset={6} container={el.closest('dialog')}>
      <div>{el.glassReactions().map(({emoji,label,active,run})=><GlassButton {...glassButtonProps} key={label} size="sm"
        aria-label={label} aria-pressed={active} onClick={()=>{setOpen(false);run();}}>{emoji}</GlassButton>)}</div>
    </GlassPopoverContent>
  </GlassPopover>;
}
export function popover(el,slot,draw,{observe}){
  const sync=()=>draw(<Reactions el={el} disabled={el.disabled}/>);
  sync();return observe(el,sync);
}

export function accordion(el,slot,draw,{on}){
  const summary=el.querySelector('summary');
  const title=[...summary.childNodes],body=[...el.childNodes].filter(n=>n!==summary);
  const titleHost=node=>{if(node)node.append(...title);};
  const bodyHost=node=>{if(node)node.append(...body);};
  const restore=()=>{summary.append(...title);el.append(...body);};
  function sync(){
    draw(<GlassAccordion variant="tiles" bounce={false} tempo="quick" value={el.open?['item']:[]}
      onValueChange={next=>{el.open=next.includes('item');}}>
      <GlassAccordionList><GlassAccordionItem value="item">
        <GlassAccordionTrigger><span ref={titleHost}/></GlassAccordionTrigger>
        <GlassAccordionContent keepMounted><div ref={bodyHost}/></GlassAccordionContent>
      </GlassAccordionItem></GlassAccordionList>
    </GlassAccordion>);
  }
  try{sync();}catch(e){restore();throw e;}
  const off=on(el,'toggle',sync);
  return ()=>{off();restore();};
}

// Keep native keyboard entry and validation. Only the calendar affordance opens the reels.
export function date(el,slot,draw,{on}){
  if(!slot.showPopover||el.type!=='date')return;
  slot.popover='auto';slot.setAttribute('role','dialog');slot.setAttribute('aria-label','选择日期');
  el.after(slot);
  function open(e){
    if(el.disabled||el.readOnly)return;
    const r=el.getBoundingClientRect();
    if(e.type==='click'&&(!e.detail||e.clientX<r.right-38))return;
    if(e.type==='keydown'&&!(e.altKey&&e.key==='ArrowDown'))return;
    e.preventDefault();
    if(slot.matches(':popover-open')){slot.hidePopover();return;}
    const now=new Date();
    let day=el.value||new Date(now-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
    if(el.min&&day<el.min)day=el.min;
    if(el.max&&day>el.max)day=el.max;
    const close=()=>{slot.hidePopover();el.focus({preventScroll:true});};
    const apply=()=>{
      if(!day||el.disabled||el.readOnly)return;
      close();
      if(day===el.value)return;
      el.value=day;
      el.dispatchEvent(new Event('input',{bubbles:true}));
      el.dispatchEvent(new Event('change',{bubbles:true}));
    };
    draw(<><GlassDateReel mode="date" locale="zh-CN" defaultValue={day} min={el.min||undefined}
      max={el.max||undefined} aria-label="选择日期" onValueChange={value=>{day=value;}}/>
      <div><GlassButton {...glassButtonProps} type="button" size="sm" onClick={close}>取消</GlassButton>
      <GlassButton {...glassButtonProps} type="button" size="sm" onClick={apply}>确定</GlassButton></div></>);
    slot.style.left='0';slot.style.top='0';slot.showPopover();
    const {width,height}=slot.getBoundingClientRect();
    slot.style.left=Math.max(6,Math.min(innerWidth-width-6,r.left))+'px';
    slot.style.top=Math.max(6,Math.min(innerHeight-height-6,r.bottom+height+8<innerHeight?r.bottom+4:r.top-height-4))+'px';
    slot.querySelector('[tabindex="0"]')?.focus({preventScroll:true});
  }
  const off=[on(el,'click',open),on(el,'keydown',open),on(slot,'toggle',()=>{if(!slot.matches(':popover-open'))draw(null);})];
  return ()=>off.forEach(f=>f());
}

// The existing dialog keeps top-layer modality, cancellation and return focus.
// Move its form once into the inline pane. A close restores the same nodes.
export function dialog(el,slot,draw){
  const children=[...el.childNodes],active=document.activeElement;
  const restore=()=>{el.removeAttribute('role');el.append(...children);};
  slot.className='lg-kit lg-dialog';
  el.append(slot);
  try{
    draw(<GlassDialog modal={false} open onOpenChange={open=>{
      if(!open&&el.open&&!el.querySelector('#photoRenameSave:disabled'))el.querySelector('#photoRenameCancel').click();
    }}>
      <GlassDialogContent inline dim={0} initialFocus="#photoRenameInput" finalFocus={false} aria-describedby="photoRenameHelp"
        className="lg-kit lg-pane" aria-labelledby="photoRenameTitle">
        <div ref={node=>{if(node)node.append(...children);}}/>
      </GlassDialogContent>
    </GlassDialog>);
    if(!slot.contains(el.querySelector('form')))throw Error('Missing inline pane');
    el.setAttribute('role','presentation');
    if(slot.contains(active)){active.focus({preventScroll:true});active.select?.();}
  }catch(e){restore();throw e;}
  return restore;
}
