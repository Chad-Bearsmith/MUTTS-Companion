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
