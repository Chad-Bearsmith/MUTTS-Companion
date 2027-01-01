import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyPlay, emptyEntityPlay } from '@mutts/core/domain/play'
import { conditionPin } from '../src/library/core.ts'
import { emptySheet } from '@mutts/core/domain/sheet'
import {
  applyCommand,
  initiativeRows,
  stamina,
  targetDetails,
  type Room,
  type Participant,
  type OrderCommand,
} from '../src/shared/model.ts'

import { combatProjection } from '../src/library/environment.ts'
import { isEffectActive } from '@mutts/core/library/skill-totals'
import { startTasks, finish } from '../src/shared/turn-review.ts'

function deploy(room: Room, zone = 1) {
  const a = room.actors.find((a) => a.id === room.turn)!
  applyCommand(room, 'gm', {
    type: 'turn-task',
    id: a.id,
    revision: a.revision,
    round: 1,
    action: 'deploy',
    choice: { selected: [], pool: 'parent' },
    placement: { zone, children: {} },
  })
}
function participant(name: string) {
  const sheet = emptySheet()
  sheet.stamina.total = 51
  sheet.health.total = 50
  return {
    id: crypto.randomUUID(),
    name,
    revision: 1,
    createdAt: '',
    updatedAt: '',
    sheet,
    play: emptyPlay(),
    initiative: 0,
    pendingInitiative: true,
    surprise: false,
    tie: 0,
    targets: {},
  } satisfies Participant
}
function encounter(...actors: Participant[]): Room {
  return { actors, turn: null, round: 1, gmKey: 'gm', owners: {}, numbers: {}, revision: 1 }
}
function order(room: Room, mode: OrderCommand['mode']): OrderCommand {
  return {
    type: 'order',
    mode,
    entries: initiativeRows(room.actors, mode).map(({ id, revision, initiative, surprise, tie }) => ({
      id,
      revision,
      initiative,
      surprise,
      tie,
    })),
  }
}

// Combat · Initiative, Deployment and Surprise
test('only the GM can start with a complete, current roster. Editing preserves zero, Surprise and unused modifiers', () => {
  const a = participant('A'),
    b = participant('B'),
    room = encounter(a, b)
  a.play.root.nextMode = 'Advantage'
  const start = order(room, 'start')
  Object.assign(start.entries[0], { roll: { raw: 63, mode: 'Ordinary' }, initiative: 15 })
  Object.assign(start.entries[1], { surprise: true, tie: 3 })
  assert.throws(() => applyCommand(room, 'gm', { type: 'advance' }), /Initiative/)
  assert.throws(() => applyCommand(room, 'guest', start), /GM/)
  assert.throws(() => applyCommand(room, 'gm', { ...start, entries: start.entries.slice(1) }), /Initiative/)
  assert.throws(
    () => applyCommand(room, 'gm', { ...start, entries: [start.entries[0], { ...start.entries[1], revision: 0 }] }),
    /combatants/,
  )
  assert.equal(room.turn, null)
  assert.equal(a.play.root.nextMode, 'Advantage')
  assert.throws(
    () =>
      applyCommand(room, 'gm', {
        ...start,
        entries: [start.entries[0], { ...start.entries[1], roll: { raw: 63, mode: 'Ordinary' } }],
      }),
    /Initiative roll/,
  )
  assert.equal(a.play.root.nextMode, 'Advantage')
  applyCommand(room, 'gm', start)
  assert.equal(a.play.root.nextMode, undefined)
  assert.equal(room.turn, a.id)
  assert.equal(b.initiative, 0)
  assert.equal(b.pendingInitiative, undefined)
  b.play.root.nextMode = 'Disadvantage'
  const edit = order(room, 'edit')
  edit.entries[0].initiative = -1
  applyCommand(room, 'gm', edit)
  assert.equal(room.turn, a.id)
  assert.equal(b.tie, 3)
  assert.equal(b.play.root.nextMode, 'Disadvantage')
  const c = participant('C')
  room.actors.push(c)
  assert.throws(() => applyCommand(room, 'gm', { type: 'advance' }), /Initiative/)
  const late = order(room, 'arrivals')
  assert.deepEqual(
    late.entries.map((r) => r.id),
    [c.id],
  )
  late.entries[0].initiative = 30
  applyCommand(room, 'gm', late)
  assert.equal(room.turn, a.id)
  assert.throws(()=>applyCommand(room,'gm',{type:'advance'}),/Deployment/)
  applyCommand(room,'gm',{type:'turn-task', action:'deploy',id:c.id,revision:c.revision,round:1,
    placement:{zone:2,children:{}},choice:{selected:[],pool:'parent'}})
  assert.equal(room.actors.find(row=>row.id===c.id)?.position,2)
  deploy(room)
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(room.turn, b.id)
  assert.equal(room.round, 1)
  deploy(room)
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(room.round, 2)
  assert.equal(room.turn, b.id)
})

// Combat Rules · Action Point Threshold (R09)
test('Deployment clears AP, then ordinary turns cap only the outgoing pool, including a zero threshold', () => {
  const a = participant('A'),
    b = participant('B'),
    room = encounter(a, b)
  a.play.root.ap = 9
  b.play.root.ap = 8
  b.play.root.apThreshold = 0
  applyCommand(room, 'gm', order(room, 'start'))
  assert.equal(a.play.root.ap, 0)
  deploy(room)
  assert.equal(a.play.root.ap, 0)
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(a.play.root.ap, 0)
  assert.equal(b.play.root.ap, 0)
  assert.equal(room.turn, b.id)
  deploy(room)
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(b.play.root.ap, 0)
  assert.equal(room.round, 3)
  assert.equal(room.turn, a.id)
  const staminaRoll = startTasks(a).rolls[0]
  const cmd = {
    type: 'turn-task' as const,
    id: a.id,
    revision: a.revision,
    round: 3,
    action: 'complete' as const,
    key: staminaRoll.key,
    entry: { raw: 42, mode: 'Ordinary' },
  }
  assert.throws(() => applyCommand(room, 'gm', { type: 'advance' }), /start/)
  assert.throws(() => applyCommand(room, 'guest', cmd), /owner/)
  applyCommand(room, 'gm', cmd)
  assert.throws(() => applyCommand(room, 'gm', cmd), /turn/)
  a.play.root.ap = 9
  b.play.root.ap = 8
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(a.play.root.ap, 6)
  assert.equal(b.play.root.ap, 8)
  applyCommand(room, 'gm', { ...cmd, id: b.id, revision: b.revision, key: startTasks(b).rolls[0].key })
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(b.play.root.ap, 0)
  assert.equal(room.round, 4)
})

test('AP retention uses Stamina penalties and bonuses and excludes Initiative-only effects', () => {
  const a = participant('A'),
    room = encounter(a)
  const effect = { current: 20, static: false, baseline: null, active: true, source: 'Spell' }
  a.play.root.effects = [
    {
      ...effect,
      id: crypto.randomUUID(),
      name: 'Boost Initiative',
      kind: 'Boon',
      catalog: { ...conditionPin, definitionId: 'condition.boon.boost-initiative' },
    },
    {
      ...effect,
      id: crypto.randomUUID(),
      name: 'Hinder Stamina',
      kind: 'Bane',
      target: 'skill:stamina',
      catalog: { ...conditionPin, definitionId: 'condition.bane.hinder-x' },
    },
    {
      ...effect,
      id: crypto.randomUUID(),
      name: 'Boost Stamina',
      kind: 'Boon',
      current: 10,
      target: 'skill:stamina',
      catalog: { ...conditionPin, definitionId: 'condition.boon.boost-x' },
    },
  ]
  assert.equal(stamina(a), 61)
  assert.equal(stamina(a, false), 41)
  applyCommand(room, 'gm', order(room, 'start'))
  deploy(room)
  applyCommand(room, 'gm', { type: 'advance' })
  applyCommand(room, 'gm', { type: 'turn-task', action: 'complete', round: 3, id: a.id,
    revision: a.revision, key: startTasks(a).rolls[0].key, entry: {raw: 42, mode: 'Ordinary'} })
  a.play.root.ap = 12
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(a.play.root.ap, 5)
})

// Recovering from Defeated · Critical Failure
test('only removal excludes an otherwise valid Defeated recipient', () => {
  const a = participant('A')
  a.play.root.defeated = true
  assert.deepEqual(targetDetails([a]), [{ key: a.id, name: a.name }])
  a.play.root.recoveryLocked = true
  assert.deepEqual(targetDetails([a]), [])
})

import { tag } from './activation-fixture.ts'
import { begin, endTasks, skillsFor, due } from '../src/shared/turn-review.ts'
import { emptyIndependentBuild } from '@mutts/core/domain/sheet'
import { resolveCorePlay } from '../src/library/core.ts'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { fresh } from '../src/library/stunting.ts'

// SRD · Deployment Round, Summon, Detached, Revive, Autonomous and Surprise.
test('deployment validates zones and declarations before applying Revive. A removed Summon cannot act or be targeted', () => {
  const a = participant('Rowan'),
    b = participant('Wolf')
  b.sheet.sheetType = 'enemy'
  const room = encounter(a, b)
  const pet = {
    id: crypto.randomUUID(),
    name: 'Ashwing',
    description: '',
    function: 'Independent' as const,
    total: 50,
    buildPoints: 100,
    entity: emptyIndependentBuild(),
    tags: [
      tag('independent.summon'),
      tag('independent.detached'),
      tag('independent.revive'),
      tag('independent.autonomous-n', { N: '2' }),
    ],
  }
  const other = {
    ...pet,
    id: crypto.randomUUID(),
    name: 'Sentry',
    tags: [tag('independent.summon'), tag('independent.x-summon', { X: 'Exhausting 2' })],
  }
  a.sheet.skills = [pet, other]
  a.sheet.flaws=[{id:crypto.randomUUID(),name:'Bond',description:'',flawPoints:null,magnitude:5,
    tags:[tag('flaw.n-when-summon',{N:'5'}),tag('flaw.n-when-summon-x',{N:'5',X:'Ashwing'})],
    bane:tag('flaw-bane.hinder-x',{X:'Health'})}]
  a.play = resolveCorePlay(a.play, a.sheet)
  a.play.independent[0].state.damage = 12
  a.play.independent[0].state.ap = 1
  const start = order(room, 'start')
  start.entries[0].surprise = true
  applyCommand(room, 'gm', start)
  const placement = { zone: 2, children: { [pet.id]: 3, [other.id]: null } }
  const cmd = {
    type: 'turn-task' as const,
    action: 'deploy' as const,
    round: 1,
    id: a.id,
    revision: a.revision,
    placement,
    choice: { selected: [], pool: 'parent' },
  }
  assert.throws(
    () => applyCommand(room, 'gm', { ...cmd, placement: { zone: 2, children: { [pet.id]: 3, [other.id]: 2 } } }),
    /Sentry/,
  )
  assert.equal(a.play.independent[0].state.damage, 12)
  assert.equal(a.play.root.flawEvents?.length??0,0)
  applyCommand(room, 'gm', cmd)
  assert.equal(a.play.independent[0].state.damage, 0)
  assert.deepEqual(a.play.root.flawEvents?.map(e=>e.source),['Ashwing','Ashwing'])
  assert.equal(a.play.independent[0].state.ap, 0)
  assert(!targetDetails(room.actors).some((t) => t.name.includes('Sentry')))
  applyCommand(room, 'gm', { type: 'advance' })
  for (const zone of [2, 3])
    assert.throws(
      () => applyCommand(room, 'gm', { ...cmd, id: b.id, revision: b.revision, placement: { zone, children: {} } }),
      /Zone/,
    )
  deploy(room)
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(room.round, 2)
  assert.equal(a.play.independent[0].state.ap, 2)
  a.play.independent[0].state.ap = 1
  begin(room)
  assert.equal(a.play.independent[0].state.ap, 1)
})

// Combat Rules · Recurring, Regenerate, Compel and Disable.
test('start steps settle once in either order. End review is a preview until advancement', () => {
  const a = participant('Rowan'),
    room = encounter(a)
  a.play.root.damage = 20
  a.play.root.effects = ['bane.recurring-x', 'boon.regenerate', 'bane.disable-x', 'bane.compel-x'].map((id, i) => ({
    id: crypto.randomUUID(),
    name: ['Recurring Fire', 'Regenerate', 'Disable Jab', 'Compel Help'][i],
    variable: ['Fire', '', 'Jab', 'Help'][i],
    current: [5, 3, 2, 3][i],
    kind: id.startsWith('bane') ? 'Bane' : 'Boon',
    static: false,
    baseline: null,
    active: true,
    source: 'Spell',
    catalog: { ...conditionPin, definitionId: 'condition.' + id },
  }))
  applyCommand(room, 'gm', order(room, 'start'))
  deploy(room)
  applyCommand(room, 'gm', { type: 'advance', fulfilled: [endTasks(a).compel[0].task] })
  assert.equal(room.round, 3)
  assert.deepEqual(a.play.root.effects.map(e => e.current), [5, 3, 2, 3])
  const start = startTasks(a)
  for (const key of [start.effects[1].task, start.effects[0].task, start.rolls[0].key]) {
    const cmd = {
      type: 'turn-task' as const,
      action: 'complete' as const,
      round: 3,
      id: a.id,
      revision: a.revision,
      key,
      entry: { raw: 30, mode: 'Ordinary' },
    }
    applyCommand(room, 'gm', cmd)
    assert.throws(() => applyCommand(room, 'gm', { ...cmd, revision: a.revision }), /roll/)
  }
  assert.equal(a.play.root.damage, 22)
  a.play.root.ap = 10
  const review = endTasks(a)
  assert.equal(review.disable[0].after, 1)
  assert.equal(a.play.root.effects[2].current, 2)
  assert.equal(a.play.root.ap, 10)
  applyCommand(room, 'gm', { type: 'advance', fulfilled: [review.compel[0].task] })
  assert.equal(a.play.root.ap, 6)
  assert.deepEqual(
    a.play.root.effects.map((e) => e.current),
    [5, 3, 1, 2],
  )
})

test('Deployment · Pass only settles the chosen Skill. The free use is owner-only and cannot target opponents', () => {
  const a = participant('Rowan'),
    b = participant('Hound'),
    room = encounter(a, b)
  b.sheet.sheetType = 'enemy'
  room.owners[a.id] = 'seat'
  a.sheet.skills = ['Charm', 'Wind'].map((name) => ({
    id: crypto.randomUUID(),
    function: 'Action',
    name,
    description: '',
    buildPoints: 50,
    total: 50,
    tags: [tag('unique.deployment')],
  }))
  applyCommand(room, 'gm', order(room, 'start'))
  for (const actor of [a, b]) {
    deploy(room, actor === a ? 1 : 2)
    assert.equal(room.turn, actor.id)
    applyCommand(room, 'gm', { type: 'advance' })
  }
  assert.equal(room.round, 1)
  const [first, second] = skillsFor(a)
  const pass = {
    type: 'turn-task' as const,
    action: 'pass' as const,
    id: a.id,
    revision: a.revision,
    round: 1,
    key: first.key,
  }
  assert.throws(() => applyCommand(room, 'other', pass), /owner/)
  applyCommand(room, 'seat', pass)
  assert.deepEqual(
    skillsFor(a).map((s) => s.available),
    [false, true],
  )
  const pay = {
    type: 'combat-pay' as const,
    id: a.id,
    skill: second.skill.id,
    payment: 'deployment',
    useId: crypto.randomUUID(),
    pool: 'parent',
    stunt: fresh(),
    targets: [a.id],
    damageId: '',
  }
  assert.throws(() => applyCommand(room, 'seat', { ...pay, targets: [b.id] }), /ally/)
  applyCommand(room, 'seat', pay)
  assert.equal(a.play.root.ap, 0)
  assert.throws(() => applyCommand(room, 'seat', pay), /unavailable/)
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(room.round, 3)
})

