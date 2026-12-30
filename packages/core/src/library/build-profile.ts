import { flawCost, flawStaticMagnitude } from './build-cost.ts'
import { coreReference } from './official-rules.ts'
import { inheritanceIssue, summonConflict, summonWarnings } from './summon-flaws.ts'
import { universalTotal } from './skill-totals.ts'
import type { CharacterSheet, IndependentBuild, Skill } from '../domain/sheet.ts'

// Character Creation Packages, Basic Enemy Build Points, and Flaw Points.
export function earnedFlawBP(flaws: CharacterSheet['flaws'], cap: number, skills: readonly Skill[] = []) {
  return Math.min(cap, flaws.reduce((sum, flaw) => {
    const cost = flawCost(coreReference,flaw)
    if (cost.invalidAllocation || inheritanceIssue(flaw,skills)) return sum
    const growth = flaw.tags.filter(t => t.reference?.packId === 'mutts.core' && t.reference.definitionId.startsWith('flaw.n-'))
    if (growth.length) {
      if (summonWarnings(flaw,skills).length || growth.some(t => summonConflict(t.reference!.definitionId,flaw.tags))) return sum
      const base = flawStaticMagnitude(flaw,cost)
      if ((base ?? 0) < 5 && !growth.some(t => Number(t.variables.find(v => v.name === 'N')?.value) >= 5)) return sum
    }
    return sum + (flaw.flawPoints ?? 0)
  }, 0))
}

export function spentSkillBP(skills: readonly Skill[]) {
  return skills.reduce((sum, skill) => sum + (skill.buildPoints ?? 0), 0)
}

// Building Flaws for an Independent Skill. The creation award is fixed separately
// from both current Health BP and the current total of subordinate Flaw Points.
export function independentInvestments(entity: IndependentBuild) {
  return {
    skillBP: spentSkillBP(entity.skills),
    flawPoints: entity.flaws.reduce((sum, flaw) => sum + (flaw.flawPoints ?? 0), 0),
  }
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
  const earned = earnedFlawBP(sheet.flaws, caps.flaws, sheet.skills)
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


// Enemy Rules → Basic Enemy Build Points.
const basicBudgets = {
  Foe: { universal: 100, min: 20, max: 80, expertise: 100, general: 300, skillMax: 100, flaws: 100 },
  Elite: { universal: 125, min: 25, max: 100, expertise: 125, general: 500, skillMax: 125, flaws: 250 },
  Boss: { universal: 150, min: 30, max: 120, expertise: 150, general: 750, skillMax: 150, flaws: 450 },
}

// Character Creation Packages → Flexible Basic Package and Well-Rounded Basic Package.
export function characterBudget(sheet: CharacterSheet) {
  const flexible = sheet.creationPackage === 'Flexible Basic Package'
  if (!flexible && sheet.creationPackage !== 'Well-Rounded Basic Package') return undefined
  return buildBudget(sheet, { universal: 100, expertise: flexible ? 0 : 200, defend: flexible ? 0 : 100,
    general: flexible ? 600 : 300, flaws: 200 })
}

export function enemyBudget(sheet: CharacterSheet) {
  const profile = sheet.enemyProfile ?? { tier: 'Basic', threat: 'Foe' }
  if (profile.tier !== 'Basic') return undefined
  return buildBudget(sheet, { ...basicBudgets[profile.threat] })
}

type BudgetCaps = { universal: number; expertise: number; defend?: number; general: number; flaws: number }

function buildBudget<Caps extends BudgetCaps>(sheet: CharacterSheet, caps: Caps) {
  const pools = allocateBuildBP(sheet, caps)
  const universal = (universalTotal(sheet.health) ?? 0) + (universalTotal(sheet.stamina) ?? 0)
  return {
    caps, pools, universal,
    universalRemaining: Math.max(0, caps.universal - universal),
    overBudget: pools.uncovered + Math.max(0, universal - caps.universal),
  }
}
