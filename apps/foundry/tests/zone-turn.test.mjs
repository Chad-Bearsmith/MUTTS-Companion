import { reactionEvent, eligibleEvent } from '../src/reaction-events.js'
import { selectionId } from '../src/card-history.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { movementTurn } from '../src/zone-controls.js'
import { activeReview } from '../src/deployment.js'
import { sampleCoverage } from '../src/zone-preview.js'

test('tracked movement follows the active turn and the Independent’s parent', () => {
  const actor = { uuid: 'Actor.a' },
    member = { id: 'a', tokenId: 't', actor }
  const token = { id: 't', parent: { id: 's' } }
  const independent = { documentName: 'Item', actor }
  const combat = {
    active: true,
    started: true,
    scene: { id: 's' },
    round: 1,
    combatants: [member],
    combatant: member,
  }
  assert.equal(movementTurn(token, actor, combat), false)
  combat.round = 2
  assert.equal(movementTurn(token, actor, combat), true)
  combat.combatant = { id: 'other' }
  assert.equal(movementTurn(token, actor, combat), false)
  assert.equal(movementTurn({ ...token, id: 'child' }, independent, combat), false)
  assert.equal(movementTurn({ ...token, id: 'free' }, actor, combat), true)
  assert.equal(movementTurn(token, actor, { ...combat, started: false }), true)
})
test('deployment ignores inactive encounters and other scenes', () => {
  globalThis.canvas = { scene: { id: 's' } }
  globalThis.game = { combats: { active: { id: 'current' } } }
  try {
    const combat = { active: true, id: 'current', scene: { id: 's' } }
    assert.equal(activeReview(combat), true)
    assert.equal(activeReview({ ...combat, active: false }), false)
    assert.equal(activeReview({ ...combat, id: 'other' }), false)
    assert.equal(activeReview({ ...combat, scene: { id: 'elsewhere' } }), false)
  } finally {
    delete globalThis.canvas
    delete globalThis.game
  }
})

test('Reaction Skills resolve visible declarations only when every participant is known', async () => {
  const rows = [
    { label: 'Rowan', token: 't1', doc: { uuid: 'a1' } },
    { label: 'Bog Hound', token: 't2', aliasTokens: ['copy'], doc: { uuid: 'a2' } },
  ]
  const message = { id: 'm', visible: true, isContentVisible: true }
  const declaredTargets = [await selectionId(message, 'copy')]
  const flags = { mutts: { rollCard: { roller: 'a1', name: 'Gale', declaredTargets } } }
  const roll = { ...message, flags }
  assert.deepEqual(await reactionEvent(roll, rows), {
    source: 't1',
    recipients: ['copy'],
    pending: ['copy'],
    label: 'Rowan · Gale → Bog Hound',
  })
  assert.equal(await reactionEvent({ ...roll, visible: false }, rows), undefined)
  assert.equal(await reactionEvent({ ...roll, speaker: { scene: 'elsewhere' } }, rows), undefined)
  assert.equal(await reactionEvent(roll, rows.slice(0, 1)), undefined)
  const move = { ...message, flags: { mutts: { movement: { token: 't2', from: 3, end: 4 } } } }
  assert.deepEqual(await reactionEvent(move, rows), {
    source: 't2',
    recipients: ['t2'],
    label: 'Bog Hound · Move 3 → 4',
  })
})

test('Zone Setup marks gaps and names cross-zone overlaps without flagging shared coverage in the same Zone', () => {
  const map = { x: 10, y: 20, width: 10, height: 10 }
  const regions = [
    {name:'West',testPoint:p=>p.x<15},
    {name:'Bridge',testPoint:p=>p.x>13 && p.x<18},
    {name:'East',testPoint:()=>true},
  ]
  const sample=sampleCoverage(map,regions,['1','2',''],10)
  assert.equal(sample.gaps,true)
  assert.deepEqual(sample.overlaps,['West','Bridge'])
  assert.deepEqual(sample.pins.map(p=>p.value),[1,-1,2,0])
  assert.deepEqual(sampleCoverage(map,regions,['1','1',''],10).overlaps,[])
  assert.equal(sampleCoverage(map,regions,['','','3'],10).gaps,false)
})

test('Reaction Skills · a recorded move is unavailable after this Skill used it or the round changed', async () => {
  const { coreReference, corePin } = await import('@mutts/core/library/official-rules')
  const { tagSnapshot } = await import('@mutts/core/library/reference')
  const def=coreReference.tags.find(t=>t.id==='trigger.on-move')
  const skill={id:'counter',function:'Reaction',tags:[{label:def.label,category:def.category,variables:[],
    reference:{...corePin,definitionId:def.id,snapshot:tagSnapshot(def,'MUTTS Core')}}]}
  const roller={uuid:'Actor.rowan'}
  const trigger={id:'m',flags:{mutts:{movement:{eventScope:'encounter/2'}}}}
  const event={source:'Token.a',recipients:['Token.a']}
  const combat={id:'encounter',started:true,round:2}
  const messages=[]
  globalThis.game={combat,messages}
  try {
    const scope={state:{effects:[]},limits:{}}
    const allowed=()=>eligibleEvent(trigger,event,roller,skill,scope)
    assert.equal(allowed(),true)
    messages.push({flags:{mutts:{rollCard:{roller:roller.uuid,skillId:skill.id,triggerMessage:'m'}}}})
    assert.equal(allowed(),false)
    messages.pop()
    combat.round++
    assert.equal(allowed(),false)
  } finally {delete globalThis.game}
})

