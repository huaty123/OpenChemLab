import {reagents,byReagent,presets,solids,species} from './chemistry/data.js';
import {solve} from './chemistry/equilibrium.js';
import {balance} from './chemistry/balance.js';
const $=id=>document.getElementById(id);
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone=x=>JSON.parse(JSON.stringify(x));
const storageKey='openchemlab-v01';
const makeId=()=>Math.random().toString(36).slice(2,10);
const vol=v=>v.doses.reduce((a,d)=>a+d.ml,0);
const cap=v=>v.type==='flask'?150:250;
const makeV=(type='beaker',x=.34,y=.64)=>({id:makeId(),type,x,y,doses:[]});
function initial(){let v=makeV();return {vessels:[v],selected:v.id,log:[],caption:'建立自己的水溶液体系。'};}
function validate(s){
  if(!s||!Array.isArray(s.vessels)||s.vessels.length<1||s.vessels.length>6)throw Error('容器数量必须为 1–6');
  const ids=new Set();
  for(const v of s.vessels){
    if(!v||!/^\w{1,20}$/.test(v.id)||ids.has(v.id)||!['beaker','flask'].includes(v.type)||!Number.isFinite(v.x)||!Number.isFinite(v.y)||v.x<0||v.x>1||v.y<0||v.y>1||!Array.isArray(v.doses)||v.doses.length>300)throw Error('容器记录无效');
    ids.add(v.id);
    for(const d of v.doses)if(!byReagent[d.id]||!Number.isFinite(d.ml)||d.ml<.01||d.ml>250||!Number.isFinite(d.m)||d.m<0||d.m>.5)throw Error('试剂记录无效');
    if(vol(v)>cap(v)+1e-8)throw Error('超出容器容量');
  }
  if(!ids.has(s.selected))s.selected=s.vessels[0].id;
  s.log=Array.isArray(s.log)?s.log.filter(x=>typeof x==='string').slice(-100).map(x=>x.slice(0,200)):[];
  s.caption=typeof s.caption==='string'?s.caption.slice(0,200):'自定义实验';
  return s;
}
let state=initial();try{const old=localStorage.getItem(storageKey);if(old)state=validate(JSON.parse(old));}catch{}
let undo=[],redo=[],chosen='HCl',category='全部',tab='species',results=new Map(),pending=new Map(),serial=0;
let worker=null;
try{worker=new Worker(new URL('./chemistry/worker.js',import.meta.url),{type:'module'});}catch{}
if(worker){
  worker.onmessage=e=>accept(e.data);
  worker.onerror=()=>{worker.terminate();worker=null;for(const p of [...pending.values()])localCalc(p);};
}
function localCalc(p){setTimeout(()=>{let result;try{result=solve(p.doses);}catch(e){result={status:'failed',warnings:[e.message],aqueous:[],solid:[],saturation:[]};}accept({id:p.id,result});if(result.status==='ok'){let history=[];for(let i=Math.max(1,p.doses.length-15);i<=p.doses.length;i++){let r=solve(p.doses.slice(0,i));if(r.status==='ok')history.push({n:i,pH:r.pH});}accept({id:p.id,history});}},0);}
function accept(msg){
  const p=pending.get(msg.id);if(!p)return;
  const v=state.vessels.find(v=>v.id===p.vessel);
  if(!v||JSON.stringify(v.doses)!==p.key){pending.delete(msg.id);return;}
  if(msg.result){results.set(v.id,{key:p.key,result:msg.result,history:[]});if(msg.result.status!=='ok')pending.delete(msg.id);}
  if(msg.history){const r=results.get(v.id);if(r?.key===p.key)r.history=msg.history;pending.delete(msg.id);}
  drawVessels();drawInspector();
}
function compute(){
  for(const v of state.vessels){
    let key=JSON.stringify(v.doses);
    if(results.get(v.id)?.key===key||[...pending.values()].some(p=>p.vessel===v.id&&p.key===key))continue;
    if(!v.doses.length){results.set(v.id,{key,result:{status:'empty',volume:0,aqueous:[],solid:[],saturation:[],warnings:[]},history:[]});continue;}
    const p={id:++serial,vessel:v.id,key,doses:clone(v.doses)};
    pending.set(p.id,p);
    if(worker)worker.postMessage({id:p.id,doses:p.doses});else localCalc(p);
  }
}
function resultFor(v){const entry=results.get(v?.id);return entry?.key===JSON.stringify(v?.doses)?entry:null;}
function selected(){return state.vessels.find(v=>v.id===state.selected);}
function save(){try{localStorage.setItem(storageKey,JSON.stringify(state));}catch{}}
function commit(fn,description){
  const previous=clone(state);
  fn();undo.push(previous);if(undo.length>60)undo.shift();redo=[];
  if(description){state.log.push(description);state.log=state.log.slice(-100);}
  save();render();
}
function restore(dir){
  const source=dir==='undo'?undo:redo,target=dir==='undo'?redo:undo;
  if(!source.length)return;target.push(clone(state));state=source.pop();save();render();
}
let timer;function toast(text){$('toast').textContent=text;$('toast').style.display='block';clearTimeout(timer);timer=setTimeout(()=>$('toast').style.display='none',2800);}
function vesselName(v){return (v.type==='flask'?'锥形瓶':'烧杯')+' '+String(state.vessels.indexOf(v)+1).padStart(2,'0');}
function select(id){if(state.selected===id)return;state.selected=id;save();drawVessels();drawInspector();drawControls();}
function addReagent(id,target=state.selected){
  const r=byReagent[id],v=state.vessels.find(v=>v.id===target);if(!r||!v)return;
  const ml=Number($('amount').value),m=r.id==='water'?0:Number($('molarity').value);
  if(!Number.isFinite(ml)||ml<.01||ml>250||!Number.isFinite(m)||(r.id!=='water'&&(m<.000001||m>.5))){toast('请输入有效体积和 0.000001–0.5 mol/L 浓度。');return;}
  if(vol(v)+ml>cap(v)+1e-8){toast('已超过容器容量。');return;}
  if(v.doses.length>=300){toast('该容器已达到 300 条添加记录。');return;}
  commit(()=>{v.doses.push({id,ml,m});state.selected=v.id;},`${vesselName(v)} + ${ml} mL ${r.label}${m?` (${m} M)`:''}`);
}
function choose(id){chosen=id;const r=byReagent[id];$('molarity').value=r.stock;$('molarity').disabled=r.id==='water';drawReagents();drawControls();}
const bottle=r=>`<svg viewBox="0 0 36 37" aria-hidden="true"><rect x="11" y="2" width="14" height="5" rx="1.5" fill="#64847f"/><path d="M12 8h12v5l6 5v13q0 4-4 4H10q-4 0-4-4V18l6-5Z" fill="#e3f0ed" stroke="#729f9a" stroke-width="1.2"/><path d="M7 22h22v9q0 3-3 3H10q-3 0-3-3Z" fill="${r.color}"/><rect x="8.5" y="18" width="19" height="9" rx="2" fill="#fff" stroke="#d4e1df"/><path d="M12 22.5h12" stroke="#91a6a1" stroke-width="1"/></svg>`;
function drawReagents(){
  const q=$('search').value.trim().toLowerCase();
  $('categories').innerHTML=['全部','酸碱','盐类','金属盐','溶剂'].map(c=>`<button data-category="${c}" class="${category===c?'active':''}">${c}</button>`).join('');
  $('reagents').innerHTML=reagents.filter(r=>(category==='全部'||r.category===category)&&(!q||[r.id,r.name,r.label].some(s=>s.toLowerCase().includes(q)))).map(r=>`<button class="reagent ${chosen===r.id?'selected':''}" data-reagent="${r.id}" title="${r.name}；拖入容器或点击选择">${bottle(r)}<b>${r.label}</b><small>${r.name}</small></button>`).join('')||'<p class="empty-note">没有匹配的试剂</p>';
}
function mixColor(r){
  if(!r||r.status!=='ok')return '#b8dce7';
  const c=r.aqueous.find(a=>a.id==='CuNH34')?.c||0,b=r.aqueous.find(a=>a.id==='Cu')?.c||0;
  if(c>1e-5)return '#3b55c3';if(b>1e-5)return '#70b2e1';return '#b8dce7';
}
function vesselSVG(v,r){
  const id='clip-'+v.id, flask=v.type==='flask';
  const shape=flask?'M52 13H76V50L111 122Q116 136 102 138H26Q12 136 17 122L52 50Z':'M21 16H110L102 24V130Q102 139 94 139H35Q27 139 27 130V24Z';
  const frac=Math.min(1,vol(v)/cap(v));
  // Flask liquid level from a simple piecewise cross-sectional-area approximation.
  const y=flask?(frac<.7?138-78*Math.sqrt(frac/.7):60-42*(frac-.7)/.3):139-115*frac;
  const ss=r?.status==='ok'?r.solid:[];
  const settled=ss.filter(s=>s.mol>1e-9);
  let sediment='';
  settled.forEach((s,j)=>{
    const count=Math.min(36,Math.max(4,Math.round(Math.sqrt(s.mol/(Math.max(.001,vol(v)/1000)))*180)));
    for(let i=0;i<count;i++){
      const x=30+((i*29+j*37)%69),py=134-((i*17+j*11)%Math.max(4,Math.min(24,count/2+4)));
      sediment+=`<circle cx="${x}" cy="${py}" r="${1.1+(i%3)*.5}" fill="${s.color}" stroke="#82918c" stroke-width=".3" opacity=".94"/>`;
    }
  });
  return `<svg viewBox="0 0 128 150" aria-hidden="true"><defs><clipPath id="${id}"><path d="${shape}"/></clipPath><linearGradient id="glass-${v.id}" x1="0" x2="1"><stop stop-color="#c9e5eb" stop-opacity=".55"/><stop offset=".35" stop-color="white" stop-opacity=".19"/><stop offset="1" stop-color="#acd0d6" stop-opacity=".5"/></linearGradient></defs><ellipse cx="64" cy="143" rx="${flask?51:44}" ry="4.5" fill="#476f6b" opacity=".15"/><path d="${shape}" fill="url(#glass-${v.id})" stroke="#729a9f" stroke-width="1.7" stroke-linejoin="round"/><g clip-path="url(#${id})">${frac>0?`<path d="M14 ${y}Q64 ${y-3} 114 ${y}V140H14Z" fill="${mixColor(r)}" opacity="${r?.status==='ok'?.78:.43}"/><path d="M14 ${y}Q64 ${y-3} 114 ${y}" fill="none" stroke="#7eafbc" stroke-width="1"/>`:''}${sediment}<path d="${flask?'M55 25V51L25 123':'M32 29V126'}" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="2.5" stroke-linecap="round"/></g><g stroke="#76999b" opacity=".8" stroke-width=".8">${Array.from({length:5},(_,i)=>{let yy=flask?128-i*14:127-i*20;let xx=flask?104-i*7:101;return `<path d="M${xx-10-(i%2)*4} ${yy}H${xx-1}"/>`;}).join('')}</g><path d="${flask?'M48 13H80M50 17H78':'M19 16H111'}" fill="none" stroke="#719ba2" stroke-width="2" stroke-linecap="round"/><text x="64" y="${flask?107:93}" text-anchor="middle" font-size="8" fill="#456e72" opacity=".65">${cap(v)} mL</text></svg>`;
}
let vesselDrag=null, reagentDrag=null;
function drawVessels(){
  if(vesselDrag||reagentDrag?.moving)return;
  $('vessels').innerHTML=state.vessels.map(v=>{
    const r=resultFor(v)?.result;
    return `<div class="vessel ${v.id===state.selected?'selected':''}" tabindex="0" role="button" aria-label="${vesselName(v)}，${vol(v).toFixed(1)} mL" data-vessel="${v.id}" style="left:${v.x*100}%;top:${v.y*100}%">${vesselSVG(v,r)}<div class="vessel-label">${vesselName(v)}</div><div class="vessel-volume">${vol(v).toFixed(1)} / ${cap(v)} mL</div></div>`;
  }).join('');
  clampVessels();
}
function clampVessels(){
  const b=$('bench').getBoundingClientRect();
  for(const el of $('vessels').children){
    const v=state.vessels.find(v=>v.id===el.dataset.vessel);
    const x=Math.max(el.offsetWidth/2+3,Math.min(b.width-el.offsetWidth/2-3,v.x*b.width));
    const y=Math.max(el.offsetHeight/2+18,Math.min(b.height-el.offsetHeight/2-21,v.y*b.height));
    el.style.left=x+'px';el.style.top=y+'px';
  }
}
function fmt(n,d=2){return Number.isFinite(n)?n.toFixed(d):'—';}
function sci(n){return Number.isFinite(n)?(n===0?'0':n.toExponential(3)):'—';}
function stat(label,value,small=false){return `<div class="stat"><small>${label}</small><strong ${small?'class="smallnum"':''}>${value}</strong></div>`;}
function row(a,b){return `<div class="table-row"><span>${a}</span><span>${b}</span></div>`;}
function drawInspector(){
  const v=selected(),entry=resultFor(v),r=entry?.result;
  $('inspector-title').textContent=vesselName(v)+' · 平衡体系';
  $('stats').innerHTML=stat('pH',fmt(r?.pH))+stat('体积 / mL',fmt(vol(v),1))+stat('离子强度 / mol·L⁻¹',sci(r?.ionicStrength),true)+stat('固相种数',r?.status==='ok'?r.solid.length:'—');
  const status=$('status');status.className='status '+(!r?'busy':r.status==='failed'?'error':'');
  status.innerHTML='<i></i> '+(!r?'正在计算':r.status==='failed'?'计算失败':r.status==='empty'?'等待添加':'平衡已求解');
  if(!r||r.status!=='ok'){
    $('analysis').innerHTML=`<div class="empty-note">${!r?'求解器正在计算当前组成。':r.status==='failed'?'无法可靠求解，不显示虚构的物种。':'向选中容器加入试剂，查看平衡计算结果。'}</div>`;
  }else if(tab==='species'){
    $('analysis').innerHTML=row('<small>物种</small>','<small>浓度 mol/L</small>')+r.aqueous.filter(s=>s.c>1e-12).map(s=>row((s.color?`<i class="pill" style="background:${s.color}"></i>`:'')+esc(s.label),sci(s.c))).join('')+`<p>已隐藏浓度 ≤ 10⁻¹² mol/L 的物种。</p>`;
  }else if(tab==='phases'){
    $('analysis').innerHTML='<h4>平衡固相 / mol</h4>'+(r.solid.length?r.solid.map(s=>row(`<i class="pill" style="background:${s.color}"></i>${esc(s.label)}`,sci(s.mol))).join(''):'<p>模型未预测出稳定固相。</p>')+'<h4>饱和指数 SI = log₁₀(Q/K)</h4>'+r.saturation.map(s=>row(esc(s.label)+(s.present?' · 存在':''),fmt(s.si,4))).join('')+'<p>SI ≈ 0 表示饱和；负值表示未饱和。不存在的稳定候选相应满足 SI ≤ 0。</p>';
  }else{
    let explanation='<h4>计算依据</h4><p>质量作用定律、分析组分守恒、电荷守恒和固相互补约束同时求解。当前输出是平衡分布，不是反应机理或时间序列。</p>';
    if(r.solid.length)explanation+='<h4>稳定固相</h4>'+r.solid.map(s=>{const p=solids.find(p=>p.id===s.id);return `<p>${esc(s.label)}：离子积达到 Ksp，log₁₀ Ksp = ${p.logKsp}；生成量 ${sci(s.mol)} mol。不同固相共享分析组分，联合计算。</p>`;}).join('');
    for(const s of r.aqueous.filter(s=>['HCO3','CO2aq','HAc','NH4','HSO4','AgNH32','CuNH34'].includes(s.id)&&s.c>1e-7)){
      const model=species.find(m=>m.id===s.id);
      explanation+=`<p>${esc(s.label)}：按相应的酸碱或络合平衡计算；基准生成常数 log₁₀ β = ${model.logK}。</p>`;
    }
    explanation+=`<h4>数值校验</h4><p>电荷残差 ${sci(r.charge)} mol/L；最大归一化方程残差 ${sci(r.residual)}；迭代 ${r.iterations} 次。</p>`;
    $('analysis').innerHTML=explanation;
  }
  $('warnings').innerHTML=(r?.warnings?.length?r.warnings:['当前版本只支持有限的理想水溶液平衡。']).map(w=>'<div>· '+esc(w)+'</div>').join('');
  drawChart(entry?.history||[]);
  document.querySelectorAll('.inspector-tabs button').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
}
function drawChart(points){
  if(!points.length){$('chart').innerHTML='<div class="empty-note">添加试剂后显示计算曲线。</div>';return;}
  const lo=Math.min(0,...points.map(p=>p.pH)),hi=Math.max(14,...points.map(p=>p.pH));
  const px=i=>31+(points.length===1?95:i/(points.length-1)*190),py=p=>94-(p-lo)/(hi-lo)*78;
  $('chart').innerHTML=`<svg viewBox="0 0 240 110" role="img" aria-label="pH by dose prefix"><g stroke="#e3ece9" stroke-width="1">${[0,7,14].map(y=>`<path d="M28 ${py(y)}H226"/><text x="22" y="${py(y)+3}" text-anchor="end" stroke="none" fill="#81948f" font-size="9">${y}</text>`).join('')}</g><path d="M28 16V94H226" fill="none" stroke="#b6cac4"/><polyline points="${points.map((p,i)=>px(i)+','+py(p.pH)).join(' ')}" fill="none" stroke="#258d7e" stroke-width="2" stroke-linejoin="round"/>${points.map((p,i)=>`<circle cx="${px(i)}" cy="${py(p.pH)}" r="3" fill="#258d7e"><title>剂量 ${p.n}：pH ${fmt(p.pH)}</title></circle>`).join('')}<text x="31" y="106" font-size="9" fill="#81948f">剂量 ${points[0].n}</text><text x="226" y="106" font-size="9" text-anchor="end" fill="#81948f">${points.at(-1).n}</text></svg>`;
}
function drawControls(){
  const v=selected(),r=byReagent[chosen];$('chosen-reagent').textContent=r.name+' · '+r.label;$('target').textContent=vesselName(v);
  $('undo').disabled=!undo.length;$('redo').disabled=!redo.length;$('remove').disabled=state.vessels.length<2;
  $('transfer').disabled=state.vessels.length<2||!v.doses.length;$('empty').disabled=!v.doses.length;
  $('add-beaker').disabled=state.vessels.length>=6;$('add-flask').disabled=state.vessels.length>=6;
  $('experiment-caption').textContent=state.caption;
  $('log-count').textContent=state.log.length+' 条记录';
  $('log').innerHTML=state.log.length?state.log.slice().reverse().map((l,i)=>`<div><time>${String(state.log.length-i).padStart(2,'0')}</time>${esc(l)}</div>`).join(''):'<div class="empty-note">尚无操作记录。</div>';
}
function render(){compute();drawVessels();drawControls();drawInspector();}
function addVessel(type){const n=state.vessels.length;if(n>=6)return;const x=[.34,.70,.16,.50,.84,.50][n],y=n<2?.65:.34;const v=makeV(type,x,y);commit(()=>{state.vessels.push(v);state.selected=v.id;},'添加'+(type==='flask'?'锥形瓶':'烧杯'));}
function loadPreset(p){
  const v=makeV();
  v.doses=p.steps.map(([id,ml,m])=>({id,ml,m}));
  commit(()=>{state={vessels:[v],selected:v.id,log:[],caption:p.suggest};},'载入：'+p.title);
}
$('categories').addEventListener('click',e=>{const b=e.target.closest('[data-category]');if(b){category=b.dataset.category;drawReagents();}});
$('search').addEventListener('input',drawReagents);
$('reagents').addEventListener('click',e=>{const b=e.target.closest('[data-reagent]');if(b&&(!reagentDrag||!reagentDrag.moving))choose(b.dataset.reagent);});
$('reagents').addEventListener('pointerdown',e=>{
  const b=e.target.closest('[data-reagent]');if(!b||e.button!==0||e.pointerType==='touch')return;
  reagentDrag={id:b.dataset.reagent,x:e.clientX,y:e.clientY,moving:false};
});
window.addEventListener('pointermove',e=>{
  if(reagentDrag){
    const d=reagentDrag;
    if(!d.moving&&Math.hypot(e.clientX-d.x,e.clientY-d.y)>7){
      d.moving=true;const g=document.createElement('div');g.className='ghost';g.textContent=byReagent[d.id].label;document.body.append(g);d.ghost=g;document.body.style.userSelect='none';
    }
    if(d.moving){d.ghost.style.left=e.clientX+'px';d.ghost.style.top=e.clientY+'px';const dest=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-vessel]');document.querySelectorAll('.vessel').forEach(v=>v.classList.toggle('drop',v===dest));}
  }
  if(vesselDrag){
    const d=vesselDrag,b=$('bench').getBoundingClientRect();
    if(Math.hypot(e.clientX-d.startX,e.clientY-d.startY)>4)d.moved=true;
    if(!d.moved)return;
    const x=Math.max(d.el.offsetWidth/2+3,Math.min(b.width-d.el.offsetWidth/2-3,e.clientX-b.left-d.dx));
    const y=Math.max(d.el.offsetHeight/2+18,Math.min(b.height-d.el.offsetHeight/2-21,e.clientY-b.top-d.dy));
    d.v.x=x/b.width;d.v.y=y/b.height;d.el.style.left=x+'px';d.el.style.top=y+'px';
  }
});
window.addEventListener('pointerup',e=>{
  if(reagentDrag){
    const d=reagentDrag;reagentDrag=null;
    if(d.moving){const dest=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-vessel]');d.ghost.remove();document.body.style.userSelect='';document.querySelectorAll('.vessel').forEach(v=>v.classList.remove('drop'));if(dest){if(chosen!==d.id)choose(d.id);addReagent(d.id,dest.dataset.vessel);}else drawVessels();}
  }
  if(vesselDrag){
    const d=vesselDrag;vesselDrag=null;
    if(d.moved){undo.push(d.before);if(undo.length>60)undo.shift();redo=[];}
    state.selected=d.v.id;save();drawVessels();drawControls();drawInspector();
  }
});
window.addEventListener('pointercancel',()=>{
  if(reagentDrag?.ghost)reagentDrag.ghost.remove();reagentDrag=null;document.body.style.userSelect='';
  if(vesselDrag){state=vesselDrag.before;vesselDrag=null;}render();
});
$('vessels').addEventListener('pointerdown',e=>{
  const el=e.target.closest('[data-vessel]');if(!el||e.button!==0)return;
  e.preventDefault();const v=state.vessels.find(v=>v.id===el.dataset.vessel),r=el.getBoundingClientRect();
  vesselDrag={el,v,startX:e.clientX,startY:e.clientY,dx:e.clientX-(r.left+r.width/2),dy:e.clientY-(r.top+r.height/2),before:clone(state),moved:false};
  state.selected=v.id;document.querySelectorAll('.vessel').forEach(b=>b.classList.toggle('selected',b===el));drawControls();drawInspector();el.setPointerCapture?.(e.pointerId);
});
$('vessels').addEventListener('keydown',e=>{const el=e.target.closest('[data-vessel]');if(el&&['Enter',' '].includes(e.key)){e.preventDefault();select(el.dataset.vessel);}});
$('presets').innerHTML=presets.map(p=>`<button class="preset" data-preset="${p.id}"><b>${p.title}</b><small>${p.subtitle}</small></button>`).join('');
$('presets').addEventListener('click',e=>{const b=e.target.closest('[data-preset]');if(b)loadPreset(presets.find(p=>p.id===b.dataset.preset));});
$('add-dose').onclick=()=>addReagent(chosen);
$('add-beaker').onclick=()=>addVessel('beaker');$('add-flask').onclick=()=>addVessel('flask');
$('undo').onclick=()=>restore('undo');$('redo').onclick=()=>restore('redo');
$('empty').onclick=()=>{const v=selected();commit(()=>{v.doses=[];},'清空 '+vesselName(v));};
$('remove').onclick=()=>{const v=selected();if(state.vessels.length>1)commit(()=>{state.vessels=state.vessels.filter(x=>x!==v);state.selected=state.vessels[0].id;},'删除容器');};
$('reset').onclick=()=>{if(confirm('新建实验？可以使用撤销恢复。'))commit(()=>{state=initial();},'新建实验');};
$('transfer').onclick=()=>{const source=selected();$('transfer-target').innerHTML=state.vessels.filter(v=>v.id!==source.id).map(v=>`<option value="${v.id}">${vesselName(v)}（剩余 ${fmt(cap(v)-vol(v),1)} mL）</option>`).join('');$('transfer-dialog').showModal();};
$('transfer-dialog').addEventListener('close',()=>{if($('transfer-dialog').returnValue!=='confirm')return;const v=selected(),t=state.vessels.find(v=>v.id===$('transfer-target').value);if(!t||v===t)return;if(vol(v)+vol(t)>cap(t)||v.doses.length+t.doses.length>300){toast('目标容器容量或记录数量不足。');return;}commit(()=>{t.doses.push(...v.doses);v.doses=[];state.selected=t.id;},'转移全部体系至 '+vesselName(t));});
$('export').onclick=()=>{const blob=new Blob([JSON.stringify({format:'openchemlab/0.1',state},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='openchemlab-experiment.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('import').onclick=()=>$('file').click();
$('file').onchange=async()=>{const file=$('file').files[0];if(!file)return;try{if(file.size>1e6)throw Error('文件过大');const obj=JSON.parse(await file.text());if(obj.format!=='openchemlab/0.1')throw Error('不支持的文件版本');const next=validate(obj.state);commit(()=>{state=next;},'导入实验');toast('已导入实验');}catch(e){toast('导入失败：'+e.message);}finally{$('file').value='';}};
document.querySelector('.inspector-tabs').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b){tab=b.dataset.tab;drawInspector();}});
$('balance').onclick=()=>{try{$('balance-result').textContent=balance($('equation').value).equation;}catch(e){$('balance-result').textContent=e.message;}};
window.addEventListener('resize',clampVessels);
drawReagents();render();
