'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { normalizeAnniversary } = require('./anniversary-fields');
const { normalizeProfileFields } = require('./profile-fields');
const store = require('./database');
let matchThree,arcadeOnline;
function arcadeApi(){
  return arcadeOnline??=require('./arcade-online').createArcadeOnline({
    pairFor:user=>store.getArcadePair(user),
    sessionValid:({userId,sessionId})=>{const item=sessions.get(sessionId);return item?.userId===userId&&item.expires>Date.now();},
    createGame:async()=>{const {createArcade}=await import('./public/arcade-engine.js');return createArcade({mode:'local'});},
  });
}
function matchThreeApi(){return matchThree ??= require('./match-three').createMatchThree(store.matchThreeLeaderboard);}

const ROOT = __dirname;
const MEDIA = store.MEDIA_DIR;
const PORT = Number(process.env.COUPLE_PORT || 3010);
const sessions = new Map();
const PRESENCE_LEASE_MS = 30_000;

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
    if ((item.userId === mine || item.userId === other) && item.expires > now &&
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
const assets = new Map([
  ['/space.css', 'text/css'], ['/together.js', 'text/javascript'],
  ['/motion.js', 'text/javascript'], ['/lake.svg', 'image/svg+xml'],
  ['/match-three.js', 'text/javascript'], ['/match-three.css', 'text/css'],
  ['/diary.js', 'text/javascript'], ['/diary.css', 'text/css'],
  ['/travel-checklist.js', 'text/javascript'], ['/travel-checklist.css', 'text/css'],
  ['/travel-checklist-manage.js', 'text/javascript'], ['/travel-checklist-manage.css', 'text/css'],
  ['/travel-note-gestures.js', 'text/javascript'],
  ['/arcade-engine.js', 'text/javascript'], ['/arcade.js', 'text/javascript'], ['/arcade.css', 'text/css'], ['/arcade-rig.js','text/javascript'], ['/arcade-sprites.js','text/javascript'],
  ['/album-glass.js', 'text/javascript'],
  ['/login-altcha.js', 'text/javascript'], ['/altcha-local.js', 'text/javascript'],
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
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('请求内容格式错误'), { status: 400 })); } });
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
function session(req) {
  const raw = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('couple_session='));
  const id = raw?.slice('couple_session='.length);
  const item = id && sessions.get(id);
  if (!item || item.expires < Date.now()) { if (id) dropSession(id); return null; }
  item.expires = Date.now() + 12 * 60 * 60 * 1000;
  return id;
}
function currentUser(req) { const id = session(req); const user = id ? store.getUserById(sessions.get(id)?.userId) : null; return user?.active ? user : null; }
function isAuthed(req) { return Boolean(currentUser(req)); }
function isAdmin(req) { return currentUser(req)?.role === 'admin'; }
function safeEqual(a, b) { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); }
function mimeFromBytes(buf) {
  if (buf.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]))) return 'image/jpeg';
  if (buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (buf.subarray(0,4).toString() === 'RIFF' && buf.subarray(8,12).toString() === 'WEBP') return 'image/webp';
  if (buf.subarray(0,3).toString() === 'GIF') return 'image/gif';
  return null;
}
function fail(res, error) { json(res, error.status || 500, { error: error.status ? error.message : '服务器暂时无法处理请求' }); }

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
function serveAvatar(res,id) {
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
  return stream.pipe(res);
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
    const keep=session(req);
    for(const [sid,item] of sessions) if(item.userId===user.id && sid!==keep) dropSession(sid);
  }
  return json(res,200,publicProfile(saved));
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
const miniHandler = mini.createApi({
  config: miniConfig,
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
    return item ? { sid, userId:item.userId } : null;
  },
  webSessionStillValid: ({sid,userId}) => {
    const item = sessions.get(sid);
    return item?.userId === userId && item.expires > Date.now();
  },
});
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith(mini.API)) {
      if (url.search) return json(res, 400, { error:'小程序接口不接收查询参数' });
      const rawUpload=req.method==='POST'&&[mini.API+'album/upload',mini.API+'home/hero/upload'].includes(url.pathname);
      const timelineWrite=req.method==='POST'&&(url.pathname===mini.API+'anniversaries/add'||url.pathname.startsWith(mini.API+'anniversaries/edit/'));
      const largeNativeText=req.method==='POST'&&[mini.API+'diary/save',mini.API+'travel-checklist/note'].includes(url.pathname);
      const bodyLimit=largeNativeText?32*1024:timelineWrite?8192:1024;
      if (!rawUpload&&Number(req.headers['content-length'])>bodyLimit) return json(res, 413, { error:'请求内容过长' });
      const [status,result,kind] = await miniHandler({ path:url.pathname.slice(mini.API.length), method:req.method,
        headers:req.headers, request:req, body:() => readBody(req,bodyLimit), bytes:() => miniMedia.readUpload(req) });
      if (status===200 && req.method==='GET' && url.pathname===mini.API+'link') {
        const nonce=crypto.randomBytes(16).toString('base64');
        res.writeHead(200,{
          'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
          'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
          'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        });
        return res.end(require('./miniprogram-link').page(nonce,result.bound,miniConfig?.localBridge===true));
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
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      return fs.createReadStream(path.join(ROOT, 'public', 'index.html')).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/admin') {
      if (!isAdmin(req)) { res.writeHead(302, { Location: '/' }); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(path.join(ROOT, 'public', 'admin.html')).pipe(res);
    }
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
      const replaced = session(req);
      if (replaced) dropSession(replaced);
      const sessionId = crypto.randomBytes(32).toString('hex');
      sessions.set(sessionId, { userId: user.id, expires: Date.now() + 12 * 60 * 60 * 1000 });
      cookie(res, sessionId, 12 * 60 * 60);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/logout') { const id = session(req); if (id) dropSession(id); cookie(res, '', 0); return json(res, 200, { ok: true }); }
    if (!isAuthed(req)) return json(res, 401, { error: '请先登录' });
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
          write:state=>{open();return !res.destroyed&&res.write('event: state\ndata: '+JSON.stringify(state)+'\n\n');},
          keep:()=>!res.destroyed&&res.write(': keepalive\n\n'),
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
        if(!currentUser(req)){await handle.close();return json(res,401,{error:'请先登录'});}
        const stream=handle.createReadStream({start:0});
        stream.on('error',()=>res.destroy());
        res.on('close',()=>stream.destroy());
        res.writeHead(200,{'Content-Type':'image/webp','Content-Length':facts.size,'Cache-Control':'private, no-store',
          'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',Vary:'Cookie'});
        return stream.pipe(res);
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
      const stream = handle.createReadStream();
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      res.writeHead(200, { 'Content-Type':type, 'Cache-Control':'private, no-store',
        'X-Content-Type-Options':'nosniff', 'Cross-Origin-Resource-Policy':'same-origin', Vary:'Cookie' });
      return stream.pipe(res);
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
      return serveAvatar(res,id);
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
      return stream.pipe(res);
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
    if (req.method === 'GET' && url.pathname === '/api/me') { const u = currentUser(req); return json(res, 200, publicProfile(u)); }
    if (url.pathname.startsWith('/api/admin/')) {
      if (!isAdmin(req)) return json(res, 403, { error: '只有管理员可以使用后台' });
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
      if (req.method === 'GET' && url.pathname === '/api/admin/overview') return json(res, 200, { users: store.listUsers().map(({ id, username, displayName, role, active }) => ({ id, username, displayName, role, active })), ...store.readState() });
      if (url.pathname === '/api/admin/hero-image' && req.method === 'POST') {
        const body = await readBody(req);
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
        const body = await readBody(req); const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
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
        const body = await readBody(req); const match = /^data:(image\/(?:jpeg|png|webp|gif)|video\/(?:mp4|webm));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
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
        const body = await readBody(req); const username = String(body.username || '').trim().toLowerCase(); const displayName = String(body.displayName || username).trim().slice(0, 60); const password = String(body.password || '');
        if (!/^[a-z0-9_-]{3,32}$/.test(username)) return json(res, 400, { error: '账号使用 3–32 位英文字母、数字、下划线或短横线' });
        if (password.length < 6) return json(res, 400, { error: '初始暗号至少 6 位' });
        if (store.findUserByUsername(username)) return json(res, 409, { error: '这个账号已存在' });
        const auth = passwordRecord(password); const user = { id: crypto.randomUUID(), username, displayName, role: 'user', active: true, ...auth }; const saved=store.addUser(user); return json(res, 201, { id: user.id, username, displayName, role: user.role, active: user.active, publicId:saved.publicId });
      }
      const match = /^\/api\/admin\/users\/([^/]+)$/.exec(url.pathname);
      if (match && req.method === 'PATCH') {
        const body = await readBody(req); const user = store.getUserById(match[1]); if (!user) return json(res, 404, { error: '账号不存在' });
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
        const avatar=store.getUserAvatar(user.id);
        store.deleteUser(user.id);
        if (avatar) { try { fs.unlinkSync(path.join(MEDIA,avatar)); } catch {} }
        for (const [sid, item] of sessions) if (item.userId === user.id) dropSession(sid); return json(res, 200, { ok: true });
      }
      if (req.method === 'PATCH' && url.pathname === '/api/admin/settings') {
        const body = await readBody(req);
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
      const body = await readBody(req); const title = String(body.title || '').trim().slice(0, 80); const date = String(body.date || ''); const note = String(body.note || '').trim().slice(0, 300);
      if (!title || !/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date))) return json(res, 400, { error: '请填写名称和有效日期' });
      const item = { id: crypto.randomUUID(), title, date, note }; store.addAnniversary(item,currentUser(req)?.id); return json(res, 201, item);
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
      const body = await readBody(req); const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
      if (!match) return json(res, 400, { error: '请选择 JPG、PNG、WebP 或 GIF 图片' });
      const bytes = Buffer.from(match[2], 'base64'); if (bytes.length > 6 * 1024 * 1024) return json(res, 413, { error: '单张图片不能超过 6 MB' });
      const mime = mimeFromBytes(bytes); if (!mime || mime !== match[1]) return json(res, 400, { error: '图片格式校验失败' });
      const id = crypto.randomUUID(); fs.writeFileSync(path.join(MEDIA, id + MIME_EXT[mime]), bytes, { flag: 'wx' });
      const item = { id, name: String(body.name || '我们的照片').slice(0, 100), mime, createdAt: new Date().toISOString() };
      try { store.addPhoto(item,currentUser(req)?.id); } catch (error) { try { fs.unlinkSync(path.join(MEDIA, id + MIME_EXT[mime])); } catch {} throw error; }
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
      res.writeHead(200, { 'Content-Type': item.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }); return fs.createReadStream(path.join(MEDIA, item.id + MIME_EXT[item.mime])).pipe(res);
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
