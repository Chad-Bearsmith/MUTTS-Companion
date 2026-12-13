import {test} from 'node:test'
import assert from 'node:assert/strict'
import {formerSlot,advanceFormer} from '../src/former-turn.js'
import {waitingForTurn} from '../src/declarations.js'

const turns=[30,20,20,20,10].map((initiative,id)=>({id:String(id),initiative}))
const combat={round:2,turn:0,turns,getFlag:()=>({})}
const removed=(id,turn=0)=>formerSlot({...turns[id],parent:{...combat,turn}})
test('Delayed N and Delayed N X cross the old tie position once, even on rewind',()=>{
  const clock={count:1,round:1,removed:removed(2)}
  assert.deepEqual(advanceFormer(combat,'2',clock,turns[1],2),clock)
  const due=advanceFormer(combat,'2',clock,turns[3],2)
  assert.equal(due.count,2)
  assert.deepEqual(advanceFormer(combat,'2',due,turns[4],2),due)
  assert.deepEqual(advanceFormer(combat,'2',due,turns[0],1),due)
  assert.equal(advanceFormer(combat,'2',due,turns[4],4).count,4)
})
test('Last slot crosses at wrap, current slot does not count twice, and Surprise must be granted',()=>{
  const clock={round:1,count:0,removed:removed(4)}
  assert.equal(advanceFormer(combat,'4',clock,turns[0],3).count,1)
  const surprise=granted=>({...combat,getFlag:()=>({2:{mode:'surprise',granted}})})
  assert.equal(advanceFormer(surprise([]),'4',clock,turns[0],3).count,0)
  assert.equal(advanceFormer(surprise(['4']),'4',clock,turns[0],3).count,1)
  assert.equal(advanceFormer(combat,'2',{...clock,removed:removed(2,2)},turns[3],2).count,0)
})
test('Removal never unlocks a numeric roll early or locks a freeform Delay',()=>{
  const c={started:true,combatants:new Set(),getFlag:()=>({})}
  const delay={caster:'2',due:2,trackSlot:true}
  assert.ok(waitingForTurn(c,delay))
  c.getFlag=()=>({2:{count:1,removed:removed(2)}})
  assert.ok(waitingForTurn(c,{...delay,trackSlot:false}))
  assert.equal(waitingForTurn(c,{caster:'2'}),false)
  c.getFlag=()=>({2:{count:2,removed:removed(2)}})
  assert.equal(waitingForTurn(c,delay),false)
})
