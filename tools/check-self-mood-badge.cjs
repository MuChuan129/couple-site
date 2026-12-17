'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../public');
const assets={'/':'index.html','/diary.js':'diary.js','/album-glass.js':'album-glass.js','/space.css':'space.css','/motion.js':'motion.js','/together.js':'together.js','/lake.svg':'lake.svg','/altcha-local.js':'altcha-local.js','/login-altcha.js':'login-altcha.js'};
const local='http://localhost:3010';
(async()=>{
 const b=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
 try{for(const [width,paired,reduced,expired,shared] of [[1280,false,false,false,false],[1280,true,false,false,true],[390,true,false,true,true],[390,true,false,false,true],[320,true,true,false,false],[320,true,true,false,true],[1280,false,false,true,true],[320,true,true,true,false]]){
  const role='admin',mobile=width<500,base=local,longMood='Taking a little break after a long day',peerLabel='Shared private mock mood';
  const ctx=await b.newContext({viewport:{width,height:830},hasTouch:mobile,isMobile:mobile,reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'});
  const me={id:'mock-me',username:'mock',role,active:true,gender:'female',avatarUrl:'/api/profile/avatar/mock-me'};
  const errors=[],unmatched=[];let posts=0,adminGets=0,loggedOut=false;
  await ctx.addInitScript(()=>{window._copied=[];window._shared=[];Object.defineProperty(navigator,'share',{value:async value=>window._shared.push(value)});Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window._copied.push(text)}})});
  await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
    if(u.origin!==base){unmatched.push(u.href);return r.abort()}
    if(m==='GET'&&assets[p]){const file=assets[p],type={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'}[file.split('.').at(-1)];return r.fulfill({path:path.join(root,file),contentType:type+'; charset=utf-8'});}
    if(p.startsWith('/api/profile/avatar/'))return r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/99sAAAAASUVORK5CYII=','base64')});
    if(p==='/api/me'||p==='/api/profile')return loggedOut?r.fulfill({status:401,json:{error:'Signed out'}}):r.fulfill({json:me});
    if(p==='/api/state')return r.fulfill({json:{settings:{},photos:[],anniversaries:[]}});
    if(p==='/api/together')return r.fulfill({json:{me,pair:paired?{id:"synthetic-pair"}:null,pairEligibility:paired?"active":null,partner:paired?{id:"partner",username:"peer",name:"Peer with a very long display name",active:true,avatarUrl:"/api/profile/avatar/partner"}:null,incoming:[],outgoing:[],moodNow:Date.now(),partnerMood:shared?{value:'custom',customText:peerLabel,expiresAt:Date.now()+3600000}:null,mood:expired?{value:'custom',customText:'Expired',expiresAt:Date.now()-1000}:{value:'custom',customText:longMood,sharing:false,expiresAt:Date.now()+3600000}}});
    if(p==='/api/danmaku')return r.fulfill({json:{paired:false,scope:null,messages:[]}});
    if(p==='/api/logout'&&m==='POST'){posts++;loggedOut=true;return r.fulfill({json:{ok:true}});}
    if(p==='/admin'&&m==='GET'){adminGets++;return r.fulfill({body:'Synthetic admin'});}
    if(['/favicon.ico','/api/site-logo','/api/login-background','/api/hero-image','/api/login/challenge'].includes(p)&&m==='GET')return r.fulfill({status:404,body:'not available'});
    unmatched.push(m+' '+p);return r.abort();
  });
  const p=await ctx.newPage();p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.message));

  await p.goto(base);
  const avatar=p.locator('#accountMoodTrigger'), badge=p.locator('#selfMoodBadge');
  await avatar.waitFor();
  const peerBadge=p.locator('#partnerMoodBadge');
  const verify=async(locator,selector)=>{
    await locator.waitFor();
    const dims=await locator.evaluate((n,avatarSel)=>{
      const b=n.getBoundingClientRect(),a=document.querySelector(avatarSel).getBoundingClientRect(),h=n.closest('#spaceHeader').getBoundingClientRect();
      return {offset:(b.left+b.right-a.left-a.right)/2,gap:a.top-b.bottom,top:b.top,head:h.top,left:b.left,right:b.right,width:innerWidth,doc:document.documentElement.scrollWidth};
    },selector);
    assert.ok(Math.abs(dims.offset)<=.5&&dims.gap>=2&&dims.top>=dims.head&&dims.left>=0&&dims.right<=width&&dims.doc===width,JSON.stringify(dims));
  };
  const checkVisibilityAndAlignment=async()=>{
    await verify(badge,'#accountAvatar');
    if(expired){assert.equal(await badge.getAttribute('data-mood-label'),'');assert.equal(await badge.locator('.self-mood-badge-text').innerText(),'\u5fc3\u60c5');}
    if(paired&&shared){
      await verify(peerBadge,'#accountPeerAvatar');
      assert.equal(await peerBadge.getAttribute('data-mood-label'),peerLabel);
      assert.equal(await peerBadge.getAttribute('aria-hidden'),'true');
      assert.equal(await peerBadge.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
    }else assert.equal(await peerBadge.isVisible(),false);
  };
  await p.locator('#accountAvatar').waitFor();
  if(paired)await p.locator('#accountPeerAvatar').waitFor();
  await checkVisibilityAndAlignment();
  await p.evaluate(()=>window.scrollTo(0,350));
  await checkVisibilityAndAlignment();
  if(paired&&shared){
    await p.evaluate(()=>document.dispatchEvent(new CustomEvent('couple:header-state',{detail:{paired:true,pair:'synthetic-pair',partner:{id:'partner',username:'peer',name:'Peer'},moodNow:Date.now(),partnerMood:null}})));
    await peerBadge.waitFor({state:'hidden'});
    assert.equal(await peerBadge.getAttribute('data-mood-label'),'');
    // Reload the original fixture to continue existing own-badge optics assertions.
    await p.reload();
    await peerBadge.waitFor();
  }

  if(expired){
    await badge.waitFor({state:'visible'});
    assert.ok(!(await avatar.getAttribute('aria-label')).includes('Expired'));
  }else{
    await badge.waitFor();
    assert.equal(await badge.getAttribute('data-mood-label'),longMood);
    assert.equal((await avatar.getAttribute('aria-label')).split(longMood).length,2);
    assert.equal(await badge.getAttribute('aria-hidden'),'true');
    assert.equal(await badge.evaluate(node=>getComputedStyle(node).pointerEvents),'none');
    assert.equal(await p.locator('#partnerIdentity').isVisible(),paired);
    const check=()=>badge.evaluate(n=>{
      const b=n.getBoundingClientRect(), a=document.querySelector('#accountAvatar').getBoundingClientRect(),
        header=n.closest('#spaceHeader'),h=header.getBoundingClientRect();
      return {width:b.width,height:b.height,left:b.left,right:b.right,top:b.top,bottom:b.bottom,avatarTop:a.top,headerTop:h.top,
        viewport:innerWidth,doc:document.documentElement.scrollWidth};
    });
    const assertGeometry=d=>assert.ok(d.width>=53&&d.height===17&&d.left>=0&&d.right<d.viewport&&d.top>=d.headerTop&&d.bottom+2<=d.avatarTop&&d.doc===d.viewport,JSON.stringify(d));
    assertGeometry(await check());
    await p.evaluate(()=>window.scrollTo(0,350));
    assertGeometry(await check());
    if(reduced){
      assert.equal(await badge.locator('canvas').count(),0);
      assert.equal(await badge.locator('.self-mood-badge-text').innerText(),longMood);
      assert.equal(await badge.locator('.self-mood-badge-text').isVisible(),true);
    }else{
      await badge.locator('.self-mood-badge-optic').waitFor();
      const moving=await badge.evaluate(n=>{const e=n.querySelector('[data-glass-host]'); return e.hasAttribute('data-glass-ready') || getComputedStyle(e.querySelector('[data-glass-marquee]')).animationName==='glass-marquee'});
      assert.equal(moving,true);
    }
    const shot=(await badge.screenshot()).toString('base64');
    const color=await p.evaluate(async uri=>{
      const bmp=await createImageBitmap(await (await fetch('data:image/png;base64,'+uri)).blob());
      const canvas=document.createElement('canvas');canvas.width=bmp.width;canvas.height=bmp.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(bmp,0,0);
      const arr=ctx.getImageData(9,3,bmp.width-18,3).data;
      let total=0,rr=0,gg=0,bb=0;
      for(let i=0;i<arr.length;i+=4){if(arr[i+1]<=155)continue;rr+=arr[i];gg+=arr[i+1];bb+=arr[i+2];total++;}
      return {r:rr/total,g:gg/total,b:bb/total};
    },shot);
    assert.ok(color.r-color.g>12&&color.b-color.g>2&&color.g<236,JSON.stringify(color));
    console.log('rose sample',width,paired,reduced,color);
  }
  const profile=p.locator('#profileEntry');
  const avatarImage=p.locator('#accountAvatar');
  const motionTap=locator=>mobile?locator.tap():locator.click();
  assert.equal(await avatarImage.evaluate(el=>el.closest('a')?.id),'profileEntry');
  assert.equal(await avatar.evaluate(el=>!!el.closest('a')),false);
  const hit=await badge.evaluate(el=>{
    const b=el.getBoundingClientRect(),a=document.querySelector('#accountAvatar').getBoundingClientRect();
    return [document.elementFromPoint((b.left+b.right)/2,(b.top+b.bottom)/2)?.closest('summary')?.id,
      document.elementFromPoint((a.left+a.right)/2,(a.top+a.bottom)/2)?.closest('a')?.id];
  });
  assert.deepEqual(hit,['accountMoodTrigger','profileEntry']);
  await motionTap(avatar);
  await p.locator('#accountMoodPanel').waitFor({state:'visible'});
  assert.equal(await avatar.getAttribute('aria-expanded'),'true');
  await p.keyboard.press('Escape');
  await p.locator('#accountMoodPanel').waitFor({state:'hidden'});
  await p.waitForFunction(()=>document.activeElement?.id==='accountMoodTrigger');
  await avatar.press('Enter');
  await p.locator('#accountMoodPanel').waitFor({state:'visible'});
  await p.keyboard.press('Escape');
  await p.locator('#accountMoodPanel').waitFor({state:'hidden'});
  await motionTap(profile);
  await p.waitForURL(/#profile$/);
  assert.equal(await p.locator('#accountMoodPanel').isVisible(),false);
  assert.deepEqual(unmatched,[]);assert.deepEqual(errors,[]);
  console.log('PASS self mood badge',role,width,paired?'paired':'single',reduced?'reduced':'standard');
  await ctx.close();
 }}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
