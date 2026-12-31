import * as THREE from 'three';
import { GLTFLoader } from './loaders/GLTFLoader.js';
import { area, cameraArm, createPaws, furniture, ground, move } from './home-walk.mjs';

const clamp = THREE.MathUtils.clamp;
const problem = userMessage => Object.assign(new Error(userMessage),{userMessage});
const privateURL = name => new URL(name, import.meta.url);

async function readModel(name,signal,progress) {
  const response = await fetch(privateURL(name),{ signal, cache:'no-store' });
  if (response.status === 401) throw problem('登录已过期，重新登录后再来找小猫吧。');
  if (!response.ok) throw Object.assign(problem('本地模型未准备好，稍后再试。'),{httpStatus:response.status});
  const size=Number(response.headers.get('X-Model-Bytes'));
  let bytes;
  if(response.body?.getReader && Number.isSafeInteger(size) && size>0 && size<=64*1024*1024){
    const reader=response.body.getReader(), buffer=new Uint8Array(size);
    let offset=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      buffer.set(value,offset);
      offset+=value.length;
      progress(offset/size);
    }
    if(offset!==size)throw problem('场景下载中断，请关闭后重试。');
    bytes=buffer.buffer;
  }else bytes=await response.arrayBuffer();
  progress(1);
  signal.throwIfAborted();
  const manager = new THREE.LoadingManager();
  // The build only accepts self-contained GLBs. Do not follow remote texture references.
  manager.setURLModifier(url => {
    if (/^(blob:|data:)/.test(url)) return url;
    throw problem('场景包含不支持的外部资源。');
  });
  return new GLTFLoader(manager).parseAsync(bytes,'');
}

function release(root) {
  const disposed = new Set();
  function drop(obj) {
    if (!obj || disposed.has(obj)) return;
    disposed.add(obj);
    obj.dispose?.();
    if (obj.isTexture) obj.image?.close?.();
  }
  root.traverse(o => {
    drop(o.geometry);
    drop(o.skeleton);
    drop(o.shadow);
    for (const mat of [o.material].flat()) {
      if (!mat) continue;
      for (const value of Object.values(mat)) if (value?.isTexture) drop(value);
      drop(mat);
    }
  });
}

function daylight(scene,house,renderer,warm) {
  const sky = new THREE.HemisphereLight(warm?0xe8f1ff:0xfff7ed,warm?0xc9b19e:0xd2c6bf,warm?1.54:1.79);
  const sun = new THREE.DirectionalLight(warm?0xffefde:0xffedd5,warm?.83:1.30);
  sun.position.set(6.6,7.6,-3.8);
  sun.target.position.set(2.5,0,-.7);
  scene.add(sun.target);
  // Static furnishings share one cached depth pass. Roofs and solid shell walls
  // do not cast: the source uses indirect interior lighting and multiple windows.
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;
  renderer.shadowMap.needsUpdate=true;
  sun.castShadow=true;
  sun.shadow.mapSize.setScalar(innerWidth<760?1024:2048);
  Object.assign(sun.shadow.camera,{left:-5.5,right:5.5,top:5.5,bottom:-5.5,near:.4,far:17});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias=-.00025;
  sun.shadow.normalBias=.006;
  house.traverse(o=>{
    if(!o.isMesh)return;
    const n=o.material.name;
    o.receiveShadow=true;
    o.castShadow=!/^(Stair_|BR_(Eggshell|Glazed|Daylight)|LIV_(SUN_WindowGlass|Porcelain|Plaster|EtchedGlass)|暖灰|铁|象牙白|旧乳胶漆|斑驳水泥|扣板|铜门)/.test(n);
  });
  const windowLight = new THREE.DirectionalLight(0xd7eaff,warm?.51:.69);
  windowLight.position.set(-4,2,3);
  const lamp = new THREE.PointLight(0xffba72,1.9,2.5);
  lamp.position.set(3.5,-.65,.63);
  scene.add(sky,sun,windowLight,lamp);

  // Single alpha surface for contact shadows; never sample the site or personal pictures.
  const pad = document.createElement('canvas');
  pad.width=640;pad.height=1024;
  const ctx=pad.getContext('2d');
  ctx.fillStyle='#24191a';
  ctx.filter='blur(10px)';
  ctx.globalAlpha=.26;
  for (const [left,right,front,back] of furniture) {
    ctx.fillRect(left*640/5.25,(front+4.95)*1024/8.60,(right-left)*640/5.25,(back-front)*1024/8.60);
  }
  const decal = (map,width,height) => {
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(width,height),
      new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false}));
    mesh.rotation.x=-Math.PI/2;
    scene.add(mesh);
    return mesh;
  };
  const floor = decal(new THREE.CanvasTexture(pad),5.25,8.60);
  floor.position.set(2.625,.002,-.65);
  const spot=document.createElement('canvas');
  spot.width=spot.height=96;
  const pen=spot.getContext('2d'), ink=pen.createRadialGradient(48,48,0,48,48,48);
  ink.addColorStop(0,'rgba(29,15,10,.61)');
  ink.addColorStop(.5,'rgba(34,17,10,.33)');
  ink.addColorStop(1,'rgba(40,20,12,0)');
  pen.fillStyle=ink;
  pen.fillRect(0,0,96,96);
  return decal(new THREE.CanvasTexture(spot),.46,.8);
}

