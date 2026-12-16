import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { GlassInputError, INPUT_SHAKE } from './vendor/liquid-glass/glass-input';

const installed = new WeakMap();
const allowedTargets = new Set(['username', 'password']);
const messages = new Set([
  '请填写账号。',
  '请输入暗号。',
  '账号或暗号太长，请检查后再试。',
  '安全验证暂不可用，请再试一次。',
  '当前地址不支持安全验证，请使用本机 localhost 打开。',
  '安全验证超时，请再点一次。',
  '输入有变动，请重新点击验证。',
  '验证请求太频繁，请稍后再试。',
  '安全验证没完成，请再点一次。',
  '安全验证已过期，请再点一次。',
  '暂时无法登录，请再试一次。',
  '账号或暗号不正确',
  '登录请求超时，请再试一次。',
  '已登录，但空间暂时打不开。请再试一次。',
  '没有收到登录成功的确认。请再试一次。',
]);
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

export function mountLoginInputError() {
  const login = document.querySelector('#login[data-login-input-errors]');
  const original = login?.querySelector('p#loginError[aria-live]');
  const card = original?.parentElement;
  if (!login || !card?.classList.contains('box') || typeof matchMedia !== 'function' || !HTMLElement.prototype.animate) return;
  if (installed.has(login)) return installed.get(login);

  // This host has no fields and no role. The original form owns validity,
  // focus and the one live message; the official pill is paint only.
  const surface = document.createElement('div');
  surface.setAttribute('data-official-login-error-host', '');
  surface.setAttribute('data-login-input-error-layer', '');
  surface.setAttribute('aria-hidden', 'true');
  surface.inert = true;
  Object.assign(surface.style, { pointerEvents:'none' });

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const contrast = matchMedia('(forced-colors: active)');
  const viewport = window.visualViewport;
  const listeners = new AbortController();
  const { signal } = listeners;
  let react = null, current = null, jiggle = null, frame = 0, revision = 0, failed = false;
  const canShow = () => !failed && !login.hidden && !login.inert && !reduced.matches && !contrast.matches;

  function showOriginal() {
    original.removeAttribute('data-login-error-enhanced');
    login.removeAttribute('data-login-input-error-visible');
  }
  function clear() {
    current = null;
    showOriginal();
    jiggle?.cancel();
    jiggle = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (!failed) react?.render(null);
  }

  function position() {
    if (!current) return;
    // Re-find only the public action button, which may be progressively upgraded.
    const anchor = current.target ? login.querySelector('#' + current.target) : login.querySelector('#loginBtn');
    if (!anchor) return;
    const bounds = anchor.getBoundingClientRect();
    const x0 = viewport?.offsetLeft || 0, y0 = viewport?.offsetTop || 0;
    const width = viewport?.width || document.documentElement.clientWidth;
    const height = viewport?.height || document.documentElement.clientHeight;
    const cardBox = card.getBoundingClientRect();
    const xMin = Math.max(x0 + 12, cardBox.left + 10), xMax = Math.min(x0 + width - 12, cardBox.right - 10);
    const maxWidth = Math.max(24, Math.min(300, xMax - xMin));
    const pill = surface.querySelector('.login-official-error-pill');
    const measured = pill?.offsetWidth || Math.min(300, current.message.length * 14 + 34);
    const half = Math.min(maxWidth, measured) / 2;
    const x = clamp(bounds.left + bounds.width / 2, xMin + half, xMax - half);

    const h = Math.max(36, pill?.offsetHeight || 0);
    const minY = y0 + 10, maxY = y0 + height - h - 10;
    const cta = anchor.id === 'loginBtn' ? bounds : login.querySelector('#loginBtn')?.getBoundingClientRect();
    const center = cta ? (cta.top + cta.bottom) / 2 : 0;
    const textHalf = cta ? Math.min(12, cta.height * .25) : 0;
    const crosses = (y, rect, top = rect.top, bottom = rect.bottom) =>
      x + half > rect.left && x - half < rect.right && y < bottom && y + h > top;
    const crossesLabel = (y) => cta && crosses(y,cta,center - textHalf,center + textHalf);
    const below = bounds.bottom + 8, above = bounds.top - h - 8;
    const steps = [below, above];
    if (cta) steps.push(cta.bottom + 8, cta.top - h - 8);
    steps.push(cardBox.bottom + 8, cardBox.top - h - 8);
    // Keep the text off the submit label on short or keyboard-sized screens.
    const first = steps.find(y => y >= minY && y <= maxY && !crossesLabel(y));
    const clamped = steps.map(y => clamp(y,minY,maxY)).find(y => !crossesLabel(y));
    const y = first ?? clamped ?? clamp(above,minY,maxY);
    surface.style.setProperty('--login-error-x', (x - cardBox.left - card.clientLeft) + 'px');
    surface.style.setProperty('--login-error-y', (y - cardBox.top - card.clientTop) + 'px');
    surface.style.setProperty('--login-error-max-width', maxWidth + 'px');
    surface.setAttribute('data-login-error-side', y + h <= bounds.top ? 'above' : 'below');
  }

  function schedulePosition() {
    if (!current || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; position(); });
  }

  function draw(event) {
    if (event.target !== login) return;
    const { message, target } = event.detail || {};
    if (!canShow() || !messages.has(message) || (target != null && !allowedTargets.has(target))) {
      clear();
      return;
    }
    const control = target ? login.querySelector('#' + target) : null;
    if (target && !(control instanceof HTMLInputElement)) {
      clear();
      return;
    }
    if (!control && !login.querySelector('#loginBtn')) {
      clear();
      return;
    }

    const id = ++revision;
    current = { message, target:target || null, id };

    if (!react) {
      // The card establishes a containing block; position the painted sibling
      // without moving or wrapping the canonical error, fields or button.
      original.after(surface);
      react = createRoot(surface, { onUncaughtError: () => {
        failed = true;
        clear();
        surface.hidden = true;
      } });
    }

    position();
    const onShownChange = (shown) => {
      if (id !== current?.id) return;
      login.toggleAttribute('data-login-input-error-visible', shown);
      // Only hide the native presentation after an actual pill mounted. Leave
      // its polite announcement intact and don't flash it back at pill exit.
      if (shown) original.setAttribute('data-login-error-enhanced', '');
      schedulePosition();
    };

    jiggle?.cancel();
    jiggle = null;
    flushSync(() => react.render(
      <GlassInputError key={id} match={true} className="login-official-error-pill" onShownChange={onShownChange}>
        {message}
      </GlassInputError>
    ));

    const targetRow = control?.closest('.login-field') || control;
    if (!failed && targetRow) {
      try {
        jiggle = targetRow.animate(
          INPUT_SHAKE.x.map(x => ({ translate:x + 'px 0', easing:INPUT_SHAKE.ease })),
          { duration:INPUT_SHAKE.ms }
        );
      } catch { /* An unsupported shake does not break the error pill or login. */ }
    }
  }

  function updateMode() {
    if (!canShow()) clear();
  }
  window.addEventListener('resize', schedulePosition, { signal, passive:true });
  window.addEventListener('scroll', schedulePosition, { signal, passive:true, capture:true });
  viewport?.addEventListener('resize', schedulePosition, { signal, passive:true });
  viewport?.addEventListener('scroll', schedulePosition, { signal, passive:true });
  login.addEventListener('couple:login-input-error', draw, { signal });
  reduced.addEventListener('change', updateMode, { signal });
  contrast.addEventListener('change', updateMode, { signal });
  const state = new MutationObserver(updateMode);
  state.observe(login, { attributes:true, attributeFilter:['hidden','inert'] });

  const layout = typeof ResizeObserver === 'function' ? new ResizeObserver(schedulePosition) : null;
  layout?.observe(card);
  const stop = () => {
    listeners.abort();
    state.disconnect();
    layout?.disconnect();
    clear();
    react?.unmount();
    surface.remove();
    installed.delete(login);
  };
  installed.set(login, stop);
  return stop;
}

