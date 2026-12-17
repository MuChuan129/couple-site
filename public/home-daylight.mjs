import * as THREE from 'three';

// A shared world-space window aperture: absolute metres from the new glass sash.
// The same mask is evaluated on the stage, furnishings and deformed cat mesh.
const windowGLSL=`
  varying vec3 vHomeWorld;
  uniform float homeTime;
  uniform sampler2D homeCanopy;
  vec3 roomWindow(vec3 p) {
    const vec3 ray=vec3(1.,1.20,-.265);
    float depth=5.246-p.x;
    vec3 q=p+ray*depth;
    vec2 uv=vec2((q.z+4.57)/1.75,(q.y-1.05)/1.35);
    float edge=smoothstep(.00,.039,uv.x)*(1.-smoothstep(.96,1.,uv.x))*
      smoothstep(.00,.04,uv.y)*(1.-smoothstep(.96,1.,uv.y));
    float penumbra=.028+depth*.031;
    float rods=smoothstep(.052,.052+penumbra,abs(fract(16.*uv.x)-.5));
    float jamb=smoothstep(.010,.021+depth*.004,abs(uv.x-.5));
    float sill=smoothstep(.008,.018+depth*.004,abs(q.y-1.28))*
      smoothstep(.014,.023+depth*.004,abs(q.y-1.73))*
      smoothstep(.008,.018+depth*.004,abs(q.y-2.16));
    vec2 swayed=uv+vec2(.013*sin(homeTime*.41+uv.y*3.),
      .009*sin(homeTime*.29+uv.x*4.))*(.35+depth*.21);
    float canopy=texture2D(homeCanopy,clamp(swayed,0.,1.)).r;
    float direct=edge*mix(.045,1.,rods*jamb*sill)*mix(.27,1.,canopy)
      *smoothstep(.02,.10,depth)*(1.-smoothstep(3.0,3.45,depth));
    // Weak rebound from the pale glazed floor warms the wall under the window.
    float w=(p.z+4.52)/1.72;
    float under=smoothstep(.03,.14,w)*(1.-smoothstep(.84,.97,w))
      *smoothstep(.04,.19,p.y)*(1.-smoothstep(.82,1.06,p.y))
      *smoothstep(5.13,5.225,p.x)*
      mix(.28,.88,smoothstep(.1,.36,abs(fract((w+.07*p.y)*6.)-.5)));
    return vec3(direct,under,canopy);
  }
`;
const skinWorld=`
  #include <project_vertex>
  vec4 homeLocal=vec4(transformed,1.0);
  #ifdef USE_BATCHING
    homeLocal=batchingMatrix*homeLocal;
  #endif
  #ifdef USE_INSTANCING
    homeLocal=instanceMatrix*homeLocal;
  #endif
  vHomeWorld=(modelMatrix*homeLocal).xyz;
`;
const surfaceLight=`
  #include <lights_fragment_end>
  vec3 sunMask=roomWindow(vHomeWorld);
  if (sunMask.x+sunMask.y>0.00001) {
    vec3 sunDir=normalize(vec3(1.,1.20,-.265));
    vec3 nWorld=inverseTransformDirection(normal,viewMatrix);
    float facing=max(dot(nWorld,sunDir),0.);
    // Beer-like warmer golden fill with diffuse and roughness-limited lobe.
    vec3 gain=vec3(4.20,2.48,1.10)*sunMask.x;
    gain*=.085+.915*facing;
    reflectedLight.directDiffuse+=gain*BRDF_Lambert(diffuseColor.rgb);
    vec3 viewWorld=inverseTransformDirection(normalize(vViewPosition),viewMatrix);
    float shininess=mix(75.,5.,roughnessFactor);
    float shimmer=pow(max(dot(nWorld,normalize(sunDir+viewWorld)),0.),shininess);
    reflectedLight.directSpecular+=sunMask.x*facing*shimmer*
      mix(vec3(.16,.114,.07),diffuseColor.rgb*.31,metalnessFactor);
    reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.14,.087,.042)*sunMask.y;
  }
`;

