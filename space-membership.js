'use strict';
// A pair ID authorizes one live relationship. The stable space key is internal.
// Reserved codes are immutable and never reassigned, even on account deletion.
module.exports=function membership(db,transaction){
  const get=(sql,...args)=>db.prepare(sql).get(...args);
  transaction(()=>{
    db.exec(`CREATE TABLE IF NOT EXISTS household_pair_at_upgrade (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), generation TEXT, first_user TEXT, second_user TEXT
    );
    CREATE TRIGGER IF NOT EXISTS pairs_one_membership_insert BEFORE INSERT ON pairs
      WHEN EXISTS (SELECT 1 FROM pairs WHERE a IN (NEW.a,NEW.b) OR b IN (NEW.a,NEW.b))
      BEGIN SELECT RAISE(ABORT,'Pair membership already exists'); END;
    CREATE TRIGGER IF NOT EXISTS cancel_ineligible_pair_requests AFTER UPDATE OF gender,active ON users
      WHEN NEW.gender IS NOT OLD.gender OR NEW.active<>OLD.active
      BEGIN DELETE FROM pair_requests WHERE sender=NEW.id OR recipient=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS pairs_immutable_membership BEFORE UPDATE OF id,a,b ON pairs
      WHEN OLD.id<>NEW.id OR OLD.a<>NEW.a OR OLD.b<>NEW.b
      BEGIN SELECT RAISE(ABORT,'Pair membership is immutable'); END;`);
    if(!db.prepare('SELECT 1 FROM household_pair_at_upgrade WHERE singleton=1').get()){
      const candidates=db.prepare(`SELECT p.id,p.a,p.b FROM pairs p
        JOIN public_account_ids x ON x.owner=p.a AND x.retired=0
        JOIN public_account_ids y ON y.owner=p.b AND y.retired=0
        JOIN users ua ON ua.id=p.a AND ua.active=1 AND ua.mini_account_only=0
        JOIN users ub ON ub.id=p.b AND ub.active=1 AND ub.mini_account_only=0
        WHERE ua.gender IN ('male','female') AND ub.gender IN ('male','female') AND ua.gender<>ub.gender
        AND x.code IN (520,521) AND y.code IN (520,521) AND x.code<>y.code
        AND (SELECT count(*) FROM pairs q WHERE q.a IN (p.a,p.b) OR q.b IN (p.a,p.b))=1`).all();
      const row=candidates.length===1?candidates[0]:null;
      db.prepare('INSERT INTO household_pair_at_upgrade VALUES(1,?,?,?)').run(row?.id??null,row?.a??null,row?.b??null);
    }
    // Existing rows can be attributed only while their two owners are known.
    db.exec(`CREATE TABLE IF NOT EXISTS couple_spaces (
      first_user TEXT NOT NULL, second_user TEXT NOT NULL, space TEXT NOT NULL UNIQUE,
      PRIMARY KEY(first_user,second_user), CHECK(first_user<second_user)
    ) WITHOUT ROWID;
    INSERT INTO couple_spaces SELECT min(a,b),max(a,b),id FROM pairs WHERE a<>b
      ON CONFLICT(first_user,second_user) DO NOTHING;
    CREATE TRIGGER IF NOT EXISTS remember_couple_space AFTER INSERT ON pairs BEGIN
      INSERT INTO couple_spaces VALUES(min(NEW.a,NEW.b),max(NEW.a,NEW.b),NEW.id)
        ON CONFLICT(first_user,second_user) DO NOTHING;
    END;`);
  });
  function pairAccess(me) {
    const row=get(`SELECT p.id, CASE WHEN h.singleton IS NULL THEN 'shared' ELSE 'legacy' END AS kind
      FROM pairs p JOIN users u ON u.id=? AND u.active=1
      JOIN users v ON v.id=CASE WHEN p.a=u.id THEN p.b ELSE p.a END AND v.active=1
      JOIN public_account_ids x ON x.owner=u.id AND x.retired=0
      JOIN public_account_ids y ON y.owner=v.id AND y.retired=0
      LEFT JOIN household_pair_at_upgrade h ON (
        (h.first_user=p.a AND h.second_user=p.b) OR (h.first_user=p.b AND h.second_user=p.a)
        OR (h.generation IS NULL AND h.first_user IS NULL AND h.second_user IS NULL))
        AND x.code IN (520,521) AND y.code IN (520,521) AND x.code<>y.code AND u.mini_account_only=0 AND v.mini_account_only=0
      WHERE (p.a=u.id OR p.b=u.id) AND u.gender IN ('male','female') AND v.gender IN ('male','female')
        AND u.gender<>v.gender AND (SELECT count(*) FROM pairs q WHERE q.a IN (p.a,p.b) OR q.b IN (p.a,p.b))=1`,me);
    return row?{paired:true,pairId:row.id,kind:row.kind}:{paired:false,pairId:null,kind:'locked'};
  }
  function spaceFor(id,actor){
    return get(`SELECT s.space FROM pairs p JOIN couple_spaces s
      ON s.first_user=min(p.a,p.b) AND s.second_user=max(p.a,p.b)
      WHERE p.id=? AND (p.a=? OR p.b=?)`,id,actor,actor)?.space;
  }
  return {pairAccess,spaceFor};
};