test('Delayed N · ordinary Skills hold targets, costs and rolls through release until the last recipient resolves', () => {
  const a = participant('Rowan'),
    room = encounter(a)
  room.round = 3
  a.play.root.ap = 3
  const skill = {
    id: crypto.randomUUID(),
    name: 'Echo',
    function: 'Action' as const,
    total: 50,
    description: '',
    buildPoints: 50,
    tags: [tag('effect.recover'), tag('restriction.delayed-n', { N: '1' })],
  }
  a.sheet.skills = [skill]
  applyCommand(room, 'gm', order(room, 'start'))
  const useId = crypto.randomUUID()
  const use = { id: a.id, skill: skill.id, targets: [a.id], useId }
  applyCommand(room, 'gm', {
    ...use,
    type: 'combat-pay',
    payment: 'ap',
    pool: 'parent',
    stunt: fresh(),
    timing: { when: 'after', deferred: false },
    assistedRemove: true,
    entry: { raw: 35, mode: 'Ordinary' },
    damageId: '',
  })
  assert.equal(a.play.root.ap, 2)
  assert.equal(due(a, 3, 'start').length, 0)
  assert(isPlayState(a.play, a.sheet))
  assert.throws(() => applyCommand(room, 'gm', { type: 'release-delay', ...use }), /timing/)
  room.round = 4
  begin(room)
  assert.equal(due(a, 4, 'start').length, 1)
  applyCommand(room, 'gm', { type: 'release-delay', ...use })
  assert.equal(due(a, 4, 'start').length, 1)
  assert.throws(()=>applyCommand(room, 'gm', {
    type: 'combat-resolve', ...use,
    input: {target:a.id,fdos:15,bindings:{},mode:'table'},
  }),/declared target/)
  applyCommand(room, 'gm', {
    type: 'combat-resolve',
    ...use,
    input: { target: a.id, fdos: 15, bindings: {}, mode: 'apply' },
  })
  assert.equal(due(a, 4, 'start').length, 0)
  assert.equal(a.play.root.ap, 2)
})

// Delayed N X applies the already calculated Magnitude on the caster's later turn.
test('Delayed Boons survive the paid receipt and apply only once when due', () => {
  const a = participant('Caster'),
    b = participant('Recipient'),
    room = encounter(a, b)
  room.round = 3
  a.play.root.ap = 3
  const delayed = { ...tag('boon.delayed-n-x', { N: '1', X: 'Regenerate' }), nestedTag: tag('boon.regenerate') }
  const skill = {
    id: crypto.randomUUID(),
    name: 'Echo',
    function: 'Action' as const,
    total: 50,
    description: '',
    buildPoints: 50,
    tags: [tag('effect.bolster'), delayed],
  }
  a.sheet.skills = [skill]
  applyCommand(room, 'gm', order(room, 'start'))
  const use = { id: a.id, skill: skill.id, useId: crypto.randomUUID() }
  applyCommand(room, 'gm', {
    ...use,
    targets: [b.id],
    type: 'combat-pay',
    payment: 'ap',
    pool: 'parent',
    stunt: fresh(),
    assistedRemove: true,
    entry: { raw: 35, mode: 'Ordinary' },
    damageId: '',
  })
  applyCommand(room, 'gm', {
    type: 'combat-resolve',
    ...use,
    input: { target: b.id, fdos: 15, bindings: {}, mode: 'apply' },
  })
  assert(isPlayState(a.play, a.sheet))
  assert.equal(b.play.root.effects.length, 0)
  assert.equal(startTasks(a).delayed.length, 0)
  room.round++
  begin(room)
  const key = startTasks(a).delayed[0].id
  const cmd = { type: 'turn-task' as const, id: a.id, revision: a.revision, round: 4, action: 'complete' as const, key }
  applyCommand(room, 'gm', cmd)
  assert.equal(b.play.root.effects[0].current, 3)
  assert.equal(startTasks(a).delayed.length, 0)
  assert.throws(() => applyCommand(room, 'gm', cmd))
})

test('Movement · one adjacent step, one AP, authoritative owner and revision, including Immobile',()=>{
 const a:Participant=participant('Scout'), room=encounter(a)
 room.round=2;room.turn=a.id;room.owners[a.id]='player'
 a.position=2;a.play!.root.ap=2
 const step=(to:number,revision=a.revision,user='player')=>applyCommand(room,user,{type:'turn-task',action:'move',round:2,id:a.id,revision,to})
 assert.throws(()=>step(3),/Start of Turn/)
 assert.equal(a.play!.root.ap,2)
 assert.equal(a.position,2)
 a.review={done:startTasks(a).rolls.map(r=>r.key)}
 assert.throws(()=>step(4),/adjacent/)
 assert.throws(()=>step(3,a.revision,'other'),/owner/)
 assert.equal(a.play!.root.ap,2)
 a.play!.root.effects.push({id:crypto.randomUUID(),name:'Immobile',kind:'Bane',static:false,baseline:null,source:'Web',active:true,current:1,catalog:{...conditionPin,definitionId:'condition.bane.immobile'}})
 const rev=a.revision
 step(3)
 assert.equal(a.position,2)
 assert.equal(a.play!.root.ap,1)
 assert.equal(a.play!.root.effects.filter(e=>e.current>0).length,0)
 assert.throws(()=>step(3,rev),/turn/)
 step(3)
 assert.equal(a.position,3)
 assert.equal(a.play!.root.ap,0)
 assert.throws(()=>step(2),/AP/)
})

test('Deployment · arriving in a normal round preserves the active turn and its AP', () => {
  const first = participant('First'), late = participant('Late')
  const room = encounter(first)
  Object.assign(first, { position: 4 })
  applyCommand(room, 'gm', order(room, 'start'))
  assert.equal(room.actors[0].position, undefined)
  deploy(room)
  applyCommand(room, 'gm', { type:'advance' })
  assert.equal(room.round, 3)
  first.play.root.ap = 9
  room.actors.push(late)
  applyCommand(room, 'gm', order(room, 'arrivals'))
  assert.throws(() => applyCommand(room, 'gm', {type:'advance'}), /Deployment/)
  const cmd = {type:'turn-task', action:'deploy',id:late.id,revision:late.revision,round:3,
    placement:{zone:3,children:{}},choice:{selected:[],pool:'parent'}} as const
  applyCommand(room, 'gm', {...cmd,choice:{selected:[],pool:'parent'}})
  assert.equal(room.actors[1].position, 3)
  assert.equal(room.turn, first.id)
  assert.equal(first.play.root.ap, 9)
  assert.throws(() => applyCommand(room, 'gm', {...cmd,revision:late.revision,choice:{selected:[],pool:'parent'}}))
})

import {reactionEvents,reactionLinks} from '../src/shared/targets.ts'
import {reactionTotals} from '@mutts/core/library/reactions'
import {responses, waitingOn} from '../src/shared/responses.ts'
import {environmentalEffect,newZone,zonePlay} from '../src/library/environment.ts'

test('SRD 42 · nested paid Reactions wait, apply once in LIFO order and survive reconnect',()=>{
  const source=participant('Bog Hound'),target=participant('Rowan'),ally=participant('Bramble')
  const room=encounter(source,target,ally)
  room.round=3
  for(const actor of room.actors){ actor.play!.root.ap=3; actor.position=2; actor.review={children:{}} }
  const skill=(name:string,total:number,...tags:string[])=>({
    id:crypto.randomUUID(),name,description:'',function:name==='Vicious Bite'?'Action' as const:'Reaction' as const,
    total,buildPoints:null,tags:tags.map(id=>tag(id)),
  })
  source.sheet.skills=[skill('Vicious Bite',82,'effect.attack','damage.piercing','range.same-zone')]
  target.sheet.skills=[skill('Defend',80,'trigger.on-attack','opposition.defend','restriction.reactive','range.self-only')]
  ally.sheet.skills=[skill('Disrupt',62,'trigger.on-defend','opposition.oppose','restriction.source-only','range.any')]
  applyCommand(room,'gm',order(room,'start'))
  const use=(a:typeof source,t:typeof source,raw:number,triggerId?:string)=>{
    const useId=crypto.randomUUID()
    applyCommand(room,'gm',{type:'combat-pay',id:a.id,skill:a.sheet.skills[0].id,useId,triggerId,
      payment:'ap',pool:'parent',targets:[t.id],stunt:fresh(),assistedRemove:true,entry:{raw,mode:'Ordinary'},
      damageId:a.sheet.skills[0].tags.find(t=>t.category==='Damage')?.id??''})
    return useId
  }
  const resolve=(a:typeof source,t:typeof source,fdos:number)=>{
    const paid=a.play.root.skillUses![0]
    const linked=reactionTotals(reactionLinks(room.actors,paid,a.id),t.id)
    applyCommand(room,'gm',{type:'combat-resolve',id:a.id,skill:paid.id,useId:paid.useId,
      input:{target:t.id,fdos,bindings:{},mode:'apply',linked,...linked}})
  }
  assert.equal(responses(room.actors,3).length,0)
  const id=use(source,target,37)
  assert.equal(responses(room.actors,3).length,1)
  const defend=use(target,target,60,id)
  assert.throws(()=>resolve(source,target,45),/Reaction/)
  use(ally,target,54,defend)
  assert.throws(()=>resolve(target,target,20),/Reaction/)
  resolve(ally,target,8)
  resolve(target,target,12)
  assert(isPlayState(target.play,target.sheet))
  const linked=reactionLinks(structuredClone(room.actors),source.play.root.skillUses![0],source.id)
  assert.equal(reactionTotals(linked,target.id).opposing,12)
  assert.equal(reactionTotals(linked,ally.id).opposing,0)
  assert.throws(()=>use(target,target,60,id),/trigger/)
  assert.throws(()=>resolve(source,target,45),/adjustments/)
  resolve(source,target,33)
  assert.equal(target.play.root.damage,33)
  assert.deepEqual(room.actors.map(a=>a.play!.root.ap),[2,2,2])
})

test('SRD 42 · Environmental Recurring Fire has no entry or exit trigger and no immediate Damage',()=>{
  const actor=participant('Rowan')
  const zone={...newZone('Wildfire'),coverage:[2,3],effects:[environmentalEffect('condition.bane.recurring-x',10,'Fire')]}
  const react={id:crypto.randomUUID(),name:'Watch',function:'Reaction' as const,description:'',total:40,buildPoints:null,tags:[tag('trigger.on-all')]}
  for(const position of [2,3,4]){
    actor.play=zonePlay(actor.play,[zone],position)
    assert.deepEqual(reactionEvents([actor],3,react,actor.id),[])
    assert.equal(actor.play.root.damage,0)
    assert.equal(startTasks(actor).effects.length,position===4?0:1)
  }
})

test('Reaction Skills · Guided movement stays committed through Pass and spends AP exactly once',()=>{
  const a:Participant=participant('Scout'), room=encounter(a)
  room.round=3
  room.turn=a.id
  a.position=2
  a.play!.root.ap=2
  a.review={reactionMode:'Guided',done:startTasks(a).rolls.map(r=>r.key)}
  a.sheet!.skills=[{id:crypto.randomUUID(),name:'Step',function:'Reaction',description:'',total:40,buildPoints:null,
    tags:['trigger.on-move','effect.recover','range.self-only'].map(id=>tag(id))}]
  const command=()=>({type:'turn-task' as const,id:a.id,revision:a.revision,round:3})
  const step=()=>applyCommand(room,'gm',{...command(),action:'move',to:3})
  const finish=()=>applyCommand(room,'gm',{...command(),action:'finish-step'})
  step()
  assert.throws(()=>finish(),/Awaiting Reaction/)
  assert.throws(()=>applyCommand(room,'gm',{...command(),action:'finish-step',...{cancel:true}}))
  assert.equal(a.position,2)
  assert.equal(a.play!.root.ap,1)
  assert.throws(step,/Awaiting Reaction/)
  const offer=responses(room.actors,3)[0]
  applyCommand(room,'gm',{...command(),action:'reaction-pass',key:offer.key})
  assert.equal(responses(room.actors,3).length,0)
  finish()
  assert.equal(a.position,3)
  assert.equal(a.play!.root.ap,1)
  assert.equal(responses(room.actors,3)[0].stage,'After Resolution')
  assert.throws(()=>finish(),/already finished/)
})

test('Action Points · Stamina resumes from the recorded roll and awards AP only once',()=>{
  const a:Participant=participant('Scout'), room=encounter(a)
  room.round=3
  Object.assign(a,{review:{reactionMode:'Assisted'}})
  room.turn=a.id
  a.position=2
  a.play!.root.ap=0
  a.sheet!.skills=[{id:crypto.randomUUID(),name:'Second Wind',function:'Reaction',description:'',total:40,buildPoints:null,
    tags:['trigger.on-stamina','effect.support','unique.innate','range.self-only'].map(id=>tag(id))}]
  const key=startTasks(a).rolls[0].key
  const command=()=>({type:'turn-task' as const,id:a.id,revision:a.revision,round:3,action:'complete' as const,key})
  applyCommand(room,'gm',{...command(),entry:{raw:42,mode:'Ordinary'}})
  assert.equal(a.review?.reactionTask?.roll?.deg,9)
  assert.equal(a.play!.root.ap,0)
  applyCommand(room,'gm',command())
  assert.equal(a.play!.root.ap,3)
  assert.throws(()=>applyCommand(room,'gm',command()))
  assert.equal(a.play!.root.ap,3)
})

// SRD 42 · Trigger timing, [Automatic], [If Targeted] and [Interpose].
function reactionEncounter(...tags:string[]){
  const a=participant('Bog Hound'),b=participant('Rowan'),c=participant('Guard')
  const room=encounter(a,b,c)
  room.round=3
  for(const actor of room.actors){actor.play!.root.ap=3;actor.position=2;actor.review={children:{}}}
  room.owners[b.id]='player'
  const skill=(name:string,total:number,...keys:string[])=>({
    id:crypto.randomUUID(),name,description:'',function:name==='Bite'?'Action' as const:'Reaction' as const,
    total,buildPoints:null,tags:keys.map(id=>tag(id)),
  })
  a.sheet.skills=[skill('Bite',82,'effect.attack','damage.piercing','range.same-zone')]
  b.sheet.skills=[skill('Watch',80,...tags)]
  applyCommand(room,'gm',order(room,'start'))
  const pay=(actor:typeof a,raw:number,target:typeof a,triggerId?:string)=>({
    type:'combat-pay' as const,id:actor.id,skill:actor.sheet.skills[0].id,useId:crypto.randomUUID(),triggerId,
    payment:'ap',pool:'parent',targets:[target.id],stunt:fresh(),assistedRemove:true as const,
    entry:{raw,mode:'Ordinary'},damageId:actor.sheet.skills[0].tags.find(t=>t.category==='Damage')?.id??'',
  })
  const bite=pay(a,37,b)
  return {a,b,c,room,skill,bite,pay,offers:()=>responses(room.actors,3),
    command:()=>({type:'turn-task' as const,id:a.id,revision:a.revision,round:3})}
}

test('Automatic Critical retains the player’s die until the GM settles the payment once',()=>{
  const {a,b,room,bite,pay}=reactionEncounter('trigger.on-attack','opposition.defend','restriction.reactive','restriction.automatic','range.self-only')
  applyCommand(room,'gm',bite)
  const request=pay(b,22,b,bite.useId)
  assert.throws(()=>applyCommand(room,'player',{...request,entry:{...request.entry,choice:'No Effort'},payment:'critical'}),/Only the GM/)
  applyCommand(room,'player',request)
  assert.equal(b.play.root.skillUses?.length??0,0)
  assert.equal(room.actors[1].review?.gmRoll?.degrees,58)
  const decision={type:'gm-critical' as const,id:b.id,useId:request.useId,choice:'No Effort'}
  assert.throws(()=>applyCommand(room,'player',decision),/Only the GM/)
  assert.throws(()=>applyCommand(room,'gm',{type:'combat-resolve',id:a.id,skill:bite.skill,useId:bite.useId,input:{mode:'apply',fdos:45,target:b.id,bindings:{}}}),/Awaiting GM/)
  applyCommand(room,'gm',decision)
  assert.equal(b.play.root.skillUses?.[0].roll?.choice,'No Effort')
  assert.equal(b.play.root.ap,3)
  assert.throws(()=>applyCommand(room,'gm',decision),/pending roll/)
})

test('Automatic Critical failure only offers Overextended Effort when payment leaves AP',()=>{
  for(const ap of [1,2]){
    const {a,b,room,bite,pay}=reactionEncounter('trigger.on-attack','opposition.defend','restriction.reactive','restriction.automatic','range.self-only')
    b.play.root.ap=ap
    applyCommand(room,'gm',bite)
    const request=pay(b,100,b,bite.useId)
    applyCommand(room,'player',request)
    const decision={type:'gm-critical' as const,id:b.id,useId:request.useId,choice:'Overextended Effort'}
    assert.equal(room.actors[1].review?.gmRoll?.options.includes(decision.choice),ap>1)
    if(ap===1)assert.throws(()=>applyCommand(room,'gm',decision),/Critical outcome/)
    applyCommand(room,'gm',ap>1?decision:{...decision,choice:'Fail Miserably'})
    assert.equal(b.play.root.ap,0)
    assert.equal(b.play.root.skillUses?.[0].paymentReceipt?.includes('Overextended Effort −1 AP'),ap>1)
    assert.equal(a.play.root.ap,2)
  }
})

