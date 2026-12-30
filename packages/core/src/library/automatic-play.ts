import { temporaryMagnitude } from './summon-flaws.ts'
import { printedTag } from './text-tags.ts'
import { lostRewards } from './rewards.ts'
import { availableSkills } from './shared-skills.ts'
import { automaticCounters, independentPools } from './skill-trackers.ts'
import { bareName, tagDisplayName } from '../domain/bound-name.ts'
import { entityPlay } from '../domain/play.ts'
import type { Effect, EntityPlay, PlayState } from '../domain/play.ts'
import { modifierFunctions } from '../domain/sheet.ts'
import type { CharacterSheet, Flaw, IndependentSkill, ManualTag, Skill, TagCategory } from '../domain/sheet.ts'
import { flawCost, skillCost } from './build-cost.ts'
import type { ConditionDefinition } from './condition-reference.ts'
import type { ContentPack } from './content-pack.ts'
import { findLinkedTag, tagVariableValue } from './reference.ts'
import type { ReferencePack } from './reference.ts'
import { referencedTags, effectTagTarget, namedEffectTarget, sheetFlawMagnitude, skillBase } from './skill-totals.ts'

interface SkillTarget {
  id: string
  label: string
  baseLabel?: string
  passive?: true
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
  targets.push({ id: 'function:Universal', label: 'Universal', detail: 'Function', affected: targets.map(t => t.label) })
  for (const label of modifierFunctions) {
    if (label !== 'Universal') targets.push({ id: `function:${label}`, label, detail: 'Function',
      affected: skills.filter((skill) => skill.function === label).map(({ name }) => name) })
  }
  const tags = new Map<string, SkillTarget>()
  for (const skill of skills) {
    if (skill.function === 'Independent') continue
    if (skill.function === 'Passive') {
      targets.push({ id: 'skill:' + skill.id, label: skill.name, detail: 'Skill', passive:true, affected: [skill.name] })
      continue
    }
    targets.push({ id: `skill:${skill.id}`, label: skill.name, detail: 'Skill', affected: [skill.name] })
    for (const tag of referencedTags(skill.tags)) {
      const id = effectTagTarget(tag)
      const known = tags.get(id)
      if (known && !known.affected.includes(skill.name)) known.affected.push(skill.name)
      if (!known) tags.set(id, { id, label: bareName(tagDisplayName(tag)), baseLabel: bareName(tag.label), detail: 'Tag', category: tag.category ?? undefined, affected: [skill.name] })
    }
  }
  return [...targets, ...tags.values()]
}

// Legacy Fortune and Misfortune effects only recorded X as text. Never spend a
// use for an ambiguous name until the owner has selected its intended identity.
export function fortuneTargets(effect:Effect,targets:readonly SkillTarget[]) {
  const id=effect.catalog?.definitionId
  if((id!=='condition.boon.fortune-x' && id!=='condition.bane.misfortune-x') || !effect.variable)return []
  const name=bareName(effect.variable).toLowerCase()
  return targets.filter(t=>!t.passive && t.label.toLowerCase()===name)
}

export function bindFortune(effect:Effect,targets:readonly SkillTarget[],id:string):Effect {
  const matches=fortuneTargets(effect,targets)
  const match=matches.find(t=>t.id===id)
  if(!match || effect.target || matches.length<2)throw new Error('Review the current Fortune or Misfortune target.')
  const next={...effect,target:match.id,variable:match.label}
  delete next.needsTarget
  return next
}

