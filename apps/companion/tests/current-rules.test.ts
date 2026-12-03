import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptySheet, sheetPackLocks } from '@mutts/core/domain/sheet'
import type { CharacterSheet, ManualTag } from '@mutts/core/domain/sheet'
import { editableTagCost, skillCost } from '@mutts/core/library/build-cost'
import { emptyPlay } from '@mutts/core/domain/play'
import { coreReference, resolveCorePlay } from '../src/library/core.ts'
import { refreshOfficialRules } from '../src/library/current-rules.ts'

test('old official links adopt current rules in both sheet types and nested builds without spending BP or resetting counters', () => {
  const definition = coreReference.tags.find(tag => tag.id === 'restriction.charges')!
  const parameter = definition.parameters[0]
  assert.equal(parameter.kind, 'integer')
  const n = parameter.minimum ?? 1
  const old: ManualTag = { id: 'charges', label: 'Old Charges', category: 'Restriction', creditConfirmed: true,
    variables: [{ name: 'N', value: String(n) }], reference: { definitionId: definition.id,
      packId: coreReference.manifest.id, contentVersion: '0.9.0', rulesRevision: 'sha256:' + '0'.repeat(64),
      snapshot: { label: 'Old Charges', description: 'Old rule', section: '', printedCost: '', attribution: '' } } }
  for (const type of ['character', 'enemy'] as const) {
    const sheet: CharacterSheet = emptySheet()
    if (type === 'enemy') sheet.sheetType = type
    const custom: ManualTag = { id: 'custom', category: 'Boon', label: 'Personal Tag', variables: [], cost: 0 }
    sheet.skills.push({ id: 'main', name: 'Skill', function: 'Action', description: '', buildPoints: 80,
      total: 24, gmApprovedNegativeCost: true, tags: [structuredClone(old), structuredClone(custom)] },
    { id: 'companion', name: 'Ally', function: 'Independent', description: '', buildPoints: 10, total: null, tags: [],
      entity: { skills: [], flaws: [{ id: 'flaw', name: 'Flaw', description: '', flawPoints: 0, magnitude: 5, tags: [],
        bane: { ...custom, nestedTag: structuredClone(old) } }], flawAllowance: null } })
    const record = { sheet, packLocks: sheetPackLocks(sheet), play: emptyPlay() }
    record.play.root.trackers.push({ id: 'auto:main/charges', name: 'Old Charges', skillId: 'main', skillName: 'Skill',
      count: 0, scope: 'Combat or scene', resetTo: n, automatic: true })
    refreshOfficialRules(record)
    const action = sheet.skills[0]
    assert.equal(action.function, 'Action')
    assert.equal(action.total, 24)
    assert.equal(action.buildPoints, 80)
    assert.deepEqual(action.tags[1], custom)
    const updated = action.tags[0]
    assert.equal(updated.label, definition.label)
    assert.equal(updated.reference?.snapshot.description, definition.ruleText)
    assert.equal(updated.reference?.rulesRevision, coreReference.manifest.rulesRevision)
    const cost = editableTagCost(coreReference, updated)
    assert.ok(cost !== null)
    assert.equal(skillCost(coreReference, action).skillTotal, 80 - (10 + cost))
    const owner = sheet.skills[1]
    assert.equal(owner.function, 'Independent')
    assert.deepEqual(owner.entity?.flaws[0].bane?.nestedTag, updated)
    assert.equal(record.packLocks.length, 1)
    assert.equal(record.packLocks[0].rulesRevision, coreReference.manifest.rulesRevision)
    assert.equal(record.play.root.trackers[0].count, 0)
    const saved = structuredClone(record)
    refreshOfficialRules(record)
    assert.deepEqual(record, saved)
    assert.deepEqual(resolveCorePlay(record.play, sheet), record.play)
  }
})
