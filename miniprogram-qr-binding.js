'use strict';
const crypto=require('node:crypto');
const {SCENE,imageType}=require('./miniprogram-qr-provider');
const ID=/^[A-Za-z0-9_-]{22}$/, CLAIM=/^[A-Za-z0-9_-]{43}$/;
const WEB=new Set(['web-qr-issue','web-qr-status','web-qr-confirm','web-qr-cancel']);
const NATIVE=new Set(['qr-claim','qr-confirm-native','qr-status-native','qr-cancel-native']);
const TTL=5*60_000,KEEP=60_000,MAX_ROWS=48;
const TERMINAL=new Set(['completed','cancelled','expired']);
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
function createQrBinding({mode,clock,nonce,mac,random,usable,active,get,verifyCode,dropPendingFor,clearManual,makeImage}){
 const attempts=new Map(),scenes=new Map(),claims=new Map(),issueBudget=new Map();
 let minute=-1,issued=0,claimed=0,confirmed=0;
 const err=(status,code,error)=>[status,{code,error}];
 const invalid=()=>err(410,'mini-qr-invalid','二维码已失效，请重新生成。');
 const conflict=()=>err(409,'mini-qr-conflict','当前绑定请求无法继续，请重新生成。');
 const request=()=>err(400,'mini-qr-request','绑定请求格式不正确。');
 const limited=()=>err(429,'mini-rate-limit','请求太频繁，请稍后再试。');
 const providerError=()=>err(502,'mini-qr-provider','暂时无法生成小程序码，请重试或使用手动绑定。');
 const webKey=v=>mac('qr-web-attempt',v),sceneKey=v=>mac('qr-scene',v),claimKey=v=>mac('qr-claim',v);
 const reviewId=r=>r.claimKey&&r.state==='phone-confirmed'?Buffer.from(mac('qr-review',r.claimKey),'hex').subarray(0,16).toString('base64url'):null;
 function finish(row,state){
  if(TERMINAL.has(row.state))return;
  row.state=state;row.ready=false;row.claiming=false;row.confirming=false;row.digest=null;row.displayCode=null;
  scenes.delete(row.sceneKey);row.purgeAt=Math.max(row.expires,clock())+KEEP;
 }
 function refresh(row,now=clock()){
  if(!row||TERMINAL.has(row.state))return;
  if(row.expires<=now)finish(row,'expired');
  else if(!usable(row))finish(row,'cancelled');
 }
 function prune(){
  const t=clock();for(const row of attempts.values()){
   refresh(row,t);
   if(TERMINAL.has(row.state)&&row.purgeAt<=t){attempts.delete(row.attemptKey);scenes.delete(row.sceneKey);if(row.claimKey)claims.delete(row.claimKey);}
  }
  const m=Math.floor(t/60_000);
  if(m!==minute){minute=m;issued=claimed=confirmed=0;issueBudget.clear();}
 }
 function view(row,web=false){
  return {state:row.state,expiresAt:row.expires,displayCode:row.displayCode??null,...(web?{reviewId:reviewId(row)}:{})};
 }
 function invalidateOwner(userId,except=null){for(const r of attempts.values())if(r.userId===userId&&r!==except)finish(r,'cancelled');}
 function owner(row,web){return row&&row.sid===web.sid&&row.userId===web.userId&&row.authEpoch===web.authEpoch;}
 function byWeb(id,web){if(typeof id!=='string'||!ID.test(id))return null;const r=attempts.get(webKey(id));if(!owner(r,web))return null;refresh(r);return r;}
 function byClaim(token){
  if(typeof token!=='string'||!CLAIM.test(token))return null;
  const r=claims.get(claimKey(token));refresh(r);return r;
 }
 function pending(row){
  return row&&attempts.get(row.attemptKey)===row&&!TERMINAL.has(row.state)&&row.expires>clock()&&usable(row);
 }
 async function issue(web,x){
  if(!exact(x,[]))return request();
  if(!active(web.userId)||!usable({...web,expires:clock()+TTL}))return invalid();
  if(get().bound(web.userId))return conflict();
  const used=issueBudget.get(web.userId)||0;
  if(used>=3||issued>=10||attempts.size>=MAX_ROWS)return limited();
  issueBudget.set(web.userId,used+1);issued++;
  // Invalidate both protocols on a valid new request, before the provider await.
  clearManual(web.userId);invalidateOwner(web.userId);
  const attemptId=nonce(16),scene='b_'+nonce(16),aKey=webKey(attemptId),sKey=sceneKey(scene);
  if(!ID.test(attemptId)||!SCENE.test(scene)||attempts.has(aKey)||scenes.has(sKey))return limited();
  const row={...web,attemptKey:aKey,sceneKey:sKey,claimKey:null,state:'issued',ready:false,claiming:false,tries:0,confirming:false,confirmTries:0,
   digest:null,displayCode:null,expires:clock()+TTL};
  attempts.set(aKey,row);
  let image;try{image=await makeImage(scene);}catch{}
  refresh(row);
  if(!pending(row)||row.state!=='issued'||get().bound(row.userId)){finish(row,'cancelled');return invalid();}
  const mime=imageType(image?.body,mode==='internal');
  if(!mime||image.mime!==mime||scenes.has(sKey)||(mode==='official'&&mime==='image/gif')){finish(row,'cancelled');return providerError();}
  row.ready=true;scenes.set(sKey,row);
  return [201,{body:image.body,mime,attemptId,expiresAt:row.expires,mode},'qr-image'];
 }
 async function claim(x){
  if(!exact(x,['scene','code'])||typeof x.scene!=='string'||!SCENE.test(x.scene)||typeof x.code!=='string'||!/^[A-Za-z0-9_-]{6,128}$/.test(x.code))return request();
  if(claimed>=30)return limited();claimed++;
  const row=scenes.get(sceneKey(x.scene));refresh(row);
  if(!pending(row)||row.state!=='issued'||!row.ready)return invalid();
  if(row.claiming||row.tries>=4)return limited();
  row.claiming=true;row.tries++;
  let identity;try{identity=await verifyCode(x.code);}catch{}
  refresh(row);
  if(!pending(row)||row.state!=='issued'||scenes.get(row.sceneKey)!==row){finish(row,'cancelled');return invalid();}
  row.claiming=false;
  if(identity?.busy)return limited();
  if(identity?.invalid)return err(401,'mini-session-required','微信身份验证失效，请再试。');
  if(typeof identity?.openid!=='string'||!/^[A-Za-z0-9_-]{6,128}$/.test(identity.openid))return err(502,'mini-provider','暂时无法验证微信身份，请重试。');
  const digest=mac('openid',identity.openid);
  if(get().identity(digest)||get().bound(row.userId)){finish(row,'cancelled');return conflict();}
  const token=nonce(32),ck=claimKey(token);
  if(!CLAIM.test(token)||claims.has(ck)){finish(row,'cancelled');return limited();}
  row.digest=digest;row.claimKey=ck;row.displayCode=String(random(4).readUInt32BE(0)%1_000_000).padStart(6,'0');
  row.state='claimed';scenes.delete(row.sceneKey);claims.set(ck,row);
  return [200,{...view(row),claimToken:token}];
 }
 async function handleWeb(path,web,x){
  prune();if(path==='web-qr-issue')return issue(web,x);
  const keys=path==='web-qr-confirm'?['attemptId','reviewId','agreed']:['attemptId'];
  if(!exact(x,keys)||(path==='web-qr-confirm'&&(x.agreed!==true||typeof x.reviewId!=='string'||!ID.test(x.reviewId))))return request();
  const row=byWeb(x.attemptId,web);if(!row)return invalid();
  if(path==='web-qr-status')return [200,view(row,true)];
  if(path==='web-qr-cancel'){
   if(row.state==='completed')return conflict();
   finish(row,'cancelled');return [200,view(row,true)];
  }
  if(path!=='web-qr-confirm'||!pending(row)||row.state!=='phone-confirmed'||x.reviewId!==reviewId(row))return conflict();
  const digest=row.digest;
  if(!digest||get().bound(row.userId)||get().identity(digest)||!get().bind(row.userId,digest,nonce(24))){
   finish(row,'cancelled');return conflict();
  }
  // Only this explicit, synchronous final acceptance can write a binding.
  clearManual(row.userId);invalidateOwner(row.userId,row);dropPendingFor(digest);finish(row,'completed');
  return [200,view(row,true)];
 }
 async function handleNative(path,x){
  prune();if(path==='qr-claim')return claim(x);
  const keys=path==='qr-confirm-native'?['claimToken','agreed','code']:['claimToken'];
  if(!exact(x,keys)||(path==='qr-confirm-native'&&(x.agreed!==true||typeof x.code!=='string'||!/^[A-Za-z0-9_-]{6,128}$/.test(x.code))))return request();
  const row=byClaim(x.claimToken);if(!row)return invalid();
  if(path==='qr-status-native')return [200,view(row)];
  if(path==='qr-cancel-native'){if(row.state==='completed')return conflict();finish(row,'cancelled');return [200,view(row)];}
  if(path!=='qr-confirm-native'||!pending(row)||row.state!=='claimed')return conflict();
  if(row.confirming||row.confirmTries>=4||confirmed>=30)return limited();
  if(get().bound(row.userId)||get().identity(row.digest)){finish(row,'cancelled');return conflict();}
  const expected=row.digest;
  row.confirming=true;row.confirmTries++;confirmed++;
  let identity;try{identity=await verifyCode(x.code);}catch{}
  refresh(row);
  if(!pending(row)||row.state!=='claimed'||claims.get(claimKey(x.claimToken))!==row||row.digest!==expected){finish(row,'cancelled');return invalid();}
  row.confirming=false;
  if(identity?.busy)return limited();
  if(identity?.invalid)return err(401,'mini-session-required','微信身份验证失效，请再试。');
  if(typeof identity?.openid!=='string'||!/^[A-Za-z0-9_-]{6,128}$/.test(identity.openid))return err(502,'mini-provider','暂时无法验证微信身份，请重试。');
  const digest=mac('openid',identity.openid);
  if(!expected||!crypto.timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(digest,'hex'))){finish(row,'cancelled');return err(403,'mini-qr-identity','微信身份已变化，请重新扫码。');}
  if(get().bound(row.userId)||get().identity(expected)){finish(row,'cancelled');return conflict();}
  row.state='phone-confirmed';return [200,view(row)];
 }
 return {handleWeb,handleNative,invalidateOwner};
}
module.exports={createQrBinding,WEB,NATIVE,TTL};
