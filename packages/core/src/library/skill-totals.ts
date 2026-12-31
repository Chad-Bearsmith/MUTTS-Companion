import { calculationSection, overrideNumber } from '../domain/layout-calculation.ts'
import { coreReference } from './official-rules.ts'
import { findLinkedTag, tagVariableValue } from './reference.ts'
import { printedTag } from './text-tags.ts'
import { flawStaticMagnitude } from './build-cost.ts'
import { bareName, effectDisplayName, tagDisplayName } from '../domain/bound-name.ts'
import { baseThresholds } from '../domain/play.ts'
import type { Effect, EntityPlay } from '../domain/play.ts'
import { packLockKey } from '../domain/sheet.ts'
import type { CharacterSheet, Flaw, ManualTag, Skill, SkillFunction, UniversalSkill } from '../domain/sheet.ts'
import type { CostBreakdown } from './build-cost.ts'

export function universalTotal(skill: UniversalSkill) {
  return skill.buildPoints ?? skill.total
}

export function sheetUniversalTotal(sheet: CharacterSheet, id: 'health' | 'stamina', view: 'display' | 'rules' = 'rules') {
  return overrideNumber(sheet, calculationSection(sheet, 'universal'), id, universalTotal(sheet[id]), view)
}

export function skillBase(skill: Skill, cost: CostBreakdown, sheet?: CharacterSheet, view: 'display' | 'rules' = 'rules') {
  const section = sheet?.skills.some(({ id }) => id === skill.id) ? calculationSection(sheet, 'skills', skill) : undefined
  const value = (id: string, original: number | null) =>
    sheet ? overrideNumber(sheet, section, id, original, view, skill.id, { buildPoints: skill.buildPoints }) : original
  return skill.function === 'Passive'
    ? { total: null, magnitude: value('magnitude', cost.staticMagnitude ?? skill.magnitude), remainder: value('remainder', cost.remainder ?? skill.remainder) }
    : { total: value('total', cost.skillTotal ?? skill.total), magnitude: null, remainder: null }
}

export function sheetFlawMagnitude(flaw: Flaw, cost: CostBreakdown, sheet?: CharacterSheet, view: 'display' | 'rules' = 'rules') {
  const original = flawStaticMagnitude(flaw, cost)
  if (!sheet?.flaws.some(({ id }) => id === flaw.id)) return original
  return overrideNumber(sheet, calculationSection(sheet, 'flaws', flaw), 'magnitude', original, view, flaw.id, { flawPoints: flaw.flawPoints })
}

export interface ModifierSkill {
  id: string
  tags?: readonly ManualTag[]
  universal?: boolean
  function?: SkillFunction
}

// SRD · Delayed N X and Cumulative X. Keep the original for display, pricing and timing.
// Only expand a verified Core wrapper. Older sheets may have only the printed X.
export function referencedTags(tags: readonly ManualTag[]): ManualTag[] {
  return tags.flatMap(tag => {
    const chain = [tag]
    for (let depth = 0; depth < 8; depth++) {
      const current = chain[depth]
      if (!current.reference || !/^(bane|boon)\.(delayed-n-x|cumulative-x)$/.test(current.reference.definitionId)) break
      const def = findLinkedTag(coreReference, current)
      if (!def) break
      const inner = current.nestedTag ?? printedTag(tagVariableValue(current, 'X'), [def.category])
      if (!inner || inner.category !== def.category || !findLinkedTag(coreReference, inner)) break
      chain.push(inner)
    }
    return chain
  })
}

function baseTagTarget(tag: ManualTag) {
  const reference = tag.reference
  return reference ? `tag:${packLockKey(reference)}/${reference.definitionId}` : `tag-instance:${tag.id}`
}

export function effectTagTarget(tag: ManualTag) {
  // Parent X may still contain the template selected before its child was edited.
  // Keep the portable key format shared with text-only and existing bound Tags.
  const names = new Set(tag.variables.map(v => v.name))
  if (tag.nestedTag) names.add('X')
  const bindings = [...names].sort((a,b) => a.localeCompare(b)).flatMap(name => {
    const value = tagVariableValue(tag, name) || (name === 'N' && tag.reference ? 'N' : '')
    return value ? [[name, value.toLowerCase()]] : []
  })
  return `${baseTagTarget(tag)}${bindings.length ? `?${encodeURIComponent(JSON.stringify(bindings))}` : ''}`
}

