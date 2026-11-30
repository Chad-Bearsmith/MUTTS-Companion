import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { inspectContentPack, reviewPackInstallation, validateContentPack } from '@mutts/core/library/content-pack'
import { readContentPack } from '../src/storage/content-pack-file.ts'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { reviewCharacterPacks } from '@mutts/core/library/character-packs'
import { belongsToList, listPlacement } from '@mutts/core/domain/sheet-layout'

const example = JSON.parse(readFileSync(new URL('../examples/content-pack.json', import.meta.url), 'utf8'))
const core = JSON.parse(readFileSync(new URL('../../../packages/data/manifest.json', import.meta.url), 'utf8'))
const conditions = JSON.parse(readFileSync(new URL('../../../packages/data/conditions/reference.json', import.meta.url), 'utf8'))
const environment = {
  rulesRevision: core.rulesRevision,
  availablePacks: [core, conditions].map(({ id, contentVersion, rulesRevision }) =>
    ({ packId: id, contentVersion, rulesRevision }),
  ),
}

test('the legacy sample passes preview and keeps Tags and conditions distinct', async () => {
  const pack = await readContentPack(new Blob([JSON.stringify(example)]))
  assert.deepEqual(reviewPackInstallation(pack, [], environment).issues, [])
  assert.deepEqual(pack, example)
  assert.equal(pack.tags[0].label, pack.conditions[0].label)
  assert.notEqual(pack.tags[0].id, pack.conditions[0].id)
})

test('the preview flags reserved namespaces, self-dependencies, and exact version and revision mismatches', () => {
  const imported = {
    ...example,
    manifest: {
      ...example.manifest,
      packId: 'mutts.core',
      rulesRevision: `sha256:${'0'.repeat(64)}`,
      dependencies: [
        { packId: 'mutts.core', contentVersion: '1.0.0' },
        { packId: 'mutts.conditions', contentVersion: '1.0.0' },
        { packId: 'table.missing', contentVersion: '2.0.0' },
      ],
    },
  }
  assert.deepEqual(inspectContentPack(JSON.stringify(imported), environment).issues, [
    'The mutts namespace is reserved for bundled packs.',
    'This pack targets a different rules revision from the bundled reference.',
    'A pack cannot depend on itself.',
    'Dependency uses a different rules revision: mutts.conditions 1.0.0.',
    'Dependency unavailable: table.missing 2.0.0.',
  ])
  imported.manifest.packId = example.manifest.packId
  imported.manifest.rulesRevision = environment.rulesRevision
  imported.manifest.dependencies = [{ packId: 'mutts.core', contentVersion: '0.9.0' }]
  assert.deepEqual(inspectContentPack(JSON.stringify(imported), environment).issues, [
    'Dependency unavailable: mutts.core 0.9.0.',
  ])
})

test('pack validation rejects malformed files, duplicate definitions and dependency IDs, and executable fields', () => {
  function inspect(value: unknown) {
    return inspectContentPack(JSON.stringify(value), environment)
  }
  assert.throws(() => inspectContentPack('{', environment), /valid JSON/)
  assert.throws(() => inspect({ format: 'mutts-companion-backup' }), /MUTTS content pack JSON file/)
  assert.throws(() => inspect({ ...example, schemaVersion: 8 }), /unsupported schema version/)
  assert.throws(() => inspect({ ...example, tags: [], conditions: [] }), /at least one Tag, condition, or sheet type/)
  assert.throws(() => inspect({ ...example, tags: [...example.tags, ...example.tags] }), /Duplicate definition ID/)
  assert.throws(() => inspect({ ...example, conditions: [...example.conditions, ...example.conditions] }), /Duplicate definition ID/)
  assert.throws(() => inspect({
    ...example,
    manifest: { ...example.manifest, dependencies: [...example.manifest.dependencies, { packId: 'mutts.core', contentVersion: '2.0.0' }] },
  }), /each dependency pack ID once/)
  assert.throws(() => inspect({
    ...example, tags: [{ ...example.tags[0], cost: { kind: 'handler', name: 'double' } }],
  }), /Tag entry 1/)
  assert.throws(() => inspect({
    ...example, tags: [{ ...example.tags[0], script: 'double' }],
  }), /Tag entry 1/)
  assert.throws(() => inspect({
    ...example, conditions: [{ ...example.conditions[0], kind: 'Bane' }],
  }), /Condition entry 1/)
  const ruleText = '<b>Formatting example</b>'
  const cost = { kind: 'formula', expression: '2 + 2', unit: 'BP' }
  const { pack } = inspect({ ...example, tags: [{ ...example.tags[0], ruleText, cost }] })
  assert.equal(pack.tags[0].ruleText, ruleText)
  assert.deepEqual(pack.tags[0].cost, cost)
})

