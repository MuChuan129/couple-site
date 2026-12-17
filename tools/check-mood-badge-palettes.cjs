'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../public');
const assets={'/':'index.html','/diary.js':'diary.js','/album-glass.js':'album-glass.js','/space.css':'space.css','/motion.js':'motion.js','/together.js':'together.js','/lake.svg':'lake.svg','/altcha-local.js':'altcha-local.js','/login-altcha.js':'login-altcha.js'};
const local='http://localhost:3010';
(async()=>{
 const b=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
 try{for(const [width,paired,reduced,expired,shared] of [[1280,true,false,false,true],[390,true,false,false,true],[320,true,true,false,true]]){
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
  const own=p.locator('#selfMoodBadge'),peer=p.locator('#partnerMoodBadge');
  await own.waitFor();
  await p.locator('#partnerIdentity').waitFor();
  const apply=(a,b)=>p.evaluate(([own,other])=>{
    const expiresAt=Date.now()+3600000;
    const data=value=>value?{value,expiresAt}:null;
    document.dispatchEvent(new CustomEvent('couple:header-state',{detail:{
      moodNow:Date.now(),mood:data(own),partnerMood:data(other),paired:true,pair:'synthetic-pair',
      partner:{id:'partner',active:true,username:'peer',name:'Mock partner',avatarUrl:'/api/profile/avatar/partner'}
    }}));
  },[a,b]);
  const hues=['happy','calm','down','ward','miss','rest','study','meeting','game','slack','late','idle','busy','meal','hero','tired','stomach','sleepy','headache'];
  const srgb=x=>(x/=255)<=.04045?x/12.92:((x+.055)/1.055)**2.4;
  const lum=hex=>[.2126,.7152,.0722].reduce((l,k,i)=>l+k*srgb(parseInt(hex.slice(i*2+1,i*2+3),16)),0);
  const colors=node=>node.evaluate(e=>{
    const s=getComputedStyle(e);
    return ['surface','ink','accent'].map(k=>s.getPropertyValue('--mood-badge-'+k).trim());
  });
  const swatches=new Set();
  const optionValues=await p.locator('#accountMood input[type=radio]').evaluateAll(nodes=>nodes.map(e=>e.value).filter(k=>k&&k!=='custom'));
  assert.deepEqual([...optionValues].sort(),[...hues].sort(),'Every curated picker item has a badge theme');
  for(let i=0;i<hues.length;i++){
    const a=hues[i],b=hues[(i+1)%hues.length];
    await apply(a,b);
    assert.equal(await own.getAttribute('data-badge-theme'),a);
    assert.equal(await peer.getAttribute('data-badge-theme'),b);
    const x=await colors(own),y=await colors(peer);
    assert.ok(x.every(v=>/^#[0-9a-f]{6}$/i.test(v))&&y.every(v=>/^#[0-9a-f]{6}$/i.test(v)));
    assert.notDeepEqual(x,y);
    for(const k of [0,2]){
      const l=lum(x[k]),t=lum(x[1]);
      assert.ok((Math.max(l,t)+.05)/(Math.min(l,t)+.05)>=4.5,a+' contrast '+x);
    }
    swatches.add(x.join('/'));
  }
  assert.equal(swatches.size,19);
  const pixels=async(node)=>{
    const shot=(await node.screenshot()).toString('base64');
    return p.evaluate(async encoded=>{
      const bmp=await createImageBitmap(await (await fetch('data:image/png;base64,'+encoded)).blob());
      const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
      const ctx=c.getContext('2d');ctx.drawImage(bmp,0,0);
      const rgb=[0,0,0],a=ctx.getImageData(11,3,bmp.width-22,3).data;
      for(let i=0;i<a.length;i+=4)for(let channel=0;channel<3;channel++)rgb[channel]+=a[i+channel];
      return rgb.map(x=>Math.round(x/(a.length/4)));
    },shot);
  };
  await apply('happy','miss');
  if(!reduced){
    for(const node of [own,peer]){
      await node.locator('.self-mood-badge-optic[data-glass-ready]').waitFor();
    }
  }else{
    assert.equal(await own.locator('canvas').count(),0);
    assert.equal(await peer.locator('canvas').count(),0);
  }
  const yellow=await pixels(own),rose=await pixels(peer);
  assert.ok(yellow[0]>yellow[1]&&yellow[1]-yellow[2]>18,JSON.stringify(yellow));
  assert.ok(rose[0]-rose[1]>10&&rose[2]-rose[1]>=4,JSON.stringify(rose));
  await apply('meeting','hero');
  if(!reduced)await own.locator('.self-mood-badge-optic[data-glass-ready]').waitFor();
  const blue=await pixels(own);
  assert.ok(blue[2]-blue[0]>10&&blue[2]>blue[1],JSON.stringify(blue));
  await apply(null,null);
  assert.equal(await own.getAttribute('data-badge-theme'),null);
  assert.equal(await own.locator('.self-mood-badge-text').innerText(),'\u5fc3\u60c5');
  assert.equal(await peer.isVisible(),false);
  assert.deepEqual(unmatched,[]);assert.deepEqual(errors,[]);
  console.log('PASS 19 mood badge palettes',width,reduced?'static':'WebGL', {yellow,rose,blue});
  await ctx.close();
 }}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
