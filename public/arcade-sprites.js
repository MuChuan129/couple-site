/**
 * Arcade cast: draw one whole approved pose per frame on the same fight plane.
 * No limb cuts, perspective changes, fades between poses, or separate canvases.
 */
const TILE=320,COLS=6,ROWS=3,ANCHOR_X=148,ANCHOR_Y=296,STAND_H=285;
const DEFAULT_BOXES=Object.freeze(Array.from({length:18},(_,i)=>Object.freeze({
  x:i%COLS*TILE,y:Math.floor(i/COLS)*TILE,w:TILE,h:TILE,
  anchorX:ANCHOR_X,anchorY:ANCHOR_Y,standingHeight:STAND_H,
})));
const FRAME=Object.freeze({
  idle:0,walkContact:1,walkPassing:2,crouch:3,jump:4,landing:5,
  punchWindup:6,punch:7,kickPrepare:8,kick:9,block:10,special:11,
  kissPrepare:12,kissRelease:13,hit:14,low:15,win:16,lose:17,
});
const STANDING=Object.freeze({
  rose:{w:384,h:650,x:191,y:638,standingHeight:632},
  blue:{w:384,h:650,x:145,y:634,standingHeight:628},
});
const phases={
  punch:{startup:6/22,activeUntil:10/22,recoverUntil:.69},
  kick:{startup:13/38,activeUntil:18/38,recoverUntil:.69},
  special:{startup:18/52,activeUntil:26/52,recoverUntil:.68},
  kiss:{startup:7/26,activeUntil:8/26,recoverUntil:.68},
};
const stateOf=state=>({idle:'stand',light:'punch',heavy:'kick',guard:'block',knockout:'ko',win:'victory',lose:'defeat'}[state]||state||'stand');
const num=(n,f=0)=>Number.isFinite(n)?n:f;
const clamp=(n,lo=0,hi=1)=>Math.max(lo,Math.min(hi,num(n)));
const ready=i=>Boolean(i&&i.complete!==false&&(i.naturalWidth||i.width)>0&&(i.naturalHeight||i.height)>0);
const value=x=>typeof x==='function'?x():x;

function attackMoment(state,phase,actionPhase){
  const limits=phases[state];
  if(actionPhase==='startup')return 'prepare';
  if(actionPhase==='active')return 'strike';
  if(actionPhase==='recovery')return phase<limits.recoverUntil?'strike':'settle';
  if(phase<limits.startup)return 'prepare';
  return phase<limits.recoverUntil?'strike':'settle';
}

/**
 * Numeric pose IDs match the 6 x 3 fixed atlas layout. This is deliberately pure:
 * the caller supplies any transient landing and simulation time for either mode.
 */
export function selectFighterFrame({
  state,phase=0,actionPhase='',actionFrame,time=0,damage=0,landed=false,reduceMotion=false,
}={}){
  const s=stateOf(state), low=clamp(damage)>=.68, useIdle=low?FRAME.low:FRAME.idle;
  if(s==='victory')return FRAME.win;
  if(s==='defeat'||s==='ko')return FRAME.lose;
  if(s==='hit'||s==='hitstun')return FRAME.hit;
  if(s==='block')return FRAME.block;
  if(s==='crouch')return FRAME.crouch;
  if(s==='jump')return FRAME.jump;
  if(s==='landing'||((s==='stand'||s==='walk')&&landed&&!reduceMotion))return FRAME.landing;
  if(s==='walk'||s==='run'){
    // Contact/passing are whole silhouettes; contact stays on screen longer.
    // Engine actionFrame takes precedence, so paused games stop animating.
    const ticks=Math.max(0,num(actionFrame,Math.floor(num(time)*60)));
    return !reduceMotion&&ticks%18>=10?FRAME.walkPassing:FRAME.walkContact;
  }
  if(phases[s]){
    const moment=attackMoment(s,clamp(phase),actionPhase);
    if(s==='punch')return moment==='prepare'?FRAME.punchWindup:moment==='strike'?FRAME.punch:useIdle;
    if(s==='kick')return moment==='prepare'?FRAME.kickPrepare:moment==='strike'?FRAME.kick:FRAME.landing;
    if(s==='special')return moment==='prepare'?FRAME.block:moment==='strike'?FRAME.special:useIdle;
    return moment==='prepare'?FRAME.kissPrepare:moment==='strike'?FRAME.kissRelease:useIdle;
  }
  // The atlas already includes approved fabric scuffs, loss posture and hit face.
  // Damage changes the authored stand frame, never overpaints or deforms anatomy.
  return useIdle;
}
function boxFor(atlas,boxes,index){
  const w=atlas.naturalWidth||atlas.width,h=atlas.naturalHeight||atlas.height;
  if(!boxes&&(w!==COLS*TILE||h!==ROWS*TILE))return null;
  const b=(boxes||DEFAULT_BOXES)[index];
  if(!b||![b.x,b.y,b.w,b.h,b.anchorX,b.anchorY,b.standingHeight].every(Number.isFinite)||
      b.w<=0||b.h<=0||b.standingHeight<=0||b.x<0||b.y<0||b.x+b.w>w||b.y+b.h>h||
      b.anchorX<0||b.anchorY<0||b.anchorX>b.w||b.anchorY>b.h)return null;
  return b;
}
function drawWhole(ctx,image,box,x,y,height,facing){
  const scale=height/box.standingHeight;
  ctx.save();ctx.translate(x,y);ctx.scale(facing<0?-scale:scale,scale);
  ctx.drawImage(image,box.x,box.y,box.w,box.h,-box.anchorX,-box.anchorY,box.w,box.h);
  ctx.restore();
}
/**
 * Returns a simple Canvas renderer with a per-fighter landing latch. The same
 * ground anchor and height apply to idle, frame stride, strike, fall and fallback.
 * No network reads here; the caller supplies same-origin, authenticated images.
 */
export function createFighterSprite(image,{variant='rose',atlas=null,frames=null}={}){
  const id=variant==='blue'?'blue':'rose';
  let previous='',lastTime=-Infinity,finishLand=-Infinity,lastFrame=-1;
  return {
    get frame(){return lastFrame;},
    draw(ctx,input={}){
      const {x=0,y=0,height=190,facing=1,reduceMotion=false}=input;
      if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(height)||height<=0)return false;
      const state=stateOf(input.state), time=Math.max(0,num(input.time));
      if(time+1e-6<lastTime){previous='';finishLand=-Infinity;}
      if(previous==='jump'&&((state==='stand'||state==='walk')||state==='landing'))finishLand=time+.105;
      if(state==='jump'||!['stand','walk','landing'].includes(state))finishLand=-Infinity;
      previous=state;lastTime=time;
      const index=selectFighterFrame({...input,state,time,reduceMotion,landed:time<finishLand});
      const completeAtlas=value(atlas),boxes=value(frames);
      const box=ready(completeAtlas)?boxFor(completeAtlas,boxes,index):null;
      if(box){
        drawWhole(ctx,completeAtlas,box,x,y,height,facing);
        lastFrame=index;return true;
      }
      lastFrame=-1;
      const original=value(image);
      if(!ready(original))return false;
      const d=STANDING[id],sw=original.naturalWidth||original.width,sh=original.naturalHeight||original.height;
      const sx=sw/d.w,sy=sh/d.h;
      drawWhole(ctx,original,{x:0,y:0,w:sw,h:sh,anchorX:d.x*sx,anchorY:d.y*sy,standingHeight:d.standingHeight*sy},x,y,height,facing);
      return true;
    }
  };
}
export {createFighterSprite as createFighterRig};

