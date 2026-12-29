import assert from 'node:assert/strict'
import test from 'node:test'
import { startCompel,syncCompel,recordCompel,recordedCounts,compelReductions,intervalLabel } from '../src/library/compel-turn.ts'

// SRD 44 · Compel X. A voluntary fulfillment counts once, even when names repeat.
test('three periods distinguish individual sources and preserve confirmed floors',()=>{
  const a={id:'a',name:'Stand'},b={id:'b',name:'Hide'},c={id:'c',name:'Hide'}
  const start=startCompel([a])
  assert.equal(syncCompel(start,[a],()=>''),start)
  const second=syncCompel(start,[a,b],()=>'notice')
  const saved=recordCompel(second,b.name,false)
  assert.equal(saved.some(s=>s.priorityMet),false)
  const third=syncCompel(saved,[a,b,c],()=>'new')
  assert.deepEqual(recordedCounts(third),[0,1,0])
  assert.deepEqual([...compelReductions(third,[2,2,1])],[['a',4],['b',2],['c',1]])
  assert.equal(intervalLabel(third,0),'Before Hide Applied')
  assert.equal(intervalLabel(start,0),'Fulfillments This Turn')
  assert.equal(recordCompel(third,a.name,true).at(-1)?.priorityMet,true)
  for(const counts of [[0,0,1],[1,1],[1.5,1,1],[-1,1,0],[0,1,Infinity]])assert.throws(()=>compelReductions(third,counts))
  assert.equal(syncCompel([],[b],()=>'b').length,1)
})
