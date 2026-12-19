// Local widget adapter for site authentication. It never reads credentials,
// submits a form, persists a proof, or uses a remote service.
const CHALLENGE = '/api/login/challenge';
const REGISTER_CHALLENGE = '/api/register/challenge';
const RESET_CHALLENGE = '/api/password-reset/challenge';
const LOCAL_SCRIPT = '/altcha-local.js';
const ELEMENT = 'altcha-widget';
const PROOF_NAME = 'altcha';
const SCRIPT_TIMEOUT = 8000;
const VERIFY_TIMEOUT = 12000;
const PROOF_LIMIT = 4096;
const loads = new WeakMap();

function failure(message, code = 'login-altcha-unavailable') {
  const err = new Error(message);
  err.code = code;
  return err;
}
const cancelled = () => failure('验证已取消，可以再试。', 'login-altcha-cancelled');

function localURL(source, window, path, allowVersion = false) {
  try {
    const url = new URL(source, window.location.origin);
    if (url.origin !== window.location.origin || !/^https?:$/.test(url.protocol) ||
        url.pathname !== path || url.username || url.password || url.hash ||
        (!allowVersion && url.search)) return null;
    return url;
  } catch { return null; }
}

function ensureLocalWidget(document, window) {
  const registry = window.customElements;
  if (registry.get(ELEMENT)) return Promise.resolve();
  if (loads.has(document)) return loads.get(document);
  let script, owned, timer, onError;
  const work = new Promise((resolve, reject) => {
    const path = localURL(LOCAL_SCRIPT, window, LOCAL_SCRIPT);
    const existing = [...document.querySelectorAll('script[data-altcha-local]')].find(node =>
      localURL(node.getAttribute('src'), window, LOCAL_SCRIPT, true));
    script = existing || document.createElement('script');
    owned = !existing;
    onError = () => reject(failure('验证组件没有加载，请重试。'));
    script.addEventListener('error', onError, { once: true });
    if (owned) {
      script.type = 'module';
      script.src = path.href;
      script.referrerPolicy = 'same-origin';
      script.setAttribute('data-altcha-local', '');
      document.head.append(script);
    }
    timer = window.setTimeout(onError, SCRIPT_TIMEOUT);
    registry.whenDefined(ELEMENT).then(resolve, onError);
  });
  const finished = work.finally(() => {
    window.clearTimeout(timer);
    script?.removeEventListener('error', onError);
    loads.delete(document);
    if (!registry.get(ELEMENT) && owned) script?.remove();
  });
  loads.set(document, finished);
  return finished;
}

function isProof(value) {
  return typeof value === 'string' && value.length >= 12 && value.length <= PROOF_LIMIT &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(value);
}

function proofFrom(widget, detail) {
  if (isProof(detail?.payload)) return detail.payload;
  const field = widget.querySelector('input[type="hidden"][name="' + PROOF_NAME + '"]');
  return isProof(field?.value) ? field.value : null;
}

function configuration(endpoint, fetcher) {
  const base = {
    challenge: endpoint,
    auto: 'off',
    display: 'invisible',
    name: PROOF_NAME,
    workers: 1,
    minDuration: 110,
    timeout: VERIFY_TIMEOUT - 500,
    humanInteractionSignature: false,
    hideLogo: true,
    hideFooter: true,
    disableAutoFocus: true,
    retryOnOutOfMemoryError: false,
    setCookie: null,
    verifyUrl: null,
  };
  if (fetcher) base.fetch = fetcher;
  return base;
}

