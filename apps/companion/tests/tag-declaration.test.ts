import {test} from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet, type Skill, type Flaw} from '@mutts/core/domain/sheet'
import {emptyPlay,endScene, type Effect} from '@mutts/core/domain/play'
import {isPlayState} from '@mutts/core/domain/play-validation'
import {displayTags} from '@mutts/core/domain/tag-display'
import {itemSummary,itemWarnings} from '@mutts/core/library/item-exchange'
import {whenChoices} from '@mutts/core/library/flaw-events'
import {modifiedTotal,effectTagTarget} from '@mutts/core/library/skill-totals'
import {skillCost} from '@mutts/core/library/build-cost'
import {conditionPin,conditionCatalogKey,coreReference,resolveCorePlay} from '../src/library/core.ts'
import {damageTags,prepareCombatUse,resolveUse} from '../src/library/fdos.ts'
import {declaredTotal} from '../src/library/removal-declaration.ts'
import {paySkill} from '../src/library/skill-use.ts'
import {decideFlaw, incomingFlaws, useFlaws} from '../src/library/flaw-events.ts'
import {tag} from './activation-fixture.ts'

const id=()=>crypto.randomUUID()
const slash=tag('damage.slashing'),fire=tag('damage.fire')
const skill:Skill={id:id(),name:'Cut',description:'',function:'Action',total:60,buildPoints:null,
  tags:[tag('effect.attack'),slash,tag('range.same-zone'),fire]}
const flaw=(rule:string,x?:string):Flaw=>({id:id(),name:'Debt',description:'',flawPoints:null,magnitude:5,
  tags:[tag('flaw.n-'+rule,{N:'5',...(x && {X:x})})],bane:tag('flaw-bane.hinder-x',{X:'Health'})})

test('Skill display and Damage choices sort copies, keeping the first Damage price',()=>{
  assert.deepEqual(displayTags(skill).map(t=>t.label),['Attack','Fire','Slashing','0'])
  assert.deepEqual(damageTags(skill),[fire,slash])
  assert.equal(itemSummary(skill).description,'Action · Attack · Fire · Slashing · 0')
  const cost=skillCost(coreReference,skill)
  assert.equal(cost.lines.find(l=>l.id===slash.id)?.amount,10)
  assert.equal(cost.lines.find(l=>l.id===fire.id)?.amount,5)
})

test('Damage Tags · unused Damage neither modifies Skill Total nor spends Fortune or Misfortune',()=>{
  for(const boon of [true,false]){
    const sheet=emptySheet(), play=emptyPlay()
    sheet.skills=[skill]
    play.root.ap=2
    play.root.effects=(boon?['boost','fortune']:['hinder','misfortune']).map((name,i):Effect=>({
      kind:boon?'Boon':'Bane',name,id:id(),catalog:{...conditionPin,definitionId:'condition.'+(boon?'boon':'bane')+'.'+name+'-x'},
      target:effectTagTarget(fire),variable:'Fire',active:true,static:false,source:'Spell',baseline:null,current:i?1:10}))
    const total:number|null=modifiedTotal(60,skill,play.root.effects,conditionCatalogKey).total
    assert.equal(total,boon?70:50)
    for(const chosen of [slash,fire]){
      const p=prepareCombatUse(skill,{tags:[],omit:[]},chosen.id,total,['test'])
      const base=declaredTotal(total,skill,p.skill,'me',play.root.effects,['test'],[],false)
      assert.equal(base,chosen===fire?total:60)
      const paid=paySkill(play,p.skill,undefined,'ap','parent',p.combat,undefined,id(),2,'Ordinary',
        {sheet,entry:{mode:'Ordinary',raw:51},base,ignored:[]},['test'])
      assert.equal(paid.root.skillUses![0].rollMode,chosen===slash?'Ordinary':boon?'Advantage':'Disadvantage')
      assert.equal(paid.root.effects.length,chosen===slash?2:1)
      assert.equal(paid.root.skillUses![0].eventTags?.includes('x:fire'),chosen===fire)
    }
  }
})

