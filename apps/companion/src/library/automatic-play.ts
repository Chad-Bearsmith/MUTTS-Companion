import { bareName, tagDisplayName } from '@mutts/core/domain/bound-name'
import { entityPlay } from '@mutts/core/domain/play'
import type { Effect, EntityPlay, PlayState, SkillTracker } from '@mutts/core/domain/play'
import { skillFunctions } from '@mutts/core/domain/sheet'
import type { CharacterSheet, Flaw, IndependentSkill, ManualTag, Skill, TagCategory } from '@mutts/core/domain/sheet'
import { flawCost, skillCost } from '@mutts/core/library/build-cost'
import type { ConditionDefinition } from '@mutts/core/library/condition-reference'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { findLinkedTag, tagVariableValue } from '@mutts/core/library/reference'
import type { ReferencePack } from '@mutts/core/library/reference'
import { effectTagTarget, sheetFlawMagnitude, skillBase } from '@mutts/core/library/skill-totals'

interface SkillTarget {
  id: string
  label: string
  baseLabel?: string
  detail: 'Skill' | 'Function' | 'Tag'
  category?: TagCategory
  affected: string[]
}

export function conditionTargetKind(id?: string) {
  if (id === 'condition.bane.disable-x') return 'skill'
  if (id === 'condition.bane.hinder-x' || id === 'condition.boon.boost-x' ||
      id === 'condition.bane.misfortune-x' || id === 'condition.boon.fortune-x') return 'skill-or-tag'
}

export function skillTargets(skills: readonly Skill[], independent?: IndependentSkill): SkillTarget[] {
  const targets: SkillTarget[] = [{ id: 'skill:health', label: 'Health', detail: 'Skill', affected: ['Health'] }]
  if (!independent) targets.push({ id: 'skill:stamina', label: 'Stamina', detail: 'Skill', affected: ['Stamina'] })
  for (const label of skillFunctions) {
    if (label !== 'Independent' && label !== 'Passive') targets.push({ id: `function:${label}`, label, detail: 'Function',
      affected: skills.filter((skill) => skill.function === label).map(({ name }) => name) })
  }
  const tags = new Map<string, SkillTarget>()
  for (const skill of skills) {
    if (skill.function === 'Passive' || skill.function === 'Independent') continue
    targets.push({ id: `skill:${skill.id}`, label: skill.name, detail: 'Skill', affected: [skill.name] })
    for (const tag of skill.tags) {
      const id = effectTagTarget(tag)
      const known = tags.get(id)
      if (known && !known.affected.includes(skill.name)) known.affected.push(skill.name)
      if (!known) tags.set(id, { id, label: bareName(tagDisplayName(tag)), baseLabel: bareName(tag.label), detail: 'Tag', category: tag.category ?? undefined, affected: [skill.name] })
    }
  }
  return [...targets, ...tags.values()]
}

export function resolveSkillTarget(binding: string, targets: readonly SkillTarget[], definitionId?: string) {
  const name = bareName(binding).toLowerCase()
  const matches = targets.filter(({ id, label, detail, category }) => {
    if (label.toLowerCase() !== name) return false
    if (definitionId?.endsWith('-x-function')) return detail === 'Function'
    if (definitionId?.endsWith('-x-universal-or-category')) {
      return id === 'skill:health' || id === 'skill:stamina' || ['Trigger', 'Opposition', 'Effect', 'Expertise'].includes(category ?? '')
    }
    if (definitionId?.endsWith('-x-damage-bane-boon')) return ['Damage', 'Bane', 'Boon'].includes(category ?? '')
    if (definitionId === 'flaw-bane.hinder-x' || definitionId === 'flaw-bane.misfortune-x') return detail === 'Skill'
    if (definitionId === 'flaw-bane.disable-x') return detail === 'Skill' && id !== 'skill:health' && id !== 'skill:stamina'
    return true
  })
  return matches.length === 1 ? matches[0].id : undefined
}

type Conditions = {
  id: string
  contentVersion: string
  rulesRevision: string
  conditions: readonly ConditionDefinition[]
}

function coreId(pack: ReferencePack, tag: ManualTag) {
  return findLinkedTag(pack, tag)?.id
}

