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
  const synced=resolveCorePlay(saved,sheet)
  assert.equal(synced.root.flawEvents?.[0].receipt?.after,10)
  assert.deepEqual(resolveCorePlay(synced,sheet),synced)
  assert.ok(isPlayState(synced,sheet))
  assert.equal(synced.root.effects[0].baseline,10)
  assert.equal(resolveCorePlay({...synced,root:endScene(synced.root,false)},sheet).root.effects[0].baseline,5)
})

test('Flaw Tags · incoming and Summon events apply immediately and manual declarations remain available',()=>{
  const sheet=emptySheet()
  sheet.flaws=[flaw('on-damage'),flaw('when-summon-x','Sprite')]
  const {root}=resolveCorePlay(emptyPlay(),sheet)
  const incoming=incomingFlaws(sheet,root,undefined,{kind:'Damage',name:'Fire'})
  assert.equal(incoming.trackers[0].count,5)
  const sprite:Skill={...skill,function:'Independent',name:'Sprite',tags:[tag('independent.summon')]}
  sheet.skills=[sprite]
  const summoned=useFlaws(sheet,root,undefined,sprite,'summon')
  assert.equal(summoned.flawEvents?.[0].tag,sheet.flaws[1].tags[0].id)
  assert.equal(decideFlaw(sheet,root,undefined,{manual:sheet.flaws[0].tags[0].id}).trackers[0].count,5)
})

test('hosted combat checks ownership and stale manual Flaw declarations',async()=>{
  const {applyCommand}=await import('../src/shared/model.ts')
  const sheet=emptySheet()
  sheet.skills=[skill]
  sheet.flaws=[flaw('when-x','Fire')]
  const play=resolveCorePlay(emptyPlay(),sheet)
  play.root=useFlaws(sheet,play.root,undefined,skill,'success')
  const actor={id:id(),name:'Mara',createdAt:'',updatedAt:'',sheet,play,revision:1,initiative:0,tie:0,surprise:false,targets:{}}
  const room={actors:[actor],turn:null,round:2,owners:{[actor.id]:'player'},numbers:{},revision:1,gmKey:'gm'}
  const command={type:'flaw-event' as const,id:actor.id,revision:1,decision:{manual:sheet.flaws[0].tags[0].id}}
  assert.throws(()=>applyCommand(room,'other',command))
  applyCommand(room,'player',command)
  assert.equal(room.actors[0].play.root.effects[0].baseline,15)
  assert.throws(()=>applyCommand(room,'gm',command))
})

import {matchesUse,selectWhen} from '@mutts/core/library/flaw-events'
import {copyEntries} from '@mutts/core/library/item-exchange'
import {resolveTable} from '../src/library/skill-use.ts'

// SRD · Tag Variables and Flaw Tags. The type is part of the choice.
test('Same-named Skills and Damage use separate identities through exchange',()=>{
  const same={...skill,id:id(),name:'Fire',tags:[tag('effect.attack'),slash]}
  const sheet=emptySheet()
  sheet.skills=[same,skill]
  const choices=whenChoices(sheet.skills,true)
  const f=flaw('when-x','Fire')
  assert.ok(itemWarnings(f,sheet.skills).some(s=>s.includes('which Skill')))
  assert.deepEqual(choices.filter(c=>c.label==='Fire').map(c=>c.value),['Fire · Skill','Fire · Damage'])
  for(const kind of ['Skill','Damage']){
    const selected=selectWhen(f.tags[0],'Fire · '+kind,choices)
    sheet.flaws=[{...f,tags:[selected]}]
    const play=resolveCorePlay(emptyPlay(),sheet)
    assert.equal(Boolean(useFlaws(sheet,play.root,undefined,same,'success').flawEvents?.length),kind==='Skill')
    assert.equal(Boolean(useFlaws(sheet,play.root,undefined,skill,'success').flawEvents?.length),kind==='Damage')
    const copy=copyEntries([...sheet.skills,...sheet.flaws],id)
    const target=copy.flaws[0].tags[0].whenTarget
    assert.equal(target?.kind,kind)
    if(kind==='Skill')assert.equal(target?.id,copy.skills[0].id)
  }
})