test('A lone final result Reaction sees movement, Immobile and Stamina, and cannot be skipped in Manual',()=>{
  for(const result of ['move','stamina','immobile']){
    const {a,command,room,offers}=reactionEncounter(result==='stamina'?'trigger.on-stamina':'trigger.on-move',
      'effect.recover','restriction.reactive','restriction.if-success','range.any','restriction.automatic')
    applyCommand(room,'gm',{...command(),action:'reaction-mode',mode:'Manual'})
    if(result==='immobile')a.play.root.effects.push({id:crypto.randomUUID(),name:'Immobile',kind:'Bane',static:false,baseline:null,
      source:'Web',active:true,current:1,catalog:{...conditionPin,definitionId:'condition.bane.immobile'}})
    if(result==='stamina')applyCommand(room,'gm',{...command(),action:'complete',key:startTasks(a).rolls[0].key,entry:{raw:42,mode:'Ordinary'}})
    else {room.actors[0].review!.done=startTasks(a).rolls.map(r=>r.key);applyCommand(room,'gm',{...command(),action:'move',to:3})}
    assert.equal(offers().length,result==='immobile'?0:1)
    if(result==='stamina')assert.throws(()=>applyCommand(room,'gm',{type:'advance'}),/Awaiting Reaction/)
  }
})

test('Interpose rechecks If Targeted against the guard, preserving the declaration',()=>{
  const {a,b,c,room,skill,bite,pay,offers}=reactionEncounter('trigger.on-attack','effect.recover','restriction.if-targeted','range.self-only')
  c.sheet.skills=[skill('Block',80,'trigger.on-attack','opposition.defend','unique.interpose','range.any')]
  applyCommand(room,'gm',bite)
  assert.ok(offers().some(r=>r.actor===b))
  const guard=pay(c,60,b,bite.useId)
  applyCommand(room,'gm',{...guard,interpose:true})
  applyCommand(room,'gm',{type:'combat-resolve',id:c.id,skill:guard.skill,useId:guard.useId,input:{target:b.id,mode:'apply',fdos:20,bindings:{}}})
  assert.equal(offers().length,0)
  assert.deepEqual(a.play.root.skillUses?.[0].declared,[b.id])
  applyCommand(room,'gm',{type:'combat-resolve',id:a.id,skill:bite.skill,useId:bite.useId,input:{target:c.id,mode:'apply',fdos:25,bindings:{},opposing:20,linked:{opposing:20,support:0}}})
  assert.equal(c.play.root.damage,25)
  assert.equal(offers().length,0)
})

test('Guided Pass All checks ownership and never passes a mandatory response',()=>{
  const {a,b,c,room,skill,bite,offers}=reactionEncounter('trigger.on-attack','opposition.defend','range.self-only')
  c.sheet.skills=[skill('Guard',80,'trigger.on-attack','opposition.defend','range.any','restriction.automatic')]
  applyCommand(room,'gm',bite)
  const pass={type:'turn-task' as const,id:b.id,revision:b.revision,round:3,action:'reaction-pass' as const,key:offers()[0].key,others:[c.id]}
  assert.throws(()=>applyCommand(room,'player',pass),/Only the host/)
  assert.throws(()=>applyCommand(room,'gm',pass),/pending Reactions/)
  assert.equal(offers().length,2)
  c.sheet.skills[0].tags.pop()
  assert.equal(offers().find(r=>r.actor.id===b.id)?.ap,1)
  applyCommand(room,'gm',pass)
  assert.equal(offers().length,0)
  assert.equal(b.play.root.ap,3)
  assert.equal(a.play.root.ap,2)
})

test('An optional after-resolution offer closes when the combatant changes',()=>{
  const {a,b,room,bite,offers,command}=reactionEncounter('trigger.on-attack','effect.recover','restriction.if-success','range.any')
  Object.assign(a,{review:{reactionMode:'Assisted'}})
  applyCommand(room,'gm',bite)
  applyCommand(room,'gm',{type:'combat-resolve',id:a.id,skill:bite.skill,useId:bite.useId,input:{mode:'apply',fdos:45,target:b.id,bindings:{}}})
  assert.equal(offers()[0]?.stage,'After Resolution')
  applyCommand(room,'gm',{...command(),action:'complete',key:startTasks(a).rolls[0].key,entry:{raw:42,mode:'Ordinary'}})
  applyCommand(room,'gm',{type:'advance'})
  assert.equal(offers().length,0)
})

test('SRD 42 · a move survives GM Critical review, reconnect and duplicate completion',()=>{
  const {a,b,room,command,pay}=reactionEncounter('trigger.on-move','effect.recover','restriction.automatic','range.any')
  room.actors[0].review!.done=startTasks(a).rolls.map(r=>r.key)
  applyCommand(room,'gm',{...command(),action:'move',to:3})
  const event=room.actors[0].review!.reactionTask!
  const request=pay(b,22,a,event.id)
  applyCommand(room,'player',request)
  const copy=structuredClone(room)
  const finish={...command(),action:'finish-step' as const}
  assert.throws(()=>applyCommand(copy,'gm',{...finish,...{cancel:true}}),/Awaiting GM/)
  const choice={type:'gm-critical' as const,id:b.id,useId:request.useId,choice:''}
  assert.throws(()=>applyCommand(copy,'gm',choice),/Critical outcome/)
  assert.equal(copy.actors[1].review?.gmRoll?.command.entry?.raw,22)
  applyCommand(copy,'gm',{...choice,choice:'No Effort'})
  assert.throws(()=>applyCommand(copy,'gm',finish),/pending Reaction/)
  applyCommand(copy,'gm',{type:'combat-resolve',id:b.id,skill:request.skill,useId:request.useId,
    input:{mode:'apply',fdos:58,target:a.id,bindings:{}}})
  const settle={...finish,revision:copy.actors[0].revision}
  // A second Reaction after the first one resolved must still hold the Move.
  const nested=structuredClone(copy)
  const first=nested.actors[1].play!.root.skillUses!.find(u=>u.useId===request.useId)!
  nested.actors[1].play!.root.skillUses!.push({...first,triggerId:first.useId,useId:'nested',result:undefined})
  assert.throws(()=>applyCommand(nested,'gm',settle),/pending Reaction/)
  applyCommand(copy,'gm',settle)
  assert.throws(()=>applyCommand(copy,'gm',settle))
  assert.equal(copy.actors[0].position,3)
  assert.equal(copy.actors[0].play!.root.ap,2)
})

test('A Reaction defeating the Stamina roller retains the original event for a GM ruling',()=>{
  const {a,b,room,pay,command}=reactionEncounter('trigger.on-stamina','effect.attack','damage.piercing','range.any')
  a.play.root.damage=249
  const key=startTasks(a).rolls[0].key
  applyCommand(room,'gm',{...command(),action:'complete',key,entry:{raw:42,mode:'Ordinary'}})
  const event=room.actors[0].review!.reactionTask!
  const req=pay(b,41,a,event.id)
  applyCommand(room,'player',req)
  applyCommand(room,'gm',{type:'combat-resolve',id:b.id,skill:req.skill,useId:req.useId,input:{mode:'apply',fdos:39,target:a.id,bindings:{}}})
  assert.equal(a.play.root.defeated,true)
  assert.throws(()=>applyCommand(room,'gm',{type:'advance'}),/pending event/)
  const rule={...command(),action:'adjudicate' as const,event:event.id,success:false}
  assert.throws(()=>applyCommand(room,'player',rule))
  applyCommand(room,'gm',rule)
  assert.equal(room.actors[0].review?.reactionTask?.entry?.raw,42)
  applyCommand(room,'gm',{type:'advance'})
})

// SRD 42 · Deployment Round, Paying Skill Costs, Criticals and Automatic.
test('Deployment rejects AP edits and ordinary zero-cost Reactions until the round ends',()=>{
  const {a,b,room,pay}=reactionEncounter('trigger.on-attack','opposition.defend','restriction.reactive','unique.innate','range.self-only')
  room.round=1
  a.play.root.ap=b.play.root.ap=0
  assert.throws(()=>applyCommand(room,'player',{type:'play',id:b.id,play:{...b.play,root:{...b.play.root,ap:1}}}),/stay at 0/)
  assert.throws(()=>applyCommand(room,'player',pay(b,23,b)),/Deployment/)
  assert.equal(b.play.root.ap,0)
  assert.equal(b.play.root.skillUses?.length??0,0)
})

test('GM review reserves resources and keeps the entire triggering chain available',()=>{
  const {a,b,room,pay,bite}=reactionEncounter('trigger.on-attack','opposition.defend','restriction.reactive','restriction.automatic','range.self-only')
  applyCommand(room,'gm',bite)
  const request=pay(b,22,b,bite.useId)
  applyCommand(room,'player',request)
  const decision={type:'gm-critical' as const,id:b.id,useId:request.useId,choice:'Double the Outcome'}
  const old=structuredClone(room)
  old.actors=old.actors.filter(actor=>actor.id!==a.id)
  delete old.actors[0].review!.gmRoll!.trigger
  applyCommand(old,'gm',decision)
  assert.equal(old.actors[0].review?.gmRoll,undefined)
  assert.equal(old.actors[0].play?.root.ap,2)
  const remove=()=>applyCommand(room,'gm',{type:'remove',id:a.id})
  assert.throws(remove,/pending event/)
  assert.throws(()=>applyCommand(room,'player',{type:'play',id:b.id,play:{...b.play,root:{...b.play.root,ap:0}}}),/reserved/)
  assert.equal(b.play.root.ap,3)
  applyCommand(room,'gm',decision)
  assert.equal(b.play.root.ap,2)
  assert.throws(remove,/pending event/)
  assert.throws(()=>applyCommand(room,'gm',decision),/pending roll/)
  assert.equal(b.play.root.ap,2)
})

test('No Effort honors a remaining Free use at zero AP and still rejects unfunded rolls',()=>{
  const {b,room,pay,bite}=reactionEncounter('trigger.on-attack','opposition.defend','restriction.reactive','restriction.automatic','range.self-only')
  b.sheet.skills[0].tags.push(tag('unique.n-free',{N:'1'}))
  b.play.root.ap=0
  b.play=resolveCorePlay(b.play,b.sheet)
  applyCommand(room,'gm',bite)
  const request=pay(b,22,b,bite.useId)
  assert.throws(()=>applyCommand(room,'player',request),/resources/)
  request.payment='free'
  applyCommand(room,'player',request)
  applyCommand(room,'gm',{type:'gm-critical',id:b.id,useId:request.useId,choice:'No Effort'})
  assert.equal(b.play.root.ap,0)
  assert.equal(b.play.root.trackers[0].count,1)
  assert.equal(b.play.root.skillUses?.[0].roll?.choice,'No Effort')
})

test('SRD 42 · a tracked Skill must have a legal target before payment in every Reaction mode',()=>{
  for(const mode of ['Manual','Assisted','Guided'] as const){
    const {a,room,bite,command}=reactionEncounter('trigger.on-attack','opposition.defend','range.self-only')
    applyCommand(room,'gm',{...command(),action:'reaction-mode',mode})
    const before=structuredClone(a.play)
    assert.throws(()=>applyCommand(room,'gm',{...bite,targets:[]}),/target/i)
    assert.throws(()=>applyCommand(room,'gm',{...bite,targets:['table']}),/target/i)
    assert.deepEqual(a.play,before)
  }
})

test('SRD 42 · multiple Interposes combine pending hits and preserve the original declaration',async()=>{
  const {interposed}=await import('../src/shared/targets.ts')
  const {a,b,c,room,bite}=reactionEncounter('trigger.on-attack','opposition.defend','range.self-only')
  applyCommand(room,'gm',bite)
  const parent=a.play.root.skillUses![0]
  const d=participant('Second Guard')
  const skill=parent.id
  const guard=(...declared:string[])=>({id:skill,useId:crypto.randomUUID(),triggerId:parent.useId,declared,
    range:'any' as const,options:[],eventTags:['interposing','defend'],result:{title:'Resolved',detail:''},
    combat:{...parent.combat!,remaining:[],resolved:declared.map(id=>({
      id,name:id,summary:'Defend',opposing:0,support:0,fdos:0,mode:'apply'}))}})
  parent.combat!.remaining.push('second','third')
  parent.combat!.recipientOrder=[b.id,'second','third']
  const defense=guard(b.id,'second')
  c.play.root.skillUses=[defense]
  defense.combat.resolved[0].fdos=-1
  assert.deepEqual(interposed(room.actors,parent,a.id).combat!.remaining,[b.id,c.id,'third'])
  defense.combat.resolved[0].fdos=0
  const first=interposed(room.actors,parent,a.id)
  assert.deepEqual(first.combat!.remaining,[c.id,'third'])
  d.play.root.skillUses=[guard(a.id)]
  const redirected=interposed([...room.actors,d],first,a.id)
  assert.deepEqual(redirected.combat!.remaining,[d.id])
  assert.deepEqual(redirected.declared,[b.id])
  assert.equal(redirected.redirects?.length,2)
  assert.equal(interposed([...room.actors,d],redirected,a.id),redirected)
})

import { conditionKey } from '../src/library/condition-groups.ts'

test('SRD 42 · a Recipient Only Remove Reaction can pass or pay on an interactable Zone, with Guided resolution held',()=>{
  for (const pass of [true,false]) {
    const {a,b,room,skill,pay}=reactionEncounter('trigger.on-remove-bane','restriction.recipient-only','effect.remove-bane','range.any')
    a.sheet.skills=[{...skill('Dispel',82,'effect.remove-bane','range.any'),function:'Action'}]
    const zone={...newZone('Fog'),interactible:true,coverage:[2],effects:[environmentalEffect('condition.bane.blind',20)]}
    room.zones=[zone]
    const picks=[{target:zone.id,group:conditionKey(zone.effects[0])}]
    const roll={...pay(a,37,b),targets:[zone.id],picks}
    applyCommand(room,'gm',roll)
    const offers=()=>responses(room.actors,3,roll.useId,room.zones)
    assert.deepEqual(offers().map(r=>r.targets),[[zone.id]])
    zone.interactible=false
    assert.deepEqual(offers(),[])
    zone.interactible=true
    const resolve={type:'resolve-removal' as const,id:a.id,skill:roll.skill,useId:roll.useId,...picks[0],fdos:45,table:false}
    assert.throws(()=>applyCommand(room,'gm',resolve),/Awaiting Reaction/)
    if(pass){
      applyCommand(room,'player',{type:'turn-task',id:b.id,action:'reaction-pass',key:offers()[0].key,round:3,revision:b.revision})
      assert.deepEqual(offers(),[])
      applyCommand(room,'gm',resolve)
      assert.equal(room.zones[0].effects[0].current,11)
    }else{
      applyCommand(room,'player',{...pay(b,54,a,roll.useId),targets:[zone.id],picks})
      assert.equal(b.play.root.ap,2)
      assert.deepEqual(b.play.root.skillUses![0].declared,[zone.id])
    }
  }
})

test('SRD 42 · successful Zone removal survives a failed secondary hit and Interpose',()=>{
  const {a,b,c,room}=reactionEncounter('trigger.on-remove-bane','restriction.if-success','restriction.recipient-only','effect.remove-bane','range.any')
  const zone={...newZone('Fog'),interactible:true,coverage:[2],effects:[environmentalEffect('condition.bane.blind',20)]}
  const useId=crypto.randomUUID()
  a.play.root.skillUses=[{id:a.sheet.skills[0].id,useId,round:3,range:'any',options:[],eventTags:['action','remove-bane','damage'],
    declared:[b.id,zone.id],redirects:[{reaction:crypto.randomUUID(),from:[b.id],to:c.id}],
    roll:{degrees:22,die:60,raw:60,choice:'',receipt:'Success'},result:{title:'Resolved',detail:'Done'},
    removalOutcomes:[{target:zone.id,group:'Blind',failed:false,keys:['remove-bane']}],
    combat:{recipientOrder:[c.id],remaining:[],history:[],total:82,unreducable:false,tags:[],
      resolved:[{id:c.id,mode:'apply',opposing:0,support:0,name:c.name,summary:'Failed',fdos:-1}]}}]
  const [offer]=responses(room.actors,3,useId,[zone])
  assert.deepEqual(offer.event.trigger.recipients,[c.id,zone.id])
  assert.equal(offer.stage,'After Resolution')
  assert.deepEqual(offer.targets,[zone.id])
  b.sheet.skills[0].tags=b.sheet.skills[0].tags.filter(t=>t.reference?.definitionId!=='effect.remove-bane')
  assert.deepEqual(responses(room.actors,3,useId,[zone]),[])
})