import {linkedRolls} from '../src/reaction-events.js'
import {reactionTotals} from '@mutts/core/library/reactions'
test('a linked roll holds its parent until the receipt and applies only to its target',t=>{
  const previous=globalThis.game
  t.after(()=>{globalThis.game=previous})
  const parent={id:'original'}
  const flags={rollCard:{name:'Defend',eventTags:['reaction','defend'],triggerMessage:parent.id,
    effects:[{action:'degrees'}],linkTargets:{opaque:'rowan'}},selectedRecipients:{opaque:true}}
  globalThis.game={messages:[{id:'child',visible:true,isContentVisible:true,flags:{mutts:flags}}]}
  assert(linkedRolls(parent)[0].pending)
  flags.history={a:{key:'child_0',selectionIds:['opaque'],effectOutcome:'success',reactionValue:20}}
  const total=key=>reactionTotals(linkedRolls(parent),key).opposing
  assert.equal(total('rowan'),20)
  assert.equal(total('ashwing'),0)
  flags.rollCard.linkTargets.opaque='all'
  assert.equal(total('ashwing'),20)
  flags.history.a.effectOutcome='failure'
  assert.equal(total('rowan'),0)
  globalThis.game.messages[0].isContentVisible=false
  assert.deepEqual(linkedRolls(parent),[])
})

test('SRD 42 · Health uses signed DoS and publishes the final success after Reactions',async()=>{
  const {healthOutcome}=await import('../src/effect-actions.js')
  const adjust=(degrees,support,opposing,critical=false)=>healthOutcome({success:degrees>=0,critical},degrees,{support,opposing})
  assert.equal(adjust(10,0,15).success,false)
  assert.equal(adjust(-10,2,0).success,false)
  assert.equal(adjust(-10,10,0).success,true)
  assert.equal(adjust(-10,14,0).degrees,4)
  assert.equal(adjust(-10,14,0,true).success,false)
  assert.equal(adjust(10,0,15,true).success,true)
})

test('Guided resolution consults the active GM again at commit, even without local offers',async()=>{
  const {requireResponses}=await import('../src/responses.js')
  const calls=[]
  const message={id:'roll'}
  globalThis.game={combat:{started:true},user:{isGM:false},users:{activeGM:{query:async(name,payload)=>{
    calls.push([name,payload])
    return calls.length===1
  }}}}
  try{
    await assert.rejects(requireResponses(message),/Resolve Reactions/)
    await requireResponses(message)
    assert.deepEqual(calls,[['mutts.reactionHold',{id:'roll'}],['mutts.reactionHold',{id:'roll'}]])
    delete globalThis.game.users.activeGM
    await assert.rejects(requireResponses(message),/GM connection/)
  }finally{delete globalThis.game}
})

test('Interpose keeps Remove picks private, rekeys present groups and records absent groups as failures',async()=>{
  const {bindRedirectedRemovals}=await import('../src/responses.js')
  const {removalId,groupKey}=await import('../src/removal.js')
  const {groupsOf}=await import('../src/effect-panel.js')
  const effects=['Blind','Fatigue'].map(name=>({name,kind:'Bane',active:true,current:5}))
  const parent={id:'roll',flags:{mutts:{selectedRecipients:{rowan:true},rollCard:{effects:[{action:'remove'}]}}}}
  const [blind,fatigue]=groupsOf(effects).map(groupKey)
  const missing=await removalId(parent,'rowan',fatigue)
  parent.flags.mutts.rollCard.removals={rowan:{0:[await removalId(parent,'rowan',blind),missing]}}
  const changes={}
  await bindRedirectedRemovals(parent,{isOwner:true},['rowan'],'knight',changes,()=>({state:{effects:effects.slice(0,1)}}))
  assert.deepEqual(changes['flags.mutts.rollCard.removals.knight.0'],[await removalId(parent,'knight',blind),missing])
  const failed=Object.entries(changes).find(([k])=>k.startsWith('flags.mutts.history.'))[1]
  assert.equal(failed.effectOutcome,'failure')
  assert.deepEqual(failed.selectionIds,['knight'])
  assert.equal(failed.key,'roll_0_'+missing)
  assert.doesNotMatch(JSON.stringify(changes),/Blind|Fatigue/)
})

test('SRD 42 · the GM receives only offers an active owner cannot see',async()=>{
  const {controlledResponses}=await import('../src/responses.js')
  const {stableId}=await import('../src/card-history.js')
  const actor={uuid:'Actor.guard',testUserPermission:()=>true}
  const row={actor,doc:actor,entry:{id:'guard'}}
  const message={id:'hit'}
  const owner={id:'p',active:true,query:async(name,data)=>{
    assert.equal(name,'mutts.visibleReactions')
    assert.deepEqual(data,{id:'hit'})
    return [await stableId(JSON.stringify(['hit',actor.uuid,'guard']))]
  }}
  globalThis.game={user:{isActiveGM:true},users:[owner]}
  try{
    assert.deepEqual(await controlledResponses(message,[row]),[])
    owner.query=async()=>[]
    assert.deepEqual(await controlledResponses(message,[row]),[row])
    owner.active=false
    assert.deepEqual(await controlledResponses(message,[row]),[row])
  }finally{delete globalThis.game}
})

