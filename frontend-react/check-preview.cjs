'use strict';

// Run against the separate local React preview only. Nothing contacts the private backend.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright');
const probeLegacyCookies=!process.argv.includes('--direct-loopback');
const preview = new URL(probeLegacyCookies?'http://glass-preview.localhost:3012/':'http://127.0.0.1:3012/');
const legacyHosts=['127.0.0.1','localhost'];
const forbiddenPath = /(?:^|[/\\])(?:api|admin|data|uploads)(?:[/\\]|$)|(?:^|[/\\])(?:site\.db|server\.js|database\.js|preview-db\.js)(?:$|[/\\])/i;

function assertRegistrySources(){
  const dir=path.join(__dirname,'src','vendor','liquid-glass');
  const lock=JSON.parse(fs.readFileSync(path.join(dir,'registry-lock.json'),'utf8'));
  const files=['dom-snapshot.ts','engine.ts','glass-button.tsx','glass-layer.tsx','glass-card.tsx'];
  assert.deepEqual(Object.keys(lock.sha256).sort(),files.slice().sort());
  for(const file of files){
    const digest=createHash('sha256').update(fs.readFileSync(path.join(dir,file))).digest('hex');
    assert.equal(digest,lock.sha256[file],'Keep the official registry source unchanged: '+file);
  }
}

async function isolate(context, page) {
  const blocked = [], errors = [], loaded = [], requests = [];
  const local = (url, socket=false) => {
    const parsed = new URL(url);
    const path = decodeURIComponent(parsed.pathname);
    return (socket
      ? parsed.protocol === 'ws:' && parsed.host === preview.host
      : parsed.origin === preview.origin) && !forbiddenPath.test(path);
  };
  await context.route('**/*',async route => {
    const request = route.request(), url = request.url(), method = request.method();
    if (!local(url) || !['GET','HEAD'].includes(method)) {
      blocked.push({method, url:new URL(url).origin + new URL(url).pathname});
      return route.abort();
    }
    return route.continue();
  });
  await context.routeWebSocket('**/*',socket => {
    const url = socket.url();
    if (!local(url, true)) { blocked.push({method:'WS', url:new URL(url).origin});return socket.close(); }
    socket.connectToServer();
  });
  page.on('request',request => requests.push(request));
  page.on('response',response => {
    const url = new URL(response.url());
    if (url.origin === preview.origin) loaded.push({path:url.pathname,status:response.status()});
  });
  page.on('pageerror',error => errors.push(error.message));
  return async () => {
    assert.deepEqual(blocked, [],'Preview attempted a cross-origin, private, or mutating request');
    assert.deepEqual(errors, [],'React preview had a page error');
    assert.ok(loaded.some(res => res.path==='/'&&res.status===200),'The preview document was actually served');
    assert.ok(loaded.some(res=>res.path==='/src/vendor/liquid-glass/glass-button.tsx'&&res.status===200),
      'The React dev page must actually import the verified registry GlassButton module');
    assert.ok(!loaded.some(res=>res.status>=400&&res.path!=='/favicon.ico'),
      'Required preview assets must load: '+JSON.stringify(loaded.filter(res=>res.status>=400)));
    for(const request of requests){
      const headers=await request.allHeaders();
      assert.ok(!headers.cookie&&!headers.authorization,'Preview must not send cookies or auth headers');
    }
    assert.deepEqual(await context.cookies(preview.href),[],'Preview did not receive or set a cookie');
    assert.equal((await context.cookies()).length,probeLegacyCookies?legacyHosts.length:0,
      'Only deliberately seeded synthetic cookies may exist in the isolated test browser');
  };
}

async function assertFocusable(control, name) {
  await control.waitFor();
  assert.ok(await control.isEnabled(),name+' should be enabled');
  assert.ok(await control.evaluate(el => el.matches('button,[role="button"],a[href]')&&el.tabIndex>=0),
    name+' needs a keyboard-reachable interactive element');
}

async function controlByKeyboard(page,control,key) {
  await control.focus();
  assert.ok(await control.evaluate(el=>document.activeElement===el),'The real control takes keyboard focus');
  await page.keyboard.press(key);
}

async function assertGlassCanvas(page, buttons) {
  const ids = await Promise.all(buttons.map(button=>button.getAttribute('data-testid')));
  await page.waitForFunction(ids=>ids.some(id=>{
    const button=document.querySelector('[data-testid="'+id+'"][data-glass-ready]');
    return [...(button?.querySelectorAll('canvas')??[])].some(canvas=>{
      const r=canvas.getBoundingClientRect(),style=getComputedStyle(canvas);
      return canvas.width>10&&canvas.height>10&&r.width>10&&r.height>10&&
        style.display!=='none'&&style.visibility!=='hidden';
    });
  }),ids);
  const paint=await page.evaluate(ids=>ids.flatMap(id=>{
    const button=document.querySelector('[data-testid="'+id+'"]');
    return [...(button?.querySelectorAll('canvas')??[])].map(canvas=>{
      const layout=canvas.getBoundingClientRect(),ctx=canvas.getContext('2d');
      const center=ctx&&canvas.width>=10&&canvas.height>=10
        ? ctx.getImageData(Math.floor(canvas.width/2)-3,Math.floor(canvas.height/2)-3,6,6).data
        : null;
      const visiblePixels=center?[...center].filter((value,i)=>i%4===3&&value>5).length:0;
      return {id,drawn:button.hasAttribute('data-glass-ready'),bitmap:[canvas.width,canvas.height],
        visible:[layout.width,layout.height],visiblePixels};
    });
  }),ids);
  assert.ok(paint.some(row=>row.drawn&&row.bitmap.every(d=>d>10)&&row.visible.every(d=>d>10)&&row.visiblePixels>6),
    'The real GlassButton shader must actually draw pixels, not just mount the CSS fallback or an empty canvas: '+JSON.stringify(paint));
}

