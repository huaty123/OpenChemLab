import {reagents,byReagent,presets,solids,species,components} from './chemistry/data.js';
import {solve,inventory} from './chemistry/equilibrium.js';
import {splitMixture,filterMixture,ventMixture} from './chemistry/operations.js';
import {SAMPLE_VOLUMES,emptyGasSample,validateGasSample,samplePressure,planGasSample,gasSampleTotal} from './chemistry/gas.js';
import {balance} from './chemistry/balance.js';
import {STUDY_LEVELS,buildStudy,equationText,componentClosure} from './chemistry/study.js';
import {THERMAL,HEAT_NAMES,pureWater,heatingEligible,heatCapacity,waterPKw,hotWaterResult,newHeatRecord,advanceHeat,validateHeat} from './chemistry/thermal.js';
import {POWDERS,powderBy,DRY_NAMES,DRY_CAP,DISH_MG,mgFromG,makeDry,validateDry,sampleSolid,spoonToDish,placeDish,tareDish,balanceReading,recordMass,powderTotals,dissolveSolid} from './chemistry/dry.js';
import {clientToScene,chooseDropTarget} from './chemistry/interaction.js';
import {CAMERA_LIMITS,BOTTLE_PROFILE,bottleRetention,clampCamera,worldToScreen,screenToWorld,zoomCamera,panCamera,pourAllowed,pourRate,advanceHandPour,dispensedAmount} from './chemistry/scene.js';
import {SOP,TOOL_CAPACITY,stepName,currentStep,preparationAllowed,advancePrep,canDeliver,canFilter,buretteReading} from './chemistry/workflow.js';