test('SRD 42 · Zone restrictions are checked again before charging a Reaction',()=>{
  for(const restriction of ['if-target-x','if-recipient-x','if-target-wounded','if-target-defeated']){
    const {a,b,room,skill,pay}=reactionEncounter('trigger.on-remove-bane','restriction.recipient-only','effect.remove-bane','range.any')
    b.sheet.skills[0].tags.push(tag('restriction.'+restriction,{X:'Blind'}))
    a.sheet.skills=[skill('Bite',82,'effect.remove-bane','range.any')]
    const zone={...newZone('Fog'),interactible:true,coverage:[2],effects:[environmentalEffect('condition.bane.fatigue',20)]}
    room.zones=[zone]
    const picks=[{target:zone.id,group:conditionKey(zone.effects[0])}]
    const roll={...pay(a,37,b),targets:[zone.id],picks}
    applyCommand(room,'gm',roll)
    const offers=()=>responses(room.actors,3,roll.useId,room.zones)
    assert.deepEqual(offers(),[])
    if(restriction.endsWith('-x')){
      zone.effects.push(environmentalEffect('condition.bane.blind',10))
      assert.deepEqual(offers().map(r=>r.targets),[[zone.id]])
      zone.effects[1].current=0
      assert.deepEqual(offers(),[])
    }
    assert.throws(()=>applyCommand(room,'player',{...pay(b,54,a,roll.useId),targets:[zone.id],picks}),
      /Condition Required|Not Wounded|Not Defeated/)
    assert.equal(b.play.root.ap,3)
  }
})

test('SRD 42 · Interpose redirects a Zone-only Remove and Move to the guard once',()=>{
  const {a,b,room,skill,pay}=reactionEncounter('trigger.on-remove-bane','opposition.oppose','unique.interpose','restriction.source-only','range.any')
  a.sheet.skills=[skill('Bite',82,'effect.remove-bane','effect.move','range.any')]
  const zone={...newZone('Fog'),interactible:true,coverage:[3],effects:[environmentalEffect('condition.bane.fatigue',20)]}
  room.zones=[zone]
  const roll={...pay(a,37,b),targets:[zone.id],picks:[{target:zone.id,group:conditionKey(zone.effects[0])}]}
  applyCommand(room,'gm',roll)
  const guard={...pay(b,70,a,roll.useId),interpose:true}
  applyCommand(room,'player',guard)
  applyCommand(room,'gm',{type:'combat-resolve',id:b.id,skill:guard.skill,useId:guard.useId,
    input:{target:a.id,mode:'apply',fdos:10,bindings:{}}})
  const use=()=>a.play.root.skillUses![0]
  assert.equal(use().removalOutcomes?.[0].failed,true)
  assert.equal(use().result,undefined)
  assert.deepEqual(use().combat?.remaining,[b.id])
  applyCommand(room,'gm',{type:'combat-resolve',id:a.id,skill:roll.skill,useId:roll.useId,
    input:{target:b.id,mode:'apply',fdos:35,bindings:{},opposing:10,linked:{opposing:10,support:0},from:2,destination:3}})
  assert.equal(room.actors.find(actor=>actor.id===b.id)?.position,3)
  assert.equal(use().result?.title,'Resolved')
  assert.equal(zone.effects[0].current,20)
})

for(const remove of [false,true]){
  test('Delayed N · '+(remove?'Remove':'Recover')+' waits for the caster even after the round changes',()=>{
    const a=participant('Caster'), b=participant('First'), room=encounter(b,a)
    const skill={id:crypto.randomUUID(),name:'Echo',function:'Action' as const,total:50,description:'',buildPoints:50,
      tags:[tag(remove?'effect.remove-bane':'effect.recover'),tag('restriction.delayed-n',{N:'1'}),tag('range.any')]}
    a.sheet.skills=[skill]
    const start=order(room,'start')
    for(const row of start.entries)row.initiative=row.id===b.id?70:30
    applyCommand(room,'gm',start)
    const advance=()=>applyCommand(room,'gm',{type:'advance'})
    deploy(room)
    advance()
    deploy(room)
    advance()
    const begin=(actor:Participant)=>{
      assert.equal(room.turn,actor.id)
      for(const r of startTasks(actor).rolls)applyCommand(room,'gm',{type:'turn-task',id:actor.id,revision:actor.revision,
        round:room.round,action:'complete',key:r.key,entry:{raw:42,mode:'Ordinary'}})
    }
    begin(b)
    advance()
    begin(a)
    a.play.root.ap=4
    const use={id:a.id,skill:skill.id,useId:crypto.randomUUID()}
    applyCommand(room,'gm',{type:'combat-pay',...use,targets:remove?[]:[a.id],payment:'ap',pool:'parent',stunt:fresh(),
      timing:{when:'after',deferred:remove},assistedRemove:true,entry:{raw:35,mode:'Ordinary'},damageId:'',picks:[]})
    advance()
    assert.equal(room.round,4)
    begin(b)
    const release=()=>applyCommand(room,'gm',{type:remove?'release-removal':'release-delay',...use,targets:[a.id],picks:[]})
    assert.throws(release,/timing|pending delay/)
    advance()
    assert.equal(room.turn,a.id)
    const ap=a.play.root.ap
    release()
    assert.equal(a.play.root.ap,ap)
    assert.equal(a.play.root.skillUses![0].eventRound,4)
  })
}

import { dueFormer, formerRecipients } from '../src/shared/departed-delays.ts'
import { encounterParts, fromParts } from '../src/shared/parts.ts'

// SRD · Delayed N and Delayed N X count the next granted caster turn,
// even when a Reaction is used before the caster acts this round.
function delayEncounter(effect:boolean, offTurn:boolean, surprise=false, n='1', multiple=false) {
  const a:Participant=participant('Caster'), b:Participant=participant('First'), room=encounter(b,a)
  const skill = {
    id:crypto.randomUUID(),name:'Echo',function:offTurn?'Reaction' as const:'Action' as const,
    total:50,description:'',buildPoints:50,
    tags:[...(offTurn?[tag('trigger.on-all')]:[]),
      ...(effect?[tag('effect.bolster'),tag('boon.delayed-n-x',{N:n,X:'Regenerate'})]:
        [tag('effect.recover'),tag('restriction.delayed-n',{N:n})]),
      ...(multiple?[tag('unique.n-targets',{N:'2'})]:[]),tag(offTurn?'range.self-only':'range.any')],
  }
  a.sheet!.skills=[skill]
  const start=order(room,'start')
  for(const row of start.entries){
    row.initiative=row.id===b.id?70:30
    row.surprise=surprise
  }
  applyCommand(room,'gm',start)
  const advance=()=>applyCommand(room,'gm',{type:'advance'})
  deploy(room)
  advance()
  deploy(room)
  advance()
  const runStart=(x:Participant)=>{
    for(const r of startTasks(x).rolls)applyCommand(room,'gm',{type:'turn-task',id:x.id,revision:x.revision,
      round:room.round,action:'complete',key:r.key,entry:{raw:42,mode:'Ordinary'}})
  }
  runStart(b)
  if(!offTurn){advance();runStart(a)}
  a.play!.root.ap=4
  a.review={...a.review,reactionMode:'Manual'}
  const target=offTurn?a.id:b.id
  const other={...structuredClone(b), id:crypto.randomUUID(), name:'Other', initiative:50}
  if (multiple) room.actors.push(other)
  const use={id:a.id,skill:skill.id,useId:crypto.randomUUID()}
  applyCommand(room,'gm',{type:'combat-pay',...use,targets:multiple?[target,other.id]:[target],payment:'ap',pool:'parent',stunt:fresh(),
    ...(effect?{}:{timing:{when:'after',deferred:false}}),assistedRemove:true,
    entry:{raw:35,mode:'Ordinary'},damageId:'',picks:[]})
  if(effect)applyCommand(room,'gm',{type:'combat-resolve',...use,input:{target,fdos:15,bindings:{},mode:'apply'}})
  assert.equal(a.play!.root.ap,3)
  assert(isPlayState(a.play,a.sheet!))
  return {a,b,other,room,advance,use,runStart}
}
for (const effect of [false,true]) {
  const label=effect?'Delayed Boon':'Delayed Skill'
  test(label+' · a Reaction before the caster’s turn can resolve during this round',()=>{
    for(const surprise of [false,true]){
      const {a,room,advance,use}=delayEncounter(effect,true,surprise)
      const round=room.round
      assert.equal(round,surprise?2:3)
      assert.equal(startTasks(a).delayed.length,0)
      assert.equal(due(a,round,'start').length,0)
      advance()
      assert.equal(room.turn,a.id)
      assert.equal(room.round,round)
      assert(isPlayState(a.play,a.sheet!))
      if(effect)assert.equal(startTasks(a).delayed.length,1)
      else {
        assert.equal(due(a,round,'start').length,1)
        applyCommand(room,'gm',{type:'release-delay',...use,targets:[a.id]})
        assert.equal(a.play!.root.ap,3)
      }
    }
  })
  test(label+' · removed caster keeps their slot and payment through a shared reload',()=>{
    const {a,b,room,advance,use,runStart}=delayEncounter(effect,false)
    applyCommand(room,'gm',{type:'remove',id:a.id})
    assert.equal(room.round,4)
    assert.equal(dueFormer(b).length,0)
    const saved=fromParts(structuredClone(encounterParts(room)))
    assert.equal(saved.actors[0].review?.former?.[0].useId,use.useId)
    runStart(b)
    advance()
    const [item]=dueFormer(b)
    assert.equal(item.useId,use.useId)
    if(item.kind==='skill'){
      assert.equal(item.use.roll?.degrees,15)
      assert.deepEqual(item.recipients,['First'])
    }
    const cmd={type:'turn-task' as const,id:b.id,round:room.round,revision:b.revision,action:'complete' as const,key:item.key}
    room.owners[b.id]='player'
    assert.throws(()=>applyCommand(room,'player',cmd),/GM/)
    applyCommand(room,'gm',cmd)
    assert.equal(dueFormer(b).length,0)
    assert.equal(b.play!.root.effects[0]?.current,effect?3:undefined)
    assert.throws(()=>applyCommand(room,'gm',cmd))
  })
}

test('Delayed 2 · a second visit after an initiative edit cannot spend a second turn in the same round',()=>{
  const {a,b,advance,room,runStart,use}=delayEncounter(false,true,false,'2')
  advance()
  runStart(a)
  const reorder=(first:Participant)=>{
    const change=order(room,'edit')
    for(const entry of change.entries)entry.initiative=entry.id===first.id?70:30
    applyCommand(room,'gm',change)
  }
  reorder(a)
  advance()
  assert.equal(room.turn,b.id)
  reorder(b)
  advance()
  assert.equal(room.turn,a.id)
  assert.equal(room.round,3)
  assert.equal(a.play!.root.skillUses![0].turnsLeft,1)
  const release=()=>applyCommand(room,'gm',{type:'release-delay',...use,targets:[a.id]})
  assert.throws(release,/timing/)
  advance()
  runStart(b)
  advance()
  assert.equal(room.round,4)
  release()
  assert.equal(a.play!.root.skillUses![0].eventRound,4)
})

// SRD · Delayed N X, Regenerate and the former Initiative slot ruling.
test('A former caster applies Regenerate before the next turn is initialized, once',()=>{
  const {room,a,b,advance,runStart}=delayEncounter(true,false)
  b.play!.root.damage=10
  applyCommand(room,'gm',{type:'remove',id:a.id})
  runStart(b)
  advance()
  assert.equal(room.round,5)
  assert.equal(b.review?.round,4)
  const complete=(key:string)=>applyCommand(room,'gm',{type:'turn-task',action:'complete',key,
    round:room.round,id:b.id,revision:b.revision})
  complete(dueFormer(b)[0].key)
  assert.equal(b.review?.round,5)
  assert.equal(startTasks(b).effects[0].magnitude,3)
  const revision=b.revision
  begin(room)
  assert.equal(b.revision,revision)
  runStart(b)
  complete(startTasks(b).effects[0].task)
  assert.equal(b.play!.root.damage,7)
  assert.equal(startTasks(b).effects.length,0)
})

test('Delayed Recover preserves history but excludes completed targets on removal',()=>{
  const {room,a,b,other,advance,runStart,use}=delayEncounter(false,false,false,'1',true)
  b.play!.root.damage=40
  advance();runStart(b);advance();runStart(other);advance()
  applyCommand(room,'gm',{type:'release-delay',...use,targets:[b.id,other.id]})
  applyCommand(room,'gm',{type:'combat-resolve',...use,input:{target:b.id,fdos:15,bindings:{},mode:'apply'}})
  applyCommand(room,'gm',{type:'remove',id:a.id})
  const item=dueFormer(b)[0]
  assert.equal(item.kind,'skill')
  assert.deepEqual(item.recipients,['Other'])
  assert.match(item.use.combat!.history[0],/First/)
  assert.equal(b.play!.root.damage,25)
})

test('Delayed N · a second departure cannot leave a stale recipient for the GM',()=>{
  const {a,b,other,room,advance,runStart}=delayEncounter(false,false,false,'1',true)
  applyCommand(room,'gm',{type:'remove',id:a.id})
  applyCommand(room,'gm',{type:'remove',id:other.id})
  runStart(b);advance()
  const item=dueFormer(b)[0]
  assert.equal(item.kind,'skill')
  assert.deepEqual(formerRecipients(room,item),{active:['First'],unavailable:['Other'],ids:[b.id],unavailableIds:[other.id]})
  const command={type:'turn-task',action:'complete',key:item.key,id:b.id,round:room.round,revision:b.revision} as const
  assert.throws(()=>applyCommand(room,'gm',{...command,recipients:[b.id,other.id]}),/recipients changed/)
  applyCommand(room,'gm',{...command,recipients:[b.id]})
  assert.equal(dueFormer(b).length,0)
})

for(const remove of [false,true])test('Delayed N X · apply before Cumulative across rollover, casters '+(remove?'removed':'present'),()=>{
 const fast=participant('Quick'),mid=participant('Patient'),slow=participant('Slow'),room=encounter(fast,mid,slow)
 const spell=(n:string,x:string,name:string)=>({id:crypto.randomUUID(),name,function:'Action' as const,total:50,description:'',buildPoints:50,tags:[tag('effect.bolster'),tag('boon.delayed-n-x',{N:n,X:x}),tag('range.any')]})
 fast.sheet.skills=[spell('2','Cumulative Regenerate','Regen Plus')]
 slow.sheet.skills=[spell('1','Regenerate','Regen')]
 const start=order(room,'start')
 for(const r of start.entries)r.initiative=r.id===fast.id?70:r.id===mid.id?50:30
 const command=(c:import('../src/shared/model.ts').Command)=>applyCommand(room,'gm',c)
 command(start)
 const next=()=>command({type:'advance'})
 for(let i=0;i<3;i++){deploy(room);next()}
 const complete=(a:Participant,key:string,entry?:{raw:number;mode:'Ordinary'})=>command({type:'turn-task',action:'complete',key,id:a.id,round:room.round,revision:a.revision,...(entry&&{entry})})
 const open=(a:Participant)=>{
   assert.equal(a.id,room.turn)
   for(const r of startTasks(a).rolls)complete(a,r.key,{raw:15,mode:'Ordinary'})
   for(const s of startTasks(a).delayed)complete(a,s.id)
   for(const recipient of room.actors)for(const event of recipient.play!.root.applications??[])if(event.success===undefined){
     assert.throws(next,/pending Damage and Recovery/)
     command({type:'turn-task',action:'application',event:event.id,id:recipient.id,round:room.round,revision:recipient.revision})
   }
 }
 const cast=(a:typeof fast,raw:number)=>{
  const use={id:a.id,skill:a.sheet.skills[0].id,useId:crypto.randomUUID()}
  command({type:'combat-pay',...use,targets:[mid.id],payment:'ap',pool:'parent',stunt:fresh(),assistedRemove:true,entry:{raw,mode:'Ordinary'},damageId:'',picks:[]})
  command({type:'combat-resolve',...use,input:{target:mid.id,mode:'apply',bindings:{},fdos:50-raw}})
 }
 open(fast);cast(fast,35);next();open(mid);next();open(slow);cast(slow,25)
 if(remove){command({type:'remove',id:fast.id});command({type:'remove',id:slow.id})}
 else{next();open(fast);next()}
 open(mid);next()
 if(!remove){open(slow);next();open(fast);next()}
 else {
   assert.deepEqual(dueFormer(mid).map(d=>d.counted),[4,5])
   for(const d of dueFormer(mid))complete(mid,d.key)
 }
 assert.equal(room.round,5)
 assert.equal(room.turn,mid.id)
 assert.equal(startTasks(mid).effects[0].magnitude,8)
})

