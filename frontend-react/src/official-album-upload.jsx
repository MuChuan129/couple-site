import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { GlassButton } from './vendor/liquid-glass/glass-button';
import {glassButtonProps,registerAlbumOptics} from './album-paper-optics';
import { getGlassEngine, prepareAlbumGlassEngine } from './vendor/liquid-glass/engine';

const installed = new WeakMap();
const noop = () => {};
const paintStyle = Object.freeze({backgroundImage:'none'});
const retainedAttributes = ['aria-label','aria-describedby','aria-controls','aria-busy','title'];

function copyState(from, to) {
  to.disabled = from.disabled;
  for (const name of retainedAttributes) {
    const value = from.getAttribute(name);
    if (value === null) to.removeAttribute(name);
    else to.setAttribute(name, value);
  }
}

export function mountOfficialAlbumUpload() {
  const section = document.querySelector('body[data-glass-page="space"] #app #memories[data-album-upload-bridge]');
  const toolbar = section?.querySelector(':scope > [data-album-filter-row]');
  if (!toolbar || typeof IntersectionObserver !== 'function') return noop;
  if (installed.has(toolbar)) return installed.get(toolbar);
  const native = toolbar.querySelector(':scope > button#uploadPhoto[type="button"]');
  const file = toolbar.querySelector(':scope > input#file[type="file"][multiple]');
  if (!native || !file || typeof native.onclick !== 'function') return noop;
  const nativeClick = native.onclick;
  const options = ['(prefers-reduced-motion: reduce)','(forced-colors: active)'].map(q => matchMedia(q));
  let root = null, decorated = null, before = null, releaseOptics = null;
  let near = false, prepared = false, preparing = false, failed = false, stopping = false, stopped = false;
  let pointer = null, keys = 0, inPicker = false, pickerBlurred = false;
  let frame = 0, idle = null, settlePicker = 0, readyTimer = 0, readyOnce = false;
  const current = () => decorated || native;
  const hot = () => {
    const button = current();
    return pointer !== null || keys !== 0 || inPicker || document.activeElement === button ||
      button.disabled || button.getAttribute('aria-busy') === 'true';
  };

  const listen = new AbortController(), signal = listen.signal;
  function schedule() {
    if (stopped || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; synchronize(); });
  }
  function unmount() {
    if (!root) return;
    clearTimeout(readyTimer);
    readyOnce = false;
    const removed = decorated;
    const react = root;
    root = decorated = null;
    if (removed) {
      copyState(removed, native);
      removed.removeAttribute('id');
      toolbar.insertBefore(native, removed.parentElement === toolbar ? removed :
        (before?.parentElement === toolbar ? before : null));
    }
    releaseOptics?.();releaseOptics=null;
    try { react.unmount(); }
    finally {
      removed?.remove();
      before = null;
    }
  }
  function fallback() {
    failed = true;
    schedule();
  }
  function followPaint() {
    if (!decorated || failed) return;
    if (decorated.hasAttribute('data-glass-ready')) {
      readyOnce = true;
      clearTimeout(readyTimer);
    } else if (readyOnce) {
      // Disregard brief readiness changes caused by normal remeasuring.
      clearTimeout(readyTimer);
      readyTimer = setTimeout(() => { if (!decorated?.hasAttribute('data-glass-ready')) fallback(); }, 180);
    }
  }
  function mount() {
    if (native.parentElement !== toolbar || toolbar.querySelector('[data-official-album-upload]')) return;
    before = native.nextSibling;
    root = createRoot(document.createElement('div'), {onUncaughtError: fallback});
    try {
      flushSync(() => root.render(createPortal(
        <GlassButton type="button" {...glassButtonProps} pull={false} size="md" iconPosition="start"
          icon={<svg className="site-icon" viewBox="0 0 24 24" width="16" height="16"
            aria-hidden="true" focusable="false"><use href="#site-plus" /></svg>}
          className={native.className + ' official-album-upload'} style={paintStyle} data-official-album-upload="">
          上传照片
        </GlassButton>, toolbar,
      )));
      const node = toolbar.querySelector(':scope > button[data-official-album-upload][type="button"]');
      if (!node) throw new Error('Official upload button did not mount');
      decorated = node;
      releaseOptics=registerAlbumOptics(node,{useSelf:true});
      copyState(native, node);
      // The already-installed native handler still receives the genuine click and calls
      // input.click() synchronously, within the original browser user activation.
      node.onclick = nativeClick;
      toolbar.insertBefore(node, native);
      native.remove();
      node.id = 'uploadPhoto';
      readyTimer = setTimeout(() => { if (!decorated?.hasAttribute('data-glass-ready')) fallback(); }, 3200);
      followPaint();
    } catch {
      failed = true;
      unmount();
    }
  }
  function cancelWarmup() {
    if (idle === null) return;
    if (typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
    else clearTimeout(idle);
    idle = null;
    preparing = false;
  }
  function canStart() {
    return !stopping && !failed && near && !document.hidden && !toolbar.closest('[hidden],[inert]') &&
      options.every(mode => !mode.matches);
  }
  function warm() {
    idle = null;
    if (!canStart() || hot()) { preparing = false; return; }
    Promise.resolve().then(prepareAlbumGlassEngine).then(() => {
      preparing = false;
      prepared = Boolean(getGlassEngine());
      if (!prepared) failed = true;
      schedule();
    }, () => { preparing = false; fallback(); });
  }
  function synchronize() {
    if (hot()) return;
    if (stopping) {
      stopped = true;
      cancelWarmup();
      watch.disconnect();
      view.disconnect();
      listen.abort();
      clearTimeout(settlePicker);
      for (const mode of options) mode.removeEventListener('change', schedule);
      unmount();
      installed.delete(toolbar);
      return;
    }
    if (!canStart()) {
      cancelWarmup();
      unmount();
      return;
    }
    if (root) return;
    if (prepared) { mount(); return; }
    if (preparing) return;
    preparing = true;
    idle = typeof requestIdleCallback === 'function'
      ? requestIdleCallback(warm, {timeout:900}) : setTimeout(warm, 0);
  }

  function endPicker() {
    clearTimeout(settlePicker);
    inPicker = pickerBlurred = false;
    schedule(); // The original change listener first gets a chance to record its upload busy state.
  }
  file.addEventListener('click', () => {
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    clearTimeout(settlePicker);
    inPicker = true;
    pickerBlurred = false;
  }, {signal});
  file.addEventListener('change', endPicker, {signal});
  file.addEventListener('cancel', endPicker, {signal});
  const onButton = event => event.target instanceof Node && current().contains(event.target);
  const keyBit = key => key === 'Enter' ? 1 : key === ' ' ? 2 : 0;
  toolbar.addEventListener('pointerdown', event => {
    if (event.isPrimary && event.button === 0 && onButton(event)) pointer = event.pointerId;
  }, {capture:true, passive:true, signal});
  const endPointer = event => {
    if (pointer === event.pointerId) { pointer = null; schedule(); }
  };
  window.addEventListener('pointerup', endPointer, {passive:true, signal});
  window.addEventListener('pointercancel', endPointer, {passive:true, signal});
  toolbar.addEventListener('keydown', event => {
    if (onButton(event)) keys |= keyBit(event.key);
  }, {capture:true, signal});
  window.addEventListener('keyup', event => {
    if (keyBit(event.key)) { keys &= ~keyBit(event.key); schedule(); }
  }, {signal});
  toolbar.addEventListener('focusout', schedule, {signal});
  window.addEventListener('blur', () => {
    pointer = null;
    keys = 0;
    if (inPicker) pickerBlurred = true;
    schedule();
  }, {signal});
  window.addEventListener('focus', () => {
    if (inPicker && pickerBlurred) {
      // Older dialogs may omit cancel but return window focus; let native change run first.
      clearTimeout(settlePicker);
      settlePicker = setTimeout(endPicker, 180);
    }
    schedule();
  }, {signal});
  document.addEventListener('visibilitychange', schedule, {signal});
  for (const mode of options) mode.addEventListener('change', schedule);
  const watch = new MutationObserver(() => { followPaint(); schedule(); });
  watch.observe(toolbar, {subtree:true, attributes:true, attributeFilter:['disabled','aria-busy','data-glass-ready']});
  const view = new IntersectionObserver(entries => {
    near = entries.some(entry => entry.isIntersecting);
    schedule();
  });
  view.observe(toolbar);

  const dispose = () => { stopping = true; schedule(); };
  installed.set(toolbar, dispose);
  return dispose;
}
