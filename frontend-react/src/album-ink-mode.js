// Local ink reveal for the existing album: only the visible and selected photos are used.
const activeMounts = new WeakMap();
const TAU = Math.PI * 2;
const PIXEL_BUDGET = 700000;
const MATTE = '#f4f0ec';
const SHADOW = 'rgb(88 73 89)';
const TINT = 'rgb(126 84 101)';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const blend = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);

function photoDescriptor(photo, document) {
  if (!photo || typeof photo.id !== 'string' || !photo.id || typeof photo.src !== 'string') return null;
  try {
    const url = new URL(photo.src, document.baseURI);
    if (url.origin !== document.location.origin || !/^https?:$/.test(url.protocol) ||
        url.username || url.password || url.hash || url.search ||
        url.pathname !== '/api/photos/' + encodeURIComponent(photo.id)) return null;
    return { id: photo.id, src: url.href, name: typeof photo.name === 'string' ? photo.name : '' };
  } catch { return null; }
}

function pressPoint(rect, event) {
  const pointer = event.detail > 0 || ['mouse', 'touch', 'pen'].includes(event.pointerType);
  if (!pointer || !rect.width || !rect.height) return null;
  if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return null;
  return {
    x: clamp((event.clientX - rect.left) / rect.width, 0, 1),
    y: clamp((event.clientY - rect.top) / rect.height, 0, 1),
  };
}

function display(node, title) {
  node.hidden = !title;
  node.textContent = title || '';
}

function canvasSize(width, height, window) {
  const scale = Math.min(window.devicePixelRatio || 1, 1.55, Math.sqrt(PIXEL_BUDGET / (width * height)), 1150 / Math.max(width, height));
  return [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))];
}

function seeded(from, to, x, y) {
  const key = from + ':' + to + ':' + Math.round(x * 89) + ':' + Math.round(y * 91);
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return (hash >>> 0) / 4294967295 * TAU;
}

function film(width, height, origin, seed) {
  const cx = origin.x * width, cy = origin.y * height;
  const reach = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy));
  const shortest = Math.min(width, height);
  const count = shortest < 260 ? 64 : 80;
  const mesh = Array.from({ length: count }, (_, i) => {
    const theta = TAU * i / count;
    return { theta, ux: Math.cos(theta), uy: Math.sin(theta) };
  });
  return { cx, cy, reach, shortest, seed, mesh };
}

function trace(path, edge, pad) {
  const points = edge.map(p => [p.x + p.ux * pad, p.y + p.uy * pad]);
  const last = points[points.length - 1], first = points[0];
  path.moveTo((last[0] + first[0]) * .5, (last[1] + first[1]) * .5);
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    path.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) * .5, (a[1] + b[1]) * .5);
  }
  path.closePath();
}

function frameShape(ScenePath, f, progress) {
  const radius = .35 + (f.reach + 18) * progress;
  const strength = Math.min(31, f.shortest * .088) * Math.sin(Math.PI * progress);
  const edge = f.mesh.map(({ theta, ux, uy }) => {
    const wave = .48 * Math.sin(theta * 3 + f.seed + progress * 1.4) +
      .31 * Math.cos(theta * 5 - f.seed * .69 - progress * 2.2) +
      .16 * Math.sin(theta * 9 + f.seed * 1.13 + progress * 4.7) +
      .085 * Math.cos(theta * 15 - f.seed * 1.57 + progress * 6.4);
    const r = Math.max(.28, radius + strength * wave);
    return { x: f.cx + ux * r, y: f.cy + uy * r, ux, uy };
  });
  const path = new ScenePath();
  trace(path, edge, 0);
  const lip = Math.min(radius * .48, clamp(f.shortest * .022, 3, 8));
  const outer = new ScenePath();
  trace(outer, edge, lip); trace(outer, edge, 0);
  const inner = new ScenePath();
  trace(inner, edge, 0); trace(inner, edge, -lip);
  return { path, outer, inner, radius };
}

function viewportMedia(image, width, height, matte, snapshot = false) {
  const scale = snapshot ? 1 : Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const sizeW = snapshot ? width : image.naturalWidth * scale;
  const sizeH = snapshot ? height : image.naturalHeight * scale;
  const x = (width - sizeW) * .5, y = (height - sizeH) * .5;
  return context => {
    context.fillStyle = matte;
    context.fillRect(-2, -2, width + 4, height + 4);
    context.drawImage(image, x, y, sizeW, sizeH);
  };
}

