import test from 'node:test';
import assert from 'node:assert/strict';
import {inventory,solve} from '../docs/chemistry/equilibrium.js';
import {POWDERS,DISH_MG,makeDry,validateDry,mgFromG,sampleSolid,spoonToDish,placeDish,tareDish,balanceReading,recordMass,powderTotals,dissolveSolid} from '../docs/chemistry/dry.js';
const jar=(r='NaCl')=>makeDry('jar','jar',.2,.5,r);
const spoon=()=>makeDry('spoon','spoon',.2,.8);
const dish=()=>makeDry('dish','dish',.5,.5);
const balance=()=>makeDry('balance','balance',.5,.8);
const near=(a,b,e=1e-10)=>assert.ok(Math.abs(a-b)<=e,`${a} vs ${b}`);
test('integer milligram precision and invalid input',()=>{
 assert.equal(mgFromG('.250'),250);
 for(const x of ['',0,-.001,'.0001','Infinity','abc'])assert.throws(()=>mgFromG(x));
});
test('solid sampling requires an open jar and obeys mass limits',()=>{
 const j=jar(),s=spoon();assert.throws(()=>sampleSolid(j,s,100));
 j.capped=false;assert.throws(()=>sampleSolid(j,s,501));
 sampleSolid(j,s,250);assert.equal(j.mg,9750);assert.equal(s.mg,250);
 assert.throws(()=>sampleSolid(j,s,251));assert.equal(j.mg+s.mg,10000);
});
test('different reagent rejected without cleaning, even after emptying spoon',()=>{
 const j=jar(),s=spoon(),d=dish(),other=jar('KI');j.capped=false;other.capped=false;
 sampleSolid(j,s,100);spoonToDish(s,d);
 assert.equal(s.mg,0);assert.throws(()=>sampleSolid(other,s,100));
 s.trace=null;s.dirty=false;sampleSolid(other,s,100);
 assert.throws(()=>spoonToDish(s,d));assert.equal(s.mg,100);assert.equal(d.mg,100);
});
test('balance requires mounted clean empty dish for tare, records only net sample mass',()=>{
 const b=balance(),d=dish(),s=spoon(),j=jar();j.capped=false;
 assert.throws(()=>tareDish(b,d));placeDish(b,d);assert.equal(balanceReading(b,d),DISH_MG);
 tareDish(b,d);assert.equal(balanceReading(b,d),0);
 sampleSolid(j,s,250);spoonToDish(s,d);assert.equal(balanceReading(b,d),250);
 assert.equal(recordMass(b,d),250);assert.throws(()=>tareDish(b,d));
 sampleSolid(j,s,100);spoonToDish(s,d);assert.equal(d.weighed,null);
 assert.equal(balanceReading(b,d),350);assert.equal(j.mg+s.mg+d.mg,10000);
});
test('all powder compositions add conserved analytical totals at fixed volume',()=>{
 for(const p of POWDERS){
   const before=[{id:'water',ml:100,m:0}],after=dissolveSolid(before,p.id,100);
   const inv=inventory(after),expected=powderTotals(p.id,100);
   near(inv.volume,.1);for(const [k,n] of Object.entries(expected))near(inv.totals[k],n);
   assert.equal(solve(after,{activity:'davies'}).status,'ok',p.id);
 }
});
test('hydrate uses correct molar mass, not anhydrous copper sulfate mass',()=>{
 const total=powderTotals('CuSO4',250);near(total.Cu,.250/249.68);near(total.S,total.Cu);
});
test('solid input participates in existing precipitation solver',()=>{
 const ds=[{id:'AgNO3',ml:100,m:.01}],next=dissolveSolid(ds,'NaCl',59);
 const r=solve(next,{activity:'davies'});assert.equal(r.status,'ok');
 assert.ok(r.solid.find(x=>x.id==='AgCl').mol>.00095);
 const inv=inventory(next);near(inv.totals.Ag,.001);near(inv.totals.Cl,.059/58.44);
});
test('dilute model rejects dry vessels and excessive concentration',()=>{
 assert.throws(()=>dissolveSolid([],'NaCl',100));
 assert.throws(()=>dissolveSolid([{id:'water',ml:5,m:0}],'NaCl',500));
 assert.throws(()=>dissolveSolid([{id:'water',ml:100,m:0}],'unknown',100));
});
test('validate storage prevents malformed mass and links',()=>{
 const b=balance(),d=dish(),j=jar(),s=spoon();placeDish(b,d);tareDish(b,d);
 assert.equal(validateDry([b,d,j,s]).length,4);
 assert.throws(()=>validateDry([b,j,s]));
 assert.throws(()=>validateDry([{...j,mg:3.4}]));
 assert.throws(()=>validateDry([s,{...s,id:'spoon2'}]));
});
