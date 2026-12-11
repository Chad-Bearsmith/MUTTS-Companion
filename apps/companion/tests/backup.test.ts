import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createBackup, parseBackup } from '@mutts/core/domain/backup'
import { backupFile, readBackup } from '../src/storage/backup-file.ts'
import { baseThresholds, editEntity, emptyPlay } from '@mutts/core/domain/play'
import { emptySheet } from '@mutts/core/domain/sheet'
import type { ManualTag } from '@mutts/core/domain/sheet'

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
  assert.deepEqual(restored.characters, [{ id, name, createdAt, updatedAt, rulesRevision: null, packLocks: [], sheet: { ...emptySheet(), foundryToken: { actorLink: true, appendNumber: false } }, play: emptyPlay() }])
})

test('token linking and numbering default by sheet type and preserve saved choices through restore', async () => {
  for (const [sheetType, defaults] of [
    [undefined, { actorLink: true, appendNumber: false }],
    ['enemy', { actorLink: false, appendNumber: true }],
  ] as const) {
    const sheet = { ...emptySheet(), sheetType }
    for (const foundryToken of [undefined, { actorLink: false, appendNumber: true }, { actorLink: true, appendNumber: false }]) {
      const backup = backupFile([{ ...character, sheet: { ...sheet, foundryToken } }])
      const restored = await readBackup(backup)
      assert.deepEqual(restored.characters[0].sheet.foundryToken, foundryToken ?? defaults)
    }
  }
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
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, characters: [{ ...record, packLocks: [{}] }] })), /invalid Tag pack references/)
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, characters: [{ ...record, skills: [] }] })), /unsupported fields/)
})

test('the file limit is checked before parsing and malformed UTF-8 is rejected', async () => {
  await assert.rejects(readBackup(new Blob([new Uint8Array(32 * 1024 * 1024 + 1)])), /32 MiB/)
  await assert.rejects(readBackup(new Blob([new Uint8Array([0xc3, 0x28])])), /UTF-8/)
})

test('version 1 exports open with a blank sheet; invalid sheet records fail safely', () => {
  const backup = createBackup([character])
  const { sheet } = backup.characters[0]
  const legacyRecord = { ...backup.characters[0], sheet: undefined, play: undefined }
  const legacy = parseBackup(JSON.stringify({ ...backup, schemaVersion: 1, characters: [legacyRecord] }))
  assert.equal(legacy.schemaVersion, 19)
  assert.deepEqual(legacy.characters[0].sheet, emptySheet())
  assert.throws(() => parseBackup(JSON.stringify({
    ...backup,
    characters: [{ ...legacyRecord, sheet: { ...sheet, health: { total: -1, buildPoints: 10 } } }],
  })), /invalid sheet data/)
})

test('version 6 sheets restore without selections for removed content packs', async () => {
  const selected = { packId: 'example.table', contentVersion: '1.0.0', rulesRevision: `sha256:${'a'.repeat(64)}` }
  const backup = createBackup([{ ...character, selectedPacks: [selected] }])
  assert.equal((await readBackup(new Blob([JSON.stringify({ ...backup, schemaVersion: 6 })]))).characters[0].selectedPacks, undefined)
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, schemaVersion: 5 })), /unsupported fields/)
  assert.throws(() => parseBackup(JSON.stringify({
    ...backup, characters: [{
      ...backup.characters[0], selectedPacks: [selected, { ...selected, contentVersion: '2.0.0' }],
    }],
  })), /invalid content pack selections/)
})