test('Flaw Tags · a declared Tag qualifies on final failure, once, through reload and cleanup',()=>{
  const sheet=emptySheet(), f=flaw('when-x-failure','Fire')
  sheet.flaws=[f]
  sheet.skills=[skill]
  assert.deepEqual(itemWarnings(f,[skill]),[])
  const names=whenChoices(sheet.skills,true).map(c=>c.label)
  assert.ok(names.includes('Fire') && names.includes('Cut') && !names.includes('0') && !names.includes('Attack'))
  const play=resolveCorePlay(emptyPlay(),sheet)
  play.root.ap=2
  assert.equal(useFlaws(sheet,play.root,undefined,{...skill,tags:[slash]},'failure').flawEvents,undefined)
  const target=id(), p=prepareCombatUse(skill,{tags:[],omit:[]},fire.id,60,[target])
  const paid=paySkill(play,p.skill,undefined,'ap','parent',p.combat,undefined,id(),2,'Ordinary',
    {sheet,entry:{mode:'Ordinary',raw:41},base:60,ignored:[]},[target])
  const use=paid.root.skillUses![0]
  assert.equal(paid.root.flawEvents?.[0].waitFor,use.useId)
  const recipient={key:target,name:'A',sheet:{sheet,play,id:target,name:'A',revision:1,createdAt:'',updatedAt:''}}
  const finish=(fdos:number)=>resolveUse(use,recipient,'self',{target,mode:'apply',fdos,bindings:{}}).acknowledge(paid)
  assert.equal(finish(0).root.flawEvents?.length,0)
  const saved=JSON.parse(JSON.stringify(finish(-1)))
  assert.ok(isPlayState(saved,sheet))
  const decision={event:saved.root.flawEvents![0].id,apply:true}
  saved.root=decideFlaw(sheet,saved.root,undefined,decision)
  assert.throws(()=>decideFlaw(sheet,saved.root,undefined,decision))
  const synced=resolveCorePlay(saved,sheet)
  assert.ok(isPlayState(synced,sheet))
  assert.equal(synced.root.effects[0].baseline,10)
  assert.equal(resolveCorePlay({...synced,root:endScene(synced.root,false)},sheet).root.effects[0].baseline,5)
})

test('Flaw Tags · incoming and Summon events can be skipped or confirmed manually',()=>{
  const sheet=emptySheet()
  sheet.flaws=[flaw('on-damage'),flaw('when-summon-x','Sprite')]
  const {root}=resolveCorePlay(emptyPlay(),sheet)
  const incoming=incomingFlaws(sheet,root,undefined,{kind:'Damage',name:'Fire'})
  const skipped=decideFlaw(sheet,incoming,undefined,{event:incoming.flawEvents![0].id,apply:false})
  assert.equal(skipped.trackers.length,0)
  const summoned=useFlaws(sheet,skipped,undefined,{...skill,name:'Sprite'},'summon')
  assert.equal(summoned.flawEvents?.[0].tag,sheet.flaws[1].tags[0].id)
  assert.equal(decideFlaw(sheet,root,undefined,{manual:sheet.flaws[0].tags[0].id}).trackers[0].count,5)
})

test('hosted combat checks ownership and stale Flaw confirmations',async()=>{
  const {applyCommand}=await import('../src/shared/model.ts')
  const sheet=emptySheet()
  sheet.skills=[skill]
  sheet.flaws=[flaw('when-x','Fire')]
  const play=resolveCorePlay(emptyPlay(),sheet)
  play.root=useFlaws(sheet,play.root,undefined,skill,'success')
  const actor={id:id(),name:'Mara',createdAt:'',updatedAt:'',sheet,play,revision:1,initiative:0,tie:0,surprise:false,targets:{}}
  const room={actors:[actor],turn:null,round:2,owners:{[actor.id]:'player'},numbers:{},revision:1,gmKey:'gm'}
  const command={type:'flaw-event' as const,id:actor.id,revision:1,decision:{event:play.root.flawEvents![0].id,apply:true}}
  assert.throws(()=>applyCommand(room,'other',command))
  applyCommand(room,'player',command)
  assert.equal(room.actors[0].play.root.effects[0].baseline,10)
  assert.throws(()=>applyCommand(room,'gm',command))
})