test('the pack reader rejects oversized and malformed UTF-8 files', async () => {
  await assert.rejects(readContentPack(new Blob([new Uint8Array(5 * 1024 * 1024 + 1)])), /5 MiB/)
  await assert.rejects(readContentPack(new Blob([new Uint8Array([0xc3, 0x28])])), /UTF-8/)
})

const installedExample = inspectContentPack(JSON.stringify(example), environment).pack

test('installation compares normalized payloads at the exact pack ID and version', () => {
  const { ruleText, ...rest } = installedExample.tags[0]
  const reordered: ContentPack = { ...installedExample, tags: [{ ...rest, ruleText }] }
  assert.deepEqual(reviewPackInstallation(reordered, [installedExample], environment), { alreadyInstalled: true, issues: [] })

  const changed = { ...reordered, tags: [{ ...rest, ruleText: 'A different rule.' }] }
  const conflict = reviewPackInstallation(changed, [installedExample], environment)
  assert.equal(conflict.alreadyInstalled, false)
  assert.match(conflict.issues[0], /Different content is already installed/)

  const newVersion = { ...changed, manifest: { ...changed.manifest, contentVersion: '2.0.0' } }
  assert.deepEqual(reviewPackInstallation(newVersion, [installedExample], environment), { alreadyInstalled: false, issues: [] })
})

test('installation resolves exact transitive local versions and flags cycles and competing requirements', () => {
  function pack(packId: string, contentVersion: string, dependencies: ContentPack['manifest']['dependencies']): ContentPack {
    return { ...installedExample, manifest: { ...installedExample.manifest, packId, contentVersion, dependencies } }
  }
  const rule = pack('table.rule', '1.0.0', [])
  const newerRule = pack('table.rule', '2.0.0', [])
  const common = pack('table.common', '1.0.0', [{ packId: 'table.rule', contentVersion: '1.0.0' }])
  const candidate = pack('table.candidate', '1.0.0', [{ packId: 'table.common', contentVersion: '1.0.0' }])
  assert.deepEqual(reviewPackInstallation(candidate, [common, rule, newerRule], environment).issues, [])
  assert.deepEqual(reviewPackInstallation(candidate, [common, newerRule], environment).issues, [
    'Dependency unavailable: table.rule 1.0.0.',
  ])

  const competing = pack('table.candidate', '1.0.0', [
    { packId: 'table.common', contentVersion: '1.0.0' }, { packId: 'table.rule', contentVersion: '2.0.0' },
  ])
  assert.deepEqual(reviewPackInstallation(competing, [common, rule, newerRule], environment).issues, [
    'Dependencies require competing versions of table.rule: 1.0.0 and 2.0.0.',
  ])

  const cycle = pack('table.rule', '1.0.0', [{ packId: 'table.common', contentVersion: '1.0.0' }])
  assert.deepEqual(reviewPackInstallation(candidate, [common, cycle], environment).issues, [
    'A dependency cycle includes table.common 1.0.0.',
  ])
})

test('character picks exact dependencies and preserves version locks from linked Tags', () => {
  const old = installedExample
  const newer = { ...old, manifest: { ...old.manifest, contentVersion: '2.0.0' } }
  const dependent = { ...old, manifest: {
    ...old.manifest, packId: 'example.dependent',
    dependencies: [{ packId: old.manifest.packId, contentVersion: old.manifest.contentVersion }],
  } }
  const all = [old, newer, dependent]
  const selected = reviewCharacterPacks([dependent.manifest], [], all, environment)
  assert.deepEqual(selected.issues, [])
  assert.deepEqual(selected.pickerPacks, [dependent, old])
  assert.deepEqual(reviewCharacterPacks([], [old.manifest], all, environment).pickerPacks, [])
  assert.match(reviewCharacterPacks([newer.manifest], [old.manifest], all, environment).issues[0], /versions 2.0.0 and 1.0.0/)
  assert.deepEqual(reviewCharacterPacks([old.manifest], [], [newer], environment).pickerPacks, [])
  assert.deepEqual(reviewCharacterPacks([old.manifest], [], [newer], environment).issues, [
    'Pack version unavailable: example.table 1.0.0.',
  ])
})