const loopPreview=new Set(['idle','walk','tail']);
const holdPreview=new Set(['sit','sleep']);
const viewAngles={front:0,side:-Math.PI/2,back:Math.PI,face:0};

// One preview state on the existing gameplay mixer. Pause/rate never touch movement,
// room effects or the main RAF loop; moving or jumping supersedes a manual pose.
function catTools(dialog,actions,signal,photo) {
  const pane=dialog.querySelector('#homeCatTools'), trigger=dialog.querySelector('[data-home-tools]');
  const actionButtons=[...pane.querySelectorAll('[data-cat-action]')];
  const viewButtons=[...pane.querySelectorAll('[data-cat-view]')];
  const pause=pane.querySelector('[data-cat-pause]'), speed=pane.querySelector('[data-cat-speed]');
  const note=pane.querySelector('.home-cat-feedback');
  const rates=[1,1.5,2,.5];
  const state={name:null,view:'free',paused:false,rate:1,revision:0};
  const listen=(el,event,fn)=>el.addEventListener(event,fn,{signal});
  let shown;
  const feedback=(s='')=>{note.textContent=s;};
  function panel(open) {
    pane.hidden=!open;
    trigger.setAttribute('aria-expanded',String(open));
  }
  function show() {
    for(const b of actionButtons)b.setAttribute('aria-pressed',String(b.dataset.catAction===shown));
    for(const b of viewButtons)b.setAttribute('aria-pressed',String(b.dataset.catView===state.view));
    pause.disabled=speed.disabled=!state.name;
    pause.textContent=state.paused?'继续动作':'暂停动作';
    speed.textContent=state.rate+'×';
    speed.setAttribute('aria-label','动作速度 '+state.rate+' 倍');
  }
  state.updatePose=name=>{if(name!==shown){shown=name;show();}};
  state.free=()=>{if(state.view!=='free'){state.view='free';show();}};
  state.clear=()=>{
    if(!state.name)return;
    state.name=null;state.paused=false;
    feedback();
    show();
  };
  state.reset=()=>{
    state.clear();state.free();state.rate=1;
    feedback();
    show();
  };
  state.play=(name,p)=>{
    if(!actions[name])return;
    if(!p.grounded||p.speed>.10){
      if(!pane.hidden)feedback('先停下来，再和球球互动。');
      return;
    }
    if(name==='jump'){
      state.clear();
      state.requestJump?.();
      return;
    }
    state.name=name;
    state.paused=false;
    state.revision++;
    feedback(name==='walk'?'原地演示走路；用方向键或摇杆带它移动。':'');
    state.updatePose(name);
    show();
  };
  for(const b of actionButtons) {
    if(!actions[b.dataset.catAction]) {
      b.disabled=true;
      b.title='当前加载的模型没有这个动作';
    }
  }
  state.bindPlayer=p=>{
    for(const b of actionButtons)listen(b,'click',()=>state.play(b.dataset.catAction,p));
  };
  listen(trigger,'click',()=>panel(pane.hidden));
  for(const b of viewButtons)listen(b,'click',()=>{
    state.view=b.dataset.catView;
    show();
  });
  listen(pause,'click',()=>{if(state.name){state.paused=!state.paused;show();}});
  listen(speed,'click',()=>{
    if(!state.name)return;
    state.rate=rates[(rates.indexOf(state.rate)+1)%rates.length];
    show();
  });
  const photoButton=pane.querySelector('[data-cat-photo]');
  let saving=false;
  listen(photoButton,'click',async()=>{
    if(saving)return;
    photoButton.disabled=saving=true;
    try {await photo();if(!signal.aborted)feedback('照片已生成，可在浏览器下载里查看。');}
    catch {if(!signal.aborted)feedback('这次没能保存照片，请再试一次。');}
    finally {photoButton.disabled=saving=false;}
  });
  signal.addEventListener('abort',()=>panel(false),{once:true});
  panel(false);
  show();
  return state;
}

