'use strict';
function normalizeAnniversary(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==3||
   !['title','date','note'].every(key=>Object.hasOwn(body,key)&&typeof body[key]==='string'))
   return {error:'请填写名称、日期与备注'};
 const title=body.title.trim(),date=body.date,note=body.note.trim();
 // Civil calendar validation only. Do not convert or shift the saved date to the device timezone.
 const time=/^\d{4}-\d{2}-\d{2}$/.test(date)&&!date.startsWith('0000')?Date.parse(date+'T00:00:00Z'):NaN;
 if(!title||title.length>80||/[\x00-\x1f\x7f]/.test(title)||note.length>300||
   /[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/.test(note)||!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==date)
   return {error:'请填写有效日期，名称最多 80 字，备注最多 300 字'};
 return {fields:{title,date,note}};
}
module.exports={normalizeAnniversary};