test('GM Correction · count unavailable slots without touching the original roll or any completed receipt',async()=>{
  const {missingSelections}=await import('../src/resolution.js')
  const flags={selectedRecipients:{lost:true,done:true,other:true,old:false},history:{done:{selectionIds:['done']}}}
  assert.deepEqual(missingSelections(flags,new Set(['other'])),['lost'])
  assert.deepEqual(missingSelections(flags,new Set(['lost','other'])),[])
})

test('SRD 42 · delayed opposition restores private target links and preserves initiator opposition after a second Interpose',async()=>{
  const {reactionTargets,freezeTrigger,thawTrigger,linkedRolls}=await import('../src/reaction-events.js')
  const {reactionTotals}=await import('@mutts/core/library/reactions')
  const attack={id:'bite',flags:{mutts:{rollCard:{}}}}
  const event={source:'hound',recipients:['rowan'],outcomes:{success:['rowan'],failure:[]}}
  const guard={id:'guard'},rows=[{token:'hound'},{token:'rowan'}]
  const saved=await freezeTrigger(guard,event)
  assert.doesNotMatch(JSON.stringify(saved),/hound|rowan/)
  const restored=await thawTrigger(guard,saved,rows)
  assert.deepEqual(restored,event)
  const linkTargets=await reactionTargets(attack,restored,{uuid:'knight'},[{target:'hound'},{target:'rowan'}],['a','b'])
  assert.deepEqual(linkTargets,{a:'all',b:await selectionId(attack,'rowan')})
  const child=(id,links,n)=>({id,visible:true,isContentVisible:true,flags:{mutts:{
    rollCard:{triggerMessage:attack.id,eventTags:['defend'],effects:[],interpose:id,linkTargets:links},
    history:{receipt:{selectionIds:['a'],reactionValue:n,effectOutcome:'success'}}}}})
  attack.flags.mutts.redirects={knight:{from:[linkTargets.b],to:'knight'},mira:{from:['knight'],to:'mira'}}
  globalThis.game={messages:[child('knight',linkTargets,21),child('mira',{a:'knight'},11)]}
  try{assert.equal(45-reactionTotals(linkedRolls(attack),'mira').opposing,13)}
  finally{delete globalThis.game}
})

test('Reaction offers check the responding entity before launch and on revalidation',async t=>{
  const {tag}=await import('../../companion/tests/activation-fixture.ts')
  const {emptyPlay}=await import('@mutts/core/domain/play')
  const saved=globalThis.game
  t.after(()=>{globalThis.game=saved})
  globalThis.game={messages:[],combat:{id:'c',started:true,round:2}}
  const message={id:'a',flags:{mutts:{movement:{eventScope:'c/2'}}}}
  const scope={state:emptyPlay().root,limits:{defeat:100}}
  const offer=(id,innate=false)=>eligibleEvent(message,{source:'t',recipients:['t']},{uuid:'Actor.a'},
    {function:'Reaction',id:'s',tags:[tag('trigger.on-move'),tag('restriction.automatic'),
      ...(innate?[tag('unique.innate')]:[]),tag('restriction.'+id,{N:'5'})]},scope)
  assert.equal(offer('if-wounded'),false)
  assert.equal(offer('if-defeated'),false)
  scope.state.damage=49
  assert.equal(offer('if-wounded'),true)
  assert.equal(offer('over-n-10-wounded'),false)
  scope.state.damage=50
  assert.equal(offer('over-n-10-wounded'),true)
  scope.state.defeated=true
  // If Defeated is a restriction. Only Automatic together with Innate grants permission.
  assert.equal(offer('if-defeated'),false)
  assert.equal(offer('if-defeated',true),true)
  assert.equal(offer('if-not-defeated',true),false)
})

test('A declared Remove can trigger on an interactible Zone, alone or alongside an actor',async t=>{
  const saved={game:globalThis.game,canvas:globalThis.canvas}
  t.after(()=>Object.assign(globalThis,saved))
  globalThis.game={user:{isGM:true},messages:[]}
  const tokens=['caster','ally','zone'].map(name=>({name,uuid:'Token.'+name,getFlag:()=>null,
    actor:{uuid:'Actor.'+name,type:name==='zone'?'environment':'character',system:{interactible:true}}}))
  globalThis.canvas={scene:{tokens}}
  const message={id:'a',visible:true,isContentVisible:true,flags:{mutts:{rollCard:{
    roller:'Actor.caster',name:'Cleanse',eventTags:['remove'],degrees:10,effects:[{action:'remove'}]}}}}
  const roll=message.flags.mutts.rollCard
  roll.declaredTargets=[await selectionId(message,'Token.zone')]
  assert.deepEqual((await reactionEvent(message)).recipients,['Token.zone'])
  roll.declaredTargets.push(await selectionId(message,'Token.ally'))
  assert.deepEqual((await reactionEvent(message)).recipients.sort(),['Token.ally','Token.zone'])
  tokens[2].actor.system.interactible=false
  assert.equal(await reactionEvent(message),undefined)
  assert.equal(await reactionEvent({...message,flags:{mutts:{}}}),undefined)
})

test('GM correction replaces only pending Reaction links and supports initiator opposition',async t=>{
  const {correctionLinks}=await import('../src/reaction-events.js')
  const saved=globalThis.game
  t.after(()=>{globalThis.game=saved})
  const parent={id:'parent',flags:{mutts:{rollCard:{roller:'Actor.source'}}}}
  const roll={triggerMessage:parent.id,roller:'Actor.guard'}
  globalThis.game={messages:new Map([[parent.id,parent]])}
  const child={id:'reaction'}
  const scene=[{token:'s',doc:{uuid:'Actor.source'}}]
  const update=await correctionLinks(child,roll,['old'],[{target:'other'},{target:'s'}],scene)
  const path='flags.mutts.rollCard.linkTargets.'
  assert.deepEqual(update,{[path+'old']:new ForcedDeletion(),[path+await selectionId(child,'other')]:await selectionId(parent,'other'),[path+await selectionId(child,'s')]:'all'})
})

