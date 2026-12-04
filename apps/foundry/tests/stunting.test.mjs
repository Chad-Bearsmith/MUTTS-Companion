import assert from 'node:assert/strict'
import test from 'node:test'
import {rollProfile} from '../src/chat-card.js'
import {allowsStunt, damageDeclaration, skillInspection, stuntCost, stuntOption} from '../src/stunting.js'
import {definitions, tagInstance} from '../src/tag-editor.js'

const tag=id=>tagInstance(definitions.find(option=>option.def.id===id))
const skill=(fn,...tags)=>({id:'signal',name:'Signal Flare',function:fn,tags})

test('Skill Stunting · allowed Skills, prohibited Tags, and the innate Stunt reduction',()=>{
  const fire=tag('damage.fire')
  for(const fn of ['Action','Reaction']){
    const entry=skill(fn)
    assert.deepEqual(stuntCost(entry,[]),{base:0,cost:0,penalty:0})
    assert.deepEqual(stuntCost(entry,[fire,tag('bane.immobile')]),{base:25,cost:20,penalty:45})
    assert.deepEqual(stuntCost(skill(fn,tag('unique.stunt')),[fire]),{base:0,cost:10,penalty:10})
    for(const blocked of ['restriction.automatic','reward-restriction.no-stunt'])assert.equal(allowsStunt(skill(fn,tag(blocked))),false)
    for(const {def} of definitions.filter(({def})=>['Function','Trigger','Restriction','Independent','Expertise'].includes(def.category) || def.id==='unique.stunt' || (def.category==='Range'&&def.id!=='range.any')))assert.equal(stuntOption(def,fn),false,def.id)
  }
  for(const fn of ['Expertise','Independent','Passive','Universal'])assert.equal(stuntCost(skill(fn),[fire]),null)
})

test('Skill Stunting · validate bound Tags and calculate the N Targets cost',()=>{
  const entry=skill('Action'),targets=tag('unique.n-targets'),hinder=tag('bane.hinder-x-damage-bane-boon')
  for(const n of ['','0','-1','1.5']){
    targets.variables[0].value=n
    assert.equal(stuntCost(entry,[targets]),null)
  }
  targets.variables[0].value='3'
  assert.equal(stuntCost(entry,[targets]).cost,20)
  assert.equal(stuntCost(entry,[hinder]),null)
  hinder.nestedTag=tag('damage.fire')
  hinder.variables[0].value='Fire'
  assert.deepEqual(stuntCost(entry,[hinder,targets]),{base:25,cost:25,penalty:50})
})

test('Skill Stunting · only the declared Damage and temporary condition reach resolution',()=>{
  const fire=tag('damage.fire'),stuntedDamage=tag('damage.slashing')
  const entry=skill('Action',fire)
  const effective=skillInspection(entry,[tag('bane.immobile'),stuntedDamage],stuntedDamage.id)
  const profile=rollProfile(effective,{improvement:[]},'character')
  assert.deepEqual(profile.effects.map(effect=>effect.label),['Bane · Immobile','Slashing Damage'])
  assert.deepEqual(entry.tags,[fire])
})


test('Skill Rules · a printed Damage choice is required before rolling and applies to one type',()=>{
  const fire=tag('damage.fire'),cold=tag('damage.cold'),attack=tag('effect.attack')
  const entry=skill('Action',attack,fire,cold)
  const undecided=damageDeclaration(entry)
  assert.deepEqual(undecided.options,[fire,cold])
  assert.equal(undecided.selected,undefined)
  assert.deepEqual(skillInspection(entry,[],null).tags,[attack])
  const choice=damageDeclaration(entry,[],cold.id)
  const declared=skillInspection(entry,[],choice.selected.id)
  const profile=rollProfile(declared,{improvement:[]},'character')
  assert.deepEqual(profile.effects.map(effect=>effect.label),['Cold Damage'])
  assert.deepEqual(profile.tags,['Attack','Cold'])
  assert.deepEqual(entry.tags,[attack,fire,cold])
})

test('Skill Rules · Damage declarations distinguish automatic, missing, and stunted choices',()=>{
  const fire=tag('damage.fire'),cold=tag('damage.cold')
  assert.deepEqual(damageDeclaration(undefined),{options:[],selected:undefined})
  const entry=skill('Reaction',fire)
  assert.equal(damageDeclaration(entry).selected,fire)
  assert.equal(damageDeclaration(entry,[cold]).selected,undefined)
  assert.equal(damageDeclaration(entry,[cold],'removed').selected,undefined)
  assert.equal(damageDeclaration(entry,[cold],cold.id).selected,cold)
  assert.equal(damageDeclaration(entry,[],cold.id).selected,fire)
})

test('Range Tags · adding Any to a sole Self roll restores manual recipient selection for that roll',()=>{
  const entry=skill('Action',tag('range.self'))
  const profile=extra=>rollProfile(skillInspection(entry,extra),{improvement:[]},'character')
  assert.equal(profile([]).selfTarget,true)
  assert.equal(profile([tag('range.any')]).selfTarget,false)
  assert.equal(profile([]).selfTarget,true)
})
