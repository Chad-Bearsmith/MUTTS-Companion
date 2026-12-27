import test from 'node:test'
import assert from 'node:assert/strict'
import { pendingEffects } from '../src/transfer-rules.js'

test('Transferable waits for delayed use, Critical choice and each selected target', () => {
  const roll = { effects: [{ action: 'damage' }] }
  const selected = { a: true, b: true }
  const history = [{ key: 'roll_0', selectionIds: ['a'] }]
  const pending = (extra) => pendingEffects('roll', { ...roll, ...extra }, selected, history)
  assert.equal(pending(), true)
  history.push({ key: 'roll_0', selectionIds: ['b'] })
  assert.equal(pending(), false)
  assert.equal(pending({ delay: { released: false } }), true)
  assert.equal(pending({ criticalChoiceRequired: true }), true)
  assert.equal(pending({ delay: { released: true }, criticalChoiceRequired: true, criticalChoice: 'double' }), false)
})
test('Transferable waits for each declared Remove pick and permits empty selections', () => {
  const picks = ['0123456789abcdef', 'abcdef0123456789']
  const roll = { effects: [{ action: 'remove' }], removals: { a: [picks], b: [[]] } }
  const records = picks.map((id) => ({ key: 'roll_0_' + id, selectionIds: ['a'] }))
  assert.equal(pendingEffects('roll', roll, { a: true, b: true }, records.slice(1)), true)
  assert.equal(pendingEffects('roll', roll, { a: true, b: true }, records), false)
})

test('Mixed Skills never wait for Damage or Move receipts from Environmental Zones',()=>{
  const roll={effects:[{action:'damage'},{action:'remove'}],removals:{zone:{1:['0123456789abcdef']},actor:{1:[]}},environmentTargets:['zone']}
  const selected={actor:true,zone:true}
  const history=[{key:'roll_0',selectionIds:['actor']}]
  assert.equal(pendingEffects('roll',roll,selected,history),true)
  history.push({key:'roll_1_0123456789abcdef',selectionIds:['zone']})
  assert.equal(pendingEffects('roll',roll,selected,history),false)
  assert.equal(pendingEffects('roll',roll,selected,history.slice(1)),true)
})

import {tableRoll,tableOutcomes} from '../src/transfer-rules.js'
import {skillOutcome} from '../src/flaw-triggers.js'
import {fortuneGroups} from '../src/effect-rules.js'
import {conditionPin} from '@mutts/core/library/official-rules'
test('Table rolls can be closed once without applying recipient effects, including older pending cards',()=>{
  const roll={eventScope:'table',declaredTargets:[],effects:[{action:'damage'}]}
  assert.ok(tableRoll('r',{rollCard:roll}))
  assert.equal(pendingEffects('r',roll,{},[]),true)
  for(const tableOutcome of ['Failure','Success']){
    const ruled={...roll,tableOutcome}
    assert.equal(pendingEffects('r',ruled,{},[]),false)
    assert.equal(skillOutcome(ruled,[],false),tableOutcome.toLowerCase())
    assert.equal(pendingEffects('r',ruled,{target:true},[]),true)
    assert.equal(pendingEffects('r',{...ruled,eventScope:'combat/2'}, {},[]),true)
  }
  assert.deepEqual(tableOutcomes(roll),['Failure','Success'])
  assert.deepEqual(tableOutcomes({...roll,automatic:true}),['Failure','Mixed','Success'])
  const mixed={...roll,effects:[...roll.effects,{action:'move'}],tableOutcome:'Mixed'}
  assert.equal(pendingEffects('r',mixed,{},[]),false)
  assert.equal(skillOutcome(mixed,[],true),undefined)
  assert.ok(!tableRoll('r',{rollCard:{...roll,declaredTargets:['missing']}}))
})

test('Fortune and Misfortune never fall back to the Skill name after an explicit Tag mismatch',()=>{
  for(const kind of ['Bane','Boon']){
    const rule=kind==='Bane'?'misfortune-x':'fortune-x'
    const first={kind,variable:'Fire',target:'tag:fire',catalog:{...conditionPin,definitionId:'condition.'+kind.toLowerCase()+'.'+rule}}
    const groups=[{first,value:1}]
    const profile={skillName:'Fire',tags:['Slashing'],targetIds:['tag:slashing']}
    assert.equal(fortuneGroups(groups,profile).length,0)
    assert.equal(fortuneGroups(groups,{...profile,targetIds:['tag:fire']}).length,1)
  }
})

import {rollProfile} from '../src/chat-card.js'
import {emptyPlay} from '@mutts/core/domain/play'
test('Universal bindings cover Health and Stamina and ambiguous effects stay unused',()=>{
  for(const id of ['health','stamina'])for(const kind of ['Bane','Boon']){
    const profile=rollProfile({id,name:id,tags:[]},emptyPlay().root,'character')
    const rule=kind==='Bane'?'bane.misfortune-x':'boon.fortune-x'
    const first={kind,variable:'Universal',target:'function:Universal',catalog:{...conditionPin,definitionId:'condition.'+rule}}
    assert.equal(fortuneGroups([{first,value:1}],profile).length,1)
    assert.equal(fortuneGroups([{first:{...first,target:undefined,needsTarget:true},value:1}],profile).length,0)
  }
})

import {describeFlawEvent} from '../src/flaw-events.js'
test('Flaw events are bound to the Bane definition and its resolved variable, even if the item ID stays the same',()=>{
  const tag={id:'when',label:'N When X Failure',variables:[{name:'N',value:'5'},{name:'X',value:'Fire'}]}
  const signature=(definitionId,value)=>describeFlawEvent({option:{n:5,tag,flaw:{id:'flaw',name:'Debt',
    bane:{id:'bane',label:'Hinder X',reference:{definitionId},variables:[{name:'X',value}]}}}}).signature
  const initial=signature('flaw-bane.hinder-x','Health')
  assert.notEqual(initial,signature('flaw-bane.hinder-x','Stamina'))
  assert.notEqual(initial,signature('flaw-bane.misfortune-x','Health'))
})
