import assert from 'node:assert/strict'
import test from 'node:test'
import {emptySheet, emptyIndependentBuild, type Flaw, type IndependentSkill} from '@mutts/core/domain/sheet'
import {emptyPlay, type EntityPlay} from '@mutts/core/domain/play'
import {coreReference} from '@mutts/core/library/official-rules'
import {resolveCorePlay} from '@mutts/core/library/official-play'
import {earnedFlawBP} from '@mutts/core/library/build-profile'
import {flawWarnings} from '@mutts/core/library/build-warnings'
import {flawCost} from '@mutts/core/library/build-cost'
import {createBackup,parseBackup} from '@mutts/core/domain/backup'
import {copyEntries,itemWarnings} from '@mutts/core/library/item-exchange'
import {summonFlawChanges,summonIncrease} from '@mutts/core/library/play-flaws'
import {withSummons} from '@mutts/core/library/summon-flaws'
import {newDuplicateTag} from '../src/app/build-tag-duplicates.ts'
import {freshFlawNotices,settleRollFlaws,useFlaws} from '../src/library/flaw-events.ts'
import {example,tag} from './activation-fixture.ts'

const id=()=>crypto.randomUUID()
function prisms(): IndependentSkill[] {
  return [1,2].map(i=>({id:id(),name:'Prism '+i,description:'',function:'Independent',total:20,buildPoints:null,
    tags:[tag('independent.summon')],entity:emptyIndependentBuild()}))
}
function debt(...tags:Flaw['tags']): Flaw {
  return {name:'Debt',id:id(),description:'',flawPoints:null,magnitude:0,tags,bane:tag('flaw-bane.hinder-initiative')}
}

// SRD · Independent Skills, Flaw Tags and Flaw Points
test('Only the owner earns inheritance BP, once for two or more Independents',()=>{
  for(const only of [false,true]){
    const sheet=emptySheet(),skills=sheet.skills=prisms()
    const f=debt(tag(only?'flaw.inherited-only':'flaw.inherited'))
    const fp=f.flawPoints=only?40:50
    sheet.flaws=[f]
    for (const count of [0,1,2]){
      const roster=skills.slice(0,count)
      assert.equal(earnedFlawBP([f],200,roster),count===2?fp:0)
      assert.equal(flawWarnings(coreReference,f,roster).some(w=>w.includes('At least two')),count<2)
    }
    assert.ok(itemWarnings(f,skills,true).some(w=>w.includes('directly')))
    const play=resolveCorePlay(emptyPlay(),sheet)
    assert.equal(play.root.effects.length,only?0:1)
    play.independent[0].state.effects[0].current=2
    const saved=resolveCorePlay(play,sheet)
    assert.deepEqual(saved.independent.map(s=>s.state.effects[0].current),[2,5])
  }
})

test('Invalid purchases never award BP, including a saved fallback value',()=>{
  const skills=prisms(),f=debt(tag('flaw.n-per-summon',{N:'5'}))
  f.magnitude=10
  for(const fp of [10,55,56,60]){
    f.flawPoints=fp
    const valid=fp===55||fp===60
    assert.equal(!flawCost(coreReference,f).invalidAllocation,valid)
    assert.equal(earnedFlawBP([f],400,skills),valid?fp:0)
  }
  const manual=debt()
  manual.bane=null
  manual.flawPoints=50
  assert.equal(earnedFlawBP([manual],400,skills),50)
})

test('Duplicate typed and bound Summons do not stack, even after import',()=>{
  const sheet=emptySheet(),skills=sheet.skills=prisms()
  for(const which of ['while-summon-x','when-summon-x','per-summon']){
    const name='flaw.n-'+which
    const f=debt(...['5','10'].map((N,i)=>tag(name,{N,...(which.endsWith('-x')&&{X:i?'prism 1':'Prism 1'})})))
    if(which.endsWith('-x'))f.tags[0].whenTarget={kind:'Skill',id:skills[0].id}
    sheet.flaws=[f]
    assert.ok(newDuplicateTag([f],[],skills))
    const p=resolveCorePlay(withSummons(emptyPlay(),sheet,{[skills[0].id]:2}),sheet)
    const state=useFlaws(sheet,p.root,undefined,skills[0],'summon')
    assert.equal(state.effects[0].baseline,0)
    assert.equal(state.flawEvents?.length??0,0)
    assert.equal(f.tags.length,2)
  }
})

