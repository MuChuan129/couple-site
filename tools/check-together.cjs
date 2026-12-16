'use strict';

// Start the project on localhost:3010 and run node tools/check-together.cjs.
// Only public application assets reach the server. All API calls use synthetic data.
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const { chromium } = require('playwright');
const createTogether = require('../together');

const origin = 'http://localhost:3010';
const assets = new Set(['/', '/motion.js', '/space.css', '/together.js', '/lake.svg']);

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT, display_name TEXT, active INTEGER, gender TEXT);
    INSERT INTO users VALUES ('a','alice','小雨',1,'female'),('b','bob','阿秋',1,'male');`);
  const call = createTogether(db, change => {
    db.exec('BEGIN');
    try { change(); db.exec('COMMIT'); }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  });
  const act = (user, action, fields = {}) => call(user, {pair:call(user).pair, action, ...fields});
  act('a','invite',{username:'bob'});
  act('b','accept',{username:'alice'});
  act('a','sign',{sign:0});
  act('b','sign',{sign:11});
  act('a','place',{city:'大理',visited:'2024-02-04',note:'洱海'});
  act('b','place',{city:'成都',visited:'2024-02-05',note:'春熙路'});
  act('a','place',{city:'大理',visited:'2024-02-06',note:'古城'});
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
  act('a','period',{start:today,end:today,note:'模拟记录'});
  return {db,call,act,today};
}

async function check(browser, width) {
  const mobile = width < 500;
  const page = await browser.newPage({
    viewport:{width,height:mobile ? 800 : 900}, isMobile:mobile, hasTouch:mobile,
    reducedMotion:mobile ? 'reduce' : 'no-preference', timezoneId:'Asia/Shanghai',
    serviceWorkers:'block'
  });
  page.setDefaultTimeout(5000);
  const {db,call,act,today} = fixture();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (url.origin === origin) {
      if (req.method() === 'GET' && assets.has(path)) return route.continue();
      if (path === '/api/state') return route.fulfill({json:{settings:{},photos:[],anniversaries:[]}});
      if (path === '/api/me') return route.fulfill({json:{id:'a',role:'member',username:'alice',displayName:'小雨',gender:'female'}});
      if (path === '/api/danmaku') return route.fulfill({json:{paired:true,scope:'synthetic',messages:[]}});
      if (path === '/api/together') {
        const fields = req.method()==='POST' ? req.postDataJSON() : undefined;
        try {
          return route.fulfill({json:call('a',fields,url.searchParams.get('view'))});
        } catch (error) {
          errors.push(error.message);
          return route.fulfill({status:error.status || 500,json:{error:error.message}});
        }
      }
      if (path === '/favicon.ico') return route.fulfill({status:204});
    }
    errors.push('Unexpected request: '+path);
    return route.abort();
  });
  const body = page.locator('#dailyBody');
  const dialog = page.locator('#dailyDialog');
  const open = async (tool, selector) => {
    await page.locator('[data-tool="'+tool+'"]').click();
    await body.locator(selector).first().waitFor();
    assert.ok(await dialog.evaluate(d=>d.scrollWidth <= d.clientWidth+1),tool+' overflows dialog');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),tool+' overflows page');
  };
  const close = async () => {
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(()=>!document.querySelector('#dailyBody').childElementCount);
  };
  try {
    const response = await page.goto(origin+'/');
    assert.equal(response.status(),200);
    await page.locator('#signHint').filter({hasText:/白羊座/}).waitFor();
    await open('period','.tool-calendar');
    const note = body.locator('form[data-action=period] [name=note]');
    const current = body.locator('time[aria-current=date]');
    assert.equal(await current.getAttribute('datetime'),today);
    assert.match(await current.getAttribute('class'),/recorded/);
    await note.fill('未提交的测试备注');
    const title = body.locator('#cycleMonthTitle');
    const initial = await title.textContent();
    await body.locator('[data-action=cycleMonth][data-value="-1"]').click();
    assert.notEqual(await title.textContent(),initial);
    assert.equal(await note.inputValue(),'未提交的测试备注','previous month cleared note');
    await body.locator('[data-action=cycleMonth][data-value="1"]').click();
    assert.equal(await title.textContent(),initial);
    assert.equal(await note.inputValue(),'未提交的测试备注','return to today cleared note');
    assert.equal(call('b',undefined,'period').shared,null);
    await close();
    console.log('PASS',width,'period: recorded day, navigation, unsaved note, private by default');

    await open('place','#placeSearch');
    const search = body.locator('#placeSearch'), rows = body.locator('[data-place-row]:visible');
    assert.equal(await rows.count(),3);
    await search.fill('大理');
    assert.equal(await rows.count(),2);
    await search.fill('春熙路');
    assert.equal(await rows.count(),1);
    assert.match(await rows.first().textContent(),/成都/);
    assert.equal(await rows.locator('[data-action=removePlace]').count(),0);
    await search.fill('不存在的地点');
    assert.equal(await rows.count(),0);
    assert.ok(await body.locator('#placeSearchStatus').isVisible());
    await search.clear();
    assert.equal(await rows.count(),3);
    await close();
    console.log('PASS',width,'travel: filter by city/note, empty, reset, ownership');

    await open('sign','.tool-scores');
    const table = body.locator('.tool-scores');
    const values = await table.locator('tbody tr').evaluateAll(rows =>
      rows.map(row=>Array.from(row.querySelectorAll('td'),c=>Number(c.textContent))));
    assert.equal(values.length,5);
    for (const col of [0,1]) {
      const scores = values.slice(1).map(row=>row[col]);
      assert.ok(scores.every(n=>n>=0 && n<=10));
      assert.equal(values[0][col],Math.round(scores.reduce((a,b)=>a+b,0)*2.5));
    }
    assert.match(await table.textContent(),/阿秋/);
    assert.match(await body.textContent(),/白羊座/);
    assert.match(await body.textContent(),/双鱼座/);
    await close();
    console.log('PASS',width,'signs: two sets of ratings and totals');

    await open('presence','[data-action=presence][data-value=on]');
    await body.locator('[data-action=presence][data-value=on]').click();
    await body.locator('[data-action=presence][data-value=off]').waitFor();
    assert.equal(call('a',undefined,'presence').presence,null);
    assert.equal(await body.locator('.tool-day-group').count(),0);
    await close();
    act('b','presence',{on:true});
    const add = db.prepare('INSERT INTO visits(pair,owner,started,seen) VALUES(?,?,?,?)');
    for(const hours of [0,24,48]) {
      const stamp = Date.now()-hours*3600000;
      add.run(call('a').pair,'b',stamp,stamp);
    }
    await open('presence','.tool-day-group');
    const partner = body.locator('#history .line').filter({hasText:'阿秋'});
    assert.equal(await partner.locator('.tool-day-group').count(),3);
    await body.locator('[data-action=presence][data-value=off]').click();
    await page.locator('#siteConfirmAccept').click();
    await body.locator('[data-action=presence][data-value=on]').waitFor();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM visits').get().n,0);
    assert.equal(await body.locator('.tool-day-group').count(),0);
    await close();
    console.log('PASS',width,'presence: one-sided consent hides, mutual groups, revocation clears');
    assert.deepEqual(errors,[]);
  } finally {
    await page.close();
    db.close();
  }
}

async function main() {
  const browser = await chromium.launch(fs.existsSync(chromium.executablePath()) ? {} : {channel:'chrome'});
  try {
    for (const width of [1280,390]) await check(browser,width);
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
