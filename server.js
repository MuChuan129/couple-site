'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { normalizeAnniversary } = require('./anniversary-fields');
const { normalizeProfileFields } = require('./profile-fields');
const {RULES_VERSION:WEB_REGISTRATION_RULES,normalizeUsername:normalizeWebUsername,isReservedUsername:isReservedWebUsername,isValidPassword:isValidWebPassword}=require('./web-registration-fields');
const store = require('./database');
let matchThree,arcadeOnline;
function arcadeApi(){
  return arcadeOnline??=require('./arcade-online').createArcadeOnline({
    pairFor:user=>store.getPairAccess(user).kind==='legacy'?store.getArcadePair(user):null,
    sessionValid:({userId,sessionId})=>{const item=sessions.get(sessionId);return item?.userId===userId&&validWebSession(item);},
    createGame:async()=>{const {createArcade}=await import('./public/arcade-engine.js');return createArcade({mode:'local'});},
  });
}
function matchThreeApi(){return matchThree ??= require('./match-three').createMatchThree(store.matchThreeLeaderboard);}

const ROOT = __dirname;
const MEDIA = store.MEDIA_DIR;
const PORT = Number(process.env.COUPLE_PORT || 3010);
const sessions = new Map();
const PRESENCE_LEASE_MS = 30_000;
const afterRequestBody=Symbol('afterRequestBody');

function dropSession(id) {
  const slot=sessions.get(id);
  sessions.delete(id);
  if(slot)try{store.together?.endActivity?.(slot);}catch(error){console.error('Could not close activity lease:',error.code||error.name);}
  if(slot)arcadeOnline?.recheck();
}

function clearPairPresence(pair) {
  for (const item of sessions.values()) if (item.presence?.pair === pair) delete item.presence;
}

function onlineInPair(pair, now, mine, other) {
  const online = new Set();
  for (const item of sessions.values()) {
    if ((item.userId === mine || item.userId === other) && validWebSession(item) &&
        item.presence?.pair === pair && item.presence.until > now) online.add(item.userId);
    if (online.size === 2) break;
  }
  return online;
}
const loginAltcha = require('./login-altcha').createLoginAltcha();
const MAX_LOGIN_BODY = 8 * 1024;

// Caddy terminates TLS before the loopback HTTP listener. Pin an operator-supplied
// canonical origin instead of using client-supplied proxy headers as authority.
const PUBLIC_LOGIN_ORIGIN = (() => {
  const value = process.env.COUPLE_PUBLIC_ORIGIN;
  if (!value) return null;
  const u = new URL(value);
  if (u.protocol !== 'https:' || value !== u.origin) {
    throw new Error('COUPLE_PUBLIC_ORIGIN must be a canonical HTTPS origin');
  }
  return u;
})();

function loginSource(req) {
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return null;
  const host = req.headers.host;
  if (typeof host !== 'string' || host.length > 255 || !/^[a-z0-9.\[\]:-]+$/i.test(host)) return null;
  const protocol = PUBLIC_LOGIN_ORIGIN ? 'https:' : (req.socket.encrypted ? 'https:' : 'http:');
  let expected;
  try { expected = new URL(protocol + '//' + host).origin; } catch { return null; }
  if (PUBLIC_LOGIN_ORIGIN && expected !== PUBLIC_LOGIN_ORIGIN.origin) return null;
  if (req.headers.origin !== undefined && req.headers.origin !== expected) return null;
  // No forwarded address or forwarded scheme is trusted on the local listener.
  return (req.socket.remoteAddress || 'unknown') + '\0' + expected;
}
// Local self-registration is a development capability, not an origin inferred from headers.
const localDevelopmentWithoutPublicOrigin=String(process.env.NODE_ENV||'').trim().toLowerCase()!=='production'&&!PUBLIC_LOGIN_ORIGIN;
const webRegistrationLocal=process.env.COUPLE_WEB_REGISTRATION==='local'&&localDevelopmentWithoutPublicOrigin&&typeof store.registerWebAccount==='function';
const webPasswordResetLocal=process.env.COUPLE_WEB_PASSWORD_RESET==='local'&&localDevelopmentWithoutPublicOrigin&&
  typeof store.issuePasswordResetCode==='function'&&typeof store.redeemPasswordResetCode==='function';
const passwordResetAltcha=webPasswordResetLocal?require('./login-altcha').createLoginAltcha():null;
const webRegistrationAltcha=webRegistrationLocal?require('./login-altcha').createLoginAltcha():null;
const WEB_REGISTER_BODY=8*1024;
const registerChallengeBudget={limit:24,parallel:2,until:0,count:0,ongoing:0};
const registerPostBudget={limit:10,parallel:2,until:0,count:0,ongoing:0};
function localRegistrationSource(req,requiresOrigin=false){
  return webRegistrationLocal?localWebsiteSource(req,requiresOrigin):null;
}
function localWebsiteSource(req,requiresOrigin=false){
  if(req.socket.encrypted||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||
      typeof req.url!=='string'||!req.url.startsWith('/')||req.url.startsWith('//'))return null;
  if(Object.keys(req.headers).some(k=>/^(?:forwarded$|via$|proxy-connection$|x-forwarded(?:-|$)|x-real-ip$|x-original-(?:host|url|proto)$|x-rewrite-url$|x-client-ip$|client-ip$|cf-connecting-ip$|true-client-ip$)/.test(k)))return null;
  const port=req.socket.localPort;
  if(!Number.isInteger(port)||port<1)return null;
  const hosts=new Set(['127.0.0.1:'+port,'localhost:'+port]);
  if(typeof req.headers.host!=='string'||!hosts.has(req.headers.host.toLowerCase())||
      req.headersDistinct?.host?.length>1||req.headersDistinct?.origin?.length>1)return null;
  const source=loginSource(req);
  if(!source||(requiresOrigin&&(typeof req.headers.origin!=='string'||!source.endsWith('\0'+req.headers.origin))))return null;
  return source;
}
function takeWebRequestBudget(bucket){
  const now=Date.now();
  if(now>=bucket.until){bucket.until=now+60_000;bucket.count=0;}
  if(bucket.count>=bucket.limit||bucket.ongoing>=bucket.parallel)return false;
  bucket.count++;bucket.ongoing++;return true;
}
function registrationError(res,status,code,error,headers){
  return json(res,status,{code,error},headers);
}
async function handleWebRegistration(req,res,url){
  const available=url.pathname==='/api/register/available',challengeRoute=url.pathname==='/api/register/challenge';
  const method=challengeRoute||available?'GET':'POST';
  if(req.method!==method)return registrationError(res,405,'web-register-method','请求方式不正确',{Allow:method});
  const source=!url.search&&localRegistrationSource(req,!challengeRoute&&!available);
  if(available)return json(res,200,{enabled:Boolean(source)&&!hasWebsiteSession(req),rulesVersion:WEB_REGISTRATION_RULES,autoSignIn:true,genderInvite:true});
  if(!source)return registrationError(res,webRegistrationLocal?403:404,'web-register-unavailable','注册只在明确启用的本机网站开放');
  const signedIn=()=>registrationError(res,409,'web-register-signed-in','此浏览器已经登录，请返回首页。');
  if(hasWebsiteSession(req))return signedIn();
  const budget=challengeRoute?registerChallengeBudget:registerPostBudget;
  if(!takeWebRequestBudget(budget))return registrationError(res,429,'web-register-rate-limit','请求太频繁，请稍后重试。',{'Retry-After':'60'});
  try{
    if(challengeRoute){
      const issued=await webRegistrationAltcha.issue(source);
      return issued?json(res,200,issued):registrationError(res,429,'web-register-rate-limit','安全验证请求太频繁。',{'Retry-After':'10'});
    }
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return registrationError(res,415,'web-register-json','请用 JSON 提交注册');
    if(Number(req.headers['content-length'])>WEB_REGISTER_BODY)return registrationError(res,413,'web-register-size','注册内容太长',{Connection:'close'});
    let body;try{body=await readBody(req,WEB_REGISTER_BODY);}catch(error){
      return registrationError(res,error.status===413?413:400,error.status===413?'web-register-size':'web-register-invalid','注册内容过长或格式不正确');
    }
    const textFields=['username','displayName','password','confirmPassword','altcha','gender'];
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==textFields.length+1||
       !Object.hasOwn(body,'invitePublicId')||!textFields.every(k=>Object.hasOwn(body,k)&&typeof body[k]==='string'))
      return registrationError(res,400,'web-register-invalid','请完整填写账号、昵称、本人性别、暗号及安全验证');
    const {gender,invitePublicId}=body;
    if(gender!=='male'&&gender!=='female')
      return registrationError(res,400,'web-register-gender-required','请选择本人的性别');
    if(invitePublicId!==null&&(!Number.isInteger(invitePublicId)||invitePublicId<100||invitePublicId>999))
      return registrationError(res,400,'web-register-invite-invalid','对方 ID 必须是三位数字，也可以先不邀请');
    const username=normalizeWebUsername(body.username),displayName=body.displayName.trim(),password=body.password;
    if(!username||!displayName||displayName.length>32||/[<>\p{Cc}\p{Cf}]/u.test(displayName)||!isValidWebPassword(password))
      return registrationError(res,400,'web-register-invalid','登录名用 3–6 个汉字、英文字母或数字，不可含空格；昵称 1–32 字，暗号 6–12 个字符。');
    if(password!==body.confirmPassword)return registrationError(res,400,'web-register-password-mismatch','两次暗号不一致，请重新输入');
    const verified=await webRegistrationAltcha.verify(source,body.altcha);
    if(verified==='expired')return registrationError(res,409,'web-register-altcha-expired','安全验证已过期，请重新验证');
    if(verified!=='ok')return registrationError(res,400,'web-register-altcha-invalid','请完成安全验证');
    const conflict=()=>registrationError(res,409,'web-register-conflict','这个登录名不可用，请换一个');
    if(isReservedWebUsername(username))return conflict();
    const salt=crypto.randomBytes(16).toString('hex');
    const hash=await new Promise((resolve,reject)=>crypto.scrypt(password,salt,64,(error,key)=>error?reject(error):resolve(key.toString('hex'))));
    // Do not create an account after the browser abandoned a verification or when the request is no longer local.
    if(res.destroyed)return;
    if(localRegistrationSource(req,true)!==source)return registrationError(res,403,'web-register-unavailable','注册请求已经结束，请重试');
    if(hasWebsiteSession(req))return signedIn();
    const accountId=crypto.randomUUID();
    let created;
    try{created=store.registerWebAccount({id:accountId,username,displayName,gender,salt,hash});}
    catch(error){
      if(error.status===409&&error.code==='web-register-id-exhausted')
        return registrationError(res,409,'web-register-id-exhausted','可用的账户 ID 已用完，暂时无法注册');
      throw error;
    }
    if(!created)return conflict();
    if(created.id!==accountId||created.username!==username||created.gender!==gender||created.role!=='user'||
       created.active!==true||created.miniAccountOnly!==true)
      throw new Error('Unexpected website registration account');
    const slot=issueWebsiteSession(req,res,created);
    let inviteStatus='none';
    if(invitePublicId!==null){
      inviteStatus='not-sent';
      const valid=()=>Boolean(slot?.userId===created.id&&slot.localPersonal===true&&!slot.mini&&
        !res.destroyed&&localRegistrationSource(req,true)===source&&validWebSession(slot));
      try{
        if(valid()){
          const state=store.together.pairingAction(created.id,{action:'invite',publicId:invitePublicId,pairId:null},valid);
          if(state?.outgoing?.publicId===invitePublicId)inviteStatus='sent';
        }
      }catch{
        // The account is already committed; invite refusal is not a failed registration.
        // Do not reflect the target's identity, eligibility or internal error.
      }
    }
    return json(res,201,{ok:true,signedIn:true,inviteStatus});
  }finally{budget.ongoing--;}
}