const $=id=>document.getElementById(id);
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const copy=x=>JSON.parse(JSON.stringify(x));
const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
const id=()=>Math.random().toString(36).slice(2,11);
const V_NAMES={beaker:'烧杯',flask:'锥形瓶',tube:'试管'};
const T_NAMES={dropper:'滴管',burette:'滴定管',stand:'铁架台',funnel:'过滤漏斗',gasline:'导管与集气室'};
const volume=v=>v.doses.reduce((n,d)=>n+d.ml,0);
const capacity=v=>v.type==='flask'?150:v.type==='tube'?50:250;
const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):'—';
const sci=x=>Number.isFinite(x)?x.toExponential(3):'—';
const newV=(type='beaker',x=.50,y=.89)=>({id:id(),type,x,y,doses:[],activity:'davies',gas:false,history:[]});
const newT=(kind,target=null)=>({id:id(),kind,target,x:.2,y:.42,reagent:'NaOH',m:.05,left:0,used:0,step:0,initial:null,residue:[],...(kind==='gasline'?{sample:emptyGasSample()}: {})});
function fresh(){const v=newV();return {vessels:[v],tools:[],bottles:[],dry:[],heat:{items:[],record:null},selected:v.id,log:[],waste:[],vented:0,gasDiscarded:0,title:'自由实验台',caption:'选择药品，点击容器后添加。'};}
const storageKey='openchemlab-v053';
function normalize(raw){
  const s=copy(raw);
  if(!s||!Array.isArray(s.vessels)||s.vessels.length<1||s.vessels.length>6)throw Error('容器数量不正确');
  const ids=new Set();
  for(const v of s.vessels){
    if(!v||!/^\w{1,24}$/.test(v.id)||ids.has(v.id)||!Object.hasOwn(V_NAMES,v.type)||![v.x,v.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||!Array.isArray(v.doses)||v.doses.length>300)throw Error('容器记录无效');
    ids.add(v.id);
    for(const d of v.doses){
      if(!d||!Number.isFinite(d.ml)||d.ml<=0||d.ml>250)throw Error('试剂体积无效');
      if(d.id==='__inventory'){
        if(!d.totals||typeof d.totals!=='object'||Array.isArray(d.totals)||Object.entries(d.totals).some(([k,n])=>!Object.hasOwn(components,k)||!Number.isFinite(n)||n<0||n>10))throw Error('分析组分库存无效');
      }else if(!Object.hasOwn(byReagent,d.id)||!Number.isFinite(d.m)||d.m<0||d.m>.5)throw Error('试剂记录无效');
    }
    if(volume(v)>capacity(v)+1e-8)throw Error('超过容器容量');
    v.activity=v.activity==='davies'?'davies':'ideal';v.gas=v.gas===true;
    v.history=Array.isArray(v.history)?v.history.filter(p=>Number.isFinite(p?.pH)&&Number.isFinite(p?.n)&&Number.isFinite(p?.ml)).map(p=>({pH:p.pH,n:p.n,ml:p.ml})).slice(-120):[];v.historyKey=typeof v.historyKey==='string'?v.historyKey:null;
  }
  if(!ids.has(s.selected))s.selected=s.vessels[0].id;
  if(s.tools!==undefined&&(!Array.isArray(s.tools)||s.tools.length>10))throw Error('仪器记录无效');
  const toolIds=new Set(),links=new Set();
  s.tools=(s.tools||[]).map(t=>{
    if(!t||!/^\w{1,24}$/.test(t.id)||toolIds.has(t.id)||!Object.hasOwn(T_NAMES,t.kind)||![t.x,t.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))throw Error('仪器记录无效');
    toolIds.add(t.id);
    if(!Object.hasOwn(byReagent,t.reagent))t.reagent='NaOH';
    if(!Number.isFinite(t.m)||t.m<0||t.m>.5||!Number.isFinite(t.left)||t.left<0||t.left>(TOOL_CAPACITY[t.kind]||0)+1e-8||!Number.isFinite(t.used)||t.used<0||t.used>50)throw Error('仪器库存无效');
    t.residue=Array.isArray(t.residue)?t.residue:[];if(t.residue.length>100||t.residue.some(p=>!solids.some(q=>q.id===p.id)||!Number.isFinite(p.mol)||p.mol<0||p.mol>10))throw Error('滤渣记录无效');
    if(!ids.has(t.target))t.target=null;
    if(t.target){
      const key=t.target+(t.kind==='stand'?':stand':':mouth');
      if(links.has(key))t.target=null;else links.add(key);
    }
    if(t.kind==='gasline'){
      t.sample=validateGasSample(t.sample??emptyGasSample());
      const v=s.vessels.find(v=>v.id===t.target);
      if(t.target&&(!v?.gas||v.type!=='flask'))t.target=null;
    }else delete t.sample;
    // Legacy filled tools lack recorded preparation; require a new clean cycle,
    // retaining the old liquid as a separately recorded discard batch.
    if(!Number.isInteger(t.step)||t.step<0||t.step>=(SOP[t.kind]?.length||1)){
      if(t.left>0){s.waste=Array.isArray(s.waste)?s.waste:[];s.waste.push({label:'旧存档仪器余液（重新准备）',ml:t.left,totals:inventory([{id:t.reagent,ml:t.left,m:t.m}]).totals});}
      t.left=0;t.used=0;t.initial=null;t.step=0;
    }
    if(t.kind==='burette'&&t.step===SOP.burette.length-1&&!Number.isFinite(t.initial))t.step=SOP.burette.indexOf('read');
    return t;
  });
  s.bottles=s.bottles===undefined?[]:s.bottles;
  if(!Array.isArray(s.bottles)||s.bottles.length>12)throw Error('药品瓶数量无效');
  const bids=new Set();
  for(const b of s.bottles){
    if(!b||!/^\w{1,24}$/.test(b.id)||bids.has(b.id)||!Object.hasOwn(byReagent,b.reagent)||![b.x,b.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||!Number.isFinite(b.m)||b.m<0||b.m>.5||!Number.isFinite(b.left)||b.left<0||b.left>50)throw Error('药品瓶记录无效');
    bids.add(b.id);b.capped=b.capped!==false;
  }
  s.dry=validateDry(s.dry??[]);
  s.heat=validateHeat(s.heat,s.vessels,s.tools);
  s.log=Array.isArray(s.log)?s.log.filter(x=>typeof x==='string').map(x=>x.slice(0,240)).slice(-200):[];
  s.waste=Array.isArray(s.waste)?s.waste.filter(w=>w&&typeof w.label==='string'&&Number.isFinite(w.ml)&&w.ml>=0&&w.ml<=1000&&w.totals&&typeof w.totals==='object'&&Object.entries(w.totals).every(([k,n])=>Object.hasOwn(components,k)&&Number.isFinite(n)&&n>=0)).slice(-500):[];
  s.vented=Number.isFinite(s.vented)&&s.vented>=0?s.vented:0;
  s.gasDiscarded=s.gasDiscarded??0;
  if(!Number.isFinite(s.gasDiscarded)||s.gasDiscarded<0||s.gasDiscarded>1e6)throw Error('气体台账无效');
  s.title=typeof s.title==='string'?s.title.slice(0,80):'自由实验台';
  s.caption=typeof s.caption==='string'?s.caption.slice(0,200):'选择药品，点击容器后添加。';
  return s;
}
let state=fresh(),migration=false;
try{for(const key of [storageKey,'openchemlab-v052','openchemlab-v051','openchemlab-v050','openchemlab-v040','openchemlab-v032','openchemlab-v031','openchemlab-v03','openchemlab-v02','openchemlab-v01']){const data=localStorage.getItem(key);if(data){state=normalize(JSON.parse(data));migration=key!==storageKey;break;}}}catch{}
let selection={kind:'v',id:state.selected},chosen='HCl',lib='reagents',tab='species',mode='add';
let studyLevel='school';
try{const p=localStorage.getItem('openchemlab-study-level');if(Object.hasOwn(STUDY_LEVELS,p))studyLevel=p;}catch{}
const studySteps=new Map();
let studyCopyText='';
let undo=[],redo=[],draft={},draftKey='',resultCache=new Map(),requests=new Map(),serial=0,worker=null;
let motion=null,sequence=null,raf=0,drag=null,libDrag=null,hover=null,view=null;
let camera={z:1,x:0,y:0},panMode=false,panning=null,quick=null,hand=null;
let heatRun=null,heatOpen=false,heatLastUI=0,heatLastSave=0,heatReadoutTemp=25;
let motionSpeed=matchMedia('(prefers-reduced-motion: reduce)').matches?0:1;
const vBy=x=>state.vessels.find(v=>v.id===x);
const tBy=x=>state.tools.find(t=>t.id===x);
const bBy=x=>state.bottles.find(b=>b.id===x);
const bName=b=>byReagent[b.reagent].label+' 工作液';
const selectedB=()=>selection.kind==='b'?bBy(selection.id):null;
const dryBy=x=>state.dry.find(d=>d.id===x);
const dryKind=k=>state.dry.find(d=>d.kind===k);
const selectedDry=()=>selection.kind==='d'?dryBy(selection.id):null;
const heatBy=x=>state.heat.items.find(a=>a.id===x);
const heatKind=k=>state.heat.items.find(a=>a.kind===k);
const selectedHeat=()=>selection.kind==='h'?heatBy(selection.id):null;
const heatV=()=>vBy(heatKind('heater')?.target);
const tempFor=v=>v&&state.heat.record?.v===v.id?state.heat.record.temp:25;
const thermalHot=()=>state.heat.record?.temp>25;
const thermalLock=()=>!!heatRun||thermalHot();
const heatOccupied=v=>!!v&&state.tools.some(a=>a.target===v.id);
const heatEligible=v=>heatingEligible(v,heatOccupied(v));

const dryName=d=>d.kind==='jar'?powderBy[d.reagent].label+' 固体':DRY_NAMES[d.kind];
const grams=n=>fmt(n/1000,3)+' g';
let dryDraft={jar:'',g:'.250',v:''};

const selectedV=()=>vBy(selection.kind==='v'?selection.id:(selectedHeat()?.target||tBy(selection.id)?.target))||vBy(state.selected)||state.vessels[0];
const selectedT=()=>selection.kind==='t'?tBy(selection.id):null;
const vName=v=>`${V_NAMES[v.type]} ${String(state.vessels.indexOf(v)+1).padStart(2,'0')}`;
const tName=t=>`${T_NAMES[t.kind]} ${String(state.tools.filter(q=>q.kind===t.kind).indexOf(t)+1).padStart(2,'0')}`;
const keyFor=v=>JSON.stringify([v.doses,v.activity,!!v.gas]);
const optionsFor=v=>({activity:v.activity,gas:!!v.gas});
const entry=v=>v&&tempFor(v)>25?hotWaterResult(tempFor(v),volume(v)):v&&resultCache.get(v.id)?.key===keyFor(v)?resultCache.get(v.id).result:null;
const ready=v=>!!v&&!!entry(v);
const pending=()=>state.vessels.some(v=>!ready(v));
const normalBusy=()=>!!motion||pending()||!!sequence||!!hand;
const busy=()=>normalBusy()||thermalLock();
const isSolved=v=>entry(v)?.status==='ok';
const hasStand=v=>!!v&&state.tools.some(t=>t.kind==='stand'&&t.target===v.id);
const mouthTool=v=>state.tools.find(t=>t.kind!=='stand'&&t.target===v.id);
const toast=msg=>{const el=$('toast');el.textContent=msg;el.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.hidden=true,4200);};
function save(){try{localStorage.setItem(storageKey,JSON.stringify(state));}catch{}}
function note(msg){state.log.push(msg);if(state.log.length>200)state.log.shift();}
function wasteRecord(label,doses){
  const inv=inventory(doses);if(inv.volume<=0&&!Object.keys(inv.totals).length)return;
  state.waste.push({label,ml:inv.volume*1000,totals:inv.totals});
}
function stashWaste(label,r,ml,m){if(ml>1e-10)wasteRecord(label,[{id:r,ml,m}]);}
function setupWorker(){
  try{
    worker=new Worker(new URL('./chemistry/worker.js',import.meta.url),{type:'module'});
    worker.onmessage=e=>receive(e.data);
    worker.onerror=()=>{worker?.terminate();worker=null;for(const p of [...requests.values()])if(!p.local)localSolve(p);};
  }catch{worker=null;}
}
function failed(message){return {status:'failed',aqueous:[],solid:[],gas:[],saturation:[],warnings:[message]};}
function localSolve(p){
  p.local=true;
  setTimeout(()=>{if(!requests.has(p.id))return;try{receive({id:p.id,result:solve(p.doses,p.options)});}catch(e){receive({id:p.id,result:failed(e.message)});}},0);
}
function cancelRequests(){for(const p of requests.values())clearTimeout(p.timer);requests.clear();if(worker){worker.terminate();worker=null;}setupWorker();}
function receive({id,result}){
  const p=requests.get(id);if(!p)return;clearTimeout(p.timer);requests.delete(id);
  const v=vBy(p.v);if(!v||keyFor(v)!==p.key)return;
  resultCache.set(v.id,{key:p.key,result});
  if(result.status==='ok'&&v.historyKey!==p.key){
    v.historyKey=p.key;v.history.push({n:state.log.length,ml:volume(v),pH:result.pH});v.history=v.history.slice(-120);
  }
  save();refresh(false);schedulePaint();
}
function compute(){
  for(const v of state.vessels){
    if(ready(v))continue;
    if(!volume(v)){resultCache.set(v.id,{key:keyFor(v),result:{status:'empty',aqueous:[],solid:[],gas:[],saturation:[],warnings:[]}});continue;}
    const key=keyFor(v);if([...requests.values()].some(p=>p.v===v.id&&p.key===key))continue;
    const p={id:++serial,v:v.id,key,doses:copy(v.doses),options:optionsFor(v),local:false};
    p.timer=setTimeout(()=>{if(requests.has(p.id)){receive({id:p.id,result:failed('求解超时；请减小体系复杂度或撤销操作。')});cancelRequests();compute();}},10000);
    requests.set(p.id,p);
    if(worker)worker.postMessage(p);else localSolve(p);
  }
}
function stopSequence(){if(sequence){clearTimeout(sequence.timer);sequence=null;refresh(false);}}
function stopMotion(){motion=null;$('motion-label').hidden=true;schedulePaint();}
function repairSelection(){
  if(selection.kind==='t'&&!tBy(selection.id)||selection.kind==='v'&&!vBy(selection.id)||selection.kind==='b'&&!bBy(selection.id)||selection.kind==='d'&&!dryBy(selection.id)||selection.kind==='h'&&!heatBy(selection.id)){selection={kind:'v',id:state.selected};mode='add';}
  if(!vBy(state.selected))state.selected=state.vessels[0].id;
  for(const a of state.heat.items)if(a.target&&(!vBy(a.target)||!thermalLock()&&!heatEligible(vBy(a.target))))a.target=null;
  const hr=state.heat.record,hv=hr&&vBy(hr.v);
  if(hr&&!thermalLock()&&(!hv||!heatEligible(hv)||Math.abs(volume(hv)-hr.ml)>1e-7))state.heat.record=null;
}
function commit(fn,msg,animate=null){
  const before=copy(state);
  const compare=animate&&['pour','instrument','settle','solid-add','gas-sample'].includes(animate.type);
  const targetBefore=compare&&vBy(animate.v);
  const step=targetBefore?{keyBefore:keyFor(targetBefore),before:entry(targetBefore),doses:copy(targetBefore.doses),feed:{
    id:animate.type==='gas-sample'?'__gas_sample':animate.reagent||animate.powder||bBy(animate.bottle)?.reagent||null,
    solid:animate.type==='solid-add',mass:animate.mass||0,sampleMol:animate.sampleMol||0}}:null;
  fn();if(msg)note(msg);
  for(const [vid,report] of studySteps){const v=vBy(vid);if(!v||keyFor(v)!==report.key)studySteps.delete(vid);}
  const targetAfter=step&&vBy(animate.v);
  if(targetAfter&&keyFor(targetAfter)!==step.keyBefore)
    studySteps.set(targetAfter.id,{...step,key:keyFor(targetAfter)});
  undo.push(before);undo=undo.slice(-80);redo=[];
  repairSelection();if(animate&&motionSpeed)motion={...animate,start:performance.now(),speed:motionSpeed};
  compute();save();refresh(true);schedulePaint();
}
function restore(dir){
  if(hand)return;if(heatRun)finishHeat('已停止热学操作');closeQuick();stopSequence();stopMotion();cancelRequests();
  const src=dir==='undo'?undo:redo,dst=dir==='undo'?redo:undo;if(!src.length)return;
  studySteps.clear();dst.push(copy(state));state=src.pop();repairSelection();compute();save();refresh(true);schedulePaint();
}
function selectDry(d){if(!d||hand)return;if(!thermalLock())heatOpen=false;closeQuick();selection={kind:'d',id:d.id};mode='dry';if(d.kind==='jar')dryDraft.jar=d.id;refresh(true);schedulePaint();}
function selectV(v,keepMode=false){if(!v||hand)return;if(!thermalLock())heatOpen=false;closeQuick();selection={kind:'v',id:v.id};state.selected=v.id;if(!keepMode)mode='add';refresh(true);schedulePaint();}
function selectT(t){if(!t||hand)return;if(!thermalLock())heatOpen=false;closeQuick();selection={kind:'t',id:t.id};if(t.target)state.selected=t.target;mode='tool';refresh(true);schedulePaint();}
function selectR(r,v=selectedV()){if(!r||!v)return;chosen=r.id;selectV(v);renderLibrary(false);if(innerWidth<=600)$('context').scrollIntoView({block:'nearest',behavior:'auto'});}
function lockMessage(){toast(thermalLock()?'热态实验已锁定其他物料操作；请先停止加热并冷却至室温。':'请等待计算或动画结束；可停止连续操作。');}
function ensureFree(){if(busy()){lockMessage();return false;}return true;}
function confirmBox(title,msg,action){
  const d=$('confirm-dialog');$('confirm-title').textContent=title;$('confirm-text').textContent=msg;
  d.returnValue='cancel';d.onclose=()=>{d.onclose=null;if(d.returnValue==='ok')action();};d.showModal();
}
function resetState(s,msg){
  if(heatRun)finishHeat('已停止热学操作');heatOpen=false;$('heat-vessel').value='';
  closeQuick();stopSequence();stopMotion();cancelRequests();resultCache.clear();studySteps.clear();
  commit(()=>{state=s;selection={kind:'v',id:s.selected};mode='add';draftKey='';},msg);
}
function loadPreset(p,guided=false){
  if(!ensureFree())return;
  const s=fresh(),v=s.vessels[0];
  s.title=guided?'规范滴定 · 引导实验':p.title;s.caption=guided?'准备滴定装置，按步骤操作。':p.suggest;
  v.type=p.gas?'flask':p.id==='amphoteric'?'tube':guided?'flask':'beaker';
  v.gas=!!p.gas;v.doses=p.steps.map(([id,ml,m])=>({id,ml,m}));
  if(guided){const stand=newT('stand',v.id),b=newT('burette',v.id);b.reagent='NaOH';s.tools=[stand,b];}
  resetState(s,'载入：'+s.title);
  if(guided)selectT(state.tools.find(t=>t.kind==='burette'));
}
function addVessel(type,pos){
  if(!ensureFree())return;if(state.vessels.length>=6){toast('最多六个容器。');return;}
  const n=state.vessels.length;const positions=[[.30,.89],[.72,.89],[.22,.48],[.75,.48],[.48,.40],[.48,.78]];
  const [x,y]=positions[n]||[.5,.65],v=newV(type,pos?.x??x,pos?.y??y);
  commit(()=>{state.vessels.push(v);selection={kind:'v',id:v.id};state.selected=v.id;mode='add';},'添加 '+V_NAMES[type]);
}
function validConnection(t,v){
  if(!v)return true;
  if(t.kind==='gasline'&&(!v.gas||v.type!=='flask'))return false;
  return !state.tools.some(q=>q.id!==t.id&&q.target===v.id&&((q.kind==='stand')===(t.kind==='stand')));
}
function makeConnection(t,v){if(!validConnection(t,v))throw Error('该位置已有同类连接，或气相模型未启用。');t.target=v?.id||null;}
function addTool(kind,v=null,pos){
  if(!ensureFree())return;if(state.tools.length>=10){toast('最多十件仪器。');return;}
  const t=newT(kind);t.x=pos?.x??(.18+(state.tools.length%4)*.21);t.y=pos?.y??.45;
  if(v&&validConnection(t,v))t.target=v.id;
  if(kind==='gasline'){
    t.x=pos?.x??(v?.x<.5?.76:.24);t.y=pos?.y??.89;
    if(v&&t.target&&Math.abs(t.x-v.x)<.24){t.x=v.x<.5?.77:.23;t.y=.89;}
  }
  commit(()=>{state.tools.push(t);selection={kind:'t',id:t.id};mode='tool';if(t.target)state.selected=t.target;},'添加 '+T_NAMES[kind]+(t.target?'并定位':''));
}
function attach(t,v){
  if(!ensureFree())return;
  if(!validConnection(t,v)){toast('该容器已有同类仪器，或气相模型未启用。');refresh(true);return;}
  commit(()=>{makeConnection(t,v);if(v){state.selected=v.id;if(t.kind==='gasline'&&Math.abs(t.x-v.x)<.23){t.x=v.x<.5?.77:.23;t.y=.89;}}},v?`${tName(t)} → ${vName(v)}`:'断开 '+tName(t));
}
function removeTool(t){
  if(!ensureFree())return;
  const doIt=()=>commit(()=>{
    if(t.kind==='gasline')state.gasDiscarded+=t.sample.mol;
    if(t.left>0)stashWaste(tName(t)+' 余液',t.reagent,t.left,t.m);
    if(t.residue.length){
      const totals={};for(const p of t.residue){const s=solids.find(q=>q.id===p.id);for(const [k,a] of Object.entries(s.basis))totals[k]=(totals[k]||0)+a*p.mol;}
      state.waste.push({label:'滤渣分类收集',ml:0,totals});
    }
    state.tools=state.tools.filter(q=>q.id!==t.id);selection={kind:'v',id:selectedV().id};mode='add';
  },'移除 '+tName(t));
  if(t.left>0||t.residue.length||t.sample?.mol>0)confirmBox('移除仪器','余液、滤渣或气体样品将转入各自独立虚拟台账，不返回源容器。',doIt);else doIt();
}
function removeVessel(v){
  if(!ensureFree())return;if(state.vessels.length<2){toast('至少保留一个容器。');return;}
  const doIt=()=>commit(()=>{if(volume(v))wasteRecord(vName(v)+' 内容物',v.doses);state.vessels=state.vessels.filter(q=>q.id!==v.id);for(const t of state.tools)if(t.target===v.id)t.target=null;state.selected=state.vessels[0].id;selection={kind:'v',id:state.selected};mode='add';},'移除 '+vName(v));
  if(volume(v))confirmBox('移除容器','内容物将单独记录为废物；不倒回药品瓶。',doIt);else doIt();
}
function recordMotion(type,v,extras={}){
  return {type,v:v.id,from:volume(v),before:entry(v),duration:type==='instrument'?420:type==='stir'?1350:type==='vent'?1100:1800,...extras};
}
function addDose(v,r,ml,m,bottle=null){
  if(!ensureFree())return false;
  if(!v||!r||!Number.isFinite(ml)||ml<.01||ml>capacity(v)-volume(v)+1e-8||v.doses.length>=300||!Number.isFinite(m)||m<0||m>.5||r.id!=='water'&&m<1e-6){toast('检查浓度、添加体积与容器剩余容量。');return false;}
  if(mouthTool(v)){toast('请先断开容器口的独立仪器，或使用该仪器加液。');return false;}
  if(bottle&&(bottle.capped||bottle.reagent!==r.id||ml>bottle.left+1e-9||m!==bottle.m)){toast('先打开瓶盖，并检查工作液余量与浓度。');return false;}
  closeQuick();
  // Model stock is dilute. Do not teach direct water addition to concentrated acids.
  const anim=recordMotion('pour',v,{to:volume(v)+ml,reagent:r.id,bottle:bottle?.id});
  commit(()=>{v.doses.push({id:r.id,ml,m:r.id==='water'?0:m});if(bottle)bottle.left=Math.max(0,bottle.left-ml);state.selected=v.id;selection={kind:'v',id:v.id};mode='add';},`${vName(v)}：加入 ${ml} mL ${r.label}`,anim);
  return true;
}
function disposeV(v){
  if(!ensureFree()||!volume(v))return;
  confirmBox('分类收集废物','内容物作为独立虚拟废物批次记录，不与其他废液混合。真实实验应按机构规定分类。',()=>commit(()=>{wasteRecord(vName(v)+' 内容物',v.doses);v.doses=[];},'清空 '+vName(v)));
}
function prep(t,event){
  if(!ensureFree())return;
  const v=vBy(t.target),supported=preparationAllowed(t,hasStand(v));
  if(!supported){toast('请先将仪器固定在铁架台上。');return;}
  if(t.kind!=='dropper'&&!v){toast('请选择连接的容器。');return;}
  let next;
  try{next=advancePrep(t,event,hasStand(v));}catch(e){toast(e.message);return;}
  const anim=v?recordMotion('prep',v,{tool:t.id,event,caption:stepName[event],duration:850}):null;
  if(event==='clean'){
    commit(()=>{if(t.left>0)stashWaste(tName(t)+' 原余液',t.reagent,t.left,t.m);stashWaste(tName(t)+' 清洗液','water',1,0);Object.assign(t,next,{left:0,used:0,initial:null});},`${tName(t)}：清洗并分类收集`,anim);
  }else if(event==='condition'){
    const r=byReagent[draft.r]||byReagent[t.reagent],m=r.id==='water'?0:Number(draft.m);
    if(!Number.isFinite(m)||m<0||m>.5||r.id!=='water'&&m<1e-6){toast('输入有效储备液浓度。');return;}
    commit(()=>{stashWaste(tName(t)+' 润洗液',r.id,1,m);Object.assign(t,next,{reagent:r.id,m});},`${tName(t)}：用待用液润洗（废液单独记录）`,anim);
  }else if(event==='fill'){
    const ml=Number(draft.fill);
    if(!Number.isFinite(ml)||ml<.02||ml>TOOL_CAPACITY[t.kind]){toast('装液量超出容量。');return;}
    commit(()=>{Object.assign(t,next,{left:ml,used:0,initial:null});},`${tName(t)}：从独立工作液装入 ${ml} mL ${byReagent[t.reagent].label}`,anim);
  }else if(event==='funnel'){
    commit(()=>Object.assign(t,next),`${tName(t)}：移去加液漏斗`,anim);
  }else if(event==='purge'){
    const ml=Math.min(.2,t.left/2);
    if(ml<.01){toast('液量不足，请重新准备仪器。');return;}
    commit(()=>{Object.assign(t,next,{left:t.left-ml});stashWaste(tName(t)+' 排尖端气泡',t.reagent,ml,t.m);},`${tName(t)}：排尖端气泡至独立废液（虚拟 ${fmt(ml,2)} mL）`,anim);
  }else if(event==='read'){
    commit(()=>Object.assign(t,next,{initial:buretteReading(t)}),`${tName(t)}：平视凹液面，初读数 ${fmt(buretteReading(t),2)} mL`);
  }else if(event==='paper'){
    commit(()=>Object.assign(t,next),`${tName(t)}：正确放置滤纸`,anim);
  }else if(event==='wet'){
    if(!v||capacity(v)-volume(v)<1){toast('接收容器没有足够空间。');return;}
    commit(()=>{Object.assign(t,next);v.doses.push({id:'water',ml:1,m:0});},`${tName(t)}：润湿滤纸（虚拟 1 mL 去离子水计入接收液）`,recordMotion('filter',v,{to:volume(v)+1,tool:t.id}));
  }
}
function reprepare(t){
  if(!ensureFree())return;
  confirmBox('重新准备仪器','当前余液及滤渣将独立收集。仪器须重新清洗、润洗或放置滤纸。',()=>commit(()=>{
    if(t.left>0)stashWaste(tName(t)+' 余液',t.reagent,t.left,t.m);
    if(t.residue.length){const totals={};for(const p of t.residue)for(const [k,a] of Object.entries(solids.find(q=>q.id===p.id).basis))totals[k]=(totals[k]||0)+a*p.mol;state.waste.push({label:'更换滤纸 · 滤渣',ml:0,totals});}
    t.left=0;t.used=0;t.initial=null;t.step=0;t.residue=[];
  },'重新准备 '+tName(t)));
}
function deliver(t,ml,fromSequence=false){
  const v=vBy(t?.target);
  if(!fromSequence&&!ensureFree())return false;
  if(!canDeliver(t,hasStand(v),ml,v?capacity(v)-volume(v):0,ready(v)&&entry(v)?.status!=='failed')||v.doses.length>=300){if(!fromSequence)toast('检查仪器准备、连接、剩余液量和接收容量。');return false;}
  const anim=recordMotion('instrument',v,{to:volume(v)+ml,tool:t.id,reagent:t.reagent});
  commit(()=>{t.left=Math.max(0,t.left-ml);t.used+=ml;v.doses.push({id:t.reagent,ml,m:t.m});state.selected=v.id;},`${tName(t)} 滴加 ${fmt(ml,2)} mL ${byReagent[t.reagent].label}`,anim);
  return true;
}
function startSequence(t){
  if(!ensureFree())return;
  const ml=Number(draft.step),count=Number(draft.count);
  if(!Number.isInteger(count)||count<1||count>100||!Number.isFinite(ml)||ml<.01||ml>5){toast('每步 0.01–5 mL；连续 1–100 步。');return;}
  sequence={id:t.id,ml,remaining:count,timer:null};
  function next(){
    const seq=sequence;if(!seq)return;
    const q=tBy(seq.id),v=vBy(q?.target);
    if(!q||!v||seq.remaining<=0||entry(v)?.status==='failed'){stopSequence();return;}
    if(motion||pending()){seq.timer=setTimeout(next,80);return;}
    if(!deliver(q,seq.ml,true)){stopSequence();toast('连续滴加结束：余量、容量或准备条件限制。');return;}
    seq.remaining--;refresh(false);seq.timer=setTimeout(next,80);
  }
  refresh(false);next();
}
function transfer(src,dst,ml){
  if(!ensureFree())return;
  if(!src||!dst||src===dst||src.gas||dst.gas||mouthTool(src)||mouthTool(dst)||!isSolved(src)||!ready(dst)||entry(dst)?.status==='failed'||!Number.isFinite(ml)||ml<.01||ml>volume(src)+1e-8||ml>capacity(dst)-volume(dst)+1e-8||dst.doses.length>=300){toast('请选择无气相、瓶口无仪器且容量足够的容器。');return;}
  try{
    const q=splitMixture(src.doses,ml);
    const anim=recordMotion('transfer',dst,{to:volume(dst)+ml,source:src.id,sourceFrom:volume(src),sourceTo:volume(src)-ml,sourceBefore:entry(src),angle:clamp(Number(draft.angle)||70,55,90)});
    commit(()=>{src.doses=q.remaining;dst.doses.push(...q.moved);state.selected=dst.id;selection={kind:'v',id:dst.id};mode='add';},`${vName(src)} 沿玻璃棒转移 ${ml} mL → ${vName(dst)}`,anim);
  }catch(e){toast(e.message);}
}
function filter(t,src){
  const dst=vBy(t?.target);
  if(!ensureFree())return;
  if(!src||!dst||src===dst||src.gas||dst.gas||mouthTool(src)||dst.doses.length>=300||!canFilter(t,hasStand(dst),isSolved(src)&&ready(dst)&&entry(dst)?.status!=='failed',volume(src),capacity(dst)-volume(dst))){toast('请选择已求解、无气相、未连接操作仪器的来源；接收容量须足够。');return;}
  try{const q=filterMixture(src.doses,entry(src));
    const anim=recordMotion('filter',dst,{to:volume(dst)+volume(src),source:src.id,sourceFrom:volume(src),sourceTo:0,sourceBefore:entry(src),tool:t.id,angle:70,duration:2300});
    commit(()=>{src.doses=[];dst.doses.push(...q.filtrate);for(const p of q.residue){const old=t.residue.find(s=>s.id===p.id);if(old)old.mol+=p.mol;else t.residue.push(p);}state.selected=dst.id;},`${vName(src)} 沿玻璃棒过滤 → ${vName(dst)}；固相保留`,anim);
  }catch(e){toast(e.message);}
}
function vent(v){
  if(!ensureFree())return;
  if(!v?.gas||!isSolved(v)){toast('先启用虚拟 CO₂ 气相并获得有效平衡。');return;}
  try{const q=ventMixture(v.doses,entry(v),1);commit(()=>{v.doses=q.remaining;state.vented+=q.released;},`虚拟气相排出 CO₂ ${(q.released*1000).toPrecision(4)} mmol`,recordMotion('vent',v));}catch(e){toast(e.message);}
}

// One persistent canvas: no SVG replacement or DOM layout work per animation frame.
const canvas=$('bench'),ctx=canvas.getContext('2d',{alpha:false});
const stage=$('stage');
let boxes=[],lastFrame=0;
function measure(){
  const r=stage.getBoundingClientRect();const d=Math.min(2,devicePixelRatio||1);
  const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);
  const sc=Math.min(1.23,Math.max(.65,Math.min(w/600,h/397)));
  const cw=Math.round(w*d),ch=Math.round(h*d);
  if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch;}
  view={w,h,d,s:sc};camera=clampCamera(camera,w,h);updateCameraUI();return view;
}
function rr(c,x,y,w,h,r){c.beginPath();c.roundRect(x,y,w,h,r);}
function line(c,pts,col,width=1.5){c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.strokeStyle=col;c.lineWidth=width;c.lineCap='round';c.lineJoin='round';c.stroke();}
function text(c,value,x,y,size=11,col='#557a71',align='center',weight='500'){c.font=`${weight} ${size}px system-ui,"Microsoft YaHei",sans-serif`;c.textAlign=align;c.textBaseline='middle';c.fillStyle=col;c.fillText(String(value),x,y);}
function vesselShape(v){
  if(v.type==='flask')return {poly:[[-15,-136],[15,-136],[15,-95],[52,-14],[52,-7],[45,0],[-45,0],[-52,-7],[-52,-14],[-15,-95]],height:136,half:52,rim:15};
  if(v.type==='tube')return {poly:[[-18,-136],[18,-136],[17,-130],[17,-17],[14,-6],[8,-1],[0,0],[-8,-1],[-14,-6],[-17,-17],[-17,-130]],height:136,half:18,rim:18};
  return {poly:[[-52,-125],[55,-125],[48,-119],[48,-7],[42,0],[-42,0],[-48,-7],[-48,-119]],height:125,half:55,rim:52};
}
function vGeom(v){
  const {w,h,s}=view,shape=vesselShape(v),op=mouthTool(v);
  const extra=op?.kind==='burette'?(currentStep(op)==='funnel'?199:177):op?.kind==='dropper'?105:op?.kind==='funnel'?70:op?.kind==='gasline'?30:0;
  const heater=heatKind('heater')?.target===v.id,probe=heatKind('probe')?.target===v.id;
  const margin=probe?136*s+7:heater?95*s+7:0;
  const left=Math.max(shape.half*s+15,hasStand(v)?106*s+8:0,margin),right=Math.max(shape.half*s+15,margin),top=(shape.height+extra+17+(probe?35:0))*s+8;
  const bottom=h-48-(heater?46*s:0);
  const y=clamp(v.y*h,Math.min(Math.max(top,h*.46),bottom),bottom);
  return {x:clamp(v.x*w,left,w-right),y,s,shape,mouthY:y-shape.height*s,half:shape.half*s};
}
function toolGeo(t){
  const {w,h,s}=view,v=vBy(t.target),g=v&&vGeom(v);
  if(t.kind==='gasline')return gasGeo(t,g);
  const sizes={dropper:[38,104],burette:[48,168],stand:[108,310],funnel:[73,70],gasline:[88,46]};
  const [ww,hh]=sizes[t.kind];
  let x,y;
  if(g){
    if(t.kind==='stand'){x=g.x-65*s;y=g.y+3*s;}
    else if(t.kind==='gasline'){x=g.x+68*s;y=g.mouthY+20*s;}
    else if(t.kind==='funnel'){x=g.x+Math.max(6,g.shape.rim-9)*s;y=g.mouthY+10*s;}
    else{x=g.x;y=g.mouthY-10*s;}
  }else{x=t.x*w;y=t.y*h;}
  // Free objects stay entirely within the viewport; attached tips remain
  // geometrically aligned with the mouth, rather than being independently clamped.
  if(!g){x=clamp(x,ww*s/2+4,w-ww*s/2-4);y=clamp(y,Math.min(hh*s+12,h-22),h-22);}
  return {x,y,s,w:ww*s,h:hh*s,attached:!!g};
}
function polygon(c,p){c.beginPath();p.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();}
function polyArea(p){return Math.abs(p.reduce((a,q,i)=>{const r=p[(i+1)%p.length];return a+q[0]*r[1]-q[1]*r[0];},0)/2);}
function belowLine(p,y){
  const out=[];
  for(let i=0;i<p.length;i++){
    const a=p[i],b=p[(i+1)%p.length],aa=a[1]>=y,bb=b[1]>=y;
    if(aa)out.push(a);
    if(aa!==bb){const t=(y-a[1])/(b[1]-a[1]);out.push([a[0]+t*(b[0]-a[0]),y]);}
  }return out;
}
function liquidHeight(p,f){
  let a=Math.min(...p.map(q=>q[1])),b=Math.max(...p.map(q=>q[1]));
  const wanted=polyArea(p)*clamp(f);
  for(let i=0;i<19;i++){const m=(a+b)/2;if(polyArea(belowLine(p,m))>wanted)a=m;else b=m;}
  return (a+b)/2;
}
function solutionColor(r){
  const c=r?.aqueous?.find(p=>p.id==='CuNH34')?.c||0,b=r?.aqueous?.find(p=>p.id==='Cu')?.c||0;
  if(c>1e-5)return '#627fd1';if(b>1e-5)return '#8cbfdf';return '#bbdde1';
}
function mixHex(a,b,t){const q=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));const x=q(a),y=q(b);return '#'+x.map((v,i)=>Math.round(v+(y[i]-v)*t).toString(16).padStart(2,'0')).join('');}
function ease(t){t=clamp(t);return t*t*(3-2*t);}
function currentVisual(v,p){
  const r=entry(v),m=motion;
  if(hand?.v===v.id)return {ml:volume(v)+hand.amount,color:solutionColor(r),solid:r?.status==='ok'?r.solid:[],wave:pourRate(hand.angle,(bBy(hand.b)?.left||0)-hand.amount)>0?1.4+Math.sin(hand.elapsed*18)*.8:0,gas:0};
  if(!m||m.v!==v.id&&m.source!==v.id)return {ml:volume(v),color:solutionColor(r),solid:r?.status==='ok'?r.solid:[],wave:0,gas:0};
  const src=m.source===v.id,old=src?m.sourceBefore:m.before;
  const from=src?m.sourceFrom:m.from,to=src?m.sourceTo:(m.to??m.from);
  const amount=ease(clamp((p-.16)/.56)),chem=ease(clamp((p-.46)/.54));
  const prev=old?.status==='ok'?old.solid:[],next=r?.status==='ok'?r.solid:[];
  const known=(old?.status==='ok'||old?.status==='empty'||from===0)&&r?.status==='ok';
  const ids=[...new Set([...prev,...next].map(q=>q.id))];
  const solid=known?ids.map(k=>{const a=prev.find(q=>q.id===k),b=next.find(q=>q.id===k);return {...(b||a),mol:(a?.mol||0)*(1-chem)+(b?.mol||0)*chem,growth:(b?.mol||0)-(a?.mol||0),p:chem};}):(p>=1?next:prev);
  const gas=known&&!src?Math.max(0,(r.gas?.[0]?.mol||0)-(old?.gas?.[0]?.mol||0)):0;
  return {ml:from+(to-from)*amount,color:known?mixHex(solutionColor(old),solutionColor(r),chem):solutionColor(old||r),solid,wave:Math.sin(Math.PI*p)*(m.type==='stir'?4:1.6),gas,p};
}
function paintVessel(v,g,visual,angle=0,ghost=false){
  const {x,y,s,shape}=g,rad=angle*Math.PI/180,co=Math.cos(rad),si=Math.sin(rad);
  // Physical contour in world coordinates; gravity keeps the free surface horizontal.
  const transform=([a,b])=>[x+(a*co-(b+shape.height/2)*si)*s,y-shape.height*s/2+(a*si+(b+shape.height/2)*co)*s];
  const pts=shape.poly.map(transform);
  if(v.type==='tube'&&!ghost&&Math.abs(angle)<1){
    // Upright round-bottom tube is supported by a rack, not standing on its tip.
    ctx.save();ctx.strokeStyle='#89a798';ctx.fillStyle='#dbe8dc';
    rr(ctx,x-28*s,y-8*s,56*s,8*s,2);ctx.fill();ctx.stroke();
    line(ctx,[[x-24*s,y-8*s],[x-24*s,y-58*s],[x+24*s,y-58*s],[x+24*s,y-8*s]],'#8ba99a',3*s);
    ctx.restore();
  }
  if(!ghost&&Math.abs(angle)<1){ctx.fillStyle='#466e6020';ctx.beginPath();ctx.ellipse(x,y+4*s,shape.half*s*.8,4*s,0,0,Math.PI*2);ctx.fill();}
  const selected=selection.kind==='v'&&selection.id===v.id;
  if(selected&&!ghost&&!angle){rr(ctx,x-shape.half*s-8,y-shape.height*s-8,shape.half*s*2+16,shape.height*s+18,9);ctx.fillStyle='#e5f6eb65';ctx.fill();ctx.setLineDash([4,4]);ctx.strokeStyle='#5ea996';ctx.lineWidth=1.3;ctx.stroke();ctx.setLineDash([]);}
  if(hover?.id===v.id){rr(ctx,x-shape.half*s-11,y-shape.height*s-11,shape.half*s*2+22,shape.height*s+24,9);ctx.strokeStyle='#d5a355';ctx.lineWidth=2;ctx.stroke();}
  ctx.save();polygon(ctx,pts);
  const glass=ctx.createLinearGradient(x-shape.half*s,y-shape.height*s,x+shape.half*s,y);
  glass.addColorStop(0,'#d3e6e3b5');glass.addColorStop(.20,'#ffffffb0');glass.addColorStop(.40,'#e6f3ef55');glass.addColorStop(.80,'#f6fcf8a0');glass.addColorStop(1,'#c4dfd8b0');
  ctx.fillStyle=glass;ctx.fill();ctx.strokeStyle='#6f9695';ctx.lineWidth=1.4*s;ctx.stroke();ctx.clip();
  if(visual.ml>1e-9){
    const fy=liquidHeight(pts,clamp(visual.ml/capacity(v))*.93);
    const minX=Math.min(...pts.map(q=>q[0])),maxX=Math.max(...pts.map(q=>q[0])),maxY=Math.max(...pts.map(q=>q[1]));
    ctx.beginPath();ctx.moveTo(minX-2,fy);ctx.quadraticCurveTo(x,fy-visual.wave*s,maxX+2,fy);ctx.lineTo(maxX+2,maxY+2);ctx.lineTo(minX-2,maxY+2);ctx.closePath();
    const liquid=ctx.createLinearGradient(0,fy,0,Math.max(fy+1,maxY));liquid.addColorStop(0,mixHex(visual.color,'#f8ffff',.35));liquid.addColorStop(.45,visual.color);liquid.addColorStop(1,mixHex(visual.color,'#508891',.21));ctx.fillStyle=liquid;ctx.globalAlpha=.9;ctx.fill();ctx.globalAlpha=1;
    ctx.strokeStyle='#8bb9bd';ctx.lineWidth=.9*s;ctx.beginPath();ctx.moveTo(minX-2,fy);ctx.quadraticCurveTo(x,fy-visual.wave*s,maxX+2,fy);ctx.stroke();
    ctx.save();ctx.beginPath();ctx.rect(minX-4,fy-2,maxX-minX+8,maxY-fy+8);ctx.clip();
    for(let j=0;j<visual.solid.length;j++){
      const q=visual.solid[j];if(q.mol<=1e-9)continue;
      const count=Math.min(40,Math.max(4,Math.round(Math.sqrt(q.mol/Math.max(.001,visual.ml/1000))*190)));
      const p=q.p??1,cloud=q.growth>1e-9?Math.sin(Math.PI*p):q.growth< -1e-9?Math.sin(Math.PI*p)*.4:0;
      if(cloud>.05){ctx.fillStyle=q.color;ctx.globalAlpha=cloud*.17;ctx.fillRect(minX,fy,maxX-minX,maxY-fy);ctx.globalAlpha=1;}
      for(let i=0;i<count;i++){
        const cx=minX+(maxX-minX)*(0.10+((i*29+j*13)%77)/100),floor=maxY-3*s-((i*11+j*3)%9)*s;
        const cy=floor-cloud*(floor-fy)*((i*13%29)/32);
        ctx.beginPath();ctx.arc(cx,cy,(1.1+i%3*.55)*s,0,Math.PI*2);ctx.fillStyle=q.color;ctx.globalAlpha=.95;ctx.fill();ctx.strokeStyle='#8d9c94';ctx.lineWidth=.35*s;ctx.stroke();ctx.globalAlpha=1;
      }
    }
    if(motion?.type==='solid-add'&&motion.v===v.id&&visual.p>.30&&visual.p<.89){
      const progress=clamp((visual.p-.30)/.59),p=powderBy[motion.powder];
      for(let i=0;i<17;i++){const k=(progress*1.7+i/17)%1,xx=x+Math.sin(i*2.4+progress)*shape.half*s*.55,yy=fy+(maxY-fy-3*s)*k;
        ctx.globalAlpha=(1-progress)*.8;ctx.beginPath();ctx.arc(xx,yy,(1.8+i%3*.5)*s,0,Math.PI*2);ctx.fillStyle=p.color;ctx.fill();ctx.strokeStyle='#94a89a';ctx.lineWidth=.5*s;ctx.stroke();ctx.globalAlpha=1;
      }
    }
    if(visual.gas>1e-8&&visual.p>.35&&visual.p<1){
      const pp=clamp((visual.p-.35)/.65),n=Math.min(20,Math.max(4,Math.round(Math.sqrt(visual.gas)*930)));
      for(let i=0;i<n;i++){const t=(pp*2.2+i*.17)%1,cx=x+((i*19%70)-35)*s+Math.sin(t*8+i)*2*s,cy=maxY-4*s-(maxY-fy-6*s)*t;
        ctx.beginPath();ctx.arc(cx,cy,(1.7+i%4*.7)*s,0,Math.PI*2);ctx.globalAlpha=Math.sin(Math.PI*t)*Math.sin(Math.PI*pp)*.94;ctx.fillStyle='#f6ffff80';ctx.fill();ctx.strokeStyle='#629da7';ctx.lineWidth=.9*s;ctx.stroke();ctx.globalAlpha=1;}
    }
    ctx.restore();
  }
  // Highlights follow the glass, not the liquid.
  ctx.strokeStyle='#ffffffb8';ctx.lineWidth=2.8*s;line(ctx,[transform([shape.poly[0][0]+4,-shape.height+12]),transform([shape.poly[0][0]+4,-20])],'#ffffffa0',2.2*s);
  ctx.restore();
  // Rim, tick marks, and small etched capacity.
  const rim=v.type==='beaker'?[[-54,-125],[56,-125]]:[[-shape.rim-2,-136],[shape.rim+2,-136]];
  line(ctx,rim.map(transform),'#729a9d',2*s);
  for(let i=0;i<5;i++){
    const yy=-18-i*19,xx=v.type==='flask'?Math.max(15,47-i*8):v.type==='tube'?17:48;
    line(ctx,[[xx-10-(i%2)*4,yy],[xx-2,yy]].map(transform),'#789e9b',.8*s);
  }
  if(v.type==='tube'&&!ghost&&!angle)line(ctx,[[x-24*s,y-58*s],[x-18*s,y-58*s],[x+18*s,y-58*s],[x+24*s,y-58*s]],'#9ab3a4',2.1*s);
  if(!angle&&v.type==='beaker'){
    ctx.save();ctx.beginPath();ctx.ellipse(x,y-shape.height*s,shape.rim*s,3.2*s,0,0,Math.PI*2);ctx.strokeStyle='#83a7a5';ctx.lineWidth=1.1*s;ctx.stroke();
    line(ctx,[[x-shape.rim*s*.79,y-3*s],[x+shape.rim*s*.79,y-3*s]],'#8aada8',1.05*s);ctx.restore();
  }else if(!angle){
    ctx.beginPath();ctx.ellipse(x,y-shape.height*s,shape.rim*s,2.4*s,0,0,Math.PI*2);ctx.strokeStyle='#86a8a3';ctx.lineWidth=1*s;ctx.stroke();
  }
  if(!angle)text(ctx,capacity(v)+' mL',x,y-44*s,8*s,'#7c9992');
  if(!ghost){
    if(heatKind('heater')?.target===v.id&&!angle)text(ctx,vName(v)+' · '+fmt(visual.ml,1)+' mL',x,y-shape.height*s-16*s,10*s,'#365f54','center','650');
    else{text(ctx,vName(v),x,y+17*s,11*s,'#2f5953','center','650');text(ctx,fmt(visual.ml,1)+' mL',x,y+30*s,10*s,'#718b83');}
  }
  return {mouth:transform([angle>=0?shape.rim:-shape.rim,-shape.height]),pts};
}
function drawStand(t,g){
  const {x,y,s}=g,c=ctx;c.save();c.translate(x,y);c.scale(s,s);
  const active=selection.kind==='t'&&selection.id===t.id;
  if(active){rr(c,-16,-315,32,322,5);c.strokeStyle='#59a895';c.setLineDash([4,3]);c.lineWidth=1.2;c.stroke();c.setLineDash([]);}
  polygon(c,[[-25,-7],[27,-7],[38,3],[36,8],[-34,8],[-38,3]]);c.fillStyle='#657f76';c.fill();c.strokeStyle='#43645b';c.lineWidth=1.4;c.stroke();
  rr(c,-4,-310,8,303,3);c.fillStyle='#a6b8b0';c.fill();c.strokeStyle='#73958a';c.stroke();line(c,[[-1,-305],[-1,-12]],'#e7f0ea',1.5);
  const v=vBy(t.target),op=v&&mouthTool(v),clampY=op?.kind==='funnel'?-(vesselShape(v).height+42):-255,armX=op?.kind==='funnel'?65+Math.max(6,vesselShape(v).rim-9):65;
  rr(c,-8,clampY-7,16,14,3);c.fillStyle='#557e70';c.fill();
  line(c,[[7,clampY],[armX,clampY]],'#789e90',6);c.beginPath();c.ellipse(armX,clampY,8,5,0,0,Math.PI*2);c.strokeStyle='#5e8578';c.lineWidth=2;c.stroke();c.restore();
}
function drawTool(t,g,p){
  if(t.kind==='gasline'){paintGasCell(t,g,p);return;}
  const c=ctx,{x,y,s}=g;c.save();c.translate(x,y);c.scale(s,s);
  const active=selection.kind==='t'&&selection.id===t.id;
  const ww=g.w/s,hh=g.h/s;
  if(active){rr(c,-ww/2-5,-hh-5,ww+10,hh+10,7);c.fillStyle='#e1f3e760';c.fill();c.strokeStyle='#55a593';c.lineWidth=1.1;c.setLineDash([4,3]);c.stroke();c.setLineDash([]);}
  const col=byReagent[t.reagent]?.color||'#b5dbdf',f=clamp(t.left/(TOOL_CAPACITY[t.kind]||1));
  if(t.kind==='dropper'){
    rr(c,-10,-104,20,24,8);c.fillStyle='#4d786c';c.fill();c.strokeStyle='#3b6258';c.stroke();
    polygon(c,[[-7,-80],[7,-80],[5,-26],[0,0],[-5,-26]]);c.fillStyle='#e4f2ef';c.fill();c.strokeStyle='#749c9b';c.lineWidth=1.3;c.stroke();
    if(f>0){polygon(c,[[-4,-26-50*f],[4,-26-50*f],[3,-26],[0,-5],[-3,-26]]);c.fillStyle=col;c.fill();}
    line(c,[[-4,-75],[-3,-32]],'#fff',1.5);
  }else if(t.kind==='burette'){
    rr(c,-8,-168,16,139,4);c.fillStyle='#e2f1ed';c.fill();c.strokeStyle='#719d98';c.lineWidth=1.3;c.stroke();
    if(f>0){c.fillStyle=col;c.fillRect(-6,-31-135*f,12,135*f);}
    for(let i=0;i<=25;i++)line(c,[[i%5===0?-3:1,-164+i*5.2],[7,-164+i*5.2]],'#749b94',.65);
    line(c,[[-5,-164],[-5,-34]],'#fff',1.3);
    line(c,[[0,-29],[0,-22],[0,-12],[0,-1]],'#719d9b',3.2);
    rr(c,-9,-26,18,10,3);c.fillStyle='#dae8e0';c.fill();c.strokeStyle='#719d91';c.stroke();
    const open=motion?.tool===t.id&&motion.type==='instrument'&&p<.7;
    c.save();c.translate(0,-21);c.rotate(open?Math.PI/2:0);rr(c,-18,-2,36,4,2);c.fillStyle='#4b7d6c';c.fill();c.restore();
    if(currentStep(t)==='funnel'){polygon(c,[[-17,-190],[17,-190],[4,-173],[4,-168],[-4,-168],[-4,-173]]);c.fillStyle='#e4f1ec';c.fill();c.strokeStyle='#729d97';c.stroke();}
  }else if(t.kind==='funnel'){
    polygon(c,[[-35,-70],[35,-70],[7,-28],[7,-4],[-7,0],[-7,-28]]);c.fillStyle='#e1f0ee';c.fill();c.strokeStyle='#779f9c';c.lineWidth=1.4;c.stroke();
    if(t.step>0){polygon(c,[[-29,-66],[29,-66],[0,-29]]);c.fillStyle=t.step>=2?'#f2f1dd':'#fdfcf2';c.fill();c.strokeStyle='#c6c6ad';c.lineWidth=1;c.stroke();}
    if(t.residue.length){polygon(c,[[-17,-53],[17,-53],[0,-31]]);c.fillStyle=solids.find(q=>q.id===t.residue[0].id)?.color||'#dbc88c';c.fill();c.strokeStyle='#b7b6a4';c.stroke();}
    line(c,[[-35,-70],[35,-70]],'#719d98',1.6);
  }else{
    // Explicitly not a depiction of a sealed laboratory vessel or physical gas line.
    rr(c,-40,-38,80,35,9);c.fillStyle='#e5f0e8';c.fill();c.strokeStyle='#8eada0';c.stroke();text(c,'CO₂ · 虚拟阀',0,-21,10,'#547d6d');
  }
  c.restore();
  if(!g.attached)text(c,T_NAMES[t.kind],x,y+12*s,10*s,'#607f75');
}
function transferPose(m,p){
  if(!m?.source)return null;
  const src=vBy(m.source),dst=vBy(m.v);if(!src||!dst)return null;
  const a=vGeom(src),b=vGeom(dst),s=a.s,shape=a.shape;
  const funnel=m.type==='filter'?tBy(m.tool):null;
  const fg=funnel?toolGeo(funnel):null;
  const endX=fg?fg.x:b.x,endY=fg?fg.y-fg.h+8*s:b.mouthY+4*s;
  const side=endX>view.w*.53?1:-1,angle=(m.angle||70)*side,rad=angle*Math.PI/180;
  const dx=shape.rim*side,dy=-shape.height/2;
  const offX=(dx*Math.cos(rad)-dy*Math.sin(rad))*s,offY=(dx*Math.sin(rad)+dy*Math.cos(rad))*s;
  const cx=endX-side*24*s-offX,cy=endY-34*s-offY+shape.height*s/2;
  const lift=ease(p/.20)*(1-ease((p-.80)/.20));
  const g={...a,x:a.x+(cx-a.x)*lift,y:a.y+(cy-a.y)*lift};
  // In narrow displays, keep the moving glass within the frame.
  g.x=clamp(g.x,42*s,view.w-42*s);g.y=clamp(g.y,shape.height*s*.65+8,view.h-22);
  return {src,g,angle:angle*lift,endX,endY,flow:p>.22&&p<.78};
}
function drawBottle(x,y,angle,s,r){
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(s,s);
  polygon(ctx,[[-7,0],[7,0],[7,14],[20,24],[22,32],[22,69],[17,76],[-17,76],[-22,69],[-22,32],[-20,24],[-7,14]]);
  ctx.fillStyle='#e7f2ed';ctx.fill();ctx.strokeStyle='#69958b';ctx.lineWidth=1.4;ctx.stroke();
  rr(ctx,-18,31,36,41,5);ctx.fillStyle=r?.color||'#bbdce1';ctx.fill();rr(ctx,-20,35,40,24,3);ctx.fillStyle='#fbfcf6';ctx.fill();ctx.strokeStyle='#c6d9d0';ctx.stroke();
  text(ctx,r?.label||'试剂',0,47,10,'#31584d','center','650');line(ctx,[[-16,27],[-16,68]],'#fff',1.6);ctx.restore();
}
function bottleGeo(b){const {w,h,s}=view;return {x:clamp(b.x*w,30*s+6,w-30*s-6),y:clamp(b.y*h,Math.min(Math.max(100*s+8,h*.46),h-48),h-48),s};}
function paintStock(b,g){
  const {x,y,s}=g,r=byReagent[b.reagent],f=clamp(b.left/50);
  ctx.save();ctx.translate(x,y);ctx.scale(s,s);
  if(selection.kind==='b'&&selection.id===b.id){rr(ctx,-34,-104,68,112,9);ctx.strokeStyle='#4ca48f';ctx.lineWidth=1.4;ctx.setLineDash([4,4]);ctx.stroke();ctx.setLineDash([]);}
  ctx.fillStyle='#365d5020';ctx.beginPath();ctx.ellipse(0,3,26,4,0,0,Math.PI*2);ctx.fill();
  const shape=[[-10,-90],[10,-90],[10,-78],[24,-68],[28,-60],[28,-8],[23,0],[-23,0],[-28,-8],[-28,-60],[-24,-68],[-10,-78]];
  polygon(ctx,shape);ctx.fillStyle='#e7f2ed';ctx.fill();ctx.strokeStyle='#759d95';ctx.lineWidth=1.5;ctx.stroke();
  ctx.save();polygon(ctx,shape);ctx.clip();ctx.fillStyle=r.color;ctx.globalAlpha=.9;if(f>0)ctx.fillRect(-29,-64*f,58,64*f);ctx.globalAlpha=1;ctx.restore();
  if(b.capped){
    rr(ctx,-13,-97,26,10,2);ctx.fillStyle='#567c70';ctx.fill();
    for(let i=-9;i<=9;i+=3)line(ctx,[[i,-95],[i,-89]],'#92b1a2',.7);
  }else{
    ctx.beginPath();ctx.ellipse(0,-90,10,3,0,0,Math.PI*2);ctx.fillStyle='#b9d6cf';ctx.fill();ctx.strokeStyle='#6f9c94';ctx.lineWidth=1.2;ctx.stroke();
    ctx.beginPath();ctx.ellipse(0,-90,6.7,1.7,0,0,Math.PI*2);ctx.fillStyle='#5e8880';ctx.fill();
  }
  rr(ctx,-25,-57,50,37,4);ctx.fillStyle='#fffff5';ctx.fill();ctx.strokeStyle='#c4d8cc';ctx.stroke();
  text(ctx,r.label,0,-45,r.label.length>7?8:11,'#28584b','center','700');text(ctx,r.name,0,-31,8,'#53796c');
  line(ctx,[[-21,-63],[-21,-59]],'#fff',2);line(ctx,[[-22,-17],[-22,-8]],'#fff',2);
  ctx.restore();text(ctx,fmt(b.left,1)+' mL · '+fmt(b.m,3)+' M',x,y+14*s,9*s,'#4a7468');text(ctx,b.capped?'工作液 · 已盖':'工作液 · 已开盖',x,y+26*s,9*s,'#78958a');if(!b.capped)paintCapRest(b,g);
}

