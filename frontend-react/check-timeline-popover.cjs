'use strict';

// Exercises the real timeline UI in fresh browser contexts. Every read and
// write to the app API is fulfilled with synthetic data before it leaves Chrome.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { chromium } = require('playwright');

const preview = process.env.TIMELINE_QA_MODE === 'preview';
const origin = preview ? 'http://glass-preview.localhost:3012' : 'http://localhost:3010';
const prefix = preview ? '/classic-preview' : '';
const layoutMode = process.env.TIMELINE_QA_LAYOUT || 'all';
assert.ok(['all','native','official'].includes(layoutMode), 'Unknown timeline layout filter');
const view = process.env.TIMELINE_QA_VIEW || 'timeline';
assert.ok(!preview || /^[a-z-]+$/.test(view), 'Only a local fixture query label is allowed');
const entry = origin + prefix + '/' + (preview ? '?glass=' + view : '') + '#timeline';
const selectors = Object.freeze({
  trigger: '#timeline #addEvent', popup: '#eventPopover[data-glass-popup]', legacy: '#eventDialog',
  form: '#eventEditor', title: '#eventTitleNew', date: '#eventDateNew', note: '#eventNoteNew',
  error: '#eventError', cancel: '[data-event-popover-close]', submit: '#eventEditor [type="submit"]',
});
const publicFiles = new Set(['space.css','motion.js','together.js','lake.svg','album-glass.js','glass-extra-controls.js','glass-runtime.js','glass-sheet-presentation.js',
  'space-glass.js','space-nav-glass.css','timeline-popover.css','event-popover.css',
  'timeline-glass-popover.css','timeline-glass.css','login-action-style.css']);
const me = Object.freeze({
  id: 'fixture-anniversary-user', username: 'qa-anniversary', displayName: '合成测试',
  gender: 'female', role: 'member', active: true,
});
const data = Object.freeze({
  title: 'QA 合成纪念日 2027', date: '2027-04-29', note: '纯测试便笺',
});
const failure = '合成保存失败';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const digest = value => createHash('sha256').update(value).digest('hex').slice(0, 14);

function instrument() {
  const qa = window.__timelinePopoverQA = { gl: 0, glDraw: 0, panelDraw: 0, anchorDraw: 0, events: [], morph: 0 };
  const originalContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
    const ctx = Reflect.apply(originalContext, this, [kind, ...args]);
    if (ctx && kind === 'webgl2') qa.gl++;
    return ctx;
  };
  for (const ctor of [WebGLRenderingContext, WebGL2RenderingContext]) {
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced']) {
      if (!Object.hasOwn(ctor.prototype, name)) continue;
      const original = ctor.prototype[name];
      ctor.prototype[name] = function (...args) {
        qa.glDraw++;
        return Reflect.apply(original, this, args);
      };
    }
  }
  const originalDraw = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (...args) {
    if (this.canvas.closest?.('#eventPopover,#eventDialog,[data-event-popover-root]')) qa.panelDraw++;
    else if (this.canvas.closest?.('#addEvent,[data-glass-anchor]:has(#addEvent)')) qa.anchorDraw++;
    return Reflect.apply(originalDraw, this, args);
  };
  for (const name of ['pointerdown', 'click', 'keydown', 'focusin']) {
    document.addEventListener(name, event => {
      const element = event.target instanceof Element ? event.target : null;
      const relevant = element?.closest('#addEvent,#eventPopover,#eventDialog,#eventEditor');
      if (!relevant || qa.events.length >= 400) return;
      qa.events.push([name, element.id, event.pointerType || null, event.key || null, event.isTrusted, event.detail || 0]);
    }, true);
  }
  new MutationObserver(records => {
    for (const record of records) {
      if (record.target.matches?.('#eventPopover,[data-glass-anchor],[data-event-popover-trigger]') &&
          record.attributeName === 'data-glass-morphing') qa.morph++;
    }
  }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-glass-morphing'] });
}

