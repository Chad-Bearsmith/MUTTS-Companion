// A disposable review character. All calculated values come from the shipped packages.
import { catalog, reference } from '../../apps/foundry/src/exchange.ts'
import { emptySheet, packLockKey } from '@mutts/core/domain/sheet'
import { emptyPlay, applyDefeatThreshold } from '@mutts/core/domain/play'
import { automaticCounters } from '@mutts/core/library/skill-trackers'
import { skillCost } from '@mutts/core/library/build-cost'
import { skillBase, modifiedTotal, sheetUniversalTotal, effectiveThresholds } from '@mutts/core/library/skill-totals'
import { tagSnapshot } from '@mutts/core/library/reference'

function pin(pack) {
  return { packId: pack.id, contentVersion: pack.contentVersion, rulesRevision: pack.rulesRevision }
}
function skill(id, name, fn, bp, description, tags) {
  return { id, name, function: fn, buildPoints: bp, description,
    ...(fn === 'Passive' ? { magnitude: null, remainder: null } : { total: null }),
    tags: tags.map((key, index) => {
      const def = reference.tags.find(tag => tag.id === key)
      return { id: id + '-tag-' + index, label: def.label, category: def.category, variables: [],
        reference: { ...pin(reference.manifest), definitionId: key, snapshot: tagSnapshot(def, reference.manifest.source.attribution) } }
    }) }
}
function condition(id, key, source, current, baseline) {
  const def = catalog.conditions.find(entry => entry.id === key)
  return { id, name: def.label, kind: def.kind, source, active: true, static: baseline !== null, baseline, current,
    catalog: { ...pin(catalog), definitionId: key } }
}
export const sheet = emptySheet()
sheet.health.buildPoints = 60
sheet.stamina.buildPoints = 40
sheet.creationPackage = 'Flexible Basic Package'
sheet.description = 'Mara maps the crossings between settlements. She carries a survey line, a pocket notebook, and a spare pencil for whoever joins her.'
const partner = skill('partner', 'Field partner', 'Independent', 75, 'A second pair of eyes on the route.', [])
partner.entity = { skills: [skill('signs', 'Trail signs', 'Expertise', 50, 'Read trail markings.', ['expertise.limited'])], flaws: [], flawAllowance: null }
sheet.skills = [
  skill('traverse', 'Traverse', 'Action', 85, 'Use a survey line to guide someone across difficult ground.', ['effect.move', 'range.same-zone']),
  skill('aid', 'First aid', 'Action', 70, 'Use a field dressing to help someone recover.', ['effect.recover', 'range.same-zone', 'restriction.charges']),
  skill('cover', 'Take cover', 'Reaction', 90, 'Respond to an attack by taking cover.', ['trigger.on-attack', 'opposition.defend', 'range.self-only']),
  skill('ready', 'Early start', 'Passive', 30, 'A practiced routine helps Mara act quickly.', ['boon.boost-initiative']),
  partner,
  skill('map', 'Cartography', 'Expertise', 85, 'Draw and interpret field maps.', ['expertise.limited']),
  skill('knots', 'Survey knots', 'Expertise', 60, 'Tie and inspect knots used in field surveys.', ['expertise.specific']),
]
const bane = reference.tags.find(t => t.id === 'flaw-bane.amplify-fatigue')
sheet.flaws.push({
  id: 'overextended', name: 'Overextended', description: 'Long days in the field take their toll.',
  flawPoints: 50, magnitude: null, tags: [], bane: {
    id: 'overextended-bane', label: bane.label, category: bane.category, variables: [],
    reference: { ...pin(reference.manifest), definitionId: bane.id, snapshot: tagSnapshot(bane, reference.manifest.source.attribution) },
  },
})
partner.entity.skills.push(skill('relay', 'Guide the crossing', 'Action', 65, 'Lead someone across the crossing.', ['effect.move','range.same-zone']))
const partnerFlaw = structuredClone(sheet.flaws[0])
Object.assign(partnerFlaw, { id: 'partner-strain', name: 'Overworked', description: 'Crossing after crossing wears the partner down.' })
partnerFlaw.bane.id = 'partner-strain-bane'
partner.entity.flaws.push(partnerFlaw)
const charges = sheet.skills.find(s => s.id === 'aid').tags.find(t => t.reference.definitionId === 'restriction.charges')
charges.variables = [{ name: 'N', value: '3' }]
charges.creditConfirmed = true
export const play = emptyPlay()
play.root.trackers = automaticCounters(sheet.skills, [], reference)
play.root.damage = 24
play.root.ap = 3
play.wealth = 100
play.notes = 'Return to the crossing before dusk.'
play.root.effects = [
  condition('march', 'condition.bane.fatigue', 'Long march', 3, null),
  condition('pack', 'condition.bane.fatigue', 'Heavy pack', 2, 4),
  condition('dawn', 'condition.boon.boost-initiative', 'Early start', 3, 3),
]
play.independent = [{ id: partner.id, state: { ...emptyPlay().root, ap: null, damage: 4, effects: [condition('river','condition.bane.fatigue','River crossing',1,null)] } }]
play.root.improvement = [{ skillId: 'traverse', name: 'Traverse', status: 'pending' }]
export function readTotal(entry, context = 'ordinary', scope = play.root, buildSheet = sheet) {
  const independent = entry.function === 'Independent'
  if (independent) scope = play.independent.find(session => session.id === entry.id).state
  const base = entry.universal ? sheetUniversalTotal(buildSheet, entry.id) : skillBase(entry, skillCost(reference, entry), sheet)
  if (entry.function === 'Passive') return { base: base.magnitude, total: base.magnitude, modifiers: [] }
  const value = entry.universal ? base : base.total
  return { base: value, ...modifiedTotal(value, independent ? { ...entry, id: 'health', universal: true } : entry,
    scope.effects, packLockKey(pin(catalog)), context) }
}
export const universals = ['health', 'stamina'].map(id => ({ id, universal: true, name: id[0].toUpperCase() + id.slice(1) }))
export function limits(owner) {
  if (owner) return effectiveThresholds(play.independent.find(s => s.id === owner.id).state, readTotal(owner))
  return effectiveThresholds(play.root, ...universals.map(entry => readTotal(entry)), sheet)
}
export function changeResource(key, delta, owner) {
  const state = owner ? play.independent.find(s => s.id === owner.id).state : play.root
  if (state[key] === null) return
  Object.assign(state, applyDefeatThreshold({ ...state, [key]: Math.max(0, state[key] + delta) }, limits(owner).defeat))
}
