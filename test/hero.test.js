'use strict';

const copyTestServerSources = require('../tools/test-server-sources.cjs');

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const test = require('node:test');

test('private hero, settings and password boundary through isolated loopback', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(),'couple-hero-test-'));
  let fixture, store;
  const oldPort = process.env.COUPLE_PORT;
  try {
    // Start from the last schema shape of site_settings to exercise additive migration.
    const { DatabaseSync } = require('node:sqlite');
    fs.mkdirSync(path.join(work,'data'));
    const oldDb = new DatabaseSync(path.join(work,'data','site.db'));
    oldDb.exec("CREATE TABLE site_settings (id INTEGER PRIMARY KEY, title TEXT NOT NULL, welcome TEXT NOT NULL, subtitle TEXT NOT NULL, logo_ext TEXT, background_ext TEXT, background_type TEXT); INSERT INTO site_settings (id,title,welcome,subtitle) VALUES (1,'fixture-title','fixture-welcome','fixture-subtitle');");
    oldDb.close();
    copyTestServerSources(work,['fixtureadmin', 'fixturemember']);
    // Test-only fixture wiring in the isolated copy. Actual login and CAPTCHA are not used.
    fs.appendFileSync(path.join(work,'database.js'),'\nmodule.exports.closeFixture = () => { module.exports.heroMessages.close(); db.close(); };\n');
    fs.appendFileSync(path.join(work,'server.js'),'\nmodule.exports = {server, seedFixtureSession: (key,userId) => sessions.set(key,{userId,expires:Date.now()+60000})};\n');
    process.env.COUPLE_PORT='0';
    fixture=require(path.join(work,'server.js'));
    store=require(path.join(work,'database.js'));
    for (const [id,role] of [['fixtureadmin','admin'],['fixturemember','user']]) {
      if(!store.getUserById(id))store.addUser({id,username:id,role,displayName:id,active:true,salt:'synthetic',hash:'unused'});
      fixture.seedFixtureSession(id,id);
    }
    if (!fixture.server.listening) await once(fixture.server,'listening');
    const origin='http://127.0.0.1:'+fixture.server.address().port;
    const request = async (url, opts={})=>fetch(origin+url,{
      method: opts.method, headers: {...await copyTestServerSources.headers(origin,opts.key),
        ...(opts.key ? {cookie:'couple_session='+opts.key} : {}),
        ...(opts.body ? {'content-type':'application/json'} : {})
      }, body:opts.body ? JSON.stringify(opts.body) : undefined
    });
    const admin='fixtureadmin', member='fixturemember';
    const settings=(body,key=admin)=>request('/api/admin/settings',{method:'PATCH',body,key});
    const credentials=require('node:crypto');
    const five=credentials.randomBytes(3).toString('hex').slice(0,5);
    const six=credentials.randomBytes(3).toString('hex');
    const createMember=(password,key=admin)=>request('/api/admin/users',{
      method:'POST', key, body:{username:'newfixture',displayName:'Synthetic',password}
    });
    assert.equal((await createMember(six,member)).status,403);
    assert.equal((await createMember(five)).status,400);
    const created=await createMember(six);
    assert.equal(created.status,201);
    const createdData=await created.json();
    assert.equal(createdData.role,'user');
    assert.equal(Object.hasOwn(createdData,'hash'),false);
    const passwordUpdate=(password,key=admin)=>request('/api/admin/users/'+createdData.id,{method:'PATCH',key,body:{password}});
    assert.equal((await passwordUpdate(six,member)).status,403);
    assert.equal((await passwordUpdate(five)).status,400);
    const reset=credentials.randomBytes(3).toString('hex');
    assert.equal((await passwordUpdate(reset)).status,200);
    const record=store.getUserById(createdData.id);
    assert.equal(record.hash,credentials.scryptSync(reset,record.salt,64).toString('hex'));
    const get=(key)=>request('/api/hero-image',{key});
    const upload=(data,key=admin)=>request('/api/admin/hero-image',{method:'POST',body:{data},key});
    const remove=(key=admin)=>request('/api/admin/hero-image',{method:'DELETE',key});
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/ydQAAAAASUVORK5CYII=','base64');
    const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
    const uri=(mime,bytes)=>'data:'+mime+';base64,'+bytes.toString('base64');
    const mediaPaths=()=>fs.readdirSync(path.join(work,'data','media'));
    assert.equal((await get()).status,401);
    assert.equal((await get(member)).status,404);
    assert.equal((await upload(uri('image/png',png),member)).status,403);
    assert.equal((await remove(member)).status,403);
    assert.equal((await upload('data:image/png;base64,iVB')).status,400);
    assert.equal((await upload(uri('image/gif',png))).status,400);
    const big=Buffer.alloc(6*1024*1024+1); png.copy(big);
    assert.equal((await upload(uri('image/png',big))).status,413);
    assert.deepEqual(mediaPaths(),[]);

    assert.deepEqual(await (await upload(uri('image/png',png))).json(),{ok:true,heroImageUrl:'/api/hero-image'});
    const [file]=mediaPaths();
    const result=await get(member);
    assert.equal(result.status,200);
    assert.equal(result.headers.get('content-type'),'image/png');
    assert.equal(result.headers.get('cache-control'),'private, no-store');
    assert.equal(result.headers.get('x-content-type-options'),'nosniff');
    assert.deepEqual(Buffer.from(await result.arrayBuffer()),png);
    assert.equal((await get()).status,401);
    assert.equal((await request('/api/login-background')).status,404);
    assert.equal((await request('/api/site-logo')).status,404);
    assert.equal((await request('/'+file)).status,401);
    const memberSettings=(await (await request('/api/state',{key:member})).json()).settings;
    assert.equal(memberSettings.heroImageUrl,'/api/hero-image');
    assert.equal(Object.hasOwn(memberSettings,'heroImage'),false);
    assert.equal(Object.hasOwn(memberSettings,'relationshipStart'),false);
    assert.equal((await upload(uri('image/gif',gif))).status,200);
    assert.deepEqual(Buffer.from(await (await get(admin)).arrayBuffer()),gif);
    assert.equal(mediaPaths().length,1);
    assert.notEqual(mediaPaths()[0],file);
    assert.deepEqual(await (await remove()).json(),{ok:true,heroImageUrl:null});
    assert.deepEqual(mediaPaths(),[]);
    assert.equal((await get(member)).status,404);
    assert.equal(Object.hasOwn((await (await request('/api/state',{key:member})).json()).settings,'heroImageUrl'),false);

    const input={relationshipStart:'2024-02-29T19:30',relationshipTimezone:'Asia/Shanghai'};
    assert.equal((await settings(input,member)).status,403);
    const out=await (await settings(input)).json();
    assert.equal(out.title,'fixture-title');
    assert.equal(out.welcome,'fixture-welcome');
    assert.equal(out.subtitle,'fixture-subtitle');
    assert.equal(out.relationshipStart,'2024-02-29T11:30:00.000Z');
    assert.equal(out.relationshipTimezone,'Asia/Shanghai');
    assert.equal((await (await settings({welcome:'new greeting'})).json()).relationshipStart,out.relationshipStart);
    assert.equal((await (await settings({relationshipTimezone:'UTC'})).json()).relationshipStart,out.relationshipStart);
    assert.equal((await settings({relationshipTimezone:'Fake/Timezone'})).status,400);
    assert.equal((await settings({relationshipStart:'2025-02-29T11:30',relationshipTimezone:'UTC'})).status,400);
    assert.equal((await settings({relationshipStart:'2025-03-09T02:30',relationshipTimezone:'America/New_York'})).status,400);
    assert.equal((await settings({relationshipStart:'2025-11-02T01:30',relationshipTimezone:'America/New_York'})).status,400);
    const fractional=await (await settings({relationshipStart:'2025-11-03T10:00',relationshipTimezone:'Asia/Kathmandu'})).json();
    assert.equal(fractional.relationshipStart,'2025-11-03T04:15:00.000Z');
    const cleared=await (await settings({relationshipStart:null})).json();
    assert.equal(Object.hasOwn(cleared,'relationshipStart'),false);
    assert.equal(Object.hasOwn(cleared,'relationshipTimezone'),false);
    assert.equal(cleared.welcome,'new greeting');
  } finally {
    if (oldPort===undefined) delete process.env.COUPLE_PORT; else process.env.COUPLE_PORT=oldPort;
    if (fixture?.server.listening) await new Promise(resolve=>fixture.server.close(resolve));
    store?.closeFixture();
    const target=fs.realpathSync(work), parent=fs.realpathSync(os.tmpdir());
    if (path.dirname(target)!==parent || !path.basename(target).startsWith('couple-hero-test-')) {
      throw new Error('Refusing to clean unexpected fixture directory');
    }
    fs.rmSync(target,{recursive:true,force:true});
  }
});
