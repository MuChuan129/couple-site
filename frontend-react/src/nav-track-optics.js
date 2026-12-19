// An exact allowlist of static public link words and vector outlines. No page
// screenshots, unbounded DOM walks, image decoding, or dynamically supplied text.
export const DESTINATIONS = Object.freeze(['#overview','#daily','#memories','#timeline','#play']);
const tracks = new WeakMap();
export const ALBUM_DESTINATIONS = Object.freeze(['book','swipe','ink']);
export function allowAlbumModeOptics(track,buttons) {
  if(!track.matches('#memories [data-album-mode-picker]') || buttons.length !== ALBUM_DESTINATIONS.length ||
     !buttons.every((b,i)=>b instanceof HTMLButtonElement && b.parentElement===track && b.dataset.albumMode===ALBUM_DESTINATIONS[i])) return false;
  tracks.set(track,{controls:buttons.slice(),album:true});
  return true;
}

export function allowNavigationOptics(nav, links) {
  if (nav.id || !nav.hasAttribute('data-space-nav-glass') || links.length !== DESTINATIONS.length ||
      !links.every((link,index)=>link instanceof HTMLAnchorElement && link.parentElement === nav &&
        link.getAttribute('href') === DESTINATIONS[index])) return false;
  tracks.set(nav, {controls:links.slice(),album:false});
  return true;
}
export function dropNavigationOptics(nav) { tracks.delete(nav); }
export function navigationPaper(nav) {
  return nav.closest('#spaceHeader')?.getAttribute('data-mood-tone') === 'dark' ? '#262d43' : '#f6f2eb';
}

export function paintPublicNav(back, nav) {
  if(!tracks.has(nav)&&!nav.matches('.lg-segments')) return;
  const box=nav.getBoundingClientRect();
  back.save();
  back.fillStyle=navigationPaper(nav);
  back.fillRect(-25,-36,box.width+50,box.height+82);
  const local=getComputedStyle(nav).backgroundColor;
  back.fillStyle=local;
  back.beginPath();
  back.roundRect(0,0,box.width,box.height,box.height/2);
  back.fill();
  back.restore();
  // The lens refracts the rail; original accessible text and icons stay above it.
}

export function mirrorOnlyNavPaper(ctx, nav, bounds, reach) {
  if(!tracks.has(nav)&&!nav.matches('.lg-segments')) return;
  ctx.save();
  ctx.fillStyle=navigationPaper(nav);
  ctx.fillRect(-reach,-reach,bounds.width+reach*2,bounds.height+reach*2);
  ctx.restore();
}