function paintCapRest(b,g){
  const {x,y,s}=g,side=x+66*s<view.w?1:-1,cx=x+side*43*s;
  ctx.save();ctx.translate(cx,y);ctx.scale(s,s);
  rr(ctx,-17,-6,34,10,3);ctx.fillStyle='#f5f2df';ctx.fill();ctx.strokeStyle='#b6c3a9';ctx.lineWidth=1;ctx.stroke();
  rr(ctx,-11,-12,22,10,2);ctx.fillStyle='#5d8073';ctx.fill();
  ctx.beginPath();ctx.ellipse(0,-12,10,3.3,0,0,Math.PI*2);ctx.fillStyle='#bdd2c1';ctx.fill();ctx.strokeStyle='#668a7c';ctx.stroke();
  ctx.restore();
}
// The held bottle uses the same dimensions and label as the work-liquid bottle.
// Its neck is the anchor of the stream; its free surface stays horizontal.
function paintHeldBottle(b,x,y,angle,s,remaining){
  const rad=angle*Math.PI/180,co=Math.cos(rad),si=Math.sin(rad);
  const local=BOTTLE_PROFILE;
  const world=local.map(([a,c])=>[x+(a*co-c*si)*s,y+(a*si+c*co)*s]);
  ctx.save();polygon(ctx,world);
  const grad=ctx.createLinearGradient(x-30*s,y-10*s,x+30*s,y+90*s);
  grad.addColorStop(0,'#e2f0ea');grad.addColorStop(.4,'#f8fdf7');grad.addColorStop(1,'#bfdad2');
  ctx.fillStyle=grad;ctx.fill();ctx.strokeStyle='#719b92';ctx.lineWidth=1.4*s;ctx.stroke();ctx.clip();
  if(remaining>1e-9){
    const f=clamp(remaining/50)*.73,fy=liquidHeight(world,f);
    const lo=Math.min(...world.map(q=>q[0])),hi=Math.max(...world.map(q=>q[0])),bottom=Math.max(...world.map(q=>q[1]));
    ctx.fillStyle=byReagent[b.reagent].color;ctx.globalAlpha=.88;ctx.fillRect(lo-2,fy,hi-lo+4,bottom-fy+2);ctx.globalAlpha=1;
    line(ctx,[[lo-2,fy],[hi+2,fy]],'#8bb6b9',.9*s);
  }
  ctx.restore();
  ctx.save();ctx.translate(x,y);ctx.rotate(rad);ctx.scale(s,s);
  ctx.beginPath();ctx.ellipse(0,0,10,3,0,0,Math.PI*2);ctx.fillStyle='#bdd9d0';ctx.fill();ctx.strokeStyle='#6d9891';ctx.lineWidth=1.1;ctx.stroke();
  ctx.beginPath();ctx.ellipse(0,0,6.5,1.6,0,0,Math.PI*2);ctx.fillStyle='#628a80';ctx.fill();
  rr(ctx,-25,33,50,37,4);ctx.fillStyle='#fefdf2';ctx.fill();ctx.strokeStyle='#c3d8c9';ctx.stroke();
  const r=byReagent[b.reagent];text(ctx,r.label,0,45,r.label.length>7?8:11,'#28584b','center','700');text(ctx,r.name,0,59,8,'#53796c');
  line(ctx,[[-21,28],[-21,31]],'#fff',2);line(ctx,[[-22,73],[-22,82]],'#fff',2);ctx.restore();
}
function handPose(h){
  const v=vBy(h.v),b=bBy(h.b);if(!v||!b)return null;
  const g=vGeom(v),bg=bottleGeo(b),s=g.s;
  const pick=motionSpeed===0?1:ease(h.elapsed/.20);
  const tilt=clamp(h.angle/108);
  const side=h.side;
  const uprightX=g.x+side*(g.half+30*s),uprightY=g.mouthY-12*s;
  const mx=uprightX+(g.x+side*9*s-uprightX)*tilt,my=uprightY+(g.mouthY-32*s-uprightY)*tilt;
  return {x:bg.x+(mx-bg.x)*pick,y:bg.y-90*s+(my-(bg.y-90*s))*pick,angle:-side*h.angle*pick,s,g,b};
}

function paintPourGrip(b,g){
  if(hand||busy()||quick?.b!==b.id||b.capped)return;
  const v=vBy(quick.v);if(!v||!pourAllowed(b,capacity(v)-volume(v),!!mouthTool(v)))return;
  const side=g.x+70*g.s<view.w?1:-1,x=g.x+side*41*g.s,y=g.y-50*g.s,r=14*g.s;
  ctx.save();ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle='#fafff8';ctx.fill();ctx.strokeStyle='#348f79';ctx.lineWidth=1.5*g.s;ctx.stroke();
  ctx.beginPath();ctx.arc(x,y,r*.54,-Math.PI*.85,Math.PI*.48);ctx.strokeStyle='#348f79';ctx.lineWidth=1.7*g.s;ctx.stroke();
  line(ctx,[[x+r*.05,y+r*.53],[x+r*.39,y+r*.6],[x+r*.51,y+r*.24]],'#348f79',1.5*g.s);
  text(ctx,'下拖倾斜',x,y+r+10*g.s,9*g.s,'#337a67');ctx.restore();
  boxes.push({kind:'grip',id:b.id,x:x-r-3,y:y-r-3,w:r*2+6,h:r*2+6,geo:g});
}
function paintHand(now){
  if(!hand)return;
  const pose=handPose(hand);if(!pose)return;
  const {b,g,x,y,s,angle}=pose;
  paintCapRest(b,bottleGeo(b));
  paintHeldBottle(b,x,y,angle,s,b.left-hand.amount);
  const rate=pourRate(hand.angle,b.left-hand.amount),room=capacity(vBy(hand.v))-volume(vBy(hand.v));
  if(rate<=0||hand.amount>=Math.min(b.left,room)-1e-7)return;
  // Gravity-directed stream anchored at the open neck and receiver opening.
  const endX=g.x+hand.side*Math.min(4,g.shape.rim*.25)*s,endY=g.mouthY+6*s;
  const width=(2.2+rate*.28)*s;
  ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+hand.side*2*s,(y+endY)/2,endX,endY);
  ctx.strokeStyle='#68a9bc';ctx.lineWidth=width;ctx.lineCap='round';ctx.stroke();
  ctx.strokeStyle='#e8f8f8';ctx.lineWidth=width*.32;ctx.stroke();
  for(let i=0;i<3;i++){
    const k=(hand.elapsed*3.6+i/3)%1,xx=x+(endX-x)*k,yy=y+(endY-y)*k;
    ctx.beginPath();ctx.ellipse(xx,yy,.8*s,2.2*s,0,0,Math.PI*2);ctx.fillStyle='#f8ffffcf';ctx.fill();
  }
}
function drawEffects(m,p,pose,poseMouth){
  if(!m)return;
  const v=vBy(m.v);if(!v)return;
  const g=vGeom(v),s=g.s, t=tBy(m.tool);
  if(m.type==='settle'&&m.returnPose&&p<.3){
    const b=bBy(m.bottle);if(b){const bg=bottleGeo(b),a=ease(p/.3),r=m.returnPose;
      paintCapRest(b,bg);
      paintHeldBottle(b,r.x+(bg.x-r.x)*a,r.y+(bg.y-90*bg.s-r.y)*a,r.angle*(1-a),bg.s,b.left);
    }
  }else if(m.type==='pour'){
    const side=g.x<view.w/2?1:-1,a=ease(p/.18),b=ease((p-.75)/.25);
    let x=g.x+side*(15+35*(1-a)+28*b)*s,y=g.mouthY-(25+18*(1-a))*s;
    const stock=bBy(m.bottle),sg=stock&&bottleGeo(stock);
    if(sg){const blend=a*(1-b);x=sg.x+(g.x+side*15*s-sg.x)*blend;y=sg.y-90*s+(g.mouthY-25*s-(sg.y-90*s))*blend;}

    if(p>.20&&p<.75){line(ctx,[[x,y],[g.x+side*5*s,g.mouthY-6*s],[g.x,g.mouthY+5*s]],'#79b5c4',4*s);line(ctx,[[x,y],[g.x,g.mouthY+5*s]],'#edf9f7',1*s);}
    ctx.globalAlpha=stock?1:clamp(p/.06)*clamp((1-p)/.16);
    if(stock){paintCapRest(stock,sg);paintHeldBottle(stock,x,y,-side*108*a*(1-b),s,stock.left+(m.to-m.from)*(1-ease(clamp((p-.20)/.55))));}
    else drawBottle(x,y,-side*1.92*a*(1-b),s*.9,byReagent[m.reagent]);ctx.globalAlpha=1;
  }else if(m.type==='instrument'&&t){
    const a=toolGeo(t);for(let i=0;i<2;i++){const q=(p*2+i*.5)%1;ctx.globalAlpha=Math.sin(Math.PI*p);ctx.beginPath();ctx.ellipse(a.x,a.y+(g.mouthY+6*s-a.y)*q,2.4*s,3.4*s,0,0,Math.PI*2);ctx.fillStyle='#78b6c2';ctx.fill();ctx.globalAlpha=1;}
  }else if(m.type==='stir'){
    const a=Math.sin(Math.PI*p),dx=Math.sin(p*Math.PI*7)*7*s;
    ctx.globalAlpha=clamp(a*4);line(ctx,[[g.x+20*s+dx,g.mouthY-34*s],[g.x-4*s+dx,g.y-13*s]],'#7ea5a0',3.4*s);line(ctx,[[g.x+20*s+dx,g.mouthY-34*s],[g.x-4*s+dx,g.y-13*s]],'#f2fcf7',1.1*s);ctx.globalAlpha=1;
  }else if((m.type==='transfer'||m.type==='filter')&&pose&&poseMouth&&pose.flow){
    const a=poseMouth.mouth,end=[pose.endX,pose.endY];
    if(a[1]<end[1]+10*s&&Math.abs(a[0]-end[0])<110*s){
      const start=[a[0],a[1]],mid=[end[0]-pose.angle/Math.abs(pose.angle)*5*s,end[1]-7*s];
      // Glass rod is visibly in contact with the feed stream and receiving lip.
      line(ctx,[start,mid,end],'#709c96',4.0*s);line(ctx,[start,mid,end],'#effaf5',1.4*s);
      line(ctx,[[a[0],a[1]+2*s],[mid[0],mid[1]+2*s],[end[0],end[1]+3*s]],'#81bdc7',2.4*s);
    }
    if(m.type==='filter'&&t){const a=toolGeo(t);line(ctx,[[a.x,a.y],[a.x,g.mouthY+19*s]],'#7ebbc8',2.5*s);}
  }else if(m.type==='filter'&&t){
    const a=toolGeo(t);if(p>.15&&p<.8)line(ctx,[[a.x,a.y],[a.x,g.mouthY+19*s]],'#7ebbc8',2.5*s);
  }else if(m.type==='vent'){
    text(ctx,'CO₂ ↑',g.x+55*s,g.mouthY-15-p*30*s,12*s,'#558b84');
  }
}

