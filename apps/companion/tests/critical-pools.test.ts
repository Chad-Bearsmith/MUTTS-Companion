import assert from 'node:assert/strict'
import test from 'node:test'
import {emptyPlay,emptyEntityPlay} from '@mutts/core/domain/play'
import {emptySheet,emptyIndependentBuild,type IndependentSkill,type Skill} from '@mutts/core/domain/sheet'
import {skillCostPlan} from '@mutts/core/library/skill-payment'
import {evaluateRoll} from '../src/library/rolls.ts'
import {paySkill,paymentOptions} from '../src/library/skill-use.ts'
import {tag} from './activation-fixture.ts'

// Criticals · Using an Independent Skill. Losing AP is separate from funding the action.
test('Overextended Effort debits either permitted pool once after a paid or split roll',()=>{
  const skill:Skill={id:crypto.randomUUID(),name:'Spark',function:'Action',description:'',total:70,buildPoints:null,tags:[]}
  const entity=emptyIndependentBuild()
  entity.skills.push(skill)
  const child:IndependentSkill={id:crypto.randomUUID(),name:'Prism',function:'Independent',description:'',total:50,buildPoints:null,
    tags:[tag('independent.autonomous-n',{N:'2'})],entity}
  const sheet=emptySheet()
  sheet.skills.push(child)
  const play=emptyPlay()
  play.independent.push({id:child.id,state:emptyEntityPlay(1)})
  const roll=(pool:string,choice:string)=>paySkill(play,skill,child,'ap',pool,undefined,undefined,crypto.randomUUID(),2,'Ordinary',
    {sheet,entry:{raw:100,mode:'Ordinary',choice},base:70,ignored:[]})
  function check(pool:string,choice:string,remaining:number[]){
    const result=roll(pool,choice)
    assert.deepEqual([result.root.ap,result.independent[0].state.ap],remaining)
  }
  const effort='Overextended Effort'
  play.root.ap=1
  play.independent[0].state.ap=1
  check('parent',effort,[0,0])
  check('own',effort,[0,0])
  play.root.ap=2
  const plan=skillCostPlan(skill,play,child,'ap','parent')
  const options=evaluateRoll({raw:100,mode:'Ordinary'},70,play.independent[0].state,skill,[],plan).options
  for(const name of ['Independent','Owner'])assert.ok(options.includes(effort+' · '+name))
  check('parent',effort+' · Independent',[1,0])
  check('parent',effort+' · Owner',[0,1])
  assert.throws(()=>roll('parent',effort),/Critical outcome/)
  skill.tags.push(tag('restriction.exhausting-n',{N:'2'}))
  check('split/1',effort,[0,0])
  child.tags.push(tag('independent.self-directed'))
  play.independent[0].state.ap=2
  assert.throws(()=>roll('own',effort),/Critical outcome/)
})


test('Draining · preview and settlement exclude pools cleared by Defeat',()=>{
  const skill:Skill={id:crypto.randomUUID(),name:'Spark',function:'Action',description:'',total:70,buildPoints:null,
    tags:[tag('restriction.draining-n',{N:'5'})]}
  const sheet=emptySheet(), play=emptyPlay()
  sheet.health.total=50
  sheet.skills.push(skill)
  play.root.ap=2
  const roll=(choice:string)=>paySkill(play,skill,undefined,'ap','parent',undefined,undefined,crypto.randomUUID(),2,'Ordinary',
    {sheet,entry:{raw:100,mode:'Ordinary',choice},base:70,ignored:[]})
  for(const damage of [244,245,246]){
    play.root.damage=damage
    const {plan}=paymentOptions(skill,play,undefined,'ap','parent',true,true,sheet)
    assert.equal(plan.canLose,damage<245)
    assert.equal(plan.defeatLoss,damage<245?0:1)
    assert.equal(paymentOptions(skill,play,undefined,'critical','parent',true,true,sheet).plan.defeatLoss,damage<245?0:2)
    if(damage<245)assert.equal(roll('Overextended Effort').root.ap,0)
    else assert.throws(()=>roll('Overextended Effort'),/Critical outcome/)
    assert.equal(play.root.damage,damage)
  }
})
