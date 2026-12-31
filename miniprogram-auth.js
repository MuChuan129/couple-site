'use strict';
// Standalone native authentication. No browser cookie is accepted on the native routes.
const crypto=require('node:crypto');
const {normalizeAnniversary}=require('./anniversary-fields');
const {normalizeProfileFields}=require('./profile-fields');
const {eligiblePhoto,SAFE_ID,MAX_PHOTO_BYTES,normalizePhotoName,supportedMime,heroDescriptor}=require('./miniprogram-media');
const {createQrBinding,WEB:QR_WEB,NATIVE:QR_NATIVE}=require('./miniprogram-qr-binding');
const {createQrImage}=require('./miniprogram-qr-provider');
const API='/api/miniprogram/';
const household=new Set([520,521]), codeShape=/^[a-zA-Z0-9_-]{6,128}$/;
const LOCAL_ORIGIN='http://localhost:3010',LOCAL_HOST='localhost:3010';
const MIN=60_000,PENDING_TTL=5*MIN,MAX_PENDING=256, ticketShape=/^[a-zA-Z0-9_-]{32}$/, tokenShape=/^[a-zA-Z0-9_-]{43}$/;
function readConfig(env=process.env){
 const {COUPLE_MINI_SCOPE:scope,COUPLE_MINI_APP_ID:appId,COUPLE_MINI_APP_SECRET:secret,COUPLE_MINI_BINDING_KEY_HEX:key,COUPLE_PUBLIC_ORIGIN:origin}=env;
 if(env.COUPLE_MINI_LOCAL_BRIDGE==='enabled'&&env.NODE_ENV!=='production'&&(!env.COUPLE_PORT||env.COUPLE_PORT==='3010')&&!origin&&!appId&&!secret&&!key)
  {const homeWrites=env.COUPLE_MINI_LOCAL_HOME_WRITES==='enabled';
  return {localBridge:true,appId:'local-bridge',key:crypto.randomBytes(32),origin:LOCAL_ORIGIN,host:LOCAL_HOST,
    dailyEnabled:true,homeEnabled:true,homeHeroEnabled:true,homeActivityEnabled:true,diaryEnabled:true,travelEnabled:true,profileEnabled:true,wheelEnabled:true,
    homeMoodEnabled:true,homeDanmakuEnabled:true,homeMoodWrites:homeWrites,homeDanmakuWrites:homeWrites,homeHeroWrites:homeWrites};
  }
 if(scope!=='existing-two-only'||!/^wx[0-9a-f]{16}$/.test(appId||'')||!/^[0-9a-f]{32}$/i.test(secret||'')||!/^[0-9a-f]{64}$/i.test(key||''))return null;
 let u;try{u=new URL(origin);}catch{return null;}
 if(u.protocol!=='https:'||u.origin!==origin)return null;
 const qrMode=env.COUPLE_MINI_QR_MODE,qrEnvVersion=env.COUPLE_MINI_QR_ENV_VERSION;
 const qr=env.COUPLE_MINI_QR_BINDING==='enabled'&&env.COUPLE_MINI_BINDING==='enabled'&&env.COUPLE_MINI_PENDING_ENTRY==='enabled'&&
  ['develop','trial','release'].includes(qrEnvVersion)&&(qrMode==='official'||qrMode==='internal'&&qrEnvVersion!=='release')?{qrMode,qrEnvVersion}:{};
 return {appId,secret,key:Buffer.from(key,'hex'),origin,host:u.host,...qr,dailyEnabled:env.COUPLE_MINI_DAILY==='enabled',dailyWrites:env.COUPLE_MINI_DAILY_WRITES==='enabled',bindingEnabled:env.COUPLE_MINI_BINDING==='enabled',pendingEntry:env.COUPLE_MINI_PENDING_ENTRY==='enabled',registrationEnabled:env.COUPLE_MINI_REGISTRATION==='enabled',webLogin:env.COUPLE_MINI_WEB_LOGIN==='enabled',avatarWrites:env.COUPLE_MINI_PROFILE_AVATAR_WRITES==='enabled',albumWrites:env.COUPLE_MINI_ALBUM_WRITES==='enabled',diaryNotes:env.COUPLE_MINI_DIARY_NOTES==='enabled',diaryEnabled:env.COUPLE_MINI_DIARY==='enabled',diaryWrites:env.COUPLE_MINI_DIARY_WRITES==='enabled',timelineWrites:env.COUPLE_MINI_TIMELINE_WRITES==='enabled',travelManage:env.COUPLE_MINI_TRAVEL_MANAGE==='enabled',travelEnabled:env.COUPLE_MINI_TRAVEL==='enabled',travelNoteWrites:env.COUPLE_MINI_TRAVEL_NOTE_WRITES==='enabled',profileEnabled:env.COUPLE_MINI_PROFILE==='enabled',profileWrites:env.COUPLE_MINI_PROFILE_WRITES==='enabled',wheelEnabled:env.COUPLE_MINI_WHEEL==='enabled',homeEnabled:env.COUPLE_MINI_HOME==='enabled',homeActivityEnabled:env.COUPLE_MINI_HOME_ACTIVITY==='enabled',homeHeroEnabled:env.COUPLE_MINI_HOME_HERO==='enabled',homeMoodEnabled:env.COUPLE_MINI_HOME_MOOD==='enabled',homeMoodWrites:env.COUPLE_MINI_HOME_MOOD_WRITES==='enabled',homeDanmakuEnabled:env.COUPLE_MINI_HOME_DANMAKU==='enabled',homeDanmakuWrites:env.COUPLE_MINI_HOME_DANMAKU_WRITES==='enabled',homeHeroWrites:env.COUPLE_MINI_HOME_HERO_WRITES==='enabled'};
}
function provider(cfg,fetcher=globalThis.fetch){
 return async code=>{
  const u=new URL('https://api.weixin.qq.com/sns/jscode2session');
  for(const [k,v]of Object.entries({appid:cfg.appId,secret:cfg.secret,js_code:code,grant_type:'authorization_code'}))u.searchParams.set(k,v);
  let value;try{
   const r=await fetcher(u,{method:'GET',redirect:'error',signal:AbortSignal.timeout(5000),cache:'no-store'});
   if(!r.ok)throw Error();value=await r.json();
  }catch{return {};}
  if(value?.errcode===40029||value?.errcode===40163)return {invalid:true};
  if((value?.errcode!==undefined&&value.errcode!==0)||typeof value?.openid!=='string'||!codeShape.test(value.openid))return {};
  return {openid:value.openid};
 };
}
function createStore(db,{localBridge=false}={}){
 if(!localBridge)db.exec('CREATE TABLE IF NOT EXISTS mini_identity_bindings (user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE, openid_digest TEXT NOT NULL UNIQUE, version TEXT NOT NULL)');
 const user=db.prepare('SELECT u.id, u.username, u.display_name AS displayName, u.active, p.code AS publicId FROM users u JOIN public_account_ids p ON p.owner=u.id AND p.retired=0 WHERE u.id = ?');
 const identity=localBridge?null:db.prepare('SELECT user_id AS userId, version FROM mini_identity_bindings WHERE openid_digest = ?');
 const bound=localBridge?null:db.prepare('SELECT version FROM mini_identity_bindings WHERE user_id = ?');
 const put=localBridge?null:db.prepare('INSERT OR IGNORE INTO mini_identity_bindings(user_id,openid_digest,version) VALUES(?,?,?)');
 const drop=localBridge?null:db.prepare('DELETE FROM mini_identity_bindings WHERE user_id = ?');
 const events=db.prepare('SELECT id,title,date,note FROM anniversaries ORDER BY date DESC,sort_order,rowid LIMIT 101');
 return {userById:id=>user.get(id),identity:d=>identity?.get(d),bound:id=>bound?.get(id),bind:(id,d,v)=>put?.run(id,d,v).changes===1,
   unbind:id=>drop?.run(id),anniversaries:()=>events.all(),
   anniversaryById:id=>db.prepare('SELECT id,title,date,note FROM anniversaries WHERE id=?').get(id),
   selfGender:id=>db.prepare('SELECT gender FROM users WHERE id=? AND active=1').get(id)?.gender,
   isCurrentAdmin:id=>!!db.prepare("SELECT 1 AS allowed FROM users WHERE id=? AND active=1 AND role='admin'").get(id),
   travelPairs:id=>db.prepare('SELECT id AS pair,CASE WHEN a=? THEN b ELSE a END AS peer FROM pairs WHERE a=? OR b=? LIMIT 2').all(id,id,id),
   diaryPeers:id=>db.prepare('SELECT CASE WHEN a=? THEN b ELSE a END AS id FROM pairs WHERE a=? OR b=? LIMIT 2').all(id,id,id).map(row=>row.id),
   photoById:id=>db.prepare('SELECT id,name,mime,created_at AS createdAt FROM photos WHERE id = ?').get(id),
   photoIndex:()=>db.prepare('SELECT id,name,mime,created_at AS createdAt FROM photos ORDER BY sort_order,rowid LIMIT 121').all()};
}
function createApi({config,openStore,exchange,qrImage,approveWebLogin,authEpoch=()=>0,registerAccount,registrationAccount,getPairAccess,personalSpaceEnabled,personalSpace,readAvatar,avatarInfo,writeAvatar,readPhoto,writePhoto,renamePhoto,diary,travelChecklist,wheelPlayer,readHome,nativePartner,nativeDaily,readHomeActivity,readHomeSharedActions,getHomeHero,writeHomeHero,nativeOwnMood,homeMessages,addAnniversary,updateAnniversary,updateProfile,webSession,webSessionStillValid,clock=Date.now,random=crypto.randomBytes}){
 const err=(status,error,code)=>[status,{error,code}];
 const denied=()=>err(403,'这个微信未绑定可用的家庭账号','mini-not-bound');
 const auth=()=>err(401,'登录已失效，请重新登录','mini-session-required');
 const limited=()=>err(429,'请求太频繁，请稍后再试','mini-rate-limit');
 if(!config)return async()=>err(503,'小程序暂未开放账号登录','mini-not-configured');
 const tickets=new Map(),candidates=new Map(),sessions=new Map(),exchanges=new Set();
 const pendingEntry=!config.localBridge&&config.pendingEntry===true;
 // Not business sessions or accounts. Store no raw OpenID, credentials, user IDs or tokens.
 const pendingProfiles=new Map(),pendingProofs=new Map();
 const pendingRequired=()=>err(409,'请重新验证当前微信后再继续','mini-pending-required');
 let registrationInFlight=0,registrationMinute=-1,registrationUses=0;
 const writeBudgets=new Map(),acceptedUploads=new Map(),diaryBudgets=new Map(),timelineBudgets=new Map(),recentAnniversaries=new Map(),profileBudgets=new Map(),travelBudgets=new Map(),moodBudgets=new Map();
 let store,lastWindow=-1,uses=0,uploading=0,heroUploading=false;
 const get=()=>store??=openStore({localBridge:config.localBridge===true}),resolve=config.localBridge?null:exchange||provider(config);
 const mac=(purpose,value)=>crypto.createHmac('sha256',config.key).update(purpose+'\0'+config.appId+'\0'+value).digest('hex');
 const nonce=n=>random(n).toString('base64url');
 // These two public IDs were reserved for the original accounts and cannot be reassigned.
 const active=id=>{const u=get().userById(id);return u?.active&&household.has(u.publicId)?u:null;};
 const dropPending=row=>{
  if(row&&pendingProfiles.get(row.digest)===row){
   pendingProfiles.delete(row.digest);pendingProofs.delete(row.proofKey);
  }
 };
 const pendingLive=row=>!!row&&row.expires>clock()&&pendingProfiles.get(row.digest)===row;
 const pendingSource=value=>{
  if(typeof value!=='string'||!tokenShape.test(value))return null;
  const key=mac('pending-intent',value),row=pendingProofs.get(key);
  return pendingLive(row)&&row.proofKey===key?{row,key}:null;
 };
 const sourceLive=(source,digest)=>!!source&&pendingLive(source.row)&&source.row.digest===digest&&source.row.proofKey===source.key;
 const prune=(t)=>{
  for(const m of [tickets,candidates,sessions])for(const [k,v]of m)if(v.expires<=t)m.delete(k);
  for(const row of pendingProfiles.values())if(row.expires<=t)dropPending(row);
 };
 const pendingResponse=(digest,binding,registration)=>{
  const now=clock();prune(now);
  let row=pendingProfiles.get(digest);
  if(row?.registering||!row&&pendingProfiles.size>=MAX_PENDING)return limited();
  if(!row)row={digest,expires:now+PENDING_TTL,registering:false};
  const pendingToken=nonce(32),key=mac('pending-intent',pendingToken);
  if(pendingProofs.has(key))return limited();
  if(row.proofKey)pendingProofs.delete(row.proofKey);
  row.proofKey=key;pendingProfiles.set(digest,row);pendingProofs.set(key,row);
  return [202,{pending:true,pendingToken,expiresAt:row.expires,binding,registration}];
 };
 const verifyCode=async code=>{
  const key=mac('code-in-flight',code);
  if(exchanges.size>=8||exchanges.has(key))return {busy:true};
  exchanges.add(key);
  try{return await resolve(code);}catch{return {};}finally{exchanges.delete(key);}
 };
 const remove=(m,id)=>{for(const [k,v]of m)if(v.userId===id)m.delete(k);};
 const usable=t=>t&&t.expires>clock()&&webSessionStillValid(t)&&active(t.userId)&&t.authEpoch===authEpoch(t.userId);
 const validJSON=h=>h['content-type']?.split(';',1)[0].trim().toLowerCase()==='application/json';
 const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const clearManual=id=>{remove(tickets,id);remove(candidates,id);};
 const qrMode=!config.localBridge&&config.bindingEnabled===true&&pendingEntry&&['develop','trial','release'].includes(config.qrEnvVersion)&&
   (config.qrMode==='official'||config.qrMode==='internal'&&config.qrEnvVersion!=='release')?config.qrMode:'off';
 const qr=qrMode==='off'?null:createQrBinding({mode:qrMode,clock,nonce,mac,random,usable,active,get,verifyCode,
   dropPendingFor:d=>dropPending(pendingProfiles.get(d)),clearManual,makeImage:qrImage||createQrImage(config,{clock})});
 return async ({path,method,headers,body,bytes,request})=>{
  if(headers.host!==config.host)return err(403,'地址不匹配','mini-host');
  if(config.localBridge&&(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(request?.socket?.remoteAddress)||
      Object.keys(headers).some(x=>x==='forwarded'||x==='via'||x==='x-real-ip'||x.startsWith('x-forwarded-'))))
    return err(403,'本机入口只接受此电脑直接访问','mini-local-only');
  const bindingEnabled=config.localBridge===true||config.bindingEnabled===true;
  const signupEnabled=!config.localBridge&&config.registrationEnabled===true&&typeof registerAccount==='function';
  if(path==='auth-options'&&method==='GET')return [200,{binding:!config.localBridge&&bindingEnabled,registration:signupEnabled,pending:pendingEntry,...(qr?{qrBinding:true,qrMode}:{})}];
  if(QR_WEB.has(path)||QR_NATIVE.has(path)){
   if(!qr||method!=='POST')return err(404,'没有这个小程序接口','mini-route');
   if(!validJSON(headers))return err(415,'请求必须使用 JSON','mini-json');
   if(QR_WEB.has(path)){
    if(headers.origin!==config.origin||(headers['sec-fetch-site']&&headers['sec-fetch-site']!=='same-origin'))return err(403,'不能跨站绑定账号','mini-origin');
    const web=webSession(request);if(!web||!active(web.userId))return denied();
    const x=await body();if(!webSessionStillValid(web)||!active(web.userId))return auth();
    return qr.handleWeb(path,web,x);
   }
   const x=await body();return qr.handleNative(path,x);
  }
  if(path==='register'&&method==='POST'){
   if(!signupEnabled)return err(404,'注册暂未开放','mini-route');
   if(!validJSON(headers))return err(415,'请求必须使用 JSON','mini-json');
   const minute=Math.floor(clock()/MIN);
   if(registrationMinute!==minute){registrationMinute=minute;registrationUses=0;}
   if(registrationInFlight>=2||registrationUses>=12)return limited();
   registrationInFlight++;registrationUses++;
   try{
    const x=await body();
    if(!record(x)||Object.keys(x).some(k=>!['code','username','password','displayName',...(pendingEntry?['pendingToken']:[])].includes(k))||typeof x.code!=='string'||!codeShape.test(x.code)||
       typeof x.username!=='string'||typeof x.password!=='string'||typeof x.displayName!=='string')
      return err(400,'请检查注册资料','mini-register-invalid');
    const source=pendingEntry?pendingSource(x.pendingToken):null;
    if(pendingEntry&&!source)return pendingRequired();
    const username=x.username.trim().toLowerCase(),displayName=x.displayName.trim(),password=x.password;
    if(!/^[a-z][a-z0-9_-]{3,31}$/.test(username)||['lyz','sqq','admin'].includes(username)||
       !displayName||displayName.length>60||/[\p{Cc}\p{Cf}]/u.test(displayName)||
       password.length<12||Buffer.byteLength(password)>128)
      return err(400,'登录名用 4–32 位字母、数字或横线；昵称 1–60 字，密码至少 12 位','mini-register-invalid');
    const identity=await verifyCode(x.code);
    if(identity?.busy)return limited();
    if(identity?.invalid)return auth();
    if(typeof identity?.openid!=='string'||!codeShape.test(identity.openid))return err(502,'微信登录服务暂不可用','mini-provider');
    const digest=mac('openid',identity.openid);
    if(pendingEntry&&!sourceLive(source,digest))return pendingRequired();
    if(source?.row.registering)return limited();
    if(get().identity(digest))return err(409,'该微信或登录名已被使用，不会合并账号','mini-register-conflict');
    const valid=()=>!pendingEntry||sourceLive(source,digest);
    if(source)source.row.registering=true;
    try{
     const created=await registerAccount({username,displayName,password},digest,nonce(24),valid);
     if(!created){
      if(!valid())return pendingRequired();
      return err(409,'该微信或登录名已被使用，不会合并账号','mini-register-conflict');
     }
     dropPending(source?.row);
     return [201,{ok:true}];
    }finally{if(source)source.row.registering=false;}
   }finally{registrationInFlight--;}
  }
  if((path==='link'||path==='link-status')&&method==='GET'){
   const web=webSession(request);
   if(!web||!active(web.userId))return denied();
   if(path==='link-status'&&config.localBridge)return err(404,'本机入口不绑定微信','mini-route');
   const bound=!config.localBridge&&Boolean(get().bound(web.userId));
   if(!bindingEnabled&&!bound)return err(404,'微信绑定入口暂未开放','mini-route');
   return [200,{bound,bindingEnabled,...(qr?{qrBinding:true,qrMode}:{})}];
  }
  if((path==='web-bind'||path==='web-unbind'||path==='web-confirm-bind')&&method==='POST'){
   if(headers.origin!==config.origin||(headers['sec-fetch-site']&&headers['sec-fetch-site']!=='same-origin'))return err(403,'不能跨站绑定账号','mini-origin');
   if(!validJSON(headers))return err(415,'请求必须使用 JSON','mini-json');
   const web=webSession(request);
   if(!web||!active(web.userId))return denied();
   if(path!=='web-unbind'&&!bindingEnabled)return err(404,'微信绑定入口暂未开放','mini-route');
   const x=await body();if(!record(x))return err(400,'请求格式不正确','mini-request');
   if(!webSessionStillValid(web)||!active(web.userId))return auth();
   const t=clock();prune(t);
   if(path==='web-confirm-bind'){
    if(config.localBridge||Object.keys(x).length!==2||typeof x.ticket!=='string'||!ticketShape.test(x.ticket)||
       typeof x.proof!=='string'||!/^[A-Za-z0-9_-]{12}$/.test(x.proof))return err(400,'请求格式不正确','mini-request');
    const key=mac('ticket',x.ticket), candidate=candidates.get(key);
    if(!candidate||candidate.sid!==web.sid||candidate.userId!==web.userId||!usable(candidate))return denied();
    if(pendingEntry&&(!pendingLive(candidate.pendingRow)||candidate.pendingRow.digest!==candidate.digest))return pendingRequired();
    if(!crypto.timingSafeEqual(Buffer.from(candidate.proof,'hex'),Buffer.from(mac('bind-confirm',x.proof),'hex'))){
     if(--candidate.attempts===0)candidates.delete(key);
     return err(403,'确认码不正确或已过期','mini-bind-proof');
    }
    candidates.delete(key);
    if(!get().bind(web.userId,candidate.digest,nonce(24)))return err(409,'绑定冲突，账号没有更改','mini-bind-conflict');
    qr?.invalidateOwner(web.userId);dropPending(candidate.pendingRow);
    return [200,{ok:true}];
   }
   if(Object.keys(x).length)return err(400,'请求格式不正确','mini-request');
   clearManual(web.userId);qr?.invalidateOwner(web.userId);
   if(path==='web-unbind'){
    if(config.localBridge)return err(404,'本机登录不绑定微信','mini-route');
    get().unbind(web.userId);remove(sessions,web.userId);return [200,{ok:true}];
   }
   if(!config.localBridge&&get().bound(web.userId))return err(409,'请先解绑当前微信','mini-already-bound');
   const ttl=config.localBridge?MIN:5*MIN,ticket=nonce(24);tickets.set(mac('ticket',ticket),{...web,authEpoch:authEpoch(web.userId),expires:t+ttl});
   return [201,{ticket,expiresAt:t+ttl}];
  }
  if(path==='login'&&method==='POST'){
   if(!validJSON(headers))return err(415,'请求必须使用 JSON','mini-json');
   const t=clock(),window=Math.floor(t/MIN);prune(t);
   if(lastWindow!==window){lastWindow=window;uses=0;}
   if(uses>=60||exchanges.size>=8)return limited();
   uses++;
   const x=await body();
   if(config.localBridge){
    if(!record(x)||Object.keys(x).length!==1||typeof x.ticket!=='string'||!ticketShape.test(x.ticket))
      return err(400,'请输入本机网页生成的一次性登录码','mini-request');
    const lookup=mac('ticket',x.ticket),web=tickets.get(lookup);
    if(!usable(web))return denied();
    tickets.delete(lookup);
    const token=nonce(32),expiresAt=clock()+10*MIN;
    remove(sessions,web.userId);sessions.set(mac('session',token),{userId:web.userId,web,expires:expiresAt});
    return [200,{token,expiresAt}];
   }
   if(!record(x)||Object.keys(x).some(k=>k!=='code'&&k!=='ticket'&&!(pendingEntry&&k==='pendingToken'))||
      typeof x.code!=='string'||!codeShape.test(x.code)||
      (Object.hasOwn(x,'ticket')&&(typeof x.ticket!=='string'||!ticketShape.test(x.ticket)))||
      (Object.hasOwn(x,'pendingToken')&&!Object.hasOwn(x,'ticket')))return err(400,'请求格式不正确','mini-request');
   if(x.ticket&&!bindingEnabled)return err(404,'微信绑定入口暂未开放','mini-route');
   const source=pendingEntry&&x.ticket?pendingSource(x.pendingToken):null;
   if(pendingEntry&&x.ticket&&!source)return pendingRequired();
   const ticketKey=x.ticket?mac('ticket',x.ticket):null, ticket=ticketKey?tickets.get(ticketKey):null;
   if(ticketKey&&!usable(ticket))return denied();
   const identity=await verifyCode(x.code);
   if(identity?.busy)return limited();
   if(identity?.invalid)return auth();
   if(typeof identity?.openid!=='string'||!codeShape.test(identity.openid))return err(502,'微信登录服务暂不可用','mini-provider');
   const digest=mac('openid',identity.openid),binding=get().identity(digest);
   if(ticketKey){
    if(pendingEntry&&!sourceLive(source,digest))return pendingRequired();
    if(source?.row.registering)return limited();
    if(tickets.get(ticketKey)!==ticket||!usable(ticket))return denied();
    tickets.delete(ticketKey);
    if(binding||get().bound(ticket.userId))return err(409,'绑定冲突，账号没有更改','mini-bind-conflict');
    const confirmationCode=nonce(9),pendingRow=source?.row;
    const expires=pendingRow?Math.min(ticket.expires,pendingRow.expires):ticket.expires;
    candidates.set(ticketKey,{...ticket,expires,digest,pendingRow,proof:mac('bind-confirm',confirmationCode),attempts:5});
    return [202,{confirmationCode}];
   }
   if(!binding)return pendingEntry?pendingResponse(digest,bindingEnabled,signupEnabled):denied();
   // A disabled or otherwise ineligible bound account must never become a new identity.
   dropPending(pendingProfiles.get(digest));
   const ordinary=active(binding.userId),registered=!ordinary&&registrationAccount?.(binding.userId);
   if(!ordinary&&!registered)return denied();
   const token=nonce(32),expiresAt=clock()+30*MIN;
   remove(sessions,binding.userId);
   sessions.set(mac('session',token),{...binding,digest,registered:!!registered,authEpoch:authEpoch(binding.userId),expires:expiresAt});
   return [200,{token,expiresAt}];
  }
  const personalRoute=path.startsWith('personal/')&&['GET','POST'].includes(method);
  const webApproval=path==='approve-web-login'&&method==='POST'&&config.webLogin===true&&!config.localBridge&&typeof approveWebLogin==='function';
  const photoId=path.startsWith('album/image/')?path.slice('album/image/'.length):null;
  const renameId=path.startsWith('album/rename/')?path.slice('album/rename/'.length):null;
  const isAlbumWrite=method==='POST'&&(path==='album/upload'||(renameId&&SAFE_ID.test(renameId)));
  const diaryCalendar=method==='GET'?/^diary\/calendar(?:\/(\d{4}-\d{2}))?$/.exec(path):null;
  const diaryEntry=method==='GET'?/^diary\/entry\/(own|partner)\/(\d{4}-\d{2}-\d{2})$/.exec(path):null;
  const diarySave=method==='POST'&&path==='diary/save';
  const timelineId=method==='POST'&&path.startsWith('anniversaries/edit/')?path.slice('anniversaries/edit/'.length):null;
  const timelineAdd=method==='POST'&&path==='anniversaries/add';
  const timelineWrite=timelineAdd||!!(timelineId&&SAFE_ID.test(timelineId));
  const noteAction=method==='POST'&&['diary/comment','diary/annotation','diary/reaction'].includes(path);
  const travelRead=method==='GET'&&path==='travel-checklist';
  const manageTravel=method==='POST'&&path==='travel-checklist/manage';
  const travelWrite=method==='POST'&&path==='travel-checklist/note';
  const profileRead=method==='GET'&&path==='profile';
  const profileWrite=method==='POST'&&path==='profile/save';
  const avatarRead=method==='GET'&&path==='profile/avatar';
  const avatarWrite=method==='POST'&&path==='profile/avatar';
  const wheelRead=method==='GET'&&path==='couple-wheel';
  const signal=method==='POST'&&path==='daily/signal';
  const daily=['daily/period','daily/presence','daily/people','daily/avatar'].includes(path)&&(method==='GET'||(method==='POST'&&!['daily/people','daily/avatar'].includes(path)));
  const homeRead=method==='GET'&&path==='home';
  const homeHero=method==='GET'&&path==='home/hero';
  const heroPermission=method==='GET'&&path==='home/hero/permission';
  const heroWrite=method==='POST'&&path==='home/hero/upload';
  const moodRead=method==='GET'&&path==='home/mood';
  const moodWrite=method==='POST'&&path==='home/mood/save';
  const danmakuRead=method==='GET'&&path==='home/danmaku';
  const danmakuWrite=method==='POST'&&path==='home/danmaku/send';
  const homeActivity=method==='GET'&&path==='home/activity';
  const historyMatch=method==='GET'?/^home\/activity\/history(?:\/([2-9]|[1-9][0-9]))?$/.exec(path):null;
  const activityHistory=historyMatch?Number(historyMatch[1]||1):0;
  if(!((method==='GET'&&(['me','anniversaries','album'].includes(path)||photoId&&SAFE_ID.test(photoId)))||(method==='POST'&&path==='logout')||isAlbumWrite||noteAction||diaryCalendar||diaryEntry||diarySave||timelineWrite||manageTravel||travelRead||travelWrite||profileRead||profileWrite||avatarRead||avatarWrite||wheelRead||signal||daily||homeRead||homeHero||homeActivity||activityHistory||heroPermission||heroWrite||moodRead||moodWrite||danmakuRead||danmakuWrite||webApproval||personalRoute))return err(404,'没有这个小程序接口','mini-route');
  prune(clock());
  const h=headers.authorization, raw=typeof h==='string'&&h.startsWith('Bearer ')?h.slice(7):'';
  if(!tokenShape.test(raw))return auth();
  const k=mac('session',raw),slot=sessions.get(k);
  if(!slot)return auth();
  const validBinding=()=>{
   if(slot.authEpoch!==undefined&&slot.authEpoch!==authEpoch(slot.userId))return false;
   if(config.localBridge)return Boolean(slot.web&&webSessionStillValid(slot.web)&&slot.web.authEpoch===authEpoch(slot.userId));
   const binding=get().identity(slot.digest);
   return binding?.userId===slot.userId&&binding.version===slot.version;
  };
  const u=slot.registered?registrationAccount?.(slot.userId):active(slot.userId);
  if(!u||!validBinding()){sessions.delete(k);return auth();}
  if(path==='logout'){sessions.delete(k);return [200,{ok:true}];}
  const pairAccess=getPairAccess?.(slot.userId)??{paired:false,pairId:null,kind:'locked'};
  const legacy=!slot.registered&&pairAccess.kind==='legacy'&&pairAccess.paired===true&&typeof pairAccess.pairId==='string';
  // The target is always the bearer subject; accepting a registration never unlocks
  // profile/save or arbitrary user/partner avatar lookups in the legacy namespace.
  const ownAvatarRead=!config.localBridge&&config.profileEnabled===true&&typeof avatarInfo==='function'&&typeof readAvatar==='function'&&(!slot.registered||personalSpaceEnabled===true);
  const ownAvatarWrite=ownAvatarRead&&config.avatarWrites===true&&typeof writeAvatar==='function';
  const ownProfile=(!slot.registered&&(profileRead||profileWrite||avatarRead||avatarWrite))||
    (slot.registered&&ownAvatarRead&&(avatarRead||avatarWrite&&ownAvatarWrite));
  const identityLive=()=>sessions.get(k)===slot&&slot.expires>clock()&&
    Boolean(slot.registered?registrationAccount?.(slot.userId):active(slot.userId))&&validBinding();
  if(path==='me')return [200,{pairAccess,accountOnly:!legacy,personalSpace:personalSpaceEnabled===true,
    ownAvatar:{read:ownAvatarRead,write:ownAvatarWrite,mime:ownAvatarRead?(avatarInfo(slot.userId)?.mime??null):null},
    legacyAccount:!slot.registered,allowOwnProfile:!slot.registered&&config.profileEnabled===true,
    username:u.username,displayName:u.displayName,...(!slot.registered&&!config.localBridge&&config.webLogin&&approveWebLogin?{webLogin:true}:{})}];
  if(personalRoute){
   if(legacy||config.localBridge||personalSpaceEnabled!==true||typeof personalSpace!=='function')
    return err(404,'没有这个小程序入口','mini-route');
   return personalSpace({path:path.slice(9),method,headers,body,bytes,owner:slot.userId,enabled:true,valid:identityLive});
  }
  if(!legacy&&!ownProfile&&!(webApproval&&!slot.registered)){
   return pairAccess.kind==='shared'?err(403,'请从你们的情侣空间打开此功能','couple-scope-required'):
    err(403,'请先邀请另一半，并等待对方接受','couple-pair-required');
  }
  const familyBusiness=!ownProfile&&!webApproval;
  if(familyBusiness&&(method!=='GET'||headers['x-pair-id']!==undefined)&&headers['x-pair-id']!==pairAccess.pairId)
    return err(409,'配对已变化，请重新打开当前页面','couple-pair-changed');
  // Keep the original request's relation across all awaited body/file IO.
  const live=()=>{
   if(!identityLive())return false;
   if(!familyBusiness)return true;
   const fresh=getPairAccess?.(slot.userId);
   return legacy&&fresh?.kind==='legacy'&&fresh.paired===true&&fresh.pairId===pairAccess.pairId;
  };
  if(signal){
   if(config.localBridge||!config.dailyEnabled||!config.dailyWrites||typeof nativeDaily!=='function')
    return err(403,'互动尚未开放','mini-daily-disabled');
   if(!validJSON(headers))return err(415,'请用 JSON 提交','mini-json');
   const value=await body();
   if(!live())return auth();
   if(!record(value)||!['pulse','poke','takePoke'].includes(value.action))return err(400,'操作无效','mini-daily-invalid');
   const {action,id,visible,section}=value;
   const change={action,id,pair:pairAccess.pairId};
   if(action==='pulse'){
    if(!config.homeActivityEnabled)return err(403,'站内活动尚未开放','mini-daily-disabled');
    slot.nativeTab??=crypto.randomUUID();
    change.activity={tab:slot.nativeTab,visible,section};
   }
   try{
    const s=nativeDaily(slot.userId,change,'',slot);
    return [200,{mutual:!!s.mutual,detail:!!s.activityMutual,incoming:s.poke?.incoming||null,received:!!s.receivedPoke}];
   }catch(e){
    if(![400,403,404,409,429].includes(e?.status))throw e;
    return err(e.status,e.message,'mini-daily-invalid');
   }
  }
  if(daily){
   const view=path.slice(6),people=view==='people'||view==='avatar';
   if(!(people?config.homeEnabled:config.dailyEnabled)||typeof nativeDaily!=='function')
    return err(403,'此功能尚未开放','mini-daily-disabled');
   const writable=!config.localBridge&&config.dailyWrites===true;
   let change;
   if(method==='POST'){
    if(!writable)return err(403,'当前仅可查看','mini-daily-readonly');
    if(!validJSON(headers))return err(415,'请用 JSON 提交','mini-json');
    const value=await body();
    if(!live())return auth();
    const allowed=view==='period'?['period','removePeriod','share']:['presence','activityConsent'];
    if(!record(value)||!allowed.includes(value.action))return err(400,'操作无效','mini-daily-invalid');
    const {action,id,start,end,note,on}=value;
    change={action,id,start,end,note,on,pair:pairAccess.pairId};
   }
   try{
    const s=nativeDaily(slot.userId,change,view);
    if(!live()||s.pair!==pairAccess.pairId)return auth();
    if(people){
     const peer=s.partner?.active&&nativePartner?.(slot.userId);
     const canRead=config.profileEnabled&&!config.localBridge&&typeof readAvatar==='function';
     const descriptor=canRead&&peer?avatarInfo?.(peer.id):null;
     if(view==='avatar'){
      if(!descriptor)return err(404,'未设置头像','mini-profile-avatar-missing');
      const file=await readAvatar(descriptor);
      if(!live()||nativePartner(slot.userId)?.id!==peer.id)return auth();
      if(file?.busy)return limited();
      if(!file||avatarInfo(peer.id)?.id!==descriptor.id)return err(404,'头像已更新','mini-profile-avatar-missing');
      return [200,file,'photo'];
     }
     return [200,{partner:s.partner?.name||'',mood:config.homeMoodEnabled&&s.partner?s.partnerMood:null,
      ...(writable&&config.dailyEnabled?{canPoke:!!s.partner,incoming:s.poke?.incoming||null,
       track:!!(config.homeActivityEnabled&&s.mutual),detail:!!s.activityMutual}:{}),
      ...(canRead?{selfMime:avatarInfo?.(slot.userId)?.mime||null,peerMime:descriptor?.mime||null}:{}),serverNow:s.serverNow}];
    }
    if(view==='period')return [200,{writable,access:s.periodAccess,sharing:s.sharing,
     records:s.periodAccess==='write'?s.periods:s.periodAccess==='read'?s.shared:null,serverNow:s.serverNow}];
    return [200,{writable,track:!!(config.homeActivityEnabled&&s.mutual),enabled:s.enabled,otherEnabled:s.otherEnabled,mutual:s.mutual,
     activityEnabled:s.activityEnabled,otherActivityEnabled:s.otherActivityEnabled,activityMutual:s.activityMutual}];
   }catch(e){
    if(![400,403,404,409].includes(e?.status))throw e;
    return err(e.status,e.message,'mini-daily-invalid');
   }
  }
  if(webApproval){
   if(!validJSON(headers))return err(415,'请求必须使用 JSON','mini-json');
   const x=await body();
   if(!live())return auth();
   if(!record(x)||Object.keys(x).length!==1||typeof x.code!=='string'||!/^[A-Za-z0-9_-]{22}$/.test(x.code))
    return err(400,'请输入自己浏览器里显示的网页码','mini-web-login-invalid');
   const minute=Math.floor(clock()/MIN);
   if(slot.approveMinute!==minute){slot.approveMinute=minute;slot.approveCount=0;}
   if(++slot.approveCount>8)return limited();
   const proof=approveWebLogin(x.code,{userId:slot.userId,valid:live});
   return proof?[200,{proof}]:err(409,'网页码已使用、过期或不正确','mini-web-login-invalid');
  }
  if(noteAction||diaryCalendar||diaryEntry||diarySave){
   if(!config.diaryEnabled||!diary)return err(403,'小程序日记尚未开放','mini-diary-disabled');
   const peerAllowed=id=>id!==slot.userId&&Boolean(active(id));
   const canWrite=()=>{
    if(noteAction?(!config.diaryNotes||config.localBridge):config.diaryWrites!==true)return false;
    const peers=get().diaryPeers(slot.userId);
    return peers.length===1&&peerAllowed(peers[0]);
   };
   try {
    if(diaryCalendar)return [200,{...diary.calendar(slot.userId,diaryCalendar[1],peerAllowed),writable:canWrite()}];
    if(diaryEntry){
     const view=diary.entry(slot.userId,diaryEntry[2],diaryEntry[1],peerAllowed);
     return [200,{...view,...(config.diaryNotes&&!config.localBridge&&view.entry?.interactionsOpen&&view.entry.shared?{allowNotes:true}:{}),entry:view.entry?{...view.entry,editable:view.entry.editable&&canWrite()}:null}];
    }
    if(!canWrite())return err(403,'小程序日记暂时只读','mini-diary-readonly');
    if(!validJSON(headers))return err(415,'请用 JSON 提交日记','mini-json');
    const window=Math.floor(clock()/MIN);
    let budget=diaryBudgets.get(slot.userId);
    if(!budget||budget.window!==window){budget={window,count:0};diaryBudgets.set(slot.userId,budget);}
    if(budget.count>=10)return limited();
    budget.count++;
    const x=await body();
    if(!live())return auth();
    if(!canWrite())return err(403,'小程序日记暂时只读','mini-diary-readonly');
    if(noteAction){
     if(!record(x))return err(400,'留言格式无效','mini-diary-invalid');
     if(path==='diary/reaction')diary.react(slot.userId,x);
     else diary.addNote(slot.userId,path==='diary/comment'?'comment':'annotation',x);
     return [200,{ok:true}];
    }
    if(!record(x)||Object.keys(x).length!==2||!Object.hasOwn(x,'date')||!Object.hasOwn(x,'text'))return err(400,'只可保存自己的当天日记','mini-diary-invalid');
    return [200,diary.save(slot.userId,x)];
   }catch(error){
    if(![400,403,404,409,423].includes(error?.status))throw error;
    return err(error.status,error.message,error.status===409?'mini-diary-history':'mini-diary-invalid');
   }
  }
  if(avatarRead||avatarWrite){
   if(!config.profileEnabled||config.localBridge)return err(403,'小程序头像暂未开放','mini-profile-disabled');
   if(avatarRead){
    const descriptor=avatarInfo?.(slot.userId);
    if(!descriptor||typeof readAvatar!=='function')return err(404,'未设置头像','mini-profile-avatar-missing');
    const file=await readAvatar(descriptor);
    if(!live())return auth();
    if(file?.busy)return limited();
    if(!file||avatarInfo(slot.userId)?.id!==descriptor.id)return err(404,'没有可用的头像','mini-profile-avatar-missing');
    return [200,file,'photo'];
   }
   if(!config.avatarWrites||typeof writeAvatar!=='function')return err(403,'小程序头像暂为只读','mini-profile-readonly');
   const mime=headers['content-type'];
   if(!supportedMime(mime)||typeof bytes!=='function')return err(415,'请选择 JPG、PNG、WebP 或 GIF 图片','mini-profile-avatar-format');
   if(slot.avatarUploading)return limited();
   const now=clock();if(slot.avatarNext>now)return limited();
   slot.avatarNext=now+3000;slot.avatarUploading=true;
   try{
    const value=await bytes();
    if(!live())return auth();
    if(!Buffer.isBuffer(value)||value.length>MAX_PHOTO_BYTES||!writeAvatar(slot.userId,value,mime))
     return err(400,'头像格式或内容不正确','mini-profile-avatar-format');
    return [200,{ok:true}];
   }finally{slot.avatarUploading=false;}
  }
  if(profileRead||profileWrite){
   if(!config.profileEnabled)return err(403,'小程序个人资料尚未开放','mini-profile-disabled');
   const writable=config.profileWrites===true&&typeof updateProfile==='function';
   const genderValue=value=>['male','female'].includes(value)?value:null;
   const view=(row,pair)=>({displayName:row.displayName,publicId:row.publicId,gender:genderValue(row.gender),writable,genderEditable:writable&&!pair,...(
     config.localBridge||typeof avatarInfo!=='function'?{}:{wechatBound:true,...(typeof avatarInfo==='function'?{
       avatarMime:avatarInfo(slot.userId)?.mime||null,avatarWritable:config.avatarWrites===true&&typeof writeAvatar==='function'
     }:{})})});
   if(profileRead)return [200,view({...u,gender:get().selfGender(slot.userId)},get().travelPairs(slot.userId).length!==0)];
   if(!writable)return err(403,'小程序个人资料暂为只读','mini-profile-readonly');
   if(!validJSON(headers))return err(415,'请用 JSON 提交个人资料','mini-json');
   const window=Math.floor(clock()/MIN);
   let budget=profileBudgets.get(slot.userId);
   if(!budget||budget.window!==window){budget={window,count:0};profileBudgets.set(slot.userId,budget);}
   if(budget.count>=12)return limited();
   budget.count++;
   const x=await body();
   if(!live())return auth();
   if(!record(x)||!Object.keys(x).length||Object.keys(x).some(k=>k!=='displayName'&&k!=='gender'))
     return err(400,'只可修改本人昵称与性别','mini-profile-invalid');
   const parsed=normalizeProfileFields(x);
   if(parsed.error)return err(400,parsed.error,'mini-profile-invalid');
   try{
    const saved=updateProfile(slot.userId,parsed.fields,{username:u.username,publicId:u.publicId});
    return saved?[200,view(saved,saved.paired)]:auth();
   }catch(error){
    if(error?.status===409&&error.code==='mini-profile-gender-locked')return err(409,error.message,error.code);
    throw error;
   }
  }
  if(moodRead||moodWrite){
   if(config.homeMoodEnabled!==true||typeof nativeOwnMood!=='function')return err(403,'小程序心情暂未开放','mini-home-mood-disabled');
   const writable=config.homeMoodWrites===true;
   if(moodRead)return [200,{...nativeOwnMood(slot.userId),writable}];
   if(!writable)return err(403,'小程序心情暂为只读','mini-home-mood-readonly');
   if(!validJSON(headers))return err(415,'请用 JSON 保存心情','mini-json');
   const window=Math.floor(clock()/MIN);
   let budget=moodBudgets.get(slot.userId);
   if(!budget||budget.window!==window){budget={window,count:0};moodBudgets.set(slot.userId,budget);}
   if(budget.count>=20)return limited();
   budget.count++;
   const x=await body();
   if(!live())return auth();
   if(!record(x)||!Object.hasOwn(x,'value')||Object.keys(x).some(k=>k!=='value'&&k!=='customText')||
     (x.value===null?Object.keys(x).length!==1:typeof x.value!=='string')||
     (x.value==='custom'?typeof x.customText!=='string':Object.hasOwn(x,'customText')))
    return err(400,'只可修改本人的心情','mini-home-mood-invalid');
   try{return [200,{...nativeOwnMood(slot.userId,x),writable:true}];}
   catch(e){if(e.status===400)return err(400,e.message,'mini-home-mood-invalid');if(e.status===401)return auth();throw e;}
  }
  if(danmakuRead||danmakuWrite){
   if(config.homeDanmakuEnabled!==true||typeof homeMessages?.listNative!=='function')return err(403,'小程序弹幕暂未开放','mini-home-danmaku-disabled');
   const offered=config.homeDanmakuWrites===true&&typeof homeMessages.sendNative==='function';
   let x;
   if(danmakuWrite){
    if(!offered)return err(403,'小程序弹幕暂为只读','mini-home-danmaku-readonly');
    if(!validJSON(headers))return err(415,'请用 JSON 发送弹幕','mini-json');
    x=await body();
    if(!live())return auth();
    if(!record(x)||Object.keys(x).length!==1||typeof x.text!=='string')
      return err(400,'这里只能发送纯文字临时弹幕','mini-home-danmaku-invalid');
   }
   const mine=get().travelPairs(slot.userId),pair=mine.length===1?mine[0]:null;
   const peer=pair&&pair.peer!==slot.userId&&active(pair.peer)?get().travelPairs(pair.peer):[];
   const scope=peer.length===1&&peer[0].pair===pair?.pair&&peer[0].peer===slot.userId?pair:null;
   if(danmakuRead){
    const view=homeMessages.listNative(slot.userId,scope);
    return [200,{...view,writable:offered&&view.paired===true}];
   }
   if(!scope)return err(409,'与另一半建立关联后才能发送弹幕','mini-home-danmaku-pair');
   try{return [200,{...homeMessages.sendNative(slot.userId,scope,x.text),writable:true}];}
   catch(e){
    if([400,409,429].includes(e.status))return err(e.status,e.message,e.status===429?'mini-home-danmaku-rate':e.status===409?'mini-home-danmaku-pair':'mini-home-danmaku-invalid');
    throw e;
   }
  }
  if(heroPermission||heroWrite){
   const mayWrite=()=>config.homeEnabled===true&&config.homeHeroEnabled===true&&config.homeHeroWrites===true&&typeof writeHomeHero==='function'&&get().isCurrentAdmin?.(slot.userId)===true;
   if(heroPermission)return [200,{writable:mayWrite()}];
   if(!mayWrite())return err(403,'只有获准的站点管理员能更换首页背景','mini-home-hero-forbidden');
   const mime=headers['content-type'];
   if(!supportedMime(mime))return err(415,'请选择 JPG、PNG、WebP 或 GIF 图片','mini-photo-format');
   if(heroUploading||typeof bytes!=='function')return limited();
   let image;heroUploading=true;
   try{image=await bytes();}finally{heroUploading=false;}
   if(!live())return auth();
   if(!mayWrite())return err(403,'管理员权限已变化，未更换背景','mini-home-hero-forbidden');
   if(!Buffer.isBuffer(image)||image.length>MAX_PHOTO_BYTES)return err(413,'图片不能超过 6 MB','mini-photo-size');
   if(image.length<12||!writeHomeHero(image,mime))return err(400,'图片格式校验失败','mini-photo-format');
   return [200,{ok:true}];
  }
  if(homeActivity||activityHistory){
   if(config.homeActivityEnabled!==true)return err(403,'首页活动尚未开放','mini-home-activity-disabled');
   const now=clock(),cutoff=now-3*24*60*MIN;
   const mine=get().travelPairs(slot.userId);
   const pair=mine.length===1?mine[0]:null;
   const peer=pair&&pair.peer!==slot.userId&&active(pair.peer)?get().travelPairs(pair.peer):[];
   const scope=peer.length===1&&peer[0].pair===pair?.pair&&peer[0].peer===slot.userId?pair:null;
   const list=scope&&typeof readHomeActivity==='function'?readHomeActivity(slot.userId,scope,now,activityHistory):[];
   const allowed=['home','daily','album','timeline','play','profile'];
   const sessions=(Array.isArray(list)?list:[]).slice(0,activityHistory?61:2).flatMap(row=>{
    if(!row||!['self','partner'].includes(row.actor)||!Number.isSafeInteger(row.startedAt)||
       !Number.isSafeInteger(row.seenAt)||row.startedAt<cutoff||row.seenAt>now||row.startedAt>row.seenAt||row.seenAt<=cutoff||
       !Array.isArray(row.sections))return [];
    const seen=new Set();
    let activeMs=0;
    const sections=row.sections.slice(0,6).flatMap(x=>{
     if(!x||!allowed.includes(x.key)||seen.has(x.key)||!Number.isSafeInteger(x.ms)||x.ms<=0||activeMs+x.ms>row.seenAt-row.startedAt)return [];
     seen.add(x.key);activeMs+=x.ms;return [{key:x.key,ms:x.ms}];
    });
    return [{actor:row.actor,startedAt:row.startedAt,seenAt:row.seenAt,activeMs,sections}];
   }).sort((a,b)=>b.seenAt-a.seenAt);
   if(activityHistory)return [200,{sessions:sessions.slice(0,60),serverNow:now,hasMore:activityHistory<99&&sessions.length>60}];
   const sources=[];
   if(scope&&typeof readHomeSharedActions==='function')
    sources.push([readHomeSharedActions(cutoff,now),['photo-upload','anniversary-create']]);
   // This separate method has no access to peer metadata or diary content.
   if(config.diaryEnabled&&typeof diary?.recentOwnSaves==='function')
    sources.push([diary.recentOwnSaves(slot.userId,cutoff,now),['diary-save']]);
   const actions=sources.flatMap(([rows,kinds])=>(Array.isArray(rows)?rows:[]).slice(0,6).flatMap(row=>
    row&&kinds.includes(row.kind)&&Number.isSafeInteger(row.at)&&row.at>cutoff&&row.at<=now?[{kind:row.kind,at:row.at}]:[]))
    .sort((a,b)=>b.at-a.at).slice(0,6);
   return [200,{sessions,actions,serverNow:now}];
  }
  if(homeRead||homeHero){
   if(!config.homeEnabled||typeof readHome!=='function')return err(403,'小程序首页资料尚未开放','mini-home-disabled');
   const configured=config.homeHeroEnabled&&typeof getHomeHero==='function'?getHomeHero():null;
   const hero=heroDescriptor(configured);
   if(homeRead){
    const view=readHome();
    return [200,{title:view.title,relationshipStart:view.relationshipStart,serverNow:clock(),heroMime:hero?.mime??null}];
   }
   if(!hero||typeof readPhoto!=='function')return err(404,'没有已授权的首页背景','mini-home-hero-missing');
   const image=await readPhoto(hero);
   if(!live())return auth();
   if(getHomeHero()!==configured)return err(404,'首页背景已经更换','mini-home-hero-missing');
   if(image?.busy)return err(503,'图片暂时不可用','mini-photo-busy');
   if(!image)return err(404,'没有已授权的首页背景','mini-home-hero-missing');
   return [200,image,'photo'];
  }
  if(wheelRead){
   if(!config.wheelEnabled||typeof wheelPlayer!=='function')return err(403,'小程序转盘题库尚未开放','mini-wheel-disabled');
   const snapshot=wheelPlayer();
   if(!Array.isArray(snapshot?.themes)||snapshot.themes.length>4)
     return err(502,'转盘题库暂不可用','mini-wheel-invalid');
   const themes=[];
   const seen=new Set();
   for(const theme of snapshot.themes){
    if(!record(theme))return err(502,'转盘题库暂不可用','mini-wheel-invalid');
    const {id,name,enabled,slots}=theme;
    if(enabled!==true)continue;
    if(!['neon','castle','dream','mint'].includes(id)||seen.has(id)||typeof name!=='string'||
        !name.trim()||[...name].length>24||!Array.isArray(slots)||!slots.length||slots.length>24)
      return err(502,'转盘题库暂不可用','mini-wheel-invalid');
    seen.add(id);
    const entries=[];
    const slotIds=new Set();
    for(const slot of slots){
      if(!record(slot))return err(502,'转盘题库暂不可用','mini-wheel-invalid');
      const {id,fullText}=slot;
      if(typeof id!=='string'||!SAFE_ID.test(id)||slotIds.has(id)||typeof fullText!=='string'||!fullText.trim()||[...fullText].length>160)
        return err(502,'转盘题库暂不可用','mini-wheel-invalid');
      slotIds.add(id);entries.push({id,fullText});
    }
    themes.push({id,name,enabled:true,slots:entries});
   }
   return [200,{themes}];
  }
  if(travelRead||travelWrite||manageTravel){
   if(!config.travelEnabled||typeof travelChecklist?.readNative!=='function')
     return err(403,'小程序出行清单尚未开放','mini-travel-disabled');
   const manage=!config.localBridge&&config.travelManage===true&&typeof travelChecklist.mutate==='function';
   const writable=config.travelNoteWrites===true&&typeof travelChecklist.writeNativeOwnNote==='function';
   let fields;
   if(travelWrite||manageTravel){
    if(manageTravel?!manage:!writable)return err(403,'小程序出行清单暂为只读','mini-travel-readonly');
    if(!validJSON(headers))return err(415,'请用 JSON 提交本人备注','mini-json');
    const window=Math.floor(clock()/MIN);
    let budget=travelBudgets.get(slot.userId);
    if(!budget||budget.window!==window){budget={window,count:0};travelBudgets.set(slot.userId,budget);}
    if(budget.count>=30)return limited();
    budget.count++;
    fields=await body();
    if(!live())return auth();
    if(manageTravel){
     const actions=['createTrip','createFromPreset','copyTrip','renameTrip','setShared','createCategory','renameCategory','moveCategory','createItem','renameItem','moveItem'];
     if(!record(fields)||!actions.includes(fields.action)||Object.keys(fields).some(k=>!['action','name','tripId','structureVersion','categoryId','itemId','shared','direction'].includes(k)))
      return err(400,'清单操作无效','mini-travel-invalid');
    }else if(!record(fields)||Object.keys(fields).length!==4||Object.keys(fields).some(x=>!['tripId','itemId','text','noteEditTag'].includes(x))||
      typeof fields.tripId!=='string'||!SAFE_ID.test(fields.tripId)||typeof fields.itemId!=='string'||!SAFE_ID.test(fields.itemId)||
      typeof fields.text!=='string'||fields.text.length>4000||typeof fields.noteEditTag!=='string'||!tokenShape.test(fields.noteEditTag))
      return err(400,'只可提交当前清单的本人备注','mini-travel-note-invalid');
   }
   // Check the present household relation after consuming the request body.
   const mine=get().travelPairs(slot.userId);
   const pair=mine.length===1?mine[0]:null;
   const peer=pair&&pair.peer!==slot.userId&&active(pair.peer)?get().travelPairs(pair.peer):[];
   if(peer.length!==1||peer[0].pair!==pair?.pair||peer[0].peer!==slot.userId)
     return travelRead?[200,{paired:false,trips:[]}]:err(409,'配对状态已变化，请刷新清单','mini-travel-stale');
   const tag=writable?(trip,structureVersion,noteVersion)=>Buffer.from(mac('travel-note',JSON.stringify([k,slot.userId,pair.pair,pair.peer,trip,structureVersion,noteVersion])),'hex').toString('base64url'):null;
   if(travelRead)return [200,travelChecklist.readNative(slot.userId,pair,tag,manage)];
   try{
    if(manageTravel){
     const state=travelChecklist.mutate(slot.userId,{...fields,expectedUserId:slot.userId,pair:pair.pair});
     return [200,{selectedTripId:state.selectedTripId||fields.tripId}];
    }
    return [200,travelChecklist.writeNativeOwnNote(slot.userId,pair,fields,tag,manage)];
   }
   catch(e){
    if(e.status===401)return auth();
    if(manageTravel&&[400,403,404,409].includes(e.status))return err(e.status,e.message,'mini-travel-manage');
    if(e.status===409)return err(409,'清单或权限已变化，请刷新后重试','mini-travel-stale');
    if(e.status===404)return err(404,'当前清单或事项不可编辑','mini-travel-missing');
    if(e.status===400)return err(400,e.message,'mini-travel-note-invalid');
    throw e;
   }
  }
  const timelineWritable=config.timelineWrites===true&&typeof addAnniversary==='function'&&typeof updateAnniversary==='function';
  if(timelineWrite){
   if(!timelineWritable)return err(403,'小程序时间线暂为只读','mini-timeline-readonly');
   if(!validJSON(headers))return err(415,'请用 JSON 提交纪念日','mini-json');
   const time=clock(),window=Math.floor(time/MIN);
   let limit=timelineBudgets.get(slot.userId);
   if(!limit||limit.window!==window){limit={window,count:0};timelineBudgets.set(slot.userId,limit);}
   if(limit.count>=25)return limited();
   limit.count++;
   const bodyValue=await body();
   if(!live())return auth();
   const value=normalizeAnniversary(bodyValue);
   if(value.error)return err(400,value.error,'mini-timeline-invalid');
   if(timelineId){
     const result=updateAnniversary(timelineId,value.fields);
     return result?[200,result]:err(404,'该纪念日不存在或已删除','mini-timeline-missing');
   }
   const key=mac('anniversary-retry',slot.userId+'\0'+JSON.stringify(value.fields));
   for(const [digest,row]of recentAnniversaries)if(row.expires<=time)recentAnniversaries.delete(digest);
   const recent=recentAnniversaries.get(key),existing=recent&&get().anniversaryById(recent.id);
   if(existing)return [200,{id:existing.id,title:existing.title,date:existing.date,note:existing.note}];
   const saved=addAnniversary({id:crypto.randomUUID(),...value.fields},slot.userId);
   recentAnniversaries.set(key,{id:saved.id,expires:time+2*MIN});
   return [201,saved];
  }
  const writable=config.albumWrites===true&&typeof writePhoto==='function'&&typeof renamePhoto==='function';
  if(isAlbumWrite){
   if(!writable)return err(403,'小程序相册仍为只读','mini-album-readonly');
   const t=clock(),bucket=Math.floor(t/MIN);
   let limit=writeBudgets.get(slot.userId);
   if(!limit||limit.bucket!==bucket){limit={bucket,used:0};writeBudgets.set(slot.userId,limit);}
   if(limit.used>=30)return limited();
   limit.used++;
   if(renameId){
    if(!validJSON(headers))return err(415,'请求必须使用 JSON','mini-json');
    const x=await body();
    if(!live())return auth();
    if(!record(x)||Object.keys(x).length!==1||!Object.hasOwn(x,'name'))return err(400,'此次只可修改照片名称','mini-request');
    const name=normalizePhotoName(x.name);
    if(!name)return err(400,'照片名称只能使用 1–100 个可见字符','mini-photo-name');
    if(!eligiblePhoto(get().photoById(renameId)))return err(404,'照片不存在','mini-photo-missing');
    const saved=renamePhoto(renameId,name);
    return saved?[200,saved]:err(404,'照片不存在','mini-photo-missing');
   }
   const mime=headers['content-type'];
   if(!supportedMime(mime))return err(415,'请选择 JPG、PNG、WebP 或 GIF 图片','mini-photo-format');
   const encoded=headers['x-album-name'];
   let name='我们的照片';
   if(encoded!==undefined){
    if(typeof encoded!=='string'||encoded.length>2048)return err(400,'照片名称过长','mini-photo-name');
    try{name=normalizePhotoName(decodeURIComponent(encoded));}catch{name=null;}
    if(!name)return err(400,'照片名称只能使用 1–100 个可见字符','mini-photo-name');
   }
   if(uploading>=2||typeof bytes!=='function')return limited();
   let image;
   uploading++;
   try{image=await bytes();}finally{uploading--;}
   if(!live())return auth();
   if(!Buffer.isBuffer(image)||image.length>MAX_PHOTO_BYTES)return err(413,'单张图片不能超过 6 MB','mini-photo-size');
   const digest=crypto.createHash('sha256').update(slot.userId+'\0'+name+'\0'+mime+'\0').update(image).digest('hex');
   for(const [d,value]of acceptedUploads)if(value.expires<=t)acceptedUploads.delete(d);
   const previous=acceptedUploads.get(digest),existing=previous&&get().photoById(previous.id);
   if(eligiblePhoto(existing))return [200,existing];
   const saved=writePhoto({bytes:image,mime,name,createdAt:new Date(clock()).toISOString()},slot.userId);
   if(!saved)return err(400,'图片格式校验失败','mini-photo-format');
   acceptedUploads.set(digest,{id:saved.id,expires:t+2*MIN});
   return [201,saved];
  }
  if(path==='album'){
    const rows=get().photoIndex();
    return [200,{items:rows.slice(0,120).filter(eligiblePhoto).map(({id,name,mime,createdAt})=>({id,name,mime,createdAt})),hasMore:rows.length>120,writable}];
  }
  if(photoId){
    const absent=()=>err(404,'照片不可用','mini-photo-missing');
    const row=get().photoById(photoId);
    if(!eligiblePhoto(row)||typeof readPhoto!=='function')return absent();
    const photo=await readPhoto(row);
    // Recheck authorisation after disk IO, before returning any image bytes.
    if(!live())return auth();
    if(photo?.busy)return err(503,'相册繁忙，请稍后再试','mini-photo-busy');
    if(!photo||!get().photoById(photoId))return absent();
    return [200,photo,'photo'];
  }
  const rows=get().anniversaries();
  return [200,{items:rows.slice(0,100).map(({id,title,date,note})=>({id,title,date,note})),hasMore:rows.length>100,writable:timelineWritable}];
 };
}
module.exports={API,readConfig,provider,createStore,createApi};