function dryGeo(d,ignoreMount=false){
  const {w,h}=view,s=Math.min(view.s,Math.max(.47,w/690));
  const dims={jar:[76,102],spoon:[115,24],dish:[88,24],balance:[144,80],rod:[110,20]};
  const [ww,hh]=dims[d.kind];
  if(d.kind==='dish'&&!ignoreMount&&!(drag?.kind==='d'&&drag.id===d.id&&drag.moved)){
    const b=dryKind('balance');
    if(b?.plate===d.id){const g=dryGeo(b);return {x:g.x,y:g.y-64*s,s,w:ww*s,h:hh*s,mounted:true};}
  }
  return {x:clamp(d.x*w,ww*s/2+6,w-ww*s/2-6),y:clamp(d.y*h,Math.min(Math.max(hh*s+8,h*.46),h-48),h-48),s,w:ww*s,h:hh*s};
}
function paintPowder(c,p,x,y,rx,ry,amount){
  if(!p||!amount)return;
  c.save();c.translate(x,y);
  c.beginPath();c.ellipse(0,0,rx,ry,0,0,Math.PI*2);c.fillStyle=p.color;c.fill();
  c.strokeStyle='#92a79e';c.lineWidth=.6;c.stroke();
  const n=Math.min(28,Math.max(5,Math.round(amount/30)));
  for(let i=0;i<n;i++){
    const a=i*2.39996,r=Math.sqrt((i+.5)/n),xx=Math.cos(a)*r*rx*.91,yy=Math.sin(a)*r*ry*.88;
    polygon(c,[[xx-1.7,yy],[xx,yy-1.6],[xx+2,yy-.5],[xx+.8,yy+1.6]]);
    c.fillStyle=i%3===0?'#ffffff':p.color;c.fill();c.strokeStyle='#92aaa060';c.lineWidth=.55;c.stroke();
  }
  c.restore();
}
function paintDry(d,g,pose={}){
  const c=ctx,{x,y,s}=g,p=powderBy[d.reagent],active=selection.kind==='d'&&selection.id===d.id;
  c.save();c.translate(x,y);c.scale(s,s);
  if(!pose.moving&&!g.mounted){
    c.beginPath();c.ellipse(0,3,g.w/s*.43,3.5,0,0,Math.PI*2);c.fillStyle='#375e5120';c.fill();
  }
  if(active&&!pose.moving){
    rr(c,-g.w/s/2-5,-g.h/s-5,g.w/s+10,g.h/s+12,7);c.strokeStyle='#54a68e';c.lineWidth=1.2;c.setLineDash([4,4]);c.stroke();c.setLineDash([]);
  }
  if(pose.angle)c.rotate(pose.angle*Math.PI/180);
  const glass=c.createLinearGradient(-35,0,35,0);glass.addColorStop(0,'#bdd6cf');glass.addColorStop(.24,'#fafff8');glass.addColorStop(.68,'#e3efea');glass.addColorStop(1,'#9fbfb6');
  if(d.kind==='jar'){
    const shape=[[-28,-91],[28,-91],[28,-78],[34,-70],[34,-7],[29,0],[-29,0],[-34,-7],[-34,-70],[-28,-78]];
    polygon(c,shape);c.fillStyle=glass;c.fill();c.strokeStyle='#779b90';c.lineWidth=1.4;c.stroke();
    c.save();polygon(c,shape);c.clip();if(d.mg){c.fillStyle=p.color;c.fillRect(-33,-5-52*d.mg/10000,66,52*d.mg/10000);paintPowder(c,p,0,-5-52*d.mg/10000,32,4,d.mg);}
    c.restore();
    c.beginPath();c.ellipse(0,-91,28,4,0,0,Math.PI*2);c.fillStyle=d.capped?'#64887b':'#a4c5bb';c.fill();c.strokeStyle='#6b9587';c.stroke();
    if(d.capped){rr(c,-31,-102,62,13,3);c.fillStyle='#54786b';c.fill();for(let i=-26;i<=26;i+=5)line(c,[[i,-99],[i,-91]],'#91b2a2',.7);}
    else{c.beginPath();c.ellipse(0,-91,23,2.6,0,0,Math.PI*2);c.fillStyle='#587c71';c.fill();
      rr(c,40,-4,42,7,3);c.fillStyle='#f1eed9';c.fill();rr(c,45,-13,32,11,2);c.fillStyle='#62877a';c.fill();c.beginPath();c.ellipse(61,-13,14,3,0,0,Math.PI*2);c.fillStyle='#c4d9c8';c.fill();c.strokeStyle='#759b8a';c.stroke();}
    rr(c,-31,-65,62,37,4);c.fillStyle='#fffdf1';c.fill();c.strokeStyle='#c7d8cb';c.stroke();
    text(c,p.label,0,-53,p.label.length>9?8:11,'#2f5e52','center','700');text(c,p.name,0,-39,9,'#527669');
    line(c,[[-27,-74],[-27,-69]],'#ffffff',2);line(c,[[-27,-24],[-27,-9]],'#ffffff',2);
  }else if(d.kind==='spoon'){
    const metal=c.createLinearGradient(0,-18,0,-4);metal.addColorStop(0,'#edf2eb');metal.addColorStop(.5,'#c2d1ca');metal.addColorStop(1,'#87a59a');
    rr(c,-56,-15,91,9,4);c.fillStyle=metal;c.fill();c.strokeStyle='#78958c';c.lineWidth=1.2;c.stroke();
    c.beginPath();c.ellipse(41,-11,16,9,0,0,Math.PI*2);c.fillStyle='#a8bdb4';c.fill();c.strokeStyle='#6f9286';c.stroke();
    c.beginPath();c.ellipse(41,-12,13,6,0,0,Math.PI*2);c.fillStyle='#d4e1da';c.fill();
    paintPowder(c,p,41,-14,11,4,d.mg);
  }else if(d.kind==='dish'){
    c.beginPath();c.ellipse(0,-14,44,11,0,0,Math.PI*2);c.fillStyle='#fbfcf5';c.fill();c.strokeStyle='#8aa69b';c.lineWidth=1.2;c.stroke();
    paintPowder(c,p,0,-14,Math.min(37,10+Math.sqrt(d.mg/3000)*27),Math.min(8,2+Math.sqrt(d.mg/3000)*6),d.mg);
    c.beginPath();c.moveTo(-44,-14);c.quadraticCurveTo(-37,0,0,0);c.quadraticCurveTo(37,0,44,-14);c.quadraticCurveTo(0,-4,-44,-14);
    c.fillStyle='#dce9e2d0';c.fill();c.strokeStyle='#90ada0';c.stroke();
  }else if(d.kind==='balance'){
    rr(c,-71,-45,142,45,8);c.fillStyle='#416b61';c.fill();c.strokeStyle='#31554b';c.stroke();
    polygon(c,[[-71,-44],[-56,-64],[56,-64],[71,-44]]);c.fillStyle='#cadad0';c.fill();c.strokeStyle='#8aab9a';c.stroke();
    c.beginPath();c.ellipse(0,-62,46,10,0,0,Math.PI*2);c.fillStyle='#bacbc1';c.fill();c.strokeStyle='#7a998b';c.stroke();
    c.beginPath();c.ellipse(0,-64,45,9,0,0,Math.PI*2);c.fillStyle='#e3ebe3';c.fill();c.strokeStyle='#8eaa9a';c.stroke();
    rr(c,-56,-33,80,24,4);c.fillStyle='#cde6cc';c.fill();c.strokeStyle='#224e44';c.stroke();
    text(c,((balanceReading(d,dryBy(d.plate))-(motion?.type==='weigh-transfer'&&motion.dryTo===d.plate&&pose.progress<.50?motion.mass:0))/1000).toFixed(3),-19,-21,16,'#254b40','center','700');text(c,'g',18,-21,9,'#355f4d');
    rr(c,33,-31,25,19,4);c.fillStyle='#eff3e7';c.fill();text(c,'TARE',45.5,-21,7.5,'#446d5e','center','700');
  }else if(d.kind==='rod'){
    line(c,[[-52,-7],[52,-16]],'#83aaa2',6);
    line(c,[[-51,-8],[51,-17]],'#e7f4eb',3.4);
    line(c,[[-48,-9],[48,-17]],'#ffffff',1.1);
    if(d.dirty){c.beginPath();c.ellipse(50,-14,3,2,0,0,Math.PI*2);c.fillStyle='#8fc4c8';c.fill();}
  }
  c.restore();
  if(!pose.moving&&!g.mounted){
    text(c,dryName(d),x,y+13*s,10*s,'#325e52','center','650');
    const info=d.kind==='jar'||d.kind==='spoon'||d.kind==='dish'?grams(d.mg):d.kind==='balance'?(d.tare?'已去皮':'未去皮'):d.dirty?'待清洁':'洁净';
    text(c,info,x,y+25*s,9*s,'#69887c');
  }
}
function dryTarget(q,kind,skip){
  const choices=state.dry.filter(d=>d.kind===kind&&d.id!==skip).map(d=>{const g=dryGeo(d);return {id:d.id,x:g.x-g.w/2-5,y:g.y-g.h-9,w:g.w+10,h:g.h+23};});
  const hit=chooseDropTarget(q,choices,21/camera.z);return hit?dryBy(hit.id):null;
}
function paintDryMotion(p){
  const m=motion;if(!m?.dryFrom)return;
  const src=dryBy(m.dryFrom),v=vBy(m.v);if(!src)return;
  const g=dryGeo(src,true),s=g.s,other=dryBy(m.dryTo);
  const dst=other?dryGeo(other):v&&vGeom(v);if(!dst)return;
  const lift=ease(p/.26)*(1-ease((p-.74)/.26));
  let tx,ty,tipX,tipY,angle=0;
  if(m.type==='scoop'){
    tipX=dst.x;tipY=dst.y-92*dst.s+2;
    tx=tipX-41*s;ty=tipY+11*s;
  }else if(m.type==='weigh-transfer'){
    tipX=dst.x;tipY=dst.y-17*dst.s;
    tx=tipX-41*s;ty=tipY-18*s;angle=12*lift;
  }else if(m.type==='solid-add'){
    tipX=dst.x;tipY=dst.mouthY+5*dst.s;
    const side=dst.x>view.w*.53?-1:1;
    tx=tipX+side*32*s;ty=tipY-37*s;angle=-side*26*lift;
  }else return;
  const x=g.x+(tx-g.x)*lift,y=g.y+(ty-g.y)*lift;
  const temp={...src,reagent:m.powder,mg:m.type==='scoop'?(p>.43?src.mg:src.mg-m.mass):(p<.45?m.mass:0)};
  paintDry(temp,{...g,x,y},{moving:true,angle});
  if(m.type!=='scoop'&&p>.30&&p<.74){
    const q=clamp((p-.30)/.44),rad=angle*Math.PI/180;
    // Particles originate at the actual bowl/lip of the moving implement.
    const ax=src.kind==='spoon'?41:Math.sign(angle||1)*40,ay=src.kind==='spoon'?-12:-12;
    const mx=x+(ax*Math.cos(rad)-ay*Math.sin(rad))*s,my=y+(ax*Math.sin(rad)+ay*Math.cos(rad))*s;
    for(let i=0;i<12;i++){
      const k=(q*2+i/12)%1,xx=mx+(tipX-mx)*k+Math.sin(i*3)*2*s*k,yy=my+(tipY-my)*k*k;
      ctx.globalAlpha=Math.sin(Math.PI*k)*.9;ctx.fillStyle=powderBy[m.powder].color;
      ctx.beginPath();ctx.arc(xx,yy,(1.3+i%3*.48)*s,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#8b9d91';ctx.lineWidth=.5*s;ctx.stroke();ctx.globalAlpha=1;
    }
  }
}
function renderCanvas(now=performance.now()){
  if(!view)measure();
  const {w,h,d,s}=view;ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h);
  ctx.fillStyle='#eef4ef';ctx.fillRect(0,0,w,h);
  ctx.save();ctx.translate(camera.x,camera.y);ctx.scale(camera.z,camera.z);
  const wall=ctx.createLinearGradient(0,0,0,h-48);wall.addColorStop(0,'#f8faf6');wall.addColorStop(1,'#eaf2ed');ctx.fillStyle=wall;ctx.fillRect(0,0,w,h);
  // Subtle drafting grid and clean, grounded workbench.
  const seam=h*.38;
  // Wide worktop plane rather than a floating instrument canvas.
  ctx.fillStyle='#dce6df';for(let x=12;x<w;x+=26)for(let y=12;y<seam-12;y+=26)ctx.fillRect(x,y,.85,.85);
  const work=ctx.createLinearGradient(0,seam,0,h-48);work.addColorStop(0,'#e4ede5');work.addColorStop(.48,'#edf3eb');work.addColorStop(1,'#f0f4e9');
  ctx.fillStyle=work;ctx.fillRect(0,seam,w,h-seam-48);line(ctx,[[0,seam],[w,seam]],'#d0dfd4',1.3);
  const grad=ctx.createLinearGradient(0,h-48,0,h);grad.addColorStop(0,'#d4e2d9');grad.addColorStop(1,'#b9cec1');
  ctx.fillStyle=grad;ctx.fillRect(0,h-48,w,48);line(ctx,[[0,h-48],[w,h-48]],'#b5cbbf',1.5);
  let p=motion?clamp((now-motion.start)*motion.speed/motion.duration):1;
  if(motion&&p>.48&&pending()){
    motion.hold=motion.hold??(motion.start+.48*motion.duration/motion.speed);
    p=.48;
  }else if(motion?.hold!==undefined){
    motion.start+=now-motion.hold;delete motion.hold;p=.48;
  }
  boxes=[];
  const pose=transferPose(motion,p);
  const prepWaste=motion?.type==='prep'&&['clean','condition','purge'].includes(motion.event)&&tBy(motion.tool)?.kind==='burette'&&p<1;
  for(const a of state.heat.items.filter(a=>a.kind==='heater')){const g=heatGeo(a);paintHeat(a,g,now);boxes.push(heatBox(a,g));}
  for(const t of state.tools.filter(t=>t.kind==='stand')){const g=toolGeo(t);drawStand(t,g);boxes.push({kind:'t',id:t.id,x:g.x-18*s,y:g.y-g.h,w:36*s,h:g.h+12*s,geo:g});}
  let poseMouth=null;
  for(const v of state.vessels){
    const g=vGeom(v),visual=currentVisual(v,p);
    if(pose?.src.id===v.id){poseMouth=paintVessel(v,pose.g,visual,pose.angle,true);}
    else if(prepWaste&&motion.v===v.id){const shift=(g.x<view.w*.55?1:-1)*Math.min(140*s,view.w*.26),xx=clamp(g.x+shift,g.half+8,w-g.half-8);paintVessel(v,{...g,x:xx},visual);}
    else{paintVessel(v,g,visual);boxes.push({kind:'v',id:v.id,x:g.x-g.half-10,y:g.mouthY-8,w:2*g.half+20,h:g.shape.height*s+36,geo:g});}
  }
  for(const t of state.tools.filter(t=>t.kind!=='stand')){
    const g=toolGeo(t);drawTool(t,g,p);boxes.push({kind:'t',id:t.id,x:g.x-g.w/2-6,y:g.y-g.h-6,w:g.w+12,h:g.h+18,geo:g});
  }
  for(const a of state.heat.items.filter(a=>a.kind==='probe')){const g=heatGeo(a);paintHeat(a,g,now);boxes.push(heatBox(a,g));}
  for(const b of state.bottles){
    if(hand?.b===b.id||motion?.bottle===b.id&&(motion.type==='settle'?p<.3:p<1))continue;
    const g=bottleGeo(b);paintStock(b,g);boxes.push({kind:'b',id:b.id,x:g.x-34*s,y:g.y-102*s,w:68*s,h:132*s,geo:g});paintPourGrip(b,g);
  }
  for(const d of [...state.dry].sort((a,b)=>(a.kind==='balance'?-1:a.kind==='dish'?1:0)-(b.kind==='balance'?-1:b.kind==='dish'?1:0))){
    if(motion?.dryFrom===d.id||motion?.rod===d.id)continue;
    const g=dryGeo(d);
    const visual=motion?.type==='weigh-transfer'&&motion.dryTo===d.id&&p<.50?{...d,mg:d.mg-motion.mass}:d;
    paintDry(visual,g,{progress:p});
    boxes.push({kind:'d',id:d.id,x:g.x-g.w/2-5,y:g.y-g.h-5,w:g.w+10,h:g.h+15,geo:g});
  }
  paintDryMotion(p);
  paintHeatEffects(now);
  if(prepWaste){
    const v=vBy(motion.v),g=vGeom(v),t=tBy(motion.tool),a=toolGeo(t);
    const top=g.mouthY+8*s,base=g.y;
    ctx.save();polygon(ctx,[[a.x-27*s,top],[a.x+27*s,top],[a.x+23*s,base],[a.x-23*s,base]]);ctx.fillStyle='#e9f0e7';ctx.fill();ctx.strokeStyle='#7b9e8d';ctx.lineWidth=1.5*s;ctx.stroke();
    ctx.fillStyle='#b4cfb8';ctx.fillRect(a.x-22*s,base-12*s*p,44*s,12*s*p);
    text(ctx,'独立废液',a.x,(top+base)/2,9*s,'#60816b');
    const q=(p*3)%1;ctx.beginPath();ctx.ellipse(a.x,a.y+(top+7*s-a.y)*q,2.3*s,3.5*s,0,0,Math.PI*2);ctx.fillStyle='#80b5c0';ctx.fill();ctx.restore();
  }
  drawEffects(motion,p,pose,poseMouth);paintHand(now);ctx.restore();
  if(heatRun){$('motion-label').hidden=false;$('motion-label').textContent=(heatRun.power?'加热':'自然冷却')+' · '+fmt(heatReadoutTemp,1)+' ℃';}
  if(hand){$('motion-label').hidden=false;$('motion-label').textContent='倾斜 '+Math.round(hand.angle)+'° · '+fmt(hand.amount,2)+' mL';}
  if(motion){
    const labels={scoop:'药匙取样', 'weigh-transfer':'转移至称量皿', 'solid-add':'固体加入 · 溶解示意',settle:'混合与平衡计算',pour:'倾倒试剂',transfer:'沿玻璃棒转移',instrument:'滴加 · 逐步计算',filter:'重力过滤 · 理想近似',stir:'轻柔搅拌',prep:motion.caption||'准备仪器',vent:'虚拟气相排出','gas-sample':'CO₂ 双气室平衡 · 取样'};
    const r=entry(vBy(motion.v)),old=motion.before;
    let label=motion.hold!==undefined?'正在重新求解':labels[motion.type]||'实验操作';
    if(p>.48&&p<1&&r?.status==='ok'&&['pour','instrument','transfer','filter','settle','solid-add'].includes(motion.type)){
      const delta=(r.gas?.[0]?.mol||0)-(old?.gas?.[0]?.mol||0);
      if(delta>1e-8)label='CO₂ 气相增加 · 示意';
      else if(r.solid.some(q=>q.mol>(old?.solid?.find(a=>a.id===q.id)?.mol||0)+1e-9))label='沉淀生成 · 示意';
      else if(old?.solid?.some(q=>q.mol>(r.solid.find(a=>a.id===q.id)?.mol||0)+1e-9))label='沉淀溶解 · 示意';
    }
    $('motion-label').hidden=false;if($('motion-label').textContent!==label)$('motion-label').textContent=label;
    if(p>=1&&!pending()){motion=null;$('motion-label').hidden=true;refresh(false);schedulePaint();}
  }
}
function schedulePaint(){if(raf)return;raf=requestAnimationFrame(paintTick);}
function paintTick(now){raf=0;if(hand)tickHand(now);if(heatRun)tickHeat(now);renderCanvas(now);if(heatRun||hand||drag||libDrag||panning||motion&&motion.hold===undefined&&(now-motion.start)*motion.speed<motion.duration)schedulePaint();}
const resizeObserver=new ResizeObserver(()=>{measure();positionQuick();schedulePaint();});
resizeObserver.observe(stage);measure();
function screenPos(e){return clientToScene(e.clientX,e.clientY,canvas.getBoundingClientRect(),view.w,view.h);}
function pos(e){return screenToWorld(screenPos(e),camera);}
function dropV(q){
  const targets=state.vessels.map(v=>{const g=vGeom(v);return {id:v.id,x:g.x-g.half-8,y:g.mouthY-10,w:g.half*2+16,h:g.shape.height*g.s+45};});
  const found=chooseDropTarget(q,targets,36/camera.z);
  return found?vBy(found.id):null;
}
function inStage(q){const p=worldToScreen(q,camera);return p.x>=0&&p.x<=view.w&&p.y>=0&&p.y<=view.h;}
function hit(x,y){return [...boxes].reverse().find(q=>x>=q.x&&x<=q.x+q.w&&y>=q.y&&y<=q.y+q.h);}
function nearV(x,y,kind){
  let best=null,dist=Infinity;
  for(const v of state.vessels){const g=vGeom(v),yy=kind==='stand'?g.y:g.mouthY;
    const d=Math.hypot(x-g.x,y-yy);
    if(d<dist&&d<Math.max(60,80*view.s)){best=v;dist=d;}
  }return best;
}
function selectB(b){if(!b||hand)return;if(!thermalLock())heatOpen=false;closeQuick();selection={kind:'b',id:b.id};mode='bottle';chosen=b.reagent;refresh(true);renderLibrary(false);schedulePaint();}
function startDrag(e){
  if(hand)return;
  if((panMode&&e.button===0)||e.button===1){e.preventDefault();const p=screenPos(e);panning={ptr:e.pointerId,x:p.x,y:p.y};canvas.setPointerCapture?.(e.pointerId);return;}
  if(e.button!==0)return;
  const q=pos(e),obj=hit(q.x,q.y);if(!obj)return;
  if(obj.kind==='grip'){e.preventDefault();if(startHand(e.pointerId,screenPos(e)))canvas.setPointerCapture?.(e.pointerId);return;}
  if(obj.kind==='v')selectV(vBy(obj.id));else if(obj.kind==='b')selectB(bBy(obj.id));else if(obj.kind==='d')selectDry(dryBy(obj.id));else if(obj.kind==='h')selectHeat(heatBy(obj.id));else selectT(tBy(obj.id));
  if(busy())return;
  const item=obj.kind==='v'?vBy(obj.id):obj.kind==='b'?bBy(obj.id):obj.kind==='d'?dryBy(obj.id):obj.kind==='h'?heatBy(obj.id):tBy(obj.id);
  const gg=obj.geo;
  const capHit=obj.kind==='b'&&Math.abs(q.x-gg.x)<17*gg.s&&q.y>=gg.y-104*gg.s&&q.y<=gg.y-78*gg.s;
  const controlHit=obj.kind==='t'&&(item.kind==='gasline'&&Math.abs(q.x-gg.x)<17*gg.s&&Math.abs(q.y-(gg.y-gg.h+17*gg.s))<12*gg.s||item.kind==='burette'&&Math.abs(q.y-(gg.y-21*gg.s))<10*gg.s||item.kind==='dropper'&&Math.abs(q.y-(gg.y-92*gg.s))<15*gg.s);
  drag={kind:obj.kind,id:obj.id,ptr:e.pointerId,sx:q.x,sy:q.y,dx:q.x-gg.x,dy:q.y-gg.y,before:copy(state),moved:false,capHit,controlHit};
  canvas.setPointerCapture?.(e.pointerId);schedulePaint();
}
function moveDrag(e){
  if(hand?.manual&&e.pointerId===hand.ptr){const p=screenPos(e);hand.targetAngle=clamp((p.y-hand.origin.y)*2,0,180);schedulePaint();return;}
  if(panning&&e.pointerId===panning.ptr){const p=screenPos(e);camera=panCamera(camera,p.x-panning.x,p.y-panning.y,view.w,view.h);panning.x=p.x;panning.y=p.y;positionQuick();schedulePaint();return;}
  if(!drag||e.pointerId!==drag.ptr)return;const q=pos(e),d=drag;
  if(Math.hypot(q.x-d.sx,q.y-d.sy)>5)d.moved=true;if(!d.moved)return;
  const obj=d.kind==='v'?vBy(d.id):d.kind==='b'?bBy(d.id):d.kind==='d'?dryBy(d.id):d.kind==='h'?heatBy(d.id):tBy(d.id);if(!obj)return;
  const x=q.x-d.dx,y=q.y-d.dy;
  obj.x=clamp(x/view.w);obj.y=clamp(y/view.h);
  if(d.kind==='h'){
    obj.target=null;hover=dropV(q);$('drag-label').hidden=false;$('drag-label').textContent=hover?'松开：连接 '+vName(hover):'松开：放置 '+HEAT_NAMES[obj.kind];
  }
  if(d.kind==='d'){
    hover=dropV(q);$('drag-label').hidden=false;$('drag-label').textContent=dryDragHint(obj,q);
  }
  if(d.kind==='b'){
    hover=dropV(q);$('drag-label').hidden=false;$('drag-label').textContent=hover?'松开：向 '+vName(hover)+' 加液':'松开：放置工作液瓶';
  }
  if(d.kind==='t'){
    if(obj.kind==='gasline'){
      const target=dropV(q);hover=!obj.target&&target&&validConnection(obj,target)?target:null;
      $('drag-label').hidden=false;$('drag-label').textContent=hover?'松开：连接 '+vName(hover):'松开：移动集气室';
      schedulePaint();return;
    }
    obj.target=null;
    const g=toolGeo(obj),v=nearV(g.x,g.y,obj.kind);
    hover=v&&validConnection(obj,v)?v:null;
    $('drag-label').hidden=false;$('drag-label').textContent=hover?'松开：连接 '+vName(hover):'拖到容器口附近连接';
  }
  schedulePaint();
}
function endDrag(e,cancel=false){
  if(hand?.manual&&e.pointerId===hand.ptr){finishHand();return;}
  if(panning&&e.pointerId===panning.ptr){panning=null;schedulePaint();return;}
  if(!drag||e.pointerId!==drag.ptr)return;
  const d=drag,q=pos(e);drag=null;hover=null;$('drag-label').hidden=true;
  // Release coordinate is authoritative, even if the browser coalesced the last move.
  if(!cancel&&Math.hypot(q.x-d.sx,q.y-d.sy)>5)d.moved=true;
  if(cancel){state=d.before;repairSelection();refresh(true);schedulePaint();return;}
  if(d.moved){
    const obj=d.kind==='v'?vBy(d.id):d.kind==='b'?bBy(d.id):d.kind==='d'?dryBy(d.id):d.kind==='h'?heatBy(d.id):tBy(d.id);
    if(obj&&d.kind==='h'){
      const before=d.before.heat.items.find(a=>a.id===obj.id);
      Object.assign(obj,before);
      const target=inStage(q)?dropV(q):null;
      if(target){attachHeat(obj,target);schedulePaint();return;}
      obj.target=null;obj.x=clamp((q.x-d.dx)/view.w);obj.y=clamp((q.y-d.dy)/view.h);
    }
    if(obj&&d.kind==='d'){
      const original=d.before.dry.find(a=>a.id===obj.id);
      obj.x=original.x;obj.y=original.y;
      if(inStage(q)&&dropDry(obj,q)){schedulePaint();return;}
      const balance=dryKind('balance');if(balance?.plate===obj.id){balance.plate=null;balance.tare=null;}
      obj.x=clamp((q.x-d.dx)/view.w);obj.y=clamp((q.y-d.dy)/view.h);
    }
    if(obj&&d.kind==='b'){
      const target=inStage(q)?dropV(q):null;
      if(target){const orig=d.before.bottles.find(b=>b.id===obj.id);Object.assign(obj,{x:orig.x,y:orig.y});selectV(target);openQuick(byReagent[obj.reagent],target,obj);return;}
      obj.x=clamp((q.x-d.dx)/view.w);obj.y=clamp((q.y-d.dy)/view.h);
    }
    if(obj&&d.kind==='v'){obj.x=clamp((q.x-d.dx)/view.w);obj.y=clamp((q.y-d.dy)/view.h);}
    if(obj&&d.kind==='t'&&obj.kind==='gasline'){
      obj.x=clamp((q.x-d.dx)/view.w);obj.y=clamp((q.y-d.dy)/view.h);
      const target=inStage(q)?dropV(q):null;
      if(!obj.target&&target&&validConnection(obj,target)){obj.target=target.id;state.selected=target.id;if(Math.abs(obj.x-target.x)<.23)obj.x=target.x<.5?.77:.23;obj.y=.89;}
    }else if(obj&&d.kind==='t'){
      obj.x=clamp((q.x-d.dx)/view.w);obj.y=clamp((q.y-d.dy)/view.h);obj.target=null;
      const g=toolGeo(obj),v=nearV(g.x,g.y,obj.kind);
      if(v&&validConnection(obj,v)){obj.target=v.id;state.selected=v.id;}
    }
    undo.push(d.before);undo=undo.slice(-80);redo=[];note('移动 '+(d.kind==='v'?vName(obj):d.kind==='b'?bName(obj):d.kind==='d'?dryName(obj):d.kind==='h'?HEAT_NAMES[obj.kind]:tName(obj))+(d.kind==='t'&&obj.target?' 并连接':''));
    save();refresh(true);
  }else if(d.kind==='h'){
    const a=heatBy(d.id);if(a)selectHeat(a);
  }else if(d.kind==='d'){
    const item=dryBy(d.id),g=item&&dryGeo(item);
    if(item?.kind==='jar'&&Math.abs(q.x-g.x)<34*g.s&&q.y<g.y-80*g.s)toggleDryCap(item);
    else if(item?.kind==='balance'&&q.x>g.x+30*g.s&&q.y>g.y-36*g.s&&q.y<g.y-5*g.s)dryAct('tare');
  }else if(d.capHit){const b=bBy(d.id);if(b)toggleCap(b);}
  else if(d.controlHit){const t=tBy(d.id);if(t?.kind==='gasline')collectGas(t);else if(t&&currentStep(t)==='run')deliver(t,Number(draft.step)||(t.kind==='dropper'?.05:.2));else toast('请先完成仪器准备步骤。');}
  schedulePaint();
}
canvas.addEventListener('pointerdown',startDrag);canvas.addEventListener('pointermove',moveDrag);
canvas.addEventListener('wheel',e=>{if(hand||drag||libDrag)return;e.preventDefault();const p=screenPos(e);setZoom(camera.z*Math.exp(-e.deltaY*.0015),p);},{passive:false});
canvas.addEventListener('pointerup',e=>endDrag(e));canvas.addEventListener('pointercancel',e=>endDrag(e,true));canvas.addEventListener('lostpointercapture',e=>{if(hand?.manual&&hand.ptr===e.pointerId||drag&&drag.ptr===e.pointerId||panning&&panning.ptr===e.pointerId)endDrag(e,true);});

