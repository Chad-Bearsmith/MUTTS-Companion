import { baseThresholds } from '../domain/play.ts'
import type { Effect, EntityPlay } from '../domain/play.ts'
import { packLockKey } from '../domain/sheet.ts'
import type { ManualTag, Skill, UniversalSkill } from '../domain/sheet.ts'
import type { CostBreakdown } from './build-cost.ts'

export function universalTotal(skill: UniversalSkill) {
  return skill.buildPoints ?? skill.total
}

export function skillBase(skill: Skill, cost: CostBreakdown): { total: number | null; magnitude: number | null; remainder: number | null } {
  return skill.function === 'Passive'
    ? { total: null, magnitude: cost.staticMagnitude ?? skill.magnitude, remainder: cost.remainder ?? skill.remainder }
    : { total: cost.skillTotal ?? skill.total, magnitude: null, remainder: null }
}

export interface ModifierSkill {
  id: string
  tags?: readonly ManualTag[]
  universal?: boolean
}

export function effectTagTarget(tag: ManualTag) {
  const reference = tag.reference
  return reference ? `tag:${packLockKey(reference)}/${reference.definitionId}` : `tag-instance:${tag.id}`
}

interface ModifierLine {
  name: string
  amount: number
  sources: string[]
  additive: boolean
}

type RollContext = 'ordinary' | 'other-target' | 'initiative'

function targets(effect: Effect, skill: ModifierSkill) {
  return effect.target === `skill:${skill.id}` || Boolean(skill.tags?.some((tag) => effect.target === effectTagTarget(tag)))
}

export function conditionId(effect: Effect, catalogKey: string) {
  return effect.catalog && packLockKey(effect.catalog) === catalogKey ? effect.catalog.definitionId : undefined
}

// Skill Total Modifiers/Penalties; Banes & Boons; Passive Skills; Creating Flaws.
export function skillModifiers(effects: readonly Effect[], skill: ModifierSkill, catalogKey: string, context: RollContext = 'ordinary') {
  const groups = new Map<string, { effects: Effect[]; additive: boolean }>()
  for (const effect of effects) {
    if (!effect.active || !effect.current) continue
    const id = conditionId(effect, catalogKey)
    const targeted = id === 'condition.bane.hinder-x' || id === 'condition.boon.boost-x'
    const initiative = id === 'condition.bane.hinder-initiative' || id === 'condition.boon.boost-initiative'
    const global = id === 'condition.bane.hinder' || id === 'condition.boon.boost' || id === 'condition.bane.fatigue'
    const blind = id === 'condition.bane.blind'
    const manual = !effect.catalog && effect.manualModifier && (!effect.target || targets(effect, skill))
    if (!global && !(targeted && targets(effect, skill)) && !(blind && context === 'other-target') &&
        !(initiative && context === 'initiative' && skill.id === 'stamina') && !manual) continue
    const key = id ? `${id}/${targeted ? effect.target : ''}` : effect.id
    const group = groups.get(key) ?? { effects: [], additive: initiative || id === 'condition.bane.fatigue' }
    group.effects.push(effect)
    groups.set(key, group)
  }

  let bonus: ModifierLine | undefined
  let penalty: ModifierLine | undefined
  const additive: ModifierLine[] = []
  for (const { effects: group, additive: stacks } of groups.values()) {
    const [first] = group
    const highest = group.reduce((maximum, { current }) => Math.max(maximum, current), 0)
    const magnitude = highest + group.length - 1
    const line = { name: first.name, amount: first.kind === 'Bane' ? -magnitude : magnitude, additive: stacks,
      sources: group.map(({ source }) => source.trim() || 'Source unspecified') }
    if (stacks) additive.push(line)
    else if (line.amount > 0 && (!bonus || line.amount > bonus.amount)) bonus = line
    else if (line.amount < 0 && (!penalty || line.amount < penalty.amount)) penalty = line
  }
  return [...(bonus ? [bonus] : []), ...(penalty ? [penalty] : []), ...additive]
}

export function modifiedTotal(base: number | null, skill: ModifierSkill, effects: readonly Effect[], catalogKey: string, context?: RollContext) {
  const modifiers = skillModifiers(effects, skill, catalogKey, context)
  const modified = base === null ? null : base + modifiers.reduce((sum, { amount }) => sum + amount, 0)
  const total = modified === null || !Number.isSafeInteger(modified) ? null : skill.universal ? Math.max(0, modified) : modified
  return { total, modifiers }
}

export type ModifiedTotal = ReturnType<typeof modifiedTotal>

export function effectiveThresholds(state: EntityPlay, health: ModifiedTotal, stamina?: ModifiedTotal) {
  const base = baseThresholds(health.total, stamina?.total ?? null)
  return { defeat: state.defeatThreshold ?? base.defeat, ap: stamina ? state.apThreshold ?? base.ap : null }
}
