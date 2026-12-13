import assert from 'node:assert/strict'
import {test} from 'node:test'
import {affectedCharacters,groupCheck,canManage,canRoll} from '../src/group-check.js'
import {waitingForTurn} from '../src/declarations.js'

const rows=[{actor:'mara',user:'p',total:53},{actor:'rin',user:'r',total:53},{actor:'lee',user:'q',total:25,untrained:true}]
test('Group Skill Rolls count Untrained contributions but only relevant Skills tie for lowest',()=>{
  const check=groupCheck(rows,null,'rin',-10)
  assert.deepEqual(check.eligible,rows.slice(0,2))
  assert.equal(check.roller.actor,'rin')
  assert.equal(check.bonus,16)
  assert.equal(check.total,59)
  assert.throws(()=>groupCheck([...rows,rows[0]],null,null,0))
  assert.equal(groupCheck(rows.map(r=>({...r,untrained:true})),null,'lee',0).eligible.length,3)
})
test('Assisting keeps the initiator and applies signed contributions separately',()=>{
  const check=groupCheck([rows[0],{...rows[1],total:-11}],'mara','rin',1)
  assert.equal(check.roller.actor,'mara')
  assert.equal(check.total,52)
  const state={rows,phase:'ready',creator:'p',chosen:'rin'}
  assert.equal(canRoll(state,{id:'p'}),false)
  assert.equal(canRoll(state,{id:'r'}),true)
  assert.equal(canRoll({...state,phase:'result'},{isGM:true}),false)
  assert.equal(canManage(state,{id:'r'}),false)
})
test('Legacy delayed Skills retain the manual fallback without a saved initiative slot',()=>{
  const combat={started:true,combatants:new Set(['caster']),getFlag:()=>({caster:{count:1}})}
  const delay={caster:'caster',due:2}
  assert.ok(waitingForTurn(combat,delay))
  combat.combatants.clear()
  assert.equal(waitingForTurn(combat,delay),false)
})

test('Group Critical consequences include Untrained participants, Assisting uses the GM selection only',()=>{
  const group={rows,initiator:null}
  assert.deepEqual(affectedCharacters(group,['lee']),rows)
  const assisting={...group,initiator:'mara'}
  assert.deepEqual(affectedCharacters(assisting,['mara','lee']),[rows[0],rows[2]])
  assert.throws(()=>affectedCharacters(assisting,['outsider']))
  assert.throws(()=>affectedCharacters(assisting,[]))
})

test('Assisting success fixes the roller’s choice and waits for a GM before applying it',async t=>{
  const {commitCritical}=await import('../src/critical.js')
  const previous={game:globalThis.game,fromUuidSync:globalThis.fromUuidSync}
  t.after(()=>Object.assign(globalThis,previous))
  const user={isGM:true}
  Object.assign(globalThis,{game:{user},fromUuidSync:()=>({isOwner:true})})
  const group={phase:'result',initiator:'mara',rows}
  const roll={roller:'Actor.mara',degrees:22,criticalChoiceRequired:true}
  const writes=[]
  const message={author:user,getFlag:(_,key)=>key==='groupRoll'?group:roll,
    setFlag:(_,key,value)=>{writes.push([key,value]);roll.pendingCritical=value}}
  await assert.rejects(commitCritical(message,roll,'effort',()=>true))
  await assert.rejects(commitCritical(message,roll,'flair',()=>false))
  await commitCritical(message,roll,'flair',()=>true)
  await assert.rejects(commitCritical(message,roll,'double',()=>true))
  assert.deepEqual(writes,[['rollCard.pendingCritical','flair']])
})
