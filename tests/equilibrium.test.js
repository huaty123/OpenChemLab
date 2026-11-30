import test from 'node:test';
import assert from 'node:assert/strict';
import {solve,inventory} from '../docs/chemistry/equilibrium.js';
import {species,solids,components,presets} from '../docs/chemistry/data.js';
import {balance} from '../docs/chemistry/balance.js';
const dose=(id,ml,m)=>({id,ml,m});
const near=(a,b,e)=>assert.ok(Math.abs(a-b)<=e,`${a} vs ${b}, tolerance ${e}`);
const amount=(r,id)=>r.solid.find(s=>s.id===id)?.mol||0;
function check(d){
  const r=solve(d);assert.equal(r.status,'ok',JSON.stringify(d));
  const {totals}=inventory(d);
  const sums={};
  for(const p of [...r.aqueous,...r.solid]){
    const s=(r.aqueous.includes(p)?species:solids).find(x=>x.id===p.id);
    for(const [key,n] of Object.entries(s.basis))sums[key]=(sums[key]||0)+n*p.mol;
    assert.ok(p.mol>=0);
  }
  for(const [k,v] of Object.entries(totals))near(sums[k]||0,v,Math.max(1e-12,1e-6*v));
  assert.ok(Math.abs(r.charge)<1e-8);
  for(const p of r.saturation){assert.ok(p.si<1e-5,JSON.stringify(p));if(p.present)near(p.si,0,1e-5);}
  return r;
}
test('pure water',()=>near(check([dose('water',20,0)]).pH,7,1e-6));
test('strong acid and base',()=>{near(check([dose('HCl',10,.01)]).pH,2,1e-6);near(check([dose('NaOH',10,.01)]).pH,12,1e-6);});
test('strong neutralization',()=>near(check([dose('HCl',10,.05),dose('NaOH',10,.05)]).pH,7,1e-6));
test('acetic acid half equivalence',()=>near(check([dose('HAc',25,.05),dose('NaOH',12.5,.05)]).pH,4.756,.005));
test('carbonate first equivalence',()=>near(check([dose('Na2CO3',10,.02),dose('HCl',10,.02)]).pH,8.34,.05));
test('AgCl solubility and precipitation',()=>{
  const r=check([dose('AgNO3',10,.01),dose('NaCl',10,.01)]);
  const a=r.aqueous.find(s=>s.id==='Ag').c;
  near(a,Math.sqrt(1.8e-10),1e-7);
  assert.ok(amount(r,'AgCl')>9.9e-5);
});
test('competition: iodide before bromide, not input order',()=>{
  const d=[dose('NaCl',10,.01),dose('KBr',10,.01),dose('KI',10,.01),dose('AgNO3',15,.01)];
  const a=check(d),b=check([...d].reverse());
  assert.ok(amount(a,'AgI')>9.9e-5);assert.ok(amount(a,'AgBr')>4.9e-5);assert.equal(amount(a,'AgCl'),0);
  for(const id of ['AgCl','AgBr','AgI'])near(amount(a,id),amount(b,id),1e-10);
});
test('silver chloride redissolution via complexation',()=>{
  const d=[dose('AgNO3',10,.005),dose('NaCl',10,.005)];
  const a=check(d),b=check([...d,dose('NH3',40,.1)]);
  assert.ok(amount(a,'AgCl')>4.9e-5);assert.ok(amount(b,'AgCl')<1e-10);
  assert.ok(b.aqueous.find(p=>p.id==='AgNH32').mol>4.9e-5);
});
test('two competing solid phases with shared carbonate',()=>{
  const p=presets.find(p=>p.id==='calcium');
  const d=p.steps.map(x=>dose(...x)),a=check(d),b=check([...d,dose('Na2SO4',10,.01)]);
  assert.ok(amount(a,'BaCO3')>0&&amount(a,'CaCO3')>0);
  assert.ok(amount(b,'BaSO4')>0);assert.ok(amount(b,'BaCO3')<amount(a,'BaCO3'));
});
test('all six built-in presets converge',()=>{for(const p of presets)check(p.steps.map(x=>dose(...x)));});
test('balancer: neutral, polyatomic, hydrates and charges',()=>{
  assert.deepEqual(balance('Fe2O3 + CO -> Fe + CO2').coefficients,['1','3','2','3']);
  assert.deepEqual(balance('Ca(OH)2 + H3PO4 -> Ca3(PO4)2 + H2O').coefficients,['3','2','1','6']);
  assert.deepEqual(balance('CuSO4·5H2O -> CuSO4 + H2O').coefficients,['1','1','5']);
  assert.deepEqual(balance('MnO4^- + Fe^2+ + H^+ -> Mn^2+ + Fe^3+ + H2O').coefficients,['1','5','8','1','5','4']);
  assert.deepEqual(balance('Fe^3+ + e^- -> Fe^2+').coefficients,['1','1','1']);
});
test('balancer: rejects ambiguous, invalid or impossible equations',()=>{
  assert.throws(()=>balance('C + O2 -> CO + CO2'));
  assert.throws(()=>balance('Xx + H2 -> XxH2'));
  assert.throws(()=>balance('H2 -> O2'));
});
