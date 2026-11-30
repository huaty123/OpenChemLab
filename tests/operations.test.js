import test from 'node:test';
import assert from 'node:assert/strict';
import {solve,inventory} from '../docs/chemistry/equilibrium.js';
import {splitMixture,filterMixture,ventMixture} from '../docs/chemistry/operations.js';
import {solids} from '../docs/chemistry/data.js';
const d=(id,ml,m)=>({id,ml,m});
const near=(a,b,e=1e-10)=>assert.ok(Math.abs(a-b)<=e,`${a} vs ${b}`);
test('partial transfer conserves all modeled analytical components and volume',()=>{
 const doses=[d('NaCl',10,.01),d('AgNO3',10,.01)],a=inventory(doses);
 const p=splitMixture(doses,5),m=inventory(p.moved),r=inventory(p.remaining);
 near(m.volume,.005);near(m.volume+r.volume,a.volume);
 for(const [k,n] of Object.entries(a.totals)){near(m.totals[k],n/4);near(m.totals[k]+r.totals[k],n);}
 const sol=solve(p.moved,{activity:'davies'});assert.equal(sol.status,'ok');
 assert.ok(sol.solid.find(p=>p.id==='AgCl').mol>0);
});
test('complete transfer and invalid volume',()=>{
 const doses=[d('water',10,0)];
 assert.equal(splitMixture(doses,10).remaining.length,0);
 assert.throws(()=>splitMixture(doses,11));assert.throws(()=>splitMixture(doses,0));
});
test('ideal filtration conserves dissolved components plus retained solids',()=>{
 const doses=[d('AgNO3',10,.005),d('NaCl',10,.005)],o={activity:'davies'};
 const r=solve(doses,o),a=inventory(doses),f=filterMixture(doses,r),b=inventory(f.filtrate);
 assert.equal(f.residue.length,1);assert.equal(f.residue[0].id,'AgCl');near(a.volume,b.volume);
 for(const [k,n] of Object.entries(a.totals))near(n,(b.totals[k]||0)+(f.removed[k]||0));
 assert.equal(solve(f.filtrate,o).solid.length,0);
 assert.ok(f.residue[0].mol>4.9e-5);
});
test('filtration supports several competing solids',()=>{
 const d0=[d('NaCl',10,.01),d('KBr',10,.01),d('KI',10,.01),d('AgNO3',15,.01)];
 const r=solve(d0),f=filterMixture(d0,r);
 assert.equal(f.residue.length,2);
 const next=solve(f.filtrate);assert.equal(next.status,'ok');
 assert.ok(next.solid.reduce((n,p)=>n+p.mol,0)<1e-10);
});
test('venting retains water and other components, tracks released carbon',()=>{
 const d0=[d('Na2CO3',25,.02),d('HCl',25,.05)],o={gas:true,activity:'davies'};
 const r=solve(d0,o),v=ventMixture(d0,r,1),a=inventory(d0),b=inventory(v.remaining);
 near(a.volume,b.volume);near(a.totals.C,b.totals.C+v.released);
 near(v.released,r.gas[0].mol);
 for(const k of ['Na','Cl'])near(a.totals[k],b.totals[k]);
 const q=solve(v.remaining,o);assert.equal(q.status,'ok');assert.ok(q.gas[0].mol<r.gas[0].mol);
 const second=ventMixture(v.remaining,q,.5),c=inventory(second.remaining);
 near(c.totals.C+v.released+second.released,a.totals.C);
});
test('reject invalid inventory or incompatible gas operations',()=>{
 assert.throws(()=>inventory([{id:'__inventory',ml:10,totals:{C:-1}}]));
 assert.throws(()=>inventory([{id:'__inventory',ml:10,totals:{X:1}}]));
 assert.throws(()=>inventory([{id:'__inventory',ml:10,totals:{constructor:1}}]));
 const d0=[d('Na2CO3',25,.02)],r=solve(d0,{gas:true});
 assert.throws(()=>filterMixture(d0,r));assert.throws(()=>ventMixture(d0,solve(d0),1));
});
test('independent step doses yield same final composition as one equal dose',()=>{
 const o={activity:'davies'},a=[d('HAc',25,.05)],one=solve([...a,d('NaOH',12.5,.05)],o);
 const b=[...a,...Array.from({length:5},()=>d('NaOH',2.5,.05))];
 for(let i=1;i<=5;i++)assert.equal(solve(b.slice(0,i+1),o).status,'ok');
 near(solve(b,o).pH,one.pH);
});
