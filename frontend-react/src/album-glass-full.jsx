import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { GlassButton } from './vendor/liquid-glass/glass-button';
import { prepareAlbumGlassEngine } from './vendor/liquid-glass/engine';
import {glassButtonProps,registerAlbumOptics} from './album-paper-optics';
import { ExampleArrow } from './album-example-arrows';

const PREV = 'albumPrev';
const NEXT = 'albumNext';
const NEXT_LABEL = 'albumNextLabel';
const queries = ['(prefers-reduced-motion: reduce)', '(forced-colors: active)'];
const toolbar = document.querySelector('#app #memories #albumBook .album-toolbar');
const book = document.getElementById('albumBook');
const volume = document.getElementById('albumVolume');

function toActiveButton(oldButton) {
  const id = oldButton.id;
  const previous = id === PREV;
  const label = previous ? null : oldButton.querySelector('#' + NEXT_LABEL);
  if (!previous && !label) throw new Error('Expected the existing album next label');
  const protectedFocus = document.activeElement === oldButton;
  const mount = document.createElement('div');
  const paper = document.createElement('span');
  const surface = document.createElement('div');
  mount.className = 'album-glass-mount';
  paper.className = 'album-glass-paper';
  paper.setAttribute('aria-hidden', 'true');
  surface.className = 'album-glass-component';
  const hide = () => { surface.hidden = true; paper.hidden = true; };
  const show = () => { surface.hidden = false; paper.hidden = false; };
  hide();
  oldButton.replaceWith(mount);
  mount.append(oldButton, paper, surface);
  const forget = registerAlbumOptics(surface);
  const root = createRoot(surface);
  let real;
  try {
    flushSync(() => root.render(
      <GlassButton size="lg" {...glassButtonProps} pull={false}
        className="album-official-button"
        data-couple-album-full=""
        icon={<ExampleArrow previous={previous} />}
        iconPosition={previous ? 'start' : 'end'}>
        {previous ? '上一页' : <span data-album-label="">{label.textContent}</span>}
      </GlassButton>
    ));
    real = surface.querySelector('button[data-couple-album-full]');
    const newLabel = previous ? null : real?.querySelector('[data-album-label]');
    if (!(real instanceof HTMLButtonElement) || (!previous && !newLabel)) throw new Error('Official album buttons unavailable');
    real.disabled = oldButton.disabled;
    const name = oldButton.getAttribute('aria-label');
    if (name !== null) real.setAttribute('aria-label', name);
    // Keep the existing native activation handler, not a second synthetic click.
    real.onclick = oldButton.onclick;
    oldButton.remove();
    real.id = id;
    if (newLabel) newLabel.id = NEXT_LABEL;
    show();
    if (protectedFocus && !real.disabled) real.focus({ preventScroll:true });
    return () => {
      const hadFocus = document.activeElement === real;
      oldButton.disabled = real.disabled;
      const currentName = real.getAttribute('aria-label');
      if (currentName === null) oldButton.removeAttribute('aria-label');
      else oldButton.setAttribute('aria-label', currentName);
      if (label) label.textContent = newLabel.textContent;
      real.removeAttribute('id');
      if (newLabel) newLabel.removeAttribute('id');
      root.unmount();
      forget();
      mount.replaceWith(oldButton);
      if (hadFocus) (oldButton.disabled ? book : oldButton).focus({preventScroll:true});
    };
  } catch (error) {
    root.unmount();
    forget();
    mount.replaceWith(oldButton);
    if (protectedFocus && !oldButton.disabled) oldButton.focus({preventScroll:true});
    throw error;
  }
}

if (toolbar && book && volume) {
  const media = queries.map(query => matchMedia(query));
  let near = false;
  let observer;
  let restorers;
  let failed = false;
  let preparing = false;
  let ready = false;
  const reconcile = () => {
    // Existing turn code holds its source button until settle. Don't swap it mid-turn.
    if (!near || failed || volume.hasAttribute('aria-busy')) return;
    if (media.some(item => item.matches)) {
      if (restorers) { restorers.forEach(restore => restore()); restorers = undefined; }
      return;
    }
    if (restorers || book.hidden) return;
    if (!ready) {
      if (preparing) return;
      preparing = true;
      const prepare = () => {
        if (media.some(item => item.matches)) { preparing = false; return; }
        prepareAlbumGlassEngine().finally(() => { ready = true; reconcile(); });
      };
      if ('requestIdleCallback' in window) requestIdleCallback(prepare, {timeout:1500});
      else setTimeout(prepare, 0);
      return;
    }
    const originals = [PREV,NEXT].map(id => document.getElementById(id));
    if (!originals.every(button => button instanceof HTMLButtonElement && button.parentElement === toolbar)) return;
    const swapped = [];
    try {
      for (const button of originals) swapped.push(toActiveButton(button));
      restorers = swapped;
    } catch {
      swapped.forEach(restore => restore());
      failed = true;
    }
  };
  const settle = new MutationObserver(reconcile);
  settle.observe(volume,{attributes:true,attributeFilter:['aria-busy']});
  settle.observe(book,{attributes:true,attributeFilter:['hidden']});
  media.forEach(item => item.addEventListener('change',reconcile));
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      near = true;
      reconcile();
    },{rootMargin:'100px 0px'});
    observer.observe(toolbar);
  } else {
    near = true;
    reconcile();
  }
}
