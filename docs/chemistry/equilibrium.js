import {components,species,solids,byReagent} from './data.js';
const ln10=Math.LN10;
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const norm=a=>Math.max(0,...a.map(Math.abs));
const pow10=x=>10**Math.max(-300,Math.min(100,x));
function linear(A,b){
  const n=b.length,M=A.map((r,i)=>[...r,b[i]]);
  for(let j=0;j<n;j++){
    let p=j; for(let i=j+1;i<n;i++) if(Math.abs(M[i][j])>Math.abs(M[p][j]))p=i;
    if(Math.abs(M[p][j])<1e-22||!Number.isFinite(M[p][j]))return null;
    [M[j],M[p]]=[M[p],M[j]];
    const d=M[j][j];for(let k=j;k<=n;k++)M[j][k]/=d;
    for(let i=0;i<n;i++)if(i!==j){const f=M[i][j];if(f)for(let k=j;k<=n;k++)M[i][k]-=f*M[j][k];}
  }
  return M.map(r=>r[n]);
}
export function inventory(doses){
  let volume=0;const totals={};
  for(const d of doses){
    if(d.id==='__inventory'){
      if(!Number.isFinite(d.ml)||d.ml<=0||!d.totals||typeof d.totals!=='object'||Array.isArray(d.totals))throw Error('无效组分库存');
      volume+=d.ml/1000;
      for(const [k,n] of Object.entries(d.totals)){
        if(!Object.hasOwn(components,k)||!Number.isFinite(n)||n<0)throw Error('无效组分量');
        totals[k]=(totals[k]||0)+n;
      }
      continue;
    }
    const r=Object.hasOwn(byReagent,d.id)?byReagent[d.id]:null;
    if(!r||!Number.isFinite(d.ml)||!Number.isFinite(d.m)||d.ml<=0||d.m<0)throw Error('无效试剂记录');
    volume+=d.ml/1000;
    for(const [k,a] of Object.entries(r.basis)) totals[k]=(totals[k]||0)+a*d.m*d.ml/1000;
  }
  return {volume,totals};
}
// Generic simultaneous mass-action equations and complementarity active set.
// Unknowns: log10 free component concentrations, log10 H+, and solid amounts.
// No sequential stoichiometric consumption / no reaction ordering by database.
// Davies: log10 γ_i = -A z_i² (sqrt(I)/(1+sqrt(I)) - 0.3 I).
export function logGamma(z,I){
  const q=Math.sqrt(Math.max(0,I));
  return -.509*z*z*(q/(1+q)-.3*I);
}
const KH=.034; // mol L^-1 bar^-1, approximate water density 1 kg/L at 25 C.
export const GAS_HEADSPACE_ML=100;
export const GAS_RT=.08314462618*298.15; // L bar mol^-1 at 25 C
export function solve(doses,options={}){
  const gas=options.gas===true,gasVolumeMl=gas?(options.gasVolumeMl??GAS_HEADSPACE_ML):GAS_HEADSPACE_ML;
  if(!Number.isFinite(gasVolumeMl)||gasVolumeMl<GAS_HEADSPACE_ML||gasVolumeMl>200)throw Error('虚拟气相体积超出模型范围');
  const opts={gas,gasVolumeMl,activity:options.activity==='davies'?'davies':'ideal'};
  if(opts.activity==='ideal')return solveAt(doses,opts,0);
  let I=0;
  for(let k=0;k<45;k++){
    const r=solveAt(doses,opts,I);
    if(r.status!=='ok')return r;
    if(r.ionicStrength>.5)return {...r,status:'failed',aqueous:[],solid:[],gas:[],saturation:[],pH:null,ionicStrength:null,warnings:['离子强度超过 Davies 模型适用上限 0.5 mol/L；请稀释或选择理想模型（仅示意）。']};
    const d=Math.abs(r.ionicStrength-I);
    if(d<Math.max(1e-10,1e-6*r.ionicStrength))return {...r,activityIterations:k+1};
    I=.45*I+.55*r.ionicStrength;
  }
  return {status:'failed',aqueous:[],solid:[],gas:[],saturation:[],warnings:['Davies 活度外迭代未收敛，不返回预测结果。']};
}
function solveAt(doses,options,I){
  const VG=options.gasVolumeMl/1000,RT=GAS_RT;
  const {volume,totals}=inventory(doses);
  if(!volume)return {status:'empty',volume:0,aqueous:[],solid:[],saturation:[],warnings:[]};
  const keys=Object.keys(components).filter(k=>totals[k]>1e-20);
  const N=keys.length+1;
  const T=keys.map(k=>totals[k]/volume);
  const proton=-keys.reduce((s,k,i)=>s+components[k].z*T[i],0);
  const target=[proton,...T];
  const scale=[Math.max(1e-7,...T.map((v,i)=>Math.abs(v*components[keys[i]].z))),...T];
  const allowed=s=>Object.keys(s.basis).every(k=>keys.includes(k));
  const vec=s=>[s.h,...keys.map(k=>s.basis[k]||0)];
  const chargeOf=s=>s.h+Object.entries(s.basis).reduce((v,[k,a])=>v+components[k].z*a,0);
  const aq=species.filter(allowed).map(s=>({...s,z:chargeOf(s),v:vec(s),logK:s.logK-(options.activity==='davies'?logGamma(chargeOf(s),I):0)}));
  // Gas-phase moles / liquid volume are included in the same conservation equations.
  // CO2* ≈ KH pCO2 ; n_g = pCO2 VG / RT. Neutral CO2 gas has no charge.
  if(options.gas&&keys.includes('C')){
    const g={id:'CO2gas',label:'CO₂(g)',basis:{C:1},h:2,z:0,gas:true,logK:16.68+Math.log10(VG/(RT*KH*volume))};
    aq.push({...g,v:vec(g)});
  }
  const phases=solids.filter(allowed).map(s=>({...s,v:vec(s),
    unit:Math.min(...Object.entries(s.basis).map(([k,a])=>totals[k]/volume/a))}));
  const si=(p,x)=>dot(p.v,x)+p.offset-p.logKsp;
  function evalState(x,active,jac){
    const R=target.map(t=>-t);
    const M=Array.from({length:N+active.length},()=>Array(N+active.length).fill(0));
    const concentrations=aq.map(s=>pow10(s.logK+dot(s.v,x.slice(0,N))));
    aq.forEach((s,i)=>{
      const c=concentrations[i];
      for(let a=0;a<N;a++)if(s.v[a]){
        R[a]+=s.v[a]*c;
        if(jac)for(let b=0;b<N;b++)if(s.v[b]) M[a][b]+=ln10*s.v[a]*s.v[b]*c;
      }
    });
    active.forEach((p,i)=>{
      const amount=x[N+i]*p.unit;
      for(let a=0;a<N;a++)if(p.v[a]){
        R[a]+=p.v[a]*amount;
        if(jac){M[a][N+i]=p.v[a]*p.unit;M[N+i][a]=p.v[a];}
      }
    });
    for(let a=0;a<N;a++){R[a]/=scale[a];if(jac)for(let b=0;b<M.length;b++)M[a][b]/=scale[a];}
    active.forEach(p=>R.push(si(p,x.slice(0,N))));
    return {R,M,concentrations};
  }
  function initial(h){
    const x=[h,...T.map(Math.log10)];
    // Scale free basis estimates for single-component acid/base species.
    keys.forEach((k,j)=>{
      let factor=0;
      for(const s of aq)if(s.basis[k]===1&&Object.keys(s.basis).length===1)
        factor+=pow10(s.logK+s.h*h);
      x[j+1]-=Math.log10(Math.max(1,factor));
    });
    return x;
  }
  let iterations=0;
  function newton(start,active){
    let x=start.slice();
    for(let i=0;i<160;i++){
      iterations++;
      const {R,M}=evalState(x,active,true), e=norm(R);
      if(e<2e-10)return x;
      let d=linear(M,R.map(v=>-v));
      if(!d||d.some(v=>!Number.isFinite(v)))return null;
      const cap=Math.max(1,norm(d.slice(0,N))/2.5);
      d=d.map(v=>v/cap);
      let accepted=false;
      const merit=R.reduce((s,v)=>s+v*v,0);
      for(let t=1;t>=1/65536;t/=2){
        const y=x.map((v,j)=>v+t*d[j]);
        if(y.slice(0,N).some(v=>v>15||v< -100))continue;
        const r=evalState(y,active,false).R;
        const m=r.reduce((s,v)=>s+v*v,0);
        if(m<merit*(1-1e-5*t)||norm(r)<2e-10){x=y;accepted=true;break;}
      }
      if(!accepted)return e<1e-8?x:null;
    }
    return null;
  }
  let base=null;
  const hs=[-7,Math.log10(Math.max(1e-12,proton)), -14-Math.log10(Math.max(1e-12,-proton)),-3,-11,-5,-9];
  for(const h of hs){base=newton(initial(h),[]);if(base)break;}
  let x=base,active=[],valid=false;
  const tol=2e-7;
  const seen=new Set();
  if(x)for(let k=0;k<80;k++){
    const negative=active.map((p,i)=>({i,v:x[N+i]})).filter(p=>p.v < -tol).sort((a,b)=>a.v-b.v)[0];
    if(negative){active.splice(negative.i,1);x.splice(N+negative.i,1);}
    else{
      const p=phases.filter(p=>!active.includes(p)).sort((a,b)=>si(b,x.slice(0,N))-si(a,x.slice(0,N)))[0];
      if(!p||si(p,x.slice(0,N))<=tol){valid=true;break;}
      active.push(p);x.push(0);
    }
    const sig=active.map(p=>p.id).sort().join(',');
    if(seen.has(sig))break;seen.add(sig);
    x=newton(x,active);if(!x)break;
  }
  function acceptable(v,a){
    return v&&a.every((p,i)=>v[N+i]>=-tol)&&phases.every(p=>a.includes(p)||si(p,v.slice(0,N))<=tol);
  }
  // Fallback enumerates small phase sets only. Refuses unsupported/nonconverged cases.
  if(!valid&&base&&phases.length<=9){
    const masks=Array.from({length:2**phases.length},(_,i)=>i).sort((a,b)=>pop(a)-pop(b));
    function pop(v){let n=0;while(v){n+=v&1;v>>=1;}return n;}
    for(const mask of masks){
      const a=phases.filter((p,i)=>mask&(1<<i));
      if(a.length>N)continue;
      const v=newton([...base,...a.map(()=>0)],a);
      if(acceptable(v,a)){x=v;active=a;valid=true;break;}
    }
  }
  if(!valid||!x)return {status:'failed',volume:volume*1000,aqueous:[],solid:[],saturation:[],warnings:['求解未收敛或相集合不确定：不输出伪造的实验结果。'],iterations};
  const ev=evalState(x,active,false);
  const aqueous=aq.map((s,i)=>({id:s.id,label:s.label,c:ev.concentrations[i],mol:ev.concentrations[i]*volume,
    z:s.z,color:s.color,gas:s.gas,activity:ev.concentrations[i]*10**(options.activity==='davies'?logGamma(s.z,I):0)})).filter(s=>!s.gas).sort((a,b)=>b.c-a.c);
  const gas=aq.map((s,i)=>({id:s.id,label:s.label,mol:ev.concentrations[i]*volume,gas:s.gas})).filter(s=>s.gas).map(s=>({...s,partialPressure:s.mol*RT/VG}));
  const solid=active.map((p,i)=>({id:p.id,label:p.label,mol:Math.max(0,x[N+i]*p.unit*volume),color:p.color})).filter(p=>p.mol>1e-13);
  const saturation=phases.map(p=>({id:p.id,label:p.label,si:si(p,x.slice(0,N)),present:solid.some(s=>s.id===p.id)}));
  const ionicStrength=.5*aqueous.reduce((s,p)=>s+p.c*p.z*p.z,0);
  const charge=aqueous.reduce((s,p)=>s+p.c*p.z,0);
  const warnings=[`25 °C、${options.activity==='davies'?'Davies 活度近似':'理想溶液'}、充分混合；仅计算已录入物种的平衡。`,options.gas?`固定 ${options.gasVolumeMl} mL 虚拟气相（仅 CO₂），不模拟空气交换、总压、压力安全或气泡成核。`:'封闭液相：溶解 CO₂ 不逸出。','动画为平衡态过渡示意，不代表实际反应速率或机理。'];
  if(options.activity==='ideal'&&ionicStrength>.01)warnings.push('离子强度超过 0.01 mol/L：未修正活度，定量误差可能明显。');
  if(options.activity==='davies'&&ionicStrength>.1)warnings.push('离子强度超过 0.1 mol/L：Davies 近似误差可能较大。');
  if(keys.includes('Al'))warnings.push('铝体系采用新鲜无定形 Al(OH)₃，未计晶型老化、聚合物种及全部络合物。');
  if(keys.includes('Cu'))warnings.push('铜氨体系缺少中间氨络合物及其他铜固相，水解采用简化物种集。');
  if(keys.includes('Ag'))warnings.push('银体系未包含卤素络合物、光化学和全部固相。');
  if(keys.includes('Mg')&&keys.includes('C')||keys.includes('Cu')&&keys.includes('C'))warnings.push('存在未收录的金属碳酸盐，不能保证实际稳定相。');
  return {status:'ok',volume:volume*1000,pH:-x[0],aqueous,solid,gas,saturation,ionicStrength,charge,
    residual:norm(ev.R),iterations,warnings,model:'aqueous-v0.2-'+options.activity,gasMode:options.gas,gasVolumeMl:options.gas?options.gasVolumeMl:null,activityModel:options.activity,totals};
}
