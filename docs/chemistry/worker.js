import {solve} from './equilibrium.js';
self.onmessage=({data})=>{
  try {
    const result=solve(data.doses,data.options);
    self.postMessage({id:data.id,result});
    if(result.status==='ok'){
      const first=Math.max(1,data.doses.length-15),history=[];
      for(let i=first;i<=data.doses.length;i++){
        const r=i===data.doses.length?result:solve(data.doses.slice(0,i),data.options);
        if(r.status==='ok')history.push({n:i,pH:r.pH});
      }
      self.postMessage({id:data.id,history});
    }
  }catch(e){self.postMessage({id:data.id,result:{status:'failed',volume:0,aqueous:[],solid:[],saturation:[],warnings:[String(e.message)]}});}
};
