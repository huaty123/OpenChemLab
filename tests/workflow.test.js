import test from 'node:test';
import assert from 'node:assert/strict';
import {SOP,currentStep,advancePrep,preparationAllowed,canDeliver,canFilter,buretteReading} from '../docs/chemistry/workflow.js';
const t=(kind,step=0,left=0)=>({kind,step,left});
test('burette requires support and cannot skip preparation',()=>{
  const b=t('burette');
  assert.equal(preparationAllowed(b,false),false);
  assert.throws(()=>advancePrep(b,'clean',false));
  assert.throws(()=>advancePrep(b,'fill',true));
  assert.equal(canDeliver({...b,left:25},true,.1,100,true),false);
});
test('burette ordered steps and independent preparation',()=>{
  let b=t('burette');
  for(const step of SOP.burette.slice(0,-1)){assert.equal(currentStep(b),step);b=advancePrep(b,step,true);}
  assert.equal(currentStep(b),'run');
  b.left=24.8;b.initial=buretteReading(b);assert.ok(Math.abs(b.initial-25.2)<1e-12);
  assert.equal(canDeliver(b,true,.1,100,true),true);
  assert.equal(canDeliver(b,false,.1,100,true),false);
  assert.equal(canDeliver(b,true,.1,.05,true),false);
  assert.equal(canDeliver(b,true,.1,100,false),false);
  b.left-=12.5;assert.ok(Math.abs(buretteReading(b)-b.initial-12.5)<1e-12);
});
test('dropper clean and conditioned before dispensing',()=>{
  let d=t('dropper');
  assert.equal(canDeliver({...d,left:5},false,.1,100,true),false);
  for(const s of ['clean','condition','fill'])d=advancePrep(d,s,false);
  d.left=2;assert.equal(canDeliver(d,false,.05,10,true),true);
  for(const ml of [0,-1,NaN,2.1,6])assert.equal(canDeliver(d,false,ml,10,true),false);
});
test('funnel must be supported, paper inserted and wetted',()=>{
  let f=t('funnel');
  assert.throws(()=>advancePrep(f,'paper',false));
  assert.equal(canFilter(f,true,true,10,20),false);
  f=advancePrep(f,'paper',true);
  assert.equal(canFilter(f,true,true,10,20),false);
  f=advancePrep(f,'wet',true);
  assert.equal(canFilter(f,true,true,10,20),true);
  assert.equal(canFilter(f,false,true,10,20),false);
  assert.equal(canFilter(f,true,true,21,20),false);
});