const RESET_CODE_TTL_MS=15*60_000;
const RESET_BODY_LIMIT=8*1024;
const resetPrivateHeaders={'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin','Referrer-Policy':'no-referrer',Vary:'Cookie'};
const resetChallengeBudget={limit:20,parallel:2,until:0,count:0,ongoing:0};
const resetSubmitBudget={limit:10,parallel:2,until:0,count:0,ongoing:0};
const resetIssueBudget={limit:10,parallel:2,until:0,count:0,ongoing:0};
function passwordResetSource(req,requiresOrigin=false){
  return webPasswordResetLocal?localWebsiteSource(req,requiresOrigin):null;
}
function resetResult(res,status,data,extra={}){
  return json(res,status,data,{...resetPrivateHeaders,...extra});
}
function validResetPassword(value){
  if(typeof value!=='string'||value.length>256||/[\uD800-\uDFFF]/u.test(value))return false;
  let count=0;for(const _ of value)if(++count>128)return false;
  return count>=6;
}
function resetCodeDigest(code){
  return crypto.createHash('sha256').update('couple-site:web-password-reset:v1\0').update(code,'ascii').digest('hex');
}
async function handlePasswordReset(req,res,url){
  const available=url.pathname==='/api/password-reset/available';
  const challenge=url.pathname==='/api/password-reset/challenge';
  const method=available||challenge?'GET':'POST';
  const fail=(status,code,error,headers)=>resetResult(res,status,{code,error},headers);
  if(req.method!==method)return fail(405,'web-reset-method','请求方式不正确',{Allow:method});
  const source=!url.search&&passwordResetSource(req,method==='POST');
  const signedIn=()=>fail(409,'web-reset-signed-in','请先退出当前账号，再重设暗号。');
  if(available)return resetResult(res,200,{enabled:Boolean(source)&&!hasWebsiteSession(req)});
  if(!source)return fail(webPasswordResetLocal?403:404,'web-reset-unavailable','暗号重设暂未开放');
  if(hasWebsiteSession(req))return signedIn();
  const budget=challenge?resetChallengeBudget:resetSubmitBudget;
  if(!takeWebRequestBudget(budget))return fail(429,'web-reset-rate-limit','请求太频繁，请稍后再试。',{'Retry-After':'60'});
  try{
    if(challenge){
      const issued=await passwordResetAltcha.issue(source);
      return issued?resetResult(res,200,issued):fail(429,'web-reset-rate-limit','验证请求太频繁。',{'Retry-After':'10'});
    }
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))
      return fail(415,'web-reset-json','请用 JSON 提交暗号重设');
    if(Number(req.headers['content-length'])>RESET_BODY_LIMIT)
      return fail(413,'web-reset-size','重设内容太长',{Connection:'close'});
    let body;
    try{body=await readBody(req,RESET_BODY_LIMIT);}
    catch(error){return fail(error.status===413?413:400,error.status===413?'web-reset-size':'web-reset-invalid','重设内容过长或格式不正确');}
    const fields=['resetCode','password','confirmPassword','altcha'];
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==fields.length||
       !fields.every(key=>Object.hasOwn(body,key)&&typeof body[key]==='string'))
      return fail(400,'web-reset-invalid','请完整填写重设码、新暗号和安全验证');
    if(!validResetPassword(body.password)||body.password!==body.confirmPassword)
      return fail(400,'web-reset-password-invalid','两次新暗号须一致，使用 6–128 个字符');
    const verified=await passwordResetAltcha.verify(source,body.altcha);
    if(verified==='expired')return fail(409,'web-reset-altcha-expired','安全验证已过期，请重新验证');
    if(verified!=='ok')return fail(400,'web-reset-altcha-invalid','请完成安全验证');
    const unusable=()=>fail(400,'web-reset-code-invalid','重设码无效或已过期，请向管理员申请新码。');
    if(body.resetCode.length!==32||!/^[A-Za-z0-9_-]{32}$/.test(body.resetCode))return unusable();
    const digest=resetCodeDigest(body.resetCode);
    const salt=crypto.randomBytes(16).toString('hex');
    const hash=await new Promise((resolve,reject)=>crypto.scrypt(body.password,salt,64,(error,key)=>error?reject(error):resolve(key.toString('hex'))));
    if(res.destroyed)return;
    if(passwordResetSource(req,true)!==source)return fail(403,'web-reset-unavailable','暗号重设暂未开放');
    if(hasWebsiteSession(req))return signedIn();
    // The store rechecks eligibility, issue-time auth epoch and expiry in the same
    // transaction that updates the password and consumes the code.
    const userId=store.redeemPasswordResetCode({digest,salt,hash,now:Date.now()});
    if(!userId)return unusable();
    for(const [sid,item] of sessions)if(item.userId===userId){
      // dropSession removes before cleaning ancillary activity/arcade state.
      try{dropSession(sid);}catch{console.warn('Could not fully clean up a revoked website session');}
    }
    return resetResult(res,200,{ok:true});
  }finally{budget.ongoing--;}
}
async function handleAdminPasswordReset(req,res,url,targetId,adminId,adminSid,adminStillValid){
  const fail=(status,code,error,headers)=>resetResult(res,status,{code,error},headers);
  if(req.method!=='POST')return fail(405,'web-reset-method','请求方式不正确',{Allow:'POST'});
  const source=!url.search&&passwordResetSource(req,true);
  if(!source)return fail(webPasswordResetLocal?403:404,'web-reset-unavailable','暗号重设暂未开放');
  const valid=()=>Boolean(!res.destroyed&&passwordResetSource(req,true)===source&&
    adminStillValid()&&matchesPersonalPage(req,adminSid));
  if(!valid())return fail(403,'web-reset-admin-session','后台登录已变化，请重新打开。');
  if(!takeWebRequestBudget(resetIssueBudget))
    return fail(429,'web-reset-rate-limit','发码太频繁，请稍后再试。',{'Retry-After':'60'});
  try{
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))
      return fail(415,'web-reset-json','请用 JSON 申请重设码');
    if(Number(req.headers['content-length'])>256)return fail(413,'web-reset-size','请求内容太长',{Connection:'close'});
    let body;
    try{body=await readBody(req,256);}
    catch(error){return fail(error.status===413?413:400,error.status===413?'web-reset-size':'web-reset-invalid','发码请求过长或格式不正确');}
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==0)
      return fail(400,'web-reset-invalid','发码请求只可提交空对象');
    if(!valid())return fail(403,'web-reset-admin-session','后台登录已变化，请重新打开。');
    let userId;
    try{userId=decodeURIComponent(targetId);}catch{}
    const unavailable=()=>fail(404,'web-reset-target-unavailable','这个账号不能签发重设码');
    if(typeof userId!=='string'||!userId||userId.length>128||/[\x00-\x1f\x7f/\\]/.test(userId)||userId===adminId)return unavailable();
    const resetCode=crypto.randomBytes(24).toString('base64url'),now=Date.now(),expiresAt=now+RESET_CODE_TTL_MS;
    if(!valid())return fail(403,'web-reset-admin-session','后台登录已变化，请重新打开。');
    const issued=store.issuePasswordResetCode({issuerId:adminId,userId,digest:resetCodeDigest(resetCode),now,expiresAt});
    return issued?resetResult(res,201,{ok:true,resetCode,expiresAt}):unavailable();
  }finally{resetIssueBudget.ongoing--;}
}

const assets = new Map([
  ['/space.css', 'text/css'], ['/together.js', 'text/javascript'],
  ['/motion.js', 'text/javascript'], ['/lake.svg', 'image/svg+xml'],
  ['/match-three.js', 'text/javascript'], ['/match-three.css', 'text/css'],
  ['/diary.js', 'text/javascript'], ['/diary.css', 'text/css'],
  ['/travel-checklist.js', 'text/javascript'], ['/travel-checklist.css', 'text/css'],
  ['/travel-checklist-manage.js', 'text/javascript'], ['/travel-checklist-manage.css', 'text/css'],
  ['/travel-note-gestures.js', 'text/javascript'],
  ['/arcade-engine.js', 'text/javascript'], ['/arcade.js', 'text/javascript'], ['/arcade.css', 'text/css'], ['/arcade-rig.js','text/javascript'], ['/arcade-sprites.js','text/javascript'],
  ['/album-glass.js', 'text/javascript'], ['/glass-extra-controls.js', 'text/javascript'],
  ['/glass-runtime.js', 'text/javascript'], ['/glass-sheet-presentation.js', 'text/javascript'],
  ['/login-altcha.js', 'text/javascript'], ['/altcha-local.js', 'text/javascript'],
  ['/pair-page.js','text/javascript'], ['/personal-space.js','text/javascript'], ['/personal-space.css','text/css'],
]);
// Public game-shell code and original, non-personal wheel backgrounds. Exact files only.
const gameShellAssets = new Map([
  ['/couple-wheel.js','text/javascript; charset=utf-8'], ['/couple-wheel.css','text/css; charset=utf-8'],
  ['/admin-couple-wheel.js','text/javascript; charset=utf-8'],
  ['/mobile-games.js','text/javascript; charset=utf-8'], ['/mobile-games.css','text/css; charset=utf-8'],
  ['/couple-wheel-art/neon.webp','image/webp'], ['/couple-wheel-art/castle.webp','image/webp'],
  ['/couple-wheel-art/dream.webp','image/webp'], ['/couple-wheel-art/mint.webp','image/webp'],
]);
// Derived fighter portraits contain personal likenesses and live in ignored private data.
const arcadeArt = new Map([
  ['/arcade-art/fighter-rose.webp','fighter-rose.webp'],
  ['/arcade-art/fighter-blue.webp','fighter-blue.webp'],
  ['/arcade-art/qq-poses.webp','qq-poses.webp'],
  ['/arcade-art/zhou-poses.webp','zhou-poses.webp'],
]);
// The home geometry and all of its loaders are private; no wildcard static root.
const playFiles = new Map([
  ['/api/home-game/WalkHome.glb','data/home-game/WalkHome.glb'],
  ['/api/home-game/Cat.glb','data/home-game/Cat.glb'],
  ['/api/home-game/HomeQiuqiu.glb','data/home-game/HomeQiuqiu.glb'],
  ['/api/home-game/WalkHomeSun.glb','data/home-game/WalkHomeSun.glb'],
  ['/api/home-game/home-daylight.mjs','public/home-daylight.mjs'],
  ['/api/home-game/home-play.mjs','public/home-play.mjs'],
  ['/api/home-game/home-walk.mjs','public/home-walk.mjs'],
  ['/api/home-game/three.module.min.js','node_modules/three/build/three.module.min.js'],
  ['/api/home-game/three.core.min.js','node_modules/three/build/three.core.min.js'],
  ['/api/home-game/loaders/GLTFLoader.js','node_modules/three/examples/jsm/loaders/GLTFLoader.js'],
  ['/api/home-game/utils/BufferGeometryUtils.js','node_modules/three/examples/jsm/utils/BufferGeometryUtils.js'],
]);
// Base64 adds about one third to an upload. Keep this above the 30 MB media limit.
const MAX_BODY = 42 * 1024 * 1024;
const MIME_EXT = store.IMAGE_EXTENSIONS;
const BACKGROUND_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'video/mp4': '.mp4', 'video/webm': '.webm' };

