import { bareName, tagDisplayName, effectDisplayName } from '@mutts/core/domain/bound-name'
import type { Effect } from '@mutts/core/domain/play'
import type { ManualTag, Skill, TagCategory } from '@mutts/core/domain/sheet'
import { skillFunctions } from '@mutts/core/domain/sheet'
import { coreConditions, coreReference } from '../library/core'
import type { ContentPack } from '@mutts/core/library/content-pack'
import type { ReferenceParameter, ReferenceTag } from '@mutts/core/library/reference'

export interface BindingOptions {
  skills: readonly Skill[]
  tags: readonly ManualTag[]
  effects: readonly Effect[]
  packs?: readonly ContentPack[]
  hasStamina: boolean
}

export const emptyBindingOptions: BindingOptions = { skills: [], tags: [], effects: [], hasStamina: true }

function tagNames(categories: readonly string[], { tags, packs = [], effects }: BindingOptions) {
  return [
    ...[...coreReference.tags, ...packs.flatMap((pack) => pack.tags)]
      .filter(({ category, label }) => categories.includes(category) && label !== 'Z').map(({ label }) => label),
    ...tags.filter(({ category }) => category && categories.includes(category)).map((tag) => bareName(tagDisplayName(tag))),
    ...effects.filter(({ kind }) => categories.includes(kind)).map(effectDisplayName),
    ...coreConditions.conditions.filter(({ kind, label }) => categories.includes(kind) && label !== 'Z').map(({ label }) => label),
  ]
}

// See Skill Tags → Tag Variables, the relevant Tag definitions, and Flaw Tags.
export function buildBindingNames(parameter: ReferenceParameter, definition: ReferenceTag, scope: BindingOptions) {
  const { id } = definition
  if (parameter.kind === 'integer') return []
  if (parameter.kind === 'tag') return tagNames(parameter.categories, scope)
  if (parameter.name !== 'X') return []
  if (id.endsWith('-x-function')) return skillFunctions.filter((kind) =>
    kind !== 'Independent' && (kind !== 'Passive' || id === 'bane.hinder-x-function' || id === 'boon.boost-x-function'))
  if (id.endsWith('-x-universal-or-category')) return [
    'Health', ...(scope.hasStamina ? ['Stamina'] : []), ...tagNames(['Trigger', 'Opposition', 'Effect', 'Expertise'], scope),
  ]
  if (id === 'restriction.use-n-x' || id === 'flaw-bane.erase-x' || id === 'flaw-bane.inactivate-x') return tagNames(['Boon'], scope)
  if (['restriction.if-x', 'restriction.if-target-x', 'restriction.if-recipient-x', 'restriction.if-source-x', 'flaw.if-x', 'flaw.if-not-x'].includes(id)) {
    return tagNames(['Bane', 'Boon'], scope)
  }
  if (id === 'reward-unique.attached-to-x') return scope.skills.filter(({ tags }) =>
    tags.some((tag) => bareName(tagDisplayName(tag)).toLowerCase() === 'transferable')).map(({ name }) => name)
  if (id === 'flaw-bane.hinder-x' || id === 'flaw-bane.misfortune-x') {
    return ['Health', ...(scope.hasStamina ? ['Stamina'] : []), ...scope.skills.map(({ name }) => name)]
  }
  if (id === 'flaw-bane.disable-x') return scope.skills.filter(({ function: kind }) => kind !== 'Independent').map(({ name }) => name)
  if (id.startsWith('flaw.n-when-x')) return scope.skills.map(({ name }) => name)
  if (id === 'flaw.n-when-summon-x') return scope.skills.filter(({ function: kind, tags }) =>
    kind === 'Independent' && tags.some(({ reference }) =>
      reference?.definitionId === 'independent.summon' || reference?.definitionId === 'independent.x-summon')).map(({ name }) => name)
  return []
}

// See Banes & Boons → Banes and Boons for the X binding in each condition.
const conditionCategories: Record<string, TagCategory[]> = {
  'condition.bane.amplify-x': ['Damage', 'Bane'],
  'condition.bane.amplify-remove-x': ['Boon'],
  'condition.bane.erase-x': ['Boon'],
  'condition.bane.inactivate-x': ['Boon'],
  'condition.bane.recurring-x': ['Damage'],
  'condition.bane.reduce-x': ['Boon'],
  'condition.bane.reduce-remove-x': ['Bane'],
  'condition.boon.amplify-x': ['Boon'],
  'condition.boon.amplify-remove-x': ['Bane'],
  'condition.boon.reduce-x': ['Damage', 'Bane'],
  'condition.boon.reduce-remove-x': ['Boon'],
}

export function conditionBindingNames(id: string, scope: BindingOptions, sources: readonly string[]) {
  const used = scope.effects.filter(({ catalog }) => catalog?.definitionId === id).map(({ variable }) => variable ?? '')
  if (id === 'condition.bane.controlled-by-x') return [...used, ...sources]
  const categories = conditionCategories[id]
  if (!categories) return used
  return [...used, ...tagNames(categories, scope)]
}

export function manualBindingNames(name: string, scope: BindingOptions) {
  return ['X', 'Y', 'Z'].includes(name.trim().toUpperCase()) ? [
    'Health', ...(scope.hasStamina ? ['Stamina'] : []),
    ...scope.skills.map(({ name }) => name),
    ...scope.tags.map((tag) => bareName(tagDisplayName(tag))),
    ...scope.effects.map(effectDisplayName),
  ] : []
}
