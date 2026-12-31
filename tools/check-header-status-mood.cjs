'use strict';

// Real header entry with entirely synthetic identities, snapshots and network responses.
// Run: node tools/check-header-status-mood.cjs [--width=820|--tablet|--screenshot-regression|--screenshot-width=764]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '../public');
const origin = 'http://localhost:3010';
const assets = new Set(['/', '/space.css', '/motion.js', '/together.js', '/lake.svg',
  '/album-glass.js', '/pair-page.js', '/personal-space.css', '/personal-space.js', '/arcade.js',
  '/arcade-engine.js', '/arcade-sprites.js', '/mobile-games.js', '/couple-wheel.js',
  '/glass-extra-controls.js', '/glass-runtime.js', '/glass-sheet-presentation.js']);
const widths = [320, 344, 390, 740, 741, 768, 820, 834, 1000, 1001, 1024, 1100, 1101, 1180, 1194, 1280];
const tablet = new Map([[740,1024],[741,1024],[768,1024],[820,1180],[834,1194],[1000,768],[1001,768],[1024,768],[1100,820],[1101,820],[1180,820],[1194,834]]);


const screenCases = [
  [509,284,3], [611,341,2.5], [764,426,2], [1019,568,1.5], [1024,571,1.5],
  [1180,658,1.3], [1280,714,1.2], [1528,852,1],
].map(([width,height,dpr]) => ({width,height,dpr}));
// A synthetic UA changes browser-visible mobile hints only; this is still Chromium, not a WeChat/X5 device.
const wechatTestUA = "Mozilla/5.0 (Linux; Android 14; Synthetic test device) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.55";

async function checkScreenViewport(page, width, height, dpr) {
  await page.waitForFunction(({width,height}) => window.innerWidth === width && window.innerHeight === height &&
    window.visualViewport && Math.abs(visualViewport.width-width) <= 1 &&
    Math.abs(visualViewport.height-height) <= 1, {width,height});
  const actual = await page.evaluate(() => ({width:innerWidth,height:innerHeight,
    visualWidth:visualViewport.width,visualHeight:visualViewport.height,dpr:devicePixelRatio,syntheticUA:/Android.*MicroMessenger/.test(navigator.userAgent),
    landscape:matchMedia('(orientation:landscape)').matches}));
  assert.ok(actual.syntheticUA && Math.abs(actual.dpr-dpr) < .01 && actual.landscape === (width>height),
    'CSS viewport, not screenshot pixels or UA, drives layout: '+JSON.stringify(actual));
}

