import assert from 'node:assert/strict'
import {test} from 'node:test'
import {tagSnapshot} from '@mutts/core/library/reference'
import {effectDisplayName} from '@mutts/core/domain/bound-name'
import {isEffectActive} from '@mutts/core/library/skill-totals'
import {newActor,newItem,exportActor,actorSource,readItem,reference,catalog} from '../src/exchange.ts'
import {sameCondition} from '../src/magnitude.ts'
import {livePlay,conditionBinding,portableSources} from '../src/conditions.js'
import {rollProfile} from '../src/chat-card.js'

function tag(id,variables={}){
  const def=reference.tags.find(t=>t.id===id)
  return {id:globalThis.crypto.randomUUID(),label:def.label,category:def.category,creditConfirmed:true,
    variables:Object.entries(variables).map(([name,value])=>({name,value:String(value)})),
    reference:{packId:reference.manifest.id,contentVersion:reference.manifest.contentVersion,rulesRevision:reference.manifest.rulesRevision,
      definitionId:id,snapshot:tagSnapshot(def,'MUTTS')}}
}
function setup(){
  const record=exportActor(newActor('character','Scout')).characters[0]
  const add=(name,...rules)=>{
    const item=readItem(newItem('skill',name,'Passive')).entry
    Object.assign(item,{buildPoints:90,gmApprovedNegativeCost:true,tags:[tag('boon.z-boon',{Z:name}),...rules]})
    record.sheet.skills.push(item)
  }
  const current=()=>livePlay(record,state=>({defeat:state.defeatThreshold??100}),()=>false).root.effects
  return {record,add,current}
}
test('Banes & Boons, If X and If Not X use kind and bound name, including older Static sources',()=>{
  const {record,add,current}=setup()
  const z={name:'Z',kind:'Boon',variable:'Focus',id:'first',active:true,current:2,source:'A',static:false,baseline:null,
    catalog:{packId:catalog.id,contentVersion:catalog.contentVersion,rulesRevision:catalog.rulesRevision,definitionId:'condition.boon.z'}}
  record.play.root.effects=[z]
  const bound=tag('restriction.if-x');bound.nestedTag=tag('boon.z-boon',{Z:'Focus'})
  add('Signal',bound)
  assert.deepEqual(conditionBinding(bound),{name:'Focus',kind:'Boon'})
  assert.equal(effectDisplayName(z),'Focus')
  assert.ok(sameCondition(z,{...z,catalog:undefined,name:'Focus',variable:undefined}))
  assert.equal(sameCondition(z,{...z,kind:'Bane'}),false)
  assert.equal(isEffectActive(current().find(e=>e.name==='Signal')),true)
  z.active=false
  assert.equal(isEffectActive(current().find(e=>e.name==='Signal')),false)
})
test('Restriction Tags use inclusive wound boundaries, saved threshold and explicit Defeated state',()=>{
  const {add,current,record}=setup()
  add('High',tag('restriction.over-n-10-wounded',{N:5}),tag('restriction.if-not-defeated'))
  add('Low',tag('restriction.under-n-10-wounded',{N:5}))
  Object.assign(record.play.root,{damage:10,defeatThreshold:20})
  const names=()=>current().filter(isEffectActive).map(e=>e.name)
  assert.deepEqual(names(),['High','Low'])
  record.play.root.damage=11
  assert.deepEqual(names(),['High'])
  record.play.root.defeated=true
  assert.deepEqual(names(),[])
})
test('Self-dependent and ambiguous Passive prerequisites remain confirmable without changing portable source state',()=>{
  const {add,current,record}=setup()
  add('Loop',tag('restriction.if-x',{X:'Loop'}))
  const loop=current()[0]
  assert.equal(loop.eligibility,'table')
  assert.equal(isEffectActive(loop),false)
  record.play.root.effects=[{...loop,conditionConfirmed:true}]
  assert.ok(isEffectActive(current()[0]))
  record.play.root.effects=[]
  add('Signal',tag('restriction.if-x',{X:'Focus'}))
  const source={name:'Focus',source:'manual',current:3,static:false,baseline:null,active:true}
  record.play.root.effects=[{...source,kind:'Bane',id:'a'},{...source,kind:'Boon',id:'b'}]
  assert.equal(current().find(e=>e.name==='Signal').eligibility,'table')
  assert.deepEqual(portableSources(current()).filter(e=>!e.automatic),record.play.root.effects)
})
test('Skill Roll snapshots retain defined Z names and separate each Restriction cost from recipient effects',()=>{
  const record=setup().record
  const tags=[tag('bane.z-bane',{Z:'Rift'}),tag('boon.z-boon',{Z:'Rift'}),tag('restriction.use-n-x',{X:'Focus',N:3}),
    tag('restriction.draining-n',{N:2}),tag('restriction.exhausting-n',{N:4}),tag('restriction.charges',{N:2}),tag('reward.uses',{N:6})]
  const roll=rollProfile({id:'a',name:'Pulse',function:'Action',tags},record.play.root)
  assert.deepEqual(roll.effects.map(e=>[e.action,e.variable]),[['condition.bane.z','Rift'],['condition.boon.z','Rift']])
  assert.deepEqual(roll.costs.map(c=>[c.kind,c.amount]),[['boon',3],['damage',2],['ap',4],['counter',1],['counter',1]])
})
test('Flaw If Not X and Inactivate X inspect active sources on this recipient',()=>{
  const {record,add,current}=setup()
  add('Focus')
  const flaw=readItem(newItem('flaw','Exposed')).entry
  Object.assign(flaw,{magnitude:4,flawPoints:25,bane:tag('bane.z-bane',{Z:'Exposed'}),tags:[tag('flaw.if-not-x',{X:'Focus Boon'})]})
  record.sheet.flaws.push(flaw)
  const check=()=>Object.fromEntries(current().map(e=>[effectDisplayName(e),isEffectActive(e)]))
  assert.equal(check().Exposed,false)
  const block={id:'suppress',name:'Inactivate X',variable:'Focus',kind:'Bane',active:true,static:false,baseline:null,current:1,source:'Flaw',
    catalog:{packId:catalog.id,contentVersion:catalog.contentVersion,rulesRevision:catalog.rulesRevision,definitionId:'condition.bane.inactivate-x'}}
  record.play.root.effects=[block]
  assert.equal(check().Focus,false)
  assert.equal(check().Exposed,true)
  block.active=false
  assert.equal(check().Focus,true)
  assert.equal(check().Exposed,false)
})
test('A native named Z Active Effect round-trips its binding and preserves a native rename',async()=>{
  const {effectSource,readEffects}=await import('../src/exchange.ts')
  const e={id:'mark',kind:'Bane',name:'Z',variable:'Exposed',source:'Pulse',active:true,current:4,static:false,baseline:null,
    catalog:{packId:catalog.id,contentVersion:catalog.contentVersion,rulesRevision:catalog.rulesRevision,definitionId:'condition.bane.z'}}
  const native=effectSource(e)
  assert.equal(native.name,'Exposed')
  assert.deepEqual(readEffects([],[native]),[e])
  assert.equal(readEffects([],[{...native,name:'Breached'}])[0].variable,'Breached')
})
test('R18 disallows a Flaw only when its own Health penalty invalidates the wound threshold',()=>{
  const {record}=setup()
  const flaw=readItem(newItem('flaw','Shaken')).entry
  Object.assign(flaw,{magnitude:5,bane:tag('flaw-bane.hinder-x',{X:'Health'}),tags:[tag('flaw.under-n-10-wounded',{N:5})]})
  record.sheet.flaws.push(flaw)
  const resolve=()=>livePlay(record,state=>({defeat:state.effects.length?80:100}),()=>true).root.effects[0]
  record.play.root.damage=45
  assert.equal(resolve().eligibility,'inactive')
  record.play.root.damage=40
  assert.ok(isEffectActive(resolve()))
})

