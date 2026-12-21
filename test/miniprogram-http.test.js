'use strict';
// Execute the actual server.js HTTP handler with a captured listener, a synthetic DB and no TCP.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const os=require('node:os'),fs=require('node:fs'),path=require('node:path'),{Readable}=require('node:stream'),crypto=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
const actual=require('../miniprogram-auth'),appRoot=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(appRoot,'server.js'),'utf8');
function fixture(enable=true,writes=false,diaryOn=false,timelineOn=false,travelOn=false,wheelOn=false,travelWrites=false,extraEnv={}){
 const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'native-photo-test-'));
 const d=new DatabaseSync(':memory:');
 d.exec("PRAGMA foreign_keys=ON;CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,active INTEGER,gender TEXT); CREATE TABLE pairs(id TEXT PRIMARY KEY,a TEXT,b TEXT);CREATE TABLE public_account_ids(owner TEXT,code INTEGER,retired INTEGER);CREATE TABLE anniversaries(id TEXT,title TEXT,date TEXT,note TEXT,sort_order INTEGER);INSERT INTO users VALUES('mock-a','lyz','合成测试',1,'female');INSERT INTO public_account_ids VALUES('mock-a',521,0);INSERT INTO anniversaries VALUES('mock-b','合成纪念日','2025-12-18','无私人记录',0);");
 d.exec("CREATE TABLE photos(id TEXT PRIMARY KEY,name TEXT,mime TEXT,created_at TEXT,sort_order INTEGER); INSERT INTO photos VALUES('test-photo','合成图片','image/png','2026-01-01T12:00:00Z',0),('test-invalid','格式不匹配','image/png','2026-01-01T12:00:00Z',1),('test-big','体积超限','image/png','2026-01-01T12:00:00Z',2),('old.legacy','保留于网页的旧记录','image/png','2026-01-01T12:00:00Z',3)");
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZz8AAAAASUVORK5CYII=','base64');
 fs.writeFileSync(path.join(temporary,'test-photo.png'),png);
 fs.writeFileSync(path.join(temporary,'test-invalid.png'),Buffer.alloc(64));
 const oversized=fs.openSync(path.join(temporary,'test-big.png'),'wx');
 fs.ftruncateSync(oversized,6*1024*1024+1);fs.closeSync(oversized);
 const tx=fn=>{d.exec('BEGIN IMMEDIATE');try{fn();d.exec('COMMIT');}catch(e){d.exec('ROLLBACK');throw e;}};
 const diary=require('../diary')(d,tx,{now:()=>Date.parse('2026-12-18T04:00:00Z')});
 const travelChecklist=require('../travel-checklist')(d,tx);
 const coupleWheel=require('../couple-wheel')(d,tx);
 d.exec("INSERT INTO users VALUES('mock-b','sqq','合成同伴',1,'male');INSERT INTO public_account_ids VALUES('mock-b',520,0);INSERT INTO pairs VALUES('fake-travel-pair','mock-a','mock-b');");
 let avatar=null;
 const user={role:'admin',id:'mock-a',username:'lyz',displayName:'合成测试',active:true,salt:'fixture-only'};
 user.hash=crypto.scryptSync('fixture-test-only',user.salt,64).toString('hex');
 let handle,storeOpens=0,exchangeCalls=0;
 const env={COUPLE_MINI_BINDING:'enabled',COUPLE_PUBLIC_ORIGIN:'https://family.invalid',...(enable?{COUPLE_MINI_SCOPE:'existing-two-only',COUPLE_MINI_APP_ID:'wx'+'d'.repeat(16),COUPLE_MINI_APP_SECRET:'e'.repeat(32),COUPLE_MINI_BINDING_KEY_HEX:'f'.repeat(64),...(writes?{COUPLE_MINI_ALBUM_WRITES:'enabled'}:{}),...(diaryOn?{COUPLE_MINI_DIARY:'enabled',COUPLE_MINI_DIARY_WRITES:'enabled'}:{}),...(timelineOn?{COUPLE_MINI_TIMELINE_WRITES:'enabled'}:{}),...(travelOn?{COUPLE_MINI_TRAVEL:'enabled'}:{}),...(travelWrites?{COUPLE_MINI_TRAVEL_NOTE_WRITES:'enabled'}:{}),...(wheelOn?{COUPLE_MINI_WHEEL:'enabled'}:{})}:{})};
 Object.assign(env,extraEnv);
 const reqShim=name=>{
  if(name==='node:http')return {createServer(fn){handle=fn;return {once(){},listen(){}};}};
  if(name==='./profile-fields')return require('../profile-fields');
  if(['./game-routes','./couple-routes','./personal-space','./web-registration-fields','./miniprogram-web-login'].includes(name))return require('..'+name.slice(1));
  if(name==='./anniversary-fields')return require('../anniversary-fields');
  if(name==='./miniprogram-media')return require('../miniprogram-media');
  if(name==='./database')return {getPairAccess:()=>({kind:'legacy',paired:true,pairId:'fake-travel-pair'}),diary,travelChecklist,coupleWheel,MEDIA_DIR:temporary,matchThreeLeaderboard:{settleExpired(){}},readState:()=>({anniversaries:d.prepare('SELECT id,title,date,note FROM anniversaries').all()}),findUserByUsername:n=>n===user.username?user:null,
   getUserById:id=>id===user.id?user:null,IMAGE_EXTENSIONS:{'image/png':'.png'},getUserAvatar:()=>avatar,setUserAvatar(id,value){if(id!==user.id)return false;avatar=value;return true;},createMiniProgramStore(){storeOpens++;return actual.createStore(d);},
   addAnniversary({id,title,date,note}){d.prepare('INSERT INTO anniversaries(id,title,date,note,sort_order) VALUES(?,?,?,?,1)').run(id,title,date,note);return {id,title,date,note};},
   updateAnniversary(id,{title,date,note}){return d.prepare('UPDATE anniversaries SET title=?,date=?,note=? WHERE id=? RETURNING id,title,date,note').get(title,date,note,id);},
   addPhoto({id,name,mime,createdAt}){d.prepare('INSERT INTO photos(id,name,mime,created_at,sort_order) VALUES(?,?,?,?,-1)').run(id,name,mime,createdAt);},
   renamePhoto(id,name){return d.prepare('UPDATE photos SET name=? WHERE id=? RETURNING id,name,mime,created_at AS createdAt').get(name,id);}};
  if(name==='./login-altcha')return {createLoginAltcha(){return {verify:async(_source,x)=>x==='fake-proof'?'ok':'invalid'};}};
  if(name==='./miniprogram-auth')return {...actual,readConfig:()=>actual.readConfig(env),createApi:o=>actual.createApi({...o,exchange:async code=>{exchangeCalls++;return code==='fixture-wx-code'?{openid:'fixture-open-id'}:{invalid:true};}})};
  if(name==='./miniprogram-web-login')return require('../miniprogram-web-login');
  if(name==='./miniprogram-link')return require('../miniprogram-link');
  if(name.startsWith('node:'))return require(name);
  throw Error('unexpected module in synthetic handler: '+name);
 };
 vm.runInNewContext(source,{require:reqShim,__dirname:appRoot,process:{env},Buffer,URL,console,setInterval:()=>({unref(){}}),clearInterval(){}});
 const contexts=new Map();
 async function bindLogin(cookie,ticket){
  const path='/api/miniprogram/',code='fixture-wx-code';
  const pending=await request(path+'login',{method:'POST',data:{ticket,code}});
  assert.equal(pending.status,202);
  const confirm=await request(path+'web-confirm-bind',{method:'POST',origin:env.COUPLE_PUBLIC_ORIGIN,cookie,data:{ticket,proof:JSON.parse(pending.body).confirmationCode}});
  assert.equal(confirm.status,200);
  return request(path+'login',{method:'POST',data:{code}});
 }
 async function request(url,{method='GET',data,cookie,origin,token,raw,rawMime,extra={},beforeRead}={}){
  const body=raw?[raw]:data===undefined?[]:[Buffer.from(JSON.stringify(data))],headers={host:'family.invalid',...extra};
  if(contexts.has(cookie))headers['x-couple-personal-page']=contexts.get(cookie);
  if(token||cookie)headers['x-pair-id']='fake-travel-pair';
  if(raw)Object.assign(headers,{'content-type':rawMime,'content-length':String(raw.length)});
  if(data!==undefined)Object.assign(headers,{'content-type':'application/json','content-length':String(body[0].length)});
  if(cookie)headers.cookie=cookie;if(origin)headers.origin=origin;if(token)headers.authorization='Bearer '+token;
  const content=beforeRead?(async function*(){await beforeRead();yield* body;})():body;
  const req=Object.assign(Readable.from(content),{url,method,headers,socket:{remoteAddress:'127.0.0.1'}});
  const resp={headers:{},status:0,body:'',setHeader(k,v){this.headers[k]=v;},writeHead(status,h){this.status=status;Object.assign(this.headers,h);},end(x){this.body=x;},destroy(){this.destroyed=true;}};
  await handle(req,resp);
  if(resp.status===200&&(url==='/api/login'||url==='/api/me')){
    const key=url==='/api/login'?resp.headers['Set-Cookie'].split(';')[0]:cookie;
    contexts.set(key,JSON.parse(resp.body).pageContext);
  }
  return resp;
 }
 return {d,png,request,bindLogin,travelChecklist,user,storeOpens:()=>storeOpens,exchangeCalls:()=>exchangeCalls,dispose(){d.close();for(const f of fs.readdirSync(temporary)){assert.match(f,/^(?:test-photo|test-invalid|test-big|(?:avatar-)?[a-f0-9-]{36}).png$/);const child=path.join(temporary,f);assert.equal(path.dirname(child),temporary);fs.unlinkSync(child);}fs.rmdirSync(temporary);}};
}
test('existing password and WeChat resolve to the same account without upgrading permissions',async()=>{
 const f=fixture(true,false,false,false,false,false,false,{COUPLE_MINI_WEB_LOGIN:'enabled'});
 const o='https://family.invalid',api='/api/miniprogram/',base='/api/wechat-web-login/';
 const data=(r)=>JSON.parse(r.body),cookie=(r)=>r.headers['Set-Cookie'].split(';')[0];
 const post=(url,data,opts={})=>f.request(url,{method:'POST',origin:o,data,...opts});
 const password=()=>post('/api/login',{username:'lyz',password:'fixture-test-only',altcha:'fake-proof'});
 try{
  assert.equal(data(await f.request(base+'available')).enabled,true);
  assert.equal((await post(base+'start',{},{origin:'https://outside.invalid'})).status,404);
  assert.equal((await post(api+'login',{code:'fixture-wx-code'})).status,403);
  const web=cookie(await password());
  assert.equal(data(await f.request(api+'link-status',{cookie:web})).bound,false);
  const ticket=data(await post(api+'web-bind',{},{cookie:web})).ticket;
  const first=await f.bindLogin(web,ticket);
  assert.equal(first.status,200);
  assert.equal(data(await f.request(api+'link-status',{cookie:web})).bound,true);
  const native=data(await post(api+'login',{code:'fixture-wx-code'})).token;
  assert.notEqual(native,data(first).token);
  assert.equal((await f.request(api+'me',{token:data(first).token})).status,401);
  assert.equal((await post(base+'start',{},{cookie:web})).status,409);
  const start=await post(base+'start',{});
  assert.equal(start.status,201);assert.match(start.headers['Set-Cookie'],/^__Host-.*HttpOnly; Secure; SameSite=Strict/);
  const code=data(start).code,browser=cookie(start);
  assert.equal((await post(api+'approve-web-login',{code},{cookie:web})).status,401);
  assert.equal((await post(base+'finish',{code,proof:'a'.repeat(12)},{cookie:browser})).status,403);
  const approval=await post(api+'approve-web-login',{code},{token:native});
  assert.equal(approval.status,200);assert.equal(approval.headers['Set-Cookie'],undefined);
  const payload={code,proof:data(approval).proof};
  assert.equal((await post(api+'approve-web-login',{code},{token:native})).status,409);
  assert.equal((await post(base+'finish',payload,{token:native})).status,403);
  assert.equal((await post(base+'finish',payload,{cookie:'__Host-couple_wx_handoff='+'x'.repeat(32)})).status,403);
  const finish=await post(base+'finish',payload,{cookie:browser});
  assert.equal(finish.status,200);
  assert.equal((await post(base+'finish',payload,{cookie:browser})).status,403);
  const signed=finish.headers['Set-Cookie'][0].split(';')[0];
  const ordinary=data(await f.request('/api/me',{cookie:signed}));
  const original=data(await f.request('/api/me',{cookie:web}));
  assert.equal(ordinary.id,original.id); assert.equal(ordinary.username,original.username);
  assert.equal(ordinary.role,'user');assert.equal(original.role,'admin');
  const nativeItems=data(await f.request(api+'anniversaries',{token:native})).items;
  const ordinaryItems=data(await f.request('/api/state',{cookie:signed})).anniversaries;
  assert.deepEqual(ordinaryItems,data(await f.request('/api/state',{cookie:web})).anniversaries);
  assert.deepEqual(ordinaryItems,nativeItems);
  assert.equal(ordinaryItems[0].id,'mock-b');
  assert.equal((await f.request('/admin',{cookie:signed})).status,302);
  assert.equal((await post(api+'web-unbind',{},{cookie:signed})).status,403);
  const added=await post('/api/anniversaries',{title:'网页登录新增',date:'2026-12-19',note:''},{cookie:signed});
  assert.equal(added.status,201);
  assert.ok(data(await f.request(api+'anniversaries',{token:native})).items.some(x=>x.id===data(added).id));
  const initialPhotos=f.d.prepare('SELECT count(*) AS n FROM photos').get().n;
  let revoke,startedA,startedB;
  const waiting=new Promise(r=>{revoke=r;}),readA=new Promise(r=>{startedA=r;}),readB=new Promise(r=>{startedB=r;});
  const lateAnniversary=post('/api/anniversaries',{title:'解绑后不得新增',date:'2026-12-20'},{cookie:signed,beforeRead:()=>{startedA();return waiting;}});
  const latePhoto=post('/api/photos',{data:'data:image/png;base64,'+f.png.toString('base64')},{cookie:signed,beforeRead:()=>{startedB();return waiting;}});
  await Promise.all([readA,readB]);
  try{assert.equal((await post(api+'web-unbind',{},{cookie:web})).status,200);}finally{revoke();}
  assert.equal((await lateAnniversary).status,409);
  assert.equal((await latePhoto).status,409);
  assert.equal(f.d.prepare('SELECT count(*) AS n FROM anniversaries').get().n,2);
  assert.equal(f.d.prepare('SELECT count(*) AS n FROM photos').get().n,initialPhotos);
  assert.equal((await f.request('/api/me',{cookie:signed})).status,401);
  assert.equal((await f.request(api+'me',{token:native})).status,401);
  assert.equal((await password()).status,200);
 }finally{f.dispose();}
});
test('optional native avatar does not write on profile read and updates only the authenticated owner',async()=>{
 const f=fixture(true,false,false,false,false,false,false,{COUPLE_MINI_PROFILE:'enabled',COUPLE_MINI_PROFILE_AVATAR_WRITES:'enabled'});
 const api='/api/miniprogram/',origin='https://family.invalid';
 try{
  const web=await f.request('/api/login',{method:'POST',origin,data:{username:'lyz',password:'fixture-test-only',altcha:'fake-proof'}});
  const cookie=web.headers['Set-Cookie'].split(';')[0];
  const ticket=(await f.request(api+'web-bind',{method:'POST',origin,cookie,data:{}}));
  const native=await f.bindLogin(cookie,JSON.parse(ticket.body).ticket);
  const token=JSON.parse(native.body).token;
  assert.equal((await f.request(api+'profile/avatar',{token})).status,404);
  assert.equal((await f.request(api+'profile/avatar',{method:'POST',raw:f.png,rawMime:'image/png'})).status,401);
  assert.equal((await f.request(api+'profile/avatar',{method:'POST',token,raw:f.png,rawMime:'image/png',extra:{'x-user-id':'fixture-not-owner'}})).status,200);
  const own=await f.request(api+'profile/avatar',{token});
  assert.equal(own.status,200);assert.deepEqual(own.body,f.png);
  assert.match(JSON.parse((await f.request('/api/me',{cookie})).body).avatarUrl,/^\/api\/profile\/avatar\/mock-a/);
  assert.equal((await f.request(api+'profile/avatar',{cookie})).status,401);
 }finally{f.dispose();}
});
test('real HTTP wiring keeps website sessions separate, adds explicit pairing, and projects a read-only native scope',async()=>{
 const f=fixture(),api='/api/miniprogram/',o='https://family.invalid';
 try{
  assert.equal((await f.request('/health')).status,200);
  assert.equal((await f.request(api+'link')).status,403);
  assert.equal((await f.request(api+'login?code=not-allowed',{method:'POST'})).status,400);
  assert.equal(f.exchangeCalls(),0);
  const web=await f.request('/api/login',{method:'POST',origin:o,data:{username:'lyz',password:'fixture-test-only',altcha:'fake-proof'}});
  assert.equal(web.status,200);assert.match(web.headers['Set-Cookie'],/HttpOnly; Secure; SameSite=Strict/);
  const cookie=web.headers['Set-Cookie'].split(';')[0];
  const link=await f.request(api+'link',{cookie});assert.equal(link.status,200);assert.match(link.headers['Content-Security-Policy'],/frame-ancestors 'none'/);
  const unsafe=await f.request(api+'web-bind',{method:'POST',origin:'https://cross.invalid',cookie,data:{}});assert.equal(unsafe.status,409);
  const bind=await f.request(api+'web-bind',{method:'POST',origin:o,cookie,data:{}});assert.equal(bind.status,201);
  const native=await f.bindLogin(cookie,JSON.parse(bind.body).ticket);
  assert.equal(native.status,200);assert.equal(native.headers['Set-Cookie'],undefined);assert.equal(native.headers['Cache-Control'],'private, no-store');
  const token=JSON.parse(native.body).token;
  assert.equal((await f.request('/api/me',{token})).status,401);
  assert.equal((await f.request('/api/admin/database',{token})).status,401);
  assert.equal((await f.request(api+'me',{cookie})).status,401);
  const result=await f.request(api+'anniversaries',{token});assert.equal(result.status,200);assert.equal(JSON.parse(result.body).items[0].title,'合成纪念日');
  assert.equal((await f.request(api+'album',{cookie})).status,401);
  assert.equal((await f.request(api+'album/image/test-photo')).status,401);
  const meta=await f.request(api+'album',{token});
  assert.equal(meta.status,200);
  assert.deepEqual(JSON.parse(meta.body).items.map(r=>r.id),['test-photo','test-invalid','test-big']);
  const image=await f.request(api+'album/image/test-photo',{token});
  assert.equal(image.status,200);assert.deepEqual(image.body,f.png);
  assert.equal(image.headers['Content-Type'],'image/png');
  assert.equal(image.headers['Content-Length'],f.png.length);
  assert.match(image.headers['Cache-Control'],/private, no-store/);
  assert.equal(image.headers['Vary'],'Authorization');
  for(const id of ['test-invalid','test-big','unknown','old.legacy','%2Fasset'])assert.equal((await f.request(api+'album/image/'+id,{token})).status,404);
  assert.equal((await f.request(api+'album/image/test-photo',{method:'DELETE',token})).status,404);
  assert.equal((await f.request(api+'web-unbind',{method:'POST',origin:o,cookie,data:{}})).status,200);
  assert.equal((await f.request(api+'album/image/test-photo',{token})).status,401);
 }finally{f.dispose();}
});
test('actual HTTP router accepts only an opted-in authenticated raw album upload; larger-than-JSON test succeeds',async()=>{
 const f=fixture(true,true),api='/api/miniprogram/',o='https://family.invalid';
 try{
  const web=await f.request('/api/login',{method:'POST',origin:o,data:{username:'lyz',password:'fixture-test-only',altcha:'fake-proof'}});
  const cookie=web.headers['Set-Cookie'].split(';')[0];
  const bind=await f.request(api+'web-bind',{method:'POST',origin:o,cookie,data:{}});
  const native=await f.bindLogin(cookie,JSON.parse(bind.body).ticket);
  assert.equal(native.status,200);
  const token=JSON.parse(native.body).token,raw=Buffer.concat([f.png,Buffer.alloc(1200)]);
  const unauthorized=await f.request(api+'album/upload',{method:'POST',raw,rawMime:'image/png',cookie});
  assert.equal(unauthorized.status,401);
  const saved=await f.request(api+'album/upload',{method:'POST',raw,rawMime:'image/png',token,extra:{'x-album-name':encodeURIComponent('隔离合成新图')}});
  assert.equal(saved.status,201);
  const {id}=JSON.parse(saved.body);
  const renamed=await f.request(api+'album/rename/'+id,{method:'POST',token,data:{name:'合成新名'}});
  assert.equal(renamed.status,200);assert.equal(JSON.parse(renamed.body).name,'合成新名');
  const image=await f.request(api+'album/image/'+id,{token});
  assert.equal(image.status,200);assert.deepEqual(image.body,raw);
  assert.equal((await f.request(api+'album/image/'+id,{method:'DELETE',token})).status,404);
 }finally{f.dispose();}
});
test('the same diary remains readable through web cookie and mini bearer on separate paths; size permits 4,000 characters',async()=>{
 const f=fixture(true,false,true),api='/api/miniprogram/',o='https://family.invalid',date='2026-12-18';
 try {
  const web=await f.request('/api/login',{method:'POST',origin:o,data:{username:'lyz',password:'fixture-test-only',altcha:'fake-proof'}});
  const cookie=web.headers['Set-Cookie'].split(';')[0];
  const bind=await f.request(api+'web-bind',{method:'POST',origin:o,cookie,data:{}});
  const native=await f.bindLogin(cookie,JSON.parse(bind.body).ticket);
  const token=JSON.parse(native.body).token;
  assert.equal((await f.request(api+'diary/calendar',{cookie})).status,401);
  assert.equal((await f.request('/api/diary/calendar',{token})).status,401);
  assert.equal((await f.request(api+'diary/calendar',{token})).status,200);
  assert.equal((await f.request(api+'diary/calendar?user=anything',{token})).status,400);
  const body='文'.repeat(4000);
  const miniWrite=await f.request(api+'diary/save',{method:'POST',token,data:{date,text:body}});
  assert.equal(miniWrite.status,200);assert.equal(JSON.parse(miniWrite.body).entry.text,body);
  const onWeb=await f.request('/api/diary/entry?side=own&date='+date,{cookie});
  assert.equal(onWeb.status,200);assert.equal(JSON.parse(onWeb.body).entry.text,body);
  const wrongSite=await f.request('/api/diary/entry',{method:'PUT',origin:'https://cross.invalid',cookie,data:{date,text:'无权改'}});
  assert.equal(wrongSite.status,403);
  const changed=await f.request('/api/diary/entry',{method:'PUT',origin:o,cookie,data:{date,text:'网页更新'}});
  assert.equal(changed.status,200);
  const read=await f.request(api+'diary/entry/own/'+date,{token});
  assert.equal(read.status,200);assert.equal(JSON.parse(read.body).entry.text,'网页更新');
  assert.match(read.headers['Cache-Control'],/private, no-store/);
 }finally{f.dispose();}
});
test('mini time line default read-only, add and edit on existing shared database when opted in, no delete',async()=>{
 const o='https://family.invalid',api='/api/miniprogram/';
 async function authenticate(f){
  const web=await f.request('/api/login',{method:'POST',origin:o,data:{username:'lyz',password:'fixture-test-only',altcha:'fake-proof'}});
  const cookie=web.headers['Set-Cookie'].split(';')[0];
  const bind=await f.request(api+'web-bind',{method:'POST',origin:o,cookie,data:{}});
  const login=await f.bindLogin(cookie,JSON.parse(bind.body).ticket);
  return {cookie,token:JSON.parse(login.body).token};
 }
 const disabled=fixture(true,false,false,false);
 try {
  const {token}=await authenticate(disabled);
  assert.equal(JSON.parse((await disabled.request(api+'anniversaries',{token})).body).writable,false);
  assert.equal((await disabled.request(api+'anniversaries/add',{method:'POST',token,data:{title:'合成',date:'2024-02-29',note:''}})).status,403);
 }finally{disabled.dispose();}
 const f=fixture(true,false,false,true);
 try {
  const {cookie,token}=await authenticate(f);
  const create=(data,headers={token})=>f.request(api+'anniversaries/add',{method:'POST',data,...headers});
  const draft={title:'  纪念日合成  ',date:'2024-02-29',note:'两\n行'};
  assert.equal((await create(draft,{cookie})).status,401);
  assert.equal((await create({...draft,date:'2023-02-29'})).status,400);
  assert.equal((await create({...draft,date:'0000-12-31'})).status,400);
  assert.equal((await create({...draft,title:'文'.repeat(81)})).status,400);
  assert.equal((await create({...draft,note:'图'.repeat(301)})).status,400);
  assert.equal((await create({...draft,note:'不该有\0'})).status,400);
  assert.equal((await create({...draft,owner:'另一个账号'})).status,400);
  const saved=await create(draft);assert.equal(saved.status,201);
  const {id,...fields}=JSON.parse(saved.body);
  assert.deepEqual(fields,{...draft,title:'纪念日合成'});
  const again=await create(draft);assert.equal(again.status,200);assert.equal(JSON.parse(again.body).id,id);
  const change={title:'文'.repeat(80),date:'2028-02-29',note:'合'.repeat(300)};
  const edit=await f.request(api+'anniversaries/edit/'+id,{method:'POST',token,data:change});
  assert.equal(edit.status,200);assert.deepEqual(JSON.parse(edit.body),{id,...change});
  const list=await f.request(api+'anniversaries',{token});
  assert.equal(list.status,200);assert.equal(JSON.parse(list.body).writable,true);assert.equal(JSON.parse(list.body).items[0].id,id);
  assert.equal((await f.request(api+'anniversaries/edit/unknown',{method:'POST',token,data:change})).status,404);
  assert.equal((await f.request(api+'anniversaries/edit/'+id,{method:'DELETE',token})).status,404);
  const webUpdate=await f.request('/api/anniversaries/'+id,{method:'PATCH',cookie,origin:o,data:{...change,title:'网页更新'}});
  assert.equal(webUpdate.status,200);
  assert.equal(JSON.parse((await f.request(api+'anniversaries',{token})).body).items[0].title,'网页更新');
  const blocked=await f.request('/api/anniversaries/'+id,{method:'PATCH',token,origin:o,data:{...change,title:'bearer不进网页接口'}});
  assert.equal(blocked.status,401);
  assert.equal((await f.request(api+'web-unbind',{method:'POST',origin:o,cookie,data:{}})).status,200);
  assert.equal((await create(draft)).status,401);
 }finally{f.dispose();}
});
test('native travel route is exact and independently authorized; original webpage writes update its private view without exposing companion data',async()=>{
 const f=fixture(true,false,false,false,true),api='/api/miniprogram/',o='https://family.invalid';
 try{
  const web=await f.request('/api/login',{method:'POST',origin:o,data:{username:'lyz',password:'fixture-test-only',altcha:'fake-proof'}});
  const cookie=web.headers['Set-Cookie'].split(';')[0];
  const bind=await f.request(api+'web-bind',{method:'POST',origin:o,cookie,data:{}});
  const native=await f.bindLogin(cookie,JSON.parse(bind.body).ticket);
  const token=JSON.parse(native.body).token;
  assert.equal((await f.request(api+'travel-checklist',{cookie})).status,401);
  assert.equal((await f.request('/api/travel-checklist',{token})).status,401);
  assert.equal((await f.request(api+'travel-checklist?tripId=other',{token})).status,400);
  const create=await f.request('/api/travel-checklist',{method:'POST',origin:o,cookie,
    data:{action:'createFromPreset',name:'仅测试的私人旅行',pair:'fake-travel-pair',expectedUserId:'mock-a'}});
  assert.equal(create.status,200);
  const r=await f.request(api+'travel-checklist',{token});
  assert.equal(r.status,200);assert.match(r.headers['Cache-Control'],/private, no-store/);
  const v=JSON.parse(r.body);
  assert.equal(v.paired,true);assert.equal(v.trips[0].name,'仅测试的私人旅行');
  assert.equal(v.trips[0].members.partner,null);assert.equal(v.trips[0].notes.partner,null);
  assert.doesNotMatch(r.body,/合成同伴|fake-travel-pair|username|avatarUrl/);
  assert.equal((await f.request(api+'travel-checklist',{token,method:'POST',data:{action:'deleteTrip'}})).status,404);
  assert.equal((await f.request(api+'travel-checklist/other',{token})).status,404);
  assert.equal((await f.request('/api/travel-checklist',{cookie})).status,200);
 }finally{f.dispose();}
});
test('official wheel only reads exact enabled, ordered original player data, not a management or cookie route',async()=>{
 const o='https://family.invalid',api='/api/miniprogram/';
 async function tokens(f){
  const web=await f.request('/api/login',{method:'POST',origin:o,data:{username:'lyz',password:'fixture-test-only',altcha:'fake-proof'}});
  const cookie=web.headers['Set-Cookie'].split(';')[0];
  const bind=await f.request(api+'web-bind',{method:'POST',origin:o,cookie,data:{}});
  const native=await f.bindLogin(cookie,JSON.parse(bind.body).ticket);
  return {cookie,token:JSON.parse(native.body).token};
 }
 const off=fixture();
 try {
  const {token}=await tokens(off);
  assert.equal((await off.request(api+'couple-wheel',{token})).status,403);
 }finally{off.dispose();}
 const f=fixture(true,false,false,false,false,true);
 try{
  const {cookie,token}=await tokens(f);
  assert.equal((await f.request(api+'couple-wheel',{cookie})).status,401);
  assert.equal((await f.request('/api/couple-wheel',{token})).status,401);
  assert.equal((await f.request(api+'couple-wheel',{method:'POST',token,data:{action:'renameTheme'}})).status,404);
  const deck=JSON.stringify([{id:'mint-1',fullText:'合成题库，不是默认',source:'不输出',version:17}]);
  f.d.prepare("UPDATE couple_wheel_themes SET name='合成启用主题',sort_order=-10,slots_json=? WHERE id='mint'").run(deck);
  f.d.exec("UPDATE couple_wheel_themes SET enabled=0 WHERE id<>'mint'");
  const r=await f.request(api+'couple-wheel',{token});
  assert.equal(r.status,200);assert.match(r.headers['Cache-Control'],/private, no-store/);
  assert.deepEqual(JSON.parse(r.body),{themes:[{id:'mint',name:'合成启用主题',enabled:true,slots:[{id:'mint-1',fullText:'合成题库，不是默认'}]}]});
  f.d.exec("UPDATE couple_wheel_themes SET enabled=0");
  assert.deepEqual(JSON.parse((await f.request(api+'couple-wheel',{token})).body),{themes:[]});
  assert.equal((await f.request(api+'web-unbind',{method:'POST',origin:o,cookie,data:{}})).status,200);
  assert.equal((await f.request(api+'couple-wheel',{token})).status,401);
 }finally{f.dispose();}
});
test('actual HTTP metadata and own note write fences JSON, Cookie confusion, size, and reuse',async()=>{
 const f=fixture(true,false,false,false,true,false,true),api='/api/miniprogram/',o='https://family.invalid';
 try{
  const web=await f.request('/api/login',{method:'POST',origin:o,data:{username:'lyz',password:'fixture-test-only',altcha:'fake-proof'}});
  const cookie=web.headers['Set-Cookie'].split(';')[0];
  const bind=await f.request(api+'web-bind',{method:'POST',origin:o,cookie,data:{}});
  const login=await f.bindLogin(cookie,JSON.parse(bind.body).ticket);
  assert.equal(login.status,200);const token=JSON.parse(login.body).token;
  const initial=await f.request('/api/travel-checklist',{method:'POST',cookie,origin:o,data:{
   pair:'fake-travel-pair',expectedUserId:'mock-a',action:'createFromPreset',name:'原站合成图册以外的数据',
  }});
  assert.equal(initial.status,200);
  const trip=JSON.parse((await f.request(api+'travel-checklist',{token})).body).trips[0];
  const data={tripId:trip.id,itemId:trip.categories[0].items[0].id,text:'好'.repeat(1600),noteEditTag:trip.noteEditTag};
  assert.equal((await f.request(api+'travel-checklist/note',{method:'POST',cookie,data})).status,401);
  assert.equal((await f.request(api+'travel-checklist/note',{method:'POST',token,raw:Buffer.from(JSON.stringify(data)),rawMime:'text/plain'})).status,415);
  assert.equal((await f.request(api+'travel-checklist/note',{method:'POST',token,data:{...data,text:'x'.repeat(33*1024)}})).status,413);
  assert.equal((await f.request(api+'travel-checklist/note',{method:'DELETE',token})).status,404);
  const saved=await f.request(api+'travel-checklist/note',{method:'POST',token,data});
  assert.equal(saved.status,200);assert.equal(saved.headers['Cache-Control'],'private, no-store');
  assert.equal(saved.headers.Vary,'Authorization, Cookie');assert.equal(saved.headers['Set-Cookie'],undefined);
  assert.equal(JSON.parse(saved.body).trips[0].notes.mine.groups[0].text,data.text);
  assert.equal((await f.request(api+'travel-checklist/note',{method:'POST',token,data})).status,409);
  const final=JSON.parse((await f.request('/api/travel-checklist',{cookie})).body);
  assert.equal(final.trips[0].notes.mine.groups[0].text,data.text);
  assert.equal(final.trips[0].notes.mine.version,1);
  assert.equal(final.trips[0].notes.partner,null);
 }finally{f.dispose();}
});
test('feature off: existing health is unaffected, protected path defaults closed without storage or provider',async()=>{
 const f=fixture(false);try{
  assert.equal((await f.request('/health')).status,200);
  assert.equal((await f.request('/api/miniprogram/login',{method:'POST',data:{code:'fixture-wx-code'}})).status,503);
  assert.equal(f.storeOpens(),0);assert.equal(f.exchangeCalls(),0);
 }finally{f.dispose();}
});