function mixFrame(ctx, transition, progress) {
  const { width, height, scene, shape, before, after, Path, scaleX, scaleY } = transition;
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (progress <= 0) { before(ctx); return; }
  if (progress >= 1) { after(ctx); return; }
  before(ctx);
  const edge = frameShape(Path, shape, progress);
  ctx.save();
  ctx.clip(edge.path);
  after(ctx);
  ctx.restore();
  // Refraction belongs only to a thin band. Scaling about the press yields the
  // radial deflection without reading back the live page or doing per-pixel work.
  const depth = clamp(4.1 * (1 - progress) * Math.sin(Math.PI * progress) ** .47, 0, edge.radius * .038);
  for (const [band, scale, image] of [[edge.outer, 1 + depth / edge.radius, before], [edge.inner, 1 - depth * .46 / edge.radius, after]]) {
    ctx.save();
    ctx.clip(band, 'evenodd');
    ctx.translate(shape.cx, shape.cy);
    ctx.scale(scale, scale);
    ctx.translate(-shape.cx, -shape.cy);
    ctx.globalAlpha = .78;
    image(ctx);
    ctx.restore();
  }
  ctx.strokeStyle = 'rgba(255,250,246,' + (.13 * Math.sin(Math.PI * progress)) + ')';
  ctx.lineWidth = .85;
  ctx.stroke(edge.path);
  scene.dataset.inkProgress = progress.toFixed(3);
}

function placeCanvas(canvas) {
  canvas.setAttribute('data-album-ink-canvas', '');
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '1' });
}

function releaseCanvas(canvas) {
  if (!canvas) return;
  canvas.remove();
  canvas.width = canvas.height = 0;
}

