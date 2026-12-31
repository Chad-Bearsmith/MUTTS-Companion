import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlay } from '@mutts/core/domain/play'
import type { Skill } from '@mutts/core/domain/sheet'
import { isPlayState } from '@mutts/core/domain/play-validation'
import { tag, example } from './activation-fixture.ts'
import { begin, due, startTasks } from '../src/shared/turn-review.ts'
import { emptyIndependentBuild } from '@mutts/core/domain/sheet'
import { resolveCorePlay, conditionPin } from '../src/library/core.ts'
import { conditionKey } from '../src/library/condition-groups.ts'
import { newZone } from '../src/library/environment.ts'
import { fresh } from '../src/library/stunting.ts'
import { advanceTurn, applyCommand, publicView, type Room, type Participant } from '../src/shared/model.ts'
import { dueFormer, handOffDelays, formerResults } from '../src/shared/departed-delays.ts'
import { reactionEvents, reactionLinks, interposed, delayedInterpose } from '../src/shared/targets.ts'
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
  const a: Participant & { play: ReturnType<typeof emptyPlay>; sheet: typeof sheet.sheet } = {
    ...sheet,
    play: emptyPlay(),
    initiative: 10,
    surprise: false,
    tie: 0,
    targets: {},
  }
  a.play.root.ap = 5
  const room: Room = { revision: 1, round: 3, turn: a.id, actors: [a], gmKey: 'gm', owners: {}, numbers: {} }
  function add(seat = 'gm') {
    applyCommand(room, seat, { type: 'add', sheet: target, quantity: 1 })
    const b = room.actors.at(-1)!
    // These scenarios begin with the target deployed and funded.
    b.pendingInitiative = false
    b.review = {...b.review, arriving: false, children: {}}
    b.play!.root.ap = 3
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
  const release = {
    type: 'release-delay' as const,
    id: a.id,
    skill: skill.id,
    useId,
    targets: [] as string[],
  }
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
  const task = {
    type: 'turn-task' as const,
    id: b.id,
    key: item.key,
    round: room.round,
    revision: b.revision,
  }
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
  const task = {
    type: 'turn-task' as const,
    id: b.id,
    key: item.key,
    round: room.round,
    revision: b.revision,
  }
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

for (const removal of [false, true])
  test('Deferred selection can fail only when no target remains · Remove ' + removal, () => {
    const { room, a, b, pay, skill, release, use, remove } = encounter(true)
    if (removal) skill.tags[1] = tag('effect.remove-bane')
    skill.tags.push(tag('restriction.others'))
    a.position = 1
    b.position = 2
    a.review = { round: 3, children: {} }
    applyCommand(room, 'gm', { ...pay, targets: [], timing: { ...pay.timing, deferred: true } })
    const paid = use(),
      points = a.play.root.ap
    const command = removal ? { ...release, type: 'release-removal' as const, picks: [] } : release
    room.round++
    begin(room)
    assert.equal(due(a, 4, 'start').length, 1)
    assert.throws(() => applyCommand(room, 'gm', command), /eligible target/)
    remove(b.id)
    applyCommand(room, 'gm', command)
    assert.equal(use().result?.title, 'Failed')
    assert.deepEqual(use().roll, paid.roll)
    assert.equal(a.play.root.ap, points)
    assert.ok(isPlayState(structuredClone(a.play), a.sheet))
    assert.equal(due(a, 4, 'start').length, 0)
    assert.throws(() => applyCommand(room, 'gm', command))
  })
test('Critical Recovery Failure keeps the remaining delay at the former slot', () => {
  const { room, a, b, pay, skill } = encounter(true)
  a.position = 1
  b.position = 2
  a.review = { round: 3, children: {} }
  b.review = { round: 3, children: {} }
  a.sheet.health = { total: 20, buildPoints: 20 }
  a.sheet.stamina = { total: 50, buildPoints: 50 }
  skill.tags[0] = tag('restriction.delayed-n', { N: '2' })
  applyCommand(room, 'gm', pay)
  a.play.root.defeated = true
  a.play.root.damage = 450
  room.round++
  begin(room)
  const roll = startTasks(a).rolls[0]
  applyCommand(room, 'gm', {
    type: 'turn-task',
    id: a.id,
    key: roll.key,
    revision: a.revision,
    round: room.round,
    action: 'complete',
    entry: { mode: 'Ordinary', raw: 99 },
  })
  assert.equal(a.play.root.recoveryLocked, true)
  assert.equal(a.review?.former?.[0].left, 1)
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(dueFormer(b).length, 0)
  applyCommand(room, 'gm', { type: 'advance' })
  assert.equal(dueFormer(b)[0]?.useId, pay.useId)
})

for (const scheduled of [false, true])
  test('Removed Summon keeps its clock through redeployment · scheduled ' + scheduled, () => {
    const { room, a, b, pay, skill } = encounter(true)
    if (scheduled)
      skill.tags = [
        tag('effect.bolster'),
        tag('boon.delayed-n-x', { N: '1', X: 'Regenerate' }),
        tag('range.any'),
      ]
    const child = {
      id: crypto.randomUUID(),
      name: 'Ashwing',
      description: '',
      function: 'Independent' as const,
      total: 50,
      buildPoints: 100,
      entity: { ...emptyIndependentBuild(), skills: [skill] },
      tags: [tag('independent.summon')],
    }
    a.sheet.skills = [child]
    a.play = resolveCorePlay(a.play, a.sheet)
    a.position = 1
    b.position = 2
    a.review = { round: 3, children: { [child.id]: 1 } }
    b.review = { round: 3, children: {} }
    applyCommand(room, 'gm', { ...pay, owner: child.id, timing: scheduled ? undefined : pay.timing })
    if (scheduled)
      applyCommand(room, 'gm', {
        type: 'combat-resolve',
        owner: child.id,
        id: a.id,
        skill: skill.id,
        useId: pay.useId,
        input: {
          target: b.id,
          mode: 'apply',
          bindings: {},
          fdos: a.play.independent[0].state.skillUses![0].roll!.degrees,
        },
      })
    const summon = (to: number | null) =>
      applyCommand(room, 'gm', {
        type: 'turn-task',
        id: a.id,
        revision: a.revision,
        round: room.round,
        action: 'summon',
        owner: child.id,
        to,
      })
    summon(null)
    assert.equal(a.review?.former?.length, 1)
    summon(1)
    summon(null)
    assert.equal(a.review?.former?.length, 1)
    applyCommand(room, 'gm', { type: 'advance' })
    applyCommand(room, 'gm', { type: 'advance' })
    assert.equal(dueFormer(a)[0]?.useId, pay.useId)
    if (scheduled) {
      const item = dueFormer(a)[0]
      assert.equal(item.kind, 'effect')
      assert.equal(a.play.independent[0].state.skillUses![0].combat?.scheduled?.length, 0)
      applyCommand(room, 'gm', {
        type: 'turn-task',
        id: a.id,
        revision: a.revision,
        round: room.round,
        action: 'complete',
        key: item.key,
      })
      assert.equal(b.play!.root.effects.filter((e) => e.name === 'Regenerate').length, 1)
    }
    assert.equal(due(a, room.round, 'start').length, 0)
  })

for (const critical of [false, true])
  test('Former caster uses printed FDoS bounds · critical ' + critical, () => {
    const { room, a, b, pay, remove, skill } = encounter()
    if (!critical) skill.tags.push(tag('restriction.minimal'))
    applyCommand(room, 'gm', {
      ...pay,
      entry: critical ? { ...pay.entry, raw: 11, choice: 'Flair' } : pay.entry,
    })
    remove(a.id)
    const task = { type: 'turn-task' as const, id: b.id, round: room.round, key: b.review!.former![0].key }
    applyCommand(room, 'gm', { ...task, revision: b.revision, action: 'release-former', targets: [] })
    const item = dueFormer(b)[0]
    assert.equal(item.kind, 'skill')
    if (critical)
      b.play!.root.skillUses = [
        {
          ...item.use,
          id: crypto.randomUUID(),
          useId: crypto.randomUUID(),
          triggerId: item.use.useId,
          eventTags: ['defend'],
          result: { title: 'Resolved', detail: '' },
          combat: {
            ...item.use.combat!,
            resolved: [
              {
                mode: 'apply',
                id: b.id,
                fdos: 120,
                name: b.name,
                summary: 'Defend',
                opposing: 0,
                support: 0,
              },
            ],
          },
        },
      ]
    const [result] = formerResults(room, item)
    assert.equal(result.final, critical ? 0 : 1)
    assert.equal(result.success, true)
    if (critical) {
      item.use.roll!.degrees = -1
      b.play!.root.skillUses![0].eventTags = ['support']
      assert.equal(formerResults(room, item)[0].success, false)
    }
  })

test('Unavailable former recipients still count for If Failure', () => {
  const { room, a, b, add, pay, remove, watcher } = encounter()
  const c = add('third')
  applyCommand(room, 'gm', pay)
  remove(b.id)
  remove(a.id)
  const task = { type: 'turn-task' as const, id: c.id, round: room.round, key: c.review!.former![0].key }
  applyCommand(room, 'gm', { ...task, revision: c.revision, action: 'release-former', targets: [] })
  applyCommand(room, 'gm', { ...task, revision: c.revision, action: 'complete', recipients: [], failed: [] })
  assert.deepEqual(c.review!.formerEvents![0].outcomes?.failure, [b.id])
  const probe = {
    ...watcher,
    tags: [tag('trigger.on-attack'), tag('restriction.if-failure'), tag('range.self-only')],
  }
  assert.equal(reactionEvents(room.actors, room.round, probe, c.id).length, 1)
})

test('A departed caster with no eligible deferred target can finish without choosing Compel', () => {
  const { room, a, b, pay, remove, skill } = encounter()
  skill.tags.push(tag('restriction.if-target-defeated'))
  applyCommand(room, 'gm', { ...pay, targets: [], timing: { ...pay.timing, deferred: true } })
  remove(a.id)
  const key = b.review!.former![0].key
  applyCommand(room, 'gm', {
    type: 'turn-task',
    id: b.id,
    round: room.round,
    key,
    revision: b.revision,
    action: 'release-former',
    targets: [],
  })
  assert.equal(b.review!.former!.length, 0)
})

// SRD 43 · If Success / If Failure qualify the relevant effects independently.
test('Former caster · Fire succeeds, Compel fails and only the failed Bane triggers', () => {
  const { a, b, room, skill, pay, remove, watcher } = encounter()
  const damage = tag('damage.fire')
  skill.tags.push(tag('effect.attack'), damage)
  b.play!.root.effects = [
    {
      id: crypto.randomUUID(),
      kind: 'Boon',
      name: 'Reduce Bane',
      current: 90,
      source: 'Spell',
      active: true,
      static: false,
      baseline: null,
      catalog: { ...conditionPin, definitionId: 'condition.boon.reduce-bane' },
    },
  ]
  applyCommand(room, 'gm', { ...pay, damageId: damage.id })
  remove(a.id)
  const key = b.review!.former![0].key,
    task = { type: 'turn-task' as const, id: b.id, key, round: room.round }
  applyCommand(room, 'gm', { ...task, revision: b.revision, action: 'release-former', targets: [] })
  const item = dueFormer(b)[0]
  assert.equal(item.kind, 'skill')
  const results = formerResults(room, item)
  assert.deepEqual(
    results.map((r) => r.success),
    [true, false],
  )
  assert.equal(results[0].final - results[1].final, 90)
  applyCommand(room, 'gm', {
    ...task,
    revision: b.revision,
    action: 'complete',
    recipients: [b.id],
    failedEffects: [results[1].key],
  })
  assert.deepEqual(b.review!.formerEvents![0].outcomes, { success: [b.id], failure: [b.id] })
  for (const outcome of ['success', 'failure']) {
    const probe = {
      ...watcher,
      tags: [tag('trigger.on-bane'), tag('restriction.if-' + outcome), tag('range.self-only')],
    }
    assert.equal(reactionEvents(room.actors, room.round, probe, b.id).length, outcome === 'failure' ? 1 : 0)
    probe.tags[0] = { ...tag('trigger.on-x', { X: 'Compel' }), nestedTag: tag('bane.compel') }
    assert.equal(reactionEvents(room.actors, room.round, probe, b.id).length, outcome === 'failure' ? 1 : 0)
  }
})

test('Former Remove checks the bound group again, including after Interpose', () => {
  const { a, b, room, skill, pay, remove, add } = encounter()
  const guard = add('guard')
  skill.tags[1] = tag('effect.remove-bane')
  const blind = {
    id: crypto.randomUUID(),
    kind: 'Bane' as const,
    name: 'Blind',
    current: 8,
    source: 'Spell',
    active: true,
    static: false,
    baseline: null,
    catalog: { ...conditionPin, definitionId: 'condition.bane.blind' },
  }
  b.play!.root.effects = [blind]
  applyCommand(room, 'gm', { ...pay, picks: [{ target: b.id, group: conditionKey(blind) }] })
  remove(a.id)
  const holder = room.actors.find((actor) => actor.id === room.turn)!
  const task = {
    type: 'turn-task' as const,
    id: holder.id,
    key: holder.review!.former![0].key,
    round: room.round,
  }
  applyCommand(room, 'gm', { ...task, revision: holder.revision, action: 'release-former', targets: [] })
  const item = dueFormer(holder)[0]
  assert.equal(item.kind, 'skill')
  assert.equal(formerResults(room, item)[0].success, true)
  const redirected = structuredClone(item)
  redirected.use.removal!.targets = [guard.id]
  redirected.use.removal!.pending![0].target = guard.id
  assert.equal(formerResults(room, redirected)[0].missing, true)
  b.play!.root.effects = []
  assert.equal(formerResults(room, item)[0].missing, true)
  applyCommand(room, 'gm', {
    ...task,
    revision: holder.revision,
    action: 'complete',
    recipients: [b.id],
    failedEffects: [],
  })
  assert.deepEqual(holder.review!.formerEvents![0].outcomes, { success: [], failure: [b.id] })
})

for (const former of [false, true])
  test('No target · after-resolution failure without a fictional recipient · former ' + former, () => {
    const { room, a, b, pay, skill, remove, watcher, release } = encounter()
    skill.tags.push(tag('restriction.if-target-defeated'))
    applyCommand(room, 'gm', { ...pay, targets: [], timing: { ...pay.timing, deferred: true } })
    if (former) {
      remove(a.id)
      applyCommand(room, 'gm', {
        type: 'turn-task',
        id: b.id,
        key: b.review!.former![0].key,
        round: room.round,
        revision: b.revision,
        action: 'release-former',
        targets: [],
      })
    } else applyCommand(room, 'gm', release)
    const failure = {
      ...watcher,
      tags: [
        tag('trigger.on-attack'),
        tag('restriction.if-failure'),
        tag('unique.dynamic'),
        tag('range.self-only'),
      ],
    }
    const events = reactionEvents(room.actors, room.round, failure, b.id)
    assert.equal(events.length, 1)
    assert.deepEqual(events[0].trigger.recipients, [])
    assert.equal(events[0].trigger.targetlessFailure, true)
    assert.equal(reactionEvents(room.actors, room.round, watcher, b.id).length, 0)
    b.sheet!.skills = [failure]
    b.play!.root.ap = 3
    const [offer] = responses(room.actors, room.round)
    assert.equal(offer.stage, 'After Resolution')
    assert.deepEqual(offer.targets, [b.id])
    failure.tags.push(tag('restriction.recipient-only'))
    assert.equal(responses(room.actors, room.round).length, 0)
  })

// SRD 43 · Opposition, Support, Delay. The GM records the original link once.
for (const rule of ['opposition.defend', 'effect.support'])
  test('Departed responder retains the numerical adjustment · ' + rule, () => {
    const { room, a, b, pay, release, watcher, remove, add, use } = encounter()
    const guard = add('guard')
    guard.sheet = structuredClone(guard.sheet!)
    guard.sheet.skills = [{ ...watcher, tags: [tag('trigger.on-attack'), tag(rule), tag('unique.delay'), tag('range.any')] }]
    guard.play!.root.ap = 5
    applyCommand(room, 'gm', pay)
    applyCommand(room, 'gm', release)
    applyCommand(room, 'gm', {
      ...pay, id: guard.id, skill: watcher.id, useId: crypto.randomUUID(),
      triggerId: pay.useId, entry: { raw: 7, mode: 'Ordinary' },
    })
    const degrees = guard.play!.root.skillUses![0].roll!.degrees
    assert.ok(degrees > 0)
    const holder = add('holder')
    room.turn = holder.id
    remove(guard.id)
    const task = { type: 'turn-task' as const, id: holder.id, key: holder.review!.former![0].key, round: room.round }
    applyCommand(room, 'gm', { ...task, revision: holder.revision, action: 'release-former', targets: [] })
    const released = structuredClone(room)
    const revision = holder.revision
    applyCommand(room, 'gm', { ...task, revision, action: 'complete', recipients: [b.id] })
    assert.deepEqual(reactionLinks(room.actors, use(), a.id)[0].results, [{ target: b.id, value: degrees }])
    applyCommand(released, 'gm', {
      ...task, revision, action: 'complete', recipients: [b.id], failed: [b.id],
    })
    assert.deepEqual(reactionLinks(released.actors, use(), a.id)[0].results, [])
    holder.review = { ...holder.review, done: [JSON.stringify([undefined, 'Stamina'])] }
    for (const actor of room.actors) {
      actor.position = 2
      actor.review = { ...actor.review, arriving: false }
    }
    advanceTurn(room)
    remove(holder.id)
    const after = reactionLinks(structuredClone(room.actors), use(), a.id)
    assert.equal(after.length, 1)
    assert.deepEqual(after[0].results, [{ target: b.id, value: degrees }])
    assert.ok(room.actors.some(actor => actor.review?.formerEvents?.[0].closed))
  })

// SRD 43 · Targeting, If Failure and When X Failure.
for (const mixed of [true, false])
  test('Departed recipient fails each effect and qualifies only consistent Flaw outcomes · mixed ' + mixed, () => {
    const { a, b, skill, pay, room, use, release, remove, watcher, add } = encounter()
    const observer = add('observer')
    skill.tags.push(tag('unique.n-targets', { N: '2' }))
    a.sheet.flaws = ['success','failure'].map(name => ({
      id: crypto.randomUUID(), description: '', name, magnitude: 5, flawPoints: 5, bane: tag('bane.blind'),
      tags: [{ ...tag('flaw.n-when-x-' + name, { N: '5', X: skill.name }), whenTarget: { kind: 'Skill', id: skill.id } }],
    }))
    a.play = resolveCorePlay(a.play, a.sheet)
    applyCommand(room, 'gm', { ...pay, targets: mixed ? [b.id, observer.id] : [b.id] })
    assert.equal(a.play.root.flawEvents?.length, 2)
    remove(b.id)
    applyCommand(room, 'gm', release)
    if (mixed) applyCommand(room, 'gm', {
      id: a.id, skill: skill.id, useId: pay.useId, type: 'combat-resolve',
      input: { mode: 'apply', target: observer.id, fdos: use().roll!.degrees, bindings: {} },
    })
    assert.deepEqual(a.play.root.flawEvents?.map(e => e.tag), mixed ? [] : [a.sheet.flaws[1].tags[0].id])
    for (const event of ['on-action','on-bane','on-attack']) {
      const rule = { ...watcher, tags: [tag('trigger.' + event), tag('restriction.if-failure'), tag('unique.dynamic'), tag('range.self-only')] }
      const [offer] = reactionEvents(room.actors, room.round, rule, observer.id)
      assert.deepEqual(offer.trigger.outcomes?.failure, [b.id])
    }
  })

// SRD 43 · Delay, Targeting and Selections, Interpose.
for (const initiator of [false, true])
  test('Interpose at release preserves the paid roll and redirects only pending targets · initiator ' + initiator, () => {
    const { room, a, b, pay, release, watcher, add, use, skill } = encounter()
    const other = add('other')
    const guard = add('guard')
    guard.sheet = structuredClone(guard.sheet!)
    guard.sheet.skills = [{ ...watcher, tags: [
      tag('trigger.on-attack'), tag('opposition.defend'), tag('unique.delay'), tag('unique.interpose'), tag('range.any'),
    ] }]
    guard.play!.root.ap = 5
    skill.tags.push(tag('unique.n-targets', { N: '2' }))
    applyCommand(room, 'gm', { ...pay, targets: [b.id, other.id] })
    applyCommand(room, 'gm', release)
    const useId = crypto.randomUUID()
    applyCommand(room, 'gm', { ...pay, id: guard.id, skill: watcher.id, useId, triggerId: pay.useId,
      entry: { raw: 7, mode: 'Ordinary' }, targets: [], timing: { ...pay.timing, deferred: true } })
    const points = guard.play!.root.ap
    const paid = guard.play!.root.skillUses![0]
    const request = { ...release, id: guard.id, skill: watcher.id, useId, targets: [initiator ? a.id : b.id], interpose: true }
    assert.equal(delayedInterpose(room.actors,paid,guard.id,request.targets)?.all,initiator)
    const stale = structuredClone(room)
    stale.actors[0].play!.root.skillUses![0].result = { title: 'Resolved', detail: '' }
    assert.throws(() => applyCommand(stale,'gm',request), /Interpose/)
    applyCommand(room,'gm',request)
    assert.deepEqual(interposed(room.actors,use(),a.id).combat!.remaining,[b.id,other.id])
    applyCommand(room,'gm',{type:'combat-resolve',id:guard.id,skill:watcher.id,useId,
      input:{target:request.targets[0],mode:'apply',fdos:paid.roll!.degrees,bindings:{}}})
    const parent = interposed(room.actors,use(),a.id)
    assert.deepEqual(parent.combat!.remaining,initiator ? [guard.id] : [guard.id,other.id])
    assert.equal(parent.options[0].variable,'Stay')
    assert.equal(guard.play!.root.ap, points)
    assert.deepEqual(guard.play!.root.skillUses![0].roll,paid.roll)
    assert.throws(() => applyCommand(room,'gm',request))
  })

test('Edition 50 · Delayed N Expertise waits for its turn without a target even when no one else remains',()=>{
  const {room,a,b,pay,skill,release,use,remove}=encounter(true)
  a.sheet.skills=[{...skill,function:'Expertise',tags:[tag('expertise.broad'),tag('restriction.delayed-n',{N:'1'})]}]
  a.review={round:3,children:{}}
  applyCommand(room,'gm',{...pay,targets:[],compulsion:undefined})
  const original=use().roll
  assert.equal(use().result,undefined)
  assert.throws(()=>applyCommand(room,'gm',release),/declared timing/)
  remove(b.id)
  room.round++
  begin(room)
  assert.equal(due(a,4,'start').length,1)
  const points=a.play.root.ap
  applyCommand(room,'gm',release)
  assert.equal(use().result?.title,'Success')
  assert.deepEqual(use().roll,original)
  assert.equal(use().eventRound,4)
  assert.equal(use().declared,undefined)
  assert.equal(a.play.root.ap,points)
  assert.ok(isPlayState(a.play,a.sheet))
})