test('Control, Compel, Delayed N X and Cumulative X carry their actual condition into resolution',()=>{
  const profile=rollProfile({id:'skill',function:'Action',tags:[tag('bane.control'),tag('bane.compel'),
    {...tag('bane.delayed-n-x',{N:2}),nestedTag:tag('bane.recurring-x',{X:'Fire'})},
    {...tag('boon.cumulative-x'),nestedTag:tag('boon.z-boon',{Z:'Resolve'})},tag('unique.n-free',{N:2})]}, {improvement:[]})
  assert.deepEqual(profile.effects.map(e=>e.action),['condition.bane.controlled-by-x','condition.bane.compel-x','condition.bane.recurring-x','condition.boon.z'])
  assert.equal(profile.effects[0].controller,true)
  assert.equal(profile.effects[2].delay,2)
  assert.equal(profile.effects[2].variable,'Fire')
  assert.equal(profile.effects[3].cumulative,true)
  assert.equal(profile.effects[3].variable,'Resolve')
  assert.match(profile.costs[0].counter,/^auto:skill\/.+$/)
})

test('N Free above ten preserves a spent counter in a portable character and on refresh',()=>{
  const {record}=setup()
  const skill=readItem(newItem('skill','Dash','Action')).entry
  skill.tags=[tag('unique.n-free',{N:12})]
  record.sheet.skills.push(skill)
  record.play=livePlay(record,()=>({defeat:100}),()=>false)
  const tracker=record.play.root.trackers.find(t=>t.skillId===skill.id)
  assert.equal(tracker.resetTo,12)
  tracker.count=5
  const restored=exportActor(actorSource(record)).characters[0]
  assert.equal(livePlay(restored,()=>({defeat:100}),()=>false).root.trackers[0].count,5)
})

