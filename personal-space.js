'use strict';
const {randomUUID}=require('node:crypto');
const {normalizeAnniversary}=require('./anniversary-fields');
const API='/api/personal-space/',MAX_IMAGE=2*1024*1024,MAX_JSON=24*1024;
const ID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const MIME=new Set(['image/png','image/jpeg','image/webp']);
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const text=(x,max)=>typeof x==='string'&&x.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x);
const calendar=require('./diary-calendar');
const today=()=>calendar().today;
const validDate=d=>typeof d==='string'&&DATE.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
// Owner-only records predating this feature remain untouched. No foreign key to
// pairs: unlink closes access; only the exact same two account IDs can reopen a known space.
function installRevocations(db){
 db.exec(`CREATE TRIGGER IF NOT EXISTS space_diary_unlink AFTER DELETE ON pairs BEGIN
   UPDATE couple_space_entries_v1 SET shared=0,version=lower(hex(randomblob(16)))
    WHERE kind='diary' AND shared=1 AND generation=(SELECT space FROM couple_spaces
      WHERE first_user=min(OLD.a,OLD.b) AND second_user=max(OLD.a,OLD.b));
 END;
 CREATE TRIGGER IF NOT EXISTS space_diary_disable AFTER UPDATE OF active,gender ON users
 WHEN NEW.gender IS NOT OLD.gender OR NEW.active=0 BEGIN
   UPDATE couple_space_entries_v1 SET shared=0,version=lower(hex(randomblob(16)))
    WHERE kind='diary' AND shared=1 AND generation IN
      (SELECT space FROM couple_spaces WHERE first_user=NEW.id OR second_user=NEW.id);
 END;`);
}
function createStore(db,transaction,relation){
 db.exec(`CREATE TABLE IF NOT EXISTS couple_space_entries_v1 (
   generation TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('photo','diary','anniversary')),
   subject TEXT NOT NULL, id TEXT NOT NULL, author TEXT NOT NULL, day TEXT NOT NULL,
   title TEXT NOT NULL, note TEXT NOT NULL, version TEXT NOT NULL,
   shared INTEGER NOT NULL CHECK(shared IN(0,1)), mime TEXT, payload BLOB,
   PRIMARY KEY(generation,kind,subject,id),
   CHECK((kind='diary' AND subject=author) OR (kind<>'diary' AND subject=''))
 ) WITHOUT ROWID;
 CREATE TRIGGER IF NOT EXISTS couple_space_diary_reconsent
 AFTER UPDATE OF active,gender ON users
 WHEN NEW.gender IS NOT OLD.gender OR (NEW.active=0 AND OLD.active<>0)
 BEGIN
   UPDATE couple_space_entries_v1 SET shared=0,version=lower(hex(randomblob(16)))
   WHERE kind='diary' AND shared=1 AND generation IN (SELECT id FROM pairs WHERE a=NEW.id OR b=NEW.id);
 END;`);
 if(relation.spaceFor)installRevocations(db);
 const get=(sql,...bind)=>db.prepare(sql).get(...bind);
 const all=(sql,...bind)=>db.prepare(sql).all(...bind);
 const run=(sql,...bind)=>db.prepare(sql).run(...bind);
 const fail=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};
 const recheck=valid=>{if(!valid())fail(401,'mini-session-required','登录已失效，请重新登录');};
 const scope=(owner,expected,valid,overview=false)=>{
   recheck(valid);
   const a=relation.access(owner);
   if(!a.paired)fail(403,'pair-required','请先邀请另一半，双方确认后才能使用');
   if(a.kind!=='shared')fail(403,'legacy-space','请从原情侣主页使用这项功能');
   if((!overview||expected!=null)&&a.pairId!==expected)fail(409,'pair-changed','配对已变化，请重新打开情侣空间');
   return a.pairId;
 };
 // All reads and checks use one SQLite snapshot; writes recheck session+generation
 // inside the same BEGIN IMMEDIATE that changes the row (after asynchronous body parsing).
 const work=(owner,expected,valid,cb,overview=false)=>{
   let result;transaction(()=>{const current=scope(owner,expected,valid,overview);
     const space=relation.spaceFor?relation.spaceFor(current,owner):current;
     if(!space)fail(409,'pair-changed','配对已变化');
     result=cb(space,current);});return result;
 };
 const deadline=()=>calendar().unlocksThrough;
 const unbool=r=>r?{...r,shared:!!r.shared}:null;
 const peer=owner=>get('SELECT CASE WHEN a=? THEN b ELSE a END AS peer FROM pairs WHERE a=? OR b=?',owner,owner,owner)?.peer;
 const diaryRows=(pair,owner,partner)=>all(`SELECT id,day,title,version,shared FROM couple_space_entries_v1
   WHERE generation=? AND kind='diary' AND subject=? ${partner?'AND shared=1 AND day<=?':''}
   ORDER BY day DESC LIMIT 60`,pair,partner?peer(owner):owner,...(partner?[deadline()]:[])).map(unbool);
 const standardRows=(pair,kind,n)=>all(`SELECT id,day,title,version,mime FROM couple_space_entries_v1
   WHERE generation=? AND kind=? ORDER BY day DESC,id DESC LIMIT ?`,pair,kind,n);
 return {
   pairing:(owner,valid)=>relation.status(owner,valid),
   profile:relation.profile,action:relation.action,
   overview:(owner,expected,valid)=>work(owner,expected,valid,(pair,current)=>({pairId:current,today:today(),
     photos:standardRows(pair,'photo',24),anniversaries:standardRows(pair,'anniversary',120),
     diaries:diaryRows(pair,owner,false),partnerDiaries:diaryRows(pair,owner,true)}),true),
   read:(owner,expected,valid,kind,id)=>work(owner,expected,valid,pair=>{
     if(kind==='photo'){
       const r=get("SELECT mime,payload FROM couple_space_entries_v1 WHERE generation=? AND kind='photo' AND subject='' AND id=?",pair,id);
       // The full web album also accepts GIF and up to 6 MiB. The personal upload
       // endpoint keeps its existing stricter input limits.
       return r?.payload&&(MIME.has(r.mime)||r.mime==='image/gif')&&r.payload.byteLength<=6*1024*1024?{mime:r.mime,body:Buffer.from(r.payload)}:null;
     }
     if(kind==='anniversary')return get("SELECT id,day,title,note,version FROM couple_space_entries_v1 WHERE generation=? AND kind='anniversary' AND subject='' AND id=?",pair,id);
     const partner=kind==='partner-diary';
     return unbool(get(`SELECT id,day,title,note,version,shared FROM couple_space_entries_v1 WHERE generation=?
       AND kind='diary' AND id=? AND subject=? ${partner?'AND shared=1 AND day<=?':''}`,
       pair,id,partner?peer(owner):owner,...(partner?[deadline()]:[])));
   }),
   share:(owner,expectedPair,valid,r)=>work(owner,expectedPair,valid,pair=>{
     if(!run(`UPDATE couple_space_entries_v1 SET shared=?,version=?
       WHERE generation=? AND kind='diary' AND subject=? AND id=? AND version=?`,
       +r.shared,randomUUID(),pair,owner,r.day,r.expected).changes)fail(409,'personal-space-conflict','日记已变化，请刷新');
     return {ok:true,id:r.day};
   }),
   save:(owner,expectedPair,valid,kind,r,expected,cap)=>work(owner,expectedPair,valid,pair=>{
     const subject=kind==='diary'?owner:'';
     if(kind==='diary'&&r.day!==today())fail(409,'personal-space-conflict','日期已变化，不能修改历史日记');
     const current=get('SELECT version,shared FROM couple_space_entries_v1 WHERE generation=? AND kind=? AND subject=? AND id=?',pair,kind,subject,r.id);
     if(current?current.version!==expected:expected!==null)fail(409,'personal-space-conflict','记录已更新，请刷新后再编辑');
     if(!current&&get('SELECT count(*) AS n FROM couple_space_entries_v1 WHERE generation=? AND kind=? AND subject=?',pair,kind,subject).n>=cap)
       fail(422,'personal-space-full','这个栏目已达到存储上限');
     const version=randomUUID(),shared=kind==='diary'?(r.shared===undefined?(current?.shared||0):Number(r.shared)):1;
     if(current){
       run('UPDATE couple_space_entries_v1 SET day=?,title=?,note=?,version=?,shared=? WHERE generation=? AND kind=? AND subject=? AND id=? AND version=?',
         r.day,r.title,r.note,version,shared,pair,kind,subject,r.id,expected);
     }else{
       run('INSERT INTO couple_space_entries_v1(generation,kind,subject,id,author,day,title,note,version,shared,mime,payload) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
         pair,kind,subject,r.id,owner,r.day,r.title,r.note,version,shared,r.mime||null,r.payload||null);
     }
     return {ok:true,id:r.id};
   }),
 };
}
function createApi({getStore,decodePhoto}){
 const error=(status,error,code='personal-space-invalid')=>[status,{error,code}];
 const missing=()=>error(404,'没有找到记录','personal-space-missing');
 // Older revocations can use a 32-digit random version; normal writes use UUIDs.
 const revision=x=>typeof x==='string'&&(ID.test(x)||/^[0-9a-f]{32}$/.test(x));
 return async ({path,method,headers={},body,bytes,owner,valid,enabled})=>{
   if(!enabled||!owner)return error(403,'情侣空间暂未开放','personal-space-off');
   if(typeof valid!=='function'||!valid())return error(401,'登录已失效，请重新登录','mini-session-required');
   const db=getStore(),pair=headers['x-pair-id'];
   try{
     if(method==='GET'){
       if(path==='pairing')return [200,db.pairing(owner,valid)];
       if(path==='overview')return [200,db.overview(owner,pair,valid)];
       const m=/^(photo|diary|partner-diary|anniversary)\/([^/]+)$/.exec(path);
       if(!m||((m[1]==='diary'||m[1]==='partner-diary')?!validDate(m[2]):!ID.test(m[2])))return missing();
       const r=db.read(owner,pair,valid,m[1],m[2]);
       return !r?missing():m[1]==='photo'?[200,r,'photo']:[200,{item:r,today:today()}];
     }
     if(method!=='POST')return missing();
     if(path==='photo'){
       const mime=headers['content-type'];
       if(!MIME.has(mime)||typeof bytes!=='function')return error(415,'请选择 JPG、PNG 或 WebP 图片');
       if(!pair)return error(403,'请先打开当前情侣空间','pair-required');
       const raw=await bytes();
       if(!valid())return error(401,'登录已失效','mini-session-required');
       if(!Buffer.isBuffer(raw)||raw.length>MAX_IMAGE)return error(413,'单张图片不超过 2 MiB');
       if(!decodePhoto(raw,mime))return error(400,'不支持的图片文件');
       return [200,db.save(owner,pair,valid,'photo',{id:randomUUID(),day:today(),title:'照片',note:'',mime,payload:raw},null,24)];
     }
     if(!['profile','pairing','diary','diary-share','anniversary'].includes(path))return missing();
     if(!/^application\/json(?:\s*;|$)/i.test(headers['content-type']||''))return error(415,'请求必须使用 JSON');
     const x=await body();
     if(!valid())return error(401,'登录已失效','mini-session-required');
     if(path==='profile'){
       if(!exact(x,['displayName','gender'])||!text(x.displayName,32)||!x.displayName.trim()||/[<>\p{Cc}\p{Cf}]/u.test(x.displayName)||
          ![null,'male','female'].includes(x.gender))return error(400,'请核对昵称与自主选择的性别');
       return [200,db.profile(owner,{displayName:x.displayName.trim(),gender:x.gender},valid)];
     }
     if(path==='pairing'){
       const target=['invite','accept','decline'].includes(x?.action);
       if(!(target||['cancel','unlink'].includes(x?.action))||!exact(x,target?['action','publicId','pairId']:['action','pairId'])||
          (x.action==='unlink'?!(typeof x.pairId==='string'&&x.pairId.length>0&&x.pairId.length<=128):x.pairId!==null))
          return error(400,'请核对邀请信息');
        if(target&&!(Number.isInteger(x.publicId)&&x.publicId>=100&&x.publicId<=999))
          return error(400,'请输入对方的三位 ID。','pair-id-invalid');
       return [200,db.action(owner,x,valid)];
     }
     if(path==='diary-share'){
       if(!exact(x,['day','expected','shared'])||!validDate(x.day)||!revision(x.expected)||typeof x.shared!=='boolean')return error(400,'请核对分享选项');
       return [200,db.share(owner,pair,valid,x)];
     }
     if(path==='diary'){
       if(!(exact(x,['day','text','expected'])||exact(x,['day','text','expected','shared'])&&typeof x.shared==='boolean')||
          x.day!==today()||!text(x.text,4000)||!x.text.trim()||!(x.expected===null||revision(x.expected)))return error(400,'只能保存今天的日记，正文 1–4000 字');
       return [200,db.save(owner,pair,valid,'diary',{id:x.day,day:x.day,title:'日记',note:x.text,shared:x.shared},x.expected,3660)];
     }
     if(!exact(x,['id','title','date','note','expected'])||!(x.id===null||typeof x.id==='string'&&ID.test(x.id))||
       (x.id===null?x.expected!==null:!revision(x.expected)))return error(400,'纪念日表单无效');
     const normalized=normalizeAnniversary({title:x.title,date:x.date,note:x.note});
     if(normalized.error)return error(400,normalized.error);
     const {title,date,note}=normalized.fields;
     return [200,db.save(owner,pair,valid,'anniversary',{id:x.id||randomUUID(),day:date,title,note},x.expected,120)];
   }catch(e){
     if(![400,401,403,404,409,422,429].includes(e?.status))throw e;
     return error(e.status,e.message,e.code||'pair-action-conflict');
   }
 };
}
module.exports={API,MAX_IMAGE,MAX_JSON,createStore,createApi,installRevocations};

