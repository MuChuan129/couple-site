'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const test = require('node:test');

// From either cwd: node frontend-react/check-glass-boundaries.cjs [--graph] [--browser]
// Default tests are offline. --graph builds via the real Vite config with write:false.
// --browser touches only the already-running isolated localhost:3012 synthetic preview.
// Rows: registry item, public manifest SHA-256, UI-SDK requirement, actual API/source,
// safe use or explicit non-match in this site, privacy link in the import chain.
const REGISTRY_SHA = '97de66871c6aec09cd55c8852d558a8fa5ad3b6c54ae6a94ffd4f6ee60ac5280';
const REGISTRY = [
  ["button","f6d5830aca0bbdd61a231b292cb49da6f1366b905f98c5182dd1ef3e8671bd35",true,"官方真按钮支持 React asChild，不是现有 DOM。","普通按钮/原相册翻页：固定原行为；认证另用 ActionButton。","guarded-layer"],
  ["action-button","9c95bef140588558141a08679f5688df317f8d05456a4716ee7b6402ccdb6cc8",false,"onAction + Promise，默认 clear，另直接导入 sweep；无 asChild。","仅登录 CTA；原认证、取消/重试、去重、键盘与挑战控制器不随皮肤迁移。","remove-sweep-and-guard-layer"],
  ["tabs","f8bb787b3d3a63eccee07ca5fe7d93397f6b80ee8065952c3b2d985e7d67febb",true,"官方 Tabs 是 radiogroup；GlassLens 的旧镜像取 body 并画 DOM。","顶部五个 hash 目的地保留原 a，只挂经过隔离的官方 Lens；纯视图选择才适用 Tabs。","guarded-lens"],
  ["badge","a370d9d88400e01ab1eadd452311bb56325b110c28f4d34920b5ae9a793194ff",false,"只适合短状态；默认画近景/offsetParent/body 与反射。","在线点、心情状态/数量可取外观，不替换告警或身份语义；不需要则保留原状态。","no-unmodified-snapshot"],
  ["slide-to-confirm","33d698d4992a3fc1ce08725e6b55d8bf96c028cd75ba473cd701383c94e59918",false,"拖动确认内含局部画面与 body 反射、有禁用/异步控制。","不可硬套登录、解除关联、删照片；原共享双按钮二次确认保留。没有真实滑动语义则排除。","no-unmodified-snapshot"],
  ["card","3fab779c89523bacc4b3d5221faf605fc8ee0cf383b75a33e3184a9e072ab2c3",false,"clear 宿主通过 GlassLayer；卡片不是布局容器。","卡片只作有限外观：内容、暗号、照片、头像皆非折射源；不包全页、相册书页或独立内滚。","guarded-layer"],
  ["slider","bd95aeb089f1f637cfc82276dc5fecce517f0663301ba5a3341ef03b2293a2c5",true,"正式暴露 RangeSlider；UI SDK、数字和本地 Canvas，非 DOM 快照。","仅已存在连续范围；录入经期、日期/分页/显示开关不可伪作 slider。","intrinsic-controls"],
  ["switch","927edb4f8f63dafe603c1ead6b8faf200795590243d1122ae4bf3492c51702e3",true,"官方 Switch + checked/defaultChecked、onCheckedChange 与内部表单适配。","原在线/心情/经期授权规则、忙态、刷新与撤回保留；没有硬权限要求才直接换控制。","intrinsic-controls"],
  ["checkbox","d0c97fd01edda177876ee7747b861d05a1bbf95b520016ff1c5c8fb81dd003a1",true,"官方 Checkbox 控制布尔/混态、键盘与表单，本地几何。","普通多项设置可换；相册文件多选是原生文件选择器，不能改成 checkbox；会话授权不改。","intrinsic-controls"],
  ["select","8acc4762a5fc6e27918397b24571de707ff853994476a17f839b3e925178ca6e",true,"官方 GlassSelect 附带 GlassPopup；其快照和反射均使用 body。","月份、省份、档位等固定选择可适配；原表单 name/value 与键盘不变。重列表与图片不能作背景。","guarded-popup"],
  ["button-group","11d9bc2c8f8d3e5ce449fcd773b8a1378a924a966eda7b7dedc23e621ff54853",true,"官方 toolbar 的分隔、焦点、merge/popup，asChild 只 clone React 子。","上一页、页码、下一页并非一组等价同层按钮；保留相册原翻页、关闭、焦点语义。通常只借外观。","guarded-popup"],
  ["dropdown-menu","5021be999e98038311a0f469ed447bb64a7203fc3173e23b42cb3b715c9cfbed",true,"官方 Menu 触发和定位层；依赖 GlassPopup。","后台短操作菜单适用；原 hover/触屏模型/权限防误触和 Escape 保留。","guarded-popup"],
  ["popover","ed0244a352eb2b23ffd93e7f2062254e8bccd072a3350651e65bf60cde5a8076",true,"官方轻浮层 trigger/content/close；依赖 GlassPopup。","非阻塞提示才可适配；身份面板有自定义 hover+草稿+权限，不直接换生命周期。","guarded-popup"],
  ["menu","1b72b24322beff8d9886d1dd33e87d273f57c690073196b4197b90a5c8b8e9ce",true,"官方 Menu 菜单角色、复选/单选/子层；依赖 GlassPopup。","相册卡片动作、后台轻菜单可适配；顶部页面导航不是 menu，确认弹窗也不是。","guarded-popup"],
  ["search","39f20785f1478152d33740415c856d02daeb4a37822ba0546f52ef9e044b9dc0",true,"官方 Command 包装、多层结果、待载入/取消、GlassLayer。","原相册/足迹筛选的本地数据与输入焦点保留；不导入其他数据、不加入搜索网络。","guarded-layer"],
  ["input","6fd03973046a691bb778dd986deeacd5706fbc8a6a1ea8259982863287766c95",true,"官方 UI SDK 包装真实 input，支持 error、onValueChange、可清/错误动效；透层默认 clear。","不重挂已输入的暗号/真实文件、IME、自动填充；认证输入采用原生样式适配。","guarded-layer"],
  ["dialog","eb6f84ab75b75fa741d226012de41b0a9bc5a969b918ff484182e75e93a68cf0",true,"官方 Dialog/AlertDialog 包含自带 focus/portals 及玻璃，和原生 <dialog>非一回事。","原确认、验证码、查看器、滚动和焦点还原保留；仅安全外观或已单测的新独立对话。","guarded-layer"],
  ["accordion","e906c097b80893de37de42fdaa48a09674472119495d3a538cffc5f88a10af6c",true,"官方 UI SDK Accordion 有 shape、单多开/控制器，使用 GlassLayer。","已有真正折叠区域可适配；自动状态卡、移动导航、经期用户数据不搬进折叠生命周期。","guarded-layer"],
  ["toast","3e09d7a6899d4085ad697bfbac3f810eef12cc47609d6ba1df63bae8ea1491cb",true,"官方 GlassToaster 默认 gather=true，portal + Gather 会抓全页。","保留原提示语义、单播、防误触不拦鼠标；不迁全局堆叠/采样，仅静态外观或禁 gather 的专用构建。","remove-gather-and-guard-layer"],
  ["date-reel","e2b4792648d6b84b0ef68554f086c00102c003b627f295cd3406e9cf586a0645",true,"官方 Date/Time Input 分段输入，无 DOM 图像快照。","只适用有限普通日期；相恋时区、全天日期、最小最大与旧值约定原样保存；经期共享权限不动。","intrinsic-controls"],
  ["sweep","82b91323fe310255080a0921c345381a3eef6db240080d74c4bbff9ffd1f9332",false,"官方 sweepPage/pullPage 又导入 Gather、drawDom(body)、ViewTransition。","只用官方纯 Wave model 数字几何或合成独立文档；禁止在私人表单/照片页全文档采样。","pure-model-only"]
];