// SRD Tag Variables. A specified Tag may leave its numeric N open, but
// its other bindings and catalog identity must still match. A custom name
// in the Damage/Bane/Boon variant can never stand for a Skill or Function.
export function namedEffectTarget(name: string) {
  return 'condition-tag:' + bareName(name).toLowerCase()
}
// A referenced Tag may leave N open inside X. Build the candidate from
// catalog bindings so digits in a custom name are never treated as slots.
function openNumbers(tag: ManualTag, depth = 0): ManualTag[] {
  if (!tag.reference || depth >= 8) return []
  const variants = [tag]
  const inner = referencedTags([tag])[1]
  if (inner) {
    for (const child of openNumbers(inner, depth + 1)) {
      variants.push({...tag, nestedTag:child, variables:tag.variables.map(v =>
        v.name === 'X' ? {...v, value:tagDisplayName(child)} : v)})
    }
  }
  if (tag.variables.some(v => v.name === 'N' && /^\d+$/.test(v.value.trim())))
    variants.push(...variants.map(t => ({...t, variables:t.variables.map(v => v.name === 'N' ? {...v,value:'N'} : v)})))
  return variants.slice(1)
}
export function alternateTagTargets(tag: ManualTag) {
  const ids: string[] = []
  if (['Damage', 'Bane', 'Boon'].includes(tag.category ?? ''))
    ids.push(namedEffectTarget(tagDisplayName(tag)))
  for (const variant of openNumbers(tag)) ids.push(effectTagTarget(variant))
  return ids
}

interface ModifierLine {
  name: string
  amount: number
  sources: string[]
  additive: boolean
}

type RollContext = 'ordinary' | 'other-target' | 'deferred' | 'initiative'

function targets(effect: Effect, skill: ModifierSkill) {
  return effect.target === `skill:${skill.id}` || (skill.universal && effect.target === 'function:Universal') ||
    (skill.function && effect.target === `function:${skill.function}`) ||
    Boolean(skill.tags && referencedTags(skill.tags).some((tag) => effect.target === effectTagTarget(tag) || effect.target === baseTagTarget(tag) ||
      !!effect.target && alternateTagTargets(tag).includes(effect.target)))
}

export function isEffectActive(effect: Effect) {
  return effect.active && !effect.inactivated && effect.current > 0 && effect.eligibility !== 'inactive' &&
    (effect.eligibility !== 'table' || effect.conditionConfirmed === true)
}

export function groupMagnitude(group: readonly Effect[]) {
  if (!group.length) return 0
  const highest = group.reduce((maximum, { current }) => Math.max(maximum, current), 0)
  const normal = highest + group.length - 1
  const stacked = group.filter(({ static: fixed, stackable }) => fixed && stackable)
  if (!stacked.length) return normal
  const other = group.filter((effect) => !stacked.includes(effect))
  const staticPartner = other.filter(({ static: fixed }) => fixed).reduce<Effect | undefined>((best, effect) =>
    !best || effect.current > best.current ? effect : best, undefined)
  const cumulative = stacked.reduce((sum, { current }) => sum + current, staticPartner?.current ?? 0)
  const remaining = other.filter((effect) => effect !== staticPartner)
  const combined = remaining.reduce((maximum, { current }) => Math.max(maximum, current), cumulative) + remaining.length
  return Math.max(normal, combined)
}

// SRD · Cumulative X. Only adjust the temporary source, leaving Static
// baselines intact. Each other active source already contributes one.
export function cumulativeSource(active: readonly Effect[], incoming:number, reusing:boolean) {
  const total=groupMagnitude(active)+incoming
  if(!Number.isSafeInteger(total))throw new Error('Magnitude out of range.')
  return total-active.length+Number(reusing)
}

export function conditionId(effect: Effect, catalogKey: string) {
  return effect.catalog && packLockKey(effect.catalog) === catalogKey ? effect.catalog.definitionId : undefined
}

// Skill Total Modifiers/Penalties; Banes & Boons; Passive Skills; Creating Flaws.
function authoredAmount(effect: Effect) {
  const automation = effect.automation
  if (!automation) return
  const basis = automation.basis === 'current' ? effect.current : automation.basis === 'static' ? effect.baseline ?? effect.current :
    automation.basis === 'starting' ? effect.startingMagnitude ?? effect.current : 0
  const amount = Math.ceil(basis * automation.factor + automation.offset)
  if (Number.isSafeInteger(amount) && amount > 0) return amount
}

// SRD 43 · Delay and Delayed N. A deferred selection can incur an
// other-target penalty only if the effective ranges permit another target.
export function selfOnly(skill: ModifierSkill) {
  const ranges = (skill.tags ?? []).map(tag => findLinkedTag(coreReference, tag)?.id)
    .filter(id => id?.startsWith('range.'))
  return ranges.includes('range.self-only') || (ranges.length > 0 && ranges.every(id => id === 'range.self'))
}

export function authoredModifier(effect: Effect, skill: ModifierSkill, context: RollContext) {
  if (skill.function === 'Expertise') context = 'ordinary'
  const automation = effect.automation
  if (!automation || automation.incoming) return
  // Delay and Delayed N apply targeting penalties at use when targets will be chosen on resolution.
  const deferredPenalty = context === 'deferred' && automation.context === 'other-target' && effect.kind === 'Bane' && !selfOnly(skill)
  if (automation.context !== 'any' && automation.context !== context && !deferredPenalty) return
  if (automation.target !== 'all' && !targets(effect, skill)) return
  return authoredAmount(effect)
}

