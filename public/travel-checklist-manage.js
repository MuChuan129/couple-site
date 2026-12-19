// Structural editing stays off the reading sheet and uses its existing authenticated mutations.
const STYLE='/travel-checklist-manage.css?v=travel-ui-2';
function installStyle(doc){
  if(doc.getElementById('travelChecklistManageStyle'))return;
  const sheet=doc.createElement('link');
  sheet.id='travelChecklistManageStyle';sheet.rel='stylesheet';sheet.href=STYLE;
  doc.head.append(sheet);
}

export function renderTravelManagement({
  node,btn,remember,snap,trip,selected,selectTrip,nameDialog,quietSend,editor,confirmThen,send,destructive,back
}){
  const box=node('section','travel-management');
  box.dataset.travelManagement='';
  box.setAttribute('aria-labelledby','travelManagementTitle');
  installStyle(box.ownerDocument);

  const control=(text,run,key,label=text,cls='')=>{
    const b=btn(text,run,label,'travel-button'+(cls?' '+cls:''));
    b.dataset.uiButton=cls==='travel-manage-more'?'icon':key==='manage-create'?'primary':'secondary';
    return key?remember(b,key):b;
  };
  const head=node('div','travel-manage-head');
  const heading=node('h3','','管理清单');
  heading.id='travelManagementTitle';
  head.append(control('‹ 返回清单',back,'manage-back','返回清单','travel-manage-back'),heading);
  box.append(head);
  if(!snap?.pair){
    box.append(node('p','travel-manage-empty','关联另一半后即可创建和管理出行清单。'));
    return box;
  }

  const top=node('div','travel-manage-card travel-manage-trip');
  const chooser=node('div','travel-manage-trip-chooser');
  const labelBox=node('div','travel-manage-trip-label'),label=node('label','','要管理的行程'),field=node('div','travel-select-field');
  const select=node('select');select.id='travelManageTrip';select.dataset.travelSelect='';select.dataset.uiField='';label.htmlFor=select.id;
  select.setAttribute('aria-label','要管理的行程');
  remember(select,'manage-trip');
  if(!snap.trips?.length){select.append(node('option','','暂无行程'));select.disabled=true;}
  for(const it of snap.trips||[]){
    const option=node('option','',it.name);option.value=it.id;select.append(option);
  }
  if(trip&&selected===trip.id)select.value=selected;
  else if(trip)select.value=trip.id;
  else if(snap.trips?.length){
    const placeholder=node('option','','选择要管理的行程');
    placeholder.value='';placeholder.disabled=true;select.prepend(placeholder);select.value='';
  }
  select.addEventListener('change',()=>selectTrip(select.value));
  field.append(select);labelBox.append(label,field);chooser.append(labelBox);

  if(trip){
    const visibility=node('span','travel-manage-privacy',
      trip.shared?(trip.owned?'已与另一半共享':'另一半共享给我'):'未共享');
    const options=control('管理行程',()=>showTripActions(trip,options),'manage-trip-options');
    options.dataset.lgMenu='';options.glassItems=anchor=>showTripActions(trip,anchor,true);
    chooser.append(visibility,options);
  }
  top.append(chooser);

  const creation=node('div','travel-manage-actions');
  creation.append(control('新建行程',()=>nameDialog('新建行程','createTrip',{},'','global','行程名称'),'manage-create'));
  if(snap.preset){
    const template=control('使用出行模板',()=>nameDialog('从出行模板新建','createFromPreset',{},snap.preset.name||'出行带什么','global','行程名称'),'manage-template');
    creation.append(template);
    const note=node('small','travel-manage-template-note','模板只复制分类和项目，备注留空。');
    note.id='travelManageTemplateNote';template.setAttribute('aria-describedby',note.id);creation.append(note);
  }
  top.append(creation);box.append(top);

  if(!trip){
    box.append(node('p','travel-manage-empty',snap.trips?.length?'选择一趟行程后即可编辑分类和项目。':'还没有行程。可以新建空白行程，或从出行模板开始。'));
    return box;
  }

  const structure=node('section','travel-manage-structure');
  structure.setAttribute('aria-labelledby','travelManageStructureTitle');
  const intro=node('div','travel-manage-structure-head');
  const subhead=node('h4','','分类与项目');
  subhead.id='travelManageStructureTitle';
  intro.append(subhead,control('＋ 添加分类',()=>nameDialog('添加分类','createCategory',{expectedTripId:trip.id},'','structure','分类名称'),'manage-add-cat','添加分类'));
  structure.append(intro);
  const cats=trip.categories||[];
  if(!cats.length)structure.append(node('p','travel-manage-empty','还没有分类。添加分类后，可按类整理项目。'));
  for(const [index,cat] of cats.entries()){
    const group=node('section','travel-manage-card travel-manage-category');
    const groupHead=node('div','travel-manage-category-head');
    const catLabel=node('h5','',cat.name);
    groupHead.append(catLabel);
    const add=control('＋ 添加项目',()=>nameDialog('添加项目','createItem',{categoryId:cat.id,expectedTripId:trip.id},'','structure','项目名称'),'manage-add:'+cat.id,'添加项目');
    const catMenu=control('⋯',()=>showGroupActions(cat,null,catMenu,index,cats.length),'manage-cat:'+cat.id,'管理分类：'+cat.name,'travel-manage-more');
    catMenu.dataset.lgMenu='';catMenu.glassItems=anchor=>showGroupActions(cat,null,anchor,index,cats.length,true);
    groupHead.append(add,catMenu);group.append(groupHead);
    const items=cat.items||[];
    if(!items.length)group.append(node('p','travel-manage-empty-item','还没有项目。'));
    else{
      const list=node('ul','travel-manage-items');
      list.setAttribute('aria-label',cat.name+'的项目');
      for(const [n,item] of items.entries()){
        const row=node('li','travel-manage-item');
        row.append(node('span','',item.name));
        const itemMenu=control('⋯',()=>showGroupActions(cat,item,itemMenu,n,items.length),'manage-item:'+item.id,'管理项目：'+item.name,'travel-manage-more');
    itemMenu.dataset.lgMenu='';itemMenu.glassItems=anchor=>showGroupActions(cat,item,anchor,n,items.length,true);
        row.append(itemMenu);list.append(row);
      }
      group.append(list);
    }
    structure.append(group);
  }
  box.append(structure);
  return box;

  function showTripActions(t,trigger,itemsOnly=false){
    const menu=[
      {text:'改名',run:()=>nameDialog('行程改名','renameTrip',{expectedTripId:t.id},t.name,'structure','行程名称')},
      {text:'复制清单',run:()=>nameDialog('复制清单','copyTrip',{expectedTripId:t.id},[...t.name].slice(0,75).join('')+'（副本）','structure','行程名称')},
    ];
    if(t.owned){
      menu.push({text:t.shared?'取消共享':'与另一半共享',run:()=>confirmThen(t.shared?'取消共享？':'共享清单？',
        t.shared?'取消后，另一半不再看到这份清单。':'另一半可以查看，也可以管理分类、项目和自己的备注。',
        t.shared?'取消共享':'共享',trigger,()=>send('setShared',{shared:!t.shared,expectedTripId:t.id}),t.shared?undefined:'standard')});
      menu.push({text:'删除行程',variant:'danger',run:()=>destructive('删除行程？','整份清单和其中的备注会删除，不能撤销。',trigger,'deleteTrip',{expectedTripId:t.id})});
    }
    if(itemsOnly)return menu;
    editor('管理行程',{actions:menu});
  }

  function showGroupActions(cat,item,trigger,index,length,itemsOnly=false){
    const subject=item||cat,kind=item?'项目':'分类',type=item?'Item':'Category';
    const fields={...(item?{itemId:item.id}:{categoryId:cat.id}),expectedTripId:trip.id};
    const menu=[
      {text:'改名',run:()=>nameDialog(kind+'改名','rename'+type,fields,subject.name,'structure',kind+'名称')},
      {text:'上移',disabled:index===0,run:()=>quietSend('move'+type,{...fields,direction:-1})},
      {text:'下移',disabled:index===length-1,run:()=>quietSend('move'+type,{...fields,direction:1})},
      {text:'删除'+kind,variant:'danger',run:()=>destructive('删除'+kind+'？',
        item?'该项目及其备注会删除，不能撤销。':'该分类内的全部项目和备注会删除，不能撤销。',
        trigger,'delete'+type,fields)}
    ];
    if(itemsOnly)return menu;
    editor(subject.name,{actions:menu});
  }
}
