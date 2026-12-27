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

test('Mixed Skills never wait for Damage or Move receipts from Environmental Zones',()=>{
  const roll={effects:[{action:'damage'},{action:'remove'}],removals:{zone:{1:['0123456789abcdef']},actor:{1:[]}},environmentTargets:['zone']}
  const selected={actor:true,zone:true}
  const history=[{key:'roll_0',selectionIds:['actor']}]
  assert.equal(pendingEffects('roll',roll,selected,history),true)
  history.push({key:'roll_1_0123456789abcdef',selectionIds:['zone']})
  assert.equal(pendingEffects('roll',roll,selected,history),false)
  assert.equal(pendingEffects('roll',roll,selected,history.slice(1)),true)
})