function json(res, status, value, extra = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(body);
}
function readBody(req, maxBytes=MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', chunk => { size += chunk.length; if (size > maxBytes) { reject(Object.assign(new Error(maxBytes===MAX_BODY ? '内容太大，单张图片请小于 6 MB' : '请求内容太长'), { status: 413 })); req.destroy(); } else chunks.push(chunk); });
    req.on('end', () => {
      if(req[afterRequestBody]&&!req[afterRequestBody]())return reject(Object.assign(new Error('账号、权限或配对已经变化，请刷新页面'),{status:409,code:'couple-context-changed'}));
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('请求内容格式错误'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}
function sameOriginWrite(req) {
  const fetchSite=req.headers['sec-fetch-site'], origin=req.headers.origin;
  if(fetchSite!==undefined&&fetchSite!=='same-origin'&&fetchSite!=='none')return false;
  if(origin===undefined)return true;
  try {
    const source=new URL(origin);
    return ['https:','http:'].includes(source.protocol)&&source.host===req.headers.host&&
      !source.username&&!source.password&&source.origin===origin;
  } catch {return false;}
}
function passwordRecord(password) { const salt = crypto.randomBytes(16).toString('hex'); return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') }; }
function cookie(res, value, maxAge) { res.setHeader('Set-Cookie', `couple_session=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`); }
function webAuthEpoch(id){const user=store.getUserById(id);return user?.active?(user.authEpoch??0):null;}
function validWebSession(item) {
  return !!item && item.expires > Date.now() && (!item.mini || item.mini.valid()) &&
    (item.authEpoch===undefined || webAuthEpoch(item.userId)===item.authEpoch);
}
function requestSessionId(req){
  const raw=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('couple_session='));
  return raw?.slice('couple_session='.length);
}
// Unlike session(), this guard does not renew or revoke an existing login.
function hasWebsiteSession(req){return validWebSession(sessions.get(requestSessionId(req)));}
function session(req) {
  const id=requestSessionId(req);
  const item = id && sessions.get(id);
  if (!validWebSession(item)) { if (id) dropSession(id); return null; }
  if (!item.mini) item.expires = Date.now() + 12 * 60 * 60 * 1000;
  return id;
}
function issueWebsiteSession(req,res,user){
  const replaced=session(req);
  if(replaced)dropSession(replaced);
  const lifetime=12*60*60;
  const sessionId=crypto.randomBytes(32).toString('hex');
  const slot={userId:user.id,authEpoch:user.authEpoch??0,expires:Date.now()+lifetime*1000,
    localPersonal:Boolean(user.miniAccountOnly&&localRegistrationSource(req,true))};
  sessions.set(sessionId,slot);
  cookie(res,sessionId,lifetime);
  return slot;
}
const PERSONAL_PAGE_HEADER='x-couple-personal-page';
function personalPageContext(slot){
  return slot.personalPageContext??=crypto.randomBytes(32).toString('base64url');
}
function matchesPersonalPage(req,sid){
  const presented=req.headers[PERSONAL_PAGE_HEADER];
  const actual=sessions.get(sid)?.personalPageContext;
  return typeof presented==='string'&&/^[A-Za-z0-9_-]{43}$/.test(presented)&&
    typeof actual==='string'&&safeEqual(presented,actual);
}
function personalPageChanged(res){
  return json(res,409,{code:'personal-page-changed',error:'登录账号已切换或已退出，请刷新页面后继续。'});
}
function currentUser(req) {
  const id=session(req), slot=sessions.get(id), user=slot?store.getUserById(slot.userId):null;
  return user?.active ? (slot.mini||user.miniAccountOnly ? {...user,role:'user'} : user) : null;
}
function isAuthed(req) { return Boolean(currentUser(req)); }
function isAdmin(req) { return currentUser(req)?.role === 'admin'; }
const adminOverviewHeaders={'Cache-Control':'private, no-store','Vary':'Cookie','Cross-Origin-Resource-Policy':'same-origin'};
function adminAccountView(row,viewerId,resetAvailable){
  const publicId=value=>Number.isInteger(value)&&value>=100&&value<=999?value:null;
  const status=['paired','pending'].includes(row.pairing?.status)?row.pairing.status:'unpaired';
  const partner=status==='paired'&&row.pairing?.partner?
    {displayName:row.pairing.partner.displayName,publicId:publicId(row.pairing.partner.publicId)}:null;
  return {id:row.id,username:row.username,displayName:row.displayName,role:row.role,
    active:row.active===true,publicId:publicId(row.publicId),pairing:{status,partner},
    wechat:{bound:row.wechat?.bound===true,boundAt:null},
    canResetPassword:row.canResetPassword===true,canDelete:row.canDelete===true&&row.id!==viewerId,
    canIssuePasswordReset:resetAvailable===true&&row.id!=='admin'&&row.role==='user'&&row.active===true,
    // Only this authenticated request proves that the requesting administrator is here.
    // Presence leases and visit records are consensual and private to a particular pair.
    online:row.id===viewerId&&row.active===true?'online':null};
}
function safeEqual(a, b) { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); }
function mimeFromBytes(buf) {
  if (buf.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]))) return 'image/jpeg';
  if (buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (buf.subarray(0,4).toString() === 'RIFF' && buf.subarray(8,12).toString() === 'WEBP') return 'image/webp';
  if (buf.subarray(0,3).toString() === 'GIF') return 'image/gif';
  return null;
}
function fail(res, error) { json(res, error.status || 500, { error: error.status ? error.message : '服务器暂时无法处理请求', ...(error.code==='couple-context-changed'?{code:error.code}:{}) }); }

function publicProfile(user) {
  return { id:user.id, username:user.username, displayName:user.displayName, role:user.role, gender:user.gender, publicId:user.publicId, avatarUrl:avatarUrl(user.id) };
}
function avatarUrl(id) {
  const file = store.getUserAvatar(id);
  return file ? '/api/profile/avatar/'+encodeURIComponent(id)+'?v='+file.slice(7,43) : null;
}
function replaceAvatar(id,bytes,mime) {
  const previous = store.getUserAvatar(id);
  const next = bytes ? 'avatar-'+crypto.randomUUID()+MIME_EXT[mime] : null;
  if(next) fs.writeFileSync(path.join(MEDIA,next),bytes,{flag:'wx'});
  try {
    if(!store.setUserAvatar(id,next)) throw Object.assign(new Error('请先登录'),{status:401});
  } catch(error) {
    if(next) { try { fs.unlinkSync(path.join(MEDIA,next)); } catch {} }
    throw error;
  }
  if(previous) { try { fs.unlinkSync(path.join(MEDIA,previous)); } catch {} }
}
function pipePrivateMedia(stream,res,stillAllowed) {
  // File IO can outlive a browser session or relationship. Recheck before delivering chunks.
  const gate=new (require('node:stream').Transform)({transform(chunk,encoding,done){
    try{if(!stillAllowed())return done(new Error('access changed'));done(null,chunk);}catch(e){done(e);}
  }});
  require('node:stream').pipeline(stream,gate,res,()=>{});
}
function serveAvatar(res,id,stillAllowed) {
  const file = store.getUserAvatar(id);
  if (!file) return json(res,404,{error:'未设置头像'});
  const mime=Object.keys(MIME_EXT).find(type=>MIME_EXT[type]===path.extname(file));
  let fd;
  try { fd=fs.openSync(path.join(MEDIA,file),'r'); }
  catch(error) {
    if(error.code==='ENOENT') return json(res,404,{error:'未设置头像'});
    throw error;
  }
  const stream=fs.createReadStream('',{fd});
  stream.on('error',error=>res.destroy(error));
  res.on('close',()=>stream.destroy());
  res.writeHead(200,{'Content-Type':mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',Vary:'Cookie'});
  return pipePrivateMedia(stream,res,stillAllowed);
}
function readAvatarBytes(body) {
  const match = typeof body?.data==='string' && /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(body.data);
  if (!match || match[2].length%4!==0) return {status:400,error:'请选择 JPG、PNG、WebP 或 GIF 图片'};
  const limit=6*1024*1024;
  if (match[2].length>4*Math.ceil(limit/3)) return {status:413,error:'头像不能超过 6 MB'};
  const bytes=Buffer.from(match[2],'base64');
  if (bytes.length>limit) return {status:413,error:'头像不能超过 6 MB'};
  const mime=mimeFromBytes(bytes);
  const signatureOk=mime===match[1] && (
    (mime==='image/png' && bytes.length>=33 && bytes.readUInt32BE(8)===13 && bytes.toString('ascii',12,16)==='IHDR' && bytes.readUInt32BE(16)>0 && bytes.readUInt32BE(20)>0) ||
    (mime==='image/jpeg' && bytes.length>=4 && bytes.at(-2)===0xff && bytes.at(-1)===0xd9) ||
    (mime==='image/webp' && bytes.length>=20 && /^VP8[ LX]$/.test(bytes.toString('ascii',12,16)) && bytes.readUInt32LE(4)+8===bytes.length) ||
    (mime==='image/gif' && bytes.length>=13 && /^GIF8[79]a$/.test(bytes.toString('ascii',0,6)) && bytes.readUInt16LE(6)>0 && bytes.readUInt16LE(8)>0)
  );
  if (!signatureOk) return {status:400,error:'头像格式校验失败'};
  return {bytes,mime};
}

const profileAttempts = new Map();
const PROFILE_WINDOW = 15*60*1000;
const profileAttemptPrune = setInterval(()=>{
  const cutoff=Date.now()-PROFILE_WINDOW;
  for(const [id,recent] of profileAttempts) if(recent.at(-1)<cutoff) profileAttempts.delete(id);
},PROFILE_WINDOW);
profileAttemptPrune.unref();

function saveProfile(req,res,body) {
  const sessionIdBeforeProfileChange=session(req);
  const user=currentUser(req);
  if (!user) return json(res,401,{error:'请先登录'});
  if (!body || typeof body!=='object' || Array.isArray(body) ||
      Object.keys(body).some(k=>!['username','displayName','gender','currentPassword','newPassword'].includes(k))) {
    return json(res,400,{error:'只能修改自己的昵称、性别、账号和暗号'});
  }
  const parsed=normalizeProfileFields(body);
  if(parsed.error)return json(res,400,{error:parsed.error});
  const updates=parsed.fields;
  if (Object.hasOwn(body,'username')) {
    const name=typeof body.username==='string' && body.username.trim().toLowerCase();
    if (!/^[a-z0-9_-]{3,32}$/.test(name||'')) return json(res,400,{error:'账号使用 3–32 位英文字母、数字、下划线或短横线'});
    if (name!==user.username) updates.username=name;
  }
  const changePassword=Object.hasOwn(body,'newPassword');
  if (changePassword && (typeof body.newPassword!=='string' || body.newPassword.length<6 || body.newPassword.length>256)) {
    return json(res,400,{error:'新暗号使用 6–256 位字符'});
  }
  const sensitive=Boolean(updates.username || changePassword);
  if (sensitive) {
    const now=Date.now();
    const recent=(profileAttempts.get(user.id)||[]).filter(t=>t>now-PROFILE_WINDOW);
    if(recent.length>=8) return json(res,429,{error:'验证尝试次数太多，请稍后再试'});
    const current=body.currentPassword;
    const valid=typeof current==='string' && current.length>0 &&
      safeEqual(crypto.scryptSync(current,user.salt,64).toString('hex'),user.hash);
    if(!valid) {
      recent.push(now);profileAttempts.set(user.id,recent);
      return json(res,403,{error:'当前暗号不正确'});
    }
    profileAttempts.delete(user.id);
  }
  if (changePassword) Object.assign(updates,passwordRecord(body.newPassword));
  let saved;
  try { saved=store.changeOwnProfile(user.id,updates); }
  catch(error) {
    if(error.errcode===2067) return json(res,409,{error:'这个账号已存在'});
    throw error;
  }
  if (!saved) return json(res,401,{error:'请先登录'});
  if(sensitive) {
    const keep=sessionIdBeforeProfileChange;
    const retained=sessions.get(keep);
    if(retained&&!retained.mini)retained.authEpoch=saved.authEpoch??0;
    for(const [sid,item] of sessions) if(item.userId===user.id && sid!==keep) dropSession(sid);
  }
  return json(res,200,publicProfile({...saved,role:user.role}));
}

function relationshipSettings(body) {
  const hasStart = Object.hasOwn(body, 'relationshipStart');
  const hasZone = Object.hasOwn(body, 'relationshipTimezone');
  if (!hasStart && !hasZone) return {};
  if (hasStart && (body.relationshipStart === null || body.relationshipStart === '')) {
    return { relationshipStart: null, relationshipTimezone: null };
  }
  const current = store.getSettings();
  const zone = hasZone ? body.relationshipTimezone : current.relationshipTimezone;
  if (typeof zone !== 'string' || zone.length > 64 || !/^(?:UTC|[A-Za-z_+-]+(?:\/[A-Za-z0-9_.+-]+)+)$/.test(zone)) {
    throw Object.assign(new Error('请选择有效时区（如 Asia/Shanghai）'), { status: 400 });
  }
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, calendar: 'iso8601', numberingSystem: 'latn',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    });
  } catch {
    throw Object.assign(new Error('请选择有效时区（如 Asia/Shanghai）'), { status: 400 });
  }
  const raw = hasStart ? body.relationshipStart : current.relationshipStart;
  const match = typeof raw === 'string' && /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.(\d{3}))?)?(Z)?$/.exec(raw);
  const invalid = () => Object.assign(new Error('请填写有效的开始日期和时间'), { status: 400 });
  if (!match || !match[8] && match[7]) throw invalid();
  const [year, month, day, hour, minute, second, ms] = match.slice(1,8).map(v => Number(v || 0));
  const wall = Date.UTC(year, month-1, day, hour, minute, second, ms);
  const verified = new Date(wall);
  if (year < 1000 || !Number.isFinite(wall) || verified.getUTCFullYear() !== year || verified.getUTCMonth() !== month-1 ||
      verified.getUTCDate() !== day || verified.getUTCHours() !== hour || verified.getUTCMinutes() !== minute ||
      verified.getUTCSeconds() !== second) throw invalid();
  if (match[8]) return { relationshipStart: verified.toISOString(), relationshipTimezone: zone };

  // Derive offsets around the requested wall time and round-trip each candidate.
  // Never guess whether a repeated clock reading means before or after a DST shift.
  const asWall = instant => {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(p=>[p.type,Number(p.value)]));
    return Date.UTC(parts.year,parts.month-1,parts.day,parts.hour,parts.minute,parts.second);
  };
  const offsets = new Set();
  for (let h=-48; h<=48; h+=6) {
    const sample = wall+h*3600000;
    offsets.add(asWall(sample)-sample);
  }
  const candidates = [...offsets].map(offset=>wall-offset).filter(value=>asWall(value)===wall);
  if (candidates.length !== 1) {
    const msg = candidates.length ? '该时区当天这个时间重复出现，请改选一个明确时间' : '该时区当天没有这个时间，请改选时间';
    throw Object.assign(new Error(msg), { status: 400 });
  }
  return { relationshipStart: new Date(candidates[0]).toISOString(), relationshipTimezone: zone };
}

function updateHeroFile(bytes, mime) {
  const previous = store.getHeroImage();
  const next = bytes ? 'hero-'+crypto.randomUUID()+MIME_EXT[mime] : null;
  if (next) fs.writeFileSync(path.join(MEDIA, next), bytes, { flag: 'wx' });
  try {
    store.setHeroImage(next);
  } catch (error) {
    if (next) { try { fs.unlinkSync(path.join(MEDIA, next)); } catch {} }
    throw error;
  }
  if (previous) { try { fs.unlinkSync(path.join(MEDIA, previous)); } catch {} }
  return { ok:true, heroImageUrl:next ? '/api/hero-image' : null };
}

