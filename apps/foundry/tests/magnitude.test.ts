import assert from 'node:assert/strict'
import { test } from 'node:test'
import { packLockKey } from '@mutts/core/domain/sheet'
import type { Effect } from '@mutts/core/domain/play'
import { receipt, sameCondition } from '../src/magnitude.ts'

const pin = { packId: 'mutts.conditions', rulesRevision: 'sha256:' + 'a'.repeat(64), contentVersion: '1.0.0' }
function source(kind: Effect['kind'], id: string, current: number): Effect {
  return { id: crypto.randomUUID(), catalog: { ...pin, definitionId: id }, source: 'test', name: id, kind,
    static: false, baseline: null, current, active: true }
}

test('R25 changes incoming Fatigue once and preserves the Static baseline during later reductions', () => {
  const fatigue = { ...source('Bane', 'condition.bane.fatigue', 4), static: true, baseline: 4 }
  const amplifier = source('Bane', 'condition.bane.amplify-fatigue', 3)
  const reduction = source('Boon', 'condition.boon.reduce-fatigue', 1)
  const applied = receipt(fatigue, [amplifier, reduction], packLockKey(pin))
  assert.equal(applied.current, 6)
  assert.equal(applied.baseline, 6)
  assert.equal(fatigue.current, 4)
  assert.ok(sameCondition(applied, { ...fatigue, source: 'other', static: false, baseline: null }))
  assert.equal(sameCondition(applied, { ...fatigue, target: 'skill:health' }), false)
  assert.equal(sameCondition(applied, { ...fatigue, catalog: { ...fatigue.catalog!, contentVersion: '2.0.0' } }), false)
})
