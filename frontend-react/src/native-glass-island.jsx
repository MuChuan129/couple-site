import { useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { GlassLayer } from './vendor/liquid-glass/glass-layer';

const SELECTOR = '#app #play .space-games > button[data-play]';
const GAMES = new Set(['match','date','talk']);
const preferences = ['(prefers-reduced-motion: reduce)', '(forced-colors: active)'].map(query => matchMedia(query));

function GlassOnExistingButton({ button }) {
  useLayoutEffect(() => {
    // GlassButton uses this layer as its host's first child. Keep the original
    // native button, labels and listeners; the portal only inserts its canvas.
    const canvas = Array.from(button.children).find(el => el instanceof HTMLCanvasElement);
    if (canvas && canvas !== button.firstChild) button.insertBefore(canvas, button.firstChild);
  }, [button]);
  // Tinted mode draws from the button's own CSS colours. Unlike clear mode it
  // never takes a DOM snapshot of the surrounding page to refract or reflect.
  return createPortal(<GlassLayer material="tinted" live={false} pull={false} swell={false} />, button);
}

function mountNativeIsland() {
  const buttons = Array.from(document.querySelectorAll(SELECTOR)).filter(button =>
    button instanceof HTMLButtonElement && GAMES.has(button.dataset.play));
  if (buttons.length !== GAMES.size || new Set(buttons.map(button => button.dataset.play)).size !== GAMES.size) return;
  if (buttons.some(button => button.hasAttribute('data-glass-host') || button.hasAttribute('data-couple-glass-island'))) return;

  // The React root itself is detached. Neither a wrapper nor a replacement
  // button enters the document, so the original grid and tab order persist.
  const root = createRoot(document.createElement('div'));
  buttons.forEach(button => {
    button.setAttribute('data-glass-host', '');
    button.setAttribute('data-couple-glass-island', '');
  });
  root.render(buttons.map(button => <GlassOnExistingButton key={button.dataset.play} button={button} />));

  return () => {
    root.unmount();
    buttons.forEach(button => {
      button.removeAttribute('data-glass-host');
      button.removeAttribute('data-couple-glass-island');
    });
  };
}

const previewRoot = document.querySelector('#app #play');
if (previewRoot) {
  let near = false;
  let dispose;
  let observer;
  const update = () => {
    const enabled = near && !preferences.some(preference => preference.matches);
    if (enabled && !dispose) dispose = mountNativeIsland();
    else if (!enabled && dispose) {
      dispose();
      dispose = undefined;
    }
  };
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      near = true;
      update();
    }, { rootMargin: '80px 0px' });
    observer.observe(previewRoot);
  } else {
    near = true;
    update();
  }
  preferences.forEach(preference => preference.addEventListener('change', update));
  if (import.meta.hot) import.meta.hot.dispose(() => {
    observer?.disconnect();
    preferences.forEach(preference => preference.removeEventListener('change', update));
    dispose?.();
  });
}
