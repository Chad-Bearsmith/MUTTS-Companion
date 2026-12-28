import assert from 'node:assert/strict'
import test from 'node:test'
import {emptyPlay} from '@mutts/core/domain/play'
import {resolveSkillTarget,skillTargets} from '@mutts/core/library/automatic-play'
import {packLockKey} from '@mutts/core/domain/sheet'
import {skillWarnings} from '@mutts/core/library/build-warnings'
import {catalog,reference} from '../src/exchange.ts'
import {effectTagTarget,modifiedTotal} from '@mutts/core/library/skill-totals'
import {rollProfile} from '../src/chat-card.js'
import {conditionProposal,fortuneGroups} from '../src/effect-rules.js'
import {effectOperations} from '../src/cleanup.js'
import {completeCleanup} from '../src/progression.js'
import {definitions,tagInstance} from '../src/tag-editor.js'

const tag=id=>tagInstance(definitions.find(option=>option.def.id===id))
test('Boost, Hinder, Fortune and Misfortune carry their specified Skill, Function or Damage Tag into resolution',()=>{
  for(const [id,x,target] of [
    ['boon.fortune-x-damage-bane-boon','Fire',effectTagTarget(tag('damage.fire'))],
    ['bane.misfortune-x-damage-bane-boon','Fire',effectTagTarget(tag('damage.fire'))],
    ['boon.fortune-x-function','Action','function:Action'],
    ['bane.misfortune-x-universal-or-category','Health','skill:health'],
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

test('Fortune and Misfortune X · Fire identifies Damage across a saved proposal and a namesake Skill',()=>{
  for(const id of ['boon.fortune','bane.misfortune']){
    const built=tag(id+'-x-damage-bane-boon')
    built.variables[0].value='Fire'
    const proposal=JSON.parse(JSON.stringify(conditionProposal(built)))
    const group={value:2,first:{kind:built.category,target:proposal.boundTarget,variable:proposal.variable,
      catalog:{packId:catalog.id,rulesRevision:catalog.rulesRevision,contentVersion:catalog.contentVersion,definitionId:proposal.action}}}
    const matches=(name,damage)=>fortuneGroups([group],rollProfile({id:name,name,function:'Action',
      tags:[tag('effect.attack'),tag(damage)]},emptyPlay().root,'character')).length
    assert.equal(matches('Fire','damage.slashing'),0)
    assert.equal(matches('Cut','damage.fire'),1)
  }
})

test('Tag Variables · typed Fortune and Misfortune only match the selected Boon, including optional N',()=>{
  const nested=tag('boon.cumulative-x')
  nested.variables[0].value='Delayed 2 Regenerate'
  const delayed=tag('boon.delayed-n-x')
  for(const v of delayed.variables)v.value=v.name==='N'?'2':'Regenerate'
  const boost=tag('boon.boost-x-universal-or-category')
  boost.variables[0].value='Attack'
  for(const id of ['boon.fortune','bane.misfortune']){
    for(const [name,actual] of [['Boost Attack',boost],['Delayed 2 Regenerate',delayed],['Delayed N Regenerate',delayed],['Cumulative Delayed N Regenerate',nested]]){
      const built=tag(id+'-x-damage-bane-boon')
      built.variables[0].value=name
      const p=JSON.parse(JSON.stringify(conditionProposal(built)))
      assert.ok(p.boundTarget)
      const group={value:2,first:{kind:built.category,target:p.boundTarget,variable:p.variable,
        catalog:{packId:catalog.id,rulesRevision:catalog.rulesRevision,contentVersion:catalog.contentVersion,definitionId:p.action}}}
      const matches=(label,t)=>fortuneGroups([group],rollProfile({id:'s',name:label,function:'Action',tags:[t]},emptyPlay().root,'character')).length
      assert.equal(matches(name,tag('damage.slashing')),0)
      assert.equal(matches('Correct',actual),1)
    }
  }
  const outer=tag('boon.cumulative-x')
  outer.variables[0].value='Delayed 1 Regenerate'
  const proposal=conditionProposal(outer)
  assert.equal(proposal.cumulative,true)
  assert.equal(proposal.delay,1)
  assert.equal(proposal.action,'condition.boon.regenerate')
})

import { reactionEvent } from '../src/reaction-events.js'
import { selectionId } from '../src/card-history.js'
import { eventTags, relevantEvent } from '@mutts/core/library/reactions'

test('If Success · a successful Damage row cannot satisfy a failed Delayed Bane',async()=>{
  const blind=tag('bane.delayed-n-x')
  for(const v of blind.variables)v.value=v.name==='N'?'1':'Cumulative Blind'
  const skill={id:'s',name:'Strike',function:'Action',tags:[tag('effect.attack'),tag('damage.slashing'),blind,tag('range.any')]}
  const message={id:'test',visible:true,isContentVisible:true,flags:{mutts:{}}}
  const hash=await selectionId(message,'target')
  message.flags.mutts={rollCard:{...rollProfile(skill,emptyPlay().root,'character'),roller:'caster',degrees:25,
    declaredTargets:[hash],eventTags:eventTags(skill)},history:{
    one:{key:'test_0',selectionIds:[hash],effectOutcome:'success'},
    two:{key:'test_1',selectionIds:[hash],effectOutcome:'failure'}}}
  const event=await reactionEvent(message,['caster','target'].map(token=>({token,doc:{uuid:token},label:token})))
  const trigger=tag('trigger.on-x')
  for(const name of ['Blind','Cumulative Blind','Delayed N Cumulative Blind']){
    trigger.variables[0].value=name
    assert.deepEqual(relevantEvent({tags:[trigger]},event).outcomes,{success:[],failure:['target']})
  }
})