const here = part => path.resolve(__dirname, part);
const read = part => fs.readFileSync(here(part), 'utf8');
const sha256 = content => createHash('sha256').update(content).digest('hex');
const option = name => process.argv.includes(name);
const core = '@ui-sdk/core';
const sdk = '@ui-sdk/react';
const inventoryRoot = 'src';
const modes = new Set(['official', 'lens', 'native-adapter', 'not-applicable']);
const statuses = new Set(['existing', 'planned', 'excluded']);

test('21 upstream APIs plus 1 packaging item; installed file hashes and shared dependency pins', () => {
  assert.match(REGISTRY_SHA, /^[a-f0-9]{64}$/);
  assert.equal(REGISTRY.length, 21);
  assert.equal(new Set(REGISTRY.map(row => row[0])).size, 21);
  assert.equal(REGISTRY.filter(row => row[2]).length, 16);
  for (const [name, digest, hasSdk, api, scope, privacy] of REGISTRY) {
    assert.match(name, /^[a-z]+(?:-[a-z]+)*$/);
    assert.match(digest, /^[a-f0-9]{64}$/);
    assert.equal(typeof hasSdk, 'boolean');
    assert.ok(api && scope && privacy);
  }
  const pkg = JSON.parse(read('package.json'));
  const npm = JSON.parse(read('package-lock.json'));
  const lock = JSON.parse(read('src/vendor/liquid-glass/registry-lock.json'));
  for (const item of [core, sdk]) {
    assert.equal(pkg.dependencies[item], '0.1.0-beta.13');
    assert.equal(npm.packages['node_modules/' + item].version, pkg.dependencies[item]);
    assert.match(npm.packages['node_modules/' + item].integrity, /^sha512-/);
  }
  // Upstream pins remain unchanged; the two audited local forks have separate digests.
  assert.deepEqual(Object.keys(lock.siteAdaptedSha256 || {}).sort(), ['glass-badge.tsx','glass-toast.tsx']);
  for (const [relative, digest] of Object.entries(lock.sha256)) {
    assert.ok(!path.isAbsolute(relative) && !relative.split(/[\\/]/).includes('..'));
    const file = fs.readFileSync(here('src/vendor/liquid-glass/' + relative));
    const adapted = lock.siteAdaptedSha256?.[relative];
    assert.match(digest, /^([0-9a-f]{64})$/);
    assert.equal(sha256(file), adapted || digest, relative + ' must match its '+(adapted?'pinned local adapter':'pinned official source'));
  }
  assert.equal(lock.license, 'MIT');
  assert.ok(lock.sources.every(uri => /^https:\/\/liquidglass\.onemorethink\.dev\/r\/[a-z-]+\.json$/.test(uri)));
});