test('SRD 42 · a visible linked Zone qualifies once using the selected token and observable conditions',async t=>{
  const {eventRows,reactionScene,targetFacts}=await import('../src/scene-recipients.js')
  const {targeting}=await import('@mutts/core/library/targeting')
  const {tag}=await import('../../companion/tests/activation-fixture.ts')
  const saved={game:globalThis.game,canvas:globalThis.canvas,fromUuidSync:globalThis.fromUuidSync}
  t.after(()=>Object.assign(globalThis,saved))
  const actor={uuid:'Actor.fog',type:'environment',system:{interactible:true,coverage:{2:true}},
    isOwner:false,testUserPermission:()=>true}
  const tokens=['first','copy','hidden'].map(name=>({uuid:name,actor,actorLink:true,actorId:'fog',
    object:{isVisible:true},getFlag:()=>null,hidden:name==='hidden'}))
  globalThis.game={user:{isGM:false}}
  globalThis.canvas={scene:{tokens}}
  globalThis.fromUuidSync=id=>tokens.find(token=>token.uuid===id)
  const event={source:'caster',recipients:['copy']}
  const rows=eventRows(reactionScene(),event)
  assert.deepEqual(rows.map(r=>r.token),['copy'])
  assert.deepEqual(rows[0].aliasTokens,['first'])
  const skill={function:'Reaction',tags:[tag('effect.remove-bane'),tag('restriction.recipient-only'),
    tag('restriction.if-target-x',{X:'Blind'}),tag('range.any')]}
  const state={effects:[]}
  const facts=targetFacts(rows[0],doc=>{assert.equal(doc,actor);return {state}})
  const problem=()=>targeting(skill,{key:'guard'},[facts],false,event,true).problem(['copy'],true)
  assert.match(problem(),/Condition Required/)
  state.effects.push({active:true,name:'Blind',kind:'Bane',current:5})
  assert.ok(!problem())
  actor.testUserPermission=()=>false
  assert.equal(targetFacts(reactionScene()[0],()=>assert.fail('private Zone read')).state,undefined)
})

test('SRD 42 · On Remove Blind follows the named reduction alone, even alongside a successful Move',async t=>{
  const {tag}=await import('../../companion/tests/activation-fixture.ts')
  const {rollProfile}=await import('../src/chat-card.js')
  const {emptyPlay}=await import('@mutts/core/domain/play')
  const {eventTags,relevantEvent}=await import('@mutts/core/library/reactions')
  const saved=globalThis.game
  t.after(()=>{globalThis.game=saved})
  globalThis.game={user:{isGM:true},messages:[]}
  const skill={id:'cleanse',function:'Action',tags:[
    {...tag('effect.remove-specific',{X:'Blind'}),nestedTag:tag('bane.blind')},tag('effect.move')]}
  const state=emptyPlay().root
  const roll={roller:'caster',skillId:skill.id,eventTags:eventTags(skill),degrees:25,
    effects:rollProfile(skill,state,'character').effects}
  const flags={rollCard:roll}
  const message={id:'m',visible:true,isContentVisible:true,flags:{mutts:flags}}
  const rows=['caster','zone','ally'].map(token=>({token,doc:{uuid:token},environment:token==='zone'}))
  const zone=await selectionId(message,'zone'),ally=await selectionId(message,'ally'),pick='0123456789abcdef'
  flags.selectedRecipients={[zone]:true,[ally]:true}
  roll.environmentTargets=[zone]
  roll.removals={[zone]:{0:[pick]},[ally]:{0:[]}}
  flags.history={remove:{key:'m_0_'+pick,selectionIds:[zone],effectOutcome:'failure'},
    move:{key:'m_1',selectionIds:[ally],effectOutcome:'success'}}
  const reaction=when=>({function:'Reaction',tags:[tag('trigger.on-remove-x',{X:'Blind'}),tag('restriction.if-'+when)]})
  const check=(event,when)=>eligibleEvent(message,event,{uuid:'ally'},reaction(when),{state,limits:{}})
  const event=await reactionEvent(message,rows)
  assert.deepEqual(relevantEvent(reaction('failure'),event).outcomes,{success:[],failure:['zone']})
  assert.equal(check(event,'success'),false)
  assert.equal(check(event,'failure'),true)
  flags.history.remove.effectOutcome='success'
  assert.deepEqual(relevantEvent(reaction('success'),await reactionEvent(message,rows)).outcomes.success,['zone'])
  delete flags.history.remove
  roll.removals[zone][0]=[]
  assert.equal(check(await reactionEvent(message,rows),'success'),false)
})

