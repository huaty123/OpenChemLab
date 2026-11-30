import {solve} from './equilibrium.js';
self.onmessage=({data})=>{
 try {self.postMessage({id:data.id,result:solve(data.doses,data.options)});}
 catch(e){self.postMessage({id:data.id,result:{status:'failed',aqueous:[],solid:[],gas:[],saturation:[],warnings:[String(e.message)]}});}
};
