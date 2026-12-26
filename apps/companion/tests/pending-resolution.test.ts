import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlay } from '@mutts/core/domain/play'
import { emptySheet } from '@mutts/core/domain/sheet'
import { settleUnavailable } from '../src/library/pending-resolution.ts'
import { conditionKey } from '../src/library/condition-groups.ts'

// Skill Rules · Selections. An unavailable selection cannot be retargeted.
test('leaving combat retires only that recipient and keeps the remaining declaration', () => {
  const play = emptyPlay()
  const actor = {
    id: 'b',
    name: 'B',
    sheet: emptySheet(),
    play: emptyPlay(),
    revision: 1,
    createdAt: '',
    updatedAt: '',
  }
  const effect = {
    kind: 'Bane' as const,
    id: 'x',
    name: 'Fatigue',
    current: 5,
    baseline: null,
    static: false,
    active: true,
    source: 'Skill',
  }
  actor.play.root.effects = [effect]
  const pick = { target: 'b', name: effect.name, group: conditionKey(effect) }
  play.root.skillUses = [
    {
      id: 'one',
      range: 'any',
      options: [],
      combat: { tags: [], damage: 'Fire', unreducable: false, total: 50, history: [], remaining: ['a', 'b'] },
      removal: { label: 'Remove Bane', targets: ['a', 'b'], history: [], pending: [{ ...pick, target: 'a' }, pick] },
    },
  ]
  const next = settleUnavailable(play, [actor], [])
  const use = next.root.skillUses![0]
  assert.deepEqual(use.combat!.remaining, ['b'])
  assert.deepEqual(use.removal!.pending, [pick])
  assert.equal(use.result, undefined)
  assert.equal(settleUnavailable(next, [actor], []), next)
  actor.play.root.recoveryLocked = true
  assert.equal(settleUnavailable(next, [actor], []).root.skillUses![0].result?.title, 'Resolved')
  delete actor.play.root.recoveryLocked
  actor.play.root.effects = []
  const after = settleUnavailable(next, [actor], [])
  assert.equal(after.root.skillUses![0].removal, undefined)
  assert.deepEqual(after.root.skillUses![0].combat!.remaining, ['b'])
  assert.equal(settleUnavailable(after, [], []).root.skillUses![0].result?.title, 'Resolved')
  assert.deepEqual(play.root.skillUses[0].combat!.remaining, ['a', 'b'])
})
