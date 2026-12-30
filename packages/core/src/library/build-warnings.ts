import { inheritanceIssue, inheritedFlaw, summonRules, summonWarnings } from './summon-flaws.ts'
import { repeatedModifier } from './build-cost.ts'
import {incompleteBinding} from './when-variables.ts'
import { bareName } from '../domain/bound-name.ts'
import { categoryOrder, modifierFunctions } from '../domain/sheet.ts'
import type { CharacterSheet, Flaw, ManualTag, Skill, SkillFunction, TagCategory } from '../domain/sheet.ts'
import { incompatibleTags, requiredTags, woundConflicts } from './core-build-rules.ts'
import { findLinkedTag, isPublishedCore, hasTagBinding, tagVariableValue } from './reference.ts'
import type { ReferencePack, ReferenceTag } from './reference.ts'

interface LinkedTag {
  entry: ManualTag
  definition: ReferenceTag
}

function supportsChecks(pack: ReferencePack) {
  const { manifest } = pack
  return (manifest.id === 'mutts.core' && manifest.contentVersion === '1.0.0') || isPublishedCore(pack)
}

function tagName(label: string) {
  return label.startsWith('[') && label.endsWith(']') ? label : `[${label}]`
}

function checkBindings({ entry, definition }: LinkedTag, warnings: Set<string>) {
  if(incompleteBinding(entry))warnings.add(tagName(entry.label)+' needs a complete Tag binding.')
  if (definition.id.endsWith('-x-function')) {
    const binding = bareName(tagVariableValue(entry, 'X')).trim()
    if (binding && !modifierFunctions.some(kind => kind.toLowerCase() === binding.toLowerCase())) {
      warnings.add(tagName(entry.label || definition.label) + ' needs a Function of Action, Reaction, Expertise or Universal.')
    }
  }
  // Skill Tags → Tag Variables. R13 supplies the confirmed bounds for Charges and Uses.
  for (const parameter of definition.parameters) {
    if (hasTagBinding(tagVariableValue(entry, parameter.name), parameter)) continue
    const label = tagName(entry.label || definition.label)
    if (parameter.kind === 'integer') {
      const { name, minimum, maximum } = parameter
      const bounds = minimum === null && name === 'N' ? ' greater than zero' : minimum === null || maximum === null ? '' : ` from ${minimum} to ${maximum}`
      warnings.add(`${label}: Enter a whole number${bounds} for ${name}.`)
    } else {
      warnings.add(`${label}: Specify ${parameter.name}.`)
    }
  }
}

function checkTags(pack: ReferencePack, tags: readonly ManualTag[], warnings: Set<string>): LinkedTag[] {
  const linked: LinkedTag[] = []
  for (const entry of tags) {
    const definition = findLinkedTag(pack, entry)
    if (definition) {
      const match = { entry, definition }
      linked.push(match)
      checkBindings(match, warnings)
      const repeated = repeatedModifier(pack, entry)
      if (repeated) warnings.add('Review repeated '+repeated+' on the same effect. Only one application is automated.')
    } else if (entry.reference && !entry.reference.packId.startsWith('mutts.')) {
      warnings.add('Review local pack Tag rules at the table.')
    } else if (entry.reference) {
      warnings.add('Review Tags linked to unavailable definitions or versions at the table.')
    } else {
      warnings.add('Review custom Tag rules at the table.')
    }
  }
  return linked
}