type ModifierGroup = { effects: Effect[]; additive: boolean; sum?: boolean }

function authoredGroup(groups: Map<string, ModifierGroup>, effect: Effect, amount: number, kind = effect.kind) {
  if (!effect.catalog || !effect.automation) return
  const { stacking, target, incoming } = effect.automation
  const key = `${packLockKey(effect.catalog)}/${effect.catalog.definitionId}/${incoming || target === 'all' ? '' : effect.target}`
  const group = groups.get(key) ?? { effects: [], additive: stacking !== 'normal', sum: stacking === 'sum' }
  group.effects.push({ ...effect, current: amount, kind })
  groups.set(key, group)
}

// Pack-defined receipt rules modify a new entry once. Edits and cleanup keep its recorded Magnitudes.
export function applyIncomingModifiers(effect: Effect, activeEffects: readonly Effect[]) {
  const groups = new Map<string, ModifierGroup>()
  for (const source of activeEffects) {
    const incoming = source.automation?.incoming
    if (!incoming || !isEffectActive(source) ||
      (incoming.kind !== 'any' && incoming.kind !== effect.kind) ||
      (incoming.entry !== 'any' && (incoming.entry === 'static') !== effect.static) ||
      (incoming.packId && incoming.packId !== effect.catalog?.packId) ||
      (incoming.definitionId && incoming.definitionId !== effect.catalog?.definitionId)) continue
    const amount = authoredAmount(source)
    if (amount) authoredGroup(groups, source, amount, incoming.direction === 'increase' ? 'Boon' : 'Bane')
  }
  const change = modifierLines(groups).reduce((sum, { amount }) => sum + amount, 0)
  if (!change) return effect
  const current = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, effect.current + change))
  return { ...effect, current, ...(effect.static && { baseline: current }),
    ...(effect.startingMagnitude !== undefined && { startingMagnitude: current }) }
}

export function skillModifiers(effects: readonly Effect[], skill: ModifierSkill, catalogKey: string, context: RollContext = 'ordinary') {
  if (skill.function === 'Expertise') context = 'ordinary'
  const groups = new Map<string, ModifierGroup>()
  for (const effect of effects) {
    if (!isEffectActive(effect)) continue
    if (effect.automation && effect.catalog && packLockKey(effect.catalog) !== catalogKey) {
      const amount = authoredModifier(effect, skill, context)
      if (!amount) continue
      authoredGroup(groups, effect, amount)
      continue
    }
    const id = conditionId(effect, catalogKey)
    const targeted = id === 'condition.bane.hinder-x' || id === 'condition.boon.boost-x'
    const initiative = id === 'condition.bane.hinder-initiative' || id === 'condition.boon.boost-initiative'
    const global = id === 'condition.bane.hinder' || id === 'condition.boon.boost' || id === 'condition.bane.fatigue'
    const blind = id === 'condition.bane.blind'
    const manual = !effect.catalog && effect.manualModifier && (!effect.target || targets(effect, skill))
    if (!global && !(targeted && targets(effect, skill)) && !(blind && (context === 'other-target' || (context === 'deferred' && !selfOnly(skill)))) &&
        !(initiative && context === 'initiative' && skill.id === 'stamina') && !manual) continue
    const key = id ? `${id}/${targeted ? effect.target : ''}` : effect.id
    const group = groups.get(key) ?? { effects: [], additive: initiative || id === 'condition.bane.fatigue' }
    group.effects.push(effect)
    groups.set(key, group)
  }

  return modifierLines(groups)
}

function modifierLines(groups: Map<string, ModifierGroup>) {
  let bonus: ModifierLine | undefined
  let penalty: ModifierLine | undefined
  const additive: ModifierLine[] = []
  for (const { effects: group, additive: stacks, sum } of groups.values()) {
    const [first] = group
    const magnitude = sum ? group.reduce((total, effect) => total + effect.current, 0) : groupMagnitude(group)
    const line = { name: effectDisplayName(first), amount: first.kind === 'Bane' ? -magnitude : magnitude, additive: stacks,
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

export function effectiveThresholds(state: EntityPlay, health: ModifiedTotal, stamina?: ModifiedTotal, sheet?: CharacterSheet,
  view: 'display' | 'rules' = 'rules') {
  const base = baseThresholds(health.total, stamina?.total ?? null)
  const section = sheet && calculationSection(sheet, 'trackers')
  const value = (id: string, original: number | null) => sheet ? overrideNumber(sheet, section, id, original, view) : original
  return {
    defeat: state.defeatThreshold ?? value('defeatThreshold', base.defeat),
    ap: stamina ? state.apThreshold ?? value('apThreshold', base.ap) : null,
  }
}