test('inventory entries for installed domain indexes have stable keys and explicit preservation rules', async t => {
  const domainFiles = fs.readdirSync(here(inventoryRoot)).filter(name => /^glass-inventory-(?:admin|space|header)\.js$/.test(name)).sort();
  if (!domainFiles.length) {
    t.skip('No domain inventory has landed yet');
    return;
  }
  const all = new Set();
  for (const name of domainFiles) {
    const mod = await import(pathToFileURL(here(inventoryRoot + '/' + name)).href);
    const arrays = [...new Set(Object.values(mod).filter(Array.isArray))];
    assert.ok(arrays.length, name + ' has no exported row list');
    for (const rows of arrays) {
      assert.ok(rows.length, name + ' is empty');
      for (const row of rows) {
        for (const key of ['key', 'page', 'selector', 'preserve']) {
          assert.ok(row[key] != null && (!Array.isArray(row[key]) ? String(row[key]).trim() : row[key].length), name + ' needs ' + key);
        }
        assert.ok(modes.has(row.mode), row.key + ' has an unsupported mode');
        assert.ok(Object.hasOwn(row,'official'), row.key + ' is missing the official metadata field');
        if (row.mode === 'official' || row.mode === 'lens') assert.ok(row.official, row.key + ' must name its actual official component');
        assert.ok(statuses.has(row.status), row.key + ' has an unsupported status');
        assert.ok(!all.has(row.key), 'Duplicate inventory key: ' + row.key);
        all.add(row.key);
        if (row.mode === 'not-applicable') assert.equal(row.status, 'excluded', row.key);
      }
    }
  }
});

