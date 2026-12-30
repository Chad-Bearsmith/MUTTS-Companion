import assert from 'node:assert/strict'
import test from 'node:test'
import { emptySheet, type Flaw, type Skill } from '@mutts/core/domain/sheet'
import { emptyPlay, endScene } from '@mutts/core/domain/play'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { coreReference, refreshWhenNames } from '@mutts/core/library/official-rules'
import { resolveCorePlay } from '@mutts/core/library/official-play'
import { earnedFlawBP } from '@mutts/core/library/build-profile'
import { flawWarnings } from '@mutts/core/library/build-warnings'
import { flawCost } from '@mutts/core/library/build-cost'
import { copyEntries, itemFile, itemWarnings, parseItems } from '@mutts/core/library/item-exchange'
import { parseTextItems } from '@mutts/core/library/text-items'
import { selectWhen, whenChoices } from '@mutts/core/library/flaw-events'
import { summonConflict, summonRules, withSummons } from '@mutts/core/library/summon-flaws'
import { newDuplicateTag } from '../src/app/build-tag-duplicates.ts'
import { flawOptions } from '../src/library/flaw-events.ts'
import { tag } from './activation-fixture.ts'

const id=()=>crypto.randomUUID()
const skills:Skill[]=[1,2].map(i=>({id:id(),name:'Prismling '+i,description:'',function:'Independent',total:20,buildPoints:null,
  tags:[tag('independent.summon')]}))
const flaw=(rule:string,n=5):Flaw=>({id:id(),name:'Bond',description:'',flawPoints:null,magnitude:0,
  tags:[tag(rule,{N:String(n),...(rule.endsWith('-x') && {X:skills[0].name})})],bane:tag('flaw-bane.hinder-initiative')})

test('Edition 47 · Summon Flaws retain their full X and zero Static Magnitude through TXT and JSON',()=>{
  for(const [label,cost] of [['Per Summon',50],['While Summon Prismling 1',25],['When Summon',250],['When Summon Prismling 1',50]] as const){
    const {rows,errors}=parseTextItems('Bond [Flaw] [5 '+label+'] – Magnitude 0 [Hinder Initiative]',id,'flaws')
    assert.deepEqual(errors,[])
    const f=rows[0].entry as Flaw
    assert.equal(f.flawPoints,cost+5)
    assert.equal(flawCost(coreReference,f).staticMagnitude,0)
    assert.equal(earnedFlawBP([f],500,[]),0)
    assert.equal(earnedFlawBP([f],500,skills.slice(0,1)),label.endsWith('1')?cost+5:0)
    assert.equal(earnedFlawBP([f],500,skills),cost+5)
    if(!label.endsWith('1'))continue
    assert.equal(f.tags[0].variables[1].value,skills[0].name)
    const file=itemFile([...skills,f])
    const copy=copyEntries(parseItems(JSON.stringify(file)),id)
    const binding=copy.flaws[0].tags[0]
    assert.equal(binding.whenTarget?.id,copy.skills[0].id)
    copy.skills[0].name='Glass Wing'
    assert.ok(refreshWhenNames(copy.skills,copy.flaws))
    assert.equal(binding.variables[1].value,'Glass Wing')
    assert.ok(itemWarnings(copy.flaws[0],skills).some(w=>w.includes('missing')))
  }
})

test('All eight inheritance conflicts in both orders and imported Flaws',()=>{
  for(const rule of summonRules)for(const inherited of ['flaw.inherited','flaw.inherited-only']){
    const f=flaw(rule)
    assert.ok(summonConflict(inherited,f.tags))
    assert.ok(summonConflict(rule,[tag(inherited)]))
    assert.equal(summonConflict(inherited,[tag('flaw.n-on-damage',{N:'5'})]),false)
    f.tags.push(tag(inherited))
    const copied=copyEntries([...skills,f],id)
    assert.equal(copied.flaws[0].tags.length,2)
    assert.ok(flawWarnings(coreReference,copied.flaws[0],copied.skills).some(w=>w.includes('incompatible')))
    assert.equal(earnedFlawBP([{...f,flawPoints:100}],500,skills),0)
  }
})

test('Summon eligibility uses purchased Magnitude or N and stable X, never a renamed or ambiguous substitute',()=>{
  const f=flaw('flaw.n-while-summon-x',4)
  assert.equal(earnedFlawBP([{...f,flawPoints:25}],500,skills),0)
  assert.equal(earnedFlawBP([{...f,flawPoints:50}],500,skills),50)
  const same=skills.map(s=>({...s,name:skills[0].name}))
  assert.ok(itemWarnings(f,same).some(w=>w.includes('ambiguous')))
  const choices=whenChoices([...same,{...skills[0],id:id(),tags:[]}],true,true)
  assert.equal(choices.length,2)
  f.tags=choices.map(c=>selectWhen(tag('flaw.n-while-summon-x',{N:'5'}),c.value,choices))
  assert.ok(!newDuplicateTag([f],[]))
  f.tags[1]=selectWhen(tag('flaw.n-while-summon-x',{N:'6'}),choices[0].value,choices)
  assert.ok(newDuplicateTag([f],[]))
  f.tags=['5','10'].map(N=>tag('flaw.n-per-summon',{N}))
  assert.ok(newDuplicateTag([f],[]))
})

test('Reducing a Permanent Bane survives loss and return of its temporary Summon bonus',()=>{
  const sheet=emptySheet(),f=flaw('flaw.n-per-summon')
  f.tags.push(tag('flaw.permanent'))
  sheet.skills=skills
  sheet.flaws=[f]
  const placed={[skills[0].id]:1}
  const play=resolveCorePlay(withSummons(emptyPlay(),sheet,placed),sheet)
  assert.equal(play.root.effects[0].current,5)
  assert.deepEqual(flawOptions(sheet,play.root),[])
  play.root.effects[0].current=2
  const removed=resolveCorePlay(withSummons(play,sheet,{}),sheet)
  assert.equal(removed.root.effects[0].current,0)
  assert.ok(isPlayState(removed,sheet))
  const back=resolveCorePlay(withSummons(JSON.parse(JSON.stringify(removed)),sheet,placed),sheet)
  assert.equal(back.root.effects[0].current,2)
  const clean=resolveCorePlay({...back,root:endScene(back.root,false)},sheet)
  assert.equal(clean.root.effects[0].current,0)
  assert.equal(clean.root.summons,undefined)
})

test('X Summon alone never qualifies. A conflicting inherited copy receives no growth from its owner.',()=>{
  const sheet=emptySheet()
  const [one,two]=skills
  sheet.skills=[one,{...two,tags:[tag('independent.x-summon',{X:'Draining 5'})]}]
  const f=flaw('flaw.n-per-summon')
  assert.equal(earnedFlawBP([{...f,flawPoints:55}],500,sheet.skills),0)
  f.tags.push(tag('flaw.inherited'),tag('flaw.n-when-summon',{N:'5'}))
  sheet.flaws=[f]
  const play=resolveCorePlay(withSummons(emptyPlay(),sheet,{[one.id]:1}),sheet)
  const child=play.independent.find(row=>row.id===one.id)!.state
  assert.equal(play.root.effects[0].current,5)
  assert.equal(child.effects[0].current,0)
  assert.deepEqual(flawOptions(sheet,child,one.id),[])
})
