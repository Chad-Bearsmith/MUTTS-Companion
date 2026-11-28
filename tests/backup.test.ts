import assert from 'node:assert/strict'
import { test } from 'node:test'
import { backupFile, createBackup, parseBackup, readBackup } from '../src/domain/backup.ts'
import { emptySheet } from '../src/domain/sheet.ts'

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
  assert.deepEqual(restored.characters, [{ id, name, createdAt, updatedAt, rulesRevision: null, packLocks: [], sheet: emptySheet() }])
})

test('backup preserves an exact rules revision', async () => {
  const restored = await readBackup(backupFile([{ ...character, rulesRevision: 'MUTTS-2026-11' }]))
  assert.equal(restored.characters[0].rulesRevision, 'MUTTS-2026-11')
})

test('invalid, unsupported and duplicate backups are rejected before restore', () => {
  const backup = createBackup([character])
  const [record] = backup.characters

  assert.throws(() => parseBackup('{'), /valid JSON/)
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, schemaVersion: 99 })), /unsupported format version/)
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, characters: [record, record] })), /duplicate character IDs/)
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, characters: [{ ...record, updatedAt: 'yesterday' }] })), /invalid character data/)
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, characters: [{ ...record, packLocks: [{}] }] })), /packs that this version cannot restore/)
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, characters: [{ ...record, skills: [] }] })), /unsupported fields/)
})

test('the file limit is checked before parsing and malformed UTF-8 is rejected', async () => {
  await assert.rejects(readBackup(new Blob([new Uint8Array(5 * 1024 * 1024 + 1)])), /5 MiB/)
  await assert.rejects(readBackup(new Blob([new Uint8Array([0xc3, 0x28])])), /UTF-8/)
})

test('version 1 exports open with a blank sheet; invalid sheet records fail safely', () => {
  const backup = createBackup([character])
  const { sheet, ...legacyRecord } = backup.characters[0]
  const legacy = parseBackup(JSON.stringify({ ...backup, schemaVersion: 1, characters: [legacyRecord] }))
  assert.equal(legacy.schemaVersion, 3)
  assert.deepEqual(legacy.characters[0].sheet, emptySheet())
  assert.throws(() => parseBackup(JSON.stringify({
    ...backup,
    characters: [{ ...legacyRecord, sheet: { ...sheet, health: { total: -1, buildPoints: 10 } } }],
  })), /invalid sheet data/)
})

test('version 3 preserves Independent builds and rejects nested Independent Skills', async () => {
  const owner = {
    id: 'e520c941-ccc4-4ed7-9394-057bdadfffb3',
    name: 'Scout',
    description: '',
    buildPoints: 75,
    function: 'Independent' as const,
    total: 25,
    tags: [],
  }
  const subordinate = {
    ...owner,
    id: 'e520c941-ccc4-4ed7-9394-057bdadfffb4',
    name: 'Search',
    function: 'Expertise' as const,
    total: 40,
  }
  const legacySheet = { ...emptySheet(), skills: [owner] }
  const legacy = createBackup([{ ...character, sheet: legacySheet }])
  const migrated = parseBackup(JSON.stringify({ ...legacy, schemaVersion: 2 }))
  assert.deepEqual(migrated.characters[0].sheet, legacySheet)

  const entity = { skills: [subordinate], flaws: [], flawAllowance: 75 }
  const sheet = { ...emptySheet(), skills: [{ ...owner, entity }] }
  const restored = await readBackup(backupFile([{ ...character, sheet }]))
  assert.deepEqual(restored.characters[0].sheet, sheet)
  assert.throws(() => parseBackup(JSON.stringify({ ...restored, schemaVersion: 2 })), /invalid sheet data/)

  const invalid = {
    ...restored,
    characters: [{
      ...restored.characters[0],
      sheet: { ...sheet, skills: [{ ...owner, entity: { ...entity, skills: [owner] } }] },
    }],
  }
  assert.throws(() => parseBackup(JSON.stringify(invalid)), /invalid sheet data/)
})