async function setup(browser, cfg) {
  const touch = cfg.width < 600;
  const context = await browser.newContext({
    viewport: { width: cfg.width, height: cfg.height }, deviceScaleFactor: 1,
    isMobile: touch, hasTouch: touch, serviceWorkers: 'block',
    reducedMotion: cfg.reduce ? 'reduce' : 'no-preference',
    forcedColors: cfg.forced ? 'active' : 'none',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  const denied = [], errors = [], posts = [], requests = [], badAssets = [];
  const records = Array.from({ length: 8 }, (_, i) => ({
    id: 'fixture-timeline-' + i, title: '合成条目 ' + i,
    date: '2026-0' + (i + 1) + '-15', note: '不含真实资料',
  }));
  const firstPending = { arrive: null, release: null };
  firstPending.ready = new Promise(resolve => { firstPending.arrive = resolve; });
  firstPending.gate = new Promise(resolve => { firstPending.release = resolve; });
  await page.addInitScript(instrument);
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    const value = new URL(response.url());
    if (value.origin === origin && response.status() >= 400 && !value.pathname.includes('/api/')) {
      badAssets.push([value.pathname, response.status()]);
    }
  });
  if (typeof context.routeWebSocket === 'function') {
    await context.routeWebSocket('**/*', ws => {
      const u = new URL(ws.url()); denied.push(['WS', u.origin, u.pathname]); ws.close();
    });
  }
  await context.route('**/*', async route => {
    const request = route.request(), u = new URL(request.url()), method = request.method(), pathname = u.pathname;
    if (u.origin !== origin) { denied.push([method, u.origin, pathname]); return route.abort(); }
    const headers = await request.allHeaders();
    if (headers.cookie || headers.authorization) {
      denied.push(['unexpected credentials', pathname]); return route.abort();
    }
    requests.push([method, pathname]);
    const asset = preview && pathname.startsWith(prefix + '/assets/')
      ? pathname.slice((prefix + '/assets/').length)
      : !preview && pathname.startsWith('/') ? pathname.slice(1) : '';
    if (method === 'GET' && (pathname === prefix + '/' || publicFiles.has(asset))) return route.continue();
    if (method === 'GET' && pathname === '/favicon.ico') return route.fulfill({ status: 204, body: '' });
    if (!pathname.startsWith(prefix + '/api/')) {
      denied.push([method, u.origin, pathname]); return route.abort();
    }
    const api = pathname.slice((prefix + '/api').length);
    if (method === 'GET' && api === '/state') {
      return route.fulfill({ json: { settings: {}, photos: [], anniversaries: records.slice() } });
    }
    if (method === 'GET' && (api === '/me' || api === '/profile')) return route.fulfill({ json: me });
    if (method === 'GET' && api === '/together') {
      return route.fulfill({ json: { me, pair: null, partner: null, pairEligibility: 'unpaired', mutual: false } });
    }
    if (method === 'GET' && api === '/danmaku') {
      return route.fulfill({ json: { paired: false, scope: null, messages: [] } });
    }
    if (method === 'POST' && api === '/anniversaries') {
      const payload = request.postDataJSON();
      posts.push(payload);
      if (posts.length === 1) {
        firstPending.arrive();
        await firstPending.gate;
        return route.fulfill({ status: 400, json: { error: failure } });
      }
      if (posts.length === 2) {
        const item = { id: 'fixture-saved-event', ...payload };
        records.push(item);
        return route.fulfill({ status: 200, json: { ok: true, item } });
      }
      denied.push(['unexpected duplicate POST', pathname]);
      return route.fulfill({ status: 409, json: { error: 'QA 重复提交' } });
    }
    denied.push([method, pathname]);
    return route.abort();
  });
  return { context, page, touch, denied, errors, badAssets, posts, requests, firstPending };
}

