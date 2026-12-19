// This module is the only image source for the album GlassButton build.
// It receives numbers, not references to any page image or bitmap.
// One clear-glass setting for action, plain and grouped buttons.
export const glassButtonProps=Object.freeze({material:'clear',tint:0.75});
const hosts = new WeakSet();
const controls = new WeakSet();

export function registerAlbumOptics(container,{useSelf=false}={}) {
  const targets=useSelf?controls:hosts;
  targets.add(container);
  return () => targets.delete(container);
}
export function albumOpticsFor(button) {
  const own=controls.has(button)||!!button.closest('.lg-kit'),slot=own?button:button.parentElement;
  if(!slot||(!own&&!hosts.has(slot)))return null;
  const { left, top, width, height } = slot.getBoundingClientRect();
  if (!Number.isFinite(left + top + width + height) || width <= 0 || height <= 0) return null;
  return { left, top, width, height };
}

function syntheticPaper(ctx, box, origin, region) {
  const x = box.left - origin.left;
  const y = box.top - origin.top;
  const w = box.width;
  const h = box.height;
  // These are fixed, synthetic matte-paper tones, not sampled from a DOM/CSS background.
  const paper = ctx.createLinearGradient(x, y, x + w, y + h);
  paper.addColorStop(0,'#fffef9');
  paper.addColorStop(.48,'#f3f1e9');
  paper.addColorStop(1,'#e5e2d8');
  ctx.save();
  ctx.fillStyle = paper;
  ctx.fillRect(region.left - origin.left, region.top - origin.top,
    region.right - region.left, region.bottom - region.top);
  ctx.restore();
}

export function drawNeutralPaper(ctx, geometry, { origin, region }) {
  syntheticPaper(ctx, geometry, origin, region);
}

export function mirrorNeutralPaper(ctx, geometry, box, reach) {
  syntheticPaper(ctx, geometry, box, {
    left: box.left - reach, top: box.top - reach,
    right: box.left + box.width + reach, bottom: box.top + box.height + reach,
  });
}