function controls(dialog,canvas,p,signal,tools) {
  const keys=new Set(), stick=dialog.querySelector('[data-stick]'),thumb=stick.firstElementChild;
  const pad={side:0,ahead:0},controls={pitch:.42,zoom:1.48,jump:false};
  const fingers=new Map();
  let moveId,viewId,beginX,beginY,px,py,dragged,pinched,lastGap;
  const bind=(el,event,fn,options)=>el.addEventListener(event,fn,{signal,...options});
  const zoom=n=>{controls.zoom=clamp(n,.78,2.12);};
  const resetStick=()=>{moveId=undefined;pad.side=pad.ahead=0;thumb.style.transform='';};
  function clear(){
    resetStick();viewId=undefined;fingers.clear();lastGap=0;keys.clear();controls.jump=false;
  }
  const restart=()=>{
    Object.assign(p,createPaws());
    Object.assign(controls,{pitch:.42,zoom:1.48,jump:false});
    clear();
    tools.reset();
    canvas.parentElement.focus({preventScroll:true});
  };
  bind(window,'blur',clear);
  bind(document,'visibilitychange',clear);
  bind(dialog.querySelector('[data-reset]'),'click',restart);
  const codes=new Set(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight','Space',
    'ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyQ','KeyE']);
  bind(dialog,'keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||!codes.has(e.code))return;
    if(e.code==='Space'&&e.target.closest('button'))return;
    e.preventDefault();
    keys.add(e.code);
    if(e.code==='Space'&&!e.repeat)controls.jump=true;
  });
  bind(dialog,'keyup',e=>keys.delete(e.code));
  const leap=e=>{
    e?.preventDefault();
    controls.jump=true;
    canvas.parentElement.focus({preventScroll:true});
  };
  tools.requestJump=()=>leap();
  const jump=dialog.querySelector('[data-jump]');
  bind(jump,'pointerdown',leap);
  bind(jump,'click',e=>{if(!e.detail)leap(e);});
  const update=e=>{
    if(e.pointerId!==moveId)return;
    const r=stick.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;
    const factor=1/Math.max(33,Math.hypot(x,y));
    pad.side=x*factor;pad.ahead=-y*factor;
    thumb.style.transform='translate('+pad.side*30+'px,'+(-pad.ahead*30)+'px)';
  };
  bind(stick,'pointerdown',e=>{
    if(moveId!==undefined)return;
    moveId=e.pointerId;stick.setPointerCapture(moveId);update(e);
  });
  bind(stick,'pointermove',update);
  const gap=()=>{
    if(fingers.size<2)return 0;
    const [a,b]=fingers.values();
    return Math.hypot(a[0]-b[0],a[1]-b[1]);
  };
  bind(canvas,'pointerdown',e=>{
    if(e.button!==0)return;
    if(e.pointerType==='touch'){
      fingers.set(e.pointerId,[e.clientX,e.clientY]);
      if(fingers.size>1){
        pinched=true;lastGap=gap();
        canvas.setPointerCapture(e.pointerId);
        return;
      }
    }
    if(viewId!==undefined)return;
    viewId=e.pointerId;
    beginX=px=e.clientX;beginY=py=e.clientY;dragged=pinched=false;
    canvas.setPointerCapture(viewId);
    canvas.parentElement.focus({preventScroll:true});
  });
  bind(canvas,'pointermove',e=>{
    if(fingers.has(e.pointerId))fingers.set(e.pointerId,[e.clientX,e.clientY]);
    if(fingers.size>1){
      const distance=gap();
      if(lastGap>10&&distance>10)zoom(controls.zoom*lastGap/distance);
      lastGap=distance;
      return;
    }
    if(e.pointerId!==viewId||pinched)return;
    if(!dragged&&Math.hypot(e.clientX-beginX,e.clientY-beginY)>5){
      dragged=true;
      tools.free();
    }
    if(dragged){
      p.yaw-=(e.clientX-px)*.0062;
      controls.pitch=clamp(controls.pitch+(e.clientY-py)*.004,.05,1.13);
      px=e.clientX;py=e.clientY;
    }
  });
  bind(canvas,'wheel',e=>{
    e.preventDefault();
    zoom(controls.zoom+e.deltaY*(e.deltaMode===1?.014:e.deltaMode===2?.12:.001));
  },{passive:false});
  for(const event of ['pointerup','pointercancel','lostpointercapture']){
    bind(stick,event,e=>{if(e.pointerId===moveId)resetStick();});
    bind(canvas,event,e=>{
      if(fingers.delete(e.pointerId)&&fingers.size<2)lastGap=0;
      if(e.pointerId!==viewId)return;
      viewId=undefined;
      if(event==='pointerup'&&!dragged&&!pinched&&Math.hypot(e.clientX-beginX,e.clientY-beginY)<=5)
        tools.tap?.(e.clientX,e.clientY);
    });
  }
  const pressed=(a,b)=>Number(keys.has(a)||keys.has(b));
  controls.step=dt=>{
    const turn=Number(keys.has('KeyE'))-Number(keys.has('KeyQ'));
    if(turn){tools.free();p.yaw+=turn*dt*2.8;}
    const side=pad.side+pressed('KeyD','ArrowRight')-pressed('KeyA','ArrowLeft');
    const ahead=pad.ahead+pressed('KeyW','ArrowUp')-pressed('KeyS','ArrowDown');
    if(Math.hypot(side,ahead)>.035||controls.jump){tools.clear();tools.free();}
    move(p,side,ahead,controls.jump,Boolean(pressed('ShiftLeft','ShiftRight'))||Math.hypot(pad.side,pad.ahead)>.93,dt);
    controls.jump=false;
  };
  return controls;
}


