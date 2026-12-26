import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlay } from '@mutts/core/domain/play'
import { emptySheet } from '@mutts/core/domain/sheet'
import { returnedCharacter } from '../src/storage/combat-return.ts'

// End of Scene or Combat. Character play returns after cleanup, without replacing
// private notes or a newer version of the library build.
test('combat return retains persistent changes, protects concurrent edits and rejects Enemies', () => {
  const source = {
    id: crypto.randomUUID(),
    name: 'Mara',
    revision: 2,
    createdAt: '',
    updatedAt: 'then',
    play: emptyPlay(),
    sheet: emptySheet(),
  }
  source.play.notes = 'private'
  const row = {
    ...source,
    sourceId: source.id,
    id: crypto.randomUUID(),
    sourceRevision: 2,
    sourceUpdated: 'then',
    play: emptyPlay(),
  }
  row.play.root.damage = 12
  row.play.wealth = 6
  row.play.root.ap = 3
  row.play.root.improvement = [{ skillId: 'health', name: 'Health', status: 'pending' }]
  const saved = returnedCharacter(row, source)
  assert.equal(saved.id, source.id)
  assert.equal(saved.revision, 3)
  assert.equal(saved.play!.notes, 'private')
  assert.equal(saved.play!.root.ap, 0)
  assert.equal(saved.play!.root.damage, 12)
  assert.deepEqual(saved.play!.root.improvement, row.play.root.improvement)
  assert.equal(saved.play!.wealth, 6)
  assert.equal(row.play.root.ap, 3)
  assert.equal(source.play.root.damage, 0)
  const recovery = returnedCharacter(row, { ...source, revision: 3 })
  assert.notEqual(recovery.id, source.id)
  assert.equal(recovery.name, 'Mara (Combat Recovery)')
  assert.equal(recovery.play!.root.damage, 12)
  assert.notEqual(returnedCharacter(row).id, source.id)
  assert.throws(() => returnedCharacter({ ...row, sheet: { ...row.sheet, sheetType: 'enemy' } }, source))
})