// SRD 44 · Compel X. Tracked local and hosted combat share this transition.
test('mid-turn Compel counts only applicable actions and preserves sheet confirmations',async()=>{
  const {confirmCompel,priorityChoices,reduceCompel}=await import('../src/library/priority.ts')
  const bane=(variable:string,current:number)=>({
    id:crypto.randomUUID(),kind:'Bane' as const,name:'Compel X',variable,current,active:true,static:false,baseline:null,
    source:'Order',catalog:{...conditionPin,definitionId:'condition.bane.compel-x'}
  })
  for(const manual of [false,true]){
    const a=participant('Bandit'),room=encounter(a)
    a.play.root.effects=[bane('Guard the Gate',5)]
    applyCommand(room,'gm',order(room,'start'))
    deploy(room)
    applyCommand(room,'gm',{type:'advance'})
    applyCommand(room,'gm',{type:'turn-task',action:'complete',round:room.round,id:a.id,revision:a.revision,
      key:startTasks(a).rolls[0].key,entry:{raw:15,mode:'Ordinary'}})
    const ap=a.play.root.ap
    const save=(root:typeof a.play.root)=>applyCommand(room,'gm',{type:'play',id:a.id,play:{...a.play,root}})
    if(manual)save(confirmCompel(a.play.root,priorityChoices(a.play.root.effects)[0].choices[0].key,new Set()))
    save({...a.play.root,effects:[...a.play.root.effects,bane('Mark Prey',3)]})
    const {compelTurn}=a.play.root
    assert.deepEqual(compelTurn?.map(t=>t.recorded.length),[Number(manual),0])
    assert.ok(compelTurn?.[1].notice)
    assert.equal(a.play.root.ap,ap)
    assert.deepEqual(reduceCompel(a.play.root,[2,1],new Set()).map(e=>e.current),[2,2])
    assert.deepEqual(a.play.root.effects.map(e=>e.current),[5-Number(manual),3])
    const finish=(counts:number[])=>applyCommand(room,'gm',{type:'advance',actor:a.id,revision:a.revision,compulsions:[{counts}]})
    if(manual)assert.throws(()=>finish([0,1]),/fulfillment/)
    finish([2,1])
    assert.deepEqual(a.play.root.effects.map(e=>e.current),[2,2])
    assert.equal(a.play.root.ap,ap)
    assert.deepEqual(a.play.root.compelTurn?.map(t=>t.recorded.length),[0])
  }
})

// SRD 44 · Negative Final Degrees of Success, Opposition and Interpose.
test('failed opposition against a Hidden initiator cannot displace a successful recipient result',async()=>{
  const {interposed}=await import('../src/shared/targets.ts')
  for(const interpose of [true,false])for(const reverse of [false,true]){
    const {a,b,c,room,bite,pay}=reactionEncounter('trigger.on-attack','opposition.defend','unique.interpose','range.same-zone')
    b.sheet.skills[0].tags.push(tag('unique.n-targets',{N:'2'}))
    a.play.root.effects.push({id:crypto.randomUUID(),name:'Hidden',active:true,source:'Cover',static:false,kind:'Boon',current:20,baseline:null,catalog:{...conditionPin,definitionId:'condition.boon.hidden'}})
    bite.targets=[c.id]
    applyCommand(room,'gm',bite)
    const targets=reverse?[c.id,a.id]:[a.id,c.id]
    const use={...pay(b,70,c,bite.useId),interpose,targets}
    applyCommand(room,'gm',use)
    for(const target of targets)applyCommand(room,'gm',{type:'combat-resolve',id:b.id,skill:use.skill,useId:use.useId,
      input:{target,fdos:10,bindings:{},mode:'apply',support:0,opposing:0}})
    const parent=a.play.root.skillUses![0]
    const recipient=interpose?b:c
    assert.deepEqual(interposed(room.actors,parent,a.id).combat!.remaining,[recipient.id])
    const linked=reactionTotals(reactionLinks(room.actors,parent,a.id),recipient.id)
    assert.deepEqual(linked,{opposing:10,support:0})
    applyCommand(room,'gm',{type:'combat-resolve',id:a.id,skill:bite.skill,useId:bite.useId,
      input:{target:recipient.id,fdos:35,bindings:{},mode:'apply',linked,...linked}})
    assert.equal(recipient.play.root.damage,35)
  }
})

// Restriction Tags · If Wounded. Banes · Disable X.
test('tracked payment revalidates the acting Skill and its restrictions before charging',()=>{
  const {a,b,room,bite}=reactionEncounter('trigger.on-attack','opposition.defend','range.same-zone')
  b.sheet.skills=[]
  const skill=a.sheet.skills[0]
  skill.tags.push(tag('restriction.if-wounded'))
  assert.throws(()=>applyCommand(room,'gm',bite),/Damage above 0/)
  a.play.root.damage=1
  a.play.root.effects.push({id:crypto.randomUUID(),name:'Disable X',variable:skill.name,target:'skill:'+skill.id,
    active:true,source:'Test',static:false,kind:'Bane',current:3,baseline:null,catalog:{...conditionPin,definitionId:'condition.bane.disable-x'}})
  assert.throws(()=>applyCommand(room,'gm',bite),/Disabled/)
  assert.equal(a.play.root.ap,3)
  assert.equal(a.play.root.skillUses?.length??0,0)
  a.play.root.effects=[]
  applyCommand(room,'gm',bite)
  assert.equal(a.play.root.ap,2)
})

// Summon and Compel X · turn history is per deployed entity.
test('a Summon joins the current turn, retains actions on recall and resets across turns',async()=>{
  const {confirmCompel,priorityChoices}=await import('../src/library/priority.ts')
  const {finish}=await import('../src/shared/turn-review.ts')
  const {editEntity,entityPlay}=await import('@mutts/core/domain/play')
  const a=participant('Mage'),room=encounter(a)
  const id=crypto.randomUUID()
  a.sheet.skills=[{id,name:'Ashwing',description:'',function:'Independent',total:50,buildPoints:100,
    entity:emptyIndependentBuild(),tags:[tag('independent.summon')]}]
  Object.assign(a,{position:1,review:{round:2,children:{[id]:null}}})
  room.turn=a.id
  room.round=3
  a.play.root.ap=8
  begin(room)
  const summon=(to:number|null)=>applyCommand(room,'gm',{type:'turn-task',id:a.id,revision:a.revision,round:room.round,action:'summon',owner:id,to})
  const state=()=>entityPlay(a.play,id)
  const save=(s:ReturnType<typeof state>)=>applyCommand(room,'gm',{type:'play',id:a.id,play:editEntity(a.play,id,()=>s)})
  summon(1)
  save({...state(),effects:[environmentalEffect('condition.bane.compel-x',3,'Guard')]})
  assert.ok(state().compelTurn?.[0].notice)
  save(confirmCompel(state(),priorityChoices(state().effects)[0].choices[0].key,new Set()))
  summon(null)
  summon(1)
  assert.equal(state().effects[0].current,2)
  assert.equal(state().compelTurn?.[0].recorded.length,1)
  summon(null)
  finish(a,undefined,[])
  room.round++
  begin(room)
  summon(1)
  assert.equal(state().compelTurn?.[0].recorded.length,0)
  assert.equal(state().compelTurn?.[0].priorityMet,undefined)
})

test('Environmental Compel counts an action without reducing a Zone or charging a second time',async()=>{
  const {confirmCompel,priorityChoices,reduceCompel}=await import('../src/library/priority.ts')
  const a=participant('Scout'),room=encounter(a)
  const zone=newZone('Palace')
  zone.active=true
  zone.coverage=[2]
  zone.effects=[environmentalEffect('condition.bane.compel-x',6,'Kneel')]
  room.zones=[zone]
  room.round=3
  room.turn=a.id
  Object.assign(a,{position:2,review:{round:3,children:{}}})
  a.play.root.compelTurn=[]
  const current=zonePlay(a.play,[zone],2).root
  const key=priorityChoices(current.effects)[0].choices[0].key
  const next=confirmCompel(current,key,new Set())
  assert.equal(next.effects[0].current,6)
  applyCommand(room,'gm',{type:'play',id:a.id,play:zonePlay({...a.play,root:next},[])})
  assert.ok(a.play.root.compelTurn?.[0].priorityMet)
  const personal=environmentalEffect('condition.bane.compel-x',4,'Guard')
  applyCommand(room,'gm',{type:'play',id:a.id,play:{...a.play,root:{...a.play.root,effects:[personal]}}})
  const state=zonePlay(a.play,[zone],2).root
  assert.deepEqual(state.compelTurn?.map(t=>t.recorded.length),[1,0])
  assert.deepEqual(reduceCompel(state,[2,1],new Set()).map(e=>e.current),[3,6])
  assert.equal(zone.effects[0].current,6)
})

test('Ignore offers a legal optional Reaction but still requires the omission and its penalty',()=>{
  const {b,room,bite,pay,offers}=reactionEncounter('trigger.on-attack','opposition.defend','unique.ignore','restriction.if-wounded','range.same-zone')
  applyCommand(room,'gm',bite)
  const [offer]=offers()
  assert.ok(offer.requiresIgnore)
  assert.equal(offer.blocked,'')
  const attempt=pay(b,53,b,bite.useId)
  assert.throws(()=>applyCommand(room,'gm',attempt),/Requires Damage/)
  const restriction=b.sheet.skills[0].tags.find(t=>t.reference?.definitionId==='restriction.if-wounded')!
  applyCommand(room,'gm',{...attempt,stunt:{...fresh(),omit:[restriction.id]}})
  assert.equal(b.play.root.ap,2)
  assert.equal(b.play.root.skillUses?.[0].roll?.degrees,22)
})

// SRD 44 · Reaction Skills, Ignore and Restriction Tags. An offer is not a declaration.
test('Ignore previews event, target and cost restrictions without waiving them at payment',()=>{
  for(const [id,penalty] of [
    ['if-not-targeted',10], ['if-initial-failure',5], ['if-target-wounded',5],
    ['if-target-x',10], ['if-recipient-x',10], ['if-source-x',10], ['use-n-x',15], ['exhausting-n',25],
  ] as const){
    const {b,room,bite,pay,offers}=reactionEncounter('trigger.on-attack','opposition.defend','unique.ignore','range.self-only')
    const condition=tag('restriction.'+id,{X:'Fortune',N:id==='exhausting-n'?'2':'1'})
    b.sheet.skills[0].tags.push(condition)
    b.play.root.ap=1
    applyCommand(room,'gm',bite)
    const [row]=offers()
    assert.ok(row?.requiresIgnore,id)
    assert.deepEqual([row.targets,row.blocked,row.ap],[[b.id],'',1],id)
    const attempt=pay(b,53,b,bite.useId)
    assert.throws(()=>applyCommand(room,'gm',attempt),/trigger event|Trigger Condition|Not Wounded|Condition Required|cannot be paid/i,id)
    assert.equal(b.play.root.ap,1)
    applyCommand(room,'gm',{...attempt,stunt:{...fresh(),omit:[condition.id]}})
    assert.equal(b.play.root.skillUses?.[0].roll?.degrees,27-penalty,id)
    assert.equal(b.play.root.ap,0)
  }
})

test('Ignore cannot change the trigger type, range or AP needed after waiving Charges',()=>{
  for(const tags of [['trigger.on-move','range.self-only'],['trigger.on-attack','range.distance-2']]){
    const {room,bite,offers}=reactionEncounter(...tags,'opposition.defend','unique.ignore','restriction.if-wounded')
    applyCommand(room,'gm',bite)
    assert.equal(offers().length,0)
  }
  for(const free of [false,true]){
    const {b,room,bite,offers}=reactionEncounter('trigger.on-attack','opposition.defend','unique.ignore','range.self-only')
    const charges=tag('restriction.charges',{N:'2'})
    b.sheet.skills[0].tags.push(charges)
    if(free)b.sheet.skills[0].tags.push(tag('unique.n-free',{N:'1'}))
    b.play=resolveCorePlay(b.play,b.sheet)
    b.play.root.ap=0
    b.play.root.trackers.find(t=>t.id.endsWith('/'+charges.id))!.count=0
    applyCommand(room,'gm',bite)
    assert.equal(offers()[0].blocked,free?'':'Cost unavailable')
    assert.equal(!!waitingOn(room.actors,3,bite.useId),free)
    b.play.root.ap=1
    assert.ok(waitingOn(room.actors,3,bite.useId))
  }
})

// SRD · No Stunt, Ignore, Charges and Cooldown. Guided play must have a path to payment.
test('Guided combat waits for a blocked Reaction only when its restrictions can be waived',()=>{
  for(const lock of ['charges','cooldown-2'])for(const path of ['none','printed','stunt','automatic']){
    const {b,room,bite}=reactionEncounter('trigger.on-attack','opposition.defend','range.self-only')
    const skill=b.sheet.skills[0]
    const blocker=tag('restriction.'+lock,{N:'1'})
    skill.tags.push(blocker)
    if(path==='automatic')skill.tags.push(tag('restriction.automatic'))
    if(path==='none'||path==='printed')skill.tags.push(tag('reward-restriction.no-stunt'))
    if(path==='printed')skill.tags.push(tag('unique.ignore'))
    b.play=resolveCorePlay(b.play,b.sheet)
    if(lock==='charges')b.play.root.trackers.find(t=>t.id.endsWith('/'+blocker.id))!.count=0
    else b.play.root.skillUses=[{id:skill.id,cooldownRound:2,range:'self',options:[],result:{title:'Paid',detail:''}}]
    applyCommand(room,'gm',bite)
    assert.equal(!!waitingOn(room.actors,3,bite.useId),path==='printed'||path==='stunt',lock+' '+path)
    const row=responses(room.actors,3).find(r=>r.row.skill.id===skill.id)
    assert.equal(!!row?.requiresStuntIgnore,path==='stunt')
    assert.equal(!!row?.requiresIgnore,path==='printed')
  }
})

test('Movement and changed coverage use current personal and target restrictions without saving Zone sources',()=>{
  for(const enter of [false,true])for(const type of ['if-x','if-target-x']){
    const {a,b,room,bite,command}=reactionEncounter('trigger.on-attack','opposition.defend','range.same-zone')
    b.sheet.skills=[]
    const zone={...newZone('Void'),coverage:[enter?3:2],effects:[environmentalEffect('condition.bane.inactivate-x',4,'Fortune')]}
    a.play.root.effects.push({...environmentalEffect('condition.boon.fortune',3),source:'Charm'})
    a.sheet.skills[0].tags.push(tag('restriction.'+type,{X:'Fortune'}))
    applyCommand(room,'gm',{type:'zone',zone})
    const active=()=>isEffectActive(combatProjection(a,room.zones).root.effects.find(e=>e.source==='Charm')!)
    assert.equal(active(),enter)
    for(const t of startTasks(a).rolls)applyCommand(room,'gm',{...command(),action:'complete',key:t.key,entry:{raw:42,mode:'Ordinary'}})
    applyCommand(room,'gm',{...command(),action:'move',to:3})
    assert.equal(active(),!enter)
    assert.equal(a.play.root.effects.length,1)
    assert.equal(a.play.root.effects[0].inactivated,undefined)
    const pay=()=>applyCommand(room,'gm',{...bite,targets:[a.id]})
    if(enter){
      assert.throws(pay)
      applyCommand(room,'gm',{type:'zone',zone:{...room.zones![0],coverage:[2]}})
      assert.ok(active())
    }
    pay()
  }
})