async function checkClosedHeader(page, label, expectSingle) {
  const geometry = await page.evaluate(() => {
    const $ = s => document.querySelector(s), rect = n => n.getBoundingClientRect().toJSON();
    const triggerNodes = [...document.querySelectorAll('#spaceSession .space-session-trigger')]
      .filter(n=>n.getClientRects().length && getComputedStyle(n).visibility==='visible');
    const links = [...document.querySelectorAll('#spaceHeader .space-nav a')].map(rect);
    const targetRects = [rect($('#accountIdentityToggle')),rect($('#spacePairBond')),rect($('#partnerIdentity')), ...links,
      ...triggerNodes.map(rect)];
    const union = boxes => ({left:Math.min(...boxes.map(r=>r.left)),right:Math.max(...boxes.map(r=>r.right)),
      top:Math.min(...boxes.map(r=>r.top)),bottom:Math.max(...boxes.map(r=>r.bottom))});
    const people = union(targetRects.slice(0,3)), nav = union(links), menu = triggerNodes[0] ? rect(triggerNodes[0]) : null;
    const cy = r => (r.top+r.bottom)/2, sameRow = (a,b) => Math.abs(cy(a)-cy(b)) <= 12;
    const overlaps = (a,b) => Math.min(a.right,b.right)-Math.max(a.left,b.left)>.75 &&
      Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.75;
    const bounds = r=>r.left>=-.75 && r.top>=-.75 && r.right<=innerWidth+.75 && r.bottom<=innerHeight+.75 &&
      r.width>0 && r.height>0;
    const hit = n=>{const r=rect(n);return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));};
    const navRow = union(menu && sameRow(menu,nav) ? [nav,menu] : [nav]);
    const peopleRow = union(menu && sameRow(menu,people) && !sameRow(nav,people) ? [people,menu] : [people]);
    const balanced = row=>Math.abs((row.left+row.right)/2-innerWidth/2) <= Math.max(24,innerWidth*.12);
    const singleRow = Boolean(menu && sameRow(people,nav) && sameRow(menu,nav));
    const headerHeight=rect($('#spaceHeader')).height;
    const scrollMargins=Object.fromEntries(['#overview','#daily'].map(s=>[s,parseFloat(getComputedStyle($(s)).scrollMarginTop)]));
    return {width:innerWidth,height:innerHeight,triggerCount:triggerNodes.length,menu,
      people,nav,links,targets:targetRects,
      peopleWidth:people.right-people.left,navWidth:nav.right-nav.left,menuWidth:menu?.width??0,
      singleRow,headerHeight,scrollMargins,balanced:singleRow || balanced(navRow)&&balanced(peopleRow),
      inside:targetRects.every(bounds), noOverlap:targetRects.every((a,i)=>targetRects.slice(i+1).every(b=>!overlaps(a,b))),
      hits:triggerNodes.length===1 && hit(triggerNodes[0]) && [...document.querySelectorAll('#spaceHeader .space-nav a')].every(hit),
      overflow:document.documentElement.scrollWidth-innerWidth};
  });
  assert.equal(geometry.triggerCount,1,label+' must expose exactly one menu trigger '+JSON.stringify(geometry));
  assert.ok(geometry.menu.width>=43.5 && geometry.menu.height>=43.5,label+' menu hit area '+JSON.stringify(geometry));
  if (expectSingle!==null) assert.equal(geometry.singleRow,expectSingle,label+' landscape row layout '+JSON.stringify(geometry));
  assert.ok(geometry.inside && geometry.noOverlap && geometry.hits && geometry.overflow<=1 && geometry.balanced,
    label+' closed header must be centered, reachable, unclipped and non-overlapping '+JSON.stringify(geometry));
  for(const [selector,margin] of Object.entries(geometry.scrollMargins)){
    assert.ok(Number.isFinite(margin)&&margin>=geometry.headerHeight-2,label+' '+selector+' anchor must not hide under sticky header '+JSON.stringify({margin,headerHeight:geometry.headerHeight}));
    if(geometry.singleRow)assert.ok(margin<=geometry.headerHeight+32,label+' '+selector+' must not retain an obsolete double-row scroll gap');
  }
  console.log('PASS header geometry',label,JSON.stringify({people:geometry.people,nav:geometry.nav,menu:geometry.menu,
    singleRow:geometry.singleRow,peopleWidth:geometry.peopleWidth,navWidth:geometry.navWidth,menuWidth:geometry.menuWidth,
    headerHeight:geometry.headerHeight,scrollMargins:geometry.scrollMargins}));
  return geometry;
}