function canopyTexture() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=192;
  const g=canvas.getContext('2d');
  g.fillStyle='#fff';
  g.fillRect(0,0,192,192);
  let seed=4417;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const arm=(x,y,ex,ey,width,depth)=>{
    g.beginPath();
    g.moveTo(x,y);
    g.quadraticCurveTo((x+ex)/2+8,(y+ey)/2-7,ex,ey);
    g.lineWidth=width;
    g.strokeStyle='rgba(10,12,10,.79)';
    g.lineCap='round';
    g.stroke();
    if(depth<1)return;
    for(let i=0;i<3;i++){
      const s=.39+i*.26;
      const a=x+(ex-x)*s,b=y+(ey-y)*s,sign=i%2?1:-1;
      const angle=Math.atan2(ey-y,ex-x)+sign*(.42+random()*.27);
      const len=(23+random()*22)*(.72+depth*.17);
      const xx=a+Math.cos(angle)*len,yy=b+Math.sin(angle)*len;
      arm(a,b,xx,yy,width*.47,depth-1);
      for(let j=0;j<7;j++){
        g.beginPath();
        g.ellipse(xx+(random()-.5)*39,yy+(random()-.5)*31,
          6+random()*8,3+random()*5,random()*Math.PI,0,Math.PI*2);
        g.fillStyle='rgba(22,26,24,'+(.30+random()*.38)+')';
        g.fill();
      }
    }
  };
  g.filter='blur(2.2px)';
  arm(-9,164,117,44,9,2);
  arm(198,169,133,89,6.8,1);
  arm(70,202,98,133,6.6,1);
  const tex=new THREE.CanvasTexture(canvas);
  tex.colorSpace=THREE.NoColorSpace;
  return tex;
}

function projectOn(mat,uniforms) {
  const prev=mat.onBeforeCompile;
  const oldKey=mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey=()=>oldKey()+';room-sash-dapple-r1';
  mat.onBeforeCompile=(shader,renderer)=>{
    prev.call(mat,shader,renderer);
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader='varying vec3 vHomeWorld;\n'+shader.vertexShader
      .replace('#include <project_vertex>',skinWorld);
    shader.fragmentShader=windowGLSL+shader.fragmentShader
      .replace('#include <lights_fragment_end>',surfaceLight);
  };
  mat.needsUpdate=true;
}

function dustCloud(near) {
  let seed=102284;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const points=[],variation=[];
  for(let i=0;i<(near?27:48);i++){
    const dist=.31+1.46*random();
    const y=1.12+1.17*random()-dist*1.2;
    if(y<.12)continue;
    points.push(5.246-dist,y,-4.46+1.47*random()+dist*.265);
    variation.push(random());
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.setAttribute('variation',new THREE.Float32BufferAttribute(variation,1));
  const dust=new THREE.Points(geo,new THREE.ShaderMaterial({
    uniforms:{t:{value:0},pixel:{value:1}},
    vertexShader:`
      uniform float t,pixel;attribute float variation;varying float light;
      void main(){
        vec3 p=position+vec3(sin(t*.72+variation*33.)*.07,
          sin(t*.53+variation*15.)*.065,cos(t*.32+variation*44.)*.05);
        vec4 here=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*here;
        gl_PointSize=clamp(pixel*(1.+variation*2.4)/max(.6,-here.z),1.,4.2);
        light=(.24+.51*variation)*(.69+.31*sin(t+variation*34.));
      }
    `,
    fragmentShader:`
      varying float light;
      void main(){
        float falloff=1.-smoothstep(.08,.49,length(gl_PointCoord-.5));
        gl_FragColor=vec4(1.,.83,.58,light*falloff*falloff);
      }
    `,
    blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,toneMapped:false,
  }));
  dust.name='Afternoon_WindowDust';
  dust.renderOrder=3;
  return dust;
}

export function addAfternoon(scene,house,cat,renderer) {
  const canopy=canopyTexture();
  const uniforms={homeCanopy:{value:canopy},homeTime:{value:0}};
  const patched=new Set();
  for(const root of [house,cat])root.traverse(o=>{
    if(!o.isMesh)return;
    for(const mat of [o.material].flat()) {
      if(!mat?.isMeshStandardMaterial||patched.has(mat))continue;
      patched.add(mat);
      projectOn(mat,uniforms);
      // Preserve object textures. Only the actual window acquires a warm pass.
      if (/LIV_SUN_WindowGlass/.test(mat.name)) {
        mat.emissive?.setHex(0xffc686);
        mat.emissiveIntensity=.18;
      }
    }
  });
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dust=dustCloud(innerWidth<760);
  if (!reduced) scene.add(dust);
  else {
    dust.geometry.dispose();
    dust.material.dispose();
  }
  const start=performance.now();
  return {
    update(now) {
      const t=reduced?0:(now-start)*.001;
      uniforms.homeTime.value=t;
      if (!reduced) {
        dust.material.uniforms.t.value=t;
        dust.material.uniforms.pixel.value=renderer.getPixelRatio();
      }
    },
    dispose(){canopy.dispose();}
  };
}