test('End of Turn reduces a temporary Disable when a permanent source keeps the total at six',()=>{
  const {a}=reactionEncounter()
  const skill=a.sheet.skills[0]
  a.sheet.flaws=[{id:crypto.randomUUID(),name:'Vow',description:'',flawPoints:null,magnitude:5,bane:tag('flaw-bane.disable-x',{X:skill.name}),tags:[tag('flaw.permanent')]}]
  a.play.root.effects=[{...environmentalEffect('condition.bane.disable-x',3,skill.name,'skill:'+skill.id),source:'Hex'}]
  a.play=combatProjection(a)
  const [row]=endTasks(a).disable
  assert.deepEqual([row.magnitude,row.after],[6,6])
  assert.deepEqual(row.reduced.map(e=>e.source),['Hex'])
  finish(a,undefined,[])
  assert.equal(a.play.root.effects.find(e=>e.source==='Hex')?.current,2)
  assert.equal(a.play.root.effects.find(e=>e.automatic)?.current,5)
})

test('Edition 45 · hosted Interpose keeps the paid role when the initiator is also hit',async()=>{
  const {interposed}=await import('../src/shared/targets.ts')
  for(const role of ['Recipient','Initiator'] as const){
    const {a,b,c,room,bite,pay}=reactionEncounter('trigger.on-attack','opposition.defend','unique.interpose','range.any')
    a.sheet.skills[0].tags.push(tag('unique.n-targets',{N:'2'}))
    applyCommand(room,'gm',{...bite,targets:[a.id,c.id]})
    const guard=pay(b,60,a,bite.useId)
    applyCommand(room,'player',{...guard,interpose:true,reactionRole:role})
    applyCommand(room,'player',{type:'combat-resolve',id:b.id,skill:guard.skill,useId:guard.useId,input:{target:a.id,mode:'apply',fdos:20,bindings:{}}})
    const actors=structuredClone(room.actors)
    const parent=a.play.root.skillUses![0]
    assert.equal(b.play.root.skillUses![0].reactionRole,role)
    assert.deepEqual(interposed(actors,parent,a.id).combat!.remaining,role==='Recipient'?[b.id,c.id]:[b.id])
    const links=reactionLinks(actors,parent,a.id)
    assert.equal(reactionTotals(links,b.id).opposing,20)
    assert.equal(reactionTotals(links,c.id).opposing,role==='Recipient'?0:20)
  }
})

test('Edition 45 · Automatic uses the broadest legal role and Interpose without a GM or player choice',()=>{
  for(const seat of ['player','gm'])for(const forced of [false,true]){
    const {a,b,c,room,bite,pay}=reactionEncounter('trigger.on-attack','opposition.defend','unique.interpose',
      'restriction.automatic','restriction.recipient-only',...forced?[]:['restriction.source-only'],'range.any')
    a.sheet.skills[0].tags.push(tag('unique.n-targets',{N:'2'}))
    applyCommand(room,'gm',{...bite,targets:[a.id,c.id]})
    const request={...pay(b,60,a,bite.useId),targets:forced?[a.id,c.id]:[a.id],interpose:false,
      reactionRole:forced?'Initiator' as const:'Recipient' as const}
    applyCommand(room,seat,request)
    const paid=b.play.root.skillUses![0]
    assert.equal(paid.reactionRole,forced?'Recipient':'Initiator')
    assert.ok(paid.eventTags?.includes('interposing'))
  }
})

test('Edition 45 · an initiator interposing for one recipient never opposes a bystander',async()=>{
  const {interposed}=await import('../src/shared/targets.ts')
  const {a,b,c,room,bite,pay}=reactionEncounter('trigger.on-attack','opposition.defend','unique.interpose','range.any','restriction.self-active','restriction.recipient-only')
  a.sheet.skills[0].tags.push(tag('unique.n-targets',{N:'2'}))
  a.sheet.skills.push(b.sheet.skills.shift()!)
  applyCommand(room,'gm',{...bite,targets:[b.id,c.id]})
  const defend={...pay(a,60,b,bite.useId),damageId:'',skill:a.sheet.skills[1].id,interpose:true}
  applyCommand(room,'gm',defend)
  applyCommand(room,'gm',{type:'combat-resolve',id:a.id,skill:defend.skill,useId:defend.useId,input:{target:b.id,mode:'apply',fdos:20,bindings:{}}})
  const parent=a.play.root.skillUses!.find(u=>u.id===bite.skill)!
  assert.deepEqual(interposed(room.actors,parent,a.id).combat!.remaining,[a.id,c.id])
  const links=reactionLinks(room.actors,parent,a.id)
  assert.equal(reactionTotals(links,a.id).opposing,20)
  assert.equal(reactionTotals(links,c.id).opposing,0)
})

test('Edition 46 · Interpose applies the highest Opposition once in either recipient order',async()=>{
  const {interposed}=await import('../src/shared/targets.ts')
  for(const mode of ['automatic','n-targets','multitarget-n','explosive-n'])for(const reverse of [false,true]){
    const automatic=mode==='automatic'
    const {a,b,c,room,bite,pay}=reactionEncounter('trigger.on-attack','opposition.defend','unique.interpose','range.any')
    a.sheet.skills[0].tags.push(tag('unique.n-targets',{N:'2'}))
    const first=automatic?a:participant('Mara')
    if(automatic)b.sheet.skills[0].tags.push(tag('restriction.automatic'),tag('restriction.recipient-only'))
    else{
      room.actors.push({...first,position:2,review:{children:{}}})
      b.sheet.skills[0].tags.push(tag('unique.'+mode,{N:mode==='n-targets'?'2':'1'}))
      if(mode==='explosive-n'){
        room.actors[0].position=3
        a.sheet.skills[0].tags[2]=tag('range.any')
      }
    }
    first.play.root.effects.push({id:crypto.randomUUID(),name:'Hidden',kind:'Boon',active:true,source:'Cover',
      static:false,current:5,baseline:null,catalog:{...conditionPin,definitionId:'condition.boon.hidden'}})
    const targets=[first.id,c.id]
    applyCommand(room,'gm',{...bite,targets})
    const guard={...pay(b,70,c,bite.useId),interpose:!automatic,targets}
    applyCommand(room,'player',guard)
    for(const target of reverse?[...targets].reverse():targets)
      applyCommand(room,'player',{type:'combat-resolve',id:b.id,skill:guard.skill,useId:guard.useId,
        input:{target,mode:'apply',fdos:10,bindings:{}}})
    const parent=a.play.root.skillUses![0]
    const links=reactionLinks(room.actors,parent,a.id)
    assert.deepEqual(links[0].results.map(r=>r.value),reverse?[10,5]:[5,10],mode)
    assert.deepEqual(interposed(room.actors,parent,a.id).combat!.remaining,[b.id])
    assert.equal(reactionTotals(links,b.id).opposing,10,mode)
    assert.equal(reactionTotals(links,c.id).opposing,0,mode)
  }
})

test('Edition 46 · delayed Interpose keeps Defend on the pending recipient if the guard already took the hit',()=>{
  const {a,b,c,room,bite,pay}=reactionEncounter('trigger.on-attack','opposition.defend','unique.interpose',
    'unique.delay','restriction.recipient-only','range.any')
  a.sheet.skills[0].tags.push(tag('unique.n-targets',{N:'2'}))
  applyCommand(room,'gm',{...bite,targets:[b.id,c.id]})
  const guard={...pay(b,70,c,bite.useId),timing:{when:'Indefinitely',deferred:false},interpose:true}
  applyCommand(room,'player',guard)
  const resolve=(actor:typeof a,target:string,fdos:number)=>{
    const use=actor.play.root.skillUses![0]
    const linked=reactionTotals(reactionLinks(room.actors,use,actor.id),target)
    applyCommand(room,'gm',{type:'combat-resolve',id:actor.id,skill:use.id,useId:use.useId,
      input:{target,mode:'apply',fdos,bindings:{},linked,...linked}})
  }
  resolve(a,b.id,45)
  applyCommand(room,'gm',{type:'release-delay',id:b.id,skill:guard.skill,useId:guard.useId,targets:[c.id]})
  resolve(b,c.id,10)
  const links=reactionLinks(room.actors,a.play.root.skillUses![0],a.id)
  assert.equal(reactionTotals(links,b.id).opposing,0)
  assert.equal(reactionTotals(links,c.id).opposing,10)
  resolve(a,c.id,35)
  assert.deepEqual([b.play.root.damage,c.play.root.damage],[45,35])
})

test('Edition 46 · removing an unconditioned recipient cannot enable Automatic or debit the responder',()=>{
  const {a,b,c,room,bite,pay,offers}=reactionEncounter('trigger.on-attack','effect.recover','restriction.automatic','restriction.source-only','range.any')
  b.sheet.skills[0].tags.push(tag('restriction.if-recipient-x',{X:'Blind'}))
  a.sheet.skills[0].tags.push(tag('unique.n-targets',{N:'2'}))
  applyCommand(room,'gm',{...bite,targets:[c.id,b.id]})
  assert.equal(offers().length,0)
  applyCommand(room,'gm',{type:'remove',id:c.id})
  assert.equal(offers().length,0)
  assert.throws(()=>applyCommand(room,'gm',pay(b,62,a,bite.useId)))
  assert.equal(b.play.root.ap,3)
})

test('Edition 46 · intercepted Recipient Only Support stays scoped when the attacker replaces a recipient',()=>{
  for(const dual of [true,false]){
    const {a,b,c,room,bite,pay,skill}=reactionEncounter('trigger.on-attack','effect.support','restriction.recipient-only','range.any')
    const guard=skill('Intercept',80,'trigger.on-support','opposition.oppose','unique.interpose','restriction.automatic','range.any')
    a.sheet.skills.push(guard)
    a.sheet.skills[0].tags.push(tag('unique.n-targets',{N:'2'}))
    applyCommand(room,'gm',{...bite,targets:[b.id,dual?a.id:c.id]})
    const support=pay(b,60,b,bite.useId)
    applyCommand(room,'player',support)
    const defend={...pay(a,75,b,support.useId),skill:guard.id,damageId:''}
    applyCommand(room,'gm',defend)
    applyCommand(room,'gm',{type:'combat-resolve',id:a.id,skill:guard.id,useId:defend.useId,
      input:{target:b.id,mode:'apply',fdos:5,bindings:{}}})
    applyCommand(room,'gm',{type:'combat-resolve',id:b.id,skill:support.skill,useId:support.useId,
      input:{target:a.id,mode:'apply',fdos:15,bindings:{},opposing:5,linked:{support:0,opposing:5}}})
    const links=reactionLinks(room.actors,bite,a.id)
    assert.equal(reactionTotals(links,b.id).support,0)
    if(dual)assert.equal(reactionTotals(links,a.id).support,15)
    else assert.equal(reactionTotals(links,c.id).support,0)
  }
})

test('Edition 46 · one Reaction can both Defend and Support the same hit',()=>{
  for(const tags of [['opposition.defend','effect.support'],['effect.support','opposition.defend']]){
    const {a,b,c,room,bite,pay}=reactionEncounter('trigger.on-attack',...tags,'range.any')
    applyCommand(room,'gm',{...bite,targets:[c.id]})
    const guard=pay(b,70,c,bite.useId)
    applyCommand(room,'player',guard)
    applyCommand(room,'player',{type:'combat-resolve',id:b.id,skill:guard.skill,useId:guard.useId,
      input:{target:c.id,mode:'apply',fdos:10,bindings:{}}})
    const linked=reactionTotals(reactionLinks(room.actors,a.play.root.skillUses![0],a.id),c.id)
    assert.deepEqual(linked,{opposing:10,support:10})
    applyCommand(room,'gm',{type:'combat-resolve',id:a.id,skill:bite.skill,useId:bite.useId,
      input:{target:c.id,mode:'apply',fdos:45,bindings:{},linked,...linked}})
    assert.equal(c.play.root.damage,45)
  }
})

test('Autonomous N · removed AP is retained, deployment and recovery grant once even across reloads',()=>{
  for(const defeated of [false,true]){
    const a=participant('Rowan'),room=encounter(a),id=crypto.randomUUID()
    a.sheet.skills=[{id,name:'Prism',description:'',function:'Independent',total:20,buildPoints:null,
      entity:emptyIndependentBuild(),tags:[tag('independent.summon'),tag('independent.reset'),tag('independent.revive'),tag('independent.autonomous-n',{N:'2'})]}]
    a.play=resolveCorePlay(a.play,a.sheet)
    const pool=()=>a.play.independent[0].state
    Object.assign(pool(),{damage:defeated?100:0,defeated,ap:1})
    room.round=3
    Object.assign(a,{position:2,review:{children:{[id]:null}}})
    applyCommand(room,'gm',order(room,'start'))
    const summon=(to:number|null)=>applyCommand(room,'gm',{type:'turn-task',id:a.id,revision:a.revision,round:room.round,action:'summon',owner:id,to})
    assert.equal(pool().ap,defeated?0:1)
    summon(2)
    assert.equal(pool().defeated,false)
    assert.equal(pool().ap,defeated?2:3)
    pool().ap=0
    summon(null)
    Object.assign(a,structuredClone(a))
    summon(2)
    assert.equal(pool().ap,0)
    room.round++
    begin(room)
    assert.equal(pool().ap,2)
    summon(null)
    assert.equal(pool().ap,2)
    summon(2)
    assert.equal(pool().ap,2)
  }
})

test('Autonomous N · recovery without redeployment can grant AP only once during the owner turn',async()=>{
  const {editEntity,entityPlay}=await import('@mutts/core/domain/play')
  const a=participant('Mara'),room=encounter(a),id=crypto.randomUUID()
  a.sheet.skills=[{id,name:'Prism',description:'',function:'Independent',total:20,buildPoints:null,
    entity:emptyIndependentBuild(),tags:[tag('independent.autonomous-n',{N:'2'})]}]
  a.play=editEntity(resolveCorePlay(a.play,a.sheet),id,s=>({...s,damage:100,defeated:true}))
  room.round=3
  Object.assign(a,{position:2,review:{children:{[id]:2}}})
  applyCommand(room,'gm',order(room,'start'))
  const change=(defeated:boolean)=>applyCommand(room,'gm',{type:'play',id:a.id,
    play:editEntity(a.play,id,s=>({...s,damage:defeated?100:0,defeated}))})
  assert.equal(entityPlay(a.play,id).ap,0)
  change(false)
  assert.equal(entityPlay(a.play,id).ap,2)
  change(true)
  change(false)
  assert.equal(entityPlay(a.play,id).ap,0)
})

// Independent Tags · redeployment is a new Summon, not a Move or a fresh turn.
test('Detached Summon · atomically redeploy, pay the owner and preserve the turn',()=>{
  const a=participant('Mara'),room=encounter(a),id=crypto.randomUUID()
  const tags=[tag('independent.summon'),tag('independent.detached'),tag('independent.stationary'),
    tag('independent.autonomous-n',{N:'2'}),tag('independent.x-summon',{X:'Draining 5'})]
  a.sheet.skills=[{id,name:'Prism',description:'',function:'Independent',total:20,buildPoints:null,entity:emptyIndependentBuild(),tags}]
  a.sheet.flaws=[{id:crypto.randomUUID(),name:'Bond',description:'',flawPoints:null,magnitude:5,
    tags:[tag('flaw.n-when-summon-x',{N:'5',X:'Prism'})],bane:tag('flaw-bane.hinder-x',{X:'Health'})}]
  a.play=resolveCorePlay(a.play,a.sheet)
  room.round=3
  Object.assign(a,{position:2,review:{children:{[id]:null}}})
  applyCommand(room,'gm',order(room,'start'))
  const review=room.actors[0].review!
  review.done=[JSON.stringify([undefined,'Stamina'])]
  const use=(action:'redeploy'|'summon'|'move',to:number)=>applyCommand(room,'gm',{
    type:'turn-task',id:a.id,revision:a.revision,round:room.round,action,owner:id,to,
  })
  assert.throws(()=>use('redeploy',1))
  use('summon',1)
  assert.equal(a.play.root.damage,5)
  a.play.independent[0].state.ap=1
  assert.throws(()=>use('move',2))
  assert.throws(()=>use('redeploy',1))
  use('redeploy',5)
  assert.equal(room.actors[0].review?.children?.[id],5)
  assert.equal(a.play.root.damage,10)
  assert.equal(a.play.root.flawEvents?.length,2)
  assert.equal(a.play.independent[0].state.ap,1)
  assert.equal(room.actors[0].review?.reactionTask,undefined)
  tags.splice(-1,1,tag('independent.x-summon',{X:'Exhausting 2'}))
  a.play.root.ap=1
  const initial=structuredClone(a)
  assert.throws(()=>use('redeploy',2),/2 AP/)
  assert.deepEqual(a,initial)
  tags.splice(1,1)
  assert.throws(()=>use('redeploy',2),/Detached/)
})

