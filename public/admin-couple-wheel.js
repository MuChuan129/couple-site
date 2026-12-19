(() => {
  'use strict';
  const pane=document.querySelector('#couple-wheel');
  if(!pane)return;
  const $=id=>pane.querySelector('#'+id);
  const main=$('wheelAdminWorkspace'), refresh=$('wheelAdminRefresh'), editor=$('wheelAdminEditor');
  const promptInput=$('wheelAdminPrompt'), nameInput=()=>$('wheelAdminName');
  const status=$('wheelAdminStatus'), editorStatus=$('wheelAdminEditorStatus');
  const publishedStatus={verified:'原参考已确认',completed:'补充条目',adapted:'改编条目',custom:'后台自定义'};
  let themes=[],selected=null,loading=false,busy=false,stale=false,draft=null,editTrigger=null;

  function element(tag,content,css=''){
    const node=document.createElement(tag);
    if(content!==undefined)node.textContent=content;
    if(css)node.className=css;
    return node;
  }
  function button(text,handler,{css='gray',disabled=false,label,key}={}){
    const b=element('button',text,'btn'+(css?' '+css:''));
    b.type='button';b.disabled=disabled;
    if(label)b.setAttribute('aria-label',label);
    if(key)b.dataset.wheelFocus=key;
    b.onclick=handler;return b;
  }
  function message(node,copy,error=false){
    node.textContent=copy;
    node.toggleAttribute('data-error',error);
  }
  async function call(body){
    const request=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{};
    const response=await fetch('/api/admin/couple-wheel',{credentials:'same-origin',cache:'no-store',...request});
    let data={};
    try{data=await response.json();}catch{}
    if(!response.ok)throw Object.assign(Error(data.error||'转盘设置暂时不可用'),{status:response.status,code:data.code});
    if(!Array.isArray(data.themes))throw Error('没有收到转盘主题');
    return data.themes;
  }
  const current=()=>themes.find(item=>item.id===selected);
  function makeFocus(key){
    return [...pane.querySelectorAll('[data-wheel-focus]')].find(node=>node.dataset.wheelFocus===key);
  }
  const length=value=>[...value].length;
  function setDisabled(){
    const held=busy||stale;
    refresh.disabled=busy||loading;
    main.inert=busy;
    editor.setAttribute('aria-busy',String(busy));
    for(const node of editor.querySelectorAll('input,textarea')){node.disabled=busy;node.readOnly=stale;}
    editor.querySelector('button[type=submit]').disabled=held;
  }
  function resetEditor(){draft=null;editTrigger=null;message(editorStatus,'');}
  function closeEditor(){
    const previous=editTrigger;
    editor.close();resetEditor();
    (previous?.isConnected?previous:makeFocus(previous?.dataset.wheelFocus))?.focus({preventScroll:true});
  }
  function report(error,where){
    if(error.status===409){
      stale=true;
      message(status,'这份配置在别处更新了。请刷新，核对最新内容后再发布。',true);
      if(where===editorStatus)message(where,'内容已变更，草稿未提交。可复制草稿，再关闭此窗口刷新列表。',true);
    }else{
      message(where,error.message||'暂时无法更新转盘，请重试。',true);
    }
  }
  function swap(values,i,j){const result=values.slice();[result[i],result[j]]=[result[j],result[i]];return result;}
  function reorder(action,model,items,index,delta,key){
    if(stale||busy)return;
    const desired=swap(items,index,index+delta);
    const request=action==='reorderThemes'?{action,themes:desired.map(t=>({id:t.id,version:t.version}))}:
      {action,themeId:model.id,version:model.version,slotIds:desired.map(t=>t.id)};
    return mutate(request,'顺序已发布',{focus:key});
  }
  function render(){
    const list=$('wheelAdminThemes');list.replaceChildren();
    themes.forEach((t,index)=>{
      const row=element('div',undefined,'wheel-admin-theme-row');
      const select=button(t.name,()=>{
        if(selected===t.id)return;
        list.querySelector('[aria-pressed="true"].wheel-admin-select')?.setAttribute('aria-pressed','false');
        selected=t.id;
        select.setAttribute('aria-pressed','true');
        renderTheme(t);
        select.focus({preventScroll:true});
      },{key:'theme:'+t.id});
      select.classList.add('wheel-admin-select');
      select.setAttribute('aria-pressed',String(t.id===selected));
      const position=element('span',t.enabled?'已启用':'已停用','muted');
      const up=button('↑',()=>reorder('reorderThemes',null,themes,index,-1,'theme:'+t.id),
        {disabled:stale||index===0,label:'上移主题 '+t.name});
      const down=button('↓',()=>reorder('reorderThemes',null,themes,index,1,'theme:'+t.id),
        {disabled:stale||index===themes.length-1,label:'下移主题 '+t.name});
      row.append(select,position,sortPair(up,down));list.append(row);
    });
    renderTheme(current());
  }

  // A theme switch only changes the editor content. Preserve the mounted glass
  // layers and the focused button, including the sort controls in shared rows.
  const slotRows=[];
  function slotRow(){
    const item=element('li',undefined,'wheel-admin-slot');
    const info=element('div'),title=element('h3'),source=element('small',undefined,'muted');
    const rail=element('div',undefined,'wheel-admin-controls');
    const up=button('↑'),down=button('↓'),edit=button('编辑'),remove=button('删除',null,{css:'red'});
    info.append(title,source);rail.append(sortPair(up,down),edit,remove);item.append(info,rail);
    $('wheelAdminSlots').append(item);
    return {item,title,source,up,down,edit,remove};
  }
  function renderTheme(theme){
    while(slotRows.length>(theme?.slots.length??0))slotRows.pop().item.remove();
    main.hidden=!theme;
    if(!theme)return;
    $('wheelAdminThemeTitle').textContent=theme.name;
    $('wheelAdminThemeSummary').textContent=theme.enabled?
      (theme.slots.length?'已启用，玩家可选择 · '+theme.slots.length+' 项':'已启用但没有内容，前台暂不显示'):
      '已停用，前台不显示；条目仍保留';
    nameInput().value=theme.name;
    nameInput().disabled=stale;
    $('wheelAdminNameForm').querySelector('button[type=submit]').disabled=stale;
    const toggle=$('wheelAdminToggle');toggle.querySelector('span').textContent=theme.enabled?'停用主题':'启用主题';toggle.disabled=stale;
    const add=$('wheelAdminNew');add.disabled=stale||theme.slots.length>=24;
    $('wheelAdminEmpty').hidden=theme.slots.length>0;
    theme.slots.forEach((slot,index)=>{
      const {title,source,up,down,edit,remove}=slotRows[index]??=slotRow();
      title.textContent=String(index+1).padStart(2,'0')+'  '+slot.fullText;
      source.textContent=publishedStatus[slot.source]||'主题内容';
      const key='slot:'+slot.id;
      edit.dataset.wheelFocus=key;
      for(const [node,verb] of [[up,'上移'],[down,'下移'],[edit,'编辑'],[remove,'删除']]){
        node.setAttribute('aria-label',verb+' '+slot.fullText);
      }
      up.disabled=stale||index===0;
      down.disabled=stale||index===theme.slots.length-1;
      edit.disabled=remove.disabled=stale;
      up.onclick=()=>reorder('reorderSlots',theme,theme.slots,index,-1,key);
      down.onclick=()=>reorder('reorderSlots',theme,theme.slots,index,1,key);
      edit.onclick=()=>openEditor(slot,edit);
      remove.onclick=()=>removeSlot(slot,remove);
    });
    setDisabled();
  }
  function sortPair(up,down){
    const pair=document.createElement('span');pair.dataset.lgSort='';pair.append(up,down);return pair;
  }
  async function load(){
    if(busy||loading)return;
    loading=true;setDisabled();message(status,'正在加载转盘设置…');
    try{
      themes=await call();
      selected=themes.some(theme=>theme.id===selected)?selected:themes[0]?.id;
      stale=false;render();message(status,themes.length?'已加载 · 更改需要发布才会同步。':'暂时没有可管理的主题');
    }catch(error){report(error,status);}
    finally{loading=false;setDisabled();}
  }
  async function mutate(body,done,{source=status,focus,close=false}={}){
    if(busy||stale)return false;
    busy=true;setDisabled();message(source,'正在发布…');
    try{
      themes=await call(body);
      busy=false;stale=false;render();
      if(close)closeEditor();
      if(focus)makeFocus(focus)?.focus({preventScroll:true});
      message(status,done);
      return true;
    }catch(error){
      report(error,source);
      if(stale&&!editor.open)render();
      return false;
    }finally{busy=false;setDisabled();}
  }
  function confirm({title,copy,accept,trigger,run}){
    if(window.SpaceConfirm?.open)return window.SpaceConfirm.open({title,copy,accept,trigger,fallback:()=>refresh,
      run:async()=>{if(await run()===false)throw Error(status.textContent||'未能发布，请重试');}});
    return window.confirm(copy)?run():false;
  }
  $('wheelAdminNameForm').onsubmit=event=>{
    event.preventDefault();const theme=current(),name=nameInput().value.trim();
    if(busy||stale||!theme)return;
    if(!name||length(name)>24){message(status,'主题标题请填 1–24 个字符。',true);nameInput().focus();return;}
    if(name===theme.name){message(status,'标题未变更。');return;}
    event.currentTarget.querySelector('button[type=submit]').glassResult=mutate({action:'renameTheme',themeId:theme.id,version:theme.version,name},'主题标题已发布');
  };
  $('wheelAdminToggle').onclick=async event=>{
    const theme=current(),trigger=event.currentTarget;
    if(busy||stale||!theme)return;
    const enable=!theme.enabled;
    const run=()=>mutate({action:'toggleTheme',themeId:theme.id,version:theme.version,enabled:enable},enable?'主题已启用':'主题已停用');
    if(enable)await run();
    else await confirm({title:'停用这个主题？',copy:'「'+theme.name+'」将从前台隐藏，已保存的结果不会删除。',accept:'确认停用',trigger,run});
  };
  function openEditor(slot,trigger){
    const theme=current();if(!theme||busy||stale)return;
    draft={themeId:theme.id,version:theme.version,slotId:slot?.id};
    editTrigger=trigger;
    $('wheelAdminEditorTitle').textContent=slot?'编辑转盘内容':'新增转盘内容';
    promptInput.value=slot?.fullText||'';
    message(editorStatus,'最多 160 字，转盘上和抽中后都显示这一段。');
    editor.showModal();promptInput.focus();
  }
  function removeSlot(slot,trigger){
    const theme=current();
    if(!theme||busy||stale)return;
    return confirm({title:'删除这项转盘内容？',copy:'「'+slot.fullText+'」将从玩家转盘移除，无法撤回。',
      accept:'确认删除',trigger,run:()=>mutate({action:'deleteSlot',themeId:theme.id,version:theme.version,slotId:slot.id},'该项已移除')});
  }
  $('wheelAdminSlotForm').onsubmit=event=>{
    event.preventDefault();if(!draft||busy||stale)return;
    const fullText=promptInput.value.trim();
    if(!fullText||length(fullText)>160){message(editorStatus,'题面请填 1–160 个字符。',true);promptInput.focus();return;}
    const {themeId,version,slotId}=draft;
    const payload={action:slotId?'updateSlot':'createSlot',themeId,version,fullText};
    if(slotId)payload.slotId=slotId;
    event.currentTarget.querySelector('button[type=submit]').glassResult=mutate(payload,slotId?'该项内容已发布':'新增内容已发布',{source:editorStatus,close:true,focus:slotId?'slot:'+slotId:null});
  };
  $('wheelAdminNew').onclick=event=>openEditor(null,event.currentTarget);
  $('wheelAdminEditorCancel').onclick=()=>{if(!busy)closeEditor();};
  editor.addEventListener('cancel',event=>{event.preventDefault();if(!busy)closeEditor();});
  refresh.onclick=load;
  window.AdminCoupleWheel=Object.freeze({open:()=>{if(!themes.length&&!stale)load();}});
  if(location.hash==='#couple-wheel')window.AdminCoupleWheel.open();
})();
