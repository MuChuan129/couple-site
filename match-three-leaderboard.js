'use strict';
const {validDuration}=require('./match-three');

// Timed scores are separate; match_three_scores (legacy step mode) is never touched.
module.exports=function createMatchThreeLeaderboard(db,space=null) {
  let statements;
  function prepare(){
    if(statements)return statements;
    if(space!==null){
      db.exec(`CREATE TABLE IF NOT EXISTS space_match_scores(
        space TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        duration INTEGER NOT NULL,score INTEGER NOT NULL,achieved_at INTEGER NOT NULL,
        PRIMARY KEY(space,user_id,duration));
        CREATE TABLE IF NOT EXISTS space_match_runs(
        space TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ends_at INTEGER NOT NULL,settled INTEGER NOT NULL,state TEXT NOT NULL,
        PRIMARY KEY(space,user_id));`);
      function scoped(sql){
        const stmt=db.prepare(sql);
        return {get:(...args)=>stmt.get(space,...args),all:(...args)=>stmt.all(space,...args),run:(...args)=>stmt.run(space,...args)};
      }
      return statements={
        score:scoped(`INSERT INTO space_match_scores VALUES(?,?,?,?,?)
          ON CONFLICT(space,user_id,duration) DO UPDATE SET score=excluded.score,achieved_at=excluded.achieved_at
          WHERE excluded.score>space_match_scores.score`),
        rank:scoped(`SELECT u.display_name AS displayName,s.score,s.duration,s.achieved_at AS time
          FROM space_match_scores s JOIN users u ON u.id=s.user_id WHERE s.space=? AND s.duration=? AND u.active=1
          ORDER BY s.score DESC,s.achieved_at,s.user_id LIMIT 30`),
        load:scoped('SELECT state FROM space_match_runs WHERE space=? AND user_id=?'),
        save:scoped(`INSERT INTO space_match_runs VALUES(?,?,?,0,?)
          ON CONFLICT(space,user_id) DO UPDATE SET ends_at=excluded.ends_at,settled=0,state=excluded.state`),
        finish:db.prepare('UPDATE space_match_runs SET settled=1,state=? WHERE user_id=? AND settled=0 AND space=?'),
        due:scoped('SELECT user_id,state FROM space_match_runs WHERE space=? AND settled=0 AND ends_at<=? ORDER BY ends_at')
      };
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS match_three_timed_scores (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        duration INTEGER NOT NULL CHECK(duration IN (3,5,10)),
        score INTEGER NOT NULL CHECK(score>0),
        achieved_at INTEGER NOT NULL,
        PRIMARY KEY(user_id,duration)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS match_three_timed_rank ON match_three_timed_scores(duration,score DESC,achieved_at,user_id);
      CREATE TABLE IF NOT EXISTS match_three_timed_runs (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        ends_at INTEGER NOT NULL,
        settled INTEGER NOT NULL CHECK(settled IN (0,1)),
        state TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS match_three_timed_due ON match_three_timed_runs(settled,ends_at);
    `);
    return statements={
      score:db.prepare(`INSERT INTO match_three_timed_scores VALUES (?,?,?,?)
        ON CONFLICT(user_id,duration) DO UPDATE SET score=excluded.score, achieved_at=excluded.achieved_at
        WHERE excluded.score>match_three_timed_scores.score`),
      rank:db.prepare(`SELECT users.display_name AS displayName,s.score,s.duration,s.achieved_at AS time
        FROM match_three_timed_scores s JOIN users ON users.id=s.user_id WHERE s.duration=? AND users.active=1
        ORDER BY s.score DESC,s.achieved_at ASC,s.user_id ASC LIMIT 30`),
      load:db.prepare('SELECT state FROM match_three_timed_runs WHERE user_id=?'),
      save:db.prepare(`INSERT INTO match_three_timed_runs VALUES(?,?,0,?)
        ON CONFLICT(user_id) DO UPDATE SET ends_at=excluded.ends_at,settled=0,state=excluded.state`),
      finish:db.prepare('UPDATE match_three_timed_runs SET settled=1,state=? WHERE user_id=? AND settled=0'),
      due:db.prepare('SELECT user_id,state FROM match_three_timed_runs WHERE settled=0 AND ends_at<=? ORDER BY ends_at'),
    };
  }
  function settle(user,run){
    if(run.status==='finished')return run;
    if(run.status!=='playing'||!validDuration(run.duration)||!Number.isSafeInteger(run.score)||run.score<0||!Number.isSafeInteger(run.endsAt))
      throw new TypeError('Invalid timed game');
    const q=prepare(), finished={...run,status:'finished'};
    db.exec('BEGIN IMMEDIATE');
    try{
      if(q.finish.run(JSON.stringify(finished),user,...(space===null?[]:[space])).changes && run.score>0)q.score.run(user,run.duration,run.score,run.endsAt);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    return finished;
  }
  return {
    settle,
    load(user){const data=prepare().load.get(user);return data ? JSON.parse(data.state) : null;},
    save(user,run){prepare().save.run(user,run.endsAt,JSON.stringify(run));},
    settleExpired(time){
      for(const row of prepare().due.all(time))settle(row.user_id,JSON.parse(row.state));
    },
    read(duration){
      if(!validDuration(duration))throw new TypeError('Invalid duration');
      return prepare().rank.all(duration).map(({displayName,score,duration,time})=>({displayName,score,duration,achievedAt:new Date(time).toISOString()}));
    }
  };
};