function checkConflicts(linked: readonly LinkedTag[], prefix: 'restriction' | 'flaw', warnings: Set<string>) {
  const definitions = new Map(linked.map(({ definition }) => [definition.id, definition]))
  const pairs = [...incompatibleTags, ...woundConflicts.map(([subject, ...others]) =>
    [`${prefix}.${subject}`, ...others.map((other) => `${prefix}.${other}`)] as const,
  )]
  for (const [subject, ...others] of pairs) {
    const first = definitions.get(subject)
    if (!first) continue
    for (const other of others) {
      const second = definitions.get(other)
      if (second) warnings.add(`${tagName(first.label)} is incompatible with ${tagName(second.label)}.`)
    }
  }
  const values = (id: string, variable: string) => linked.filter(t => t.definition.id === prefix + '.' + id)
    .map(t => bareName(tagVariableValue(t.entry, variable)).trim().toLowerCase()).filter(Boolean)
  if (prefix === 'flaw' && values('if-x', 'X').some(x => values('if-not-x', 'X').includes(x)))
    warnings.add('[If X] and [If Not X] contradict each other for the same condition.')
  if (values('over-n-10-wounded', 'N').some(n => values('under-n-10-wounded', 'N').some(m => Number(n) > Number(m))))
    warnings.add('The Over and Under Wounded requirements have no overlap.')
  // If Success and If Failure can both hold for distinct effects. Initial
  // results are exclusive. Do not infer narrative trigger or targeting legality.
  if (prefix === 'restriction') {
    const same = values('use-n-x', 'X').some(x => values('if-x', 'X').includes(x))
    if (same) warnings.add('[Use N X] and [If X] are incompatible for the same Boon.')
    const onlySelf = definitions.has('range.self-only') || (definitions.has('range.self') &&
      !linked.some(t => t.definition.category === 'Range' && t.definition.id !== 'range.self'))
    if (onlySelf) {
      if (definitions.has('restriction.others') && !definitions.has('range.self-only'))
        warnings.add('[Others] cannot be used with [Self] as the only Range.')
      // Restriction Tags → Wounded. With only the user as target, Damage
      // cannot be both zero and above a positive fraction of a positive threshold.
      if (definitions.has('restriction.if-target-not-wounded') &&
          values('over-n-10-wounded', 'N').some(n => Number(n) > 0))
        warnings.add('[If Target Not Wounded] contradicts a positive Over Wounded requirement when targeting only yourself with a positive Defeat Threshold.')
      if (definitions.has('restriction.if-target-wounded') &&
          values('under-n-10-wounded', 'N').some(n => Number(n) === 0))
        warnings.add('[If Target Wounded] contradicts [Under 0% Wounded] when targeting only yourself.')
      for (const status of ['wounded', 'defeated']) {
        for (const negative of [true, false]) {
          const self = definitions.get('restriction.if-' + (negative ? 'not-' : '') + status)
          const target = definitions.get('restriction.if-target-' + (negative ? '' : 'not-') + status)
          if (self && target) warnings.add(tagName(self.label) + ' contradicts ' + tagName(target.label) + ' when targeting only yourself.')
        }
      }
      if (definitions.has('restriction.reactive') && definitions.has('restriction.source-only'))
        warnings.add('[Reactive] and [Initiator Only] contradict each other when targeting only yourself.')
      if (definitions.has('restriction.if-not-targeted') && definitions.has('restriction.recipient-only'))
        warnings.add('[If Not Targeted] and [Recipient Only] contradict each other when targeting only yourself.')
    }
  }
  const overHundred = linked.some(({ entry, definition }) =>
    definition.id === `${prefix}.over-n-10-wounded` && /^\+?0*10$/.test(tagVariableValue(entry, 'N')),
  )
  if (overHundred) {
    for (const id of ['if-defeated', 'if-not-defeated']) {
      const condition = definitions.get(`${prefix}.${id}`)
      if (condition) warnings.add(`${tagName(condition.label)} is incompatible with [Over 100% Wounded].`)
    }
  }
}

function checkRequiredTags(pack: ReferencePack, definitions: ReadonlyMap<string, ReferenceTag>, warnings: Set<string>) {
  for (const [subject, ...groups] of requiredTags) {
    const definition = definitions.get(subject)
    if (!definition) continue
    for (const group of groups) {
      if (group.some((id) => definitions.has(id))) continue
      const labels = new Set(group.map((id) => tagName(pack.tags.find((tag) => tag.id === id)?.label ?? id)))
      warnings.add(`Confirm ${tagName(definition.label)} has ${[...labels].join(' or ')} on the same Skill.`)
    }
  }
}

// Skill Tags → Function, Effect, Opposition, Trigger, Range, Boon and Expertise Tags.
const requiredCategories: Record<SkillFunction, readonly (readonly TagCategory[])[]> = {
  Action: [['Effect'], ['Range']],
  Reaction: [['Trigger'], ['Opposition', 'Effect'], ['Range']],
  Passive: [['Boon']],
  Independent: [],
  Expertise: [['Expertise']],
}

// Additional constraints stated in the individual Unique, Restriction and Reward rules.
export const requiredFunctions = new Map<string, SkillFunction>([
  ['unique.deployment', 'Action'],
  ['unique.activated', 'Passive'],
  ['unique.permanent', 'Passive'],
  ['unique.stackable', 'Passive'],
  ['restriction.x-activation', 'Passive'],
  ['reward-restriction.no-reset', 'Passive'],
])

