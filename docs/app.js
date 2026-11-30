import {reagents,byReagent,presets,solids,species} from './chemistry/data.js';
import {solve} from './chemistry/equilibrium.js';
import {balance} from './chemistry/balance.js';
import {splitMixture,filterMixture,ventMixture} from './chemistry/operations.js';
import {components} from './chemistry/data.js';
const $=id=>document.getElementById(id);
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone=x=>JSON.parse(JSON.stringify(x));
const storageKey='openchemlab-v03';
const makeId=()=>Math.random().toString(36).slice(2,10);
const vol=v=>v.doses.reduce((a,d)=>a+d.ml,0);
const cap=v=>v.type==='flask'?150:v.type==='tube'?50:250;
const makeV=(type='beaker',x=.34,y=.64)=>({id:makeId(),type,x,y,doses:[],activity:'davies',gas:false});
function initial(){let v=makeV();return {vessels:[v],selected:v.id,tools:[],vented:0,log:[],caption:'建立自己的水溶液体系。'};}
function validate(s){
  if(!s||!Array.isArray(s.vessels)||s.vessels.length<1||s.vessels.length>6)throw Error('容器数量必须为 1–6');
  const ids=new Set();
  for(const v of s.vessels){
    if(!v||!/^\w{1,20}$/.test(v.id)||ids.has(v.id)||!['beaker','flask','tube'].includes(v.type)||!Number.isFinite(v.x)||!Number.isFinite(v.y)||v.x<0||v.x>1||v.y<0||v.y>1||!Array.isArray(v.doses)||v.doses.length>300)throw Error('容器记录无效');
    ids.add(v.id);v.activity=v.activity==='davies'?'davies':'ideal';v.gas=v.gas===true;
    for(const d of v.doses){
      if(!d||!Number.isFinite(d.ml)||d.ml<=0||d.ml>250)throw Error('试剂体积记录无效');
      if(d.id==='__inventory'){if(!d.totals||typeof d.totals!=='object'||Array.isArray(d.totals)||Object.entries(d.totals).some(([k,n])=>!Object.hasOwn(components,k)||!Number.isFinite(n)||n<0||n>10))throw Error('分析组分库存无效');}
      else if(!Object.hasOwn(byReagent,d.id)||d.ml<.01||!Number.isFinite(d.m)||d.m<0||d.m>.5)throw Error('试剂记录无效');
    }
    if(vol(v)>cap(v)+1e-8)throw Error('超出容器容量');
  }
  const kinds=['dropper','burette','stand','funnel','gasline'];
  s.tools=s.tools===undefined?[]:s.tools;
  if(!Array.isArray(s.tools)||s.tools.length>8)throw Error('仪器数量无效');
  const tids=new Set(),links=new Set();
  for(const t of s.tools){
    if(!t||!/^\w{1,20}$/.test(t.id)||tids.has(t.id)||!kinds.includes(t.kind)||![t.x,t.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||!Object.hasOwn(byReagent,t.reagent)||!Number.isFinite(t.m)||t.m<0||t.m>.5||!Number.isFinite(t.left)||t.left<0||t.left>(t.kind==='dropper'?5:t.kind==='burette'?50:0)+1e-8||!Number.isFinite(t.used)||t.used<0||t.used>50||!Array.isArray(t.residue)||t.residue.length>solids.length||t.residue.some(p=>!solids.some(q=>q.id===p.id)||!Number.isFinite(p.mol)||p.mol<0||p.mol>10))throw Error('无效仪器记录');
    tids.add(t.id);if(!ids.has(t.target))t.target=null;
    if(t.target){const key=t.target+(t.kind==='stand'?':stand':':mouth');if(links.has(key))t.target=null;else links.add(key);}
    if(t.kind==='gasline'&&t.target&&!s.vessels.find(v=>v.id===t.target)?.gas)t.target=null;
  }
  s.vented=Number.isFinite(s.vented)&&s.vented>=0?s.vented:0;
  if(!ids.has(s.selected))s.selected=s.vessels[0].id;
  s.log=Array.isArray(s.log)?s.log.filter(x=>typeof x==='string').slice(-100).map(x=>x.slice(0,200)):[];
  s.caption=typeof s.caption==='string'?s.caption.slice(0,200):'自定义实验';
  return s;
}
let state=initial();try{const old=localStorage.getItem(storageKey)||localStorage.getItem('openchemlab-v02')||localStorage.getItem('openchemlab-v01');if(old)state=validate(JSON.parse(old));}catch{}
let undo=[],redo=[],chosen='HCl',category='全部',tab='species',results=new Map(),pending=new Map(),serial=0;

// Rendering-time transitions only. Chemical state is computed by the Worker.
const motions=new Map();
let motionFrame=0, lastPaint=0;
let motionSpeed=matchMedia('(prefers-reduced-motion: reduce)').matches?0:1;
const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
const ease=t=>{t=clamp(t);return t*t*(3-2*t);};
const lerp=(a,b,t)=>a+(b-a)*t;
function hexMix(a,b,t){
  const c=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
  const x=c(a),y=c(b);return '#'+x.map((v,i)=>Math.round(lerp(v,y[i],t)).toString(16).padStart(2,'0')).join('');
}
function optionsFor(v){return {activity:v.activity==='davies'?'davies':'ideal',gas:!!v.gas};}
function keyFor(v){return JSON.stringify([v.doses,optionsFor(v)]);}
function beginMotion(v,type,reagent=null,toVolume=vol(v)){
  if(!motionSpeed)return;
  const before=resultFor(v)?.result;
  motions.set(v.id,{type,reagent,from:vol(v),to:toVolume,before,began:performance.now(),speed:motionSpeed,
    pourMs:type==='drop'?1900:type==='pour'?1250:type==='stir'?1700:type==='instrument'?400:type==='filter'||type==='filter-source'?1600:type==='vent'?1000:type==='manual'?1400:0,chemMs:type==='instrument'?330:2200,ready:null});
  if(!motionFrame)motionFrame=requestAnimationFrame(tickMotion);
}
function clearMotion(){abortFilterVisual();motions.clear();if(motionFrame)cancelAnimationFrame(motionFrame);motionFrame=0;clearEffects();}
function motionVisual(v,r,now=performance.now()){
  const a=motions.get(v.id);
  if(!a)return null;
  const elapsed=(now-a.began)*a.speed;
  const pour=a.pourMs?clamp(elapsed/a.pourMs):1;
  if(a.type==='stir'){
    return {volume:vol(v),color:mixColor(r),solids:r?.solid||[],wave:Math.sin(Math.PI*pour)*3,
      stir:pour,finished:pour>=1,phase:'搅拌演示',pour};
  }
  if(r&&!a.ready)a.ready=now;
  const start=Math.max(a.began+a.pourMs/a.speed,a.ready??Infinity);
  const raw=clamp((now-start)*a.speed/a.chemMs);
  const p=ease(raw);
  const old=a.before?.status==='ok'?a.before:null;
  const next=r?.status==='ok'?r:null;
  const knownOld=!!old||a.before?.status==='empty'||a.from===0;
  const known=knownOld&&!!next;
  const oldSolids=old?.solid||[],newSolids=next?.solid||[];
  const ids=[...new Set([...oldSolids,...newSolids].map(s=>s.id))];
  const ss=ids.map(id=>{
    const before=oldSolids.find(s=>s.id===id),after=newSolids.find(s=>s.id===id);
    const x=before?.mol||0,y=after?.mol||0;
    return {...(after||before),mol:lerp(x,y,p),growth:y-x,progress:raw};
  });
  // Gas bubbles indicate an increase in calculated CO2 gas inventory, not nucleation.
  const beforeGas=old?.gas?.find(g=>g.id==='CO2gas')?.mol||0;
  const afterGas=next?.gas?.find(g=>g.id==='CO2gas')?.mol||0;
  const delta=known&&raw>0&&raw<1?Math.max(0,afterGas-beforeGas):0;
  let phase=pour<1?(a.type==='drop'?'逐滴加入':a.type==='instrument'?'仪器滴加':a.type==='filter'||a.type==='filter-source'?'固液分离':a.type==='vent'?'排出 CO₂':a.type==='manual'?'手动倾倒':'倾倒试剂'):!r?'平衡计算中':delta>1e-8?'CO₂ 气液转移 · 示意':
    known&&ss.some(s=>s.growth>1e-9)?'沉淀生成 · 示意':known&&ss.some(s=>s.growth< -1e-9)?'沉淀溶解 · 示意':'混合 / 平衡过渡';
  if(r?.status==='failed')phase='当前模型无法求解';
  const shownVolume=lerp(a.from,a.to,ease(clamp((pour-.16)/.66)));
  return {volume:shownVolume,color:hexMix(mixColor(old),mixColor(next),p),solids:known?ss:(raw>=1?newSolids:oldSolids),
    wave:pour<1?Math.sin(Math.PI*pour)*2.1:Math.sin(Math.PI*raw)*.9,
    gasDelta:delta,progress:raw,phase,pour,finished:!!r&&raw>=1,failed:r?.status==='failed'};
}
function clearEffects(){
  const canvas=$('effects'),ctx=canvas?.getContext('2d');
  if(ctx)ctx.clearRect(0,0,canvas.width,canvas.height);
  $('motion-label')?.classList.remove('visible');
}
function resizeEffects(){
  const c=$('effects'),b=$('bench').getBoundingClientRect(),d=Math.min(2,devicePixelRatio||1);
  const w=Math.round(b.width*d),h=Math.round(b.height*d);
  if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
  const ctx=c.getContext('2d');ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,b.width,b.height);
  return {ctx,b};
}
function roundRect(ctx,x,y,w,h,r){ctx.beginPath();ctx.roundRect(x,y,w,h,r);}
function paintBottle(ctx,r,scale){
  ctx.scale(scale,scale);
  // Origin is the open mouth: the liquid and the neck are connected.
  ctx.lineWidth=1.5;ctx.strokeStyle='#547f83';ctx.fillStyle='#eaf5f2';
  ctx.beginPath();ctx.moveTo(-7,0);ctx.lineTo(7,0);ctx.lineTo(7,16);ctx.quadraticCurveTo(22,23,23,32);
  ctx.lineTo(23,74);ctx.quadraticCurveTo(23,81,15,82);ctx.lineTo(-15,82);ctx.quadraticCurveTo(-23,81,-23,74);
  ctx.lineTo(-23,32);ctx.quadraticCurveTo(-22,23,-7,16);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.fillStyle=r?.color||'#b8dce7';roundRect(ctx,-19,33,38,45,5);ctx.fill();
  ctx.strokeStyle='#ffffffbb';ctx.beginPath();ctx.moveTo(-17,32);ctx.lineTo(-17,72);ctx.stroke();
  ctx.fillStyle='#fcfdf8';ctx.strokeStyle='#c4d9d1';roundRect(ctx,-21,37,42,25,3);ctx.fill();ctx.stroke();
  ctx.fillStyle='#264b4c';ctx.font='bold 10px system-ui,sans-serif';ctx.textAlign='center';ctx.fillText(r?.label||'试剂',0,52,37);
  ctx.strokeStyle='#709b9b';ctx.beginPath();ctx.ellipse(0,0,8,2.8,0,0,Math.PI*2);ctx.stroke();
}
function paintDropper(ctx,color,scale){
  ctx.scale(scale,scale);
  ctx.fillStyle='#4e756f';ctx.strokeStyle='#426661';ctx.lineWidth=1.4;
  roundRect(ctx,-10,-70,20,22,7);ctx.fill();ctx.stroke();
  ctx.beginPath();ctx.moveTo(-6,-48);ctx.lineTo(6,-48);ctx.lineTo(4,-12);ctx.lineTo(0,0);ctx.lineTo(-4,-12);ctx.closePath();
  ctx.fillStyle='#e6f5f4';ctx.strokeStyle='#7fa2a6';ctx.fill();ctx.stroke();
  ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(-3,-34);ctx.lineTo(3,-34);ctx.lineTo(2,-11);ctx.lineTo(0,-3);ctx.lineTo(-2,-11);ctx.closePath();ctx.fill();
  ctx.strokeStyle='#ffffff';ctx.beginPath();ctx.moveTo(-3,-45);ctx.lineTo(-3,-22);ctx.stroke();
}
function paintMotion(ctx,b,v,el,a,visual){
  const svg=el.querySelector('svg');if(!svg)return;
  const rect=svg.getBoundingClientRect();
  const cx=rect.left-b.left+rect.width/2;
  const rim=rect.top-b.top+rect.height*(v.type==='flask'?13:16)/150;
  if(a.type==='stir'){
    const t=visual.stir, amp=Math.sin(Math.PI*t), dx=Math.sin(t*Math.PI*7)*9*amp;
    const y=rect.top-b.top+rect.height*.83;
    ctx.save();ctx.globalAlpha=clamp(amp*5);ctx.strokeStyle='#83a9a6';ctx.lineWidth=3.4;ctx.lineCap='round';
    ctx.beginPath();ctx.moveTo(cx+dx+16,rim-26);ctx.lineTo(cx+dx-4,y);ctx.stroke();
    ctx.strokeStyle='#f1faf8';ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(cx+dx+16,rim-26);ctx.lineTo(cx+dx-4,y);ctx.stroke();ctx.restore();return;
  }
  if(a.type==='manual'){paintManual(ctx,b,v,visual);return;}
  if(['instrument','filter','vent'].includes(a.type)){paintInstrumentFlow(ctx,b,v,a,visual);return;}
  if(!['pour','drop'].includes(a.type)||visual.pour>=1)return;
  const t=visual.pour, side=cx<b.width/2?1:-1;
  const fit=Math.max(.40,Math.min(.88,(side===1?b.width-cx:cx)/105));
  const arrive=ease(t/.19),depart=ease((t-.82)/.18),tilt=ease((t-.06)/.19)*(1-depart);
  const x=cx+side*(12+50*(1-arrive)+28*depart);
  const y=Math.max(13,rim-23-12*(1-arrive));
  const color=a.reagent?.color||'#a5d0dd', streamColor=hexMix(color,'#58a2b8',.42);
  ctx.save();ctx.globalAlpha=clamp(t/.07)*clamp((1-depart)*1.5);
  if(t>.20&&t<.81){
    const flow=clamp((t-.20)/.08)*clamp((.81-t)/.09);
    if(a.type==='drop'){
      for(let i=0;i<3;i++){
        const p=(t*7+i/3)%1;
        if(p>.98)continue;
        const xx=lerp(x,cx,p),yy=lerp(y+3,rim+3,p*p);
        ctx.fillStyle=streamColor;ctx.globalAlpha=.95*flow;ctx.beginPath();ctx.ellipse(xx,yy,2.2*fit,3.6*fit,0,0,Math.PI*2);ctx.fill();
      }
    }else{
      ctx.strokeStyle=streamColor;ctx.lineWidth=4.8*fit*flow;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x,y+1);ctx.quadraticCurveTo(x+side*3,rim-5,cx,rim+4);ctx.stroke();
      ctx.strokeStyle='#f4ffffaa';ctx.lineWidth=1.1*fit*flow;ctx.stroke();
    }
  }
  ctx.translate(x,y);
  if(a.type==='drop'){
    ctx.rotate(side*(rim<85?1.20:.36));paintDropper(ctx,color,fit);
  }else{
    // Tilted bottle body stays to the outside of the vessel.
    ctx.rotate(-side*(.18+tilt*(rim<75?1.36:1.75)));paintBottle(ctx,a.reagent,fit);
  }
  ctx.restore();
}
function tickMotion(now){
  motionFrame=0;
  if(!motions.size){clearEffects();return;}
  if(now-lastPaint<30){motionFrame=requestAnimationFrame(tickMotion);return;}
  lastPaint=now;
  const {ctx,b}=resizeEffects();let label='';
  let finished=false;
  for(const [id,a] of [...motions]){
    const v=state.vessels.find(v=>v.id===id);
    if(!v){motions.delete(id);continue;}
    const r=resultFor(v)?.result, visual=motionVisual(v,r,now);
    if(!visual)continue;
    const el=$('vessels').querySelector(`[data-vessel="${id}"]`);
    if(el){
      const svg=el.querySelector('svg');
      if(svg){svg.outerHTML=vesselSVG(v,r,visual.finished?null:visual);if(angleFor(v))el.querySelector('svg').style.transform=`rotate(${angleFor(v)}deg)`;}
      const vv=el.querySelector('.vessel-volume');
      if(vv)vv.textContent=(visual.finished?vol(v):visual.volume).toFixed(1)+' / '+cap(v)+' mL';
      if(!visual.finished)paintMotion(ctx,b,v,el,a,visual);
    }
    if(visual.finished){motions.delete(id);finished=true;}else if(id===state.selected||!label)label=visual.phase;
  }
  $('motion-label').textContent=label;$('motion-label').classList.toggle('visible',!!label);
  if(finished){finishTiltIfReady();finishFilterVisual();drawControls();}
  if(motions.size)motionFrame=requestAnimationFrame(tickMotion);else clearEffects();
}

