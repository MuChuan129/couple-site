'use strict';

// Exercise the actual login markup with simulated media and API responses only.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const root = path.join(__dirname, '..', 'public');
const assets = new Map([['/', 'index.html'], ['/space.css', 'space.css'], ['/motion.js', 'motion.js'],
  ['/together.js', 'together.js'], ['/lake.svg', 'lake.svg']]);
const files = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml'
};

async function check(browser, name, width, custom, noStyles = false) {
  const mobile = width < 500;
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 740 : 850 },
    isMobile: mobile, hasTouch: mobile, reducedMotion: mobile ? 'reduce' : 'no-preference',
  });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let submissions = 0;
  await page.route('**/*', route => {
    const {pathname} = new URL(route.request().url());
    if (pathname === '/api/login') {
      submissions++;
      return route.fulfill({status:401, json:{error:'测试提示'}});
    }
    if (noStyles && pathname === '/space.css') return route.fulfill({status:401, json:{}});
    const file = custom && pathname === '/api/login-background' ? 'lake.svg' : assets.get(pathname);
    if (!file) return route.fulfill({status:404, json:{}});
    return route.fulfill({path:path.join(root, file), contentType:files[path.extname(file)]});
  });
  await page.goto('http://localhost/');
  if (custom) await page.waitForSelector('#loginBackground img');
  const eye = page.locator('#togglePassword');
  const input = page.locator('#password');
  const bounds = async () => {
    const [box, icon, action, user] = await Promise.all([
      input.boundingBox(), eye.locator('svg').boundingBox(), eye.boundingBox(),
      page.locator('#username').boundingBox(),
    ]);
    assert.equal(box.width,user.width);
    assert.equal(box.height,user.height);
    assert.ok(action.width>=44 && action.height>=44);
    assert.ok(action.x+action.width<=box.x+box.width && action.y>=box.y &&
      action.y+action.height<=box.y+box.height);
    assert.ok(Math.abs(box.y+box.height/2-icon.y-icon.height/2)<0.6);
    assert.ok(Math.abs(box.x+box.width-icon.x-icon.width/2-24)<1);
    assert.equal(await eye.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
    assert.ok(await input.evaluate(el=>parseFloat(getComputedStyle(el).paddingRight)>=44));
    return box;
  };
  assert.equal(await input.getAttribute('type'),'password');
  const first = await bounds();
  await input.fill(randomUUID().repeat(2));
  await input.evaluate(el=>el.setSelectionRange(3,7));
  if (mobile) await eye.tap();
  else await eye.click();
  assert.equal(await input.getAttribute('type'),'text');
  assert.equal(await eye.getAttribute('aria-label'),'隐藏暗号');
  assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd]),[3,7]);
  assert.deepEqual(await bounds(),first);
  if (!mobile) assert.ok(await input.evaluate(el=>el===document.activeElement));
  await eye.focus();
  await page.keyboard.press('Space');
  assert.equal(await input.getAttribute('type'),'password');
  await page.keyboard.press('Enter');
  assert.equal(await input.getAttribute('type'),'text');
  await eye.evaluate(el=>{for(let i=0;i<10;i++)el.click()});
  assert.equal(submissions,0);
  assert.deepEqual(await bounds(),first);
  await input.press('Enter');
  await page.waitForSelector('#loginError:not(:empty)');
  assert.equal(submissions,1);
  assert.equal(await input.getAttribute('type'),'password');
  assert.equal(await eye.getAttribute('aria-label'),'显示暗号');
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS',name);
}

async function main(){
  const browser = await chromium.launch(fs.existsSync(chromium.executablePath()) ? {} : {channel:'chrome'});
  try {
    await check(browser,'light desktop',1280,false);
    await check(browser,'custom desktop',1280,true);
    await check(browser,'light mobile',320,false);
    await check(browser,'custom mobile',390,true);
    await check(browser,'stylesheet unavailable',390,true,true);
  } finally { await browser.close() }
}
main().catch(error=>{console.error(error);process.exitCode=1});
