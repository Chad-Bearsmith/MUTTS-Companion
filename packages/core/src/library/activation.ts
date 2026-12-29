import { editEntity, entityPlay, type EntityPlay, type PlayState } from '../domain/play.ts'
import type { CharacterSheet, IndependentSkill, Skill } from '../domain/sheet.ts'
import { requirement } from './passive-conditions.ts'
import { effectiveThresholds, isEffectActive, modifiedTotal, sheetUniversalTotal, skillBase } from './skill-totals.ts'
import { conditionCatalogKey } from './official-play.ts'
import { bareName, effectDisplayName, tagDisplayName } from '../domain/bound-name.ts'
import { boundRestriction, skillCost } from './build-cost.ts'
import { coreReference } from './official-rules.ts'
import { availableSkills } from './shared-skills.ts'
import { linked, skillCostPlan, spendPlan } from './skill-payment.ts'
import { findLinkedTag, hasTagBinding, tagVariableValue } from './reference.ts'

// Unique Tags → Activated and Restriction Tags → X Activation. A declaration
// without a Skill is a deployment, never a paid use or a trigger event.
export type ActivationChoice = { skill?: string; selected: string[]; pool: string }

export function activationGroups(sheet: CharacterSheet, play: PlayState, owner?: IndependentSkill) {
  const state = entityPlay(play, owner?.id)
  const { effects } = state
  return availableSkills(sheet.skills, owner).flatMap(skill => {
    if (skill.function !== 'Passive') return []
    const tags = linked(skill)
    if (!tags.some(t => t.id === 'unique.activated')) return []
    const boons = effects.filter(e => e.automatic && e.kind === 'Boon' && e.id.startsWith('auto:' + skill.id + '/'))
    if (!boons.length) return []
    const wrappers = tags.filter(t => t.id === 'restriction.x-activation')
    const restrictions = wrappers.flatMap(t => boundRestriction(coreReference, t.tag) ?? [])
    const invalid = restrictions.length !== wrappers.length || restrictions.some(t => {
      const def = findLinkedTag(coreReference, t)
      return !def?.id.startsWith('restriction.') || def.parameters.some(p => !hasTagBinding(tagVariableValue(t,p.name),p))
    })
    const label = wrappers.map(t => tagDisplayName(t.tag)).join(' · ')
    // Evaluate the bound prerequisites only on the enabling action. They
    // must not continuously switch an already enabled Boon on or off.
    const checks = restrictions.flatMap(t => requirement(t,state,coreReference) ?? [])
    let unmet: string | undefined
    if (checks.length) {
      const names = new Set(effects.filter(isEffectActive).flatMap(e => {
        const name = bareName(effectDisplayName(e)).toLowerCase()
        return [name, name + ' ' + e.kind.toLowerCase()]
      }))
      const base = owner ? skillBase(owner,skillCost(coreReference,owner),sheet).total : sheetUniversalTotal(sheet,'health')
      const health = modifiedTotal(base,{ id:'health', universal:true, tags:owner?.tags },effects,conditionCatalogKey)
      const threshold = effectiveThresholds(state,health,undefined,owner ? undefined : sheet).defeat
      unmet = checks.map(check => check({ names, threshold })).find(c => c.met === false)?.reason
    }
    return [{ skill, boons, restrictions, label, invalid, unmet }]
  }).sort((a,b) => Number(!!a.label) - Number(!!b.label) || a.skill.name.localeCompare(b.skill.name))
}

export type ActivationGroup = ReturnType<typeof activationGroups>[number]

export function activationCost(group: ActivationGroup, play: PlayState, owner: IndependentSkill | undefined, pool: string) {
  return skillCostPlan({ ...group.skill, tags: group.restrictions }, play, owner, 'ap', pool, true)
}

export function activate(sheet: CharacterSheet, play: PlayState, owner: IndependentSkill | undefined, choice: ActivationChoice) {
  const groups = activationGroups(sheet, play, owner).filter(g => choice.skill === undefined || g.skill.id === choice.skill)
  const deploying = choice.skill === undefined
  const boons = groups.flatMap(g => g.boons)
  const selected = new Set(choice.selected)
  if (!groups.length || !Array.isArray(choice.selected) || typeof choice.pool !== 'string' ||
    selected.size !== choice.selected.length || choice.selected.some(id => !groups.some(g =>
      !(deploying && g.label) && g.boons.some(e => e.id === id && (e.active || (!e.inactivated && e.eligibility !== 'inactive')))))) {
    throw new Error('Review the available Boons again.')
  }
  const adding = boons.some(e => selected.has(e.id) && !e.active)
  let next = play
  if (!deploying && adding) {
    const group = groups[0]
    if (group.unmet) throw new Error(group.unmet)
    if (group.invalid) throw new Error('Complete the Activation Restriction in the Skill Editor.')
    next = spendPlan(play, owner, activationCost(group, play, owner, choice.pool))
  }
  return editEntity(next, owner?.id, state => ({
    ...state, effects: state.effects.map(e => {
      if (!boons.some(b => b.id === e.id)) return e
      const active = selected.has(e.id)
      return { ...e, active, ...(active && e.eligibility === 'table' && { conditionConfirmed: true as const }) }
    }),
  }))
}

// Cleanup must not restore a frozen Magnitude, even when BP changes during improvement.
export function frozenBoons(skills: readonly Skill[], state: EntityPlay) {
  const activated = skills.filter(s => s.function === 'Passive' && linked(s).some(t => t.id === 'unique.activated'))
  return new Set(state.effects.filter(e => !e.active && e.automatic && e.kind === 'Boon' &&
    activated.some(s => e.id.startsWith('auto:' + s.id + '/'))).map(e => e.id))
}

// SRD · X Activation. Apply after ordinary reset so active sources refresh
// normally while already frozen sources retain their current Magnitude.
export function deactivateRestricted(skills: readonly Skill[], state: EntityPlay): EntityPlay {
  const prefixes = skills.filter(s => s.function === 'Passive' &&
    linked(s).some(t => t.id === 'restriction.x-activation')).map(s => 'auto:' + s.id + '/')
  if (!prefixes.length) return state
  return {...state, effects: state.effects.map(e => {
    if (!e.automatic || e.kind !== 'Boon' || !prefixes.some(p => e.id.startsWith(p))) return e
    const off = {...e, active:false}
    delete off.conditionConfirmed
    return off
  })}
}
