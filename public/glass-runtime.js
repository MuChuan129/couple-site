import{bh as Q,bi as w,ar as Z}from"./album-glass.js";const J={light:{surface:"#dedfe2",track:"#c6c5c9",accent:"#3291FF",accentDeep:"#02458f",frostCenter:"#f9fafc",frostEdge:"#e2e4e9",text:"#1d1d1f",textMuted:"#6e6e75",well:"rgba(0, 0, 0, 0.055)"},dark:{surface:"#17181c",track:"#34353b",accent:"#3291FF",accentDeep:"#02458f",frostCenter:"#2a2c31",frostEdge:"#1c1d21",text:"#f5f5f7",textMuted:"#8d8d95",well:"rgba(255, 255, 255, 0.06)"}};function ee(h){const x=h.replace("#",""),t=parseInt(x.length===3?x.replace(/./g,"$&$&"):x.slice(0,6),16);return[(t>>16&255)/255,(t>>8&255)/255,(t&255)/255]}const te=2.27;function ae(){return{size:[1,1],unit:1,devicePx:1,blurShift:0,center:[0,0],half:[1,1],radius:1,bevel:1,refract:0,mag:0,disp:0,blurC:.35,blurE:2.2,frost:0,rim:.55,caustic:.08,inner:.1,topRefl:.3,shOp:.12,shSoft:34,shOff:22,stretch:[1,1],shift:[0,0],frostCenter:[.98,.98,.99],frostEdge:[.89,.89,.91],surface:[.87,.87,.89],lensOn:1,lightDir:[0,-1],lightMix:0,light:[0,0,1,0],fgHide:0}}const se=new Float32Array([-1,1,0,1,-1,-1,0,0,1,1,1,1,-1,-1,0,0,1,-1,1,0,1,1,1,1]),ie=`#version 300 es
in vec2 aPos;
in vec2 aUv;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`,re=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

layout( std140 ) uniform Lens {
  vec2 uSize;
  float uUnit;
  vec2 uCenter;
  vec2 uStretch;
  vec2 uHalf;
  float uRadius;
  float uBevel;
  float uRefract;
  vec2 uShift;
  float uMag;
  float uDisp;
  float uBlurC;
  float uBlurE;
  float uBlurShift;
  vec3 uSurface;
  float uTopRefl;
  vec3 uFrostCenter;
  vec3 uFrostEdge;
  float uFrost;
  float uInner;
  vec2 uLightDir;
  float uLightMix;
  float uDevicePx;
  float uRim;
  float uCaustic;
  vec4 uLight;
  float uLensOn;
  float uFgHide;
  float uShSoft;
  float uShOff;
  float uShOp;
};
uniform sampler2D uBack;
uniform sampler2D uFront;

in vec2 vUv;
out vec4 outColor;

vec2 px;
vec2 p;
vec2 st;
vec2 stBack;
vec4 baseTexel;
vec4 base;
vec2 local;
vec2 q;
float dist;
vec2 qH;
float h;
vec2 qHx;
vec2 qHy;
vec3 normal;
float depth;
float edge;
vec2 qDx;
vec2 qDy;
vec2 sdfSlope;
vec2 sdfDir;
vec2 refr;
vec2 origin;
vec2 magnified;
vec2 atG;
vec2 uvG;
float disp;
vec2 atR;
vec2 uvR;
vec2 stR;
float lod;
vec4 texelR;
vec2 uvGreen;
vec2 stG;
vec4 texelG;
vec2 atB;
vec2 uvB;
vec2 stB;
vec4 texelB;
vec3 glass;
float nx;
float up;
float left;
float right;
float down;
float lightCos;
float facing;
vec3 rimCol;
float away;
float lean;
float rimW;
float aa;
float mask;
vec2 stFg;
vec2 stFront;
vec4 fgTexel;
vec4 fg;
vec2 qNear;
vec2 qFar;
float keep;
vec4 col;