async function checkPreview(browser,{width,height,reduced,touch}) {
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block',
    reducedMotion:reduced?'reduce':'no-preference',isMobile:touch,hasTouch:touch});
  if(probeLegacyCookies){
    await context.addCookies(legacyHosts.map((hostname,i)=>({
      name:'synthetic-legacy-session-'+i,value:'fixture-not-a-session',url:'http://'+hostname+':3010/',
      httpOnly:true
    })));
  }
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  const finish=await isolate(context,page);
  try {
    const response=await page.goto(preview.href,{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200);
    assert.equal(new URL(page.url()).origin,preview.origin);

    const app=page.locator('[data-app-version="react-preview"]');
    const home=app.getByTestId('nav-home'), album=app.getByTestId('nav-album');
    const cta=app.getByTestId('open-album-preview'), stage=app.locator('#preview-album');
    await app.waitFor();
    assert.equal(await app.count(),1,'There is one rendered React preview root');
    await app.getByText(/合成预览/).first().waitFor();
    assert.equal(await app.locator('input[type="password"],input[type="file"]').count(),0,
      'The isolated preview must not solicit real credentials or photos');
    for(const [control,label] of [[home,'Home navigation'],[album,'Album navigation'],[cta,'Preview CTA']]){
      assert.equal(await control.count(),1);
      await assertFocusable(control,label);
      assert.equal(await control.getAttribute('data-glass-host'),'',
        label+' must use a real GlassButton host');
    }
    assert.ok(await stage.isHidden(),'An initial visit opens the React home, not a private album');
    assert.equal(await home.getAttribute('aria-current'),'page');
    await assertGlassCanvas(page,[home,album,cta]);

    await controlByKeyboard(page,home,'Enter');
    let tabbed=false;
    for(let i=0;i<8;i++){
      await page.keyboard.press('Tab');
      if(await album.evaluate(el=>document.activeElement===el)){tabbed=true;break;}
    }
    assert.ok(tabbed,'Album is reachable by ordinary Tab, not only programmatic focus');
    await page.keyboard.press('Enter');
    await stage.waitFor();
    await page.waitForURL(url=>url.hash==='#memories');
    assert.equal(await album.getAttribute('aria-current'),'page');
    await page.waitForFunction(()=>document.activeElement?.id==='preview-album-title');
    assert.ok(await cta.isHidden(),'React shows a distinct synthetic album view after navigation');
    assert.equal(await stage.locator('img,input[type=file]').count(),0,'Album uses CSS fixtures rather than real image or file nodes');
    const counter=stage.getByRole('status'), next=stage.getByRole('button',{name:'下一页'}),
      prev=stage.getByRole('button',{name:'上一页'});
    assert.match(await counter.textContent(),/^1–2 \/ 6$/);
    assert.ok(await prev.isDisabled());
    await controlByKeyboard(page,next,'Enter');
    await counter.filter({hasText:'3–4 / 6'}).waitFor();
    assert.ok(await stage.getByText('静静的海',{exact:false}).isVisible());
    await controlByKeyboard(page,prev,'Space');
    await counter.filter({hasText:'1–2 / 6'}).waitFor();

    await controlByKeyboard(page,home,'Space');
    await cta.waitFor();
    await page.waitForURL(url=>url.hash==='#overview');
    await page.waitForFunction(()=>document.activeElement?.id==='preview-home-title');
    assert.ok(await stage.isHidden(),'Space activates the actual Home GlassButton');
    if(touch)await cta.tap();else await controlByKeyboard(page,cta,'Enter');
    await stage.waitFor();
    const final=new URL(page.url());
    assert.equal(final.origin,preview.origin,'React navigation must not leave the preview origin');
    assert.equal(final.hash,'#memories');
    await page.goBack();
    await cta.waitFor();
    await page.goForward();
    await stage.waitFor();
    assert.equal(new URL(page.url()).hash,'#memories');
    assert.ok(Math.abs(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth))<=1,
      'Preview layout does not horizontally overflow');
    await finish();
    console.log('PASS genuine local GlassButton canvas, Tab/Enter/Space, synthetic album, network isolation',
      width+'×'+height,touch?'touch':'desktop',reduced?'reduced':'normal');
  } finally {
    await context.close();
  }
}

async function main(){
  assertRegistrySources();
  const browser=await chromium.launch(fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'});
  try {
    await checkPreview(browser,{width:1200,height:900,reduced:false,touch:false});
    await checkPreview(browser,{width:390,height:820,reduced:true,touch:true});
    await checkPreview(browser,{width:320,height:690,reduced:false,touch:true});
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