export function skillWarnings(pack: ReferencePack, skill: Skill, subordinate = false): string[] {
  if (!supportsChecks(pack)) return []
  const warnings = new Set<string>()
  const { function: kind, tags } = skill
  const linked = checkTags(pack, tags, warnings)
  const definitions = new Map(linked.map(({ definition }) => [definition.id, definition]))
  const hasCategory = (...categories: TagCategory[]) => tags.some(({ category }) => category && categories.includes(category))

  for (const categories of requiredCategories[kind]) {
    if (!hasCategory(...categories)) warnings.add(`[${kind}] requires ${categories.join(' or ')}.`)
  }
  for (const { category } of tags) {
    if (category && !categoryOrder[kind].includes(category)) {
      warnings.add(`[${kind}] does not allow ${category} Tags.`)
    }
  }
  for (const definition of definitions.values()) {
    const label = tagName(definition.label)
    const required = requiredFunctions.get(definition.id)
    if (required && required !== kind) warnings.add(`${label} requires [${required}].`)
    else if ((!definition.contexts.includes('Skill') && !definition.contexts.includes('Reward')) ||
      (definition.functions && !definition.functions.includes(kind))) warnings.add(`${label} is unavailable on [${kind}].`)
  }
  if (linked.some(({ entry, definition }) => definition.contexts.includes('Reward') && !entry.creditConfirmed)) {
    warnings.add('Reward Tags require an approved Reward build or explicit GM approval.')
  }
  if (kind === 'Expertise') {
    if (hasCategory('Unique', 'Restriction')) warnings.add('[Expertise] requires GM approval for Unique or Restriction Tags.')
    if (tags.filter(({ category }) => category === 'Expertise').length > 1) {
      warnings.add('[Expertise] allows only one Expertise Tag.')
    }
  }

  // Skill Tags → Effect, Damage, Bane and Boon Tags.
  if (definitions.has('effect.attack') && !hasCategory('Damage', 'Bane')) {
    warnings.add('[Attack] requires a Damage or Bane Tag.')
  }
  if (hasCategory('Damage', 'Bane') && !definitions.has('effect.attack')) {
    warnings.add('Confirm [Attack] for Damage or Bane Tags.')
  }
  if (definitions.has('effect.bolster') && !hasCategory('Boon')) warnings.add('[Bolster] requires a Boon Tag.')
  if (kind !== 'Passive' && hasCategory('Boon') && !definitions.has('effect.bolster')) {
    warnings.add('Confirm [Bolster] for Boon Tags on a non-Passive Skill.')
  }
  // Skill Tags → Unique, Restriction and Range Tags. Skill Rules → Independent Skills.
  if (definitions.has('unique.interpose') && !hasCategory('Opposition')) warnings.add('[Interpose] requires an Opposition Tag.')
  if (kind !== 'Passive' && !definitions.has('restriction.automatic') &&
      (definitions.has('restriction.if-defeated') || definitions.has('restriction.if-not-defeated'))) {
    warnings.add('[If Defeated] and [If Not Defeated] require [Passive] or [Automatic].')
  }
  if (definitions.has('restriction.automatic') && tags.filter(({ category }) => category === 'Damage').length > 1) {
    warnings.add('[Automatic] allows at most one Damage Tag.')
  }
  if (definitions.has('range.self-only') && tags.filter(({ category }) => category === 'Range').length > 1) {
    warnings.add('[Self Only] cannot be combined with another Range Tag.')
  }
  if (subordinate && (definitions.has('unique.shared') || definitions.has('unique.shared-only'))) {
    warnings.add('[Shared] and [Shared Only] cannot be built as subordinate Skills.')
  }
  checkRequiredTags(pack, definitions, warnings)
  checkConflicts(linked, 'restriction', warnings)
  return [...warnings]
}

export function flawWarnings(pack: ReferencePack, flaw: Flaw, skills?: readonly Skill[], subordinate = false): string[] {
  if (!supportsChecks(pack)) return []
  const warnings = new Set<string>()
  // Creating Flaws and Flaw Tags require one Bane Tag. Build holds one Bane slot.
  if (!flaw.bane?.label.trim()) warnings.add('A Flaw requires one Bane Tag.')
  const tags = flaw.bane ? [...flaw.tags, flaw.bane] : flaw.tags
  const linked = checkTags(pack, tags, warnings)
  for (const { definition } of linked) {
    if (!definition.contexts.includes('Flaw')) {
      warnings.add(`${tagName(definition.label)} is unavailable on a Flaw.`)
    }
  }
  checkConflicts(linked, 'flaw', warnings)
  if (skills) {
    const issue = inheritanceIssue(flaw, skills, subordinate)
    if (issue) warnings.add(issue)
    for (const warning of summonWarnings(flaw, skills)) warnings.add(warning)
  }
  return [...warnings]
}

// Full-sheet imports keep the original entries so an older build can be repaired.
export function sheetFlawWarnings(pack: ReferencePack, sheet: Pick<CharacterSheet, 'skills' | 'flaws'>) {
  const messages = new Set<string>()
  function check(flaws: readonly Flaw[], skills: readonly Skill[], parent?: string) {
    for (const flaw of flaws) {
      if (!inheritedFlaw(flaw) && !flaw.tags.some(t => summonRules.includes(t.reference?.definitionId ?? ''))) continue
      for (const warning of flawWarnings(pack, flaw, skills, parent !== undefined)) {
        messages.add([parent, flaw.name, warning].filter(Boolean).join(' · '))
      }
    }
  }
  check(sheet.flaws, sheet.skills)
  for (const skill of sheet.skills) {
    if (skill.function === 'Independent' && skill.entity)
      check(skill.entity.flaws, skill.entity.skills, skill.name)
  }
  return [...messages]
}