// Edition 47 · Summon Flaws. The same commands are used by local and hosted encounters.
test('Prismlings · temporary contributions follow deployment, growth follows each paid use',()=>{
  const a=participant('Mara'),room=encounter(a)
  const [one,two]=[crypto.randomUUID(),crypto.randomUUID()]
  a.sheet.skills=[one,two].map((id,index)=>({id,name:'Prismling '+(index+1),description:'',function:'Independent',
    total:20,buildPoints:null,entity:emptyIndependentBuild(),tags:[tag('independent.summon'),tag('independent.detached')]}))
  const rules=['when-summon','when-summon-x','per-summon','while-summon-x']
  const growth=(rule:string)=>tag('flaw.n-'+rule,{N:'5',...(rule.endsWith('-x') && {X:'Prismling 1'})})
  a.sheet.flaws=[...rules,'combined'].map(name=>({id:crypto.randomUUID(),name,description:'',flawPoints:null,magnitude:0,
    tags:name==='combined'?[...rules.map(growth),tag('flaw.permanent')]:[growth(name)],bane:tag('flaw-bane.hinder-x',{X:'Stamina'})}))
  a.play=resolveCorePlay(a.play,a.sheet)
  room.round=3
  Object.assign(a,{position:2,review:{children:{[one]:null,[two]:null}}})
  applyCommand(room,'gm',order(room,'start'))
  room.actors[0].review!.done=[JSON.stringify([undefined,'Stamina'])]
  function use(owner:string,to:number|null,expected:number[],redeploy=false){
    applyCommand(room,'gm',{type:'turn-task',id:a.id,revision:a.revision,round:room.round,
      owner,...(redeploy && to!==null ? {action:'redeploy',to} : {action:'summon',to})})
    a.play=resolveCorePlay(JSON.parse(JSON.stringify(a.play)),a.sheet)
    const magnitudes=a.sheet.flaws.map(f=>a.play.root.effects.find(e=>e.id==='auto:'+f.id+'/'+f.bane!.id)!)
    assert.deepEqual(magnitudes.slice(0,4).map(e=>e.current),expected)
    const sum=expected.reduce((x,y)=>x+y)
    assert.equal(magnitudes[4].baseline,sum)
    assert.equal(magnitudes[4].current,sum)
    assert.ok(a.play.root.flawEvents?.every(e=>e.receipt && e.trigger.includes('When Summon')))
  }
  use(one,1,[5,5,5,5])
  use(two,4,[10,5,10,5])
  use(one,null,[10,5,5,0])
  use(one,1,[15,10,10,5])
  use(one,5,[20,15,10,5],true)
  use(one,null,[20,15,5,0])
  use(two,null,[20,15,0,0])
  assert.equal(a.play.root.flawEvents?.length,14)
})

test('Critical Failure on recovery removes a Summon and its bonuses until a Revive deployment',async()=>{
  const {availableTarget}=await import('../src/library/combat-targets.ts')
  const {entityPlay}=await import('@mutts/core/domain/play')
  const a=participant('Rowan'), b=participant('Wolf'), room=encounter(a,b)
  b.sheet.sheetType='enemy'
  const pet={id:crypto.randomUUID(),name:'Ashwing',description:'',function:'Independent' as const,
    total:50,buildPoints:100,entity:emptyIndependentBuild(),tags:['summon','detached','reset','revive'].map(t=>tag('independent.'+t))}
  pet.entity.skills.push({id:crypto.randomUUID(),name:'Push Away',function:'Reaction',description:'',total:55,buildPoints:null,
    tags:['trigger.on-move','effect.move','range.any','restriction.automatic','unique.innate'].map(t=>tag(t))})
  a.sheet.skills=[pet,{...pet,id:crypto.randomUUID(),name:'Other',entity:emptyIndependentBuild()}]
  a.sheet.flaws=[{id:crypto.randomUUID(),name:'Bond',description:'',flawPoints:null,magnitude:5,
    tags:[tag('flaw.n-per-summon',{N:'5'}),tag('flaw.n-while-summon-x',{N:'5',X:'Ashwing'}),tag('flaw.n-when-summon',{N:'5'})],
    bane:tag('flaw-bane.hinder-x',{X:'Health'})}]
  a.play=resolveCorePlay(a.play,a.sheet)
  const start=order(room,'start')
  start.entries[0].surprise=true
  applyCommand(room,'gm',start)
  applyCommand(room,'gm',{type:'turn-task',action:'deploy',round:1,id:a.id,revision:a.revision,
    placement:{zone:2,children:{[pet.id]:3,[a.sheet.skills[1].id]:null}},choice:{selected:[],pool:'parent'}})
  applyCommand(room,'gm',{type:'advance'})
  deploy(room)
  const state=()=>entityPlay(a.play,pet.id)
  Object.assign(state(),{damage:120,defeated:true})
  applyCommand(room,'gm',{type:'advance'})
  const task=startTasks(a).rolls.find(r=>r.recovery)!
  const bonus=()=>a.play.root.effects.find(e=>e.name==='Hinder X')?.current
  const before=bonus()!
  const reaction=()=>skillsFor(a,true).some(row=>row.skill.name==='Push Away')
  assert.ok(reaction())
  applyCommand(room,'gm',{type:'turn-task',action:'complete',round:room.round,id:a.id,revision:a.revision,
    key:task.key,entry:{mode:'Ordinary',raw:99}})
  assert.equal(state().recoveryLocked,true)
  assert.equal(room.actors.find(actor=>actor.id===a.id)?.review?.children?.[pet.id],null)
  assert.equal(availableTarget(a,pet.id),false)
  assert.equal(reaction(),false)
  assert.equal(bonus(),before-10)
  assert.equal(bonus(),10)
  applyCommand(room,'gm',{type:'turn-task',action:'summon',round:room.round,id:a.id,revision:a.revision,owner:pet.id,to:2})
  assert.equal(availableTarget(a,pet.id),true)
  assert.deepEqual([state().damage,state().defeated,state().recoveryLocked],[0,false,undefined])
  assert.equal(bonus(),before+5)
})

test('Recovery removal blocks a direct Reaction from the sheet even if the Zone is still recorded',async()=>{
  const {editEntity,entityPlay}=await import('@mutts/core/domain/play')
  for(const locked of ['child','owner','neither']){
    const {b,c,room,bite,pay}=reactionEncounter('trigger.on-attack','opposition.defend','restriction.automatic','unique.innate','restriction.recipient-only','range.any')
    const watch=b.sheet.skills[0]
    assert.ok(watch.function==='Reaction')
    const child={id:crypto.randomUUID(),name:'Wisp',function:'Independent' as const,description:'',buildPoints:null,total:50,
      tags:[],entity:{...emptyIndependentBuild(),skills:[watch]}}
    b.sheet.skills=[child]
    b.play=editEntity(b.play,child.id,s=>({...s,defeated:true,damage:275,...(locked==='child'&&{recoveryLocked:true as const})}))
    if(locked==='owner')Object.assign(b.play.root,{damage:500,defeated:true,recoveryLocked:true})
    b.play=resolveCorePlay(b.play,b.sheet)
    room.actors[1].review!.children![child.id]=2
    applyCommand(room,'gm',{...bite,targets:[c.id]})
    assert.equal(reactionEvents(room.actors,3,watch,b.id+'/'+child.id).length,locked==='neither'?1:0)
    const attempt=()=>applyCommand(room,'player',{...pay(b,27,c,bite.useId),skill:watch.id,owner:child.id})
    if(locked==='neither')attempt()
    else assert.throws(attempt,/Deploy this Independent/)
    assert.equal(entityPlay(b.play,child.id).skillUses?.length??0,locked==='neither'?1:0)
  }
})

test('Late Deployment excludes the arriving Summon from attacks, payments and Automatic offers until deployment',()=>{
  const {room,a,b,bite}=reactionEncounter('trigger.on-attack','opposition.defend','restriction.automatic','range.any')
  const sheet=participant('Late')
  const pet={id:crypto.randomUUID(),name:'Shard',description:'',function:'Independent' as const,
    total:20,buildPoints:null,entity:emptyIndependentBuild(),tags:[tag('independent.summon'),tag('independent.detached')]}
  assert.ok(b.sheet.skills[0].function==='Reaction')
  pet.entity.skills=[structuredClone(b.sheet.skills[0])]
  sheet.sheet.skills=[pet]
  sheet.play.root.ap=6
  a.sheet.skills[0].tags[2]=tag('range.any')
  applyCommand(room,'gm',{type:'add',sheet,quantity:1})
  const late=room.actors.at(-1)!, target=late.id+'/'+pet.id
  assert.equal(late.play!.root.ap,0)
  applyCommand(room,'gm',bite)
  const before=a.play.root.ap
  for(const phase of ['initiative','deployment']){
    if(phase==='deployment')applyCommand(room,'gm',order(room,'arrivals'))
    assert.ok(!targetDetails(room.actors).some(row=>row.key===target || row.key===late.id))
    assert.throws(()=>applyCommand(room,'gm',{...bite,useId:crypto.randomUUID(),targets:[target]}),/eligible/)
    assert.equal(a.play.root.ap,before)
    assert.ok(!responses(room.actors,3).some(r=>r.actor.id===late.id))
    assert.throws(()=>applyCommand(room,'gm',{...bite,id:late.id,owner:pet.id,skill:pet.entity.skills[0].id,
      triggerId:bite.useId,useId:crypto.randomUUID(),damageId:''}),/Deployment/)
  }
  applyCommand(room,'gm',{type:'turn-task',action:'deploy',id:late.id,revision:late.revision,round:3,
    placement:{zone:2,children:{[pet.id]:2}},choice:{selected:[],pool:'parent'}})
  assert.ok(targetDetails(room.actors).some(row=>row.key===target))
  assert.equal(late.play!.root.ap,0)
  late.play!.root.ap=2
  assert.ok(responses(room.actors,3).some(r=>r.self===target && r.automatic))
})

test('Rejoining restores identity for the same seat and Character without restoring AP',()=>{
  const {room}=reactionEncounter('trigger.on-attack','effect.recover','range.any')
  const sheet=participant('Returning')
  sheet.play.root.ap=6
  function join(key:string){
    applyCommand(room,key,{type:'add',sheet,quantity:1})
    const actor=room.actors.at(-1)!
    applyCommand(room,'gm',order(room,'arrivals'))
    applyCommand(room,'gm',{type:'turn-task',action:'deploy',id:actor.id,revision:actor.revision,round:3,
      placement:{zone:2,children:{}},choice:{selected:[],pool:'parent'}})
    return actor
  }
  const first=join('guest')
  assert.equal(first.play!.root.ap,0)
  first.play!.root.ap=2
  applyCommand(room,'gm',{type:'remove',id:first.id})
  assert.equal(join('other').play!.root.ap,0)
  const returned=join('guest')
  assert.equal(returned.id,first.id)
  assert.equal(returned.play!.root.ap,0)
})

// Combat Rules · removing the current combatant must not consume a late
// arrival's Start of Turn or reopen a running encounter as a fresh roster.
test('A late Independent receives its first Autonomous grant after Deployment exactly once',()=>{
  const first=participant('First'),late=participant('Late'),room=encounter(first)
  room.round=3
  Object.assign(first,{position:2,review:{children:{}}})
  applyCommand(room,'gm',order(room,'start'))
  const id=crypto.randomUUID()
  late.sheet.skills=[{id,name:'Shard',description:'',function:'Independent',total:20,buildPoints:null,
    entity:emptyIndependentBuild(),tags:[tag('independent.autonomous-n',{N:'2'})]}]
  late.play=resolveCorePlay(late.play,late.sheet)
  applyCommand(room,'gm',{type:'add',sheet:late,quantity:1})
  applyCommand(room,'gm',order(room,'arrivals'))
  applyCommand(room,'gm',{type:'remove',id:first.id})
  const a=room.actors[0]
  assert.equal(room.turn,a.id)
  assert.equal(a.review?.round,undefined)
  assert.equal(a.play!.independent[0].state.ap,0)
  applyCommand(room,'gm',{type:'turn-task',action:'deploy',id:a.id,revision:a.revision,round:room.round,
    placement:{zone:2,children:{[id]:2}},choice:{selected:[],pool:'parent'}})
  assert.equal(a.play!.independent[0].state.ap,2)
  a.play!.independent[0].state.ap=1
  begin(room)
  assert.equal(a.play!.independent[0].state.ap,1)
  assert.equal(a.review?.automatic?.filter(n=>n.includes('Autonomous')).length,1)
})

test('An encounter without a current turn keeps new arrivals out of play until Deployment',()=>{
  const first=participant('First'),extra=participant('Extra'),room=encounter(first)
  room.round=3
  Object.assign(first,{position:2,review:{children:{}}})
  applyCommand(room,'gm',order(room,'start'))
  applyCommand(room,'gm',{type:'add',sheet:participant('Pending'),quantity:1})
  applyCommand(room,'gm',{type:'remove',id:first.id})
  assert.equal(room.turn,null)
  extra.play.root.ap=6
  applyCommand(room,'gm',{type:'add',sheet:extra,quantity:1})
  const actor=room.actors.at(-1)!
  assert.equal(actor.play?.root.ap,0)
  assert.ok(!targetDetails(room.actors).some(r=>r.key===actor.id))
  applyCommand(room,'gm',order(room,'start'))
  assert.ok(actor.review?.arriving)
  assert.ok(!targetDetails(room.actors).some(r=>r.key===actor.id))
})

// Combat Rules · Deployment precedes Surprise even if the last placement is removed.
for (const keepEarlier of [false,true]) test('Pending Deployment survives removal with '+(keepEarlier?'a prior placement':'no current turn'),()=>{
  const original=participant('Original'),late=participant('Late')
  const room=encounter(...(keepEarlier?[participant('Earlier')]:[]),original)
  late.sheet.skills=[{id:crypto.randomUUID(),name:'Deploy',function:'Action',description:'',total:50,buildPoints:50,tags:[tag('unique.deployment')]}]
  const start=order(room,'start')
  for(const entry of start.entries)entry.initiative=entry.id===original.id?10:20
  applyCommand(room,'gm',start)
  if(keepEarlier){deploy(room);applyCommand(room,'gm',{type:'advance'})}
  deploy(room)
  applyCommand(room,'gm',{type:'add',sheet:late,quantity:1})
  applyCommand(room,'gm',{type:'remove',id:original.id})
  assert.equal(room.round,1)
  const init=order(room,room.turn?'arrivals':'start')
  assert.equal(init.entries.length,1)
  init.entries[0].surprise=true
  applyCommand(room,'gm',init)
  const x=room.actors.at(-1)!
  applyCommand(room,'gm',{type:'turn-task',id:x.id,round:1,revision:x.revision,action:'deploy',
    choice:{selected:[],pool:'parent'},placement:{zone:1,children:{}}})
  applyCommand(room,'gm',{type:'advance'})
  assert.ok(room.actors.find(a=>a.id===room.turn)?.review?.closing)
  applyCommand(room,'gm',{type:'turn-task',id:x.id,round:1,revision:x.revision,action:'pass',key:skillsFor(x)[0].key})
  applyCommand(room,'gm',{type:'advance'})
  assert.equal(room.round,2)
  assert.equal(room.turn,x.id)
})

