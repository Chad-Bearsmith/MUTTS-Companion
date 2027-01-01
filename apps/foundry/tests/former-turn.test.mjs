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

import {delayStatus} from '../src/declarations.js'
import {startAfterFormer} from '../src/turns.js'
import {newActor} from '../src/exchange.ts'
import {conditionPin} from '@mutts/core/library/official-rules'

test('Pending Uses follows the release gate for numbered delays and converts legacy voluntary delays',()=>{
  const c={started:true,combatants:new Set(['a']),getFlag:()=>({a:{count:2}})}
  assert.equal(delayStatus(c,{caster:'a',due:4}),'2 Turns Left')
  assert.equal(delayStatus(c,{caster:'a',due:3}),'1 Turn Left')
  assert.equal(delayStatus(c,{caster:'a',due:2}),'Ready')
  assert.equal(delayStatus(c,{caster:'b',trackSlot:true,due:4,dueNow:true}),'Ready')
  assert.equal(delayStatus(c,{caster:'b',when:'After the bell'}),'Ready')
})

// SRD Delayed N X and Regenerate. A removed caster still acts at the original slot.
test('Earlier applications and immediate follow-ups finish before a single incoming turn snapshot',async t=>{
  const previous={game:globalThis.game,foundry:globalThis.foundry,fromUuidSync:globalThis.fromUuidSync}
  t.after(()=>Object.assign(globalThis,previous))
  const flags={effectClock:{
    quick:{round:4,count:2,removed:{first:4,initiative:70,before:[]}},
    slow:{round:3,count:1,removed:{first:4,initiative:30,before:[]}},
    patient:{round:4,count:2}
  }}
  const state={delayedEffects:{
    quick:{combat:'c',caster:'quick',label:'Quick',due:3},
    slow:{combat:'c',caster:'slow',label:'Slow',due:2}
  },cardPrompts:{},cardReceipts:{},appliedCards:{}}
  const actor={...newActor('character','Patient'),documentName:'Actor',uuid:'Actor.patient',id:'patient',
    items:[],effects:[],isOwner:true,getFlag:(_,key)=>state[key]}
  const messages=new Map(),gm={id:'gm',isGM:true,isActiveGM:true}
  messages.filter=fn=>Array.from(messages.values()).filter(fn)
  const combat={id:'c',round:5,started:true,combatants:[],getFlag:(_,key)=>flags[key],
    setFlag:(_,key,v)=>{const [name,id,field]=key.split('.');if(field)flags[name][id][field]=v;else if(id)(flags[name]??={})[id]=v;else flags[name]=v},
    unsetFlag:(_,key)=>{const [name,id]=key.split('.');if(id)delete flags[name][id].removed;else delete flags[name]}}
  const incoming={id:'patient',actor,parent:combat,initiative:50,name:'Patient'}
  combat.combatants.push(incoming)
  combat.combatants.has=id=>id===incoming.id
  globalThis.game={actors:[actor],scenes:[],messages,user:gm,users:Object.assign([],{activeGM:gm})}
  globalThis.fromUuidSync=()=>actor
  globalThis.foundry={documents:{modifyBatch:async ([op,post])=>{
    const data=post.data[0],id=data._id
    state.cardPrompts[id]=op.updates[0]['flags.mutts.cardPrompts.'+id]
    messages.set(id,{id,getFlag:(_,key)=>data.flags.mutts[key]})
  }}}
  const resume=()=>startAfterFormer(combat,incoming,5)
  await resume()
  const first=flags.formerStart.message
  assert.equal(state.cardPrompts[first].schedule,'slow')
  assert.equal(flags.effectClock.patient.round,4)
  await resume()
  assert.equal(messages.size,1)
  delete state.delayedEffects.slow
  state.cardReceipts[first+'_event']={task:{kind:'regenerate'}}
  await resume()
  assert.equal(messages.size,1)
  state.appliedCards[first+'_event_event']=true
  await resume()
  assert.equal(state.cardPrompts[flags.formerStart.message].schedule,'quick')
  assert.equal(flags.effectClock.patient.round,4)
  delete state.delayedEffects.quick
  const source={id:globalThis.crypto.randomUUID(),kind:'Boon',name:'Regenerate',source:'Quick',current:3,
    active:true,static:false,baseline:null,catalog:{...conditionPin,definitionId:'condition.boon.regenerate'}}
  actor.effects.push({name:'Regenerate',getFlag:()=>JSON.stringify(source),flags:{mutts:{condition:JSON.stringify(source)}}})
  await resume()
  await resume()
  assert.equal(flags.formerStart,undefined)
  assert.equal(flags.effectClock.patient.count,3)
  assert.equal(messages.size,3)
  assert.deepEqual(Object.values(state.cardPrompts).at(-1).tasks.map(r=>r.kind),['regenerate'])
  // Late placement and reconnect can arrive together while the GM is elsewhere.
  const {resumePlacement}=await import('../src/turns.js')
  combat.round=6
  combat.combatant=incoming
  state.placements={c:{zone:2,children:{}}}
  await Promise.all([resumePlacement(combat),resumePlacement(combat)])
  assert.deepEqual(flags.effectClock.patient,{round:6,count:4,starting:null})
  assert.equal(messages.size,4)
  // A GM left after the clock and refresh batch but before posting the prompt.
  combat.round=7
  flags.effectClock.patient={round:7,count:5,starting:true}
  state.turnRefresh={key:'turn_c_7_patient',lines:['Prism · Autonomous 2 · 3 AP']}
  await Promise.all([resumePlacement(combat),resumePlacement(combat)])
  assert.equal(messages.size,5)
  assert.deepEqual(Object.values(state.cardPrompts).at(-1).automatic,['Prism · Autonomous 2 · 3 AP'])
  assert.deepEqual(flags.effectClock.patient,{round:7,count:5,starting:null})
  // A disconnect after the prompt cannot duplicate it.
  flags.effectClock.patient.starting=true
  await resumePlacement(combat)
  assert.equal(messages.size,5)
  assert.equal(flags.effectClock.patient.starting,null)
})

test('Delayed N · a cast during the pending GM clock update waits for the next actual turn',async()=>{
  const {dueOnTurn}=await import('../src/combat-phases.js')
  const member={actor:{},id:'a'}
  const flags={effectClock:{a:{round:3,count:2}}}
  const combat={combatant:member,started:true,round:4,getFlag:(_,key)=>flags[key]}
  const delay={trackSlot:true,caster:'a',due:dueOnTurn(combat,member,1)}
  assert.equal(delay.due,4)
  assert.equal(delayStatus(combat,delay),'1 Turn Left')
  assert.equal(delayStatus(combat,{...delay,due:3}),'Starting Turn…')
  assert.equal(waitingForTurn(combat,{...delay,due:3}),true)
  flags.effectClock.a={round:4,count:3}
  assert.equal(waitingForTurn(combat,delay),true)
  assert.equal(dueOnTurn(combat,member,1),4)
  flags.effectClock.a={round:5,count:4}
  assert.equal(waitingForTurn(combat,delay),false)
  combat.round=6
  flags.roundPhases={6:{mode:'surprise',granted:[]}}
  assert.equal(dueOnTurn(combat,member,1),5)
  flags.roundPhases[6].granted.push('a')
  assert.equal(dueOnTurn(combat,member,1),6)
  combat.combatant={id:'b'}
  assert.equal(dueOnTurn(combat,member,1),5)
})
