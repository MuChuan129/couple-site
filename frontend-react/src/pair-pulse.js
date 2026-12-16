// Decorative feedback only. The original pairing controller decides whether
// a poke actually succeeded and emits a detail-free event on #app.
const installed = new WeakMap();
const SVG = 'http://www.w3.org/2000/svg';
const PULSE = 'couple:poke-pulse';
const TRACK_HEIGHT = 20;
const AXIS_Y = 10;
const PULSE_TONES = [
  { id: 'orange', light: ['#b54821', '#fff1d9', '#ff9b62'], dark: ['#ffc99d', '#fff4df', '#ffd1a6'] },
  { id: 'green', light: ['#1d764b', '#edffda', '#7ce19a'], dark: ['#a4f3ad', '#f0ffdf', '#b9ffc3'] },
  { id: 'amber', light: ['#886119', '#fff4c4', '#ffc755'], dark: ['#ffdb80', '#fff5c9', '#ffe39a'] },
  { id: 'violet', light: ['#7048af', '#f5eaff', '#c49bff'], dark: ['#ebccff', '#fbf0ff', '#ebc2ff'] },
];
const bound = (value, low, high) => Math.max(low, Math.min(high, value));
const toPixel = value => Math.round(value * 100) / 100;

// One continuous stroke from the feathers up through the heart to the tip.
// The heart meets the shaft only at its two open lower ends, never across them.
export function pairHeartGeometry(width = 28) {
  width = toPixel(width);
  if (!Number.isFinite(width) || width < 9) return null;
  const middle = width / 2;
  const scale = Math.min(1, width / 28);
  const left = toPixel(Math.min(4.55, width * .12));
  const tipInset = Math.min(1.1, Math.max(.72, width * .045));
  const right = toPixel(width - tipInset);
  const xAt = x => toPixel(middle + x * scale);
  const yAt = y => toPixel(AXIS_Y + y * scale);
  const heartPoint = (x, y) => xAt(x) + ' ' + yAt(y);
  const wing = 3.65 * scale;
  const waveLimit = xAt(-7.5);
  const waveRoom = waveLimit - left;
  const waveGap = Math.min(2.5, waveRoom * .20);
  const waveTail = Math.min(2.1, waveRoom * .13);
  const waveWidth = Math.min(8.5, waveRoom - waveGap - waveTail);
  const waveStart = waveLimit - waveGap - waveWidth;
  const waveRise = Math.min(1, Math.max(.28, waveWidth / 4.5));
  const pattern = [[0, 0], [.18, 0], [.34, -2.7], [.50, 2.45], [.66, -1.40], [.87, 0], [1, 0]];
  const wave = start => 'H' + toPixel(start) + pattern.slice(1).map(([x, y]) =>
    'L' + toPixel(start + x * waveWidth) + ' ' + toPixel(AXIS_Y + y * waveRise)).join('');
  const otherWaveStart = width - waveStart - waveWidth;
  const track = 'M' + left + ' ' + AXIS_Y + wave(waveStart) +
    'H' + xAt(-2.55) +
    'C' + heartPoint(-5.1, -1.1) + ' ' + heartPoint(-7.35, -3.4) + ' ' + heartPoint(-7.35, -5.15) +
    'C' + heartPoint(-7.35, -7.45) + ' ' + heartPoint(-5.38, -8.32) + ' ' + heartPoint(-3.72, -8.06) +
    'C' + heartPoint(-2.08, -8.05) + ' ' + heartPoint(-.55, -7.0) + ' ' + heartPoint(0, -5.63) +
    'C' + heartPoint(.74, -7.20) + ' ' + heartPoint(2.33, -8.37) + ' ' + heartPoint(4.00, -8.36) +
    'C' + heartPoint(6.25, -8.36) + ' ' + heartPoint(7.5, -6.88) + ' ' + heartPoint(7.4, -5.05) +
    'C' + heartPoint(7.38, -3.38) + ' ' + heartPoint(5.1, -1.13) + ' ' + heartPoint(2.55, 0) +
    wave(otherWaveStart) + 'H' + right;
  const featherBack = toPixel(Math.max(.72, left - 3.82 * scale));
  const featherMiddle = toPixel(featherBack + (left - featherBack) * .44);
  const firstFeather = toPixel(AXIS_Y - wing);
  const secondFeather = toPixel(AXIS_Y + wing);
  const arrowBack = toPixel(Math.max(width - waveStart + .28 * scale, right - 5.3 * scale));
  const closure = 'M' + featherBack + ' ' + firstFeather +
    'L' + left + ' ' + AXIS_Y + 'L' + featherBack + ' ' + secondFeather +
    'L' + featherMiddle + ' ' + AXIS_Y + 'Z' +
    'M' + arrowBack + ' ' + yAt(-3.25) +
    'L' + right + ' ' + AXIS_Y + 'L' + arrowBack + ' ' + yAt(3.25);
  return { width, height: TRACK_HEIGHT, track, closure, left, right, endpointRadius: 0 };
}

