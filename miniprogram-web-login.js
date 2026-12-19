'use strict';
const crypto=require('node:crypto');
const COOKIE='__Host-couple_wx_handoff',TTL=120_000,SESSION_SECONDS=1800;
const CODE=/^[A-Za-z0-9_-]{22}$/,PROOF=/^[A-Za-z0-9_-]{12}$/,SECRET=/^[A-Za-z0-9_-]{32}$/;
function createHandoff({clock=Date.now,random=crypto.randomBytes}={}){
 const pending=new Map();
 let minute=-1,starts=0;
 const nonce=n=>random(n).toString('base64url');
 const hash=value=>crypto.createHash('sha256').update(value).digest();
 const key=value=>hash(value).toString('hex');
 const prune=now=>{for(const [k,s] of pending)if(s.expires<=now)pending.delete(k);};
 const owns=(cookie,slot)=>SECRET.test(cookie||'')&&!!slot&&crypto.timingSafeEqual(hash(cookie),slot.owner);
 return {
  start(previous){
   const now=clock(),win=Math.floor(now/60000);prune(now);
   if(win!==minute){minute=win;starts=0;}
   if(starts>=30||pending.size>=60)return null;
   starts++;
   if(SECRET.test(previous||''))for(const [k,s] of pending)if(owns(previous,s))pending.delete(k);
   const code=nonce(16),cookie=nonce(24);
   pending.set(key(code),{owner:hash(cookie),expires:now+TTL,tries:5});
   return {code,cookie};
  },
  approve(code,actor){
   prune(clock());
   if(typeof code!=='string'||!CODE.test(code)||!actor.valid())return null;
   const slot=pending.get(key(code));
   if(!slot||slot.approval)return null;
   const proof=nonce(9);
   slot.approval={actor,proof:hash(proof)};
   return proof;
  },
  finish(code,cookie,proof){
   prune(clock());
   if(typeof code!=='string'||!CODE.test(code)||typeof proof!=='string'||!PROOF.test(proof))return null;
   const k=key(code),s=pending.get(k);
   if(!owns(cookie,s)||!s.approval)return null;
   if(!s.approval.actor.valid()){pending.delete(k);return null;}
   if(!crypto.timingSafeEqual(s.approval.proof,hash(proof))){
    if(--s.tries===0)pending.delete(k);
    return null;
   }
   pending.delete(k);
   return s.approval.actor;
  },
 };
}
function cookieValue(req){
 const pairs=String(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='));
 return pairs.length===1?pairs[0].slice(COOKIE.length+1):'';
}
function cookieHeader(value,maxAge){return COOKIE+'='+value+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age='+maxAge;}
module.exports={createHandoff,cookieValue,cookieHeader,TTL,SESSION_SECONDS};