test('version 5 preserves exact nested Tag pins and fails safely if the locks do not match', () => {
  const lock = { packId: 'mutts.core', contentVersion: '0.9.0', rulesRevision: `sha256:${'a'.repeat(64)}` }
  const bane: ManualTag = {
    id: '58030393-fad6-4760-acc2-b8da2e85cde8', label: 'Slow me down', category: 'Bane', variables: [],
    reference: {
      ...lock, definitionId: 'flaw-bane.hinder-initiative',
      snapshot: {
        label: 'Hinder Initiative', description: 'This Flaw applies Hinder Initiative.',
        section: 'Flaw Tags → Bane Tags', printedCost: '5 Flaw Points', attribution: 'MUTTS',
      },
    },
  }
  const sheet = emptySheet()
  sheet.skills.push({
    id: 'e520c941-ccc4-4ed7-9394-057bdadfffb3', name: 'Scout', description: '', buildPoints: 75,
    function: 'Independent', total: 25, tags: [],
    entity: {
      skills: [], flawAllowance: 75,
      flaws: [{ id: 'f63dd924-0705-4df0-b5a7-a120b9e8796f', name: 'Slow to Act', description: '', flawPoints: 55, magnitude: 10, tags: [], bane }],
    },
  })
  const backup = createBackup([{ ...character, sheet }])
  assert.deepEqual(backup.characters[0].packLocks, [lock])
  assert.deepEqual(parseBackup(JSON.stringify({ ...backup, schemaVersion: 5 })).characters[0].sheet, sheet)

  for (const packLocks of [[], [lock, lock], [{ ...lock, contentVersion: '1.0.0' }]]) {
    assert.throws(() => parseBackup(JSON.stringify({
      ...backup, characters: [{ ...backup.characters[0], packLocks }],
    })), /mismatched Tag pack references/)
  }
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, schemaVersion: 4 })), /mismatched Tag pack references/)

  delete bane.reference
  const manual = createBackup([{ ...character, sheet }])
  const legacy = parseBackup(JSON.stringify({ ...manual, schemaVersion: 4 }))
  assert.deepEqual(legacy.characters[0].sheet, sheet)
  assert.deepEqual(legacy.characters[0].packLocks, [])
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
  const migrated = parseBackup(JSON.stringify({ ...legacy, schemaVersion: 2, characters: legacy.characters.map((record) => ({ ...record, play: undefined })) }))
  assert.deepEqual(migrated.characters[0].sheet, legacySheet)

  const entity = { skills: [subordinate], flaws: [], flawAllowance: 75 }
  const sheet = { ...emptySheet(), skills: [{ ...owner, entity }] }
  const restored = await readBackup(backupFile([{ ...character, sheet }]))
  assert.deepEqual(restored.characters[0].sheet, { ...sheet, foundryToken: { actorLink: true, appendNumber: false } })
  const oldRecord = { ...restored.characters[0], sheet, play: undefined }
  assert.throws(() => parseBackup(JSON.stringify({ ...restored, schemaVersion: 2, characters: [oldRecord] })), /invalid sheet data/)
  const migratedVersion3 = parseBackup(JSON.stringify({ ...restored, schemaVersion: 3, characters: [oldRecord] }))
  assert.deepEqual(migratedVersion3.characters[0].sheet, sheet)
  assert.deepEqual(migratedVersion3.characters[0].play, emptyPlay())

  const invalid = {
    ...restored,
    characters: [{
      ...restored.characters[0],
      sheet: { ...sheet, skills: [{ ...owner, entity: { ...entity, skills: [owner] } }] },
    }],
  }
  assert.throws(() => parseBackup(JSON.stringify(invalid)), /invalid sheet data/)
})

test('play backups preserve distinct effects and owner state, and reject unknown Independent owners', async () => {
  const id = 'e520c941-ccc4-4ed7-9394-057bdadfffb3'
  const independent = {
    id, name: 'Scout', description: '', buildPoints: 75, function: 'Independent' as const, total: 25, tags: [],
  }
  const sheet = { ...emptySheet(), skills: [independent] }
  const tracker = { id, name: 'Uses', skillId: null, skillName: '', count: 3, scope: 'Persistent' as const }
  const mark = { skillId: 'health', name: 'Health', status: 'pending' as const }
  const play = editEntity(emptyPlay(), id, (state) => ({
    ...state,
    ap: 3,
    damage: 4,
    improvement: [mark],
    trackers: [tracker],
  }))
  play.root.ap = 12
  play.root.defeated = true
  play.root.effects = [
    { id, name: 'Fatigue', kind: 'Bane', static: true, baseline: 8, current: 3, source: 'First source', active: true },
    { id: '1726c574-6a99-40b5-9f66-9ce73a19d72a', name: 'Fatigue', kind: 'Bane', static: false, baseline: null, current: 2, source: 'Second source', active: false },
  ]
  const restored = await readBackup(backupFile([{ ...character, sheet, play }]))
  assert.deepEqual(restored.characters[0].play, play)
  assert.throws(() => parseBackup(JSON.stringify({
    ...restored,
    characters: [{ ...restored.characters[0], sheet: emptySheet() }],
  })), /invalid play data/)

  assert.deepEqual(baseThresholds(62, 31), { defeat: 186, ap: 4 })
})

test('the original schema 1 export retains its metadata and gains empty build and play records', async () => {
  const file = await readFile(new URL('./fixtures/backups/v1-character.json', import.meta.url), 'utf8')
  const original = JSON.parse(file)
  const backup = await readBackup(new Blob([file]))
  assert.equal(backup.exportedAt, original.exportedAt)
  assert.deepEqual(backup.characters, [
    { ...original.characters[0], sheet: emptySheet(), play: emptyPlay() },
  ])
})

test('Companion rejects a backup that defines a custom sheet type', async () => {
  const file = await readFile(new URL('./fixtures/backups/v18-ally.json', import.meta.url), 'utf8')
  await assert.rejects(readBackup(new Blob([file])), /custom sheet types/)
})

test('mixed libraries validate zone IDs, coverage and folder membership before restore', async () => {
  const zone = {
    id: 'c1f25235-5db1-4585-994d-859d2e82cabd', name: 'Cold Ground', coverage: [2],
    interactible: true, effects: [], active: true, revision: 7,
  }
  const saved = await readBackup(backupFile([character], [], [zone]))
  assert.equal(saved.schemaVersion, 21)
  const [restored] = saved.environmentalZones!
  assert.deepEqual(restored, { id: zone.id, name: zone.name, coverage: [2], interactible: true, effects: [] })
  for (const invalid of [
    { ...restored, id: character.id }, { ...restored, coverage: [6] }, { ...restored, coverage: [2, 2] },
    { ...restored, placement: { folderId: character.id, order: 0 } },
  ]) {
    assert.throws(() => parseBackup(JSON.stringify({ ...saved, environmentalZones: [invalid] })), /Environmental Zone/)
  }
  assert.equal((await readBackup(backupFile([character], [], []))).schemaVersion, 19)
})