test('Banes · Disable X suppresses a Passive by identity until it ends',async()=>{
  const {record,add,current}=setup()
  add('Luck')
  const skill=record.sheet.skills[0]
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const disable={id:globalThis.crypto.randomUUID(),kind:'Bane',name:'Disable X',variable:'Luck',target:'skill:'+skill.id,active:true,
    current:3,source:'Hex',static:false,baseline:null,catalog:{...conditionPin,definitionId:'condition.bane.disable-x'}}
  const active=()=>current().some(e=>e.automatic&&isEffectActive(e))
  assert.ok(active())
  record.play.root.effects=[disable]
  assert.ok(!active())
  disable.current=0
  assert.ok(active())
})

function combatDoc(t,record){
  const {game,foundry}=globalThis
  t.after(()=>Object.assign(globalThis,{game,foundry}))
  globalThis.game={combats:[],actors:[],messages:new Map()}
  const flags={cardReceipts:{},appliedCards:{}}
  const actor={...actorSource(record),documentName:'Actor',uuid:'Actor.P',id:'P',isOwner:true,getFlag:(_,k)=>flags[k]}
  actor.effects=actor.effects.map((e,i)=>({...e,id:'fx'+i}))
  actor.items=actor.items.map(s=>({...s,id:'a',actor,parent:actor,uuid:'Actor.P.Item.a',documentName:'Item',isOwner:true,getFlag(){}}))
  return {actor,flags}
}

test('A frozen Boon completes its own paid or scheduled receipt once and never starts Regenerate',async t=>{
  const {conditionProjection,applyCondition}=await import('../src/play.js')
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const {record}=setup()
  const blocker=()=>({id:globalThis.crypto.randomUUID(),kind:'Bane',name:'Inactivate X',variable:'Regenerate',active:true,
    current:4,source:'Hex',static:false,baseline:null,catalog:{...conditionPin,definitionId:'condition.bane.inactivate-x'}})
  record.play.root.effects=[blocker(),blocker()]
  const {actor,flags}=combatDoc(t,record)
  const data={definitionId:'condition.boon.regenerate',magnitude:5,source:'Gift',fixed:false}
  const updates=[]
  globalThis.foundry={utils:{randomID:()=>globalThis.crypto.randomUUID()},documents:{modifyBatch(ops){
    assert.equal(ops.length,2)
    assert.ok(ops[0].data.every(e=>e.flags.mutts.receiptGuard))
    const [update]=ops[1].updates
    updates.push(update)
    for(const [key,value] of Object.entries(update)){
      const [,,group,id]=key.split('.')
      if(flags[group])flags[group][id]=value
    }
  }}}
  assert.throws(()=>conditionProjection(actor,data),/frozen/)
  await applyCondition(actor,data,'immediate',undefined,()=>({effectOutcome:'success',incomingFlaws:['incoming']}))
  assert.equal(flags.cardReceipts.immediate.effectOutcome,'success')
  assert.deepEqual(flags.cardReceipts.immediate.incomingFlaws,[])
  assert.ok(!flags.cardReceipts.immediate.task)
  assert.ok(!('system.portable' in updates[0]))
  await assert.rejects(applyCondition(actor,data,'immediate'),/Already applied/)
  actor.effects.pop()
  await applyCondition(actor,{...data,schedule:'due'},'later')
  assert.match(flags.cardReceipts.later.details,/Prevented by Inactivate Regenerate/)
  assert.equal(updates[1]['flags.mutts.delayedEffects.-=due'],null)
  assert.equal(flags.appliedCards.later,'Prevented')
  assert.ok(!flags.cardReceipts.later.task)
  actor.effects.pop()
  assert.equal(conditionProjection(actor,data,true).preview.after,5)
})

