import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlay } from '@mutts/core/domain/play'
import type { Skill } from '@mutts/core/domain/sheet'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { tag, example } from './activation-fixture.ts'
import { conditionPin } from '../src/library/core.ts'
import { conditionKey } from '../src/library/condition-groups.ts'
import { newZone } from '../src/library/environment.ts'
import { fresh } from '../src/library/stunting.ts'
import { applyCommand, publicView, type Room } from '../src/shared/model.ts'
import { dueFormer, handOffDelays } from '../src/shared/departed-delays.ts'
import { reactionEvents, reactionLinks } from '../src/shared/targets.ts'
import { responses } from '../src/shared/responses.ts'

// SRD 43 · Targeting, Selections, Order of Operations & Resolutions, Reaction Skills.
function encounter(numbered = false) {
  const sheet = example(),
    target = example()
  const skill: Skill = {
    id: crypto.randomUUID(),
    name: 'Order',
    description: '',
    function: 'Action',
    buildPoints: 125,
    total: 75,
    tags: [
      tag(numbered ? 'restriction.delayed-n' : 'unique.delay', numbered ? { N: '1' } : {}),
      tag('bane.compel'),
      tag('range.any'),
    ],
  }
  sheet.sheet.skills = [skill]
  target.sheet.skills = []
  const a = { ...sheet, play: emptyPlay(), initiative: 10, surprise: false, tie: 0, targets: {} }
  a.play.root.ap = 5
  const room: Room = { revision: 1, round: 3, turn: a.id, actors: [a], gmKey: 'gm', owners: {}, numbers: {} }
  function add(seat = 'gm') {
    applyCommand(room, seat, { type: 'add', sheet: target, quantity: 1 })
    const b = room.actors.at(-1)!
    b.pendingInitiative = false
    return b
  }
  const b = add()
  const useId = crypto.randomUUID()
  const pay = {
    type: 'combat-pay' as const,
    id: a.id,
    skill: skill.id,
    useId,
    entry: { raw: 3, mode: 'Ordinary' },
    payment: 'ap',
    pool: 'parent',
    assistedRemove: true as const,
    damageId: '',
    picks: [],
    stunt: fresh(),
    compulsion: 'Stay',
    targets: [b.id],
    timing: { when: 'Indefinitely', deferred: false },
  }
  const release = { type: 'release-delay' as const, id: a.id, skill: skill.id, useId, targets: [] as string[] }
  const remove = (id: string) => applyCommand(room, 'gm', { type: 'remove', id })
  const use = () => a.play.root.skillUses!.find((u) => u.useId === useId)!
  const watcher: Skill = {
    ...skill,
    id: crypto.randomUUID(),
    function: 'Reaction',
    tags: [tag('trigger.on-attack'), tag('restriction.if-success')],
  }
  return { a, b, room, skill, pay, release, use, add, remove, watcher }
}

test('Delayed targets return under the same owner and sheet only', () => {
  const { a, b, room, pay, release, use, add, remove } = encounter()
  applyCommand(room, 'gm', pay)
  remove(b.id)
  assert.equal(JSON.stringify(publicView(room, 'other')).includes('departed'), false)
  const other = add('other')
  assert.notEqual(other.id, b.id)
  const returned = add()
  assert.equal(returned.id, b.id)
  assert.ok(returned.revision > b.revision)
  applyCommand(room, 'gm', release)
  assert.deepEqual(use().combat?.remaining, [b.id])
  assert.equal(use().options[0].variable, 'Stay')
  assert.equal(a.play.root.ap, 4)
})

test('A paid indefinite delay survives removal and round handoff without blocking turns or firing early', () => {
  const { a, b, room, pay, use, remove, watcher } = encounter()
  applyCommand(room, 'gm', pay)
  const original = structuredClone(use())
  remove(a.id)
  room.round++
  handOffDelays(room, b, room.round, undefined)
  assert.equal(dueFormer(b).length, 0)
  const item = b.review!.former![0]
  assert.equal(item.kind, 'skill')
  assert.deepEqual(item.use, original)
  assert.equal(reactionEvents(room.actors, room.round, watcher, b.id).length, 0)
  const task = { type: 'turn-task' as const, id: b.id, key: item.key, round: room.round, revision: b.revision }
  applyCommand(room, 'gm', { ...task, action: 'release-former', targets: [], compulsion: 'Change' })
  const due = dueFormer(b)[0]
  assert.equal(due.kind, 'skill')
  assert.equal(due.use.options[0].variable, 'Stay')
  assert.deepEqual(due.use.roll, original.roll)
  assert.equal(due.use.paymentReceipt, original.paymentReceipt)
  applyCommand(room, 'gm', { ...task, revision: b.revision, action: 'complete', recipients: [b.id] })
  assert.equal(reactionEvents(room.actors, room.round, watcher, b.id)[0]?.id, original.useId)
  assert.equal(dueFormer(b).length, 0)
})

