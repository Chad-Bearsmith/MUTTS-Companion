import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Effect } from '@mutts/core/domain/play'
import { conditionGroups } from '../src/library/condition-groups.ts'

const fatigue: Effect = { id: 'road', name: 'Fatigue', kind: 'Bane', source: 'Travel', static: false, baseline: null, current: 2, active: true }

test('Passive Skills and Flaw Rules combine matching active sources without merging their state', () => {
  const cold = { ...fatigue, id: 'cold', source: 'Cold', static: true, baseline: 4, current: 4 }
  const inactive = { ...fatigue, id: 'rest', active: false, current: 9 }
  const separate = { ...fatigue, id: 'other', target: 'skill:other' }
  const sources = [fatigue, cold, inactive, separate]
  assert.deepEqual(conditionGroups(sources).map(group => group.magnitude), [5, 2])
  assert.deepEqual(conditionGroups(sources)[0].entries, [fatigue, cold, inactive])
  assert.equal(fatigue.current, 2)
})