test('A permanent Disable cannot hide a temporary reduction at End of Turn',async t=>{
  const {prepareEffectTask,disableReductions}=await import('../src/effect-actions.js')
  const {resolveCorePlay}=await import('@mutts/core/library/official-play')
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const {record}=setup()
  const jab=readItem(newItem('skill','Jab','Action')).entry
  record.sheet.skills=[jab]
  record.sheet.flaws=[{id:globalThis.crypto.randomUUID(),name:'Vow',description:'',flawPoints:null,magnitude:5,bane:tag('flaw-bane.disable-x',{X:'Jab'}),tags:[tag('flaw.permanent')]}]
  record.play.root.effects=[{id:globalThis.crypto.randomUUID(),kind:'Bane',name:'Disable X',variable:'Jab',target:'skill:'+jab.id,active:true,
    current:3,source:'Hex',static:false,baseline:null,catalog:{...conditionPin,definitionId:'condition.bane.disable-x'}}]
  record.play=resolveCorePlay(record.play,record.sheet)
  const {actor}=combatDoc(t,record)
  const [change]=disableReductions(actor)
  assert.deepEqual([change.value,change.next],[6,6])
  assert.deepEqual(change.reduced.map(e=>e.source),['Hex'])
  const {operations}=prepareEffectTask(actor,{kind:'turn-end'})
  assert.equal(JSON.parse(operations[0].updates[0]['flags.mutts.condition']).current,2)
})

test('Independent Disable reductions select a legal pool again at commit',async t=>{
  const {prepareEffectTask}=await import('../src/effect-actions.js')
  const {effectIdentity}=await import('../src/effect-rules.js')
  const {resolveCorePlay}=await import('@mutts/core/library/official-play')
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const {entityPlay}=await import('@mutts/core/domain/play')
  const {emptyIndependentBuild}=await import('@mutts/core/domain/sheet')
  const {record}=setup()
  const jab=readItem(newItem('skill','Jab','Action')).entry
  const wing={id:globalThis.crypto.randomUUID(),name:'Ashwing',description:'',function:'Independent',total:50,buildPoints:null,
    entity:{...emptyIndependentBuild(),skills:[jab]},tags:[tag('independent.autonomous-n',{N:2})]}
  record.sheet.skills=[wing]
  record.play=resolveCorePlay(record.play,record.sheet)
  record.play.root.ap=5
  const state=entityPlay(record.play,wing.id)
  const bane={id:globalThis.crypto.randomUUID(),kind:'Bane',name:'Disable X',variable:'Jab',target:'skill:'+jab.id,active:true,
    current:3,source:'Hex',static:false,baseline:null,catalog:{...conditionPin,definitionId:'condition.bane.disable-x'}}
  state.effects=[bane]
  state.ap=0
  const spend=pool=>prepareEffectTask(combatDoc(t,record).actor.items[0],{kind:'spend-disable',group:effectIdentity(bane),pool})
  const parent=spend().operations.find(op=>op.documentName==='Actor')
  assert.equal(JSON.parse(parent.updates[0]['system.portable']).play.root.ap,4)
  assert.equal(spend('own'),null)
  state.ap=2
  assert.equal(spend(),null)
  assert.ok(spend('own'))
  assert.ok(spend('parent'))
  wing.tags.push(tag('independent.self-directed'))
  assert.equal(spend('parent'),null)
  assert.ok(spend())
})
