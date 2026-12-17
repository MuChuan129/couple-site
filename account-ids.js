'use strict';
const { randomInt } = require('node:crypto');
const reserved = new Map([['sqq',520], ['lyz',521]]);
const reservedCodes = new Set(reserved.values());
const validPublicId = id => Number.isInteger(id) && id >= 100 && id <= 999;
const error = (status,message) => Object.assign(new Error(message), {status});

function initializeAccountIds(db,transaction) {
  const insert = (id,code) => db.prepare('INSERT INTO public_account_ids (code,owner) VALUES (?,?)').run(code,id);
  const allocate = id => {
    const used = new Set(db.prepare('SELECT code FROM public_account_ids').all().map(r=>r.code));
    const free = [];
    for(let code=100;code<=999;code++) if(!reservedCodes.has(code) && !used.has(code)) free.push(code);
    if(!free.length) throw error(409,'三位账号 ID 已分配完，暂时无法创建新账号');
    insert(id,free[randomInt(free.length)]);
  };
  transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS app_migrations (name TEXT PRIMARY KEY,applied_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS public_account_ids (
        code INTEGER NOT NULL PRIMARY KEY CHECK(typeof(code)='integer' AND code BETWEEN 100 AND 999),
        owner TEXT NOT NULL UNIQUE,
        retired INTEGER NOT NULL DEFAULT 0 CHECK(retired IN (0,1))
      ) WITHOUT ROWID;
      CREATE TRIGGER IF NOT EXISTS public_account_ids_no_delete BEFORE DELETE ON public_account_ids
        BEGIN SELECT RAISE(ABORT,'Public account IDs cannot be deleted'); END;
      CREATE TRIGGER IF NOT EXISTS public_account_ids_immutable BEFORE UPDATE ON public_account_ids
        WHEN NEW.code<>OLD.code OR NEW.owner<>OLD.owner OR NEW.retired<OLD.retired
        BEGIN SELECT RAISE(ABORT,'Public account IDs are immutable'); END;
      CREATE TRIGGER IF NOT EXISTS public_account_ids_insert_guard BEFORE INSERT ON public_account_ids
        WHEN EXISTS(SELECT 1 FROM public_account_ids WHERE code=NEW.code OR owner=NEW.owner)
          OR NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.owner) OR NEW.retired<>0
        BEGIN SELECT RAISE(ABORT,'Invalid public account ID allocation'); END;
      CREATE TRIGGER IF NOT EXISTS public_account_ids_retire AFTER DELETE ON users
        BEGIN UPDATE public_account_ids SET retired=1 WHERE owner=OLD.id; END;
      CREATE TABLE IF NOT EXISTS pair_invite_attempts (
        owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        window_start INTEGER NOT NULL,
        attempts INTEGER NOT NULL
      );
    `);
    const migration='public_account_ids_v1';
    if(db.prepare('SELECT 1 FROM app_migrations WHERE name=?').get(migration)) return;
    for(const [username,code] of reserved) {
      const people=db.prepare('SELECT id FROM users WHERE username=? COLLATE NOCASE').all(username);
      const existing=db.prepare('SELECT owner,retired FROM public_account_ids WHERE code=?').get(code);
      const assigned=people.length===1 && db.prepare('SELECT code FROM public_account_ids WHERE owner=?').get(people[0].id);
      if(people.length>1 || (existing && (existing.retired || existing.owner!==people[0]?.id)) || (assigned && assigned.code!==code)) {
        throw new Error('Inconsistent reserved public account IDs; migration rolled back');
      }
      if(people.length===1 && !existing) insert(people[0].id,code);
    }
    for(const {id} of db.prepare('SELECT id FROM users WHERE NOT EXISTS(SELECT 1 FROM public_account_ids WHERE owner=users.id AND retired=0) ORDER BY id').all()) {
      allocate(id);
    }
    db.prepare('INSERT INTO app_migrations VALUES (?,?)').run(migration,new Date().toISOString());
  });
  const codeFor=db.prepare('SELECT code FROM public_account_ids WHERE owner=? AND retired=0');
  const find=db.prepare('SELECT u.id,u.gender,u.active FROM public_account_ids x JOIN users u ON u.id=x.owner WHERE x.code=? AND x.retired=0');
  const attempt=db.prepare(`
      INSERT INTO pair_invite_attempts(owner,window_start,attempts) VALUES(?,?,1)
      ON CONFLICT(owner) DO UPDATE SET
        attempts=CASE WHEN pair_invite_attempts.window_start<=? THEN 1 ELSE pair_invite_attempts.attempts+1 END,
        window_start=CASE WHEN pair_invite_attempts.window_start<=? THEN excluded.window_start ELSE pair_invite_attempts.window_start END
      WHERE pair_invite_attempts.window_start<=? OR pair_invite_attempts.attempts<8
      RETURNING attempts
  `);
  return {
    allocate,
    get: id=>codeFor.get(id)?.code ?? null,
    resolve: code=>validPublicId(code) ? find.get(code) : null,
    takeInviteAttempt(id,now) {
      const cutoff=now-30*60*1000;
      if(!attempt.get(id,now,cutoff,cutoff,cutoff)) throw error(429,'邀请次数过多，请稍后再试');
    },
  };
}

module.exports={initializeAccountIds,validPublicId};