async function visualFacts(page, selector) {
  return page.evaluate(({ panelSel, triggerSel }) => {
    const panel = document.querySelector(panelSel), trigger = document.querySelector(triggerSel), app = document.querySelector('#app');
    const box = el => {
      const r = el.getBoundingClientRect();
      return [r.left,r.top,r.right,r.bottom,r.width,r.height].map(n => +n.toFixed(3));
    };
    const av = visualViewport;
    return {
      panel: box(panel), anchor: box(trigger),
      view: [av?.offsetLeft || 0,av?.offsetTop || 0,av?.width || innerWidth,av?.height || innerHeight],
      body: [innerWidth,document.documentElement.scrollWidth], scroll: [scrollX,scrollY],
      focus: document.activeElement?.id || null, tag: panel.tagName,
      aria: [panel.getAttribute('role'),panel.getAttribute('aria-labelledby'),trigger.getAttribute('aria-expanded')],
      anchored: trigger.hasAttribute('data-glass-anchor') || !!trigger.querySelector('[data-glass-anchor]') || !!panel.closest('[data-glass-anchor]') ||
        !!trigger.closest('[data-glass-anchor]') || !!panel.querySelector('[data-glass-anchor]'),
      canvas: panel.querySelectorAll('canvas').length,
      popup: panel.hasAttribute('data-glass-popup'), inert: app?.inert || false,
    };
  }, { panelSel: selector, triggerSel: selectors.trigger });
}

function checkAnchor(facts, anchored) {
  const [x,y,x2,y2,w,h] = facts.panel, [ax,ay,ax2,ay2] = facts.anchor, [vx,vy,vw,vh] = facts.view;
  assert.ok(w >= 120 && h >= 120, 'The form panel must have usable geometry');
  assert.ok(x >= vx-1 && y >= vy-1 && x2 <= vx+vw+1 && y2 <= vy+vh+1,
    'Popover extends beyond the visual viewport: ' + JSON.stringify(facts));
  assert.ok(facts.body[1] <= facts.body[0]+1, 'No new horizontal page overflow');
  if (!anchored) return;
  assert.ok(facts.anchored, 'The open popover must retain its official morph anchor');
  assert.ok((ax+ax2)/2 >= x-2 && (ax+ax2)/2 <= x2+2,
    'Popover is not aligned to its trigger');
  const aboveSpace = ay - vy, belowSpace = vy + vh - ay2;
  if (Math.max(aboveSpace, belowSpace) >= h + 9) {
    const above = ay-y2, below = y-ay2;
    // The official edge morph can overlap the height of its source button.
    const edgeOverlap = ay2 - ay + 7;
    assert.ok((above >= -edgeOverlap && above <= 36) || (below >= -edgeOverlap && below <= 36),
      'With enough room the anchored panel should sit beside its trigger: ' + JSON.stringify(facts));
  }
}

async function tabOrder(page, fromTap) {
  if (fromTap) {
    await page.waitForFunction(() => ['eventTitleNew','eventPopover','eventDialog'].includes(document.activeElement?.id), null, { timeout:2400 });
  } else {
    await page.waitForFunction(() => document.activeElement?.id === 'eventTitleNew', null, { timeout:2400 });
  }
  const openingFocus = await page.evaluate(() => document.activeElement?.id);
  const visited = [openingFocus];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const next = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
    if (visited.at(-1) !== next) visited.push(next);
    if (next === 'eventNoteNew') break;
  }
  const visitedTitle=visited.indexOf('eventTitleNew'), visitedDate = visited.indexOf('eventDateNew'), visitedNote = visited.indexOf('eventNoteNew');
  assert.ok(visitedTitle >= 0 && visitedDate > visitedTitle && visitedNote > visitedDate, 'Tab should reach native date, then note: ' + visited.join(', '));
  return visited;
}

