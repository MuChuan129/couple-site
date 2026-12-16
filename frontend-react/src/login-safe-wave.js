import { defaultStyle, waveFront, newFront } from './vendor/liquid-glass/glass-wave-model';

// Official center-wave geometry, on numeric viewport coordinates only. The
// existing DOM stays live behind a CSS mask; no document/bitmap/frame is read.
const style=Object.freeze({
  ...defaultStyle('center'),anticipation:.1,travel:.53,inhale:8,linger:0,
  rimFade:.5,hairlineLinger:0,hairlineFade:.5,particleCount:0,particleLife:0,
});
const front=newFront();
export function loginCircle(rect, width, height, progress) {
  const state=waveFront(progress,rect,width,height,style,null,front);
  return {
    radius:state.launched ? state.radius : -22,
    gather:state.gravity/std(style.pull),
    shine:state.launched ? Math.min(1,.46+state.glow*.6) : 0,
  };
}
function std(value){return Math.max(1,value);}