export function createLoginAltcha({ root, challengeUrl = CHALLENGE } = {}) {
  const document = root?.ownerDocument, window = document?.defaultView;
  const endpoint = window ? [CHALLENGE, REGISTER_CHALLENGE, RESET_CHALLENGE]
    .map(path => localURL(challengeUrl, window, path)).find(Boolean) : null;
  let mount = null, widget = null, widgetReady = null, active = null, destroyed = false;

  function status(text) {
    const live = root?.querySelector('[data-account-altcha-status], #loginAltchaStatus');
    if (live && live.textContent !== text) live.textContent = text;
  }

  function discardWidget() {
    const previous = widget;
    widget = null;
    widgetReady = null;
    try { previous?.reset?.(); } catch { /* Disconnect still tears down the widget. */ }
    previous?.remove();
  }

  function settle(attempt, error, proof) {
    if (active !== attempt) return;
    active = null;
    window.clearTimeout(attempt.timer);
    attempt.controller.abort();
    status('');
    if (error) {
      // A timed out or rejected widget cannot report to any later attempt.
      discardWidget();
      attempt.reject(error);
    } else {
      // The official operation has finished. Remove its hidden form value
      // before handing the original payload to the single login attempt.
      try { widget?.reset?.(); } catch { discardWidget(); }
      attempt.resolve(proof);
    }
  }

  async function challengeFetch(attempt, input, init) {
    const address = input && typeof input === 'object' && 'url' in input ? input.url : String(input);
    const method = String(init?.method ?? input?.method ?? 'GET').toUpperCase();
    if (active !== attempt || attempt.controller.signal.aborted) throw cancelled();
    if (method !== 'GET' || !localURL(address, window, endpoint.pathname)) {
      throw failure('验证服务配置有误，暂时无法登录。');
    }
    const result = await window.fetch(endpoint.href, {
      method: 'GET', cache: 'no-store', redirect: 'error',
      credentials: 'same-origin', mode: 'same-origin',
      headers: { Accept: 'application/json' }, signal: attempt.controller.signal,
    });
    attempt.status = result.status;
    return result;
  }

  function getWidget(attempt) {
    if (widget?.isConnected && widgetReady) return widgetReady;
    if (!mount?.isConnected) {
      mount = root.querySelector('[data-login-altcha-mount]');
      if (!mount?.isConnected) throw failure('验证区域暂时不可用，请刷新页面。');
      mount.setAttribute('aria-hidden', 'true');
      mount.inert = true;
      mount.hidden = true;
    }
    // Defaults must be in place before the first custom element is connected:
    // the official collector is initialized during its component mount.
    const defaults = window.$altcha?.defaults;
    if (typeof defaults?.set !== 'function') throw failure('验证组件未能安全初始化，请重试。');
    defaults.set(configuration(endpoint.href, () => Promise.reject(failure('验证尚未开始。'))));
    const node = document.createElement(ELEMENT);
    node.setAttribute('auto', 'off');
    node.setAttribute('display', 'invisible');
    node.setAttribute('challenge', endpoint.href);
    node.setAttribute('name', PROOF_NAME);
    node.setAttribute('workers', '1');
    node.setAttribute('configuration', JSON.stringify(configuration(endpoint.href)));
    widget = node;
    const ready = new Promise((resolve, reject) => {
      const loaded = () => {
        if (typeof node.configure === 'function' && typeof node.verify === 'function') resolve(node);
        else reject(failure('验证组件未能启动，请重试。'));
      };
      node.addEventListener('load', loaded, { once: true, signal: attempt.controller.signal });
      attempt.controller.signal.addEventListener('abort', () => reject(cancelled()), { once: true });
      mount.append(node);
    });
    widgetReady = ready;
    return ready;
  }

  async function run(attempt) {
    try {
      await ensureLocalWidget(document, window);
      if (active !== attempt) return;
      const node = await getWidget(attempt);
      if (active !== attempt || node !== widget) return;
      await node.configure(configuration(endpoint.href, (input, init) => challengeFetch(attempt, input, init)));
      if (active !== attempt || node !== widget) return;
      window.clearTimeout(attempt.timer);
      attempt.timer = window.setTimeout(() => settle(attempt, failure('验证超时了，请重试。', 'login-altcha-timeout')), VERIFY_TIMEOUT);
      const options = { signal: attempt.controller.signal };
      const still = () => active === attempt && widget === node;
      const no = () => {
        if (!still()) return;
        const rate = attempt.status === 429;
        settle(attempt, failure(rate ? '验证尝试太频繁，请稍后重试。' : '验证未完成，请重试。',
          rate ? 'login-altcha-rate' : 'login-altcha-failed'));
      };
      let verifiedEvent = false, encoded = null;
      const ready = detail => {
        if (!still()) return;
        verifiedEvent = true;
        encoded ||= proofFrom(node, detail);
      };
      node.addEventListener('verified', event => {
        if (event.target === node) ready(event.detail);
      }, options);
      node.addEventListener('statechange', event => {
        if (event.target !== node || !still()) return;
        const state = event.detail?.state;
        if (state === 'verified') ready(event.detail);
        else if (state === 'error' || state === 'expired' || state === 'code') no();
      }, options);
      for (const type of ['expired', 'outofmemory', 'codechallenge']) {
        node.addEventListener(type, event => { if (event.target === node) no(); }, options);
      }
      // No network login occurs here. The original controller alone may use
      // the single successful proof when it submits its normal login request.
      let result;
      try { result = await node.verify({ controller: attempt.controller, concurrency: 1, minDuration: 110 }); }
      catch { no(); return; }
      if (!still()) return;
      if (verifiedEvent || node.getState?.() === 'verified') {
        encoded ||= proofFrom(node, result);
        if (encoded) {
          settle(attempt, null, encoded);
          return;
        }
      }
      no();
    } catch (err) {
      if (active === attempt) settle(attempt, err?.code ? err : failure('验证组件未能启动，请重试。'));
    }
  }

  function verify({ signal } = {}) {
    if (destroyed || signal?.aborted) return Promise.reject(cancelled());
    if (active) return active.promise;
    if (!endpoint || !root?.isConnected || !window.customElements || typeof window.fetch !== 'function') {
      return Promise.reject(failure('验证组件暂时不可用，请刷新页面。'));
    }
    if (!window.isSecureContext || !window.crypto?.subtle) {
      return Promise.reject(failure('当前页面不能运行安全验证，请使用 HTTPS 或本机地址。', 'login-altcha-insecure'));
    }
    if (typeof window.Worker !== 'function') {
      return Promise.reject(failure('当前浏览器不能运行验证，请换个浏览器重试。'));
    }
    const controller = new window.AbortController();
    const attempt = { controller, timer: 0, status: 0 };
    attempt.promise = new Promise((resolve, reject) => Object.assign(attempt, { resolve, reject }));
    active = attempt;
    status('正在验证…');
    signal?.addEventListener('abort', () => settle(attempt, cancelled()), { once: true, signal: controller.signal });
    attempt.timer = window.setTimeout(() => settle(attempt, failure('验证组件加载超时，请重试。', 'login-altcha-unavailable')), SCRIPT_TIMEOUT + 500);
    run(attempt);
    return attempt.promise;
  }

  function reset() {
    if (active) settle(active, cancelled());
    else {
      try { widget?.reset?.(); } catch { discardWidget(); }
      status('');
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    reset();
    discardWidget();
    mount = null;
    window?.removeEventListener('pagehide', destroy);
  }

  window?.addEventListener('pagehide', destroy, { once: true });
  return Object.freeze({ verify, reset, destroy });
}
