const API='/api/couple-wheel';
const PALETTES={
 neon:['#13234b','#1b3563','#142953','#173261','#1a2e58','#192d57','#173666','#172e5b'],
 castle:['#8473c6','#9b78cc','#9683d8','#9c83d0','#8c71c2','#aa8dd7','#927ac8','#a588d1'],
 dream:['#2e4f9b','#5276cc','#4c5eb7','#384d9d','#6687d5','#4158a9','#516dba','#394e9e'],
 mint:['#fff4db','#fffaf0','#fbefdc','#fffaf0','#fbefd7','#fff8eb','#fcf3da','#fff9ee'],
};
const KEYS=Object.keys(PALETTES);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const phone=matchMedia('(max-width: 640px)');
const zero=()=>performance.now();
const mod=(n,d)=>(n%d+d)%d;
const svgNS='http://www.w3.org/2000/svg';
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
function el(tag,cls,text){
  const e=document.createElement(tag);
  if(cls)e.className=cls;
  if(text!==undefined)e.textContent=text;
  return e;
}
function svg(tag,attrs={}){
  const e=document.createElementNS(svgNS,tag);
  for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));
  return e;
}
function button(text,cls,fn,label=text){
  const b=el('button',cls,text);b.type='button';
  b.setAttribute('aria-label',label);b.addEventListener('click',fn);return b;
}
function secureIndex(count){
  const a=new Uint32Array(1), limit=Math.floor(4294967296/count)*count;
  do{crypto.getRandomValues(a);}while(a[0]>=limit);
  return a[0]%count;
}
function spinEase(t){
  const ramp=.15, tail=1-ramp, area=ramp/2+tail/4;
  if(t<ramp)return t*t/(2*ramp*area);
  const q=(t-ramp)/tail;
  return (ramp/2+tail*(1-(1-q)**4)/4)/area;
}
function pctPoint(radius,angle){
  const r=angle*Math.PI/180;return [200+radius*Math.cos(r),200+radius*Math.sin(r)];
}
function sectorLabel(text,step,count){
  const chars=[...text];
  const width=88, height=Math.min(66,211*Math.sin(Math.min(90,step/2)*Math.PI/180)-4);
  const preferred=count>12?12:count>8?15:17;
  let size=preferred, columns=1;
  // Choose bounded radial lines: their ends stay outside the hub and inside the rim.
  for(;size>1;size-=.25){
    columns=Math.max(1,Math.floor(width/size));
    if(Math.ceil(chars.length/columns)*size*1.08<=height)break;
  }
  const lines=Math.ceil(chars.length/columns);
  // Balance the lines so the last one is not a lone glyph.
  columns=Math.ceil(chars.length/lines);
  return {size,parts:Array.from({length:Math.ceil(chars.length/columns)},(_,i)=>chars.slice(i*columns,(i+1)*columns).join(''))};
}
function cleanTheme(data){
  if(!Array.isArray(data?.themes))return [];
  return data.themes.slice(0,12).flatMap(theme=>{
    if(typeof theme?.id!=='string'||typeof theme?.name!=='string'||theme.enabled===false||!Array.isArray(theme.slots))return [];
    const slots=theme.slots.slice(0,24).flatMap(s=>typeof s?.fullText==='string'&&s.fullText.trim()?
      [{full:s.fullText}]:[]);
    const aliases={future:'neon',cyber:'neon',aurora:'neon',royal:'castle',dreamy:'dream',sky:'mint',garden:'mint'};
    const key=KEYS.includes(theme.id)?theme.id:aliases[theme.id];
    return slots.length?[{id:theme.id,name:theme.name,skin:key,slots}]:[];
  });
}
function putStyles(){
  if(document.getElementById('couple-wheel-style'))return;
  const css=el('link');css.id='couple-wheel-style';css.rel='stylesheet';css.href='/couple-wheel.css?v=park-5';document.head.append(css);
}
let have=null;
export function installCoupleWheel(trigger){
  if(have)return have;
  if(typeof trigger!=='function'||!trigger())return null;
  // The desktop slot remains the familiar card; the real game mounts only from here.
  have=mount(trigger);
  have.sync();
  return have;
}
function mount(trigger){
  const dialog=el('dialog','couple-wheel-host');dialog.id='coupleWheelDialog';dialog.setAttribute('aria-label','情侣大转盘');
  const page=el('main','couple-wheel-page');page.id='coupleWheelPage';page.hidden=true;
  const stage=el('section','wheel-stage');stage.dataset.wheelSkin='neon';stage.setAttribute('aria-label','情侣大转盘');
  const scenic=el('div','wheel-scenery');scenic.setAttribute('aria-hidden','true');
  const gloss=el('div','wheel-atmosphere');gloss.setAttribute('aria-hidden','true');
  const back=button('', 'wheel-back',()=>close(),'返回一起玩');
  const backIcon=svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true',focusable:false});
  backIcon.append(svg('path',{d:'M19.5 12h-15m6-6-6 6 6 6'}));back.append(backIcon);
  const eyebrow=el('span','wheel-eyebrow','情侣大冒险');
  const title=el('h1','wheel-title','情侣大转盘');title.tabIndex=-1;
  const result=el('div','wheel-result','正在读取转盘…');
  const speak=el('span','wheel-sr');speak.setAttribute('role','status');speak.setAttribute('aria-live','polite');speak.setAttribute('aria-atomic','true');
  const chassis=el('div','wheel-chassis');
  const ears=el('div','wheel-ears');ears.setAttribute('aria-hidden','true');ears.append(el('i'),el('i'));
  const pointer=el('div','wheel-pointer');pointer.setAttribute('aria-hidden','true');
  const rim=el('div','wheel-rim');rim.setAttribute('aria-hidden','true');
  const disk=svg('svg',{class:'wheel-disk',viewBox:'0 0 400 400',role:'group',tabindex:'0','aria-label':'转盘任务，按方向键查看完整文字'});
  const foot=el('div','wheel-pedestal');foot.setAttribute('aria-hidden','true');
  const go=button('GO','wheel-go',()=>spin(),'开始转盘');go.disabled=true;
  chassis.append(foot,ears,rim,disk,pointer,go);
  const failure=button('重新读取','wheel-retry',()=>load());failure.hidden=true;
  const switcher=button('换个转盘','wheel-theme-button',()=>openThemes());
  switcher.setAttribute('aria-haspopup','dialog');switcher.setAttribute('aria-expanded','false');switcher.setAttribute('aria-controls','coupleWheelThemes');switcher.disabled=true;
  const themeBackdrop=el('div','wheel-theme-cover');themeBackdrop.hidden=true;
  const themePanel=el('section','wheel-theme-sheet');themePanel.id='coupleWheelThemes';themePanel.tabIndex=-1;themePanel.hidden=true;
  themePanel.setAttribute('role','dialog');themePanel.setAttribute('aria-modal','true');themePanel.setAttribute('aria-labelledby','coupleWheelThemeTitle');
  const sheetTitle=el('h2','', '选择转盘');sheetTitle.id='coupleWheelThemeTitle';
  const pickList=el('div','wheel-theme-list');
  const done=button('关闭','wheel-sheet-close',()=>closeThemes(),'关闭主题选择');
  themePanel.append(sheetTitle,done,pickList);
  stage.append(scenic,gloss,back,eyebrow,title,result,chassis,failure,switcher,speak,themeBackdrop,themePanel);
  document.body.append(page,dialog);
  let view='',active=false,routerOwned=false,closingHost=false,themes=[],selected='',angle=0,run=0,raf=0,request=0,abort=null;
    const themeNow=()=>themes.find(t=>t.id===selected)||themes[0];
  let inspectIndex=-1;
  function inspect(i){
    const theme=themeNow();
    if(!theme||go.getAttribute('aria-busy')==='true'||!themePanel.hidden)return;
    inspectIndex=mod(i,theme.slots.length);
    const text=theme.slots[inspectIndex].full;
    show(text);
    speak.textContent=text;
  }
  disk.addEventListener('click',event=>{
    const sector=event.target.closest('[data-wheel-sector]');
    if(sector)inspect(Number(sector.getAttribute('data-wheel-sector')));
  });
  disk.addEventListener('keydown',event=>{
    const delta={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[event.key];
    if(!delta)return;
    event.preventDefault();
    inspect(inspectIndex===-1?0:inspectIndex+delta);
  });
  function pageClass(on){
    document.body.classList.toggle('couple-wheel-standalone',on);
    page.hidden=!on;
  }
  function present(focus=true){
    putStyles();
    if(phone.matches){
      if(dialog.open){closingHost=true;dialog.close();}
      page.append(stage);
      pageClass(true);
      view='phone';
    }else{
      pageClass(false);
      dialog.append(stage);
      if(!dialog.open)dialog.showModal();
      view='desktop';
    }
    active=true;
    if(focus)title.focus({preventScroll:true});
  }
  function closeView({restore=true}={}){
    if(!active)return;
    cancelAnimationFrame(raf);++run;go.removeAttribute('aria-busy');
    ++request;abort?.abort();abort=null;
    if(!themePanel.hidden)closeThemes(false);
    pageClass(false);
    if(dialog.open){closingHost=true;dialog.close();}
    active=false;view='';
    dialog.removeAttribute('data-active');
    themes=[];selected='';angle=0;disk.replaceChildren();disk.style.transform='';
    const card=trigger();
    if(restore&&card?.isConnected){
      card.focus({preventScroll:true});
      if(routerOwned){document.querySelector('#play')?.scrollIntoView({block:'start',behavior:'instant'});}
    }
    routerOwned=false;
  }
  function open(){
    if(active)return;
    if(phone.matches&&location.hash!=='#couple-wheel'){
      history.pushState({...history.state,coupleWheelOpen:true},'', '#couple-wheel');
      routerOwned=true;
    }else routerOwned=location.hash==='#couple-wheel';
    present();
    load();
  }
  function close(){
    if(!themePanel.hidden){closeThemes();return;}
    if(location.hash==='#couple-wheel'){
      if(history.state?.coupleWheelOpen){history.back();return;}
      history.replaceState({...history.state,coupleWheelOpen:false},'', '#play');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      return;
    }
    closeView();
  }
  function sync(){
    if(location.hash==='#couple-wheel'){if(!active)open();}
    else if(active&&routerOwned)closeView();
  }
  window.addEventListener('hashchange',sync);window.addEventListener('popstate',sync);
  phone.addEventListener('change',()=>{if(active)present(false);});
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  dialog.addEventListener('close',()=>{if(closingHost){closingHost=false;return;}if(active&&view==='desktop')close();});
  themeBackdrop.addEventListener('click',()=>closeThemes());
  stage.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();return;}
    if(themePanel.hidden||e.key!=='Tab')return;
    const choices=[done,...pickList.querySelectorAll('button')];
    const i=choices.indexOf(document.activeElement);
    if(i<0||!e.shiftKey&&i===choices.length-1||e.shiftKey&&i===0){e.preventDefault();choices[e.shiftKey?choices.length-1:0]?.focus();}
  });
  async function load(){
    if(!active)return;
    const ticket=++request;abort?.abort();abort=new AbortController();
    cancelAnimationFrame(raf);++run;
    go.disabled=true;switcher.disabled=true;failure.hidden=true;show('正在读取转盘…');
    try{
      const response=await fetch(API,{signal:abort.signal,credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw new Error('暂时无法读取转盘。');
      const next=cleanTheme(await response.json());
      if(!active||ticket!==request)return;
      themes=next;
      if(!themes.length){show('暂时没有开放的转盘');return;}
      select(themeNow().id,false);
    }catch(error){
      if(!active||ticket!==request||error.name==='AbortError')return;
      show(error.message||'暂时无法读取转盘。');failure.hidden=false;
    }
  }
  function skinOf(theme){return theme?.skin||KEYS[Math.max(0,themes.indexOf(theme))%KEYS.length];}
  function openThemes(){
    if(!themes.length||go.getAttribute('aria-busy')==='true')return;
    pickList.replaceChildren();
    for(const theme of themes){
      const entry=button(theme.name,'wheel-theme-choice',()=>select(theme.id,true));
      entry.dataset.swatch=skinOf(theme);entry.setAttribute('aria-pressed',String(theme.id===selected));
      pickList.append(entry);
    }
    switcher.setAttribute('aria-expanded','true');
    themeBackdrop.hidden=false;themePanel.hidden=false;
    (pickList.querySelector('[aria-pressed=true]')||done).focus();
  }
  function closeThemes(focus=true){
    themePanel.hidden=true;themeBackdrop.hidden=true;
    switcher.setAttribute('aria-expanded','false');
    if(focus&&!switcher.disabled)switcher.focus({preventScroll:true});
  }
  function show(text,announce=false,full=false){
    result.textContent=full?'任务：'+text:text;result.scrollTop=0;result.tabIndex=result.scrollHeight>result.clientHeight?0:-1;result.classList.toggle('wheel-result-full',full);
    if(announce){speak.textContent='抽中：'+text;}
  }
  function select(id,focus){
    const theme=themes.find(t=>t.id===id);
    if(!theme)return;
    ++run;cancelAnimationFrame(raf);selected=id;angle=0;title.textContent=theme.name;
    const skin=skinOf(theme);stage.dataset.wheelSkin=skin;
    stage.style.setProperty('--wheel-art','url("/couple-wheel-art/'+skin+'.webp")');
    inspectIndex=-1;disk.style.transform='rotate(0deg)';
    go.disabled=false;go.removeAttribute('aria-busy');switcher.disabled=false;
    switcher.title=theme.name;failure.hidden=true;
    draw(theme,skin);
    show('？？？');speak.textContent='';
    closeThemes(focus);
  }
  function draw(theme,skin){
    disk.replaceChildren();
    const defs=svg('defs');
    const light=svg('radialGradient',{id:'wheel-disc-lustre',cx:'33%',cy:'27%',r:'75%'});
    light.append(svg('stop',{offset:'0%','stop-color':'#fff','stop-opacity':'.25'}),
      svg('stop',{offset:'72%','stop-color':'#fff','stop-opacity':'0'}),
      svg('stop',{offset:'100%','stop-color':'#1e163f','stop-opacity':'.26'}));defs.append(light);
    const mint=skin==='mint', palette=PALETTES[skin];
    const n=theme.slots.length, step=360/n;
    for(let i=0;i<n;i++){
      const middle=-90+step*i;
      const start=middle-step/2,end=middle+step/2;
      const first=pctPoint(196,start), last=pctPoint(196,end);
      const sector=n===1?svg('circle',{cx:200,cy:200,r:196}):
        svg('path',{d:'M200 200 L'+first.join(' ')+' A196 196 0 '+(step>180?1:0)+' 1 '+last.join(' ')+' Z'});
      sector.setAttribute('data-wheel-sector',String(i));
      sector.setAttribute('fill',palette[i%palette.length]);
      sector.setAttribute('stroke',mint?'#eeb1a8':'#ffffff66');sector.setAttribute('stroke-width','1.4');
      disk.append(sector);
    }
    disk.prepend(defs);
    disk.append(svg('circle',{cx:200,cy:200,r:195,fill:'url(#wheel-disc-lustre)'}));
    for(let i=0;i<n;i++){
      const middle=-90+step*i, coords=pctPoint(148,middle);
      let rotation=mod(middle+180,360)-180;
      if(rotation>90)rotation-=180;else if(rotation<-90)rotation+=180;
      const {size,parts}=sectorLabel(theme.slots[i].full,step,n);
      const row=svg('text',{x:coords[0],y:coords[1],'text-anchor':'middle','dominant-baseline':'middle',
        class:'wheel-segment-label',transform:'rotate('+rotation+' '+coords.join(' ')+')',
        'data-wheel-sector':i,'font-size':size});
      parts.forEach((line,k)=>{
        const col=svg('tspan',{x:coords[0],dy:k?'1.08em':(-.54*(parts.length-1))+'em'});
        col.textContent=line;row.append(col);
      });
      disk.append(row);
    }
    disk.append(svg('circle',{cx:200,cy:200,r:185,fill:'none',stroke:mint?'#cf5d5760':'#ffffff65','stroke-width':'1.5'}));
    disk.append(svg('circle',{cx:200,cy:200,r:49,fill:'none',stroke:mint?'#e5898360':'#ffffff60','stroke-width':'4'}));
  }
  function pointerIndex(a,count){
    const step=360/count;
    return Math.floor(mod(-a+step/2,360)/step)%count;
  }
  function spin(){
    const theme=themeNow();
    if(!theme||go.disabled||go.getAttribute('aria-busy')==='true'||!themePanel.hidden)return;
    const n=theme.slots.length, index=secureIndex(n), previous=pointerIndex(angle,n);
    const end=angle+360*5+mod(-index*360/n-angle,360);
    const start=angle, started=zero(), duration=3400;
    const token=++run;go.setAttribute('aria-busy','true');switcher.disabled=true;speak.textContent='';
    show(theme.slots[previous].full);
    let shown=previous;
    const finish=()=>{
      angle=mod(end,360);disk.style.transform='rotate('+angle+'deg)';
      show(theme.slots[index].full,true,true);
      go.removeAttribute('aria-busy');switcher.disabled=false;
    };
    if(reduced.matches){finish();return;}
    function tick(now){
      if(token!==run||!active)return;
      const t=clamp((now-started)/duration,0,1);
      angle=start+(end-start)*spinEase(t);
      disk.style.transform='rotate('+angle+'deg)';
      const current=pointerIndex(angle,n);
      if(current!==shown){shown=current;show(theme.slots[current].full);}
      if(t<1)raf=requestAnimationFrame(tick);else finish();
    }
    raf=requestAnimationFrame(tick);
  }
  return {open,sync};
}

