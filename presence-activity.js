'use strict';
const {randomUUID}=require('node:crypto');
const DAY=86_400_000, ZONE=8*3_600_000, RETAIN=3*DAY;
const IDLE=30_000, PROOF=22_000, BUCKET=15*60_000;
const SECTIONS=['home','daily','album','timeline','play','profile'];
const TAB=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const dateAt=t=>new Date(t+ZONE).toISOString().slice(0,10);
function pulseInfo(activity){
  if(activity===undefined)return {tab:null,section:null,visible:true};
  if(!activity||typeof activity!=='object'||Array.isArray(activity)||
    !Object.keys(activity).every(key=>['tab','section','visible','resume'].includes(key))||
    typeof activity.visible!=='boolean'||(activity.resume!==undefined&&typeof activity.resume!=='boolean')||
    typeof activity.tab!=='string'||!TAB.test(activity.tab)||
    !(activity.section===null||SECTIONS.includes(activity.section))||(!activity.visible&&activity.section!==null))
    throw Object.assign(new Error('站内栏目活动格式无效'),{status:400});
  return activity;
}

function setupActivity(db){
  const get=(q,...args)=>db.prepare(q).get(...args);
  const all=(q,...args)=>db.prepare(q).all(...args);
  const run=(q,...args)=>db.prepare(q).run(...args);
  const columns=new Set(all('PRAGMA table_info(visits)').map(x=>x.name));
  if(!columns.has('login_run'))db.exec('ALTER TABLE visits ADD COLUMN login_run TEXT');
  if(!columns.has('closed'))db.exec('ALTER TABLE visits ADD COLUMN closed INTEGER NOT NULL DEFAULT 1 CHECK(closed IN (0,1))');
  if(!columns.has('sections_json'))db.exec("ALTER TABLE visits ADD COLUMN sections_json TEXT NOT NULL DEFAULT '{}'");
  const consent=new Set(all('PRAGMA table_info(pair_consent)').map(x=>x.name));
  if(!consent.has('activity'))db.exec('ALTER TABLE pair_consent ADD COLUMN activity INTEGER NOT NULL DEFAULT 0 CHECK(activity IN (0,1))');
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS visit_login_run ON visits(login_run) WHERE login_run IS NOT NULL;
    CREATE INDEX IF NOT EXISTS visits_retention ON visits(seen);
    CREATE TRIGGER IF NOT EXISTS revoke_section_activity_after_user_change
    AFTER UPDATE OF gender,active ON users
    WHEN NEW.gender IS NOT OLD.gender OR (NEW.active=0 AND OLD.active IS NOT 0) BEGIN
      UPDATE pair_consent SET activity=0 WHERE pair IN (SELECT id FROM pairs WHERE a=NEW.id OR b=NEW.id);
      UPDATE visits SET closed=1,sections_json='{}' WHERE pair IN (SELECT id FROM pairs WHERE a=NEW.id OR b=NEW.id);
    END;
  `);
  // The server's auth sessions are ephemeral. A process restart cannot resume their leases.
  run('UPDATE visits SET closed=1 WHERE closed=0');
  const readOwn=(ref,pair,owner)=>get('SELECT seen,closed,sections_json FROM visits WHERE login_run=? AND pair=? AND owner=?',ref,pair,owner);
  const close=slot=>{
    const lease=slot?.activityLog;
    if(!lease)return;
    run('UPDATE visits SET closed=1 WHERE login_run=? AND pair=? AND owner=? AND closed=0',lease.ref,lease.pair,lease.owner);
    delete slot.activityLog;
  };
  function clipBuckets(buckets,cutoff){
    for(const key of Object.keys(buckets))if(Number(key)<cutoff)delete buckets[key];
    return buckets;
  }
  function credit(buckets,section,from,to){
    // Aggregate only. Do not store browser/tab references, page paths or a sequence of events.
    while(from<to){
      const start=Math.floor(from/BUCKET)*BUCKET, end=Math.min(to,start+BUCKET);
      const slot=buckets[start]??=(Object.create(null));
      slot[section]=(slot[section]||0)+end-from;from=end;
    }
  }
  function heartbeat(slot,ctx,body,now){
    const signal=pulseInfo(body.activity);
    if(!ctx.mutual||!slot)return signal;
    let lease=slot.activityLog;
    if(lease&&(lease.pair!==ctx.pair||lease.owner!==ctx.actorId)){close(slot);lease=null;}
    let row=lease?readOwn(lease.ref,ctx.pair,ctx.actorId):null;
    if(row&&(row.closed||now-row.seen>=IDLE)){lease.last=null;if(!signal.visible)return signal;}
    if(!row){
      if(!signal.visible)return signal;
      lease={ref:lease?.ref??randomUUID(),pair:ctx.pair,owner:ctx.actorId,last:null};
      slot.activityLog=lease;
      run('INSERT INTO visits(pair,owner,started,seen,login_run,closed) VALUES(?,?,?,?,?,0)',ctx.pair,ctx.actorId,now,now,lease.ref);
      row=readOwn(lease.ref,ctx.pair,ctx.actorId);
    }
    const last=lease.last, owns=last?.tab===signal.tab;
    const buckets=clipBuckets(JSON.parse(row.sections_json),now-RETAIN);
    if(!ctx.activityMutual)lease.last=null;
    else if(signal.tab&&(!last||owns||(signal.visible&&now-last.at>PROOF))){
      if(signal.visible&&!signal.resume&&last&&owns&&last.section&&now>last.at&&now-last.at<=PROOF)credit(buckets,last.section,last.at,now);
      lease.last=signal.visible&&signal.section?{tab:signal.tab,section:signal.section,at:now}:null;
    }
    run('UPDATE visits SET seen=?,closed=?,sections_json=? WHERE login_run=?',
      signal.visible?Math.max(row.seen,now):row.seen,signal.visible?0:row.closed,JSON.stringify(buckets),lease.ref);
    return signal;
  }
  function clearDetails(pair){run("UPDATE visits SET sections_json='{}' WHERE pair=? AND sections_json<>'{}'",pair);}
  function prune(now){
    const cutoff=now-RETAIN;
    run('DELETE FROM visits WHERE seen<=?',cutoff);
    run('UPDATE visits SET closed=1 WHERE closed=0 AND seen<=?',now-IDLE);
    for(const row of all("SELECT id,sections_json FROM visits WHERE started<? AND sections_json<>'{}'",cutoff+BUCKET)){
      const clipped=JSON.stringify(clipBuckets(JSON.parse(row.sections_json),cutoff));
      if(clipped!==row.sections_json)run('UPDATE visits SET sections_json=? WHERE id=?',clipped,row.id);
    }
  }
  const out=counts=>SECTIONS.filter(key=>counts[key]>0).map(key=>({key,ms:counts[key]}));
  function history(pair,owner,now,details){
    const cutoff=now-RETAIN;
    const rows=all('SELECT started,seen,closed,sections_json FROM visits WHERE pair=? AND owner=? AND seen>? ORDER BY seen DESC,id DESC LIMIT 120',pair,owner,cutoff)
      .map(row=>{
        const started=Math.max(cutoff,row.started),seen=row.seen,max=details?clipBuckets(JSON.parse(row.sections_json),cutoff):{};
        const days=new Map(), totals=Object.create(null);
        const sum=sections=>sections.reduce((ms,part)=>ms+part.ms,0);
        // No-duration legacy logins still belong to the dates they touched.
        for(let t=started;t<=seen;t=(Math.floor((t+ZONE)/DAY)+1)*DAY-ZONE)days.set(dateAt(t),Object.create(null));
        for(const [bucket,counts] of Object.entries(max)){
          const date=dateAt(Number(bucket));
          if(!days.has(date))days.set(date,Object.create(null));
          const day=days.get(date);
          for(const key of SECTIONS)if(Number.isSafeInteger(counts[key])&&counts[key]>0){
            day[key]=(day[key]||0)+counts[key];totals[key]=(totals[key]||0)+counts[key];
          }
        }
        const sections=out(totals);
        return {started,seen,active:!row.closed&&now-seen<IDLE,activeMs:sum(sections),sections,
          days:[...days].sort(([a],[b])=>a.localeCompare(b)).map(([date,counts])=>{
            const sections=out(counts);return {date,activeMs:sum(sections),sections};
          })};
      });
    return {online:rows.length>0&&now-rows[0].seen<IDLE,rows};
  }
  function recentHome(pair,viewer,peer,now,page=0){
    if(!Number.isInteger(page)||page<0||page>99)return [];
    const cutoff=now-RETAIN;
    // Exclude legacy ungrouped visits; these were not known individual login sessions.
    return all('SELECT owner,started,seen,sections_json FROM visits WHERE pair=? AND owner IN (?,?) AND login_run IS NOT NULL AND seen>? AND seen<=? ORDER BY seen DESC,id DESC LIMIT ? OFFSET ?',
      pair,viewer,peer,cutoff,now,page?61:2,page?(page-1)*60:0).flatMap(row=>{
      if(!Number.isSafeInteger(row.started)||!Number.isSafeInteger(row.seen)||row.started>row.seen)return [];
      const startedAt=Math.max(cutoff,row.started),seenAt=row.seen,counts=Object.create(null);
      let buckets;try{buckets=JSON.parse(row.sections_json);}catch{return [];}
      if(!buckets||typeof buckets!=='object'||Array.isArray(buckets))return [];
      let remaining=seenAt-startedAt;
      for(const [key,values]of Object.entries(buckets)){
        const time=Number(key);
        if(!Number.isSafeInteger(time)||time%BUCKET!==0||time<cutoff||time>seenAt||!values||typeof values!=='object')continue;
        for(const section of SECTIONS){
          const ms=values[section];
          if(Number.isSafeInteger(ms)&&ms>0&&ms<=BUCKET&&ms<=remaining){counts[section]=(counts[section]||0)+ms;remaining-=ms;}
        }
      }
      const sections=out(counts);
      return [{actor:row.owner===viewer?'self':'partner',startedAt,seenAt,activeMs:sections.reduce((n,x)=>n+x.ms,0),sections}];
    });
  }
  return {heartbeat,prune,history,recentHome,close,clearDetails};
}
module.exports={setupActivity,pulseInfo};
