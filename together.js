'use strict';
const { randomUUID } = require('node:crypto');
const { initializeAccountIds } = require('./account-ids');
const DAY = 86400000;
const {setupActivity}=require('./presence-activity');
const MOOD_VALUES = new Set(['happy','calm','down','ward','miss','rest','study','meeting','game','slack','late','idle','busy','meal','hero','tired','stomach','sleepy','headache','custom']);
const MOOD_LIFETIME = DAY;
const POKE_COOLDOWN = 30_000;
const POKE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), {status});
}
function field(value, max, optional = false) {
  check(typeof value === 'string' && value.trim().length <= max && (optional || value.trim()), '请检查填写的内容和长度');
  return value.trim();
}
function day(value) {
  check(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value),'请选择有效的记录日期');
  const timestamp = Date.parse(value + 'T00:00:00Z');
  check(Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0,10) === value && timestamp <= Date.now() + 14*3600000,
    '请选择有效的记录日期');
  return value;
}

function initializeMoodStorage(db,transaction) {
  const columns=db.prepare('PRAGMA table_info(current_moods)').all();
  const hadExpiry=columns.some(column=>column.name==='expires_at');
  const legacy=columns.length && !columns.some(column=>column.name==='revision');
  transaction(() => {
    if (legacy) {
      db.exec(`
        DROP TRIGGER IF EXISTS revoke_mood_after_user_change;
        DROP INDEX IF EXISTS current_moods_shared_pair;
        ALTER TABLE current_moods RENAME TO current_moods_before_expiry;
      `);
    }
    const codes=[...MOOD_VALUES].map(value=>"'"+value+"'").join(',');
    db.exec(`
      CREATE TABLE IF NOT EXISTS current_moods (
        owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        value TEXT NOT NULL CHECK(value IN (${codes})),
        custom_text TEXT CHECK((value='custom' AND custom_text IS NOT NULL AND length(custom_text) BETWEEN 1 AND 24)
          OR (value<>'custom' AND custom_text IS NULL)),
        expires_at INTEGER CHECK(expires_at IS NULL OR (typeof(expires_at)='integer' AND expires_at>0)),
        shared_pair TEXT REFERENCES pairs(id) ON DELETE SET NULL,
        revision TEXT,
        CHECK((expires_at IS NULL AND revision IS NULL AND shared_pair IS NULL) OR (expires_at IS NOT NULL AND revision IS NOT NULL))
      );
      CREATE INDEX IF NOT EXISTS current_moods_shared_pair ON current_moods(shared_pair);
      CREATE INDEX IF NOT EXISTS current_moods_expiry ON current_moods(expires_at) WHERE expires_at IS NOT NULL;
      CREATE TRIGGER IF NOT EXISTS revoke_mood_after_user_change
      AFTER UPDATE OF gender,active ON users
      WHEN NEW.gender IS NOT OLD.gender OR (NEW.active=0 AND OLD.active IS NOT 0)
      BEGIN
        UPDATE current_moods SET shared_pair=NULL
          WHERE shared_pair IN (SELECT id FROM pairs WHERE a=NEW.id OR b=NEW.id);
      END;
    `);
    if (legacy) {
      // Preserve the old value (withheld) until explicit replacement or removal; its time is unknowable.
      if (hadExpiry) {
        db.exec(`INSERT INTO current_moods(owner,value,custom_text,expires_at,revision)
          SELECT owner,value,custom_text,expires_at,CASE WHEN expires_at IS NOT NULL THEN lower(hex(randomblob(16))) END
            FROM current_moods_before_expiry`);
      } else {
        db.exec('INSERT INTO current_moods(owner,value) SELECT owner,value FROM current_moods_before_expiry');
      }
      db.exec('DROP TABLE current_moods_before_expiry');
    }
  });
}