test('Variable N can be open while nested X is required and custom names survive',()=>{
  for(const rule of ['when-x','when-x-success','when-x-failure']){
    const check=(binding:string,actual:string)=>matchesUse('flaw.n-'+rule,binding,{skillName:'Cut',flawSkillTags:[actual]},
      rule.endsWith('failure')?'failure':'success')
    assert.ok(check('Use N Regenerate','Use 5 Regenerate'))
    assert.ok(check('Explosive N','Explosive 1'))
    assert.ok(check('Over (N×10)% Wounded','Over 30% Wounded'))
    assert.ok(!check('Use 2 Regenerate','Use 5 Regenerate'))
    assert.ok(!check('Use N Regenerate','Use 5 Fortune'))
    assert.ok(check('Silver Flame','Silver Flame'))
    assert.ok(itemWarnings(flaw(rule,'Recurring X'),[skill]).length)
    assert.ok(itemWarnings(flaw(rule,'Use N X'),[skill]).length)
    assert.deepEqual(itemWarnings(flaw(rule,'Use N Regenerate'),[skill]),[])
  }
})

test('Cumulative counts as its inner Tag and a replacement Bane cannot repeat the event',()=>{
  const f=flaw('when-x','Regenerate'),sheet=emptySheet()
  const cumulative={...tag('boon.cumulative-x',{X:'Regenerate'}),nestedTag:tag('boon.regenerate')}
  sheet.flaws=[f]
  const play=resolveCorePlay(emptyPlay(),sheet)
  play.root=useFlaws(sheet,play.root,undefined,{...skill,tags:[cumulative]},'success')
  const event=play.root.flawEvents![0].id
  sheet.flaws=[{...f,bane:tag('flaw-bane.hinder-x',{X:'Initiative'})}]
  const changed=resolveCorePlay(play,sheet).root
  assert.equal(changed.flawEvents?.[0].id,event)
  assert.equal(changed.trackers[0].count,5)
})

test('Table resolution waits for the ruling, persists offline and spends once',()=>{
  const sheet=emptySheet()
  sheet.skills=[skill]
  sheet.flaws=[flaw('when-x-success','Fire'),flaw('when-x-failure','Fire')]
  const play=resolveCorePlay(emptyPlay(),sheet)
  play.root.ap=2
  const p=prepareCombatUse(skill,{tags:[],omit:[]},fire.id,60,[])
  const uid=id()
  const paid=paySkill(play,p.skill,undefined,'ap','parent',p.combat,undefined,uid,undefined,'Ordinary',
    {sheet,entry:{mode:'Ordinary',raw:41},base:60,ignored:[]},[])
  const saved=JSON.parse(JSON.stringify(paid))
  assert.ok(isPlayState(saved,sheet))
  assert.equal(saved.root.flawEvents?.filter(e=>!e.waitFor).length,0)
  const targeted=structuredClone(paid)
  targeted.root.skillUses![0].declared=[id()]
  assert.equal(isPlayState(targeted,sheet),false)
  assert.throws(()=>resolveTable(targeted.root,uid,'Success'))
  assert.throws(()=>resolveTable(saved.root,uid,'Mixed'))
  for(const ruling of ['Success','Failure'] as const){
    const done=resolveTable(saved.root,uid,ruling)
    assert.equal(done.ap,1)
    assert.deepEqual(done.flawEvents?.map(e=>e.trigger),['5 When Fire '+ruling])
    assert.ok(isPlayState({...paid,root:done},sheet))
    assert.throws(()=>resolveTable(done,uid,'Success'))
  }
})

test('Delayed Boons check On Boon at resolution including zero and schedule only positive Magnitude',()=>{
  const sheet=emptySheet()
  const delayed={...tag('boon.delayed-n-x',{N:'1',X:'Regenerate'}),nestedTag:tag('boon.regenerate')}
  const echo={...skill,tags:[tag('effect.bolster'),delayed]}
  sheet.flaws=[flaw('on-boon')]
  sheet.skills=[echo]
  const play=resolveCorePlay(emptyPlay(),sheet)
  play.root.ap=2
  const target=id(),recipient={key:target,name:'A',sheet:{sheet,play,id:target,name:'A',revision:1,createdAt:'',updatedAt:''}}
  const p=prepareCombatUse(echo,{tags:[],omit:[]},'',60,[target])
  const paid=paySkill(play,p.skill,undefined,'ap','parent',p.combat,undefined,id(),3,'Ordinary',
    {sheet,entry:{mode:'Ordinary',raw:41},base:60,ignored:[]},[target])
  for(const fdos of [-1,0,5]){
    const op=resolveUse(paid.root.skillUses![0],recipient,'self',{target,mode:'apply',fdos,bindings:{}})
    assert.equal(op.apply?.(play).root.flawEvents?.length??0,fdos>=0?1:0)
    assert.equal(op.acknowledge(paid).root.skillUses![0].combat?.scheduled?.length??0,fdos>0?1:0)
  }
})

