'use strict';

const copyTestServerSources = require('../tools/test-server-sources.cjs');

const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes, scryptSync } = require('node:crypto');
const test = require('node:test');

test('self profile, confidential avatar, stable active pair and session revocation', async () => {
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'couple-profile-test-'));
  const oldPort=process.env.COUPLE_PORT;
  let store, fixture;
  try {
    // A separate directory with fresh synthetic database; never touch project data/.
    copyTestServerSources(work);
    fs.appendFileSync(path.join(work,'database.js'),'\nmodule.exports.closeFixture=()=>{module.exports.heroMessages.close();db.close();}; module.exports.fixtureDb=db;\n');
    fs.appendFileSync(path.join(work,'server.js'),'\nmodule.exports={server,addSession:(sid,userId)=>sessions.set(sid,{userId,expires:Date.now()+60000})};\n');
    process.env.COUPLE_PORT='0';
    fixture=require(path.join(work,'server.js'));
    store=require(path.join(work,'database.js'));
    const original=randomBytes(9).toString('hex'), next=randomBytes(3).toString('hex');
    for(const [id,username] of [['a','alice'],['b','bob'],['c','charlie']]) {
      const salt=randomBytes(16).toString('hex');
      store.addUser({id,username,displayName:username,active:true,role:'user',salt,hash:scryptSync(original,salt,64).toString('hex')});
      fixture.addSession(username,id);
    }
    fixture.addSession('alice-second','a');
    store.changeOwnProfile('a',{gender:'female'});
    store.changeOwnProfile('b',{gender:'male'});
    store.together('a',{pair:null,action:'invite',publicId:store.getUserById('b').publicId});
    store.together('b',{pair:null,action:'accept',username:'alice'});
    const scope=store.together('a').pair;
    store.together('a',{pair:scope,action:'period',start:'2025-01-01',end:'2025-01-02',note:'fixture only'},'period');
    store.together('a',{pair:scope,action:'share',on:true});
    if(!fixture.server.listening) await once(fixture.server,'listening');
    const origin='http://127.0.0.1:'+fixture.server.address().port;
    const req=(url,key,method='GET',body)=>fetch(origin+url,{
      method,
      headers:{...(key?{cookie:'couple_session='+key}:{}),...(body?{'content-type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined
    });
    const patch=(value,key='alice')=>req('/api/profile',key,'PATCH',value);
    assert.equal((await req('/api/profile')).status,401);
    const first=await (await req('/api/profile','alice')).json();
    assert.deepEqual(first,{id:'a',username:'alice',displayName:'alice',role:'user',gender:'female',publicId:store.getUserById('a').publicId,avatarUrl:null});
    const unknown=await (await req('/api/profile','charlie')).json();
    assert.equal(unknown.gender,null);
    assert.equal((await patch({gender:'unknown'},'charlie')).status,400);
    assert.equal((await patch({gender:'male'},'charlie')).status,200);
    assert.equal((await patch({gender:'female'})).status,200);
    assert.equal((await patch({gender:null,displayName:'cannot mutate'})).status,409);
    assert.equal(store.getUserById('a').displayName,'alice');
    assert.equal((await patch({gender:'male'})).status,409);
    assert.equal((await patch({displayName:'one',role:'admin'})).status,400);
    assert.equal((await patch({displayName:'   '})).status,400);
    assert.equal((await patch({displayName:'new <name>'})).status,200);
    assert.equal((await patch({username:'newalice'})).status,403);
    assert.equal((await patch({username:'newalice',currentPassword:'not it'})).status,403);
    assert.equal((await patch({username:'BOB',currentPassword:original,displayName:'must stay unchanged',newPassword:next})).status,409);
    assert.equal(store.getUserById('a').displayName,'new <name>');
    assert.equal(store.getUserById('a').username,'alice');
    const before=store.getUserById('a');
    assert.equal(before.hash,scryptSync(original,before.salt,64).toString('hex'));
    assert.equal((await req('/api/me','alice-second')).status,200);

    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/ydQAAAAASUVORK5CYII=','base64');
    const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
    const uri=(mime,bytes)=>'data:'+mime+';base64,'+bytes.toString('base64');
    const upload=(data,key='alice')=>req('/api/profile/avatar',key,'POST',{data});
    assert.equal((await upload(uri('image/png',png),null)).status,401);
    assert.equal((await upload(uri('image/png',png.subarray(0,8)))).status,400);
    assert.equal((await upload(uri('image/gif',png))).status,400);
    const big=Buffer.alloc(6*1024*1024+1);png.copy(big);
    assert.equal((await upload(uri('image/png',big))).status,413);
    const uploaded=await upload(uri('image/png',png));
    assert.equal(uploaded.status,200);
    const {avatarUrl}=await uploaded.json();
    assert.match(avatarUrl,/^\/api\/profile\/avatar\/a\?v=/);
    assert.equal((await req(avatarUrl)).status,401);
    assert.equal((await req(avatarUrl,'charlie')).status,404);
    const pairedAvatar=await req(avatarUrl,'bob');
    assert.equal(pairedAvatar.headers.get('cache-control'),'private, no-store');
    assert.equal(pairedAvatar.headers.get('x-content-type-options'),'nosniff');
    assert.deepEqual(Buffer.from(await pairedAvatar.arrayBuffer()),png);
    const swap=await (await upload(uri('image/gif',gif))).json();
    assert.notEqual(swap.avatarUrl,avatarUrl);
    assert.deepEqual(Buffer.from(await (await req(swap.avatarUrl,'alice')).arrayBuffer()),gif);
    assert.equal(fs.readdirSync(path.join(work,'data','media')).length,1);

    const badNext=randomBytes(3).toString('hex').slice(0,5);
    assert.equal((await patch({newPassword:badNext,currentPassword:original})).status,400);
    const renamed=await patch({username:'alice_new',currentPassword:original,newPassword:next});
    assert.equal(renamed.status,200);
    assert.deepEqual(await renamed.json(),{id:'a',username:'alice_new',displayName:'new <name>',role:'user',gender:'female',publicId:store.getUserById('a').publicId,avatarUrl:swap.avatarUrl});
    assert.equal((await req('/api/me','alice-second')).status,401);
    assert.equal((await req('/api/me','alice')).status,200);
    assert.equal(store.findUserByUsername('alice'),null);
    const after=store.findUserByUsername('alice_new');
    assert.equal(after.id,'a');
    assert.equal(after.active,true);
    assert.equal(after.hash,scryptSync(next,after.salt,64).toString('hex'));
    assert.notEqual(after.salt,before.salt);
    const getFeed=(key)=>req('/api/danmaku',key);
    const send=(key,body)=>req('/api/danmaku',key,'POST',body);
    assert.equal((await getFeed()).status,401);
    const {serverNow:emptyNow,...empty}=await (await getFeed('charlie')).json();
    assert.ok(Number.isSafeInteger(emptyNow));
    assert.deepEqual(empty,{paired:false,scope:null,messages:[],permanent:null});
    assert.equal((await send('charlie',{scope,text:'not in pair'})).status,409);
    assert.equal((await send('alice',{scope:'stale',text:'not in pair'})).status,409);
    assert.equal((await send('alice',{scope,text:'<script>not markup</script>'})).status,400);
    assert.equal((await send('alice',{scope,text:'测'.repeat(4300)})).status,413);
    const sent=await send('alice',{scope,text:'你好 👋'});
    assert.equal(sent.status,201);
    const shared=await (await getFeed('bob')).json();
    assert.equal(shared.messages[0].username,'alice_new');
    assert.equal(shared.messages[0].text,'你好 👋');
    assert.equal(shared.messages[0].expiresAt-shared.messages[0].createdAt,2*60*60*1000);
    assert.equal(shared.permanent,null);
    assert.equal(Object.hasOwn(shared.messages[0],'sender'),false);
    assert.equal((await send('alice',{scope,text:'too fast'})).status,429);
    const savedPermanent=await send('bob',{scope,text:'永久显示给当前配对',permanent:true});
    assert.equal(savedPermanent.status,201);
    const ownPermanent=(await savedPermanent.json()).permanent;
    assert.equal(ownPermanent.own,true);
    assert.equal(ownPermanent.expiresAt,null);
    const otherPermanent=(await (await getFeed('alice')).json()).permanent;
    assert.equal(otherPermanent.id,ownPermanent.id);
    assert.equal(otherPermanent.own,false);
    const denied=await send('alice',{scope,action:'removePermanent',id:ownPermanent.id});
    assert.equal(denied.status,403);
    assert.equal((await (await getFeed('bob')).json()).permanent.id,ownPermanent.id);
    const fromBob=await (await req('/api/together?view=period','bob')).json();
    assert.equal(fromBob.pair,scope);
    assert.deepEqual(fromBob.partner,{id:'a',username:'alice_new',name:'new <name>',active:1,gender:'female',publicId:store.getUserById('a').publicId,avatarUrl:swap.avatarUrl});
    assert.equal(fromBob.me.id,'b');
    assert.equal(fromBob.pairEligibility,'active');
    assert.equal(fromBob.periodAccess,'read');
    assert.deepEqual(fromBob.periods,[]);
    assert.equal(fromBob.partner.gender,'female');
    assert.equal((await req('/api/together?view=period','bob','POST',{pair:scope,action:'period',start:'2025-01-01',end:'',note:''})).status,403);
    assert.equal(fromBob.shared[0].note,'fixture only');
    const fromCharlie=await (await req('/api/together','charlie')).json();
    assert.equal(fromCharlie.partner,null);
    assert.equal(Object.hasOwn(fromCharlie.me,'hash'),false);
    store.together('b',{pair:scope,action:'unlink'});
    assert.equal((await req(swap.avatarUrl,'bob')).status,404);
    assert.equal((await send('bob',{scope,text:'old pair'})).status,409);
    assert.equal((await (await getFeed('alice')).json()).paired,false);
    store.together('a',{pair:null,action:'invite',publicId:store.getUserById('b').publicId});
    store.together('b',{pair:null,action:'accept',username:'alice_new'});
    const afterPair=await (await getFeed('alice')).json();
    assert.notEqual(afterPair.scope,scope);
    assert.deepEqual(afterPair.messages,[]);
    assert.equal(afterPair.permanent,null);
    assert.equal((await req(swap.avatarUrl,'alice')).status,200);
    const removed=await req('/api/profile/avatar','alice','DELETE');
    assert.equal((await removed.json()).avatarUrl,null);
    assert.equal((await req(swap.avatarUrl,'alice')).status,404);
    assert.equal(fs.readdirSync(path.join(work,'data','media')).length,0);

    // Simulate a pre-policy relationship/consents and records without giving
    // normal application routes any way to create a legacy-invalid relation.
    for(const [id,username] of [['d','legacyd'],['e','legacye']]) {
      const salt=randomBytes(16).toString('hex');
      store.addUser({id,username,displayName:username,active:true,role:'user',salt,hash:scryptSync(original,salt,64).toString('hex')});
      fixture.addSession(username,id);
    }
    const legacyScope='legacy-pair';
    store.fixtureDb.prepare('INSERT INTO pairs(id,a,b) VALUES(?,?,?)').run(legacyScope,'d','e');
    store.fixtureDb.prepare('INSERT INTO pair_consent(pair,owner,periods,presence) VALUES(?,?,?,?)').run(legacyScope,'d',1,1);
    store.fixtureDb.prepare('INSERT INTO pair_consent(pair,owner,periods,presence) VALUES(?,?,?,?)').run(legacyScope,'e',0,1);
    store.fixtureDb.prepare('INSERT INTO period_log(id,owner,start,end,note) VALUES(?,?,?,?,?)').run('old-date','d','2025-02-01','2025-02-02','saved before eligibility');
    assert.equal((await patch({gender:'female'},'legacyd')).status,200);
    const inspect=async(key)=> (await req('/api/together?view=period',key)).json();
    const suspended=await inspect('legacye');
    assert.equal(suspended.pair,legacyScope);
    assert.equal(suspended.pairEligibility,'needs_gender');
    assert.equal(suspended.periodAccess,'setup');
    assert.equal(suspended.partner,null);
    assert.equal(suspended.shared,null);
    assert.equal((await (await getFeed('legacye')).json()).paired,false);
    assert.equal((await inspect('legacyd')).periods[0].id,'old-date');
    assert.equal((await patch({gender:'female'},'legacye')).status,200);
    assert.equal((await inspect('legacye')).pairEligibility,'incompatible');
    assert.equal((await patch({gender:'male'},'legacye')).status,200);
    const restored=await inspect('legacye');
    assert.equal(restored.pairEligibility,'active');
    assert.equal(restored.pair,legacyScope);
    assert.equal(restored.periodAccess,'read');
    assert.equal(restored.enabled,false);
    assert.equal(restored.otherEnabled,false);
    assert.equal(restored.shared,null);
    assert.equal((await req('/api/together?view=period','legacyd','POST',{pair:legacyScope,action:'share',on:true})).status,200);
    assert.equal((await inspect('legacye')).shared[0].id,'old-date');
    const legacyPin=await send('legacye',{scope:legacyScope,text:'之后主动移除',permanent:true});
    assert.equal(legacyPin.status,201);
    const {id:legacyPinId}=(await legacyPin.json()).permanent;
    assert.equal((await send('legacye',{scope:legacyScope,action:'removePermanent',id:legacyPinId})).status,201);
    assert.equal((await (await getFeed('legacyd')).json()).permanent,null);
  } finally {
    if(oldPort===undefined) delete process.env.COUPLE_PORT; else process.env.COUPLE_PORT=oldPort;
    if(fixture?.server.listening) await new Promise(resolve=>fixture.server.close(resolve));
    store?.closeFixture();
    const target=fs.realpathSync(work), parent=fs.realpathSync(os.tmpdir());
    if(path.dirname(target)!==parent || !path.basename(target).startsWith('couple-profile-test-')) throw new Error('Refusing to clean unexpected fixture directory');
    fs.rmSync(target,{recursive:true,force:true});
  }
});