function normalizeMood(body) {
  check(MOOD_VALUES.has(body.value),'请选择有效心情，或清除当前心情');
  if(body.value!=='custom') return {value:body.value,text:null};
  check(typeof body.customText==='string' && body.customText.length<=96,'自定义心情请填写 1–24 个字符');
  const text=body.customText.trim().normalize('NFC');
  check(text.length>0 && [...text].length<=24 &&
    !/[<>\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(body.customText.replace(/\u200D/g,'')) &&
    /[\p{L}\p{N}\p{P}\p{S}]/u.test(text),'自定义心情请填写 1–24 个可见字符，不用换行或标签');
  return {value:body.value,text};
}

module.exports = function createTogether(db, transaction, {clock=Date.now,autoPrune=true,accountIds=initializeAccountIds(db,transaction)}={}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pair_requests (
      sender TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      recipient TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS pairs (
      id TEXT PRIMARY KEY,
      a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      CHECK(a <> b)
    );
    CREATE TABLE IF NOT EXISTS pair_consent (
      pair TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      periods INTEGER DEFAULT 0, presence INTEGER DEFAULT 0,
      PRIMARY KEY(pair,owner)
    );
    CREATE TABLE IF NOT EXISTS period_log (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      start TEXT NOT NULL, end TEXT, note TEXT NOT NULL,
      UNIQUE(owner,start)
    );
    CREATE TABLE IF NOT EXISTS places (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      pair TEXT REFERENCES pairs(id) ON DELETE SET NULL,
      city TEXT NOT NULL, visited TEXT NOT NULL, note TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS signs (
      owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, sign INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS visits (
      id INTEGER PRIMARY KEY, pair TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      started INTEGER NOT NULL, seen INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS visit_history ON visits(pair,owner,seen);
    CREATE TABLE IF NOT EXISTS pair_pokes (
      pair TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      sender TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL UNIQUE,
      sent_at INTEGER NOT NULL,
      claimed INTEGER NOT NULL DEFAULT 0 CHECK(claimed IN (0,1)),
      PRIMARY KEY(pair,sender),
      CHECK(sender<>recipient)
    );
    CREATE TRIGGER IF NOT EXISTS clear_pokes_after_user_change
    AFTER UPDATE OF gender,active ON users
    WHEN NEW.gender IS NOT OLD.gender OR (NEW.active=0 AND OLD.active IS NOT 0)
    BEGIN
      DELETE FROM pair_pokes WHERE pair IN (SELECT id FROM pairs WHERE a=NEW.id OR b=NEW.id);
    END;
  `);
  let activity;transaction(()=>{activity=setupActivity(db);});
  const syntheticSlots=new Map();
  initializeMoodStorage(db,transaction);
  const get = (sql,...args) => db.prepare(sql).get(...args);
  const all = (sql,...args) => db.prepare(sql).all(...args);
  const run = (sql,...args) => db.prepare(sql).run(...args);
  const pairFor = id => get('SELECT * FROM pairs WHERE a=? OR b=?',id,id);
  const genderFor = id => get('SELECT gender FROM users WHERE id=?',id)?.gender ?? null;
  const confirmed = gender => gender==='male' || gender==='female';
  const identity = id => get('SELECT username, display_name AS name, active, code AS publicId FROM users LEFT JOIN public_account_ids ON owner=users.id AND retired=0 WHERE id=? AND active=1',id);
  const consent = (pair,id) => get('SELECT periods,presence,activity FROM pair_consent WHERE pair=? AND owner=?',pair,id) || {};
  const sign = id => get('SELECT sign FROM signs WHERE owner=?',id)?.sign ?? null;
  const periods = owner => all('SELECT id,start,end,note FROM period_log WHERE owner=? ORDER BY start DESC',owner);
  function context(me) {
    const link = pairFor(me);
    const other = link ? (link.a === me ? link.b : link.a) : null;
    const actor=identity(me), otherUser=other ? identity(other) : null;
    const gender=genderFor(me), otherGender=other ? genderFor(other) : null;
    const pair = link?.id || null;
    const pairEligibility = !pair ? 'unpaired' : !actor?.active || !otherUser?.active ? 'inactive' :
      !confirmed(gender) || !confirmed(otherGender) ? 'needs_gender' : gender===otherGender ? 'incompatible' : 'active';
    const eligible=pairEligibility==='active';
    const mine = consent(pair,me), theirs = consent(pair,other);
    const mutual = eligible && Boolean(mine.presence && theirs.presence);
    return {actor,actorId:me,pair,other,partner:eligible ? {...otherUser,gender:otherGender} : null,mine,theirs,mutual,eligible,pairEligibility,gender,
      activityMutual:mutual&&Boolean(mine.activity&&theirs.activity)};
  }
  function changeMood(me,body,now){
    if(body.value===null){run('DELETE FROM current_moods WHERE owner=?',me);return;}
    const {value,text}=normalizeMood(body);
    // Any new state, even the same preset, needs its own explicit consent.
    run(`INSERT INTO current_moods(owner,value,custom_text,expires_at,revision) VALUES(?,?,?,?,?)
       ON CONFLICT(owner) DO UPDATE SET value=excluded.value,custom_text=excluded.custom_text,
       expires_at=excluded.expires_at,revision=excluded.revision,shared_pair=NULL`,me,value,text,now+MOOD_LIFETIME,randomUUID());
  }
  function moodSnapshot(me,other,pair,eligible,now) {
    const mine=get('SELECT value,custom_text,expires_at,shared_pair,revision FROM current_moods WHERE owner=? AND expires_at>?',me,now);
    const peer=eligible ? get('SELECT value,custom_text,expires_at FROM current_moods WHERE owner=? AND shared_pair=? AND expires_at>?',other,pair,now) : null;
    const project=row=>({value:row?.value ?? null,expiresAt:row?.expires_at ?? null,
      ...(row?.value==='custom' ? {customText:row.custom_text} : {})});
    return {
      mood:{...project(mine),sharing:Boolean(eligible && mine?.shared_pair===pair),revision:mine?.revision ?? null},
      partnerMood:peer ? project(peer) : null, moodNow:now,
    };
  }
  function pokeSnapshot(me,other,pair,eligible,now) {
    if(!eligible) return {incoming:null,pending:false,retryAt:null};
    const older=now-DAY;
    const mine=get('SELECT sent_at,claimed FROM pair_pokes WHERE pair=? AND sender=? AND recipient=? AND sent_at>?',pair,me,other,older);
    const peer=get('SELECT id FROM pair_pokes WHERE pair=? AND sender=? AND recipient=? AND claimed=0 AND sent_at>?',pair,other,me,older);
    return {incoming:peer?.id ?? null,pending:Boolean(mine && !mine.claimed),
      retryAt:mine && mine.sent_at+POKE_COOLDOWN>now ? mine.sent_at+POKE_COOLDOWN : null};
  }
  function snapshot(me,now,view) {
    const {actor,pair,other,partner,mine,theirs,mutual,eligible,pairEligibility,gender,activityMutual} = context(me);
    const request = get('SELECT recipient FROM pair_requests WHERE sender=?',me);
    return {
      me:actor, pair, partner, mutual, pairEligibility, canPair:confirmed(gender),
      periodAccess:gender==='female'?'write':gender==='male'?'read':'setup',
      ...moodSnapshot(me,other,pair,eligible,now),
      poke:pokeSnapshot(me,other,pair,eligible,now),
      outgoing: request && identity(request.recipient),
      incoming: all(`SELECT username,display_name AS name,code AS publicId FROM pair_requests JOIN users ON users.id=sender
          JOIN public_account_ids ON owner=sender AND retired=0 WHERE recipient=? AND active=1`,me),
      sharing: eligible && gender==='female' && Boolean(mine.periods), enabled: eligible && Boolean(mine.presence),
      otherEnabled: eligible && Boolean(theirs.presence),
      activityEnabled:eligible&&!!mine.activity,otherActivityEnabled:eligible&&!!theirs.activity,activityMutual,serverNow:now,
      periods: view === 'period' && gender==='female' ? periods(me) : [],
      shared: view === 'period' && eligible && gender==='male' && theirs.periods ? periods(other) : null,
      sign: sign(me), otherSign: partner?.active ? sign(other) : null,
      cityCount: get('SELECT count(DISTINCT city) AS n FROM places WHERE owner=? OR pair=?',me,partner?.active ? pair : null).n,
      places: view === 'place' ? all(`SELECT id,city,visited,note,owner=? AS mine,pair IS NOT NULL AS shared
        FROM places WHERE owner=? OR pair=? ORDER BY visited DESC,rowid DESC`,me,me,partner?.active ? pair : null) : [],
      partnerOnline: mutual && !!get('SELECT 1 FROM visits WHERE pair=? AND owner=? AND seen>? AND closed=0',pair,other,now-30_000),
      presence: mutual && view === 'presence' ? [activity.history(pair,me,now,activityMutual),activity.history(pair,other,now,activityMutual)] : null,
    };
  }
  function mutate(me,body,now,slot) {
    check(body && typeof body === 'object','请求无效');
    const current=context(me);
    const {pair,other,mutual,eligible,gender} = current;
    check(body.pair === pair,'与另一半的关联已变化，请刷新后重试',409);
    const requirePartner = () => check(eligible, '与另一半的关联尚未生效，暂不能共享',409);
    const requirePokePartner = () => check(eligible,'只有已建立关联的另一半可以互戳',409);
    const requirePeriodOwner = () => check(gender==='female','只有已声明为女的账号可以管理自己的经期记录',403);
    switch (body.action) {
      case 'invite': {
        const target=accountIds.resolve(body.publicId);
        check(!pair && confirmed(gender) && target && target.active && target.id!==me && !pairFor(target.id) &&
          confirmed(target.gender) && target.gender!==gender,'无法发送邀请，请核对对方 ID 或配对状态',409);
        run('INSERT OR REPLACE INTO pair_requests(sender,recipient) VALUES(?,?)',me,target.id);
        break;
      }
      case 'accept':
      case 'decline': {
        const target=body.publicId!==undefined ? (Number.isInteger(body.publicId) && body.publicId>=100 && body.publicId<=999 && get(
          'SELECT id,gender,active FROM pair_requests JOIN users ON id=sender JOIN public_account_ids ON owner=sender AND retired=0 WHERE recipient=? AND code=?',
          me,body.publicId)) : get(
          'SELECT id,gender,active FROM users JOIN pair_requests ON users.id=sender WHERE recipient=? AND username=?',
          me,typeof body.username==='string' ? body.username.slice(0,32).trim() : '');
        check(!pair && target && target.id!==me && !pairFor(target.id),'无法完成此邀请，请核对对方账号或关联状态',409);
        if(body.action!=='decline') {
          check(confirmed(gender),'请先在个人资料中设置自己的性别',409);
          check(target.active && confirmed(target.gender) && target.gender!==gender,
            '无法完成此邀请，请核对对方账号或关联状态',409);
        }
        check(run('DELETE FROM pair_requests WHERE sender=? AND recipient=?',target.id,me).changes,'邀请已失效',409);
        if (body.action === 'decline') break;
        run('DELETE FROM pair_requests WHERE sender IN (?,?) OR recipient IN (?,?)',me,target.id,me,target.id);
        run('INSERT INTO pairs VALUES(?,?,?)',randomUUID(),me,target.id);
        break;
      }
      case 'cancel':
        run('DELETE FROM pair_requests WHERE sender=?',me);
        break;
      case 'unlink':
        run('DELETE FROM pairs WHERE id=?',pair);
        break;
      case 'share':
      case 'presence': {
        check(pair && typeof body.on === 'boolean','设置无效');
        if (body.action==='share') requirePeriodOwner();
        if (body.on) requirePartner();
        run('INSERT OR IGNORE INTO pair_consent(pair,owner) VALUES(?,?)',pair,me);
        if (body.action === 'share') {
          run('UPDATE pair_consent SET periods=? WHERE pair=? AND owner=?',+body.on,pair,me);
        } else {
          run('UPDATE pair_consent SET presence=? WHERE pair=? AND owner=?',+body.on,pair,me);
          if (!body.on) {
            run('DELETE FROM visits WHERE pair=?',pair);
            run('UPDATE pair_consent SET activity=0 WHERE pair=?',pair);
          }
        }
        break;
      }
      case 'activityConsent': {
        check(pair&&typeof body.on==='boolean','请选择是否开启栏目活动记录');
        if(body.on)check(mutual,'先由双方开启在线记录，再选择栏目停留记录',409);
        run('INSERT OR IGNORE INTO pair_consent(pair,owner) VALUES(?,?)',pair,me);
        run('UPDATE pair_consent SET activity=? WHERE pair=? AND owner=?',+body.on,pair,me);
        if(!body.on)activity.clearDetails(pair);
        break;
      }
      case 'pulse':
        return activity.heartbeat(slot,current,body,now);
      case 'poke': {
        requirePokePartner();
        const last=get('SELECT sent_at,claimed FROM pair_pokes WHERE pair=? AND sender=? AND recipient=?',pair,me,other);
        check(!last || last.sent_at+POKE_COOLDOWN<=now,'刚戳过另一半，稍等一会儿再试',429);
        check(!last || last.claimed || last.sent_at+DAY<=now,'上一条戳一戳还在等另一半收取',409);
        run(`INSERT INTO pair_pokes(pair,sender,recipient,id,sent_at) VALUES(?,?,?,?,?)
          ON CONFLICT(pair,sender) DO UPDATE SET recipient=excluded.recipient,id=excluded.id,
          sent_at=excluded.sent_at,claimed=0`,pair,me,other,randomUUID(),now);
        break;
      }
      case 'takePoke': {
        requirePokePartner();
        check(typeof body.id==='string' && POKE_ID.test(body.id),'这条戳一戳提示无效');
        const received=get(`UPDATE pair_pokes SET claimed=1
          WHERE pair=? AND sender=? AND recipient=? AND id=? AND claimed=0 AND sent_at>?
          RETURNING id,sent_at AS createdAt`,pair,other,me,body.id,now-DAY);
        if(!received) return null;
        // Keep only the short cooldown for a recent claim, not a receipt history.
        if(received.createdAt+POKE_COOLDOWN<=now) run('DELETE FROM pair_pokes WHERE id=?',received.id);
        return {...received,username:identity(other).username};
      }
      case 'mood': {changeMood(me,body,now);break;}
      case 'moodShare': {
        check(typeof body.on==='boolean','请选择是否共享心情');
        if (body.on) {
          requirePartner();
          check(typeof body.revision==='string' && body.revision.length<=64, '心情状态已变化，请刷新后重试',409);
          check(run('UPDATE current_moods SET shared_pair=? WHERE owner=? AND expires_at>? AND revision=?',pair,me,now,body.revision).changes,
            '心情已到期或状态已变化，请刷新后重试',409);
        } else {
          run('UPDATE current_moods SET shared_pair=NULL WHERE owner=?',me);
        }
        break;
      }
      case 'period': {
        requirePeriodOwner();
        const start = day(body.start), end = body.end ? day(body.end) : null;
        const id = body.id ? field(body.id,64) : '';
        check(!end || end >= start, '结束日期不能早于开始日期');
        check(!get(`SELECT 1 FROM period_log WHERE owner=? AND id<>? AND start<=? AND (end IS NULL OR end>=?)`,
          me,id,end || '9999-12-31',start),'日期重叠，请先检查上次记录的结束日期');
        const note = field(body.note,200,true);
        if (id) check(run('UPDATE period_log SET start=?,end=?,note=? WHERE owner=? AND id=?',start,end,note,me,id).changes,'未找到记录',404);
        else run('INSERT INTO period_log VALUES(?,?,?,?,?)',randomUUID(),me,start,end,note);
        break;
      }
      case 'removePeriod':
        requirePeriodOwner();
        check(run('DELETE FROM period_log WHERE owner=? AND id=?',me,field(body.id,64)).changes,'未找到记录',404);
        break;
      case 'place': {
        const city = field(body.city,40), date = day(body.visited), note = field(body.note,200,true);
        const sharedPair=eligible ? pair : null;
        check(!get('SELECT 1 FROM places WHERE (owner=? OR pair=?) AND city=? AND visited=?',me,sharedPair,city,date),'这一天已经点亮过这里了');
        run('INSERT INTO places VALUES(?,?,?,?,?,?)',randomUUID(),me,sharedPair,city,date,note);
        break;
      }
      case 'removePlace':
        check(run('DELETE FROM places WHERE owner=? AND id=?',me,field(body.id,64)).changes,'未找到足迹',404);
        break;
      case 'sign':
        check(Number.isInteger(body.sign) && body.sign>=0 && body.sign<12,'请选择星座');
        run('INSERT OR REPLACE INTO signs VALUES(?,?)',me,body.sign);
        break;
      default: check(false,'无法识别的操作');
    }
  }
  function prune() {
    const now=clock();
    activity.prune(now);
    run('DELETE FROM current_moods WHERE expires_at<=?',now);
    run('DELETE FROM pair_pokes WHERE sent_at<=? OR (claimed=1 AND sent_at<=?)',now-DAY,now-POKE_COOLDOWN);
  }
  prune();
  if(autoPrune){
    setInterval(prune,3600000).unref();
    setInterval(()=>activity.prune(clock()),30_000).unref();
  }
  const service=(me,body,view,slot)=>{
    const now = clock();
    let received;
    if (body?.action==='invite') accountIds.takeInviteAttempt(me,now);
    if (body?.action==='pulse'&&!slot){
      if(!syntheticSlots.has(me))syntheticSlots.set(me,{});
      slot=syntheticSlots.get(me);
    }
    if(view==='presence')activity.prune(now);
    if (body !== undefined) transaction(() => { received=mutate(me,body,now,slot); });
    const state=snapshot(me,now,view);
    if(body?.action==='takePoke') state.receivedPoke=received ?? null;
    return state;
  };
  service.nativeOwnMood=(me,body)=>{
    const now=clock();
    if(body!==undefined)transaction(()=>{
      check(identity(me),'请先登录',401);
      changeMood(me,body,now);
    });
    const item=get('SELECT value,custom_text AS customText,expires_at AS expiresAt FROM current_moods WHERE owner=? AND expires_at>?',me,now);
    return {value:item?.value??null,customText:item?.value==='custom'?item.customText:null,expiresAt:item?.expiresAt??null,serverNow:now};
  };
  service.recentNativeActivity=(me,scope,now,page=0)=>{
    const c=context(me);
    // This check is part of the original consent model; the native route also
    // independently requires both of the configured household identities.
    if(!scope||!c.activityMutual||c.other!==scope.peer||c.pair!==scope.pair)return [];
    return activity.recentHome(c.pair,me,c.other,now,page);
  };
  service.endActivity=activity.close;
  return service;
};
