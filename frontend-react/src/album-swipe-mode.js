// A view over the shared album cursor. This module does not change files, filters or permissions.
export function mountSwipeMode({ host, requestStep, onAvailability }) {
  if (!host || typeof requestStep !== 'function') throw new TypeError('An album stage and shared cursor are required');
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const lifetime = new win.AbortController();
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
  const scene = doc.createElement('div');
  scene.className = 'album-swipe-scene';
  scene.dataset.albumSwipe = '';
  scene.setAttribute('role', 'group');
  scene.setAttribute('aria-label', '拖甩照片卡片');
  const stage = doc.createElement('div');
  stage.className = 'album-swipe-stack';
  scene.append(stage);
  host.append(scene);

  const cards = new Map();
  let state = null;
  let drag = null;
  let flight = null;
  let gesture = null;
  let suppressClickUntil = 0;
  let destroyed = false;
  let availability = null;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: lifetime.signal });

  // The shell supplies its existing authenticated photo URLs. Never load a demo or a third-party URL.
  function localPhotoURL(value) {
    if (typeof value !== 'string' || !value) return '';
    try {
      const url = new URL(value, doc.baseURI);
      return url.origin === win.location.origin && ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch { return ''; }
  }
  function rememberPhoto(row) {
    const key = String(row.id);
    let entry = cards.get(key);
    if (!entry) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'album-swipe-card';
      button.dataset.swipeCard = '';
      const image = doc.createElement('img');
      image.className = 'album-swipe-photo';
      image.alt = '';
      image.draggable = false;
      image.decoding = 'async';
      const caption = doc.createElement('span');
      caption.className = 'album-swipe-caption';
      caption.setAttribute('aria-hidden', 'true');
      button.append(image, caption);
      stage.append(button);
      entry = { button, image, caption, source: null, generation: 0, phase: 'loading', label: '' };
      cards.set(key, entry);
    }
    const label = String(row.name || '照片');
    entry.label = label;
    const source = localPhotoURL(row.src);
    if (entry.source !== source) {
      entry.source = source;
      const generation = ++entry.generation;
      entry.phase = source ? 'loading' : 'failed';
      const resolved = ready => {
        if (destroyed || cards.get(key) !== entry || generation !== entry.generation) return;
        entry.phase = ready && entry.image.naturalWidth > 0 ? 'ready' : 'failed';
        paintFace(entry);
        syncAvailability();
      };
      if (!source) entry.image.removeAttribute('src');
      else if (typeof entry.image.decode === 'function') {
        entry.image.setAttribute('src', source);
        entry.image.decode().then(() => resolved(true), () => resolved(false));
      } else {
        entry.image.addEventListener('load', () => resolved(true), { once:true, signal:lifetime.signal });
        entry.image.addEventListener('error', () => resolved(false), { once:true, signal:lifetime.signal });
        entry.image.setAttribute('src', source);
        if (entry.image.complete) resolved(entry.image.naturalWidth > 0);
      }
    }
    paintFace(entry);
    entry.button.setAttribute('aria-label', state.photos.length > 1 ? label + '，点击切到下一张' : label);
    return entry.button;
  }
  function paintFace(entry) {
    const note = entry.phase === 'failed' ? ' · 预览未加载' : entry.phase === 'loading' ? ' · 加载中' : '';
    if (entry.caption.textContent !== entry.label + note) entry.caption.textContent = entry.label + note;
    entry.image.style.visibility = entry.phase === 'ready' ? 'visible' : 'hidden';
    entry.button.dataset.swipePhotoState = entry.phase;
  }
  function syncAvailability() {
    if (destroyed || typeof onAvailability !== 'function') return;
    const row = state?.photos[state.index], id = row ? String(row.id) : null;
    const phase = row ? cards.get(id)?.phase : null;
    const ready = !flight && (!row || phase === 'ready' || phase === 'failed');
    if (availability?.ready === ready && availability.id === id) return;
    availability = { ready, id };
    onAvailability(ready, id);
  }
  function visiblePhotos() {
    if (!state?.photos.length) return [];
    return Array.from({ length: Math.min(4, state.photos.length) },
      (_, offset) => state.photos[(state.index + offset) % state.photos.length]);
  }
  function activeCard() {
    const row = state?.photos[state.index];
    return row ? cards.get(String(row.id))?.button ?? null : null;
  }
  function syncCards(focusNext = false) {
    const visible = visiblePhotos();
    const wanted = new Set(visible.map(row => String(row.id)));
    for (const [key, entry] of cards) {
      if (!wanted.has(key) && entry.button !== flight?.card) {
        entry.button.remove();
        cards.delete(key);
      }
    }
    let first = null;
    visible.forEach((row, offset) => {
      const card = rememberPhoto(row);
      const exiting = card === flight?.card;
      const front = offset === 0 && !exiting;
      if (front) first = card;
      if (!exiting) {
        card.style.setProperty('--album-swipe-slot', String(offset));
        card.style.zIndex = String(4 - offset);
      }
      card.toggleAttribute('data-swipe-front', front);
      card.toggleAttribute('inert', !front);
      card.setAttribute('aria-hidden', String(!front));
      card.tabIndex = front ? 0 : -1;
      card.setAttribute('aria-disabled', String(visible.length < 2));
    });
    if (flight) {
      flight.card.removeAttribute('data-swipe-front');
      flight.card.setAttribute('aria-hidden', 'true');
      flight.card.inert = true;
      flight.card.tabIndex = -1;
      flight.card.style.zIndex = '5';
    }
    if (focusNext) first?.focus({ preventScroll: true });
  }
  function finishFlight(announce = true) {
    if (!flight) return;
    const { card, animation } = flight;
    flight = null;
    animation?.cancel();
    card.removeAttribute('data-swipe-leaving');
    if (!destroyed) {
      syncCards();
      if (announce) syncAvailability();
    }
  }
  function finishDrag() {
    if (!drag) return null;
    const current = drag;
    drag = null; // Lost capture may fire synchronously on some browsers.
    const { card, id } = current;
    card.removeAttribute('data-swipe-dragging');
    card.style.removeProperty('--album-swipe-drag-x');
    card.style.removeProperty('--album-swipe-drag-y');
    card.style.removeProperty('--album-swipe-drag-angle');
    if (card.hasPointerCapture?.(id)) {
      try { card.releasePointerCapture(id); } catch { /* Pointer already ended. */ }
    }
    return current;
  }
  function pointOnScene(clientX, clientY) {
    const rect = scene.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    return { x: clamp((clientX - rect.left) / rect.width, 0, 1), y: clamp((clientY - rect.top) / rect.height, 0, 1) };
  }
  function owns(event, card) {
    return Boolean(card && event.target instanceof win.Element && event.target.closest('[data-swipe-card]') === card);
  }

  on(stage, 'pointerdown', event => {
    const card = activeCard();
    if (!owns(event, card) || event.button !== 0 || event.isPrimary === false || drag || flight || state.photos.length < 2) return;
    const now = win.performance.now();
    drag = { id: event.pointerId, card, x: event.clientX, y: event.clientY, x1: event.clientX,
      t1: now, vx: 0, axis: null };
    // Mouse/pen can leave the stage before the first move; touch keeps native pan recognition.
    if (event.pointerType !== 'touch') {
      try { card.setPointerCapture(event.pointerId); } catch { /* Optional on a canceled pointer. */ }
    }
  });
  on(stage, 'pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const x = event.clientX - drag.x, y = event.clientY - drag.y;
    if (!drag.axis && Math.hypot(x, y) >= 7) {
      drag.axis = Math.abs(x) > Math.abs(y) * 1.18 ? 'x' : 'y';
      if (drag.axis === 'x') {
        try { drag.card.setPointerCapture(event.pointerId); } catch { /* Optional if the pointer already lifted. */ }
        drag.card.setAttribute('data-swipe-dragging', '');
      }
    }
    if (drag.axis !== 'x') return;
    if (event.cancelable) event.preventDefault();
    const now = win.performance.now();
    const elapsed = now - drag.t1;
    if (elapsed > 4) {
      drag.vx = (event.clientX - drag.x1) / elapsed;
      drag.x1 = event.clientX;
      drag.t1 = now;
    }
    const bounded = 160 * Math.tanh(x / 160);
    drag.card.style.setProperty('--album-swipe-drag-x', bounded + 'px');
    drag.card.style.setProperty('--album-swipe-drag-y', clamp(y * .29, -26, 26) + 'px');
    drag.card.style.setProperty('--album-swipe-drag-angle', clamp(bounded * .054, -9, 9) + 'deg');
  });
  on(stage, 'pointerup', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const x = event.clientX - drag.x, y = event.clientY - drag.y;
    const horizontal = drag.axis === 'x';
    const velocity = win.performance.now() - drag.t1 < 92 ? drag.vx : 0;
    const distance = clamp(drag.card.offsetWidth * .28, 52, 76);
    const commit = horizontal && (Math.abs(x) >= distance || (Math.abs(x) > 24 && Math.abs(velocity) > .60))
      && Math.abs(x) > Math.abs(y) * .85;
    if (horizontal || drag.axis === 'y' || Math.hypot(x, y) > 7) suppressClickUntil = win.performance.now() + 350;
    const from = commit ? win.getComputedStyle(drag.card).transform : null;
    finishDrag();
    if (!commit) return;
    gesture = { side: Math.sign(x) || 1, from };
    if (!requestStep(1, pointOnScene(event.clientX, event.clientY))) gesture = null;
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    on(stage, type, event => {
      if (drag?.id !== event.pointerId) return;
      if (drag.axis) suppressClickUntil = win.performance.now() + 350;
      finishDrag();
    });
  }
  on(stage, 'click', event => {
    if ((event.detail > 0 && win.performance.now() < suppressClickUntil) || !owns(event, activeCard())
       || flight || state.photos.length < 2) return;
    requestStep(1, event.detail ? pointOnScene(event.clientX, event.clientY) : undefined);
  });
  on(stage, 'keydown', event => {
    if (event.key === 'Escape' && drag) {
      finishDrag();
      suppressClickUntil = win.performance.now() + 350;
      event.preventDefault();
    }
  });
  on(doc, 'visibilitychange', () => {
    if (doc.hidden) { finishDrag(); finishFlight(); }
  });
  on(reduced, 'change', () => { if (reduced.matches) finishFlight(); });

  return {
    update({ photos, index, direction = 0, origin, reason } = {}) {
      if (destroyed) return;
      finishFlight(false);
      const previous = activeCard();
      const hadFocus = previous && doc.activeElement === previous;
      const incoming = Array.isArray(photos) ? photos : [];
      const current = incoming.length ? clamp(Number.isInteger(index) ? index : 0, 0, incoming.length - 1) : 0;
      const changed = state && String(state.photos[state.index]?.id) !== String(incoming[current]?.id);
      const swing = gesture;
      gesture = null;
      finishDrag();
      const animate = Boolean(changed && previous && incoming.length > 1 && direction && !reduced.matches
        && !doc.hidden && !['init', 'data'].includes(reason) && typeof previous.animate === 'function');
      const from = animate ? swing?.from || win.getComputedStyle(previous).transform : null;
      state = { photos: incoming, index: current };
      scene.hidden = incoming.length === 0;
      if (!animate) { syncCards(Boolean(hadFocus && changed)); syncAvailability(); return; }

      const side = swing?.side ?? (direction < 0 ? -1 : (origin?.x < .42 ? -1 : 1));
      const distance = clamp(previous.offsetWidth * .63, 60, 152) * side;
      previous.setAttribute('data-swipe-leaving', '');
      flight = { card: previous, animation: null };
      syncCards(Boolean(hadFocus));
      syncAvailability();
      const phone = win.matchMedia('(max-width: 640px)').matches;
      const running = previous.animate([
        { transform: from, opacity: 1, offset: 0 },
        { transform: 'translate3d(' + distance + 'px, 12px, 0)' + (phone ? ' rotate(' + side * 6 + 'deg)' : ' skewY(6deg) rotate(' + side * 9 + 'deg)'), opacity: .04, offset: 1 }
      ], { duration: 200, easing: 'cubic-bezier(.25,.66,.38,1)', fill: 'forwards' });
      flight.animation = running;
      running.finished.then(() => {
        if (flight?.animation === running) finishFlight();
      }, () => {});
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      lifetime.abort();
      finishDrag();
      finishFlight();
      scene.remove();
      cards.clear();
      state = null;
      gesture = null;
    }
  };
}
