export const skillFunctions = ['Action', 'Reaction', 'Passive', 'Independent', 'Expertise'] as const
export type SkillFunction = typeof skillFunctions[number]

export const tagCategories = [
  'Trigger', 'Opposition', 'Effect', 'Damage', 'Bane', 'Boon', 'Unique', 'Restriction', 'Range',
  'Independent', 'Expertise', 'Flaw',
] as const
export type TagCategory = typeof tagCategories[number]

export interface ManualTag {
  id: string
  label: string
  category: TagCategory | null
  variables: { name: string; value: string }[]
}

interface SkillFields {
  id: string
  name: string
  description: string
  buildPoints: number | null
  tags: ManualTag[]
}

export type SubordinateSkill = SkillFields & (
  | { function: 'Passive'; magnitude: number | null; remainder: number | null }
  | { function: Exclude<SkillFunction, 'Passive' | 'Independent'>; total: number | null }
)

export interface IndependentSkill extends SkillFields {
  function: 'Independent'
  total: number | null
  entity?: IndependentBuild
}

export type Skill = SubordinateSkill | IndependentSkill

export interface Flaw {
  id: string
  name: string
  description: string
  flawPoints: number | null
  magnitude: number | null
  tags: ManualTag[]
  bane: ManualTag | null
}

export interface UniversalSkill {
  total: number | null
  buildPoints: number | null
}

export interface IndependentBuild {
  skills: SubordinateSkill[]
  flaws: Flaw[]
  flawAllowance: number | null
}

export function emptyIndependentBuild(): IndependentBuild {
  return { skills: [], flaws: [], flawAllowance: null }
}

export interface CharacterSheet {
  description: string
  health: UniversalSkill
  stamina: UniversalSkill
  skills: Skill[]
  flaws: Flaw[]
}

export function emptySheet(): CharacterSheet {
  return {
    description: '',
    health: { total: null, buildPoints: null },
    stamina: { total: null, buildPoints: null },
    skills: [],
    flaws: [],
  }
}

// docs/RULES.md → Skill Rules → Creating [Passive] Skills (label order).
export const categoryOrder: Record<SkillFunction, readonly TagCategory[]> = {
  Action: ['Effect', 'Damage', 'Bane', 'Boon', 'Unique', 'Restriction', 'Range'],
  Reaction: ['Trigger', 'Opposition', 'Effect', 'Damage', 'Bane', 'Boon', 'Unique', 'Restriction', 'Range'],
  Passive: ['Unique', 'Restriction', 'Boon'],
  Independent: ['Independent'],
  Expertise: ['Expertise', 'Unique', 'Restriction'],
}

export function orderTags(tags: readonly ManualTag[], order: readonly TagCategory[]): ManualTag[] {
  function rank(category: TagCategory | null) {
    const index = category === null ? -1 : order.indexOf(category)
    return index === -1 ? order.length : index
  }
  return [...tags].sort((a, b) => rank(a.category) - rank(b.category))
}
