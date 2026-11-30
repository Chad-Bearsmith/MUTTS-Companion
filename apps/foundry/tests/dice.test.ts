import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initiativeScore, resolveRoll } from '../src/dice.ts'

// Basics & Dice Rules → Degrees of Success/Failure, Advantage & Disadvantage, Criticals.
test('ordinary rolls keep the die, including a successful tie and totals above 100', () => {
  assert.deepEqual(resolveRoll(25, 25, 'ordinary'), { used: 25, critical: false, degrees: 0 })
  assert.deepEqual(resolveRoll(100, 135, 'ordinary'), { used: 100, critical: true, degrees: 35 })
})

test('advantage and disadvantage compare swapped digits, including a leading zero', () => {
  assert.equal(resolveRoll(53, 40, 'advantage').degrees, 5)
  assert.equal(resolveRoll(10, 25, 'advantage').used, 1)
  assert.equal(resolveRoll(1, 25, 'disadvantage').used, 10)
  for (const die of [11, 22, 33, 44, 55, 66, 77, 88, 99, 100]) {
    assert.deepEqual(resolveRoll(die, 25, 'advantage'), { used: die, critical: true, degrees: 25 - die })
  }
})

// Combat Rules → Initiative applies the Critical multiplier after the roll mode.
test('Initiative preserves signed degrees and doubles Critical successes and failures', () => {
  assert.equal(initiativeScore(resolveRoll(72, 40, 'advantage')), 13)
  assert.equal(initiativeScore(resolveRoll(27, 40, 'disadvantage')), -32)
  assert.equal(initiativeScore(resolveRoll(11, 40, 'ordinary')), 58)
  assert.equal(initiativeScore(resolveRoll(99, 40, 'ordinary')), -118)
  assert.equal(initiativeScore(resolveRoll(33, 33, 'ordinary')), 0)
  assert.throws(() => initiativeScore(resolveRoll(11, Number.MAX_SAFE_INTEGER, 'ordinary')))
})
