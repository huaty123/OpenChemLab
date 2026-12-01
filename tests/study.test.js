import test from 'node:test';
import assert from 'node:assert/strict';
import {solve,inventory} from '../docs/chemistry/equilibrium.js';
import {balance} from '../docs/chemistry/balance.js';
import {hotWaterResult} from '../docs/chemistry/thermal.js';
import {dissolveSolid} from '../docs/chemistry/dry.js';
import {STUDY_EQUILIBRIA,STUDY_MOLECULAR,STUDY_NEUTRAL,prettyFormula,equationText,buildStudy,componentClosure} from '../docs/chemistry/study.js';

const dose=(id,ml,m=.05)=>({id,ml,m});
const run=d=>solve(d,{activity:'davies'});
const compare=(d,feed,id=feed.id)=>{
 const a=[...d,feed],before=run(d),after=run(a);
 assert.equal(before.status,'ok');assert.equal(after.status,'ok');
 return [buildStudy(a,after,{before,doses:d,feed:{id}}),after,a];
};
function balanced(q){
 const coeff=(q.lhs+' + '+q.rhs).split(' + ').map(s=>s.match(/^\d+ /)?.[0].trim()||'1');
 assert.deepEqual(balance(q.lhs+' -> '+q.rhs).coefficients,coeff,q.lhs+' -> '+q.rhs);
}
test('every registered equilibrium and molecular equation balances atoms and charge',()=>{
 for(const q of [...STUDY_EQUILIBRIA,...STUDY_MOLECULAR,...STUDY_NEUTRAL])balanced(q);
 assert.equal(STUDY_EQUILIBRIA.filter(q=>q.kind==='solid').length,14);
 assert.equal(prettyFormula('2 Al^3+ + CuSO4·5H2O(s)'),'2 Al³⁺ + CuSO₄·5H₂O(s)');
});
test('strong acid-base equation includes formal rather than inferred extent',()=>{
 const [report,r]=compare([dose('HCl',20)],dose('NaOH',10));
 const q=report.processes.find(q=>q.id==='neutral');
 assert.ok(q?.formal);assert.equal(q.molecular.lhs,'HCl + NaOH');
 assert.ok(q.detail.includes('0.5000 mmol'));balanced(q);assert.ok(r.pH<7);
});
test('weak acid equation retains undissociated molecular acid',()=>{
 const [report]=compare([dose('HAc',25)],dose('NaOH',10));
 const q=report.processes.find(q=>q.id==='neutral');
 assert.equal(q.lhs,'CH3COOH + OH^-');balanced(q);
 assert.ok(report.equilibria.some(q=>q.id==='HAc'));
});
test('a phase equation appears for net precipitation with matching two-reagent provenance',()=>{
 const [report,r]=compare([dose('NaCl',10,.01)],dose('AgNO3',10,.01));
 const q=report.processes.find(q=>q.id==='AgCl');
 assert.ok(q.delta>0);assert.ok(q.molecular);balanced(q);
 assert.ok(report.allEquilibria.some(q=>q.id==='AgCl'));
 assert.ok(r.solid.some(q=>q.id==='AgCl'));
});
test('competitive precipitation is based on predicted phases, not reagent lookup',()=>{
 const [report,r]=compare([dose('NaCl',15,.01),dose('KBr',15,.01),dose('KI',15,.01)],dose('AgNO3',5,.01));
 assert.ok(report.processes.some(q=>q.id==='AgI'&&q.delta>0));
 assert.ok(report.processes.every(q=>!q.molecular));
 assert.ok(report.allEquilibria.some(q=>q.id==='AgCl'));
 assert.ok(!report.processes.some(q=>q.id==='AgCl'&&q.delta>0));
 for(const q of report.processes)balanced(q);
});
test('excess base shows amphoteric dissolution, not another precipitation claim',()=>{
 const d=[dose('AlCl3',10,.01),dose('NaOH',6,.05)];
 const [report,r]=compare(d,dose('NaOH',20,.05));
 const q=report.processes.find(q=>q.id==='AlOH3s');
 assert.ok(q?.delta<0);assert.ok(q.rhs.includes('Al(OH)4'));balanced(q);
 assert.ok(!q.molecular);assert.ok(r.aqueous.find(x=>x.id==='AlOH4').mol>0);
});
test('ammonia-induced AgCl dissolution follows phase changes',()=>{
 const d=[dose('AgNO3',10,.005),dose('NaCl',10,.005)];
 const [report]=compare(d,dose('NH3',20,.1));
 const q=report.processes.find(q=>q.id==='AgCl');
 assert.ok(q?.delta<0);assert.ok(q.rhs.includes('Ag(NH3)2'));balanced(q);
});
test('water dilution alone does not repeat the earlier formal neutralization',()=>{
 const [report]=compare([dose('HCl',20),dose('NaOH',10)],dose('water',10,0));
 assert.ok(!report.processes.some(q=>q.id==='neutral'));
});
test('unconverged result or missing solution never asserts reaction equations',()=>{
 for(const r of [null,{status:'failed'},{status:'empty'}]){
   const q=buildStudy([dose('NaCl',10)],r);assert.equal(q.processes.length,0);assert.equal(q.allEquilibria.length,0);
 }
});
test('hydrated copper input shows formula stoichiometry and no invented molecular provenance',()=>{
 const d=[dose('water',100,0)],a=dissolveSolid(d,'CuSO4',250),r=run(a);
 const q=buildStudy(a,r,{before:run(d),doses:d,feed:{id:'CuSO4',solid:true,mass:250}});
 const p=q.processes.find(x=>x.id==='solid-feed');
 assert.ok(p);balanced(p);assert.ok(equationText(p).includes('CuSO₄·5H₂O'));
 assert.ok(q.warnings.some(s=>s.includes('旁观离子')));
});
test('thermal water uses temperature-specific Kw and not room-temperature constants',()=>{
 const d=[dose('water',100,0)],r=hotWaterResult(50,100),q=buildStudy(d,r);
 assert.equal(q.allEquilibria.length,1);assert.equal(q.allEquilibria[0].logK,-13.28);
 assert.deepEqual(componentClosure(d,r),[]);
});
test('university component totals close for solutions with phases',()=>{
 const d=[dose('AgNO3',10,.01),dose('NaCl',10,.01)],r=run(d),c=componentClosure(d,r);
 assert.equal(r.status,'ok');assert.ok(c.length>=3);assert.ok(c.every(q=>Math.abs(q.error)<1e-9));
});

test('carbonate total relation is tied to measured model redistribution and preserves atom balance',()=>{
 const d=[dose('Na2CO3',25,.02)],a=[...d,dose('HCl',25,.05)];
 const before=solve(d,{activity:'davies',gas:true}),r=solve(a,{activity:'davies',gas:true});
 assert.equal(r.status,'ok');
 const report=buildStudy(a,r,{before,doses:d,feed:{id:'HCl'}});
 const q=report.processes.find(q=>q.id==='carbon-full');
 assert.ok(q?.molecular);assert.ok(q.formal);balanced(q);balanced(q.molecular);
 assert.equal(report.processes[0].id,'carbon-full');
 assert.ok(report.processes.some(q=>q.id==='gas-change'));
 assert.ok(report.allEquilibria.some(q=>q.id==='henry'));
});
