import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyPlay, endScene} from '@mutts/core/domain/play'
import {emptySheet,type Skill} from '@mutts/core/domain/sheet'
import {isPlayState} from '@mutts/core/domain/play-validation'
import {refreshSheetRules,conditionPin} from '@mutts/core/library/official-rules'
import {textTagCandidates} from '@mutts/core/library/text-tags'
import {tag,example} from './activation-fixture.ts'
import {begin} from '../src/shared/turn-review.ts'
import {prepareCombatUse,releaseDelayed} from '../src/library/fdos.ts'
import {settleUnavailable} from '../src/library/pending-resolution.ts'
import {declaredTotal} from '../src/library/removal-declaration.ts'
import {paySkill,paymentOptions} from '../src/library/skill-use.ts'
import {fresh,effective} from '../src/library/stunting.ts'

function action(...tags:Skill['tags']):Skill{
  return {id:crypto.randomUUID(),function:'Action',tags,buildPoints:120,total:60,name:'Order',description:''}
}

test('SRD 43 · Selections, [Delay] and [Delayed N] apply Blind before choosing targets and freeze Compel at release',()=>{
  const fx={id:'blind',kind:'Bane' as const,name:'Blind',current:20,source:'test',active:true,static:false,baseline:null,catalog:{...conditionPin,definitionId:'condition.bane.blind'}}
  for(const delay of [tag('unique.delay'),tag('restriction.delayed-n',{N:'1'})]){
    const s=action(tag('bane.compel'),delay,tag('range.any'))
    assert.equal(declaredTotal(60,s,s,'self',[fx],[],[],true),40)
    for (const id of ['range.self','range.self-only']) {
      const self=action(tag('bane.compel'),delay,tag(id))
      assert.equal(declaredTotal(60,s,self,'self',[fx],[],[],true),60)
    }
    const mixed=action(tag('range.self'),tag('range.any'),delay)
    assert.equal(declaredTotal(60,s,mixed,'self',[fx],[],[],true),40)
    const {combat}=prepareCombatUse(s,fresh(),'',40,[],[],{when:'End of next turn',deferred:true},2)
    const p=emptyPlay()
    p.root.ap=1
    const use=paySkill(p,s,undefined,'ap','parent',combat,undefined,crypto.randomUUID(),2).root.skillUses![0]
    const targets=['a','b'],rows=targets.map(key=>({key}))
    assert.throws(()=>releaseDelayed(use,'self',targets,rows,4),/compulsion/)
    const next=releaseDelayed(use,'self',targets,rows,4,'Run')
    assert.equal(next.options[0].variable,'Run')
    assert.equal(next.eventRound,4)
    assert.deepEqual(next.combat?.remaining,targets)
    assert.throws(()=>releaseDelayed(next,'self',targets,rows,4,'Stop'))
  }
})

test('Targeting · removing a target before release does not discard its declaration or double-charge the caster',()=>{
  const s=action(tag('bane.compel-x',{X:'Stay'}),tag('unique.delay'))
  const a=example(),b=example(),p=emptyPlay()
  p.root.ap=2
  const ids=[a.id,b.id]
  const {combat}=prepareCombatUse(s,fresh(),'',60,ids,[],{when:'Any',deferred:false},2)
  const held=paySkill(p,s,undefined,'ap','parent',combat)
  assert.equal(settleUnavailable(held,[a],[]),held)
  const released=releaseDelayed(held.root.skillUses![0],'self',[],[],3,'Ignore')
  assert.equal(released.options[0].variable,'Stay')
  held.root.skillUses=[released]
  assert.equal(settleUnavailable(held,[a,b],[]),held)
  const left=settleUnavailable(held,[a],[])
  assert.deepEqual(left.root.skillUses![0].combat?.remaining,[a.id])
  assert.equal(left.root.skillUses![0].combat?.resolved?.[0].failure,true)
  assert.equal(left.root.ap,1)
})

test('[N Free] · temporary instances share a Skill allowance until its owner starts another turn',()=>{
  const s=action(tag('effect.recover')),actor={...example(),targets:{},initiative:1,tie:0,surprise:false}
  actor.sheet.skills=[s]
  actor.play=emptyPlay()
  actor.play.root.ap=0
  const stunt=()=>effective(s,{...fresh(),tags:[tag('unique.n-free',{N:'1'})]})
  const free=()=>paymentOptions(stunt(),actor.play,undefined,'free','parent',true).plan.available
  assert.ok(free())
  actor.play=paySkill(actor.play,stunt(),undefined,'free','parent')
  assert.ok(!free())
  assert.ok(isPlayState(structuredClone(actor.play),actor.sheet))
  assert.equal(endScene(actor.play.root,false).stuntedFreeUses,undefined)
  const room={actors:[actor],round:3,turn:null as string|null}
  begin(room)
  assert.ok(!free())
  room.turn=actor.id
  begin(room)
  assert.ok(free())
})

test('C481 · refresh official spellings and old TXT imports while preserving custom names',()=>{
  const sheet=emptySheet(),official=tag('unique.unreducable')
  assert.equal(official.label,'Unreducible')
  official.label='Unreducable'
  const custom={...official,id:crypto.randomUUID(),reference:undefined}
  sheet.skills=[action(official,custom)]
  assert.equal(refreshSheetRules(sheet),true)
  assert.equal(official.label,'Unreducible')
  assert.equal(custom.label,'Unreducable')
  assert.equal(refreshSheetRules(sheet),false)
  assert.equal(textTagCandidates('Unreducable',()=>true,new Map(),()=>crypto.randomUUID())[0].label,'Unreducible')
})

test('C481 · only an official Tag grants immunity to reduction',()=>{
  for(const label of ['Unreducible','Unreducable']){
    const official={...tag('unique.unreducable'),label}
    for(const linked of [true,false]){
      const skill=action(tag('effect.recover'),linked?official:{...official,reference:undefined})
      assert.equal(prepareCombatUse(skill,fresh(),'',60,[]).combat?.unreducable,linked)
    }
  }
})
