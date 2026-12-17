'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../public');
const assets={'/':'index.html','/diary.js':'diary.js','/album-glass.js':'album-glass.js','/space.css':'space.css','/motion.js':'motion.js','/together.js':'together.js','/lake.svg':'lake.svg','/altcha-local.js':'altcha-local.js','/login-altcha.js':'login-altcha.js'};
const local='http://localhost:3010';
(async()=>{
 const b=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
 try{for(const [role,mobile,reduced,base,width] of [['admin',false,false,local,1280],['member',true,false,local,393],['member',true,false,local,390],['admin',true,true,local,320],['member',true,false,'https://couple.synthetic.test',844]]){
  const ctx=await b.newContext({viewport:{width,height:width===844?390:830},hasTouch:mobile,isMobile:mobile,reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'});
  const me={id:'mock-me',username:'mock',role,active:true,gender:'female'};
  const paired=mobile;
  const errors=[],unmatched=[];let posts=0,adminGets=0,loggedOut=false;
  await ctx.addInitScript(()=>{window._copied=[];window._shared=[];Object.defineProperty(navigator,'share',{value:async value=>window._shared.push(value)});Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window._copied.push(text)}})});
  await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
    if(u.origin!==base){unmatched.push(u.href);return r.abort()}
    if(m==='GET'&&assets[p]){const file=assets[p],type={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'}[file.split('.').at(-1)];return r.fulfill({path:p==='/album-glass.js'&&process.env.CHECK_GLASS_CANDIDATE==='1'?path.resolve(root,'../frontend-react/dist-space-glass/space-glass.js'):path.join(root,file),contentType:type+'; charset=utf-8'});}
    if(p==='/api/me'||p==='/api/profile')return loggedOut?r.fulfill({status:401,json:{error:'Signed out'}}):r.fulfill({json:me});
    if(p==='/api/state')return r.fulfill({json:{settings:{},photos:[],anniversaries:[]}});
    if(p==='/api/together')return r.fulfill({json:{me,pair:paired?{id:'fake-pair'}:null,partner:paired?{id:'mock-partner',username:'fixture-pair',name:'Fixture Partner',gender:'male',active:true}:null,pairEligibility:paired?'active':'unpaired',incoming:[],outgoing:[]}});
    if(p==='/api/danmaku')return r.fulfill({json:{paired:false,scope:null,messages:[]}});
    if(p==='/api/logout'&&m==='POST'){posts++;loggedOut=true;return r.fulfill({json:{ok:true}});}
    if(p==='/admin'&&m==='GET'){adminGets++;return r.fulfill({body:'Synthetic admin'});}
    if(p==='/arcade.js'&&m==='GET')return r.fulfill({status:200,contentType:'text/javascript',body:''});
    if(['/favicon.ico','/api/site-logo','/api/login-background','/api/hero-image','/api/login/challenge'].includes(p)&&m==='GET')return r.fulfill({status:404,body:'not available'});
    unmatched.push(m+' '+p);return r.abort();
  });
  const p=await ctx.newPage();p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.message));
  const address=base+'/?token=never-share-this#overview';
  await p.goto(address);
  const dots=p.locator(reduced?'#spaceSession summary':'#spaceSession .space-session-official button');
  const menu=p.locator(reduced?'#spaceSession details[open] .space-session-menu':'.space-session-menu[role=menu]');
  const click=(el)=>mobile?el.tap():el.click();
  const item=(name)=>menu.getByText(name,{exact:true});
  await dots.waitFor();
  if(paired)await p.locator('#partnerIdentity').waitFor();
  const boxes=await dots.evaluate(dot=>{
    const nav=document.querySelector('#spaceHeader nav.space-nav'),owner=dot.closest('#spaceSession');
    const bar=nav.parentElement,people=bar.querySelector('.space-people');
    const plain=e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]};
    return {nav:plain(nav),dots:plain(dot),bar:plain(bar),people:plain(people),
      next:owner.previousElementSibling===nav,links:[...nav.querySelectorAll(':scope > a')].map(a=>({link:plain(a),text:plain(a.querySelector('span')),icon:plain(a.querySelector('svg'))}))};
  });
  assert.equal(boxes.next,true);
  assert.equal(boxes.links.length,5);
  if(width<=740){
    assert.ok(Math.abs(boxes.nav[1]-boxes.dots[1])<2,'Shared navigation row: '+JSON.stringify(boxes));
    assert.ok(boxes.people[3]<=boxes.nav[1]+2,'Identity row remains above: '+JSON.stringify(boxes));
    assert.ok(boxes.dots[0]>=boxes.nav[2]&&boxes.dots[0]-boxes.nav[2]<14,'Adjacent controls: '+JSON.stringify(boxes));
    assert.ok(Math.abs((boxes.nav[0]+boxes.dots[2]-boxes.bar[0]-boxes.bar[2])/2)<6,'Both controls centered: '+JSON.stringify(boxes));
    assert.ok(boxes.dots[2]<=width-2&&boxes.nav[0]>=2&&boxes.dots[2]-boxes.dots[0]>=42,JSON.stringify(boxes));
    for(const {link,text,icon} of boxes.links){
      assert.ok(text[0]>=link[0]&&text[2]<=link[2]&&icon[2]>icon[0]&&icon[0]>=link[0]&&link[2]<=boxes.nav[2],JSON.stringify(boxes));
    }
  }else{
    assert.ok(Math.abs(boxes.people[1]-boxes.dots[1])<12,'Desktop/tablet identity-menu row unchanged: '+JSON.stringify(boxes));
  }
  assert.equal(await p.getByLabel('更多操作',{exact:true}).filter({visible:true}).count(),1);
  if(!reduced){
    await p.evaluate(()=>{
      window._menuFrames=[];
      const capture=()=>{
        const popup=document.querySelector('.space-session-menu[data-session-guard][data-open]');
        if(!popup){if(window._menuFrames.length===0)requestAnimationFrame(capture);return;}
        const trigger=document.querySelector('#spaceSession .space-session-official button'),list=popup.querySelector('[data-glass-list]');
        const css=getComputedStyle(popup),anchor=getComputedStyle(trigger),style=getComputedStyle(list);
        const row=list.querySelector('[role=menuitem]'),b=row?.getBoundingClientRect();
        const target=b&&document.elementFromPoint((b.left+b.right)/2,(b.top+b.bottom)/2);
        const cv=popup.querySelector('canvas'),r=cv?.getBoundingClientRect();
        let paneAlpha=null;
        if(cv&&r?.width&&r.height&&b&&window._menuFrames.length%4===0){
          const x=Math.floor(((b.left+b.right)/2-r.left)*cv.width/r.width);
          const y=Math.floor(((b.top+b.bottom)/2-r.top)*cv.height/r.height);
          if(x>=0&&y>=0&&x<cv.width&&y<cv.height)
            paneAlpha=cv.getContext('2d')?.getImageData(x,y,1,1).data[3]??null;
        }
        window._menuFrames.push({paneAlpha,
          rim:css.borderTopWidth,border:css.borderTopColor,outline:css.outlineStyle,trigger:anchor.borderTopColor,
          transition:anchor.transitionProperty,opacity:Number(style.opacity),pointer:style.pointerEvents,
          clipping:style.clipPath,ready:popup.matches('[data-session-rows-ready],[data-glass-off]'),
          optedOut:popup.hasAttribute('data-glass-off'),hit:!!target?.closest('.space-session-menu-row')
        });
        if(window._menuFrames.length<50)requestAnimationFrame(capture);
      };
      requestAnimationFrame(capture);
    });
  }
  await (mobile?click(dots):dots.press('Enter'));
  await menu.waitFor();
  if(!reduced){
    await p.waitForFunction(()=>window._menuFrames.length===50);
    const frames=await p.evaluate(()=>window._menuFrames);
    const gpu=frames.some(f=>!f.optedOut);
    if(gpu){
      assert.ok(frames.some(f=>!f.ready),'A real spring must have unready opening frames');
      assert.ok(frames.some(f=>f.ready&&!f.optedOut&&f.opacity>.95&&f.hit),'List becomes usable after the glass contains it');
      assert.ok(frames.some(f=>f.ready&&f.opacity>.95&&f.paneAlpha>100),'Rendered synthetic pane covers a revealed row');
    }
    for(const frame of frames){
      assert.ok(frame.rim==='0px'||frame.border.startsWith('rgba(255, 255, 255'),JSON.stringify(frame));
      assert.equal(frame.outline,'none');
      assert.equal(frame.trigger,'rgba(0, 0, 0, 0)');
      assert.equal(frame.transition,'none');
      if(!frame.ready){assert.equal(frame.opacity,0,JSON.stringify(frame));assert.equal(frame.pointer,'none');assert.equal(frame.hit,false);}
      if(frame.opacity>0&&!frame.optedOut)assert.ok(frame.ready&&frame.clipping==='none',JSON.stringify(frame));
    }
  }

  assert.equal(await item('后台').isVisible(),role==='admin');
  assert.equal(await item('分享网址').isVisible(),true);
  const rowTargets=await menu.evaluate(surface=>{
    const rows=[...surface.querySelectorAll('.space-session-menu-row,#adminLink,#shareSiteUrl,#logout')].filter(el=>el.getClientRects().length);
    return rows.map(row=>{
      const label=[...row.childNodes].find(node=>node.nodeType===Node.TEXT_NODE&&node.textContent.trim())??row.querySelector('span');
      const range=document.createRange();
      if(label.nodeType===Node.TEXT_NODE)range.selectNodeContents(label);else range.selectNode(label);
      const text=range.getBoundingClientRect(),icon=row.querySelector('svg'),ib=icon.getBoundingClientRect(),rb=row.getBoundingClientRect();
      const css=el=>{const s=getComputedStyle(el);return [s.cursor,s.userSelect];};
      const hit=(x,y)=>{const el=document.elementFromPoint(x,y);return [row.contains(el),...css(el)];};
      return {row:css(row),label:css(label.parentElement),icon:css(icon),nested:css(icon.firstElementChild),
        wordHit:hit((text.left+text.right)/2,(text.top+text.bottom)/2),iconHit:hit((ib.left+ib.right)/2,(ib.top+ib.bottom)/2),
        paddingHit:hit(rb.right-7,(rb.top+rb.bottom)/2)};
    });
  });
  assert.equal(rowTargets.length,role==='admin'?3:2);
  for(const info of rowTargets){
    for(const k of ['row','label','icon','nested'])assert.deepEqual(info[k],['pointer','none'],JSON.stringify(info));
    for(const k of ['wordHit','iconHit','paddingHit'])assert.deepEqual(info[k],[true,'pointer','none'],JSON.stringify(info));
  }
  await p.keyboard.press('Escape');
  await menu.waitFor({state:'hidden'});
  await p.waitForFunction(s=>document.activeElement===document.querySelector(s),reduced?'#spaceSession summary':'#spaceSession .space-session-official button');
  await click(dots); await menu.waitFor();
  await click(item('分享网址'));
  await menu.waitFor({state:'hidden'});
  if(base===local){
   assert.deepEqual(await p.evaluate(()=>window._copied),[base+'/']);
   assert.deepEqual(await p.evaluate(()=>window._shared),[]);
   assert.match(await p.locator('.site-glass-toast-card:not([data-ending-style]),#toast:not([hidden])').first().innerText(),/仅这台电脑/);
  }else{
   assert.deepEqual(await p.evaluate(()=>window._copied),[]);
   assert.deepEqual(await p.evaluate(()=>window._shared.map(x=>x.url)),[base+'/']);
  }
  await click(dots); await menu.waitFor();
  await p.locator('.space-nav a[href="#overview"]').click();
  await menu.waitFor({state:'hidden'});
  if(role==='admin'){
   await click(dots);await menu.waitFor();
   await Promise.all([p.waitForURL(base+'/admin'),click(item('后台'))]);
   assert.equal(adminGets,1);
   await p.goto(address);
  }
  await click(dots);await menu.waitFor();
  await Promise.all([p.waitForEvent('framenavigated',{predicate:f=>f===p.mainFrame()}),click(item('退出'))]);
  assert.equal(posts,1);
  assert.deepEqual(unmatched,[]);assert.deepEqual(errors,[]);
  console.log('PASS session menu',role,mobile?'touch':'mouse+keyboard',reduced?'fallback':'official', 'admin/guest visibility, native logout, canonical share and focus');
  await ctx.close();
 }}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