test('GM Correction · only the unresolved picks on a missing, partially reduced Zone can fail',async t=>{
  const {interruptedZones,finishInterruptedZone}=await import('../src/zone-recovery.js')
  const {pendingRoll}=await import('../src/reaction-events.js')
  const saved=globalThis.game
  t.after(()=>{globalThis.game=saved})
  globalThis.game={user:{isGM:true}}
  const picks=['0123456789abcdef','fedcba9876543210']
  const flags={rollCard:{effects:[{action:'remove'},{action:'move'}],removals:{zone:{0:picks}},
    environmentTargets:['zone']},selectedRecipients:{zone:true},history:{}}
  const message={id:'m',flags:{mutts:flags},getFlag:(_,key)=>flags[key],update:changes=>{
    assert.equal(Object.keys(changes).length,1)
    flags.history.missing=Object.values(changes)[0]
  }}
  const absent=()=>new Set(),visible=()=>new Set(['zone'])
  assert.deepEqual(interruptedZones(message,absent())[0].pending,picks.map(p=>'m_0_'+p))
  flags.history.first={key:'m_0_'+picks[0],selectionIds:['zone'],effectOutcome:'success'}
  assert.equal(pendingRoll(message),true)
  assert.deepEqual(interruptedZones(message,visible()),[])
  const [zone]=interruptedZones(message,absent())
  const finish=visibleNow=>finishInterruptedZone(message,zone,visibleNow,async()=>{})
  await assert.rejects(finish(visible),/changed/)
  globalThis.game.user.isGM=false
  await assert.rejects(finish(absent),/changed/)
  globalThis.game.user.isGM=true
  await finish(absent)
  assert.equal(flags.history.first.effectOutcome,'success')
  assert.equal(flags.history.missing.key,'m_0_'+picks[1])
  assert.equal(flags.history.missing.effectOutcome,'failure')
  assert.equal(pendingRoll(message),false)
  assert.deepEqual(interruptedZones(message,absent()),[])
  await assert.rejects(finish(absent),/changed/)
})

// SRD 43 · Targeting and Selections. The first pick can also go missing.
for(const n of [1,2])test('GM can fail a missing Zone before any of its '+n+' picks resolve',async t=>{
  const {interruptedZones,finishInterruptedZone}=await import('../src/zone-recovery.js')
  const {pendingRoll}=await import('../src/reaction-events.js')
  const saved=globalThis.game
  t.after(()=>{globalThis.game=saved})
  globalThis.game={user:{isGM:true}}
  const picks=['0123456789abcdef','fedcba9876543210'].slice(0,n)
  const flags={rollCard:{effects:[{action:'remove'}],removals:{zone:{0:picks}},
    environmentTargets:['zone']},selectedRecipients:{zone:true},history:{}}
  const message={id:'m',flags:{mutts:flags},getFlag:(_,key)=>flags[key],update:changes=>Object.assign(flags.history,changes)}
  const absent=()=>new Set()
  const [zone]=interruptedZones(message,absent())
  assert.equal(pendingRoll(message),true)
  await finishInterruptedZone(message,zone,absent,async()=>{})
  assert.equal(pendingRoll(message),false)
  assert.deepEqual(Object.values(flags.history).map(r=>r.effectOutcome),picks.map(()=>'failure'))
  assert.deepEqual(interruptedZones(message,absent()),[])
})

test('Disable always blocks On Move, even with Automatic or Ignore',async t=>{
  const {tag}=await import('../../companion/tests/activation-fixture.ts')
  const {emptyPlay}=await import('@mutts/core/domain/play')
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const {activeEntry,ignorePenalty}=await import('../src/declarations.js')
  const saved=globalThis.game
  t.after(()=>{globalThis.game=saved})
  globalThis.game={messages:[],combat:{id:'c',started:true,round:2}}
  const message={id:'m',flags:{mutts:{movement:{eventScope:'c/2'}}}}
  const scope={state:emptyPlay().root,limits:{defeat:100}}
  const skill={function:'Reaction',id:'s',name:'Sentinel',tags:[tag('trigger.on-move'),tag('effect.move'),tag('range.self-only')]}
  const offer=()=>eligibleEvent(message,{source:'t',recipients:['t']},{uuid:'Actor.a'},skill,scope)
  const printed=skill.tags
  const check=tag('restriction.if-wounded')
  const disable={id:'d',name:'Disable X',variable:'Sentinel',target:'skill:s',kind:'Bane',active:true,current:3,catalog:{...conditionPin,definitionId:'condition.bane.disable-x'}}
  for(const extra of [[],[tag('restriction.automatic'),tag('unique.innate')],[check,tag('unique.ignore')]]){
    skill.tags=[...printed,...extra]
    assert.ok(offer())
    scope.state.effects=[disable]
    assert.ok(!offer())
    scope.state.effects=[]
    assert.ok(offer())
  }
  const omitted=new Set([check.id])
  assert.equal(ignorePenalty(skill,omitted),-5)
  assert.ok(!activeEntry(skill,omitted).tags.includes(check))
  skill.tags.push(tag('restriction.automatic'))
  assert.ok(!offer())
})

