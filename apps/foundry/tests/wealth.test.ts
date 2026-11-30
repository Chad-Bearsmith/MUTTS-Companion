import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { stepWealth } from '../src/wealth.ts'

function actor(wealth: number | null) {
  return {
    type: 'character', isOwner: true, system: { portable: JSON.stringify({ play: { wealth, notes: 'Preserve me' } }) },
    async update(change: { 'system.portable': string }) { this.system.portable = change['system.portable'] },
  }
}

test('Wealth steps use the latest balance, preserve other play fields, and stop at zero', async () => {
  const doc = actor(null)
  await Promise.all([stepWealth(doc, 1), stepWealth(doc, 1)])
  assert.deepEqual(JSON.parse(doc.system.portable).play, { wealth: 2, notes: 'Preserve me' })
  await Promise.all([stepWealth(doc, -1), stepWealth(doc, -1), stepWealth(doc, -1)])
  assert.equal(JSON.parse(doc.system.portable).play.wealth, 0)
})

test('Wealth requires ownership and an applicable balance, and rejects overflow', async () => {
  const doc = actor(null)
  doc.type = 'enemy'
  await assert.rejects(stepWealth(doc, 1), /no Wealth/)
  doc.system.portable = JSON.stringify({ play: { wealth: Number.MAX_SAFE_INTEGER } })
  await assert.rejects(stepWealth(doc, 1), /range/)
  doc.isOwner = false
  await assert.rejects(stepWealth(doc, -1), /owner/)
  assert.equal(JSON.parse(doc.system.portable).play.wealth, Number.MAX_SAFE_INTEGER)
})
