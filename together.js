'use strict';
const { randomUUID } = require('node:crypto');
const DAY = 86400000;
const ONLINE = 65000;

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

module.exports = function createTogether(db, transaction) {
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
  `);
  const get = (sql,...args) => db.prepare(sql).get(...args);
  const all = (sql,...args) => db.prepare(sql).all(...args);
  const run = (sql,...args) => db.prepare(sql).run(...args);
  const pairFor = id => get('SELECT * FROM pairs WHERE a=? OR b=?',id,id);
  const identity = id => get('SELECT username, display_name AS name, active FROM users WHERE id=?',id);
  const consent = (pair,id) => get('SELECT periods,presence FROM pair_consent WHERE pair=? AND owner=?',pair,id) || {};
  const sign = id => get('SELECT sign FROM signs WHERE owner=?',id)?.sign ?? null;
  const periods = owner => all('SELECT id,start,end,note FROM period_log WHERE owner=? ORDER BY start DESC',owner);
  function context(me) {
    const link = pairFor(me);
    const other = link && (link.a === me ? link.b : link.a);
    const partner = other && identity(other);
    const pair = link?.id || null;
    const mine = consent(pair,me), theirs = consent(pair,other || null);
    const mutual = Boolean(partner?.active && mine.presence && theirs.presence);
    return {pair,other,partner,mine,theirs,mutual};
  }
  function history(pair,owner,now) {
    const rows = all('SELECT started,seen FROM visits WHERE pair=? AND owner=? AND seen>=? ORDER BY seen DESC LIMIT 50',pair,owner,now-7*DAY);
    return {online: !!rows.length && rows[0].seen >= now-ONLINE, rows};
  }
  function snapshot(me,now,view) {
    const {pair,other,partner,mine,theirs,mutual} = context(me);
    const request = get('SELECT recipient FROM pair_requests WHERE sender=?',me);
    return {
      me: identity(me), pair, partner, mutual,
      outgoing: request && identity(request.recipient),
      incoming: all(`SELECT username,display_name AS name FROM pair_requests JOIN users ON users.id=sender
          WHERE recipient=? AND active=1`,me),
      sharing: Boolean(mine.periods), enabled: Boolean(mine.presence),
      otherEnabled: Boolean(partner?.active && theirs.presence),
      periods: view === 'period' ? periods(me) : [],
      shared: view === 'period' && partner?.active && theirs.periods ? periods(other) : null,
      sign: sign(me), otherSign: partner?.active ? sign(other) : null,
      cityCount: get('SELECT count(DISTINCT city) AS n FROM places WHERE owner=? OR pair=?',me,partner?.active ? pair : null).n,
      places: view === 'place' ? all(`SELECT id,city,visited,note,owner=? AS mine,pair IS NOT NULL AS shared
        FROM places WHERE owner=? OR pair=? ORDER BY visited DESC,rowid DESC`,me,me,partner?.active ? pair : null) : [],
      partnerOnline: mutual && !!get('SELECT 1 FROM visits WHERE pair=? AND owner=? AND seen>=?',pair,other,now-ONLINE),
      presence: mutual && view === 'presence' ? [history(pair,me,now),history(pair,other,now)] : null,
    };
  }
  function mutate(me,body,now) {
    check(body && typeof body === 'object','请求无效');
    const {pair,other,partner,mutual} = context(me);
    check(body.pair === pair,'配对信息已变化，请刷新后重试',409);
    const requirePartner = () => check(partner?.active, '请先与另一半完成配对',409);
    switch (body.action) {
      case 'invite':
      case 'accept':
      case 'decline': {
        const target = get('SELECT id FROM users WHERE username=? AND active=1',field(body.username,32));
        check(!pair && target && target.id !== me && !pairFor(target.id),'请检查对方的账号或配对状态');
        if (body.action === 'invite') {
          run('INSERT OR REPLACE INTO pair_requests(sender,recipient) VALUES(?,?)',me,target.id);
          break;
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
        if (body.on) requirePartner();
        run('INSERT OR IGNORE INTO pair_consent(pair,owner) VALUES(?,?)',pair,me);
        if (body.action === 'share') {
          run('UPDATE pair_consent SET periods=? WHERE pair=? AND owner=?',+body.on,pair,me);
        } else {
          run('UPDATE pair_consent SET presence=? WHERE pair=? AND owner=?',+body.on,pair,me);
          if (!body.on) run('DELETE FROM visits WHERE pair=?',pair);
        }
        break;
      }
      case 'pulse': {
        if (!mutual) break;
        const last = get('SELECT id,seen FROM visits WHERE pair=? AND owner=? ORDER BY seen DESC LIMIT 1',pair,me);
        if (last && last.seen >= now-ONLINE) run('UPDATE visits SET seen=? WHERE id=?',now,last.id);
        else run('INSERT INTO visits(pair,owner,started,seen) VALUES(?,?,?,?)',pair,me,now,now);
        break;
      }
      case 'period': {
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
        check(run('DELETE FROM period_log WHERE owner=? AND id=?',me,field(body.id,64)).changes,'未找到记录',404);
        break;
      case 'place': {
        const city = field(body.city,40), date = day(body.visited), note = field(body.note,200,true);
        check(!get('SELECT 1 FROM places WHERE (owner=? OR pair=?) AND city=? AND visited=?',me,pair,city,date),'这一天已经点亮过这里了');
        run('INSERT INTO places VALUES(?,?,?,?,?,?)',randomUUID(),me,partner?.active ? pair : null,city,date,note);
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
  function prune() { run('DELETE FROM visits WHERE seen<?',Date.now()-7*DAY); }
  prune();
  setInterval(prune,3600000).unref();
  return (me,body,view) => {
    const now = Date.now();
    if (body !== undefined) transaction(() => mutate(me,body,now));
    return snapshot(me,now,view);
  };
};