test('Edition 45 · choosing a dual role scopes deferred adjustments, GM corrections and Interpose',async t=>{
  const {reactionTargets,freezeTrigger,thawTrigger,linkedRolls,correctionLinks}=await import('../src/reaction-events.js')
  const {reactionTotals}=await import('@mutts/core/library/reactions')
  const {interposeTargets}=await import('../src/responses.js')
  const {interposePlan}=await import('../src/roll-targets.js')
  const parent={id:'attack',flags:{mutts:{rollCard:{roller:'mara'}}}}
  const event={source:'mara',recipients:['mara','felix']}
  const scene=event.recipients.map(token=>({token,doc:{uuid:token}}))
  const restored=await thawTrigger(parent,await freezeTrigger(parent,event),scene)
  const previous=globalThis.game
  t.after(()=>{globalThis.game=previous})
  for(const role of ['Initiator','Recipient']){
    const all=role==='Initiator'
    const added=[{target:'mara'}]
    const linkTargets=await reactionTargets(parent,restored,{uuid:'guard'},added,['q'],role)
    const expected=all?'all':await selectionId(parent,'mara')
    assert.equal(linkTargets.q,expected)
    const eventTags=['defend','x:interpose']
    const roll={roller:'guard',reactionRole:role,roleOptions:['Initiator','Recipient'],triggerMessage:parent.id,eventTags,linkTargets,
      effects:[{action:'degrees',tagName:'Defend'}]}
    const child={id:'reply',visible:true,isContentVisible:true,flags:{mutts:{rollCard:roll,selectedRecipients:{q:true},
      history:{q:{key:'reply_0',effectOutcome:'success',selectionIds:['q'],reactionValue:10}}}}}
    const messages=[child]
    messages.get=()=>parent
    globalThis.game={messages}
    assert.equal(reactionTotals(linkedRolls(parent),await selectionId(parent,'felix')).opposing,all?10:0)
    assert.deepEqual(interposeTargets(child,roll),[expected])
    assert.deepEqual(interposePlan({...event,pending:event.recipients},'guard',added,eventTags,role).from,all?event.recipients:['mara'])
    const correction=await correctionLinks(child,roll,[],added,scene)
    assert.equal(correction['flags.mutts.rollCard.linkTargets.'+await selectionId(child,'mara')],expected)
  }
})

test('Edition 45 · Recipient Only uses the actual Self, Health or Stamina adjustment key',async t=>{
  const {reactionTargets,linkedRolls}=await import('../src/reaction-events.js')
  const {reactionTotals}=await import('@mutts/core/library/reactions')
  const old=globalThis.game
  t.after(()=>{globalThis.game=old})
  for(const kind of ['health','stamina','self','normal']){
    const universal=kind==='health'||kind==='stamina'
    const rollCard={roller:'Actor.mara',fn:universal?'Universal':'Action',eventTags:[kind],selfTarget:kind==='self'}
    const parent={id:'parent',flags:{mutts:{rollCard}}}
    const key=universal?'all':await selectionId(parent,kind==='self'?rollCard.roller:'Token.mara')
    const event={source:'Token.mara',recipients:['Token.mara']}
    for(const [name,result] of [['Support','support'],['Oppose','opposing']]){
      const linkTargets=await reactionTargets(parent,event,{uuid:'guard'},[{target:event.source}],['q'],'Recipient')
      const child={id:'reply',visible:true,isContentVisible:true,flags:{mutts:{selectedRecipients:{q:true},
        rollCard:{triggerMessage:parent.id,linkTargets,eventTags:[name.toLowerCase()],effects:[{action:'degrees',tagName:name}]},
        history:{q:{key:'reply_0',effectOutcome:'success',selectionIds:['q'],reactionValue:10}}}}}
      globalThis.game={messages:[child]}
      assert.equal(reactionTotals(linkedRolls(parent),key)[result],10,kind)
    }
  }
})

test('Edition 45 · Interpose redirects a declared Self roll while retaining the original declaration',async t=>{
  const {resolutionRecipients}=await import('../src/recipient-request.js')
  const {resolutionRoll,targetsSelf}=await import('../src/scene-recipients.js')
  const {interposePlan}=await import('../src/roll-targets.js')
  const old={canvas:globalThis.canvas,game:globalThis.game}
  t.after(()=>Object.assign(globalThis,old))
  const tokens=['caster','guard'].map(name=>({uuid:'Token.'+name,name,actor:{uuid:'Actor.'+name},getFlag:()=>null}))
  globalThis.canvas={scene:{tokens}}
  globalThis.game={user:{isGM:true}}
  const roll={fn:'Action',selfTarget:true,roller:'Actor.caster'}
  const parent={id:'parent',flags:{mutts:{}},getFlag:()=>undefined}
  const from=await selectionId(parent,roll.roller),to=await selectionId(parent,'Token.guard')
  assert.equal(resolutionRecipients(roll,parent).length,1)
  parent.flags.mutts.redirects={reaction:{from:[from],to}}
  assert.equal(targetsSelf(resolutionRoll(roll,parent)),false)
  assert.ok(resolutionRecipients(roll,parent).some(r=>r.token==='Token.guard'))
  assert.equal(targetsSelf(roll),true)
  // A delayed Self Reaction stores an Actor ID but the trigger uses token IDs.
  const event={source:'Token.caster',recipients:tokens.map(t=>t.uuid),pending:tokens.map(t=>t.uuid)}
  const plan=role=>interposePlan(event,event.source,[{target:roll.roller}],['defend','x:interpose'],role,roll.roller)
  assert.deepEqual(plan('Initiator').from,['Token.guard'])
  assert.equal(plan('Recipient'),undefined)
})

