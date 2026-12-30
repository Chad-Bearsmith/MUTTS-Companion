import {buildChoices,buildSelection,selectionLeaves} from '@mutts/core/library/library-selection'
import {editorRecord,entryRecord} from '../src/domain/saved-entries.ts'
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
import {copyEntries,itemFile,itemWarnings} from '@mutts/core/library/item-exchange'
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

test('Full backups preserve omitted sibling IDs and isolate pairs from sheets sharing IDs',()=>{
  const person=example(), [glass]=prisms()
  const light={name:'Only Light',id:id(),function:'Action' as const,total:55,buildPoints:null,description:'',tags:[tag('unique.shared-only')]}
  glass.entity!.flaws=[debt({...tag('flaw.n-when-x',{X:light.name,N:'6'}),whenTarget:{kind:'Skill',id:light.id}})]
  person.sheet.skills=[glass,light]
  const backup=createBackup([person,{...person,id:id(),name:'Copy'}])
  const leaves=selectionLeaves(buildChoices(JSON.stringify(backup),false,id).nodes)
  const pick=(rows:typeof leaves)=>buildSelection(leaves,new Set(rows.map(r=>r.id)),[light])
  const singles=pick(leaves.filter(r=>r.name===glass.name))
  assert.equal(singles.entries.length,2)
  for(const entry of singles.entries)assert.deepEqual(itemWarnings(entry,singles.available).filter(w=>w.includes('missing Skill')),[])
  for(const skill of copyEntries(singles.entries,id).skills){
    assert.ok(skill.function==='Independent')
    assert.equal(skill.entity!.flaws[0].tags[0].whenTarget?.id,light.id)
  }
  const all=copyEntries(pick(leaves).entries,id).skills
  const links=all.flatMap(s=>s.function==='Independent'?[s.entity!.flaws[0].tags[0].whenTarget?.id]:[])
  assert.equal(new Set(links).size,2)
  assert.deepEqual(links,all.filter(s=>s.name===light.name).map(s=>s.id))
  assert.ok(!links.includes(light.id))
})

test('Standalone and repeat imports use the selected Summon or the original when omitted',()=>{
  const [prism]=prisms()
  const flaw=debt(...['when','while'].map(kind=>({...tag('flaw.n-'+kind+'-summon-x',{X:prism.name,N:'5'}),
    whenTarget:{kind:'Skill' as const,id:prism.id}})))
  const saved=entryRecord({entry:flaw}),renamed={...prism,name:'Bright Prism'}
  const editor=editorRecord(saved,[saved,entryRecord({entry:renamed})])
  assert.ok(editor.sheet)
  assert.equal(editor.sheet.skills.length,0)
  const x=(f:Flaw)=>f.tags.map(t=>t.variables.find(v=>v.name==='X')?.value)
  assert.deepEqual(x(editor.sheet.flaws[0]),[renamed.name,renamed.name])
  assert.deepEqual(x(flaw),[prism.name,prism.name])
  for(const file of [itemFile([prism,flaw]),createBackup([],undefined,[],[],[{entry:prism},{entry:flaw}])]){
    const leaves=selectionLeaves(buildChoices(JSON.stringify(file),false,id).nodes)
    for(const both of [true,false,true]){
      const ids=new Set(leaves.filter(r=>both || r.name===flaw.name).map(r=>r.id))
      const {entries,available}=buildSelection(leaves,ids,[prism,flaw])
      const incoming=entries.find(e=>e.name===flaw.name)!
      assert.ok(!itemWarnings(incoming,available).some(w=>w.includes('missing or ambiguous')))
      if(!both)assert.ok(itemWarnings(incoming,[]).some(w=>w.includes('missing or ambiguous')))
      const copy=copyEntries(entries,id)
      const expected=both?copy.skills[0].id:prism.id
      assert.equal(expected!==prism.id,both)
      assert.deepEqual(copy.flaws[0].tags.map(t=>t.whenTarget?.id),[expected,expected])
    }
  }
})

test('Direct Independent Flaws check local and shared choices at use and before queuing outcomes',()=>{
  for(const scope of ['local','private','shared','explicit','duplicate'])for(const suffix of ['','-success','-failure']){
    const sheet=emptySheet(),[glass]=prisms()
    const light={name:'Light',id:id(),function:'Action' as const,total:55,description:'',buildPoints:null,tags:[tag('effect.attack'),tag('damage.fire')]}
    const fire={...light,name:scope==='duplicate'?'Light':'Fire',id:id(),tags:scope==='shared'?[tag('unique.shared-only')]:[]}
    sheet.skills=[glass]
    glass.entity!.skills=[light]
    if(scope==='private'||scope==='shared')sheet.skills.push(fire)
    else glass.entity!.skills.push(fire)
    const trigger=tag('flaw.n-when-x'+suffix,{N:'6',X:fire.name})
    if(scope==='explicit')trigger.whenTarget={kind:'Damage'}
    glass.entity!.flaws=[debt(trigger)]
    const use=id(),state=resolveCorePlay(emptyPlay(),sheet).independent[0].state
    const rolled=useFlaws(sheet,state,glass.id,light,'success',use)
    const expected=scope==='explicit'||scope==='private'?1:0
    assert.equal(rolled.flawEvents?.length??0,expected,scope+suffix)
    const settled=settleRollFlaws(rolled,use,suffix==='-failure'?'failure':'success')
    assert.equal(settled.flawEvents?.length??0,expected)
  }
})
