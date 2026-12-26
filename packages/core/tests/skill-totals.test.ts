import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recoveryBlock, applyDefeatThreshold, emptyEntityPlay, endScene, endSession } from '@mutts/core/domain/play'
import type { Effect } from '@mutts/core/domain/play'
import { setLayoutValue } from '@mutts/core/domain/sheet-layout'
import type { LayoutField } from '@mutts/core/domain/sheet-layout'
import type { CalculationOverride } from '@mutts/core/domain/layout-calculation'
import { emptySheet, packLockKey } from '@mutts/core/domain/sheet'
import { applyIncomingModifiers, effectiveThresholds, modifiedTotal } from '@mutts/core/library/skill-totals'

const pin = { packId: 'mutts.conditions', contentVersion: '1.0.0', rulesRevision: `sha256:${'0'.repeat(64)}` }
const key = packLockKey(pin)
const stamina = { id: 'stamina', universal: true }

function effect(name: string, kind: Effect['kind'], current: number, extra: Partial<Effect> = {}): Effect {
  return {
    id: crypto.randomUUID(), name, kind, current, static: false, baseline: null, active: true, source: 'Test source',
    catalog: { ...pin, definitionId: `condition.${kind.toLowerCase()}.${name.toLowerCase().replaceAll(' ', '-')}` },
    ...extra,
  }
}

test('Skill Total Modifiers/Penalties uses the largest ordinary bonus and penalty, plus Fatigue and initiative exceptions', () => {
  const effects = [
    effect('Boost', 'Boon', 8),
    effect('Boost', 'Boon', 4, { static: true, baseline: 4, source: 'Charm' }),
    effect('Boost X', 'Boon', 14, { target: 'skill:stamina' }),
    effect('Hinder', 'Bane', 3), effect('Fatigue', 'Bane', 4),
    effect('Hinder X', 'Bane', 6, { target: 'skill:stamina' }),
    effect('Boost Initiative', 'Boon', 5), effect('Hinder Initiative', 'Bane', 2),
    effect('Blind', 'Bane', 10),
    effect('Hinder', 'Bane', 100, { active: false }),
  ]
  const standard = modifiedTotal(30, stamina, effects, key)
  assert.equal(standard.total, 34)
  assert.deepEqual(standard.modifiers.map(({ amount }) => amount), [14, -6, -4])
  assert.equal(modifiedTotal(30, stamina, effects, key, 'initiative').total, 37)
  const other = modifiedTotal(30, { id: 'strike' }, effects, key, 'other-target')
  assert.equal(other.total, 25)
  assert.deepEqual(other.modifiers[0].sources, ['Test source', 'Charm'])
})

test('Delay and Delayed N freeze targeting penalties, but ignore targeting bonuses for deferred targets', () => {
  const targeting = (kind: Effect['kind'], amount: number) => effect('Sight', kind, amount, {
    catalog: { ...pin, packId: 'table', definitionId: 'sight-' + kind },
    automation: { target: 'all', context: 'other-target', basis: 'current', factor: 1, offset: 0, stacking: 'normal', cleanup: 'standard' },
  })
  const common = [effect('Boost', 'Boon', 6), effect('Fatigue', 'Bane', 1), effect('Blind', 'Bane', 4)]
  const effects = [...common, targeting('Boon', 20), targeting('Bane', 7)]
  assert.equal(modifiedTotal(40, stamina, common, key, 'deferred').total, 41)
  assert.equal(modifiedTotal(40, stamina, effects, key, 'deferred').total, 38)
  assert.equal(modifiedTotal(40, stamina, effects, key, 'other-target').total, 52)
  assert.equal(modifiedTotal(40, stamina, effects, key, 'ordinary').total, 45)
})

