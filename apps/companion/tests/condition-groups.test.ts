import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Effect } from '@mutts/core/domain/play'
import { conditionGroups, conditionKey, reduceCondition } from '../src/library/condition-groups.ts'

const fatigue: Effect = { id: 'road', name: 'Fatigue', kind: 'Bane', source: 'Travel', static: false, baseline: null, current: 2, active: true }

test('Passive Skills and Flaw Rules combine matching active sources without merging their state', () => {
  const cold = { ...fatigue, id: 'cold', source: 'Cold', static: true, baseline: 4, current: 4 }
  const inactive = { ...fatigue, id: 'rest', active: false, current: 9 }
  const separate = { ...fatigue, id: 'other', target: 'skill:other' }
  const sources = [fatigue, cold, inactive, separate]
  assert.deepEqual(conditionGroups(sources).map(group => group.magnitude), [5, 2])
  const key = conditionKey(fatigue)
  assert.deepEqual(reduceCondition(sources, key, 3, new Set()).map(({ id, current }) => [id, current]), [['cold', 1], ['rest', 9], ['other', 2]])
  assert.equal(reduceCondition(sources, key, 6, new Set()).find(({ id }) => id === cold.id)?.current, 0)
  assert.deepEqual(reduceCondition(sources, key, 6, new Set(['cold'])), [cold, inactive, separate])
  assert.equal(reduceCondition(sources, key, -1, new Set()), sources)
  assert.equal(fatigue.current, 2)
})