async function exercise(browser, cfg) {
  const t = await setup(browser, cfg);
  const { context, page, touch, denied, errors, badAssets, posts, requests, firstPending } = t;
  const usePopover = !cfg.reduce && !cfg.forced;
  const panelSel = usePopover ? selectors.popup : selectors.legacy;
  const trigger = page.locator(selectors.trigger), panel = page.locator(panelSel);
  let version = null;
  const operate = async element => touch ? element.tap() : element.click();
  const closed = async () => {
    await panel.waitFor({ state:'hidden' });
    await page.waitForFunction(s => document.activeElement === document.querySelector(s), selectors.trigger);
    assert.equal(await page.locator(selectors.trigger).getAttribute('aria-expanded') === 'true', false);
  };
  const open = async () => {
    await operate(trigger);
    await panel.waitFor({ state:'visible' });
    if (usePopover) {
      await page.waitForFunction(s => {
        const el=document.querySelector(s);return el?.matches(':popover-open') || el?.matches('dialog:modal');
      }, panelSel);
      await page.evaluate(async selector => {
        const el = document.querySelector(selector);
        const end = performance.now() + 5000;
        let last = null, steady = 0;
        while (performance.now() < end) {
          await new Promise(resolve => requestAnimationFrame(resolve));
          const r = el.getBoundingClientRect(), next = [r.x,r.y,r.width,r.height];
          steady = last && next.every((value, i) => Math.abs(value-last[i]) < .35) ? steady+1 : 0;
          if (steady >= 4 && !el.hasAttribute('data-starting-style')) return;
          last=next;
        }
        throw new Error('Official popup did not reach stable geometry');
      }, panelSel);
    }
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const facts = await visualFacts(page, panelSel);
    checkAnchor(facts, usePopover);
    return facts;
  };
  const measureIdle = () => page.evaluate(() => {
    const q = window.__timelinePopoverQA;
    return [q.panelDraw, q.glDraw, q.gl, q.morph, document.querySelectorAll('#eventPopover:popover-open,#eventPopover:modal').length, q.anchorDraw];
  });
  try {
    const response = await page.goto(entry, { waitUntil: 'domcontentloaded', timeout: 13_000 });
    assert.equal(response?.status(), 200);
    version = digest(await response.text());
    await trigger.waitFor({ state:'visible' });
    await trigger.evaluate((element, config) => {
      const header = document.querySelector('#spaceHeader')?.getBoundingClientRect();
      const y = config.width < 600 ? innerHeight - 86 : Math.max(144,(header?.bottom || 0) + 51);
      const at = element.getBoundingClientRect().top;
      scrollBy({ top: at-y, left: 0, behavior:'instant' });
    }, cfg);
    if (usePopover) {
      await page.locator('#addEvent[data-event-popover-trigger]').waitFor({ state: 'attached' , timeout: 12_000 });
    }
    const a = await open();
    const sequence = await tabOrder(page, touch);
    await page.keyboard.press('Escape'); await closed();
    assert.equal(posts.length, 0, 'Escape should not save');

    const b = await open();
    const field = page.locator(selectors.date), title = page.locator(selectors.title), note = page.locator(selectors.note);
    assert.equal(await field.getAttribute('type'), 'date', 'Keep the native date control');
    assert.equal(await field.evaluate(el => el.required && !el.validity.valid), true, 'An empty date is invalid');
    await title.fill(data.title);
    const send = page.locator(selectors.submit);
    await send.click({ noWaitAfter:true });
    await wait(110);
    assert.equal(posts.length, 0, 'An empty required date must not submit');
    await field.fill(data.date); await note.fill(data.note);
    assert.equal(await field.inputValue(), data.date);
    assert.ok(await field.evaluate(el => el.validity.valid), 'A valid ISO calendar date is accepted');
    await send.click({ noWaitAfter:true });
    await Promise.race([firstPending.ready, wait(5000).then(() => { if (!posts.length) throw Error('No simulated save request'); })]);
    assert.equal(posts.length, 1);
    assert.deepEqual(posts[0], data, 'Exactly the existing service payload crosses the adapter');
    await page.waitForFunction(s => document.querySelector(s)?.disabled, selectors.submit);
    if (usePopover) {
      await page.keyboard.press('Escape');
      assert.ok(await panel.isVisible(), 'Saving must not silently dismiss the draft during an active POST');
      assert.equal(posts.length, 1);
    }
    firstPending.release();
    await page.waitForFunction(({ selector, message }) => document.querySelector(selector)?.textContent.includes(message),
      { selector: selectors.error, message: failure });
    assert.equal(await page.locator(selectors.error).getAttribute('role'), 'alert');
    assert.ok(await panel.isVisible(), 'An error must leave the panel open');
    assert.deepEqual(await Promise.all([title.inputValue(), field.inputValue(), note.inputValue()]),
      [data.title,data.date,data.note], 'The error must not discard the draft');
    assert.ok(await panel.evaluate(node => node.contains(document.activeElement)), 'Focus should remain inside the failed editor');
    const errorFacts = await visualFacts(page, panelSel);
    checkAnchor(errorFacts, usePopover);

    const namedCancel = panel.getByRole('button',{name:'取消',exact:true});
    const cancel = usePopover ? ((await namedCancel.count()) ? namedCancel : panel.locator(selectors.cancel).last())
      : panel.locator('[data-close-dialog]');
    assert.equal(await cancel.count(), 1, 'A native cancel action should be available');
    await operate(cancel);
    await closed();
    assert.equal(posts.length, 1, 'Cancel should not call save');

    await open();
    await title.fill(data.title); await field.fill(data.date); await note.fill(data.note);
    await send.click();
    await closed();
    assert.deepEqual(posts, [data,data], 'A retry should keep the same normalized payload');
    await page.locator('#timeline').getByText(data.title, { exact:true }).waitFor({ state:'visible' });
    // Count only after the closing animation, hover exit and last compositor frame.
    if (!touch) await page.mouse.move(2,cfg.height-2);
    await wait(520);
    const i0 = await measureIdle(), at = requests.length;
    await wait(780);
    const i1 = await measureIdle();
    assert.equal(i1[0]-i0[0], 0, 'Closed editor should not keep drawing');
    assert.equal(i1[4], 0);
    assert.deepEqual(requests.slice(at), [], 'No request should be scheduled by the closed editor during the sample');
    assert.deepEqual(denied, [], 'Only fixture API and named same-origin public assets may be used');
    assert.deepEqual(errors, [], 'No page errors');
    assert.deepEqual(badAssets, [], 'No failed static response');
    assert.deepEqual(await context.cookies(), [], 'Synthetic authentication must not create real cookies');
    const eventLog = await page.evaluate(() => window.__timelinePopoverQA.events);
    assert.ok(eventLog.some(e => e[0] === 'pointerdown' && e[2] === (touch ? 'touch' : 'mouse') && e[4]),
      'Verify physically trusted trigger pointer input');
    return { width: cfg.width, height: cfg.height, mode: cfg.reduce ? 'reduce' : cfg.forced ? 'forced' : touch ? 'touch' : 'mouse',
      version, surface: a.panel, anchor: a.anchor, reopened: b.panel, errorSurface: errorFacts.panel,
      focusTabs: sequence, date: data.date, postAttempts: posts.length, morph: i1[3],
      afterClose: { panelDraws: i1[0]-i0[0], anchorDraws: i1[5]-i0[5], gpuDraws: i1[1]-i0[1], requests: requests.length-at } };
  } catch (error) {
    const state = await page.evaluate(() => ({
      url: location.pathname + location.hash, focus: document.activeElement?.id, dialog: document.getElementById('eventDialog')?.open,
      popup: document.getElementById('eventPopover')?.matches(':popover-open'),
      trigger: document.getElementById('addEvent')?.outerHTML.slice(0,220),
    })).catch(() => null);
    throw new Error(JSON.stringify({ cfg, version, message: error.message, state, denied, errors, badAssets, posts: posts.length }), { cause: error });
  } finally {
    firstPending.release();
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch(fs.existsSync(chromium.executablePath()) ? { headless:true } : { channel:'chrome', headless:true });
  const cases = [
    { width: 1280, height: 760 }, { width: 390, height: 700 }, { width: 320, height: 620 },
    { width: 390, height: 700, reduce:true }, { width: 1280, height: 460, forced:true },
  ];
  try {
    for (const config of cases.filter(c => layoutMode === 'all' || (layoutMode === 'native') === Boolean(c.reduce || c.forced))) {
      try { console.log('TIMELINE', JSON.stringify(await exercise(browser, config))); }
      catch(error) { console.error('TIMELINE FAIL', error.message); process.exitCode = 1; }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });

