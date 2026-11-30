import assert from 'node:assert/strict'
import { test } from 'node:test'
import { finalDegrees } from '../src/final-degrees.ts'

// Skill Rules → Final Degrees of Success, Criticals and Magnitude.
test('opposition and per-effect adjustments precede rounding and respect Critical bounds', () => {
  assert.deepEqual(finalDegrees(20, 7, -2, null, true), { degrees: 11, amount: 3 })
  assert.deepEqual(finalDegrees(20, -3, 1, null, false), { degrees: 21, amount: 21 })
  assert.deepEqual(finalDegrees(1, 2, 0, 'success', true), { degrees: 0, amount: 0 })
  assert.deepEqual(finalDegrees(-2, 0, 20, 'failure', false), { degrees: 0, amount: 0 })
  assert.deepEqual(finalDegrees(1, 2, 0, null, false), { degrees: -1, amount: 0 })
  assert.equal(finalDegrees(1, 0, NaN, null, true), null)
})
