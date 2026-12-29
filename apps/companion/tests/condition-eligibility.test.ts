import assert from 'node:assert/strict'
import test from 'node:test'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { isEffectActive } from '@mutts/core/library/skill-totals'
import { skillRestriction } from '@mutts/core/library/passive-conditions'
import { skillTargets } from '@mutts/core/library/automatic-play'
import { skillCostPlan } from '@mutts/core/library/skill-payment'
import { conditionKey, conditionGroups } from '../src/library/condition-groups.ts'
import { conditionTargets } from '../src/library/condition-targets.ts'
import { coreReference, resolveCorePlay } from '../src/library/core.ts'
import { environmentalEffect, newZone, zonePlay } from '../src/library/environment.ts'
import { applyScheduled } from '../src/library/fdos.ts'
import { reduceSources, spendDisable } from '../src/library/removal.ts'
import { evaluateRoll, recordRoll } from '../src/library/rolls.ts'
import { paySkill } from '../src/library/skill-use.ts'
import { responses } from '../src/shared/responses.ts'
import { example, tag } from './activation-fixture.ts'

function action(){
  return {id:crypto.randomUUID(),name:'Jab',description:'',total:75,buildPoints:100,function:'Action' as const,
    tags:[tag('effect.attack'),tag('damage.fire'),tag('range.any')]}
}

test('Disable X · identity, namesakes, Passive sources and a repeatable AP reduction',()=>{
  const {sheet,play}=example()
  const jab=action()
  const passive={...jab,id:crypto.randomUUID(),function:'Passive' as const,magnitude:null,remainder:null,tags:[tag('boon.fortune')]}
  sheet.skills=[jab,passive]
  const targets=skillTargets(sheet.skills)
  assert.ok(conditionTargets(targets,undefined,'skill').some(t=>t.id==='skill:'+passive.id))
  assert.ok(!conditionTargets(targets,undefined,'skill-or-tag').some(t=>t.id==='skill:'+passive.id))
  const bane=environmentalEffect('condition.bane.disable-x',2,jab.name,'skill:'+passive.id)
  play.root.effects=[bane]
  let live=resolveCorePlay(play,sheet)
  const active=()=>live.root.effects.some(e=>e.automatic&&isEffectActive(e))
  assert.equal(active(),false)
  assert.equal(skillCostPlan(jab,live,undefined,'ap','parent').available,true)
  const spend=()=>spendDisable(live,undefined,conditionKey(bane),new Set())
  live=resolveCorePlay(spend(),sheet)
  assert.equal(active(),false)
  live=resolveCorePlay(spend(),sheet)
  assert.equal(active(),true)
  assert.equal(live.root.ap,1)
  assert.throws(spend,/Disable/)
  live.root.effects.push({...bane,target:'skill:'+jab.id})
  assert.throws(()=>paySkill(live,{...jab,name:'Renamed'},undefined,'ap','parent'),/Disabled/)
  assert.equal(live.root.ap,1)
})

test('Automatic and Innate still respect Disable on the responder',()=>{
  const skill={...action(),function:'Reaction' as const,tags:['trigger.on-move','restriction.automatic','unique.innate','effect.move','range.any'].map(id=>tag(id))}
  const a={...example(),position:1,review:{round:3,lastMove:{round:3,revision:1}}}
  a.sheet.skills=[skill]
  assert.equal(responses([a],3).length,1)
  a.play.root.effects.push(environmentalEffect('condition.bane.disable-x',1,skill.name,'skill:'+skill.id))
  assert.equal(responses([a],3).length,0)
})

test('Restriction Tags · Defeat and percentage boundaries use pre-payment state',()=>{
  const {play}=example()
  const check=(restriction:string)=>skillRestriction({...action(),tags:[tag(restriction,{N:'3'})]},play.root,coreReference,()=>100)
  assert.ok(check('restriction.if-defeated'))
  play.root.defeated=true
  assert.ok(!check('restriction.if-defeated'))
  assert.ok(check('restriction.if-not-defeated'))
  play.root.damage=29
  assert.ok(check('restriction.over-n-10-wounded'))
  play.root.damage=30
  assert.ok(!check('restriction.over-n-10-wounded'))
  assert.ok(!check('restriction.under-n-10-wounded'))
  play.root.damage=31
  assert.ok(check('restriction.under-n-10-wounded'))
})

test('Inactivate X · ordinary Fortune is frozen across rolls and reload, environmental Fortune is exempt',()=>{
  const {play,sheet}=example()
  const skill=action()
  sheet.skills=[skill]
  const fortune=environmentalEffect('condition.boon.fortune',3)
  const blocker=environmentalEffect('condition.bane.inactivate-x',4,'Fortune')
  play.root.effects=[fortune,blocker]
  const live=resolveCorePlay(play,sheet)
  assert.ok(isPlayState(live,sheet))
  const roll=evaluateRoll({raw:81,mode:'Ordinary'},75,live.root,skill)
  assert.equal(roll.die,81)
  assert.equal(roll.degrees,-6)
  const after=recordRoll(live,sheet,roll,skill).play
  assert.equal(reduceSources(after.root.effects,conditionKey(fortune),1,new Set())[0].current,3)
  assert.equal(applyScheduled(after.root,fortune).effects.length,2)
  const zone=newZone('Temple')
  zone.active=true
  zone.effects=[fortune]
  zone.coverage=[2]
  const projected=resolveCorePlay(zonePlay(after,[zone],2),sheet)
  assert.ok(isEffectActive(projected.root.effects.find(e=>e.id.startsWith('environment/'))!))
  after.root.effects=after.root.effects.filter(e=>e.id!==blocker.id)
  const restored=resolveCorePlay(structuredClone(after),sheet)
  assert.equal(restored.root.effects[0].current,3)
  assert.equal(evaluateRoll({raw:81,mode:'Ordinary'},75,restored.root,skill).die,18)
})

test('Compel X · two ordinary applications from one Skill retain their individual Magnitudes',()=>{
  const {play}=example()
  const first=environmentalEffect('condition.bane.compel-x',2,'Guard')
  play.root.effects=[first]
  const after=applyScheduled(play.root,{...first,current:8})
  assert.equal(conditionGroups(after.effects)[0].magnitude,9)
  assert.equal(after.effects.length,2)
  assert.equal(conditionGroups(applyScheduled(play.root,{...first,current:8},true).effects)[0].magnitude,10)
})