// Independent Tags → Autonomous N. This identifies the separate pool; AP gained remains table-entered.
export function hasAutonomousTag(pack: ReferencePack, skill: IndependentSkill) {
  return skill.tags.some((tag) => coreId(pack, tag) === 'independent.autonomous-n')
}

// Restriction Tags → N Charges; Wealth & Rewards → N Uses; designer decision R13.
export function automaticCounters(skills: readonly Skill[], trackers: readonly SkillTracker[], pack: ReferencePack) {
  const prior = new Map(trackers.filter(({ automatic }) => automatic).map((tracker) => [tracker.id, tracker]))
  const counters = trackers.filter(({ automatic }) => !automatic)
  for (const skill of skills) {
    for (const tag of skill.tags) {
      const definition = coreId(pack, tag)
      if (definition !== 'restriction.charges' && definition !== 'reward.uses') continue
      const binding = tagVariableValue(tag, 'N')
      const n = Number(binding)
      if (!/^\+?\d+$/.test(binding) || n < 1 || n > 10) continue
      const id = `auto:${skill.id}/${tag.id}`
      counters.push({
        id, name: tagDisplayName(tag), skillId: skill.id, skillName: skill.name, automatic: true, resetTo: n,
        count: Math.min(prior.get(id)?.count ?? n, n), scope: definition === 'restriction.charges' ? 'Combat or scene' : 'Persistent',
      })
    }
  }
  return counters
}

function sourceCondition(tag: ManualTag, kind: Effect['kind'], pack: ReferencePack, catalog: Conditions) {
  const id = coreId(pack, tag)
  if (!id) return { name: tagDisplayName(tag) }
  const prefix = `condition.${kind.toLowerCase()}.`
  const suffix = id.split('.')[1]
  const normalized = suffix.replace(/-x-(function|universal-or-category|damage-bane-boon)$/, '-x')
  const options = catalog.conditions.filter((condition) => condition.kind === kind)
  const x = bareName(tagVariableValue(tag, 'X'))
  if (suffix === 'z-bane' || suffix === 'z-boon') return { name: bareName(tagVariableValue(tag, 'Z')) || tagDisplayName(tag) }
  if (suffix === 'delayed-n-x') return { name: tagDisplayName(tag) }
  if (suffix === 'cumulative-x') {
    const fixed = options.find(({ label }) => label.toLowerCase() === x.toLowerCase())
    if (fixed) return { name: fixed.label, definition: fixed }
    for (const item of options) {
      if (!item.label.endsWith(' X')) continue
      const start = item.label.slice(0, -1)
      if (x.toLowerCase().startsWith(start.toLowerCase()) && x.length > start.length) {
        return { name: item.label, definition: item, variable: x.slice(start.length) }
      }
    }
    return { name: x || tagDisplayName(tag) }
  }
  const definition = options.find(({ id }) => id === prefix + normalized)
  return definition ? { name: definition.label, definition, variable: x } : { name: tagDisplayName(tag) }
}

function staticEligibility(state: EntityPlay, ids: Set<string>): Effect['eligibility'] {
  const conditions = [
    ['if-defeated', state.defeated], ['if-not-defeated', !state.defeated],
    ['if-wounded', state.damage > 0], ['if-not-wounded', state.damage === 0],
  ] as const
  if (conditions.some(([name, matches]) => !matches && (ids.has(`restriction.${name}`) || ids.has(`flaw.${name}`)))) return 'inactive'
  if (['restriction.if-x', 'flaw.if-x', 'flaw.if-not-x', 'restriction.over-n-10-wounded', 'restriction.under-n-10-wounded',
    'flaw.over-n-10-wounded', 'flaw.under-n-10-wounded'].some((id) => ids.has(id))) return 'table'
}

interface StaticSource {
  owner: Skill | Flaw
  tag: ManualTag
  kind: Effect['kind']
  baseline: number
}

