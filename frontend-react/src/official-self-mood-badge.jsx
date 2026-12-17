import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {GlassBadge} from './vendor/liquid-glass/glass-badge';
import {moodBadgeGlyph} from './mood-badge-glyphs';
import {prepareAlbumGlassEngine,getGlassEngine} from './vendor/liquid-glass/engine';

export function mountOfficialSelfMoodBadge(){
  document.querySelectorAll('#spaceHeader [data-identity-mood-badge]').forEach(mountBadge);
}

function mountBadge(host){
  const fallback=host?.querySelector('.self-mood-badge-native');
  if(!fallback)return;
  const slot=document.createElement('span');
  slot.className='self-mood-badge-slot'; slot.hidden=true; host.append(slot);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const forced=matchMedia('(forced-colors: active)');
  let root,last='',engine=false,preparing=false,failed=false;
  const native=()=>{
    slot.hidden=true; fallback.hidden=false; last='';
    const old=root;root=null;old?.unmount();
  };
  const render=()=>{
    const label=host.dataset.moodLabel?.trim();
    if(!label||host.hidden||reduced.matches||forced.matches||failed){if(root)native();return;}
    if(!preparing){
      preparing=true;
      prepareAlbumGlassEngine().then(()=>{engine=!!getGlassEngine();if(engine)render();}).catch(()=>{});
    }
    const glyph=host.dataset.moodGlyph||'unset';
    const key=(engine?'gpu:':'css:')+(host.dataset.badgeTheme||'neutral')+':'+glyph+':'+label;
    if(last===key)return;
    try{
      root??=createRoot(slot,{onUncaughtError:()=>queueMicrotask(()=>{failed=true;native();})});
      last=key;
      slot.hidden=false;
      flushSync(()=>root.render(<GlassBadge key={key} className="self-mood-badge-optic" tint={.79} speed={.17} glyph={moodBadgeGlyph(glyph)}>{label}</GlassBadge>));
      fallback.hidden=true;
    }catch{failed=true;native();}
  };
  new MutationObserver(render).observe(host,{attributes:true,attributeFilter:['hidden','data-mood-label','data-badge-theme','data-mood-glyph']});
  for(const mq of [reduced,forced])mq.addEventListener('change',render);
  render();
}