test('the downloadable schema 7 sample supports both bases and rejects extra or conflicting layout definitions', () => {
  const file = new URL('../examples/sheet-layout-pack.json', import.meta.url)
  const sample = JSON.parse(readFileSync(file, 'utf8'))
  const validated = validateContentPack(sample)
  assert.deepEqual(validated.sheetTypes?.map(({ base }) => base), ['character', 'enemy'])
  assert.deepEqual(validated.sheetTypes?.[0].layout?.hiddenPlayControls, ['damage'])
  const layout = validated.sheetTypes?.[0].layout
  const secondary = layout?.sections.find((section) => section.kind === 'list')
  assert.ok(secondary && layout)
  const scope = 'example.table/ally'
  const key = listPlacement(scope, secondary)
  const entry = { id: 'skill', layoutList: key }
  assert.equal(belongsToList(layout, scope, 'skills', entry, key), true)
  assert.equal(belongsToList(layout, scope, 'skills', entry), false)
  assert.equal(belongsToList({ ...layout, sections: layout.sections.filter((section) => section.id !== secondary.id) },
    scope, 'skills', entry), true)
  assert.equal(belongsToList(layout, 'example.table/rival', 'skills', entry), true)

  assert.throws(() => validateContentPack({ ...sample, schemaVersion: 3 }), /invalid or unsupported fields/)
  assert.throws(() => validateContentPack({ ...sample, schemaVersion: 4 }), /invalid or unsupported fields/)
  const invalidNative = structuredClone(sample)
  invalidNative.sheetTypes[0].layout.sections.find((section: { id: string }) => section.id === 'skills').nativeFields.push({ id: 'damage' })
  assert.throws(() => validateContentPack(invalidNative), /invalid or unsupported fields/)
  const legacy = structuredClone(sample)
  legacy.schemaVersion = 4
  for (const condition of legacy.conditions) delete condition.automation
  for (const { layout } of legacy.sheetTypes) {
    layout.sections = layout.sections.filter(({ divider }: { divider?: boolean }) => !divider)
    for (const section of layout.sections) {
      delete section.nativeFields
      delete section.fieldOrder
      for (const key of ['fields', 'entryFields']) {
        if (section[key]) section[key] = section[key].filter(({ kind }: { kind: string }) => kind !== 'calculated' && kind !== 'divider' && kind !== 'conditional')
      }
    }
  }
  assert.equal(validateContentPack(legacy).schemaVersion, 4)
  const standard = sample.sheetTypes[0].layout.sections.find((section: { id: string }) => section.id === 'skills')
  const duplicate = sample.sheetTypes[0].layout.sections.find((section: { id: string }) => section.id === secondary.id)
  duplicate.fields.push(standard.entryFields[0])
  assert.throws(() => validateContentPack(sample), /invalid or unsupported fields/)
})

test('the current schema accepts mixed field order and numeric formulas but rejects dangling and circular references', () => {
  const example = JSON.parse(readFileSync(new URL('../examples/sheet-layout-pack.json', import.meta.url), 'utf8'))
  const pack = validateContentPack(example)
  assert.equal(pack.schemaVersion, 7)
  const notes = example.sheetTypes[0].layout.sections.find(({ id }: { id: string }) => id === 'table-notes')
  notes.fields.find(({ id }: { id: string }) => id === 'favor-balance').formula.right.id = 'missing-field'
  assert.throws(() => validateContentPack(example), /Sheet type entry 1/)
  notes.fields.find(({ id }: { id: string }) => id === 'favor-balance').formula.right.id = 'favor-balance'
  assert.throws(() => validateContentPack(example), /Sheet type entry 1/)
  notes.fields.find(({ id }: { id: string }) => id === 'favor-balance').formula.right.id = 'favor-count'
  const skills = example.sheetTypes[0].layout.sections.find(({ id }: { id: string }) => id === 'skills')
  skills.fieldOrder.unshift('field:missing-divider')
  assert.throws(() => validateContentPack(example), /Sheet type entry 1/)
})