function svgNode(name, attrs) {
  const el = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

function isVisible(svg, app, bond) {
  if (!svg.isConnected || !app.contains(svg) || document.hidden ||
      svg.closest('[hidden],[inert]') || getComputedStyle(bond).opacity === '0') return false;
  const rect = svg.getBoundingClientRect();
  const viewport = window.visualViewport;
  const x = viewport?.offsetLeft || 0, y = viewport?.offsetTop || 0;
  const right = x + (viewport?.width || window.innerWidth);
  const bottom = y + (viewport?.height || window.innerHeight);
  return rect.width > 0 && rect.height > 0 && rect.right > x && rect.left < right &&
    rect.bottom > y && rect.top < bottom && getComputedStyle(svg).visibility === 'visible';
}

export function mountPairPulse() {
  const app = document.getElementById('app');
  if (!app || typeof matchMedia !== 'function') return;
  if (installed.has(app)) return installed.get(app);

  const bond = app.querySelector('#spacePairBond');
  // The decorative SVG lives under the fixed pairing slot, never under either button.
  const svg = bond?.matches('svg[data-pair-heartbeat]') ? bond : bond?.querySelector('svg[data-pair-heartbeat]');
  const track = svg?.querySelector(':scope > path[data-pair-heartbeat-track]');
  const closure = svg?.querySelector(':scope > path[data-pair-heartbeat-closure]');
  if (!bond || !svg || !track || !closure) return;
  const [leftDot, rightDot] = svg.querySelectorAll(':scope > [data-pair-heartbeat-endpoint]');

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const contrast = matchMedia('(forced-colors: active)');
  const listeners = new AbortController();
  const { signal } = listeners;
  let active = null;
  let trackWidth = 0, lastTone = -1;

  function setTrackWidth(width) {
    width = toPixel(width);
    if (width === trackWidth && trackWidth > 0) return true;
    const geometry = pairHeartGeometry(width);
    if (!geometry) {
      stop();
      return false;
    }
    stop();
    trackWidth = geometry.width;
    svg.setAttribute('viewBox', '0 0 ' + geometry.width + ' ' + geometry.height);
    track.setAttribute('d', geometry.track);
    closure.setAttribute('d', geometry.closure);
    leftDot?.setAttribute('cx', String(geometry.left));
    rightDot?.setAttribute('cx', String(geometry.right));
    leftDot?.setAttribute('r', String(geometry.endpointRadius));
    rightDot?.setAttribute('r', String(geometry.endpointRadius));
    return true;
  }

  function measureTrack() {
    return setTrackWidth(bond.getBoundingClientRect().width);
  }

  const resize = typeof ResizeObserver === 'function'
    ? new ResizeObserver(([entry]) => { if (!signal.aborted) setTrackWidth(entry.contentRect.width); })
    : null;
  if (resize) resize.observe(bond);
  else window.addEventListener('resize', measureTrack, { signal });
  // Pairing renders both cards and reveals the bond in one task. Match the new
  // width before its first paint instead of waiting for the ResizeObserver tick.
  const reveal = typeof MutationObserver === 'function' ? new MutationObserver(() => {
    if (signal.aborted) return;
    if (bond.hidden) stop();
    else measureTrack();
  }) : null;
  reveal?.observe(bond, { attributes: true, attributeFilter: ['hidden'] });
  measureTrack();

  function stop(expected = active) {
    if (!expected || active !== expected) return;
    active = null;
    clearTimeout(expected.timer);
    expected.mutations?.disconnect();
    expected.intersection?.disconnect();
    for (const animation of expected.animations) animation.cancel();
    expected.group.remove();
  }

  function onPulse(event) {
    if (event.target !== app || event.detail != null) return;
    stop();
    if (track.parentElement !== svg || closure.parentElement !== svg || !isVisible(svg, app, bond) || !measureTrack()) return;
    const d = track.getAttribute('d');
    if (!d) return;
    let length;
    try { length = track.getTotalLength(); } catch { return; }
    if (!Number.isFinite(length) || length < 2) return;

    const group = svgNode('g', {
      'data-pair-pulse-effect': '', 'aria-hidden': 'true', focusable: 'false', 'pointer-events': 'none',
    });
    const effect = { group, animations: [], mutations: null, intersection: null, timer: 0 };
    active = effect;
    svg.append(group);

    const staticOnly = reduced.matches || contrast.matches || typeof group.animate !== 'function';
    const staticInk = contrast.matches ? 'currentColor' : '#cf577b';
    const start = () => {
      const dot = track.getPointAtLength(length * .54);
      group.append(svgNode('circle', { cx: dot.x, cy: dot.y, r: 1.65, fill: staticInk, opacity: .9 }));
      effect.timer = setTimeout(() => stop(effect), 185);
    };

    try {
      if (staticOnly) {
        start();
      } else {
        // Sample only presentation tone. Colors and jitter are local decoration.
        const dark = Boolean(svg.closest('[data-mood-tone="dark"]'));
        const roll = Math.floor(Math.random() * (PULSE_TONES.length - (lastTone < 0 ? 0 : 1)));
        lastTone = roll >= lastTone && lastTone >= 0 ? roll + 1 : roll;
        const tone = PULSE_TONES[lastTone];
        const colors = entry => dark ? entry.dark : entry.light;
        const [glow, core] = colors(tone);
        group.setAttribute('data-pair-pulse-tone', tone.id);
        const duration = trackWidth >= 96 ? 810 : 780;
        const travel = (width, dash, color, opacity, delay) => {
          const line = svgNode('path', {
            d, fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linecap': 'butt',
            'stroke-linejoin': 'round', 'stroke-dasharray': dash + ' ' + (length + dash + 2),
          });
          line.style.opacity = '0';
          group.append(line);
          effect.animations.push(line.animate([
            { strokeDashoffset: dash + 'px', opacity: 0, offset: 0 },
            { strokeDashoffset: (dash - (length + dash) * .11) + 'px', opacity, offset: .11 },
            { strokeDashoffset: (dash - (length + dash) * .87) + 'px', opacity, offset: .87 },
            { strokeDashoffset: -length + 'px', opacity: 0, offset: 1 },
          ], { duration, delay, easing: 'linear', fill: 'both' }));
        };
        const dash = Math.max(5.5, Math.min(28, length * .19));
        travel(3.28, dash, glow, .99, 0);
        travel(1.54, dash * .72, core, .99, 12);

        const narrow = trackWidth < 30;
        const count = narrow ? 10 : trackWidth < 85 ? 11 : 12;
        const order = PULSE_TONES.slice();
        for (let j = order.length - 1; j > 0; j--) {
          const k = Math.floor(Math.random() * (j + 1));
          [order[j], order[k]] = [order[k], order[j]];
        }
        for (let i = 0; i < count; i++) {
          const portion = .20 + (i + .24 + .44 * Math.random()) / count * .74;
          const point = track.getPointAtLength(length * portion);
          const radius = (narrow ? .71 : .85) + Math.random() * (narrow ? .33 : .56);
          const rim = .48;
          const safe = radius + rim / 2 + 1.05;
          const x = bound(point.x, safe, trackWidth - safe);
          const y = bound(point.y, safe, TRACK_HEIGHT - safe);
          const horizontal = (i % 2 ? 1 : -1) * (1.35 + Math.random() * (narrow ? 2.1 : 5.7));
          const vertical = (i % 4 === 2 || y - safe < 2.7 ? 1 : -1) * (2.75 + Math.random() * 4.5);
          // Each visible point, including its edge, stays in this 20px strip.
          const dx = bound(horizontal, safe - x, trackWidth - safe - x);
          const dy = bound(vertical, safe - y, TRACK_HEIGHT - safe - y);
          const lift = scale => 'translate(' + (dx * scale) + 'px, ' + (dy * scale) + 'px)';
          const delay = Math.round(duration * portion - 28 + Math.random() * 18);
          const life = Math.min((narrow ? 119 : 153) + Math.round(Math.random() * 64), duration + 16 - delay);
          const speck = order[i % order.length];
          const [rimInk, , fill] = colors(speck);
          const particle = svgNode('circle', {
            'data-pair-pulse-particle': speck.id,
            cx: x, cy: y, r: radius, fill, stroke: rimInk, 'stroke-width': rim,
          });
          particle.style.transformBox = 'fill-box';
          particle.style.transformOrigin = 'center';
          particle.style.opacity = '0';
          group.append(particle);
          effect.animations.push(particle.animate([
            { opacity: 0, transform: 'scale(.42)', offset: 0 },
            { opacity: 1, transform: lift(.24) + ' scale(1)', offset: .24 },
            { opacity: .82, transform: lift(.60) + ' scale(.84)', offset: .59 },
            { opacity: 0, transform: lift(1) + ' scale(.32)', offset: 1 },
          ], { duration: life, delay, easing: 'ease-out', fill: 'both' }));
        }
        Promise.allSettled(effect.animations.map(animation => animation.finished)).then(() => stop(effect));
        effect.timer = setTimeout(() => stop(effect), 1060);
      }
    } catch {
      for (const animation of effect.animations.splice(0)) animation.cancel();
      group.replaceChildren();
      try { start(); } catch { stop(effect); return; }
    }

    const check = () => {
      if (active === effect && (!bond.contains(svg) || track.parentElement !== svg || closure.parentElement !== svg || !isVisible(svg, app, bond))) stop(effect);
    };
    // Track only the active feature's public display state, never profile fields.
    if (typeof MutationObserver === 'function') {
      effect.mutations = new MutationObserver(check);
      effect.mutations.observe(svg, { childList: true, attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
      for (let el = bond; el; el = el.parentElement) {
        effect.mutations.observe(el, { childList: true, attributes: true, attributeFilter: ['hidden', 'inert', 'style', 'class'] });
        if (el === app) break;
      }
    }
    if (typeof IntersectionObserver === 'function') {
      effect.intersection = new IntersectionObserver(([entry]) => {
        if (active === effect && !entry.isIntersecting) stop(effect);
      });
      effect.intersection.observe(svg);
    }
  }

  function unmount() {
    if(installed.get(app)!==unmount)return;
    listeners.abort();
    resize?.disconnect();
    reveal?.disconnect();
    reduced.removeEventListener?.('change', cancelCurrent);
    contrast.removeEventListener?.('change', cancelCurrent);
    stop();
    installed.delete(app);
  }
  function cancelCurrent() { stop(); }

  app.addEventListener(PULSE, onPulse, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  }, { signal });
  window.addEventListener('pagehide', cancelCurrent, { signal });
  reduced.addEventListener?.('change', cancelCurrent);
  contrast.addEventListener?.('change', cancelCurrent);
  installed.set(app, unmount);
  return unmount;
}
