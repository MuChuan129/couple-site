// Shared-plane Canvas rig. Six original artwork masks; continuous deformable limbs.
const W=384,H=650;
const pts=s=>s.split(' ').map(p=>p.split(',').map(Number));
const art={
rose:{
h:[191,373],n:[198,166],face:[222,119,196,122,168,88,217,76],
head:'112,138 110,106 118,66 137,35 165,15 197,6 222,6 253,18 273,49 285,80 286,102 288,137 303,174 308,199 298,217 282,207 267,191 253,190 244,204 233,193 232,180 222,169 206,172 190,178 174,176 164,169 171,160 162,147 143,145 136,150 114,165',
body:'118,188 139,163 175,163 190,179 211,172 230,170 249,188 242,201 233,213 240,233 249,246 258,274 270,298 262,314 267,340 271,373 274,391 258,400 238,407 219,411 205,417 189,418 158,412 138,404 113,399 112,381 116,354 121,329 126,316 114,303 112,279 117,261 131,244 136,225 132,208',
farArm:'76,236 81,220 100,201 113,184 126,180 129,170 132,159 141,147 153,145 169,150 175,160 169,175 157,184 154,196 151,207 150,224 143,240 127,257 112,270 96,270 83,263 77,251',
nearArm:'254,191 272,191 286,203 302,220 310,232 318,244 321,261 319,274 310,286 299,294 281,299 270,293 262,280 257,261 249,246 247,234 235,228 232,220 235,204 244,196',
farLeg:'130,364 151,367 180,380 188,400 182,418 173,442 158,477 149,508 143,532 140,557 141,578 151,596 156,614 154,637 141,642 110,642 81,637 74,623 75,599 86,580 85,560 87,541 87,521 93,490 102,460 116,435 118,411 111,397 118,377',
nearLeg:'202,373 230,363 261,378 270,397 265,416 265,440 269,468 279,495 282,523 287,541 287,563 285,578 297,591 309,607 315,626 306,637 283,641 265,636 238,634 230,624 233,600 237,582 230,558 227,536 221,513 216,485 207,461 202,440 198,416',
j:{farArm:'139,190 105,237 153,164',nearArm:'270,220 290,270 251,215',farLeg:'155,378 127,479 111,568',nearLeg:'226,384 248,483 259,575'},
cut:{head:['130,164 138,150 153,145 168,150 173,159 169,171 158,183 148,188 130,185'],
body:['235,205 244,196 267,201 275,213 270,229 261,241 253,240 246,230 234,225','119,196 127,184 143,179 148,194 141,219 126,239 118,254 110,252 112,231']}},
blue:{
h:[145,384],n:[153,183],face:[180,133,158,137,130,100,188,102],
head:'74,68 81,54 88,35 109,18 138,6 159,6 185,11 210,23 225,43 232,68 234,88 233,106 218,114 209,129 205,150 195,172 180,193 158,200 136,196 131,182 137,170 134,164 119,160 111,165 100,162 84,137 83,123 73,113 68,95',
body:'100,188 112,175 128,182 139,196 157,196 178,182 195,179 214,188 230,207 234,221 225,246 216,267 217,286 229,315 232,342 217,356 225,383 236,415 239,445 220,455 188,463 157,461 137,459 115,467 83,465 52,448 51,431 58,407 64,377 73,354 72,327 70,310 77,288 86,270 86,235',
farArm:'35,250 48,232 62,216 74,194 83,183 91,174 104,164 117,158 131,164 140,175 139,188 126,202 118,213 111,230 107,252 102,275 93,293 82,305 62,309 48,301 37,285 32,266',
nearArm:'207,208 228,207 245,215 261,233 275,258 281,281 282,311 273,332 260,346 243,352 225,348 212,339 203,334 188,328 175,323 161,318 153,309 150,297 153,280 159,273 173,267 185,268 197,275 208,281 219,280 219,253',
farLeg:'67,411 94,416 126,426 127,447 118,467 115,492 109,519 104,543 104,561 107,579 107,599 100,622 87,634 58,635 36,633 17,632 12,621 16,608 25,587 34,568 42,552 50,529 48,514 52,487 60,465 60,439',
nearLeg:'156,419 182,410 209,411 228,425 234,446 230,461 241,482 251,509 255,531 262,548 268,560 280,580 293,607 299,624 291,634 269,638 249,635 218,630 208,618 209,597 213,574 207,551 199,523 192,502 178,484 167,468 159,447',
j:{farArm:'98,211 66,269 116,181',nearArm:'223,221 252,313 174,288',farLeg:'102,430 85,496 74,552',nearLeg:'187,426 211,490 235,555'},
cut:{head:['103,166 115,158 128,161 137,167 140,177 133,188 121,197 109,199 104,180'],
body:['152,280 161,267 176,265 189,273 209,282 231,280 235,298 228,318 215,331 195,329 178,322 160,315 151,307','76,225 87,197 102,174 116,176 123,193 112,216 103,235 92,257 81,279 71,292 61,285 65,252']}}
};
const limbs=['farArm','nearArm','farLeg','nearLeg'], groups=['head','body',...limbs];
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>{t=clamp(t);return t*t*(3-2*t);};
const pulse=(t,a,b,c,d)=>smooth((t-a)/(b-a))*(1-smooth((t-c)/(d-c)));
const rad=d=>d*Math.PI/180;
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
const rot=(x,y,a)=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)];
const cache=new WeakMap();
function path(c,p){
  c.moveTo(...p[0]);
  for(let i=1;i<p.length;i++) c.lineTo(...p[i]);
  c.closePath();
}
function prep(image,poly,erase,j,name){
  const x0=Math.min(...poly.map(p=>p[0]))-1,y0=Math.min(...poly.map(p=>p[1]))-1;
  const w=Math.max(...poly.map(p=>p[0]))-x0+1,h=Math.max(...poly.map(p=>p[1]))-y0+1;
  const src=document.createElement('canvas');src.width=w;src.height=h;
  const c=src.getContext('2d',{willReadFrequently:Boolean(j)});
  c.translate(-x0,-y0);c.beginPath();path(c,poly);c.clip();c.drawImage(image,0,0,W,H);
  if(erase?.length){
    c.globalCompositeOperation='destination-out';
    for(const shape of erase){c.beginPath();path(c,pts(shape));c.fill();}
  }
  const result={x0,y0,w,h,src,verts:[],tri:[],poly};
  if(!j)return result;
  let pix;try{pix=c.getImageData(0,0,w,h).data;}catch{}
  const nx=Math.max(3,Math.ceil(w/29)),ny=Math.max(4,Math.ceil(h/27));
  const [a,b,d]=j;
  const dx=b[0]-a[0],dy=b[1]-a[1],ex=d[0]-b[0],ey=d[1]-b[1];
  const ld=dx*dx+dy*dy,le=ex*ex+ey*ey;
  for(let py=0;py<=ny;py++)for(let px=0;px<=nx;px++){
    const u=px*w/nx,v=py*h/ny,x=x0+u,y=y0+v;
    let weight;
    if(name.endsWith('Arm')){
      const s=clamp(((x-a[0])*dx+(y-a[1])*dy)/ld),t=clamp(((x-b[0])*ex+(y-b[1])*ey)/le);
      const upper=Math.hypot(x-a[0]-s*dx,y-a[1]-s*dy),lower=Math.hypot(x-b[0]-t*ex,y-b[1]-t*ey);
      weight=mix(.5,smooth((upper-lower+15)/30),clamp(Math.hypot(x-b[0],y-b[1])/21));
    }else{
      weight=smooth((((x-b[0])*ex+(y-b[1])*ey)/Math.sqrt(le)+26)/52);
    }
    result.verts.push({u,v,X:x,Y:y,weight,x:0,y:0});
  }
  const opaque=(a,b)=>{
    if(!pix)return true;
    for(let y=Math.floor(a.v);y<Math.min(h,b.v+1);y+=2)
      for(let x=Math.floor(a.u);x<Math.min(w,b.u+1);x+=2)if(pix[4*(y*w+x)+3]>6)return true;
    return false;
  };
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
    const a=y*(nx+1)+x,b=a+1,c=a+nx+1,d=c+1;
    if(opaque(result.verts[a],result.verts[d]))result.tri.push([a,b,d],[a,d,c]);
  }
  return result;
}
function getRig(image,id){
  let variants=cache.get(image);
  if(!variants){variants=new Map();cache.set(image,variants);}
  if(variants.has(id))return variants.get(id);
  const def=art[id],joint=Object.fromEntries(limbs.map(n=>[n,pts(def.j[n])]));
  const parts=Object.fromEntries(groups.map(n=>[n,prep(image,pts(def[n]),def.cut[n],joint[n],n)]));
  const result={def,joint,parts};variants.set(id,result);return result;
}
function bodyPoint(p,hip,t){
  const [x,y]=rot(p[0]-hip[0],p[1]-hip[1],t.lean);
  return [hip[0]+x+t.shift,hip[1]+y+t.drop];
}
function rigid(ctx,p,pivot,target,a){
  ctx.save();ctx.translate(...target);ctx.rotate(a);
  ctx.drawImage(p.src,p.x0-pivot[0],p.y0-pivot[1]);ctx.restore();
}
function skin(out,j,hip,t,pair){
  const [a,b]=j,[ox,oy]=bodyPoint(a,hip,t);
  const r1=t.lean+pair[0],r2=r1+pair[1],c1=Math.cos(r1),s1=Math.sin(r1),c2=Math.cos(r2),s2=Math.sin(r2);
  const [bx,by]=rot(b[0]-a[0],b[1]-a[1],r1);
  for(const v of out.verts){
    const x=v.X-a[0],y=v.Y-a[1],k=v.X-b[0],l=v.Y-b[1];
    v.x=ox+mix(x*c1-y*s1,bx+k*c2-l*s2,v.weight);
    v.y=oy+mix(x*s1+y*c1,by+k*s2+l*c2,v.weight);
  }
}
function warp(ctx,part){
  const verts=part.verts;
  for(const [i,j,k] of part.tri){
    const a=verts[i],b=verts[j],c=verts[k],
      du=b.u-a.u,dv=b.v-a.v,eu=c.u-a.u,ev=c.v-a.v,den=du*ev-dv*eu;
    const dx=b.x-a.x,dy=b.y-a.y,ex=c.x-a.x,ey=c.y-a.y;
    if(dx*ey-dy*ex<.03)continue;
    const P=(dx*ev-ex*dv)/den,Q=(dy*ev-ey*dv)/den,R=(du*ex-eu*dx)/den,S=(du*ey-eu*dy)/den;
    const cx=(a.x+b.x+c.x)/3,cy=(a.y+b.y+c.y)/3;
    ctx.save();ctx.beginPath();
    for(let p=0;p<3;p++){
      const v=p===0?a:p===1?b:c;
      const bleed=.88/Math.max(1,Math.hypot(v.x-cx,v.y-cy));
      const x=v.x+(v.x-cx)*bleed,y=v.y+(v.y-cy)*bleed;
      if(p)ctx.lineTo(x,y);else ctx.moveTo(x,y);
    }
    ctx.closePath();ctx.clip();
    ctx.transform(P,Q,R,S,a.x-P*a.u-R*a.v,a.y-Q*a.u-S*a.v);
    ctx.drawImage(part.src,0,0);ctx.restore();
  }
}
function aim(j,d1,d2,power,base=[0,0]){
  const u=Math.atan2(j[1][1]-j[0][1],j[1][0]-j[0][0]),v=Math.atan2(j[2][1]-j[1][1],j[2][0]-j[1][0]);
  const shoulder=wrap(rad(d1)-u);
  return [mix(base[0],shoulder,power),mix(base[1],wrap(rad(d2)-v-shoulder),power)];
}
function pose(state,f,time,j){
  const b=Math.sin(time*5.5),stride=Math.sin(time*16);
  const p={lean:b*.011,head:b*.013,shift:0,drop:b*3,tumble:0,expr:'',
    farArm:[b*.035,-b*.022],nearArm:[-b*.031,b*.027],farLeg:[0,0],nearLeg:[0,0]};
  const wind=pulse(f,0,.16,.23,.40),reach=pulse(f,.19,.42,.56,.87),recoil=pulse(f,.48,.64,.81,1);
  const far=(a,b,t,base)=>aim(j.farArm,a,b,t,base);
  const near=(a,b,t,base)=>aim(j.nearArm,a,b,t,base);
  switch(state){
  case 'walk':
    Object.assign(p,{lean:.036,drop:-Math.abs(stride)*13,head:-stride*.032,
      farArm:[stride*.32,Math.max(0,stride)*.13],nearArm:[-stride*.35,-Math.max(0,-stride)*.20],
      farLeg:[stride*.50,-Math.max(0,-stride)*.64],nearLeg:[-stride*.55,Math.max(0,stride)*.67]});break;
  case 'jump':
    Object.assign(p,{drop:4,lean:-.11,head:.10,farArm:far(109,238,.44),nearArm:near(42,307,.64),farLeg:[.53,-.72],nearLeg:[-.58,.87]});break;
  case 'crouch':
    Object.assign(p,{lean:.12,head:-.11,shift:21,drop:6,expr:'focus',farLeg:[.73,-1.08],nearLeg:[-.87,1.29],
      farArm:far(111,321,.58),nearArm:near(45,251,.51)});break;
  case 'punch':
    Object.assign(p,{lean:-wind*.16+reach*.19-recoil*.06,head:-reach*.16,shift:-19*wind+38*reach,
      nearArm:near(3,-12,reach,[wind*.48,wind*.27]),farArm:far(122,295,clamp(.17+wind*.63+reach*.20)),
      farLeg:[.15*reach,-.17*reach],nearLeg:[-.25*reach,.22*wind],expr:reach>.64?'focus':''});break;
  case 'kick':{
    const kick=pulse(f,.14,.38,.59,.86);
    Object.assign(p,{lean:-kick*.22-wind*.11,head:kick*.21,shift:-42*kick,
      farArm:far(151,213,kick*.80),nearArm:near(69,304,.42*kick),farLeg:[.19*kick,-.35*kick],
      nearLeg:aim(j.nearLeg,13,-13,kick,[-.33*wind,.61*wind]),expr:kick>.55?'focus':''});break;
  }
  case 'block':
    Object.assign(p,{lean:-.18,shift:-18,head:.11,farArm:far(46,289,.64),nearArm:near(52,256,.76),farLeg:[.16,-.24],nearLeg:[-.26,.36],expr:'focus'});break;
  case 'special':{
    const power=pulse(f,.20,.38,.65,.95);
    Object.assign(p,{lean:-wind*.17+power*.23,head:wind*.16-power*.10,shift:-27*wind+42*power,
      nearArm:near(-10,-13,power,[wind*.33,wind*.72]),farArm:far(20,-2,power*.91,[-wind*.42,wind*.18]),
      farLeg:[.21*power,-.29*power],nearLeg:[-.36*power,.31*power],expr:'focus'});break;
  }
  case 'kiss':{
    const gather=pulse(f,.01,.21,.45,.64),blow=pulse(f,.43,.58,.69,.95);
    Object.assign(p,{lean:.11*blow-.055*gather,head:-.12*gather+.055*blow,shift:12*blow,
      expr:gather>.24||blow>.28?'kiss':'',farArm:far(100,296,.55*gather),
      nearArm:near(20,-8,.72*blow,near(52,279,.94*gather))});break;
  }
  case 'hit':{
    const hit=.82+.18*Math.sin(time*42);
    Object.assign(p,{lean:-.23*hit,shift:-23,head:-.15*hit,drop:11,expr:'hurt',
      farArm:far(124,226,.52),nearArm:near(39,56,.63),farLeg:[.23,-.39],nearLeg:[-.24,.46]});break;
  }
  case 'victory':{
    const v=Math.sin(time*7.4);
    Object.assign(p,{drop:-Math.max(0,v)*12,head:-.09+v*.07,farArm:far(214+v*7,264+v*8,.8),
      nearArm:near(-72+v*7,-79+v*12,.94),farLeg:[.08,-.12],nearLeg:[-.08,.14],expr:'joy'});break;
  }
  case 'ko':case 'defeat':
    Object.assign(p,{tumble:-1.25,lean:-.17,shift:-6,head:-.21,expr:'hurt',
      farArm:far(154,221,.78),nearArm:near(38,51,.67),farLeg:[.47,-.74],nearLeg:[-.37,.56]});break;
  case 'draw':
    Object.assign(p,{nearArm:near(40,303,.5),head:.087});break;
  }
  return p;
}
function expressions(c,def,t,id,damage,flash){
  const [x,y,mx,my,ex1,ey1,ex2,ey2]=def.face;
  if(damage>=.22||flash>.14){
    const ink=damage>=.65?'143,78,121':'206,94,119';
    const a=.16+clamp((damage-.22)/.48)*.22+Math.min(.12,flash*.14);
    const g=c.createRadialGradient(x,y,1,x,y,19);
    g.addColorStop(0,'rgba('+ink+','+a+')');g.addColorStop(1,'rgba('+ink+',0)');
    c.fillStyle=g;c.beginPath();c.ellipse(x,y,18,11,-.22,0,Math.PI*2);c.fill();
  }
  if(damage>=.51){
    c.lineWidth=1.7;c.strokeStyle='rgba(108,73,94,.56)';c.lineCap='round';
    c.beginPath();c.moveTo(x+3,y-2);c.lineTo(x+9,y-7);c.moveTo(x+8,y+1);c.lineTo(x+13,y-3);c.stroke();
  }
  if(t.expr==='hurt'||t.expr==='kiss'){
    for(const [u,v] of [[ex1,ey1],[ex2,ey2]]){
      c.save();c.translate(u,v+1);
      c.fillStyle=id==='rose'?'rgba(226,168,135,.95)':'rgba(217,160,125,.95)';
      c.beginPath();c.ellipse(0,0,11.8,7.8,-.11,0,Math.PI*2);c.fill();
      c.strokeStyle='rgba(46,32,37,.84)';c.lineWidth=2.35;c.lineCap='round';
      c.beginPath();c.moveTo(-9,0);c.quadraticCurveTo(0,t.expr==='hurt'?5:-5,9,-.6);c.stroke();c.restore();
    }
  }
  if(t.expr==='kiss'){
    c.fillStyle='rgba(211,132,110,.95)';c.beginPath();c.ellipse(mx,my,8.7,5.4,0,0,Math.PI*2);c.fill();
    c.strokeStyle='#764247';c.lineWidth=2;c.lineCap='round';
    c.beginPath();c.moveTo(mx-3,my+1);c.quadraticCurveTo(mx+6,my-3,mx+1,my-4);c.stroke();
  }
}
function scuff(c,def,t,id,damage){
  if(damage<.52)return;
  const at=bodyPoint(id==='rose'?[164,270]:[200,326],def.h,t);
  c.save();c.translate(...at);c.rotate(t.lean-.42);
  const ink=id==='rose'?'106,91,105':'190,172,201';
  c.fillStyle='rgba('+ink+',.21)';c.beginPath();c.ellipse(0,0,11,4.4,0,0,Math.PI*2);c.fill();
  c.lineCap='round';c.lineWidth=1.45;c.strokeStyle='rgba('+ink+',.66)';
  c.beginPath();c.moveTo(-8,3);c.lineTo(8,-2);c.moveTo(-4,7);c.lineTo(3,5);c.stroke();
  if(damage>=.77){
    // Fabric snag only. The same opaque material remains underneath.
    c.strokeStyle=id==='rose'?'rgba(101,78,96,.68)':'rgba(218,197,218,.55)';
    c.lineWidth=1.6;c.beginPath();c.moveTo(3,-12);c.lineTo(9,-7);c.lineTo(6,-4);c.lineTo(13,1);c.stroke();
    c.strokeStyle='rgba(244,223,232,.72)';c.beginPath();c.moveTo(9,-7);c.lineTo(13,-10);c.moveTo(8,-2);c.lineTo(13,-3);c.stroke();
  }
  c.restore();
}
// A small continuous shaded core under each long-sleeve mesh closes the seam when
// the very bent original elbow unfolds. The textured mesh remains the top layer.
const fabrics={
 rose:{upper:['#8a7978','#e5dbd5','#f8eee7'],lower:['#a0908b','#e9dfd7','#f5e9e2']},
 blue:{upper:['#292c3e','#4d5066','#666982'],lower:['#a9674f','#e0a079','#edb18c']}
};
function tapered(ctx,start,end,r1,r2,colors){
  const [x,y]=start,[X,Y]=end,d=Math.hypot(X-x,Y-y);
  if(d<1)return;
  const ux=(X-x)/d,uy=(Y-y)/d,nx=-uy,ny=ux;
  const g=ctx.createLinearGradient(x+nx*r1,y+ny*r1,x-nx*r1,y-ny*r1);
  g.addColorStop(0,colors[0]);g.addColorStop(.48,colors[1]);g.addColorStop(.82,colors[2]);g.addColorStop(1,colors[1]);
  ctx.fillStyle=g;ctx.beginPath();ctx.moveTo(x+nx*r1,y+ny*r1);
  ctx.bezierCurveTo(x+ux*d*.37+nx*r1,y+uy*d*.37+ny*r1,X-ux*d*.25+nx*r2,Y-uy*d*.25+ny*r2,X+nx*r2,Y+ny*r2);
  ctx.quadraticCurveTo(X+ux*r2,Y+uy*r2,X-nx*r2,Y-ny*r2);
  ctx.bezierCurveTo(X-ux*d*.33-nx*r2,Y-uy*d*.33-ny*r2,x+ux*d*.34-nx*r1,y+uy*d*.34-ny*r1,x-nx*r1,y-ny*r1);
  ctx.quadraticCurveTo(x-ux*r1,y-uy*r1,x+nx*r1,y+ny*r1);ctx.fill();
}
function sleeveBridge(ctx,j,def,t,n,id){
  if(Math.abs(t[n][0])+Math.abs(t[n][1])<.47)return;
  const [a,b,d]=j, rootAngle=t.lean+t[n][0], finishAngle=rootAngle+t[n][1];
  const a0=bodyPoint(a,def.h,t),bb=rot(b[0]-a[0],b[1]-a[1],rootAngle);
  const b0=[a0[0]+bb[0],a0[1]+bb[1]],d1=rot(d[0]-b[0],d[1]-b[1],finishAngle);
  const d0=[b0[0]+d1[0]*.80,b0[1]+d1[1]*.80];
  const attach=[mix(a0[0],def.h[0]+t.shift,.22),a0[1]+7];
  const fabric=fabrics[id];
  tapered(ctx,attach,b0,id==='rose'?15:18,id==='rose'?12:16,fabric.upper);
  if(id==='blue'){
    const cuff=[b0[0]+d1[0]*.24,b0[1]+d1[1]*.24];
    tapered(ctx,b0,cuff,15,13,['#6f837a','#a7b5a0','#b9c8b2']);
    tapered(ctx,cuff,d0,11,8,fabric.lower);
  }else tapered(ctx,b0,d0,12,9,fabric.lower);
}
function hipBridge(ctx,j,def,t,n,id){
  if(Math.abs(t[n][0])<.26)return;
  const [a,b]=j,root=t.lean+t[n][0],at=bodyPoint(a,def.h,t);
  const q=rot((b[0]-a[0])*.39,(b[1]-a[1])*.39,root);
  const hip=[mix(at[0],def.h[0]+t.shift,.13),at[1]-5];
  tapered(ctx,hip,[at[0]+q[0],at[1]+q[1]],id==='rose'?22:18,15,
    id==='rose'?['#9d6857','#d5a786','#edc2a3']:['#80584e','#b8856b','#d4a087']);
}
function sole(data,t){
  const {def,parts,joint}=data;
  let y=-Infinity;
  if(t.tumble){
    const a=Math.sin(t.tumble),b=Math.cos(t.tumble);
    const add=(x,v)=>{y=Math.max(y,def.h[1]+a*(x-def.h[0])+b*(v-def.h[1]));};
    for(const n of limbs)for(const tri of parts[n].tri)for(const k of tri){
      const v=parts[n].verts[k];add(v.x,v.y);
    }
    const h=bodyPoint(def.n,def.h,t);
    for(const [x,v] of parts.head.poly){
      const q=rot(x-def.n[0],v-def.n[1],t.lean+t.head);add(h[0]+q[0],h[1]+q[1]);
    }
  }else{
    for(const n of ['farLeg','nearLeg']){
      const [a,b]=joint[n],at=bodyPoint(a,def.h,t),r=t.lean+t[n][0],k=r+t[n][1];
      const by=rot(b[0]-a[0],b[1]-a[1],r)[1];
      for(const [x,v] of parts[n].poly)if(v>=593)
        y=Math.max(y,at[1]+by+rot(x-b[0],v-b[1],k)[1]);
    }
  }
  return Number.isFinite(y)?y:637;
}
/** x/y: feet on common plane. height: standing pixels. phase and damage: 0-1. time: seconds. */
export function createFighterRig(image,{variant}={}){
  const id=variant==='blue'||variant==='rose'?variant:/blue/i.test(image?.src||'')?'blue':'rose';
  let data;
  return {draw(ctx,{x=0,y=0,height=190,facing=1,state='stand',phase=0,time=0,damage=0,flash=0,reduceMotion=false}={}){
    if(!image||image.complete===false||!(image.naturalWidth||image.width))return false;
    if(!data)data=getRig(image,id);
    const {def,parts,joint}=data,t=pose(state,clamp(phase),reduceMotion?0:time,joint);
    for(const n of limbs)skin(parts[n],joint[n],def.h,t,t[n]);
    const floor=sole(data,t),size=height/634,head=bodyPoint(def.n,def.h,t);
    ctx.save();ctx.translate(x,y);ctx.scale(facing<0?-size:size,size);ctx.translate(-def.h[0],-floor);
    if(t.tumble){ctx.translate(...def.h);ctx.rotate(t.tumble);ctx.translate(-def.h[0],-def.h[1]);}
    hipBridge(ctx,joint.farLeg,def,t,'farLeg',id);warp(ctx,parts.farLeg);
    hipBridge(ctx,joint.nearLeg,def,t,'nearLeg',id);warp(ctx,parts.nearLeg);
    sleeveBridge(ctx,joint.farArm,def,t,'farArm',id);warp(ctx,parts.farArm);
    rigid(ctx,parts.body,def.h,bodyPoint(def.h,def.h,t),t.lean);
    scuff(ctx,def,t,id,clamp(damage));
    rigid(ctx,parts.head,def.n,head,t.lean+t.head);
    ctx.save();ctx.translate(...head);ctx.rotate(t.lean+t.head);ctx.translate(-def.n[0],-def.n[1]);
    expressions(ctx,def,t,id,clamp(damage),clamp(flash));ctx.restore();
    sleeveBridge(ctx,joint.nearArm,def,t,'nearArm',id);warp(ctx,parts.nearArm);ctx.restore();
    return true;
  }};
}

