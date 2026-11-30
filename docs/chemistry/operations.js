import {inventory} from './equilibrium.js';
import {solids} from './data.js';
const record=(volume,totals)=>({id:'__inventory',ml:volume*1000,totals});
function subtract(totals,removed){
  const out={...totals};
  for(const [k,n] of Object.entries(removed)){
    const left=(out[k]||0)-n;
    if(left< -Math.max(1e-13,(out[k]||0)*1e-7))throw Error('组分扣减超出库存');
    out[k]=Math.max(0,left);
  }
  return out;
}
export function splitMixture(doses,ml){
  const {volume,totals}=inventory(doses);
  if(!Number.isFinite(ml)||ml<=0||ml>volume*1000+1e-8)throw Error('转移体积超出库存');
  const f=Math.min(1,ml/(1000*volume)),part={},rest={};
  for(const [k,v] of Object.entries(totals)){part[k]=v*f;rest[k]=v-part[k];}
  return {moved:[record(volume*f,part)],remaining:f>1-1e-12?[]:[record(volume*(1-f),rest)]};
}
// Ideal quantitative filtration: remove model solids at the solved equilibrium,
// retain all liquid volume and all dissolved analytical components.
export function filterMixture(doses,result){
  if(result?.status!=='ok'||result.gasMode)throw Error('只支持已求解、无气相体系的过滤');
  const {volume,totals}=inventory(doses);
  const removed={},residue=[];
  for(const p of result.solid){
    const model=solids.find(s=>s.id===p.id);
    if(!model||!Number.isFinite(p.mol)||p.mol<0)throw Error('无效固相');
    for(const [k,a] of Object.entries(model.basis))removed[k]=(removed[k]||0)+a*p.mol;
    residue.push({id:p.id,mol:p.mol});
  }
  return {filtrate:[record(volume,subtract(totals,removed))],residue,removed};
}
// Discrete ideal vent: remove a fraction of the computed CO2 gas inventory.
// Re-equilibration is a separate step. Carbon leaving is explicitly recorded.
export function ventMixture(doses,result,fraction=1){
  if(result?.status!=='ok'||!result.gasMode||!Number.isFinite(fraction)||fraction<=0||fraction>1)throw Error('无效排气操作');
  const {volume,totals}=inventory(doses);
  const n=(result.gas.find(g=>g.id==='CO2gas')?.mol||0)*fraction;
  if(n<=1e-13)throw Error('无可排出的 CO₂ 气相');
  return {remaining:[record(volume,subtract(totals,{C:n}))],released:n};
}
