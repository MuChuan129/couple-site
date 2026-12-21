'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, 'data');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const DATABASE_PATH = path.join(DATA_DIR, 'site.db');
const IMAGE_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

fs.mkdirSync(MEDIA_DIR, { recursive: true });

const db = new DatabaseSync(DATABASE_PATH, { timeout: 5000 });
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
db.exec(`
  CREATE TABLE IF NOT EXISTS app_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS site_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    title TEXT NOT NULL DEFAULT '小小的我们',
    welcome TEXT NOT NULL DEFAULT '今天也要记得，喜欢你这件事。',
    subtitle TEXT NOT NULL DEFAULT '',
    logo_ext TEXT
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS anniversaries (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    date TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS photos (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    created_at TEXT NOT NULL,
    sort_order INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS anniversaries_date_idx ON anniversaries(date);
  CREATE INDEX IF NOT EXISTS photos_sort_idx ON photos(sort_order);
  INSERT OR IGNORE INTO site_settings (id) VALUES (1);
  PRAGMA user_version = 1;
`);
// Future, confirmed common-space creation only; do not synthesize dates for old imports.
for (const table of ['anniversaries','photos']) {
  if (!db.prepare('PRAGMA table_info('+table+')').all().some(row=>row.name==='home_action_at'))
    db.exec('ALTER TABLE '+table+' ADD COLUMN home_action_at INTEGER');
}
for (const column of ['background_ext', 'background_type', 'hero_image', 'relationship_start', 'relationship_timezone']) {
  if (!db.prepare('PRAGMA table_info(site_settings)').all().some(row => row.name === column)) {
    db.exec(`ALTER TABLE site_settings ADD COLUMN ${column} TEXT`);
  }
}

if (!db.prepare('PRAGMA table_info(users)').all().some(row => row.name === 'avatar_file')) {
  db.exec('ALTER TABLE users ADD COLUMN avatar_file TEXT');
}

if (!db.prepare('PRAGMA table_info(users)').all().some(row => row.name === 'gender')) {
  db.exec("ALTER TABLE users ADD COLUMN gender TEXT CHECK(gender IN ('male','female'))");
}

// New registrations have no access to legacy site-wide content. Scope is persisted.
if(!db.prepare('PRAGMA table_info(users)').all().some(row=>row.name==='mini_account_only'))
  db.exec('ALTER TABLE users ADD COLUMN mini_account_only INTEGER NOT NULL DEFAULT 0 CHECK(mini_account_only IN (0,1))');
if(!db.prepare('PRAGMA table_info(users)').all().some(row=>row.name==='auth_epoch'))
  db.exec('ALTER TABLE users ADD COLUMN auth_epoch INTEGER NOT NULL DEFAULT 0');
db.exec("CREATE TRIGGER IF NOT EXISTS users_auth_epoch AFTER UPDATE OF active, salt, password_hash, username ON users "+
  "WHEN NEW.active IS NOT OLD.active OR NEW.salt IS NOT OLD.salt OR NEW.password_hash IS NOT OLD.password_hash OR NEW.username IS NOT OLD.username "+
  "BEGIN UPDATE users SET auth_epoch=OLD.auth_epoch+1 WHERE id=NEW.id; END");

