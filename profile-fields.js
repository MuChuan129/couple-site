'use strict';
function normalizeProfileFields(body) {
 const fields={};
 if(Object.hasOwn(body,'gender')){
   if(![null,'male','female'].includes(body.gender))return {error:'请选择男、女或未设置'};
   fields.gender=body.gender;
 }
 if(Object.hasOwn(body,'displayName')){
   const name=typeof body.displayName==='string'&&body.displayName.trim();
   if(!name||name.length>60)return {error:'昵称使用 1–60 个字符'};
   fields.displayName=name;
 }
 return {fields};
}
module.exports={normalizeProfileFields};