export function resolveSkillTarget(binding: string, targets: readonly SkillTarget[], definitionId?: string) {
  const name = bareName(binding).toLowerCase()
  // A Boost/Hinder bound to [Universal] identifies the Function, even on older
  // sheets that only recorded its printed name or used a different Boost X variant.
  if (name === 'universal' && /^(?:condition\.)?(?:boon\.boost|bane\.hinder)-x(?:-|$)/.test(definitionId ?? '')) {
    return targets.find(t => t.id === 'function:Universal')?.id
  }
  const matches = targets.filter(({ id, label, detail, category, passive }) => {
    if (passive && !definitionId?.endsWith('.disable-x')) return false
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

// SRD · Boost, Hinder, Fortune and Misfortune specify X at build time.
// Restrict this to typed Skill Tags. Legacy conditions and Flaws may instead name a Skill.
export function specifiesTarget(id?:string) {
  return /^(boon\.(boost|fortune)|bane\.(hinder|misfortune))-x-(function|universal-or-category|damage-bane-boon)$/.test(id??'')
}

export function specifiedTarget(reference:ReferencePack,tag:ManualTag,definitionId:string,variable:string){
  if(tag.nestedTag?.reference){
    const nested=findLinkedTag(reference,tag.nestedTag)
    if(nested?.category==='Function')return resolveSkillTarget(nested.label,skillTargets([]),definitionId)
    return effectTagTarget(tag.nestedTag)
  }
  const universal=resolveSkillTarget(variable,skillTargets([]),definitionId)
  if(universal)return universal
  if (definitionId.endsWith('-x-damage-bane-boon')) {
    const inner = printedTag(variable, ['Damage', 'Bane', 'Boon'])
    if (inner && findLinkedTag(reference, inner)) return effectTagTarget(inner)
    return namedEffectTarget(variable)
  }
  const candidates=reference.tags.filter(candidate=>candidate.label.toLowerCase()===variable.toLowerCase() && !candidate.parameters.length)
  const targets=candidates.map(candidate=>({label:candidate.label,detail:'Tag' as const,affected:[],category:candidate.category==='Function'?undefined:candidate.category,
    id:effectTagTarget({...tag,reference:{...tag.reference!,definitionId:candidate.id},variables:[]})}))
  return resolveSkillTarget(variable,targets,definitionId)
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

export function sourceCondition(tag: ManualTag, kind: Effect['kind'], pack: ReferencePack, catalog: Conditions) {
  const id = coreId(pack, tag)
  if (!id) return { name: tagDisplayName(tag) }
  const prefix = `condition.${kind.toLowerCase()}.`
  const suffix = id.split('.')[1]
  const normalized = suffix === 'compel' ? 'compel-x' : suffix.replace(/-x-(function|universal-or-category|damage-bane-boon)$/, '-x')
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
  bonus?: number
  owner: Skill | Flaw
  tag: ManualTag
  kind: Effect['kind']
  baseline: number
}

function sourceId(owner: Skill | Flaw, tag: ManualTag) {
  return `auto:${owner.id}/${tag.id}`
}

// Permanent Passive and Flaw Tags protect their Static sources from ordinary reductions.
export function permanentSources(sheet: CharacterSheet, pack: ReferencePack, independent?: IndependentSkill) {
  const protectedIds = new Set<string>()
  for (const skill of [...sheet.skills, ...(independent?.entity?.skills ?? [])]) {
    if (skill.function !== 'Passive' || !skill.tags.some(tag => coreId(pack, tag) === 'unique.permanent')) continue
    for (const tag of skill.tags) if (tag.category === 'Boon') protectedIds.add(sourceId(skill, tag))
  }
  for (const flaw of [...sheet.flaws, ...(independent?.entity?.flaws ?? [])]) {
    if (flaw.bane && flaw.tags.some(tag => coreId(pack, tag) === 'flaw.permanent')) protectedIds.add(sourceId(flaw, flaw.bane))
  }
  return protectedIds
}

// Passive Skills, Flaw Rules, Shared, Inherited, No Reset and R15.
export function syncAutomaticPlay(play: PlayState, sheet: CharacterSheet, pack: ReferencePack, installed: readonly ContentPack[], catalog: Conditions,
  resolveConditions?: (state: EntityPlay, owners: readonly (Skill | Flaw)[], previous: ReadonlyMap<string, Effect>, independent?: IndependentSkill) => EntityPlay): PlayState {
  const pin = { packId: catalog.id, contentVersion: catalog.contentVersion, rulesRevision: catalog.rulesRevision }
  const hasTag = (owner: Skill | Flaw, id: string) => owner.tags.some((tag) => coreId(pack, tag) === id)
  const inherited = sheet.flaws.filter((flaw) => hasTag(flaw, 'flaw.inherited') || hasTag(flaw, 'flaw.inherited-only'))

  function sync(state: EntityPlay, skills: readonly Skill[], flaws: readonly Flaw[], owner?: IndependentSkill) {
    const sources: StaticSource[] = []
    const lost = lostRewards(pack, skills, state)
    const passiveSkills = skills.filter(skill => skill.function === 'Passive' && (!lost.has(skill.id) ||
      skill.tags.some(t => coreId(pack, t) === 'reward-restriction.no-reset')))
    for (const skill of passiveSkills) {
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
      const growth = state.trackers.find(t => t.id === flaw.id && t.skillId === flaw.id)?.count ?? 0
      const bonus = owner ? 0 : temporaryMagnitude(flaw, sheet.skills, state.summons)
      if (baseline !== null) sources.push({ owner: flaw, tag: flaw.bane, kind: 'Bane', baseline: baseline + growth + bonus, bonus })
    }

    const targets = skillTargets(skills, owner)
    const previous = new Map(state.effects.filter(({ automatic }) => automatic).map((effect) => [effect.id, effect]))
    const effects = state.effects.filter(({ automatic }) => !automatic).map((effect) => {
      const id = effect.catalog?.definitionId
      if (!conditionTargetKind(id)) return effect
      const label = targets.find(({ id }) => id === effect.target)?.label
      return label ? { ...effect, variable: label } : effect
    })
    for (const { owner, tag, kind, baseline, bonus = 0 } of sources) {
      const id = sourceId(owner, tag)
      const old = previous.get(id)
      const { name, definition, variable } = sourceCondition(tag, kind, pack, catalog)
      const ids = new Set(owner.tags.flatMap((tag) => coreId(pack, tag) ?? []))
      const eligibility = resolveConditions ? undefined : staticEligibility(state, ids)
      const tagId = coreId(pack, tag)
      const boundTag = tagId?.endsWith('.cumulative-x') ? referencedTags([tag]).at(-1)! : tag
      const bindingDefinition = coreId(pack, boundTag)
      const target = variable && conditionTargetKind(definition?.id)
        ? bindingDefinition && specifiesTarget(bindingDefinition) ? specifiedTarget(pack,boundTag,bindingDefinition,variable)
          : resolveSkillTarget(variable, targets, bindingDefinition) : undefined
      const noReset = ids.has('reward-restriction.no-reset') && old?.noReset
      // Apply only the deployment delta, even for Permanent Banes. Restoring
      // a previously reduced bonus must not restore the amount spent.
      const adjusted = old && (old.current !== old.baseline || old.summonDebt)
        ? old.current + bonus - (old.summonBonus ?? 0) - (old.summonDebt ?? 0) : baseline
      effects.push({
        ...(bonus && { summonBonus: bonus }),
        ...(adjusted < 0 && (old?.summonBonus || old?.summonDebt) && { summonDebt: -adjusted }),
        id, automatic: true, name, source: owner.name, kind, baseline: noReset ? Math.min(baseline, old.baseline ?? baseline, old.current) : baseline, static: true,
        current: noReset || old?.inactivated || (old && !old.active && ids.has('unique.activated')) ? old.current : bonus || old?.summonBonus || old?.summonDebt ? Math.max(0, adjusted) : adjusted,
        active: old?.active ?? !(ids.has('unique.activated') || ids.has('restriction.x-activation')),
        ...(definition && { catalog: { ...pin, definitionId: definition.id } }),
        ...(variable && { variable }), ...(target && { target }), ...(eligibility && { eligibility }),
        ...(eligibility === 'table' && old?.conditionConfirmed && { conditionConfirmed: true }),
        ...(old?.keepAfterScene && { keepAfterScene: true }),
        ...(ids.has('reward-restriction.no-reset') && { noReset: true }),
        ...(kind === 'Boon' && (ids.has('unique.stackable') || coreId(pack, tag) === 'boon.cumulative-x') && { stackable: true }),
      })
    }
    const reviewed=effects.map(effect=>{
      if(!effect.target){
        const matches=fortuneTargets(effect,targets)
        if(matches.length>1){
          const old=effect.automatic && previous.get(effect.id)
          if(old && old.variable===effect.variable && old.target && matches.some(t=>t.id===old.target)){
            return {...effect,target:old.target}
          }
          return {...effect,needsTarget:true as const}
        }
      }
      if(!effect.needsTarget)return effect
      const next={...effect}
      delete next.needsTarget
      return next
    })
    const next = { ...state, effects:reviewed, trackers: automaticCounters(skills, state.trackers, pack) }
    return resolveConditions ? resolveConditions(next, [...passiveSkills, ...appliedFlaws], previous, owner) : next
  }

  const independent = sheet.skills.flatMap((owner) => {
    if (owner.function !== 'Independent') return []
    const state = sync(entityPlay(play, owner.id), availableSkills(sheet.skills, owner, pack), owner.entity?.flaws ?? [], owner)
    if (independentPools(pack, owner).own && state.ap === null) state.ap = 0
    const exists = play.independent.some(({ id }) => id === owner.id)
    return exists || state.ap !== null || state.effects.length || state.trackers.length ? [{ id: owner.id, state }] : []
  })
  return { ...play, root: sync(play.root, availableSkills(sheet.skills, undefined, pack), sheet.flaws), independent }
}
