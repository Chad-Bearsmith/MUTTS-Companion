import type { IndependentSkill, Skill } from '../domain/sheet.ts'
import { coreReference } from './official-rules.ts'
import { findLinkedTag } from './reference.ts'

// Skill Rules → Independent Skills, Unique Tags → Shared and Shared Only.
// Return references to the build entries. The caller supplies the acting entity's play state.
export function isSharedSkill(skill: Skill, pack = coreReference) {
  return skill.function !== 'Independent' && skill.tags.some(tag => {
    const id = findLinkedTag(pack, tag)?.id
    return id === 'unique.shared' || id === 'unique.shared-only'
  })
}

export function availableSkills(parent: readonly Skill[], independent?: IndependentSkill, pack = coreReference) {
  if (independent) return [...(independent.entity?.skills ?? []), ...parent.filter(skill => isSharedSkill(skill, pack))]
  return parent.filter(skill => !skill.tags.some(tag => findLinkedTag(pack, tag)?.id === 'unique.shared-only'))
}
