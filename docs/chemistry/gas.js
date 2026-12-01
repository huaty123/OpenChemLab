import {solve,inventory,GAS_HEADSPACE_ML,GAS_RT} from './equilibrium.js';
import {ventMixture} from './operations.js';
// Fixed-volume two-chamber CO2 equilibrium, NOT a physical gas generator,
// gas-purity estimate, pressure-safety model, or kinetic transport solver.
export const SAMPLE_VOLUMES=[25,50,100];
export function emptyGasSample(ml=50){
 if(!SAMPLE_VOLUMES.includes(ml))throw Error('不支持的集气室体积');
 return {ml,mol:0,batches:0};
}
export function validateGasSample(s){
 if(!s||!SAMPLE_VOLUMES.includes(s.ml)||!Number.isFinite(s.mol)||s.mol<0||s.mol>10||
 !Number.isSafeInteger(s.batches)||s.batches<0||s.batches>1000000||(s.mol>0&&s.batches===0))throw Error('集气室存档无效');
 return {ml:s.ml,mol:s.mol,batches:s.batches};
}
export function samplePressure(s){
 return s.mol*GAS_RT/(s.ml/1000);
}
export function planGasSample(doses,options,sample){
 const q=validateGasSample(sample),inv=inventory(doses);
 if(q.mol>0)throw Error('集气室已有样品，先转入独立虚拟气体台账');
 if(options?.gas!==true||!inv.volume||!(inv.totals.C>0))throw Error('需启用含碳酸体系的虚拟 CO₂ 气相');
 const opt={gas:true,activity:options.activity};
 const before=solve(doses,opt);
 if(before.status!=='ok'||!(before.gas?.find(g=>g.id==='CO2gas')?.mol>1e-10))throw Error('当前源气相无可靠的可取样 CO₂');
 const totalVolume=GAS_HEADSPACE_ML+q.ml;
 const coupled=solve(doses,{...opt,gasVolumeMl:totalVolume});
 if(coupled.status!=='ok')throw Error('连通气液平衡未收敛，未转移物料');
 const transfer=ventMixture(doses,coupled,q.ml/totalVolume);
 if(!(transfer.released>1e-10))throw Error('计算转移量太小，未转移物料');
 const remaining=inventory(transfer.remaining);
 const after=solve(transfer.remaining,opt);
 if(after.status!=='ok')throw Error('隔离后源体系未收敛，未转移物料');
 const p=coupled.gas.find(g=>g.id==='CO2gas').partialPressure;
 const pa=after.gas.find(g=>g.id==='CO2gas')?.partialPressure||0;
 const next={...q,mol:transfer.released,batches:q.batches+1};
 const error=inv.totals.C-(remaining.totals.C||0)-next.mol;
 // Same partial pressure at isolation, and carbon/volume closure.
 if(Math.abs(error)>Math.max(1e-12,inv.totals.C*1e-8)||
 Math.abs(pa-p)>Math.max(1e-9,p*1e-6)||
 Math.abs(samplePressure(next)-p)>Math.max(1e-9,p*1e-6)||
 Math.abs(remaining.volume-inv.volume)>1e-12)throw Error('集气守恒检查未通过，未转移物料');
 return {remaining:transfer.remaining,sample:next,before,coupled,after,transferred:next.mol,
         sourceCarbonBefore:inv.totals.C,sourceCarbonAfter:remaining.totals.C||0,residual:error,partialPressure:p,totalVolume};
}
export function gasSampleTotal(tools){
 return tools.filter(t=>t.kind==='gasline').reduce((n,t)=>n+(t.sample?.mol||0),0);
}
