import {inventory} from './equilibrium.js';
// Lumped thermal model for water in an open virtual beaker, NOT equipment calibration.
// Heat capacity of water ~4.18 J/(g K); density approximated as 1 g/mL.
// Glass heat capacity, effective power and linear heat loss are explicit demo parameters.
export const THERMAL={ambient:25,max:75,cp:4.18,glass:40,loss:1.0,maxPower:180,minMl:25,maxMl:200};
export const HEAT_NAMES={heater:'电加热台',probe:'数字温度计'};
export const HEAT_PKW=[[25,14.00],[30,13.84],[35,13.69],[40,13.55],[45,13.41],[50,13.28],[55,13.15],[60,13.03],[75,12.70]];
export function pureWater(doses){
  const q=inventory(doses);
  return q.volume>0&&Object.values(q.totals).every(n=>n===0);
}
export function heatingEligible(v,occupied=false){
  if(!v||v.type!=='beaker'||v.gas||occupied)return false;
  const ml=inventory(v.doses).volume*1000;
  return ml>=THERMAL.minMl-1e-8&&ml<=THERMAL.maxMl+1e-8&&pureWater(v.doses);
}
export function heatCapacity(ml){
  if(!Number.isFinite(ml)||ml<THERMAL.minMl-1e-8||ml>THERMAL.maxMl+1e-8)throw Error('热学模型要求 25–200 mL 纯水');
  return ml*THERMAL.cp+THERMAL.glass;
}
export function waterPKw(t){
  if(!Number.isFinite(t)||t<25||t>75)throw Error('纯水温度超出模型范围');
  for(let i=1;i<HEAT_PKW.length;i++){
    const [a,x]=HEAT_PKW[i-1],[b,y]=HEAT_PKW[i];
    if(t<=b)return x+(y-x)*(t-a)/(b-a);
  }
  return 12.70;
}
export function hotWaterResult(t,ml){
  const pH=waterPKw(t)/2,c=10**(-pH);
  return {status:'ok',thermal:true,pH,ionicStrength:c,volume:ml/1000,
    aqueous:[{id:'H',label:'H⁺',c,z:1},{id:'OH',label:'OH⁻',c,z:-1}],
    solid:[],gas:[],saturation:[],residual:0,charge:0,
    warnings:['纯水模型：pKw 随温度插值；H⁺ 与 OH⁻ 浓度相等，仍为中性。忽略密度变化与活度微小修正。']};
}
export function newHeatRecord(v,ml){
  return {v,ml,C:heatCapacity(ml),temp:25,time:0,input:0,loss:0,points:[{t:0,T:25}]};
}
export function advanceHeat(r,power,seconds,target=75){
  const k=THERMAL.loss,C=r.C,ambient=THERMAL.ambient;
  if(![power,seconds,target,C,r.temp,r.time,r.input,r.loss].every(Number.isFinite)||power<0||power>THERMAL.maxPower||seconds<0||C<=0||r.temp<25||r.temp>75||target<25||target>75)throw Error('无效热学参数');
  const eq=ambient+power/k;
  let dt=seconds,done=false;
  // Only cut a step if the analytic exponential would cross its stop temperature.
  const cooling=power===0;
  const stop=cooling?Math.max(25.05,target):target;
  if(cooling?r.temp<=stop:r.temp>=stop){dt=0;done=true;}
  else if(cooling||eq>stop){
    const ratio=(stop-eq)/(r.temp-eq);
    if(ratio>0&&ratio<=1){
      const hit=-C/k*Math.log(ratio);
      if(hit<=dt){dt=hit;done=true;}
    }
  }
  let T=eq+(r.temp-eq)*Math.exp(-k*dt/C);
  T=Math.max(25,Math.min(75,T));
  if(done&&cooling&&target===25)T=25; // final <=0.05 K lumped into ambient loss
  else if(done&&dt>0)T=stop;
  const energy=power*dt;
  return {...r,temp:T,time:r.time+dt,input:r.input+energy,loss:r.loss+energy-C*(T-r.temp),done};
}
export function validateHeat(raw,vessels,tools){
  const h=raw??{items:[],record:null};
  if(!h||!Array.isArray(h.items)||h.items.length>2)throw Error('热学器材记录无效');
  const kinds=new Set(),ids=new Set();
  for(const a of h.items){
    if(!a||!Object.hasOwn(HEAT_NAMES,a.kind)||kinds.has(a.kind)||ids.has(a.id)||!/^\w{1,24}$/.test(a.id)||![a.x,a.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))throw Error('热学器材状态无效');
    kinds.add(a.kind);ids.add(a.id);
    if(a.target!==null&&!vessels.some(v=>v.id===a.target))throw Error('热学器材连接无效');
  }
  const r=h.record;
  if(r!==null){
    const v=vessels.find(v=>v.id===r.v);
    if(!v||![r.ml,r.C,r.temp,r.time,r.input,r.loss].every(Number.isFinite)||r.temp<25||r.temp>75||r.time<0||r.time>1e7||r.input<0||r.input>1e9||r.loss< -1e-6||Math.abs(r.C-heatCapacity(r.ml))>1e-6||Math.abs(r.input-r.loss-r.C*(r.temp-25))>1e-3||!Array.isArray(r.points)||r.points.length<1||r.points.length>600)throw Error('热量收支记录无效');
    if(r.points.some((p,i)=>!p||!Number.isFinite(p.t)||p.t<0||p.t>r.time+1e-8||i&&p.t<r.points[i-1].t||!Number.isFinite(p.T)||p.T<25||p.T>75))throw Error('温度曲线记录无效');
    if(r.temp>25&&(!heatingEligible(v,tools.some(t=>t.target===v.id))||Math.abs(inventory(v.doses).volume*1000-r.ml)>1e-6||!h.items.some(a=>a.kind==='heater'&&a.target===v.id)||!h.items.some(a=>a.kind==='probe'&&a.target===v.id)))throw Error('热态存档须保留有效纯水与加热测温装置');
  }
  return h;
}