// Context-sensitive controls: only selected object's current action is shown.
const ctxEl=$('context');
const opt=(value,label,sel)=>`<option value="${esc(value)}"${value===sel?' selected':''}>${esc(label)}</option>`;
const reagentOptions=sel=>reagents.map(r=>opt(r.id,r.name+' · '+r.label,sel)).join('');
const vesselOptions=(vs,sel,placeholder='选择容器')=>opt('',placeholder,sel)+vs.map(v=>opt(v.id,vName(v),sel)).join('');
function field(label,key,type='number',attrs=''){
  return `<label>${label}<input data-field="${key}" type="${type}" value="${esc(draft[key]??'')}" ${attrs}></label>`;
}
function selectField(label,key,options,disabled=false){
  return `<label>${label}<select data-field="${key}" ${disabled?'disabled':''}>${options}</select></label>`;
}
const action=(name,label,disabled=false,primary=false)=>`<button data-action="${name}" ${disabled?'disabled':''} ${primary?'class="primary"':''}>${label}</button>`;
const fields=contents=>`<div class="ctx-fields">${contents}</div>`;
const actions=contents=>`<div class="ctx-actions">${contents}</div>`;
function ensureDraft(v,t){
  const key=t?`t:${t.id}:${t.step}:${t.reagent}:${t.target}`:`v:${v.id}:${mode}:${chosen}`;
  if(draftKey===key)return;
  const old=draft,wasSame=draftKey.startsWith(t?`t:${t.id}:`:`v:${v.id}:`);
  draftKey=key;
  draft=t?{r:t.reagent,m:String(t.m),fill:String(t.kind==='dropper'?5:50),step:t.kind==='dropper'?'.05':'.20',count:'10',target:t.target||'',source:'',...((wasSame&&old.step)?{step:old.step,count:old.count}:{} )}
    :{r:chosen,m:String(byReagent[chosen].stock),ml:'5',target:'',angle:'70'};
}
function heading(name,sub,tag=''){return `<div class="ctx-head"><div><h3>${esc(name)}</h3><small>${esc(sub)}</small></div>${tag?`<span class="ctx-tag">${esc(tag)}</span>`:''}</div>`;}
function vContext(v){
  const b=busy(),r=byReagent[chosen],connected=mouthTool(v);
  if(mode==='transfer'){
    const targets=state.vessels.filter(q=>q!==v&&!q.gas&&!mouthTool(q));
    if(!targets.some(q=>q.id===draft.target))draft.target=targets[0]?.id||'';
    const dst=vBy(draft.target),invalid=!isSolved(v)||v.gas||!!connected||!dst;
    return heading('转移液体',vName(v)+' · 沿玻璃棒缓慢引流')+
      '<p class="procedure">选择接收容器与体积。系统自动对准瓶口并播放倾斜、引流动画；按均匀悬浊液近似转移。</p>'+
      fields(selectField('接收容器','target',vesselOptions(targets,draft.target))+field('体积 / mL','ml','number',`min=".01" max="${fmt(Math.max(0,volume(v)),3)}" step=".5"`)+
      `<label>倾斜角度 <span id="angle-text">${esc(draft.angle)}°</span><input data-field="angle" type="range" min="55" max="90" value="${esc(draft.angle)}"></label>`+
      action('transfer-do','倾倒',b||invalid,true))+actions(action('back','返回',b));
  }
  return heading('加入药品',vName(v)+' · '+r.name,fmt(volume(v),1)+' / '+capacity(v)+' mL')+
    fields(selectField('药品','r',reagentOptions(chosen))+
    field('浓度 / mol·L⁻¹','m','number',`min="0" max=".5" step=".005" ${r.id==='water'?'disabled':''}`)+
    field('体积 / mL','ml','number',`min=".01" max="${Math.max(0,capacity(v)-volume(v))}" step=".5"`)+action('add-dose','倾倒加入',b||!!connected,true))+
    (connected?`<p class="procedure">瓶口已连接 ${esc(T_NAMES[connected.kind])}。请通过该仪器操作或先断开。</p>`:'')+
    actions(action('stir','搅拌',b||!volume(v)||!!connected)+action('transfer','转移液体',b||!volume(v)||v.gas||!!connected||state.vessels.length<2)+action('choose-tool','添加器材',b)+action('heat-open','热学操作',b||!heatEligible(v))+(v.type==='flask'&&v.gas?action('add-gasline','连接集气装置',b||!!connected):'')+action('remove-v','移除容器',b||state.vessels.length<2));
}
function toolContext(t){
  const v=vBy(t.target),b=busy(),supported=preparationAllowed(t,hasStand(v)),step=currentStep(t);
  const title=heading(tName(t),v?'连接到 '+vName(v):'尚未连接容器',t.kind==='stand'?'支撑仪器':t.kind==='gasline'?'虚拟 CO₂ 取样':step?stepName[step]:'仪器');
  const link=fields(selectField('连接位置','target',vesselOptions(t.kind==='gasline'?state.vessels.filter(q=>q.gas&&q.type==='flask'):state.vessels,t.target||'','未连接'),b)+action('detach','断开',b||!v)+action('remove-t','移除',b));
  if(t.kind==='stand')return title+link+`<p class="procedure">铁架台用于稳定支撑滴定管或过滤漏斗。${v?'可继续在该容器口添加操作仪器。':'选择容器进行定位。'}</p>`+actions(action('add-burette','添加滴定管',b||!v||!!mouthTool(v))+action('add-funnel','添加漏斗',b||!v||!!mouthTool(v)));
  if(t.kind==='gasline')return gasContext(t,v,title,link);
  const steps=SOP[t.kind],track=`<div class="step-track">${steps.map((s,i)=>`<span class="${i<t.step?'done':i===t.step?'current':''}">${i<t.step?'✓ ':''}${stepName[s]}</span>`).join('')}</div>`;
  let panel='';
  if(!v&&(t.kind!=='dropper'||step==='run'))panel='<div class="procedure"><strong>先连接容器</strong>拖到容器口，或在上方选择连接位置。</div>';
  else if(!supported)panel='<div class="procedure"><strong>先固定仪器</strong>滴定管保持竖直，漏斗需稳定支撑。</div>'+actions(action('support','添加并固定铁架台',b||!v,true));
  else if(step==='clean')panel='<div class="procedure"><strong>清洁仪器</strong>用去离子水清洗；清洗液分类收集。用量是虚拟台账示意。</div>'+actions(action('prep-clean','完成清洗',b,true));
  else if(step==='condition')panel='<div class="procedure"><strong>用待用液润洗</strong>取独立工作液，润洗后废液不返回原试剂瓶。用量是虚拟台账示意。</div>'+fields(selectField('待用液','r',reagentOptions(draft.r))+field('浓度 / mol·L⁻¹','m','number',`min="0" max=".5" step=".005" ${draft.r==='water'?'disabled':''}`)+action('prep-condition','润洗并收集',b,true));
  else if(step==='fill')panel=`<div class="procedure"><strong>装入 ${esc(byReagent[t.reagent].label)}</strong>${t.kind==='dropper'?'使用胶头从独立工作容器吸取。禁止口吸。':'旋塞关闭，使用加液漏斗装入滴定管。'}</div>`+fields(field('装液量 / mL','fill','number',`min=".02" max="${TOOL_CAPACITY[t.kind]}" step=".5"`)+action('prep-fill','装液',b,true));
  else if(step==='funnel')panel='<div class="procedure"><strong>移去加液漏斗</strong>避免漏斗中残留液滴改变读数。</div>'+actions(action('prep-funnel','移开漏斗',b,true));
  else if(step==='purge')panel='<div class="procedure"><strong>排除尖端气泡</strong>先将少量液体排至独立废液容器；不计入滴定量。</div>'+actions(action('prep-purge','排气泡至废液',b,true));
  else if(step==='read')panel=`<div class="procedure"><strong>平视凹液面，记录初读数</strong>当前虚拟刻度 ${fmt(buretteReading(t),2)} mL。滴定管读数从上向下增加。</div>`+actions(action('prep-read','记录初读数',b,true));
  else if(step==='paper')panel='<div class="procedure"><strong>放置滤纸</strong>滤纸贴合漏斗，漏斗下端指向接收容器。</div>'+actions(action('prep-paper','放置滤纸',b,true));
  else if(step==='wet')panel='<div class="procedure"><strong>润湿滤纸</strong>模型将虚拟 1 mL 润湿水计入接收液；不考虑湿滤饼持液。</div>'+actions(action('prep-wet','润湿滤纸',b,true));
  else if(step==='run'&&t.kind==='funnel'){
    const sources=state.vessels.filter(q=>q!==v&&!q.gas&&!mouthTool(q)&&volume(q)>0&&isSolved(q));
    if(!sources.some(q=>q.id===draft.source))draft.source=sources[0]?.id||'';
    panel='<div class="procedure"><strong>沿玻璃棒重力过滤</strong>固体截留于滤纸，滤液进入接收容器；理想完全过滤。</div>'+
    fields(selectField('待过滤来源','source',vesselOptions(sources,draft.source,'选择来源'))+action('filter-do','开始过滤',b||!draft.source,true))+
    `<p class="muted">${t.residue.length?'滤渣：'+t.residue.map(p=>esc(solids.find(q=>q.id===p.id)?.label)+' '+fmt(p.mol*1000,4)+' mmol').join('；'):'滤纸尚无截留固体。'}</p>`;
  }else if(step==='run'){
    const can=canDeliver(t,hasStand(v),Number(draft.step),v?capacity(v)-volume(v):0,ready(v)&&entry(v)?.status!=='failed');
    panel=`<div class="meter"><div><small>剩余液量</small><strong>${fmt(t.left,2)} mL</strong></div><div><small>${t.kind==='burette'?'滴定量':'累计滴加'}</small><strong>${fmt(t.used,2)} mL</strong></div><div class="gauge"><i style="width:${100*t.left/TOOL_CAPACITY[t.kind]}%"></i></div></div>`+
      (t.kind==='burette'?`<p class="muted">初读数 ${fmt(t.initial,2)} mL　当前读数 ${fmt(buretteReading(t),2)} mL。接近终点时减小每步量。</p>`:'<p class="muted">胶头滴管非精密量器；下方剂量为仿真设定值。滴加时尖端不接触试液。</p>')+
      fields(field('每步 / mL','step','number','min=".01" max="5" step=".05"')+action('drop-one','滴加一步',b||!can,true))+
      `<details class="sub-controls" ${sequence?.id===t.id?'open':''}><summary class="muted">连续滴加（可停止）</summary>${fields(field('连续步数','count','number','min="1" max="100" step="1"')+action('drop-auto',sequence?.id===t.id?`剩余 ${sequence.remaining} 步`:'开始连续滴加',b||!can,true))}</details>`;
  }
  return title+link+track+panel+actions(action('reprepare',t.kind==='funnel'?'更换滤纸':'重新清洗',b||t.step===0));
}
let contextHTML='';
function renderContext(force=false){
  repairSelection();const v=selectedV(),t=selectedT();ensureDraft(v,t);
  const b=selectedB();
  const next=selectedHeat()?heatContext(selectedHeat()):selectedDry()?dryContext(selectedDry()):b?stockContext(b):t?toolContext(t):vContext(v);
  if(next===contextHTML&&!force)return;
  // Preserve keyboard focus and draft values across solver replies; no per-frame DOM changes.
  const a=document.activeElement,fieldKey=a?.closest('#context')?a.dataset.field:null;
  const open=ctxEl.querySelector('details')?.open;
  contextHTML=next;ctxEl.innerHTML=next;
  if(open&&ctxEl.querySelector('details'))ctxEl.querySelector('details').open=true;
  if(fieldKey){const el=ctxEl.querySelector(`[data-field="${fieldKey}"]`);if(el&&!el.disabled)el.focus({preventScroll:true});}
}
ctxEl.addEventListener('input',e=>{
  const k=e.target.dataset.field;if(!k)return;draft[k]=e.target.value;
  if(k==='angle'&&$('angle-text'))$('angle-text').textContent=draft.angle+'°';
  if(k==='step'||k==='ml'){
    // Button states use the draft without rebuilding the focused form.
    const t=selectedT(),v=selectedV();
    if(k==='step'&&t){const yes=!busy()&&canDeliver(t,hasStand(v),Number(draft.step),capacity(v)-volume(v),ready(v)&&entry(v)?.status!=='failed');for(const b of ctxEl.querySelectorAll('[data-action="drop-one"],[data-action="drop-auto"]'))b.disabled=!yes;}
  }
});
ctxEl.addEventListener('change',e=>{
  const k=e.target.dataset.field;if(!k)return;draft[k]=e.target.value;
  const t=selectedT(),v=selectedV();
  if(k==='r'){
    if(t){draft.m=String(byReagent[draft.r].stock);renderContext(true);}
    else{chosen=draft.r;draftKey='';renderLibrary(false);renderContext(true);}
  }else if(k==='target'&&t)attach(t,vBy(draft.target));
  else if(k==='source'||k==='target')renderContext(true);
});
ctxEl.addEventListener('click',e=>{
  const btn=e.target.closest('[data-action]');if(!btn||btn.disabled)return;
  const a=btn.dataset.action,t=selectedT(),v=selectedV();
  if(a.startsWith('heat-')){heatAct(a.slice(5));}
  else if(a.startsWith('dry-')){dryAct(a.slice(4));}
  else if(a==='stock-cap'){const b=selectedB();if(b)toggleCap(b);}
  else if(a==='stock-pour'){const b=selectedB();if(b)openQuick(byReagent[b.reagent],v,b);}
  else if(a==='stock-remove'){const b=selectedB();if(b&&ensureFree())confirmBox('移除工作液瓶','剩余液体单独记为废液，不倒回原试剂瓶。',()=>commit(()=>{stashWaste(bName(b),b.reagent,b.left,b.m);state.bottles=state.bottles.filter(q=>q!==b);selection={kind:'v',id:state.selected};mode='add';},'移除 '+bName(b)));}
  else if(a==='add-dose')addDose(v,byReagent[chosen],Number(draft.ml),byReagent[chosen].id==='water'?0:Number(draft.m));
  else if(a==='stir'){if(ensureFree()){if(motionSpeed){motion={...recordMotion('stir',v),start:performance.now(),speed:motionSpeed};refresh(false);schedulePaint();}else toast('搅拌示意已关闭；模型假设充分混合。');}}
  else if(a==='transfer'){mode='transfer';draftKey='';renderContext(true);}
  else if(a==='back'){mode='add';draftKey='';renderContext(true);}
  else if(a==='transfer-do')transfer(v,vBy(draft.target),Number(draft.ml));
  else if(a==='choose-tool'){lib='tools';renderLibrary(true);$('library-content').scrollIntoView({block:'nearest'});}
  else if(a==='remove-v')removeVessel(v);
  else if(a==='detach'&&t)attach(t,null);
  else if(a==='remove-t'&&t)removeTool(t);
  else if(a==='support'&&t&&v){if(state.tools.length>=10){toast('仪器数量已达上限。');return;}commit(()=>{state.tools.push(newT('stand',v.id));},'固定 '+tName(t));}
  else if(a==='add-burette')addTool('burette',v);
  else if(a==='add-funnel')addTool('funnel',v);
  else if(a==='add-gasline')addTool('gasline',v);
  else if(a==='gas-sample'&&t?.kind==='gasline')collectGas(t);
  else if(a==='gas-empty'&&t?.kind==='gasline')discardGas(t);
  else if(a.startsWith('prep-')&&t)prep(t,a.slice(5));
  else if(a==='reprepare'&&t)reprepare(t);
  else if(a==='drop-one'&&t)deliver(t,Number(draft.step));
  else if(a==='drop-auto'&&t)startSequence(t);
  else if(a==='filter-do'&&t)filter(t,vBy(draft.source));
  else if(a==='vent')vent(v);
});
const toolIcons={
  gasline:'<path d="M5 7V4H24V9" fill="none" stroke="#6c9e93" stroke-width="2.5" stroke-linecap="round"/><path d="M19 9h10v4l2 4v13H17V17l2-4z" fill="#e3f0ea" stroke="#7aa094"/><rect x="19" y="8" width="10" height="5" rx="1" fill="#60877a"/><rect x="19" y="19" width="10" height="6" rx="1" fill="#b9d9d0"/><circle cx="5" cy="9" r="3" fill="#6e9989"/>',
  beaker:'<path d="M7 5h20l-3 4v20H10V9z" fill="#e0f0ec" stroke="#729b95"/><path d="M11 20h12v8H11z" fill="#a2d0d1"/><path d="M19 12h5m-3 4h3m-5 4h5" stroke="#7ea49e"/>',
  flask:'<path d="M14 3h6v10l9 15q1 3-3 3H8q-4 0-3-3l9-15z" fill="#e0f0ec" stroke="#729b95"/><path d="M10 23h14l4 6H6z" fill="#a2d0d1"/>',
  tube:'<path d="M12 3h10v23q0 6-5 6t-5-6z" fill="#e0f0ec" stroke="#729b95"/><path d="M13 19h8v8q0 4-4 4t-4-4z" fill="#a2d0d1"/>',
  dropper:'<rect x="12" y="2" width="10" height="9" rx="4" fill="#62877c"/><path d="M14 11h6l-1 15-2 6-2-6z" fill="#c8e5df" stroke="#7da79c"/>',
  burette:'<rect x="14" y="2" width="6" height="24" rx="2" fill="#d1ebe3" stroke="#7da79c"/><path d="M12 25h10m-5 0v7m0-27h3m-3 5h3m-3 5h3m-3 5h3" stroke="#638b7d" stroke-width="1.5"/>',
  stand:'<path d="M8 29h19l3 3H4z" fill="#698c80"/><path d="M9 29V3m0 9h20" stroke="#74998a" stroke-width="3" stroke-linecap="round"/><circle cx="28" cy="12" r="3" fill="none" stroke="#74998a"/>',
  funnel:'<path d="M3 4h28L20 19v11l-6 3V19z" fill="#e0f0ec" stroke="#729b95"/><path d="M7 6h20L17 18z" fill="#faf7e4" stroke="#c5c6ad"/>'
};
function iconFor(kind){return `<svg viewBox="0 0 34 34" aria-hidden="true">${toolIcons[kind]||''}</svg>`;}
function bottleIcon(r){return `<svg viewBox="0 0 34 34" aria-hidden="true"><rect x="11" y="2" width="12" height="5" rx="2" fill="#64897e"/><path d="M12 7h10v4l5 5v13q0 3-3 3H10q-3 0-3-3V16l5-5z" fill="#e6f2ed" stroke="#80a79e"/><path d="M8 21h18v8q0 2-2 2H10q-2 0-2-2z" fill="${r.color}"/><rect x="9" y="17" width="16" height="9" rx="2" fill="#fff" stroke="#d3e5dc"/></svg>`;}
let libraryQuery='',libraryRendered='';
function renderLibrary(force){
  const content=$('library-content');document.querySelectorAll('[data-lib]').forEach(b=>b.classList.toggle('active',b.dataset.lib===lib));
  if(!force&&libraryRendered===lib&&lib==='reagents'){
    content.querySelectorAll('[data-reagent]').forEach(b=>b.classList.toggle('selected',b.dataset.reagent===chosen));return;
  }
  libraryRendered=lib;
  if(lib==='reagents'){
    content.innerHTML=`<input class="search" id="search" placeholder="搜索药品 / 化学式" aria-label="搜索药品" value="${esc(libraryQuery)}"><div class="lib-grid" id="reagent-grid"></div>`;
    $('search').addEventListener('input',e=>{libraryQuery=e.target.value;renderReagentGrid();});renderReagentGrid();
  }else if(lib==='powders'){
    content.innerHTML='<div class="lib-grid">'+POWDERS.map(p=>`<button class="lib-item" data-powder="${p.id}">${dryIcon('jar',p)}<b>${p.label}</b><small>${p.name}</small></button>`).join('')+'</div><p class="dry-note">点击或拖出广口瓶。使用药匙与称量皿取样；仅支持指定稀溶液范围。</p>';
  }else if(lib==='tools'){
    content.innerHTML='<div class="lib-grid">'+[...Object.keys(V_NAMES).map(k=>[k,V_NAMES[k],'v']),...['dropper','burette','stand','funnel','gasline'].map(k=>[k,T_NAMES[k],'t'])].map(([k,n,type])=>`<button class="lib-item" data-tool-kind="${k}" data-object="${type}">${iconFor(k)}<b>${n}</b></button>`).join('')+'</div><div class="dry-subtitle">称量与搅拌</div><div class="lib-grid">'+['spoon','dish','balance','rod'].map(k=>`<button class="lib-item" data-dry-kind="${k}">${dryIcon(k)}<b>${DRY_NAMES[k]}</b></button>`).join('')+'</div><div class="dry-subtitle">加热与测温</div><div class="lib-grid">'+Object.keys(HEAT_NAMES).map(k=>`<button class="lib-item" data-heat-kind="${k}">${heatIcon(k)}<b>${HEAT_NAMES[k]}</b></button>`).join('')+'</div><p class="muted" style="margin-top:9px">点击或拖入台面。滴定管与漏斗需要固定。</p>';
  }else content.innerHTML=presets.map(p=>`<button class="preset-item" data-preset="${p.id}"><b>${esc(p.title)}</b><small>${esc(p.subtitle)}</small></button>`).join('');
}
function renderReagentGrid(){
  const q=libraryQuery.trim().toLowerCase();
  $('reagent-grid').innerHTML=reagents.filter(r=>[r.id,r.label,r.name].some(v=>v.toLowerCase().includes(q))).map(r=>`<button class="lib-item ${r.id===chosen?'selected':''}" data-reagent="${r.id}">${bottleIcon(r)}<b>${r.label}</b><small>${r.name}</small></button>`).join('')||'<p class="muted">未找到药品。</p>';
}
let suppressClick=false;
$('library-content').addEventListener('click',e=>{
  if(suppressClick){suppressClick=false;return;}
  const r=e.target.closest('[data-reagent]'),t=e.target.closest('[data-tool-kind]'),p=e.target.closest('[data-preset]');
  const pw=e.target.closest('[data-powder]'),dt=e.target.closest('[data-dry-kind]'),ht=e.target.closest('[data-heat-kind]');
  if(ht){addHeat(ht.dataset.heatKind,selectedV());return;}
  if(pw){addDry('jar',pw.dataset.powder);return;}
  if(dt){addDry(dt.dataset.dryKind);return;}
  if(r&&!hand){const rr=byReagent[r.dataset.reagent];selectR(rr);openQuick(rr,selectedV());}
  else if(t){const k=t.dataset.toolKind;if(t.dataset.object==='v')addVessel(k);else addTool(k,selectedV());}
  else if(p)loadPreset(presets.find(q=>q.id===p.dataset.preset));
});

$('library-content').addEventListener('pointerdown',e=>{
  const el=e.target.closest('[data-reagent],[data-tool-kind],[data-powder],[data-dry-kind],[data-heat-kind]');if(!el||e.button!==0||e.pointerType==='touch'||hand)return;
  libDrag={el,ptr:e.pointerId,sx:e.clientX,sy:e.clientY,moved:false};
  el.setPointerCapture?.(e.pointerId);
});
window.addEventListener('pointermove',e=>{
  if(!libDrag||libDrag.ptr!==e.pointerId)return;
  const d=libDrag;if(Math.hypot(e.clientX-d.sx,e.clientY-d.sy)>7)d.moved=true;if(!d.moved)return;
  closeQuick();
  const q=pos(e),inside=inStage(q);
  hover=inside?dropV(q):null;
  const ghost=$('drag-ghost');
  if(ghost.hidden){ghost.innerHTML=d.el.innerHTML;ghost.hidden=false;}
  ghost.style.left=e.clientX+'px';ghost.style.top=e.clientY+'px';
  $('drag-label').hidden=!inside;$('drag-label').textContent=hover?'松开：'+vName(hover)+(d.el.dataset.reagent?' · 确认加液':' · 连接器材'):'松开：放到实验台';
  schedulePaint();
});
window.addEventListener('pointerup',e=>{
  if(!libDrag||libDrag.ptr!==e.pointerId)return;const d=libDrag;libDrag=null;
  const q=pos(e),inside=inStage(q),tar=inside?dropV(q):null;
  hover=null;$('drag-label').hidden=true;$('drag-ghost').hidden=true;
  const moved=d.moved||Math.hypot(e.clientX-d.sx,e.clientY-d.sy)>7;
  if(moved){suppressClick=true;setTimeout(()=>suppressClick=false,300);
    if(inside){
      const p={x:clamp(q.x/view.w),y:clamp(q.y/view.h)};
      if(d.el.dataset.heatKind)addHeat(d.el.dataset.heatKind,tar,p);
      else if(d.el.dataset.powder)addDry('jar',d.el.dataset.powder,p);
      else if(d.el.dataset.dryKind)addDry(d.el.dataset.dryKind,null,p);
      else if(d.el.dataset.reagent){const r=byReagent[d.el.dataset.reagent];if(tar){selectR(r,tar);openQuick(r,tar);}else addStock(r,p);}
      else{const k=d.el.dataset.toolKind;if(d.el.dataset.object==='v')addVessel(k,p);else addTool(k,tar,p);}
    }
  }schedulePaint();
});
window.addEventListener('pointercancel',()=>{libDrag=null;hover=null;$('drag-label').hidden=true;$('drag-ghost').hidden=true;schedulePaint();});
document.querySelector('.library-tabs').addEventListener('click',e=>{const b=e.target.closest('[data-lib]');if(b){lib=b.dataset.lib;renderLibrary(true);}});
$('object-list').addEventListener('click',e=>{const b=e.target.closest('[data-id]');if(!b)return;if(b.dataset.kind==='v')selectV(vBy(b.dataset.id));else if(b.dataset.kind==='b')selectB(bBy(b.dataset.id));else if(b.dataset.kind==='d')selectDry(dryBy(b.dataset.id));else if(b.dataset.kind==='h')selectHeat(heatBy(b.dataset.id));else selectT(tBy(b.dataset.id));});
function metric(name,value,compact=false){return `<div class="metric"><small>${name}</small><strong ${compact?'class="compact"':''}>${value}</strong></div>`;}
function row(a,b){return `<div class="data-row"><span>${a}</span><span>${b}</span></div>`;}
function chart(v){
  const p=v.history.filter(q=>Number.isFinite(q.pH)).slice(-40);
  if(!p.length){$('chart').innerHTML='<p>尚无平衡计算点。</p>';return;}
  const lo=Math.min(0,...p.map(q=>q.pH)),hi=Math.max(14,...p.map(q=>q.pH)),x=i=>27+(p.length===1?94:i/(p.length-1)*184),y=q=>104-(q-lo)/(hi-lo)*85;
  $('chart').innerHTML=`<svg viewBox="0 0 235 120" aria-label="pH by equilibrium event">${[0,7,14].map(a=>`<path d="M27 ${y(a)}H216" stroke="#e2ede6"/><text x="22" y="${y(a)+3}" text-anchor="end" font-size="9" fill="#829a8e">${a}</text>`).join('')}<polyline points="${p.map((q,i)=>`${x(i)},${y(q.pH)}`).join(' ')}" stroke="#2d927e" stroke-width="2" fill="none"/>${p.map((q,i)=>`<circle cx="${x(i)}" cy="${y(q.pH)}" r="2.8" fill="#2d927e"><title>${fmt(q.ml,2)} mL / pH ${fmt(q.pH)}</title></circle>`).join('')}<text x="27" y="116" font-size="9" fill="#78988a">平衡记录</text><text x="216" y="116" font-size="9" text-anchor="end" fill="#78988a">${p.length} 点</text></svg>`;
}

