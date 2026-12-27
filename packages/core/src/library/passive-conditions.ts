import { adjustedZoneEffects } from './environmental-magnitude.ts'
import { bareName, effectDisplayName, tagDisplayName } from '@mutts/core/domain/bound-name'
import type { Effect, EntityPlay } from '@mutts/core/domain/play'
import type { Flaw, ManualTag, Skill } from '@mutts/core/domain/sheet'
import { findLinkedTag, hasTagBinding, tagVariableValue } from '@mutts/core/library/reference'
import type { ReferencePack } from '@mutts/core/library/reference'
import { isEffectActive } from '@mutts/core/library/skill-totals'

type Check = { met: boolean | null; reason: string }
type Facts = { names: Set<string>; threshold: number | null }
type Requirement = (facts: Facts) => Check

// Skill and Flaw Restriction Tags. Only a pinned definition can supply a rule.
export function requirement(tag: ManualTag, state: EntityPlay, pack: ReferencePack): Requirement | undefined {
  const definition = findLinkedTag(pack, tag)
  if (!definition || !['Flaw', 'Restriction'].includes(definition.category)) return
  const id = definition.id.split('.')[1]
  const label = tagDisplayName(tag)
  switch (id) {
    case 'if-wounded': return () => ({ met: state.damage > 0, reason: 'Requires Damage above 0' })
    case 'if-not-wounded': return () => ({ met: state.damage === 0, reason: 'Requires 0 Damage' })
    case 'if-defeated': return () => ({ met: state.defeated, reason: 'Requires Defeated' })
    case 'if-not-defeated': return () => ({ met: !state.defeated, reason: 'Requires not Defeated' })
    case 'if-x':
    case 'if-not-x': {
      const name = bareName(tagVariableValue(tag, 'X'))
      if (!name) return () => ({ met: null, reason: 'Missing Bane or Boon name' })
      const required = id === 'if-x'
      return ({ names }) => ({ met: names.has(name.toLowerCase()) === required,
        reason: required ? 'Requires ' + name : 'Requires absence of ' + name })
    }
    case 'over-n-10-wounded':
    case 'under-n-10-wounded': {
      const value = tagVariableValue(tag, 'N')
      const parameter = definition.parameters.find(({ name }) => name === 'N')
      if (!parameter || !hasTagBinding(value, parameter)) return () => ({ met: null, reason: 'Missing wound percentage' })
      const n = BigInt(value)
      const over = id === 'over-n-10-wounded'
      return ({ threshold }) => {
        if (threshold === null) return { met: null, reason: 'Missing Defeat Threshold' }
        const damage = BigInt(state.damage) * 10n
        const boundary = BigInt(threshold) * n
        return { met: over ? damage >= boundary : damage <= boundary,
          reason: 'Damage ' + (over ? '≥ ' : '≤ ') + (n * 10n) + '% of ' + threshold }
      }
    }
    default:
      if (id.startsWith('if-')) return () => ({ met: null, reason: label })
  }
}

function activeNames(effects: Effect[]) {
  const names = new Set<string>()
  for (const effect of effects.filter(isEffectActive)) {
    const name = bareName(effectDisplayName(effect)).toLowerCase()
    names.add(name)
    names.add(name + ' ' + effect.kind.toLowerCase())
  }
  return names
}

// Reaction Skills · evaluate the responder's own restrictions, separately
// from conditions on the source, recipients and outcome of the trigger.
export function responderEligible(skill: Skill, state: EntityPlay, pack: ReferencePack, threshold: () => number | null) {
  const checks = skill.tags.flatMap(tag => requirement(tag, state, pack) ?? [])
  if (!checks.length) return true
  const facts = { names: activeNames(state.effects), threshold: threshold() }
  return checks.every(check => check(facts).met !== false)
}

function withEligibility(effect: Effect, eligibility: Effect['eligibility'], confirmed: boolean): Effect {
  const next = { ...effect }
  if (eligibility) next.eligibility = eligibility
  else delete next.eligibility
  if (eligibility === 'table' && confirmed) next.conditionConfirmed = true
  else delete next.conditionConfirmed
  return next
}

export function resolvePassiveConditions(state: EntityPlay, owners: readonly (Skill | Flaw)[], previous: ReadonlyMap<string, Effect>, pack: ReferencePack,
  thresholdFor: (effects: Effect[]) => number | null, summaries?: Map<string, string>): EntityPlay {
  const effectsById = new Map(state.effects.filter(effect => effect.automatic).map(effect => [effect.id, effect]))
  const groups = owners.flatMap(owner => {
    const checks = owner.tags.flatMap(tag => requirement(tag, state, pack) ?? [])
    if (!checks.length) return []
    const tags = 'bane' in owner ? (owner.bane ? [owner.bane] : []) : owner.tags.filter(tag => tag.category === 'Boon')
    const sources = tags.flatMap(tag => effectsById.get('auto:' + owner.id + '/' + tag.id) ?? [])
    const confirmed = sources.some(effect => previous.get(effect.id)?.conditionConfirmed)
    return [{ id: owner.id, checks, sources, confirmed }]
  })
  if (!groups.length) return { ...state, effects: adjustedZoneEffects(state.effects) }
  const sourceGroup = new Map(groups.flatMap((group, i) => group.sources.map(source => [source.id, i] as const)))
  let statuses: Effect['eligibility'][] = groups.map(() => 'inactive')
  const circular = new Set<number>()
  function apply(values = statuses) {
    return adjustedZoneEffects(state.effects.map(effect => {
      const index = sourceGroup.get(effect.id)
      return index === undefined ? effect : withEligibility(effect, values[index], groups[index].confirmed)
    }))
  }

  function factsFor(effects: Effect[]): Facts {
    const names = activeNames(effects)
    return { names, threshold: thresholdFor(effects) }
  }

  function evaluate(index: number, facts: Facts) {
    if (circular.has(index)) return { met: false, reason: 'Circular condition' }
    const evaluated = groups[index].checks.map(check => check(facts))
    return evaluated.find(check => check.met === false) ?? evaluated.find(check => check.met === null) ?? evaluated[0]
  }

  // Start gated sources off so an effect cannot sustain its own prerequisite
  // after the external source disappears. An acyclic chain settles in at most
  // one pass per owner. R18 rules out a Flaw that flips its own wound threshold.
  let passes = 0
  for (;;) {
    const effects = apply()
    const facts = factsFor(effects)
    const results = groups.map((_, i) => evaluate(i, facts))
    const next = results.map(({ met }) => met === null ? 'table' as const : met ? undefined : 'inactive' as const)
    const changed = next.flatMap((status, i) => status !== statuses[i] ? [i] : [])
    if (!changed.length) {
      if (summaries) for (const [i, group] of groups.entries()) {
        let status = 'Active'
        if (statuses[i] === 'inactive') status = 'Inactive'
        else if (statuses[i] === 'table') status = group.confirmed ? 'Table confirmed' : 'Table confirmation needed'
        else if (group.sources.length && !group.sources.some(effect => effect.active && effect.current > 0)) {
          status = 'Conditions met · Effects inactive'
        }
        summaries.set(group.id, status + ' · ' + results[i].reason)
      }
      return { ...state, effects }
    }
    if (++passes > groups.length + 1) {
      const selfDependent = changed.filter(i => {
        const toggled = [...statuses]
        toggled[i] = next[i]
        return evaluate(i, factsFor(apply(toggled))).met !== results[i].met
      })
      for (const index of selfDependent.length ? selfDependent : changed) circular.add(index)
      passes = 0
    }
    statuses = next
  }
}
