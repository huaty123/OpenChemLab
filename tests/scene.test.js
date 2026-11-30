import test from 'node:test';
import assert from 'node:assert/strict';
import {clampCamera,worldToScreen,screenToWorld,zoomCamera,panCamera,pourAllowed,bottleRetention,pourRate,advanceHandPour,dispensedAmount} from '../docs/chemistry/scene.js';
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,`${a} vs ${b}`);
test('viewport transform round trip under zoom and pan',()=>{
  const c={z:1.8,x:-270,y:-110},p={x:360,y:240};
  const q=screenToWorld(worldToScreen(p,c),c);near(q.x,p.x);near(q.y,p.y);
});
test('zoom around anchor, clamp pan to workspace, reset bounds',()=>{
  const c={z:1,x:0,y:0},a={x:300,y:210},q=zoomCamera(c,1.8,a,900,600);
  const p=worldToScreen(a,q);near(p.x,a.x);near(p.y,a.y);
  assert.deepEqual(clampCamera({z:3,x:100,y:-9999},900,600),{z:2.25,x:0,y:-750});
  assert.deepEqual(panCamera(q,-9999,9999,900,600),{z:1.8,x:900*(1-1.8),y:0});
});
test('cap, connected instrument, room and liquid inventory gate dispensing',()=>{
  const b={left:50,capped:true};assert.equal(pourAllowed(b,50,false),false);
  b.capped=false;assert.equal(pourAllowed(b,50,false),true);
  assert.equal(pourAllowed(b,50,true),false);
  assert.equal(pourAllowed(b,0,false),false);
  assert.equal(pourAllowed({...b,left:0},50,false),false);
});
test('liquid reaches mouth only at appropriate inclination in the 2D profile',()=>{
  assert.equal(pourRate(0,50),0);assert.equal(pourRate(45,50),0);
  assert.equal(pourRate(90,5),0);assert.ok(pourRate(126,50)>0);
  assert.ok(bottleRetention(90)>bottleRetention(130));assert.ok(bottleRetention(180)<1e-8);
});
test('continuous dose stops at available excess, receiver room and inventory',()=>{
  let n=0;
  for(let k=0;k<1000;k++)n=advanceHandPour(n,.1,126,50,7.25);
  near(n,7.25);
  n=0;for(let k=0;k<1000;k++)n=advanceHandPour(n,.1,90,50,100);
  near(n,50-bottleRetention(90),1e-6);
  n=0;for(let k=0;k<1000;k++)n=advanceHandPour(n,.1,180,2,100);
  near(n,2,1e-6);assert.equal(dispensedAmount(n,2,100),2);
});
test('frame stalls do not cause an unbounded dose; round down to capacity',()=>{
  assert.ok(advanceHandPour(0,999,180,50,100)<=.96+1e-10);
  assert.equal(dispensedAmount(10.999,50,50),10.99);
  assert.equal(dispensedAmount(20,50,3.009),3);
  assert.equal(dispensedAmount(20,2.009,50),2);
});
