// Native travel table. No private data leaves the authenticated site.
let instance;
let gesturesPromise, managementPromise, stylesheetPromise;
function useOptionalModule(which){
  if(which==='gestures')return gesturesPromise??=import('/travel-note-gestures.js?v=paper-1').catch(()=>{gesturesPromise=null;return null;});
  return managementPromise??=import('/travel-checklist-manage.js?v=travel-ui-2').catch(()=>{managementPromise=null;return null;});
}
function paperStyle(){
  return stylesheetPromise??=new Promise(resolve=>{
    const existing=document.querySelector('#travelChecklistStyle');
    if(existing?.sheet){resolve();return;}
    const css=existing||document.createElement('link');
    const done=()=>{css.removeEventListener('load',done);css.removeEventListener('error',done);resolve();};
    css.addEventListener('load',done);css.addEventListener('error',done);
    if(!existing){
      css.id='travelChecklistStyle';css.rel='stylesheet';css.href='/travel-checklist.css?v=travel-controls-pdf-2';
      document.head.append(css);
    }
  });
}
export async function openTravelChecklist(trigger){
  const [,gestures]=await Promise.all([paperStyle(),useOptionalModule('gestures')]);
  if(!trigger?.isConnected||document.getElementById('app')?.hidden)return;
  instance??=mount(gestures);
  return instance.open(trigger);
}
function mount(gestureModule){
  const d=document;
  function node(tag,cls,text){
    const e=d.createElement(tag);
    if(cls)e.className=cls;
    if(text!==undefined)e.textContent=text;
    return e;
  }
  function btn(text,fn,label=text,cls='travel-button'){
    const b=node('button',cls,text);
    b.type='button';
    if(b.classList.contains('travel-button'))b.dataset.uiButton=b.classList.contains('travel-close')?'icon':'secondary';
    if(label!==text)b.setAttribute('aria-label',label);
    if(fn)b.addEventListener('click',fn);
    return b;
  }
  const root=node('dialog','travel-dialog travel-paper-dialog');root.id='travelChecklistDialog';
  root.setAttribute('aria-labelledby','travelChecklistTitle');
  const head=node('header','travel-head'),title=node('h2','travel-dialog-label', '出行清单'),close=btn('×',()=>dismiss(),'关闭出行清单','travel-button travel-close');
  const controls=node('div','travel-head-actions');
  const manage=btn('管理清单',()=>openManagement(),'管理清单','travel-button travel-paper-manage');
  title.id='travelChecklistTitle';title.tabIndex=-1;
  const exportPdf=btn('导出 PDF',()=>void startPrint(),'导出 PDF','space-button quiet travel-paper-export');
  exportPdf.id='travelExportPdf';exportPdf.hidden=true;
  exportPdf.title='打开打印窗口，选择“另存为 PDF”即可保存到本地';
  const manageHost=node('span','travel-manage-host');
  manage.dataset.travelManageSource='';manageHost.append(manage);
  controls.append(exportPdf,manageHost,close);head.append(title,controls);
  const status=node('p','travel-status');status.setAttribute('role','status');
  const shell=node('div','travel-scroll');
  root.append(head,status,shell);
  const ed=node('dialog','travel-dialog travel-subdialog');ed.setAttribute('aria-labelledby','travelEditTitle');
  ed.innerHTML='<form class="travel-edit"><h3 id="travelEditTitle"></h3><div class="travel-edit-fields"></div><p class="travel-edit-error" role="alert"></p><footer></footer></form>';
  d.body.append(root,ed);
  const edForm=ed.querySelector('form'), edTitle=ed.querySelector('h3'),edFields=ed.querySelector('.travel-edit-fields'),edError=ed.querySelector('.travel-edit-error'), edFoot=ed.querySelector('footer');
  let opener=null, snap=null, identity=null, selected='', loading=false, busy=false, request=0, readAbort=null;
  let view='paper', management=null, lastFocusPath=null;
  let editorAction=null, editorReturn=null, watchTimer=0, lastFresh=0, verifying=false;
  const persisted=()=>snap?.trips?.find(item=>item.id===selected);
  const hasTrip=(data,id)=>Boolean(data?.preset?.id===id||data?.trips?.some(item=>item.id===id));
  const presented=()=>persisted()||(snap?.preset?.id===selected?snap.preset:null);
  const gesture=gestureModule?.mountTravelNoteGestures?.({
    root,enabled:()=>!busy&&!ed.open&&view==='paper'&&!!persisted(),
    onEdit:openNoteButton,
    onMerge:({category,categoryId,start,end})=>{
      const cat=persisted()?.categories.find(row=>row.id===(categoryId||category));
      if(!cat||!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<=start||end>=cat.items.length)return;
      quietSend('mergeNotes',{itemIds:cat.items.slice(start,end+1).map(item=>item.id)},'note');
    },
    onSplit:button=>{
      const itemId=button?.dataset?.item;
      if(itemId)quietSend('splitNote',{itemId},'note');
    }
  });
  // The native reading/management controls work unchanged if the optional shared UI bundle is unavailable.
  function ui(op,source=null){
    return !root.dispatchEvent(new CustomEvent('couple:travel-controls',{bubbles:true,cancelable:true,detail:{op,source}}));
  }
  const failText=error=>error?.message||'暂时无法读取，请稍后再试。';
  function textStatus(copy='',error=false){
    status.textContent=copy;status.classList.toggle('travel-error',error);
  }
  async function api(url,payload,signal){
    const options={credentials:'same-origin',signal,cache:'no-store'};
    if(payload){options.method='POST';options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(payload);}
    const response=await fetch(url,options), data=await response.json().catch(()=>null);
    if(!response.ok||!data){const error=new Error(data?.error||'暂时无法连接出行清单。');error.status=response.status;error.data=data;throw error;}
    return data;
  }
  function resetSelection(){
    gesture?.reset?.();
  }
  function apply(data){
    snap=data;lastFresh=Date.now();
    if(Array.isArray(data.trips)&&!hasTrip(data,selected))selected=data.trips[0]?.id||data.preset?.id||'';
    render();
  }
  async function load(preserveOnNetworkFailure=false){
    const job=++request;
    readAbort?.abort();readAbort=new AbortController();
    const signal=readAbort.signal;
    loading=true;textStatus('正在读取清单…');render();
    try{
      const data=await api('/api/travel-checklist',null,signal);
      // The table only uses the authenticated, public pair identity already shown in the header.
      const info=data.me&&Object.hasOwn(data,'partner')?data:
        await api('/api/together',null,signal).catch(()=>null);
      if(!root.open||job!==request)return;
      if(snap?.me?.id&&data.me?.id!==snap.me.id){loading=false;maskSheet('账号已变化，请重新读取。');return;}
      identity=info;
      loading=false;
      if(info?.pair&&data.pair&&info.pair!==data.pair){
        snap=null;textStatus('关联已变化，请重新读取。',true);render();return;
      }
      apply(data);
      textStatus('');return true;
    }catch(error){
      if(!root.open||job!==request||error.name==='AbortError')return false;
      loading=false;
      if(preserveOnNetworkFailure&&snap&&error.status!==401&&error.status!==403){textStatus(failText(error),true);render();return false;}
      if(ed.open)ed.close();snap=null;identity=null;textStatus(failText(error),true);render();
      return false;
    }
  }
  function open(target){
    if(root.open)return;
    view='paper';opener=target;
    root.showModal();title.focus({preventScroll:true});
    load();
    watchTimer=setInterval(verify,3300);
  }
  function dismiss(){if(!busy&&!ed.open&&root.open)root.close();}
  root.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
  root.addEventListener('close',()=>{
    endPrint(false);++request;readAbort?.abort();clearInterval(watchTimer);watchTimer=0;snap=null;identity=null;selected='';view='paper';resetSelection();
    ui('stop');shell.replaceChildren();textStatus('');
    if(opener?.isConnected)opener.focus({preventScroll:true});opener=null;
  });
  d.addEventListener('couple:pair-state',({detail})=>{
    if(root.open&&snap?.pair&&detail?.pair!==snap.pair){
      endPrint(false);
      // No stale partner notes or names may survive a pairing transition.
      if(ed.open)ed.close();snap=null;identity=null;resetSelection();
      if(busy){++request;render();textStatus('关联已变化，请重新打开清单。',true);}
      else load();
    }
  });
  function setBusy(value){
    if(value)endPrint(false);exportPdf.disabled=value||loading||!!printJob;
    busy=value;root.setAttribute('aria-busy',String(value));close.disabled=value;manage.disabled=value;
    if(value)root.setAttribute('data-saving','');else root.removeAttribute('data-saving');
    for(const b of ed.querySelectorAll('button'))b.disabled=value;
  }
  function focusKey(){
    const e=d.activeElement;
    return root.contains(e)?(e.dataset.travelFocus||e.closest('.travel-select-field')?.querySelector('select')?.dataset.travelFocus):null;
  }
  function remember(b,key){b.dataset.travelFocus=key;return b;}
  function restore(key){
    const target=key&&[...root.querySelectorAll('[data-travel-focus]')].find(e=>e.dataset.travelFocus===key&&!e.disabled);
    if(!target||!ui('focus',target))(target||title).focus({preventScroll:true});
  }
  function payload(action,fields,kind){
    const trip=persisted();
    const p={action,pair:snap?.pair??null,expectedUserId:snap?.me?.id,...fields};
    if(trip&&kind!=='global'){
      p.tripId=trip.id;
      if(kind==='note')p.noteVersion=trip.notes.mine.version;
      else p.structureVersion=trip.structureVersion;
    }
    return p;
  }
  async function send(action,fields={},kind='structure'){
    const {expectedTripId,...args}=fields;
    if(busy||!root.open||kind!=='global'&&!persisted())return false;
    if(expectedTripId&&expectedTripId!==persisted()?.id){
      textStatus('原行程已不可访问，请重新选择。',true);
      return false;
    }
    // Discard any GET older than this POST, regardless of completion order.
    const before=++request, focus=focusKey()||lastFocusPath;
    const oldTripIds=new Set(snap?.trips?.map(x=>x.id));
    setBusy(true);textStatus('正在保存…');edError.textContent='';
    try{
      const response=await api('/api/travel-checklist',payload(action,args,kind));
      if(!root.open||before!==request)return false;
      const data=response.snapshot||response;
      if(['createTrip','copyTrip','createFromPreset'].includes(action)){
        const created=data.trips?.find(x=>!oldTripIds.has(x.id));if(data.selectedTripId||created)selected=data.selectedTripId||created.id;
      }
      resetSelection();apply(data);textStatus('已保存。');
      if(!ed.open)restore(focus);
      return true;
    }catch(error){
      if(!root.open||before!==request)return false;
      if(error.status===401||error.status===403){
        maskSheet('这份清单已不可访问。请重新读取。');
      }else if(error.data?.code==='travel-delete-confirmation'){
        textStatus('删除会影响已有备注，请再次确认。');
      }else if(error.data?.code==='travel-conflict'){
        const selectedBefore=selected;
        const copy='清单已被修改，已重新读取。你的草稿仍在，请核对后再保存。';
        const refreshed=await load(true);
        if(ed.open && (!persisted() || selected!==selectedBefore)){ed.close();textStatus('原行程已不可访问。',true);}
        else if(ed.open){const note=refreshed?copy:'无法读取最新清单。草稿仍在，请检查连接后重试。';edError.textContent=note;textStatus(note,true);}
        else{textStatus('清单已被修改，已重新读取。请核对最新内容。',true);restore(focus);}
      }else{
        if(ed.open)edError.textContent=failText(error);
        textStatus(failText(error),true);
      }
      throw error;
    }finally{setBusy(false);}
  }
  function maskSheet(copy){
    if(ed.open)ed.close();snap=null;identity=null;view='paper';resetSelection();
    render();textStatus(copy,true);
  }
  async function verify(){
    if(!root.open||loading||busy||verifying||document.hidden||!snap)return;
    const job=request;verifying=true;
    try{
      const next=await api('/api/travel-checklist');
      if(!root.open||job!==request||busy||!snap)return;
      if(next.me?.id!==snap.me?.id||next.pair!==snap.pair){maskSheet('账号或关联已变化，请重新读取。');return;}
      lastFresh=Date.now();
      if(JSON.stringify(next)!==JSON.stringify(snap)){
        endPrint(false);
        if(selected && !hasTrip(next,selected)){if(ed.open)ed.close();resetSelection();textStatus('原行程已不可访问。');}
        // Keep the save version pinned while someone types. The mutation returns
        // a conflict instead of overwriting a newer note; revoked trips clear above.
        identity=next; if(!ed.open&&!gesture?.active?.())apply(next);
      }
    }catch(error){
      if(!root.open||request!==job||busy||!snap)return;
      if(error.status===401||error.status===403){maskSheet('这份清单已不可访问。');return;}
      if(Date.now()-lastFresh>12500){
        endPrint(false);
        for(const cell of shell.querySelectorAll('[data-note-owner=partner]'))cell.textContent='';
        for(const heading of shell.querySelectorAll('[data-travel-person=partner]'))heading.textContent='另一半';
        snap={...snap,trips:snap.trips.map(t=>({...t,notes:{...t.notes,partner:null}}))};
        textStatus('暂时无法核实访问权限，已隐藏另一半的备注。',true);
      }
    }finally{verifying=false;}
  }
  document.addEventListener('visibilitychange',verify);
  function quietSend(...args){void send(...args).catch(()=>{});}
  function editor(heading,{label='',value='',max=80,multiline=false,desc='',actions=null,apply=null}){
    if(busy||ed.open)return;
    editorReturn=d.activeElement;lastFocusPath=focusKey();
    edTitle.textContent=heading;edFields.replaceChildren();edFoot.replaceChildren();edError.textContent='';
    editorAction=apply;
    let input=null;
    if(desc)edFields.append(node('p','travel-edit-caption',desc));
    if(label){
      const l=node('label','',label);
      input=node(multiline?'textarea':'input');input.dataset.uiField='';input.name='value';input.maxLength=max;
      input.value=value;input.required=!multiline;
      if(multiline)input.rows=5;
      l.append(input);edFields.append(l);
    }
    if(actions)for(const {text,run,disabled,variant} of actions){
      const b=btn(text,()=>{if(!ed.open)return;ed.addEventListener('close',run,{once:true});ed.close();});b.disabled=Boolean(disabled);if(variant)b.dataset.uiButton=variant;edFields.append(b);
    }
    edFoot.append(btn('取消',()=>ed.close()));
    if(apply){const save=btn('保存',null);save.dataset.uiButton='primary';save.type='submit';edFoot.append(save);}
    ed.showModal();
    (input||edFields.querySelector('button:enabled')||edFoot.firstElementChild).focus({preventScroll:true});
    if(input&&!multiline)input.select();
  }
  edForm.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!editorAction||busy)return;
    try{
      if(await editorAction(edForm.elements.value?.value??''))ed.close();
    }catch{}
  });
  ed.addEventListener('cancel',e=>{e.preventDefault();if(!busy)ed.close();});
  ed.addEventListener('close',()=>{
    if(edForm.elements.value)edForm.elements.value.value='';
    editorAction=null;edFields.replaceChildren();edError.textContent='';
    if(root.open){
      if(editorReturn?.isConnected)editorReturn.focus({preventScroll:true});
      else restore(lastFocusPath);
    }
    editorReturn=null;
  });
  function confirmThen(title,copy,accept,trigger,run,variant){
    if(busy)return;
    return window.SpaceConfirm?.open({title,copy,accept,trigger,fallback:()=>d.querySelector('#travelChecklistTitle'),run,variant});
  }
  function nameDialog(heading,action,fields,initial='',kind='structure',label='名称'){
    editor(heading,{label,value:initial,max:80,apply:value=>send(action,{...fields,name:value.trim()},kind)});
  }
  async function destructive(title,copy,trigger,action,fields={}){
    let warning;
    const confirmed=await confirmThen(title,copy,'删除',trigger,async()=>{
      try{await send(action,fields);}
      catch(error){if(error.data?.code==='travel-delete-confirmation'&&error.data.confirmToken)warning=error.data;else throw error;}
    });
    if(confirmed&&warning&&root.open){
      return confirmThen('确认删除并处理备注？','这会影响 '+warning.noteCount+' 处备注。要继续删除吗？','确认删除',trigger,
        ()=>send(action,{...fields,confirmToken:warning.confirmToken}));
    }
  }
  // Printing must never clone a live dialog, form, avatar, screen-reader header, or dataset.
  // The only printable strings are direct text nodes in the currently visible reading sheet.
  function visibleText(element){
    if(!element||element.closest('[hidden],[aria-hidden="true"]'))return '';
    const visible=element.checkVisibility?element.checkVisibility({visibilityProperty:true,opacityProperty:true}):
      element.getClientRects().length&&getComputedStyle(element).visibility==='visible';
    if(!visible)return '';
    return Array.from(element.childNodes).filter(child=>child.nodeType===Node.TEXT_NODE).map(child=>child.nodeValue).join('');
  }
  function printable(paper){
    const sheet=node('article','travel-print-sheet');
    const heading=node('h1','travel-print-title',visibleText(paper.querySelector('.travel-paper-title')));
    const band=node('p','travel-print-members'),people=Array.from(paper.querySelectorAll('[data-travel-participants] > [data-travel-person]'),
      person=>visibleText(person.querySelector('.travel-person-name')||person));
    if(people.length!==2||!heading.textContent)throw Error('这份清单暂时无法导出。');
    for(const name of ['同行成员',...people])band.append(node('span','',name));
    sheet.append(heading,band);
    for(const group of paper.querySelectorAll(':scope > .travel-category-card')){
      const section=node('section','travel-print-category'),table=node('table','travel-print-table');
      const cols=node('colgroup');for(const col of ['items','male','female'])cols.append(node('col','travel-print-col-'+col));
      const heads=node('thead'),cat=node('tr'),label=node('th','travel-print-category-title',visibleText(group.querySelector('.travel-category-label')));
      label.colSpan=3;cat.append(label);const names=node('tr');
      for(const name of ['项目',...people]){const h=node('th','',name);h.scope='col';names.append(h);}
      heads.append(cat,names);
      const data=node('tbody');
      for(const displayed of group.querySelectorAll('.travel-table > tbody > tr.travel-item')){
        const row=node('tr'),item=node('th','travel-print-item',visibleText(displayed.querySelector('.travel-item-name')));
        item.scope='row';row.append(item);
        for(const old of displayed.querySelectorAll(':scope > td.travel-note')){
          const cell=node('td',old.classList.contains('travel-col-male')?'travel-print-male':'travel-print-female',
            visibleText(old.querySelector('.travel-note-read,.travel-note-button')));
          cell.rowSpan=old.rowSpan;row.append(cell);
        }
        data.append(row);
      }
      if(!data.rows.length){const row=node('tr'),empty=node('td','travel-print-empty','这个分类还没有项目。');empty.colSpan=3;row.append(empty);data.append(row);}
      table.append(cols,heads,data);section.append(table);sheet.append(section);
    }
    if(!sheet.querySelector('table'))sheet.append(node('p','travel-print-empty','还没有项目。'));
    return sheet;
  }
  let printJob=null;
  function endPrint(focus=true){
    const job=printJob;if(!job)return;printJob=null;
    job.controller.abort();job.observer?.disconnect();clearTimeout(job.timer);
    job.sheet?.remove();
    d.body.removeAttribute('data-travel-printing');
    if(job.printTitle&&d.title===job.printTitle)d.title=job.title;
    exportPdf.disabled=loading||busy;
    if(focus&&root.open&&!ed.open&&view==='paper'&&!d.getElementById('app')?.hidden){
      const target=job.focus?.isConnected&&root.contains(job.focus)&&!job.focus.disabled?job.focus:exportPdf;
      if(!target.hidden)target.focus({preventScroll:true});
    }
  }
  function canPrint(){
    return root.open&&!ed.open&&!loading&&!busy&&view==='paper'&&!!snap?.me?.id&&!!snap.pair&&!!presented()&&
      !gesture?.active?.()&&!d.getElementById('app')?.hidden;
  }
  async function startPrint(){
    if(printJob||d.hidden)return;
    if(!canPrint()){if(gesture?.active?.())textStatus('请先结束备注选区，再导出 PDF。');return;}
    const paper=shell.querySelector('article.travel-paper');
    if(!paper)return;
    const job={controller:new AbortController(),paper,source:presented(),id:selected,me:snap.me.id,pair:snap.pair,
      focus:d.activeElement,title:d.title,sheet:null,printTitle:null,timer:0};
    printJob=job;exportPdf.disabled=true;
    const signal=job.controller.signal;
    const stop=(focus=true)=>{if(printJob===job)endPrint(focus);};
    const watchdog=(ms)=>{clearTimeout(job.timer);job.timer=setTimeout(()=>stop(),ms);};
    try{
      job.observer=new MutationObserver(()=>{if(!canPrint()||!paper.isConnected)stop(false);});
      const app=d.getElementById('app');if(app)job.observer.observe(app,{attributes:true,attributeFilter:['hidden']});
      for(const dialog of [root,ed])job.observer.observe(dialog,{attributes:true,attributeFilter:['open']});
      window.addEventListener('pagehide',()=>stop(false),{signal});
      job.timer=setTimeout(()=>{if(printJob===job){stop();textStatus('暂时无法核实清单权限，请稍后再试。',true);}},15000);
      // Confirm access on our own origin. A revoked shared trip must not be printable from a stale tab.
      // The response is used ONLY for comparison/authorization; nothing from it is written to the PDF.
      const fresh=await api('/api/travel-checklist',null,signal);
      if(printJob!==job||d.hidden||!canPrint()||selected!==job.id||paper!==shell.querySelector('article.travel-paper')){stop(false);return;}
      const current=fresh.trips?.find(trip=>trip.id===job.id)||(fresh.preset?.id===job.id?fresh.preset:null);
      if(!fresh.me?.id||fresh.me.id!==job.me||fresh.pair!==job.pair){
        stop(false);++request;maskSheet('账号或关系已变化，请重新读取后导出。');return;
      }
      if(!current||JSON.stringify(current)!==JSON.stringify(job.source)||
        JSON.stringify(fresh.me)!==JSON.stringify(snap.me)||JSON.stringify(fresh.partner)!==JSON.stringify(snap.partner)){
        stop(false);++request;identity=fresh;apply(fresh);
        textStatus('清单或共享状态已变化，请核对当前内容后再导出。',true);return;
      }
      lastFresh=Date.now();
      job.sheet=printable(paper);
      job.printTitle=(job.sheet.firstElementChild.textContent.replace(/[<>:"/\\|?*\u0000-\u001f]/g,' ').trim().slice(0,90)||'旅行')+' - 出行清单';
      d.body.append(job.sheet);
      // A missing/outdated print stylesheet would expose the surrounding site in the system preview.
      if(getComputedStyle(job.sheet).getPropertyValue('--travel-print-ready').trim()!=='1'){
        endPrint();textStatus('打印样式未就绪，请刷新后再导出。',true);return;
      }
      d.title=job.printTitle;d.body.setAttribute('data-travel-printing','');
      window.addEventListener('afterprint',()=>stop(),{signal});
      const media=window.matchMedia?.('print'),onMedia=e=>{if(!e.matches)stop();};
      if(media?.addEventListener)media.addEventListener('change',onMedia,{signal});
      else if(media?.addListener){media.addListener(onMedia);signal.addEventListener('abort',()=>media.removeListener(onMedia),{once:true});}
      // Some platforms open a nonblocking chooser. Do not tear the sheet down when print() returns.
      let lostFocus=false;
      window.addEventListener('blur',()=>{lostFocus=true;},{signal});
      window.addEventListener('focus',()=>{if(lostFocus&&!media?.matches)setTimeout(()=>{if(!media?.matches)stop();},300);},{signal});
      watchdog(120000);
      window.print();
    }catch(error){
      if(printJob!==job)return;
      endPrint();
      if(error.status===401||error.status===403){++request;maskSheet('这份清单已不可访问，无法导出。');}
      else textStatus(job.sheet?'未能打开打印窗口，请重试或使用系统浏览器。':'暂时无法核实当前清单，请稍后再导出。',true);
    }
  }
  function identityFor(which){
    const row=identity?.[which]||{};
    return {...row,name:row.displayName||row.name||row.username||(which==='me'?'我':'另一半')};
  }
  function columns(){
    const me=identityFor('me'), other=identityFor('partner');
    const person=(gender)=> me.gender===gender?{row:me,owner:'mine'}:other.gender===gender?{row:other,owner:'partner'}:
      {row:{name:gender==='male'?'男生':'女生'},owner:'unavailable'};
    return [person('male'),person('female')];
  }
  function avatarFace(person){
    const circle=node('span','travel-avatar');circle.setAttribute('aria-hidden','true');
    circle.textContent=[...person.name][0]||'·';
    if(typeof person.avatarUrl==='string'&&/^\/api\/profile\/avatar\/[A-Za-z0-9%_-]+(?:\?v=[A-Za-z0-9_-]+)?$/.test(person.avatarUrl)){
      const img=node('img');img.alt='';img.decoding='async';img.referrerPolicy='same-origin';
      img.addEventListener('load',()=>{circle.replaceChildren(img);},{once:true});img.src=person.avatarUrl;
    }
    return circle;
  }
  function categoryNoteMap(items,groups){
    const map=new Map(), index=new Map(items.map((item,i)=>[item.id,i]));
    for(const group of groups||[]){
      if(!Array.isArray(group.itemIds)||!group.itemIds.length)continue;
      const positions=group.itemIds.map(id=>index.get(id));
      if(positions.some((v,i)=>v===undefined||v!==positions[0]+i||map.has(group.itemIds[i])))continue;
      group.itemIds.forEach((id,i)=>map.set(id,{group,start:i===0}));
    }
    return map;
  }
  function openNote(cat,group){
    editor('编辑我的备注',{
      label:group.itemIds.length>1?'合并备注':'备注',
      desc:group.itemIds.length>1?'这段备注对应所选的多个项目。拆分后可分别编辑。':'只修改你的这一列。',
      value:group.text||'',max:2000,multiline:true,
      apply:text=>send('setNote',{itemId:group.itemIds[0],text},'note')
    });
  }
  function openNoteButton(button){
    const trip=persisted(), itemId=button?.dataset?.item;
    if(!trip||!itemId||busy)return;
    const cat=trip.categories.find(category=>category.id===button.dataset.category);
    if(!cat||!cat.items.some(item=>item.id===itemId))return;
    const group=trip.notes?.mine?.groups?.find(row=>row.itemIds[0]===itemId)||{itemIds:[itemId],text:''};
    openNote(cat,group);
  }
  function noteCell(cat,item,index,person,map,readonly){
    const own=person.owner==='mine'&&!readonly, found=map.get(item.id);
    if(found&&!found.start)return null;
    const group=found?.group||{itemIds:[item.id],text:''};
    const cell=node('td',own?'travel-note travel-note--mine':'travel-note');
    cell.dataset.noteOwner=person.owner;cell.dataset.cat=cat.id;
    cell.dataset.start=index;cell.dataset.end=index+group.itemIds.length-1;cell.rowSpan=group.itemIds.length;
    if(!own){
      const read=node('span','travel-note-read',group.text||'');
      if(!group.text)read.setAttribute('aria-hidden','true');
      cell.append(read);return cell;
    }
    const edit=remember(btn(group.text||'',gesture?null:event=>openNoteButton(event.currentTarget),
      group.itemIds.length>1?'编辑合并备注：'+item.name:'编辑我的备注：'+item.name,'travel-note-button'),'note:'+item.id);
    edit.dataset.travelNote='';
    Object.assign(edit.dataset,{category:cat.id,start:String(index),end:String(index+group.itemIds.length-1),item:item.id});
    cell.append(edit);
    return cell;
  }
  function decorativeDots(){
    const dots=node('span','travel-paper-dots');dots.setAttribute('aria-hidden','true');return dots;
  }
  function participantBand(people){
    const band=node('section','travel-members');band.dataset.travelParticipants='';band.setAttribute('aria-label','同行成员');
    const label=node('div','travel-member-label','同行成员');label.append(decorativeDots());band.append(label);
    for(const {row,owner} of people){
      const person=node('div','travel-member-person');person.dataset.travelPerson=owner;
      person.append(avatarFace(row),node('span','travel-person-name',row.name));band.append(person);
    }
    return band;
  }
  function categoryCard(cat,trip,people,readonly){
    const card=node('section','travel-category-card');
    const heading=node('h4','travel-category-label',cat.name);heading.append(decorativeDots());card.append(heading);
    const table=node('table','travel-table');table.setAttribute('aria-label',cat.name+'项目和双方备注');
    const colgroup=node('colgroup');
    ['items','male','female'].forEach(type=>colgroup.append(node('col','travel-col-'+type)));
    table.append(colgroup);
    // Names remain associated with each column for screen readers without repeating
    // the separate visual participant band above every category.
    const heads=node('thead','travel-sr'),headerRow=node('tr');
    for(const label of ['项目',...people.map(({row})=>row.name+'的备注')]){
      const head=node('th','',label);head.scope='col';headerRow.append(head);
    }
    heads.append(headerRow);table.append(heads);
    const rows=node('tbody'),items=cat.items||[];
    const maps=people.map(person=>categoryNoteMap(items,trip.notes?.[person.owner]?.groups));
    items.forEach((item,i)=>{
      const row=node('tr','travel-item'), title=node('th','travel-item-cell');title.scope='row';
      title.append(node('span','travel-item-name',item.name));row.append(title);
      people.forEach((person,index)=>{
        const cell=noteCell(cat,item,i,person,maps[index],readonly);
        if(cell){cell.classList.add(index===0?'travel-col-male':'travel-col-female');row.append(cell);}
      });
      rows.append(row);
    });
    if(!items.length){const tr=node('tr'),cell=node('td','travel-table-empty','这个分类还没有项目。');cell.colSpan=3;tr.append(cell);rows.append(tr);}
    table.append(rows);card.append(table);
    return card;
  }
  function paper(trip){
    const art=node('article','travel-paper');
    const readonly=!persisted(),people=columns();
    const heading=node('h3','travel-paper-title',trip?.name||'出行带什么');art.append(heading,participantBand(people));
    if(!trip?.categories?.length)art.append(node('p','travel-empty','还没有项目。可以在「管理清单」添加。'));
    else for(const cat of trip.categories)art.append(categoryCard(cat,trip,people,readonly));
    return art;
  }
  function selectTrip(id){
    if(!hasTrip(snap,id))return;
    selected=id;resetSelection();render({keepTripChooser:true});restore(view==='paper'?'trip':'manage-trip');
  }
  function back(){
    view='paper';shell.scrollTop=0;render();if(!ui('focus',manage))manage.focus({preventScroll:true});
  }
  async function openManagement(){
    if(!snap?.pair||busy)return;
    const module=management||await useOptionalModule('management');
    if(!root.open||!snap?.pair)return;
    if(!module?.renderTravelManagement){textStatus('暂时无法打开管理清单，请稍后重试。',true);return;}
    management=module;view='manage';resetSelection();shell.scrollTop=0;render();restore('manage-back');
  }
  function render({keepTripChooser=false}={}){
    endPrint(false);
    exportPdf.hidden=view!=='paper'||!snap?.pair||!presented();exportPdf.disabled=busy||loading;
    const scrolled=shell.scrollTop;
    // A choice changes only the paper. Keep its existing trigger and popup controller
    // through this synchronous redraw, so keyboard/touch users retain the same field.
    const previous=keepTripChooser&&root.dataset.travelView===view?shell.querySelector('.travel-select-field'):null;
    resetSelection();if(!previous)ui('reset');shell.replaceChildren();
    root.dataset.travelView=view;
    manageHost.hidden=manage.hidden=view==='manage'||!snap?.pair;
    if(loading&&!snap){ui('sync');return;}
    if(!snap){ui('sync');shell.append(btn('重新读取',()=>load()));return;}
    if(!snap.pair){ui('sync');shell.append(node('p','travel-empty','关联另一半后即可新建出行清单。'));return;}
    function keepField(section){
      if(!previous)return;
      const next=section.querySelector('.travel-select-field');
      if(!next){ui('reset');return;}
      const current=previous.querySelector('select'),fresh=next.querySelector('select');
      if(current.options.length!==fresh.options.length)current.replaceChildren(...fresh.options);
      current.disabled=fresh.disabled;current.value=selected;
      next.replaceWith(previous);
    }
    if(view==='manage'&&management){
      const panel=management.renderTravelManagement({
        node,btn,remember,snap,trip:persisted(),selected,selectTrip,nameDialog,quietSend,
        editor,confirmThen,send,destructive,back
      });
      keepField(panel);shell.append(panel);ui('sync');shell.scrollTop=scrolled;return;
    }
    const bar=node('div','travel-toolbar travel-paper-toolbar');
    const list=node('select');list.setAttribute('aria-label','切换行程');list.dataset.travelFocus='trip';
    for(const item of [...snap.trips,...(snap.preset?[snap.preset]:[])]){
      const opt=node('option','',item.name+(item.id===snap.preset?.id?' · 预设':''));opt.value=item.id;list.append(opt);
    }
    if(!list.children.length){const opt=node('option','','暂无行程');opt.value='';list.append(opt);list.disabled=true;}
    list.value=selected;list.addEventListener('change',()=>selectTrip(list.value));
    const sheet=presented();
    const mode=node('span','travel-note-help',persisted()?(sheet.shared?'与另一半共享':'仅自己可见'):sheet?'预设清单 · 只读':'');
    const field=node('div','travel-select-field');list.dataset.travelSelect='';list.dataset.uiField='';field.append(list);bar.append(field,mode);
    if(sheet?.id===snap.preset?.id&&sheet?.id){
      const use=remember(btn('使用这份清单',()=>quietSend('createFromPreset',{},'global')),'use-preset');
      bar.append(use);
    }
    keepField(bar);shell.append(bar);
    if(persisted()&&gesture&&(sheet?.categories||[]).some(cat=>cat.items?.length>1)){
      const hint=node('p','travel-paper-hint');
      hint.append(node('span','travel-hint-mouse','拖选备注，按住 3 秒合并；按住已合并备注 3 秒拆分。'),
        node('span','travel-hint-touch','长按选起点，轻点终点。再按住 3 秒合并或拆分。'));
      shell.append(hint);
    }
    shell.append(paper(sheet));ui('sync');shell.scrollTop=scrolled;
  }
  return {open};
}

