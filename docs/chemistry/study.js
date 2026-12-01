import {components,species,solids,byReagent} from './data.js';
import {inventory} from './equilibrium.js';
import {powderBy} from './dry.js';

// Explanation only: never selects phases, consumes reactants or modifies the solver.
// All equilibrium relations below are derived from the existing 25 °C database.
// A detected inventory change is NOT a unique reaction extent or kinetic mechanism.
export const STUDY_LEVELS={school:'高中',contest:'竞赛',university:'大学'};
const subDigits='₀₁₂₃₄₅₆₇₈₉',superDigits='⁰¹²³⁴⁵⁶⁷⁸⁹';
const freeForm={Na:'Na^+',K:'K^+',Cl:'Cl^-',Br:'Br^-',I:'I^-',NO3:'NO3^-',C:'CO3^2-',Ac:'CH3COO^-',N:'NH3',S:'SO4^2-',Ag:'Ag^+',Ca:'Ca^2+',Ba:'Ba^2+',Mg:'Mg^2+',Cu:'Cu^2+',Al:'Al^3+',H:'H^+',OH:'OH^-'};
const aqForm={
 HCO3:'HCO3^-',CO2aq:'CO2(aq)',HAc:'CH3COOH',NH4:'NH4^+',HSO4:'HSO4^-',
 AgNH3:'[Ag(NH3)]^+',AgNH32:'[Ag(NH3)2]^+',CuNH34:'[Cu(NH3)4]^2+',
 AlOH:'AlOH^2+',AlOH2:'Al(OH)2^+',AlOH3aq:'Al(OH)3(aq)',AlOH4:'[Al(OH)4]^-',
 AlSO4:'AlSO4^+',AlSO42:'[Al(SO4)2]^-',AlHSO4:'AlHSO4^2+',
 CuOH:'CuOH^+',CuOH2aq:'Cu(OH)2(aq)',CuOH3:'[Cu(OH)3]^-',CuOH4:'[Cu(OH)4]^2-',CuSO4aq:'CuSO4(aq)'
};
const solidForm={MgOH2:'Mg(OH)2',CaOH2:'Ca(OH)2',CuOH2:'Cu(OH)2',Ag2O:'Ag2O',AlOH3s:'Al(OH)3'};
const A=(id)=>Object.hasOwn(freeForm,id)?freeForm[id]:aqForm[id];
const S=id=>(solidForm[id]||id)+'(s)';
const term=(n,f)=>n===1?f:`${n} ${f}`;
const mk=(id,kind,title,lhs,rhs,logK,ref,note='')=>({id,kind,title,lhs,rhs,logK,ref,note});
const spBy=Object.fromEntries(species.map(s=>[s.id,s]));
const soBy=Object.fromEntries(solids.map(s=>[s.id,s]));
const aqK=id=>spBy[id].logK;
const waterEq=mk('water','acid','水的电离','H2O(l)','H^+ + OH^-',aqK('OH'),'Kw');
const acidRelations={
 HCO3:mk('HCO3','acid','碳酸氢根电离','HCO3^-','H^+ + CO3^2-',-aqK('HCO3'),'Ka₂'),
 CO2aq:mk('CO2aq','acid','碳酸第一步电离','CO2(aq) + H2O(l)','H^+ + HCO3^-',aqK('HCO3')-aqK('CO2aq'),'Ka₁','CO₂(aq) 在本模型表示 CO₂*（合并溶解 CO₂ 与 H₂CO₃）。'),
 HAc:mk('HAc','acid','醋酸电离','CH3COOH','H^+ + CH3COO^-',-aqK('HAc'),'Ka'),
 NH4:mk('NH4','acid','铵根电离','NH4^+','H^+ + NH3',-aqK('NH4'),'Ka'),
 HSO4:mk('HSO4','acid','硫酸氢根电离','HSO4^-','H^+ + SO4^2-',-aqK('HSO4'),'Ka')
};
export const STUDY_AQUEOUS=species.filter(s=>Object.hasOwn(aqForm,s.id)).map(s=>{
 if(acidRelations[s.id])return acidRelations[s.id];
 const terms=Object.entries(s.basis).map(([k,n])=>term(n,A(k)));
 const hydrox=s.h<0;
 // For hydroxo complexes, use OH− as the ligand. Convert the database's
 // H+-basis constant: log β_OH = log K_H + 14 n.
 if(hydrox)terms.push(term(-s.h,'OH^-'));
 if(s.h>0)terms.push(term(s.h,'H^+'));
 return mk(s.id,'complex',hydrox?'羟基配合平衡':'络合平衡',terms.join(' + '),A(s.id),
   s.logK+(hydrox?-14*s.h:0),'β');
});
export const STUDY_SOLIDS=solids.map(s=>{
 const lhs=[S(s.id)],rhs=Object.entries(s.basis).map(([k,n])=>term(n,A(k)));
 if(s.id==='Ag2O')lhs.push('H2O(l)');
 if(s.h<0)rhs.push(term(-s.h,'OH^-'));
 return mk(s.id,'solid',s.label+' 溶解平衡',lhs.join(' + '),rhs.join(' + '),s.logKsp,'Ksp',
   s.id==='AlOH3s'?'模型采用新鲜无定形 Al(OH)₃。':'');
});
export const STUDY_EQUILIBRIA=[waterEq,...STUDY_AQUEOUS,...STUDY_SOLIDS];
const solidEq=Object.fromEntries(STUDY_SOLIDS.map(q=>[q.id,q]));
const eqBy=Object.fromEntries(STUDY_AQUEOUS.map(q=>[q.id,q]));
export function prettyFormula(raw){
 return raw.split(' + ').map(part=>{
   // Coefficients are separated by a space and must never become subscripts.
   const m=part.match(/^(\d+ )?(.*)$/),coeff=m[1]||'',formula=m[2];
   const ch=formula.match(/\^(\d*)([+-])$/);
   const body=ch?formula.slice(0,ch.index):formula;
   const charge=ch?(ch[1]||'').replace(/\d/g,n=>superDigits[Number(n)])+(ch[2]==='+'?'⁺':'⁻'):'';
   return coeff+body.split('·').map((s,i)=>{const m=i?s.match(/^(\d+)(.*)$/):null;return m?m[1]+m[2].replace(/\d/g,n=>subDigits[Number(n)]):s.replace(/\d/g,n=>subDigits[Number(n)]);}).join('·')+charge;
 }).join(' + ');
}
export function equationText(q,arrow='⇌'){
 return prettyFormula(q.lhs)+' '+arrow+' '+prettyFormula(q.rhs);
}
const process=(id,title,lhs,rhs,detail='',extra={})=>({id,title,lhs,rhs,detail,...extra});
const nOf=(r,id,phase='aqueous')=>{
 if(!r||r.status!=='ok')return 0;
 const a=r[phase]?.find(q=>q.id===id);
 return a?.mol??(phase==='aqueous'?(a?.c||0)*(r.thermal?r.volume:r.volume/1000):0);
};
const concentration=(r,id)=>r.aqueous?.find(q=>q.id===id)?.c||0;
const significant=(r,id,threshold=.002)=>{
 const s=spBy[id];if(!s)return false;
 const n=nOf(r,id);
 return n>1e-10&&Object.entries(s.basis).some(([k,a])=>a*n>=threshold*(r.totals?.[k]||Infinity));
};
const signed=(n)=>`${n>=0?'+':'−'}${Math.abs(n*1000).toPrecision(4)} mmol`;
const phaseDelta=(old,r,id,phase)=>nOf(r,id,phase)-nOf(old,id,phase);
const phaseTol=(old,r,id,phase)=>Math.max(1e-10,1e-5*Math.max(nOf(old,id,phase),nOf(r,id,phase)));
const changed=(old,r,id,phase)=>Math.abs(phaseDelta(old,r,id,phase))>phaseTol(old,r,id,phase);
const related=(r,id)=>Object.entries(spBy[id]?.basis||{}).every(([k])=>(r.totals?.[k]||0)>1e-20);
const formEq=(id,title,detail,extra={})=>{const q=solidEq[id];return process(id,title,q.rhs,q.lhs,detail,extra);};
const dissEq=(id,title,detail,extra={})=>{const q=solidEq[id];return process(id,title,q.lhs,q.rhs,detail,{reversible:true,...extra});};
// Only unambiguous two-reagent provenance (not __inventory) allows a molecular
// textbook representation. The presence of the actual modeled phase is required.
const molecularRules=[
 ['AgCl',['AgNO3','NaCl'],'AgNO3 + NaCl','AgCl(s) + NaNO3'],
 ['AgBr',['AgNO3','KBr'],'AgNO3 + KBr','AgBr(s) + KNO3'],
 ['AgI',['AgNO3','KI'],'AgNO3 + KI','AgI(s) + KNO3'],
 ['BaSO4',['BaCl2','Na2SO4'],'BaCl2 + Na2SO4','BaSO4(s) + 2 NaCl'],
 ['CaSO4',['CaCl2','Na2SO4'],'CaCl2 + Na2SO4','CaSO4(s) + 2 NaCl'],
 ['CaCO3',['CaCl2','Na2CO3'],'CaCl2 + Na2CO3','CaCO3(s) + 2 NaCl'],
 ['BaCO3',['BaCl2','Na2CO3'],'BaCl2 + Na2CO3','BaCO3(s) + 2 NaCl'],
 ['Ag2CO3',['AgNO3','Na2CO3'],'2 AgNO3 + Na2CO3','Ag2CO3(s) + 2 NaNO3'],
 ['Ag2SO4',['AgNO3','Na2SO4'],'2 AgNO3 + Na2SO4','Ag2SO4(s) + 2 NaNO3'],
 ['MgOH2',['MgCl2','NaOH'],'MgCl2 + 2 NaOH','Mg(OH)2(s) + 2 NaCl'],
 ['CaOH2',['CaCl2','NaOH'],'CaCl2 + 2 NaOH','Ca(OH)2(s) + 2 NaCl'],
 ['CuOH2',['CuSO4','NaOH'],'CuSO4 + 2 NaOH','Cu(OH)2(s) + Na2SO4'],
 ['Ag2O',['AgNO3','NaOH'],'2 AgNO3 + 2 NaOH','Ag2O(s) + 2 NaNO3 + H2O(l)'],
 ['AlOH3s',['AlCl3','NaOH'],'AlCl3 + 3 NaOH','Al(OH)3(s) + 3 NaCl'],
 ['AlOH3s',['Al2SO4','NaOH'],'Al2(SO4)3 + 6 NaOH','2 Al(OH)3(s) + 3 Na2SO4']
];
export const STUDY_MOLECULAR=molecularRules.map(([id,pair,lhs,rhs])=>({id,pair,lhs,rhs}));
function provenance(doses){
 if(doses.some(d=>d.id==='__inventory'))return null;
 const ns={};
 for(const d of doses)if(d.id!=='water'&&d.m>0)ns[d.id]=(ns[d.id]||0)+d.m*d.ml/1000;
 return ns;
}
const exactPair=(ns,pair)=>ns&&Object.keys(ns).length===pair.length&&pair.every(k=>(ns[k]||0)>0);
const molecular=(ns,id)=>STUDY_MOLECULAR.find(q=>q.id===id&&exactPair(ns,q.pair));
function solidInput(feed){
 const p=powderBy[feed?.id];
 if(!p||!feed.mass)return null;
 const formula=p.id==='CuSO4'?'CuSO4·5H2O':p.id;
 const ions=Object.entries(byReagent[p.id].basis).map(([k,a])=>term(a,A(k==='C'&&p.id==='NaHCO3'?'HCO3':k)));
 if(p.id==='CuSO4')ions.push('5 H2O(l)');
 return process('solid-feed','固体投料计量',formula+'(s)',ions.join(' + '),
  `加入 ${(feed.mass/1000).toFixed(3)} g；模型将 ${(feed.mass/p.M).toPrecision(4)} mmol 投入分析库存，随后求解平衡。`,
  {formal:true,note:'投料式不是实际溶解率；模型忽略结晶水和溶质导致的体积变化。'});
}
const neutralRules=[
 [['HCl','NaOH'],'H^+','OH^-','H2O(l)','HCl + NaOH','NaCl + H2O(l)','强酸强碱中和'],
 [['HNO3','NaOH'],'H^+','OH^-','H2O(l)','HNO3 + NaOH','NaNO3 + H2O(l)','强酸强碱中和'],
 [['HAc','NaOH'],'CH3COOH','OH^-','CH3COO^- + H2O(l)','CH3COOH + NaOH','CH3COONa + H2O(l)','弱酸滴定'],
 [['NH3','HCl'],'NH3','H^+','NH4^+','NH3 + HCl','NH4Cl','氨的质子化'],
 [['NH3','HNO3'],'NH3','H^+','NH4^+','NH3 + HNO3','NH4NO3','氨的质子化'],
 [['NH4Cl','NaOH'],'NH4^+','OH^-','NH3 + H2O(l)','NH4Cl + NaOH','NaCl + NH3(aq) + H2O(l)','铵根与碱']
];
export const STUDY_NEUTRAL=neutralRules.flatMap(([pair,a,b,rhs,ml,mr,title])=>[{lhs:a+' + '+b,rhs},{lhs:ml,rhs:mr}]);
function neutralText(ns,oldNs){
 for(const [pair,a,b,rhs,ml,mr,title] of neutralRules)if(exactPair(ns,pair)){
   const extent=Math.min(ns[pair[0]],ns[pair[1]]);
   const prev=oldNs?Math.min(oldNs[pair[0]]||0,oldNs[pair[1]]||0):null;
   if(prev!==null&&extent-prev<=1e-12)continue;
   const detail=prev===null?'当前两种原始投料的教材计量关系。':`本步形式中和计量 ${(1000*(extent-prev)).toPrecision(4)} mmol（按投料计，不是由平衡反推的反应进度）。`;
   return process('neutral',title,a+' + '+b,rhs,detail,{molecular:{lhs:ml,rhs:mr},formal:true});
 }
 return null;
}
export function buildStudy(doses,r,baseline=null){
 const out={status:r?.status||'pending',processes:[],equilibria:[],allEquilibria:[],hasStep:false,scope:'',totals:{},warnings:[]};
 if(r?.status!=='ok')return out;
 if(r.thermal){
  out.scope='纯水温度模型';out.equilibria=[{...waterEq,logK:-2*r.pH,note:'纯水随温度变化，H⁺ 与 OH⁻ 等浓度；并非酸性增强。'}];out.allEquilibria=out.equilibria;return out;
 }
 out.totals=inventory(doses).totals;
 const ns=provenance(doses);
 const old=baseline?.before;
 const comparable=!!baseline&&['ok','empty'].includes(old?.status);
 const oldNs=comparable?provenance(baseline.doses):null;
 const feed=baseline?.feed;
 out.hasStep=comparable;
 const sampling=feed?.id==='__gas_sample';
 out.scope=comparable?(sampling?'最近一次双气室取样的前后平衡对照':'最近一次直接加样的前后平衡对照'):'当前平衡态（没有可比较的本步操作记录）';
 if(comparable&&sampling&&feed.sampleMol>0)
  out.processes.push(process('gas-transfer','CO₂ 气体转移 · 非化学反应','CO2(g)','CO2(g)',`源体系 → 集气室：${(feed.sampleMol*1000).toPrecision(5)} mmol；从源碳库存扣减并隔离。`,{transfer:true,formal:true,note:'连通时重新求气液平衡；隔离时两气室 CO₂ 分压一致。不是气体生成反应或反应进度。'}));
 const neutral=sampling?null:neutralText(ns,oldNs);
 if(neutral)out.processes.push(neutral);
 else if(comparable&&feed?.id==='NaOH'&&phaseDelta(old,r,'H','aqueous')< -1e-8)
  out.processes.push(process('neutral-mixed','酸碱中和的相关净离子式','H^+ + OH^-','H2O(l)','加入碱后游离 H⁺ 的物质的量降低；同时还可能存在其他质子化、沉淀及络合平衡。',{reversible:true}));
 else if(comparable&&['HCl','HNO3'].includes(feed?.id)&&phaseDelta(old,r,'OH','aqueous')< -1e-8)
  out.processes.push(process('neutral-mixed','酸碱中和的相关净离子式','H^+ + OH^-','H2O(l)','加入酸后游离 OH⁻ 的物质的量降低；不能据此独立求得所有反应的进度。',{reversible:true}));
 if(feed?.solid&&comparable){const q=solidInput(feed);if(q)out.processes.push(q);}
 // All phase deltas compare absolute moles, NOT concentration differences.
 // Added liquid/soluble powders introduce no candidate solid in this model.
 for(const q of STUDY_SOLIDS){
   const present=nOf(r,q.id,'solid')>1e-10;
   if(comparable&&changed(old,r,q.id,'solid')){
     const delta=phaseDelta(old,r,q.id,'solid'),name=soBy[q.id].label;
     const detail=`${name} 净${delta>0?'增加':'减少'} ${Math.abs(delta*1000).toPrecision(4)} mmol（平衡固相量之差）。`;
     if(delta>0){
       out.processes.push(formEq(q.id,'沉淀净生成',detail,{delta,molecular:molecular(ns,q.id)}));
     }else{
       let p=dissEq(q.id,'沉淀净溶解',detail,{delta});
       // Illustrative coupled net equations, only when both changes agree and
       // the added reagent makes the assignment plausible.
       if(q.id==='AlOH3s'&&feed?.id==='NaOH'&&phaseDelta(old,r,'AlOH4','aqueous')>1e-10)
          p=process(q.id,'两性沉淀净溶解',S(q.id)+' + OH^-','[Al(OH)4]^-',detail,{delta,reversible:true,note:'Al(OH)₄⁻ 的量同步增加；耦合净离子式为一种解释，不表示唯一机理。'});
       else if(q.id==='AgCl'&&feed?.id==='NH3'&&phaseDelta(old,r,'AgNH32','aqueous')>1e-10)
          p=process(q.id,'络合伴随沉淀净溶解','AgCl(s) + 2 NH3','[Ag(NH3)2]^+ + Cl^-',detail,{delta,reversible:true,note:'银氨配合物的量同步增加；为耦合平衡关系。'});
       else if(q.id==='CuOH2'&&feed?.id==='NH3'&&phaseDelta(old,r,'CuNH34','aqueous')>1e-10)
          p=process(q.id,'络合伴随沉淀净溶解','Cu(OH)2(s) + 4 NH3','[Cu(NH3)4]^2+ + 2 OH^-',detail,{delta,reversible:true,note:'铜氨配合物的量同步增加；模型未包含全部中间络合物。'});
       out.processes.push(p);
     }
   }else if(present){
     const m=molecular(ns,q.id);
     if(m&&!comparable)out.processes.push(formEq(q.id,'已存在的固相 · 教材表示',`${soBy[q.id].label} 当前存在；不能从单一终态确定生成顺序。`,{molecular:m,formal:true,reversible:true}));
   }
 }
 if(comparable&&!sampling&&changed(old,r,'CO2gas','gas')){
  const delta=phaseDelta(old,r,'CO2gas','gas');
  out.processes.push(process('gas-change',delta>0?'CO₂ 气相净增加':'CO₂ 气相净减少',delta>0?'CO2(aq)':'CO2(g)',delta>0?'CO2(g)':'CO2(aq)',
   `虚拟气相 ${signed(delta)}。这是气液再分配，不是实测逸出量。`,{delta,reversible:true}));
 }
 // Show water + significant acid and complex relations, with other eligible
 // relations inspectable at advanced level. No claim of a reaction timeline.
 const all=[waterEq,...STUDY_AQUEOUS.filter(q=>related(r,q.id)),...STUDY_SOLIDS.filter(q=>r.saturation?.some(x=>x.id===q.id))];
 if(r.gasMode&&(r.totals?.C||0)>0)all.push(mk('henry','gas','CO₂ 气液平衡','CO2(g)','CO2(aq)',Math.log10(.034),'KH','KH ≈ 0.034 mol·L⁻¹·bar⁻¹；虚拟 100 mL 气相。'));
 out.allEquilibria=all;
 const major=all.filter(q=>q.kind==='solid'?nOf(r,q.id,'solid')>1e-10:q.kind==='gas'?nOf(r,'CO2gas','gas')>1e-10:q.id==='water'?false:significant(r,q.id));
 // For carbonate include both pKa steps when carbonate is present, even at
 // endpoints; low abundance is marked as equilibrium, not reaction evidence.
 if((r.totals?.C||0)>0)for(const k of ['HCO3','CO2aq'])if(!major.some(q=>q.id===k))major.push(eqBy[k]);
 if((r.totals?.N||0)>0&&!major.some(q=>q.id==='NH4'))major.push(eqBy.NH4);
 if((r.totals?.Ac||0)>0&&!major.some(q=>q.id==='HAc'))major.push(eqBy.HAc);
 major.sort((a,b)=>(a.kind==='solid'?0:a.kind==='complex'?1:a.kind==='gas'?2:3)-(b.kind==='solid'?0:b.kind==='complex'?1:b.kind==='gas'?2:3));
 out.equilibria=major.length?major:[waterEq];
 if(comparable){
   // Acid/base redistributions and complex formation are not unique extents.
   for(const q of major.filter(q=>q.kind==='complex')){
     const delta=phaseDelta(old,r,q.id,'aqueous');
     if(changed(old,r,q.id,'aqueous')&&Math.abs(delta)>1e-8){
       out.processes.push(process(q.id,'配合物量变化',q.lhs,q.rhs,`${spBy[q.id].label} ${signed(delta)}（含投料与稀释影响后的总量差）。`,{delta,reversible:true,redistribution:true}));
     }
   }
   // Carbonate protonation: if free carbonate or bicarbonate decreases and
   // its adjacent conjugate form increases during acid addition.
   if(['HCl','HNO3'].includes(feed?.id)){
     const dc=phaseDelta(old,r,'C','aqueous'),dh=phaseDelta(old,r,'HCO3','aqueous');
     const dco2=phaseDelta(old,r,'CO2aq','aqueous')+phaseDelta(old,r,'CO2gas','gas');
     const acid=feed.id, salt=acid==='HCl'?'NaCl':'NaNO3';
     const firstMol=exactPair(ns,['Na2CO3',acid])?{lhs:`Na2CO3 + ${acid}`,rhs:`NaHCO3 + ${salt}`}:null;
     const secondMol=exactPair(ns,['NaHCO3',acid])?{lhs:`NaHCO3 + ${acid}`,rhs:`${salt} + CO2(aq) + H2O(l)`}:null;
     const fullMol=exactPair(ns,['Na2CO3',acid])?{lhs:`Na2CO3 + 2 ${acid}`,rhs:`2 ${salt} + CO2(aq) + H2O(l)`}:null;
     if(dh>1e-10&&dc< -1e-10)
       out.processes.push(process('carbon-first','碳酸根质子化','CO3^2- + H^+','HCO3^-','碳酸根量下降，碳酸氢根量上升；为相关平衡的净离子表示。',{reversible:true,molecular:firstMol}));
     if(dh< -1e-10&&dco2>1e-10)
       out.processes.push(process('carbon-second','碳酸氢根进一步质子化','HCO3^- + H^+','CO2(aq) + H2O(l)','模型将溶解 CO₂ 与 H₂CO₃ 合并；是否进入气相取决于边界。',{reversible:true,molecular:secondMol}));
     if(dc< -1e-10&&dco2>1e-10)
       out.processes.push(process('carbon-full','碳酸根与酸的总计量关系','CO3^2- + 2 H^+','CO2(aq) + H2O(l)','游离碳酸根量减少，CO₂* 与气相 CO₂ 合计量增加；这是合并平衡的计量式，不是独立反应进度。',{reversible:true,formal:true,molecular:fullMol}));
   }
 }
 // Specific supported carbonate relations outrank generic proton balance.
 if(feed?.id==='HCl'||feed?.id==='HNO3'){
   const rank=q=>q.id==='carbon-full'?0:q.id==='carbon-first'?1:q.id==='carbon-second'?2:q.id==='gas-change'?3:q.id==='neutral-mixed'?9:4;
   out.processes.sort((a,b)=>rank(a)-rank(b));
 }
 if(!out.processes.length&&comparable)out.warnings.push('未检出可归属的显著净固相/气相变化或已支持的教材计量关系；不等于没有微观平衡。');
 if(!ns)out.warnings.push('存在汇总库存或转移后的混合物，不能唯一还原分子方程式中的旁观离子；仅显示净离子式与平衡关系。');
 return out;
}
// Reconstruct the conserved analytical totals independently from the result.
// The mass-balance residual is displayed in the university view, not used as a
// new acceptance criterion or an extra reaction predictor.
export function componentClosure(doses,r){
 if(r?.status!=='ok'||r.thermal)return [];
 const totals=inventory(doses).totals;
 const calc=Object.fromEntries(Object.keys(totals).map(k=>[k,0]));
 for(const [phase,table] of [['aqueous',spBy],['solid',soBy],['gas',{CO2gas:{basis:{C:1}}}]]){
   for(const q of r[phase]||[]){
     for(const [k,a] of Object.entries(table[q.id]?.basis||{}))if(Object.hasOwn(calc,k))calc[k]+=a*(q.mol||0);
   }
 }
 return Object.entries(totals).filter(([,n])=>n>1e-20).map(([id,n])=>({id,label:components[id].label,input:n,calculated:calc[id],error:calc[id]-n}));
}
