import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { emptyPlay } from '@mutts/core/domain/play'
import { emptyIndependentBuild, emptySheet, sheetTagUses } from '@mutts/core/domain/sheet'
import type { ManualTag } from '@mutts/core/domain/sheet'
import { validateContentPack } from '@mutts/core/library/content-pack'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { migrationTagKey, preparePackMigration, previewPackMigration } from '../src/library/pack-migration.ts'
import { referenceCost } from '@mutts/core/library/reference'
import type { ReferenceTag } from '@mutts/core/library/reference'

const example = validateContentPack(JSON.parse(readFileSync(new URL('../examples/content-pack.json', import.meta.url), 'utf8')))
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
  assert.match(result.tags[0].blockers.join(' '), /saved value for N.*saved value for X/)
  assert.match(result.tags[0].review.join(' '), /nested Tag references.*point totals/)
  assert.equal(result.tags[1].target, undefined, 'A matching label does not substitute for the exact definition ID')
  assert.equal(result.tags[2].use.independent?.name, 'Hound')
  assert.match(result.tags[2].blockers[0], /does not fit this Skill or Flaw slot/)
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

function pin({ manifest: { packId, contentVersion, rulesRevision } }: ContentPack) {
  return { packId, contentVersion, rulesRevision }
}

test('migration requires a choice for an incompatible Bane and preserves entered values on the migrated sheet', () => {
  const sheet = emptySheet()
  const compatible = { ...linkedTag(crypto.randomUUID(), firstTag, 'Unique'), label: 'Custom label', variables: [{ name: 'N', value: '2' }] }
  const incompatible = linkedTag(crypto.randomUUID(), bane, 'Bane')
  sheet.skills.push({
    id: crypto.randomUUID(), function: 'Action', name: 'Example Skill', description: '', buildPoints: 14, total: 9, tags: [compatible],
  }, {
    id: crypto.randomUUID(), function: 'Independent', name: 'Hound', description: '', buildPoints: 60, total: 10, tags: [],
    entity: {
      ...emptyIndependentBuild(),
      flaws: [{ id: crypto.randomUUID(), name: 'Example Flaw', description: '', flawPoints: 55, magnitude: 10, tags: [], bane: incompatible }],
    },
  })
  const saved = structuredClone(sheet)
  const candidate = { ...target, tags: [{ ...target.tags[0], parameters: [target.tags[0].parameters[0]] }, ...target.tags.slice(1)] }
  const installed = [source, candidate, shared, sharedNew]
  const request = { source: pin(source), target: pin(candidate), manualTagKeys: [] as string[] }
  const blocked = preparePackMigration(sheet, [pin(source)], request, installed, bundled)
  assert.equal(blocked.sheet, undefined)
  assert.match(blocked.issues[0], /Example Flaw · Example Bane/)

  const uses = [...sheetTagUses(sheet)]
  request.manualTagKeys = [migrationTagKey(uses[1])]
  const migrated = preparePackMigration(sheet, [pin(source)], request, installed, bundled)
  assert.deepEqual(migrated.issues, [])
  assert.deepEqual(migrated.selectedPacks, [pin(candidate)])
  assert.ok(migrated.sheet)
  const [action, independent] = migrated.sheet.skills
  assert.deepEqual(action, { ...saved.skills[0], tags: [{ ...compatible, reference: {
    ...pin(candidate), definitionId: firstTag.id, snapshot: {
      label: firstTag.label, description: 'Revised example text.', printedCost: '5 BP',
      section: firstTag.section,
      attribution: `${candidate.manifest.source.title} by ${candidate.manifest.source.attribution} · ${candidate.manifest.source.license}`,
    },
  } }] })
  assert.ok(independent.function === 'Independent' && independent.entity)
  const { id, label, category, variables } = incompatible
  assert.deepEqual(independent.entity.flaws[0].bane, { id, label, category, variables })
  assert.deepEqual(sheet, saved)

  const linkedOnly = preparePackMigration(sheet, [], request, installed, bundled)
  assert.deepEqual(linkedOnly.selectedPacks, [])
  assert.equal(linkedOnly.sheet?.skills[0].tags[0].reference?.contentVersion, '2.0.0')

  const conflict = preparePackMigration(sheet, [pin(source), pin(shared)], request, installed, bundled)
  assert.equal(conflict.sheet, undefined)
  assert.ok(conflict.issues.some((issue) => /competing versions of example.shared/.test(issue)))
})
