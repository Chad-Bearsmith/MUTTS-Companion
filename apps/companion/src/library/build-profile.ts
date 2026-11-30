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

// R27: dedicated pools first, then general BP, then earned Flaw BP.
export function allocateBuildBP(sheet: CharacterSheet, caps: { expertise?: number; defend?: number; general: number; flaws: number }) {
  const invested = spentSkillBP(sheet.skills)
  const expertise = Math.min(caps.expertise ?? 0, spentSkillBP(sheet.skills.filter((skill) => skill.function === 'Expertise')))
  const defend = Math.min(caps.defend ?? 0, spentSkillBP(sheet.skills.filter((skill) => skill.function !== 'Expertise' && isDefendSkill(skill))))
  const general = Math.min(caps.general, invested - expertise - defend)
  const earned = earnedFlawBP(sheet.flaws, caps.flaws)
  const flaws = Math.min(earned, invested - expertise - defend - general)
  return {
    spent: { expertise, defend, general, flaws },
    remaining: {
      expertise: (caps.expertise ?? 0) - expertise, defend: (caps.defend ?? 0) - defend,
      general: caps.general - general, flaws: earned - flaws,
    },
    uncovered: invested - expertise - defend - general - flaws,
  }
}
