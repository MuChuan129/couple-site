'use strict';
const {randomUUID}=require('node:crypto');

// Use the same rows as the personal-space and Mini Program APIs. No filenames,
// site-wide settings or legacy album IDs are resolved on this path.
module.exports=function content(db,transaction,relation,owner,pairId,valid){
  function withSpace(fn){
    let result;
    transaction(()=>{
      const current=relation.pairAccess(owner);
      const space=relation.spaceFor(pairId,owner);
      if(!space||!valid()||current.kind!=='shared'||current.pairId!==pairId)
        throw Object.assign(new Error('配对已变化，请刷新页面'),{status:409,code:'couple-context-changed'});
      result=fn(space);
    });
    return result;
  }
  const photos="SELECT id,title AS name,mime,day AS createdAt FROM couple_space_entries_v1 WHERE generation=? AND kind='photo' AND subject=''";
  const anniversaries="SELECT id,title,day AS date,note FROM couple_space_entries_v1 WHERE generation=? AND kind='anniversary' AND subject=''";
  const remove=(kind,id)=>withSpace(space=>db.prepare("DELETE FROM couple_space_entries_v1 WHERE generation=? AND kind=? AND subject='' AND id=?").run(space,kind,id));
  function add(kind,id,day,title,note,mime=null,payload=null){
    withSpace(space=>{
      const n=db.prepare('SELECT count(*) AS n FROM couple_space_entries_v1 WHERE generation=? AND kind=?').get(space,kind).n;
      if(n>=(kind==='photo'?24:120))throw Object.assign(new Error('这个栏目已达到存储上限'),{status:422});
      db.prepare(`INSERT INTO couple_space_entries_v1
        (generation,kind,subject,id,author,day,title,note,version,shared,mime,payload)
        VALUES(?,?,'',?,?,?,?,?,?,1,?,?)`).run(space,kind,id,owner,day,title,note,randomUUID(),mime,payload);
    });
  }
  return {
    readState:()=>withSpace(space=>({
      settings:{title:'小小的我们',welcome:'今天也要记得，喜欢你这件事。',subtitle:''},
      photos:db.prepare(photos+' ORDER BY day DESC,id DESC').all(space),
      anniversaries:db.prepare(anniversaries+' ORDER BY day,id').all(space)
    })),
    addPhoto:({id,createdAt,name,mime},bytes)=>add('photo',id,createdAt,name,'',mime,bytes),
    getPhoto:id=>withSpace(space=>db.prepare("SELECT mime,payload FROM couple_space_entries_v1 WHERE generation=? AND kind='photo' AND subject='' AND id=?").get(space,id)),
    renamePhoto:(id,name)=>withSpace(space=>db.prepare(`UPDATE couple_space_entries_v1 SET title=?,version=?
      WHERE generation=? AND kind='photo' AND subject='' AND id=? RETURNING id,title AS name,mime,day AS createdAt`).get(name,randomUUID(),space,id)),
    deletePhoto:id=>remove('photo',id),
    addAnniversary:({id,date,title,note})=>add('anniversary',id,date,title,note),
    updateAnniversary:(id,{title,date,note})=>withSpace(space=>db.prepare(`UPDATE couple_space_entries_v1 SET title=?,day=?,note=?,version=?
      WHERE generation=? AND kind='anniversary' AND subject='' AND id=? RETURNING id,title,day AS date,note`).get(title,date,note,randomUUID(),space,id)),
    deleteAnniversary:id=>remove('anniversary',id)
  };
};
