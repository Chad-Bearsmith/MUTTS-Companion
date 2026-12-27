import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyPlay } from '@mutts/core/domain/play'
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

import { startTasks } from '../src/shared/turn-review.ts'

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
test('only the outgoing pool is capped, including a round boundary and an explicit zero threshold', () => {
  const a = participant('A'),
    b = participant('B'),
    room = encounter(a, b)
  a.play.root.ap = 9
  b.play.root.ap = 8
  b.play.root.apThreshold = 0
  applyCommand(room, 'gm', order(room, 'start'))
  assert.equal(a.play.root.ap, 9)
  deploy(room)
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(a.play.root.ap, 6)
  assert.equal(b.play.root.ap, 8)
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
  a.play.root.ap = 2
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(a.play.root.ap, 2)
})

test('AP retention uses Stamina penalties and bonuses and excludes Initiative-only effects', () => {
  const a = participant('A'),
    room = encounter(a)
  a.play.root.ap = 12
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
  a.play = resolveCorePlay(a.play, a.sheet)
  a.play.independent[0].state.damage = 12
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
  applyCommand(room, 'gm', cmd)
  assert.equal(a.play.independent[0].state.damage, 0)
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
  room.round = 3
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
  assert.equal(due(a, 4, 'start').length, 1)
  applyCommand(room, 'gm', { type: 'release-delay', ...use })
  assert.equal(due(a, 4, 'start').length, 1)
  applyCommand(room, 'gm', {
    type: 'combat-resolve',
    ...use,
    input: { target: a.id, fdos: 15, bindings: {}, mode: 'table' },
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