test('Edition 45 · the selected linked token represents both roles, including GM correction',async t=>{
  const {eventRows,reactionToken}=await import('../src/scene-recipients.js')
  const {correctionLinks}=await import('../src/reaction-events.js')
  const {targeting}=await import('@mutts/core/library/targeting')
  const {tag}=await import('../../companion/tests/activation-fixture.ts')
  const previous={game:globalThis.game,canvas:globalThis.canvas,fromUuidSync:globalThis.fromUuidSync}
  t.after(()=>Object.assign(globalThis,previous))
  const actor={uuid:'Actor.mara'}, tokens=['north','south'].map(uuid=>({uuid,actor}))
  const rows=[{token:'north',doc:actor,aliasTokens:['south']},{token:'ally',doc:{uuid:'ally'}}]
  const rollCard={roller:actor.uuid,eventTags:['action'],degrees:15,effects:[{action:'damage'}]}
  const parent={id:'attack',visible:true,isContentVisible:true,flags:{mutts:{rollCard}}}
  const south=await selectionId(parent,'south')
  parent.flags.mutts.selectedRecipients={[south]:true,[await selectionId(parent,'ally')]:true}
  globalThis.canvas={scene:{tokens}}
  globalThis.game={user:{isGM:true},messages:new Map([['attack',parent]])}
  globalThis.fromUuidSync=id=>tokens.find(t=>t.uuid===id)
  const event=await reactionEvent(parent,rows)
  assert.equal(event.source,'south')
  assert.deepEqual(event.recipients,['south','ally'])
  assert.equal(reactionToken(actor,event).uuid,'south')
  const facts=eventRows(rows,event).map(row=>({key:row.token}))
  const skill={function:'Reaction',tags:['restriction.source-only','restriction.recipient-only','range.any','restriction.automatic'].map(id=>tag(id))}
  const rules=targeting(skill,{key:'watcher'},facts,false,event,true)
  assert.deepEqual(rules.expand([]),['south'])
  assert.deepEqual(rules.roles('south'),['Initiator','Recipient'])
  const child={id:'child'},roll={triggerMessage:'attack',roller:'guard'}
  for(const role of ['Initiator','Recipient']){
    const correction=await correctionLinks(child,roll,[],[{target:'south'}],rows,role)
    assert.equal(correction['flags.mutts.rollCard.linkTargets.'+await selectionId(child,'south')],role==='Initiator'?'all':south)
  }
})

test('Edition 46 · one Interpose merges successful Opposition only on confirmed replacement',async t=>{
  const {reactionTargets}=await import('../src/reaction-events.js')
  const {interposeTargets}=await import('../src/responses.js')
  const previous=globalThis.game
  t.after(()=>{globalThis.game=previous})
  const parent={id:'attack',flags:{mutts:{rollCard:{roller:'mara',fn:'Action'}}}}
  const event={source:'mara',recipients:['mara','rowan']}
  const to=await selectionId(parent,'guard')
  const ids=['a','b']
  const linkTargets=await reactionTargets(parent,event,{uuid:'guard'},event.recipients.map(target=>({target})),ids,'Recipient')
  const roll={triggerMessage:parent.id,fn:'Reaction',reactionRole:'Recipient',declaredTargets:ids,linkTargets,interpose:to,
    eventTags:['defend','x:interpose','x:automatic','x:recipient only'],effects:[{action:'degrees',tagName:'Defend'}]}
  const flags={rollCard:roll,selectedRecipients:{a:true,b:true}}
  const child={id:'child',visible:true,isContentVisible:true,flags:{mutts:flags}}
  globalThis.game={messages:[child]}
  const opposing=id=>reactionTotals(linkedRolls(parent),id).opposing
  for(const order of [ids,[...ids].reverse()]){
    flags.history=Object.fromEntries(order.map(id=>[id,{key:'child_0',selectionIds:[id],
      reactionValue:id==='a'?5:10,effectOutcome:'success'}]))
    const from=interposeTargets(child,roll)
    assert.deepEqual(new Set(from),new Set(Object.values(linkTargets)))
    parent.flags.mutts.redirects={child:{from,to}}
    assert.equal(opposing(to),10)
    assert.equal(opposing(linkTargets.a),0)
    assert.equal(opposing(linkTargets.b),0)
    assert.equal(opposing('bystander'),0)
    // A different Skill contributes separately, even on this same guard.
    const extra={...roll,eventTags:['oppose'],linkTargets:{a:to},effects:[]}
    globalThis.game.messages.push({...child,id:'extra',flags:{mutts:{rollCard:extra,history:{a:flags.history.a}}}})
    assert.equal(opposing(to),15)
    globalThis.game.messages.pop()
  }
})

test('Edition 46 · a delayed Defend still protects the pending recipient if the guard already resolved',t=>{
  const previous=globalThis.game
  t.after(()=>{globalThis.game=previous})
  const parent={id:'attack',flags:{mutts:{selectedRecipients:{guard:true,other:true},
    history:{guard:{key:'attack_0',effectOutcome:'success',selectionIds:['guard']}}}}}
  const roll={triggerMessage:parent.id,fn:'Reaction',delay:{released:true,targets:'now'},interpose:'guard',
    eventTags:['defend','x:interpose','x:recipient only'],linkTargets:{a:'other'},effects:[{action:'degrees',tagName:'Defend'}]}
  globalThis.game={messages:[{id:'child',visible:true,isContentVisible:true,flags:{mutts:{rollCard:roll,
    history:{a:{key:'child_0',selectionIds:['a'],reactionValue:10,effectOutcome:'success'}},selectedRecipients:{a:true}}}}]}
  const links=linkedRolls(parent)
  assert.equal(reactionTotals(links,'guard').opposing,0)
  assert.equal(45-reactionTotals(links,'other').opposing,35)
})