// Passive Skills, Flaw Rules, Shared, Inherited, No Reset and R15.
export function syncAutomaticPlay(play: PlayState, sheet: CharacterSheet, pack: ReferencePack, installed: readonly ContentPack[], catalog: Conditions): PlayState {
  const pin = { packId: catalog.id, contentVersion: catalog.contentVersion, rulesRevision: catalog.rulesRevision }
  const hasTag = (owner: Skill | Flaw, id: string) => owner.tags.some((tag) => coreId(pack, tag) === id)
  const shared = sheet.skills.filter((skill) => skill.function === 'Passive' &&
    (hasTag(skill, 'unique.shared') || hasTag(skill, 'unique.shared-only')))
  const inherited = sheet.flaws.filter((flaw) => hasTag(flaw, 'flaw.inherited') || hasTag(flaw, 'flaw.inherited-only'))

  function sync(state: EntityPlay, skills: readonly Skill[], flaws: readonly Flaw[], owner?: IndependentSkill) {
    const sources: StaticSource[] = []
    const passiveSkills = owner ? [...skills, ...shared] : skills.filter((skill) => !hasTag(skill, 'unique.shared-only'))
    for (const skill of passiveSkills) {
      if (skill.function !== 'Passive') continue
      const baseline = skillBase(skill, skillCost(pack, skill, installed), sheet).magnitude
      if (baseline === null) continue
      for (const tag of skill.tags) {
        if (tag.category === 'Boon') sources.push({ owner: skill, tag, kind: 'Boon', baseline })
      }
    }
    const appliedFlaws = owner ? [...flaws, ...inherited] : flaws.filter((flaw) => !hasTag(flaw, 'flaw.inherited-only'))
    for (const flaw of appliedFlaws) {
      if (!flaw.bane) continue
      const baseline = sheetFlawMagnitude(flaw, flawCost(pack, flaw, installed), sheet)
      if (baseline !== null) sources.push({ owner: flaw, tag: flaw.bane, kind: 'Bane', baseline })
    }

    const targets = skillTargets(skills, owner)
    const previous = new Map(state.effects.filter(({ automatic }) => automatic).map((effect) => [effect.id, effect]))
    const effects = state.effects.filter(({ automatic }) => !automatic).map((effect) => {
      const id = effect.catalog?.definitionId
      if (!conditionTargetKind(id)) return effect
      const label = targets.find(({ id }) => id === effect.target)?.label
      return label ? { ...effect, variable: label } : effect
    })
    for (const { owner, tag, kind, baseline } of sources) {
      const id = `auto:${owner.id}/${tag.id}`
      const old = previous.get(id)
      const { name, definition, variable } = sourceCondition(tag, kind, pack, catalog)
      const ids = new Set(owner.tags.flatMap((tag) => coreId(pack, tag) ?? []))
      const eligibility = staticEligibility(state, ids)
      const target = variable && conditionTargetKind(definition?.id)
        ? resolveSkillTarget(variable, targets, coreId(pack, tag)) : undefined
      const staysSpent = old?.noReset && old.current === 0
      effects.push({
        id, automatic: true, name, source: owner.name, kind, baseline, static: true,
        current: !old || (old.current === old.baseline && !staysSpent) ? baseline : old.current,
        active: old?.active ?? true,
        ...(definition && { catalog: { ...pin, definitionId: definition.id } }),
        ...(variable && { variable }), ...(target && { target }), ...(eligibility && { eligibility }),
        ...(eligibility === 'table' && old?.conditionConfirmed && { conditionConfirmed: true }),
        ...(old?.keepAfterScene && { keepAfterScene: true }),
        ...(ids.has('reward-restriction.no-reset') && { noReset: true }),
        ...(kind === 'Boon' && (ids.has('unique.stackable') || coreId(pack, tag) === 'boon.cumulative-x') && { stackable: true }),
      })
    }
    return { ...state, effects, trackers: automaticCounters(skills, state.trackers, pack) }
  }

  const independent = sheet.skills.flatMap((owner) => {
    if (owner.function !== 'Independent') return []
    const state = sync(entityPlay(play, owner.id), owner.entity?.skills ?? [], owner.entity?.flaws ?? [], owner)
    const exists = play.independent.some(({ id }) => id === owner.id)
    return exists || state.effects.length || state.trackers.length ? [{ id: owner.id, state }] : []
  })
  return { ...play, root: sync(play.root, sheet.skills, sheet.flaws), independent }
}
