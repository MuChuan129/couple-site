'use strict';
// Run: node tools/check-home-play.cjs [--views <existing private folder>].
// Exercise the original entry point with synthetic profile data, never the live DB.
// Every browser request is intercepted; no actual server, site login or CDN is used.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'),
      {Writable}=require('node:stream'), vm=require('node:vm'), {chromium}=require('playwright');
const root=path.join(__dirname,'..'), origin='http://localhost:3010', base='/api/home-game/';
const names=['home-play.mjs','home-walk.mjs','home-daylight.mjs','WalkHome.glb','Cat.glb','HomeQiuqiu.glb','WalkHomeSun.glb','three.module.min.js',
  'three.core.min.js','loaders/GLTFLoader.js','utils/BufferGeometryUtils.js'];
const views=process.argv.includes('--views') ? process.argv[process.argv.indexOf('--views')+1] : null;
const toolChecks=process.argv.includes('--cat-tools');
const film=process.argv.includes('--daylight-film'), tag=process.argv[process.argv.indexOf('--daylight-film')+1];
const fallbackRoom=process.argv.includes('--fallback-room');
if(film&&(!views||!['before','after','internal'].includes(tag))) throw Error('Use --daylight-film before|after --views <dir>');

let handler,modelOrigin;
const me={id:'qa',username:'qa',displayName:'测试',gender:'female',role:'user',active:true,
  pageContext:'a'.repeat(43),pairAccess:{kind:'legacy',paired:true,pairId:'synthetic'}};
const apis={'/api/arcade/state':{},'/api/state':{settings:{},photos:[],anniversaries:[]},'/api/me':me,'/api/profile':me,
  '/api/together':{me,pair:null,partner:null,pairEligibility:'unpaired',mutual:false,periodAccess:'setup'},
  '/api/danmaku':{paired:false,messages:[],permanent:null,serverNow:Date.now()}};
const sandbox={__dirname:root, URL, Buffer, process:{env:{}}, console, setInterval:()=>({unref(){}}), clearInterval,
  require(id){
    if(id==='node:http')return {createServer(fn){handler=fn;return{listen(){},once(){}}}};
    if(id==='./database')return {MEDIA_DIR:'never',IMAGE_EXTENSIONS:{},matchThreeLeaderboard:{settleExpired(){}},getPairAccess:()=>me.pairAccess,getUserById:id=>id===me.id?me:null};
    if(id==='./login-altcha')return {createLoginAltcha:()=>({})};
    return require(id.startsWith('./')?path.join(root,id):id);
  }};
vm.runInNewContext(fs.readFileSync(path.join(root,'server.js'),'utf8')+
  '\nsessions.set("test-only",{userId:"qa",expires:Date.now()+600000});',sandbox,{filename:'server.js'});
assert.deepEqual(Array.from(vm.runInNewContext('Array.from(playFiles.keys())',sandbox)).sort(),names.map(n=>base+n).sort());

