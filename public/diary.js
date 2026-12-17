const NS='http://www.w3.org/2000/svg';
const stamps={
 heart:['爱心','M12 21 3.6 13C-1 8.4 5.6 2 10 6.1l2 2 2-2c4.4-4.1 11 2.3 6.4 6.9Z','#ea85a7'],
 sparkles:['闪光','M12 2c1 6 3 8 9 10-6 1-8 3-9 10-2-7-4-9-10-10 6-2 8-4 10-10Z','#f1c874'],
 cat:['猫爪','M5 12a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm5-3a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm5 0a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm5 3a3 3 0 1 1 0-6 3 3 0 0 1 0 6ZM6 17c0-2 4-6 6-6 3 0 6 4 6 6 0 3-3 4-6 3-3 1-6 0-6-3Z','#b394db'],
 hug:['拥抱','M4 12Q1 7 6 6q4 0 6 5 2-5 6-5 5 1 2 6l-8 8Z','#eea075'],
 flower:['小花','M12 7C7 0 3 4 6 9c-7 0-6 7 1 6-3 6 4 8 5 2 2 6 8 4 5-2 7 1 8-6 1-6 3-5-1-9-6-2Zm0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z','#ef88b5'],
 moon:['月亮','M17 2a10 10 0 1 0 5 14C12 19 8 8 17 2Z','#f0b979']
};
const ymd=d=>d.toISOString().slice(0,10);
const cnNow=()=>ymd(new Date(Date.now()+28800000));
const focus=node=>node?.focus({preventScroll:true});
function el(tag,cl,txt){const n=document.createElement(tag);if(cl)n.className=cl;
 if(tag==='button'&&n.classList.contains('diary-button'))n.dataset.uiButton=n.classList.contains('diary-primary')?'primary':'secondary';
 if(tag==='button'&&cl==='diary-icon')n.dataset.uiButton='icon';
 if(tag==='textarea'&&cl==='diary-note-input')n.dataset.uiField='';
 if(txt!=null)n.textContent=txt;return n;}
