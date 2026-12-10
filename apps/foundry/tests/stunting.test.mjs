import assert from 'node:assert/strict'
import test from 'node:test'
import {rollProfile} from '../src/chat-card.js'
import {allowsStunt, damageDeclaration, skillInspection, stuntCost, stuntOption} from '../src/stunting.js'
import {definitions, tagInstance} from '../src/tag-editor.js'

const tag=id=>tagInstance(definitions.find(option=>option.def.id===id))
const skill=(fn,...tags)=>({id:'signal',name:'Signal Flare',function:fn,tags})

test('Skill Stunting · allowed Skills, prohibited Tags, and no penalty without temporary Tags',()=>{
  const fire=tag('damage.fire')
  for(const fn of ['Action','Reaction']){
    const entry=skill(fn)
    assert.equal(stuntCost(entry,[tag('unique.deployment')]),null)
    assert.equal(stuntOption(definitions.find(o=>o.def.id==='unique.deployment').def,fn),false)
    assert.deepEqual(stuntCost(entry,[]),{base:0,cost:0,penalty:0})
    assert.deepEqual(stuntCost(entry,[fire,tag('bane.immobile')]),{base:10,cost:20,penalty:30})
    assert.equal(definitions.some(({def})=>def.id==='unique.stunt'),false)
    for(const blocked of ['restriction.automatic','reward-restriction.no-stunt'])assert.equal(allowsStunt(skill(fn,tag(blocked))),false)
    for(const {def} of definitions.filter(({def})=>['Function','Trigger','Restriction','Independent','Expertise'].includes(def.category) || (def.category==='Range'&&def.id!=='range.any')))assert.equal(stuntOption(def,fn),false,def.id)
  }
  for(const fn of ['Expertise','Independent','Passive','Universal'])assert.equal(stuntCost(skill(fn),[fire]),null)
})

test('SRD edition 14 · the four Skill Stunting examples charge the base once per roll',()=>{
  const explosive=tag('unique.explosive-n')
  explosive.variables[0].value='1'
  for(const [fn,total,tags,expected] of [
    ['Action',70,[tag('effect.move')],55],
    ['Action',60,[explosive],40],
    ['Action',80,[tag('effect.attack'),tag('damage.bludgeoning')],55],
    ['Reaction',70,[tag('bane.immobile')],50]
  ])assert.equal(total-stuntCost(skill(fn),tags).penalty,expected)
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
  assert.deepEqual(stuntCost(entry,[hinder,targets]),{base:10,cost:25,penalty:35})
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

test('Stunting counts must be positive and a temporary Tag must fit the declared Skill',async()=>{
  const {stuntIssue}=await import('../src/stunting.js')
  const entry=skill('Action',tag('effect.move'),tag('range.any'))
  for(const id of ['unique.n-free','unique.explosive-n','unique.multitarget-n']){
    const count=tag(id)
    for(const n of ['-2','0','1.5']){
      count.variables[0].value=n
      assert.equal(stuntCost(entry,[count]),null)
    }
    count.variables[0].value='1'
    assert.ok(stuntCost(entry,[count]).penalty>10)
  }
  const rescue=tag('unique.resuscitate'),recover=tag('effect.recover')
  assert.match(stuntIssue(entry,skillInspection(entry,[rescue])),/Recover/)
  assert.equal(stuntIssue(entry,skillInspection(entry,[rescue,recover])),undefined)
  const exhaust=skill('Action',tag('restriction.exhausting-n'))
  assert.match(stuntIssue(exhaust,skillInspection(exhaust,[tag('unique.deployment')])),/incompatible/)
  for(const id of ['unique.activated','unique.permanent','unique.stackable']){
    for(const fn of ['Action','Reaction'])assert.equal(stuntOption(definitions.find(o=>o.def.id===id).def,fn),false)
  }
})