// Delayed N and Delayed N X · preserve the original target, queue and former
// Initiative when no active combatant remains to hold a pending application.
for(const effect of [false,true])for(const drop of ['retained','removed','empty']){
  test((effect?'Scheduled Boon':'Delayed Skill')+' resumes before the first returning target, temporary holder '+drop,()=>{
    const {room,a,b,use}=delayEncounter(effect,false)
    const target=participant('First')
    room.sources={[b.id]:target.id}
    room.owners[b.id]='gm'
    room.hostCharacters={[b.id]:target.id}
    applyCommand(room,'gm',{type:'add',sheet:participant('Slow'),quantity:1})
    for(const id of [b.id,a.id])applyCommand(room,'gm',{type:'remove',id})
    const holder=room.actors[0]
    const key=holder.review!.former![0].key
    if(drop==='empty'){
      applyCommand(room,'gm',{type:'remove',id:holder.id})
      assert.equal(room.actors.length,0)
      assert.equal(room.waitingDelays?.[0].key,key)
    }
    applyCommand(room,'gm',{type:'add',sheet:target,quantity:1})
    assert.equal(room.waitingDelays,undefined)
    if(drop==='removed')applyCommand(room,'gm',{type:'remove',id:holder.id})
    const saved={...room,...fromParts(structuredClone(encounterParts(room)))}
    const init=order(saved,'start')
    for(const entry of init.entries)entry.initiative=entry.id===b.id?20:10
    applyCommand(saved,'gm',init)
    assert.equal(saved.round,4)
    assert.equal(saved.turn,b.id)
    for(const x of saved.actors)applyCommand(saved,'gm',{type:'turn-task',id:x.id,round:4,revision:x.revision,
      action:'deploy',choice:{selected:[],pool:'parent'},placement:{zone:2,children:{}}})
    const first=saved.actors.find(x=>x.id===b.id)!
    assert.equal(first.review?.round,undefined)
    assert.deepEqual(saved.actors.flatMap(dueFormer).map(item=>[item.key,item.useId,item.counted]),[[key,use.useId,4]])
    const cmd={type:'turn-task' as const,id:b.id,round:4,revision:first.revision,action:'complete' as const,key}
    applyCommand(saved,'gm',cmd)
    assert.equal(first.review?.round,4)
    assert.equal(first.play!.root.effects[0]?.current,effect?3:undefined)
    assert.throws(()=>applyCommand(saved,'gm',cmd))
    assert.equal(saved.actors.flatMap(dueFormer).length,0)
  })
}

// Combat Rules · One turn per combatant per round, including Surprise.
for(const surprise of [false,true])test('Rejoining below the current Initiative cannot grant another turn · Surprise '+surprise,()=>{
  const {room,b,advance,runStart}=delayEncounter(false,false,surprise)
  const original=participant('First')
  room.sources={[b.id]:original.id}
  room.owners[b.id]='seat'
  const round=room.round
  const ap=0
  for(let visit=0;visit<2;visit++){
    applyCommand(room,'seat',{type:'remove',id:b.id})
    applyCommand(room,'seat',{type:'add',sheet:original,quantity:1})
    const init=order(room,'arrivals')
    Object.assign(init.entries[0],{initiative:10,surprise})
    applyCommand(room,'gm',init)
    const actor=room.actors.find(a=>a.id===b.id)!
    applyCommand(room,'seat',{type:'turn-task',id:b.id,round,revision:actor.revision,
      action:'deploy',choice:{selected:[],pool:'parent'},placement:{zone:2,children:{}}})
    assert.equal(actor.play!.root.ap,ap)
  }
  advance()
  assert.equal(room.round,round+1)
  const current=room.actors.find(a=>a.id===room.turn)!
  runStart(current)
  assert.notEqual(current.id,b.id)
  assert.equal(room.actors.find(a=>a.id===b.id)!.play!.root.ap,ap)
})

test('Deployment · a spent use and a pass survive repeated returns, other Skills stay available',()=>{
  const caster=participant('Caster'),friend=participant('Ally'),room=encounter()
  caster.sheet.skills=['Used','Passed','Ready'].map(name=>({id:crypto.randomUUID(),name,function:'Action',total:50,
    description:'',buildPoints:50,tags:[tag('effect.recover'),tag('unique.deployment'),tag('range.any')]}))
  friend.play.root.damage=40
  const join=()=>applyCommand(room,'seat',{type:'add',sheet:caster,quantity:1})
  join()
  applyCommand(room,'gm',{type:'add',sheet:friend,quantity:1})
  const [a,b]=room.actors
  const init=order(room,'start')
  init.entries[0].initiative=30
  applyCommand(room,'gm',init)
  for(const actor of [a,b]){
    assert.equal(room.turn,actor.id)
    deploy(room)
    applyCommand(room,'gm',{type:'advance'})
  }
  const [used,passed]=skillsFor(a)
  const pay={type:'combat-pay' as const,id:a.id,skill:used.skill.id,useId:crypto.randomUUID(),targets:[b.id],
    payment:'deployment',pool:'parent',stunt:fresh(),entry:{raw:35,mode:'Ordinary'},damageId:''}
  applyCommand(room,'seat',pay)
  applyCommand(room,'seat',{type:'combat-resolve',id:a.id,skill:pay.skill,useId:pay.useId,
    input:{target:b.id,fdos:15,bindings:{},mode:'apply'}})
  applyCommand(room,'seat',{type:'turn-task',id:a.id,revision:a.revision,round:1,action:'pass',key:passed.key})
  for(let visit=0;visit<2;visit++){
    applyCommand(room,'seat',{type:'remove',id:a.id})
    join()
    applyCommand(room,'gm',order(room,'arrivals'))
    const actor=room.actors.find(x=>x.id===a.id)!
    applyCommand(room,'seat',{type:'turn-task',id:a.id,round:1,revision:actor.revision,
      action:'deploy',choice:{selected:[],pool:'parent'},placement:{zone:2,children:{}}})
    const rows=skillsFor(actor)
    assert.ok(rows[0].spent && rows[1].passed && rows[2].available)
    assert.throws(()=>applyCommand(room,'seat',{...pay,useId:crypto.randomUUID()}),/unavailable/)
    assert.equal(b.play!.root.damage,25)
  }
  assert.ok(skillsFor(caster).every(row=>row.available))
})

test('Targeting · removal cannot discard a paid roll or duplicate a completed recipient',()=>{
  const a=participant('Caster'),b=participant('First'),c=participant('Second'),room=encounter(a,b,c)
  const skill={id:crypto.randomUUID(),name:'Echo',function:'Action' as const,total:50,description:'',buildPoints:50,
    tags:[tag('effect.attack'),tag('damage.slashing'),tag('unique.n-targets',{N:'2'}),tag('range.any')]}
  a.sheet.skills=[skill]
  applyCommand(room,'gm',order(room,'start'))
  for(const actor of [a,b,c]){
    assert.equal(room.turn,actor.id)
    deploy(room)
    applyCommand(room,'gm',{type:'advance'})
  }
  a.play.root.ap=3
  const use={id:a.id,skill:skill.id,useId:crypto.randomUUID()}
  applyCommand(room,'gm',{type:'combat-pay',...use,targets:[b.id,c.id],payment:'ap',pool:'parent',
    stunt:fresh(),entry:{raw:35,mode:'Ordinary'},damageId:skill.tags[1].id,assistedRemove:true,picks:[]})
  const leave=()=>applyCommand(room,'gm',{type:'remove',id:a.id})
  const resolve=(target:string)=>applyCommand(room,'gm',{type:'combat-resolve',...use,input:{target,fdos:15,bindings:{},mode:'apply'}})
  assert.throws(leave,/pending Skill/)
  resolve(b.id)
  assert.throws(leave,/pending Skill/)
  assert.equal(a.play.root.ap,2)
  resolve(c.id)
  leave()
  assert.deepEqual([b.play.root.damage,c.play.root.damage],[15,15])
})

test('Initiative · if the last holder already acted, its delay precedes the next round’s first turn',()=>{
  const {room,a,b,use}=delayEncounter(true,false)
  const sheet=participant('First')
  room.sources={[b.id]:sheet.id}
  room.owners[b.id]='seat'
  applyCommand(room,'gm',{type:'remove',id:a.id})
  assert.equal(b.review?.round,4)
  applyCommand(room,'seat',{type:'remove',id:b.id})
  const saved=structuredClone(room)
  assert.equal(saved.waitingDelays?.[0].useId,use.useId)
  applyCommand(saved,'seat',{type:'add',sheet,quantity:1})
  applyCommand(saved,'gm',order(saved,'start'))
  const first=saved.actors[0]
  assert.equal(saved.round,5)
  assert.equal(first.id,b.id)
  applyCommand(saved,'seat',{type:'turn-task',action:'deploy',id:first.id,round:5,revision:first.revision,
    placement:{zone:2,children:{}},choice:{selected:[],pool:'parent'}})
  assert.equal(first.review?.round,undefined)
  const [item]=dueFormer(first)
  assert.equal(item.counted,4)
  applyCommand(saved,'gm',{type:'turn-task',action:'complete',id:first.id,round:5,revision:first.revision,key:item.key})
  assert.equal(first.play!.root.effects[0].current,3)
  assert.equal(first.review?.round,5)
})

test('Edition 54 · cap Autonomous AP at owner turn end and add one grant after a Reaction', async () => {
  const {begin,endTasks}=await import('../src/shared/turn-review.ts')
  const a=participant('Rowan'), room=encounter(a), id=crypto.randomUUID()
  a.sheet.skills=[{id,name:'Prism',description:'',function:'Independent',total:20,buildPoints:null,
    entity:emptyIndependentBuild(),tags:[tag('independent.autonomous-n',{N:'2'})]}]
  a.play=resolveCorePlay(a.play,a.sheet)
  room.round=3
  Object.assign(a,{position:2,review:{children:{[id]:2}}})
  const pool=()=>a.play.independent[0].state
  applyCommand(room,'gm',order(room,'start'))
  assert.equal(pool().ap,2)
  a.play.root.ap=1
  pool().ap=4
  assert.deepEqual(endTasks(a).excess,[{id,name:'Prism',ap:4,cap:2}])
  finish(a,undefined,[])
  assert.equal(a.play.root.ap,1)
  assert.equal(pool().ap,2)
  pool().ap=1
  room.round++
  begin(room)
  assert.equal(pool().ap,3)
  begin(room)
  assert.equal(pool().ap,3)
})

test('Edition 55 · an absent Summon keeps AP until owner turn end, skips grants and cannot edit its pool',()=>{
  const a=participant('Rowan'),room=encounter(a),id=crypto.randomUUID()
  a.sheet.skills=[{id,name:'Prism',description:'',function:'Independent',total:20,buildPoints:null,
    entity:emptyIndependentBuild(),tags:[tag('independent.summon'),tag('independent.detached'),tag('independent.autonomous-n',{N:'2'})]}]
  a.play=resolveCorePlay(a.play,a.sheet)
  const pool=()=>a.play.independent[0].state
  Object.assign(a,{position:2,review:{children:{[id]:2}}})
  room.round=3
  pool().ap=2
  applyCommand(room,'gm',order(room,'start'))
  const summon=(to:number|null)=>applyCommand(room,'gm',{type:'turn-task',id:a.id,revision:a.revision,round:room.round,action:'summon',owner:id,to})
  assert.equal(pool().ap,4)
  summon(null)
  const play=structuredClone(a.play)
  play.independent[0].state.ap=5
  assert.throws(()=>applyCommand(room,'gm',{type:'play',id:a.id,play}),/while the Independent is removed/)
  Object.assign(a,structuredClone(a))
  summon(2)
  assert.equal(pool().ap,4)
  summon(null)
  assert.deepEqual(endTasks(a).excess,[{id,name:'Prism',ap:4,cap:2}])
  for(let i=0;i<3;i++){
    finish(a,undefined,[])
    assert.equal(pool().ap,2)
    room.round++
    begin(room)
    assert.equal(pool().ap,2)
  }
  summon(2)
  assert.equal(pool().ap,4)
})

test('Edition 55 · transferring a Summon moves its pool and leaves the turn grant with the right owner',()=>{
  for(const incoming of [0,2])for(const active of [0,1])for(const mode of ['absent','deployed','redeploy','recovery']){
    if(!active && mode!=='absent')continue
    const a=participant('Rowan'),b=participant('Alex'),room=encounter(a,b),id=crypto.randomUUID()
    a.sheet.skills=[{id,name:'Prism',description:'',function:'Independent',total:20,buildPoints:null,
      entity:emptyIndependentBuild(),tags:[tag('independent.summon'),tag('independent.detached'),tag('reward-unique.transferable'),
        tag('reward-independent.no-improvement'),tag('independent.autonomous-n',{N:'2'})]}]
    for(const h of [a,b]){
      h.play=resolveCorePlay(h.play,h.sheet)
      h.play.root.ap=4
      Object.assign(h,{position:2,review:{children:h===a?{[id]:mode==='absent'?null:2}:{}}})
      room.owners[h.id]=h.name
    }
    a.play.independent[0].state.ap=incoming
    const owner=[a,b][active]
    room.round=3
    room.turn=owner.id
    begin(room)
    const transfer=(from:typeof a,to:typeof a)=>{
      const ticket=crypto.randomUUID()
      const prior=from.play.root.ap!
      applyCommand(room,from.name,{type:'transfer',ticket,id:from.id,to:to.id,skill:id,recipientPays:false})
      applyCommand(room,to.name,{type:'answer-transfer',ticket,answer:'accept'})
      assert.equal(from.play.root.ap,prior-1)
      assert.equal(from.play.independent.length,0)
      assert.ok(!room.actors.find(h=>h.id===from.id)!.review?.autonomousDue?.length)
      for(const h of [a,b])assert.ok(isPlayState(h.play,h.sheet))
    }
    transfer(a,b)
    if(!active)transfer(b,a)
    const summon=(to:number|null)=>applyCommand(room,owner.name,{type:'turn-task',id:owner.id,revision:owner.revision,round:room.round,action:'summon',owner:id,to})
    assert.equal(owner.play.independent[0].state.ap,incoming,'transfer alone gives no AP')
    if(mode==='recovery'){
      for(const defeated of [true,false]){
        const play=structuredClone(owner.play)
        Object.assign(play.independent[0].state,{damage:defeated?100:0,defeated})
        applyCommand(room,'gm',{type:'play',id:owner.id,play})
      }
    }else if(mode==='redeploy'){
      room.actors[1].review!.done=[JSON.stringify([undefined,'Stamina'])]
      applyCommand(room,owner.name,{type:'turn-task',id:owner.id,revision:owner.revision,round:3,action:'redeploy',owner:id,to:3})
    }else{
      if(mode==='deployed')summon(null)
      summon(2)
    }
    const expected=mode==='recovery'?2:incoming+2
    assert.equal(owner.play.independent[0].state.ap,expected,mode)
    summon(null)
    const other=active?a:b
    transfer(owner,other)
    transfer(other,owner)
    summon(2)
    assert.equal(owner.play.independent[0].state.ap,expected)
  }
})


test('Automatic Draining Reaction offers the GM only AP remaining after Defeat',()=>{
  for(const pool of ['own','parent']){
    const {b,room,bite,pay}=reactionEncounter('trigger.on-attack','opposition.defend','restriction.reactive','restriction.automatic','range.self-only')
    const reaction=b.sheet.skills[0],id=crypto.randomUUID()
    reaction.tags.push(tag('restriction.draining-n',{N:'5'}))
    const request={...pay(b,100,b,bite.useId),pool,owner:id,targets:[b.id+'/'+id]}
    const entity=emptyIndependentBuild()
    assert(reaction.function==='Reaction')
    entity.skills.push(reaction)
    b.sheet.skills=[{id,name:'Prism',description:'',total:50,buildPoints:null,function:'Independent',
      tags:[tag('independent.autonomous-n',{N:'2'})],entity}]
    b.play.root.ap=2
    room.actors[1].review!.children={[id]:2}
    b.play.independent=[{id,state:{...emptyEntityPlay(2),damage:245}}]
    Object.assign(bite,{targets:request.targets})
    applyCommand(room,'gm',bite)
    applyCommand(room,'player',request)
    const choice='Overextended Effort'
    const decision={type:'gm-critical' as const,id:b.id,useId:request.useId,choice}
    assert.deepEqual(room.actors[1].review?.gmRoll?.options.filter(o=>o.startsWith(choice)),[choice])
    assert.throws(()=>applyCommand(room,'gm',{...decision,choice:choice+' · Independent'}),/Critical outcome/)
    assert.equal(b.play.root.ap,2)
    applyCommand(room,'gm',decision)
    assert.equal(b.play.root.ap,pool==='own'?1:0)
    assert.equal(b.play.independent[0].state.ap,0)
    assert.equal(b.play.independent[0].state.defeated,true)
  }
})
