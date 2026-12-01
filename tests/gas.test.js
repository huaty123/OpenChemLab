import test from 'node:test';
import assert from 'node:assert/strict';
import {solve,inventory,GAS_HEADSPACE_ML,GAS_RT} from '../docs/chemistry/equilibrium.js';
import {emptyGasSample,validateGasSample,samplePressure,planGasSample,gasSampleTotal} from '../docs/chemistry/gas.js';
import {buildStudy} from '../docs/chemistry/study.js';
const doses=[{id:'Na2CO3',ml:25,m:.02},{id:'HCl',ml:25,m:.05}];
const opt={gas:true,activity:'davies'};
const near=(a,b,e=1e-10)=>assert.ok(Math.abs(a-b)<e,`${a} vs ${b}`);
test('default gas headspace remains 100 mL; larger headspace decreases partial pressure',()=>{
 const a=solve(doses,opt),b=solve(doses,{...opt,gasVolumeMl:200});
 assert.equal(a.status,'ok');assert.equal(b.status,'ok');assert.equal(a.gasVolumeMl,100);
 assert.ok(b.gas[0].partialPressure<a.gas[0].partialPressure);
 assert.ok(b.gas[0].mol>a.gas[0].mol);
 assert.throws(()=>solve(doses,{...opt,gasVolumeMl:201}));
});
test('all sample volumes close carbon and match source partial pressure',()=>{
 for(const ml of [25,50,100]){
  const r=planGasSample(doses,opt,emptyGasSample(ml));
  near(r.sourceCarbonBefore,.0005);
  near(r.sourceCarbonBefore,r.sourceCarbonAfter+r.sample.mol);
  near(samplePressure(r.sample),r.partialPressure,1e-8);
  near(r.after.gas[0].partialPressure,r.partialPressure,1e-8);
  near(inventory(r.remaining).volume,.05);
  assert.equal(r.sample.batches,1);assert.equal(r.totalVolume,100+ml);
  for(const [k,n] of Object.entries(inventory(doses).totals))if(k!=='C')near(inventory(r.remaining).totals[k],n);
 }
});
test('larger receiver collects more CO2 without creating matter',()=>{
 const samples=[25,50,100].map(ml=>planGasSample(doses,opt,emptyGasSample(ml)).sample.mol);
 assert.ok(samples[0]<samples[1]&&samples[1]<samples[2]&&samples[2]<.0005);
});
test('repeated sampling tracks carbon while keeping isolated sample separate',()=>{
 let remaining=doses,total=0,s=emptyGasSample(50);
 for(let k=0;k<5;k++){
   const r=planGasSample(remaining,opt,s);total+=r.sample.mol;remaining=r.remaining;
   s={...r.sample,mol:0};
 }
 near(inventory(remaining).totals.C+total,.0005);assert.equal(s.batches,5);
 assert.ok(total>0&&total<.0005);
});
test('reject filled receiver, unsupported volume, absent carbon, and disabled gas model',()=>{
 const s=planGasSample(doses,opt,emptyGasSample()).sample;
 assert.throws(()=>planGasSample(doses,opt,s));
 assert.throws(()=>emptyGasSample(20));
 assert.throws(()=>validateGasSample({...s,mol:-1}));
 assert.throws(()=>planGasSample([{id:'water',ml:25,m:0}],opt,emptyGasSample()));
 assert.throws(()=>planGasSample(doses,{gas:false},emptyGasSample()));
});
test('source input remains immutable and collector inventory sums independently',()=>{
 const orig=JSON.stringify(doses),s=emptyGasSample();
 const r=planGasSample(doses,opt,s);
 assert.equal(JSON.stringify(doses),orig);assert.equal(s.mol,0);
 near(gasSampleTotal([{kind:'gasline',sample:r.sample},{kind:'gasline',sample:r.sample}]),2*r.sample.mol);
});
test('teaching explanation distinguishes physical collection from chemical reaction',()=>{
 const r=planGasSample(doses,opt,emptyGasSample());
 const study=buildStudy(r.remaining,r.after,{before:r.before,doses,feed:{id:'__gas_sample',sampleMol:r.transferred}});
 const p=study.processes.find(x=>x.id==='gas-transfer');
 assert.ok(p?.transfer);assert.ok(p.note.includes('不是气体生成反应'));
 assert.ok(study.scope.includes('双气室取样'));
 assert.ok(!study.processes.some(x=>x.id==='gas-change'));
});