import {declareRemoval,releaseRemoval} from '../src/library/removal-declaration.ts'
import {bindFortune,skillTargets} from '@mutts/core/library/automatic-play'
import {refreshSheetRules} from '@mutts/core/library/official-rules'
import {tagDisplayName} from '@mutts/core/domain/bound-name'
import {evaluateRoll} from '../src/library/rolls.ts'

test('Delayed Remove at the table restores empty v202 declarations and keeps the payment',()=>{
  const cleanse={...skill,tags:[tag('effect.remove-bane'),tag('restriction.delayed-n',{N:'1'}),tag('range.any')]}
  const sheet={...emptySheet(),skills:[cleanse]}
  const play=resolveCorePlay(emptyPlay(),sheet)
  play.root.ap=2
  const timing={when:'1 turn',deferred:true}
  const removal=declareRemoval(cleanse,[],[],timing,1,[],[])
  const p=prepareCombatUse(cleanse,{tags:[],omit:[]},'',60,[],[],timing,1)
  const uid=id(),paid=paySkill(play,p.skill,undefined,'ap','parent',p.combat,removal,uid,undefined,'Ordinary',
    {sheet,entry:{mode:'Ordinary',raw:41},base:60,ignored:[]},[])
  assert.throws(()=>resolveTable(paid.root,uid,'Success'))
  const pending=releaseRemoval({...paid.root.skillUses![0],declared:[]},'me',[],[],[],[])
  assert.equal(pending.declared,undefined)
  for(const use of [pending,{...pending,declared:[]}]){
    paid.root.skillUses=[use]
    const saved=JSON.parse(JSON.stringify(paid))
    assert.ok(isPlayState(saved,sheet))
    for(const ruling of ['Failure','Success'] as const){
      const done=resolveTable(saved.root,uid,ruling)
      assert.equal(done.ap,1)
      assert.ok(isPlayState({...paid,root:done},sheet))
      assert.throws(()=>resolveTable(done,uid,ruling))
    }
  }
  paid.root.skillUses=[{...pending,declared:[id()]}]
  assert.equal(isPlayState(paid,sheet),false)
  assert.throws(()=>resolveTable(paid.root,uid,'Failure'))
})

test('When follows a renamed Skill ID without renaming the Damage binding',()=>{
  const same={...skill,id:id(),name:'Fire'}
  const choices=whenChoices([same],true)
  const flaws=['Skill','Damage'].map(kind=>{
    const f=flaw('when-x','Fire')
    return {...f,tags:[selectWhen(f.tags[0],'Fire · '+kind,choices)]}
  })
  const sheet={...emptySheet(),skills:[{...same,name:'Flame'}],flaws}
  refreshSheetRules(sheet)
  assert.deepEqual(flaws.map(f=>tagDisplayName(f.tags[0])),['5 When Flame','5 When Fire'])
  assert.deepEqual(itemWarnings(flaws[0],sheet.skills),[])
  assert.equal(tagDisplayName(copyEntries([...sheet.skills,...flaws],id).flaws[0].tags[0]),'5 When Flame')
})

test('Legacy Fortune and Misfortune wait for an unambiguous Skill or Tag binding',()=>{
  const same={...skill,id:id(),name:'Fire',tags:[tag('effect.attack'),slash]}
  const sheet={...emptySheet(),skills:[same,skill]}
  const targets=skillTargets(sheet.skills)
  for(const boon of [true,false]){
    const play=emptyPlay()
    play.root.effects=[{id:id(),name:boon?'Fortune X':'Misfortune X',kind:boon?'Boon':'Bane',active:true,
      variable:'Fire',source:'Spell',current:1,baseline:null,static:false,
      catalog:{...conditionPin,definitionId:boon?'condition.boon.fortune-x':'condition.bane.misfortune-x'}}]
    const state=resolveCorePlay(play,sheet).root
    assert.equal(state.effects[0].needsTarget,true)
    assert.ok(isPlayState({...play,root:state},sheet))
    for(const s of sheet.skills)assert.equal(evaluateRoll({raw:51,mode:'Ordinary'},60,state,s).mode,'Ordinary')
    for(const [chosen,other,target] of [[same,skill,'skill:'+same.id],[skill,same,effectTagTarget(fire)]] as const){
      const fixed=bindFortune(state.effects[0],targets,target)
      const reloaded=resolveCorePlay({...play,root:{...state,effects:[fixed]}},sheet)
      assert.ok(isPlayState(reloaded,sheet))
      assert.equal(evaluateRoll({raw:51,mode:'Ordinary'},60,reloaded.root,chosen).mode,boon?'Advantage':'Disadvantage')
      assert.equal(evaluateRoll({raw:51,mode:'Ordinary'},60,reloaded.root,other).mode,'Ordinary')
      assert.throws(()=>bindFortune(fixed,targets,target))
    }
  }
})

