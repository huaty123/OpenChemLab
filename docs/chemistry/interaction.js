export function clientToScene(clientX,clientY,rect,width,height){
  return {x:(clientX-rect.left)*width/Math.max(1,rect.width),y:(clientY-rect.top)*height/Math.max(1,rect.height)};
}
export function chooseDropTarget(point,targets,tolerance=30){
  // Body, lip and label are one target. Rank by distance to the rectangle,
  // then its centre; do not let unrelated instrument hitboxes mask a vessel.
  let best=null,bestScore=Infinity;
  for(const t of targets){
    const dx=Math.max(t.x-point.x,0,point.x-t.x-t.w);
    const dy=Math.max(t.y-point.y,0,point.y-t.y-t.h);
    const distance=Math.hypot(dx,dy);
    if(distance>tolerance)continue;
    const centre=Math.hypot(point.x-t.x-t.w/2,point.y-t.y-t.h/2);
    const score=distance*1000+centre;
    if(score<bestScore){bestScore=score;best=t;}
  }
  return best;
}
