'use strict';
const {randomUUID}=require('node:crypto');
const DAY=86_400_000, ZONE=8*3_600_000, LOCKED_DAYS=3;
const REACTIONS=Object.freeze(['heart','thumbsup','laugh','surprise','cry','fire']);
const ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const dayAt=time=>new Date(time).toISOString().slice(0,10);
const timestamp=d=>Date.parse(d+'T00:00:00Z');
function check(value,message,status=400){if(!value)throw Object.assign(new Error(message),{status});}
function validDay(day,today){
  check(typeof day==='string'&&DATE.test(day)&&Number.isFinite(timestamp(day))&&dayAt(timestamp(day))===day&&day<=today,'请选择有效的日记日期');
  return day;
}
function validId(id){check(typeof id==='string'&&ID.test(id),'无效的日记编号');return id;}
function text(value,max){
  // Preserve UTF-16 offsets. The client renders these strings as text, never HTML.
  check(typeof value==='string'&&value.length<=max&&!/[\x00-\x08\x0B-\x1F\x7F]/.test(value),'请检查文字长度和格式');
  check(value.trim().length>0,'请填写文字');
  return value;
}
function keys(body,required,extra=[]){
  check(body&&typeof body==='object'&&!Array.isArray(body)&&required.every(k=>Object.hasOwn(body,k))&&
    Object.keys(body).every(k=>required.includes(k)||extra.includes(k)),'请求格式有误');
}
function aligned(str,offset){
  return Number.isInteger(offset)&&offset>=0&&offset<=str.length&&
    !(offset>0&&offset<str.length&&/[\uD800-\uDBFF]/.test(str[offset-1])&&/[\uDC00-\uDFFF]/.test(str[offset]));
}
module.exports=function createDiary(db,transaction,{now=Date.now}={}){
  let ready=false;
  const get=(q,...args)=>db.prepare(q).get(...args);
  const all=(q,...args)=>db.prepare(q).all(...args);
  const run=(q,...args)=>db.prepare(q).run(...args);

  function initialize(){
    if(ready)return;
    // No foreign key to users/pairs: account removal, unpairing and retention jobs must
    // not erase entries or annotations. Revocation never rewrites original ownership.
    db.exec("CREATE TABLE IF NOT EXISTS diary_entries ("+
      "id TEXT PRIMARY KEY, owner TEXT NOT NULL, day TEXT NOT NULL, partner TEXT, pair TEXT,"+
      "content TEXT NOT NULL, stickers_json TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,"+
      "created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, revoked_at INTEGER, deleted_at INTEGER,"+
      "CHECK((partner IS NULL)=(pair IS NULL)));"+
      "CREATE UNIQUE INDEX IF NOT EXISTS diary_one_live_entry ON diary_entries(owner,day) WHERE deleted_at IS NULL;"+
      "CREATE INDEX IF NOT EXISTS diary_partner_calendar ON diary_entries(partner,pair,day) WHERE deleted_at IS NULL AND revoked_at IS NULL;"+
      "CREATE TABLE IF NOT EXISTS diary_notes ("+
      "id TEXT PRIMARY KEY, entry TEXT NOT NULL, author TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('comment','annotation')),"+
      "content TEXT NOT NULL, start INTEGER, end INTEGER, quote TEXT, entry_revision INTEGER,"+
      "created_at INTEGER NOT NULL, deleted_at INTEGER,"+
      "CHECK((type='annotation' AND start IS NOT NULL AND end IS NOT NULL AND quote IS NOT NULL AND entry_revision IS NOT NULL) OR "+
      "(type='comment' AND start IS NULL AND end IS NULL AND quote IS NULL AND entry_revision IS NULL)));"+
      "CREATE INDEX IF NOT EXISTS diary_entry_notes ON diary_notes(entry,type,created_at) WHERE deleted_at IS NULL;"+
      "CREATE TABLE IF NOT EXISTS diary_comment_reactions ("+
      "comment TEXT NOT NULL, actor TEXT NOT NULL, key TEXT NOT NULL CHECK(key IN ('heart','thumbsup','laugh','surprise','cry','fire')),"+
      "updated_at INTEGER NOT NULL, PRIMARY KEY(comment,actor)) WITHOUT ROWID;"+
      "CREATE TRIGGER IF NOT EXISTS diary_revoke_pair AFTER DELETE ON pairs BEGIN "+
      "UPDATE diary_entries SET revoked_at=CAST(strftime('%s','now') AS INTEGER)*1000 WHERE pair=OLD.id AND revoked_at IS NULL; END;"+
      "CREATE TRIGGER IF NOT EXISTS diary_revoke_user AFTER UPDATE OF gender,active ON users "+
      "WHEN NEW.gender IS NOT OLD.gender OR (NEW.active=0 AND OLD.active IS NOT 0) BEGIN "+
      "UPDATE diary_entries SET revoked_at=CAST(strftime('%s','now') AS INTEGER)*1000 WHERE revoked_at IS NULL AND pair IS NOT NULL AND "+
      "(owner=OLD.id OR partner=OLD.id); END;");
    ready=true;
  }
  function context(me,partnerAllowed){
    initialize();
    const time=now(), local=time+ZONE;
    // Reject ambiguous membership as well as an inactive or incompatible pairing.
    const links=all("SELECT p.id,p.a,p.b,u.active AS active,u.gender AS gender,v.active AS otherActive,v.gender AS otherGender "+
      "FROM pairs p JOIN users u ON u.id=? JOIN users v ON v.id=CASE WHEN p.a=u.id THEN p.b ELSE p.a END "+
      "WHERE p.a=u.id OR p.b=u.id LIMIT 2",me);
    const row=links.length===1?links[0]:null;
    const other=row?(row.a===me?row.b:row.a):null;
    const mutual=other?get('SELECT count(*) AS n FROM pairs WHERE a=? OR b=?',other,other).n===1:false;
    const scope=mutual&&row.active===1&&row.otherActive===1&&['male','female'].includes(row.gender)&&
      ['male','female'].includes(row.otherGender)&&row.gender!==row.otherGender&&(!partnerAllowed||partnerAllowed(other))?row:null;
    const gender=id=>['male','female'].includes(id)?id:'unknown';
    const ownGender=gender(get('SELECT gender FROM users WHERE id=?',me)?.gender);
    const partnerGender=gender(scope?.otherGender);
    return {me,time,today:dayAt(local),unlocksThrough:dayAt(local-LOCKED_DAYS*DAY),
      ownGender,partnerGender,pair:scope?.id??null,other:scope?(scope.a===me?scope.b:scope.a):null,restrictedRead:typeof partnerAllowed==='function'};
  }
  function visibleTo(c,row){
    return !!row&&(row.owner===c.me||!!c.pair&&row.owner===c.other&&row.partner===c.me&&row.pair===c.pair&&row.revoked_at===null);
  }
  function isShared(c,row){
    return row.revoked_at===null&&!!c.pair&&row.pair===c.pair&&
      (row.owner===c.me?row.partner===c.other:row.owner===c.other&&row.partner===c.me);
  }
  function project(c,row){
    const interactionsOpen=row.day<=c.unlocksThrough,shared=isShared(c,row);
    // Native restricted reads never include an old or non-household participant's comments.
    const visibleAuthors=c.restrictedRead?(shared?[c.me,c.other]:[c.me,c.me]):[];
    const notes=interactionsOpen?all("SELECT n.*,u.display_name AS display_name FROM diary_notes n LEFT JOIN users u ON u.id=n.author "+
      "WHERE n.entry=? AND n.deleted_at IS NULL"+(visibleAuthors.length?" AND n.author IN (?,?)":"")+" ORDER BY n.created_at,n.rowid",row.id,...visibleAuthors):[];
    const note=n=>({id:n.id,text:n.content,byMe:n.author===c.me,author:n.display_name??'已注销账号',createdAt:new Date(n.created_at).toISOString()});
    const reactions=new Map();
    if(interactionsOpen&&shared){
      const records=all("SELECT r.comment,r.actor,r.key FROM diary_comment_reactions r JOIN diary_notes n ON n.id=r.comment "+
        "WHERE n.entry=? AND n.type='comment' AND n.deleted_at IS NULL AND r.actor IN (?,?)",row.id,c.me,c.other);
      for(const {comment,actor,key} of records){
        if(!reactions.has(comment))reactions.set(comment,{counts:new Map(),mine:null});
        const group=reactions.get(comment);
        group.counts.set(key,(group.counts.get(key)||0)+1);
        if(actor===c.me)group.mine=key;
      }
    }
    return {id:row.id,date:row.day,text:row.content,stickers:JSON.parse(row.stickers_json),
      editable:row.owner===c.me&&row.day===c.today,shared,revision:row.revision,interactionsOpen,
      comments:notes.filter(n=>n.type==='comment').map(n=>{
        const group=reactions.get(n.id);
        return {...note(n),reactions:REACTIONS.filter(key=>group?.counts.has(key)).map(key=>({key,count:group.counts.get(key)})),
          myReaction:group?.mine??null};
      }),
      annotations:notes.filter(n=>n.type==='annotation').map(n=>{
        const stale=n.entry_revision!==row.revision, canQuote=!stale||row.owner===c.me;
        return {...note(n),start:stale?null:n.start,end:stale?null:n.end,quote:canQuote?n.quote:null,stale};
      })};
  }
  function openEntry(c,id){
    // Read only authorization/date columns until the same-pair and lock checks pass.
    const metadata=get('SELECT id,owner,partner,pair,day,revoked_at FROM diary_entries WHERE id=? AND deleted_at IS NULL',validId(id));
    check(visibleTo(c,metadata),'没有找到日记',404);
    check(metadata.day<=c.unlocksThrough,'日记还没解锁',423);
    return get('SELECT * FROM diary_entries WHERE id=? AND deleted_at IS NULL',id);
  }
  return {
    recentOwnSaves(me,cutoff,before){
      if(!ready&&!get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='diary_entries'"))return [];
      return all('SELECT updated_at AS at FROM diary_entries WHERE owner=? AND deleted_at IS NULL AND updated_at>? AND updated_at<=? ORDER BY updated_at DESC LIMIT 6',
        me,cutoff,before).map(r=>({kind:'diary-save',at:r.at}));
    },
    calendar(me,month,partnerAllowed){
      const c=context(me,partnerAllowed);
      month=month??c.today.slice(0,7);
      check(typeof month==='string'&&/^\d{4}-\d{2}$/.test(month),'请选择有效月份');
      const first=month+'-01',start=timestamp(first);
      check(Number.isFinite(start)&&dayAt(start)===first,'请选择有效月份');
      const count=Array.from({length:31},(_,i)=>dayAt(start+i*DAY)).filter(d=>d.startsWith(month+'-')).length;
      const last=dayAt(start+(count-1)*DAY);
      const own=new Set(all('SELECT day FROM diary_entries WHERE owner=? AND day BETWEEN ? AND ? AND deleted_at IS NULL',me,first,last).map(r=>r.day));
      const peer=new Set(c.pair?all('SELECT day FROM diary_entries WHERE owner=? AND partner=? AND pair=? AND revoked_at IS NULL AND day BETWEEN ? AND ? AND deleted_at IS NULL',
        c.other,me,c.pair,first,last).map(r=>r.day):[]);
      const days=Array.from({length:count},(_,i)=>{
        const date=dayAt(start+i*DAY),partnerWritten=peer.has(date);
        return {date,ownWritten:own.has(date),partnerWritten,partnerUnlocked:partnerWritten&&date<=c.unlocksThrough};
      });
      return {today:c.today,unlocksThrough:c.unlocksThrough,paired:!!c.pair,ownGender:c.ownGender,partnerGender:c.partnerGender,days};
    },
    entry(me,date,side,partnerAllowed){
      const c=context(me,partnerAllowed),day=validDay(date,c.today);
      check(side==='own'||side==='partner','请选择查看自己的或另一半的日记');
      if(side==='own'){
        const row=get('SELECT * FROM diary_entries WHERE owner=? AND day=? AND deleted_at IS NULL',me,day);
        return {entry:row?project(c,row):null,written:!!row,locked:false};
      }
      // Locked reads return only the written flag. Never project an ID, timestamp,
      // preview, character count, note count, sticker or entry content here.
      const metadata=c.pair?get('SELECT id FROM diary_entries WHERE owner=? AND partner=? AND pair=? AND day=? AND revoked_at IS NULL AND deleted_at IS NULL',
        c.other,me,c.pair,day):null;
      const locked=day>c.unlocksThrough;
      if(!metadata||locked)return {entry:null,written:!!metadata,locked};
      return {entry:project(c,get('SELECT * FROM diary_entries WHERE id=?',metadata.id)),written:true,locked:false};
    },
    save(me,body){
      const c=context(me);
      keys(body,['date','text'],['stickers']);
      const day=validDay(body.date,c.today);
      check(day===c.today,'过往日记只能阅读，不能修改或补写',409);
      check(body.stickers===undefined||Array.isArray(body.stickers)&&!body.stickers.length,'日记正文不再添加新贴纸');
      const content=text(body.text,4000);
      let row;
      transaction(()=>{
        const old=get('SELECT id,content FROM diary_entries WHERE owner=? AND day=? AND deleted_at IS NULL',me,day);
        const id=old?.id??randomUUID();
        if(old){
          if(old.content!==content)run('UPDATE diary_entries SET content=?,revision=revision+1,updated_at=? WHERE id=?',content,c.time,id);
        } else run('INSERT INTO diary_entries(id,owner,day,partner,pair,content,stickers_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
          id,me,day,c.other,c.pair,content,'[]',c.time,c.time);
        row=get('SELECT * FROM diary_entries WHERE id=?',id);
      });
      return {entry:project(c,row)};
    },
    remove(me,date){
      const c=context(me);
      const updated=run('UPDATE diary_entries SET deleted_at=? WHERE owner=? AND day=? AND deleted_at IS NULL',
        c.time,me,validDay(date,c.today));
      check(updated.changes===1,'没有找到自己的日记',404);return {ok:true};
    },
    addNote(me,type,body){
      const c=context(me),annotation=type==='annotation';
      keys(body,annotation?['entryId','revision','start','end','text']:['entryId','text']);
      const note=text(body.text,annotation?300:500);
      let row;
      transaction(()=>{
        row=openEntry(c,body.entryId);
        const {start,end}=body;
        if(annotation)check(Number.isInteger(body.revision)&&body.revision===row.revision,'正文已变化，请刷新并重新选中文字',409);
        if(annotation)check(aligned(row.content,start)&&aligned(row.content,end)&&start<end&&end-start<=500,'标注位置已变化，请重新选择文字');
        check(get('SELECT count(*) AS n FROM diary_notes WHERE entry=? AND deleted_at IS NULL',row.id).n<120,'这篇日记已经有很多留言，请先整理',409);
        run('INSERT INTO diary_notes(id,entry,author,type,content,start,end,quote,entry_revision,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
          randomUUID(),row.id,me,type,note,annotation?start:null,annotation?end:null,annotation?row.content.slice(start,end):null,annotation?row.revision:null,c.time);
      });
      return {entry:project(c,row)};
    },
    react(me,body){
      const c=context(me);
      keys(body,['commentId','key']);
      check(REACTIONS.includes(body.key),'不支持这种表情');
      const comment=validId(body.commentId);
      let row;
      transaction(()=>{
        const note=get("SELECT entry FROM diary_notes WHERE id=? AND type='comment' AND deleted_at IS NULL",comment);
        check(note,'没有找到留言',404);
        row=openEntry(c,note.entry);
        check(isShared(c,row),'没有找到留言',404);
        const existing=get('SELECT key FROM diary_comment_reactions WHERE comment=? AND actor=?',comment,me);
        if(existing?.key===body.key)run('DELETE FROM diary_comment_reactions WHERE comment=? AND actor=?',comment,me);
        else run('INSERT INTO diary_comment_reactions VALUES (?,?,?,?) ON CONFLICT(comment,actor) DO UPDATE SET key=excluded.key,updated_at=excluded.updated_at',
          comment,me,body.key,c.time);
      });
      return {entry:project(c,row)};
    },
    removeNote(me,type,id){
      const c=context(me);
      let noted;
      transaction(()=>{
        noted=get('SELECT id,entry FROM diary_notes WHERE id=? AND author=? AND type=? AND deleted_at IS NULL',validId(id),me,type);
        check(noted,'没有找到自己的留言或标注',404);
        openEntry(c,noted.entry);
        run('UPDATE diary_notes SET deleted_at=? WHERE id=?',c.time,noted.id);
      });
      return {ok:true};
    }
  };
};