test('Summon preview combines temporary and accumulated amounts and respects redeploy',()=>{
  const sheet=emptySheet(),skills=sheet.skills=prisms()
  const f=debt(tag('flaw.n-while-summon-x',{X:'Prism 1',N:'5'}),tag('flaw.n-when-summon-x',{X:'Prism 1',N:'7'}))
  sheet.flaws=[f]
  let p=resolveCorePlay(emptyPlay(),sheet)
  assert.deepEqual(summonFlawChanges(sheet,p.root,skills[0]),[{id:f.id,name:'Debt',before:0,after:12}])
  assert.deepEqual(summonFlawChanges(sheet,p.root,skills[1]),[])
  p.root=useFlaws(sheet,p.root,undefined,skills[0],'summon')
  p=resolveCorePlay(withSummons(p,sheet,{[skills[0].id]:2}),sheet)
  assert.deepEqual(summonFlawChanges(sheet,p.root,skills[0]),[{id:f.id,name:'Debt',before:12,after:19}])
  assert.equal(p.root.flawEvents?.length,1)
})

// A Skill use and its final Success or Failure are distinct occurrences.
test('Conditional When X uses the roll state, final outcomes use the resolution state once',()=>{
  for(const initial of [0,2])for(const result of ['success','failure','mixed']){
    const sheet=emptySheet()
    sheet.flaws=[debt(tag('flaw.if-wounded'),tag('flaw.n-when-x',{X:'Health',N:'5'}),
      tag('flaw.n-when-success',{N:'10'}),tag('flaw.n-when-x-failure',{X:'Health',N:'15'}))]
    let p=emptyPlay()
    p.root.damage=initial
    p=resolveCorePlay(p,sheet)
    const use=id()
    p.root=useFlaws(sheet,p.root,undefined,'Health','success',use)
    assert.equal(p.root.effects[0].current,initial?5:0)
    p.root.damage=initial?0:2
    p.root=settleRollFlaws(p.root,use,result)
    p=resolveCorePlay(p,sheet)
    const expected=initial?5:result==='mixed'?0:result==='success'?10:15
    assert.equal(p.root.effects[0].current,expected)
    p.root.damage=initial
    assert.equal(resolveCorePlay(structuredClone(p),sheet).root.effects[0].current,expected)
  }
})

test('Flaw notices follow committed receipts per recipient without replay on join or reload',()=>{
  for(const specific of [false,true]){
    const actor=example(),sheet=actor.sheet,skills=sheet.skills=prisms()
    sheet.flaws=[debt(specific?tag('flaw.n-when-summon-x',{N:'7',X:'Prism 1'}):tag('flaw.n-when-summon',{N:'7'})),
      {...debt(tag('flaw.inherited-only'),tag('flaw.n-when-x',{X:'Health',N:'5'})),name:'Echo'}]
    actor.play=resolveCorePlay(emptyPlay(),sheet)
    const after=structuredClone(actor)
    after.play.root=useFlaws(sheet,after.play.root,undefined,skills[0],'summon')
    const child=after.play.independent[1]
    child.state=useFlaws(sheet,child.state,child.id,'Health','success')
    assert.deepEqual(freshFlawNotices([actor],[after]),['Mara · Debt · Accumulated +7','Mara · Prism 2 · Echo · 0 → 5'])
    assert.deepEqual(freshFlawNotices([], [after]),[])
    assert.deepEqual(freshFlawNotices([after], [structuredClone(after)]),[])
    const pending=structuredClone(after)
    delete pending.play.root.flawEvents![0].receipt
    assert.deepEqual(freshFlawNotices([pending],[after],false),['Debt · Accumulated +7'])
    assert.deepEqual(freshFlawNotices([actor],[pending],false),['Prism 2 · Echo · 0 → 5'])
  }
})

