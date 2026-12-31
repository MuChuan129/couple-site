'use strict';
const { createHmac, randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');

// This read-only reference has no database row, user identity, or example notes.
const PRESET_ID = 'travel-beijing-preset';
const PRESET_NAME = '出行带什么';
const PRESET_SHEET = [
  ["证件类",["身份证","驾驶证","少量现金","护照"]],
  ["洗漱用品（小样）",["牙刷/牙膏","洗发水/护发素","沐浴露/身体乳","一次性马桶垫","一次性毛巾浴巾","洗脸巾","一次性四件套"]],
  ["化妆护肤",["粉底液/气垫","睫毛膏/睫毛夹","口红","腮红","美瞳","眼线胶笔/眼线液笔","卸妆产品","面膜"]],
  ["服饰类",["内衣内裤","睡衣","长袖","长裤","外套","鞋子","包包"]],
  ["电子产品",["手机","充电宝","相机","自拍杆","充电线","耳机"]],
  ["其他",["纸巾","口罩","卫生巾","雨伞","水杯","感冒药","晕车药"]],
  ["北京景点",["天安门广场","毛主席纪念堂","人民大会堂","故宫","景山公园","国家博物馆","天坛","前门大街","长城","雍和宫","颐和园","圆明园","圆明园","清华北大","环球影城"]],
];
function presetCategories(makeId) {
  return PRESET_SHEET.map(([name,items],i)=>({
    id:makeId(i),name,items:items.map((label,j)=>({id:makeId(i,j),name:label}))
  }));
}
function presetId(category,item) {
  return PRESET_ID+'-c'+(category+1)+(item===undefined?'':'-i'+(item+1));
}

const MAX_TRIPS = 12;
const MAX_CATEGORIES = 16;
const MAX_ITEMS = 100;
const MAX_NOTE = 2000;
const MAX_COLUMN = 24000;
const NOTE_ACTIONS = new Set(['setNote','mergeNotes','splitNote']);
const OWNER_ACTIONS = new Set(['setShared','deleteTrip']);
const DELETE_ACTIONS = new Set(['deleteTrip','deleteCategory','deleteItem']);
const ACTIONS = new Set(['createTrip','createFromPreset','renameTrip','setShared','deleteTrip','copyTrip','createCategory','renameCategory',
  'moveCategory','deleteCategory','createItem','renameItem','moveItem','deleteItem',...NOTE_ACTIONS]);

function refuse(error,status=400,code,details) {
  throw Object.assign(new Error(error),{status,...(code?{code}:{}),...details});
}
function check(ok,error,status,code) { if (!ok) refuse(error,status,code); }
function conflict() { return refuse('清单刚有更新，请刷新后重试。',409,'travel-conflict'); }
function has(o,k) { return Object.hasOwn(o,k); }
function record(o) { return o && typeof o==='object' && !Array.isArray(o); }
function nameField(value) {
  check(typeof value==='string'&&value.length<=256,'名称需要 1–80 个字。');
  const name=value.trim().normalize('NFC');
  check(name && [...name].length<=80 && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(name.replaceAll('\u200d','')),'名称需要 1–80 个可见文字。');
  return name;
}
function noteField(value) {
  check(typeof value==='string'&&value.length<=MAX_NOTE*2,'每格备注最多 2000 个字。');
  const text=value.replace(/\r\n?/g,'\n');
  check([...text].length<=MAX_NOTE&&!/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(text.replace(/[\n\t\u200d]/g,'')),
    '每格备注最多 2000 个字，请使用普通文字。');
  return text.trim()?text:'';
}
function position(rows,id) { return rows.findIndex(x=>x.id===id); }
function itemPosition(structure,id) {
  for (const category of structure) {
    const index=position(category.items,id);
    if(index>=0)return {category,index,item:category.items[index]};
  }
  return null;
}
function itemIds(structure) { return structure.flatMap(c=>c.items.map(i=>i.id)); }
function contiguous(structure,ids) {
  const start=itemPosition(structure,ids[0]);
  return Boolean(start && ids.length && ids.every((id,i)=>start.category.items[start.index+i]?.id===id));
}
function sortGroups(structure,groups) {
  const indices=new Map(itemIds(structure).map((id,i)=>[id,i]));
  return groups.sort((a,b)=>indices.get(a.itemIds[0])-indices.get(b.itemIds[0]));
}
function direction(value) {
  check(value===-1||value===1,'请选择上一行或下一行。');
  return value;
}
function move(rows,index,value) {
  const to=index+direction(value);
  if(to<0||to>=rows.length)return false;
  [rows[index],rows[to]]=[rows[to],rows[index]];
  return true;
}

module.exports=function createTravelChecklist(db,transaction,{id=randomUUID,confirmationKey=randomBytes(32)}={}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS travel_checklist_trips (
      id TEXT PRIMARY KEY,
      pair_id TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      shared INTEGER NOT NULL DEFAULT 0 CHECK(shared IN (0,1)),
      structure TEXT NOT NULL DEFAULT '[]',
      structure_version INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS travel_checklist_scope ON travel_checklist_trips(pair_id,owner_id);
    CREATE TABLE IF NOT EXISTS travel_checklist_notes (
      trip_id TEXT NOT NULL REFERENCES travel_checklist_trips(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      groups TEXT NOT NULL DEFAULT '[]',
      version INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(trip_id,owner_id)
    );
  `);
  const profile=db.prepare('SELECT id,username,display_name AS name,gender FROM users WHERE id=? AND active=1');
  const partnership=db.prepare(`
    SELECT p.id AS pair, peer.id, peer.username, peer.display_name AS name, peer.gender
    FROM pairs p
    JOIN users me ON me.id=? AND me.active=1
    JOIN users peer ON peer.id=CASE WHEN p.a=me.id THEN p.b ELSE p.a END AND peer.active=1
    WHERE (p.a=me.id OR p.b=me.id) AND me.gender IN ('male','female')
      AND peer.gender IN ('male','female') AND peer.gender<>me.gender
  `);
  const listTrips=db.prepare(`SELECT id,owner_id,name,shared,structure,structure_version
    FROM travel_checklist_trips WHERE pair_id=? AND (owner_id=? OR shared=1) ORDER BY rowid DESC`);
  const findTrip=db.prepare(`SELECT id,owner_id,name,shared,structure,structure_version
    FROM travel_checklist_trips WHERE id=? AND pair_id=? AND (owner_id=? OR shared=1)`);
  const countTrips=db.prepare('SELECT count(*) AS n FROM travel_checklist_trips WHERE pair_id=?');
  const insertTrip=db.prepare('INSERT INTO travel_checklist_trips(id,pair_id,owner_id,name,structure) VALUES(?,?,?,?,?)');
  const updateTrip=db.prepare('UPDATE travel_checklist_trips SET name=?,shared=?,structure=?,structure_version=structure_version+1 WHERE id=?');
  const removeTrip=db.prepare('DELETE FROM travel_checklist_trips WHERE id=?');
  const readNotes=db.prepare('SELECT owner_id,groups,version FROM travel_checklist_notes WHERE trip_id=?');
  const readScopedNotes=db.prepare('SELECT owner_id,groups,version FROM travel_checklist_notes WHERE trip_id=? AND owner_id IN (?,?)');
  const writeNote=db.prepare(`INSERT INTO travel_checklist_notes(trip_id,owner_id,groups,version) VALUES(?,?,?,1)
    ON CONFLICT(trip_id,owner_id) DO UPDATE SET groups=excluded.groups,version=version+1`);
  const getContext=actor=>{
    const me=profile.get(actor);
    check(me,'请先登录',401);
    const entry=partnership.get(actor);
    if(!entry)return {me,pair:null,partner:null};
    const {pair,...partner}=entry;
    return {me,pair,partner};
  };
  const noteBook=(tripId,visible)=>new Map((visible?readScopedNotes.all(tripId,...visible):readNotes.all(tripId)).map(row=>[row.owner_id,{version:row.version,groups:JSON.parse(row.groups)}]));
  const unfilled=()=>({version:0,groups:[]});

  function snapshot(ctx,selectedTripId,narrow=false) {
    const {me,pair,partner}=ctx;
    const trips=pair?listTrips.all(pair,me.id).filter(trip=>!narrow||trip.owner_id===me.id||trip.owner_id===partner.id).map(trip=>{
      const notes=noteBook(trip.id,narrow?[me.id,trip.shared?partner.id:me.id]:null),categories=JSON.parse(trip.structure);
      for(const column of notes.values())sortGroups(categories,column.groups);
      return {id:trip.id,name:trip.name,shared:Boolean(trip.shared),owned:trip.owner_id===me.id,
        structureVersion:trip.structure_version,categories,
        notes:{mine:notes.get(me.id)||unfilled(),partner:trip.shared?{groups:notes.get(partner.id)?.groups||[]}:null}};
    }):[];
    const preset=pair&&!narrow?{id:PRESET_ID,name:PRESET_NAME,shared:false,owned:false,readOnly:true,
      structureVersion:0,categories:presetCategories(presetId),notes:{mine:unfilled(),partner:null}}:null;
    return {pair,me,partner,trips,preset,...(selectedTripId?{selectedTripId}:{})};
  }
  function transact(work) {
    let result;
    transaction(()=>{result=work();});
    return result;
  }
  function putNotes(tripId,owner,old,groups,structure) {
    sortGroups(structure,groups);
    check(groups.reduce((sum,g)=>sum+[...g.text].length,0)<=MAX_COLUMN,'这一列备注太长，请删减后再保存。');
    if(JSON.stringify(old.groups)!==JSON.stringify(groups))writeNote.run(tripId,owner,JSON.stringify(groups));
  }
  function applyNote(ctx,trip,structure,body,previous=noteBook(trip.id).get(ctx.me.id)||unfilled()) {
    if(body.noteVersion!==previous.version)conflict();
    let groups=previous.groups.slice();
    if(body.action==='mergeNotes') {
      const ids=body.itemIds;
      check(Array.isArray(ids)&&ids.length>=2&&ids.length<=MAX_ITEMS&&
        new Set(ids).size===ids.length&&contiguous(structure,ids),'只能合并同一分类里相邻的备注。');
      const selected=new Set(ids);
      const touching=sortGroups(structure,groups.filter(g=>g.itemIds.some(i=>selected.has(i))));
      check(touching.every(g=>g.itemIds.every(i=>selected.has(i))),'请完整选择现有的合并备注。');
      const text=noteField(touching.map(g=>g.text).filter(Boolean).join('\n'));
      groups=groups.filter(g=>!touching.includes(g));
      groups.push({itemIds:ids,text});
    } else {
      const {itemId}=body;
      check(itemPosition(structure,itemId),'没有找到这条事项。',404);
      const old=groups.find(g=>g.itemIds.includes(itemId));
      if(body.action==='splitNote') {
        check(old?.itemIds.length>1,'这格备注还没有合并。');
        groups=groups.filter(g=>g!==old);
        if(old.text)groups.push({itemIds:[old.itemIds[0]],text:old.text});
      } else {
        const text=noteField(body.text);
        groups=groups.filter(g=>g!==old);
        const items=old?.itemIds||[itemId];
        if(text||items.length>1)groups.push({itemIds:items,text});
      }
    }
    putNotes(trip.id,ctx.me.id,previous,groups,structure);
  }
  function requireDestructiveConfirmation(ctx,trip,body,target,ids,notes) {
    const affected=new Set(ids);
    const count=[...notes.values()].reduce((sum,row)=>sum+row.groups.filter(
      g=>g.text && g.itemIds.some(i=>affected.has(i))).length,0);
    if(!count)return;
    const stamp=JSON.stringify([ctx.me.id,ctx.pair,trip.id,trip.structure_version,body.action,target,
      [ctx.me.id,ctx.partner.id].sort().map(owner=>[owner,notes.get(owner)?.version||0])]);
    const token=createHmac('sha256',confirmationKey).update(stamp).digest('hex');
    const given=body.confirmToken;
    if(typeof given==='string'&&/^[0-9a-f]{64}$/.test(given)&&timingSafeEqual(Buffer.from(given,'hex'),Buffer.from(token,'hex')))return;
    refuse('删除会影响已有备注，请确认后再继续。',409,'travel-delete-confirmation',{confirmToken:token,noteCount:count});
  }

  function mutate(actor,body) {
    check(record(body)&&ACTIONS.has(body.action),'无法识别这个清单操作。');
    // The presented identity is a stale-page guard only; the route supplies the actor.
    check(body.expectedUserId===actor,'登录账号已变化，请重新打开清单。',409,'travel-session-changed');
    check(!['ownerId','owner','column','userId','partnerId','notes'].some(k=>has(body,k)),'只能编辑自己的备注。',403);
    return transact(()=>{
      const ctx=getContext(actor);
      check(ctx.pair,'请先与另一半建立关联。',403,'travel-no-pair');
      if(body.pair!==ctx.pair)conflict();
      const createDraft=(name,structure)=>{
        check(countTrips.get(ctx.pair).n<MAX_TRIPS,'一份关联最多保留 12 趟清单。',409,'travel-limit');
        const tripId=id();
        insertTrip.run(tripId,ctx.pair,actor,name,JSON.stringify(structure));
        return snapshot(ctx,tripId);
      };
      if(body.action==='createTrip')return createDraft(nameField(body.name),[]);
      if(body.action==='createFromPreset'){
        const name=has(body,'name')?nameField(body.name):PRESET_NAME;
        return createDraft(name,presetCategories(()=>id()));
      }
      check(typeof body.tripId==='string'&&body.tripId.length<=64,'没有找到这趟清单。',404);
      const trip=findTrip.get(body.tripId,ctx.pair,actor);
      check(trip,'没有找到这趟清单。',404);
      const structure=JSON.parse(trip.structure);
      if(NOTE_ACTIONS.has(body.action)){
        applyNote(ctx,trip,structure,body);
        return snapshot(ctx);
      }
      if(OWNER_ACTIONS.has(body.action))check(trip.owner_id===actor,'只有创建者可以完成这个操作。',403);
      if(body.structureVersion!==trip.structure_version)conflict();
      if(body.action==='copyTrip'){
        const copy=structure.map(c=>({id:id(),name:c.name,items:c.items.map(i=>({id:id(),name:i.name}))}));
        const name=has(body,'name')?nameField(body.name):[...trip.name].slice(0,75).join('')+'（副本）';
        return createDraft(name,copy);
      }
      let name=trip.name, shared=trip.shared, changed=true, target=null, removed=[];
      const category=()=> {
        const index=position(structure,body.categoryId);
        check(index>=0,'没有找到这个分类。',404);
        return {index,value:structure[index]};
      };
      const item=()=>{
        const found=itemPosition(structure,body.itemId);
        check(found,'没有找到这条事项。',404);
        return found;
      };
      switch(body.action){
        case 'renameTrip': name=nameField(body.name);changed=name!==trip.name;break;
        case 'setShared':
          check(typeof body.shared==='boolean','请选择是否共享。');
          shared=Number(body.shared);changed=shared!==trip.shared;break;
        case 'deleteTrip': target=trip.id;removed=itemIds(structure);break;
        case 'createCategory':
          check(structure.length<MAX_CATEGORIES,'一趟清单最多保留 16 个分类。');
          structure.push({id:id(),name:nameField(body.name),items:[]});break;
        case 'renameCategory': {
          const {value}=category(), next=nameField(body.name);
          changed=next!==value.name;value.name=next;break;
        }
        case 'moveCategory': changed=move(structure,category().index,body.direction);break;
        case 'deleteCategory': {
          const {value,index}=category();
          target=value.id;removed=value.items.map(i=>i.id);structure.splice(index,1);break;
        }
        case 'createItem': {
          const {value}=category();
          check(itemIds(structure).length<MAX_ITEMS,'一趟清单最多保留 100 条事项。');
          value.items.push({id:id(),name:nameField(body.name)});break;
        }
        case 'renameItem': {
          const {item:targetItem}=item(), next=nameField(body.name);
          changed=next!==targetItem.name;targetItem.name=next;break;
        }
        case 'moveItem': {
          const {category:area,index}=item();
          changed=move(area.items,index,body.direction);
          if(changed)check([...noteBook(trip.id).values()].every(row=>row.groups.every(g=>contiguous(structure,g.itemIds))),
            '移动会打断合并的备注，请先拆分再移动。',409,'travel-merged-order');
          break;
        }
        case 'deleteItem': {
          const {category:area,index,item:targetItem}=item();
          target=targetItem.id;removed=[target];area.items.splice(index,1);break;
        }
      }
      if(DELETE_ACTIONS.has(body.action)){
        const notes=noteBook(trip.id);
        requireDestructiveConfirmation(ctx,trip,body,target,removed,notes);
        if(body.action==='deleteTrip'){removeTrip.run(trip.id);return snapshot(ctx);}
        const gone=new Set(removed);
        for(const [owner,old] of notes) {
          if(!old.groups.some(g=>g.itemIds.some(i=>gone.has(i))))continue;
          const groups=old.groups.map(g=>({itemIds:g.itemIds.filter(i=>!gone.has(i)),text:g.text}))
            .filter(g=>g.itemIds.length&&(g.text||g.itemIds.length>1));
          putNotes(trip.id,owner,old,groups,structure);
        }
      }
      if(changed)updateTrip.run(name,shared,JSON.stringify(structure),trip.id);
      return snapshot(ctx);
    });
  }
  // Historic pair ids are scope boundaries, not a transport to a new pair.
  // Intentionally no pair foreign-key cascade: unlink must not destroy history.
  // The native range is a subset of the original ownership/sharing rules.
  // Check the same current pair inside the source transaction before reading any trip.
  function nativeContext(actor,scope){
    if(!scope)return null;
    const ctx=getContext(actor);
    if(ctx.pair!==scope.pair||ctx.partner?.id!==scope.peer)return null;
    const own=partnership.all(actor),peer=partnership.all(scope.peer);
    if(own.length!==1||peer.length!==1||peer[0].pair!==ctx.pair||peer[0].id!==actor)return null;
    return ctx;
  }
  function nativeSheet(ctx,tag,manage=false){
    const {trips,me,partner}=snapshot(ctx,undefined,true);
    const member=row=>({name:row.name,gender:row.gender});
    const groups=value=>({groups:value.groups.map(({itemIds,text})=>({itemIds,text}))});
    return {paired:true,...(manage?{manage:true}:{}),trips:trips.map(trip=>({
      ...(manage?{structureVersion:trip.structureVersion}:{}),
      id:trip.id,name:trip.name,shared:trip.shared,owned:trip.owned,
      categories:trip.categories.map(({id,name,items})=>({id,name,items:items.map(({id,name})=>({id,name}))})),
      members:{mine:member(me),partner:trip.shared?member(partner):null},
      notes:{mine:groups(trip.notes.mine),partner:trip.shared?groups(trip.notes.partner):null},
      ...(tag?{noteEditTag:tag(trip.id,trip.structureVersion,trip.notes.mine.version)}:{}),
    }))};
  }
  function readNative(actor,scope,tag,manage=false){
    return transact(()=>{
      const ctx=nativeContext(actor,scope);
      return ctx?nativeSheet(ctx,tag,manage):{paired:false,trips:[]};
    });
  }
  function writeNativeOwnNote(actor,scope,fields,tag,manage=false){
    return transact(()=>{
      const ctx=nativeContext(actor,scope);
      check(ctx,'配对状态已变化，请刷新清单。',409,'travel-conflict');
      const trip=findTrip.get(fields.tripId,ctx.pair,actor);
      check(trip&&(trip.owner_id===actor||trip.owner_id===ctx.partner.id),'没有找到这趟清单。',404);
      const previous=noteBook(trip.id,[actor,actor]).get(actor)||unfilled();
      const current=Buffer.from(tag(trip.id,trip.structure_version,previous.version));
      const sent=Buffer.from(fields.noteEditTag);
      if(current.length!==sent.length||!timingSafeEqual(current,sent))conflict();
      const structure=JSON.parse(trip.structure);
      const group=previous.groups.find(g=>g.itemIds.includes(fields.itemId));
      check(!group||group.itemIds[0]===fields.itemId,'只能从本人合并备注的首行编辑。');
      applyNote(ctx,trip,structure,{action:'setNote',itemId:fields.itemId,text:fields.text,noteVersion:previous.version},previous);
      return nativeSheet(ctx,tag,manage);
    });
  }
  return Object.freeze({read:actor=>transact(()=>snapshot(getContext(actor))),readNative,writeNativeOwnNote,mutate});
};
