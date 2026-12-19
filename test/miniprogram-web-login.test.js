'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createHandoff,cookieValue,TTL}=require('../miniprogram-web-login');
test('browser challenges expire, replacing a browser code revokes the old attempt, and cookies cannot be duplicated',()=>{
 let now=1;const h=createHandoff({clock:()=>now});
 const a=h.start(),b=h.start(a.cookie),actor={userId:'synthetic',valid:()=>true};
 assert.equal(h.approve(a.code,actor),null);
 const proof=h.approve(b.code,actor);
 assert.equal(cookieValue({headers:{cookie:'__Host-couple_wx_handoff='+b.cookie+'; __Host-couple_wx_handoff='+a.cookie}}),'');
 now+=TTL;
 assert.equal(h.finish(b.code,b.cookie,proof),null);
});
test('failed proofs are bounded and a revoked actor cannot issue a browser session',()=>{
 let live=true;const h=createHandoff(),a=h.start(),b=h.start(),who={valid:()=>live};
 const proof=h.approve(a.code,who),second=h.approve(b.code,who);
 const bad=(proof[0]==='a'?'b':'a')+proof.slice(1);
 for(let i=0;i<5;i++)assert.equal(h.finish(a.code,a.cookie,bad),null);
 assert.equal(h.finish(a.code,a.cookie,proof),null);
 live=false;assert.equal(h.finish(b.code,b.cookie,second),null);
});