function readJsonIfPresent(filename, fallback) {
  const filePath = path.join(DATA_DIR, filename);
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function inTransaction(callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    callback();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function migrateLegacyJsonOnce() {
  const migrationName = 'import_legacy_json_v1';
  if (db.prepare('SELECT 1 FROM app_migrations WHERE name = ?').get(migrationName)) return;

  const state = readJsonIfPresent('state.json', {});
  const legacyConfig = readJsonIfPresent('config.json', null);
  let legacyUsers = readJsonIfPresent('users.json', null);
  if (!Array.isArray(legacyUsers)) {
    legacyUsers = legacyConfig?.salt && legacyConfig?.hash
      ? [{ id: 'admin', username: 'admin', displayName: '管理员', role: 'admin', active: true, ...legacyConfig }]
      : [];
  }

  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users (id, username, display_name, role, active, salt, password_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertAnniversary = db.prepare(`
    INSERT OR IGNORE INTO anniversaries (id, title, date, note, sort_order)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertPhoto = db.prepare(`
    INSERT OR IGNORE INTO photos (id, name, mime, created_at, sort_order)
    VALUES (?, ?, ?, ?, ?)
  `);

  inTransaction(() => {
    const settings = state.settings && typeof state.settings === 'object' ? state.settings : {};
    updateSettings(settings);

    for (const [index, user] of legacyUsers.entries()) {
      if (!user?.id || !user.username || !user.salt || !user.hash) continue;
      const role = user.role === 'admin' ? 'admin' : 'user';
      insertUser.run(
        String(user.id), String(user.username).trim().toLowerCase(),
        String(user.displayName || user.username), role, user.active === false ? 0 : 1,
        String(user.salt), String(user.hash),
      );
    }

    if (Array.isArray(state.anniversaries)) {
      state.anniversaries.forEach((item, index) => {
        if (!item?.id || !item.title || !item.date) return;
        insertAnniversary.run(String(item.id), String(item.title), String(item.date), String(item.note || ''), index);
      });
    }

    if (Array.isArray(state.photos)) {
      state.photos.forEach((item, index) => {
        const extension = IMAGE_EXTENSIONS[item?.mime];
        if (!item?.id || !extension) return;
        if (!fs.existsSync(path.join(MEDIA_DIR, `${item.id}${extension}`))) return;
        insertPhoto.run(String(item.id), String(item.name || '我们的照片'), item.mime, String(item.createdAt || new Date(0).toISOString()), index);
      });
    }

    db.prepare('INSERT INTO app_migrations (name, applied_at) VALUES (?, ?)')
      .run(migrationName, new Date().toISOString());
  });
}

function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    active: Boolean(row.active),
    salt: row.salt,
    hash: row.password_hash,
    gender: row.gender || null,
    publicId: accountIds.get(row.id),
    ...(row.mini_account_only===1?{miniAccountOnly:true}:{}),
    authEpoch:row.auth_epoch??0,
  };
}

function mapAnniversary(row) {
  return { id: row.id, title: row.title, date: row.date, note: row.note };
}

function mapPhoto(row) {
  return { id: row.id, name: row.name, mime: row.mime, createdAt: row.created_at };
}

function getSettings() {
  const row = db.prepare('SELECT title, welcome, subtitle, logo_ext, background_ext, background_type, hero_image, relationship_start, relationship_timezone FROM site_settings WHERE id = 1').get();
  return {
    title: row.title,
    welcome: row.welcome,
    subtitle: row.subtitle,
    ...(row.logo_ext ? { logoExt: row.logo_ext } : {}),
    ...(row.background_ext ? { backgroundExt: row.background_ext, backgroundType: row.background_type } : {}),
    ...(row.hero_image ? { heroImageUrl: '/api/hero-image' } : {}),
    ...(row.relationship_start && row.relationship_timezone ? { relationshipStart: row.relationship_start, relationshipTimezone: row.relationship_timezone } : {}),
  };
}

function updateSettings(values) {
  const current = getSettings();
  const next = {
    title: values.title === undefined ? current.title : String(values.title),
    welcome: values.welcome === undefined ? current.welcome : String(values.welcome),
    subtitle: values.subtitle === undefined ? current.subtitle : String(values.subtitle),
    logoExt: values.logoExt === undefined ? current.logoExt : values.logoExt,
    backgroundExt: values.backgroundExt === undefined ? current.backgroundExt : values.backgroundExt,
    backgroundType: values.backgroundType === undefined ? current.backgroundType : values.backgroundType,
    relationshipStart: values.relationshipStart === undefined ? current.relationshipStart : values.relationshipStart,
    relationshipTimezone: values.relationshipTimezone === undefined ? current.relationshipTimezone : values.relationshipTimezone,
  };
  db.prepare(`
    UPDATE site_settings SET title = ?, welcome = ?, subtitle = ?, logo_ext = ?, background_ext = ?, background_type = ?, relationship_start = ?, relationship_timezone = ? WHERE id = 1
  `).run(next.title, next.welcome, next.subtitle, next.logoExt || null, next.backgroundExt || null, next.backgroundType || null, next.relationshipStart || null, next.relationshipTimezone || null);
  return getSettings();
}

// These files never participate in the public login-media routes or in the photo album.
function getMiniHomePresentation() {
  const cfg=db.prepare('SELECT title,relationship_start AS start,relationship_timezone AS zone FROM site_settings WHERE id=1').get();
  let time=NaN;
  if(cfg?.zone&&typeof cfg.start==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?Z$/.test(cfg.start)){
    const candidate=Date.parse(cfg.start);
    if(Number.isFinite(candidate)&&new Date(candidate).toISOString().startsWith(cfg.start.slice(0,16)))time=candidate;
  }
  if(!Number.isFinite(time)){
    // The same narrow fallback as the original homepage, without reading dates unrelated to the timer.
    const rows=db.prepare('SELECT date FROM anniversaries WHERE title=? LIMIT 2').all('相恋时间');
    const value=rows.length===1?rows[0].date:'',civil=Date.parse(value+'T00:00:00Z');
    if(/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(civil)&&new Date(civil).toISOString().slice(0,10)===value)
      time=civil-8*3600000;
  }
  return {title:typeof cfg?.title==='string'?cfg.title.slice(0,120):'',
    relationshipStart:Number.isFinite(time)?new Date(time).toISOString():null};
}

function getHeroImage() {
  const row = db.prepare('SELECT hero_image FROM site_settings WHERE id = 1').get();
  return /^hero-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:jpg|png|webp|gif)$/.test(row.hero_image || '') ? row.hero_image : null;
}
function setHeroImage(filename) {
  if (filename !== null && !/^hero-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:jpg|png|webp|gif)$/.test(filename)) {
    throw new Error('Invalid hero image filename');
  }
  db.prepare('UPDATE site_settings SET hero_image = ? WHERE id = 1').run(filename);
}

function listUsers() {
  return db.prepare('SELECT id, username, display_name, role, active, salt, password_hash, gender FROM users ORDER BY rowid')
    .all().map(mapUser);
}

// Administrative display projection only. Credential columns and binding identifiers
// are intentionally never selected. A retired/missing public ID cannot form a visible relation.
function listAdminAccounts(){
  const hasBindingTable=Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='mini_identity_bindings'").get());
  const bound=hasBindingTable?'EXISTS (SELECT 1 FROM mini_identity_bindings wb WHERE wb.user_id=u.id)':'0';
  const rows=db.prepare(`WITH
    members(owner,other) AS (SELECT a,b FROM pairs UNION ALL SELECT b,a FROM pairs),
    degrees AS (SELECT owner,count(*) AS n FROM members GROUP BY owner),
    eligible AS (
      SELECT u.id,u.gender,u.display_name AS displayName,c.code AS publicId
      FROM users u JOIN public_account_ids c ON c.owner=u.id AND c.retired=0
      WHERE u.active=1 AND u.gender IN ('male','female')
    ),
    effective_pairs AS (
      SELECT m.owner,peer.displayName,peer.publicId
      FROM members m
      JOIN eligible self ON self.id=m.owner
      JOIN eligible peer ON peer.id=m.other AND peer.gender<>self.gender
      JOIN degrees src ON src.owner=m.owner AND src.n=1
      JOIN degrees dst ON dst.owner=m.other AND dst.n=1
    ),
    effective_invites AS (
      SELECT r.sender FROM pair_requests r
      JOIN eligible sender ON sender.id=r.sender
      JOIN eligible receiver ON receiver.id=r.recipient AND receiver.gender<>sender.gender
      WHERE r.sender<>r.recipient
      AND NOT EXISTS (SELECT 1 FROM degrees WHERE owner=r.sender OR owner=r.recipient)
    )
    SELECT u.id,u.username,u.display_name AS displayName,u.role,u.active,
      c.code AS publicId,p.displayName AS partnerName,p.publicId AS partnerPublicId,
      CASE WHEN p.owner IS NOT NULL THEN 'paired'
        WHEN i.sender IS NOT NULL THEN 'pending' ELSE 'unpaired' END AS pairStatus,
      ${bound} AS wechatBound,
      (u.role='user' AND u.mini_account_only=0) AS mayManageCredentials
    FROM users u
    LEFT JOIN public_account_ids c ON c.owner=u.id AND c.retired=0
    LEFT JOIN effective_pairs p ON p.owner=u.id
    LEFT JOIN effective_invites i ON i.sender=u.id
    ORDER BY u.rowid`).all();
  return rows.map(row=>({
    id:row.id,username:row.username,displayName:row.displayName,role:row.role,
    active:Boolean(row.active),publicId:row.publicId,
    canResetPassword:Boolean(row.mayManageCredentials),canDelete:Boolean(row.mayManageCredentials),
    pairing:{status:row.pairStatus,partner:row.pairStatus==='paired'
      ?{displayName:row.partnerName,publicId:row.partnerPublicId}:null},
    // Older and current binding rows do not record when confirmation happened.
    wechat:{bound:Boolean(row.wechatBound),boundAt:null},
  }));
}

function getUserById(id) {
  return mapUser(db.prepare('SELECT id, username, display_name, role, active, salt, password_hash, gender, mini_account_only, auth_epoch FROM users WHERE id = ?').get(id));
}

function findUserByUsername(username) {
  return mapUser(db.prepare('SELECT id, username, display_name, role, active, salt, password_hash, gender, mini_account_only, auth_epoch FROM users WHERE username = ? COLLATE NOCASE').get(username));
}

function addUser(user) {
  inTransaction(() => {
    db.prepare(`
    INSERT INTO users (id, username, display_name, role, active, salt, password_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(user.id, user.username, user.displayName, user.role, user.active ? 1 : 0, user.salt, user.hash);
    accountIds.allocate(user.id);
  });
  return getUserById(user.id);
}

function registerWebAccount({id,username,displayName,salt,hash,gender}){
  if(gender!=='male'&&gender!=='female')return null;
  const {normalizeUsername,isReservedUsername}=require('./web-registration-fields');
  const name=normalizeUsername(username);
  if(name===null||isReservedUsername(name))return null;
  // These are internal, pre-derived password records, never client-provided hashes.
  const nickname=typeof displayName==='string'?displayName.trim():'';
  if(typeof id!=='string'||!id||!nickname||nickname.length>32||/[<>\p{Cc}\p{Cf}]/u.test(nickname)||
    typeof salt!=='string'||!(/^[a-f0-9]{32}$/).test(salt)||
    typeof hash!=='string'||!(/^[a-f0-9]{128}$/).test(hash))
    throw new TypeError('Invalid web registration record');
  let account;
  try{
    inTransaction(()=>{
      // Always an isolated ordinary account. A matching name is a conflict, never an update or a link.
      db.prepare("INSERT INTO users(id,username,display_name,role,active,salt,password_hash,gender,mini_account_only) VALUES(?,?,?,'user',1,?,?,?,1)")
        .run(id,name,nickname,salt,hash,gender);
      try{accountIds.allocate(id);}
      catch(error){
        if(error.status===409)throw Object.assign(new Error('三位账号 ID 已分配完，暂时无法创建新账号',{cause:error}),
          {status:409,code:'web-register-id-exhausted'});
        throw error;
      }
      const {salt:_salt,hash:_hash,...registered}=getUserById(id);
      account=registered;
    });
  }catch(error){if([1555,2067].includes(error.errcode))return null;throw error;}
  return account;
}

function registerMiniAccount(fields,digest,version){
  try {
    inTransaction(()=>{
      // The users username and binding digest each have a unique index. Neither is ever merged.
      db.prepare("INSERT INTO users(id,username,display_name,role,active,salt,password_hash,mini_account_only) VALUES(?,?,?,'user',1,?,?,1)")
        .run(fields.id,fields.username,fields.displayName,fields.salt,fields.hash);
      db.prepare('INSERT INTO mini_identity_bindings(user_id,openid_digest,version) VALUES(?,?,?)')
        .run(fields.id,digest,version);
      // An immutable invitation ID does not grant access or create a relationship.
      accountIds.allocate(fields.id);
    });
  }catch(error){if([1555,2067].includes(error.errcode))return null;throw error;}
  return getUserById(fields.id);
}
const WEB_RESET_LIFETIME=15*60_000;
const WEB_RESET_DIGEST=/^[0-9a-f]{64}$/;

function initializePasswordResetCodes(){
  db.exec(`CREATE TABLE IF NOT EXISTS web_password_reset_codes (
    user_id TEXT NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    digest TEXT NOT NULL UNIQUE CHECK(length(digest)=64 AND digest NOT GLOB '*[^0-9a-f]*'),
    auth_epoch INTEGER NOT NULL CHECK(typeof(auth_epoch)='integer' AND auth_epoch>=0),
    issued_at INTEGER NOT NULL CHECK(typeof(issued_at)='integer' AND issued_at>0),
    expires_at INTEGER NOT NULL CHECK(typeof(expires_at)='integer'
      AND expires_at>issued_at AND expires_at-issued_at<=900000)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS web_password_reset_expiry ON web_password_reset_codes(expires_at);
  CREATE TRIGGER IF NOT EXISTS revoke_web_reset_on_credentials_change
  AFTER UPDATE OF active,username,salt,password_hash,auth_epoch,role ON users
  WHEN NEW.active IS NOT OLD.active OR NEW.username COLLATE BINARY IS NOT OLD.username
    OR NEW.salt IS NOT OLD.salt OR NEW.password_hash IS NOT OLD.password_hash
    OR NEW.auth_epoch IS NOT OLD.auth_epoch OR NEW.role IS NOT OLD.role
  BEGIN DELETE FROM web_password_reset_codes WHERE user_id=OLD.id; END;`);
}

function issuePasswordResetCode({issuerId,userId,digest,now,expiresAt}){
  if(typeof issuerId!=='string'||!issuerId||typeof userId!=='string'||!userId||issuerId===userId||
      typeof digest!=='string'||!WEB_RESET_DIGEST.test(digest)||!Number.isSafeInteger(now)||now<=0||
      !Number.isSafeInteger(expiresAt)||expiresAt<=now||expiresAt-now>WEB_RESET_LIFETIME)return null;
  let issued=null;
  inTransaction(()=>{
    const startedAt=Math.max(now,Date.now());
    if(expiresAt<=startedAt)return;
    if(!db.prepare("SELECT 1 FROM users WHERE id=? AND role='admin' AND active=1 AND mini_account_only=0").get(issuerId))return;
    const target=db.prepare("SELECT auth_epoch FROM users WHERE id=? AND id<>'admin' AND role='user' AND active=1").get(userId);
    if(!target)return;

    // Create storage only on authorized issuance, not when probing an unknown code.
    initializePasswordResetCodes();
    if(db.prepare('SELECT 1 FROM web_password_reset_codes WHERE digest=?').get(digest))return;
    // At most one row per user; prune the expired index only on authorized issuance.
    db.prepare('DELETE FROM web_password_reset_codes WHERE expires_at<=?').run(startedAt);
    db.prepare(`INSERT INTO web_password_reset_codes(user_id,digest,auth_epoch,issued_at,expires_at)
      VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET digest=excluded.digest,
      auth_epoch=excluded.auth_epoch,issued_at=excluded.issued_at,expires_at=excluded.expires_at`)
      .run(userId,digest,target.auth_epoch,startedAt,expiresAt);
    issued={expiresAt};
  });
  return issued;
}

function redeemPasswordResetCode({digest,salt,hash,now}){
  if(typeof digest!=='string'||!WEB_RESET_DIGEST.test(digest)||
      typeof salt!=='string'||!(/^[0-9a-f]{32}$/).test(salt)||
      typeof hash!=='string'||!(/^[0-9a-f]{128}$/).test(hash)||!Number.isSafeInteger(now)||now<=0)return null;
  let userId=null;
  inTransaction(()=>{
    if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='web_password_reset_codes'").get())return;
    const checkedAt=Math.max(now,Date.now());
    const code=db.prepare(`SELECT r.user_id,r.auth_epoch
      FROM web_password_reset_codes r JOIN users u ON u.id=r.user_id AND u.auth_epoch=r.auth_epoch
      WHERE r.digest=? AND r.issued_at<=? AND r.expires_at>?
        AND u.id<>'admin' AND u.active=1 AND u.role='user'`).get(digest,checkedAt,checkedAt);
    if(!code)return;

    // Both operations are inside BEGIN IMMEDIATE. No old credentials are read,
    // and if the write fails the code is restored by the transaction rollback.
    if(db.prepare('DELETE FROM web_password_reset_codes WHERE digest=? AND user_id=?').run(digest,code.user_id).changes!==1)return;
    const result=db.prepare(`UPDATE users SET salt=?,password_hash=?,auth_epoch=auth_epoch+1
      WHERE id=? AND active=1 AND role='user' AND auth_epoch=?`).run(salt,hash,code.user_id,code.auth_epoch);
    if(result.changes!==1)throw new Error('Password reset credential update did not complete');
    userId=code.user_id;
  });
  return userId;
}

function updateUser(id, values) {
  const user = getUserById(id);
  if (!user) return null;
  db.prepare(`
    UPDATE users SET display_name = ?, active = ?, salt = ?, password_hash = ? WHERE id = ?
  `).run(
    values.displayName === undefined ? user.displayName : values.displayName,
    values.active === undefined ? (user.active ? 1 : 0) : (values.active ? 1 : 0),
    values.salt === undefined ? user.salt : values.salt,
    values.hash === undefined ? user.hash : values.hash,
    id,
  );
  return getUserById(id);
}

// Avatars remain outside the static assets and public login media.
const AVATAR_FILE = /^avatar-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:jpg|png|webp|gif)$/;
function getUserAvatar(id) {
  const file=db.prepare('SELECT avatar_file FROM users WHERE id=?').get(id)?.avatar_file;
  return file && AVATAR_FILE.test(file) ? file : null;
}

function setUserAvatar(id,file) {
  if (file !== null && !AVATAR_FILE.test(file)) throw new Error('Invalid avatar filename');
  return db.prepare('UPDATE users SET avatar_file=? WHERE id=? AND active=1').run(file,id).changes > 0;
}

function getPairIdentity(id) {
  return db.prepare(`
    SELECT u.id,u.username,u.display_name AS name,u.active,u.gender,x.code AS publicId
    FROM pairs p
    JOIN users me ON me.id=? AND me.active=1
    JOIN users u ON u.id=CASE WHEN p.a=me.id THEN p.b ELSE p.a END
    JOIN public_account_ids x ON x.owner=u.id AND x.retired=0
    WHERE (p.a=me.id OR p.b=me.id) AND u.active=1
      AND me.gender IN ('male','female') AND u.gender IN ('male','female') AND me.gender<>u.gender
      AND (SELECT count(*) FROM pairs q WHERE q.a IN (p.a,p.b) OR q.b IN (p.a,p.b))=1
  `).get(id) || null;
}

function getArcadePair(id){
  const rows=db.prepare(`
    SELECT p.id,peer.id AS other,me.gender
    FROM pairs p JOIN users me ON me.id=? AND me.active=1
    JOIN users peer ON peer.id=CASE WHEN p.a=me.id THEN p.b ELSE p.a END AND peer.active=1
    WHERE (p.a=me.id OR p.b=me.id) AND me.gender IN ('male','female') AND peer.gender IN ('male','female')
      AND me.gender<>peer.gender LIMIT 2
  `).all(id);
  if(rows.length!==1)return null;
  return db.prepare('SELECT count(*) AS n FROM pairs WHERE a=? OR b=?').get(rows[0].other,rows[0].other).n===1?rows[0]:null;
}

function changeOwnProfile(id,changes,{keepRelations=false,expectedIdentity}={}) {
  let result=null;
  inTransaction(() => {
    if(keepRelations){
      const self=db.prepare(`SELECT u.username,u.display_name AS displayName,u.gender,p.code AS publicId
        FROM users u JOIN public_account_ids p ON p.owner=u.id AND p.retired=0
        WHERE u.id=? AND u.active=1`).get(id);
      if(!self||self.username!==expectedIdentity?.username||self.publicId!==expectedIdentity?.publicId)return;
      const gender=Object.hasOwn(changes,'gender')?changes.gender:self.gender;
      const name=changes.displayName??self.displayName;
      const paired=Boolean(db.prepare('SELECT 1 FROM pairs WHERE a=? OR b=? LIMIT 1').get(id,id));
      if(gender!==self.gender&&paired)
        throw Object.assign(new Error('已有配对时不能更改性别'),{status:409,code:'mini-profile-gender-locked'});
      if(name!==self.displayName||gender!==self.gender)
        db.prepare('UPDATE users SET display_name=?,gender=? WHERE id=? AND active=1').run(name,gender,id);
      result={displayName:name,gender,publicId:self.publicId,paired};
      return;
    }
    const user=getUserById(id);
    if (!user?.active) return;
    const gender=Object.hasOwn(changes,'gender') ? changes.gender : user.gender;
    const changed=gender!==user.gender;
    if (changed && getPairIdentity(id)) {
      throw Object.assign(new Error('与另一半已建立关联，解除关联后才能更改性别'), {status:409});
    }
    db.prepare('UPDATE users SET username=?,display_name=?,salt=?,password_hash=?,gender=? WHERE id=? AND active=1').run(
      changes.username ?? user.username, changes.displayName ?? user.displayName,
      changes.salt ?? user.salt, changes.hash ?? user.hash, gender, id);
    // A paused older pair needs fresh consent after self-declaration; retain its relationship and records.
    if (changed) db.prepare('UPDATE pair_consent SET periods=0,presence=0 WHERE pair IN (SELECT id FROM pairs WHERE a=? OR b=?)').run(id,id);
    result=getUserById(id);
  });
  return result;
}

function deleteUser(id) {
  return db.prepare('DELETE FROM users WHERE id = ?').run(id).changes > 0;
}

function readState() {
  return {
    settings: getSettings(),
    anniversaries: db.prepare('SELECT id, title, date, note FROM anniversaries ORDER BY sort_order, rowid').all().map(mapAnniversary),
    photos: db.prepare('SELECT id, name, mime, created_at FROM photos ORDER BY sort_order, rowid').all().map(mapPhoto),
  };
}

function homeActionTime(actor) {
  if(process.env.COUPLE_MINI_HOME_ACTIVITY!=='enabled'||typeof actor!=='string')return null;
  const confirmed=db.prepare("SELECT 1 FROM users u JOIN public_account_ids p ON p.owner=u.id AND p.retired=0 WHERE u.id=? AND u.active=1 AND u.mini_account_only=0 AND p.code IN (520,521)").get(actor);
  return confirmed?Date.now():null;
}
function getMiniHomeSharedActions(cutoff,before) {
  return db.prepare("SELECT kind,at FROM (SELECT 'anniversary-create' AS kind,home_action_at AS at FROM anniversaries UNION ALL SELECT 'photo-upload' AS kind,home_action_at AS at FROM photos) WHERE at>? AND at<=? ORDER BY at DESC LIMIT 6").all(cutoff,before);
}
function addAnniversary(item,actor) {
  const sortOrder = db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM anniversaries').get().value;
  db.prepare('INSERT INTO anniversaries (id, title, date, note, sort_order, home_action_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(item.id, item.title, item.date, item.note, sortOrder, homeActionTime(actor));
  return item;
}

function updateAnniversary(id, {title,date,note}) {
  const row=db.prepare(
    'UPDATE anniversaries SET title=?,date=?,note=? WHERE id=? RETURNING id,title,date,note'
  ).get(title,date,note,id);
  return row ? mapAnniversary(row) : null;
}

function deleteAnniversary(id) {
  return db.prepare('DELETE FROM anniversaries WHERE id = ?').run(id).changes > 0;
}

function getPhoto(id) {
  const row=db.prepare('SELECT id, name, mime, created_at FROM photos WHERE id = ?').get(id);
  return row?mapPhoto(row):null;
}

function addPhoto(item,actor) {
  const sortOrder = db.prepare('SELECT COALESCE(MIN(sort_order), 0) - 1 AS value FROM photos').get().value;
  db.prepare('INSERT INTO photos (id, name, mime, created_at, sort_order, home_action_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(item.id, item.name, item.mime, item.createdAt, sortOrder, homeActionTime(actor));
  return item;
}

function renamePhoto(id,name) {
  const row=db.prepare(
    'UPDATE photos SET name = ? WHERE id = ? RETURNING id, name, mime, created_at'
  ).get(name,id);
  return row ? mapPhoto(row) : null;
}

function deletePhoto(id) {
  return db.prepare('DELETE FROM photos WHERE id = ?').run(id).changes > 0;
}

migrateLegacyJsonOnce();
const accountIds = require('./account-ids').initializeAccountIds(db,inTransaction);

// Only explicitly listed columns may appear in results, metadata or searches.
const visibleTables = new Map([
  ['users', ['用户账号', { username:'账号', display_name:'昵称', role:'角色', active:'启用状态', id:'编号' }]],
  ['anniversaries', ['纪念日', { title:'名称', date:'日期', note:'备注', sort_order:'排序', id:'编号' }]],
  ['photos', ['相册', { name:'照片名', mime:'格式', created_at:'上传时间', sort_order:'排序', id:'编号' }]],
  ['site_settings', ['首页设置', { title:'标题', subtitle:'副标题', welcome:'欢迎语', logo_ext:'图片扩展名', id:'编号' }]],
  ['app_migrations', ['数据迁移', { name:'迁移名称', applied_at:'执行时间' }]],
]);

function browseDatabase(params) {
  const table = params.get('table') ?? 'users';
  const field = params.get('field') || '';
  const q = (params.get('q') || '').trim();
  const value = params.get('value') || '';
  const labels = visibleTables.get(table)?.[1];
  if (!labels || (field && !Object.hasOwn(labels, field)) || (!field && value)
      || q.length > 100 || value.length > 200) {
    throw Object.assign(new Error('表名、字段或查询内容无效'), { status: 400 });
  }
  const keys = Object.keys(labels);
  const meta = db.prepare('SELECT name, type, pk, "notnull" AS required FROM pragma_table_info(?)').all(table);
  const columns = keys.map(key => ({ ...meta.find(c => c.name === key), label: labels[key] }));
  const tables = Array.from(visibleTables, ([name, [label]]) => ({
    name, label, count: db.prepare('SELECT count(*) AS n FROM ' + name).get().n,
  }));
  const conditions = [], args = [];
  if (q) {
    conditions.push('(' + keys.map(k => 'instr(lower(CAST(' + k + ' AS TEXT)), lower(?)) > 0').join(' OR ') + ')');
    args.push(...keys.map(() => q));
  }
  if (value) {
    conditions.push('CAST(' + field + ' AS TEXT) = ?');
    args.push(value);
  }
  const from = ' FROM ' + table + (conditions.length ? ' WHERE ' + conditions.join(' AND ') : '');
  const total = db.prepare('SELECT count(*) AS n' + from).get(...args).n;
  const size = [10, 25, 50].includes(Number(params.get('size'))) ? Number(params.get('size')) : 10;
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(params.get('page'))) || 1));
  const order = labels.sort_order ? 'sort_order, id' : columns.find(c => c.pk).name;
  const rows = db.prepare('SELECT ' + keys.join(', ') + from + ' ORDER BY ' + order + ' LIMIT ? OFFSET ?')
    .all(...args, size, (page - 1) * size);
  return { tables, columns, rows, total, pages, page };
}

const together = require('./together')(db, inTransaction,{accountIds});
// Install unlink revocation before any requests, including the first request
// after upgrading a database with personal diaries already in it.
if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='couple_space_entries_v1'").get())
  require('./personal-space').installRevocations(db);
const spaceGames=new Map();
function spaceGame(actor,pairId){
  const access=together.pairAccess(actor);
  const space=together.spaceFor(pairId,actor);
  if(!space||access.kind!=='shared'||access.pairId!==pairId)
    throw Object.assign(new Error('配对已变化'),{status:409});
  if(!spaceGames.has(space)){
    const scores=require('./match-three-leaderboard')(db,space);
    // Runs and scores are durable. Bound the number of cached handlers.
    if(spaceGames.size>=512)spaceGames.delete(spaceGames.keys().next().value);
    spaceGames.set(space,require('./match-three').createMatchThree(scores));
  }
  return spaceGames.get(space);
}
const heroMessages = require('./hero-messages')(db, inTransaction);

module.exports = {
  registerWebAccount,
  registerMiniAccount,
  issuePasswordResetCode,
  redeemPasswordResetCode,
  getPairAccess: id=>together.pairAccess(id),
  spaceGame,
  spaceContent:(owner,pairId,valid)=>require('./space-content')(db,inTransaction,together,owner,pairId,valid),
  createPersonalSpaceStore:()=>require('./personal-space').createStore(db,inTransaction,{
    access:together.pairAccess,spaceFor:together.spaceFor,status:together.pairingStatus,action:together.pairingAction,
    profile:(id,{displayName,gender},valid)=>{
      inTransaction(()=>{
        if(!valid()||!db.prepare('SELECT 1 FROM users WHERE id=? AND active=1').get(id))
          throw Object.assign(new Error('登录已失效'),{status:401});
        const current=db.prepare('SELECT gender FROM users WHERE id=?').get(id);
        if(current.gender!==gender && db.prepare('SELECT 1 FROM pairs WHERE a=? OR b=?').get(id,id))
          throw Object.assign(new Error('请先解除配对，再修改性别'),{status:409});
        if(!accountIds.get(id))accountIds.allocate(id); // pre-feature accounts: opt in by saving profile
        db.prepare('UPDATE users SET display_name=?,gender=? WHERE id=? AND active=1').run(displayName,gender,id);
        if(current.gender!==gender)db.prepare('DELETE FROM pair_requests WHERE sender=? OR recipient=?').run(id,id);
      });
      return together.pairingStatus(id,valid);
    }
  }),
  createMiniProgramStore: options => require('./miniprogram-auth').createStore(db,options),
  together,
  heroMessages,
  matchThreeLeaderboard: require('./match-three-leaderboard')(db),
  diary: require('./diary')(db,inTransaction),
  travelChecklist: require('./travel-checklist')(db,inTransaction),
  coupleWheel: require('./couple-wheel')(db,inTransaction),
  browseDatabase,
  DATA_DIR,
  MEDIA_DIR,
  DATABASE_PATH,
  IMAGE_EXTENSIONS,
  getSettings,
  updateSettings,
  getHeroImage,
  getMiniHomePresentation,
  getMiniHomeSharedActions,
  setHeroImage,
  listUsers,
  listAdminAccounts,
  getUserById,
  findUserByUsername,
  addUser,
  updateUser,
  deleteUser,
  getUserAvatar,
  setUserAvatar,
  getPairIdentity,
  getArcadePair,
  changeOwnProfile,
  readState,
  addAnniversary,
  updateAnniversary,
  deleteAnniversary,
  getPhoto,
  addPhoto,
  renamePhoto,
  deletePhoto,
};
