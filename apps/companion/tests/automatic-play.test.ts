import assert from 'node:assert/strict'
import { conditions as catalog, manifest, tagFiles } from '@mutts/data'
import { test } from 'node:test'
import { createBackup, parseBackup } from '@mutts/core/domain/backup'
import { boundName, effectDisplayName } from '@mutts/core/domain/bound-name'
import { emptyPlay, endScene, endSession, entityPlay } from '@mutts/core/domain/play'
import { emptyIndependentBuild, emptySheet, packLockKey } from '@mutts/core/domain/sheet'
import type { ManualTag, Skill } from '@mutts/core/domain/sheet'
import { permanentSources, syncAutomaticPlay } from '@mutts/core/library/automatic-play'
import { loadConditionReference } from '@mutts/core/library/condition-reference'
import { loadReferencePack, tagSnapshot } from '@mutts/core/library/reference'
import { modifiedTotal } from '@mutts/core/library/skill-totals'

const pack = loadReferencePack(manifest, tagFiles)
const conditions = loadConditionReference(catalog)
const pin = { packId: conditions.id, contentVersion: conditions.contentVersion, rulesRevision: conditions.rulesRevision }
const key = packLockKey(pin)

function tag(id: string, bindings: Record<string, string> = {}): ManualTag {
  const definition = pack.tags.find((tag) => tag.id === id)
  assert.ok(definition && definition.category !== 'Function')
  return {
    id: crypto.randomUUID(), label: definition.label, category: definition.category,
    variables: definition.parameters.map(({ name }) => ({ name, value: bindings[name] ?? '' })),
    reference: { packId: manifest.id, contentVersion: manifest.contentVersion, rulesRevision: manifest.rulesRevision,
      definitionId: id, snapshot: tagSnapshot(definition, 'MUTTS rules') },
  }
}

function action(name: string, tags: ManualTag[]): Skill {
  return { id: crypto.randomUUID(), name, function: 'Action', description: '', buildPoints: 50, total: null, tags }
}

test('variable names replace whole placeholders and compute the printed wound percentage', () => {
  assert.equal(boundName('Delayed N X', [{ name: 'N', value: '2' }, { name: 'X', value: '[Boost Y]' }, { name: 'Y', value: 'Stamina' }]), 'Delayed 2 Boost Y')
  assert.equal(boundName('Over (N×10)% Wounded', [{ name: 'N', value: '7' }]), 'Over 70% Wounded')
})

test('R13 counters start at N, preserve progress on edits and backup, and only Charges refill after a scene', () => {
  const sheet = emptySheet()
  const charges = tag('restriction.charges', { N: '5' })
  const uses = tag('reward.uses', { N: '3' })
  const skill = action('Strike', [charges, uses, tag('restriction.charges', { N: '11' })])
  sheet.skills.push(skill)
  const play = syncAutomaticPlay(emptyPlay(), sheet, pack, [], conditions)
  assert.deepEqual(play.root.trackers.map(({ name, count, resetTo }) => [name, count, resetTo]), [
    ['5 Charges', 5, 5], ['3 Uses', 3, 3],
  ])
  play.root.trackers[0].count = 4
  play.root.trackers[1].count = 1
  charges.variables[0].value = '2'
  const adjusted = syncAutomaticPlay(play, sheet, pack, [], conditions)
  assert.deepEqual(adjusted.root.trackers.map(({ count }) => count), [2, 1])
  adjusted.root.trackers[0].count = 0
  assert.deepEqual(endSession(adjusted.root, false).trackers.map(({ count }) => count), [2, 1])

  const saved = createBackup([{
    id: crypto.randomUUID(), name: 'Tester', revision: 1, createdAt: '2026-11-27T01:00:00.000Z',
    updatedAt: '2026-11-27T01:00:00.000Z', sheet, play: adjusted,
  }])
  assert.deepEqual(parseBackup(JSON.stringify(saved)).characters[0].play, adjusted)
})

test('Passive and Flaw sources supply distinct Static Magnitudes and identify all Skills bearing the specified Tag', () => {
  const sheet = emptySheet()
  const attack = tag('effect.attack')
  const first = action('Strike', [attack])
  const second = action('Lunge', [tag('effect.attack')])
  const third = action('Stride', [tag('effect.move')])
  const passive: Skill = {
    id: crypto.randomUUID(), name: 'Combat training', description: '', function: 'Passive', buildPoints: 45,
    magnitude: null, remainder: null, tags: [tag('boon.boost-x-universal-or-category', { X: 'Attack' })],
  }
  const familiar = { id: crypto.randomUUID(), name: 'Familiar', function: 'Independent', description: '',
    total: 30, buildPoints: 80, tags: [], entity: emptyIndependentBuild() } satisfies Skill
  sheet.skills.push(first, second, third, passive, familiar)
  sheet.flaws.push({ id: crypto.randomUUID(), name: 'Sluggish', description: '', flawPoints: null, magnitude: 4,
    tags: [tag('flaw.inherited')], bane: tag('flaw-bane.hinder-initiative') })
  const play = syncAutomaticPlay(emptyPlay(), sheet, pack, [], conditions)
  const [boon, bane] = play.root.effects
  assert.deepEqual([effectDisplayName(boon), boon.source, boon.current, boon.active], ['Boost Attack', 'Combat training', 5, true])
  assert.deepEqual([bane.source, bane.kind, bane.current], ['Sluggish', 'Bane', 4])
  assert.deepEqual(entityPlay(play, familiar.id).effects.map(({ source }) => source), ['Sluggish'])
  for (const skill of [first, second]) assert.equal(modifiedTotal(20, skill, play.root.effects, key).total, 25)
  assert.equal(modifiedTotal(20, third, play.root.effects, key).total, 20)
  boon.current = 2
  boon.active = false
  passive.name = 'Renamed training'
  const synced = syncAutomaticPlay(play, sheet, pack, [], conditions)
  assert.deepEqual(synced.root.effects.map(({ source, current, active }) => [source, current, active]),
    [['Renamed training', 2, false], ['Sluggish', 4, true]])
  assert.equal(endScene(synced.root, false).effects[0].current, 5)
})

test('Permanent protects only the Static source supplied by that Passive or Flaw', () => {
  const sheet = emptySheet()
  const boon = tag('boon.boost')
  const bane = tag('flaw-bane.misfortune-x', { X: 'Health' })
  sheet.skills.push({ id: 'ward', name: 'Ward', function: 'Passive', buildPoints: null, magnitude: 2,
    remainder: null, description: '', tags: [boon, tag('unique.permanent')] })
  const flaw = { id: 'hindrance', name: 'Hindrance', flawPoints: null, magnitude: 2,
    description: '', tags: [tag('flaw.permanent')], bane }
  const independent: Skill = { id: 'ally', name: 'Ally', description: '', tags: [], function: 'Independent', total: null, buildPoints: 10, entity: { ...emptyIndependentBuild(), flaws: [flaw] } }
  sheet.skills.push(independent)
  assert.deepEqual([...permanentSources(sheet, pack)], [`auto:ward/${boon.id}`])
  assert.deepEqual([...permanentSources(sheet, pack, independent)], [`auto:ward/${boon.id}`, `auto:hindrance/${bane.id}`])
})
