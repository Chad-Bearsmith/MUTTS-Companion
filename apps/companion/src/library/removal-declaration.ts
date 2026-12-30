import {declareCompulsion} from '@mutts/core/library/compulsion'
import { linkKinds } from '@mutts/core/library/reactions'
import {availableTarget} from './combat-targets.ts'
import { emptyPlay, entityPlay, type PaidSkillUse } from '@mutts/core/domain/play'
import type { Skill } from '@mutts/core/domain/sheet'
import type { Character } from '@mutts/core/domain/character'
import { permanentSources } from '@mutts/core/library/automatic-play'
import { findLinkedTag, tagVariableValue } from '@mutts/core/library/reference'
import { declaredGroups, selectionMode, type SelectionMode } from '@mutts/core/library/removal-selection'
import { modifiedTotal } from '@mutts/core/library/skill-totals'
import type { Effect } from '@mutts/core/domain/play'
import { conditionKey } from './condition-groups.ts'
import { conditionCatalogKey, coreReference, resolveCorePlay } from './core.ts'
import { removableGroups, removalReceipt, removalRule } from './removal.ts'
import type { EnvironmentalZone } from './environment.ts'

export type Removal = NonNullable<PaidSkillUse['removal']>
export type Picks = { target: string; group: string }[]
export type Timing = { when: string; deferred: boolean }
export function removalSettings(skill: Skill) {
  const ids = skill.tags.map((t) => findLinkedTag(coreReference, t)?.id)
  const delayed = skill.tags[ids.indexOf('restriction.delayed-n')]
  return {
    mode: selectionMode(ids.includes('restriction.automatic'), ids.includes('unique.multiremoval')),
    flexible: ids.includes('unique.delay'),
    mandatory: delayed ? 'Start of your turn after ' + tagVariableValue(delayed, 'N') + ' turn(s)' : '',
  }
}

export function removalTarget(key: string, rule: Removal, actors: Character[], zones: EnvironmentalZone[]) {
  const zone = zones.find((z) => z.id === key && z.active && z.interactible)
  const [id, owner, ...extra] = key.split('/')
  const actor = actors.find((a) => a.id === id)
  const sub = actor?.sheet?.skills.find((s) => s.id === owner)
  if (!zone && (!actor?.sheet || !availableTarget(actor,owner) || extra.length || (key !== id && sub?.function !== 'Independent'))) return
  const independent = sub?.function === 'Independent' ? sub : undefined
  const effects =
    zone?.effects ?? entityPlay(resolveCorePlay(actor!.play ?? emptyPlay(), actor!.sheet!), owner).effects
  const protectedIds = zone ? new Set<string>() : permanentSources(actor!.sheet!, coreReference, independent)
  const name = zone?.name ?? actor!.name + (independent ? ' · ' + independent.name : '')
  const groups = removableGroups(effects, rule, protectedIds).sort((a, b) => a.name.localeCompare(b.name))
  return { name, groups, effects, protectedIds, zone, actor, owner }
}

function selections(
  rule: Removal,
  mode: SelectionMode,
  picks: Picks,
  actors: Character[],
  zones: EnvironmentalZone[],
) {
  if (
    !Array.isArray(picks) ||
    picks.some((p) => !rule.targets.includes(p?.target) || typeof p.group !== 'string')
  )
    throw new Error('Choose a declared target.')
  return rule.targets.flatMap((target) => {
    const row = removalTarget(target, rule, actors, zones)
    if (!row) throw new Error('Review the available targets.')
    const eligible = row.groups.map((g) => g.key)
    const selected = picks.filter((p) => p.target === target).map((p) => p.group)
    return declaredGroups(mode, eligible, selected).map((group) => ({
      target,
      group,
      name: row.groups.find((g) => g.key === group)!.name,
    }))
  })
}

export function declareRemoval(
  skill: Skill,
  targets: string[],
  picks: Picks,
  timing: Timing | undefined,
  limit: number,
  actors: Character[],
  zones: EnvironmentalZone[],
) {
  const rule = removalRule(skill, targets)
  if (!rule) return
  const { mode, mandatory, flexible } = removalSettings(skill)
  if (mandatory || timing) {
    if (
      (!mandatory && !flexible) ||
      typeof timing?.deferred !== 'boolean' ||
      typeof timing.when !== 'string' ||
      !timing.when.trim() ||
      (timing.deferred && targets.length)
    )
      throw new Error('Declare the delay and selection timing.')
    rule.delay = {
      when: mandatory || 'Indefinitely',
      deferred: timing.deferred,
      mode,
      limit: Math.min(limit, Number.MAX_SAFE_INTEGER),
    }
  }
  rule.pending = selections(rule, mode, picks, actors, zones)
  return rule
}

