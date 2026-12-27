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
    const allowed=()=>eligibleEvent(trigger,event,roller,skill)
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
  const offer=(id)=>eligibleEvent(message,{source:'t',recipients:['t']},{uuid:'Actor.a'},
    {function:'Reaction',id:'s',tags:[tag('trigger.on-move'),tag('restriction.automatic'),tag('restriction.'+id,{N:'5'})]},scope)
  assert.equal(offer('if-wounded'),false)
  assert.equal(offer('if-defeated'),false)
  scope.state.damage=49
  assert.equal(offer('if-wounded'),true)
  assert.equal(offer('over-n-10-wounded'),false)
  scope.state.damage=50
  assert.equal(offer('over-n-10-wounded'),true)
  scope.state.defeated=true
  assert.equal(offer('if-defeated'),true)
  assert.equal(offer('if-not-defeated'),false)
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
  assert.deepEqual(update,{[path+'-=old']:null,[path+await selectionId(child,'other')]:await selectionId(parent,'other'),[path+await selectionId(child,'s')]:'all'})
})
