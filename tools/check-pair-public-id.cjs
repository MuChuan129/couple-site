'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const root=path.join(__dirname,'..'),site='http://pair-id.test';
const types={'.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.html':'text/html'};
const identity={id:'synthetic-self',username:'testing-self',displayName:'合成甲',gender:'male',role:'user',active:true};
async function scenario(browser,publicId,requested='invite'){
 const mobile=Boolean(publicId),ctx=await browser.newContext({viewport:{width:mobile?390:1280,height:820},hasTouch:mobile,reducedMotion:'reduce'});
 const page=await ctx.newPage(),sent=[],failures=[];page.on('pageerror',e=>failures.push(e.message));
 const me=publicId?{...identity,publicId}:identity;
 const other={id:'synthetic-other',username:'testing-other',name:'合成乙',gender:'female',active:true,...(publicId?{publicId:520}:{})};
 let snapshot={me,canPair:true,partner:null,pair:null,pairEligibility:'unpaired',incoming:requested==='invite'?[]:[other],outgoing:null,mutual:false,periodAccess:'setup'};
 await ctx.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin!==site){failures.push('unexpected remote request');return route.abort();}
  if(u.pathname==='/api/together'){
   if(req.method()==='POST'){
    const fields=req.postDataJSON();sent.push(fields);
    snapshot={...snapshot,incoming:[],outgoing:fields.action==='invite'?other:null};
   }
   return route.fulfill({json:snapshot});
  }
  const apis={'/api/state':{settings:{},photos:[],anniversaries:[]},'/api/me':me,'/api/profile':me,'/api/danmaku':{messages:[],permanent:null,serverNow:Date.now()}};
  if(Object.hasOwn(apis,u.pathname))return route.fulfill({json:apis[u.pathname]});
  const filename=u.pathname==='/'?'index.html':u.pathname.slice(1);
  if(['index.html','space.css','motion.js','album-glass.js','lake.svg','altcha-local.js','login-altcha.js','together.js'].includes(filename))
   return route.fulfill({body:fs.readFileSync(path.join(root,'public',filename)),contentType:types[path.extname(filename)]});
  return route.fulfill({status:404});
 });
 await page.goto(site);await page.locator('#pairLink').click();
 if(requested==='invite'){
  const input=page.locator('#dailyBody input[name='+(mobile?'publicId':'username')+']');
  await input.waitFor();
  if(mobile){
   assert.equal(await input.getAttribute('inputmode'),'numeric');
   assert.match(await page.locator('#dailyBody').textContent(),/我的 ID · 521/);
   await input.fill('099');await page.getByRole('button',{name:'发送邀请'}).click();
   assert.equal(sent.length,0);
   await input.fill('520');
  }else{
   assert.equal(await page.locator('input[name=publicId]').count(),0);
   await input.fill(other.username);
  }
  await page.getByRole('button',{name:'发送邀请'}).click();
 }else await page.getByRole('button',{name:requested==='accept'?'接受邀请':'婉拒'}).click();
 await page.waitForFunction(()=>document.querySelector('#dailyMessage')?.textContent);
 assert.equal(sent.length,1);
 assert.equal(sent[0].action,requested);
 if(mobile){assert.equal(sent[0].publicId,520);assert.equal(Object.hasOwn(sent[0],'username'),false);}
 else assert.equal(sent[0].username,other.username);
 assert.deepEqual(failures,[]);await ctx.close();console.log('PASS',publicId?'ID '+requested:'previous server username fallback');
}
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});try{
 await scenario(b,521);await scenario(b,521,'accept');await scenario(b,521,'decline');await scenario(b,null);
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});