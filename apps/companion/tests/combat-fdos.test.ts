import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlay } from '@mutts/core/domain/play'
import type { Effect, PaidSkillUse } from '@mutts/core/domain/play'
import { emptySheet } from '@mutts/core/domain/sheet'
import { conditionPin } from '../src/library/core.ts'
import { previewUse, resolveUse } from '../src/library/fdos.ts'

// Skill Rules → Adjustments to Final Degrees of Success and Magnitude & Final Degrees of Success.
function effect(kind: Effect['kind'], name: string, id: string, current: number, variable?: string): Effect {
  return {
    id: crypto.randomUUID(),
    kind,
    name,
    current,
    variable,
    source: 'Test Skill',
    active: true,
    static: false,
    baseline: null,
    catalog: { ...conditionPin, definitionId: 'condition.' + kind.toLowerCase() + '.' + id },
  }
}
test('each output uses its own active target adjustments before division and rounding', () => {
  const play = emptyPlay()
  play.root.effects = [
    effect('Boon', 'Reduce X', 'reduce-x', 7, 'Fire'),
    effect('Boon', 'Reduce X', 'reduce-x', 3, 'Fire'),
    effect('Bane', 'Amplify Bane', 'amplify-bane', 4),
    effect('Boon', 'Amplify Boon', 'amplify-boon', 5),
    { ...effect('Bane', 'Amplify X', 'amplify-x', 10, 'Fire'), active: false },
  ]
  const target = {
    key: 'target',
    name: 'Hound',
    sheet: { id: 'target', name: 'Hound', createdAt: '', updatedAt: '', revision: 1, play, sheet: emptySheet() },
  }
  const use: PaidSkillUse = {
    id: crypto.randomUUID(),
    range: 'any',
    options: [effect('Bane', 'Immobile', 'immobile', 0), effect('Boon', 'Boost', 'boost', 0)],
    combat: { tags: [], damage: 'Fire', unreducable: false, total: 50, history: [], remaining: ['target'] },
  }
  const input = { mode: 'apply' as const, target: 'target', fdos: 12, bindings: {} }
  const rows = (fdos: number) => previewUse(use, target, 'attacker', { ...input, fdos }).results.map((r) => r.row)
  assert.deepEqual(
    rows(12).map((r) => r.value),
    [4, 4, 4],
  )
  assert.deepEqual(
    rows(-4).map((r) => [r.failed, r.value]),
    [
      [true, 0],
      [false, 0],
      [false, 1],
    ],
  )
  const changed = resolveUse(use, target, 'attacker', input).apply!(play)
  assert.deepEqual(
    changed.root.effects.slice(-2).map((e) => e.current),
    [4, 4],
  )
  assert.equal(play.root.damage, 0)
  use.combat!.unreducable = true
  assert.equal(rows(12)[0].value, 12)
})