test('R03, R09 and R14 use adjusted Universal Skills for thresholds and preserve Defeated when a threshold rises', () => {
  const effects = [effect('Hinder', 'Bane', 16)]
  const state = { ...emptyEntityPlay(3), damage: 22 }
  const health = modifiedTotal(20, { id: 'health', universal: true }, effects, key)
  const lowStamina = modifiedTotal(15, stamina, effects, key)
  assert.equal(lowStamina.total, 0)
  const limits = effectiveThresholds(state, health, lowStamina)
  assert.deepEqual(limits, { defeat: 20, ap: 0 })
  assert.equal(applyDefeatThreshold({ ...state, damage: 19 }, limits.defeat).defeated, false)
  assert.equal(applyDefeatThreshold({ ...state, damage: 20 }, limits.defeat).defeated, true)
  const defeated = applyDefeatThreshold(state, limits.defeat)
  assert.deepEqual(defeated, { ...state, defeated: true, damage: 20, ap: 0 })
  assert.equal(applyDefeatThreshold(defeated, 60), defeated)
  assert.deepEqual(effectiveThresholds({ ...state, defeatThreshold: 70, apThreshold: 2 }, health, lowStamina), { defeat: 70, ap: 2 })
})

test('scene cleanup restores Static Magnitudes and honors Reset and retention exceptions; session cleanup clears Improvement', () => {
  const fixed = effect('Boost', 'Boon', 1, { static: true, baseline: 4 })
  const retained = effect('Hinder', 'Bane', 2, { keepAfterScene: true })
  const state = {
    ...emptyEntityPlay(7), damage: 9, defeated: true,
    effects: [fixed, retained, effect('Fatigue', 'Bane', 8)],
    trackers: [
      { id: 'charges', name: 'Charges', skillId: null, skillName: '', count: 0, resetTo: 4, scope: 'Combat or scene' as const },
      { id: 'uses', name: 'Uses', skillId: null, skillName: '', count: 2, scope: 'Persistent' as const },
      { id: 'session', name: 'Session', skillId: null, skillName: '', count: 3, scope: 'Session' as const },
    ],
    improvement: [{ skillId: 'health', name: 'Health', status: 'pending' as const }],
  }
  const scene = endScene(state, true)
  assert.equal(scene.ap, 0)
  assert.equal(scene.damage, 0)
  assert.equal(scene.defeated, false)
  assert.deepEqual(scene.effects, [{ ...fixed, current: 4 }, retained])
  assert.deepEqual(scene.trackers.map(({ count }) => count), [4, 2, 3])
  assert.deepEqual(scene.improvement, state.improvement)
  const session = endSession(state, true)
  assert.deepEqual(session.trackers.map(({ count }) => count), [4, 2, 0])
  assert.deepEqual(session.improvement, [])
  assert.deepEqual(session.effects, scene.effects)
  assert.equal(session.ap, 0)
  assert.equal(endScene(emptyEntityPlay(null), false).ap, null)
})

test('pack overrides distinguish display from play and retain official values for missing or invalid results', () => {
  const rulesRevision = 'draft'
  const sheet = emptySheet()
  sheet.health.buildPoints = 50
  const fields: LayoutField[] = [
    { id: 'base', label: 'Base', kind: 'number', options: [], visibility: 'both', help: '' },
    { id: 'limit', label: 'Limit', kind: 'calculated', options: [], visibility: 'both', help: '',
      formula: { operation: 'multiply', left: { kind: 'field', id: 'base' }, right: { kind: 'constant', value: 2 } } },
  ]
  const override: CalculationOverride = { scope: 'display', formula: { operation: 'value', left: { kind: 'field', id: 'limit' } } }
  sheet.sheetType = { packId: 'custom.table', contentVersion: '1.0.0', rulesRevision, definition: {
    id: 'hero', name: 'Hero', plural: 'Heroes', base: 'character', layout: { hiddenPlayControls: [], sections: [
      { kind: 'standard', id: 'trackers', showInPlay: true, fields, nativeFields: [{ id: 'defeatThreshold', calculation: override }] },
    ] },
  } }
  const state = emptyEntityPlay(0)
  const health = { total: 50, modifiers: [] }
  sheet.layoutValues = setLayoutValue([], 'custom.table/hero', 'base', 30)
  assert.equal(effectiveThresholds(state, health, undefined, sheet).defeat, 250)
  assert.equal(effectiveThresholds(state, health, undefined, sheet, 'display').defeat, 60)
  override.scope = 'rules'
  assert.equal(effectiveThresholds(state, health, undefined, sheet).defeat, 60)
  assert.equal(effectiveThresholds({ ...state, defeatThreshold: 70 }, health, undefined, sheet, 'display').defeat, 70)
  sheet.layoutValues = []
  assert.equal(effectiveThresholds(state, health, undefined, sheet).defeat, 250)
  sheet.layoutValues = setLayoutValue([], 'custom.table/hero', 'base', 0.1)
  assert.equal(effectiveThresholds(state, health, undefined, sheet).defeat, 250)
})

