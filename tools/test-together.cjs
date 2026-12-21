'use strict';
// Older service tests address invitations by synthetic username. Resolve those
// names in the fixture only. The public handler accepts numeric public IDs.
const createTogether=require('../together');
module.exports=(db,...args)=>{
  const service=createTogether(db,...args);
  function call(id,body,...rest){
    if(['accept','decline','invite','cancel','unlink'].includes(body?.action)){
      const publicId=body.publicId??db.prepare('SELECT code FROM public_account_ids JOIN users ON owner=id WHERE username=?').get(body.username??'')?.code;
      const state=service.pairingAction(id,{action:body.action,publicId,pairId:body.pair??null},()=>true);
      return state.paired?service(id):state;
    }
    return service(id,body,...rest);
  }
  return Object.assign(call,service);
};
