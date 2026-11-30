import type { CharacterSheet, Skill } from '../domain/sheet.ts'

// Character Creation Packages, Basic Enemy Build Points, and Flaw Points.
export function earnedFlawBP(flaws: CharacterSheet['flaws'], cap: number) {
  return Math.min(cap, flaws.reduce((sum, flaw) => sum + (flaw.flawPoints ?? 0), 0))
}

export function spentSkillBP(skills: readonly Skill[]) {
  return skills.reduce((sum, skill) => sum + (skill.buildPoints ?? 0), 0)
}

export function isDefendSkill(skill: Skill) {
  return skill.tags.some((tag) => tag.reference
    ? tag.reference.packId === 'mutts.core' && tag.reference.definitionId === 'opposition.defend'
    : tag.category === 'Opposition' && /^(?:defend|\[defend\])$/i.test(tag.label.trim()))
}