export function hasParticipantEffects(use: PaidSkillUse) {
  const combat=use.combat
  return !!(combat && (linkKinds(use.eventTags).length || combat.movement || combat.damage || combat.recovery || use.options.length))
}

export function releaseRemoval(
  use: PaidSkillUse,
  self: string,
  targets: string[],
  picks: Picks,
  actors: Character[],
  zones: EnvironmentalZone[],
  compulsion?:string,
) {
  const rule = use.removal,
    delay = rule?.delay
  if (!rule || !delay || use.result) throw new Error('This delay is no longer pending.')
  const next = { ...use, removal: { ...rule } }
  delete next.removal.delay
  if (delay.deferred) {
    if (
      !Array.isArray(targets) ||
      targets.length > delay.limit ||
      new Set(targets).size !== targets.length ||
      targets.some(
        (t) =>
          typeof t !== 'string' || (use.range === 'self' ? t !== self : use.range === 'others' && t === self),
      )
    )
      throw new Error('Review the targets and range.')
    next.options = declareCompulsion(use.options,compulsion)
    next.removal.targets = [...targets]
    next.removal.pending = selections(next.removal, delay.mode, picks, actors, zones)
    if (use.combat && hasParticipantEffects(use))
      next.combat = {
        ...use.combat,
        remaining: targets.filter((t) => !zones.some((z) => z.id === t)), recipientOrder:undefined,
      }
  }
  if(next.table && !next.removal.targets.length){
    delete next.declared
    return next
  }
  delete next.table
  return next.removal.pending?.length ? next : removalReceipt(next, '', true, 'No conditions selected')
}

export function ignoredBanes(skill:Skill,self:string,effects:Effect[],targets:string[],picks:Picks,deferred:boolean){
  const rule=removalRule(skill)
  if (!rule)return new Set<string>()
  const automatic = removalSettings(skill).mode === 'all'
  const selected = new Set(picks.filter((p) => p.target === self).map((p) => p.group))
  return new Set(
    !deferred && targets.includes(self)
      ? removableGroups(effects, rule, new Set())
          .filter((g) => g.entries[0].kind==='Bane'&&(automatic || selected.has(g.key)))
          .map((g) => g.key)
      : [],
  )
}

// Skill Rules · Selections. Recompute the winning penalty instead of simply
// adding back its magnitude, since another source may become the strongest.
export function removalTotal(
  total: number | null,
  skill: Skill,
  self: string,
  effects: Effect[],
  targets: string[],
  picks: Picks,
  deferred: boolean,
) {
  if (total === null) return null
  const rule = removalRule(skill)
  if (!rule) return total
  const ignored=ignoredBanes(skill,self,effects,targets,picks,deferred)
  const context = deferred ? 'deferred' : targets.some((t) => t !== self) ? 'other-target' : 'ordinary'
  const eligible = effects.filter((e) => e.kind !== 'Bane' || !ignored.has(conditionKey(e)))
  const before = modifiedTotal(0, skill, effects, conditionCatalogKey).total!
  const after = modifiedTotal(0, skill, eligible, conditionCatalogKey, context).total!
  return total + after - before
}

// Apply the same targeting and stunting adjustments locally and in shared encounters.
export function declaredTotal(
  total: number | null, printed: Skill, skill: Skill, self: string, effects: Effect[], targets: string[],
  picks: Picks, deferred: boolean, difficulty = 0, otherTarget = false,
) {
  if (!Number.isSafeInteger(difficulty) || typeof otherTarget !== 'boolean') throw new Error('Invalid roll modifiers.')
  if (total === null) return null
  const modifier = (entry: Skill, context: 'ordinary' | 'other-target' | 'deferred') =>
    modifiedTotal(0, entry, effects, conditionCatalogKey, context).total ?? 0
  const base = total - modifier(printed, 'ordinary') + difficulty
  if (removalRule(skill) && (deferred || targets.length))
    return removalTotal(base + modifier(skill, 'ordinary'), skill, self, effects, targets, picks, deferred)
  const other = targets.length ? targets.some(id => id !== self) : otherTarget
  return base + modifier(skill, deferred ? 'deferred' : other ? 'other-target' : 'ordinary')
}
