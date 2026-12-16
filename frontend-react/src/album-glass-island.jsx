import { useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { GlassLayer } from './vendor/liquid-glass/glass-layer';

const ALBUM_BUTTONS = ['albumPrev', 'albumNext'];
const GLASS_UI = ['(prefers-reduced-motion: reduce)', '(forced-colors: active)'];
const OPTICS = Object.freeze({
  light: 1.0,
  rim: 1.18,
  rimWidth: 1.05,
  reflection: 0.82,
  caustic: 0,
  inner: 0.34,
  shadow: 0.34,
  shadowFlush: true,
  cursorLight: false,
});

function AlbumLight({ button }) {
  useLayoutEffect(() => {
    // Give the official canvas the same host as GlassButton without replacing
    // the original native button, updating its labels, or reading album media.
    const canvas = Array.from(button.children).find(node => node instanceof HTMLCanvasElement);
    if (canvas && button.firstChild !== canvas) button.insertBefore(canvas, button.firstChild);
  }, [button]);
  // In tinted mode, the component never snapshots DOM/backdrop pixels. Its
  // neutral highlights composite over the site's translucent fallback CSS.
  return createPortal(<GlassLayer material="tinted" live={false} swell={false}
    pull={false} optics={OPTICS} />, button);
}

const toolbar = document.querySelector('#app #memories #albumBook .album-toolbar');
const buttons = ALBUM_BUTTONS.map(id => document.getElementById(id));
if (toolbar && buttons.every(button => button instanceof HTMLButtonElement && button.parentElement === toolbar)) {
  const preferences = GLASS_UI.map(query => matchMedia(query));
  let root;
  let firstObserver;
  let near = false;
  const unmount = () => {
    if (!root) return;
    root.unmount();
    root = undefined;
    for (const button of buttons) {
      button.removeAttribute('data-glass-host');
      button.removeAttribute('data-couple-album-glass');
    }
  };
  const refresh = () => {
    if (!near || preferences.some(preference => preference.matches)) {
      unmount();
      return;
    }
    if (root || buttons.some(button => button.hasAttribute('data-glass-host'))) return;
    // A detached React root leaves the original layout and tab order alone.
    root = createRoot(document.createElement('div'));
    for (const button of buttons) {
      button.setAttribute('data-glass-host', '');
      button.setAttribute('data-couple-album-glass', '');
    }
    root.render(buttons.map(button => <AlbumLight key={button.id} button={button} />));
  };
  preferences.forEach(preference => preference.addEventListener('change', refresh));
  if ('IntersectionObserver' in window) {
    firstObserver = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      firstObserver.disconnect();
      near = true;
      refresh();
    }, { rootMargin: '100px 0px' });
    firstObserver.observe(toolbar);
  } else {
    near = true;
    refresh();
  }
  if (import.meta.hot) import.meta.hot.dispose(() => {
    firstObserver?.disconnect();
    preferences.forEach(preference => preference.removeEventListener('change', refresh));
    unmount();
  });
}
