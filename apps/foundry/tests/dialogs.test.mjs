import assert from 'node:assert/strict'
import test from 'node:test'
import {emptyPlay} from '@mutts/core/domain/play'
import {effectTagTarget} from '@mutts/core/library/skill-totals'
import {conditionProposal} from '../src/effect-rules.js'
import {effectOperations} from '../src/cleanup.js'
import {completeCleanup} from '../src/progression.js'
import {definitions,tagInstance} from '../src/tag-editor.js'

const tag=id=>tagInstance(definitions.find(option=>option.def.id===id))
test('Boost X and Hinder X carry their specified Skill, Function or Damage Tag into resolution',()=>{
  for(const [id,x,target] of [
    ['boon.boost-x-universal-or-category','Health','skill:health'],
    ['boon.boost-x-universal-or-category','Stamina','skill:stamina'],
    ['bane.hinder-x-function','Reaction','function:Reaction'],
    ['bane.hinder-x-damage-bane-boon','Fire',effectTagTarget(tag('damage.fire'))]
  ]){
    const built=tag(id)
    built.variables[0].value=x
    assert.equal(conditionProposal(built).boundTarget,target)
    assert.equal(conditionProposal(built).variable,x)
  }
  const wrapped=tag('boon.cumulative-x'), nested=tag('boon.boost-x-damage-bane-boon')
  nested.nestedTag=tag('damage.piercing')
  nested.variables[0].value='Piercing'
  wrapped.nestedTag=nested
  assert.equal(conditionProposal(wrapped).boundTarget,effectTagTarget(nested.nestedTag))
})

test('End Scene/Combat resets Enemy root Damage and Defeated while preserving ordinary characters',()=>{
  for(const enemy of [false,true]){
    const play=emptyPlay()
    Object.assign(play.root,{damage:32,defeated:true,ap:2})
    play.independent=[{id:'companion',state:{...play.root}}]
    completeCleanup(play,[{},{}],false,[],enemy)
    assert.equal(play.root.damage,enemy?0:32)
    assert.equal(play.root.defeated,!enemy)
    assert.equal(play.root.ap,0)
    assert.equal(play.independent[0].state.damage,32)
  }
})

test('Enemy cleanup removes the native marker and retains unrelated Active Effect data',()=>{
  const effect=(id,statuses,changes=[])=>({id,statuses:new Set(statuses),system:{changes},flags:{}})
  const doc={effects:[effect('marker',['dead']),effect('mixed',['dead','other']),effect('modifier',['dead'],[{}]),effect('unrelated',['other'])]}
  assert.deepEqual(effectOperations(doc,[]),[])
  const [remove,update]=effectOperations(doc,[],'dead')
  assert.deepEqual(remove.ids,['marker'])
  assert.deepEqual(update.updates,[
    {_id:'mixed',statuses:['other'],'flags.core.overlay':false},
    {_id:'modifier',statuses:[],'flags.core.overlay':false}
  ])
})
