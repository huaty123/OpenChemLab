import {byReagent,components} from './data.js';
import {inventory} from './equilibrium.js';
// Masses are integer milligrams; all reagents are pure nominal compositions.
// Aqueous analytical inventory is still solved by the existing equilibrium engine.
export const POWDERS=[
 {id:'NaCl',M:58.44,label:'NaCl',name:'氯化钠',color:'#faf8ed'},
 {id:'KBr',M:119.00,label:'KBr',name:'溴化钾',color:'#fbf7ea'},
 {id:'KI',M:166.00,label:'KI',name:'碘化钾',color:'#f9f5e7'},
 {id:'NaHCO3',M:84.01,label:'NaHCO₃',name:'碳酸氢钠',color:'#f7f6ed'},
 {id:'Na2CO3',M:105.99,label:'Na₂CO₃',name:'无水碳酸钠',color:'#f8f6ed'},
 {id:'Na2SO4',M:142.04,label:'Na₂SO₄',name:'无水硫酸钠',color:'#f6f6ec'},
 {id:'CuSO4',M:249.68,label:'CuSO₄·5H₂O',name:'五水硫酸铜',color:'#64a8d8'}
];
export const powderBy=Object.fromEntries(POWDERS.map(p=>[p.id,p]));
export const DRY_NAMES={jar:'广口瓶',spoon:'药匙',dish:'称量皿',balance:'电子天平',rod:'玻璃棒'};
export const DRY_CAP={jar:10000,spoon:500,dish:3000,balance:0,rod:0};
export const DISH_MG=4000;
export function mgFromG(g){
 if(typeof g==='string'&&!g.trim())throw Error('请输入质量');
 const n=Number(g)*1000;
 if(!Number.isFinite(n)||n<=0||Math.abs(n-Math.round(n))>1e-7)throw Error('质量须为正数，精确至 0.001 g');
 return Math.round(n);
}
export function makeDry(kind,id,x,y,reagent='NaCl'){
 if(!Object.hasOwn(DRY_NAMES,kind))throw Error('未知器材');
 return {id,kind,x,y,reagent:kind==='jar'?reagent:null,mg:kind==='jar'?DRY_CAP.jar:0,
 capped:true,trace:null,weighed:null,plate:null,tare:null,dirty:false};
}
export function validateDry(list){
 if(!Array.isArray(list)||list.length>12)throw Error('固体器材数量无效');
 const ids=new Set(),unique=new Set();
 for(const d of list){
   if(!d||!/^\w{1,24}$/.test(d.id)||ids.has(d.id)||!Object.hasOwn(DRY_NAMES,d.kind)||
   ![d.x,d.y].every(x=>Number.isFinite(x)&&x>=0&&x<=1)||!Number.isInteger(d.mg)||d.mg<0||d.mg>DRY_CAP[d.kind])throw Error('固体库存记录无效');
   ids.add(d.id);
   if(d.kind!=='jar'){if(unique.has(d.kind))throw Error('本版每类称量器材仅一件');unique.add(d.kind);}
   if((d.mg>0||d.kind==='jar')&&!Object.hasOwn(powderBy,d.reagent))throw Error('未知固体试剂');
   if(d.trace!==null&&!Object.hasOwn(powderBy,d.trace))throw Error('污染记录无效');
   if(d.weighed!==null&&(d.kind!=='dish'||d.weighed!==d.mg||d.mg===0))throw Error('称量记录无效');
   if(d.kind==='jar'&&typeof d.capped!=='boolean'||typeof d.dirty!=='boolean')throw Error('器材状态无效');
   if(d.kind!=='balance'&&(d.plate!==null||d.tare!==null))throw Error('天平状态无效');
 }
 for(const b of list.filter(d=>d.kind==='balance')){
   const d=list.find(q=>q.id===b.plate&&q.kind==='dish');
   if(b.plate!==null&&!d||b.tare!==null&&(!d||b.tare!==DISH_MG))throw Error('称量皿连接无效');
 }
 return list;
}
export function sampleSolid(jar,spoon,mg){
 if(jar?.kind!=='jar'||spoon?.kind!=='spoon'||jar.capped)throw Error('请打开广口瓶并使用药匙');
 if(!Number.isInteger(mg)||mg<=0||mg>jar.mg||spoon.mg+mg>DRY_CAP.spoon)throw Error('取样质量超过药匙或药品库存');
 if(spoon.trace&&spoon.trace!==jar.reagent||spoon.mg&&spoon.reagent!==jar.reagent)throw Error('更换药品前须清洁并干燥药匙');
 jar.mg-=mg;spoon.mg+=mg;spoon.reagent=jar.reagent;spoon.trace=jar.reagent;spoon.dirty=true;
}
export function spoonToDish(spoon,dish){
 if(spoon?.kind!=='spoon'||dish?.kind!=='dish'||!spoon.mg)throw Error('请先取样并准备称量皿');
 if(dish.trace&&dish.trace!==spoon.reagent||dish.mg&&dish.reagent!==spoon.reagent)throw Error('请使用洁净、干燥的称量皿');
 if(dish.mg+spoon.mg>DRY_CAP.dish)throw Error('超过称量皿容量');
 dish.mg+=spoon.mg;dish.reagent=spoon.reagent;dish.trace=spoon.reagent;dish.dirty=true;dish.weighed=null;
 spoon.mg=0;spoon.reagent=null;
}
export function placeDish(balance,dish){
 if(balance?.kind!=='balance'||dish?.kind!=='dish')throw Error('只能将称量皿放在天平上');
 balance.plate=dish.id;balance.tare=null;
}
export function tareDish(balance,dish){
 if(balance?.kind!=='balance'||dish?.kind!=='dish'||balance.plate!==dish.id||dish.mg!==0||dish.dirty)throw Error('先放置洁净、干燥的空称量皿');
 balance.tare=DISH_MG;
}
export function balanceReading(balance,dish){
 if(!dish||balance.plate!==dish.id)return 0;
 return DISH_MG+dish.mg-(balance.tare||0);
}
export function recordMass(balance,dish){
 if(balance?.kind!=='balance'||dish?.kind!=='dish'||balance.plate!==dish.id||balance.tare!==DISH_MG||dish.mg<=0)throw Error('先空皿去皮，再加样并记录净质量');
 dish.weighed=dish.mg;return dish.weighed;
}
export function powderTotals(reagent,mg){
 const p=Object.hasOwn(powderBy,reagent)?powderBy[reagent]:null;
 if(!p||!Number.isInteger(mg)||mg<0)throw Error('无效的固体物料');
 const n=mg/1000/p.M;
 return Object.fromEntries(Object.entries(byReagent[reagent].basis).map(([k,a])=>[k,a*n]));
}
export function dissolveSolid(doses,reagent,mg){
 const inv=inventory(doses);
 if(inv.volume<=0)throw Error('本版先向容器加入液体，再添加固体');
 if(!Number.isInteger(mg)||mg<=0||mg>DRY_CAP.dish)throw Error('无效称量质量');
 const add=powderTotals(reagent,mg),totals={...inv.totals};
 for(const [k,n] of Object.entries(add))totals[k]=(totals[k]||0)+n;
 // Conservative domain restriction, not a saturation model: all analytical
 // components <= 0.1 M; Davies still independently checks actual ionic strength.
 if(Object.values(totals).some(n=>n/inv.volume>.100000001))throw Error('超出本版稀溶液固体加样范围（任一分析组分总浓度 ≤ 0.1 mol/L）');
 return [{id:'__inventory',ml:inv.volume*1000,totals}];
}
