import test from 'node:test';
import assert from 'node:assert/strict';
import {THERMAL,pureWater,heatingEligible,heatCapacity,waterPKw,hotWaterResult,newHeatRecord,advanceHeat,validateHeat} from '../docs/chemistry/thermal.js';
const v=(ml=100)=>({id:'v1',type:'beaker',gas:false,doses:[{id:'water',ml,m:0}]});
const near=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<=e,`${a} vs ${b}`);
test('heating domain excludes dry, concentrated, non-water, occupied and closed/other vessels',()=>{
 assert.equal(heatingEligible(v()),true);assert.equal(heatingEligible(v(25)),true);assert.equal(heatingEligible(v(200)),true);
 for(const q of [v(24),v(201),{...v(),gas:true},{...v(),type:'flask'},{...v(),doses:[]},{...v(),doses:[{id:'NaCl',m:.01,ml:100}]}])assert.equal(heatingEligible(q),false);
 assert.equal(heatingEligible(v(),true),false);
 assert.equal(pureWater([{id:'__inventory',ml:100,totals:{}}]),true);
});
test('water heat capacity, fixed vessel contribution and pKw table',()=>{
 near(heatCapacity(100),458);assert.throws(()=>heatCapacity(0));near(waterPKw(25),14);near(waterPKw(50),13.28);near(waterPKw(75),12.70);
 near(waterPKw(47.5),(13.41+13.28)/2);assert.throws(()=>waterPKw(80));
 const r=hotWaterResult(50,100);near(r.pH,6.64);near(r.aqueous[0].c,r.aqueous[1].c);near(r.charge,0);near(r.volume,.1);
});
test('heating reaches setpoint without overshoot; energy is conserved',()=>{
 const r=advanceHeat(newHeatRecord('v1',100),180,500,50);
 assert.equal(r.done,true);near(r.temp,50);
 near(r.C*(r.temp-25),11450);near(r.input-r.loss,11450,1e-6);assert.ok(r.loss>0&&r.time<500);
 near(r.time,-458*Math.log((50-205)/(25-205)));
});
test('analytic integration is independent of frame splitting',()=>{
 const r=newHeatRecord('v1',100),one=advanceHeat(r,120,60,75);
 let split=r;for(let i=0;i<600;i++)split=advanceHeat(split,120,.1,75);
 near(split.temp,one.temp,1e-8);near(split.input,one.input,1e-6);near(split.loss,one.loss,1e-6);
});
test('power and mass change heating slope in the correct direction',()=>{
 const a=advanceHeat(newHeatRecord('v1',50),180,10,75),b=advanceHeat(newHeatRecord('v1',150),180,10,75),c=advanceHeat(newHeatRecord('v1',50),60,10,75);
 assert.ok(a.temp>b.temp&&a.temp>c.temp);
});
test('cooling approaches ambient; cutoff accounts for residual stored heat',()=>{
 const hot=advanceHeat(newHeatRecord('v1',100),180,1000,75);
 const mid=advanceHeat(hot,0,100,25),cold=advanceHeat(mid,0,10000,25);
 assert.ok(mid.temp<75&&mid.temp>25);near(cold.temp,25);near(cold.input,hot.input);near(cold.loss,cold.input,1e-6);assert.equal(cold.done,true);
});
test('hot save must have matching pure-water vessel, heater and probe, and a valid ledger',()=>{
 const a=v(),r=advanceHeat(newHeatRecord(a.id,100),180,1000,50);delete r.done;
 const items=['heater','probe'].map((kind,i)=>({kind,id:'a'+i,x:.5,y:.8,target:a.id}));
 assert.equal(validateHeat({items,record:r},[a],[]).record.temp,50);
 assert.throws(()=>validateHeat({items:[items[0]],record:r},[a],[]));
 assert.throws(()=>validateHeat({items,record:r},[v(90)],[]));
 assert.throws(()=>validateHeat({items,record:{...r,loss:r.loss+1}},[a],[]));
 assert.throws(()=>validateHeat({items,record:r},[a],[{target:a.id}]));
 assert.deepEqual(validateHeat(undefined,[a],[]),{items:[],record:null});
});
test('invalid time/power rejected without changing record',()=>{
 const r=newHeatRecord('v1',100);
 for(const [power,seconds,target] of [[-1,1,50],[181,1,50],[180,-1,50],[NaN,1,50],[180,1,90]])assert.throws(()=>advanceHeat(r,power,seconds,target));
 near(r.temp,25);near(r.input,0);
});