// Independent Skills and Flaw Tags · When X follows its selected Skill through an import.
test('Copying an Independent preserves local and shared When X bindings across scopes',()=>{
  for(const rule of ['unique.shared','unique.shared-only']){
    const [glass]=prisms()
    const action=(name:string)=>({name,id:id(),function:'Action' as const,total:55,description:'',buildPoints:null,tags:[tag('effect.attack')]})
    const shared={...action('Light'),tags:[tag(rule)]},local=action('Pulse')
    const when=(skill:typeof local)=>debt({...tag('flaw.n-when-x',{N:'6',X:skill.name}),whenTarget:{kind:'Skill',id:skill.id}})
    glass.entity!.skills=[local]
    glass.entity!.flaws=[when(shared),when(local)]
    assert.ok(itemWarnings(glass,[glass]).some(w=>w.includes('missing Skill')))
    assert.ok(itemWarnings(glass,[glass,{...shared,tags:[]}]).some(w=>w.includes('missing Skill')))
    assert.deepEqual(itemWarnings(glass,[glass,shared]).filter(w=>w.includes('missing Skill')),[])
    const [alone]=copyEntries([glass],id).skills
    assert.ok(alone.function==='Independent')
    assert.equal(alone.entity?.flaws[0].tags[0].whenTarget?.id,shared.id)
    const [copy,light]=copyEntries([glass,shared],id).skills
    assert.ok(copy.function==='Independent' && copy.entity)
    const child=copy.entity
    assert.notEqual(light.id,shared.id)
    assert.notEqual(child.skills[0].id,local.id)
    assert.deepEqual(child.flaws.map(f=>f.tags[0].whenTarget?.id),[light.id,child.skills[0].id])
    assert.equal(glass.entity!.flaws[0].tags[0].whenTarget?.id,shared.id)
    for(const originals of [[],[glass,shared]]){
      const sheet=emptySheet()
      sheet.skills=[...originals,copy,light]
      const state:EntityPlay=resolveCorePlay(emptyPlay(),sheet).independent.find(s=>s.id===copy.id)!.state
      const events:EntityPlay['flawEvents']=useFlaws(sheet,state,copy.id,light,'success').flawEvents
      assert.deepEqual(events?.map(e=>e.tag),[child.flaws[0].tags[0].id])
    }
  }
})

test('Summon receipts retain their rule after Tag edits, deletion and a backup round trip',()=>{
  for(const rule of ['flaw.n-when-summon','flaw.n-when-summon-x']){
    const actor=example(),sheet=actor.sheet,skills=sheet.skills=prisms()
    const trigger=tag(rule,{N:'7',...(rule.endsWith('-x')&&{X:skills[0].name})})
    sheet.flaws=[debt(trigger)]
    actor.play=resolveCorePlay(emptyPlay(),sheet)
    actor.play.root=useFlaws(sheet,actor.play.root,undefined,skills[0],'summon')
    const event=actor.play.root.flawEvents![0]
    sheet.flaws[0].tags=[{...tag('flaw.n-when-x',{N:'7',X:'Health'}),id:trigger.id}]
    assert.equal(summonIncrease(event,sheet),'Accumulated +7')
    sheet.flaws[0].tags=[]
    const [saved]=parseBackup(JSON.stringify(createBackup([actor]))).characters
    assert.equal(summonIncrease(saved.play.root.flawEvents![0],saved.sheet),'Accumulated +7')
    const legacy={...event,signature:undefined}
    assert.equal(summonIncrease(legacy,sheet),'Accumulated +7')
    assert.equal(summonIncrease({...legacy,source:'Summon Prism 1',trigger:'7 When Summon Prism 1'},sheet),undefined)
  }
})