const liveTrigger = page=>page.locator('#spaceSession .space-session-trigger:visible');
const liveMenuSelector = '.space-session-menu[data-session-guard][data-open], #spaceSession details[open] .space-session-menu';
const openMenu = page=>page.locator(liveMenuSelector);
async function checkMenuRows(page, label) {
  await page.waitForFunction(selector => {
    const panel=document.querySelector(selector);
    if(!panel)return false;
    const list=panel.querySelector('[data-glass-list]');
    if(list&&(!panel.matches('[data-session-rows-ready],[data-glass-off]')||Number(getComputedStyle(list).opacity)<.95))return false;
    const rows=[...panel.querySelectorAll('[role=menuitem],#shareSiteUrl,#logout')].filter(n=>n.getClientRects().length);
    if(rows.length!==2)return false;
    return rows.every(n=>{const r=n.getBoundingClientRect();return r.width>0&&r.height>0&&
      n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
  }, liveMenuSelector,{timeout:12000});
  const geometry=await page.evaluate(selector=>{
    const panel=document.querySelector(selector),p=panel.getBoundingClientRect().toJSON();
    const rows=[...panel.querySelectorAll('[role=menuitem],#shareSiteUrl,#logout')].filter(n=>n.getClientRects().length)
      .map(n=>({text:n.textContent.trim(),rect:n.getBoundingClientRect().toJSON()}));
    const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>.75 &&
      Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.75;
    return {panel:p,rows,width:innerWidth,height:innerHeight,noOverlap:rows.every(({rect:a},i)=>
      rows.slice(i+1).every(({rect:b})=>!overlap(a,b)))};
  },liveMenuSelector);
  assert.deepEqual(geometry.rows.map(row=>row.text).sort(),['分享网址','退出'].sort(),label+' session actions');
  const bounds=r=>r.left>=-1&&r.top>=-1&&r.right<=geometry.width+1&&r.bottom<=geometry.height+1;
  assert.ok(bounds(geometry.panel)&&geometry.noOverlap&&geometry.rows.every(row=>bounds(row.rect)&&row.rect.height>=39),
    label+' open popup must remain inside CSS viewport with separately hittable rows '+JSON.stringify(geometry));
}
async function expectClosedMenu(page) {
  await page.waitForFunction(selector=>!document.querySelector(selector),liveMenuSelector);
  await liveTrigger(page).waitFor({state:'visible'});
  // Closing must not leave focus on a now-invisible menu row.
  assert.equal(await page.evaluate(()=>Boolean(document.activeElement?.closest('.space-session-menu') &&
    !document.activeElement.getClientRects().length)),false);
}
async function touchOpenCloseMenu(page, label) {
  const trigger=liveTrigger(page);await trigger.tap();
  await checkMenuRows(page,label+' touch');
  // Choose a genuinely neutral point away from the popup/trigger. Never activate share/logout.
  const outside=await page.evaluate(selector=>{
    const panel=document.querySelector(selector),box=panel.getBoundingClientRect();
    const activeSelector='a,button,summary,input,select,textarea,[role=menuitem],#spaceSession,.space-session-menu';
    const neutral=(x,y)=>{const el=document.elementFromPoint(x,y);return Boolean(el&&
      !(x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom)&&!el.closest(activeSelector));};
    for(const y of [Math.floor(innerHeight*.7),Math.floor(innerHeight*.5),Math.floor(innerHeight*.9),18])for(const x of [Math.floor(innerWidth/2),18,innerWidth-18,Math.floor(innerWidth*.25),Math.floor(innerWidth*.75)]){
      // Keep the touch contact well clear of menu edges and interactive targets, including Chromium's hit adjustment.
      if([[0,0],[-12,0],[12,0],[0,-12],[0,12]].every(([dx,dy])=>neutral(x+dx,y+dy)))return {x,y};
    }
    return null;
  },liveMenuSelector);
  assert.ok(outside,label+' safe neutral outside point');
  await page.evaluate(()=>{window.__sessionOutsidePointer=null;document.addEventListener('pointerdown',event=>{
    window.__sessionOutsidePointer={type:event.pointerType,tag:event.target.tagName,id:event.target.id,
      neutral:!event.target.closest('a,button,summary,input,select,textarea,[role=menuitem],#spaceSession,.space-session-menu')};
  },{capture:true,once:true});});
  await page.touchscreen.tap(outside.x,outside.y);
  const hit=await page.evaluate(()=>window.__sessionOutsidePointer);
  assert.ok(hit?.type==='touch'&&hit.neutral,label+' outside tap reaches an actual neutral target '+JSON.stringify({outside,hit}));
  await expectClosedMenu(page);
}
async function keyboardOpenMenu(page,label){
  const trigger=liveTrigger(page);
  await trigger.focus();assert.equal(await trigger.evaluate(n=>n===document.activeElement),true);
  await trigger.press('Enter');await checkMenuRows(page,label+' keyboard');
  const hasRowFocus=()=>page.evaluate(selector=>{
    const p=document.querySelector(selector),a=document.activeElement;
    return Boolean(p?.contains(a)&&a.closest('[role=menuitem],#shareSiteUrl,#logout'));
  },liveMenuSelector);
  if(!await hasRowFocus()){
    if(await page.locator('#spaceSession details[open]').count())await page.keyboard.press('Tab');
    else await page.keyboard.press('ArrowDown');
  }
  assert.equal(await hasRowFocus(),true,label+' keyboard reaches a real menu row');
}
async function escapeMenu(page,label){
  await page.keyboard.press('Escape');await expectClosedMenu(page);
  assert.equal(await liveTrigger(page).evaluate(n=>n===document.activeElement),true,label+' Escape restores trigger focus');
}
async function checkScreenRegression(page, cfg, fixtureCheck) {
  const {width,height,dpr}=cfg,label=width+'×'+height+' CSS DPR '+dpr;
  const assertLayout=async(w,h,single)=>{
    await checkScreenViewport(page,w,h,dpr);await fixtureCheck();
    return checkClosedHeader(page,w+'×'+h+' CSS DPR '+dpr,single);
  };
  await page.locator('#spaceSession .space-session-official:not([hidden]) .space-session-trigger').waitFor({state:'visible',timeout:20000});
  await assertLayout(width,height,width>=760);
  await touchOpenCloseMenu(page,label);
  await keyboardOpenMenu(page,label);

  // Rotate with the menu actively focused. It may reposition or close; it may not leave focus lost.
  await page.setViewportSize({width:height,height:width});
  await checkScreenViewport(page,height,width,dpr);
  if(await openMenu(page).count()){
    await checkMenuRows(page,label+' rotated with menu open');
    const focused=await openMenu(page).evaluate(n=>n.contains(document.activeElement));
    assert.equal(focused,true,label+' rotation retains active menu focus');
    await escapeMenu(page,label+' rotated');
  }else{
    await expectClosedMenu(page);
    assert.equal(await liveTrigger(page).evaluate(n=>n===document.activeElement),true,label+' rotation closes safely with trigger focus');
  }
  await assertLayout(height,width,null);
  await touchOpenCloseMenu(page,label+' portrait');
  await keyboardOpenMenu(page,label+' portrait');
  await escapeMenu(page,label+' portrait');
  await page.setViewportSize({width,height});
  const stable=await assertLayout(width,height,width>=760);
  assert.equal(await liveTrigger(page).evaluate(n=>n===document.activeElement),true,label+' orientation round-trip preserves focus');
  if(width===764){
    // Exercise the real native fallback after a system preference change, never its hidden duplicate.
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.locator('#spaceSession .space-session-native:not([hidden]) .space-session-trigger').waitFor({state:'visible'});
    assert.equal(await liveTrigger(page).evaluate(n=>n===document.activeElement),true,label+' native replacement keeps keyboard focus');
    await assertLayout(width,height,true);
    await touchOpenCloseMenu(page,label+' reduced fallback');
    await keyboardOpenMenu(page,label+' reduced fallback');await escapeMenu(page,label+' reduced fallback');
    await page.locator('#profileEntry').focus();await page.emulateMedia({reducedMotion:'no-preference'});
    await page.locator('#spaceSession .space-session-official:not([hidden]) .space-session-trigger').waitFor({state:'visible',timeout:20000});
    console.log('PASS reduced-motion native session fallback touch/focus',label);
  }
  console.log('PASS CSS viewport orientation, menu touch/focus',label);
  return stable;
}

async function exercise(browser, width, screen = null) {
  const mobile = Boolean(screen) || width < 641 || tablet.has(width);
  const reduced = !screen && (width === 320 || width === 768);
  const context = await browser.newContext({ viewport: { width, height: screen?.height || tablet.get(width) || 800 }, isMobile: mobile,
    hasTouch: mobile, reducedMotion: reduced ? 'reduce' : 'no-preference', deviceScaleFactor: screen?.dpr ?? (mobile ? 2 : 1),
    ...(screen?{userAgent:wechatTestUA}:{}), serviceWorkers: 'block' });
  const member = { id: 'qa-header-a', username: 'header-a', displayName: '小云朵', name: '小云朵',
    gender: 'female', role: 'user', active: true, pageContext: 'a'.repeat(43),
    pairAccess: { paired: true, kind: 'legacy', pairId: 'qa-pair-ab' } };
  const partner = { id: 'qa-header-b', name: '小星星', username: 'header-b', gender: 'male', active: true };
  const privateMood = { value: 'happy', sharing: false, expiresAt: Date.now() + 3600000 };
  const sharedMood = { value: 'calm', expiresAt: Date.now() + 3600000 };
  let pair = 'qa-pair-ab', peer = partner, mutual = true, online = true, mood = sharedMood, pulses = 0;
  let fail = false, unapproved = [], errors = [];
  const state = () => ({ me: member, pair, partner: peer, pairEligibility: pair ? 'active' : 'unpaired',
    incoming: [], outgoing: null, canPair: true, enabled: mutual, otherEnabled: mutual, mutual,
    activityMutual: false, periodAccess: 'setup', partnerOnline: online,
    partnerMood: mood, mood: privateMood, moodNow: Date.now() });

  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, method = req.method();
    if (url.origin === origin) {
      if (method === 'HEAD' && p === '/__layout-preview') return route.fulfill({ status: 404 });
      if (method === 'GET' && assets.has(p)) return route.fulfill({ path: path.join(root, p === '/' ? 'index.html' : p.slice(1)) });
      if (method === 'GET' && ['/api/me', '/api/profile'].includes(p)) return route.fulfill({ json: member });
      if (method === 'GET' && p === '/api/state') return route.fulfill({ json: { settings: {}, photos: [], anniversaries: [] } });
      if (method === 'GET' && ['/api/register/available', '/api/password-reset/available', '/api/wechat-web-login/available', '/api/arcade/state'].includes(p))
        return route.fulfill({ json: { enabled: false } });
      if (method === 'GET' && p === '/api/danmaku') return route.fulfill({ json: { paired: false, messages: [], serverNow: Date.now() } });
      if (p === '/api/together' && ['GET', 'POST'].includes(method)) {
        if (method === 'POST') {
          const body = req.postDataJSON();
          assert.equal(body.action, 'pulse');
          assert.equal(body.expectedUserId, member.id);
          assert.equal(body.pair, pair);
          assert.equal(body.activity, undefined);
          pulses++;
        }
        return route.fulfill(fail ? { status: 503, json: { error: 'synthetic network failure' } } : { json: state() });
      }
      if (method === 'GET' && p === '/favicon.ico') return route.fulfill({ status: 204, body: '' });
    }
    unapproved.push(method + ' ' + url.origin + p);
    return route.abort();
  });
  await context.routeWebSocket('**/*', socket => { unapproved.push('websocket'); return socket.close(); });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror', error => errors.push(error.message));

  // This is a refresh event, not a fabricated couple:header-state: exercise the actual GET/pulse flow.
  const refresh = () => page.evaluate(expected => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { document.removeEventListener('couple:header-state', listener); reject(Error('refresh timeout')); }, 7000);
    function listener(event) {
      if (event.detail.presenceConnection !== expected) return;
      clearTimeout(timer); document.removeEventListener('couple:header-state', listener); resolve();
    }
    document.addEventListener('couple:header-state', listener);
    window.dispatchEvent(new Event('online'));
  }), fail ? 'disconnected' : 'ok');
  const check = async (name, presence, moodLabel, ownPresence = '当前在线', longNames = false) => {
    await page.waitForFunction(({name, presence, moodLabel, ownPresence}) => {
      const peer = document.querySelector('#partnerIdentity'), status = document.querySelector('#accountPeerOnline');
      const badge = document.querySelector('#partnerMoodBadge');
      return peer.hidden === !name && document.querySelector('#accountPeerName').textContent === (name || '') &&
        status.hidden === !presence && document.querySelector('#accountPeerOnlineText').textContent === (presence || '') &&
        badge.hidden === !moodLabel && badge.dataset.moodLabel === moodLabel &&
        document.querySelector('#accountOnlineText').textContent === ownPresence;
    }, {name, presence, moodLabel, ownPresence});
    if (!name) return;

    const geometry = await page.evaluate(() => {
      const $ = (s) => document.querySelector(s), rect = (e) => e.getBoundingClientRect();
      const self = $('#selfMoodBadge'), peer = $('#partnerMoodBadge'), header = rect($('#spaceHeader'));
      const card = rect($('#accountIdentityToggle')), partner = rect($('#partnerIdentity'));
      const fit = n => !n.getClientRects().length ||
        (n.scrollWidth <= n.clientWidth + 1 && rect(n).width > 0);
      const badge = (b, avatar) => {
        const r = rect(b), a = rect(avatar);
        return b.hidden || (r.width >= 53 && r.height === 17 && r.left >= -.5 && r.right <= innerWidth + .5 &&
          r.top >= header.top - .5 && r.bottom <= a.top - 1 &&
          Math.abs((r.left + r.right - a.left - a.right) / 2) <= .75);
      };
      const overlap = (a,b) => Math.min(a.right,b.right)-Math.max(a.left,b.left)>.75 &&
        Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.75;
      const bond = rect($('#spacePairBond')), nav = rect($('#spaceHeader .space-nav')), menu = rect($('#spaceSession'));
      const buttons = [...document.querySelectorAll('#spaceHeader .space-nav a')].map(rect);
      const selfGender = rect($('#accountGender')), peerGender = rect($('#accountPeerGender'));
      const genderFits = (g,owner) => g.width > 0 && g.height > 0 && g.left >= owner.left - .5 && g.right <= owner.right + .5;
      const visibleName = (n, owner) => {
        const r = rect(n), style = getComputedStyle(n);
        return r.width >= parseFloat(style.fontSize)-.75 && r.height > 0 && style.visibility === 'visible' &&
          r.left >= owner.left - .5 && r.right <= owner.right + .5;
      };
      return { selfStatus: fit($('#accountOnlineText')), peerStatus: fit($('#accountPeerOnlineText')),
        selfGender: genderFits(selfGender,card), peerGender: genderFits(peerGender,partner),
        selfVisible: visibleName($('#accountNickname'),card), peerVisible: visibleName($('#accountPeerName'),partner),
        namesSeparate: !overlap(rect($('#accountNickname')),selfGender) && !overlap(rect($('#accountPeerName')),peerGender),
        heartbeat: bond.width >= 14 && bond.height > 0 && card.right <= bond.left + .75 && bond.right <= partner.left + .75,
        nav: nav.left >= -.5 && nav.right <= innerWidth + .5 && buttons.every((a,i)=>a.width>0 && a.height>0 &&
          a.left>=nav.left-.75 && a.right<=nav.right+.75 &&
          buttons.slice(i+1).every(b=>!overlap(a,b))) && ![card,partner,bond,menu].some(r=>overlap(r,nav)),
        boxes: {card:card.toJSON(),partner:partner.toJSON(),bond:bond.toJSON(),nav:nav.toJSON(),menu:menu.toJSON()},
        selfName: fit($('#accountNickname')), peerName: fit($('#accountPeerName')),
        widths: Object.fromEntries(['#accountOnlineText','#accountNickname','#accountPeerOnlineText','#accountPeerName'].map(id=>[id,[$(id).clientWidth,$(id).scrollWidth]])),
        selfBadge: badge(self, $('.self-avatar-frame')), peerBadge: badge(peer, $('.peer-avatar-frame')),
        noOverlap: card.right <= partner.left + .5,
        noOverflow: document.documentElement.scrollWidth === innerWidth,
        peerPointer: getComputedStyle(peer).pointerEvents, aria: $('#partnerIdentity').getAttribute('aria-label'),
        selfAria: $('#profileEntry').getAttribute('aria-label') };
    });
    for (const k of ['selfStatus', 'peerStatus', 'selfGender', 'peerGender', 'selfVisible', 'peerVisible', 'namesSeparate', 'selfBadge', 'peerBadge', 'heartbeat', 'nav', 'noOverlap', 'noOverflow',
      ...(longNames ? [] : ['selfName', 'peerName'])])
      assert.equal(geometry[k], true, width + ' ' + k + ' ' + JSON.stringify(geometry));
    if (longNames) {
      assert.ok(geometry.aria.includes(name), 'full partner nickname preserved for accessibility');
      const longText = await page.locator('#accountPeerName').getAttribute('title');
      assert.equal(longText, name);
    }
    assert.ok(geometry.selfAria.includes(member.displayName));
    if (moodLabel) assert.equal(geometry.peerPointer, 'none');
    assert.equal(geometry.aria.includes('心情：'), Boolean(moodLabel));
    assert.equal(geometry.aria.includes('当前在线') || geometry.aria.includes('当前不在线'), Boolean(presence));
  };

  try {
    await page.goto(origin + '/#overview', { waitUntil: 'domcontentloaded' });
    await check(partner.name, '当前在线', '悠哉哉');
    await page.waitForFunction(() => document.querySelector('#selfMoodBadge').dataset.moodLabel === '元气满满');
    // Badge and avatar retain independent keyboard targets.
    for (const selector of ['#accountMoodTrigger', '#profileEntry', '#partnerIdentity']) {
      const target = page.locator(selector);
      await target.focus();
      assert.equal(await target.evaluate(el => document.activeElement === el), true);
    }
    for (let i = 0; i < 25 && !pulses; i++) await page.waitForTimeout(100);
    assert.ok(pulses >= 1, 'the live presence pulse was intercepted');
    const screenBaseline=screen ? await checkScreenRegression(page,screen,()=>check(partner.name,'当前在线','悠哉哉')) : null;
    const stableHeader=async stateLabel=>{
      if(!screenBaseline)return;
      const current=await checkClosedHeader(page,screen.width+'×'+screen.height+' CSS / '+stateLabel,screen.width>=760);
      for(const group of ['nav','menu'])for(const edge of ['left','top'])assert.ok(Math.abs(current[group][edge]-screenBaseline[group][edge])<=1.5,
        stateLabel+' should not shift '+group+' '+edge+' when the same pair status changes');
    };

    online = false; await refresh();
    await check(partner.name, '当前不在线', '悠哉哉'); await stableHeader('partner offline');
    // Even if a stale boolean arrives while consent is false, never expose it.
    mutual = false; online = true; await refresh();
    await check(partner.name, '', '悠哉哉'); await stableHeader('presence consent withdrawn');
    mood = null; await refresh();
    await check(partner.name, '', '');
    mutual = true; online = null; await refresh();
    await check(partner.name, '', '');
    // A shared badge expires on-device even when no new snapshot arrives.
    mood = { value: 'calm', expiresAt: Date.now() + 2400 }; await refresh();
    await check(partner.name, '', '悠哉哉');
    await check(partner.name, '', '');

    online = true; mood = sharedMood; await refresh();
    await check(partner.name, '当前在线', '悠哉哉');
    fail = true; await refresh();
    await check(partner.name, '', '悠哉哉', '连接中断'); await stableHeader('disconnected');
    fail = false; await refresh();
    await check(partner.name, '当前在线', '悠哉哉');

    pair = 'qa-pair-ac'; peer = { id: 'qa-header-c', username: 'header-c', name: '新伙伴', gender: 'male', active: true };
    mutual = false; online = null; mood = null; await refresh();
    await check(peer.name, '', '');
    assert.doesNotMatch(await page.locator('#partnerIdentity').getAttribute('aria-label'), /小星星|悠哉哉|在线/);
    pair = null; peer = null; await refresh();
    await check('', '', '');
    assert.equal(await page.locator('#partnerIdentity').getAttribute('aria-label'), '轻触另一半');
    assert.equal(await page.locator('#partnerIdentity').getAttribute('title'), null);
    if (tablet.has(width)) {
      // Long names retain accessible originals without crowding the status, mood or nav.
      member.displayName = member.name = '很长很长的合成名字只用于安全省略测试';
      pair = 'qa-pair-ab'; peer = {...partner, name: '另一位长名字不会覆盖状态和心情'};
      mutual = true; online = false; mood = sharedMood;
      await page.reload({waitUntil:'domcontentloaded'});
      await check(peer.name, '当前不在线', '悠哉哉', '当前在线', true);
      mutual = false; online = true; await refresh();
      await check(peer.name, '', '悠哉哉', '当前在线', true);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(unapproved, []);
    assert.deepEqual(await context.cookies(), []);
    console.log('PASS synthetic header', width, reduced ? 'reduced motion' : 'normal motion',
      'presence permissions, online/offline/unknown, shared mood expiry/revoke, changed pair, focus and layout');
  } finally { await context.close(); }
}

(async () => {
  const width = process.argv.find(arg => arg.startsWith('--width='));
  const screenWidth = process.argv.find(arg=>arg.startsWith('--screenshot-width='));
  const screenOnly = screenWidth || process.argv.includes('--screenshot-regression');
  const cases = screenOnly ? [] : width ? [+width.split('=')[1]] : process.argv.includes('--tablet') ? [...tablet.keys()] : widths;
  const screens = screenWidth ? screenCases.filter(cfg=>cfg.width===+screenWidth.split('=')[1]) : (screenOnly||(!width&&!process.argv.includes('--tablet'))) ? screenCases : [];
  assert.ok(cases.every(w => widths.includes(w)) && (cases.length||screens.length));
  const browser = await chromium.launch(fs.existsSync(chromium.executablePath()) ? {headless:true} : {channel:'chrome',headless:true});
  try {
    for (const w of cases) await exercise(browser,w);
    const failures=[];
    for(const cfg of screens){try{await exercise(browser,cfg.width,cfg);}catch(err){
      console.error('FAIL CSS viewport',cfg.width,cfg.height,cfg.dpr,err.message);failures.push(err);
    }}
    if(failures.length)throw new AggregateError(failures,failures.length+' CSS viewport regression case(s) failed');
  }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