const studyTabs={
 school:[['species','主要物质'],['log','记录']],
 contest:[['species','物种分布'],['phases','沉淀竞争'],['balance','物料计算'],['log','记录']],
 university:[['species','物种与活度'],['phases','相平衡'],['balance','守恒检验'],['log','记录']]
};
const studyHints={
 school:'看现象、常见方程式和主要物质；专业参数默认收起。',
 contest:'净离子式、定量变化、平衡常数及多反应竞争。',
 university:'完整已建模物种、活度、相平衡及数值守恒。'
};
const studyHTML=new WeakMap();
const studySet=(el,html)=>{if(studyHTML.get(el)!==html){el.innerHTML=html;studyHTML.set(el,html);}};
function renderStudyMetrics(v,r){
 const ok=r?.status==='ok',neutral=r?.thermal?waterPKw(tempFor(v))/2:7;
 const acid=!ok?'—':Math.abs(r.pH-neutral)<1e-6?'中性':Math.abs(r.pH-neutral)<.015?'近中性':r.pH<neutral?'酸性':'碱性';
 let html=metric('pH',fmt(r?.pH))+metric('体积 / mL',fmt(volume(v),1));
 if(studyLevel==='school'){
   html+=metric('酸碱性',acid)+metric('温度 / ℃',fmt(tempFor(v),1));
 }else{
   html+=metric('温度 / ℃',fmt(tempFor(v),1))+metric('固相种数',ok?r.solid.length:'—')+
     metric('离子强度 / M',sci(r?.ionicStrength),true);
   if(studyLevel==='university')html+=metric('电荷残差 / M',sci(r?.charge),true);
   if(v.gas)html+=metric('CO₂(g) / mmol',ok?fmt((r.gas?.[0]?.mol||0)*1000,4):'—',true)+metric('虚拟分压 / bar',fmt(r?.gas?.[0]?.partialPressure,4),true);
 }
 const collector=state.tools.find(t=>t.kind==='gasline'&&t.target===v.id);
 if(collector)html+=metric('集气室 CO₂ / mmol',fmt(collector.sample.mol*1000,4),true);
 studySet($('metrics'),html);
}
function eqCard(q,isProcess=false){
 const arrow=isProcess&&!q.reversible?'→':'⇌';
 const ion=q.transfer?'CO₂(g) · 源气室 → 集气室':equationText(q,arrow);
 const mol=q.molecular?equationText(q.molecular,arrow):null;
 const showMol=mol&&studyLevel==='school';
 const constant=Number.isFinite(q.logK)?`<div class="eq-constant">log₁₀ ${esc(q.ref||'K')} = ${fmt(q.logK,3)}</div>`:'';
 const sign=studyLevel==='school'&&constant?`<details><summary>平衡常数（拓展）</summary>${constant}</details>`:constant;
 const label=isProcess?(q.formal?'教材计量关系':q.redistribution?'物种总量变化':'净相变化或相关过程'):'平衡关系';
 return `<article class="reaction-card ${isProcess?'process':''}">
 <div class="eq-title">${esc(q.title)}</div>
 ${showMol?`<div class="molecular-line"><small>教材分子方程式</small><div class="formula-line">${esc(mol)}</div></div>`:''}
 ${isProcess?`<small>${q.transfer?'物理转移（不改变物质种类）':q.id==='solid-feed'?'投料式':label==='教材计量关系'?'净离子计量式':'净离子式 / 相转移式'}</small>`:''}
 <div class="formula-line">${esc(ion)}</div>
 ${mol&&!showMol?`<details><summary>教材分子式</summary><div class="formula-line">${esc(mol)}</div></details>`:''}
 ${sign}
 ${q.detail?`<div class="eq-note">${esc(q.detail)}</div>`:''}
 ${q.note?`<div class="eq-note">${esc(q.note)}</div>`:''}</article>`;
}
function equationPanel(report){
 const content=$('reaction-content'),extra=$('reaction-extra'),more=$('reaction-all'),scope=$('reaction-scope');
 studyCopyText='';
 if(report.status!=='ok'){
   scope.textContent=report.status==='pending'?'等待平衡求解':report.status==='failed'?'模型未得到可靠解':'等待加入液体';
   studySet(content,`<p class="reaction-notice">${report.status==='failed'?'不根据未收敛结果猜测反应方程式。':report.status==='empty'?'加入药品后自动显示方程式。':'求解完成后更新方程式。'}</p>`);
   more.hidden=true;studySet(extra,'');$('equation-copy').disabled=true;return;
 }
 scope.textContent=report.scope+(hand?' · 本次倾倒尚未提交':'');
 const pro=report.processes,shownIds=new Set(pro.map(q=>q.id)),rest=report.equilibria.filter(q=>!shownIds.has(q.id));
 const limit=studyLevel==='school'?3:studyLevel==='contest'?6:10;
 const initial=[...pro.map(q=>({q,p:true})),...rest.map(q=>({q,p:false}))];
 const shown=initial.slice(0,limit),primary=shown.filter(x=>x.p),related=shown.filter(x=>!x.p);
 let html=primary.length?'<div class="reaction-group">相关过程与计量</div>'+primary.map(x=>eqCard(x.q,true)).join(''):'';
 if(related.length)html+='<div class="reaction-group">当前平衡关系</div>'+related.map(x=>eqCard(x.q)).join('');
 if(!html)html='<p class="reaction-notice">未识别出有依据的方程式。</p>';
 if(report.warnings.length)html+=`<p class="reaction-notice">${esc(report.warnings[0])}</p>`;
 if(studyLevel!=='school'&&report.warnings.length>1)html+=report.warnings.slice(1).map(x=>`<p class="reaction-notice">${esc(x)}</p>`).join('');
 html+='<p class="reaction-notice">→ 表示教材计量或净变化方向；⇌ 表示平衡。方程式不代表唯一反应机理。(s) 固体，(g) 气体。</p>';
 studySet(content,html);
 // Advanced modes also expose every eligible relation, including inactive
 // solid candidates. These must never be mistaken for reactions that occurred.
 let remainder=initial.slice(limit);
 if(studyLevel!=='school'){
   const ids=new Set(initial.filter(x=>!x.p).map(x=>x.q.id));
   remainder=remainder.concat(report.allEquilibria.filter(q=>!ids.has(q.id)).map(q=>({q,p:false})));
 }
 more.hidden=!remainder.length;
 if(remainder.length){
  more.querySelector('summary').textContent=studyLevel==='school'?`更多相关关系 (${remainder.length})`:`更多模型关系 (${remainder.length})`;
  studySet(extra,(studyLevel!=='school'?'<p class="reaction-notice">以下为模型中的其他相关平衡（含未生成固相的候选关系），不是已发生反应清单。</p>':'')+
     remainder.map(x=>eqCard(x.q,x.p)).join(''));
 }else studySet(extra,'');
 const visible=more.open?shown.concat(remainder):shown;
 studyCopyText=visible.map(({q,p})=>[q.title,q.molecular?equationText(q.molecular,p&&!q.reversible?'→':'⇌'):null,q.transfer?'CO₂(g) · 源气室 → 集气室':equationText(q,p&&!q.reversible?'→':'⇌'),q.detail||null].filter(Boolean).join('\n')).join('\n\n');
 $('equation-copy').disabled=!studyCopyText;
}
function studyAnalysis(v,r,report){
 if(tab==='log')return state.log.length?state.log.slice().reverse().map((l,i)=>row(esc(l),String(state.log.length-i).padStart(2,'0'))).join(''):'<p class="muted">尚无记录。</p>';
 if(r?.status!=='ok')return '<p class="muted">添加试剂并等待平衡计算。</p>';
 const V=volume(v)/1000;
 const mol=q=>q.mol??q.c*V;
 const allSpecies=r.aqueous||[];
 if(tab==='species'){
   if(studyLevel==='school'){
     const visible=allSpecies.filter(q=>q.c>=1e-6||q.id==='H'||q.id==='OH').slice(0,10);
     return '<div class="study-section">主要溶液物质（mol/L）</div>'+visible.map(q=>row(esc(q.label),sci(q.c))).join('')+
      (r.solid.length?'<div class="study-section">预测沉淀</div>'+r.solid.map(q=>row(esc(q.label),fmt(q.mol*1000,4)+' mmol')).join(''):'')+
      (r.gas?.some(q=>q.mol>1e-10)?'<div class="study-section">虚拟气相</div>'+r.gas.filter(q=>q.mol>1e-10).map(q=>row(esc(q.label),fmt(q.mol*1000,4)+' mmol')).join(''):'')+
      '<p class="study-note">仅展示主要物质；切换竞赛或大学查看更完整的物种计算。</p>';
   }
   const full=studyLevel==='university';
   const data=full?allSpecies:allSpecies.filter(q=>q.c>1e-12);
   return '<div class="study-section">平衡浓度 c / mol·L⁻¹</div>'+data.map(q=>row(esc(q.label),sci(q.c))+
     `<div class="study-row-detail"><span>n = ${sci(mol(q)*1000)} mmol</span><span>${full?'z = '+fmt(q.z,0):''}</span></div>`+
     (full?`<div class="study-row-detail"><span>a ≈ ${sci(q.activity??q.c)}</span><span>γ = ${fmt(q.c>0?(q.activity??q.c)/q.c:NaN,4)}</span></div>`:'')).join('')+
     (full?'<p class="study-note">a 使用当前模型的数值活度；标准浓度 1 mol/L。热态纯水近似 γ = 1。</p>':'');
 }
 if(tab==='phases'){
   const sorted=(r.saturation||[]).slice().sort((a,b)=>Number(b.present)-Number(a.present)||b.si-a.si);
   const has=report.hasStep;
   return '<div class="study-section">稳定固相 / mmol</div>'+
    (r.solid.length?r.solid.map(q=>row(esc(q.label),sci(q.mol*1000))).join(''):'<p class="study-note">未预测稳定候选固相。</p>')+
    (r.gas?.length?'<div class="study-section">气相平衡</div>'+r.gas.map(q=>row(esc(q.label),sci(q.mol*1000)+' mmol')+row('虚拟分压',sci(q.partialPressure)+' bar')).join(''):'')+
    (has?'<div class="study-section">最近一步固相量变化</div>'+report.processes.filter(q=>solids.some(a=>a.id===q.id)&&Number.isFinite(q.delta)&&!q.redistribution).map(q=>row(esc(q.title+' · '+(solids.find(s=>s.id===q.id)?.label||q.id)),(q.delta>=0?'+':'−')+sci(Math.abs(q.delta)*1000)+' mmol')).join(''):'')+
    '<div class="study-section">候选相饱和指数 SI = log₁₀(Q/Ksp)</div>'+
    (sorted.length?sorted.map(q=>{
      const phase=solids.find(s=>s.id===q.id);
      return row(esc(q.label),fmt(q.si,5))+`<div class="study-row-detail"><span>${q.present?'稳定相存在':'候选相未生成'}</span><span>pKsp = ${fmt(-phase?.logKsp,3)}</span></div>`;
    }).join(''):'<p class="study-note">当前没有相关候选固相。</p>')+
    '<p class="study-note">稳定相约 SI = 0；未生成的候选相满足 SI ≤ 0（数值容差内）。终态 SI 不代表先后沉淀顺序。</p>';
 }
 if(tab==='balance'){
   if(r.thermal)return '<div class="study-section">纯水热学模型</div>'+row('pKw(T)',fmt(2*r.pH,3))+row('电荷残差',sci(r.charge)+' mol/L')+'<p class="study-note">无其他分析组分；热量守恒见热学面板。</p>';
   const closure=componentClosure(v.doses,r),full=studyLevel==='university';
   return '<div class="study-section">分析组分总量（含液/固/气）</div>'+
    (closure.length?closure.map(q=>row(esc(q.label+' 总量'),sci(q.input*1000)+' mmol')+
     `<div class="study-row-detail"><span>总量 / 液相体积</span><span>${sci(q.input/V)} M</span></div>`+
     (full?`<div class="study-row-detail"><span>求和 ${sci(q.calculated*1000)} mmol</span><span>Δ ${sci(q.error)} mol</span></div>`:'')).join(''):'<p class="study-note">仅水，无其他分析组分。</p>')+
    '<div class="study-section">求解依据</div>'+row('pH',fmt(r.pH,4))+row('活度模型',v.activity==='davies'?'Davies':'理想')+
    (full?row('归一化方程残差',sci(r.residual))+row('电荷残差 / M',sci(r.charge))+row('内部迭代',Number.isFinite(r.iterations)?String(r.iterations):'—')+row('活度外迭代',Number.isFinite(r.activityIterations)?String(r.activityIterations):'—'):'')+
    '<p class="study-note">分析总浓度包含已形成的固相和气相，并非游离离子浓度。以同一平衡解检查物料、电荷守恒。</p>';
 }
 return '';
}
function renderStudy(v,r){
 if(!document.body.classList.contains('study-'+studyLevel)){document.body.classList.remove('study-school','study-contest','study-university');document.body.classList.add('study-'+studyLevel);}
 for(const b of document.querySelectorAll('[data-level]'))b.setAttribute('aria-pressed',String(b.dataset.level===studyLevel));
 $('study-hint').textContent=studyHints[studyLevel];
 const tabs=studyTabs[studyLevel];
 if(!tabs.some(([k])=>k===tab))tab='species';
 const tabsEl=document.querySelector('.analysis-tabs');
 const key=studyLevel+'|'+tabs.map(([k])=>k).join('|');
 if(tabsEl.dataset.key!==key){tabsEl.innerHTML=tabs.map(([k,t])=>`<button data-tab="${k}">${t}</button>`).join('');tabsEl.dataset.key=key;}
 for(const b of tabsEl.querySelectorAll('[data-tab]')){
   b.classList.toggle('active',b.dataset.tab===tab);
   b.setAttribute('aria-pressed',String(b.dataset.tab===tab));
 }
 const baseline=studySteps.get(v.id);
 const report=buildStudy(v.doses,r,baseline?.key===keyFor(v)?baseline:null);
 equationPanel(report);
 studySet($('analysis'),studyAnalysis(v,r,report));
}
$('reaction-all').addEventListener('toggle',()=>{if(!$('reaction-all').hidden)inspector();});
$('equation-copy').onclick=async()=>{
 if(!studyCopyText)return;
 try{await navigator.clipboard.writeText(studyCopyText);toast('已复制当前方程式。');}
 catch{
  const t=document.createElement('textarea');t.value=studyCopyText;t.style.position='fixed';t.style.opacity='0';document.body.append(t);t.select();
  let ok=false;try{ok=document.execCommand('copy');}catch{}t.remove();toast(ok?'已复制当前方程式。':'浏览器未允许复制，请手动选中方程式。');
 }
};

function inspector(){
  const v=selectedV(),r=entry(v);
  $('inspector-title').textContent=vName(v);
  renderStudyMetrics(v,r);
  const st=!r?'求解中':r.status==='failed'?'计算失败':r.status==='empty'?'等待添加':'平衡已求解';
  $('status').textContent=(busy()?'◌ ':'● ')+(heatRun?(heatRun.power?'正在加热':'正在冷却'):thermalHot()?'热态 · 操作锁定':hand?'手持倾倒中':sequence?'连续滴加中':motion?'动画播放中':st);
  $('status').className='ready '+(busy()?'busy':r?.status==='failed'?'error':'');
  let obs='尚未添加药品。';
  if(!r)obs='正在计算当前体系。';
  else if(r.status==='failed')obs='模型不能可靠计算；请调整条件或撤销。';
  else if(r.status==='ok'){
    obs=(r.solid.length?'预测固相：'+r.solid.map(s=>s.label).join('、')+'。':'已建模相中未预测稳定固相。')+(v.gas&&r.gas?.[0]?.mol>1e-8?' 存在计算气相 CO₂。':'');
  }
  if(r?.thermal)obs='纯水仍为中性；H⁺ 与 OH⁻ 浓度相等。pH 随温度改变。';
  if(hand)obs='正在转移工作液，右侧平衡数据为本次操作前的状态；松手后重新求解。';
  if(motion?.type==='gas-sample'&&motion.v===v.id)obs='集气室正在展示双气室平衡后的转移量；动画不代表实际气体流速。';
  $('observation').innerHTML='<b>实验现象</b>'+esc(obs);
  renderStudy(v,r);
  const lines=r?.warnings||['当前为有限物种平衡模型。'];
  $('warnings').innerHTML=(r?.thermal?`<p>纯水 pH = pKw(T)/2；当前 pKw = ${fmt(waterPKw(tempFor(v)),3)}。</p>`:r?.status==='ok'?`<p>质量作用定律、分析组分及电荷守恒，固相互补约束；pH=${v.activity==='davies'?'−log₁₀ a(H⁺)':'−log₁₀ c(H⁺)'}。残差 ${sci(r.residual)}；电荷残差 ${sci(r.charge)} mol/L。</p>`:'')+lines.map(x=>'<p>· '+esc(x)+'</p>').join('');
  $('waste').innerHTML=`<p>单独废物批次：${state.waste.length}；不自动混合。</p>`+state.waste.slice(-12).reverse().map(w=>row(esc(w.label),Number.isInteger(w.massMg)&&w.massMg>=0?grams(w.massMg):w.ml===0?'固体批次':fmt(w.ml,2)+' mL')).join('')+`<p>累计虚拟排出 CO₂：${fmt(state.vented*1000,4)} mmol。</p>`;
  renderGasInspector(v,r);
  chart(v);
}
document.querySelector('.analysis-tabs').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b){tab=b.dataset.tab;inspector();}});
document.querySelector('.study-levels').addEventListener('click',e=>{
 const b=e.target.closest('[data-level]');if(!b||!Object.hasOwn(STUDY_LEVELS,b.dataset.level))return;
 studyLevel=b.dataset.level;try{localStorage.setItem('openchemlab-study-level',studyLevel);}catch{}
 inspector();measure();positionQuick();schedulePaint();
});
function refresh(force=false){
  repairSelection();
  $('lab-title').textContent=state.title;$('lab-hint').textContent=state.caption;
  $('undo').disabled=!undo.length||!!hand;$('redo').disabled=!redo.length||!!hand;
  $('stop').disabled=!sequence&&!hand&&!heatRun;$('stop').textContent=heatRun?'■ 停止热学操作':hand?'■ 停止倾倒':sequence?`■ 停止 · ${sequence.remaining} 步`:'■ 停止';
  $('object-list').innerHTML=[...state.vessels.map(v=>({kind:'v',id:v.id,name:vName(v)})),...state.tools.map(t=>({kind:'t',id:t.id,name:tName(t)})),...state.bottles.map(b=>({kind:'b',id:b.id,name:bName(b)})),...state.dry.map(d=>({kind:'d',id:d.id,name:dryName(d)})),...state.heat.items.map(a=>({kind:'h',id:a.id,name:HEAT_NAMES[a.kind]}))].map(o=>`<button data-kind="${o.kind}" data-id="${o.id}" class="${selection.kind===o.kind&&selection.id===o.id?'active':''}">${esc(o.name)}</button>`).join('');
  $('guided').disabled=busy();$('dry-guide').disabled=busy();$('heat-guide').disabled=busy();$('gas-guide').disabled=busy();$('fit-bench').disabled=busy();$('stock-add').disabled=busy();updateQuick();
  renderContext(force);inspector();refreshHeat();
  const v=selectedV();$('activity').value=v.activity;$('gas-mode').value=v.gas?'yes':'no';$('motion-speed').value=String(motionSpeed);
  $('activity').disabled=busy();$('gas-mode').disabled=busy();$('gas-vent').disabled=busy()||!v.gas||!isSolved(v);
  $('clear-vessel').disabled=busy()||!volume(v);
}
$('undo').onclick=()=>restore('undo');$('redo').onclick=()=>restore('redo');
$('stop').onclick=()=>{if(heatRun)finishHeat('已手动停止');else if(hand)finishHand();else stopSequence();};
$('guided').onclick=()=>loadPreset(presets.find(p=>p.id==='acid'),true);
$('fit-bench').onclick=()=>{
  if(!ensureFree())return;
  commit(()=>{state.vessels.forEach((v,i)=>{v.x=[.34,.73,.17,.83,.50,.50][i];v.y=i<2?.89:.48;});state.tools.filter(t=>!t.target).forEach((t,i)=>{t.x=.15+(i%4)*.22;t.y=.48;});state.bottles.forEach((b,i)=>{b.x=.12+(i%6)*.15;b.y=.52+Math.floor(i/6)*.32;});arrangeDry(state);},'重新排布实验台');
};
$('advanced-toggle').onclick=()=>{$('advanced').hidden=!$('advanced').hidden;$('advanced-toggle').textContent=$('advanced').hidden?'高级设置':'收起高级设置';};
$('activity').onchange=()=>{if(!ensureFree())return;const v=selectedV(),value=$('activity').value;commit(()=>{v.activity=value;},'切换活度模型');};
$('gas-mode').onchange=()=>{if(!ensureFree())return;const v=selectedV(),value=$('gas-mode').value==='yes';commit(()=>{v.gas=value;if(!value)for(const t of state.tools)if(t.kind==='gasline'&&t.target===v.id)t.target=null;},'切换虚拟气相边界');};
$('motion-speed').onchange=()=>{motionSpeed=Number($('motion-speed').value);if(!motionSpeed)stopMotion();refresh(false);};
$('gas-vent').onclick=()=>vent(selectedV());$('clear-vessel').onclick=()=>disposeV(selectedV());
$('balance').onclick=()=>{try{$('balance-result').textContent=balance($('equation').value).equation;}catch(e){$('balance-result').textContent=e.message;}};
$('menu-btn').onclick=()=>{$('menu').hidden=!$('menu').hidden;$('menu-btn').setAttribute('aria-expanded',String(!$('menu').hidden));};
function closeMenu(){$('menu').hidden=true;$('menu-btn').setAttribute('aria-expanded','false');}
$('safety').onclick=()=>{closeMenu();$('safety-dialog').showModal();};
$('reset').onclick=()=>{closeMenu();confirmBox('新建实验','当前实验可通过撤销恢复。建议先导出重要记录。',()=>resetState(fresh(),'新建实验'));};
$('export').onclick=()=>{closeMenu();const blob=new Blob([JSON.stringify({format:'openchemlab/0.5.3',state},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='openchemlab-experiment.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('import').onclick=()=>{closeMenu();$('file').click();};
$('file').onchange=async()=>{const file=$('file').files[0];if(!file)return;try{if(file.size>3e6)throw Error('文件过大');const obj=JSON.parse(await file.text());if(!['openchemlab/0.1','openchemlab/0.2','openchemlab/0.3','openchemlab/0.3.1','openchemlab/0.3.2','openchemlab/0.4','openchemlab/0.5','openchemlab/0.5.1','openchemlab/0.5.2','openchemlab/0.5.3'].includes(obj.format))throw Error('不支持的文件版本');const s=normalize(obj.state);resetState(s,'导入实验');toast('已导入实验。旧仪器若无准备记录，须重新准备。');}catch(e){toast('导入失败：'+e.message);}finally{$('file').value='';}};
function closeQuick(){if(hand)cancelHand();quick=null;$('quick-dose').hidden=true;document.body.classList.remove('quick-open');}
function addStock(r,pos=null){
  if(!ensureFree())return;
  if(state.bottles.length>=12){toast('台面最多 12 个工作液瓶。');return;}
  const i=state.bottles.length,b={id:id(),reagent:r.id,m:r.stock,left:50,capped:true,x:pos?.x??(.14+i%5*.16),y:pos?.y??.88};
  closeQuick();commit(()=>{state.bottles.push(b);selection={kind:'b',id:b.id};chosen=r.id;mode='bottle';},'从外部储备液建立 '+bName(b)+'（虚拟 50 mL）');
}
function stockContext(b){
  return heading('工作液瓶',bName(b)+' · '+fmt(b.m,3)+' mol/L',fmt(b.left,1)+' mL')+
    '<p class="procedure">点击瓶盖开盖；把工作液瓶拖到目标容器，按住倾倒，松手即停止。取用完及时盖回瓶盖。</p>'+
    fields(`<label>接收容器<select id="stock-target">${state.vessels.map(v=>opt(v.id,vName(v),state.selected)).join('')}</select></label>`+
    action('stock-pour','手持倾倒',busy()||b.left<.01,true))+actions(action('stock-cap',b.capped?'打开瓶盖':'盖回瓶盖',busy())+action('stock-remove','移除工作液瓶',busy()));
}
function openQuick(r,v,b=null){
  if(!r||!v)return;
  if(busy()){lockMessage();return;}
  quick={r:r.id,v:v.id,b:b?.id||null,exact:!b,last:0};
  $('quick-target').textContent='接收容器 · '+vName(v);
  $('quick-name').textContent=r.name+' / '+r.label;
  $('quick-m').value=String(b?b.m:r.stock);
  $('quick-m').disabled=!!b||r.id==='water';
  $('quick-ml').value=String(Math.max(.01,Math.min(5,capacity(v)-volume(v),b?.left??Infinity)));
  $('quick-stock').hidden=true;
  $('hand-controls').hidden=!b;$('exact-fields').hidden=!!b;
  $('exact-toggle').setAttribute('aria-expanded','false');
  if(b){$('hand-ml').textContent='0.00 mL';$('hand-left').textContent=fmt(b.left,2)+' mL';}
  $('quick-dose').hidden=false;document.body.classList.add('quick-open');
  if(innerWidth<=600)stage.scrollIntoView({block:'nearest',behavior:'auto'});
  positionQuick();updateQuick();schedulePaint();
}

function positionQuick(){
  if(!quick)return;const v=vBy(quick.v);if(!v){closeQuick();return;}
  const g=vGeom(v),el=$('quick-dose'),dock=$('quick-dock');
  const useDock=view.w<620||view.h<300;
  if(!hand&&el.parentElement!==(useDock?dock:stage))(useDock?dock:stage).append(el);
  if(useDock)return;
  const q=worldToScreen({x:g.x,y:g.mouthY},camera),half=g.half*camera.z,ww=el.offsetWidth,hh=el.offsetHeight;
  const right=q.x+half+16,left=q.x-half-ww-16;
  const x=right+ww<view.w-7?right:left>=7?left:clamp(q.x-ww/2,8,view.w-ww-8);
  const y=clamp(q.y-20,8,Math.max(8,view.h-hh-8));
  el.style.left=x+'px';el.style.top=y+'px';
}
function updateQuick(){
  if(!quick)return;
  const v=vBy(quick.v),b=bBy(quick.b),r=byReagent[quick.r];
  if(!v||quick.b&&!b){closeQuick();return;}
  const ml=Number($('quick-ml').value),m=Number($('quick-m').value),room=Math.max(0,capacity(v)-volume(v));
  let msg='剩余容量 '+fmt(room,1)+' mL · 确认后播放倾倒动画。';
  let valid=Number.isFinite(ml)&&ml>=.01&&ml<=room+1e-9&&ml<=(b?.left??Infinity)+1e-9&&(r.id==='water'||Number.isFinite(m)&&m>=1e-6&&m<=.5)&&v.doses.length<300;
  if(!valid)msg='请检查浓度、余量或目标容量。';
  if(b){
    const allowed=pourAllowed(b,room,!!mouthTool(v))&&v.doses.length<300&&!busy();
    $('cap-status').textContent=b.capped?'瓶盖已关闭':'瓶盖已打开';
    $('quick-cap').textContent=b.capped?'开盖':'盖回';
    $('quick-cap').disabled=busy();$('quick-hold').disabled=!allowed&&!hand;
    $('quick-one').disabled=!allowed||b.left<1||room<1;
    $('exact-toggle').disabled=!!hand;
    $('hand-ml').textContent=fmt(hand?.amount??quick.last,2)+' mL';
    $('hand-left').textContent=fmt(b.left-(hand?.amount||0),2)+' mL';
    msg=b.capped?'请先打开瓶盖。取用完及时盖回。':'按住自动倾倒；也可拖动瓶旁旋转手柄控制角度。松手结束。';
    if(b.capped)valid=false;
    if(b.left<.01||room<.01||v.doses.length>=300)msg='瓶内余量或接收容量不足。';
  }
  if(mouthTool(v)){msg='瓶口已连接仪器，请先断开或通过该仪器滴加。';valid=false;}
  if(busy()&&!hand){msg='当前操作尚未结束。';valid=false;}
  if(hand){msg='正在手持倾倒，松手停止。';valid=false;}
  $('quick-close').disabled=!!hand;
  $('quick-note').textContent=msg;$('quick-confirm').disabled=!valid;
}
function toggleCap(b){
  if(!b||!ensureFree())return;
  commit(()=>{b.capped=!b.capped;},bName(b)+(b.capped?' · 盖回瓶盖':' · 打开瓶盖（瓶盖内面朝上放置）'));
}
function updateCameraUI(){
  $('zoom-reset').textContent=Math.round(camera.z*100)+'%';
  $('zoom-out').disabled=camera.z<=CAMERA_LIMITS.min+1e-6;
  $('zoom-in').disabled=camera.z>=CAMERA_LIMITS.max-1e-6;
  $('pan-mode').setAttribute('aria-pressed',String(panMode));stage.classList.toggle('pan-active',panMode);
}
function setZoom(z,anchor={x:view.w/2,y:view.h/2}){
  if(hand||drag||libDrag)return;camera=zoomCamera(camera,z,anchor,view.w,view.h);updateCameraUI();positionQuick();schedulePaint();
}
function startHand(ptr=null,origin=null){
  if(!quick?.b||busy())return false;
  const v=vBy(quick.v),b=bBy(quick.b);
  if(!v||!pourAllowed(b,capacity(v)-volume(v),!!mouthTool(v))||v.doses.length>=300){updateQuick();return false;}
  const g=vGeom(v),q=worldToScreen({x:g.x,y:g.mouthY},camera);
  const popup=$('quick-dose'),popupRight=popup.parentElement===stage&&parseFloat(popup.style.left)>q.x;
  let side=popupRight?-1:q.x<view.w*.46?1:-1;
  // Prefer the side away from the popup, except when that side would clip badly.
  if(side===-1&&q.x<100*g.s*camera.z)side=1;
  if(side===1&&view.w-q.x<100*g.s*camera.z)side=-1;
  hand={b:b.id,v:v.id,ptr,amount:0,elapsed:0,angle:0,last:performance.now(),side,manual:!!origin,origin,targetAngle:0};
  $('quick-hold').classList.add('holding');$('quick-hold').textContent='松手停止';
  stage.classList.add('hand-active');
  $('stop').disabled=false;$('stop').textContent='■ 停止倾倒';
  $('undo').disabled=true;$('redo').disabled=true;
  inspector();updateQuick();schedulePaint();return true;
}
function tickHand(now){
  const h=hand;if(!h)return;
  const b=bBy(h.b),v=vBy(h.v);if(!b||!v||b.capped){cancelHand();return;}
  const dt=clamp((now-h.last)/1000,0,.12);h.last=now;h.elapsed+=dt;
  const remaining=b.left-h.amount;
  const automatic=126+54*clamp((8-remaining)/8);
  const aim=h.manual?h.targetAngle:automatic;
  if(motionSpeed===0)h.angle=aim;
  else if(h.elapsed<.20)h.angle=0;
  else h.angle+=clamp(aim-h.angle,-dt*430,dt*430);

  h.amount=advanceHandPour(h.amount,dt,h.angle,b.left,capacity(v)-volume(v));
  $('hand-ml').textContent=fmt(h.amount,2)+' mL';$('hand-left').textContent=fmt(b.left-h.amount,2)+' mL';
  if(Math.min(b.left,capacity(v)-volume(v))-h.amount<.000001)finishHand();
}
function clearHandUI(){
  $('quick-hold').classList.remove('holding');$('quick-hold').textContent='按住倾倒 · 松手停止';stage.classList.remove('hand-active');
  $('motion-label').hidden=true;
}
function cancelHand(){
  if(!hand)return;hand=null;clearHandUI();refresh(false);schedulePaint();
}
function finishHand(){
  if(!hand)return;
  const h=hand,b=bBy(h.b),v=vBy(h.v),pose=handPose(h);
  hand=null;clearHandUI();
  if(!b||!v||!pourAllowed(b,capacity(v)-volume(v),!!mouthTool(v))){refresh(false);schedulePaint();return;}
  const ml=dispensedAmount(h.amount,b.left,capacity(v)-volume(v));
  if(quick)quick.last=ml;
  if(ml<.01){refresh(false);schedulePaint();return;}
  // Dispense exactly once. The continuous volume preview is not committed earlier.
  const anim=recordMotion('settle',v,{from:volume(v)+ml,to:volume(v)+ml,bottle:b.id,
    returnPose:pose?{x:pose.x,y:pose.y,angle:pose.angle}:null,duration:1300});
  commit(()=>{b.left=Math.max(0,b.left-ml);v.doses.push({id:b.reagent,ml,m:b.m});state.selected=v.id;selection={kind:'v',id:v.id};mode='add';},`${bName(b)} 手持倾倒 ${fmt(ml,2)} mL → ${vName(v)}`,anim);
}
$('quick-cap').onclick=()=>{const b=bBy(quick?.b);if(b)toggleCap(b);};
$('quick-hold').addEventListener('pointerdown',e=>{
  if(e.button!==0)return;e.preventDefault();if(startHand(e.pointerId))$('quick-hold').setPointerCapture?.(e.pointerId);
});
for(const event of ['pointerup','pointercancel','lostpointercapture'])$('quick-hold').addEventListener(event,e=>{if(hand&&hand.ptr===e.pointerId)finishHand();});
$('quick-hold').addEventListener('keydown',e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();if(!e.repeat)startHand('key');}});
$('quick-hold').addEventListener('keyup',e=>{if([' ','Enter'].includes(e.key)&&hand?.ptr==='key'){e.preventDefault();finishHand();}});
$('quick-hold').addEventListener('blur',()=>{if(hand?.ptr==='key')finishHand();});
$('quick-one').onclick=()=>{if(!quick)return;const b=bBy(quick.b);if(b)addDose(vBy(quick.v),byReagent[b.reagent],1,b.m,b);};
$('exact-toggle').onclick=()=>{if(!quick)return;quick.exact=!quick.exact;$('exact-fields').hidden=!quick.exact;$('exact-toggle').setAttribute('aria-expanded',String(quick.exact));positionQuick();};
$('zoom-in').onclick=()=>setZoom(camera.z*1.2);
$('zoom-out').onclick=()=>setZoom(camera.z/1.2);
$('zoom-reset').onclick=()=>{if(!hand){camera={z:1,x:0,y:0};updateCameraUI();positionQuick();schedulePaint();}};
$('pan-mode').onclick=()=>{if(!hand){panMode=!panMode;updateCameraUI();}};
window.addEventListener('blur',()=>{if(hand)finishHand();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&hand)finishHand();});
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&hand){e.preventDefault();finishHand();}});
$('quick-close').onclick=closeQuick;
$('quick-m').oninput=updateQuick;$('quick-ml').oninput=updateQuick;
$('quick-dose').addEventListener('keydown',e=>{if(e.key==='Escape'){if(hand)finishHand();else closeQuick();}if(e.key==='Enter'&&e.target.matches('input')&&!$('quick-confirm').disabled){e.preventDefault();$('quick-confirm').click();}});
$('quick-confirm').onclick=()=>{if(!quick)return;const r=byReagent[quick.r],v=vBy(quick.v),b=bBy(quick.b);addDose(v,r,Number($('quick-ml').value),r.id==='water'?0:Number($('quick-m').value),b);};
ctxEl.addEventListener('change',e=>{if(e.target.id==='stock-target'){state.selected=e.target.value;save();inspector();}});
$('stock-add').onclick=()=>addStock(byReagent[chosen]);
$('focus-mode').onclick=()=>{const on=document.body.classList.toggle('focus-lab');$('focus-mode').setAttribute('aria-pressed',String(on));measure();positionQuick();schedulePaint();};
window.addEventListener('resize',()=>{if(hand)finishHand();measure();positionQuick();schedulePaint();});