export async function play(dialog,signal,report=()=>{}) {
  const connection=navigator.connection;
  const light=matchMedia('(max-width: 760px)').matches || connection?.saveData ||
    (connection?.downlink>0 && connection.downlink<3);
  const stage=dialog.querySelector('.home-stage'), label=dialog.querySelector('[data-room]');
  const scene=new THREE.Scene(), cam=new THREE.PerspectiveCamera(59,1,.025,24);
  const p=createPaws(), canvas=document.createElement('canvas');
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:true,powerPreference:'high-performance'});
  if (!gl) throw problem('浏览器未能开启 3D 加速，请使用支持 WebGL 2 的浏览器。');
  const renderer=new THREE.WebGLRenderer({ canvas, context:gl, antialias:true, alpha:false });
  renderer.setClearColor(0xc9c6bf);
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.09;
  let mixer, afternoon, resized, raf, disposed=false;
  function dispose() {
    if(disposed) return;
    disposed=true;
    cancelAnimationFrame(raf);
    resized?.disconnect();
    mixer?.stopAllAction();
    afternoon?.dispose();
    release(scene);
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }
  signal.addEventListener('abort',dispose,{once:true});
  canvas.addEventListener('webglcontextlost',e=>{
    if(disposed) return;
    e.preventDefault();
    dispose();
    dialog.dataset.phase='error';
    dialog.querySelector('.home-status').textContent='3D 画面暂时中断，退出后重新进入即可。';
  },{signal});
  const fractions=[0,0];
  const load=async name=>{
    const asset=await readModel(name,signal,value=>{
      if(disposed||signal.aborted)return;
      fractions[name.startsWith('WalkHome')?0:1]=value;
      const pct=Math.floor((fractions[0]+fractions[1])*50);
      report(pct===100?'正在布置房间…':(light?'轻量场景':'正在加载场景')+' · '+pct+'%');
    });
    if(disposed) release(asset.scene);
    else scene.add(asset.scene);
    return asset;
  };
  // The previous local process is allowed to finish serving the old versions
  // until it is restarted to read the new, private routes. Never retry a 401.
  const preferred=async (next,legacy)=>{
    try{return {model:await load(next),upgraded:true};}
    catch(error){
      if(error.httpStatus!==404)throw error;
      return {model:await load(legacy),upgraded:false};
    }
  };
  const [interior,player,lights]=await Promise.all([
    light?preferred('WalkHome.glb','WalkHomeSun.glb'):preferred('WalkHomeSun.glb','WalkHome.glb'),
    preferred('HomeQiuqiu.glb','Cat.glb'),
    import('./home-daylight.mjs').catch(()=>null),
  ]);
  if(disposed) return;
  const house=interior.model, cat=player.model;
  if(lights) afternoon=lights.addAfternoon(scene,house.scene,cat.scene,renderer);
  if(afternoon)renderer.toneMappingExposure=1.06;
  const shadow=daylight(scene,house.scene,renderer,Boolean(afternoon));
  if(player.upgraded)shadow.scale.set(.79,.75,1);
  stage.append(canvas);
  mixer=new THREE.AnimationMixer(cat.scene);
  const actions=Object.fromEntries(cat.animations.map(clip=>[clip.name.toLowerCase(),mixer.clipAction(clip)]));
  if(!['idle','walk','run','jump'].every(n=>actions[n]))throw problem('小猫的动作数据不完整。');

  const capture=()=>new Promise((resolve,reject)=>{
    // WebGL's default drawing buffer is cleared after presentation. Render in
    // this callback, then capture only the canvas (not the dialog, site or HUD).
    if(disposed){reject(new Error('game already closed'));return;}
    renderer.render( scene, cam );
    canvas.toBlob(blob=>{
      if(!blob){reject(new Error('empty scene photo'));return;}
      const name=new Date().toISOString().slice(0,19).replaceAll(':','-');
      const link=document.createElement('a');
      link.href=URL.createObjectURL(blob);
      link.download='球球-'+name+'.png';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),6000);
      resolve();
    },'image/png');
  });
  const tools=catTools(dialog,actions,signal,capture);
  tools.bindPlayer(p);
  const input=controls(dialog,canvas,p,signal,tools);

  const ray=new THREE.Raycaster(),pointer=new THREE.Vector2(),targets=[];
  cat.scene.traverse(o=>{
    if(o.isMesh&&/^(Body|QiuqiuFace|Bib|Limbs|TailBrush|Toes|EarShell)$/.test(o.name))targets.push(o);
  });
  tools.tap=(clientX,clientY)=>{
    if(!actions.paw||!p.grounded||p.speed>.10)return;
    const rect=canvas.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    pointer.set((clientX-rect.left)/rect.width*2-1,1-(clientY-rect.top)/rect.height*2);
    cam.updateMatrixWorld(true);
    cat.scene.updateMatrixWorld(true);
    ray.far=Infinity;
    ray.setFromCamera(pointer,cam);
    // Only recalculate skinned bounds on a tap, never in the render loop.
    for(const target of targets)if(target.isSkinnedMesh)target.computeBoundingSphere();
    const hit=ray.intersectObjects(targets,false)[0];
    if(!hit)return;
    ray.far=Math.max(0,hit.distance-.012);
    // Furniture hiding the cat must also hide its hit test.
    if(!ray.intersectObject(house.scene,true).length)tools.play('paw',p);
  };

  let active, seenPreview=-1, prev=performance.now(), arm=1.55, orbitYaw=p.yaw;
  const probe={...p}, noMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
  mixer.addEventListener('finished',e=>{
    if(e.action===active&&tools.name&&!holdPreview.has(tools.name))tools.clear();
  });
  const resize=()=>{
    const w=stage.clientWidth,h=stage.clientHeight;
    if(w<1 || h<1) return;
    const ratio=Math.min(devicePixelRatio,light?1.25:1.6,Math.sqrt((light?950000:1800000)/(w*h)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(w,h,false);
    cam.aspect=w/h;
    cam.fov=cam.aspect<.85?68:57;
    cam.updateProjectionMatrix();
  };
  resized=new ResizeObserver(resize);
  resized.observe(stage);
  resize();
  const frame=now=>{
    if(disposed) return;
    const dt=clamp((now-prev)*.001,0,.1);
    prev=now;
    input.step(dt);
    const preview=tools.name;
    const pose=preview||(!p.grounded?'jump':p.speed>1.85?'run':p.speed>.055?'walk':'idle');
    const next=actions[pose], replay=preview&&tools.revision!==seenPreview;
    if(active!==next||replay){
      if(active!==next)active?.fadeOut(.13);
      const looping=preview?loopPreview.has(preview):pose!=='jump';
      next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1);
      next.setLoop(looping?THREE.LoopRepeat:THREE.LoopOnce,looping?Infinity:1);
      next.clampWhenFinished=!looping;
      if(active&&active!==next)next.fadeIn(.13);
      next.play();
      active=next;
      if(preview)seenPreview=tools.revision;
    }
    if(!preview&&(pose==='walk'||pose==='run'))
      next.timeScale=clamp(p.speed/(pose==='walk'?1.42:2.68),.52,1.25);
    else next.timeScale=1;
    tools.updatePose(pose);
    mixer.timeScale=preview?(tools.paused?0:tools.rate):1;
    mixer.update(dt);
    const height=p.y+p.step;
    cat.scene.position.set(p.x,height,p.z);
    cat.scene.rotation.y=p.facing;
    shadow.position.set(p.x,ground(p.x,p.z)+.006,p.z);
    shadow.rotation.z=p.facing;
    shadow.material.opacity=clamp(1-(height-shadow.position.y)*.95,.17,1);
    const room=area(p);
    if(label.textContent!==room) label.textContent=room;

    const eye=player.upgraded?.18:.23;
    const fixed=tools.view!=='free', face=tools.view==='face';
    const desiredYaw=fixed?-p.facing+viewAngles[tools.view]:p.yaw;
    const turn=desiredYaw-orbitYaw;
    orbitYaw=noMotion?desiredYaw:orbitYaw+
      Math.atan2(Math.sin(turn),Math.cos(turn))*(1-Math.exp(-12*dt));
    Object.assign(probe,p,{yaw:orbitYaw});
    const desiredArm=face?clamp(input.zoom*.37,.38,.82):input.zoom;
    const pitch=fixed?(face?.23:.29):input.pitch;
    const safeArm=cameraArm(probe,pitch,desiredArm);
    // A wall collision moves inward immediately; unobstructed zoom eases.
    arm=noMotion||safeArm<arm&&safeArm<desiredArm-.001?safeArm:
      THREE.MathUtils.damp(arm,safeArm,10,dt);
    const nearLift=face?Math.max(0,.44-arm)*.36:Math.max(0,1.12-arm)*1.10;
    const bias=fixed?0:.15*clamp((arm-.74)/.68,0,1);
    const ceiling=p.x>3.2&&p.z>.15?2.31:2.54;
    const lift=face?.047:0;
    cam.position.set(p.x-Math.sin(orbitYaw)*arm,
      Math.min(ceiling,height+eye+.005+pitch*arm+nearLift+lift),
      p.z+Math.cos(orbitYaw)*arm);
    cam.lookAt(p.x+Math.sin(orbitYaw)*bias,height+eye+lift,p.z-Math.cos(orbitYaw)*bias);
    afternoon?.update(now);
    renderer.render(scene,cam);
    raf=requestAnimationFrame(frame);
  };
  frame(prev);
  dialog.dataset.phase='ready';
}