export function mountInkMode({ host, requestStep, onAvailability } = {}) {
  if (!host?.ownerDocument || typeof requestStep !== 'function') return null;
  if (activeMounts.has(host)) return activeMounts.get(host);
  const document = host.ownerDocument, window = document.defaultView;
  if (!window) return null;
  const create = (tag, name, value = '') => {
    const el = document.createElement(tag);
    if (name) el.setAttribute(name, value);
    return el;
  };
  const card = create('figure', 'data-album-ink');
  card.className = 'album-ink-card';
  const outgoingHalo = create('span', 'data-album-ink-halo', 'from');
  const incomingHalo = create('span', 'data-album-ink-halo', 'to');
  for (const halo of [outgoingHalo, incomingHalo]) halo.setAttribute('aria-hidden', 'true');
  outgoingHalo.style.setProperty('--ink-halo-color', SHADOW);
  incomingHalo.style.setProperty('--ink-halo-color', TINT);
  const button = create('button', 'data-album-ink-press');
  button.type = 'button';
  button.disabled = true;
  button.setAttribute('aria-label', '浏览相册照片');
  const state = create('p', 'data-album-ink-state');
  state.setAttribute('role', 'status');
  state.hidden = true;
  card.append(outgoingHalo, incomingHalo, button, state);
  host.append(card);

  const events = new window.AbortController();
  const { signal } = events;
  const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const contrast = window.matchMedia?.('(forced-colors: active)');
  let dead = false, current = null, pending = null, animation = null, frozen = null;
  let visible = true, count = 0, availability, availableId;
  const pathType = window.Path2D;

  function shade(progress) {
    const amount = smooth(progress);
    outgoingHalo.style.setProperty('--ink-halo-alpha', String(blend(.13, .045, amount)));
    incomingHalo.style.setProperty('--ink-halo-alpha', String(blend(.035, .14, amount)));
  }
  shade(0);

  function ui(name, message = '', failedId = null) {
    card.dataset.inkState = name;
    if (name === 'loading' || name === 'spreading') card.setAttribute('aria-busy', 'true');
    else card.removeAttribute('aria-busy');
    display(state, message);
    const id = name === 'ready' ? current?.photo.id : name === 'error' ? failedId : null;
    const safe = Boolean(id);
    if (!dead && (availability !== safe || availableId !== id)) {
      availability = safe;
      availableId = id;
      if (typeof onAvailability === 'function') {
        if (safe) onAvailability(true, id);
        else onAvailability(false);
      }
    }
  }
  function syncButton() {
    button.disabled = count < 2 || !current;
    const label = current?.photo.name || '未命名照片';
    button.setAttribute('aria-label', current ? (count < 2 ? '相册照片：' : '下一张照片，当前：') + label : '浏览相册照片');
  }
  function disposeJob(job = pending) {
    if (!job || job !== pending) return;
    pending = null;
    window.clearTimeout(job.timeout);
    job.abort.abort();
    job.image.removeAttribute('src');
  }
  function discardFrozen() {
    const owned = frozen;
    frozen = null;
    releaseCanvas(owned);
  }
  function stopRender(keepFrame = false) {
    const run = animation;
    if (!run) return;
    animation = null;
    if (run.raf) window.cancelAnimationFrame(run.raf);
    if (keepFrame) {
      discardFrozen();
      frozen = run.canvas;
    } else releaseCanvas(run.canvas);
    releaseCanvas(run.snapshot);
    run.raf = 0;
  }
  function mountCurrent(entry) {
    if (!entry || dead) return;
    stopRender();
    discardFrozen();
    if (current?.image !== entry.image) current?.image.remove();
    current = entry;
    entry.image.alt = entry.photo.name || '相册照片';
    if (entry.image.parentElement !== button) button.prepend(entry.image);
    syncButton();
    delete card.dataset.inkProgress;
    ui('ready');
    shade(0);
  }
  function settle() {
    if (animation) mountCurrent(animation.target);
    else if (frozen) {
      discardFrozen();
      delete card.dataset.inkProgress;
      shade(0);
    }
  }
  function empty(message, variant = 'empty', failedId = null) {
    stopRender();
    discardFrozen();
    current?.image.remove();
    current = null;
    syncButton();
    delete card.dataset.inkProgress;
    shade(0);
    ui(variant, message, failedId);
  }
  function motionAllowed() {
    return visible && !document.hidden && !preference?.matches && !contrast?.matches &&
      typeof pathType === 'function' && typeof window.requestAnimationFrame === 'function';
  }

  function reveal(from, to, dir, press) {
    if (!motionAllowed() || !from?.image.naturalWidth || !to.image.naturalWidth) {
      mountCurrent(to);
      return;
    }
    const rect = button.getBoundingClientRect(), { width, height } = rect;
    if (width < 16 || height < 16 || rect.bottom <= 0 || rect.top >= window.innerHeight ||
        rect.right <= 0 || rect.left >= window.innerWidth) {
      mountCurrent(to);
      return;
    }
    const point = {
      x: Number.isFinite(press?.x) ? clamp(press.x, 0, 1) : dir < 0 ? .13 : .87,
      y: Number.isFinite(press?.y) ? clamp(press.y, 0, 1) : .50,
    };
    const matteCss = window.getComputedStyle(button);
    const matte = matteCss.getPropertyValue('--album-ink-matte').trim() || MATTE;
    const output = create('canvas');
    const [cw, ch] = canvasSize(width, height, window);
    output.width = cw;
    output.height = ch;
    let context, snapshot = null, before;
    try {
      context = output.getContext('2d', { alpha: false });
      if (!context) { releaseCanvas(output); mountCurrent(to); return; }
      // The frozen source is only this component's already-rendered pair. Move
      // ownership instead of copying pixels into another texture or readback.
      if (frozen) {
        snapshot = frozen;
        frozen = null;
        snapshot.remove();
        before = viewportMedia(snapshot, width, height, matte, true);
      } else before = viewportMedia(from.image, width, height, matte);
    } catch { releaseCanvas(output); releaseCanvas(snapshot); mountCurrent(to); return; }
    const run = {
      width, height, canvas: output, snapshot, scene: card, before,
      after: viewportMedia(to.image, width, height, matte), Path: pathType,
      shape: film(width, height, point, seeded(from.photo.id, to.photo.id, point.x, point.y)),
      scaleX: cw / width, scaleY: ch / height, target: to, raf: 0,
    };
    animation = run;
    placeCanvas(output);
    button.append(output);
    card.dataset.inkOriginX = point.x.toFixed(3);
    card.dataset.inkOriginY = point.y.toFixed(3);
    card.dataset.inkProgress = '0.000';
    ui('spreading');
    const length = width < 350 ? 800 : 900;
    try { mixFrame(context, run, 0); }
    catch { mountCurrent(to); return; }
    const started = window.performance.now();
    function frame(now) {
      if (animation !== run || dead) return;
      if (!motionAllowed() || !host.isConnected) { mountCurrent(to); return; }
      const t = clamp((now - started) / length, 0, 1);
      if (t >= 1) { mountCurrent(to); return; }
      const progress = 1 - (1 - t) ** 1.51;
      try {
        mixFrame(context, run, progress);
        shade(progress);
      } catch { mountCurrent(to); return; }
      run.raf = window.requestAnimationFrame(frame);
    }
    run.raf = window.requestAnimationFrame(frame);
  }

  function update({ photos, index, direction = 1, origin, reason = 'data' } = {}) {
    if (dead) return;
    const catalog = Array.isArray(photos) ? photos : [];
    count = catalog.length;
    const next = Number.isInteger(index) && index >= 0 && index < count ? photoDescriptor(catalog[index], document) : null;
    if (!next) {
      disposeJob();
      empty(count ? '这张照片暂时无法显示。' : '还没有可浏览的照片。', count ? 'error' : 'empty');
      return;
    }
    const same = (a, b) => a?.id === b.id && a.src === b.src;
    const navigated = reason === 'navigation' && count > 1;
    if (navigated && same(animation?.target.photo, next)) {
      animation.target.photo = next;
      syncButton();
      return;
    }
    if (navigated && same(pending?.photo, next)) {
      pending.photo = next;
      syncButton();
      return;
    }
    if (!navigated && same(animation?.target.photo, next)) {
      disposeJob();
      animation.target.photo = next;
      mountCurrent(animation.target);
      return;
    }
    disposeJob();
    if (same(current?.photo, next)) {
      current.photo = next;
      mountCurrent(current);
      return;
    }
    // Keep the same native button and current image until the selected image
    // loads, even in reduced motion, so a keyboard user never loses focus.
    const preserve = Boolean(navigated && current);
    const holdAnimation = preserve && motionAllowed();
    stopRender(holdAnimation);
    if (!holdAnimation) discardFrozen();
    if (!preserve) {
      discardFrozen();
      current?.image.remove();
      current = null;
      syncButton();
      delete card.dataset.inkProgress;
    }
    const image = create('img', 'data-album-ink-image');
    image.decoding = 'async';
    image.draggable = false;
    image.referrerPolicy = 'same-origin';
    const abort = new window.AbortController();
    const job = pending = { photo: next, image, abort, timeout: 0 };
    ui('loading', current ? '' : '正在加载相册照片。');
    function failure() {
      if (dead || pending !== job) return;
      disposeJob(job);
      // The external controls now refer to the requested photo. Never leave
      // another photo visible under its actions if the requested load failed.
      const caption = job.photo.name.trim();
      empty(caption ? '「' + caption + '」暂时无法显示。' : '这张照片暂时无法显示。', 'error', caption ? job.photo.id : null);
    }
    function complete() {
      if (dead || pending !== job) return;
      if (!image.naturalWidth || !image.naturalHeight) { failure(); return; }
      pending = null;
      window.clearTimeout(job.timeout);
      abort.abort();
      if (preserve && current && motionAllowed()) reveal(current, job, direction, origin);
      else mountCurrent(job);
    }
    let decoding = false;
    function decoded() {
      if (dead || pending !== job || decoding) return;
      decoding = true;
      // Decode can be unavailable or reject for a source that is still usable.
      try { Promise.resolve(image.decode?.()).then(complete, complete); }
      catch { complete(); }
    }
    const opts = { once: true, signal: abort.signal };
    image.addEventListener('load', decoded, opts);
    image.addEventListener('error', failure, opts);
    job.timeout = window.setTimeout(failure, 8000);
    image.src = next.src;
    if (image.complete && image.naturalWidth) decoded();
  }

  button.addEventListener('click', event => {
    if (count > 1 && current && !button.disabled) requestStep(1, pressPoint(button.getBoundingClientRect(), event) || { x: .83, y: .50 });
  }, { signal });
  button.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || count < 2 || !current || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const delta = event.key === 'ArrowLeft' ? -1 : 1;
    requestStep(delta, { x: delta < 0 ? .13 : .87, y: .50 });
  }, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) settle();
  }, { signal });
  window.addEventListener('pagehide', settle, { signal });
  preference?.addEventListener?.('change', settle);
  contrast?.addEventListener?.('change', settle);
  const intersection = typeof window.IntersectionObserver === 'function' ? new window.IntersectionObserver(([entry]) => {
    if (dead) return;
    visible = entry.isIntersecting;
    if (!visible) settle();
  }) : null;
  intersection?.observe(button);
  const resize = typeof window.ResizeObserver === 'function' ? new window.ResizeObserver(() => {
    if (!animation || dead) return;
    const now = button.getBoundingClientRect();
    if (Math.abs(now.width - animation.width) > .75 || Math.abs(now.height - animation.height) > .75) settle();
  }) : null;
  resize?.observe(button);
  function destroy() {
    if (dead) return;
    dead = true;
    events.abort();
    preference?.removeEventListener?.('change', settle);
    contrast?.removeEventListener?.('change', settle);
    intersection?.disconnect();
    resize?.disconnect();
    stopRender();
    discardFrozen();
    disposeJob();
    current?.image.remove();
    current = null;
    card.remove();
    activeMounts.delete(host);
  }
  const api = { update, destroy };
  activeMounts.set(host, api);
  return api;
}
