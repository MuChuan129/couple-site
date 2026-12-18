'use strict';

const { randomUUID } = require('node:crypto');

const MAX_TEXT = 60;
const POLL_LIMIT = 30;
const MAX_STORED_PER_PAIR = 120;
const ORDINARY_LIFETIME = 2 * 60 * 60 * 1000;
const MIN_SEND_INTERVAL = 6_000;

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function normalizeText(value) {
  // Early raw length limit bounds enumeration and normalization cost.
  if (typeof value !== 'string' || value.length > MAX_TEXT * 4) {
    fail(400, '弹幕请输入 1–60 个字符。');
  }
  const text = value.normalize('NFC').trim();
  // One line of plain text. Allow Chinese, punctuation and emoji (including ZWJ),
  // but reject control, override, line break and markup-delimiter characters.
  if ([...text].length > MAX_TEXT || !/[\p{L}\p{N}\p{P}\p{S}]/u.test(text) ||
      /[<>\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]/u.test(value)) {
    fail(400, '弹幕请输入 1–60 个可见字符，不使用换行或标签。');
  }
  return text;
}

// Call once, after the pairs table exists, using the site's existing SQLite
// connection and transaction helper. The actor argument is the session user ID.
module.exports = function createHeroMessages(db, transaction, { clock = Date.now, autoPrune = true } = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hero_messages (
      id TEXT PRIMARY KEY,
      pair TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      sender TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS hero_messages_by_pair ON hero_messages(pair, created_at DESC);
    CREATE INDEX IF NOT EXISTS hero_messages_by_age ON hero_messages(created_at);
    CREATE TABLE IF NOT EXISTS hero_permanent_messages (
      pair TEXT PRIMARY KEY REFERENCES pairs(id) ON DELETE CASCADE,
      id TEXT NOT NULL UNIQUE,
      sender TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS hero_message_rate (
      sender TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      accepted_at INTEGER NOT NULL
    );
  `);
  const activePair = db.prepare(`
    SELECT p.id,partner.id AS peer
    FROM pairs AS p
    JOIN users AS actor ON actor.id = ? AND actor.active = 1
    JOIN users AS partner ON partner.id = CASE WHEN p.a = actor.id THEN p.b ELSE p.a END AND partner.active = 1
    WHERE (p.a = actor.id OR p.b = actor.id)
      AND actor.gender IN ('male','female') AND partner.gender IN ('male','female')
      AND actor.gender <> partner.gender
  `);
  const recent = db.prepare(`
    SELECT m.id, u.username, m.text, m.created_at AS createdAt
    FROM hero_messages AS m
    JOIN users AS u ON u.id = m.sender
    WHERE m.pair = ? AND m.created_at > ?
    ORDER BY m.created_at DESC, m.rowid DESC
    LIMIT ?
  `);
  const insert = db.prepare('INSERT INTO hero_messages(id,pair,sender,text,created_at) VALUES(?,?,?,?,?)');
  const older = db.prepare('DELETE FROM hero_messages WHERE created_at <= ?');
  const permanentByPair = db.prepare(`
    SELECT m.id,m.sender,u.username,m.text,m.created_at AS createdAt
    FROM hero_permanent_messages AS m JOIN users AS u ON u.id=m.sender
    WHERE m.pair=?
  `);
  const setPermanent = db.prepare(`
    INSERT INTO hero_permanent_messages(pair,id,sender,text,created_at) VALUES(?,?,?,?,?)
    ON CONFLICT(pair) DO UPDATE SET id=excluded.id,sender=excluded.sender,text=excluded.text,created_at=excluded.created_at
  `);
  const removePermanent = db.prepare('DELETE FROM hero_permanent_messages WHERE pair=? AND id=? AND sender=?');
  const oldRates = db.prepare('DELETE FROM hero_message_rate WHERE accepted_at <= ?');
  const rate = db.prepare('SELECT accepted_at AS last FROM hero_message_rate WHERE sender = ?');
  const setRate = db.prepare(`
    INSERT INTO hero_message_rate(sender,accepted_at) VALUES(?,?)
    ON CONFLICT(sender) DO UPDATE SET accepted_at=excluded.accepted_at
  `);
  const trim = db.prepare(`
    DELETE FROM hero_messages WHERE id IN (
      SELECT id FROM hero_messages WHERE pair = ?
      ORDER BY created_at DESC, rowid DESC
      LIMIT -1 OFFSET ?
    )
  `);

  function prune(now) {
    older.run(now - ORDINARY_LIFETIME);
    oldRates.run(now - MIN_SEND_INTERVAL);
  }
  prune(clock());
  const interval = autoPrune ? setInterval(() => {
    try { prune(clock()); } catch { /* Retry on the next interval if SQLite was busy. */ }
  }, 60 * 60 * 1000).unref() : null;

  function list(actorId) {
    const serverNow = clock();
    const pair = activePair.get(actorId)?.id;
    if (!pair) return { paired:false, scope:null, serverNow, messages:[], permanent:null };
    const seat = permanentByPair.get(pair);
    let permanent = null;
    if (seat) {
      const {sender,...identity} = seat;
      permanent = { ...identity, own:sender===actorId, expiresAt:null };
    }
    return {
      paired:true,
      scope:pair,
      serverNow,
      messages:recent.all(pair,serverNow-ORDINARY_LIFETIME,POLL_LIMIT).reverse()
        .map(item=>({...item,expiresAt:item.createdAt+ORDINARY_LIFETIME})),
      permanent
    };
  }

  function nativePair(actorId,scope){
    if(!scope)return null;
    const mine=activePair.all(actorId),theirs=activePair.all(scope.peer);
    return mine.length===1&&theirs.length===1&&mine[0].id===scope.pair&&mine[0].peer===scope.peer&&
      theirs[0].id===scope.pair&&theirs[0].peer===actorId?scope.pair:null;
  }
  const nativeRecent=db.prepare('SELECT id,sender,text,created_at AS createdAt FROM hero_messages WHERE pair=? AND sender IN (?,?) AND created_at>? AND created_at<=? ORDER BY created_at DESC,rowid DESC LIMIT ?');
  const nativeSeat=db.prepare('SELECT id,sender,text,created_at AS createdAt FROM hero_permanent_messages WHERE pair=? AND sender IN (?,?) AND created_at<=?');
  function listNative(actorId,scope){
    const serverNow=clock(),pair=nativePair(actorId,scope);
    if(!pair)return {paired:false,serverNow,messages:[],permanent:null};
    const pick=({id,text,createdAt,sender},permanent)=>({id,text,createdAt,expiresAt:permanent?null:createdAt+ORDINARY_LIFETIME,own:sender===actorId});
    const seat=nativeSeat.get(pair,actorId,scope.peer,serverNow);
    return {paired:true,serverNow,messages:nativeRecent.all(pair,actorId,scope.peer,serverNow-ORDINARY_LIFETIME,serverNow,POLL_LIMIT).reverse().map(row=>pick(row,false)),
      permanent:seat?pick(seat,true):null};
  }
  function send(actorId, body, scope) {
    transaction(() => {
      const pair = scope?nativePair(actorId,scope):activePair.get(actorId)?.id;
      if (!pair) fail(409, '与另一半建立关联后才能发送弹幕。');
      if (!body || body.scope!==pair) fail(409, '与另一半的关联已更新，请刷新后重试。');
      if (Object.hasOwn(body,'action')) {
        if(body.action!=='removePermanent' || typeof body.id!=='string' || !body.id) {
          fail(400,'永久弹幕操作无效。');
        }
        const seat=permanentByPair.get(pair);
        if(!seat || body.id!==seat.id)fail(409,'永久弹幕已更新，请刷新后重试。');
        if(seat.sender!==actorId)fail(403,'只有写下这条永久弹幕的人可以移除。');
        // A privacy withdrawal never waits behind a send cooldown.
        removePermanent.run(pair,seat.id,actorId);
        return;
      }

      const isPermanent=body.permanent===true, replacing=Object.hasOwn(body,'replaceId');
      if ((Object.hasOwn(body,'permanent') && typeof body.permanent!=='boolean') ||
          (replacing && (!isPermanent || typeof body.replaceId!=='string' || !body.replaceId))) {
        fail(400,'弹幕模式或旧永久弹幕标识无效。');
      }
      if(isPermanent) {
        const seat=permanentByPair.get(pair);
        if(seat && seat.sender!==actorId)fail(409,'另一半已经设置永久弹幕，无法覆盖。');
        if ((seat && (!replacing || body.replaceId!==seat.id)) || (!seat && replacing)) {
          fail(409,'永久弹幕已更新，请确认是否替换。');
        }
      }
      const text = normalizeText(body.text);
      const now = clock(), last = rate.get(actorId)?.last;
      if (last !== undefined && now - last < MIN_SEND_INTERVAL) {
        fail(429, '发送太快了，稍等几秒再试。');
      }
      if (isPermanent) setPermanent.run(pair,randomUUID(),actorId,text,now);
      else {
        insert.run(randomUUID(),pair,actorId,text,now);
        trim.run(pair,MAX_STORED_PER_PAIR);
      }
      setRate.run(actorId,now);
      older.run(now - ORDINARY_LIFETIME);
    });
    return scope?listNative(actorId,scope):list(actorId);
  }
  function sendNative(actorId,scope,text){
    if(!scope)fail(409,'与另一半建立关联后才能发送弹幕。');
    return send(actorId,{scope:scope.pair,text},scope);
  }

  function close() {
    if (interval) clearInterval(interval);
  }
  return { list, send, listNative, sendNative, close };
};
