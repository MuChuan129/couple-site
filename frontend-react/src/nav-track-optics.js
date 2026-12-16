// An exact allowlist of static public link words and vector outlines. No page
// screenshots, unbounded DOM walks, image decoding, or dynamically supplied text.
export const DESTINATIONS = Object.freeze(['#overview','#daily','#memories','#timeline','#play']);
const WORDS = Object.freeze(['首页','日常','相册','时间线','一起玩']);
const paths = [
  'm3.5 10 8.5-7 8.5 7v10H15v-5.5H9V20H3.5z',
  'M8 3.5v4m8-4v4m-12 3h16m-11 4.5h.1m5.4 0h.1',
  'm4.5 15.8 5-4 3.1 2.7 2.9-3 4.5 4.2',
  'M7 4.5v15m4-13h8m-8 5.5h8m-8 5.5h4',
  'M8 7h8c3 0 4.3 2.8 5.1 6.4.8 3.6-1.3 4.8-3 3.4L15.5 15h-7l-2.6 1.8c-1.7 1.4-3.8.2-3-3.4C3.7 9.8 5 7 8 7Zm.1 2.5v4m-2-2h4m5.4 0h.1m2 1.4h.1',
];
const tracks = new WeakMap();
let glyphs;

export function allowNavigationOptics(nav, links) {
  if (nav.id || !nav.hasAttribute('data-space-nav-glass') || links.length !== DESTINATIONS.length ||
      !links.every((link,index)=>link instanceof HTMLAnchorElement && link.parentElement === nav &&
        link.getAttribute('href') === DESTINATIONS[index])) return false;
  tracks.set(nav, links.slice());
  return true;
}
export function dropNavigationOptics(nav) { tracks.delete(nav); }
export function navigationPaper(nav) {
  return nav.closest('#spaceHeader')?.getAttribute('data-mood-tone') === 'dark' ? '#262d43' : '#f6f2eb';
}

function icon(ctx, index, x, y, w, h, ink) {
  if (w<1 || h<1) return;
  glyphs ??= paths.map(path=>new Path2D(path));
  ctx.save();
  ctx.translate(x,y); ctx.scale(w/24,h/24);
  ctx.strokeStyle=ink; ctx.lineWidth=1.75; ctx.lineCap='round'; ctx.lineJoin='round';
  ctx.stroke(glyphs[index]);
  if(index===1 || index===2){
    ctx.beginPath(); ctx.roundRect(4,index===1?5.5:4.5,16,index===1?14.5:15,2);ctx.stroke();
    if(index===2){ctx.beginPath();ctx.arc(9,9,1.4,0,2*Math.PI);ctx.stroke();}
  }
  if(index===3) for(const y of [6.5,12,17.5]){
    ctx.beginPath();ctx.arc(7,y,1.25,0,2*Math.PI);ctx.stroke();
  }
  ctx.restore();
}

export function paintPublicNav(back, front, nav, selectedColor, through) {
  const links=tracks.get(nav);
  if(!links) return;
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
  for(const [i,link] of links.entries()){
    const label=link.querySelector(':scope > span:not([data-glass-highlight])');
    const vector=link.querySelector(':scope > .site-icon');
    if(link.parentElement!==nav || !label) continue;
    const st=getComputedStyle(label), rect=label.getBoundingClientRect(), svg=vector?.getBoundingClientRect();
    if(rect.width<1 || rect.height<1) continue;
    const font=[st.fontStyle,st.fontWeight,st.fontSize,st.fontFamily].join(' ');
    for(const [ctx,ink] of [[back,through(st.color)],[front,selectedColor]]) {
      ctx.save();
      ctx.font=font;
      ctx.fillStyle=ink;
      ctx.textBaseline='middle';
      ctx.textAlign='left';
      ctx.fillText(WORDS[i],rect.left-box.left,rect.top-box.top+rect.height/2,rect.width);
      if(svg) icon(ctx,i,svg.left-box.left,svg.top-box.top,svg.width,svg.height,ink);
      ctx.restore();
    }
  }
}

export function mirrorOnlyNavPaper(ctx, nav, bounds, reach) {
  if(!tracks.has(nav)) return;
  ctx.save();
  ctx.fillStyle=navigationPaper(nav);
  ctx.fillRect(-reach,-reach,bounds.width+reach*2,bounds.height+reach*2);
  ctx.restore();
}