test('Untracked Delayed N X keeps the effect and checks incoming Flaws without applying it early',()=>{
  for(const boon of [true,false]){
    const name=boon?'Regenerate':'Blind',prefix=boon?'boon.':'bane.'
    const delayed={...tag(prefix+'delayed-n-x',{N:'1',X:name}),nestedTag:tag(prefix+name.toLowerCase())}
    const echo={...skill,tags:[tag(boon?'effect.bolster':'effect.attack'),delayed,...(boon?[]:[slash])]}
    const sheet={...emptySheet(),skills:[echo],flaws:[flaw(boon?'on-boon':'on-bane')]}
    const play=resolveCorePlay(emptyPlay(),sheet)
    play.root.ap=2
    const target=id(),recipient={key:target,name:'A',sheet:{sheet,play,id:target,name:'A',revision:1,createdAt:'',updatedAt:''}}
    const p=prepareCombatUse(echo,{tags:[],omit:[]},boon?'':slash.id,60,[target])
    const paid=paySkill(play,p.skill,undefined,'ap','parent',p.combat,undefined,id(),undefined,'Ordinary',
      {sheet,entry:{mode:'Ordinary',raw:41},base:60,ignored:[]},[target])
    const use=paid.root.skillUses![0]
    assert.equal(use.options.length,1)
    assert.equal(use.combat?.delays?.[0].turns,1)
    assert.ok(isPlayState(paid,sheet))
    for(const fdos of [-1,0,5]){
      const op=resolveUse(use,recipient,'self',{target,mode:'apply',fdos,bindings:{}})
      const after=op.apply?.(play)??play
      assert.equal(after.root.flawEvents?.length??0,fdos>=0?1:0)
      assert.equal(after.root.effects.length,play.root.effects.length)
      assert.equal(after.root.damage,boon?0:Math.max(0,fdos))
      const done=op.acknowledge(paid).root.skillUses![0]
      assert.equal(done.combat?.scheduled?.length??0,0)
      assert.equal(JSON.stringify(done).includes('Apply manually after'),fdos>0)
    }
  }
})

test('When X · Universal bindings survive a custom Skill with the same name',async()=>{
  const {whenValue}=await import('@mutts/core/library/flaw-events')
  for (const name of ['Health','Stamina']) {
    const custom:Skill={...skill,id:id(),name}
    const choices=whenChoices([custom],true)
    const original=selectWhen(flaw('when-x',name).tags[0],name,whenChoices([],true))
    assert.equal(whenValue(original,name,choices),name+' · Universal')
    assert.deepEqual(choices.filter(c=>c.label===name).map(c=>c.detail),['Universal','Skill'])
    const selected=selectWhen(original,name+' · Skill',choices)
    assert.equal(selected.whenTarget?.id,custom.id)
    const other:Skill={...custom,id:id()}
    const duplicates:ReturnType<typeof whenChoices>=whenChoices([custom,other],true).filter(c=>c.label===name)
    assert.deepEqual(duplicates.map(c=>c.detail),['Universal','Skill 1','Skill 2'])
    assert.equal(selectWhen(original,name+' · Skill 2',duplicates).whenTarget?.id,other.id)
    for (const [suffix,outcome] of [['',undefined],['-success','success'],['-failure','failure']] as const) {
      const testRoll=(skillId:string,t:typeof selected)=>matchesUse('flaw.n-when-x'+suffix,name,{skillName:name,skillId},outcome,t.whenTarget)
      assert.ok(testRoll(name.toLowerCase(),original))
      assert.ok(!testRoll(custom.id,original))
      assert.ok(testRoll(custom.id,selected))
      assert.ok(!testRoll(name.toLowerCase(),selected))
    }
  }
})
