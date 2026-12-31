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
  const {effectReview}=await import('../src/flaw-events.js')
  const {resolveCorePlay}=await import('@mutts/core/library/official-play')
  record.sheet.flaws=[{id:globalThis.crypto.randomUUID(),name:'Price',description:'',flawPoints:null,magnitude:5,
    bane:tag('flaw-bane.hinder-x',{X:'Health'}),tags:[tag('flaw.n-on-boon',{N:5}),tag('flaw.n-on-x',{N:5,X:'Regenerate'})]}]
  record.play=resolveCorePlay(record.play,record.sheet)
  record.play.root.effects.push(blocker(),blocker())
  const {actor,flags}=combatDoc(t,record)
  const data={definitionId:'condition.boon.regenerate',magnitude:5,source:'Gift',fixed:false}
  const updates=[]
  globalThis.foundry={data:{operators:{ForcedDeletion}},utils:{randomID:()=>globalThis.crypto.randomUUID()},documents:{modifyBatch(ops){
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
  // [N On Boon] and [N On X] follow successful resolution even when
  // Inactivate prevents application. A failed effect triggers neither.
  const review=(effect,outcome)=>effectReview(actor,{action:data.definitionId,...effect},outcome,'Gift')
  assert.deepEqual(review({conditionName:'Regenerate'},'Failed').incomingFlaws,[])
  await applyCondition(actor,data,'immediate',undefined,review)
  assert.equal(flags.cardReceipts.immediate.effectOutcome,'success')
  assert.equal(flags.cardReceipts.immediate.incomingFlaws.length,2)
  assert.ok(!flags.cardReceipts.immediate.task)
  assert.ok(!('system.portable' in updates[0]))
  await assert.rejects(applyCondition(actor,data,'immediate'),/Already applied/)
  actor.effects.pop()
  await applyCondition(actor,{...data,schedule:'due'},'later')
  assert.match(flags.cardReceipts.later.details,/Prevented by Inactivate Regenerate/)
  assert.ok(updates[1]['flags.mutts.delayedEffects.due'] instanceof ForcedDeletion)
  assert.equal(flags.appliedCards.later,'Prevented')
  assert.ok(!flags.cardReceipts.later.task)
  assert.ok(!flags.cardReceipts.later.incomingFlaws)
  actor.effects.pop()
  assert.equal(conditionProjection(actor,data,true).preview.after,5)
})

test('Reaction Skills · Defeated blocks manual Innate rolls and allows Automatic Innate',async t=>{
  const {skillRestriction}=await import('@mutts/core/library/passive-conditions')
  const {eventOffer}=await import('../src/reaction-events.js')
  const {currentScope}=await import('../src/play.js')
  const {record}=setup()
  record.play.root.defeated=true
  record.play.root.ap=0
  const {actor}=combatDoc(t,record)
  const scope=currentScope(actor)
  const event={source:actor.uuid,recipients:[actor.uuid]}
  const message={id:'m',flags:{mutts:{movement:{}}}}
  for(const automatic of [false,true])for(const innate of [false,true]){
    const entry={...readItem(newItem('skill','Step','Reaction')).entry,tags:[
      tag('trigger.on-move'),tag('effect.move'),tag('range.self-only'),
      ...(automatic?[tag('restriction.automatic')]:[]),...(innate?[tag('unique.innate')]:[]),
    ]}
    assert.equal(!skillRestriction(entry,scope.state,reference),automatic&&innate)
    assert.equal(!!eventOffer(message,event,actor,entry,scope,false),automatic&&innate)
  }
})

test('Defeat blocks new free rolls, including subordinate Reactions unless Autonomous or Automatic Innate',async t=>{
  const {emptyIndependentBuild}=await import('@mutts/core/domain/sheet')
  const {emptyEntityPlay}=await import('@mutts/core/domain/play')
  const {resolveCorePlay}=await import('@mutts/core/library/official-play')
  const {currentScope,defeatIssue}=await import('../src/play.js')
  const {eventOffer}=await import('../src/reaction-events.js')
  const {record}=setup()
  record.play.root.defeated=true
  record.play.root.ap=0
  const owner={...readItem(newItem('skill','Familiar','Independent')).entry,
    total:60,entity:emptyIndependentBuild(),tags:[]}
  record.sheet.skills=[owner]
  record.play.independent=[{id:owner.id,state:emptyEntityPlay(null)}]
  record.play=resolveCorePlay(record.play,record.sheet)
  const {actor}=combatDoc(t,record)
  const root=currentScope(actor)
  assert.match(defeatIssue(root,undefined,true),/Stamina/)
  assert.match(defeatIssue(root),/Defeated/)
  for(const fn of ['Action','Expertise']){
    const skill={function:fn,tags:[tag('unique.n-free',{N:1})]}
    assert.match(defeatIssue(root,skill),/Defeated/)
    assert.equal(defeatIssue({...root,state:{defeated:false}},skill),undefined)
  }
  const child=actor.items[0], scope=currentScope(child)
  const message={id:'m',flags:{mutts:{movement:{}}}}
  const event={source:child.uuid,recipients:[child.uuid]}
  const canOffer=entry=>!!eventOffer(message,event,child,entry,scope)
  for(const extra of [tag('unique.innate'),tag('unique.n-free',{N:1})]){
    const skill={...readItem(newItem('skill','Step','Reaction')).entry,tags:[
      tag('trigger.on-move'),tag('effect.move'),tag('range.self-only'),extra,
    ]}
    scope.independent.tags=[]
    assert.match(defeatIssue(scope,skill),/parent/)
    assert.equal(canOffer(skill),false)
    assert.equal(canOffer({...skill,tags:[...skill.tags,tag('restriction.automatic')]}),
      extra.reference.definitionId==='unique.innate')
    scope.independent.tags=[tag('independent.autonomous-n',{N:2})]
    assert.equal(canOffer(skill),true)
    assert.equal(defeatIssue({...scope,state:{defeated:true}},skill),'Cannot react while Defeated.')
  }
})

test('Stamina rejects ineligible awards even after recovery and preserves validated awards',async()=>{
  const {staminaAwardIssue}=await import('../src/roll-status.js')
  const actor={getFlag:()=>100}, old={timestamp:80}
  assert.match(staminaAwardIssue(actor,old,{staminaEligible:true},true),/Defeated/)
  assert.match(staminaAwardIssue(actor,old,{staminaEligible:false},false),/expired/)
  assert.match(staminaAwardIssue(actor,old,{},false),/expired/)
  assert.equal(staminaAwardIssue(actor,old,{staminaEligible:true},false),undefined)
  assert.equal(staminaAwardIssue(actor,old,{apTurn:{}},false),undefined)
  assert.equal(staminaAwardIssue(actor,{timestamp:120},{},false),undefined)
})

test('No Stunt · only a printed Ignore can bypass empty Charges and Cooldown together',async()=>{
  const {canBypass,skillAvailability}=await import('@mutts/core/library/skill-availability')
  const {allowsStunt}=await import('../src/stunting.js')
  const charges=tag('restriction.charges',{N:1})
  const entry={...readItem(newItem('skill','Guard','Reaction')).entry,tags:[
    tag('trigger.on-attack'),tag('opposition.defend'),charges,tag('restriction.cooldown-2'),tag('reward-restriction.no-stunt'),
  ]}
  const state={trackers:[{id:'auto:'+entry.id+'/'+charges.id,automatic:true,count:0}]}
  const {blockers}=skillAvailability(entry,state,3,2)
  assert.equal(blockers.length,2)
  const allowed=()=>canBypass(entry,blockers,allowsStunt(entry))
  assert.equal(allowed(),false)
  entry.tags.push(tag('unique.ignore'))
  assert.equal(allowed(),true)
  entry.tags.push(tag('restriction.automatic'))
  assert.equal(allowed(),false)
})

test('N Free · Reaction cost follows the current preferred payment and remaining uses',async t=>{
  const {reactionFunding}=await import('../src/reaction-preview.js')
  const {currentScope}=await import('../src/play.js')
  const {resolveCorePlay}=await import('@mutts/core/library/official-play')
  const {record}=setup()
  const entry={...readItem(newItem('skill','Step','Reaction')).entry,tags:[
    tag('trigger.on-move'),tag('effect.move'),tag('unique.n-free',{N:1}),tag('range.self-only'),
  ]}
  record.sheet.skills=[entry]
  record.play=resolveCorePlay(record.play,record.sheet)
  for(const [count,ap,label] of [[1,0,'Free Use · 0 AP'],[1,2,'Free Use · 0 AP'],[0,2,'1 AP'],[0,0,undefined]]){
    record.play.root.ap=ap
    record.play.root.trackers[0].count=count
    const {actor}=combatDoc(t,record)
    assert.equal(reactionFunding(actor,entry,currentScope(actor))?.value,label)
  }
})

test('Use N X · payment receipt excludes the lost bonus from a depleted source',async t=>{
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const {prepareDebit}=await import('../src/skill-debit.js')
  const {record}=setup()
  record.play.root.effects=[3,1].map((current,i)=>({id:globalThis.crypto.randomUUID(),kind:'Boon',name:'Regenerate',
    source:'Gift '+i,current,static:false,active:true,baseline:null,catalog:{...conditionPin,definitionId:'condition.boon.regenerate'}}))
  const {actor}=combatDoc(t,record)
  const {previewBoonCosts}=await import('../src/play.js')
  const cost={kind:'boon',amount:1,binding:{kind:'Boon',name:'Regenerate'}}
  const preview=costs=>previewBoonCosts(record.play.root.effects,costs)[0]
  assert.deepEqual(preview([cost]),{name:'Regenerate',before:4,after:2,issue:undefined})
  assert.equal(preview([cost,cost]).after,1)
  assert.match(preview([{...cost,amount:5}]).issue,/Insufficient/)
  assert.deepEqual(record.play.root.effects.map(e=>e.current),[3,1])
  const result=prepareDebit(actor,{funding:{},costs:[cost]})
  assert.equal(result.details,'Regenerate 4 → 2')
  const changes=result.operations.find(op=>op.action==='update').updates
  assert.equal(JSON.parse(changes[0]['flags.mutts.condition']).current,2)
  assert.equal(result.operations.find(op=>op.action==='delete').ids.length,1)
})

test('Ignore previews only the needed restrictions and leaves the roll binding',async t=>{
  const {eventOffer,eligibleEvent}=await import('../src/reaction-events.js')
  const {targetOffer,reactionFunding}=await import('../src/reaction-preview.js')
  const {currentScope}=await import('../src/play.js')
  const {record}=setup()
  record.play.root.ap=1
  const {actor}=combatDoc(t,record)
  const scope=currentScope(actor)
  const source={key:actor.uuid,state:scope.state,zone:1}
  const event={source:source.key,recipients:[source.key]}
  const message={id:'m',flags:{mutts:{movement:{}}}}
  const entry={...readItem(newItem('skill','Counterstep','Reaction')).entry,tags:[
    tag('trigger.on-move'),tag('effect.move'),tag('unique.ignore'),tag('range.self-only'),
    tag('restriction.reactive'),tag('restriction.if-target-wounded'),tag('restriction.exhausting-n',{N:2}),
    tag('restriction.use-n-x',{N:1,X:'Fortune'}),tag('restriction.if-not-wounded'),
  ]}
  const omitted=offer=>entry.tags.filter(t=>!offer.tags.includes(t)).map(t=>t.label)
  const accepted=eventOffer(message,event,actor,entry,scope)
  assert.deepEqual(omitted(accepted),['Reactive'])
  assert.equal(eligibleEvent(message,event,actor,entry,scope,false),false)
  const targeted=targetOffer(accepted,source,[source],event,[source.key])
  assert.deepEqual(omitted(targeted.skill),['Reactive','If Target Wounded'])
  const funded=reactionFunding(actor,targeted.skill,scope)
  assert.equal(funded.value,'1 AP')
  assert.deepEqual(omitted(funded.skill),['Reactive','If Target Wounded','Exhausting N','Use N X'])
  assert.ok(eligibleEvent(message,event,actor,funded.skill,scope,false))
  const printed={...entry,tags:entry.tags.filter(t=>t.label!=='Ignore')}
  assert.ok(!eventOffer(message,event,actor,printed,scope))
  assert.equal(entry.tags.length,9)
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

// SRD · Independent Skills and Improvement. An Independent spends its own
// resources while the owner tracks the investment in a shared Reaction.
test('Prompted shared Reactions inspect current owner marks, including resolved Criticals',async t=>{
  const {emptyIndependentBuild}=await import('@mutts/core/domain/sheet')
  const {emptyEntityPlay}=await import('@mutts/core/domain/play')
  const {resolveCorePlay}=await import('@mutts/core/library/official-play')
  const {reactionOptions}=await import('../src/responses.js')
  const {markCritical}=await import('../src/roll.js')
  const previous=globalThis.fromUuidSync
  t.after(()=>{globalThis.fromUuidSync=previous})
  for(const rule of ['unique.shared','unique.shared-only']){
    const record=exportActor(newActor('character','Scout')).characters[0]
    const child={...readItem(newItem('skill','Familiar','Independent')).entry,total:60,entity:emptyIndependentBuild()}
    const skill={...readItem(newItem('skill','Step','Reaction')).entry,total:65,
      tags:[tag('trigger.on-move'),tag('effect.move'),tag('range.self-only'),tag('unique.innate'),tag(rule)]}
    record.sheet.skills=[child,skill]
    record.play.independent=[{id:child.id,state:emptyEntityPlay(null)}]
    const mark={skillId:skill.id,name:skill.name,status:'pending'}
    record.play.root.improvement=[mark]
    record.play=resolveCorePlay(record.play,record.sheet)
    const {actor,flags}=combatDoc(t,record)
    const doc=actor.items[0]
    flags.placements={c:{zone:1,children:{[child.id]:1}}}
    Object.assign(globalThis.game,{settings:{get:()=> 'Guided'},combat:{id:'c',started:true,round:2,combatants:[{actor}]}})
    globalThis.fromUuidSync=()=>null
    const message={id:'m',flags:{mutts:{movement:{eventScope:'c/2'}}}}
    const event={source:doc.uuid,recipients:[doc.uuid]}
    const [offer]=reactionOptions(message,event,[{doc,token:doc.uuid,label:'Familiar'}])
    assert.equal(offer.markOwner,actor)
    assert.equal(offer.card.inspect('ordinary').profile.improvement,'Marked')
    let writes=0
    actor.update=async change=>{writes++;actor.system.portable=change['system.portable']}
    for(const [status,expected] of [['pending','Marked'],['resolved','Resolved'],[null,'Unmarked']]){
      const data=JSON.parse(actor.system.portable)
      data.play.root.improvement=status?[{...mark,status}]:[]
      actor.system.portable=JSON.stringify(data)
      const result={...offer.inspect('ordinary').profile,critical:true}
      assert.equal(result.improvement,expected)
      await markCritical(offer.markOwner,result)
      assert.equal(result.improvement,status?expected:'Marked')
      assert.equal(writes,status?0:1)
      assert.deepEqual(JSON.parse(actor.system.portable).play.root.improvement.map(m=>m.status),[status??'pending'])
    }
  }
})

test('Group and Assisting Rolls recheck expended Rewards and attachments before finalizing and rolling',async t=>{
  const {contributions,participate}=await import('../src/group-roll.js')
  const {resolveCorePlay}=await import('@mutts/core/library/official-play')
  const record=exportActor(newActor('character','Scout')).characters[0]
  const spell=(name,rule)=>({...readItem(newItem('skill',name,'Expertise')).entry,total:82,tags:[tag('expertise.specific'),rule,tag('reward-restriction.no-improvement')]})
  record.sheet.skills=[spell('Wand',tag('reward.uses',{N:1})),spell('Light',tag('reward-unique.attached-to-x',{X:'Wand'}))]
  record.sheet.skills[0].tags.push(tag('reward-unique.transferable'))
  record.play=resolveCorePlay(record.play,record.sheet)
  const {actor}=combatDoc(t,record)
  const gm={id:'gm',name:'GM',isGM:true,isActiveGM:true,active:true}
  const other=Object.assign(newActor('character','Helper'),{id:'B',uuid:'Actor.B',documentName:'Actor',isOwner:true,getFlag(){},testUserPermission:()=>true})
  actor.testUserPermission=()=>true
  Object.assign(globalThis.game,{user:gm,users:new Map([['gm',gm]]),actors:[actor,other]})
  const previous=globalThis.ChatMessage
  t.after(()=>{globalThis.ChatMessage=previous})
  let state
  globalThis.ChatMessage={async create(data){
    state=data.flags.mutts.groupRoll
    globalThis.game.messages.set('g',{author:gm,visible:true,isContentVisible:true,getFlag:()=>state,async setFlag(_a,_b,s){state=s}})
    return {id:'g'}
  }}
  const setUses=count=>{
    const data=JSON.parse(actor.system.portable)
    data.play.root.trackers[0].count=count
    actor.system.portable=JSON.stringify(data)
  }
  for(const assisting of [false,true]){
    setUses(1)
    const key=contributions(actor).find(o=>o.label==='Light').key
    const row={actor:actor.id,key}
    const id=await participate({job:'create',difficulty:0,...(assisting && row)})
    if(!assisting)await participate({id,job:'join',...row})
    await participate({id,job:'join',actor:'B',key:'untrained'})
    const perform=job=>participate({id,job,revision:state.revision})
    // Edition 48 applies to the initiator, contributors and every recheck.
    const combat={started:true,active:true,combatants:[{actor}]}
    globalThis.game.combats=[combat]
    assert.deepEqual(contributions(actor),[])
    assert.ok(contributions(other).length)
    await assert.rejects(participate({job:'create',difficulty:0,...row}),/outside combat/)
    await assert.rejects(perform('finalize'),/available Skill/)
    combat.started=false
    await participate({id,job:'join',...row})
    await perform('finalize')
    combat.started=true
    await assert.rejects(perform('roll'),/available Skill/)
    combat.started=false
    await participate({id,job:'join',...row})
    setUses(0)
    assert.ok(!contributions(actor).some(o=>['Wand','Light'].includes(o.label)))
    await assert.rejects(perform('finalize'),/available Skill/)
    assert.equal(state.phase,'open')
    assert.equal(state.rows[0].unavailable,true)
    assert.equal(state.rows[0].total,null)
    setUses(1)
    await participate({id,job:'join',...row})
    await perform('finalize')
    assert.equal(state.chosen,assisting?actor.id:'B')
    setUses(0)
    await assert.rejects(perform('roll'),/Light unavailable/)
    assert.equal(state.phase,'open')
    assert.equal(state.rows[0].unavailable,true)
    await assert.rejects(participate({id,job:'join',...row,key:'health'}),/available Skill/)
  }
})

test('Recovery · Defeated Automatic Innate responders disappear on removal, even with a stale token',async t=>{
  const {reactionOptions}=await import('../src/responses.js')
  const {emptyIndependentBuild}=await import('@mutts/core/domain/sheet')
  const {emptyEntityPlay}=await import('@mutts/core/domain/play')
  const {resolveCorePlay}=await import('@mutts/core/library/official-play')
  const record=exportActor(newActor('character','Scout')).characters[0]
  const child={...readItem(newItem('skill','Familiar','Independent')).entry,total:60,entity:emptyIndependentBuild(),tags:[tag('independent.summon')]}
  child.entity.skills=[{...readItem(newItem('skill','Step','Reaction')).entry,total:65,
    tags:['trigger.on-move','effect.move','range.any','unique.innate','restriction.automatic'].map(id=>tag(id))}]
  record.sheet.skills=[child]
  record.play.independent=[{id:child.id,state:{...emptyEntityPlay(null),defeated:true,damage:130}}]
  record.play=resolveCorePlay(record.play,record.sheet)
  const {actor,flags}=combatDoc(t,record)
  const doc=actor.items[0],combat={id:'c',started:true,round:2,combatants:[{actor}]}
  Object.assign(globalThis.game,{settings:{get:()=> 'Guided'},combat,combats:new Map([['c',combat]])})
  const old=globalThis.fromUuidSync
  t.after(()=>{globalThis.fromUuidSync=old})
  globalThis.fromUuidSync=()=>null
  const message={id:'m',flags:{mutts:{movement:{eventScope:'c/2'}}}}
  const event={source:'someone',recipients:['someone']}
  const offers=()=>reactionOptions(message,event,[{doc,token:doc.uuid,label:'Familiar'},{doc:actor,token:'someone',label:'Caster'}])
  flags.placements={c:{zone:2,children:{[child.id]:2}}}
  assert.equal(offers().length,1)
  doc.getFlag=(_,k)=>k==='recoveryLock'?{revision:'initial',combat:'c'}:undefined
  assert.equal(offers().length,0)
  doc.getFlag=()=>undefined
  flags.placements.c.children[child.id]=null
  assert.equal(offers().length,0)
})

test('Edition 48 · each owner has distinct, eligible Expertise names, totals and IDs',async t=>{
  const {contributions}=await import('../src/group-roll.js')
  const {emptyIndependentBuild}=await import('@mutts/core/domain/sheet')
  const record=exportActor(newActor('character','Scout')).characters[0]
  const skill=(name,total,fn='Expertise')=>({...readItem(newItem('skill',name,fn)).entry,total,
    tags:fn==='Expertise'?[tag('expertise.specific')]:[]})
  const pet={...skill('Glass',60,'Independent'),entity:{...emptyIndependentBuild(),skills:[skill('Seek',40)]}}
  record.sheet.skills=[skill('Seek',50),skill('Seek',65),skill('Health',60),skill('Health',80,'Action'),pet]
  const {actor}=combatDoc(t,record)
  const options=contributions(actor)
  assert.deepEqual(options.map(o=>o.label),['Seek · Skill 1','Seek · Skill 2','Health','Glass · Seek','Untrained'])
  assert.deepEqual(options.map(o=>o.value.total),[50,65,60,40,25])
  assert.equal(new Set(options.map(o=>o.key)).size,5)
  assert.equal(options[3].doc.name,'Glass')
  const second={...skill('Glass',60,'Independent'),entity:{...emptyIndependentBuild(),skills:[skill('Seek',40)]}}
  record.sheet.skills=[skill('Untrained',25),pet,second]
  const duplicate=contributions(combatDoc(t,record).actor)
  assert.deepEqual(duplicate.map(o=>o.label),['Untrained · Expertise','Glass · Seek · Independent 1','Glass · Seek · Independent 2','Untrained'])
  assert.equal(new Set(duplicate.map(o=>o.key)).size,4)
})

class ForcedDeletion {}

test('Edition 50 · Untrained starts at 25 with general modifiers and no named Skill or Tag bindings',async()=>{
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const {untrainedValue}=await import('../src/play.js')
  const {fortuneGroups}=await import('../src/effect-rules.js')
  const effect=(id,current)=>({id:globalThis.crypto.randomUUID(),name:id,kind:id.startsWith('bane')?'Bane':'Boon',
    source:'Test',static:false,active:true,current,baseline:null,catalog:{...conditionPin,definitionId:'condition.'+id}})
  const {profile,base,total}=untrainedValue([effect('bane.blind',20),effect('bane.hinder',10)])
  assert.deepEqual([base,total],[25,15])
  for(const kind of ['boon.fortune','bane.misfortune']){
    const general={first:effect(kind,2),value:2}
    const bound={first:{...effect(kind+'-x',3),variable:'Untrained'},value:3}
    assert.deepEqual(fortuneGroups([bound,general],profile),[general])
    assert.deepEqual(fortuneGroups([bound],{fn:'Expertise',skillName:'Untrained'}),[bound])
  }
})

test('Edition 50 · On All/Other can Oppose or Support an Untrained roller without an invented Skill ID',async()=>{
  const {acceptsEvent,taskOutcome}=await import('@mutts/core/library/reactions')
  const roller='token'
  const event={source:roller,recipients:[roller],initial:-5}
  for(const trigger of ['trigger.on-all','trigger.on-other'])for(const adjustment of ['opposition.oppose','effect.support']){
    const skill={id:'r',function:'Reaction',tags:[trigger,adjustment,'restriction.recipient-only'].map(id=>tag(id))}
    assert.equal(acceptsEvent(skill,'helper',event,undefined,['other'],true),true)
    if(adjustment==='effect.support')assert.equal(acceptsEvent(skill,'helper',event,undefined,['other']),false)
  }
  const support={source:'all',keys:['support'],results:[{target:'all',value:5}]}
  assert.equal(taskOutcome({degrees:-5},[support],'all').success,true)
  assert.equal(taskOutcome({degrees:-5,choice:'effort'},[support],'all').success,false)
  assert.equal(taskOutcome({degrees:4},[{...support,keys:['oppose']}],'all').success,false)
})

test('Edition 50 · Group and Assisting use live restrictions and only the roller pays non-AP costs',async t=>{
  const {contributions}=await import('../src/group-roll.js')
  const {nonAPCosts}=await import('../src/payment.js')
  const {prepareDebit}=await import('../src/skill-debit.js')
  const {resolveCorePlay}=await import('@mutts/core/library/official-play')
  const record=exportActor(newActor('character','Scout')).characters[0]
  const skill=(name,...tags)=>({...readItem(newItem('skill',name,'Expertise')).entry,total:60,tags:[tag('expertise.specific'),...tags]})
  record.sheet.skills=[skill('Wounds',tag('restriction.if-wounded')),skill('Outlay',tag('restriction.charges',{N:1}),
    tag('restriction.draining-n',{N:5}),tag('restriction.exhausting-n',{N:2}))]
  record.play=resolveCorePlay(record.play,record.sheet)
  const {actor}=combatDoc(t,record)
  const options=contributions(actor)
  assert.deepEqual(options.map(o=>o.label),['Outlay','Untrained'])
  const {profile}=options[0].value
  const costs=nonAPCosts(profile.costs)
  assert.deepEqual(costs.map(c=>c.kind).sort(),['counter','damage'])
  const debit=prepareDebit(actor,{skillId:profile.skillId,costs})
  actor.system.portable=debit.changes['system.portable']
  assert.equal(JSON.parse(actor.system.portable).play.root.damage,5)
  assert.deepEqual(contributions(actor).map(o=>o.label),['Wounds','Untrained'])
  assert.throws(()=>prepareDebit(actor,{skillId:profile.skillId,costs}),/remaining/)
})

test('Edition 50 · table tasks show adjusted results only after release and never before Reactions',async()=>{
  const {completedTaskResult}=await import('../src/chat-card.js')
  const roll={fn:'Expertise',degrees:37,minimal:true}
  assert.equal(completedTaskResult(roll).degrees,1)
  assert.equal(completedTaskResult({...roll,minimal:false,weak:true}).degrees,19)
  assert.equal(completedTaskResult({...roll,taskRoll:true}),undefined)
  assert.equal(completedTaskResult({...roll,delay:{}}),undefined)
  assert.equal(completedTaskResult({...roll,criticalChoiceRequired:true}),undefined)
  assert.equal(completedTaskResult({...roll,delay:{released:true}}).degrees,1)
  assert.equal(completedTaskResult({...roll,minimal:false,criticalChoice:'double'}).degrees,74)
})

test('Edition 50 · a pre-combat delay opens in the current fight only for a participant',async t=>{
  const {releaseCombat}=await import('../src/declarations.js')
  const before=globalThis.game
  t.after(()=>{globalThis.game=before})
  const doc={uuid:'Actor.participant'},original={id:'old'}
  const combat={id:'now',started:true,combatants:[{actor:doc}]}
  globalThis.game={combat,combats:new Map([['old',original]])}
  const roll={fn:'Expertise',delay:{}}
  assert.equal(releaseCombat(roll,doc),combat)
  assert.equal(releaseCombat(roll,{uuid:'Actor.other'}),undefined)
  assert.equal(releaseCombat({...roll,delay:{combat:'old'}},doc),original)
  combat.started=false
  assert.equal(releaseCombat(roll,doc),undefined)
})