function dryIcon(kind,p=null){
 const paths={
 jar:`<path d="M6 8h22v5l2 4v13H4V17l2-4z" fill="#e1f0e8" stroke="#81a597"/><path d="M6 22h22v7H6z" fill="${p?.color||'#f8f5e6'}"/><rect x="5" y="3" width="24" height="6" rx="2" fill="#62877a"/><rect x="8" y="15" width="18" height="9" rx="2" fill="#fffdf4" stroke="#c6d8ca"/>`,
 spoon:'<path d="M3 19h20" stroke="#89a69b" stroke-width="5" stroke-linecap="round"/><ellipse cx="26" cy="19" rx="7" ry="5" fill="#dce8e0" stroke="#78988b"/>',
 dish:'<ellipse cx="17" cy="14" rx="14" ry="6" fill="#fbfdf5" stroke="#8fa99c"/><path d="M3 14q3 11 14 11t14-11q-14 8-28 0" fill="#dce8df" stroke="#8fa99c"/>',
 balance:'<rect x="3" y="15" width="28" height="15" rx="3" fill="#4c7668"/><ellipse cx="17" cy="12" rx="12" ry="5" fill="#cddbd2" stroke="#86a598"/><rect x="6" y="20" width="15" height="6" rx="1" fill="#c7e4c8"/><rect x="24" y="20" width="4" height="6" rx="1" fill="#f0f4e7"/>',
 rod:'<path d="M4 25L30 8" stroke="#8eaea6" stroke-width="5" stroke-linecap="round"/><path d="M5 24L29 8" stroke="#edf8ee" stroke-width="2.5" stroke-linecap="round"/>'
 };
 return `<svg viewBox="0 0 34 34" aria-hidden="true">${paths[kind]}</svg>`;
}
function arrangeDry(s){
 const j=s.dry.filter(d=>d.kind==='jar');
 j.forEach((d,i)=>{d.x=.13+(i%3)*.22;d.y=.51+Math.floor(i/3)*.17;});
 const at={spoon:[.17,.88],dish:[.54,.53],balance:[.48,.88],rod:[.82,.46]};
 for(const d of s.dry)if(at[d.kind]){[d.x,d.y]=at[d.kind];}
 if(s.dry.length&&s.vessels.length===1){s.vessels[0].x=.83;s.vessels[0].y=.89;}
}
function dryGuide(){
 if(!ensureFree())return;
 const next=fresh(),v=next.vessels[0];
 v.doses=[{id:'water',ml:100,m:0}];
 next.title='固体称量与溶解';next.caption='打开广口瓶 → 空皿去皮 → 药匙取样 → 记录净重 → 加入烧杯。';
 next.dry=[makeDry('jar',id(),.13,.51,'CuSO4'),...['spoon','dish','balance','rod'].map(k=>makeDry(k,id(),.5,.7))];
 arrangeDry(next);
 resetState(next,'载入：固体称量与溶解（虚拟 100 mL 水）');
 dryDraft={jar:next.dry[0].id,g:'.250',v:v.id};lib='powders';renderLibrary(true);selectDry(dryKind('balance'));
}
function addDry(kind,reagent=null,point=null){
 if(!ensureFree())return;
 if(state.dry.length>=12){toast('固体器材数量已达上限。');return;}
 if(kind!=='jar'&&dryKind(kind)){selectDry(dryKind(kind));toast('本版每类称量器材仅一件，已选中现有器材。');return;}
 if(kind==='jar'&&!Object.hasOwn(powderBy,reagent))return;
 const slots={jar:[.14+(state.dry.filter(d=>d.kind==='jar').length%3)*.22,.52],spoon:[.17,.88],dish:[.54,.53],balance:[.48,.88],rod:[.82,.46]};
 const [x,y]=slots[kind],d=makeDry(kind,id(),point?.x??x,point?.y??y,reagent);
 closeQuick();commit(()=>{state.dry.push(d);selection={kind:'d',id:d.id};mode='dry';if(kind==='jar')dryDraft.jar=d.id;},'添加 '+dryName(d));
}
function toggleDryCap(d){
 if(!ensureFree()||d?.kind!=='jar')return;
 commit(()=>{d.capped=!d.capped;},dryName(d)+(d.capped?' · 盖回瓶盖':' · 开盖，盖内面朝上'));
}
function dryWaste(d,label){
 if(d.mg)state.waste.push({label,ml:0,totals:powderTotals(d.reagent,d.mg),massMg:d.mg});
}
function cleanDry(d){
 if(!d||!ensureFree()||!['spoon','dish','rod'].includes(d.kind))return;
 const b=dryKind('balance');if(d.kind==='dish'&&b?.plate===d.id){toast('先将称量皿移离天平。');return;}
 const perform=()=>commit(()=>{dryWaste(d,dryName(d)+' 余样');d.mg=0;d.reagent=null;d.trace=null;d.weighed=null;d.dirty=false;},'清洁并干燥 '+dryName(d));
 if(d.mg)confirmBox('清洁并干燥','余样分类收集，不倒回原药品瓶。',perform);else perform();
}
function removeDry(d){
 if(!d||!ensureFree())return;
 const perform=()=>commit(()=>{dryWaste(d,dryName(d)+' 余样');const b=dryKind('balance');if(b?.plate===d.id){b.plate=null;b.tare=null;}state.dry=state.dry.filter(q=>q!==d);selection={kind:'v',id:state.selected};mode='add';},'移除 '+dryName(d));
 if(d.mg)confirmBox('移除器材','剩余固体单独记录为废物，不返回储备瓶。',perform);else perform();
}
function dryScoop(jar,spoon,mg){
 if(!ensureFree())return;
 try{
   sampleSolid(copy(jar),copy(spoon),mg);
   const anim=recordMotion('scoop',selectedV(),{duration:1150,dryFrom:spoon.id,dryTo:jar.id,powder:jar.reagent,mass:mg});
   commit(()=>{sampleSolid(jar,spoon,mg);selection={kind:'d',id:spoon.id};},`${dryName(spoon)} 从 ${dryName(jar)} 取样 ${grams(mg)}`,anim);
 }catch(e){toast(e.message);}
}
function dryDeposit(spoon,dish){
 if(!ensureFree())return;
 const b=dryKind('balance');
 if(!b||!dish||b.plate!==dish.id||b.tare!==DISH_MG){toast('先把洁净空称量皿放上天平并去皮。');return;}
 try{
   spoonToDish(copy(spoon),copy(dish));
   const mg=spoon.mg,r=spoon.reagent,anim=recordMotion('weigh-transfer',selectedV(),{duration:1350,dryFrom:spoon.id,dryTo:dish.id,powder:r,mass:mg});
   commit(()=>{spoonToDish(spoon,dish);selection={kind:'d',id:b.id};},`样品 ${grams(mg)} 转入称量皿`,anim);
 }catch(e){toast(e.message);}
}
function dryPlace(b,d){
 if(!ensureFree())return;
 if(!b||!d){toast('请先添加天平和称量皿。');return;}
 if(b.plate===d.id){selectDry(b);return;}
 if(d.mg||d.dirty){toast('先使用洁净、干燥的空称量皿去皮。');return;}
 commit(()=>{placeDish(b,d);selection={kind:'d',id:b.id};},'称量皿放置在天平秤盘上');
}
function dryLift(d){
 if(!ensureFree())return;
 const b=dryKind('balance');if(!b||b.plate!==d?.id)return;
 commit(()=>{b.plate=null;b.tare=null;d.x=.54;d.y=.53;selection={kind:'d',id:d.id};},'取下称量皿');
}
function dryDissolve(d,v){
 if(!ensureFree())return;
 if(!d||d.kind!=='dish'||!d.mg||d.weighed!==d.mg){toast('请先去皮称量并记录样品净重。');return;}
 if(dryKind('balance')?.plate===d.id){toast('先从天平取下称量皿。');return;}
 if(!v||!volume(v)||!isSolved(v)||mouthTool(v)){toast('接收容器须已有有效液相，且瓶口无操作仪器。');return;}
 try{
   const doses=dissolveSolid(v.doses,d.reagent,d.mg),mg=d.mg,r=d.reagent;
   const anim=recordMotion('solid-add',v,{duration:2400,dryFrom:d.id,powder:r,mass:mg});
   commit(()=>{v.doses=doses;d.mg=0;d.reagent=null;d.weighed=null;state.selected=v.id;selection={kind:'v',id:v.id};mode='add';},`${powderBy[r].label} ${grams(mg)}（${fmt(mg/powderBy[r].M,4)} mmol）加入 ${vName(v)}`,anim);
 }catch(e){toast(e.message);}
}
function dryStir(d,v){
 if(!ensureFree())return;
 if(!d||d.kind!=='rod'||d.dirty){toast('请先清洁并干燥玻璃棒。');return;}
 if(!v||!volume(v)||!isSolved(v)||mouthTool(v)){toast('请选择有液体、瓶口未连接器材的容器。');return;}
 commit(()=>{d.dirty=true;state.selected=v.id;},`玻璃棒搅拌 ${vName(v)}（平衡模型已假设充分混合）`,recordMotion('stir',v,{rod:d.id,duration:1700}));
}
function dryDragHint(d,q){
 if(d.kind==='spoon'){
   if(dryTarget(q,'jar',d.id))return '松开：选择取样质量';
   if(dryTarget(q,'dish',d.id))return '松开：将样品转至称量皿';
   if(dryTarget(q,'balance',d.id))return '禁止将药品直接放在秤盘上';
 }else if(d.kind==='dish'){
   if(dryTarget(q,'balance',d.id))return '松开：放置称量皿';
   if(dropV(q))return '松开：转入溶液（须记录净重）';
 }else if(d.kind==='rod'&&dropV(q))return '松开：搅拌液体';
 return '松开：放置 '+dryName(d);
}
function dropDry(d,q){
 if(d.kind==='spoon'){
   const jar=dryTarget(q,'jar',d.id),dish=dryTarget(q,'dish',d.id);
   if(dish&&d.mg){dryDeposit(d,dish);return true;}
   if(jar){dryDraft.jar=jar.id;selectDry(d);return true;}
   if(dryTarget(q,'balance',d.id)){toast('禁止直接向秤盘加样，请使用称量皿。');return true;}
   if(dropV(q)){toast('本版定量流程须先用称量皿称量。');return true;}
 }else if(d.kind==='dish'){
   const b=dryTarget(q,'balance',d.id);
   if(b){dryPlace(b,d);return true;}
   const v=dropV(q);if(v){dryDissolve(d,v);return true;}
 }else if(d.kind==='rod'){
   const v=dropV(q);if(v){dryStir(d,v);return true;}
 }
 return false;
}
function dryContext(d){
 const busyNow=busy(),b=dryKind('balance'),dish=dryKind('dish'),spoon=dryKind('spoon'),jars=state.dry.filter(q=>q.kind==='jar');
 const common=actions(action('dry-remove','移除器材',busyNow));
 const massRead=(label,mg)=>`<div class="dry-readout"><div><small>${label}</small><strong>${fmt(mg/1000,3)} g</strong></div><small>虚拟质量 · 1 mg</small></div>`;
 const title=heading(dryName(d),d.kind==='jar'?powderBy[d.reagent].name+' · M = '+powderBy[d.reagent].M.toFixed(2)+' g/mol':'固体取样与定量分析');
 if(d.kind==='jar')return title+massRead('瓶内库存',d.mg)+`<div class="procedure">${d.capped?'瓶盖已关闭。先打开瓶盖。':'已开盖，使用洁净药匙；取用完盖回。'}</div>`+
 actions(action('dry-cap',d.capped?'打开瓶盖':'盖回瓶盖',busyNow,true)+action('dry-pick-spoon',spoon?'选用药匙':'添加药匙',busyNow))+common;
 if(d.kind==='balance'){
   const attached=b.plate===dish?.id&&!!dish,net=b.tare===DISH_MG;
   return title+massRead(net?'净质量':'秤盘读数',balanceReading(b,attached?dish:null))+
   `<div class="procedure">${!attached?'把洁净空称量皿拖到秤盘；禁止直接称药品。':!net?'先空皿去皮。':dish.mg?'样品已上秤，记录净质量。':'已去皮。用药匙将样品转入称量皿。'}</div>`+
   actions(action('dry-place',dish?'放置空皿':'添加称量皿',busyNow||attached)+action('dry-tare','去皮 / TARE',busyNow||!attached||dish.mg!==0||dish.dirty,true)+action('dry-read','记录净质量',busyNow||!attached||!net||!dish.mg,true)+action('dry-lift','取下称量皿',busyNow||!attached))+common;
 }
 if(d.kind==='spoon'){
   if(!jars.some(j=>j.id===dryDraft.jar))dryDraft.jar=jars[0]?.id||'';
   const j=dryBy(dryDraft.jar);
   return title+massRead('药匙内样品',d.mg)+
   `<div class="procedure">${d.trace?'本次接触：'+esc(powderBy[d.trace].label)+'。换药品前清洁、干燥。':'洁净、干燥药匙。选择广口瓶后取样。'}${j?.capped?' 所选广口瓶尚未开盖。':''}</div>`+
   fields(`<label>广口瓶<select id="dry-jar">${opt('','选择药品',dryDraft.jar)}${jars.map(j=>opt(j.id,dryName(j)+(j.capped?'（已盖）':'（开盖）'),dryDraft.jar)).join('')}</select></label><label>取样质量 / g<input id="dry-mass" type="number" min=".001" max=".500" step=".001" value="${esc(dryDraft.g)}"></label>`+action('dry-scoop','取样',busyNow||!j||j.capped||d.mg>=500,true))+
   actions(action('dry-deposit','转至称量皿',busyNow||!d.mg||!dish,true)+action('dry-clean','清洁并干燥',busyNow||!d.dirty))+common;
 }
 if(d.kind==='dish'){
   const onScale=b?.plate===d.id;
   const targets=state.vessels.filter(v=>volume(v)>0&&!mouthTool(v)&&isSolved(v));
   if(!targets.some(v=>v.id===dryDraft.v))dryDraft.v=targets[0]?.id||'';
   return title+massRead(d.weighed===d.mg&&d.mg?'已记录净质量':'皿内样品',d.mg)+
   `<div class="procedure">${onScale?'称量皿位于天平。记录净重后取下。':d.weighed===d.mg&&d.mg?'净重已记录，拖至接收容器或选择下方转入。':'称量前先放空皿去皮。'}</div>`+
   (onScale?actions(action('dry-select-balance','操作天平',busyNow,true)+action('dry-lift','取下称量皿',busyNow)):fields(`<label>接收容器<select id="dry-vessel">${vesselOptions(targets,dryDraft.v)}</select></label>`+action('dry-dissolve','转入溶液',busyNow||!d.mg||d.weighed!==d.mg||!dryDraft.v,true)))+
   actions(action('dry-place','放置空皿至天平',busyNow||!b||onScale||d.mg>0||d.dirty)+action('dry-clean','清洁并干燥',busyNow||onScale||!d.dirty))+common;
 }
 const targets=state.vessels.filter(v=>volume(v)>0&&!mouthTool(v)&&isSolved(v));
 if(!targets.some(v=>v.id===dryDraft.v))dryDraft.v=targets[0]?.id||'';
 return title+`<div class="procedure">${d.dirty?'玻璃棒已接触试液，须清洁。':'拖到容器进行轻柔搅拌。'}</div>`+
 fields(`<label>接收容器<select id="dry-vessel">${vesselOptions(targets,dryDraft.v)}</select></label>`+action('dry-stir','搅拌',busyNow||d.dirty||!dryDraft.v,true))+
 actions(action('dry-clean','清洁并干燥',busyNow||!d.dirty))+common;
}
function dryAct(a){
 const d=selectedDry(),b=dryKind('balance'),dish=dryKind('dish'),spoon=dryKind('spoon');
 if(!d||!ensureFree())return;
 if(a==='cap')toggleDryCap(d);
 else if(a==='remove')removeDry(d);
 else if(a==='clean')cleanDry(d);
 else if(a==='pick-spoon'){if(spoon){dryDraft.jar=d.id;selectDry(spoon);}else addDry('spoon');}
 else if(a==='place'){if(!dish)addDry('dish');else dryPlace(b,dish);}
 else if(a==='lift')dryLift(dish);
 else if(a==='select-balance')selectDry(b);
 else if(a==='tare'){try{tareDish(copy(b),copy(dish));commit(()=>tareDish(b,dish),'天平空皿去皮：0.000 g');}catch(e){toast(e.message);}}
 else if(a==='read'){try{recordMass(copy(b),copy(dish));commit(()=>recordMass(b,dish),'记录净质量 '+grams(dish.mg));}catch(e){toast(e.message);}}
 else if(a==='scoop'){try{dryScoop(dryBy(dryDraft.jar),spoon,mgFromG(dryDraft.g));}catch(e){toast(e.message);}}
 else if(a==='deposit')dryDeposit(spoon,dish);
 else if(a==='dissolve')dryDissolve(dish,vBy(dryDraft.v));
 else if(a==='stir')dryStir(d,vBy(dryDraft.v));
}
ctxEl.addEventListener('input',e=>{if(e.target.id==='dry-mass')dryDraft.g=e.target.value;});
ctxEl.addEventListener('change',e=>{
 if(e.target.id==='dry-jar'){dryDraft.jar=e.target.value;renderContext(true);}
 if(e.target.id==='dry-vessel'){dryDraft.v=e.target.value;renderContext(true);}
});
$('dry-guide').onclick=dryGuide;


