import assert from 'node:assert/strict'
import test from 'node:test'
import {emptyPlay} from '@mutts/core/domain/play'
import {resolveSkillTarget,skillTargets} from '@mutts/core/library/automatic-play'
import {packLockKey} from '@mutts/core/domain/sheet'
import {skillWarnings} from '@mutts/core/library/build-warnings'
import {catalog,reference} from '../src/exchange.ts'
import {effectTagTarget,modifiedTotal} from '@mutts/core/library/skill-totals'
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

test('Universal Skills and Boon Tags · Cumulative Boost Universal binds the Function and modifies both Universal Skills',()=>{
  const wrapped=tag('boon.cumulative-x'), boost=tag('boon.boost-x-function')
  boost.variables[0].value='Universal'
  wrapped.nestedTag=boost
  const proposal=conditionProposal(wrapped)
  const target='function:Universal'
  assert.equal(proposal.boundTarget,target)
  assert.equal(proposal.cumulative,true)
  boost.nestedTag=tag('function.universal')
  assert.equal(conditionProposal(wrapped).boundTarget,target)
  const targets=skillTargets([{id:'other',name:'Universal',function:'Action',tags:[]}])
  assert.equal(resolveSkillTarget('Universal',targets,proposal.action),target)
  assert.deepEqual(targets.find(t=>t.id===target).affected,['Health','Stamina'])
  assert.deepEqual(skillTargets([],{}).find(t=>t.id===target).affected,['Health'])
  const pin={packId:catalog.id,rulesRevision:catalog.rulesRevision,contentVersion:catalog.contentVersion}
  const effect={name:'Boost X',kind:'Boon',target,variable:'Universal',current:20,active:true,source:'Metabolize Sustenance',
    catalog:{...pin,definitionId:proposal.action}}
  const total=skill=>modifiedTotal(50,skill,[effect],packLockKey(pin)).total
  assert.equal(total({id:'health',universal:true}),70)
  assert.equal(total({id:'stamina',universal:true}),70)
  assert.equal(total({id:'other',function:'Action'}),50)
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

test('SRD 34 · Passive sources can modify rolls, but Passive and Independent are never Function targets',()=>{
  const targets=skillTargets([])
  for(const id of ['boon.boost-x-function','bane.hinder-x-function','boon.fortune-x-function','bane.misfortune-x-function']){
    const entry=tag(id)
    for(const x of ['Passive','[Independent]','Reaction','Universal']){
      entry.variables[0].value=x
      const allowed=x==='Reaction'||x==='Universal'
      const warnings=skillWarnings(reference,{function:'Passive',tags:[entry]})
      assert.equal(warnings.some(text=>text.includes('needs a Function')), !allowed)
      assert.equal(Boolean(resolveSkillTarget(x,targets,id)),allowed)
      assert.equal(entry.variables[0].value,x)
    }
  }
})
