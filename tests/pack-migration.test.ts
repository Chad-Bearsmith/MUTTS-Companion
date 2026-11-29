import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { emptyPlay } from '../src/domain/play.ts'
import { emptyIndependentBuild, emptySheet } from '../src/domain/sheet.ts'
import type { ManualTag } from '../src/domain/sheet.ts'
import { validateContentPack } from '../src/library/content-pack.ts'
import type { ContentPack } from '../src/library/content-pack.ts'
import { previewPackMigration } from '../src/library/pack-migration.ts'
import { referenceCost } from '../src/library/reference.ts'
import type { ReferenceTag } from '../src/library/reference.ts'

const example = validateContentPack(JSON.parse(readFileSync(new URL('../data/examples/content-pack.json', import.meta.url), 'utf8')))
const { rulesRevision } = example.manifest
const bundled = {
  rulesRevision,
  availablePacks: [{ packId: 'mutts.core', contentVersion: '1.0.0', rulesRevision }],
}
const shared = { ...example, manifest: { ...example.manifest, packId: 'example.shared' } }
const sharedNew = { ...shared, manifest: { ...shared.manifest, contentVersion: '2.0.0' } }
const firstTag: ReferenceTag = {
  ...example.tags[0],
  parameters: [{ name: 'N', kind: 'integer', minimum: 1, maximum: 5, description: 'Example value' }],
}
const removed: ReferenceTag = { ...firstTag, id: 'unique.old-note', label: 'Old Note', parameters: [] }
const bane: ReferenceTag = {
  ...firstTag, id: 'bane.example', category: 'Bane', contexts: ['Flaw'], functions: ['Flaw'], label: 'Example Bane', parameters: [],
}
const source: ContentPack = {
  ...example, tags: [firstTag, removed, bane],
  manifest: { ...example.manifest, dependencies: [{ packId: 'example.shared', contentVersion: '1.0.0' }] },
}
const target: ContentPack = {
  ...source,
  manifest: { ...source.manifest, contentVersion: '2.0.0', dependencies: [{ packId: 'example.shared', contentVersion: '2.0.0' }] },
  tags: [
    { ...firstTag, ruleText: 'Revised example text.', parameters: [
      { name: 'N', kind: 'integer', minimum: 1, maximum: 2, description: 'Example value' },
      { name: 'X', kind: 'tag', categories: ['Boon'] },
    ], cost: { kind: 'fixed', amount: 5, unit: 'BP' } },
    { ...removed, id: 'unique.replacement' },
    { ...bane, category: 'Unique', contexts: ['Skill'], functions: ['Action'] },
  ],
  conditions: [],
}

function linkedTag(id: string, definition: ReferenceTag, category: ManualTag['category']): ManualTag {
  const { packId, contentVersion, rulesRevision } = source.manifest
  return {
    id, label: definition.label, category, variables: definition.parameters.map(({ name }) => ({ name, value: '4' })),
    reference: {
      packId, contentVersion, rulesRevision, definitionId: definition.id,
      snapshot: {
        label: definition.label, description: definition.ruleText ?? '', section: definition.section,
        printedCost: referenceCost(definition), attribution: 'Sample source',
      },
    },
  }
}

test('migration preview compares exact linked IDs, costs, variables, dependencies and relevant trackers without editing the sheet', () => {
  const sheet = emptySheet()
  const linked = linkedTag('tag-1', firstTag, 'Unique')
  sheet.skills.push({
    id: 'skill', name: 'Example Skill', function: 'Action', buildPoints: 15, total: 5, description: '',
    tags: [linked, linkedTag('tag-2', removed, 'Unique')],
  }, {
    id: 'pet', name: 'Hound', function: 'Independent', buildPoints: 60, total: 10, description: '', tags: [],
    entity: {
      ...emptyIndependentBuild(),
      flaws: [{ id: 'flaw', name: 'Example Flaw', description: '', flawPoints: 55, magnitude: 10, tags: [],
        bane: linkedTag('bane-1', bane, 'Bane'),
      }],
    },
  })
  const play = emptyPlay()
  play.root.trackers.push(
    { id: 'tracker', name: 'Charges', skillId: 'skill', skillName: 'Example Skill', count: 2, scope: 'Session' },
    { id: 'manual', name: 'Manual', skillId: null, skillName: '', count: 5, scope: 'Manual' },
  )
  play.root.effects.push({
    id: 'effect', name: 'Example Note', kind: 'Boon', source: 'Table notes', static: false, baseline: null, current: 2, active: true,
  })
  const saved = structuredClone({ sheet, play })
  const result = previewPackMigration(sheet, [source.manifest], source.manifest, target, [source, target, shared, sharedNew], bundled, play)
  assert.deepEqual(result.prospectiveIssues, [])
  assert.deepEqual(result.dependencies.map(({ packId, previous, target: next }) =>
    [packId, previous?.contentVersion, next?.contentVersion]), [['example.shared', '1.0.0', '2.0.0']])
  assert.deepEqual(result.tagCatalog?.removed.map(({ id }) => id), [removed.id])
  assert.deepEqual(result.tagCatalog?.added.map(({ id }) => id), ['unique.replacement'])
  assert.deepEqual(result.conditions?.removed.map(({ id }) => id), ['condition.boon.example-note'])
  assert.deepEqual(result.tags[0].changes, ['Rule text', 'Reference cost', 'Variables'])
  assert.match(result.tags[0].review.join(' '), /saved value for N.*saved value for X.*nested Tag references.*point totals/)
  assert.equal(result.tags[1].target, undefined, 'A matching label does not substitute for the exact definition ID')
  assert.equal(result.tags[2].use.independent?.name, 'Hound')
  assert.match(result.tags[2].review[0], /does not fit this Skill or Flaw slot/)
  assert.deepEqual(result.trackers.map(({ tracker }) => tracker.id), ['tracker'])
  assert.equal(result.manualEffects, 1)
  assert.deepEqual({ sheet, play }, saved)
})

test('migration preview uses saved snapshots if the source pack is missing and reports candidate dependency conflicts', () => {
  const sheet = emptySheet()
  sheet.skills.push({
    id: 'skill', name: 'Earlier Skill', function: 'Action', buildPoints: null, total: null, description: '',
    tags: [linkedTag('tag-1', firstTag, 'Unique')],
  })
  const result = previewPackMigration(
    sheet, [source.manifest, shared.manifest], source.manifest, target, [target, shared, sharedNew], bundled,
  )
  assert.equal(result.sourcePack, undefined)
  assert.equal(result.tagCatalog, undefined)
  assert.match(result.tags[0].review[0], /source definition is unavailable/)
  assert.ok(result.tags[0].changes.includes('Rule text'))
  assert.ok(result.currentIssues.includes('Pack version unavailable: example.table 1.0.0.'))
  assert.ok(result.prospectiveIssues.some((issue) => /competing versions of example.shared/.test(issue)))
})