function heatIcon(kind){
 const p=kind==='heater'?'<rect x="3" y="17" width="28" height="14" rx="3" fill="#496d64"/><ellipse cx="17" cy="16" rx="13" ry="6" fill="#9ab4a7" stroke="#6b9385"/><ellipse cx="17" cy="16" rx="9" ry="4" fill="#cbd8cb"/><circle cx="26" cy="25" r="3" fill="#e5a35d"/>':'<rect x="14" y="2" width="17" height="13" rx="3" fill="#507c6f"/><rect x="17" y="5" width="11" height="6" rx="1" fill="#d0e5cd"/><path d="M20 15V20H10V30" stroke="#7f9e96" stroke-width="2.5" fill="none"/><circle cx="10" cy="30" r="2.5" fill="#b7cebf"/>';
 return `<svg viewBox="0 0 34 34" aria-hidden="true">${p}</svg>`;
}
function heatGeo(a){
 const {w,h,s}=view,v=vBy(a.target),g=v&&vGeom(v);
 if(a.kind==='heater'){
   if(g)return {x:g.x,y:g.y+46*s,s,w:166*s,h:46*s,g,v};
   return {x:clamp(a.x*w,83*s+6,w-83*s-6),y:clamp(a.y*h,60*s,h-48),s,w:166*s,h:46*s};
 }
 if(g){
   const side=g.x+136*s<w?1:-1,dx=side*106*s;
   const heater=heatKind('heater')?.target===v.id;
   return {x:g.x+dx,y:g.y+(heater?46*s:0),s,w:50*s,h:g.shape.height*s+60*s,g,v,side};
 }
 return {x:clamp(a.x*w,37*s+6,w-37*s-6),y:clamp(a.y*h,145*s+8,h-48),s,w:66*s,h:145*s};
}
function heatBox(a,g){
 if(a.kind==='probe'&&g.g)return {kind:'h',id:a.id,x:g.x-27*g.s,y:g.g.mouthY-56*g.s,w:54*g.s,h:64*g.s,geo:g};
 return {kind:'h',id:a.id,x:g.x-g.w/2-5,y:g.y-g.h-5,w:g.w+10,h:g.h+15,geo:g};
}
function paintHeat(a,g,now){
 const c=ctx,{x,y,s}=g,v=g.v,selected=selection.kind==='h'&&selection.id===a.id,hot=v&&tempFor(v)>25.05,on=!!(v&&heatRun?.v===v.id&&heatRun.power>0);
 c.save();c.translate(x,y);c.scale(s,s);
 if(a.kind==='heater'){
   if(selected){rr(c,-88,-51,176,60,8);c.strokeStyle='#549e89';c.lineWidth=1.1;c.setLineDash([4,4]);c.stroke();c.setLineDash([]);}
   c.fillStyle='#365e5125';c.beginPath();c.ellipse(0,5,81,5,0,0,Math.PI*2);c.fill();
   rr(c,-83,-34,166,34,7);let metal=c.createLinearGradient(0,-34,0,0);metal.addColorStop(0,'#5c8276');metal.addColorStop(1,'#31584f');c.fillStyle=metal;c.fill();c.strokeStyle='#365d52';c.lineWidth=1.2;c.stroke();
   polygon(c,[[-83,-33],[-68,-49],[68,-49],[83,-33]]);c.fillStyle='#a7c0b2';c.fill();c.strokeStyle='#739a88';c.stroke();
   rr(c,-64,-49,128,9,4);c.fillStyle=hot?'#c7b5a0':'#d6e0d5';c.fill();c.strokeStyle='#8fa99a';c.stroke();
   line(c,[[-58,-46],[58,-46]],'#f0f5e9',1.1);
   rr(c,-68,-25,84,17,3);c.fillStyle='#d5e6d3';c.fill();text(c,on?heatRun.power+' W':'OFF',-26,-16,11,'#315a49','center','700');
   c.beginPath();c.arc(54,-17,12,0,Math.PI*2);c.fillStyle='#234b42';c.fill();c.strokeStyle='#94b3a4';c.stroke();
   const ang=on?-.95+heatRun.power/THERMAL.maxPower*2.1:-2.35;
   line(c,[[54,-17],[54+Math.cos(ang)*9,-17+Math.sin(ang)*9]],'#f2efdb',1.5);
   c.beginPath();c.arc(29,-17,3.2,0,Math.PI*2);c.fillStyle=on?'#ffbc66':hot?'#d99551':'#89a49a';c.fill();
   text(c,'HEAT',30,-5,6.8,'#d6e6da');c.restore();
   if(!g.v)text(c,'电加热台',x,y+14*s,10*s,'#315e50');
   return;
 }
 if(g.g){
   const vg=g.g,side=g.side,baseY=y,top=(vg.mouthY-baseY)/s-37,probeX=-side*83;
   // Independent stable support and clamp. Probe tip is immersed but clear of glass bottom.
   rr(c,-20,-5,40,7,2);c.fillStyle='#708d80';c.fill();
   line(c,[[0,-5],[0,top-8]],'#8aa69a',5);line(c,[[0,top-8],[probeX,top-8]],'#7c9f91',4);
   line(c,[[1,-5],[1,top-8]],'#d9e6dc',1.1);
   rr(c,-26,top-16,52,35,5);c.fillStyle='#49766a';c.fill();c.strokeStyle='#365f53';c.lineWidth=1.2;c.stroke();
   rr(c,-21,top-11,42,19,3);c.fillStyle='#d6ebcf';c.fill();c.strokeStyle='#345e51';c.stroke();
   text(c,volume(v)?fmt(heatV()?.id===v.id?heatReadoutTemp:tempFor(v),1)+'°':'—',0,top-1,12,'#285444','center','700');text(c,'TEMP',0,top+13,7,'#e1eee0');
   const poly=vg.shape.poly.map(([u,b])=>[vg.x+u*s,vg.y+b*s]);
   const level=volume(v)>0?liquidHeight(poly,clamp(volume(v)/capacity(v))*.93):vg.y;
   const tip=volume(v)>0?(level+(vg.y-level)*.58-y)/s:(vg.y-y)/s-8;
   line(c,[[probeX,top-8],[probeX,Math.min(-3,tip)]],'#597f77',3.6);
   line(c,[[probeX-1,top-7],[probeX-1,Math.min(-4,tip)-1]],'#e4f3e8',1.2);
   rr(c,probeX-2,Math.min(-7,tip)-8,4,8,2);c.fillStyle='#6b998f';c.fill();
   if(selected){rr(c,-29,top-20,58,43,7);c.strokeStyle='#4ca58e';c.setLineDash([4,4]);c.lineWidth=1.3;c.stroke();c.setLineDash([]);}
 }else{
   rr(c,-19,-5,38,7,2);c.fillStyle='#78998b';c.fill();line(c,[[20,-4],[20,-151]],'#84a598',4);line(c,[[20,-150],[0,-150]],'#84a598',3);
   rr(c,-24,-145,48,34,6);c.fillStyle='#49766a';c.fill();c.strokeStyle='#365f53';c.stroke();
   rr(c,-19,-139,38,20,3);c.fillStyle='#d6ebcf';c.fill();text(c,'—',0,-129,15,'#285444');
   line(c,[[0,-111],[0,-8]],'#6e9a8c',4);line(c,[[-1,-108],[-1,-10]],'#d4e9de',1.2);rr(c,-3,-13,6,11,2);c.fillStyle='#547f70';c.fill();
   if(selected){rr(c,-30,-151,60,159,7);c.strokeStyle='#4ca58e';c.setLineDash([4,4]);c.stroke();c.setLineDash([]);}
 }
 c.restore();
 if(!g.g)text(c,'数字温度计',x,y+14*s,10*s,'#315e50');
}
function paintHeatEffects(now){
 const r=state.heat.record;if(!r||r.temp<=30||!motionSpeed)return;
 const v=vBy(r.v);if(!v)return;const g=vGeom(v),s=g.s,alpha=Math.min(.30,(r.temp-30)/120);
 // A faint heat-shimmer icon outside the beaker, not boiling bubbles or steam.
 ctx.save();ctx.globalAlpha=alpha;
 for(let i=0;i<3;i++){
   const x=g.x+g.half+(12+i*10)*s,y=g.y-(13+i*3)*s,p=heatRun?now/620:0;
   ctx.beginPath();ctx.moveTo(x,y);ctx.bezierCurveTo(x-4*s,y-9*s,x+4*s+Math.sin(p+i)*2*s,y-15*s,x,y-23*s);
   ctx.strokeStyle='#b17d45';ctx.lineWidth=1.5*s;ctx.stroke();
 }
 ctx.restore();
}
function heatChoice(){
 const chosenId=$('heat-vessel').value;
 return vBy(chosenId)||heatV()||selectedV();
}
function selectHeat(a){
 if(!a||hand)return;
 closeQuick();selection={kind:'h',id:a.id};mode='heat';if(a.target){state.selected=a.target;$('heat-vessel').value=a.target;}heatOpen=true;
 refresh(true);schedulePaint();
}
function addHeat(kind,v=null,pos=null){
 if(!ensureFree()||!Object.hasOwn(HEAT_NAMES,kind))return;
 const exists=heatKind(kind);if(exists){if(v&&heatEligible(v))attachHeat(exists,v);else selectHeat(exists);return;}
 const a={kind,id:id(),target:v&&heatEligible(v)?v.id:null,x:pos?.x??(kind==='heater'?.28:.72),y:pos?.y??.82};
 closeQuick();commit(()=>{state.heat.items.push(a);selection={kind:'h',id:a.id};if(a.target)state.selected=a.target;heatOpen=true;mode='heat';},'添加 '+HEAT_NAMES[kind]);
}
function attachHeat(a,v){
 if(!ensureFree())return;
 if(!a||!heatEligible(v)){toast('热学器材仅连接无其他装置的 25–200 mL 纯水烧杯。');return;}
 commit(()=>{a.target=v.id;selection={kind:'h',id:a.id};state.selected=v.id;heatOpen=true;},`${HEAT_NAMES[a.kind]} 连接 ${vName(v)}`);
}
function heatContext(a){
 return heading(HEAT_NAMES[a.kind],a.target?'已连接 '+vName(vBy(a.target)):'未连接烧杯')+
 '<p class="procedure">本版为纯水温度实验。选择热学面板组装装置；达到目标自动断电。</p>'+actions(action('heat-open','打开热学面板',false,true));
}
function heatAct(a){
 if(a==='open'){closeQuick();heatOpen=true;refreshHeat();schedulePaint();}
}
function heatGuide(){
 if(!ensureFree())return;
 const next=fresh(),v=next.vessels[0];v.doses=[{id:'water',ml:100,m:0}];
 v.x=.47;v.y=.89;next.title='纯水加热与冷却';next.caption='连接加热台与温度计 · 改变功率 · 记录温度、能量与中性 pH';
 next.heat.items=['heater','probe'].map((kind,i)=>({kind,id:id(),target:v.id,x:i?.72:.28,y:.82}));
 resetState(next,'载入：开放烧杯纯水加热（100 mL）');
 selectHeat(heatKind('heater'));
}
function bindHeat(){
 if(!ensureFree())return;
 const v=heatChoice();
 if(!heatEligible(v)){toast('仅支持无其他连接器材的 25–200 mL 纯水烧杯。');return;}
 closeQuick();commit(()=>{
  for(const kind of ['heater','probe']){
   let a=heatKind(kind);if(!a){a={kind,id:id(),target:null,x:kind==='heater'?.28:.72,y:.82};state.heat.items.push(a);}
   a.target=v.id;
  }
  selection={kind:'h',id:heatKind('heater').id};state.selected=v.id;heatOpen=true;mode='heat';
 },'组装电加热台与温度计 → '+vName(v));
}
function detachHeat(){
 if(!ensureFree())return;
 commit(()=>{for(const a of state.heat.items)a.target=null;selection={kind:'v',id:state.selected};heatOpen=true;},'解除加热及测温连接');
}
function setHeatPanel(show){
 $('heat-panel').hidden=!show;document.body.classList.toggle('heat-active',show);
}
function heatGraph(r){
 if(!r){$('heat-chart').innerHTML='<p class="muted">开始操作后记录温度曲线。</p>';$('heat-ledger').innerHTML='';return;}
 const end=Math.max(1,r.time),x=t=>37+t/end*345,y=T=>117-(T-25)/50*95;
 const p=r.points.concat([{t:r.time,T:r.temp}]);
 $('heat-chart').innerHTML=`<svg viewBox="0 0 400 145" aria-label="Temperature versus simulated time">${[25,50,75].map(t=>`<path d="M37 ${y(t)}H382" stroke="#deebe2"/><text x="31" y="${y(t)+3}" fill="#638377" font-size="10" text-anchor="end">${t}</text>`).join('')}<text x="37" y="11" font-size="10" fill="#638377">Temperature (°C)</text><polyline fill="none" stroke="#268674" stroke-width="2" stroke-linejoin="round" points="${p.map(q=>`${x(q.t)},${y(q.T)}`).join(' ')}"/><circle cx="${x(r.time)}" cy="${y(r.temp)}" r="3" fill="#268674"/><text x="37" y="135" font-size="10" fill="#638377">0 s</text><text x="382" y="135" font-size="10" fill="#638377" text-anchor="end">${fmt(r.time,0)} s</text></svg>`;
 const net=r.C*(r.temp-25);
 $('heat-ledger').innerHTML=row('累计输入热量',fmt(r.input/1000,3)+' kJ')+row('向环境散热',fmt(r.loss/1000,3)+' kJ')+row('水与烧杯净储热',fmt(net/1000,3)+' kJ')+row('收支残差',sci(r.input-r.loss-net)+' J')+row('总热容',fmt(r.C,1)+' J/K');
}
function refreshHeat(){
 const show=heatOpen||thermalLock();
 setHeatPanel(show);if(!show)return;
 const sel=$('heat-vessel'),old=sel.value,heater=heatKind('heater'),probe=heatKind('probe'),v0=heatV();
 const targetId=thermalHot()?state.heat.record.v:(vBy(old)?old:heater?.target||selectedV()?.id);
 const opts=state.vessels.map(v=>opt(v.id,vName(v)+(heatEligible(v)?' · 纯水':' · 不适用'),targetId)).join('');
 if(sel.dataset.opts!==opts){sel.innerHTML=opts;sel.dataset.opts=opts;}
 if(!vBy(sel.value)&&state.vessels.length)sel.value=state.vessels[0].id;
 const v=heatV(),r=state.heat.record?.v===v?.id?state.heat.record:null;
 const selected=heatChoice(),configured=!!(v&&probe?.target===v.id&&heatEligible(v)&&ready(v)&&entry(v)?.status==='ok');
 const usable=!normalBusy()&&!heatRun;
 $('heat-target').textContent=v?`${vName(v)} · ${fmt(volume(v),1)} mL`:'先选择合适的纯水烧杯';
 $('heat-links').textContent='电加热台：'+(heater?.target?vName(vBy(heater.target)):'未连接')+'　温度计：'+(probe?.target?vName(vBy(probe.target)):'未连接');
 heatReadoutTemp=r?.temp??25;$('heat-temp').textContent=fmt(heatReadoutTemp,1)+' ℃';$('heat-time').textContent=fmt(r?.time??0,0)+' s';$('heat-energy').textContent=fmt((r?r.C*(r.temp-25):0)/1000,2)+' kJ';
 $('heat-hide').disabled=thermalLock();sel.disabled=thermalLock();
 $('heat-bind').disabled=busy()||!heatEligible(selected)||!!(configured&&selected.id===v.id);
 $('heat-detach').disabled=busy()||!state.heat.items.some(a=>a.target);
 $('heat-remove').disabled=busy()||!state.heat.items.length;
 $('heat-power').disabled=!!heatRun;$('heat-goal').disabled=!!heatRun;
 $('heat-start').disabled=!usable||!configured||Number($('heat-goal').value)<=(r?.temp??25)+1e-7;
 $('heat-cool').disabled=!usable||!thermalHot()||!configured;
 $('heat-pause').disabled=!heatRun;
 $('heat-message').textContent=heatRun?(heatRun.power?'正在加热；达到目标自动断电。':'自然冷却模型运行中。')+' 模拟速度 '+$('heat-speed').value+'×。':thermalHot()?'电源已断开；温度停在当前模拟时刻。继续加热或自然冷却至室温后，恢复其他物料操作。':configured?'装置准备完成。加热仅限纯水，25–75 ℃；不模拟沸腾。':'请选择装有 25–200 mL 纯水的开放烧杯，且没有其他连接装置，然后组装。';
 if($('heat-details').open)heatGraph(r);
}
function appendHeatPoint(r,force=false){
 const last=r.points.at(-1);
 if(force||r.time-last.t>=2){if(r.time>last.t+1e-9)r.points.push({t:r.time,T:r.temp});else last.T=r.temp;
  if(r.points.length>500)r.points=[r.points[0],...r.points.slice(1,-1).filter((_,i)=>i%2===1),r.points.at(-1)];
 }
}
function startHeat(cool=false){
 if(heatRun||normalBusy()||drag||libDrag)return;
 const v=heatV(),probe=heatKind('probe');
 if(!heatEligible(v)||probe?.target!==v.id||!ready(v)||entry(v)?.status!=='ok'){toast('先组装符合模型范围的纯水加热装置。');return;}
 const old=state.heat.record,r=old?.v===v.id&&Math.abs(old.ml-volume(v))<1e-7?old:newHeatRecord(v.id,volume(v));
 const power=cool?0:Number($('heat-power').value),target=cool?25:Number($('heat-goal').value);
 if(cool?r.temp<=25:target<=r.temp||!Number.isFinite(power)||power<=0||power>THERMAL.maxPower||target>75){toast('检查当前温度与目标设置。');return;}
 closeQuick();undo.push(copy(state));undo=undo.slice(-80);redo=[];
 state.heat.record=r;heatRun={v:v.id,power,target,last:performance.now()};
 heatOpen=true;state.selected=v.id;selection={kind:'h',id:heatKind('heater').id};
 note(cool?'开始自然冷却':`开始加热：有效功率 ${power} W，目标 ${target} ℃`);
 save();refresh(true);schedulePaint();
}
function tickHeat(now){
 const run=heatRun;if(!run)return;
 const r=state.heat.record,dt=Math.max(0,Math.min(.12,(now-run.last)/1000));run.last=now;
 const speed=Number($('heat-speed').value);
 const next=advanceHeat(r,run.power,dt*speed,run.target);
 const done=next.done;delete next.done;state.heat.record=next;
 appendHeatPoint(next,done);
 if(done){finishHeat(run.power?'达到目标，自动断电':'已冷却至室温');return;}
 if(now-heatLastUI>135){heatLastUI=now;refreshHeat();inspector();}
 if(now-heatLastSave>1100){heatLastSave=now;save();}
}
function finishHeat(reason){
 if(!heatRun)return;
 heatRun=null;const r=state.heat.record;if(r)appendHeatPoint(r,true);
 note(reason+' · '+fmt(r?.temp,2)+' ℃');
 $('motion-label').hidden=true;compute();save();refresh(true);schedulePaint();
}
$('heat-guide').onclick=heatGuide;
$('heat-bind').onclick=bindHeat;$('heat-detach').onclick=detachHeat;
$('heat-remove').onclick=()=>{if(!ensureFree())return;commit(()=>{state.heat={items:[],record:null};selection={kind:'v',id:state.selected};heatOpen=false;mode='add';},'移除热学器材');};
$('heat-start').onclick=()=>startHeat(false);$('heat-cool').onclick=()=>startHeat(true);
$('heat-pause').onclick=()=>finishHeat('已手动停止');
$('heat-hide').onclick=()=>{if(!thermalLock()){heatOpen=false;selection={kind:'v',id:state.selected};mode='add';refresh(true);schedulePaint();}};
$('heat-goal').onchange=refreshHeat;$('heat-vessel').onchange=()=>{state.selected=$('heat-vessel').value;refreshHeat();};
$('heat-details').addEventListener('toggle',()=>{if($('heat-details').open)refreshHeat();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&heatRun)finishHeat('页面隐藏，暂停热学操作');});
window.addEventListener('pagehide',()=>{if(heatRun)finishHeat('页面离开，暂停热学操作');});


function gasGeo(t,source){
  const {w,h,s}=view;
  const gs=Math.min(s,w/325);
  let x=clamp(t.x*w,70*gs+7,w-70*gs-7);
  const y=clamp(t.y*h,Math.min(137*gs+12,h-48),h-48);
  // Keep the receiving vessel clear of the flask silhouette.
  if(source&&Math.abs(x-source.x)<source.half+75*gs&&Math.abs(y-source.y)<132*gs){
    const choices=[source.x-source.half-75*gs,source.x+source.half+75*gs].filter(q=>q>=70*gs+7&&q<=w-70*gs-7);
    if(choices.length)x=choices.sort((a,b)=>Math.abs(a-x)-Math.abs(b-x))[0];
    else x=source.x<w/2?w-70*gs-7:70*gs+7;
  }
  return {x,y,s:gs,w:132*gs,h:132*gs,attached:!!source,source};
}
function gasRoute(g){
  if(!g.source)return [];
  const a=g.source,s=g.s;
  const y1=a.mouthY-9*a.s,y2=g.y-g.h+17*s;
  const yy=Math.max(12,Math.min(y1,y2)-24*s);
  return [[a.x,y1],[a.x,yy],[g.x,yy],[g.x,y2]];
}
function alongGasRoute(points,f){
  const lengths=points.slice(1).map((p,i)=>Math.hypot(p[0]-points[i][0],p[1]-points[i][1]));
  const sum=lengths.reduce((a,b)=>a+b,0);let d=clamp(f)*sum;
  for(let i=0;i<lengths.length;i++){
    if(d<=lengths[i]||i===lengths.length-1){
      const k=lengths[i]?clamp(d/lengths[i]):0,a=points[i],b=points[i+1];
      return {x:a[0]+(b[0]-a[0])*k,y:a[1]+(b[1]-a[1])*k};
    }
    d-=lengths[i];
  }
  return {x:points.at(-1)[0],y:points.at(-1)[1]};
}
function paintGasCell(t,g,p){
  const c=ctx,{x,y,s}=g,run=motion?.type==='gas-sample'&&motion.tool===t.id&&p<1;
  const open=run&&p>.12&&p<.85,amount=run?t.sample.mol*ease(clamp((p-.30)/.55)):t.sample.mol;
  const route=gasRoute(g);
  if(route.length){
    const a=g.source;
    // Virtual port collar, not a real stopper/sealed pressure vessel.
    c.save();
    rr(c,a.x-18*a.s,a.mouthY-8*a.s,36*a.s,10*a.s,3*a.s);c.fillStyle='#658b80';c.fill();c.strokeStyle='#456f64';c.lineWidth=1*a.s;c.stroke();
    line(c,route,'#608c82',7*s);line(c,route,'#d4e9df',4.1*s);line(c,route,'#f4fbf5',1.3*s);
    if(open){
      for(let i=0;i<7;i++){
        const q=alongGasRoute(route,(p*2.7+i/7)%1);
        c.beginPath();c.arc(q.x,q.y,2.2*s,0,Math.PI*2);c.fillStyle='#439a92';c.fill();
      }
    }
    c.restore();
  }
  c.save();c.translate(x,y);c.scale(s,s);
  c.beginPath();c.ellipse(0,4,64,5,0,0,Math.PI*2);c.fillStyle='#315b4b22';c.fill();
  const active=selection.kind==='t'&&selection.id===t.id;
  if(active){rr(c,-70,-138,140,148,9);c.strokeStyle='#50a28a';c.lineWidth=1.2;c.setLineDash([4,4]);c.stroke();c.setLineDash([]);}
  // Broad support and fixed-volume transparent sample cell.
  rr(c,-62,-13,124,13,4);c.fillStyle='#526f65';c.fill();c.strokeStyle='#385c52';c.lineWidth=1.2;c.stroke();
  rr(c,-52,-99,104,87,13);
  const grad=c.createLinearGradient(-52,0,52,0);grad.addColorStop(0,'#bbd8d0');grad.addColorStop(.18,'#f7fcf7');grad.addColorStop(.6,'#e2f0ea');grad.addColorStop(1,'#a5c5bb');
  c.fillStyle=grad;c.fill();c.strokeStyle='#719e92';c.lineWidth=1.5;c.stroke();
  rr(c,-18,-112,36,15,4);c.fillStyle='#c6e0d6';c.fill();c.strokeStyle='#779f92';c.stroke();
  rr(c,-17,-120,34,12,4);c.fillStyle='#557e70';c.fill();
  line(c,[[0,-120],[0,-115]],'#d8ede0',4);
  c.beginPath();c.arc(0,-115,10,0,Math.PI*2);c.fillStyle='#315e52';c.fill();c.strokeStyle='#81aa97';c.stroke();
  c.save();c.translate(0,-115);c.rotate(open?Math.PI/2:0);rr(c,-15,-3,30,6,2);c.fillStyle=open?'#d9a45c':'#b6d1bc';c.fill();c.restore();
  // Dots are a legend for invisible CO2 molecules; no liquid level or purity claim.
  if(amount>1e-10){
    const n=Math.min(14,Math.max(3,Math.round(5+Math.log10(amount*1e6+1)*4)));
    c.save();c.globalAlpha=run?.55+.35*Math.sin(Math.PI*p):.7;
    for(let i=0;i<n;i++){
      const a=i*2.39996,b=Math.sqrt((i+.5)/n);
      const xx=Math.cos(a)*b*41,yy=-72+Math.sin(a)*b*21;
      c.beginPath();c.arc(xx,yy,1.7,0,Math.PI*2);c.fillStyle='#73afa5';c.fill();
    }
    c.restore();
  }
  line(c,[[-45,-86],[-45,-43]],'#ffffff',2.2);
  rr(c,-46,-47,92,29,4);c.fillStyle='#fcfdf5';c.fill();c.strokeStyle='#c6dcd0';c.lineWidth=1;c.stroke();
  text(c,'CO₂ · '+fmt(amount*1000,3)+' mmol',0,-37,10,'#2d6153','center','650');
  text(c,t.sample.ml+' mL 固定气室',0,-25,9,'#6a877b');
  text(c,open?'连通取样':'阀门关闭',0,-104,8.8,open?'#ad783a':'#52796c','center','600');
  c.restore();
  text(c,'虚拟集气室',x,y+14*s,11*s,'#305d52','center','650');
  text(c,g.attached?'已连接 · 仅 CO₂ 计量':'未连接 · 样品保持隔离',x,y+27*s,9*s,'#6c877d');
}
function canSampleGas(t,v){
  return !!(t?.kind==='gasline'&&t.sample.mol===0&&v?.type==='flask'&&v.gas&&isSolved(v)&&
     (entry(v)?.gas?.find(q=>q.id==='CO2gas')?.mol||0)>1e-10);
}
function gasContext(t,v,title,link){
  const b=busy(),filled=t.sample.mol>0,ok=canSampleGas(t,v);
  const info=!v?'请选择已启用虚拟 CO₂ 气相的锥形瓶，或将集气装置拖到该瓶。':
    filled?'样品已隔离。先将它转入独立气体台账，才能再次取样。':
    !ok?'源气相尚无足够的可靠 CO₂ 计算量。可断开装置后继续虚拟实验。':
    '集气室不含待跟踪的 CO₂，阀门关闭。点击阀门或下方按钮，一次连通求平衡并隔离样品。';
  return title+link+
    `<div class="gas-readout"><div><small>已收集 CO₂</small><strong>${fmt(t.sample.mol*1000,4)} <span>mmol</span></strong></div><div><small>样品 CO₂ 分压</small><strong>${sci(samplePressure(t.sample))} <span>bar</span></strong></div></div>`+
    `<p class="procedure">${esc(info)}</p>`+
    fields(`<label>固定气室容积<select id="gas-volume" ${b||filled?'disabled':''}>${SAMPLE_VOLUMES.map(n=>opt(String(n),n+' mL',String(t.sample.ml))).join('')}</select></label>`+
      action('gas-sample','连通并取样',b||!ok,true)+action('gas-empty','样品转入台账',b||!filled))+
    `<p class="gas-foot">只跟踪 CO₂ 的物质的量与分压；不是气体纯度、总压力、真空状态或真实流速。气室容积固定，圆点是不可见分子的示意。</p>`;
}
function collectGas(t){
  if(!ensureFree())return;
  const v=vBy(t?.target);
  if(!canSampleGas(t,v)){toast(t?.sample?.mol>0?'集气室已有样品，请先转入台账。':'请连接具有可靠 CO₂ 气相的锥形瓶。');return;}
  try{
    const result=planGasSample(v.doses,optionsFor(v),t.sample);
    const anim=recordMotion('gas-sample',v,{duration:1950,tool:t.id,sampleMol:result.transferred});
    closeQuick();
    commit(()=>{
      v.doses=result.remaining;t.sample=result.sample;state.selected=v.id;selection={kind:'t',id:t.id};mode='tool';
    },`虚拟双气室取样：CO₂ ${fmt(result.transferred*1000,5)} mmol 转入 ${t.sample.ml} mL 集气室；阀门关闭`,anim);
  }catch(e){toast(e.message);}
}
function discardGas(t){
  if(!ensureFree()||!t?.sample?.mol)return;
  confirmBox('转移隔离样品','样品计入独立虚拟气体台账，不返回源容器、不模拟真实排放。',()=>{
    commit(()=>{state.gasDiscarded+=t.sample.mol;t.sample={...t.sample,mol:0};},'隔离 CO₂ 样品转入气体台账');
  });
}
function renderGasInspector(v,r){
  const cells=state.tools.filter(t=>t.kind==='gasline');
  const relevant=cells.filter(t=>t.target===v.id);
  const show=!!(v.gas||cells.length||state.gasDiscarded||state.vented);
  $('gas-ledger').hidden=!show;if(!show)return;
  const total=gasSampleTotal(state.tools);
  const open=motion?.type==='gas-sample'?'连通取样动画（结果已提交）':'隔离状态';
  const a=r?.status==='ok'?(r.gas?.find(q=>q.id==='CO2gas')?.mol||0):null;
  let html=relevant.map(t=>row(esc(tName(t)),fmt(t.sample.mol*1000,5)+' mmol')+
     row('集气室固定容积',t.sample.ml+' mL')+(studyLevel!=='school'?row('集气室 CO₂ 分压',sci(samplePressure(t.sample))+' bar'):'')).join('');
  if(v.gas)html=row('源气相 CO₂',a===null?'—':fmt(a*1000,5)+' mmol')+html;
  html+=row('所有集气室 CO₂',fmt(total*1000,5)+' mmol')+row('已转入气体台账',fmt(state.gasDiscarded*1000,5)+' mmol')+row('原虚拟排气累计',fmt(state.vented*1000,5)+' mmol');
  const step=studySteps.get(v.id);
  if(studyLevel!=='school'&&step?.key===keyFor(v)&&step.feed?.id==='__gas_sample'&&r?.status==='ok'){
    const before=inventory(step.doses).totals.C||0,after=inventory(v.doses).totals.C||0,n=step.feed.sampleMol;
    html+='<div class="study-section">最近一次取样碳收支</div>'+
      row('取样前源碳总量',fmt(before*1000,6)+' mmol')+row('取样后源碳总量',fmt(after*1000,6)+' mmol')+
      row('本步隔离 CO₂',fmt(n*1000,6)+' mmol')+row('源减少量 − 转移量',sci(before-after-n)+' mol');
  }
  if(studyLevel==='university'&&r?.status==='ok'&&!r.thermal&&v.gas){
    const c=componentClosure(v.doses,r).find(q=>q.id==='C');
    if(c)html+=row('源体系碳总量',sci(c.input*1000)+' mmol')+row('源碳守恒残差',sci(c.error)+' mol');
  }
  html+=`<p class="study-note">${esc(open)}。样品不计入源体系碳总量；源、样品及台账分开保存。</p>`;
  studySet($('gas-ledger-content'),html);
}
function gasGuide(){
  if(!ensureFree())return;
  const next=fresh(),v=next.vessels[0];v.type='flask';v.gas=true;v.x=.28;v.y=.89;
  v.doses=[{id:'Na2CO3',ml:25,m:.02}];
  const t=newT('gasline');t.x=.75;t.y=.89;next.tools=[t];
  next.title='CO₂ 气液平衡与集气';next.caption='虚拟实验：先添加酸观察气相，再选择集气室、连接锥形瓶、连通取样。';
  resetState(next,'载入：CO₂ 气液平衡与集气（虚拟）');
  lib='reagents';chosen='HCl';renderLibrary(true);selectV(v);
}
ctxEl.addEventListener('change',e=>{
  if(e.target.id!=='gas-volume')return;
  const t=selectedT(),ml=Number(e.target.value);
  if(!ensureFree()||t?.kind!=='gasline'||t.sample.mol>0||!SAMPLE_VOLUMES.includes(ml)){renderContext(true);return;}
  commit(()=>{t.sample={...t.sample,ml};},`集气室固定容积设为 ${ml} mL`);
});
$('gas-guide').onclick=gasGuide;

setupWorker();renderLibrary(true);compute();refresh(true);schedulePaint();
if(migration){save();toast('已迁移旧版存档。');}
