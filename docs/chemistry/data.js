// OpenChemLab v0.1 — ideal dilute aqueous equilibrium, 25 °C.
// All constants are rounded teaching values; see SOURCES.md.
// Basis: conserved analytical components plus H+ (solvent H2O implicit).
export const components = {
  Na:{label:'Na⁺',z:1}, K:{label:'K⁺',z:1}, Cl:{label:'Cl⁻',z:-1},
  Br:{label:'Br⁻',z:-1}, I:{label:'I⁻',z:-1}, NO3:{label:'NO₃⁻',z:-1},
  C:{label:'CO₃²⁻',z:-2}, Ac:{label:'CH₃COO⁻',z:-1}, N:{label:'NH₃',z:0},
  S:{label:'SO₄²⁻',z:-2}, Ag:{label:'Ag⁺',z:1}, Ca:{label:'Ca²⁺',z:2},
  Ba:{label:'Ba²⁺',z:2}, Mg:{label:'Mg²⁺',z:2}, Cu:{label:'Cu²⁺',z:2}
};
const aq=(id,label,basis,h,logK,color=null)=>({id,label,basis,h,logK,color});
export const species = [
  aq('H','H⁺',{},1,0), aq('OH','OH⁻',{},-1,-14),
  ...Object.entries(components).map(([id,c])=>aq(id,c.label,{[id]:1},0,0,id==='Cu'?'#4299dc':null)),
  aq('HCO3','HCO₃⁻',{C:1},1,10.33),
  aq('CO2aq','CO₂(aq) + H₂CO₃',{C:1},2,16.68),
  aq('HAc','CH₃COOH',{Ac:1},1,4.756),
  aq('NH4','NH₄⁺',{N:1},1,9.244),
  aq('HSO4','HSO₄⁻',{S:1},1,1.99),
  aq('AgNH3','[Ag(NH₃)]⁺',{Ag:1,N:1},0,3.31),
  aq('AgNH32','[Ag(NH₃)₂]⁺',{Ag:1,N:2},0,7.22),
  aq('CuNH34','[Cu(NH₃)₄]²⁺',{Cu:1,N:4},0,13.23,'#2443ba')
];
const solid=(id,label,basis,h,logKsp,offset,color)=>({id,label,basis,h,logKsp,offset,color});
export const solids=[
  solid('AgCl','AgCl',{Ag:1,Cl:1},0,-9.7447,0,'#f6f4e9'),
  solid('AgBr','AgBr',{Ag:1,Br:1},0,-12.301,0,'#f5e2b2'),
  solid('AgI','AgI',{Ag:1,I:1},0,-16.081,0,'#e6c95c'),
  solid('BaSO4','BaSO₄',{Ba:1,S:1},0,-9.959,0,'#f3f2ed'),
  solid('CaSO4','CaSO₄',{Ca:1,S:1},0,-4.62,0,'#f6f3e9'),
  solid('CaCO3','CaCO₃',{Ca:1,C:1},0,-8.35,0,'#f5f2e8'),
  solid('BaCO3','BaCO₃',{Ba:1,C:1},0,-8.59,0,'#f5f2e8'),
  solid('Ag2CO3','Ag₂CO₃',{Ag:2,C:1},0,-11.07,0,'#e5d18c'),
  solid('Ag2SO4','Ag₂SO₄',{Ag:2,S:1},0,-4.83,0,'#f2eee3'),
  solid('MgOH2','Mg(OH)₂',{Mg:1},-2,-11.15,-28,'#f6f3ed'),
  solid('CaOH2','Ca(OH)₂',{Ca:1},-2,-5.19,-28,'#f6f3ed'),
  solid('CuOH2','Cu(OH)₂',{Cu:1},-2,-19.32,-28,'#52a5d1'),
  // Ag2O: Ag2O + H2O ⇌ 2Ag+ + 2OH− ; K ≈ (2e-8)^2.
  solid('Ag2O','Ag₂O',{Ag:2},-2,-15.42,-28,'#77584b')
];
const reagent=(id,label,name,category,basis,stock=.05,color='#c8e4ec')=>({id,label,name,category,basis,stock,color});
export const reagents=[
  reagent('water','H₂O','去离子水','溶剂',{},0),
  reagent('HCl','HCl','盐酸','酸碱',{Cl:1}),
  reagent('NaOH','NaOH','氢氧化钠','酸碱',{Na:1}),
  reagent('HNO3','HNO₃','硝酸','酸碱',{NO3:1}),
  reagent('HAc','CH₃COOH','醋酸','酸碱',{Ac:1}),
  reagent('NaAc','CH₃COONa','醋酸钠','酸碱',{Ac:1,Na:1}),
  reagent('NH3','NH₃(aq)','氨水','酸碱',{N:1},.1),
  reagent('NH4Cl','NH₄Cl','氯化铵','盐类',{N:1,Cl:1}),
  reagent('NaCl','NaCl','氯化钠','盐类',{Na:1,Cl:1}),
  reagent('KBr','KBr','溴化钾','盐类',{K:1,Br:1}),
  reagent('KI','KI','碘化钾','盐类',{K:1,I:1}),
  reagent('Na2CO3','Na₂CO₃','碳酸钠','盐类',{Na:2,C:1}),
  reagent('NaHCO3','NaHCO₃','碳酸氢钠','盐类',{Na:1,C:1}),
  reagent('Na2SO4','Na₂SO₄','硫酸钠','盐类',{Na:2,S:1}),
  reagent('AgNO3','AgNO₃','硝酸银','金属盐',{Ag:1,NO3:1}),
  reagent('CaCl2','CaCl₂','氯化钙','金属盐',{Ca:1,Cl:2}),
  reagent('BaCl2','BaCl₂','氯化钡','金属盐',{Ba:1,Cl:2}),
  reagent('MgCl2','MgCl₂','氯化镁','金属盐',{Mg:1,Cl:2}),
  reagent('CuSO4','CuSO₄','硫酸铜','金属盐',{Cu:1,S:1},.05,'#65a9df')
];
export const byReagent=Object.fromEntries(reagents.map(r=>[r.id,r]));
export const presets=[
 {id:'acid',title:'弱酸滴定',subtitle:'电荷守恒 · 缓冲体系',steps:[['HAc',25,.05]],suggest:'逐滴加入 NaOH，观察 pH 和物种分布。'},
 {id:'silver',title:'竞争沉淀',subtitle:'AgCl / AgBr / AgI',steps:[['NaCl',15,.01],['KBr',15,.01],['KI',15,.01]],suggest:'逐步加入 AgNO₃（0.01 mol/L），比较不同固相的生成。'},
 {id:'complex',title:'沉淀与络合',subtitle:'AgCl ⇌ 银氨配离子',steps:[['AgNO3',10,.005],['NaCl',10,.005]],suggest:'加入氨水，观察沉淀是否溶解。'},
 {id:'carbonate',title:'碳酸体系',subtitle:'多级质子化 · 封闭液相',steps:[['Na2CO3',25,.02]],suggest:'逐步加入 HCl，观察 CO₃²⁻、HCO₃⁻ 和溶解 CO₂ 的分布。'},
 {id:'calcium',title:'多固相竞争',subtitle:'BaSO₄ / CaCO₃',steps:[['BaCl2',10,.01],['CaCl2',10,.01],['Na2CO3',10,.01]],suggest:'加入 Na₂SO₄，观察相平衡重新分配。'},
 {id:'copper',title:'铜离子与氨水',subtitle:'氢氧化物 · 络合近似',steps:[['CuSO4',10,.01]],suggest:'加入少量氨水，再增加氨水用量，观察蓝色物种和沉淀。'}
];
