// Simplified, stateful teaching SOP. These are virtual constraints, not a
// substitute for a facility-specific SOP or a safety assessment.
export const SOP={dropper:['clean','condition','fill','run'],burette:['clean','condition','fill','funnel','purge','read','run'],funnel:['paper','wet','run']};
export const TOOL_CAPACITY={dropper:5,burette:50};
export const stepName={clean:'清洗',condition:'润洗',fill:'装液',funnel:'移开漏斗',purge:'排气泡',read:'初读数',run:'操作',paper:'放滤纸',wet:'润湿'};
export function currentStep(t){return SOP[t.kind]?.[t.step]||null;}
export function preparationAllowed(t,hasStand){
  return t.kind!=='burette'&&t.kind!=='funnel'||hasStand;
}
export function advancePrep(t,event,hasStand){
  if(!preparationAllowed(t,hasStand))throw Error('请先固定仪器。');
  if(currentStep(t)!==event||event==='run'||!SOP[t.kind])throw Error('请按准备步骤操作。');
  return {...t,step:t.step+1};
}
export function canDeliver(t,hasStand,ml,room,ready){
  return !!t&&['burette','dropper'].includes(t.kind)&&currentStep(t)==='run'&&preparationAllowed(t,hasStand)&&ready&&
    Number.isFinite(ml)&&ml>=.01&&ml<=5&&ml<=t.left+1e-9&&ml<=room+1e-9;
}
export function canFilter(t,hasStand,ready,volume,room){
  return !!t&&t.kind==='funnel'&&currentStep(t)==='run'&&hasStand&&ready&&volume>0&&volume<=room+1e-9;
}
export function buretteReading(t){return TOOL_CAPACITY.burette-t.left;}