test('actual transformed module graph keeps official optics but excludes all DOM/photo capture', {skip: !option('--graph'), timeout: 30000}, async () => {
  const { registerHooks } = require('node:module');
  const sourceURL = pathToFileURL(here('build-space-glass.mjs')).href;
  const symbol = Symbol.for('couple.boundary.audit.graph');
  const old = globalThis[symbol];
  const hook = registerHooks({
    load(url, context, nextLoad) {
      const out = nextLoad(url, context);
      if (url !== sourceURL) return out;
      let source = read('build-space-glass.mjs');
      assert.equal(source.split('plugins:[').length, 2, 'Review changed active Vite plugin list');
      const buildOptions = /^  build:\s*\{/m;
      assert.ok(buildOptions.test(source), 'Review changed Vite build options');
      source = source.replace('plugins:[', "plugins:[{name:'verify-actual-glass-graph',generateBundle(_options,bundle){globalThis[Symbol.for('couple.boundary.audit.graph')]={ids:[...this.getModuleIds()],project:[...this.getModuleIds()].filter(id=>id.replaceAll('\\\\','/').includes('/src/')&&!id.includes('node_modules')).map(id=>[id,this.getModuleInfo(id).code]),code:Object.values(bundle).filter(x=>x.type==='chunk').map(x=>x.code).join('\\n')}}},");
      source = source.replace(buildOptions, '  build:{write:false,');
      return { ...out, source };
    },
  });
  try {
    await import(sourceURL);
    const observed = globalThis[symbol];
    assert.ok(observed, 'Actual compiled module graph did not report');
    const files = observed.ids.map(id => id.replaceAll('\\', '/').split('/').pop());
    for (const f of ['glass-button.tsx','glass-layer.tsx','glass-lens.tsx','glass-action-button.tsx','glass-wave-model.ts','nav-track-optics.js','album-paper-optics.js','login-safe-wave.js']) {
      assert.ok(files.includes(f), 'Not actually reaching ' + f);
    }
    for (const f of ['dom-snapshot.ts','glass-sweep.ts','glass-gather.ts','glass-wave-renderer.ts']) {
      assert.ok(!files.includes(f), 'Build includes disallowed page sampler ' + f);
    }
    assert.equal(observed.code.match(/getDisplayMedia|captureStream|data-sweep-keep|canvas\.toDataURL|(?:https?:\/\/)[^"' ]+\/r\/[a-z-]+\.json/)?.[0] ?? null, null);
    // React DOM contains an unused generic ViewTransition path; don't mistake it
    // for a page capture by our own controller or transformed official optics.
    assert.ok(observed.project.some(([id])=>id.endsWith('glass-action-button.tsx')));
    for (const [id, moduleSource] of observed.project) {
      const live = (moduleSource ?? '').split('\n').filter(line=>!/^\s*(?:\/\/|\*)/.test(line)).join('\n');
      assert.equal(live.match(/startViewTransition\s*\(|\bgetDisplayMedia\s*\(|\bcaptureStream\s*\(/)?.[0] ?? null, null, 'Unexpected page capture in ' + id);
    }
  } finally {
    hook.deregister();
    if (old === undefined) delete globalThis[symbol]; else globalThis[symbol] = old;
  }
});

const fixtureOrigin = 'http://glass-preview.localhost:3012';
const previewBase = '/classic-preview/';
const tinyImage = colour => '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="48"><rect width="96" height="48" fill="' + colour + '"/></svg>';
function launchOptions(chromium) {
  return {
    ...fs.existsSync(chromium.executablePath()) ? {} : { channel:'chrome' },
    args:['--host-resolver-rules=MAP glass-preview.localhost 127.0.0.1','--enable-webgl','--enable-unsafe-swiftshader'],
  };
}

test('synthetic login preserves one controller; bundled glass cannot read form, image or outside background', {skip: !option('--browser'), timeout: 70000}, async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch(launchOptions(chromium));
  const USER = 'BOUNDARY_USERNAME_SENTINEL';
  const SECRET = 'BOUNDARY_PASSWORD_SENTINEL';
  try {
    for (const reduced of ['no-preference','reduce']) {
      const page = await browser.newPage({viewport:{width:1280,height:900},reducedMotion:reduced, serviceWorkers:'block'});
      const io = [], unexpected = [], pageErrors = [], socket = [];
      let auth = false, checkpoint;
      const verifyId = 'fixture-only-no-account';
      const gate = new Promise(resolve => {checkpoint = resolve});
      const allowed = new Set(['','assets/space-glass.js','assets/space.css','assets/space-nav-glass.css','assets/login-action-style.css','assets/motion.js','assets/together.js','assets/lake.svg',
        'api/state','api/me','api/profile','api/together','api/danmaku','api/hero-image','api/login-background','api/site-logo','qa/canary.svg']);
      page.on('websocket', ws => socket.push(ws.url()));
      page.on('pageerror', err => pageErrors.push(err.message));
      page.setDefaultTimeout(18000);
      await page.addInitScript(() => {
        window.boundaryRead = [];
        // Only analyze the direct caller. The authorized page controller may be
        // downstream of the widget's custom event and legitimately reads inputs.
        const isWidget = () => /\/classic-preview\/assets\/space-glass\.js/.test(new Error().stack?.split('\n')[3] || '');
        const transition = Document.prototype.startViewTransition;
        if (typeof transition === 'function') Document.prototype.startViewTransition = function(...args) {
          boundaryRead.push('page-view-transition');
          return transition.apply(this,args);
        };
        const val = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');
        Object.defineProperty(HTMLInputElement.prototype,'value',{...val,get(){
          if (isWidget() && (this.id==='username'||this.id==='password'||this.id.startsWith('qa-'))) boundaryRead.push('value:'+this.id);
          return val.get.call(this);
        }});
        const draw = CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage = function(source,...args) {
          if (isWidget() && (source instanceof HTMLImageElement||source instanceof HTMLVideoElement||source?.id?.startsWith('qa-'))) boundaryRead.push('draw:'+(source.id||source.tagName));
          return draw.call(this,source,...args);
        };
        const texture = WebGL2RenderingContext.prototype.texImage2D;
        WebGL2RenderingContext.prototype.texImage2D = function(...args) {
          if (isWidget()) for (const v of args) if (v instanceof HTMLImageElement || v instanceof HTMLVideoElement || v?.id?.startsWith?.('qa-')) boundaryRead.push('texture:'+ (v.id||v.tagName));
          return texture.apply(this,args);
        };
        const image = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
        Object.defineProperty(HTMLImageElement.prototype,'src',{...image,set(uri){
          if (isWidget()) boundaryRead.push('image-url');
          return image.set.call(this,uri);
        }});
      });
      await page.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url());
        if (['data:', 'blob:'].includes(url.protocol)) return route.continue();
        const rel = url.pathname.startsWith(previewBase) ? url.pathname.slice(previewBase.length) : null;
        const method = req.method();
        if (url.origin !== fixtureOrigin || rel === null) {
          unexpected.push([method,url.origin,url.pathname]);
          return route.abort();
        }
        if (method === 'POST' && (rel === 'api/login' || rel === 'api/login/verify')) {
          const body = req.postDataJSON();
          io.push({rel, body});
          if (rel === 'api/login') {
            if (body.username !== USER || body.password !== SECRET) return route.fulfill({status:400,json:{error:'合成字段未提交'}});
            if (io.length === 1) {
              await gate;
              return route.fulfill({status:401,json:{error:'合成校验失败，请重试'}});
            }
            return route.fulfill({json:{challenge:{id:verifyId,target:'甲',tiles:['乙','甲','丙','丁']}}});
          }
          if (body.challengeId !== verifyId || body.selectedIndex !== 1) return route.fulfill({status:400,json:{error:'合成选择错误'}});
          auth = true;
          return route.fulfill({json:{ok:true}});
        }
        if (method!=='GET' || !(allowed.has(rel)||/^api\/photos\/classic-photo-(?:[1-9]|1[01])$/.test(rel))) {
          unexpected.push([method,url.origin,url.pathname]);
          return route.abort();
        }
        if (['api/state','api/me'].includes(rel) && !auth) return route.fulfill({status:401,json:{error:'合成未登录'}});
        if (rel === 'api/login-background') return route.fulfill({status:200,contentType:'image/svg+xml',body:tinyImage('#ed008f')});
        if (rel === 'qa/canary.svg') return route.fulfill({status:200,contentType:'image/svg+xml',body:tinyImage('#06ffe2')});
        return route.continue();
      });
      try {
        const result = await page.goto(fixtureOrigin + previewBase + '?glass=login', {waitUntil:'domcontentloaded'});
        assert.equal(result.status(),200);
        assert.match((await result.allHeaders())['content-security-policy'], /form-action 'none'/);
        await page.locator('#loginBtn').waitFor();
        if (reduced==='no-preference') await page.locator('#loginBtn[data-official-login-action]').waitFor({timeout:27000});
        else assert.equal(await page.locator('#loginBtn[data-official-login-action]').count(),0);
        await page.locator('#loginActionSlot').evaluate(slot => {
          const sample = document.createElement('img');
          sample.id = 'qa-background';
          sample.src = '/classic-preview/qa/canary.svg';
          sample.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:.26';
          const field = document.createElement('input');
          field.id = 'qa-private-field';
          field.hidden = true;
          field.value = 'PRIVATE_FIELD_CANARY';
          slot.prepend(sample,field);
        });
        const username = page.locator('#username'), password = page.locator('#password'), btn = page.locator('#loginBtn');
        await username.fill(USER);
        await password.fill(SECRET);
        await btn.click();
        await page.waitForFunction(() => document.querySelector('#loginBtn').getAttribute('aria-busy') === 'true');
        await password.press('Enter');
        await page.waitForTimeout(130);
        assert.equal(io.length,1,'Repeated click/Enter under delay still makes a single request');
        checkpoint();
        await page.locator('#loginError').getByText('合成校验失败，请重试').waitFor();
        await page.waitForFunction(() => document.querySelector('#loginBtn').getAttribute('aria-busy') !== 'true');
        await btn.click();
        await page.locator('#modal[open] [data-captcha-index="1"]').waitFor();
        assert.equal(io.length,2);
        assert.equal(await page.locator('#app').isVisible(),false,'Site has not opened before verification');
        await page.locator('[data-captcha-index="1"]').click(); // Fixed known synthetic fixture, never a live CAPTCHA.
        await page.locator('#saveEvent').click();
        await page.locator('#app').waitFor({state:'visible'});
        await page.locator('#login').waitFor({state:'hidden'});
        assert.equal(await password.inputValue(),'');
        assert.deepEqual(io.map(entry=>entry.rel),['api/login','api/login','api/login/verify']);
        assert.deepEqual(await page.evaluate(()=>boundaryRead),[]);
        assert.deepEqual(unexpected,[]);
        assert.deepEqual(socket,[]);
        assert.deepEqual(pageErrors,[]);
      } finally {
        checkpoint();
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});
