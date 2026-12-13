import { categoryOrder, type ManualTag, type SkillFunction } from '../domain/sheet.ts'
import { requiredTags } from './core-build-rules.ts'
import { requiredFunctions } from './build-warnings.ts'
import type { ReferenceTag } from './reference.ts'

// Skill Rules → Passive Skills. Only continuous effects, ownership and activation
// restrictions apply directly. X Activation's nested cost uses its own picker.
const passiveOptions = new Set([
  'unique.activated', 'unique.permanent', 'unique.stackable', 'unique.shared', 'unique.shared-only',
  'restriction.if-x', 'restriction.if-defeated', 'restriction.if-not-defeated', 'restriction.if-wounded',
  'restriction.if-not-wounded', 'restriction.over-n-10-wounded', 'restriction.under-n-10-wounded',
  'restriction.x-activation', 'reward-restriction.no-improvement', 'reward-restriction.no-reset',
  'reward-unique.attached-to-x', 'reward-unique.transferable',
])

export function buildTagChoice(tag: ReferenceTag, kind: SkillFunction, existing: readonly ManualTag[], subordinate: boolean) {
  if (tag.category === 'Function' || !categoryOrder[kind].includes(tag.category)) return false
  if (tag.functions && !tag.functions.includes(kind)) return false
  const required = requiredFunctions.get(tag.id)
  if (required && required !== kind) return false
  if (kind === 'Passive' && tag.category !== 'Boon' && !passiveOptions.has(tag.id) && !tag.functions?.includes('Passive')) return false
  const ids = new Set(existing.map(item => item.reference?.definitionId))
  if ((tag.id === 'unique.delay' && ids.has('restriction.delayed-n')) ||
      (tag.id === 'restriction.delayed-n' && ids.has('unique.delay'))) return false
  if (subordinate && ['unique.shared', 'unique.shared-only'].includes(tag.id)) return false
  if (tag.id === 'unique.interpose' && !existing.some(item => item.category === 'Opposition')) return false
  if (['restriction.if-defeated', 'restriction.if-not-defeated'].includes(tag.id) && kind !== 'Passive' && !ids.has('restriction.automatic')) return false
  if ((tag.category === 'Damage' || tag.category === 'Bane') && !ids.has('effect.attack')) return false
  if (tag.category === 'Boon' && kind !== 'Passive' && !ids.has('effect.bolster')) return false
  for (const [subject, ...groups] of requiredTags) {
    if (subject === tag.id) return groups.every(group => group.some(id => ids.has(id)))
  }
  return true
}
