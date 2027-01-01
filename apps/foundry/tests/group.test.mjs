import assert from 'node:assert/strict'
import {test} from 'node:test'
import {affectedCharacters,groupCheck,canManage,canRoll} from '../src/group-check.js'
import {waitingForTurn} from '../src/declarations.js'

const rows=[{actor:'mara',user:'p',total:53},{actor:'rin',user:'r',total:53},{actor:'lee',user:'q',total:25,untrained:true}]
test('Edition 48 · Group rolls include Untrained totals, penalties and ties',()=>{
  const check=groupCheck(rows,null,'rin',-10)
  assert.deepEqual(check.eligible,[rows[2]])
  assert.equal(check.roller.actor,'lee')
  assert.equal(check.bonus,22)
  assert.equal(check.total,37)
  assert.throws(()=>groupCheck([...rows,rows[0]],null,null,0))
  const trained={...rows[0],total:80}
  assert.equal(groupCheck([trained,rows[2]],null,null,0).total,41)
  assert.equal(groupCheck([trained,{...rows[2],total:45,untrained:false}],null,null,0).total,61)
  const tied=[{...rows[0],total:25},rows[2]]
  assert.deepEqual(groupCheck(tied,null,'lee',0).eligible,tied)
  assert.equal(groupCheck(tied,null,'lee',0).roller.actor,'lee')
  assert.equal(groupCheck(rows.map(r=>({...r,untrained:true})),null,'lee',0).eligible.length,1)
  assert.equal(groupCheck([trained,{...rows[2],unavailable:true}],null,null,0).total,null)
  assert.equal(groupCheck([trained,rows[2]],'mara',null,0).total,85)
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
  const degrees=roll.degrees
  roll.degrees=-7
  await assert.rejects(commitCritical(message,roll,'effort',()=>true),/available Critical/)
  roll.degrees=degrees
  await assert.rejects(commitCritical(message,roll,'free',()=>true),/available Critical/)
  await assert.rejects(commitCritical(message,roll,'flair',()=>false))
  await commitCritical(message,roll,'flair',()=>true)
  await assert.rejects(commitCritical(message,roll,'double',()=>true))
  assert.deepEqual(writes,[['rollCard.pendingCritical','flair']])
})
