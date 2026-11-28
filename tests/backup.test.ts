import assert from 'node:assert/strict'
import { test } from 'node:test'
import { backupFile, createBackup, parseBackup, readBackup } from '../src/domain/backup.ts'

const character = {
  id: '50a5f8d3-bb58-4ba7-ba55-823057d92c82',
  name: 'Élan  II',
  revision: 3,
  createdAt: '2026-11-27T01:00:00.000Z',
  updatedAt: '2026-11-28T01:00:00.000Z',
}

test('backup round-trips records created before rules and pack fields existed', async () => {
  const { id, name, createdAt, updatedAt } = character
  const restored = await readBackup(backupFile([character]))
  assert.deepEqual(restored.characters, [{ id, name, createdAt, updatedAt, rulesRevision: null, packLocks: [] }])
})

test('backup preserves an exact rules revision', async () => {
  const restored = await readBackup(backupFile([{ ...character, rulesRevision: 'MUTTS-2026-11' }]))
  assert.equal(restored.characters[0].rulesRevision, 'MUTTS-2026-11')
})

test('invalid, unsupported and duplicate backups are rejected before restore', () => {
  const backup = createBackup([character])
  const [record] = backup.characters

  assert.throws(() => parseBackup('{'), /valid JSON/)
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, schemaVersion: 2 })), /unsupported format version/)
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, characters: [record, record] })), /duplicate character IDs/)
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, characters: [{ ...record, updatedAt: 'yesterday' }] })), /invalid character data/)
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, characters: [{ ...record, packLocks: [{}] }] })), /packs that this version cannot restore/)
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, characters: [{ ...record, skills: [] }] })), /unsupported fields/)
})

test('the file limit is checked before parsing and malformed UTF-8 is rejected', async () => {
  await assert.rejects(readBackup(new Blob([new Uint8Array(5 * 1024 * 1024 + 1)])), /5 MiB/)
  await assert.rejects(readBackup(new Blob([new Uint8Array([0xc3, 0x28])])), /UTF-8/)
})