test('Edition 46 · intercepting a Reaction relinks the replacement to the original trigger only',async t=>{
  const {interposeLinks}=await import('../src/reaction-events.js')
  const previous=globalThis.game
  t.after(()=>{globalThis.game=previous})
  const attack={id:'attack',flags:{mutts:{rollCard:{roller:'mara',fn:'Action'}}}}
  const scene=['mara','rowan','guard'].map(token=>({token,doc:{uuid:token}}))
  const old=await selectionId(attack,'rowan'),to=await selectionId(attack,'guard')
  const reaction={id:'reaction',visible:true,isContentVisible:true,flags:{mutts:{}}}
  const removed=await selectionId(reaction,'rowan'),added=await selectionId(reaction,'guard')
  const messages=[reaction]
  messages.get=id=>id===attack.id?attack:undefined
  globalThis.game={messages}
  for(const [kind,total] of [['support','support'],['defend','opposing']]){
    const roll={triggerMessage:attack.id,roller:'rowan',eventTags:[kind,'x:recipient only'],effects:[],linkTargets:{[removed]:old}}
    reaction.flags.mutts={rollCard:roll}
    const changes=await interposeLinks(reaction,[removed],'guard',scene)
    assert.deepEqual(changes,{['flags.mutts.rollCard.linkTargets.'+removed]:new ForcedDeletion(),['flags.mutts.rollCard.linkTargets.'+added]:to})
    roll.linkTargets={[added]:changes['flags.mutts.rollCard.linkTargets.'+added]}
    reaction.flags.mutts.history={ok:{selectionIds:[added],effectOutcome:'success',reactionValue:20-5}}
    const links=linkedRolls(attack)
    assert.equal(reactionTotals(links,old)[total],0)
    assert.equal(reactionTotals(links,to)[total],15)
  }
})

test('Edition 46 · a second unrelated Trigger Tag cannot widen the eligible recipients of a mixed Action',async t=>{
  const {tag}=await import('../../companion/tests/activation-fixture.ts')
  const {emptyPlay}=await import('@mutts/core/domain/play')
  const {eventOffer}=await import('../src/reaction-events.js')
  const {targetOffer}=await import('../src/reaction-preview.js')
  const prior=globalThis.game
  t.after(()=>{globalThis.game=prior})
  globalThis.game={messages:[],user:{isActiveGM:true}}
  const scene=['caster','first','second','watcher'].map(token=>({token,doc:{uuid:token}}))
  const facts=scene.map(({token})=>({key:token,zone:1,state:emptyPlay().root}))
  const flags={rollCard:{roller:'caster',fn:'Action',skillId:'strike',degrees:10,
    eventTags:['action','damage','x:piercing','bane','x:blind'],
    effects:[{action:'damage',tagName:'Piercing'},{action:'condition.bane.blind',tagName:'Blind'}]},
    selectedRecipients:{},history:{}}
  const msg={id:'r',visible:true,isContentVisible:true,flags:{mutts:flags}}
  for(const target of ['first','second']){
    const id=await selectionId(msg,target)
    flags.selectedRecipients[id]=true
    for(const i of [0,1])flags.history[target+i]={key:'r_'+i,selectionIds:[id],
      effectOutcome:(i===0)===(target==='first')?'success':'failure'}
  }
  const event=await reactionEvent(msg,scene)
  for(const condition of ['success','failure']){
    const skill={id:'watch',name:'Watch',function:'Reaction',total:70,tags:[tag('trigger.on-x',{X:'Piercing'}),
      tag('trigger.on-reaction'),tag('restriction.if-'+condition),tag('restriction.automatic'),
      tag('restriction.recipient-only'),tag('effect.recover'),tag('range.any')]}
    const offer=eventOffer(msg,event,{uuid:'watcher'},skill,{state:emptyPlay().root,limits:{}})
    assert.ok(offer)
    assert.deepEqual(targetOffer(offer,facts.at(-1),facts,event,facts.map(f=>f.key)).value,[condition==='success'?'first':'second'])
  }
})

class ForcedDeletion {}
globalThis.foundry={data:{operators:{ForcedDeletion}}}

test('Edition 50 · a reconnecting owner notifies the GM when the client can answer offer queries',async t=>{
  const {registerResponses,controlledResponses}=await import('../src/responses.js')
  const {stableId}=await import('../src/card-history.js')
  const before={Hooks:globalThis.Hooks,game:globalThis.game,CONFIG:globalThis.CONFIG}
  t.after(()=>Object.assign(globalThis,before))
  const listeners={},init=[]
  globalThis.Hooks={once:(event,f)=>{if(event==='init')init.push(f)},on:(event,f)=>listeners[event]=f}
  globalThis.CONFIG={queries:{}}
  const gm={id:'gm',isActiveGM:true,isGM:true}
  const actor={uuid:'Actor.scout',testUserPermission:()=>true}
  const row={actor,doc:actor,entry:{id:'ability'}},message={id:'roll'}
  const owner={id:'p',active:true,query:async()=>{throw new Error('Connecting')}}
  const users=Object.assign([gm,owner],{activeGM:gm})
  globalThis.game={user:gm,users,ready:true,settings:{register(){}},messages:[],combat:{started:true}}
  registerResponses()
  init.forEach(fn=>fn())
  assert.deepEqual(await controlledResponses(message,[row]),[row])
  const signals=[]
  gm.query=async(name,data)=>signals.push([name,data])
  globalThis.game.user=owner
  await listeners.ready()
  assert.deepEqual(signals,[['mutts.reactionClientReady',{}]])
  globalThis.game.user=gm
  owner.query=async()=>[await stableId(JSON.stringify([message.id,actor.uuid,row.entry.id]))]
  assert.deepEqual(await controlledResponses(message,[row]),[])
  globalThis.game.ready=false
  await new Promise(resolve=>globalThis.setTimeout(resolve,85))
})