test('pack modifiers honor targeting, magnitude basis, stacking and cleanup', () => {
  const custom = {
    packId: 'custom.table', contentVersion: '1.0.0', rulesRevision: pin.rulesRevision, definitionId: 'condition.boon.test',
  }
  const supported = effect('Focus', 'Boon', 2, {
    catalog: custom, startingMagnitude: 9, target: 'skill:stamina',
    automation: { target: 'skill', context: 'any', basis: 'starting', factor: 0.5, offset: 0, stacking: 'sum', cleanup: 'session' },
  })
  const effects = [supported, { ...supported, id: crypto.randomUUID() }]
  assert.equal(modifiedTotal(40, stamina, effects, key).total, 50)
  assert.equal(modifiedTotal(40, { id: 'health', universal: true }, effects, key).total, 40)
  const state = { ...emptyEntityPlay(0), effects }
  assert.equal(endScene(state, false).effects.length, 2)
  assert.equal(endSession(state, false).effects.length, 0)
})

test('authored receipt modifiers apply once and support exact pack, definition, and Static filters', () => {
  const packId = 'custom.table'
  const label = 'Incoming Bane'
  const catalog = { packId, contentVersion: '1.0.0', rulesRevision: pin.rulesRevision, definitionId: 'condition.bane.example' }
  const incoming = effect(label, 'Bane', 10, { static: true, baseline: 10, startingMagnitude: 10, catalog })
  const source = effect('Buffer', 'Boon', 3, {
    catalog: { ...catalog, definitionId: 'condition.boon.buffer' },
    automation: { target: 'all', context: 'any', basis: 'current', factor: 1, offset: 0, stacking: 'normal', cleanup: 'standard',
      incoming: { kind: 'Bane', direction: 'decrease', entry: 'static', packId, definitionId: catalog.definitionId } },
  })
  assert.equal(applyIncomingModifiers({ ...incoming, catalog: { ...catalog, packId: 'other.table' } }, [source]).current, 10)
  assert.equal(applyIncomingModifiers({ ...incoming, static: false }, [source]).current, 10)
  const applied = applyIncomingModifiers(incoming, [source])
  assert.equal(applied.current, 7)
  assert.equal(applied.startingMagnitude, 7)
  assert.equal(applied.baseline, 7)
  assert.equal(endScene({ ...emptyEntityPlay(0), effects: [source, applied] }, false).effects[0].current, 7)
  assert.equal(modifiedTotal(40, stamina, [source], key).total, 40)
})

test('Damage & Defeat · a positive threshold restores an unlocked zero-damage character only', () => {
  const zero = applyDefeatThreshold(emptyEntityPlay(5), 0)
  assert.equal(zero.defeated, true)
  assert.equal(applyDefeatThreshold(zero, 30, true).defeated, true)
  assert.equal(applyDefeatThreshold(zero, 30).defeated, false)
  assert.equal(applyDefeatThreshold(zero, 30).ap, 0)
})

test('Damage & Defeat · manual recovery respects threshold and combat locks', () => {
  assert.equal(recoveryBlock(20,20,false), 'threshold')
  assert.equal(recoveryBlock(21,20,false), 'threshold')
  assert.equal(recoveryBlock(19,20,false), null)
  assert.equal(recoveryBlock(19,null,false), null)
  assert.equal(recoveryBlock(0,20,true), 'locked')
  assert.equal(recoveryBlock(20,20,true), 'locked')
})