void main() {
  px = ( vec2( vUv.x, ( 1.0 - vUv.y ) ) * uSize );
  p = ( px / vec2( uUnit ) );
  st = vec2( vUv.x, vUv.y );
  stBack = st;
  baseTexel = texture( uBack, stBack );
  base = baseTexel;

  // The lens: this pixel from its centre, and how far outside its edge (negative inside)
  local = ( ( p - uCenter ) / uStretch );
  q = ( ( abs( local ) - uHalf ) + vec2( uRadius ) );
  dist = ( ( length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) ) - uRadius );

  // Surface normal from the bevel height field (0 at the rim, 1 across the flat middle)
  qH = ( ( abs( local ) - uHalf ) + vec2( uRadius ) );
  h = sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qH, 0.0 ) ) + min( max( qH.x, qH.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) );
  qHx = ( ( abs( ( local + vec2( 1.25, 0.0 ) ) ) - uHalf ) + vec2( uRadius ) );
  qHy = ( ( abs( ( local + vec2( 0.0, 1.25 ) ) ) - uHalf ) + vec2( uRadius ) );
  normal = normalize( vec3( ( - ( ( vec2( ( sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qHx, 0.0 ) ) + min( max( qHx.x, qHx.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) ) - h ), ( sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qHy, 0.0 ) ) + min( max( qHy.x, qHy.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) ) - h ) ) / vec2( 1.25 ) ) * vec2( 42.0 ) ) ), 1.0 ) );
  depth = clamp( ( 1.0 - h ), 0.0, 1.0 );
  edge = smoothstep( ( uBevel * 0.35 ), 0.0, ( - dist ) );
  qDx = ( ( abs( ( local + vec2( 1.25, 0.0 ) ) ) - uHalf ) + vec2( uRadius ) );
  qDy = ( ( abs( ( local + vec2( 0.0, 1.25 ) ) ) - uHalf ) + vec2( uRadius ) );
  // On the diagonal of a box's flat middle a step to either side leaves the distance as it was:
  // the slope is ( 0, 0 ), and normalize() of that is not a number, which some GPUs draw as a
  // stray pixel. There the glass is flat, so it faces nowhere. Every other pixel is as it was.
  sdfSlope = vec2( ( ( ( length( max( qDx, 0.0 ) ) + min( max( qDx.x, qDx.y ), 0.0 ) ) - uRadius ) - dist ), ( ( ( length( max( qDy, 0.0 ) ) + min( max( qDy.x, qDy.y ), 0.0 ) ) - uRadius ) - dist ) );
  sdfDir = ( dot( sdfSlope, sdfSlope ) > 0.0 ) ? normalize( sdfSlope ) : vec2( 0.0 );

  // Refraction with chromatic dispersion; the layers are read where nothing was drawn as the
  // surface the control sits on
  refr = ( - ( ( sdfDir * vec2( uRefract ) ) * vec2( pow( edge, 1.6 ) ) ) );
  origin = ( uCenter + uShift );
  magnified = ( local * vec2( ( 1.0 / ( ( uMag * h ) + 1.0 ) ) ) );
  atG = ( ( ( origin + magnified ) + refr ) * vec2( uUnit ) );
  uvG = clamp( vec2( ( atG.x / uSize.x ), ( 1.0 - ( atG.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  disp = ( uDisp * 0.35 );
  atR = ( ( ( origin + magnified ) + ( refr * vec2( ( disp + 1.0 ) ) ) ) * vec2( uUnit ) );
  uvR = clamp( vec2( ( atR.x / uSize.x ), ( 1.0 - ( atR.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  stR = uvR;
  lod = max( ( mix( uBlurC, uBlurE, pow( edge, 1.3 ) ) + uBlurShift ), 0.0 );
  texelR = textureLod( uBack, stR, lod );
  uvGreen = uvG;
  stG = uvGreen;
  texelG = textureLod( uBack, stG, lod );
  atB = ( ( ( origin + magnified ) + ( refr * vec2( ( 1.0 - disp ) ) ) ) * vec2( uUnit ) );
  uvB = clamp( vec2( ( atB.x / uSize.x ), ( 1.0 - ( atB.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  stB = uvB;
  texelB = textureLod( uBack, stB, lod );
  glass = vec3( ( texelR.xyz + ( vec3( ( 1.0 - texelR.w ) ) * uSurface ) ).x, ( texelG.xyz + ( vec3( ( 1.0 - texelG.w ) ) * uSurface ) ).y, ( texelB.xyz + ( vec3( ( 1.0 - texelB.w ) ) * uSurface ) ).z );

  // Top reflection
  nx = ( local.x / uHalf.x );
  glass = ( glass * pow( clamp( ( vec3( 1.0 ) - ( vec3( 1.0, 1.0, 0.72 ) * vec3( ( ( ( ( smoothstep( 0.75, -0.05, ( local.y / uHalf.y ) ) * ( ( nx * -0.12 ) + 1.0 ) ) * uTopRefl ) * 0.6 ) + 0.02 ) ) ) ), vec3( 0.0 ), vec3( 1.0 ) ), vec3( 0.45454545454545453 ) ) );

  // Frosted resting state
  glass = mix( glass, mix( uFrostCenter, uFrostEdge, pow( depth, 1.6 ) ), uFrost );

  // Inner shading
  up = clamp( ( - sdfDir.y ), 0.0, 1.0 );
  left = clamp( ( - sdfDir.x ), 0.0, 1.0 );
  right = clamp( sdfDir.x, 0.0, 1.0 );
  down = clamp( sdfDir.y, 0.0, 1.0 );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( smoothstep( ( uBevel * -0.19 ), ( uBevel * -0.024 ), dist ) * ( ( ( up + ( left * 0.6 ) ) + ( right * 0.3 ) ) + ( down * 0.15 ) ) ) * uInner ) * 2.2 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( smoothstep( ( uBevel * -0.73 ), ( uBevel * -0.13 ), dist ) * left ) * uInner ) * 2.0 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( exp( ( - pow( abs( ( ( dist + ( uBevel * 0.45 ) ) / ( uBevel * 0.26 ) ) ), 2.0 ) ) ) * ( ( ( ( right * 0.9 ) + ( up * 0.5 ) ) + ( left * 0.4 ) ) + ( down * 0.3 ) ) ) * uInner ) * 1.5 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );

  // Rim light + fresnel. With a pointer on the page the rim faces the cursor instead: a bright
  // lit side and a faint cool bounce on the far side, so the highlight drifts a little as the
  // cursor moves. Only lean the fixed studio lighting toward the cursor (0.4): a full swing
  // reads as fake.
  lightCos = dot( sdfDir, uLightDir );
  facing = clamp( lightCos, 0.0, 1.0 );
  rimCol = mix( vec3( 1.0, 1.0, 1.0 ), mix( vec3( 0.82, 0.9, 1.08 ), vec3( 1.2, 0.95, 0.78 ), smoothstep( 0.1, -0.5, nx ) ), ( down * 0.6 ) );
  away = clamp( ( - lightCos ), 0.0, 1.0 );
  lean = ( uLightMix * 0.4 );
  rimCol = mix( rimCol, vec3( 0.12, 0.6, 1.2 ), ( mix( left, away, lean ) * 0.85 ) );
  rimW = max( ( uDevicePx * 1.1 ), 1.0 );
  glass = ( glass + ( rimCol * vec3( ( ( ( smoothstep( ( rimW * 1.6 ), 0.0, abs( ( dist + ( rimW * 1.8 ) ) ) ) * mix( ( ( ( ( pow( right, 2.0 ) * exp( ( - pow( abs( ( local.y / 30.0 ) ), 2.0 ) ) ) ) * 0.9 ) + ( pow( down, 2.0 ) * 0.2 ) ) + ( pow( left, 2.0 ) * 0.55 ) ), ( ( pow( facing, 2.0 ) * 0.9 ) + ( pow( away, 2.0 ) * 0.55 ) ), lean ) ) * uRim ) + ( ( pow( clamp( ( 1.0 - normal.z ), 0.0, 1.0 ), 6.0 ) * mix( right, facing, lean ) ) * 0.02 ) ) ) ) );

  // Caustic
  glass = ( glass + ( vec3( 1.0, 0.92, 0.86 ) * vec3( ( ( smoothstep( 0.72, 0.98, depth ) * down ) * uCaustic ) ) ) );

  // Pointer light (LIGHT in engine.ts): white laid over the glass, strongest under the
  // pointer and falling off evenly to nothing at its radius.
  glass = mix( glass, vec3( 1.0, 1.0, 1.0 ), ( uLight.w * max( ( 1.0 - ( length( ( ( p - uCenter ) - uLight.xy ) ) / max( uLight.z, 0.001 ) ) ), 0.0 ) ) );

  // The edge of the lens, one pixel soft
  aa = max( fwidth( dist ), 0.0001 );
  mask = ( smoothstep( aa, ( - aa ), dist ) * uLensOn );

  // Foreground layer on top (optionally hidden inside the clear lens)
  stFg = vec2( vUv.x, vUv.y );
  stFront = stFg;
  fgTexel = texture( uFront, stFront );
  fg = ( fgTexel * vec4( ( 1.0 - ( ( mask * ( 1.0 - uFrost ) ) * uFgHide ) ) ) );

  // Glass drop shadow (tight + ambient), kept close to the glass and faded at the canvas border
  qNear = ( ( abs( ( local - vec2( 0.0, uShOff ) ) ) - uHalf ) + vec2( uRadius ) );
  qFar = ( ( abs( ( local - vec2( 0.0, ( uShOff * 1.6 ) ) ) ) - uHalf ) + vec2( uRadius ) );
  keep = pow( clamp( ( 1.0 - ( ( clamp( ( ( ( ( ( 1.0 - smoothstep( -6.0, uShSoft, ( ( length( max( qNear, 0.0 ) ) + min( max( qNear.x, qNear.y ), 0.0 ) ) - uRadius ) ) ) * uShOp ) + ( ( 1.0 - smoothstep( -10.0, ( uShSoft * 1.5 ), ( ( length( max( qFar, 0.0 ) ) + min( max( qFar.x, qFar.y ), 0.0 ) ) - uRadius ) ) ) * uShOp ) ) * ( ( smoothstep( -0.1, 0.9, ( local.y / uHalf.y ) ) * 0.92 ) + 0.08 ) ) * smoothstep( -4.0, 14.0, dist ) ), 0.0, 0.85 ) * smoothstep( 0.0, 14.0, min( min( px.x, px.y ), min( ( uSize.x - px.x ), ( uSize.y - px.y ) ) ) ) ) * uLensOn ) ), 0.0, 1.0 ), 0.45454545454545453 );

  // Outside the lens the backdrop under its shadow, inside it the glass, and the foreground over both
  col = ( fg + ( mix( vec4( ( base.xyz * vec3( keep ) ), ( base.w + ( ( 1.0 - base.w ) * ( 1.0 - keep ) ) ) ), vec4( clamp( glass, vec3( 0.0 ), vec3( 1.0 ) ), 1.0 ), mask ) * vec4( ( 1.0 - fg.w ) ) ) );
  outColor = max( vec4( col.xyz, col.w ), 0.0 );
}
`,W=["uSize","uUnit","uCenter","uStretch","uHalf","uRadius","uBevel","uRefract","uShift","uMag","uDisp","uBlurC","uBlurE","uBlurShift","uSurface","uTopRefl","uFrostCenter","uFrostEdge","uFrost","uInner","uLightDir","uLightMix","uDevicePx","uRim","uCaustic","uLight","uLensOn","uFgHide","uShSoft","uShOff","uShOp"];function X(){const h=document.createElement("canvas");return h.width=2,h.height=2,h}function Y(h){const x=h.closest("[data-theme]")?.getAttribute("data-theme");return x?x==="dark"?"dark":"light":document.documentElement.classList.contains("dark")?"dark":"light"}function F(h,x){const[t,R,b]=ee(x);h[0]=t,h[1]=R,h[2]=b}async function ne(){const h=document.createElement("canvas"),x=h.getContext("webgl2",{alpha:!0,premultipliedAlpha:!0,antialias:!1,depth:!1,stencil:!1});if(!x)throw new Error("WebGL2 is not available");const t=x;let R=0,b=0,c,o=new Float32Array(0),T=!1;function H(){const e=(u,m)=>{const s=t.createShader(u);return t.shaderSource(s,m),t.compileShader(s),s},a=e(t.VERTEX_SHADER,ie),r=e(t.FRAGMENT_SHADER,re),i=t.createProgram();if(t.attachShader(i,a),t.attachShader(i,r),t.bindAttribLocation(i,0,"aPos"),t.bindAttribLocation(i,1,"aUv"),t.linkProgram(i),!t.getProgramParameter(i,t.LINK_STATUS)){if(t.isContextLost())return!1;for(const u of[a,r])t.getShaderParameter(u,t.COMPILE_STATUS)||console.warn("[liquid-glass] control shader failed to compile",t.getShaderInfoLog(u));throw new Error("The glass shader did not link")}t.useProgram(i),t.bindBuffer(t.ARRAY_BUFFER,t.createBuffer()),t.bufferData(t.ARRAY_BUFFER,se,t.STATIC_DRAW),t.enableVertexAttribArray(0),t.vertexAttribPointer(0,2,t.FLOAT,!1,16,0),t.enableVertexAttribArray(1),t.vertexAttribPointer(1,2,t.FLOAT,!1,16,8);const l=t.getUniformBlockIndex(i,"Lens");t.uniformBlockBinding(i,l,0);const f=t.getActiveUniforms(i,t.getUniformIndices(i,[...W]),t.UNIFORM_OFFSET);return c=Object.fromEntries(W.map((u,m)=>[u,f[m]/4])),o=new Float32Array(t.getActiveUniformBlockParameter(i,l,t.UNIFORM_BLOCK_DATA_SIZE)/4),t.bindBufferBase(t.UNIFORM_BUFFER,0,t.createBuffer()),t.bufferData(t.UNIFORM_BUFFER,o.byteLength,t.DYNAMIC_DRAW),t.uniform1i(t.getUniformLocation(i,"uBack"),0),t.uniform1i(t.getUniformLocation(i,"uFront"),1),t.disable(t.BLEND),t.disable(t.DEPTH_TEST),t.pixelStorei(t.UNPACK_FLIP_Y_WEBGL,!0),t.pixelStorei(t.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!0),t.pixelStorei(t.UNPACK_COLORSPACE_CONVERSION_WEBGL,t.NONE),!0}T=H();function U(e,a,r,i){return t.activeTexture(t.TEXTURE0+a),e?t.bindTexture(t.TEXTURE_2D,e):(e=t.createTexture(),t.bindTexture(t.TEXTURE_2D,e),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,i?t.LINEAR_MIPMAP_LINEAR:t.LINEAR)),t.texImage2D(t.TEXTURE_2D,0,t.RGBA8,t.RGBA,t.UNSIGNED_BYTE,r),i&&t.generateMipmap(t.TEXTURE_2D),e}const E=new Set,B=window.matchMedia("(prefers-reduced-motion: reduce)");let M=0;const v=()=>{M||(M=requestAnimationFrame(q))};h.addEventListener("webglcontextlost",e=>{e.preventDefault(),T=!1}),h.addEventListener("webglcontextrestored",()=>{for(const e of E)e.bgTex=e.fgTex=null,e.dirty=!0;R=h.width,b=h.height,T=H(),v()});const A=new IntersectionObserver(e=>{for(const a of e)for(const r of E)r.canvas===a.target&&(r.visible=a.isIntersecting,r.visible&&(r.dirty=!0));v()}),_=()=>{E.forEach(e=>e.dirty=!0),v()};new MutationObserver(_).observe(document.documentElement,{attributes:!0,attributeFilter:["data-theme"],subtree:!0}),new MutationObserver(_).observe(document.documentElement,{attributes:!0,attributeFilter:["class"]});function O(e,a){const r=Math.min(window.devicePixelRatio||1,2),i=Math.max(2,Math.round(a.width*r)),l=Math.max(2,Math.round(a.height*r));if(!(i===e.devW&&l===e.devH&&r===e.dpr)){e.devW=i,e.devH=l,e.dpr=r,e.canvas.width=i,e.canvas.height=l;for(const f of[e.bgCanvas,e.fgCanvas])f.width=i,f.height=l}}const d={x:0,y:0,active:!1,moved:!1,mix:0};window.addEventListener("pointermove",e=>{d.x=e.clientX,d.y=e.clientY,d.active=!0,d.moved=!0,v()},{passive:!0}),window.addEventListener("scroll",()=>{d.moved=!0,v()},{passive:!0,capture:!0}),document.documentElement.addEventListener("pointerleave",()=>{d.active=!1,d.moved=!0,v()});for(const e of["pointerdown","pointerup","pointercancel","pointerout"])window.addEventListener(e,v,{passive:!0,capture:!0});const g={x:0,y:0,over:null,id:-1};window.addEventListener("pointermove",e=>{e.pointerId===g.id&&(g.x=e.clientX,g.y=e.clientY,g.over=e.target)},{passive:!0,capture:!0}),window.addEventListener("pointerdown",e=>{e.button!==0||Q.has(e)||(g.x=e.clientX,g.y=e.clientY,g.over=e.target,g.id=e.pointerId)},{passive:!0,capture:!0});const k=e=>{if(e.pointerId===g.id){g.id=-1;for(const a of E)a.light.press=!1}};window.addEventListener("pointerup",k,{passive:!0,capture:!0}),window.addEventListener("pointercancel",k,{passive:!0,capture:!0});const P=e=>{if(e.key!==" "&&e.key!=="Enter")return;const a=e.type==="keydown";if(a&&e.repeat)return;const r=document.activeElement;for(const i of E){const l=i.canvas.parentElement,f=a&&!!r&&!!l&&(l.contains(r)||r.contains(l));f&&!i.light.key&&!i.light.press&&(i.light.x=i.light.y=0),i.light.key=f}v()};window.addEventListener("keydown",P,!0),window.addEventListener("keyup",P,!0),window.addEventListener("focusout",()=>{for(const e of E)e.light.key=!1;v()},!0);function K(e,a,r,i){const l=e.light,f=e.u.light;if(e.lensHx>0&&g.id!==-1&&!l.press){const y=e.canvas.getBoundingClientRect(),z=y.left+e.lensX*a.unit,N=y.top+e.lensY*a.unit,D=e.canvas.parentElement;Math.abs(g.x-z)<=e.lensHx*a.unit&&Math.abs(g.y-N)<=e.lensHy*a.unit&&D&&g.over instanceof Node&&D.contains(g.over)&&!D.matches(':disabled, [data-disabled], [aria-disabled="true"]')&&(l.press=!0,l.x=g.x-z,l.y=g.y-N)}const u=l.press||l.key,m=u?w.press:0;let s=!1;i?(l.glow.x=m,l.glow.v=0):s=Z(l.glow,m,u?{omega:2*Math.PI/Math.max(w.rise,.01),zeta:Math.min(1,Math.max(.05,1-w.riseBounce))}:{omega:2*Math.PI/Math.max(w.fade,.01),zeta:1},r);const n=Math.min(1,Math.max(0,l.glow.x)),p=Y(e.canvas)==="dark"?w.strengthDark:w.strength,j=Math.min(Math.max(w.sizeMin,w.sizeMax),Math.max(w.sizeMin,w.size*2*Math.max(e.lensHx,e.lensHy)*a.unit)),S=n>0?[l.x/a.unit,l.y/a.unit,j/a.unit,n*Math.min(1,Math.max(0,p))]:[0,0,1,0],G=S[0]!==f[0]||S[1]!==f[1]||S[2]!==f[2]||S[3]!==f[3];if(G)for(let y=0;y<4;y++)f[y]=S[y];return{changed:G,moving:s}}function I(e,a){const r=e.canvas.getBoundingClientRect(),i=d.x-(r.left+e.lensX*a.unit),l=d.y-(r.top+e.lensY*a.unit),u=Math.hypot(i,l)>.5?Math.round(Math.atan2(l,i)*(360/Math.PI)):e.aim,m=a.cursorLight?d.mix:0,s=m===e.u.lightMix&&(m===0||u===e.aim);return u!==e.aim&&(e.aim=u,e.u.lightDir[0]=Math.cos(u*Math.PI/360),e.u.lightDir[1]=Math.sin(u*Math.PI/360)),e.u.lightMix=m,!s}function C(e){if(!T||!e.bgTex||!e.fgTex)return;(R<e.devW||b<e.devH)&&(R=h.width=Math.max(R,e.devW),b=h.height=Math.max(b,e.devH)),t.viewport(0,b-e.devH,e.devW,e.devH),t.activeTexture(t.TEXTURE0),t.bindTexture(t.TEXTURE_2D,e.bgTex),t.activeTexture(t.TEXTURE1),t.bindTexture(t.TEXTURE_2D,e.fgTex);const a=e.u;o.set(a.size,c.uSize),o[c.uUnit]=a.unit,o[c.uDevicePx]=a.devicePx,o[c.uBlurShift]=a.blurShift,o.set(a.center,c.uCenter),o.set(a.half,c.uHalf),o[c.uRadius]=a.radius,o[c.uBevel]=a.bevel,o[c.uRefract]=a.refract,o[c.uMag]=a.mag,o[c.uDisp]=a.disp,o[c.uBlurC]=a.blurC,o[c.uBlurE]=a.blurE,o[c.uFrost]=a.frost,o[c.uRim]=a.rim,o[c.uCaustic]=a.caustic,o[c.uInner]=a.inner,o[c.uTopRefl]=a.topRefl,o[c.uShOp]=a.shOp,o[c.uShSoft]=a.shSoft,o[c.uShOff]=a.shOff,o.set(a.stretch,c.uStretch),o.set(a.shift,c.uShift),o.set(a.frostCenter,c.uFrostCenter),o.set(a.frostEdge,c.uFrostEdge),o.set(a.surface,c.uSurface),o[c.uLensOn]=a.lensOn,o.set(a.lightDir,c.uLightDir),o[c.uLightMix]=a.lightMix,o.set(a.light,c.uLight),o[c.uFgHide]=a.fgHide,t.bufferSubData(t.UNIFORM_BUFFER,0,o),t.drawArrays(t.TRIANGLES,0,6),e.ctx.clearRect(0,0,e.devW,e.devH),e.ctx.drawImage(h,0,0,e.devW,e.devH,0,0,e.devW,e.devH)}function $(e,a){const r=performance.now(),i=e.spec();O(e,i);const l=Y(e.canvas),f=J[l],u=e.bgCanvas.getContext("2d"),m=e.fgCanvas.getContext("2d");for(const p of[u,m])p.setTransform(1,0,0,1,0,0),p.clearRect(0,0,e.devW,e.devH),p.setTransform(e.dpr,0,0,e.dpr,0,0);const s=i.draw(u,m,f,l);T&&(e.bgTex=U(e.bgTex,0,e.bgCanvas,!0),e.fgTex=U(e.fgTex,1,e.fgCanvas,!1));const n=e.u;n.size[0]=e.devW,n.size[1]=e.devH,n.unit=i.unit*e.dpr,n.devicePx=1/(i.unit*e.dpr),n.blurShift=Math.log2(Math.max(i.unit*e.dpr/te,.001)),n.center[0]=s.x,n.center[1]=s.y,n.half[0]=Math.max(s.hx,.5),n.half[1]=Math.max(s.hy,.5),n.radius=Math.max(0,Math.min(s.radius,Math.min(s.hx,s.hy)-.5)),n.bevel=Math.max(s.bevel,1),n.refract=s.refract,n.mag=s.mag,n.disp=s.disp,n.blurC=s.blurCenter,n.blurE=s.blurEdge,n.frost=s.frost,n.rim=s.rim,n.caustic=s.caustic,n.inner=s.inner,n.topRefl=s.topRefl,n.shOp=s.shadowOpacity,n.shSoft=s.shadowSoftness,n.shOff=s.shadowOffset,n.stretch[0]=s.stretchX,n.stretch[1]=s.stretchY,n.shift[0]=s.shiftX,n.shift[1]=0,F(n.frostCenter,s.frostCenter??f.frostCenter),F(n.frostEdge,s.frostEdge??f.frostEdge),(a||!e.surface)&&(e.surface=getComputedStyle(e.canvas).getPropertyValue("--glass-surface").trim()||f.surface),F(n.surface,e.surface.startsWith("#")?e.surface:f.surface),n.lensOn=s.visible===!1?0:1,n.fgHide=i.fgUnderLens??0,e.lensX=s.x,e.lensY=s.y,e.lensHx=s.visible===!1?0:s.hx*s.stretchX,e.lensHy=s.visible===!1?0:s.hy*s.stretchY,I(e,i),C(e),e.renders++,e.renderMs+=performance.now()-r}let L=0;function q(e){M=0;const a=L?Math.min((e-L)/1e3,1/30):1/60;L=e;const r=d.active?1:0,i=d.mix;d.mix=B.matches?r:d.mix+(r-d.mix)*Math.min(1,a*6),Math.abs(d.mix-r)<.002&&(d.mix=r);const l=d.moved||d.mix!==i;d.moved=!1;let f=d.mix!==r;for(const u of E){const m=u.spec(),s=m.step?.(a,B.matches)??!1;if(s&&(f=!0),!u.visible)continue;const n=K(u,m,a,B.matches);if(n.moving&&(f=!0),s||u.dirty||m.alwaysRender){const p=u.dirty;u.dirty=!1,$(u,p),m.alwaysRender&&(f=!0)}else if(l&&u.devW>0){const p=u.spec();(p.cursorLight&&I(u,p)||n.changed)&&C(u)}else n.changed&&u.devW>0&&C(u)}f?M=requestAnimationFrame(q):L=0}return v(),{async createView(e,a){const r={canvas:e,ctx:e.getContext("2d",{willReadFrequently:!1}),spec:a,bgCanvas:X(),fgCanvas:X(),bgTex:null,fgTex:null,u:ae(),devW:0,devH:0,dpr:0,dirty:!0,visible:!0,surface:"",lensX:0,lensY:0,aim:9999,lensHx:0,lensHy:0,light:{glow:{x:0,v:0},x:0,y:0,press:!1,key:!1},renders:0,renderMs:0};return E.add(r),A.observe(e),O(r,a()),v(),{invalidate:()=>{r.dirty=!0,v()},stats:()=>({renders:r.renders,ms:r.renderMs}),dispose:()=>{E.delete(r),A.unobserve(e),t.deleteTexture(r.bgTex),t.deleteTexture(r.fgTex)}}}}}let V=null;function le(){return V??=ne(),V}export{le as getGlassRuntime};
/*!
MIT License

Copyright (c) 2026 Bilal Abdullah Gürşen

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright 2026 Vercel, Inc.

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.

MIT License

Copyright (c) 2025 Hugeicons

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