const mini = require('./miniprogram-auth');
const miniMedia = require('./miniprogram-media');
const miniConfig=mini.readConfig();
const personal=require('./personal-space');
const personalEnabled=process.env.COUPLE_PERSONAL_SPACE==='enabled'&&PUBLIC_LOGIN_ORIGIN!==null;
let personalStore;
const personalHandler=personal.createApi({
  getStore:()=>personalStore??=store.createPersonalSpaceStore(),
  decodePhoto:(bytes,mime)=>!readAvatarBytes({data:'data:'+mime+';base64,'+bytes.toString('base64')}).error,
});
// Only reflect actionable facts about the current user. All target eligibility
// failures share the same error, independent of whether the other account exists.
const publicPairingFailures=new Map([
  ['pair-id-invalid',[400,'请输入对方的三位 ID。']],
  ['pair-self',[409,'不能用自己的三位 ID 发邀请。']],
  ['pair-own-gender-required',[409,'请先在个人资料里设置自己的性别。']],
  ['pair-profile-required',[409,'请先完善自己的个人资料。']],
  ['pair-already-linked',[409,'你已配对，不能发新的邀请。']],
  ['pair-own-pending',[409,'你已发出邀请，请等待对方处理，或先取消当前邀请。']],
  ['pair-invite-rate-limit',[429,'邀请太频繁，请稍后再试。']],
  ['pair-target-unavailable',[409,'找不到可配对的用户，请核对三位 ID 和双方配对条件。']],
  ['pair-invitation-unavailable',[409,'这条邀请无法继续处理，请刷新后再试。']],
]);
function publicPairingFailure(status,code){
  if(status===401)return [401,{code:'mini-session-required',error:'登录已失效，请重新登录。'}];
  const known=publicPairingFailures.get(code);
  if(known&&(status===400||status===409||status===429))return [known[0],{code,error:known[1]}];
  if(status===429)return [429,{code:'pair-invite-rate-limit',error:'邀请太频繁，请稍后再试。'}];
  if(status===400||status===415)return [status,{code:'personal-space-invalid',error:'请核对邀请信息。'}];
  if([403,404,409,422].includes(status))
    return [status,{code:'pair-action-conflict',error:'暂时无法完成配对操作，请刷新后再试。'}];
  return null;
}
function sendPersonal(res,status,result,kind){
  if(kind==='photo'){
    res.writeHead(status,{'Content-Type':result.mime,'Content-Length':result.body.length,
      'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Referrer-Policy':'no-referrer','Vary':'Cookie, Authorization'});
    return res.end(result.body);
  }
  return json(res,status,result,{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'});
}
const webLogin = miniConfig?.webLogin===true&&!miniConfig.localBridge ? require('./miniprogram-web-login') : null;
const handoff=webLogin?.createHandoff();
const miniHandler = mini.createApi({
  config: miniConfig,
  approveWebLogin: handoff?.approve,
  authEpoch:webAuthEpoch,
  getPairAccess:id=>store.getPairAccess(id),
  personalSpaceEnabled:personalEnabled,
  personalSpace:personalHandler,
  registrationAccount:id=>{
    const user=store.getUserById(id);
    return user?.active&&user.miniAccountOnly?{id:user.id,username:user.username,displayName:user.displayName}:null;
  },
  registerAccount:async(fields,digest,version,stillValid=()=>true)=>{
    const salt=crypto.randomBytes(16).toString('hex');
    const hash=await new Promise((resolve,reject)=>crypto.scrypt(fields.password,salt,64,(error,key)=>error?reject(error):resolve(key.toString('hex'))));
    // Scrypt yields to the event loop: a website confirmation may have consumed this intent.
    if(!stillValid())return null;
    return store.registerMiniAccount({id:crypto.randomUUID(),username:fields.username,displayName:fields.displayName,salt,hash},digest,version);
  },
  avatarInfo: id=>{
    const file=store.getUserAvatar(id);
    const match=typeof file==='string'&&/^(avatar-[0-9a-f-]{36})(\.(?:jpg|png|webp|gif))$/.exec(file);
    const mime=match&&Object.keys(MIME_EXT).find(type=>MIME_EXT[type]===match[2]);
    return mime?{id:match[1],mime}:null;
  },
  readAvatar: miniMedia.createReader(MEDIA,mimeFromBytes),
  writeAvatar: (id,bytes,mime)=>{
    const parsed=readAvatarBytes({data:'data:'+mime+';base64,'+bytes.toString('base64')});
    if(parsed.error)return false;
    replaceAvatar(id,parsed.bytes,parsed.mime);
    return true;
  },
  openStore: options => store.createMiniProgramStore(options),
  readPhoto: miniMedia.createReader(MEDIA,mimeFromBytes),
  writePhoto: miniMedia.createWriter(MEDIA,mimeFromBytes,(item,actor)=>store.addPhoto(item,actor)),
  renamePhoto: (id,name) => store.renamePhoto(id,name),
  diary: store.diary,
  travelChecklist: store.travelChecklist,
  wheelPlayer: () => store.coupleWheel.player(),
  readHome: () => store.getMiniHomePresentation(),
  readHomeActivity: (actor,scope,now,page) => store.together.recentNativeActivity(actor,scope,now,page),
  readHomeSharedActions: (from,to) => store.getMiniHomeSharedActions(from,to),
  getHomeHero: () => store.getHeroImage(),
  writeHomeHero: (bytes,mime) => mimeFromBytes(bytes)===mime?updateHeroFile(bytes,mime):null,
  nativeOwnMood: (id,body) => store.together.nativeOwnMood(id,body),
  homeMessages: store.heroMessages,
  updateProfile: (id,fields,identity)=>store.changeOwnProfile(id,fields,{keepRelations:true,expectedIdentity:identity}),
  addAnniversary: (item,actor)=>store.addAnniversary(item,actor),
  updateAnniversary: (id,fields)=>store.updateAnniversary(id,fields),
  webSession: req => {
    const sid = session(req), item = sessions.get(sid);
    return item&&!item.mini ? { sid, userId:item.userId,authEpoch:item.authEpoch??0 } : null;
  },
  webSessionStillValid: ({sid,userId,authEpoch}) => {
    const item = sessions.get(sid);
    return Boolean(item&&item.userId===userId&&!item.mini&&(item.authEpoch??0)===authEpoch&&validWebSession(item));
  },
});
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if(url.pathname==='/wechat-web-login'||url.pathname.startsWith('/api/wechat-web-login/')){
      if(url.pathname==='/api/wechat-web-login/available'&&req.method==='GET'&&!url.search)
        return json(res,200,{enabled:!!handoff&&!!loginSource(req)});
      if(!handoff||url.search||!loginSource(req))return json(res,404,{error:'网页微信登录暂未开放'});
      if(url.pathname==='/wechat-web-login'&&req.method==='GET'){
        const nonce=crypto.randomBytes(18).toString('base64');
        const page=fs.readFileSync(path.join(ROOT,'public','wechat-web-login.html'),'utf8').replace('%%NONCE%%',nonce);
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
          'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
          'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
        return res.end(page);
      }
      const phase=url.pathname.slice('/api/wechat-web-login/'.length);
      if(req.method!=='POST'||!['start','finish'].includes(phase))return json(res,404,{error:'没有这个登录入口'});
      if(req.headers.origin!==miniConfig.origin)return json(res,403,{error:'不接受跨站登录请求'});
      if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'请用 JSON 提交登录'});
      if(Number(req.headers['content-length'])>512)return json(res,413,{error:'请求内容太长'});
      const data=await readBody(req,512),previous=webLogin.cookieValue(req);
      if(!data||typeof data!=='object'||Array.isArray(data))return json(res,400,{error:'请求格式不正确'});
      if(session(req))return json(res,409,{error:'此浏览器已经登录，请勿从此入口切换账号。'});
      if(phase==='start'){
        if(Object.keys(data).length)return json(res,400,{error:'请求格式不正确'});
        const challenge=handoff.start(previous);
        if(!challenge)return json(res,429,{error:'请求太频繁，请稍后重试。'});
        return json(res,201,{code:challenge.code},{'Set-Cookie':webLogin.cookieHeader(challenge.cookie,webLogin.TTL/1000)});
      }
      if(Object.keys(data).length!==2||typeof data.code!=='string'||typeof data.proof!=='string')
        return json(res,400,{error:'请求格式不正确'});
      const miniActor=handoff.finish(data.code,previous,data.proof);
      const account=miniActor&&store.getUserById(miniActor.userId);
      if(!account?.active||account.miniAccountOnly)
        return json(res,403,{error:'确认码不正确、已使用或已过期，请核对或重新生成。'});
      const sid=crypto.randomBytes(32).toString('hex');
      sessions.set(sid,{userId:miniActor.userId,expires:Date.now()+webLogin.SESSION_SECONDS*1000,mini:miniActor});
      return json(res,200,{ok:true},{'Set-Cookie':[
        'couple_session='+sid+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age='+webLogin.SESSION_SECONDS,webLogin.cookieHeader('',0)
      ]});
    }
    if (url.pathname.startsWith(mini.API)) {
      if (url.search) return json(res, 400, { error:'小程序接口不接收查询参数' });
      const browserMiniRoute=['link','link-status','web-bind','web-unbind','web-confirm-bind'].some(x=>url.pathname===mini.API+x);
      const linkSid=browserMiniRoute?session(req):null;
      if(browserMiniRoute&&(!loginSource(req)||((req.method==='POST'||req.headers[PERSONAL_PAGE_HEADER]!==undefined)&&!matchesPersonalPage(req,linkSid))))return personalPageChanged(res);
      const personalRequest=url.pathname.startsWith(mini.API+'personal/');
      const personalUpload=req.method==='POST'&&url.pathname===mini.API+'personal/photo';
      const rawUpload=personalUpload||(req.method==='POST'&&[mini.API+'album/upload',mini.API+'home/hero/upload',mini.API+'profile/avatar'].includes(url.pathname));
      const timelineWrite=req.method==='POST'&&(url.pathname===mini.API+'anniversaries/add'||url.pathname.startsWith(mini.API+'anniversaries/edit/'));
      const largeNativeText=req.method==='POST'&&[mini.API+'diary/save',mini.API+'travel-checklist/note'].includes(url.pathname);
      const bodyLimit=personalRequest?personal.MAX_JSON:largeNativeText?32*1024:timelineWrite?8192:1024;
      if (!rawUpload&&Number(req.headers['content-length'])>bodyLimit) return json(res, 413, { error:'请求内容过长' });
      const [status,result,kind] = await miniHandler({ path:url.pathname.slice(mini.API.length), method:req.method,
        headers:req.headers, request:req, body:() => readBody(req,bodyLimit), bytes:() => personalUpload?miniMedia.readUpload(req,personal.MAX_IMAGE):miniMedia.readUpload(req) });
      if (status===200 && req.method==='GET' && url.pathname===mini.API+'link') {
        if(!linkSid||session(req)!==linkSid)return personalPageChanged(res);
        const nonce=crypto.randomBytes(16).toString('base64');
        res.writeHead(200,{
          'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
          'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
          'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        });
        return res.end(require('./miniprogram-link').page(nonce,result.bound,miniConfig?.localBridge===true,result.bindingEnabled===true,personalPageContext(sessions.get(linkSid))));
      }
      if (kind==='photo') {
        res.writeHead(status,{
          'Content-Type':result.mime,'Content-Length':result.body.length,'Cache-Control':'private, no-store, max-age=0',
          'Pragma':'no-cache','Vary':'Authorization','X-Content-Type-Options':'nosniff',
          'Cross-Origin-Resource-Policy':'same-origin','Referrer-Policy':'no-referrer',
        });
        return res.end(result.body);
      }
      return json(res,status,result,{ 'Cache-Control':'private, no-store','Vary':'Authorization, Cookie' });
    }
    if (req.method === 'GET' && gameShellAssets.has(url.pathname)) {
      const type=gameShellAssets.get(url.pathname);
      const file=path.join(ROOT,'public',url.pathname.slice(1));
      let fileHandle;
      try {
        fileHandle=await fs.promises.open(file,'r');
        const meta=await fileHandle.stat();
        let readable=meta.isFile();
        if(readable&&type==='image/webp'){
          const header=Buffer.alloc(16);
          readable=(await fileHandle.read(header,0,header.length,0)).bytesRead===header.length&&
            mimeFromBytes(header)==='image/webp'&&['VP8 ','VP8L','VP8X'].includes(header.toString('ascii',12,16));
        }
        if(!readable){await fileHandle.close();return json(res,404,{error:'没有找到这个游戏资源'});}
        const stream=fileHandle.createReadStream({start:0});
        stream.on('error',()=>res.destroy());
        res.on('close',()=>stream.destroy());
        res.writeHead(200,{'Content-Type':type,'Content-Length':meta.size,'Cache-Control':'no-cache',
          'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});
        return stream.pipe(res);
      }catch(error){
        if(fileHandle)await fileHandle.close().catch(()=>{});
        if(['ENOENT','ENOTDIR','EISDIR'].includes(error.code))return json(res,404,{error:'没有找到这个游戏资源'});
        throw error;
      }
    }
    if (req.method === 'GET' && assets.has(url.pathname)) {
      res.writeHead(200, { 'Content-Type': assets.get(url.pathname) + '; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(path.join(ROOT, 'public', url.pathname.slice(1))).pipe(res);
    }

    if (['GET','HEAD'].includes(req.method) && url.pathname === '/__layout-preview') {
      const host=String(req.headers.host||'').toLowerCase();
      const remote=String(req.socket.remoteAddress||'');
      const proxied=Object.keys(req.headers).some(k=>k==='forwarded'||k==='x-real-ip'||k.startsWith('x-forwarded-'));
      const fetchSite=req.headers['sec-fetch-site'];
      const local=/^(?:localhost|127\.0\.0\.1|\[::1\]):3010$/.test(host)&&
        ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(remote)&&!proxied&&
        (!fetchSite||fetchSite==='same-origin'||fetchSite==='none');
      if(!local)return json(res,404,{error:'没有找到这个页面'});
      res.writeHead(200,{
        'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'same-origin',
        'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','X-Layout-Preview':'iphone15pro',
        'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      });
      if(req.method==='HEAD')return res.end();
      return fs.createReadStream(path.join(ROOT,'public','layout-preview.html')).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true });
    if (req.method === 'GET' && url.pathname === '/api/site-logo') {
      const ext = store.getSettings().logoExt;
      if (!Object.values(MIME_EXT).includes(ext)) return json(res, 404, { error: '尚未设置首页图片' });
      const imagePath = path.join(MEDIA, `site-logo${ext}`);
      if (!fs.existsSync(imagePath)) return json(res, 404, { error: '首页图片文件不存在' });
      res.writeHead(200, { 'Content-Type': Object.keys(MIME_EXT).find(type => MIME_EXT[type] === ext), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(imagePath).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/api/login-background') {
      const settings = store.getSettings();
      if (!settings.backgroundExt || !settings.backgroundType) return json(res, 404, { error: '尚未设置登录背景' });
      const filePath = path.join(MEDIA, `login-background${settings.backgroundExt}`);
      if (!fs.existsSync(filePath)) return json(res, 404, { error: '登录背景文件不存在' });
      res.writeHead(200, { 'Content-Type': settings.backgroundType, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(filePath).pipe(res);
    }
    if (url.pathname === '/user-guide' || url.pathname === '/register') {
      const registration=url.pathname==='/register';
      if(!['GET','HEAD'].includes(req.method))return json(res,405,{error:'这个页面只可查看'},{Allow:'GET, HEAD'});
      if(url.search)return json(res,404,{error:'没有找到这个页面'});
      if(registration&&(!localRegistrationSource(req)||session(req))){
        res.writeHead(303,{Location:'/','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});
        return res.end();
      }
      // Only these two explicitly named public files; never use a requested path as a file name.
      const filename=registration?'register.html':'user-guide.html';
      let page;
      try{page=await fs.promises.readFile(path.join(ROOT,'public',filename));}
      catch(error){if(error.code==='ENOENT')return json(res,404,{error:'页面暂不可用'});throw error;}
      const csp="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"+
        (registration?"; script-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' data:":"");
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':page.length,
        'Cache-Control':registration?'private, no-store':'no-store','Referrer-Policy':'no-referrer',
        'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':csp});
      return res.end(req.method==='HEAD'?undefined:page);
    }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      return fs.createReadStream(path.join(ROOT, 'public', 'index.html')).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/admin') {
      if (!isAdmin(req)) { res.writeHead(302, { Location: '/' }); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(path.join(ROOT, 'public', 'admin.html')).pipe(res);
    }
    if(['/api/register/available','/api/register/challenge','/api/register'].includes(url.pathname))
      return await handleWebRegistration(req,res,url);
    if(['/api/password-reset/available','/api/password-reset/challenge','/api/password-reset'].includes(url.pathname))
      return await handlePasswordReset(req,res,url);
    if (req.method === 'GET' && url.pathname === '/api/login/challenge') {
      const source = loginSource(req);
      if (!source) return json(res,403,{error:'不接受跨站登录请求'});
      const issued = await loginAltcha.issue(source);
      if (!issued) return json(res,429,{error:'验证请求太频繁，请稍后再试。'},{'Retry-After':'2'});
      return json(res,200,issued);
    }
    if (req.method === 'POST' && url.pathname === '/api/login') {
      const source = loginSource(req);
      if (!source) return json(res,403,{error:'不接受跨站登录请求'});
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return json(res,415,{error:'请用 JSON 提交登录'});
      if (Number(req.headers['content-length']) > MAX_LOGIN_BODY) return json(res,413,{error:'请求内容太长'},{Connection:'close'});
      const body = await readBody(req, MAX_LOGIN_BODY);
      if (!body || Array.isArray(body) || typeof body !== 'object') return json(res,400,{error:'请求内容格式错误'});
      const challenge = await loginAltcha.verify(source,body.altcha);
      if (challenge === 'expired') return json(res,409,{error:'安全验证已过期，请再点一次。',code:'login-altcha-expired'});
      if (challenge !== 'ok') return json(res,400,{error:'安全验证没完成，请再点一次。',code:'login-altcha-invalid'});
      const username = String(body.username || 'admin').trim().toLowerCase();
      const user = store.findUserByUsername(username);
      const salt = user?.salt || 'unknown-user-salt';
      const candidate = crypto.scryptSync(String(body.password || ''), salt, 64).toString('hex');
      if (!user?.active || !safeEqual(candidate, user.hash)) return json(res,401,{error:'账号或暗号不正确'});
      const slot=issueWebsiteSession(req,res,user);
      return json(res,200,{ok:true,pageContext:personalPageContext(slot)});
    }
    if (req.method === 'POST' && url.pathname === '/api/logout') {
      const id=session(req);
      // A legacy tab must not log out a different, newly signed-in personal account.
      if(id&&!matchesPersonalPage(req,id))return personalPageChanged(res);
      if(id&&!loginSource(req))return json(res,403,{error:'不接受跨站退出'});
      if(id)dropSession(id);
      cookie(res,'',0);return json(res,200,{ok:true});
    }
    const requestUser=currentUser(req);
    if(!requestUser)return json(res,401,{error:'请先登录'});
    const initialSid=session(req), pairAccess=store.getPairAccess(requestUser.id);
    const webPersonalAllowed=()=>personalEnabled||Boolean(requestUser.miniAccountOnly&&
      sessions.get(initialSid)?.localPersonal&&!sessions.get(initialSid)?.mini&&localRegistrationSource(req));
    const webOwnMoodAllowed=()=>requestUser.miniAccountOnly===true&&webPersonalAllowed()&&
      !sessions.get(initialSid)?.mini&&typeof store.together.webOwnMood==='function';
    const legacy=!requestUser.miniAccountOnly&&pairAccess.paired===true&&pairAccess.kind==='legacy'&&typeof pairAccess.pairId==='string';
    const changing=!['GET','HEAD'].includes(req.method);
    const ownProfile=url.pathname==='/api/profile'||url.pathname==='/api/profile/avatar';
    const ownAvatarRead=req.method==='GET'&&url.pathname==='/api/profile/avatar/'+encodeURIComponent(requestUser.id);
    const localAvatarSlot=sessions.get(initialSid);
    const localAvatarEpoch=localAvatarSlot?.authEpoch;
    const localPersonalAvatar=Boolean(requestUser.miniAccountOnly===true&&localAvatarSlot?.localPersonal===true&&
      !localAvatarSlot.mini&&localRegistrationSource(req));
    const ownAvatarWrite=url.pathname==='/api/profile/avatar'&&['POST','DELETE'].includes(req.method);
    const personalAvatarRead=requestUser.miniAccountOnly&&personalEnabled&&!!miniConfig&&!miniConfig.localBridge&&miniConfig.profileEnabled===true;
    const personalAvatarWrite=personalAvatarRead&&miniConfig.avatarWrites===true;
    const permittedPersonalAvatar=personalAvatarRead&&ownAvatarRead||personalAvatarWrite&&url.pathname==='/api/profile/avatar'&&['POST','DELETE'].includes(req.method);
    const adminRoute=url.pathname.startsWith('/api/admin/');
    if(req.headers['x-pair-id']!==undefined&&!adminRoute&&req.headers['x-pair-id']!==pairAccess.pairId)
      return json(res,409,{code:'couple-pair-changed',error:'配对已变化，请刷新页面'});
    const manager=adminRoute&&isAdmin(req);
    const personalAccountPath=url.pathname.startsWith('/api/personal-account/');
    const personalDataPath=url.pathname.startsWith(personal.API);
    // The marker is a stale-page precondition only; cookie, role and relationship are authoritative.
    if((changing||personalAccountPath||personalDataPath||req.headers[PERSONAL_PAGE_HEADER]!==undefined)&&
        !matchesPersonalPage(req,initialSid))return personalPageChanged(res);
    if(changing&&!loginSource(req))return json(res,403,{error:'不接受跨站操作'});
    const sessionOK=()=>{const slot=sessions.get(initialSid);return slot?.userId===requestUser.id&&validWebSession(slot)&&Boolean(store.getUserById(requestUser.id)?.active);};
    const sameLegacyPair=()=>{
      if(!sessionOK())return false;
      const fresh=store.getPairAccess(requestUser.id);
      return legacy&&fresh.kind==='legacy'&&fresh.paired===true&&fresh.pairId===pairAccess.pairId;
    };
    req[afterRequestBody]=()=>sessionOK()&&(!manager||isAdmin(req));
    if(localPersonalAvatar&&(ownAvatarRead||ownAvatarWrite)){
      const privateHeaders={'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin',Vary:'Cookie'};
      const source=localRegistrationSource(req,ownAvatarWrite);
      if(!source)return json(res,403,{error:'不接受跨站访问头像'},privateHeaders);
      if(ownAvatarWrite&&url.search)return json(res,400,{error:'头像编辑请求不接收查询参数'},privateHeaders);
      const stillAllowed=()=>{
        const slot=sessions.get(initialSid);
        return !res.destroyed&&requestSessionId(req)===initialSid&&slot===localAvatarSlot&&
          slot?.authEpoch===localAvatarEpoch&&slot?.localPersonal===true&&!slot.mini&&
          localRegistrationSource(req,ownAvatarWrite)===source&&sessionOK()&&
          store.getUserById(requestUser.id)?.miniAccountOnly===true&&
          (!ownAvatarWrite||matchesPersonalPage(req,initialSid));
      };
      if(!stillAllowed())return personalPageChanged(res);
      if(ownAvatarRead){
        res.setHeader('Cross-Origin-Resource-Policy','same-origin');
        return serveAvatar(res,requestUser.id,stillAllowed);
      }
      let upload={};
      if(req.method==='POST'){
        if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))
          return json(res,415,{error:'请用 JSON 上传头像'},privateHeaders);
        const cap=4*Math.ceil((6*1024*1024)/3)+256;
        if(Number(req.headers['content-length'])>cap)
          return json(res,413,{error:'头像不能超过 6 MB'},{...privateHeaders,Connection:'close'});
        const body=await readBody(req,cap);
        if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||
            !Object.hasOwn(body,'data')||typeof body.data!=='string')
          return json(res,400,{error:'只可提交一张头像'},privateHeaders);
        upload=readAvatarBytes(body);
        if(upload.error)return json(res,upload.status,{error:upload.error},privateHeaders);
      }else if(req.headers['transfer-encoding']||
          (req.headers['content-length']!==undefined&&Number(req.headers['content-length'])!==0)){
        return json(res,400,{error:'移除头像请求不接收内容'},privateHeaders);
      }
      if(!stillAllowed())return personalPageChanged(res);
      replaceAvatar(requestUser.id,upload.bytes,upload.mime);
      return json(res,200,publicProfile(requestUser),privateHeaders);
    }
    // Legacy staff tools historically managed this unscoped collection. Only expose the
    // original exact operations, through an actual administrator session, never bearer auth.
    if(url.pathname.startsWith('/api/admin/content/')){
      if(!manager)return json(res,403,{error:'只有管理员可以使用后台'});
      const p=url.pathname.slice('/api/admin/content/'.length);
      const allowed=(req.method==='GET'&&(p==='hero-image'||/^photos\/[^/]+$/.test(p)))||
        (req.method==='POST'&&p==='anniversaries')||
        (req.method==='DELETE'&&/^(?:photos|anniversaries)\/[^/]+$/.test(p));
      if(!allowed)return json(res,404,{error:'没有这个后台内容操作'});
      url.pathname='/api/'+p;
    }
    if(!legacy&&!adminRoute&&!permittedPersonalAvatar&&!(!requestUser.miniAccountOnly&&(ownProfile||ownAvatarRead))){
      if(url.pathname==='/api/personal-account/mood'){
        const headers={'Cache-Control':'private, no-store',Vary:'Cookie','Cross-Origin-Resource-Policy':'same-origin'};
        const deny=(status,code,error)=>json(res,status,{code,error},headers);
        if(url.search||!webOwnMoodAllowed())return deny(404,'personal-mood-unavailable','个人心情暂未开放');
        if(!['GET','PUT'].includes(req.method))return json(res,405,{error:'这个心情入口只支持查看或保存'},{...headers,Allow:'GET, PUT'});
        const source=loginSource(req);
        if(!source||(req.method==='PUT'&&(typeof req.headers.origin!=='string'||!source.endsWith('\0'+req.headers.origin))))
          return deny(403,'personal-mood-origin','不接受跨站访问个人心情');
        const valid=()=>Boolean(sessionOK()&&webOwnMoodAllowed()&&matchesPersonalPage(req,initialSid)&&
          currentUser(req)?.miniAccountOnly===true);
        let body;
        if(req.method==='PUT'){
          if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))
            return deny(415,'personal-mood-json','请用 JSON 提交心情');
          const cap=1024;
          if(Number(req.headers['content-length'])>cap)return deny(413,'personal-mood-size','心情内容太长');
          body=await readBody(req,cap);
          if(!body||typeof body!=='object'||Array.isArray(body)||!Object.hasOwn(body,'value')||
             (body.value!==null&&typeof body.value!=='string')||
             (body.value==='custom'?Object.keys(body).length!==2||!Object.hasOwn(body,'customText')||typeof body.customText!=='string':
               Object.keys(body).length!==1))
            return deny(400,'personal-mood-invalid','只可提交本人的心情');
        }
        if(!valid())return personalPageChanged(res);
        try{
          const {value,customText,expiresAt,serverNow}=store.together.webOwnMood(requestUser.id,body,valid);
          return json(res,200,{value,customText,expiresAt,serverNow},headers);
        }catch(error){
          if(error.status===401)return personalPageChanged(res);
          if(error.status===400)return deny(400,'personal-mood-invalid',error.message);
          throw error;
        }
      }
      if(url.pathname==='/api/personal-account/session'&&req.method==='GET'&&!url.search){
        if(!loginSource(req))return json(res,403,{error:'不接受跨站访问'});
        return json(res,200,{ok:true});
      }
      if(url.pathname==='/api/personal-account/logout'&&req.method==='POST'&&!url.search){
        const expected=loginSource(req);
        if(!expected||typeof req.headers.origin!=='string'||!expected.endsWith('\0'+req.headers.origin))return json(res,403,{error:'不接受跨站退出'});
        dropSession(session(req));cookie(res,'',0);return json(res,200,{ok:true});
      }
      if(webPersonalAllowed()&&url.pathname==='/api/personal-account/password'&&req.method==='POST'&&!url.search){
        const source=loginSource(req);
        if(!source||typeof req.headers.origin!=='string'||!source.endsWith('\0'+req.headers.origin))return json(res,403,{error:'不接受跨站修改密码'});
        if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'请用 JSON 提交'});
        const sid=session(req),form=await readBody(req,2048),user=currentUser(req);
        if(!sid||session(req)!==sid||user?.id!==requestUser.id||!user.miniAccountOnly||!matchesPersonalPage(req,sid)||!webPersonalAllowed())return personalPageChanged(res);
        if(!form||Object.keys(form).length!==2||typeof form.currentPassword!=='string'||typeof form.newPassword!=='string'||
           Buffer.byteLength(form.currentPassword)>128||Buffer.byteLength(form.newPassword)>128||form.newPassword.length<12||form.newPassword===form.currentPassword)
          return json(res,400,{error:'请填写当前密码和不同的新密码（至少 12 位）'});
        const now=Date.now(),recent=(profileAttempts.get(user.id)||[]).filter(at=>now-at<PROFILE_WINDOW);
        if(recent.length>=5)return json(res,429,{error:'尝试次数过多，请稍后再试'});
        recent.push(now);profileAttempts.set(user.id,recent);
        const derived=crypto.scryptSync(form.currentPassword,user.salt,64).toString('hex');
        if(!safeEqual(derived,user.hash))return json(res,403,{error:'当前网站密码不正确'});
        store.updateUser(user.id,passwordRecord(form.newPassword));
        profileAttempts.delete(user.id);
        for(const [key,slot] of sessions)if(slot.userId===user.id)dropSession(key);
        cookie(res,'',0);return json(res,200,{ok:true});
      }
      if(url.pathname.startsWith(personal.API)){
        const route=url.pathname.slice(personal.API.length), sid=session(req);
        const oldControls=!requestUser.miniAccountOnly&&((route==='pairing'&&['GET','POST'].includes(req.method))||(route==='profile'&&req.method==='POST'));
        if((!webPersonalAllowed()&&!oldControls)||url.search)return json(res,404,{error:'没有这个入口'});
        const source=loginSource(req);
        if(!source||(changing&&(typeof req.headers.origin!=='string'||!source.endsWith('\0'+req.headers.origin))))return json(res,403,{error:'不接受跨站访问情侣空间'});
        const raw=req.method==='POST'&&route==='photo';
        const cap=raw?personal.MAX_IMAGE:personal.MAX_JSON;
        const bytes=()=>miniMedia.readUpload(req,personal.MAX_IMAGE);
        if(Number(req.headers['content-length'])>cap)return json(res,413,{error:'请求内容超过限制'});
        const [status,result,kind]=await personalHandler({path:route,method:req.method,headers:req.headers,owner:requestUser.id,
          enabled:webPersonalAllowed()||oldControls,valid:()=>Boolean(sid&&session(req)===sid&&matchesPersonalPage(req,sid)&&currentUser(req)?.id===requestUser.id&&(oldControls||webPersonalAllowed())),body:()=>readBody(req,cap),bytes});
        if(route==='pairing'&&req.method==='POST'&&status>=400){
          const failure=publicPairingFailure(status,result?.code);
          if(failure)return sendPersonal(res,failure[0],failure[1]);
        }
        return sendPersonal(res,status,result,kind);
      }
      if(req.method==='GET'&&url.pathname==='/api/me'){
        if(!loginSource(req))return json(res,403,{error:'不接受跨站访问个人账号'});
        const slot=sessions.get(session(req));
        if(!slot)return json(res,401,{error:'请先登录'});
        return json(res,200,{...publicProfile(requestUser),...(requestUser.miniAccountOnly&&!localPersonalAvatar&&!personalAvatarRead?{avatarUrl:null}:{}),ownAvatar:{read:!requestUser.miniAccountOnly||localPersonalAvatar||personalAvatarRead,write:!requestUser.miniAccountOnly||localPersonalAvatar||personalAvatarWrite},accountOnly:true,legacyAccount:!requestUser.miniAccountOnly,pairAccess,personalSpace:webPersonalAllowed(),...(webOwnMoodAllowed()?{ownMood:true}:{}),pageContext:personalPageContext(slot)});
      }
      if(req.method==='GET'&&url.pathname==='/api/state')return json(res,200,{accountOnly:true,pairAccess});
      return json(res,403,pairAccess.kind==='shared'?{code:'couple-scope-required',error:'请使用你们自己的情侣空间'}:{code:'couple-pair-required',error:'请先邀请另一半，并等待对方接受'});
    }
    if(req.method==='GET'&&url.pathname==='/api/me'){
      if(!loginSource(req))return json(res,403,{error:'不接受跨站读取账号'});
      return json(res,200,{...publicProfile(requestUser),legacyAccount:!requestUser.miniAccountOnly,pairAccess,accountOnly:!legacy,personalSpace:personalEnabled,pageContext:personalPageContext(sessions.get(initialSid))});
    }
    const family=!adminRoute&&!ownProfile&&!ownAvatarRead;
    if(family){
      if(!legacy)return json(res,403,{code:'couple-pair-required',error:'请先邀请另一半，并等待对方接受'});
      const expected=req.headers['x-pair-id'];
      if((changing||expected!==undefined)&&expected!==pairAccess.pairId)
        return json(res,409,{code:'couple-pair-changed',error:'配对已变化，请刷新页面'});
      req[afterRequestBody]=sameLegacyPair;
    }
    if (url.pathname.startsWith('/api/arcade/')) {
      const action=url.pathname.slice('/api/arcade/'.length);
      const user=currentUser(req),sid=session(req);
      if(!user||!sid)return json(res,401,{error:'请先登录'});
      if(!sameOriginWrite(req))return json(res,403,{error:'不能跨站访问联机'});
      const actor={userId:user.id,sessionId:sid};
      if(req.method==='GET'&&action==='state')return json(res,200,arcadeApi().state(actor,{passive:url.searchParams.get('passive')==='1'}));
      if(req.method==='GET'&&action==='events'){
        if(!/\btext\/event-stream\b/i.test(req.headers.accept||''))return json(res,406,{error:'需要事件流请求'});
        const open=()=>{if(!res.headersSent)res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8',
          'Cache-Control':'private, no-store','Connection':'keep-alive','X-Accel-Buffering':'no','X-Content-Type-Options':'nosniff',
          'Cross-Origin-Resource-Policy':'same-origin',Vary:'Cookie'});};
        const detach=arcadeApi().subscribe(actor,{
          write:state=>{if(!sameLegacyPair()){res.end();return false;}open();return !res.destroyed&&res.write('event: state\ndata: '+JSON.stringify(state)+'\n\n');},
          keep:()=>{if(!sameLegacyPair()){res.end();return false;}return !res.destroyed&&res.write(': keepalive\n\n');},
          close:()=>res.end(),
        });
        res.once('close',detach);return;
      }
      if(req.method!=='POST'||!['invite','accept','decline','cancel','input','leave'].includes(action))
        return json(res,404,{error:'没有这个联机接口'});
      if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'请用 JSON 提交联机操作'});
      const limit=1024;
      if(Number(req.headers['content-length'])>limit)return json(res,413,{error:'联机操作太大'},{Connection:'close'});
      const data=await readBody(req,limit);
      if(session(req)!==sid||currentUser(req)?.id!==user.id)return json(res,401,{error:'请先登录'});
      return json(res,200,await arcadeApi().act(actor,action,data));
    }
    if (url.pathname.startsWith('/api/match-three/')) {
      if (req.method==='GET' && url.pathname==='/api/match-three/leaderboard') {
        const minutes=url.searchParams.getAll('duration');
        const duration=minutes.length===1&&/^(3|5|10)$/.test(minutes[0])?Number(minutes[0]):null;
        return json(res,200,matchThreeApi().leaderboard(duration));
      }
      if(req.method==='GET' && url.pathname==='/api/match-three/current')return json(res,200,matchThreeApi().current(currentUser(req).id));
      if (req.method==='POST' && ['/api/match-three/start','/api/match-three/move','/api/match-three/finish'].includes(url.pathname)) {
        if(!sameOriginWrite(req))return json(res,403,{error:'不接受跨站游戏请求'});
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'请用 JSON 提交游戏请求'});
        if (Number(req.headers['content-length'])>1024)return json(res,413,{error:'游戏请求内容太长'},{Connection:'close'});
        const body=await readBody(req,1024);
        const viewer=currentUser(req);
        if(!viewer)return json(res,401,{error:'请先登录'});
        const operation=url.pathname.slice('/api/match-three/'.length);
        return json(res,200,matchThreeApi()[operation](viewer.id,body));
      }
      return json(res,404,{error:'没有这个游戏接口'});
    }
    if(url.pathname.startsWith('/api/diary/')){
      const viewer=currentUser(req), diary=store.diary;
      if(!viewer)return json(res,401,{error:'请先登录'});
      const action=url.pathname.slice('/api/diary/'.length);
      const method=req.method;
      const params=url.searchParams;
      if(method==='GET'&&action==='calendar')return json(res,200,diary.calendar(viewer.id,params.get('month')));
      if(method==='GET'&&action==='entry')return json(res,200,diary.entry(viewer.id,params.get('date'),params.get('side')));
      const writes=(method==='PUT'&&action==='entry')||
        (method==='DELETE'&&['entry','comments','annotations'].includes(action))||
        (method==='POST'&&['comments','annotations','reactions'].includes(action));
      if(!writes)return json(res,404,{error:'没有这个日记接口'});
      if(!sameOriginWrite(req))return json(res,403,{error:'不接受跨站日记请求'});
      if(method==='DELETE')return json(res,200,action==='entry'?diary.remove(viewer.id,params.get('date')):
        diary.removeNote(viewer.id,action==='comments'?'comment':'annotation',params.get('id')));
      if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'请用 JSON 提交日记'});
      const limit=32*1024;
      if(Number(req.headers['content-length'])>limit)return json(res,413,{error:'日记请求内容太长'},{Connection:'close'});
      const body=await readBody(req,limit), current=currentUser(req);
      if(current?.id!==viewer.id)return json(res,401,{error:'请先登录'});
      return json(res,200,method==='PUT'?diary.save(current.id,body):
        action==='reactions'?diary.react(current.id,body):diary.addNote(current.id,action==='comments'?'comment':'annotation',body));
    }
    if (req.method==='GET' && arcadeArt.has(url.pathname) && req.url.split('?')[0]===url.pathname) {
      const file=path.join(ROOT,'data','arcade-art',arcadeArt.get(url.pathname));
      let handle;
      try {
        const resolved=await fs.promises.realpath(file);
        if(path.relative(file,resolved)!=='')return json(res,404,{error:'角色图片尚未准备好'});
        handle=await fs.promises.open(file,'r');
        const facts=await handle.stat();
        const bytes=Buffer.alloc(16);
        const image=facts.isFile()&&facts.size>=20&&
          (await handle.read(bytes,0,bytes.length,0)).bytesRead===bytes.length&&
          mimeFromBytes(bytes)==='image/webp'&&['VP8 ','VP8L','VP8X'].includes(bytes.toString('ascii',12,16));
        if(!image){await handle.close();return json(res,404,{error:'角色图片尚未准备好'});}
        if(!sameLegacyPair()){await handle.close();return json(res,403,{error:'配对或登录状态已变化'});}
        const stream=handle.createReadStream({start:0});
        stream.on('error',()=>res.destroy());
        res.on('close',()=>stream.destroy());
        res.writeHead(200,{'Content-Type':'image/webp','Content-Length':facts.size,'Cache-Control':'private, no-store',
          'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',Vary:'Cookie'});
        return pipePrivateMedia(stream,res,sameLegacyPair);
      }catch(error){
        if(handle)await handle.close().catch(()=>{});
        if(['ENOENT','ENOTDIR','EISDIR'].includes(error.code))return json(res,404,{error:'角色图片尚未准备好'});
        throw error;
      }
    }
    if (req.method === 'GET' && playFiles.has(url.pathname)) {
      const file = path.join(ROOT, playFiles.get(url.pathname));
      const type = file.endsWith('.glb') ? 'model/gltf-binary' : 'text/javascript; charset=utf-8';
      let handle;
      try { handle = await fs.promises.open(file, 'r'); }
      catch (error) {
        if (error.code === 'ENOENT') return json(res,404,{error:'本地场景还没有准备好'});
        throw error;
      }
      if(!sameLegacyPair()){await handle.close();return json(res,403,{error:'配对或登录状态已变化'});}
      const stream = handle.createReadStream();
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      res.writeHead(200, { 'Content-Type':type, 'Cache-Control':'private, no-store',
        'X-Content-Type-Options':'nosniff', 'Cross-Origin-Resource-Policy':'same-origin', Vary:'Cookie' });
      return pipePrivateMedia(stream,res,sameLegacyPair);
    }
    if (url.pathname === '/api/danmaku' && ['GET','POST'].includes(req.method)) {
      if (req.method==='GET') return json(res,200,store.heroMessages.list(currentUser(req).id));
      if (Number(req.headers['content-length'])>4096) return json(res,413,{error:'弹幕请求内容太长'});
      const body=await readBody(req,4096);
      const user=currentUser(req);
      if (!user) return json(res,401,{error:'请先登录'});
      return json(res,201,store.heroMessages.send(user.id,body));
    }
    if (url.pathname === '/api/profile') {
      if (req.method==='GET') return json(res,200,publicProfile(currentUser(req)));
      if (req.method==='PATCH') return saveProfile(req,res,await readBody(req));
    }
    if (url.pathname === '/api/profile/avatar' && ['POST','DELETE'].includes(req.method)) {
      const upload=req.method==='POST' ? readAvatarBytes(await readBody(req)) : {};
      const user=currentUser(req);
      if(!user) return json(res,401,{error:'请先登录'});
      if(upload.error) return json(res,upload.status,{error:upload.error});
      replaceAvatar(user.id,upload.bytes,upload.mime);
      return json(res,200,publicProfile(user));
    }
    const avatarMatch=/^\/api\/profile\/avatar\/([^/]+)$/.exec(url.pathname);
    if (req.method==='GET' && avatarMatch) {
      let id;
      try { id=decodeURIComponent(avatarMatch[1]); }
      catch { return json(res,404,{error:'未设置头像'}); }
      const user=currentUser(req);
      if (!user) return json(res,401,{error:'请先登录'});
      if (id!==user.id && store.getPairIdentity(user.id)?.id!==id) return json(res,404,{error:'未设置头像'});
      return serveAvatar(res,id,()=>sessionOK()&&(id===user.id||sameLegacyPair()&&store.getPairIdentity(user.id)?.id===id));
    }
    if (req.method === 'GET' && url.pathname === '/api/hero-image') {
      const filename = store.getHeroImage();
      if (!filename) return json(res, 404, { error: '尚未设置首页主图' });
      const mime = Object.keys(MIME_EXT).find(type=>MIME_EXT[type]===path.extname(filename));
      let fd;
      try { fd = fs.openSync(path.join(MEDIA, filename), 'r'); }
      catch (error) {
        if (error.code === 'ENOENT') return json(res, 404, { error: '首页主图文件不存在' });
        throw error;
      }
      const stream = fs.createReadStream('', { fd });
      stream.on('error', error=>res.destroy(error));
      res.on('close', ()=>stream.destroy());
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Cookie' });
      return pipePrivateMedia(stream,res,req[afterRequestBody]);
    }
    if(url.pathname==='/api/couple-wheel'){
      if(req.method!=='GET')return json(res,405,{error:'游戏端只读'},{Allow:'GET'});
      if(!sameOriginWrite(req))return json(res,403,{error:'不能跨站访问转盘'});
      return json(res,200,store.coupleWheel.player(),{'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin',Vary:'Cookie'});
    }
    if (url.pathname === '/api/travel-checklist' && ['GET', 'POST'].includes(req.method)) {
      const sid = session(req);
      const actor = currentUser(req);
      if (!sid || !actor) return json(res,401,{error:'请先登录'});
      if (!sameOriginWrite(req)) return json(res,403,{error:'不能跨站访问旅行清单'});
      let body;
      if(req.method==='POST'){
        if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'请用 JSON 提交清单操作'});
        const limit=32*1024;
        if(Number(req.headers['content-length'])>limit)return json(res,413,{error:'清单请求内容过大'},{Connection:'close'});
        body=await readBody(req,limit);
        if(session(req)!==sid||currentUser(req)?.id!==actor.id)return json(res,401,{error:'请先登录'});
      }
      const privateHeaders={'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin',Vary:'Cookie'};
      try {
        const view=req.method==='POST'?store.travelChecklist.mutate(actor.id,body):store.travelChecklist.read(actor.id);
        view.me={...view.me,avatarUrl:avatarUrl(actor.id)};
        if(view.partner)view.partner={...view.partner,avatarUrl:avatarUrl(view.partner.id)};
        return json(res,200,view,privateHeaders);
      } catch(error) {
        if(!error.status)throw error;
        const extras=error.code==='travel-delete-confirmation'?{confirmToken:error.confirmToken,noteCount:error.noteCount}:{};
        return json(res,error.status,{error:error.message,...(error.code?{code:error.code}:{}),...extras},privateHeaders);
      }
    }
    if (url.pathname === '/api/together' && ['GET', 'POST'].includes(req.method)) {
      const id = session(req);
      const actorSession = id && sessions.get(id);
      const user = actorSession && store.getUserById(actorSession.userId);
      if (!user?.active) return json(res, 401, { error: '请先登录' });
      if (req.method==='POST' && !sameOriginWrite(req)) return json(res,403,{error:'不能跨站发送邀请或修改配对'});
      const togetherLimit=32*1024;
      if(req.method==='POST'&&Number(req.headers['content-length'])>togetherLimit)return json(res,413,{error:'请求内容过大'},{Connection:'close'});
      const body = req.method === 'POST' ? await readBody(req,togetherLimit) : undefined;
      if (req.method==='POST' && currentUser(req)?.id!==user.id) return json(res,401,{error:'请先登录'});
      if(['invite','accept','decline','cancel','unlink'].includes(body?.action)){
        const op={action:body.action};
        if(body.publicId!==undefined)op.publicId=body.publicId;
        if(body.action==='unlink')op.pairId=body.pair;
        try{store.together.pairingAction(user.id,op,()=>sameLegacyPair());}
        catch(error){
          const failure=publicPairingFailure(error?.status,error?.code);
          if(!failure)throw error;
          return json(res,failure[0],failure[1]);
        }
        if(body.action==='unlink'){clearPairPresence(pairAccess.pairId);arcadeOnline?.recheck();}
        return json(res,200,{pairChanged:true});
      }
      const pulse = body?.action === 'pulse';
      if (pulse && body.expectedUserId !== user.id) {
        return json(res,409,{error:'登录账号已变化，请刷新后重试',code:'presence-session-changed'});
      }
      const view=store.together(user.id, body, url.searchParams.get('view'),actorSession);
      view.me={...view.me,id:user.id,avatarUrl:avatarUrl(user.id)};
      const partner=view.partner?.active && store.getPairIdentity(user.id);
      if(partner) view.partner={...partner,avatarUrl:avatarUrl(partner.id)};
      else view.partner=view.partner || null;
      if(body?.action==='unlink')arcadeOnline?.recheck();
      if (body?.pair && (body.action === 'unlink' || (body.action === 'presence' && body.on === false))) {
        clearPairPresence(body.pair);
      }
      const allowed = Boolean(view.mutual && view.pair && partner?.id);
      const now = Date.now();
      if(body?.action==='activityConsent'&&body.on===false&&view.pair)
        for(const slot of sessions.values())if(slot.activityLog?.pair===view.pair)slot.activityLog.last=null;
      if (pulse && body.activity?.visible!==false && allowed) actorSession.presence = { pair:view.pair, until:now + PRESENCE_LEASE_MS };
      if (!allowed && view.pair) clearPairPresence(view.pair);
      // Visits remain the shared history; only a live authenticated session
      // can contribute to its and the header's current online indicator.
      const online = allowed ? onlineInPair(view.pair, now, user.id, partner.id) : new Set();
      view.partnerOnline = allowed && online.has(partner.id);
      if (view.presence) view.presence = allowed ? view.presence.map((entry,index) =>
        ({...entry,online:online.has(index === 0 ? user.id : partner.id)})) : null;
      return json(res,200,view);
    }
    if (url.pathname.startsWith('/api/admin/')) {
      if (!isAdmin(req)) return json(res, 403, { error: '只有管理员可以使用后台' });
      const adminSid=session(req),adminId=requestUser.id;
      const adminStillValid=()=>adminSid&&session(req)===adminSid&&currentUser(req)?.id===adminId&&isAdmin(req);
      const resetTarget=/^\/api\/admin\/users\/([^/]+)\/password-reset$/.exec(url.pathname);
      if(resetTarget)return await handleAdminPasswordReset(req,res,url,resetTarget[1],adminId,adminSid,adminStillValid);
      if(url.pathname==='/api/admin/couple-wheel'){
        const headers={'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin',Vary:'Cookie'};
        if(!sameOriginWrite(req))return json(res,403,{error:'不能跨站管理转盘'},headers);
        if(req.method==='GET')return json(res,200,store.coupleWheel.admin(),headers);
        if(req.method!=='POST')return json(res,405,{error:'没有这个转盘操作'},{...headers,Allow:'GET, POST'});
        if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'请用 JSON 提交转盘编辑'},headers);
        const sid=session(req), admin=currentUser(req);
        const limit=16*1024;
        if(Number(req.headers['content-length'])>limit)return json(res,413,{error:'转盘请求内容过大'},{...headers,Connection:'close'});
        const body=await readBody(req,limit);
        const current=currentUser(req);
        if(!sid||session(req)!==sid||!current||current.id!==admin?.id)return json(res,401,{error:'请先登录'},headers);
        if(current.role!=='admin')return json(res,403,{error:'只有管理员可以使用后台'},headers);
        try{
          return json(res,200,store.coupleWheel.change(body),headers);
        }catch(error){
          if(!error.status)throw error;
          return json(res,error.status,{error:error.message,...(error.code?{code:error.code}:{})},headers);
        }
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/database') {
        return json(res, 200, store.browseDatabase(url.searchParams));
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/overview') {
        if(!loginSource(req))return json(res,403,{error:'不接受跨站读取后台信息'},adminOverviewHeaders);
        if(!adminStillValid())return json(res,401,{error:'管理员会话已失效，请重新登录'},adminOverviewHeaders);
        const resetAvailable=Boolean(passwordResetSource(req));
        const users=store.listAdminAccounts().map(row=>adminAccountView(row,adminId,resetAvailable));
        return json(res,200,{...store.readState(),users},adminOverviewHeaders);
      }
      if (url.pathname === '/api/admin/hero-image' && req.method === 'POST') {
        const body = await readBody(req);
        if(!adminStillValid())return json(res,401,{error:'管理员会话已失效，请重新登录'});
        const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(typeof body?.data === 'string' ? body.data : '');
        if (!match || match[2].length % 4 !== 0) return json(res, 400, { error: '请选择 JPG、PNG、WebP 或 GIF 图片' });
        const bytes = Buffer.from(match[2], 'base64');
        if (bytes.length > 6 * 1024 * 1024) return json(res, 413, { error: '图片不能超过 6 MB' });
        const mime = mimeFromBytes(bytes);
        if (!mime || mime !== match[1]) return json(res, 400, { error: '图片格式校验失败' });
        return json(res, 200, updateHeroFile(bytes, mime));
      }
      if (url.pathname === '/api/admin/hero-image' && req.method === 'DELETE') {
        return json(res, 200, updateHeroFile(null));
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/logo') {
        const body = await readBody(req);
        if(!adminStillValid())return json(res,401,{error:'管理员会话已失效，请重新登录'}); const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
        if (!match) return json(res, 400, { error: '请选择 JPG、PNG、WebP 或 GIF 图片' });
        const bytes = Buffer.from(match[2], 'base64'); if (bytes.length > 6 * 1024 * 1024) return json(res, 413, { error: '图片不能超过 6 MB' });
        const mime = mimeFromBytes(bytes); if (!mime || mime !== match[1]) return json(res, 400, { error: '图片格式校验失败' });
        const ext = MIME_EXT[mime]; const oldExt = store.getSettings().logoExt;
        fs.writeFileSync(path.join(MEDIA, `site-logo${ext}`), bytes);
        if (oldExt && oldExt !== ext && Object.values(MIME_EXT).includes(oldExt)) { try { fs.unlinkSync(path.join(MEDIA, `site-logo${oldExt}`)); } catch {} }
        store.updateSettings({ logoExt: ext });
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/login-background') {
        const body = await readBody(req);
        if(!adminStillValid())return json(res,401,{error:'管理员会话已失效，请重新登录'}); const match = /^data:(image\/(?:jpeg|png|webp|gif)|video\/(?:mp4|webm));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
        if (!match) return json(res, 400, { error: '请选择 JPG、PNG、WebP、GIF、MP4 或 WebM 文件' });
        const bytes = Buffer.from(match[2], 'base64'); if (bytes.length > 30 * 1024 * 1024) return json(res, 413, { error: '背景文件不能超过 30 MB' });
        const mime = match[1];
        if (mime.startsWith('image/') && (!mimeFromBytes(bytes) || mimeFromBytes(bytes) !== mime)) return json(res, 400, { error: '图片格式校验失败' });
        if (mime === 'video/mp4' && bytes.subarray(4, 8).toString() !== 'ftyp') return json(res, 400, { error: 'MP4 文件格式校验失败' });
        const ext = BACKGROUND_EXT[mime]; const oldExt = store.getSettings().backgroundExt;
        fs.writeFileSync(path.join(MEDIA, `login-background${ext}`), bytes);
        if (oldExt && oldExt !== ext) { try { fs.unlinkSync(path.join(MEDIA, `login-background${oldExt}`)); } catch {} }
        store.updateSettings({ backgroundExt: ext, backgroundType: mime });
        return json(res, 200, { ok: true, type: mime });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/users') {
        const body = await readBody(req);
        if(!adminStillValid())return json(res,401,{error:'管理员会话已失效，请重新登录'}); const username = String(body.username || '').trim().toLowerCase(); const displayName = String(body.displayName || username).trim().slice(0, 60); const password = String(body.password || '');
        if (!/^[a-z0-9_-]{3,32}$/.test(username)) return json(res, 400, { error: '账号使用 3–32 位英文字母、数字、下划线或短横线' });
        if (password.length < 6) return json(res, 400, { error: '初始暗号至少 6 位' });
        if (store.findUserByUsername(username)) return json(res, 409, { error: '这个账号已存在' });
        const auth = passwordRecord(password); const user = { id: crypto.randomUUID(), username, displayName, role: 'user', active: true, ...auth }; const saved=store.addUser(user); return json(res, 201, { id: user.id, username, displayName, role: user.role, active: user.active, publicId:saved.publicId });
      }
      const match = /^\/api\/admin\/users\/([^/]+)$/.exec(url.pathname);
      if (match && req.method === 'PATCH') {
        const body = await readBody(req);
        if(!adminStillValid())return json(res,401,{error:'管理员会话已失效，请重新登录'}); const user = store.getUserById(match[1]); if (!user) return json(res, 404, { error: '账号不存在' });
        if(user.miniAccountOnly&&(body.password!==undefined||body.displayName!==undefined))
          return json(res,403,{error:'独立账号的密码和资料只能由本人管理'});
        const updates = {};
        if (typeof body.active === 'boolean') updates.active = body.active;
        if (body.displayName !== undefined) updates.displayName = String(body.displayName).trim().slice(0, 60);
        if (body.password !== undefined) { const password = String(body.password); if (password.length < 6) return json(res, 400, { error: '新暗号至少 6 位' }); Object.assign(updates, passwordRecord(password)); }
        const updated = store.updateUser(user.id, updates); if (!updated.active) for (const [sid, item] of sessions) if (item.userId === user.id) dropSession(sid);
        return json(res, 200, { id: updated.id, username: updated.username, displayName: updated.displayName, role: updated.role, active: updated.active });
      }
      if (match && req.method === 'DELETE') {
        const me = currentUser(req); if (match[1] === me.id) return json(res, 400, { error: '不能删除当前管理员账号' });
        const user = store.getUserById(match[1]); if (!user) return json(res, 404, { error: '账号不存在' });
        if(user.miniAccountOnly)return json(res,403,{error:'独立账号暂不支持通过旧后台删除'});
        const avatar=store.getUserAvatar(user.id);
        store.deleteUser(user.id);
        if (avatar) { try { fs.unlinkSync(path.join(MEDIA,avatar)); } catch {} }
        for (const [sid, item] of sessions) if (item.userId === user.id) dropSession(sid); return json(res, 200, { ok: true });
      }
      if (req.method === 'PATCH' && url.pathname === '/api/admin/settings') {
        const body = await readBody(req);
        if(!adminStillValid())return json(res,401,{error:'管理员会话已失效，请重新登录'});
        if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { error:'设置数据格式无效' });
        const changes = relationshipSettings(body);
        if (Object.hasOwn(body,'title')) changes.title = String(body.title || '小小的我们').trim().slice(0,60);
        if (Object.hasOwn(body,'welcome')) changes.welcome = String(body.welcome || '').trim().slice(0,120);
        if (Object.hasOwn(body,'subtitle')) changes.subtitle = String(body.subtitle || '').trim().slice(0,180);
        return json(res, 200, store.updateSettings(changes));
      }
      return json(res, 404, { error: '没有找到这个后台接口' });
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, store.readState());
    if (req.method === 'POST' && url.pathname === '/api/anniversaries') {
      const sid=session(req), actor=currentUser(req);
      const body = await readBody(req);
      if(!sid||!actor||session(req)!==sid||currentUser(req)?.id!==actor.id)return json(res,401,{error:'请先登录'});
      const title = String(body.title || '').trim().slice(0, 80); const date = String(body.date || ''); const note = String(body.note || '').trim().slice(0, 300);
      if (!title || !/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date))) return json(res, 400, { error: '请填写名称和有效日期' });
      const item = { id: crypto.randomUUID(), title, date, note }; store.addAnniversary(item,actor.id); return json(res, 201, item);
    }
    const anniversaryRoute=req.method==='PATCH' && /^\/api\/anniversaries\/([^/]+)$/.exec(url.pathname);
    if (anniversaryRoute) {
      if(!sameOriginWrite(req))return json(res,403,{error:'不能跨站编辑纪念日'});
      let id;
      try{id=decodeURIComponent(anniversaryRoute[1]);}
      catch{return json(res,400,{error:'纪念日编号无效'});}
      if(!id||id.length>256||/[\x00-\x1f\x7f/\\]/.test(id))return json(res,400,{error:'纪念日编号无效'});
      if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'请用 JSON 提交纪念日'});
      const limit=8192, actor=currentUser(req), sid=session(req);
      if(Number(req.headers['content-length'])>limit)return json(res,413,{error:'纪念日内容太大'},{Connection:'close'});
      const body=await readBody(req,limit);
      if(!actor||!sid||session(req)!==sid||currentUser(req)?.id!==actor.id)return json(res,401,{error:'请先登录'});
      const canonical=normalizeAnniversary(body);
      if(canonical.error)return json(res,400,{error:canonical.error});
      const updated=store.updateAnniversary(id,canonical.fields);
      return updated?json(res,200,updated):json(res,404,{error:'该纪念日不存在或已删除'});
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/anniversaries/')) {
      const id = url.pathname.split('/').pop(); store.deleteAnniversary(id); return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/photos') {
      const sid=session(req), actor=currentUser(req);
      const body=await readBody(req);
      if(!sid||!actor||session(req)!==sid||currentUser(req)?.id!==actor.id)return json(res,401,{error:'请先登录'});
      const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
      if (!match) return json(res, 400, { error: '请选择 JPG、PNG、WebP 或 GIF 图片' });
      const bytes = Buffer.from(match[2], 'base64'); if (bytes.length > 6 * 1024 * 1024) return json(res, 413, { error: '单张图片不能超过 6 MB' });
      const mime = mimeFromBytes(bytes); if (!mime || mime !== match[1]) return json(res, 400, { error: '图片格式校验失败' });
      const id = crypto.randomUUID(); fs.writeFileSync(path.join(MEDIA, id + MIME_EXT[mime]), bytes, { flag: 'wx' });
      const item = { id, name: String(body.name || '我们的照片').slice(0, 100), mime, createdAt: new Date().toISOString() };
      try { store.addPhoto(item,actor.id); } catch (error) { try { fs.unlinkSync(path.join(MEDIA, id + MIME_EXT[mime])); } catch {} throw error; }
      return json(res, 201, item);
    }
    const photoNameRoute=req.method==='PATCH' && /^\/api\/photos\/([^/]+)$/.exec(url.pathname);
    if (photoNameRoute) {
      let id;
      try { id=decodeURIComponent(photoNameRoute[1]); }
      catch { return json(res,400,{error:'照片编号无效'}); }
      if (!id || id.length>256) return json(res,400,{error:'照片编号无效'});
      if (Number(req.headers['content-length'])>4096) return json(res,413,{error:'改名请求内容太长'});
      const body=await readBody(req,4096);
      if (!isAuthed(req)) return json(res,401,{error:'请先登录'});
      if (!body || typeof body!=='object' || Array.isArray(body) ||
          !Object.hasOwn(body,'name') || Object.keys(body).length!==1) {
        return json(res,400,{error:'此次只可修改照片名称'});
      }
      if (typeof body.name!=='string' || body.name.length>512 ||
          /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(body.name.replace(/\u200D/g,''))) {
        return json(res,400,{error:'照片名称只能使用一行可见文字'});
      }
      const name=body.name.trim().normalize('NFC');
      if ([...name].length>100 || !/[\p{L}\p{N}\p{P}\p{S}]/u.test(name)) {
        return json(res,400,{error:'照片名称使用 1–100 个可见字符'});
      }
      const photo=store.renamePhoto(id,name);
      return photo ? json(res,200,photo) : json(res,404,{error:'照片不存在'});
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/photos/')) {
      const id = url.pathname.split('/').pop(); const item = store.getPhoto(id); if (!item) return json(res, 404, { error: '照片不存在' });
      res.writeHead(200, { 'Content-Type': item.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }); return pipePrivateMedia(fs.createReadStream(path.join(MEDIA, item.id + MIME_EXT[item.mime])),res,req[afterRequestBody]);
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/photos/')) {
      const id = url.pathname.split('/').pop(); const item = store.getPhoto(id);
      if (item) {
        try { fs.unlinkSync(path.join(MEDIA, item.id + MIME_EXT[item.mime])); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        store.deletePhoto(id);
      }
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: '没有找到这个页面' });
  } catch (error) { if (!res.headersSent) fail(res, error); else res.destroy(); }
});
const settleTimedMatchThree=()=>{
  try{store.matchThreeLeaderboard.settleExpired(Date.now());}
  catch(error){console.error('Timed match-three settlement:',error.code||error.name);}
};
settleTimedMatchThree();
const timedMatchThreeTimer=setInterval(settleTimedMatchThree,5000);
timedMatchThreeTimer.unref();
server.once('close',()=>{clearInterval(timedMatchThreeTimer);arcadeOnline?.close();});
server.listen(PORT, '127.0.0.1', () => console.log(`Couple site listening on 127.0.0.1:${PORT}`));
