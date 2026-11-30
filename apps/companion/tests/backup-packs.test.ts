import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createBackup, parseBackup } from '../src/domain/backup.ts'
import { emptySheet } from '../src/domain/sheet.ts'
import { collectBackupPacks, planBackupPackRestore } from '../src/library/backup-packs.ts'
import { validateContentPack } from '../src/library/content-pack.ts'
import type { ContentPack } from '../src/library/content-pack.ts'

const example = validateContentPack(JSON.parse(readFileSync(new URL('../../../data/examples/content-pack.json', import.meta.url), 'utf8')))
const { rulesRevision } = example.manifest
const bundled = {
  rulesRevision,
  availablePacks: [{ packId: 'mutts.core', contentVersion: '1.0.0', rulesRevision }],
}

function makePack(packId: string, dependencies: ContentPack['manifest']['dependencies']): ContentPack {
  return { ...example, manifest: { ...example.manifest, packId, dependencies } }
}

function lock({ packId, contentVersion, rulesRevision }: ContentPack['manifest']) {
  return { packId, contentVersion, rulesRevision }
}

const dependency = makePack('example.shared', [{ packId: 'mutts.core', contentVersion: '1.0.0' }])
const selected = makePack('example.selected', [{ packId: dependency.manifest.packId, contentVersion: dependency.manifest.contentVersion }])
const character = {
  id: '50a5f8d3-bb58-4ba7-ba55-823057d92c82',
  revision: 1,
  name: 'Pack Hero',
  createdAt: '2026-11-27T01:00:00.000Z',
  updatedAt: '2026-11-28T01:00:00.000Z',
  selectedPacks: [lock(selected.manifest)],
}

test('character backups carry only the exact local dependency closure and deduplicate shared versions', () => {
  const newer = { ...dependency, manifest: { ...dependency.manifest, contentVersion: '2.0.0' } }
  const characters = [character, { ...character, id: '1726c574-6a99-40b5-9f66-9ce73a19d72a' }]
  const collected = collectBackupPacks(characters, [newer, dependency, example, selected], bundled)
  assert.deepEqual(collected, { contentPacks: [selected, dependency], unavailable: [] })
  const restored = parseBackup(JSON.stringify(createBackup(characters, collected.contentPacks)))
  assert.deepEqual(restored.contentPacks, [selected, dependency])
  assert.deepEqual(planBackupPackRestore(restored.characters, restored.contentPacks ?? [], [], bundled), {
    issues: [], unavailable: [], packsToInstall: [selected, dependency],
  })
})

test('a linked Tag retains its local package in a backup after the pack is deselected', () => {
  const sheet = emptySheet()
  const definition = selected.tags[0]
  sheet.skills.push({
    id: '1726c574-6a99-40b5-9f66-9ce73a19d72a', name: 'Example Skill', description: '',
    function: 'Action', buildPoints: null, total: null,
    tags: [{
      id: '58030393-fad6-4760-acc2-b8da2e85cde8', label: definition.label, category: 'Unique', variables: [],
      reference: {
        ...lock(selected.manifest), definitionId: definition.id,
        snapshot: {
          label: definition.label, description: definition.ruleText ?? '',
          section: definition.section, printedCost: '0 BP', attribution: 'Sample source',
        },
      },
    }],
  })
  assert.deepEqual(collectBackupPacks([{ ...character, sheet, selectedPacks: [] }], [selected, dependency], bundled), {
    contentPacks: [selected, dependency], unavailable: [],
  })
})

test('restore reuses identical versions and blocks collisions, incomplete sets and unrelated payloads', () => {
  const characters = [character]
  assert.deepEqual(planBackupPackRestore(characters, [selected, dependency], [dependency], bundled).packsToInstall, [selected])
  const different = { ...dependency, tags: [{ ...dependency.tags[0], ruleText: 'Different saved text.' }] }
  assert.deepEqual(planBackupPackRestore(characters, [selected, dependency], [different], bundled).issues, [
    'Different content is already installed for example.shared@1.0.0.',
  ])
  assert.ok(planBackupPackRestore(characters, [selected], [], bundled).issues.includes('Dependency unavailable: example.shared 1.0.0.'))
  assert.ok(planBackupPackRestore(characters, [selected, dependency, example], [], bundled).issues.includes(
    'Embedded pack example.table@1.0.0 is outside the restored characters’ pack dependencies.',
  ))
  assert.deepEqual(collectBackupPacks(characters, [selected], bundled), {
    contentPacks: [], unavailable: ['example.selected@1.0.0'],
  })
  assert.deepEqual(planBackupPackRestore(characters, [], [], bundled), {
    issues: [], unavailable: ['example.selected@1.0.0'], packsToInstall: [],
  })
})

test('backup parsing rejects invalid, duplicate and reserved embedded versions', () => {
  const envelope = createBackup([character], [selected, dependency])
  const read = (contentPacks: unknown) => parseBackup(JSON.stringify({ ...envelope, contentPacks }))
  assert.throws(() => read([selected, selected]), /duplicate content pack version/)
  assert.throws(() => read([makePack('mutts.core', [])]), /bundled library for official packs/)
  assert.throws(() => read([{ ...selected, tags: [{ ...selected.tags[0], script: 'sample' }] }]), /Embedded pack 1: Tag entry 1/)
  assert.throws(() => parseBackup(JSON.stringify({ ...envelope, schemaVersion: 6 })), /unsupported fields/)
})