test('Delayed N · a departed caster must choose Compel before responses and wait for Guided passes', () => {
  const { a, b, room, pay, remove, watcher } = encounter(true)
  b.sheet!.skills = [{ ...watcher, tags: [tag('trigger.on-attack'), tag('range.self')] }]
  b.play!.root.ap = 3
  applyCommand(room, 'gm', { ...pay, targets: [], timing: { ...pay.timing, deferred: true } })
  remove(a.id)
  room.round++
  handOffDelays(room, b, room.round, undefined)
  const item = dueFormer(b)[0]
  const task = { type: 'turn-task' as const, id: b.id, key: item.key, round: room.round, revision: b.revision }
  assert.equal(responses(room.actors, room.round).length, 0)
  assert.throws(() => applyCommand(room, 'gm', { ...task, action: 'complete' }), /selections/)
  const release = { ...task, action: 'release-former' as const, targets: [b.id] }
  assert.throws(() => applyCommand(room, 'gm', release), /compulsion/)
  applyCommand(room, 'gm', { ...release, compulsion: 'Flee' })
  const due = dueFormer(b)[0]
  assert.equal(due.kind, 'skill')
  assert.equal(due.use.options[0].variable, 'Flee')
  const response = responses(room.actors, room.round)[0]
  assert.equal(response.event.id, pay.useId)
  assert.throws(
    () => applyCommand(room, 'gm', { ...task, revision: b.revision, action: 'complete' }),
    /Awaiting Reaction/,
  )
  applyCommand(room, 'gm', { ...task, revision: b.revision, action: 'reaction-pass', key: response.key })
  applyCommand(room, 'gm', { ...task, revision: b.revision, action: 'complete', recipients: [b.id] })
  assert.equal(dueFormer(b).length, 0)
})

test('Releasing an older use preserves both After Resolution windows until turn close', () => {
  const { a, b, room, pay, release, use, watcher } = encounter()
  applyCommand(room, 'gm', pay)
  const second = crypto.randomUUID()
  applyCommand(room, 'gm', { ...pay, useId: second, timing: undefined, compulsion: 'Go' })
  function finish(useId: string) {
    const paid = a.play.root.skillUses!.find((u) => u.useId === useId)!
    applyCommand(room, 'gm', {
      type: 'combat-resolve',
      id: a.id,
      skill: pay.skill,
      useId,
      input: { mode: 'apply', bindings: {}, target: b.id, fdos: paid.roll!.degrees },
    })
  }
  finish(second)
  applyCommand(room, 'gm', release)
  finish(pay.useId)
  assert.ok(use().result)
  assert.deepEqual(
    reactionEvents(room.actors, room.round, watcher, b.id).map((e) => e.id),
    [second, pay.useId],
  )
})

test('Skill Stunting · freeze the effective target limit before deferral', () => {
  const { a, b, room, pay, release, use } = encounter()
  pay.stunt.tags.push(tag('unique.n-targets', { N: '2' }))
  applyCommand(room, 'gm', { ...pay, targets: [], timing: { ...pay.timing, deferred: true } })
  assert.equal(use().combat?.delay?.limit, 2)
  applyCommand(room, 'gm', { ...release, targets: [a.id, b.id], compulsion: 'Run' })
  assert.deepEqual(use().combat?.remaining, [a.id, b.id])
})

for (const legacy of [false, true])
  test('Interacting with Environmental Zones · deferred Remove on Fog, legacy receipt ' + legacy, () => {
    const { a, room, pay, skill, use } = encounter()
    skill.tags[1] = tag('effect.remove-bane')
    const zone = newZone('Fog')
    zone.interactible = true
    zone.coverage = [2]
    zone.effects = [
      {
        id: crypto.randomUUID(),
        kind: 'Bane',
        name: 'Blind',
        current: 8,
        source: 'Fog',
        active: true,
        static: false,
        baseline: null,
        catalog: { ...conditionPin, definitionId: 'condition.bane.blind' },
      },
    ]
    room.zones = [zone]
    applyCommand(room, 'gm', { ...pay, targets: [], timing: { ...pay.timing, deferred: true } })
    const paid = use()
    assert.ok(paid.deferredTags?.some((t) => t.reference?.definitionId === 'effect.remove-bane'))
    if (legacy) paid.deferredTags = paid.deferredTags?.filter((t) => t.category !== 'Effect')
    assert.ok(isPlayState(structuredClone(a.play), a.sheet))
    const picks = [{ target: zone.id, group: conditionKey(zone.effects[0]) }]
    applyCommand(room, 'gm', {
      type: 'release-removal',
      id: a.id,
      skill: skill.id,
      useId: pay.useId,
      targets: [zone.id],
      picks,
    })
    assert.equal(use().removal?.pending?.[0].name, 'Blind')
  })

test('Guided Defend can oppose a released Skill after the caster has left', () => {
  const { a, b, room, pay, remove, watcher } = encounter()
  b.sheet!.skills = [
    { ...watcher, tags: [tag('trigger.on-attack'), tag('opposition.defend'), tag('range.self-only')] },
  ]
  b.play!.root.ap = 3
  applyCommand(room, 'gm', pay)
  remove(a.id)
  const key = b.review!.former![0].key
  const task = { type: 'turn-task' as const, id: b.id, round: room.round, key }
  applyCommand(room, 'gm', { ...task, revision: b.revision, action: 'release-former', targets: [] })
  const due = dueFormer(b)[0]
  assert.equal(due.kind, 'skill')
  const guard = { id: b.id, skill: watcher.id, useId: crypto.randomUUID() }
  applyCommand(room, 'gm', {
    ...pay,
    ...guard,
    timing: undefined,
    triggerId: pay.useId,
    entry: { raw: 7, mode: 'Ordinary' },
  })
  assert.throws(
    () => applyCommand(room, 'gm', { ...task, revision: b.revision, action: 'complete' }),
    /pending Reaction/,
  )
  const fdos = b.play!.root.skillUses![0].roll!.degrees
  applyCommand(room, 'gm', {
    ...guard,
    type: 'combat-resolve',
    input: { mode: 'apply', target: b.id, fdos, bindings: {} },
  })
  const links = reactionLinks(room.actors, due.use, due.source)
  assert.equal(links.length, 1)
  assert.equal(links[0].results[0].value, fdos)
  applyCommand(room, 'gm', {
    ...task,
    revision: b.revision,
    action: 'complete',
    recipients: [b.id],
    failed: [b.id],
  })
  assert.equal(dueFormer(b).length, 0)
})