function button(txt,cl,fn){const n=el('button',cl,txt);n.type='button';n.addEventListener('click',fn);return n;}
function iconStamp(key){
 if(!Object.hasOwn(stamps,key))return document.createDocumentFragment();
 const [name,d,fill]=stamps[key], svg=document.createElementNS(NS,'svg'),p=document.createElementNS(NS,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('role','img');svg.setAttribute('aria-label',name);
 svg.setAttribute('class','diary-stamp');
 p.setAttribute('d',d);p.setAttribute('fill',fill);p.setAttribute('stroke','#88546e');p.setAttribute('stroke-width','.75');p.setAttribute('stroke-linejoin','round');p.setAttribute('fill-rule','evenodd');svg.append(p);return svg;
}
function ring(g,side){
 const svg=document.createElementNS(NS,'svg'),p=document.createElementNS(NS,'path');
 svg.setAttribute('viewBox','0 0 42 34');svg.setAttribute('aria-hidden','true');
 svg.setAttribute('class','diary-ring diary-ring-'+(g==='male'?'blue':g==='female'?'pink':'ink')+' diary-ring-'+side);
 p.setAttribute('d',side==='own'?'M39 13C36 2 18 1 8 8S2 29 14 31c14 2 29-4 25-18M26 4l4 1':'M39 18C36 31 20 33 10 28S0 11 10 6c10-6 27-3 29 12M32 29l-3 1');svg.append(p);return svg;
}
let installed;
export function installDiary(trigger){
 if(!trigger||installed)return;installed=true;
 trigger.dataset.uiDailyEntry='diary';trigger.removeAttribute('data-tool');trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-controls','diaryDialog');
 trigger.querySelector('b').textContent='日记本';
 // Keep #placeHint for the already loaded Together controller on an old static client.
 const legacy=trigger.querySelector('#placeHint');legacy.hidden=true;
 const hint=el('small','','圈起写过的那些天');legacy.after(hint);
 const shape=trigger.querySelector('svg');
 shape.innerHTML='<path fill="#f4c5d3" d="M10 5h27q3 0 3 3v31q0 3-3 3H10z"/><path d="M16 5v37m-7-29h5m-5 9h5m-5 9h5m9-15h11m-11 6h8"/><path fill="#fff5f6" d="M29 41v-8h7v8l-3.5-2.5Z"/>';
 const dialog=el('dialog','space-dialog diary-dialog');dialog.id='diaryDialog';dialog.setAttribute('aria-labelledby','diaryTitle');
 dialog.innerHTML='<header class="diary-head"><div><small>日日有记</small><h2 id="diaryTitle" tabindex="-1">日记本</h2></div><button type="button" data-diary-close data-ui-button="icon" aria-label="关闭日记本">×</button></header><p class="diary-status" role="status" aria-live="polite"></p><div class="diary-spread"><aside class="diary-index" aria-label="日历"></aside><section class="diary-page" aria-label="日记页"></section></div>';
 document.getElementById('app').append(dialog);
 const calendar=dialog.querySelector('.diary-index'),page=dialog.querySelector('.diary-page'),status=dialog.querySelector('.diary-status');
 const title=dialog.querySelector('h2'),close=dialog.querySelector('[data-diary-close]');
 const pageBody=el('div','diary-content');pageBody.tabIndex=0;pageBody.setAttribute('aria-label','日记正文和互动');
 let life=null,nav=null,meta=null,date=cnNow(),month=date.slice(0,7),side='own',current=null,busy=false,active=null;
 const drafts=new Map(),reactionSet={heart:['💗','喜欢'],thumbsup:['👍','赞'],laugh:['😂','笑'],surprise:['😮','惊讶'],cry:['😢','难过'],fire:['🔥','火']};
 let closeReaction=null;
 const chrome=toolbar();page.append(chrome.top,chrome.tabs,pageBody);
 updateToolbar();
 dialog.addEventListener('click',e=>{if(!e.target.closest('.diary-reactions'))closeReaction?.(false);});
 function say(t){status.textContent=t;}
 function error(e){if(e.name!=='AbortError')say(e.status===401?'请重新登录后再打开日记本。':e.status===404?'日记暂不可用，请刷新后再试。':e.message||'暂时没能完成。');}
 async function api(path,opts={},signal=life?.signal){
  const res=await fetch('/api/diary/'+path,{credentials:'same-origin',cache:'no-store',...opts,signal});
  let data;
  try{data=await res.json();}catch{}
  if(!res.ok)throw Object.assign(new Error(typeof data?.error==='string'?data.error:'暂时连接不到日记服务。'),{status:res.status});
  return data;
 }
 const post=(path,method,body)=>api(path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

 function draftSave(){
  if(!active||side!=='own')return;
  if(active.area.value!==active.initial)drafts.set(active.date,active.area.value);
  else drafts.delete(active.date);
 }
 function animatePage(){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  pageBody.animate?.([{opacity:.75},{opacity:1}],{duration:150,easing:'ease-out'});
 }
 function setDate(next,{jumpFocus=false}={}){
  if(busy)return;if(next===date&&meta){if(side==='partner'){side='own';void read({jumpFocus});}return;}
  const previousMonth=month;draftSave();date=next;month=next.slice(0,7);side='own';
  if(meta&&month===previousMonth&&meta.days[0]?.date.startsWith(month)){updateCalendarSelection();void read({jumpFocus});}else void refresh({jumpFocus});
 }
 function updateCalendarSelection(){calendar.querySelectorAll('[data-date]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.date===date)));}
 function moveDate(offset){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);const next=ymd(d);if(next<='9999-12-31'&&next>='1900-01-01'&&next<=(meta?.today||cnNow()))setDate(next);}
 function monthStep(direction){
  if(busy)return;draftSave();
  const [y,m]=month.split('-').map(Number),d=new Date(Date.UTC(y,m-1+direction,1));
  const next=ymd(d).slice(0,7);
  if(next<(meta?.today||cnNow()).slice(0,7)||next===(meta?.today||cnNow()).slice(0,7)){
   month=next;date=month+'-01';side='own';void refresh({jumpFocus:true});
  }
 }
 function drawCalendar(){
  const head=el('div','diary-calendar-head'),label=el('h3','',month.replace('-','年')+'月');
  const prev=button('‹','diary-icon',()=>monthStep(-1)),next=button('›','diary-icon',()=>monthStep(1));
  prev.setAttribute('aria-label','上个月');next.setAttribute('aria-label','下个月');
  next.disabled=month>=meta.today.slice(0,7);prev.disabled=month<='1900-01';
  head.append(prev,label,next);
  const grid=el('div','diary-grid');grid.setAttribute('role','group');grid.setAttribute('aria-label','日历日期');
  for(const w of ['一','二','三','四','五','六','日'])grid.append(el('span','diary-week',w));
  const lead=(new Date(month+'-01T12:00:00Z').getUTCDay()+6)%7;
  for(let i=0;i<lead;i++)grid.append(el('span'));
  for(const day of meta.days){
   const b=button(day.date.slice(-2).replace(/^0/,''),'diary-day',()=>setDate(day.date,{jumpFocus:true}));
   b.dataset.date=day.date;b.disabled=day.date>meta.today;b.setAttribute('aria-pressed',String(day.date===date));
   if(day.date===meta.today)b.setAttribute('aria-current','date');
   let a=day.date;
   if(day.ownWritten){b.append(ring(meta.ownGender,'own'));a+='，自己已写';}
   if(day.partnerWritten){b.append(ring(meta.partnerGender,'partner'));a+=day.partnerUnlocked?'，另一半已写，可读':'，另一半已写，暂未解锁';}
   b.setAttribute('aria-label',a);grid.append(b);
  }
  const today=button('回到今天','diary-button diary-today',()=>setDate(meta.today,{jumpFocus:true}));
  const legend=el('p','diary-legend','蓝圈：男生 · 粉圈：女生');
  const foot=el('p','diary-note',meta.paired?'另一半的日记可读到大前天（含），最近三天只显示是否已写。':'未配对，日记仅自己可见。');
  calendar.replaceChildren(head,grid,today,legend,foot);
 }

 function toolbar(){
  const top=el('div','diary-page-head'),dateLabel=el('time');dateLabel.tabIndex=-1;
  const navs=el('div','diary-arrows');
  const prev=button('‹','diary-icon',()=>moveDate(-1)),next=button('›','diary-icon',()=>moveDate(1));
  prev.setAttribute('aria-label','前一天日记');next.setAttribute('aria-label','后一天日记');
  navs.append(prev,next);top.append(dateLabel,navs);
  const tabs=el('div','diary-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','日记归属');
  for(const [key,name] of [['own','我的日记'],['partner','另一半']]){
   const btn=button(name,'diary-button',()=>{if(side===key||busy||!meta)return;draftSave();side=key;void read();});
   btn.dataset.side=key;tabs.append(btn);
  }
  return {top,tabs,dateLabel,prev,next};
 }
 function updateToolbar(){
  const {dateLabel,prev,next,tabs}=chrome;
  dateLabel.textContent=date;dateLabel.dateTime=date;
  prev.disabled=date<='1900-01-01'||!meta;
  const atEnd=!meta||date>=meta.today;next.setAttribute('aria-disabled',String(atEnd));
  tabs.querySelectorAll('[data-side]').forEach(b=>b.setAttribute('aria-pressed',String(side===b.dataset.side)));
 }
 function loading(text){
  closeReaction?.(false);active=null;current=null;updateToolbar();
  pageBody.setAttribute('aria-busy','true');pageBody.replaceChildren(el('p','diary-empty diary-loading',text));pageBody.scrollTop=0;
 }
 function plainEntry(entry){
  const body=el('p','diary-paper diary-text');body.setAttribute('aria-label','日记正文');
  body.textContent=entry.text;
  const stampsRow=el('div','diary-stamp-row');
  for(const item of entry.stickers||[])stampsRow.append(iconStamp(item.key));
  return {body,stampsRow};
 }

 function addEditor(entry){
  const form=el('form','diary-edit'),area=el('textarea','diary-paper diary-editor');
  area.id='diaryWriting';area.rows=8;area.maxLength=4000;area.placeholder='今天，想记下什么？';
  const label=el('label','diary-label','写下这一天');label.htmlFor=area.id;
  const editDate=date,initial=entry?.text||'';
  area.value=drafts.get(editDate)??initial;
  const editor={area,initial,date:editDate};active=editor;
  const foot=el('div','diary-edit-foot'),submit=el('button','diary-button diary-primary','保存日记');submit.type='submit';
  const counter=el('small','diary-count');
  const privacy=el('p','diary-note',entry?(entry.shared?'和你一起写日记的人，会在解锁后读到这一页。':'这一页仅自己可见。'):(meta.paired?'另一半暂时只看得见你写过，解锁后才看得到正文。':'保存后，仅自己可见。'));
  function changed(){
   const valid=area.value.trim()&&area.value.length<=4000&&!area.value.includes('\r');
   submit.disabled=busy||editDate!==meta?.today||!valid||area.value===editor.initial;
   counter.textContent=area.value.length+' / 4000';
  }
  foot.append(counter,submit);form.append(label,area,foot,privacy);changed();
  area.addEventListener('input',()=>{changed();draftSave();});
  form.addEventListener('submit',async e=>{
   e.preventDefault();changed();if(submit.disabled||busy)return;
   const text=area.value;busy=true;area.readOnly=true;changed();say('正在保存…');
   try{
    const response=await post('entry','PUT',{date:editDate,text});
    if(!life||life.signal.aborted)return;
    drafts.delete(editDate);editor.initial=response.entry.text;current=response;
    const day=meta.days.find(d=>d.date===editDate);if(day&&!day.ownWritten){day.ownWritten=true;drawCalendar();}
    say('这一页已保存。');
   }catch(e){error(e);}finally{busy=false;area.readOnly=false;changed();}
  });
  pageBody.append(form);
 }
 function reactionBar(row,comment){
  const bar=el('div','diary-reactions'),chips=el('div','diary-reaction-chips'),flyout=el('div','diary-reaction-picker');flyout.hidden=true;
  flyout.setAttribute('role','group');flyout.setAttribute('aria-label','选择表情回应');
  const plus=button('⊕','diary-reaction-add',()=>{if(!flyout.hidden)hide();else open();});
  plus.setAttribute('aria-label','添加表情回应');plus.setAttribute('aria-expanded','false');
  const hide=(restore=true)=>{
   flyout.hidden=true;plus.setAttribute('aria-expanded','false');
   if(closeReaction===hide)closeReaction=null;
   if(restore)focus(plus);
  };
  const nodeFor=(key,txt,cl)=>{
   const [emoji,label]=reactionSet[key],b=button(txt||emoji,cl,()=>{void react(key);});
   b.dataset.reaction=key;b.setAttribute('aria-label',label+(txt?' '+txt.slice(emoji.length).trim():''));
   b.setAttribute('aria-pressed',String(comment.myReaction===key));return b;
  };
  const open=()=>{
   closeReaction?.(false);closeReaction=hide;flyout.hidden=false;plus.setAttribute('aria-expanded','true');
   flyout.replaceChildren(...Object.keys(reactionSet).map(k=>nodeFor(k,null,'diary-reaction-choice')));
   focus(flyout.querySelector('[aria-pressed=true]')||flyout.firstElementChild);
  };
  function draw(){chips.replaceChildren(...(comment.reactions||[]).filter(r=>Object.hasOwn(reactionSet,r.key)).map(r=>nodeFor(r.key,reactionSet[r.key][0]+' '+r.count,'diary-reaction-chip')));}
  async function react(key){
   if(busy)return;busy=true;bar.setAttribute('aria-busy','true');
   try{
    const response=await post('reactions','POST',{commentId:comment.id,key});
    if(!life||life.signal.aborted)return;
    const updated=response.entry?.comments.find(c=>c.id===comment.id);if(!updated)return;
    current={...current,entry:response.entry};comment=updated;
    hide(false);draw();focus(chips.querySelector('[data-reaction="'+key+'"]')||plus);
   }catch(e){error(e);}finally{busy=false;bar.removeAttribute('aria-busy');}
  }
  flyout.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();hide();}});
  bar.append(chips,plus,flyout);row.append(bar);draw();
 }
 function addNotes(entry,body){
  const notes=el('section','diary-notes'),h=el('h4','','留言和批注');
  notes.append(h);
  for(const note of [...(entry.annotations||[]),...(entry.comments||[])]){
   const row=el('article','diary-note-card'),label=el('strong','',note.byMe?'我':note.author||'另一半');
   row.append(label);
   if(note.quote!=null)row.append(el('blockquote','',note.quote));
   else if(note.stale)row.append(el('small','','原文已修改'));
   row.append(el('p','',note.text));if(entry.shared&&entry.interactionsOpen&&Array.isArray(note.reactions))reactionBar(row,note);notes.append(row);
  }
  if(entry.interactionsOpen){
   const form=el('form','diary-note-form'),label=el('label','','留下几句话'),input=el('textarea','diary-note-input');
   input.id='diaryNote';input.rows=2;input.maxLength=500;input.required=true;label.htmlFor=input.id;
   let pointerRange=null;
   function selectedRange(){
    const s=window.getSelection();
    if(!body||!s||s.isCollapsed||!s.rangeCount||!body.contains(s.anchorNode)||!body.contains(s.focusNode))return null;
    const range=s.getRangeAt(0),before=document.createRange(),through=document.createRange();
    before.selectNodeContents(body);before.setEnd(range.startContainer,range.startOffset);
    through.selectNodeContents(body);through.setEnd(range.endContainer,range.endOffset);
    const start=before.toString().length,end=through.toString().length;
    return end>start&&end<=entry.text.length?{start,end}:null;
   }
   const annotation=button('批注所选文字','diary-button',()=>{
    const chosen=selectedRange()||pointerRange;pointerRange=null;
    if(!chosen){say('请先在正文里选中要批注的文字。');return;}
    const {start,end}=chosen;
    selection=chosen;mode.textContent='批注：「'+entry.text.slice(start,end).slice(0,45)+'」';input.maxLength=300;focus(input);
   });
   annotation.addEventListener('pointerdown',()=>{pointerRange=selectedRange();});
   annotation.addEventListener('mousedown',e=>{if(pointerRange)e.preventDefault();});
   if(!body)annotation.hidden=true;
   const cancel=button('普通留言','diary-button',()=>{selection=null;mode.textContent='';input.maxLength=500;});
   const send=el('button','diary-button diary-primary','发送');send.type='submit';
   let selection=null;
   const mode=el('p','diary-note-mode'),tools=el('div','diary-edit-foot');tools.append(annotation,cancel,send);
   form.append(label,mode,input,tools);
   form.addEventListener('submit',async e=>{
    e.preventDefault();if(busy||!input.value.trim())return;
    busy=true;send.disabled=true;
    const text=input.value.trim();
    try{
     const res=selection?await post('annotations','POST',{entryId:entry.id,revision:entry.revision,...selection,text}):await post('comments','POST',{entryId:entry.id,text});
     if(!life||life.signal.aborted)return;
     if(active)draftSave();
     current=res;drawCurrent();say(selection?'批注已留下。':'留言已发送。');
    }catch(e){error(e);}finally{busy=false;send.disabled=false;}
   });
   notes.append(form);
  }else notes.append(el('p','diary-note','这一页还没开放留言和批注。'));
  pageBody.append(notes);
 }

 function drawCurrent(){
  closeReaction?.(false);active=null;pageBody.replaceChildren();updateToolbar();
  const entry=current?.entry;
  if(side==='own'&&date===meta.today&&(!entry||entry.editable)){
   addEditor(entry);
  }else if(!entry){
   const text=side==='own'?'这天没有写日记。只能写今天，不能补写过往日期。':current?.written&&current.locked?'另一半写过，但正文还没解锁。':meta.paired?'这一天没有可读的日记。':'还没有另一半，配对后可查看。';
   pageBody.append(el('p','diary-empty',text));
  }else{
   const {body,stampsRow}=plainEntry(entry);pageBody.append(body,stampsRow);
   if(side==='own')pageBody.append(el('p','diary-note','过往日记只能阅读，不能修改。'));
   addNotes(entry,body);
  }
  pageBody.setAttribute('aria-busy','false');
 }
 async function read({jumpFocus=false,keepStatus=false}={}){
  if(!life)return;
  nav?.abort();const controller=new AbortController();nav=controller;
  loading('正在翻页…');if(!keepStatus)say('');
  try{
   const data=await api('entry?date='+encodeURIComponent(date)+'&side='+side,{},controller.signal);
   if(controller.signal.aborted||!life)return;current=data;drawCurrent();animatePage();
   if(jumpFocus)focus(calendar.querySelector('[aria-pressed=true]')||chrome.dateLabel);
  }catch(e){if(!controller.signal.aborted){pageBody.setAttribute('aria-busy','false');error(e);}}
 }
 async function refresh(opts={}){
  if(!life)return;
  nav?.abort();const c=new AbortController();nav=c;
  loading('正在翻页…');if(!opts.keepStatus)say('');
  try{
   const data=await api('calendar?month='+encodeURIComponent(month),{},c.signal);
   if(c.signal.aborted||!life)return;
   meta=data; if(date>meta.today){date=meta.today;month=date.slice(0,7);return refresh(opts);}
   drawCalendar();await read(opts);
  }catch(e){if(!c.signal.aborted){pageBody.setAttribute('aria-busy','false');error(e);}}
 }
 function shut(){
  if(busy){say('正在保存，请稍等。');return;}
  dialog.close();
 }
 close.addEventListener('click',shut);
 dialog.addEventListener('cancel',e=>{e.preventDefault();shut();});
 dialog.addEventListener('close',()=>{
  draftSave();life?.abort();nav?.abort();life=null;nav=null;meta=null;current=null;active=null;
  closeReaction?.(false);calendar.replaceChildren();pageBody.replaceChildren();say('');focus(trigger);
 });

 function updateVisualViewport(){
  const viewport=window.visualViewport;if(!viewport)return;
  dialog.style.setProperty('--diary-mobile-vh',Math.round(viewport.height)+'px');
  dialog.style.setProperty('--diary-mobile-top',Math.round(Math.max(0,viewport.offsetTop))+'px');
 }
 const css=el('link');css.rel='stylesheet';css.href='/diary.css?v=diary-ui-2';css.dataset.diaryStyle='1';
 const styleReady=new Promise(done=>{css.addEventListener('load',done,{once:true});css.addEventListener('error',done,{once:true});});
 document.head.append(css);
 let opening=false;
 trigger.onclick=async()=>{
  if(dialog.open||opening)return;
  opening=true;await styleReady;opening=false;
  if(dialog.open)return;
  life=new AbortController();date=cnNow();month=date.slice(0,7);side='own';
  updateVisualViewport();
  window.visualViewport?.addEventListener('resize',updateVisualViewport,{signal:life.signal});
  window.visualViewport?.addEventListener('scroll',updateVisualViewport,{signal:life.signal});
  dialog.showModal();dialog.scrollTop=0;focus(title);void refresh();
 };
}