import { defaultStyle, waveFront, newFront, makeParticles, particleAt } from './vendor/liquid-glass/glass-wave-model';

// The official model only gets coordinates. The site's mask and light band
// reveal the live page without capturing either side of authentication.
const style={
  ...defaultStyle('center'),anticipation:.18,travel:1.45,linger:0,rimFade:.88,
  hairlineLinger:0,hairlineFade:.88,particleCount:36,particleLife:.82,particleSpread:1,
};
const front=newFront(),spot={};
let dots;
export function loginCircle(rect,width,height,progress){
  const state=waveFront(progress,rect,width,height,style,null,front);
  const sparks=[];
  if(state.launched && !state.hasCleared){
    for(const particle of dots??=makeParticles(style)){
      const {x,y,a}=particleAt(particle,state,rect,style,spot);
      if(a>.1 && x>0 && x<width && y>0 && y<height)
        sparks.push(Math.round(x)+'px '+Math.round(y)+'px 1px rgb(216 240 255 / '+a.toFixed(2)+')');
    }
  }
  return {
    radius:state.launched ? state.radius : -24,
    gather:state.gravity/style.pull,
    shine:state.launched ? Math.min(1,state.glow*.6+state.rim) : 0,
    sparks:sparks.join(',')||'none',
  };
}
