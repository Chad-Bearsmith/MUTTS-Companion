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
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(a.play.root.ap, 6)
  assert.equal(b.play.root.ap, 8)
  assert.equal(room.turn, b.id)
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(b.play.root.ap, 0)
  assert.equal(room.round, 3)
  assert.equal(room.turn, a.id)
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
