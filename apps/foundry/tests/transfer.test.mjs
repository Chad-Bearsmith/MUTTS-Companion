import test from 'node:test'
import assert from 'node:assert/strict'
import { pendingEffects } from '../src/transfer-rules.js'

test('Transferable waits for delayed use, Critical choice and each selected target', () => {
  const roll = { effects: [{ action: 'damage' }] }
  const selected = { a: true, b: true }
  const history = [{ key: 'roll_0', selectionIds: ['a'] }]
  const pending = (extra) => pendingEffects('roll', { ...roll, ...extra }, selected, history)
  assert.equal(pending(), true)
  history.push({ key: 'roll_0', selectionIds: ['b'] })
  assert.equal(pending(), false)
  assert.equal(pending({ delay: { released: false } }), true)
  assert.equal(pending({ criticalChoiceRequired: true }), true)
  assert.equal(pending({ delay: { released: true }, criticalChoiceRequired: true, criticalChoice: 'double' }), false)
})
test('Transferable waits for each declared Remove pick and permits empty selections', () => {
  const picks = ['0123456789abcdef', 'abcdef0123456789']
  const roll = { effects: [{ action: 'remove' }], removals: { a: [picks], b: [[]] } }
  const records = picks.map((id) => ({ key: 'roll_0_' + id, selectionIds: ['a'] }))
  assert.equal(pendingEffects('roll', roll, { a: true, b: true }, records.slice(1)), true)
  assert.equal(pendingEffects('roll', roll, { a: true, b: true }, records), false)
})
