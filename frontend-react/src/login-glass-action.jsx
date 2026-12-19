import {glassButtonProps,registerAlbumOptics} from './album-paper-optics';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { GlassActionButton } from './vendor/liquid-glass/glass-action-button';
import { prepareAlbumGlassEngine } from './vendor/liquid-glass/engine';
import { loginCircle } from './login-safe-wave';

const slot=document.querySelector('#login #loginActionSlot');
if(slot){
  // Only numbers enter the official wave function. No form/photo/page handles.
  window.CoupleLoginMotion=Object.freeze({circle:loginCircle});
  bind(slot);
}

function bind(slot){
  const initial=slot.querySelector('button#loginBtn');
  if(!initial)return;
  const prefs=['(prefers-reduced-motion: reduce)','(forced-colors: active)'].map(q=>matchMedia(q));
  let near=false,starting=false,prepared=false,activeRoot,container,button;
  const request = () => new Promise((resolve,reject)=>{
    const detail={claim:work=>Promise.resolve(work).then(resolve,reject)};
    // The original controller alone may read the forms/issue the actual requests.
    const handled=slot.dispatchEvent(new CustomEvent('couple-login-action',{detail,cancelable:true}));
    if(handled)reject(new Error('登录还未准备好'));
  });
  const restore=()=>{
    if(!activeRoot)return;
    const focus=document.activeElement===button;
    if(button)button.removeAttribute('id');
    activeRoot.unmount();
    container.replaceWith(initial);
    activeRoot=container=button=null;
    if(focus)initial.focus({preventScroll:true});
  };
  const update=()=>{
    if(slot.hasAttribute('data-login-busy')||slot.closest('#login')?.hidden)return;
    if(prefs.some(q=>q.matches)){restore();return;}
    if(!near||activeRoot)return;
    if(!prepared){
      if(starting)return;
      starting=true;
      const warm=()=>prepareAlbumGlassEngine().finally(()=>{prepared=true;update()});
      if('requestIdleCallback' in window)requestIdleCallback(warm,{timeout:800});else setTimeout(warm,0);
      return;
    }
    const focus=document.activeElement===initial;
    container=document.createElement('div');
    container.className='login-official-action-root';
    registerAlbumOptics(container);
    slot.append(container);
    activeRoot=createRoot(container);
    flushSync(()=>activeRoot.render(
      <GlassActionButton size="lg" {...glassButtonProps} className="login-official-action"
        data-official-login-action="" onAction={request}
        pendingLabel="正在验证…" successLabel="进入空间"
        errorLabel="打开我们的空间">
        打开我们的空间
      </GlassActionButton>
    ));
    button=container.querySelector('button[data-official-login-action]');
    if(!button){activeRoot.unmount();container.remove();activeRoot=container=null;return;}
    initial.remove();
    button.id='loginBtn';
    if(focus)button.focus({preventScroll:true});
  };
  const changes=new MutationObserver(update);
  changes.observe(slot,{attributes:true,attributeFilter:['data-login-busy']});
  if(slot.closest('#login'))changes.observe(slot.closest('#login'),{attributes:true,attributeFilter:['hidden']});
  prefs.forEach(query=>query.addEventListener('change',update));
  if('IntersectionObserver' in window){
    const watch=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)){watch.disconnect();near=true;update();}
    });
    watch.observe(slot);
  }else{near=true;update();}
}
