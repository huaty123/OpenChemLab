import {reagents,byReagent,presets,solids,species} from './chemistry/data.js';
import {solve} from './chemistry/equilibrium.js';
import {balance} from './chemistry/balance.js';
const $=id=>document.getElementById(id);
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone=x=>JSON.parse(JSON.stringify(x));
const storageKey='openchemlab-v02';
const makeId=()=>Math.random().toString(36).slice(2,10);
const vol=v=>v.doses.reduce((a,d)=>a+d.ml,0);
const cap=v=>v.type==='flask'?150:v.type==='tube'?50:250;
const makeV=(type='beaker',x=.34,y=.64)=>({id:makeId(),type,x,y,doses:[],activity:'davies',gas:false});
function initial(){let v=makeV();return {vessels:[v],selected:v.id,log:[],caption:'建立自己的水溶液体系。'};}
function validate(s){
  if(!s||!Array.isArray(s.vessels)||s.vessels.length<1||s.vessels.length>6)throw Error('容器数量必须为 1–6');
  const ids=new Set();
  for(const v of s.vessels){
    if(!v||!/^\w{1,20}$/.test(v.id)||ids.has(v.id)||!['beaker','flask','tube'].includes(v.type)||!Number.isFinite(v.x)||!Number.isFinite(v.y)||v.x<0||v.x>1||v.y<0||v.y>1||!Array.isArray(v.doses)||v.doses.length>300)throw Error('容器记录无效');
    ids.add(v.id);v.activity=v.activity==='davies'?'davies':'ideal';v.gas=v.gas===true;
    for(const d of v.doses)if(!byReagent[d.id]||!Number.isFinite(d.ml)||d.ml<.01||d.ml>250||!Number.isFinite(d.m)||d.m<0||d.m>.5)throw Error('试剂记录无效');
    if(vol(v)>cap(v)+1e-8)throw Error('超出容器容量');
  }
  if(!ids.has(s.selected))s.selected=s.vessels[0].id;
  s.log=Array.isArray(s.log)?s.log.filter(x=>typeof x==='string').slice(-100).map(x=>x.slice(0,200)):[];
  s.caption=typeof s.caption==='string'?s.caption.slice(0,200):'自定义实验';
  return s;
}
let state=initial();try{const old=localStorage.getItem(storageKey)||localStorage.getItem('openchemlab-v01');if(old)state=validate(JSON.parse(old));}catch{}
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
    pourMs:type==='drop'?1900:type==='pour'?1250:type==='stir'?1700:0,chemMs:2200,ready:null});
  if(!motionFrame)motionFrame=requestAnimationFrame(tickMotion);
}
function clearMotion(){motions.clear();if(motionFrame)cancelAnimationFrame(motionFrame);motionFrame=0;clearEffects();}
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
  let phase=pour<1?(a.type==='drop'?'逐滴加入':'倾倒试剂'):!r?'平衡计算中':delta>1e-8?'CO₂ 气液转移 · 示意':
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
      if(svg)svg.outerHTML=vesselSVG(v,r,visual.finished?null:visual);
      const vv=el.querySelector('.vessel-volume');
      if(vv)vv.textContent=(visual.finished?vol(v):visual.volume).toFixed(1)+' / '+cap(v)+' mL';
      if(!visual.finished)paintMotion(ctx,b,v,el,a,visual);
    }
    if(visual.finished){motions.delete(id);finished=true;}else if(id===state.selected||!label)label=visual.phase;
  }
  $('motion-label').textContent=label;$('motion-label').classList.toggle('visible',!!label);
  if(finished)drawControls();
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
function save(){try{localStorage.setItem(storageKey,JSON.stringify(state));}catch{}}
function commit(fn,description){
  const previous=clone(state);
  fn();undo.push(previous);if(undo.length>60)undo.shift();redo=[];
  if(description){state.log.push(description);state.log=state.log.slice(-100);}
  save();render();
}
function restore(dir){
  clearMotion();
  const source=dir==='undo'?undo:redo,target=dir==='undo'?redo:undo;
  if(!source.length)return;target.push(clone(state));state=source.pop();save();render();
}
let timer;function toast(text){$('toast').textContent=text;$('toast').style.display='block';clearTimeout(timer);timer=setTimeout(()=>$('toast').style.display='none',2800);}
function vesselName(v){return (v.type==='flask'?'锥形瓶':v.type==='tube'?'试管':'烧杯')+' '+String(state.vessels.indexOf(v)+1).padStart(2,'0');}
function select(id){if(state.selected===id)return;state.selected=id;save();drawVessels();drawInspector();drawControls();}
function addReagent(id,target=state.selected,mode='pour'){
  const r=byReagent[id],v=state.vessels.find(v=>v.id===target);if(!r||!v)return;
  if(motions.has(v.id)||!resultFor(v)){toast('请先完成当前容器的计算或动画。');return;}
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
  const wave=visual?.wave||0,liquidColor=visual?.color||mixColor(r);
  const surface=`M14 ${y} Q38 ${y-wave} 64 ${y+wave*.45} T114 ${y}`;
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
  return `<svg viewBox="0 0 128 150" aria-hidden="true"><defs><clipPath id="${id}"><path d="${shape}"/></clipPath><clipPath id="liquid-${v.id}"><path d="${surface} V140H14Z"/></clipPath><linearGradient id="glass-${v.id}" x1="0" x2="1"><stop stop-color="#c9e5eb" stop-opacity=".55"/><stop offset=".35" stop-color="white" stop-opacity=".19"/><stop offset="1" stop-color="#acd0d6" stop-opacity=".5"/></linearGradient></defs><ellipse cx="64" cy="143" rx="${flask?51:tube?20:44}" ry="4.5" fill="#476f6b" opacity=".15"/><path d="${shape}" fill="url(#glass-${v.id})" stroke="#729a9f" stroke-width="1.7" stroke-linejoin="round"/><g clip-path="url(#${id})">${frac>0?`<path d="${surface} V140H14Z" fill="${liquidColor}" opacity="${(r?.status==='ok'||visual?.solids?.length)? .78 : .55}"/><path d="${surface}" fill="none" stroke="#7eafbc" stroke-width="1"/>`:''}<g clip-path="url(#liquid-${v.id})">${cloud}${sediment}${bubbles}</g><path d="${flask?'M55 25V51L25 123':tube?'M51 28V120':'M32 29V126'}" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="2.5" stroke-linecap="round"/></g><g stroke="#76999b" opacity=".8" stroke-width=".8">${Array.from({length:5},(_,i)=>{let yy=flask?128-i*14:127-i*20;let xx=flask?104-i*7:tube?79:101;return `<path d="M${xx-10-(i%2)*4} ${yy}H${xx-1}"/>`;}).join('')}</g><path d="${flask?'M48 13H80M50 17H78':tube?'M43 16H85':'M19 16H111'}" fill="none" stroke="#719ba2" stroke-width="2" stroke-linecap="round"/><text x="64" y="${flask?107:tube?111:93}" text-anchor="middle" font-size="8" fill="#456e72" opacity=".65">${cap(v)} mL</text></svg>`;
}
let vesselDrag=null, reagentDrag=null;
function drawVessels(){
  if(vesselDrag||reagentDrag?.moving)return;
  $('vessels').innerHTML=state.vessels.map(v=>{
    const r=resultFor(v)?.result;
    return `<div class="vessel ${v.id===state.selected?'selected':''}" tabindex="0" role="button" aria-label="${vesselName(v)}，${vol(v).toFixed(1)} mL" data-vessel="${v.id}" style="left:${v.x*100}%;top:${v.y*100}%">${vesselSVG(v,r,motionVisual(v,r))}<div class="vessel-label">${vesselName(v)}</div><div class="vessel-volume">${vol(v).toFixed(1)} / ${cap(v)} mL</div></div>`;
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
  const busy=motions.has(v.id)||!resultFor(v);
  $('transfer').disabled=state.vessels.length<2||!v.doses.length||busy||v.gas||!state.vessels.some(t=>t!==v&&!t.gas&&!motions.has(t.id));
  $('empty').disabled=!v.doses.length;
  $('add-dose').disabled=busy;$('drop-dose').disabled=busy;
  $('stir').disabled=busy||!v.doses.length||!motionSpeed;
  $('activity').value=optionsFor(v).activity;$('gas-mode').value=v.gas?'yes':'no';
  $('activity').disabled=busy;$('gas-mode').disabled=busy;
  $('motion-speed').value=String(motionSpeed);
  $('add-beaker').disabled=state.vessels.length>=6;$('add-flask').disabled=state.vessels.length>=6;$('add-tube').disabled=state.vessels.length>=6;
  $('experiment-caption').textContent=state.caption;
  $('log-count').textContent=state.log.length+' 条记录';
  $('log').innerHTML=state.log.length?state.log.slice().reverse().map((l,i)=>`<div><time>${String(state.log.length-i).padStart(2,'0')}</time>${esc(l)}</div>`).join(''):'<div class="empty-note">尚无操作记录。</div>';
}
function render(){compute();drawVessels();drawControls();drawInspector();}
function addVessel(type){const n=state.vessels.length;if(n>=6)return;const x=[.34,.70,.16,.50,.84,.50][n],y=n<2?.65:.34;const v=makeV(type,x,y);commit(()=>{state.vessels.push(v);state.selected=v.id;},'添加'+(type==='flask'?'锥形瓶':type==='tube'?'试管':'烧杯'));}
function loadPreset(p){
  clearMotion();const v=makeV(p.gas?'flask':p.id==='amphoteric'?'tube':'beaker');v.gas=!!p.gas;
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
$('drop-dose').onclick=()=>addReagent(chosen,state.selected,'drop');
$('stir').onclick=()=>{const v=selected();if(!motions.has(v.id)&&v.doses.length){beginMotion(v,'stir');drawControls();}};
$('motion-speed').onchange=()=>{motionSpeed=Number($('motion-speed').value);if(!motionSpeed){clearMotion();render();}else drawControls();};
$('activity').onchange=()=>{const v=selected(),value=$('activity').value;if(v.activity!==value){beginMotion(v,'equilibrate');commit(()=>{v.activity=value;},vesselName(v)+' · 活度模型：'+value);}};
$('gas-mode').onchange=()=>{const v=selected(),value=$('gas-mode').value==='yes';if(v.gas!==value){beginMotion(v,'equilibrate');commit(()=>{v.gas=value;},vesselName(v)+' · '+(value?'启用虚拟 CO₂ 气相':'封闭液相'));}};
$('add-beaker').onclick=()=>addVessel('beaker');$('add-flask').onclick=()=>addVessel('flask');$('add-tube').onclick=()=>addVessel('tube');
$('undo').onclick=()=>restore('undo');$('redo').onclick=()=>restore('redo');
$('empty').onclick=()=>{const v=selected();clearMotion();commit(()=>{v.doses=[];},'清空 '+vesselName(v));};
$('remove').onclick=()=>{const v=selected();clearMotion();if(state.vessels.length>1)commit(()=>{state.vessels=state.vessels.filter(x=>x!==v);state.selected=state.vessels[0].id;},'删除容器');};
$('reset').onclick=()=>{if(confirm('新建实验？可以使用撤销恢复。')){clearMotion();commit(()=>{state=initial();},'新建实验');}};
$('transfer').onclick=()=>{const source=selected();$('transfer-target').innerHTML=state.vessels.filter(v=>v.id!==source.id&&!v.gas&&!motions.has(v.id)&&resultFor(v)).map(v=>`<option value="${v.id}">${vesselName(v)}（剩余 ${fmt(cap(v)-vol(v),1)} mL）</option>`).join('');$('transfer-dialog').showModal();};
$('transfer-dialog').addEventListener('close',()=>{if($('transfer-dialog').returnValue!=='confirm')return;const v=selected(),t=state.vessels.find(v=>v.id===$('transfer-target').value);if(!t||v===t||v.gas||t.gas||motions.has(v.id)||motions.has(t.id))return;if(vol(v)+vol(t)>cap(t)||v.doses.length+t.doses.length>300){toast('目标容器容量或记录数量不足。');return;}beginMotion(t,'equilibrate',null,vol(t)+vol(v));beginMotion(v,'equilibrate',null,0);commit(()=>{t.doses.push(...v.doses);v.doses=[];state.selected=t.id;},'转移全部体系至 '+vesselName(t));});
$('export').onclick=()=>{const blob=new Blob([JSON.stringify({format:'openchemlab/0.2',state},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='openchemlab-experiment.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('import').onclick=()=>$('file').click();
$('file').onchange=async()=>{const file=$('file').files[0];if(!file)return;try{if(file.size>1e6)throw Error('文件过大');const obj=JSON.parse(await file.text());if(!['openchemlab/0.1','openchemlab/0.2'].includes(obj.format))throw Error('不支持的文件版本');const next=validate(obj.state);clearMotion();commit(()=>{state=next;},'导入实验');toast('已导入实验');}catch(e){toast('导入失败：'+e.message);}finally{$('file').value='';}};
document.querySelector('.inspector-tabs').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b){tab=b.dataset.tab;drawInspector();}});
$('balance').onclick=()=>{try{$('balance-result').textContent=balance($('equation').value).equation;}catch(e){$('balance-result').textContent=e.message;}};
window.addEventListener('resize',clampVessels);
drawReagents();render();
