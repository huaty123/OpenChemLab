// Viewport transforms and explicitly virtual, bounded interactive dispensing.
// Flow is a UI model, NOT a measured hydraulic law or reaction kinetics.
const bound=(n,a,b)=>Math.max(a,Math.min(b,n));
export const CAMERA_LIMITS={min:1,max:2.25};
export function clampCamera(c,w,h){
  const z=bound(c.z,CAMERA_LIMITS.min,CAMERA_LIMITS.max);
  return {z,x:bound(c.x,w*(1-z),0),y:bound(c.y,h*(1-z),0)};
}
export function worldToScreen(p,c){return {x:p.x*c.z+c.x,y:p.y*c.z+c.y};}
export function screenToWorld(p,c){return {x:(p.x-c.x)/c.z,y:(p.y-c.y)/c.z};}
export function zoomCamera(c,z,anchor,w,h){
  const p=screenToWorld(anchor,c);
  z=bound(z,CAMERA_LIMITS.min,CAMERA_LIMITS.max);
  return clampCamera({z,x:anchor.x-p.x*z,y:anchor.y-p.y*z},w,h);
}
export function panCamera(c,dx,dy,w,h){
  return clampCamera({z:c.z,x:c.x+dx,y:c.y+dy},w,h);
}
export function pourAllowed(bottle,room,connected){
  return !!bottle&&!bottle.capped&&!connected&&Number.isFinite(bottle.left)&&bottle.left>=.01&&Number.isFinite(room)&&room>=.01;
}
// Same profile as the rendered work-liquid bottle, with a geometric
// retained-volume estimate. The 2D area-to-volume mapping is illustrative.
export const BOTTLE_PROFILE=[[-10,0],[10,0],[10,12],[24,22],[28,30],[28,82],[23,90],[-23,90],[-28,82],[-28,30],[-24,22],[-10,12]];
function profileArea(p){return Math.abs(p.reduce((n,a,i)=>{const b=p[(i+1)%p.length];return n+a[0]*b[1]-a[1]*b[0];},0)/2);}
const profileCapacity=profileArea(BOTTLE_PROFILE)*.73;
export function bottleRetention(angle){
  const a=bound(Math.abs(angle),0,180)*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  const p=BOTTLE_PROFILE.map(([x,y])=>[x*c-y*s,x*s+y*c]),out=[];
  for(let i=0;i<p.length;i++){
    const q=p[i],r=p[(i+1)%p.length],low=q[1]>=0,next=r[1]>=0;
    if(low)out.push(q);
    if(low!==next){const t=-q[1]/(r[1]-q[1]);out.push([q[0]+t*(r[0]-q[0]),0]);}
  }
  return bound(50*profileArea(out)/profileCapacity,0,50);
}
export function pourRate(angle,remaining=50){
  if(!Number.isFinite(remaining)||remaining<=0)return 0;
  return 8*bound((remaining-bottleRetention(angle))/4,0,1);
}
export function advanceHandPour(amount,dt,angle,available,room){
  if(![amount,dt,angle,available,room].every(Number.isFinite))throw Error('无效的虚拟倾倒状态');
  const limit=Math.max(0,Math.min(available,room)),left=Math.max(0,available-amount);
  const excess=Math.max(0,left-bottleRetention(angle));
  return bound(amount+Math.min(excess,pourRate(angle,left)*bound(dt,0,.12)),0,limit);
}
export function dispensedAmount(amount,available,room){
  if(![amount,available,room].every(Number.isFinite))return 0;
  // Floor to 0.01 mL; never dispense past either inventory or capacity.
  return Math.max(0,Math.floor(Math.min(amount,available,room)*100+1e-8)/100);
}
