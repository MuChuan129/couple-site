import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { GlassCard } from './vendor/liquid-glass/glass-card';
import { getGlassEngine, prepareAlbumGlassEngine } from './vendor/liquid-glass/engine';

const gridSelector = 'body[data-glass-page="admin"] > .workspace > main.layout > #overview > .cards';
const statIds = Object.freeze(['nusers', 'nphotos', 'nevents']);
const installed = new WeakMap();
const inFlow = Object.freeze({ display: 'contents' });
const hostStyle = Object.freeze({ position: 'relative', isolation: 'isolate', borderRadius: 'inherit' });
const optics = Object.freeze({ cursorLight: false, reflection: 0 });
const noOp = () => {};

function nativeStatCards(grid) {
  const cards = Array.from(grid.children);
  if (cards.length !== statIds.length) return null;
  const valid = cards.every((host, i) => {
    if (!host.matches('div.card:not([data-admin-stat-glass-mount])') ||
        host.tabIndex >= 0 || host.contains(document.activeElement)) return false;
    const [value, label] = host.children;
    return host.childElementCount === 2 &&
      value.matches('div.stat') && value.id === statIds[i] &&
      label.matches('div.muted') && value.childElementCount === 0 &&
      label.childElementCount === 0 && value.tabIndex < 0 && label.tabIndex < 0;
  });
  if (!valid) return null;
  // Preserve the actual nodes. Do not read, copy or pass their text into React or the renderer.
  return cards.map((host, i) => ({
    host,
    key: statIds[i],
    original: Array.from(host.childNodes),
    previousDisplay: host.style.getPropertyValue('display'),
    displayPriority: host.style.getPropertyPriority('display'),
  }));
}

function enhance(rows, unavailable) {
  let gone = false;
  let timeout;
  let observed;
  let ready = false;
  const root = createRoot(document.createElement('div'), {
    onUncaughtError: () => queueMicrotask(() => { if (!gone) unavailable(); }),
  });

  const restore = () => {
    if (gone) return;
    gone = true;
    clearTimeout(timeout);
    observed?.disconnect();
    // Return the originals before React removes its host; data refreshes keep the same IDs.
    for (const row of rows) row.host.append(...row.original);
    try { root.unmount(); }
    finally {
      for (const row of rows) {
        row.host.removeAttribute('data-admin-stat-glass-mount');
        if (row.previousDisplay) row.host.style.setProperty('display', row.previousDisplay, row.displayPriority);
        else row.host.style.removeProperty('display');
      }
    }
  };

  try {
    flushSync(() => root.render(rows.map(({ host, key }) => createPortal(
      <GlassCard className="card official-admin-stat-card" data-admin-official-stat-card=""
        material="tinted" live={false} optics={optics} style={hostStyle}>
        <div data-admin-stat-content="" style={inFlow} />
      </GlassCard>, host, key,
    ))));
    for (const row of rows) {
      row.surface = row.host.querySelector(':scope > [data-admin-official-stat-card]');
      row.slot = row.surface?.querySelector(':scope > [data-admin-stat-content]');
      if (!row.slot) throw new Error('Official admin statistic surface did not mount');
      // The admin host does not require Tailwind utilities to position the official shadow.
      const shadow = row.surface.querySelector(':scope > span[aria-hidden]');
      if (shadow) Object.assign(shadow.style, {
        position: 'absolute', inset: '0', borderRadius: 'inherit', pointerEvents: 'none',
      });
    }
    for (const row of rows) {
      row.slot.append(...row.original);
      row.host.setAttribute('data-admin-stat-glass-mount', '');
      row.host.style.setProperty('display', 'contents');
    }
  } catch {
    restore();
    return null;
  }

  const pending = () => rows.some(({surface}) => !surface.hasAttribute('data-glass-ready'));
  const fallbackAfter = (delay) => {
    clearTimeout(timeout);
    timeout = setTimeout(() => { if (!gone && pending()) unavailable(); }, delay);
  };
  const rendered = () => {
    if (!pending()) {
      ready = true;
      clearTimeout(timeout);
    } else if (ready) {
      // A transient remeasure can clear the readiness attribute. A lost context stays unready.
      fallbackAfter(180);
    }
  };
  observed = new MutationObserver(rendered);
  for (const {surface} of rows) observed.observe(surface, {attributes:true, attributeFilter:['data-glass-ready']});
  fallbackAfter(3000);
  rendered();
  return restore;
}

export function mountOfficialAdminStatCards() {
  const grid = document.querySelector(gridSelector);
  if (!grid || typeof IntersectionObserver !== 'function') return noOp;
  if (installed.has(grid)) return installed.get(grid);

  const main = grid.closest('main');
  const overview = grid.parentElement;
  const preferences = ['(prefers-reduced-motion: reduce)', '(forced-colors: active)'].map(q => matchMedia(q));
  let visible = false, stopped = false, failed = false, preparing = false, prepared = false;
  let idle = null, restore = null;

  const allowed = () => !stopped && !failed && visible && !document.hidden && grid.isConnected &&
    overview.classList.contains('active') && !main.inert && preferences.every(query => !query.matches);

  function unmount() {
    const original = restore;
    restore = null;
    original?.();
  }
  function unavailable() {
    failed = true;
    unmount();
  }
  function cancelPreparation() {
    if (idle === null) return;
    if (typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
    else clearTimeout(idle);
    idle = null;
    preparing = false;
  }
  function warm() {
    idle = null;
    if (!allowed()) { preparing = false; return; }
    Promise.resolve().then(() => prepareAlbumGlassEngine()).then(() => {
      preparing = false;
      prepared = Boolean(getGlassEngine());
      if (!prepared) unavailable();
      else update();
    }, () => {
      preparing = false;
      unavailable();
    });
  }
  function update() {
    if (!allowed()) {
      cancelPreparation();
      unmount();
      return;
    }
    if (restore) return;
    const rows = nativeStatCards(grid);
    if (!rows) return; // Unknown markup must keep its existing implementation.
    if (!prepared) {
      if (preparing) return;
      preparing = true;
      idle = typeof requestIdleCallback === 'function'
        ? requestIdleCallback(warm, {timeout:900})
        : setTimeout(warm, 0);
      return;
    }
    restore = enhance(rows, unavailable);
    if (!restore) failed = true;
  }

  const load = new IntersectionObserver(entries => {
    visible = entries.some(entry => entry.isIntersecting);
    update();
  });
  const gate = new MutationObserver(update);
  load.observe(grid);
  gate.observe(main, {attributes:true, attributeFilter:['inert']});
  gate.observe(overview, {attributes:true, attributeFilter:['class']});
  preferences.forEach(query => query.addEventListener('change', update));
  document.addEventListener('visibilitychange', update);

  const dispose = () => {
    if (stopped) return;
    stopped = true;
    load.disconnect();
    gate.disconnect();
    preferences.forEach(query => query.removeEventListener('change', update));
    document.removeEventListener('visibilitychange', update);
    cancelPreparation();
    unmount();
    installed.delete(grid);
  };
  installed.set(grid, dispose);
  return dispose;
}
