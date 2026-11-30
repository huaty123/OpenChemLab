// Exact rational nullspace for atom/charge balancing; no product prediction.
const ELEMENTS=new Set('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(' '));
function formula(raw){
  let s=raw.trim().replace(/\((aq|s|l|g)\)$/,'');
  if(s==='e^-')return {atoms:{},charge:-1};
  const q=s.match(/\^(\d*)([+-])$/);
  const charge=q?(Number(q[1]||1)*(q[2]==='+'?1:-1)):0;
  if(q)s=s.slice(0,q.index);
  if(!s||s.length>160)throw Error('化学式过长或为空');
  let atoms={};
  for(let segment of s.split(/[·.]/)){
    const first=segment.match(/^\d+/);
    const factor=first?Number(first[0]):1;
    if(first)segment=segment.slice(first[0].length);
    let i=0;
    function count(){const m=segment.slice(i).match(/^\d+/);if(!m)return 1;i+=m[0].length;const n=Number(m[0]);if(n<1||n>10000)throw Error('下标超出范围');return n;}
    function group(end=null){
      const out={};let any=false;
      while(i<segment.length&&segment[i]!==end){
        const ch=segment[i];let inner;
        if(ch==='('||ch==='['){i++;inner=group(ch==='('?')':']');}
        else {const m=segment.slice(i).match(/^[A-Z][a-z]?/);if(!m||!ELEMENTS.has(m[0]))throw Error('无法识别化学式 '+raw);i+=m[0].length;inner={[m[0]]:1};}
        const n=count();for(const [k,v] of Object.entries(inner))out[k]=(out[k]||0)+v*n;
        any=true;
      }
      if(end){if(segment[i]!==end)throw Error('括号不匹配');i++;}
      if(!any)throw Error('空化学式');
      return out;
    }
    if(factor>10000)throw Error('水合系数超出范围');
    for(const [k,v] of Object.entries(group())){atoms[k]=(atoms[k]||0)+v*factor;if(!Number.isSafeInteger(atoms[k])||atoms[k]>1e9)throw Error('原子数超出范围');}
  }
  return {atoms,charge};
}
const gcd=(a,b)=>{a=a<0n?-a:a;b=b<0n?-b:b;while(b)[a,b]=[b,a%b];return a;};
function F(a,b=1n){if(!b)throw Error('零分母');if(b<0n){a=-a;b=-b;}const g=gcd(a,b);return [a/g,b/g];}
const sub=(a,b)=>F(a[0]*b[1]-b[0]*a[1],a[1]*b[1]);
const mul=(a,b)=>F(a[0]*b[0],a[1]*b[1]);
const div=(a,b)=>F(a[0]*b[1],a[1]*b[0]);
export function balance(input){
  if(typeof input!=='string'||input.length>1000)throw Error('请输入长度合理的方程式');
  const normalized=input.replace(/[₀₁₂₃₄₅₆₇₈₉]/g,x=>'₀₁₂₃₄₅₆₇₈₉'.indexOf(x)).replace(/−/g,'-');
  const sides=normalized.split(/⇌|↔|→|->|=/);
  if(sides.length!==2)throw Error('使用 →、-> 或 = 分隔反应物和生成物');
  // A plus in explicit ion charge (^2+) is not a separator.
  const split=s=>s.trim().split(/(?<!\^)(?<!\^\d)(?<!\^\d\d)\+/).map(x=>x.trim().replace(/^\d+\s*/,''));
  const left=split(sides[0]),right=split(sides[1]);
  const all=[...left,...right];
  if(all.length>22||all.some(x=>!x))throw Error('方程式缺少物质或物质数量过多');
  const parsed=all.map(formula);
  const els=[...new Set(parsed.flatMap(p=>Object.keys(p.atoms)))];
  const matrix=[...els.map(el=>parsed.map((p,i)=>(p.atoms[el]||0)*(i<left.length?1:-1))),
  parsed.map((p,i)=>p.charge*(i<left.length?1:-1))].map(r=>r.map(x=>F(BigInt(x))));
  const n=all.length;let r=0;const piv=[];
  for(let j=0;j<n&&r<matrix.length;j++){
    const k=matrix.findIndex((row,i)=>i>=r&&row[j][0]!==0n);if(k<0)continue;
    [matrix[k],matrix[r]]=[matrix[r],matrix[k]];const d=matrix[r][j];matrix[r]=matrix[r].map(x=>div(x,d));
    for(let i=0;i<matrix.length;i++)if(i!==r){const a=matrix[i][j];matrix[i]=matrix[i].map((x,c)=>sub(x,mul(a,matrix[r][c])));}
    piv.push(j);r++;
  }
  const free=Array.from({length:n},(_,i)=>i).filter(i=>!piv.includes(i));
  if(free.length!==1)throw Error(free.length?'方程式存在多个独立配平解；请补充约束。':'给定物种无法满足原子与电荷守恒。');
  const v=Array.from({length:n},()=>F(0n));v[free[0]]=F(1n);
  piv.forEach((j,i)=>v[j]=F(-matrix[i][free[0]][0],matrix[i][free[0]][1]));
  let den=1n;for(const x of v)den=den*x[1]/gcd(den,x[1]);
  let a=v.map(x=>x[0]*den/x[1]);
  if(a.every(x=>x<0n))a=a.map(x=>-x);
  if(a.some(x=>x<=0n))throw Error('不存在所有物种系数为正的唯一配平结果。');
  const g=a.reduce(gcd);a=a.map(x=>x/g);
  const show=(s,i)=>(a[i]===1n?'':String(a[i])+' ')+s;
  return {equation:left.map(show).join(' + ')+' → '+right.map((s,i)=>show(s,i+left.length)).join(' + '),coefficients:a.map(String),elements:els};
}
