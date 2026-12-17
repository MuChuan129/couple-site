// Metres. X is Blender +X, Z is Blender -Y, height is Blender +Z.
// Keep the movement model DOM-free: keyboard and touch use the same collision path.
export const playerRadius = .136;
export const spawn = { x:3.05, z:-1.36, yaw:-.87 };
const clamp = (v,a,b) => Math.max(a, Math.min(b,v));
export const furniture = [
  // min X, max X, min Z, max Z, solid top. A high jump can land on the quilt.
  [.91,3.02,2.04,3.6,.70],[.04,.995,.235,1.86,.78],[.995,1.82,.235,.76,.78],
  [1,1.46,1.18,1.66,.54],[1.51,1.75,.92,1.16,.58],[2.5,2.99,1.46,2.01,.54],
  [2.2,2.48,1.75,2.02,.18],[2.42,3.02,.91,1.46,1.92],[2.51,2.79,.22,.56,.27],
  [1.60,1.85,1.72,1.98,.30],[2.79,2.90,.16,1.05,2.11],
  // Living room.
  [.09,.78,-4.42,-1.03,.45],[1.08,1.72,-2.61,-1.31,.46],[1.66,2.33,-3.36,-2.55,.44],
  [1.27,1.92,-3.8,-3.36,.93],[.07,3.31,-4.94,-4.37,.80],[1.08,1.63,-4.30,-3.79,.41],
  [1.65,2,-4.27,-3.94,.24],[3.33,4.58,-4.94,-4.3,.79],[3.56,4.06,-4.35,-3.91,.44],
  [4.58,5.23,-4.91,-3.8,.58],[4.70,5.23,-3.78,-3.23,.16],[4.70,5.23,-3.23,-2.71,.11],
  [.51,1.28,-.41,-.01,.84],[1.315,1.615,-.36,-.06,.23],
  [1.541,1.869,-1.468,-1.176,.134],[4.581,5.165,-4.92,-4.39,.773]
];
const walls = [
  // Shared wall, staggered door frames, room partition, closed side of the folding door.
  [0,1.93,-.025,.19],[2.76,4.34,-.025,.19],[5.16,5.25,-.025,.19],
  [3.05,3.23,.15,3.65],[4.17,4.25,.14,2.53]
];

function touches(x,z,b,r) {
  const dx=x-clamp(x,b[0],b[1]), dz=z-clamp(z,b[2],b[3]);
  return dx*dx+dz*dz < r*r;
}

export function stairsHeight(x,z) {
  if (z<=.16 || x<=3.13) return 0;
  if (z>=2.527) return -1.539;
  const step=clamp(Math.floor((z-.16)/.263),0,8);
  return -.171 * (x>4.21 ? step+1 : 18-step);
}

export function ground(x,z,r=playerRadius) {
  if (x<r || x>5.25-r || z < -4.95+r || z>3.65-r || walls.some(b=>touches(x,z,b,r))) return Infinity;
  let h=stairsHeight(x,z);
  for (const b of furniture) if (b[4]>h && touches(x,z,b,r)) h=b[4];
  return h;
}

export function createPaws() {
  return { ...spawn, y:0, vy:0, facing:-spawn.yaw, grounded:true, speed:0, step:0 };
}

export function move(p, side, ahead, jump, sprint, elapsed) {
  // Fixed upper bound on step length prevents going through the jamb on slow frames.
  const duration=clamp(elapsed,0,.1);
  const count=Math.ceil(duration*120);
  if (!count) return;
  const dt=duration/count, speed=(sprint ? 2.68 : 1.42) / Math.max(1,Math.hypot(side,ahead));
  const dx=(Math.sin(p.yaw)*ahead + Math.cos(p.yaw)*side)*speed;
  const dz=(-Math.cos(p.yaw)*ahead + Math.sin(p.yaw)*side)*speed;
  if (jump && p.grounded) { p.vy=4.05; p.grounded=false; }
  const startX=p.x, startZ=p.z;
  for (let i=0;i<count;i++) {
    const ceiling=p.y+(p.grounded ? .183 : .008);
    const x=p.x+dx*dt, z=p.z+dz*dt;
    if (ground(x,p.z)<=ceiling) p.x=x;
    if (ground(p.x,z)<=ceiling) p.z=z;
    const h=ground(p.x,p.z);
    if (p.grounded && p.y-h<.19) {
      // Keep the physical height exact while easing only the visual stair transition.
      p.step+=p.y-h;
      p.y=h;
    } else {
      p.vy-=9.81*dt;
      p.y+=p.vy*dt;
      p.grounded=p.y<=h;
      if (p.grounded) { p.y=h; p.vy=0; }
    }
    p.step*=Math.exp(-26*dt);
  }
  p.speed=Math.hypot(p.x-startX,p.z-startZ)/duration;
  if (dx||dz) {
    const delta=Math.atan2(dx,dz)-p.facing;
    p.facing+= Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-16*duration));
  }
}

export function area(p) {
  return p.z<.13 ? '客厅' : p.x<3.14 ? '卧室' : '楼梯间';
}

// Sweep a small volume, not a point, so the near plane cannot pass through the wall.
export function cameraArm(p, elevation, desired) {
  const tx=-Math.sin(p.yaw), tz=Math.cos(p.yaw), y=p.y+p.step+.235;
  for(let d=.052;d<desired;d+=.042) {
    const x=p.x+tx*d, z=p.z+tz*d;
    if(ground(x,z,.058)+.085 > y+d*elevation) return Math.max(.08,d-.048);
  }
  return desired;
}