async function request(url,authed=true) {
  const chunks=[],result={};
  const req={url, method:'GET',socket:{remoteAddress:'127.0.0.1'},headers:{'accept-encoding':'gzip',host:'localhost:3010',cookie:authed?'couple_session=test-only':''}};
  const res=new Writable({write(chunk,enc,next){ chunks.push(chunk);next(); }});
  res.writeHead=(status,h)=>Object.assign(result,{status,h});
  const done=new Promise((resolve,reject)=>res.on('finish',resolve).on('error',reject));
  await handler(req,res);
  await done;
  result.body=Buffer.concat(chunks);
  if(result.h['Content-Encoding']==='gzip'){
    const size=result.body.length;
    result.body=require('node:zlib').gunzipSync(result.body);
    assert.equal(result.body.length,result.h['X-Model-Bytes']);
    if(!views)console.log('compressed',url,size);
  }
  return result;
}
async function audit() {
  for(const n of names) {
    assert.equal((await request(base+n,false)).status,401,n);
    const res=await request(base+n);
    if(fallbackRoom&&n==='WalkHomeSun.glb'&&res.status===404)continue;
    assert.equal(res.status,200,n);
    assert.equal(res.h['Cache-Control'],'private, no-store');
    assert.equal(res.h['X-Content-Type-Options'],'nosniff');
    assert.ok(res.body.length>0);
    if(n.endsWith('.glb')) {
      assert.equal(res.h['Content-Type'],'model/gltf-binary');
      const b=res.body;
      assert.equal(b.toString('ascii',0,4),'glTF');
      assert.equal(b.readUInt32LE(4),2);assert.equal(b.readUInt32LE(8),b.length);
      const doc=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)));
      assert.ok([...doc.buffers,...(doc.images??[])].every(i=>!i.uri));
      if(n==='Cat.glb') assert.deepEqual(doc.animations.map(x=>x.name).sort(),['idle','jump','run','walk']);
      console.log('GLB',n,b.length,doc.meshes.length,'meshes');
    }
  }
  for(const url of ['/WalkHome.glb','/data/home-game/Cat.glb',base+'unknown.glb',base+'afternoon/room.png',base+'SunCat.glb']) {
    assert.equal((await request(url,false)).status,401);
    assert.equal((await request(url)).status,404);
  }
  console.log('PASS: private routes and model integrity');
}
async function review(browser,width,mobile,reduce=false) {
  const ctx=await browser.newContext({viewport:{width,height:mobile?812:836},hasTouch:mobile,isMobile:mobile,
    deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:reduce?'reduce':'no-preference'});
  const errors=[],seen=[];
  let fail=false;
  await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),url=u.pathname;
    if(u.origin===origin&&url==='/__layout-preview'&&req.method()==='HEAD')return route.fulfill({status:404});
    if(req.method()!=='GET'||u.origin!==origin) { errors.push('outbound '+u.origin+url);return route.abort(); }
    if(['/api/register/available','/api/password-reset/available','/api/wechat-web-login/available'].includes(url))return route.fulfill({json:{enabled:false}});
    if(Object.hasOwn(apis,url))return route.fulfill({json:apis[url]});
    if(url==='/favicon.ico')return route.fulfill({status:204,body:''});
    if(!['/','/space.css','/album-glass.js','/motion.js','/together.js','/lake.svg','/pair-page.js','/personal-space.css','/personal-space.js','/mobile-games.js','/arcade.js','/couple-wheel.js','/arcade-engine.js','/arcade-sprites.js'].includes(url)
      && !names.some(n=>base+n===url)){errors.push('unknown '+url);return route.abort();}
    if(url.startsWith(base))seen.push(url);
    if(url.startsWith(base)){
      const response=await fetch(modelOrigin+url,{redirect:'error',headers:{
        cookie:fail&&url.endsWith('.glb')?'':'couple_session=test-only',
        'accept-encoding':'gzip'
      }});
      const body=Buffer.from(await response.arrayBuffer());
      const headers={'Content-Type':response.headers.get('content-type')};
      if(url.endsWith('.glb')&&response.ok){
        assert.equal(response.headers.get('content-encoding'),'gzip');
        headers['X-Model-Bytes']=response.headers.get('x-model-bytes');
        assert.equal(body.length,Number(headers['X-Model-Bytes']));
      }
      if(url!==base+'home-play.mjs')return route.fulfill({status:response.status,headers,body});
    }
    const res=await request(url);
    // Read-only frame telemetry is injected into this isolated test copy, never deployed.
    if(url===base+'home-play.mjs'){
      const marker='renderer.render(scene,cam);';
      const sample='window.qa={...p,pose,arm,jumped:!p.grounded||window.qa?.jumped,draws:renderer.info.render.calls,tris:renderer.info.render.triangles,afternoon:Boolean(afternoon),view:tools.view,preview:tools.name,rate:mixer.timeScale,zoom:input.zoom,cam:cam.position.toArray()};'+(toolChecks?'const head=cat.scene.getObjectByName("Head"); if(head){ const v=head.getWorldPosition(new THREE.Vector3()).project(cam);const b=canvas.getBoundingClientRect();window.qa.aim=[b.left+(v.x+1)*b.width/2,b.top+(1-v.y)*b.height/2]; }':'')+(film?'if (window.qaFilm && window.qaFilm.startsWith("cat")) { const face=cat.scene.position.clone().add({x:-.040,y:.239,z:.106}).project(cam); const c=document.createElement("canvas");c.width=11;c.height=11;const g=c.getContext("2d");g.drawImage(canvas,Math.round((face.x+1)*canvas.width/2)-5,Math.round((1-face.y)*canvas.height/2)-5,11,11,0,0,11,11);const pixels=g.getImageData(0,0,11,11).data;window.qaLuma=Array.from(pixels).filter((_,i)=>i%4===0).reduce((a,r,i)=>a+r*.2126+pixels[i*4+1]*.7152+pixels[i*4+2]*.0722,0)/121;}':'');
      const source=res.body.toString().replace('mixer.update(dt);','mixer.update(window.qaFreeze ? 0 : dt);');
      assert.ok(source.includes(marker));
      const poseFilm=film?`
        if (window.qaFilm) {
          const close=window.qaFilm.startsWith('cat');
          cam.position.set(close?3.65:4.05,close?.91:1.32,close?-2.20:-1.95);
          cam.lookAt(close?4.43:4.74,close?.37:.84,close?-3.65:-3.78);
          const testCatX=window.qaFilm==='cat-shade'?4.66:4.23;
          cat.scene.position.set(testCatX,0,-3.24);
          cat.scene.rotation.y=-.38;
          shadow.position.set(testCatX,.006,-3.24);
          shadow.material.opacity=1;
        }
      `:'';
      res.body=source.replace(marker,poseFilm+marker+sample);
    }
    return route.fulfill({headers:url.endsWith('.glb')?{'X-Model-Bytes':String(res.body.length)}:{},status:res.status,contentType:res.h['Content-Type'],body:res.body});
  });
  await ctx.routeWebSocket('**/*',s=>{errors.push('socket');return s.close();});
  if(!mobile)await ctx.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{downlink:20,saveData:false}}));
  const page=await ctx.newPage();
  page.on('pageerror',e=>errors.push(e.stack||e.message));
  page.on('console',m=>{ if(m.type()==='error'&&!m.text().includes('401')){if(/Shader Error|VALIDATE_STATUS/.test(m.text()))errors.push(m.text()); console.log('Browser',m.text().slice(0,300));} });
  page.setDefaultTimeout(28000);
  const room=page.locator('#homeRoom'),entry=page.locator('#homePlay'),stage=room.locator('.home-stage > canvas');
  const click=b=>mobile?b.tap():b.click();
  const snapshot=async name=>{
    if(views) await page.screenshot({path:path.join(views,'Play-'+width+'-'+name+'.png'),animations:'disabled'});
  };
  const ready=async()=>{
    await click(entry);
    await page.waitForFunction(()=>['ready','error'].includes(document.querySelector('#homeRoom').dataset.phase));
    assert.equal(await room.getAttribute('data-phase'),'ready',await room.locator('.home-status').innerText());
    assert.equal(await stage.count(),1);
    await page.waitForFunction(()=>window.qa?.draws>0);
  };
  const close=async()=>{
    if(mobile)await click(room.locator('[data-close-dialog]')); else await page.keyboard.press('Escape');
    await room.waitFor({state:'hidden'});
    await page.waitForFunction(()=>!document.querySelector('#homeRoom .home-stage > canvas')&&document.activeElement.id==='homePlay');
  };
  try {
    await page.goto(origin+'/#play',{waitUntil:'domcontentloaded'});
    await entry.waitFor();await entry.scrollIntoViewIfNeeded();
    if(!mobile)await entry.hover();
    assert.equal(await entry.evaluate(el=>getComputedStyle(el).color),'rgb(99, 57, 74)');
    assert.equal(seen.length,0,'3D must not be loaded before entry');
    if(film){
      await page.evaluate(()=>{window.qaFilm='corner';window.qaFreeze=true});
      await ready();
      assert.ok(seen.includes(base+'HomeQiuqiu.glb')&&seen.includes(base+'home-daylight.mjs'));
      assert.equal(seen.includes(base+'WalkHome.glb'),fallbackRoom,'must use new map unless pursuing fallback smoke');
      await stage.screenshot({path:path.join(views,'Daylight-'+tag+'-corner.png')});
      await page.evaluate(()=>window.qaFilm='cat');
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await page.evaluate(()=>window.qa.afternoon),true,'shader module active');
      const lit=await page.evaluate(()=>window.qaLuma);
      await stage.screenshot({path:path.join(views,'Daylight-'+tag+'-cat.png')});
      await page.evaluate(()=>window.qaFilm='cat-shade');
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const shade=await page.evaluate(()=>window.qaLuma);
      assert.ok(lit>shade+4,'window should measurably brighten the cat in this fixed view');
      await stage.screenshot({path:path.join(views,'Daylight-'+tag+'-cat-shade.png')});
      console.log('Fixed-camera head patch luma (0–255), in beam/away:',lit.toFixed(1),shade.toFixed(1));
      await close();
      assert.deepEqual(errors,[]);
      console.log('PASS same camera WebGL:',tag);
      return;
    }
    assert.deepEqual(await page.locator('.space-games [data-play]').evaluateAll(nodes=>nodes.map(n=>n.dataset.play)),['match','arcade','talk']);
    assert.equal(seen.length,0);
    await ready();
    assert.ok(seen.includes(base+(mobile||fallbackRoom?'WalkHome.glb':'WalkHomeSun.glb')));
    if(toolChecks){
      const toggle=room.locator('[data-home-tools]'),panel=room.locator('#homeCatTools');
      const byAction=n=>panel.locator('[data-cat-action="'+n+'"]');
      const byView=n=>panel.locator('[data-cat-view="'+n+'"]');
      const active=selector=>panel.locator(selector);
      const pose=n=>page.waitForFunction(n=>window.qa?.pose===n,n);
      const state=()=>page.evaluate(()=>window.qa);
      assert.equal(await page.locator('button[aria-controls="homeRoom"]').count(),1);
      assert.equal(await panel.isHidden(),true);
      await click(toggle);
      await panel.waitFor();
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      for(const n of ['idle','walk','sit','paw','look','yawn','tail','blink','sleep']){
        assert.equal(await byAction(n).isEnabled(),true,n);
        await click(byAction(n));await pose(n);
        assert.equal(await byAction(n).getAttribute('aria-pressed'),'true',n);
      }
      await click(byAction('sit'));await pose('sit');
      await click(active('[data-cat-pause]'));
      await page.waitForFunction(()=>window.qa?.rate===0);
      assert.equal(await active('[data-cat-pause]').innerText(),'继续动作');
      await click(active('[data-cat-speed]'));assert.equal(await active('[data-cat-speed]').innerText(),'1.5×');
      await click(active('[data-cat-pause]'));await page.waitForFunction(()=>window.qa?.rate===1.5);
      await click(byAction('jump'));await page.waitForFunction(()=>window.qa?.y>.115&&window.qa.pose==='jump'&&window.qa.rate===1);
      await page.waitForFunction(()=>window.qa?.grounded);
      const angles={};
      for(const n of ['front','side','back','face','free']){
        await click(byView(n));
        await page.waitForFunction(n=>window.qa?.view===n,n);
        assert.equal(await byView(n).getAttribute('aria-pressed'),'true',n);
        await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,330)));
        angles[n]=(await state()).cam;
      }
      const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
      assert.ok(dist(angles.front,angles.back)>.65);
      assert.ok(dist(angles.front,angles.side)>.35);
      assert.ok(dist(angles.front,angles.face)>.35);
      await click(byView('front'));
      await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,560)));
      const [dl]=await Promise.all([page.waitForEvent('download'),click(active('[data-cat-photo]'))]);
      assert.match(dl.suggestedFilename(),/^球球-.*\.png$/);
      const shot=fs.readFileSync(await dl.path());
      assert.equal(shot.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      const quality=await page.evaluate(async bytes=>{
        const blob=new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],{type:'image/png'});
        const bitmap=await createImageBitmap(blob);
        const proxy=document.createElement('canvas');proxy.width=proxy.height=30;
        const g=proxy.getContext('2d');g.drawImage(bitmap,0,0,30,30);
        const d=g.getImageData(0,0,30,30).data;
        let lo=255,hi=0;for(let i=0;i<d.length;i+=4){const v=(d[i]+d[i+1]+d[i+2])/3;lo=Math.min(lo,v);hi=Math.max(hi,v);}
        const {width,height}=bitmap;bitmap.close();return {width,height,lo,hi};
      },shot.toString('base64'));
      assert.ok(quality.width>260&&quality.height>550&&quality.hi-quality.lo>40,'non-black full game PNG');
      if(views)fs.copyFileSync(await dl.path(),path.join(views,'球球-'+width+'-画布拍照.png'));
      if(views)await room.screenshot({path:path.join(views,'球球-'+width+'-动作工具栏.png'),animations:'disabled'});
      await click(toggle);
      await panel.waitFor({state:'hidden'});
      const stageBox=await stage.boundingBox(), to=await state(),[x,y]=to.aim;
      assert.ok(x>stageBox.x&&x<stageBox.x+stageBox.width&&y>stageBox.y&&y<stageBox.y+stageBox.height,'cat aim project');
      if(mobile){
        const cdp=await ctx.newCDPSession(page);
        const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
        await touch('touchStart',[{x,y}]);await touch('touchEnd',[]);
        await pose('paw');
        const z0=(await state()).zoom, tx=width*.52,ty=320;
        await touch('touchStart',[{x:tx-34,y:ty,id:2},{x:tx+34,y:ty,id:3}]);
        await touch('touchMove',[{x:tx-57,y:ty,id:2},{x:tx+57,y:ty,id:3}]);
        await touch('touchEnd',[]);
        await page.waitForFunction(z=>window.qa?.zoom<z-.15,z0);
      }else{
        await page.mouse.click(x,y);await pose('paw');
        await page.waitForFunction(()=>window.qa?.pose==='idle');
        await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+42,y-3,{steps:4});await page.mouse.up();
        await page.waitForFunction(()=>window.qa?.view==='free');
        assert.notEqual((await state()).pose,'paw','drag over cat must not play Paw');
        await click(toggle);await byAction('sleep').click();await pose('sleep');
        await active('[data-cat-pause]').click();
        await page.waitForFunction(()=>window.qa?.rate===0);
        const from=await state();
        await page.locator('#homeRoom .home-stage').focus();
        await page.keyboard.down('d');try{
          await page.waitForFunction(from=>window.qa?.pose==='walk'&&window.qa.rate===1&&Math.abs(window.qa.x-from)>.05,from.x);
        }finally{await page.keyboard.up('d');}
        const z0=(await state()).zoom;
        await page.mouse.move(stageBox.x+stageBox.width*.6,stageBox.y+260);
        await page.mouse.wheel(0,-280);
        await page.waitForFunction(z=>window.qa?.zoom<z-.12,z0);
      }
      await close();assert.deepEqual(errors,[]);
      console.log('PASS cat tools',width,'10 actions, camera presets, actual PNG, tap/drag, preview-only playback, '+(mobile?'pinch':'wheel and movement'));
      return;
    }
    await page.evaluate(()=>{window.moves=[];for(const kind of ['pointerdown','pointerup','click','pointercancel']) document.addEventListener(kind,e=>{window.moves.push([kind,e.target.tagName,e.target.closest('button')?.outerHTML.slice(0,70),e.clientX,e.clientY]);},true);});
    const state=()=>page.evaluate(()=>window.qa);
    const result=await state();
    console.log('READY',width,result.draws,'calls',result.tris,'triangles');
    assert.ok(result.tris>5000&&result.draws>2);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await snapshot('living');
    if(!mobile) {
      const perf=await page.evaluate(async()=>{
        const times=[]; for(let i=0;i<24;i++) times.push(await new Promise(requestAnimationFrame));
        const middle=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b)[11];
        return {ms:Math.round((times[23]-times[0])/23),medianFps:Math.round(1000/middle)};
      });
      console.log('HEADLESS',perf);
      const straight=async()=>{
        await page.mouse.move(700,382);await page.mouse.down();
        await page.mouse.move(560,382,{steps:4});await page.mouse.up();
        await page.waitForFunction(()=>Math.abs(window.qa.yaw)<.02);
      };
      const walk=async(key,axis,point,sign)=>{
        await page.keyboard.down(key);
        try{ await page.waitForFunction(({axis,point,sign})=>sign*(window.qa[axis]-point)>=0,{axis,point,sign},{timeout:21000}); }
        finally { await page.keyboard.up(key); }
      };
      await straight();
      await walk('a','x',2.22,-1);
      await walk('s','z',1.37,1);
      assert.equal(await room.locator('[data-room]').innerText(),'卧室');
      await snapshot('bed-close');
      await page.mouse.move(904,375);await page.mouse.down();
      await page.mouse.move(397,387,{steps:10});await page.mouse.up();
      await page.waitForFunction(()=>window.qa.yaw>3.10&&window.qa.arm>1.19);
      await snapshot('bed');
      await page.mouse.down();await page.mouse.move(904,375,{steps:10});await page.mouse.up();
      await page.waitForFunction(()=>Math.abs(window.qa.yaw)<.02);
      await page.keyboard.press('Space');
      await page.waitForFunction(()=>window.qa.pose==='jump'&&window.qa.y>.2);
      await page.waitForFunction(()=>window.qa.grounded);
      await walk('w','z',-.63,-1);
      assert.equal(await room.locator('[data-room]').innerText(),'客厅');
      await walk('d','x',4.65,1);
      await walk('s','z',1.14,1);
      assert.ok((await state()).y<-.5);
      assert.equal(await room.locator('[data-room]').innerText(),'楼梯间');
      await snapshot('stairs');
      await walk('s','z',2.91,1);
      await walk('a','x',3.76,-1);
      await walk('w','z',.64,-1);
      assert.ok((await state()).y<-2.7);
      await walk('s','z',2.97,1);
      await walk('d','x',4.63,1);
      await walk('w','z',-.52,-1);
      assert.equal(await room.locator('[data-room]').innerText(),'客厅');
      assert.equal((await state()).y,0);
      await page.keyboard.down('Shift');await page.keyboard.down('w');
      await page.waitForFunction(()=>window.qa.pose==='run');
      await page.keyboard.up('w');await page.keyboard.up('Shift');
      console.log('TRAVERSED',width,'desk, stair landing, lower return, up and back');
    } else {
      const stick=room.locator('[data-stick]'),r=await stick.boundingBox();
      assert.ok(r&&r.width>=80);
      const cdp=await ctx.newCDPSession(page);
      const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
      const point={x:r.x+r.width/2,y:r.y+r.height/2};
      await touch('touchStart',[point]);await touch('touchMove',[{x:point.x,y:point.y-24}]);
      await page.waitForFunction(()=>window.qa.speed>.25);
      await touch('touchEnd',[]);
      await page.waitForFunction(()=>window.qa.speed===0);
      await click(room.locator('[data-jump]'));
      await page.waitForFunction(()=>window.qa.jumped);
      await touch('touchStart',[{x:180,y:355}]);await touch('touchMove',[{x:95,y:360}]);await touch('touchEnd',[]);
      await page.waitForFunction(()=>window.qa.yaw>-.7);
      console.log('TOUCH',width,'joystick, release, jump, orbit');
    }
    await click(room.locator('[data-reset]'));
    await page.waitForFunction(()=>Math.abs(window.qa.x-3.05)<.01&&window.qa.grounded,null,{timeout:3500});
    await close();
    if(!mobile){
      fail=true;
      await click(entry);
      await page.getByRole('button',{name:'重新打开'}).waitFor();
      assert.equal(await room.count(),0,'expired session clears private content');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',width,'three game entries, lazy entry, reset, focus, disposal');
  } catch(e){
    console.error('FAIL',width,await page.evaluate(()=>({phase:document.querySelector('#homeRoom')?.dataset.phase,state:window.qa,focus:document.activeElement?.id,events:window.moves?.slice(-12)})).catch(()=>null),errors);
    await snapshot('failed').catch(()=>{});
    throw e;
  } finally {await ctx.close();}
}

(async()=>{
  await audit();
  const local=require('node:http').createServer((req,res)=>{
    if(req.method!=='GET'||!names.some(n=>base+n===req.url)){res.writeHead(404);res.end();return;}
    return handler(req,res);
  });
  await new Promise(resolve=>local.listen(0,'127.0.0.1',resolve));
  local.unref();
  modelOrigin='http://127.0.0.1:'+local.address().port;
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    if(film){await review(browser,1280,false,true);return;}
    if(toolChecks){await review(browser,1280,false);await review(browser,390,true);return;}
    if(!process.argv.includes('--mobile'))await review(browser,1280,false);
    await review(browser,390,true);await review(browser,320,true,true);
  }
  finally { await browser.close();local.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
