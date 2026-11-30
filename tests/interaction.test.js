import test from 'node:test';
import assert from 'node:assert/strict';
import {clientToScene,chooseDropTarget} from '../docs/chemistry/interaction.js';
test('coordinate conversion under browser layout scale',()=>{
  assert.deepEqual(clientToScene(500,350,{left:100,top:50,width:800,height:600},640,480),{x:320,y:240});
});
test('body, base, label and near edge all count as one vessel target',()=>{
  const v={id:'beaker',x:210,y:100,w:120,h:170};
  for(const p of [{x:270,y:100},{x:270,y:252},{x:270,y:280},{x:205,y:160}]){
    assert.equal(chooseDropTarget(p,[v],36)?.id,'beaker');
  }
  assert.equal(chooseDropTarget({x:20,y:20},[v],36),null);
});
test('overlapping targets choose closest body, not previous hover',()=>{
  const a={id:'a',x:10,y:20,w:80,h:120},b={id:'b',x:100,y:20,w:80,h:120};
  assert.equal(chooseDropTarget({x:110,y:80},[a,b],36)?.id,'b');
  assert.equal(chooseDropTarget({x:80,y:80},[a,b],36)?.id,'a');
});