let worker=null;
try{worker=new Worker(new URL('./chemistry/worker.js',import.meta.url),{type:'module'});}catch{}
if(worker){
  worker.onmessage=e=>accept(e.data);
  worker.onerror=()=>{worker.terminate();worker=null;for(const p of [...pending.values()])localCalc(p);};
}
function localCalc(p){setTimeout(()=>{let result;try{result=solve(p.doses,p.options);}catch(e){result={status:'failed',warnings:[e.message],aqueous:[],solid:[],saturation:[]};}accept({id:p.id,result});if(result.status==='ok'){let history=[];for(let i=Math.max(1,p.doses.length-15);i<=p.doses.length;i++){let r=solve(p.doses.slice(0,i),p.options);if(r.status==='ok')history.push({n:i,pH:r.pH});}accept({id:p.id,history});}},0);}
function accept(msg){
  const p=pending.get(msg.id);if(!p)return;
  const v=state.vessels.find(v=>v.id===p.vessel);
  if(!v||keyFor(v)!==p.key){pending.delete(msg.id);return;}
  if(msg.result){results.set(v.id,{key:p.key,result:msg.result,history:[]});if(msg.result.status!=='ok')pending.delete(msg.id);}
  if(msg.history){const r=results.get(v.id);if(r?.key===p.key)r.history=msg.history;pending.delete(msg.id);}
  drawVessels();drawInspector();drawControls();
}
function compute(){
  for(const v of state.vessels){
    let key=keyFor(v);
    if(results.get(v.id)?.key===key||[...pending.values()].some(p=>p.vessel===v.id&&p.key===key))continue;
    if(!v.doses.length){results.set(v.id,{key,result:{status:'empty',volume:0,aqueous:[],solid:[],saturation:[],warnings:[]},history:[]});continue;}
    const p={id:++serial,vessel:v.id,key,doses:clone(v.doses),options:optionsFor(v)};
    pending.set(p.id,p);
    if(worker)worker.postMessage({id:p.id,doses:p.doses,options:p.options});else localCalc(p);
  }
}
function resultFor(v){const entry=results.get(v?.id);return v&&entry?.key===keyFor(v)?entry:null;}
function selected(){return state.vessels.find(v=>v.id===state.selected);}
function durableState(){const snapshot=clone(state);for(const motion of [tilt,filterPour])if(motion?.original){const v=snapshot.vessels.find(v=>v.id===motion.source);if(v)Object.assign(v,motion.original);}return snapshot;}
function save(){try{localStorage.setItem(storageKey,JSON.stringify(durableState()));}catch{}}
function commit(fn,description){
  const previous=durableState();
  fn();undo.push(previous);if(undo.length>60)undo.shift();redo=[];
  if(description){state.log.push(description);state.log=state.log.slice(-100);}
  save();render();
}
function restore(dir){
  stopSequence();tilt=null;clearMotion();
  const source=dir==='undo'?undo:redo,target=dir==='undo'?redo:undo;
  if(!source.length)return;target.push(clone(state));state=source.pop();save();render();
}
let timer;function toast(text){$('toast').textContent=text;$('toast').style.display='block';clearTimeout(timer);timer=setTimeout(()=>$('toast').style.display='none',2800);}
function vesselName(v){return (v.type==='flask'?'锥形瓶':v.type==='tube'?'试管':'烧杯')+' '+String(state.vessels.indexOf(v)+1).padStart(2,'0');}
function select(id){if(state.selected===id)return;state.selected=id;save();drawVessels();drawInspector();drawControls();}
function addReagent(id,target=state.selected,mode='pour'){
  const r=byReagent[id],v=state.vessels.find(v=>v.id===target);if(!r||!v)return;
  if(sequence||tilt||motions.has(v.id)||!resultFor(v)){toast('请先完成当前容器的计算或动画。');return;}
  const ml=Number($('amount').value),m=r.id==='water'?0:Number($('molarity').value);
  if(!Number.isFinite(ml)||ml<.01||ml>250||!Number.isFinite(m)||(r.id!=='water'&&(m<.000001||m>.5))){toast('请输入有效体积和 0.000001–0.5 mol/L 浓度。');return;}
  if(vol(v)+ml>cap(v)+1e-8){toast('已超过容器容量。');return;}
  if(v.doses.length>=300){toast('该容器已达到 300 条添加记录。');return;}
  beginMotion(v,mode,r,vol(v)+ml);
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
function vesselSVG(v,r,visual=null){
  const id='clip-'+v.id, flask=v.type==='flask', tube=v.type==='tube';
  const shape=flask?'M52 13H76V50L111 122Q116 136 102 138H26Q12 136 17 122L52 50Z':tube?'M45 16H83L80 22V121Q80 139 64 139Q48 139 48 121V22Z':'M21 16H110L102 24V130Q102 139 94 139H35Q27 139 27 130V24Z';
  const shownVolume=visual?.volume??vol(v);
  const frac=clamp(shownVolume/cap(v));
  // Flask liquid level from a simple piecewise cross-sectional-area approximation.
  const y=flask?(frac<.7?138-78*Math.sqrt(frac/.7):60-42*(frac-.7)/.3):139-115*frac;

  const ss=visual?.solids??(r?.status==='ok'?r.solid:[]);
  const settled=ss.filter(s=>s.mol>1e-9&&shownVolume>0);
  const wave=visual?.wave||0,liquidColor=visual?.color||mixColor(r),angle=angleFor(v);
  const surface=angle?`M-100 ${y} H228`:`M14 ${y} Q38 ${y-wave} 64 ${y+wave*.45} T114 ${y}`;
  let sediment='',bubbles='',cloud='';
  settled.forEach((s,j)=>{
    const count=Math.min(42,Math.max(3,Math.round(Math.sqrt(s.mol/(Math.max(.001,shownVolume/1000)))*210)));
    const p=clamp(s.progress??1),growth=s.growth||0;
    // Newly formed particles appear in the liquid and settle. Dissolution fades
    // as the model-computed solid inventory decreases.
    const suspended=growth>1e-9?Math.sin(Math.PI*p):growth< -1e-9?Math.sin(Math.PI*p)*.32:0;
    if(suspended>.03)cloud+=`<rect x="16" y="${y}" width="98" height="${140-y}" fill="${s.color}" opacity="${(.18*suspended).toFixed(3)}"/>`;
    for(let i=0;i<count;i++){
      const x=tube?52+((i*29+j*37)%24):30+((i*29+j*37)%69);
      const floor=134-((i*17+j*11)%Math.max(4,Math.min(16,count/2+3)));
      const drift=(i*13%31)/30;
      const py=lerp(floor,y+5+(Math.max(0,128-y-5))*drift,suspended*(.55+(i%5)*.09));
      const alpha=growth>0?clamp(p*5):growth<0?clamp((1-p)*5):1;
      sediment+=`<circle cx="${(x+Math.sin(i+5*p)*suspended*4).toFixed(2)}" cy="${py.toFixed(2)}" r="${1.0+(i%3)*.5}" fill="${s.color}" stroke="#82918c" stroke-width=".28" opacity="${(.9*alpha).toFixed(3)}"/>`;
    }
  });
  if(visual?.gasDelta>1e-8&&frac>0){
    const p=visual.progress, count=Math.min(22,Math.max(4,Math.round(Math.sqrt(visual.gasDelta)*940)));
    for(let i=0;i<count;i++){
      const life=(p*2.3+i*.173)%1;
      const xx=(tube?53+(i*19%22):35+(i*19%60))+Math.sin(life*8+i)*2.5;
      const yy=lerp(135,Math.min(133,y+3),life);
      const alpha=Math.sin(Math.PI*life)*Math.sin(Math.PI*p)*.98;
      const rr=(1.8+(i%4)*.8)*(1+.35*life);
      bubbles+=`<circle cx="${xx.toFixed(2)}" cy="${yy.toFixed(2)}" r="${rr.toFixed(2)}" fill="#ffffff66" stroke="#659da9" stroke-width=".85" opacity="${alpha.toFixed(3)}"/>`;
    }
  }
  return `<svg viewBox="0 0 128 150" aria-hidden="true"><defs><clipPath id="${id}"><path d="${shape}"/></clipPath><clipPath id="liquid-${v.id}"><path d="${surface} V250H${angle?-100:14}Z"/></clipPath><linearGradient id="glass-${v.id}" x1="0" x2="1"><stop stop-color="#c9e5eb" stop-opacity=".55"/><stop offset=".35" stop-color="white" stop-opacity=".19"/><stop offset="1" stop-color="#acd0d6" stop-opacity=".5"/></linearGradient></defs><ellipse cx="64" cy="143" rx="${flask?51:tube?20:44}" ry="4.5" fill="#476f6b" opacity=".15"/><path d="${shape}" fill="url(#glass-${v.id})" stroke="#729a9f" stroke-width="1.7" stroke-linejoin="round"/><g clip-path="url(#${id})"><g transform="rotate(${-angle} 64 75)">${frac>0?`<path d="${surface} V250H${angle?-100:14}Z" fill="${liquidColor}" opacity="${(r?.status==='ok'||visual?.solids?.length)? .78 : .55}"/><path d="${surface}" fill="none" stroke="#7eafbc" stroke-width="1"/>`:''}<g clip-path="url(#liquid-${v.id})">${cloud}${sediment}${bubbles}</g></g><path d="${flask?'M55 25V51L25 123':tube?'M51 28V120':'M32 29V126'}" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="2.5" stroke-linecap="round"/></g><g stroke="#76999b" opacity=".8" stroke-width=".8">${Array.from({length:5},(_,i)=>{let yy=flask?128-i*14:127-i*20;let xx=flask?104-i*7:tube?79:101;return `<path d="M${xx-10-(i%2)*4} ${yy}H${xx-1}"/>`;}).join('')}</g><path d="${flask?'M48 13H80M50 17H78':tube?'M43 16H85':'M19 16H111'}" fill="none" stroke="#719ba2" stroke-width="2" stroke-linecap="round"/><text x="64" y="${flask?107:tube?111:93}" text-anchor="middle" font-size="8" fill="#456e72" opacity=".65">${cap(v)} mL</text></svg>`;
}
let vesselDrag=null, reagentDrag=null;
function drawVessels(){
  if(vesselDrag||reagentDrag?.moving)return;
  $('vessels').innerHTML=state.vessels.map(v=>{
    const r=resultFor(v)?.result;
    return `<div class="vessel ${v.id===state.selected?'selected':''}" tabindex="0" role="button" aria-label="${vesselName(v)}，${vol(v).toFixed(1)} mL" data-vessel="${v.id}" style="left:${v.x*100}%;top:${v.y*100}%">${vesselSVG(v,r,motionVisual(v,r))}<button class="tilt-handle" aria-label="拖动倾斜角度" ${tilt?.source===v.id?'':'hidden'}>↻</button><div class="vessel-label">${vesselName(v)}</div><div class="vessel-volume">${vol(v).toFixed(1)} / ${cap(v)} mL</div></div>`;
  }).join('');
  clampVessels();
  for(const el of $('vessels').children){
    if(angleFor(state.vessels.find(v=>v.id===el.dataset.vessel))){el.classList.add('tilting');el.querySelector('svg').style.transform=`rotate(${angleFor(state.vessels.find(v=>v.id===el.dataset.vessel))}deg)`;}
    if(tilt?.target===el.dataset.vessel)el.classList.add('alignment-target');
  }
  drawTools();showTilt();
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
  $('stats').innerHTML=stat('pH / '+(v.activity==='davies'?'活度':'浓度'),fmt(r?.pH))+stat('体积 / mL',fmt(vol(v),1))+stat('离子强度 / mol·L⁻¹',sci(r?.ionicStrength),true)+stat('固相种数',r?.status==='ok'?r.solid.length:'—')+(v.gas?stat('CO₂(g) / mmol',r?.status==='ok'?fmt((r.gas?.[0]?.mol||0)*1000,4):'—',true)+stat('CO₂ 分压 / bar',r?.status==='ok'?fmt(r.gas?.[0]?.partialPressure||0,5):'—',true):'');
  const status=$('status');status.className='status '+(!r?'busy':r.status==='failed'?'error':'');
  status.innerHTML='<i></i> '+(!r?'正在计算':r.status==='failed'?'计算失败':r.status==='empty'?'等待添加':'平衡已求解');
  if(!r||r.status!=='ok'){
    $('analysis').innerHTML=`<div class="empty-note">${!r?'求解器正在计算当前组成。':r.status==='failed'?'无法可靠求解，不显示虚构的物种。':'向选中容器加入试剂，查看平衡计算结果。'}</div>`;
  }else if(tab==='species'){
    $('analysis').innerHTML=row('<small>物种</small>','<small>浓度 mol/L</small>')+r.aqueous.filter(s=>s.c>1e-12).map(s=>row((s.color?`<i class="pill" style="background:${s.color}"></i>`:'')+esc(s.label),sci(s.c))).join('')+`<p>已隐藏浓度 ≤ 10⁻¹² mol/L 的物种。</p>`;
  }else if(tab==='phases'){
    $('analysis').innerHTML='<h4>平衡固相 / mol</h4>'+(r.solid.length?r.solid.map(s=>row(`<i class="pill" style="background:${s.color}"></i>${esc(s.label)}`,sci(s.mol))).join(''):'<p>模型未预测出稳定固相。</p>')+(v.gas?'<h4>虚拟气相 / mol</h4>'+((r.gas||[]).map(g=>row(esc(g.label),sci(g.mol))).join('')||'<p>无碳组分；未生成 CO₂ 气相。</p>')+'<p>固定 100 mL 气相；分压见上方数据。</p>':'')+'<h4>饱和指数 SI = log₁₀(Q/K)</h4>'+r.saturation.map(s=>row(esc(s.label)+(s.present?' · 存在':''),fmt(s.si,4))).join('')+'<p>SI ≈ 0 表示饱和；负值表示未饱和。不存在的稳定候选相应满足 SI ≤ 0。</p>';
  }else{
    let explanation='<h4>计算依据</h4><p>质量作用定律、分析组分守恒、电荷守恒和固相互补约束同时求解。当前输出是平衡分布，不是反应机理或时间序列。</p>';
    if(r.solid.length)explanation+='<h4>稳定固相</h4>'+r.solid.map(s=>{const p=solids.find(p=>p.id===s.id);return `<p>${esc(s.label)}：离子积达到 Ksp，log₁₀ Ksp = ${p.logKsp}；生成量 ${sci(s.mol)} mol。不同固相共享分析组分，联合计算。</p>`;}).join('');
    for(const s of r.aqueous.filter(s=>['HCO3','CO2aq','HAc','NH4','HSO4','AgNH32','CuNH34','AlOH','AlOH2','AlOH3aq','AlOH4','AlSO4','AlSO42','AlHSO4','CuOH','CuOH2aq','CuOH3','CuOH4','CuSO4aq'].includes(s.id)&&s.c>1e-7)){
      const model=species.find(m=>m.id===s.id);
      explanation+=`<p>${esc(s.label)}：按相应的酸碱或络合平衡计算；基准生成常数 log₁₀ β = ${model.logK}。</p>`;
    }
    if(v.gas)explanation+='<h4>气液平衡</h4><p>CO₂* ⇌ CO₂(g)，采用亨利定律 [CO₂*] ≈ 0.034 pCO₂，气相 n = pV/RT。气相和溶液共享总无机碳库存。</p>';
    if(v.activity==='davies')explanation+='<h4>Davies 活度近似</h4><p>平衡使用活度而非浓度。pH = −log₁₀ a(H⁺)；离子强度自洽迭代。</p>';
    explanation+=`<h4>数值校验</h4><p>电荷残差 ${sci(r.charge)} mol/L；最大归一化方程残差 ${sci(r.residual)}；迭代 ${r.iterations} 次。</p>`;
    $('analysis').innerHTML=explanation;
  }
  $('warnings').innerHTML=(r?.warnings?.length?r.warnings:['有限水溶液/CO₂ 平衡模型；非全化学反应模拟器。']).map(w=>'<div>· '+esc(w)+'</div>').join('');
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
  const busy=motions.has(v.id)||!resultFor(v)||!!sequence||!!tilt;
  $('transfer').disabled=state.vessels.length<2||!v.doses.length||busy||v.gas||!state.vessels.some(t=>t!==v&&!t.gas&&!motions.has(t.id));
  $('empty').disabled=!v.doses.length||!!sequence||!!tilt;$('remove').disabled=state.vessels.length<2||!!sequence||!!tilt;
  $('add-dose').disabled=busy;$('drop-dose').disabled=busy;
  $('stir').disabled=busy||!v.doses.length||!motionSpeed;
  $('activity').value=optionsFor(v).activity;$('gas-mode').value=v.gas?'yes':'no';
  $('activity').disabled=busy;$('gas-mode').disabled=busy;
  $('motion-speed').value=String(motionSpeed);
  $('add-beaker').disabled=state.vessels.length>=6||!!sequence||!!tilt;$('add-flask').disabled=$('add-beaker').disabled;$('add-tube').disabled=$('add-beaker').disabled;$('tilt-mode').disabled=!!sequence||!!tilt||motions.has(v.id)||!vol(v);
  $('experiment-caption').textContent=state.caption;
  $('log-count').textContent=state.log.length+' 条记录';
  drawToolPanel();showTilt();
  $('log').innerHTML=state.log.length?state.log.slice().reverse().map((l,i)=>`<div><time>${String(state.log.length-i).padStart(2,'0')}</time>${esc(l)}</div>`).join(''):'<div class="empty-note">尚无操作记录。</div>';
}
function render(){compute();drawVessels();drawControls();drawInspector();}
function addVessel(type){const n=state.vessels.length;if(n>=6)return;const x=[.34,.70,.16,.50,.84,.50][n],y=n<2?.65:.34;const v=makeV(type,x,y);commit(()=>{state.vessels.push(v);state.selected=v.id;},'添加'+(type==='flask'?'锥形瓶':type==='tube'?'试管':'烧杯'));}
function loadPreset(p){
  stopSequence();tilt=null;clearMotion();const v=makeV(p.gas?'flask':p.id==='amphoteric'?'tube':'beaker');v.gas=!!p.gas;
  v.doses=p.steps.map(([id,ml,m])=>({id,ml,m}));
  commit(()=>{state={vessels:[v],selected:v.id,tools:[],vented:0,log:[],caption:p.suggest};},'载入：'+p.title);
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
    d.v.x=x/b.width;d.v.y=y/b.height;d.el.style.left=x+'px';d.el.style.top=y+'px';placeTools();showTilt();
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
  const el=e.target.closest('[data-vessel]');if(!el||e.button!==0||tilt?.pouring||filterPour)return;
  if(e.target.closest('.tilt-handle')&&tilt){e.preventDefault();e.stopPropagation();tiltDrag={x:e.clientX,initial:tilt.angle};return;}
  if(sequence)return;
  e.preventDefault();const v=state.vessels.find(v=>v.id===el.dataset.vessel),r=el.getBoundingClientRect();
  vesselDrag={el,v,startX:e.clientX,startY:e.clientY,dx:e.clientX-(r.left+r.width/2),dy:e.clientY-(r.top+r.height/2),before:clone(state),moved:false};
  state.selected=v.id;document.querySelectorAll('.vessel').forEach(b=>b.classList.toggle('selected',b===el));drawControls();drawInspector();el.setPointerCapture?.(e.pointerId);
});
$('vessels').addEventListener('keydown',e=>{const el=e.target.closest('[data-vessel]');if(el&&['Enter',' '].includes(e.key)){e.preventDefault();select(el.dataset.vessel);}});
$('presets').innerHTML=presets.map(p=>`<button class="preset" data-preset="${p.id}"><b>${p.title}</b><small>${p.subtitle}</small></button>`).join('');
$('presets').addEventListener('click',e=>{const b=e.target.closest('[data-preset]');if(b)loadPreset(presets.find(p=>p.id===b.dataset.preset));});
$('add-dose').onclick=()=>addReagent(chosen);
$('drop-dose').onclick=()=>addReagent(chosen,state.selected,'drop');
$('stir').onclick=()=>{const v=selected();if(!motions.has(v.id)&&v.doses.length){beginMotion(v,'stir');drawControls();}};
$('motion-speed').onchange=()=>{motionSpeed=Number($('motion-speed').value);if(!motionSpeed){clearMotion();finishTiltIfReady();render();}else drawControls();};
$('activity').onchange=()=>{const v=selected(),value=$('activity').value;if(v.activity!==value){beginMotion(v,'equilibrate');commit(()=>{v.activity=value;},vesselName(v)+' · 活度模型：'+value);}};
$('gas-mode').onchange=()=>{const v=selected(),value=$('gas-mode').value==='yes';if(v.gas!==value){beginMotion(v,'equilibrate');commit(()=>{v.gas=value;if(!value)for(const t of state.tools)if(t.target===v.id&&t.kind==='gasline')t.target=null;},vesselName(v)+' · '+(value?'启用虚拟 CO₂ 气相':'封闭液相'));}};
$('add-beaker').onclick=()=>addVessel('beaker');$('add-flask').onclick=()=>addVessel('flask');$('add-tube').onclick=()=>addVessel('tube');
$('undo').onclick=()=>restore('undo');$('redo').onclick=()=>restore('redo');
$('empty').onclick=()=>{const v=selected();clearMotion();commit(()=>{v.doses=[];},'清空 '+vesselName(v));};
$('remove').onclick=()=>{const v=selected();clearMotion();if(state.vessels.length>1)commit(()=>{state.vessels=state.vessels.filter(x=>x!==v);for(const t of state.tools)if(t.target===v.id)t.target=null;state.selected=state.vessels[0].id;},'删除容器');};
$('reset').onclick=()=>{if(confirm('新建实验？可以使用撤销恢复。')){stopSequence();tilt=null;clearMotion();commit(()=>{state=initial();},'新建实验');}};
$('transfer').onclick=()=>{const source=selected();$('transfer-target').innerHTML=state.vessels.filter(v=>v.id!==source.id&&!v.gas&&!motions.has(v.id)&&resultFor(v)).map(v=>`<option value="${v.id}">${vesselName(v)}（剩余 ${fmt(cap(v)-vol(v),1)} mL）</option>`).join('');$('transfer-dialog').showModal();};
$('transfer-dialog').addEventListener('close',()=>{if($('transfer-dialog').returnValue!=='confirm')return;const v=selected(),t=state.vessels.find(v=>v.id===$('transfer-target').value);if(!t||v===t||v.gas||t.gas||motions.has(v.id)||motions.has(t.id))return;if(vol(v)+vol(t)>cap(t)||v.doses.length+t.doses.length>300){toast('目标容器容量或记录数量不足。');return;}beginMotion(t,'equilibrate',null,vol(t)+vol(v));beginMotion(v,'equilibrate',null,0);commit(()=>{t.doses.push(...v.doses);v.doses=[];state.selected=t.id;},'转移全部体系至 '+vesselName(t));});
$('export').onclick=()=>{const blob=new Blob([JSON.stringify({format:'openchemlab/0.3',state:durableState()},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='openchemlab-experiment.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('import').onclick=()=>$('file').click();
$('file').onchange=async()=>{const file=$('file').files[0];if(!file)return;try{if(file.size>1e6)throw Error('文件过大');const obj=JSON.parse(await file.text());if(!['openchemlab/0.1','openchemlab/0.2','openchemlab/0.3'].includes(obj.format))throw Error('不支持的文件版本');const next=validate(obj.state);stopSequence();tilt=null;clearMotion();commit(()=>{state=next;},'导入实验');toast('已导入实验');}catch(e){toast('导入失败：'+e.message);}finally{$('file').value='';}};
document.querySelector('.inspector-tabs').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b){tab=b.dataset.tab;drawInspector();}});
$('balance').onclick=()=>{try{$('balance-result').textContent=balance($('equation').value).equation;}catch(e){$('balance-result').textContent=e.message;}};
window.addEventListener('resize',clampVessels);

const TOOL_NAMES={dropper:'滴管',burette:'滴定管',stand:'铁架台',funnel:'过滤漏斗',gasline:'导气管'};
const TOOL_CAP={dropper:5,burette:50};
let activeTool=null,toolDrag=null,sequence=null,tilt=null,tiltDrag=null,shownTool=null,filterPour=null;
function toolOf(){return state.tools.find(t=>t.id===activeTool);}
function toolTarget(t){return state.vessels.find(v=>v.id===t?.target);}
function toolReady(v){return !!v&&!!resultFor(v)&&!motions.has(v.id);}
function instrumentSize(t){const mobile=$('bench').clientWidth<480;
  const sizes={dropper:[38,119],burette:[52,192],stand:[132,330],funnel:[72,77],gasline:[116,73]};
  const [w,h]=sizes[t.kind];return [w*(mobile ? .82 : 1),h*(mobile ? .82 : 1)];
}
function instrumentSVG(t){
  const [w,h]=instrumentSize(t), color=byReagent[t.reagent]?.color||'#a5d2dc';
  const frac=clamp((t.left||0)/(TOOL_CAP[t.kind]||1));
  let view,body;
  if(t.kind==='dropper'){
    view='0 0 38 119';body=`<path d="M9 24Q3 19 6 9Q9 1 19 1Q29 1 32 9Q35 19 29 24Z" fill="#567f75" stroke="#365d57" stroke-width="1.4"/><path d="M11 24H27L24 89L19 116L14 89Z" fill="#e6f4f2" stroke="#6c9d9f" stroke-width="1.5"/><path d="M15 ${88-55*frac}H23V89L19 110L15 89Z" fill="${color}" opacity="${frac>0 ? .85 : 0}"/><path d="M13 30L16 83" stroke="#fff" stroke-width="2" stroke-linecap="round"/><path d="M10 24H28" stroke="#456d67" stroke-width="2"/>`;
  }else if(t.kind==='burette'){
    view='0 0 52 192';body=`<defs><clipPath id="burette-${t.id}"><rect x="19" y="4" width="14" height="147" rx="4"/></clipPath></defs><rect x="19" y="4" width="14" height="147" rx="4" fill="#e9f5f4" stroke="#719c9e" stroke-width="1.4"/><rect x="20" y="${149-frac*143}" width="12" height="${frac*143}" fill="${color}" clip-path="url(#burette-${t.id})"/><path d="M22 8V145" stroke="#fff" stroke-width="1.7"/>${Array.from({length:26},(_,i)=>`<path d="M${i%5===0?24:28} ${9+i*5.45}H32" stroke="#5e8988" stroke-width=".8"/>`).join('')}<path d="M26 151V157M26 169V185L26 191" stroke="#709b9d" stroke-width="3.3" stroke-linecap="round"/><rect x="18" y="157" width="16" height="12" rx="4" fill="#dbeae3" stroke="#739d94"/><rect x="8" y="161" width="36" height="4.5" rx="2" fill="#4c8177"/><circle cx="26" cy="163" r="2.8" fill="#e8c57a"/><path d="M17 4H35" stroke="#729b9d" stroke-width="1.8" stroke-linecap="round"/>`;
  }else if(t.kind==='stand'){
    view='0 0 132 330';body=`<ellipse cx="41" cy="322" rx="37" ry="4" fill="#315e58" opacity=".15"/><path d="M12 307H69L79 320Q81 324 72 324H8Q1 324 3 320Z" fill="#607d78" stroke="#405f5b" stroke-width="1.5"/><path d="M19 307V7Q21 1 26 7V307" fill="#9cb3ad" stroke="#658680" stroke-width="1.5"/><path d="M22 11V304" stroke="#e3efea" stroke-width="1.5"/><rect x="16" y="59" width="15" height="14" rx="3" fill="#557b74"/><path d="M30 66H112" stroke="#749a91" stroke-width="6" stroke-linecap="round"/><path d="M111 60Q128 55 128 66Q128 77 111 72" fill="none" stroke="#597e76" stroke-width="2.5"/><circle cx="25" cy="66" r="3.2" fill="#d0b275"/>`;
  }else if(t.kind==='funnel'){
    view='0 0 72 77';const residue=t.residue||[];
    body=`<path d="M3 6H69L42 46V70L30 76V46Z" fill="#e5f3f3" fill-opacity=".82" stroke="#729e9f" stroke-width="1.5"/><path d="M9 10L36 45L63 10Z" fill="#f9f8eb" stroke="#c6c9b2" stroke-width="1.1"/><path d="M12 11L36 43L45 33" fill="none" stroke="#d8d8c6" stroke-width=".8"/>${residue.length?`<path d="M18 21L36 41L54 21Q36 18 18 21Z" fill="${solids.find(s=>s.id===residue[0].id)?.color||'#d5c79c'}" stroke="#9fa79b" stroke-width=".5"/>`:''}<path d="M3 6Q36 1 69 6Q36 12 3 6" fill="none" stroke="#729e9f" stroke-width="1.3"/>`;
  }else{
    view='0 0 116 73';body=`<path d="M18 69V30Q18 11 36 11H86Q102 11 102 27V45" fill="none" stroke="#709e9d" stroke-width="9" stroke-linecap="round"/><path d="M18 69V30Q18 11 36 11H86Q102 11 102 27V45" fill="none" stroke="#e1f3f1" stroke-width="6" stroke-linecap="round"/><path d="M18 69V30Q18 11 36 11H86Q102 11 102 27V45" fill="none" stroke="#ffffff" stroke-width="1.7"/><path d="M6 61H30L27 72H9Z" fill="#b9a77a" stroke="#927e55" stroke-width="1.2"/><path d="M95 45H109" stroke="#719d9b" stroke-width="2"/>`;
  }
  return `<svg width="${w}" height="${h}" viewBox="${view}" aria-hidden="true">${body}</svg>`;
}
function vesselGeometry(v){
  const el=$('vessels').querySelector(`[data-vessel="${v.id}"]`),svg=el?.querySelector('svg');
  if(!el||!svg)return null;
  const b=$('bench').getBoundingClientRect(), r=svg.getBoundingClientRect();
  // Unrotated vessel coordinates use the element's layout box.
  const cx=r.left+r.width/2-b.left,cy=r.top+r.height/2-b.top;
  const scale=svg.clientWidth/128;
  return {cx,cy,rim:cy+(v.type==='flask'?13-75:16-75)*scale,scale,el,b};
}
function toolPosition(t){
  const b=$('bench'),[w,h]=instrumentSize(t),v=toolTarget(t),g=v&&vesselGeometry(v);
  if(g){
    if(t.kind==='stand')return {x:clamp(g.cx-w*(120/132-.5),w/2+2,b.clientWidth-w/2-2),y:clamp(g.cy+74,h+4,b.clientHeight-22)};
    const offset=t.kind==='gasline'?w*(.5-18/116):0;
    return {x:clamp(g.cx+offset,w/2+1,b.clientWidth-w/2-1),y:clamp(g.rim-(TOOL_CAP[t.kind]?11:3),h+2,b.clientHeight-20)};
  }
  return {x:clamp(t.x*b.clientWidth,w/2+3,b.clientWidth-w/2-3),y:clamp(t.y*b.clientHeight,h+4,b.clientHeight-20)};
}
function drawTools(){
  if(toolDrag)return;
  $('instruments').innerHTML=state.tools.map(t=>{
    const {x,y}=toolPosition(t),[w,h]=instrumentSize(t);
    return `<div class="instrument ${t.id===activeTool?'active':''} ${t.target?'attached':''}" tabindex="0" role="button" aria-label="${TOOL_NAMES[t.kind]}" data-tool="${t.id}" data-kind="${t.kind}" style="left:${x}px;top:${y}px;width:${w+4}px;height:${h+4}px">${instrumentSVG(t)}<span class="instrument-caption">${TOOL_NAMES[t.kind]}</span></div>`;
  }).join('');
}
function placeTools(){
  for(const el of $('instruments').children){const t=state.tools.find(t=>t.id===el.dataset.tool);if(!t||toolDrag?.id===t.id)continue;const p=toolPosition(t);el.style.left=p.x+'px';el.style.top=p.y+'px';}
}
function syncTools(){state.tools=state.tools||[];if(!state.tools.some(t=>t.id===activeTool))activeTool=state.tools[0]?.id||null;}
function setTool(id){if(sequence||tilt)return;activeTool=id;drawTools();drawToolPanel(true);}
function newTool(kind){
  if(!Object.hasOwn(TOOL_NAMES,kind)||state.tools.length>=8){toast('最多添加 8 件独立仪器。');return;}
  if(tilt||sequence){toast('请先结束当前连续操作。');return;}
  const i=state.tools.length,t={id:makeId(),kind,x:.18+(i%4)*.21,y:i<4?.42:.62,target:null,reagent:chosen,m:byReagent[chosen].stock,left:0,used:0,residue:[]};
  commit(()=>{state.tools.push(t);activeTool=t.id;},'添加 '+TOOL_NAMES[kind]);
  drawToolPanel(true);
}
function attachTool(t,id){
  if(sequence){toast('请先停止连续滴加。');return;}
  const v=state.vessels.find(v=>v.id===id);
  if(v&&t.kind==='gasline'&&!v.gas){toast('先将目标容器切换为虚拟 CO₂ 气相。');return;}
  if(v&&t.kind!=='stand'&&state.tools.some(q=>q!==t&&q.target===v.id&&q.kind!=='stand')){toast('一个容器口暂只允许连接一件操作仪器。');return;}
  if(v&&t.kind==='stand'&&state.tools.some(q=>q!==t&&q.target===v.id&&q.kind==='stand')){toast('该容器已连接铁架台。');return;}
  commit(()=>{t.target=v?.id||null;if(v){
    const b=$('bench'),[w,h]=instrumentSize(t);
    const g=vesselGeometry(v);
    // Make room above the vessel, respecting the bottom of the workbench.
    if(t.kind!=='stand'&&g&&g.rim<h+18)v.y=clamp(v.y+(h+18-g.rim)/b.clientHeight,.36,.79);
    if(t.kind==='stand'&&g&&g.cx<w-10)v.x=clamp((w+8)/b.clientWidth,.16,.8);
    if(t.kind==='gasline'&&g&&g.cx+w*.84>b.clientWidth)v.x=clamp(v.x-(g.cx+w*.84-b.clientWidth+5)/b.clientWidth,.16,.8);
    state.selected=v.id;
  }},v?`${TOOL_NAMES[t.kind]} → ${vesselName(v)}`:'断开 '+TOOL_NAMES[t.kind]);
}
function fillTool(){
  const t=toolOf();if(!t||!TOOL_CAP[t.kind]||sequence)return;
  const id=$('tool-reagent').value,ml=Number($('tool-fill-volume').value),m=id==='water'?0:Number($('tool-m').value);
  if(!Object.hasOwn(byReagent,id)||!Number.isFinite(ml)||ml<.01||ml>TOOL_CAP[t.kind]+1e-8||!Number.isFinite(m)||(id!=='water'&&(m<1e-6||m>.5))){toast('装液体积或浓度超出范围。');return;}
  if(t.left>1e-9){toast('请先滴完或移除当前仪器内的剩余储备液。');return;}
  commit(()=>{t.reagent=id;t.m=m;t.left=ml;t.used=0;},`${TOOL_NAMES[t.kind]} 装入 ${ml} mL ${byReagent[id].label}`);
}
function deliverStep(t,ml){
  const v=toolTarget(t);
  if(!TOOL_CAP[t?.kind]||!toolReady(v)||!Number.isFinite(ml)||ml<.01||ml>5||ml>t.left+1e-8||vol(v)+ml>cap(v)+1e-8||v.doses.length>=300)return false;
  beginMotion(v,'instrument',byReagent[t.reagent],vol(v)+ml);
  commit(()=>{v.doses.push({id:t.reagent,ml,m:t.m});t.left=Math.max(0,t.left-ml);t.used+=ml;state.selected=v.id;},`${TOOL_NAMES[t.kind]} → ${vesselName(v)}：${ml} mL ${byReagent[t.reagent].label}`);
  return true;
}
function stopSequence(){if(sequence){clearTimeout(sequence.timer);sequence=null;drawControls();}}
function startSequence(){
  const t=toolOf(),ml=Number($('tool-step').value),n=Number($('tool-count').value);
  if(!t||!Number.isInteger(n)||n<1||n>100||!Number.isFinite(ml)||ml<.01||ml>5){toast('每步 0.01–5 mL，连续 1–100 步。');return;}
  if(sequence)return;
  sequence={id:t.id,ml,remaining:n,timer:null};drawControls();
  function next(){
    const a=sequence;if(!a)return;
    const tool=state.tools.find(t=>t.id===a.id),v=toolTarget(tool);
    if(!tool||!v||a.remaining<=0||resultFor(v)?.result?.status==='failed'){stopSequence();return;}
    if(!toolReady(v)){a.timer=setTimeout(next,110);return;}
    if(!deliverStep(tool,a.ml)){stopSequence();toast('滴加结束：仪器余量、容器容量或剂量限制。');return;}
    a.remaining--;a.timer=setTimeout(next,140);
  }
  next();
}
function fillSelect(el,items,value){
  const html=items.map(([v,label])=>`<option value="${esc(v)}">${esc(label)}</option>`).join('');
  if(el.innerHTML!==html)el.innerHTML=html;
  if(el.value!==value&&items.some(x=>x[0]===value))el.value=value;
}
function drawToolPanel(reset=false){
  syncTools();const t=toolOf();
  reset=reset||shownTool!==t?.id;shownTool=t?.id||null;
  $('tool-config').hidden=!t;
  if(!t)return;
  const v=toolTarget(t), busy=!!sequence||!!tilt||(v&&!toolReady(v));
  $('tool-name').textContent=TOOL_NAMES[t.kind];
  fillSelect($('tool-target'),[['','未连接'],...state.vessels.map(v=>[v.id,vesselName(v)])],t.target||'');
  $('tool-target').disabled=!!sequence||!!tilt;
  $('detach-tool').disabled=!t.target||!!sequence||!!tilt;
  $('remove-tool').disabled=!!sequence||!!tilt;
  $('liquid-tool').hidden=!TOOL_CAP[t.kind];$('filter-tool').hidden=t.kind!=='funnel';$('gas-tool').hidden=t.kind!=='gasline';
  if(TOOL_CAP[t.kind]){
    if(reset||!$('tool-reagent').options.length){
      fillSelect($('tool-reagent'),reagents.map(r=>[r.id,r.name+' · '+r.label]),t.reagent);
      $('tool-m').value=t.m||byReagent[t.reagent].stock;$('tool-fill-volume').value=TOOL_CAP[t.kind];
      $('tool-step').value=t.kind==='dropper'?'.05':'.2';
    }
    $('tool-fill-volume').max=TOOL_CAP[t.kind];$('tool-left').textContent=t.left.toFixed(3)+' mL';$('tool-used').textContent=t.used.toFixed(3)+' mL';
    $('tool-fill-bar').style.width=100*t.left/TOOL_CAP[t.kind]+'%';
    $('fill-tool').disabled=!!sequence||!!tilt||t.left>1e-9;
    $('tool-reagent').disabled=!!sequence||t.left>1e-9;$('tool-m').disabled=!!sequence||t.left>1e-9||$('tool-reagent').value==='water';
    $('tool-fill-volume').disabled=!!sequence||t.left>1e-9;
    $('tool-step').disabled=!!sequence;$('tool-count').disabled=!!sequence;
    $('one-drop').disabled=!!busy||!v||t.left<.01;
    $('auto-drop').disabled=!!busy||!v||t.left<.01;
    $('stop-drop').disabled=!sequence;
    $('auto-drop').textContent=sequence&&sequence.id===t.id?`剩余 ${sequence.remaining} 步`:'连续滴加';
    $('tool-help').textContent='装液来自外部储备液；每步真实扣减仪器库存，并独立求解新的平衡。未模拟滴间反应动力学。';
  }else if(t.kind==='funnel'){
    const choices=state.vessels.filter(q=>q!==v&&!q.gas&&vol(q)>0);
    fillSelect($('filter-source'),[['','选择来源'],...choices.map(q=>[q.id,vesselName(q)])],$('filter-source').value);
    const source=state.vessels.find(q=>q.id===$('filter-source').value);
    $('do-filter').disabled=!!busy||!v||v.gas||!source||!toolReady(source)||resultFor(source)?.result?.status!=='ok';
    $('filter-residue').textContent=t.residue.length?'滤纸累计截留：'+t.residue.map(p=>`${solids.find(s=>s.id===p.id)?.label||p.id} ${(p.mol*1000).toPrecision(3)} mmol`).join('；'):'滤纸尚无截留固体。';
    $('tool-help').textContent='将漏斗连接到接收容器；理想完全过滤，保留全部液相，截留求解出的固相。暂不模拟吸附、湿滤饼及洗涤。';
  }else if(t.kind==='gasline'){
    const r=v&&resultFor(v)?.result;
    $('do-vent').disabled=!!busy||!v?.gas||r?.status!=='ok'||!(r.gas?.[0]?.mol>1e-13);
    $('gas-readout').textContent=`累计排出 CO₂：${((state.vented||0)*1000).toPrecision(4)} mmol（全实验）`;
    $('tool-help').textContent='导气管连接虚拟气相；按比例排出当前 CO₂ 气相并重新求平衡。非连续传质或真实密闭气路。';
  }else $('tool-help').textContent='拖动铁架台，可连接容器形成支架示意；滴定管与其支架独立添加。夹持为视觉定位，不模拟机械受力。';
}
function filterAction(){
  const t=toolOf(),dst=toolTarget(t),src=state.vessels.find(v=>v.id===$('filter-source').value);
  if(t?.kind!=='funnel'||!toolReady(dst)||!toolReady(src)||src===dst||src.gas||dst.gas||!vol(src)||vol(src)+vol(dst)>cap(dst)+1e-8||dst.doses.length>=300){toast('请选择无气相、已求解且容量足够的两个容器。');return;}
  try{
    const f=filterMixture(src.doses,resultFor(src).result);
    if(motionSpeed)prepareFilterVisual(src,dst,t);
    beginMotion(dst,'filter',null,vol(dst)+vol(src));beginMotion(src,'filter-source',null,0);
    commit(()=>{
      dst.doses.push(...f.filtrate);src.doses=[];
      for(const p of f.residue){const old=t.residue.find(s=>s.id===p.id);if(old)old.mol+=p.mol;else t.residue.push(p);}
      state.selected=dst.id;
    },`${vesselName(src)} → 漏斗 → ${vesselName(dst)}；固相保留于滤纸`);
  }catch(e){toast(e.message);}
}
function ventAction(){
  const t=toolOf(),v=toolTarget(t);
  if(t?.kind!=='gasline'||!toolReady(v)||!v.gas)return;
  try{const q=ventMixture(v.doses,resultFor(v).result,Number($('vent-fraction').value));
    beginMotion(v,'vent',null,vol(v));commit(()=>{v.doses=q.remaining;state.vented=(state.vented||0)+q.released;},`排出 CO₂ ${(q.released*1000).toPrecision(4)} mmol`);
  }catch(e){toast(e.message);}
}


function angleFor(v){if(!v)return 0;if(tilt?.source===v.id)return tilt.angle*tilt.side;if(filterPour?.source===v.id)return filterPour.angle*filterPour.side;return 0;}
function abortFilterVisual(){
  if(!filterPour)return;
  const src=state.vessels.find(v=>v.id===filterPour.source);
  if(src){src.x=filterPour.original.x;src.y=filterPour.original.y;}
  filterPour=null;
}
function finishFilterVisual(){
  if(filterPour&&!motions.has(filterPour.source)&&!motions.has(filterPour.target)){abortFilterVisual();save();drawVessels();}
}
function prepareFilterVisual(src,dst,t){
  const b=$('bench'),g=vesselGeometry(dst),a=vesselGeometry(src),pos=toolPosition(t),[w,h]=instrumentSize(t);
  if(!g||!a)return;
  const side=g.cx>b.clientWidth*.52?1:-1,angle=75,rad=angle*side*Math.PI/180;
  const dx=(src.type==='beaker'?45:src.type==='flask'?12:18)*side*a.scale,dy=(src.type==='flask'?-62:-59)*a.scale;
  const ox=dx*Math.cos(rad)-dy*Math.sin(rad),oy=dx*Math.sin(rad)+dy*Math.cos(rad);
  filterPour={source:src.id,target:dst.id,angle,side,original:{x:src.x,y:src.y}};
  src.x=clamp((pos.x-ox-side*5)/b.clientWidth,.05,.95);
  src.y=clamp((pos.y-h-15-oy+(a.el.offsetTop-a.cy))/b.clientHeight,.06,.9);
  drawVessels();
  const mouth=sourceMouth(src,angle,side),top=pos.y-h+8;
  if(!mouth||Math.abs(mouth.x-pos.x)>35||top-mouth.y<0||top-mouth.y>70){abortFilterVisual();drawVessels();}
}
function tiltDirection(){return tilt?.side||1;}
function tiltSource(){return state.vessels.find(v=>v.id===tilt?.source);}
function tiltDestination(){return state.vessels.find(v=>v.id===tilt?.target);}
function sourceMouth(src,angle,side){
  const g=vesselGeometry(src);if(!g)return null;
  const dx=(src.type==='beaker'?45:src.type==='flask'?12:18)*side*g.scale,dy=(src.type==='flask'?-62:-59)*g.scale;
  const rad=angle*side*Math.PI/180;
  return {x:g.cx+dx*Math.cos(rad)-dy*Math.sin(rad),y:g.cy+dx*Math.sin(rad)+dy*Math.cos(rad)};
}
function tiltStatus(){
  const src=tiltSource(),dst=tiltDestination();
  if(!src||!dst)return false;
  const a=sourceMouth(src,tilt.angle,tilt.side),b=vesselGeometry(dst);
  return !!a&&!!b&&tilt.angle>=55&&Math.abs(a.x-b.cx)<32&&b.rim-a.y>=0&&b.rim-a.y<=65;
}
function showTilt(){
  $('tilt-panel').hidden=!tilt;if(!tilt)return;
  const src=tiltSource();if(!src){tilt=null;$('tilt-panel').hidden=true;return;}
  const choices=state.vessels.filter(v=>v!==src&&!v.gas&&!state.tools.some(t=>t.target===v.id&&t.kind!=='stand'));
  fillSelect($('tilt-target'),[['','选择接收容器'],...choices.map(v=>[v.id,vesselName(v)])],tilt.target||'');
  $('tilt-angle').value=tilt.angle;$('tilt-value').textContent=tilt.angle+'°';
  $('tilt-angle').disabled=!!tilt.pouring;$('tilt-target').disabled=!!tilt.pouring;$('align-pour').disabled=!tiltDestination()||!!tilt.pouring;
  $('manual-pour').disabled=!!tilt.pouring||!tiltStatus()||!toolReady(src)||!toolReady(tiltDestination());
  $('cancel-tilt').disabled=!!tilt.pouring;
  $('tilt-volume').disabled=!!tilt.pouring;
  $('tilt-hint').textContent=tilt.pouring?'转移中 · 液流连接实际瓶口（示意）':tiltStatus()?'瓶口已对准。选择转移体积并点击倾倒。':'手动调整倾斜角度 ≥ 55°，移动容器或点击“对准瓶口”。';
}
function startTilt(){
  if(tilt){endTilt();return;}
  const src=selected();
  if(sequence||!toolReady(src)||src.gas||!vol(src)||resultFor(src)?.result?.status!=='ok'||state.tools.some(t=>t.target===src.id)){toast('倾倒要求已求解的无气相源容器，且仪器已断开。');return;}
  const dst=state.vessels.find(v=>v!==src&&!v.gas&&!state.tools.some(t=>t.target===v.id&&t.kind!=='stand'));
  if(!dst){toast('请先添加一个接收容器并断开其瓶口仪器。');return;}
  tilt={source:src.id,target:dst.id,angle:0,side:src.x<=dst.x?1:-1,original:{x:src.x,y:src.y},pouring:false};
  $('tilt-volume').value=Math.min(5,vol(src),Math.max(.01,cap(dst)-vol(dst)));
  drawVessels();drawControls();
}
function endTilt(){
  if(!tilt)return;
  const src=tiltSource();
  if(src&&tilt.original&&!tilt.pouring){src.x=tilt.original.x;src.y=tilt.original.y;}
  tilt=null;tiltDrag=null;save();drawVessels();drawControls();
}
function setTiltAngle(value){if(!tilt||tilt.pouring)return;tilt.angle=Math.round(clamp(Number(value),0,105));drawVessels();showTilt();}
function alignPour(){
  const src=tiltSource(),dst=tiltDestination();if(!src||!dst||tilt.pouring)return;
  const b=$('bench'),g=vesselGeometry(dst),s=vesselGeometry(src);if(!g||!s)return;
  tilt.angle=Math.max(70,tilt.angle);
  tilt.side=g.cx>b.clientWidth*.52?1:-1;
  const rad=tilt.angle*tilt.side*Math.PI/180;
  const dx=(src.type==='beaker'?45:src.type==='flask'?12:18)*tilt.side*s.scale,dy=(src.type==='flask'?-62:-59)*s.scale;
  const ox=dx*Math.cos(rad)-dy*Math.sin(rad),oy=dx*Math.sin(rad)+dy*Math.cos(rad);
  const targetX=g.cx-ox-tilt.side*4;
  const targetY=g.rim-22-oy;
  // y maps from original SVG centre to CSS vessel centre.
  src.x=clamp(targetX/b.clientWidth,.05,.95);src.y=clamp((targetY+(s.el.offsetTop-s.cy))/b.clientHeight,.08,.88);
  drawVessels();showTilt();
  if(!tiltStatus())toast('空间不足：请先把接收容器移动到工作台下方，再对准。');
}
function manualPour(){
  const src=tiltSource(),dst=tiltDestination(),ml=Number($('tilt-volume').value);
  if(!tiltStatus()||!toolReady(src)||!toolReady(dst)||tilt.pouring||!Number.isFinite(ml)||ml<.01||ml>vol(src)+1e-8||vol(dst)+ml>cap(dst)+1e-8||dst.doses.length>=300){toast('请检查瓶口对准、液体余量及接收容量。');return;}
  try{
    const part=splitMixture(src.doses,ml);
    tilt.pouring=true;
    beginMotion(src,'manual',null,vol(src)-ml);beginMotion(dst,'equilibrate',null,vol(dst)+ml);
    commit(()=>{src.doses=part.remaining;dst.doses.push(...part.moved);state.selected=dst.id;},`${vesselName(src)} 手动倾倒 ${ml} mL → ${vesselName(dst)}`);
    if(!motionSpeed){tilt.pouring=false;endTilt();}
  }catch(e){tilt.pouring=false;toast(e.message);}
}
function finishTiltIfReady(){
  if(tilt?.pouring&&!motions.has(tilt.source)&&!motions.has(tilt.target)){
    tilt.pouring=false;endTilt();
  }
}
function paintManual(ctx,b,v,visual){
  if(!tilt?.pouring||tilt.source!==v.id||visual.pour>=1)return;
  const src=tiltSource(),dst=tiltDestination(),a=sourceMouth(src,tilt.angle,tilt.side),g=vesselGeometry(dst);
  if(!a||!g)return;
  const fade=clamp(visual.pour*5)*clamp((1-visual.pour)*6);
  ctx.save();ctx.lineWidth=4.5*fade;ctx.lineCap='round';ctx.strokeStyle='#78b7ca';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.quadraticCurveTo(a.x+tilt.side*3,g.rim-7,g.cx,g.rim+4);ctx.stroke();ctx.lineWidth=1.1*fade;ctx.strokeStyle='#edfaff';ctx.stroke();ctx.restore();
}
function paintInstrumentFlow(ctx,b,v,a,visual){
  if(!['instrument','filter','vent'].includes(a.type)||visual.pour>=1)return;
  const g=vesselGeometry(v);if(!g)return;
  const t=state.tools.find(t=>t.target===v.id&&t.kind===(a.type==='filter'?'funnel':a.type==='vent'?'gasline':(state.tools.find(q=>q.target===v.id&&TOOL_CAP[q.kind])?.kind||'')));
  if(!t)return;
  const pos=toolPosition(t),p=visual.pour;
  ctx.save();ctx.lineCap='round';
  if(a.type==='vent'){
    const [w,h]=instrumentSize(t),x=pos.x+w*(102/116-.5),y=pos.y-h*(1-45/73);
    for(let i=0;i<6;i++){const k=(p*2+i/6)%1;ctx.globalAlpha=Math.sin(Math.PI*k)*Math.sin(Math.PI*p)*.65;ctx.strokeStyle='#6eaaa9';ctx.lineWidth=1.2;ctx.beginPath();ctx.arc(x+Math.sin(k*5+i)*4,y+4+k*34,2+3*k,0,Math.PI*2);ctx.stroke();}
  }else if(a.type==='filter'){
    const [w,h]=instrumentSize(t);
    const xx=pos.x,top=pos.y-h+8;
    // Feed line through the paper funnel; the outgoing clear filtrate meets the mouth.
    ctx.strokeStyle='#80bcca';ctx.lineWidth=3.7*Math.sin(Math.PI*p);ctx.beginPath();
    const from=filterPour&&filterPour.target===v.id?state.vessels.find(q=>q.id===filterPour.source):null;
    const mouth=from&&sourceMouth(from,filterPour.angle,filterPour.side);
    if(mouth){ctx.moveTo(mouth.x,mouth.y);ctx.quadraticCurveTo(mouth.x,top-5,xx,top+5);}else ctx.moveTo(xx,top+5);ctx.lineTo(xx,pos.y-2);ctx.quadraticCurveTo(xx,g.rim-1,g.cx,g.rim+5);ctx.stroke();
  }else{
    const phase=(p*2)%1,yy=lerp(pos.y-1,g.rim+7,phase);
    ctx.fillStyle='#79b7ca';ctx.globalAlpha=Math.sin(Math.PI*p)*.98;ctx.beginPath();ctx.ellipse(g.cx,yy,2.5,4,0,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
}

$('tool-palette').addEventListener('click',e=>{const b=e.target.closest('[data-new-tool]');if(b)newTool(b.dataset.newTool);});
$('tool-target').onchange=()=>{const t=toolOf();if(t)attachTool(t,$('tool-target').value);drawToolPanel();};
$('detach-tool').onclick=()=>{const t=toolOf();if(t)attachTool(t,'');};
$('remove-tool').onclick=()=>{const t=toolOf();if(!t)return;if((t.left>0||t.residue.length)&&!confirm('移除仪器将丢弃其中的储备液或滤纸固体，是否继续？'))return;commit(()=>{state.tools=state.tools.filter(q=>q!==t);syncTools();},'移除 '+TOOL_NAMES[t.kind]);drawToolPanel(true);};
$('fill-tool').onclick=fillTool;
$('tool-reagent').onchange=()=>{$('tool-m').value=byReagent[$('tool-reagent').value].stock;drawToolPanel();};
$('one-drop').onclick=()=>{if(!deliverStep(toolOf(),Number($('tool-step').value)))toast('请检查仪器余量、连接、目标容量或滴加量。');};
$('auto-drop').onclick=startSequence;$('stop-drop').onclick=stopSequence;
$('filter-source').onchange=()=>drawToolPanel();$('do-filter').onclick=filterAction;$('do-vent').onclick=ventAction;
$('tilt-mode').onclick=startTilt;$('cancel-tilt').onclick=endTilt;$('tilt-angle').oninput=()=>setTiltAngle($('tilt-angle').value);
$('tilt-target').onchange=()=>{if(tilt){tilt.target=$('tilt-target').value;const src=tiltSource(),dst=tiltDestination();tilt.side=src&&dst&&src.x>dst.x?-1:1;drawVessels();showTilt();}};
$('align-pour').onclick=alignPour;$('manual-pour').onclick=manualPour;
$('instruments').addEventListener('pointerdown',e=>{
  const el=e.target.closest('[data-tool]');if(!el||e.button!==0)return;
  if(sequence||tilt||filterPour)return;
  e.preventDefault();e.stopPropagation();const t=state.tools.find(t=>t.id===el.dataset.tool);if(!t)return;
  activeTool=t.id;const b=$('bench').getBoundingClientRect();
  toolDrag={id:t.id,el,before:clone(state),sx:e.clientX,sy:e.clientY,dx:e.clientX-b.left-el.offsetLeft,dy:e.clientY-b.top-el.offsetTop,moved:false};
  drawToolPanel(true);document.querySelectorAll('.instrument').forEach(q=>q.classList.toggle('active',q===el));el.setPointerCapture?.(e.pointerId);
});
$('instruments').addEventListener('keydown',e=>{const el=e.target.closest('[data-tool]');if(el&&['Enter',' '].includes(e.key)){e.preventDefault();setTool(el.dataset.tool);}});
window.addEventListener('pointermove',e=>{
  if(tiltDrag&&tilt){setTiltAngle(tiltDrag.initial+(e.clientX-tiltDrag.x)*.65*tilt.side);return;}
  if(!toolDrag)return;
  const d=toolDrag,b=$('bench').getBoundingClientRect(),t=state.tools.find(t=>t.id===d.id);
  if(!t)return;if(Math.hypot(e.clientX-d.sx,e.clientY-d.sy)>5)d.moved=true;
  if(!d.moved)return;
  const [w,h]=instrumentSize(t),x=clamp(e.clientX-b.left-d.dx,w/2+3,b.width-w/2-3),y=clamp(e.clientY-b.top-d.dy,h+4,b.height-20);
  d.el.style.left=x+'px';d.el.style.top=y+'px';
  const dst=closestMouth(x,y,t);
  document.querySelectorAll('.vessel').forEach(q=>q.classList.toggle('drop',q.dataset.vessel===dst?.id));
});
function closestMouth(x,y,t){
  const [w,h]=instrumentSize(t);const tipX=x-(t.kind==='gasline'?w*(.5-18/116):0);
  let best=null,dist=Infinity;
  for(const v of state.vessels){const g=vesselGeometry(v);if(!g)continue;const d=Math.hypot(tipX-g.cx,y-(t.kind==='stand'?g.cy+74:g.rim));if(d<dist&&d<65){dist=d;best=v;}}
  return best;
}
window.addEventListener('pointerup',()=>{
  if(tiltDrag){tiltDrag=null;showTilt();}
  if(!toolDrag)return;const d=toolDrag;toolDrag=null;
  const t=state.tools.find(t=>t.id===d.id);
  document.querySelectorAll('.vessel').forEach(q=>q.classList.remove('drop'));
  if(!t)return;
  if(d.moved){
    const b=$('bench'),x=d.el.offsetLeft,y=d.el.offsetTop,dst=closestMouth(x,y,t);
    // Commit the free position, then optionally snap to a compatible mouth.
    commit(()=>{t.x=clamp(x/b.clientWidth);t.y=clamp(y/b.clientHeight);t.target=null;},'移动 '+TOOL_NAMES[t.kind]);
    if(dst)attachTool(t,dst.id);
  }else{drawTools();drawToolPanel(true);}
});
window.addEventListener('pointercancel',()=>{if(toolDrag){toolDrag=null;drawTools();}tiltDrag=null;});
window.addEventListener('resize',()=>{clampVessels();placeTools();showTilt();});
syncTools();drawReagents();render();drawToolPanel(true);
