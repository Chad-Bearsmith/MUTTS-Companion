import type { SavedLayoutValue } from './sheet-layout.ts'
import type { CreationPackage, EnemyProfile, SheetType } from './sheet-type.ts'

export const skillFunctions = ['Action', 'Reaction', 'Passive', 'Independent', 'Expertise'] as const
// SRD 34 · Function bindings for Boost, Hinder, Fortune and Misfortune.
export const modifierFunctions = ['Action', 'Reaction', 'Expertise', 'Universal'] as const
export type SkillFunction = typeof skillFunctions[number]

export const tagCategories = [
  'Trigger', 'Opposition', 'Effect', 'Damage', 'Bane', 'Boon', 'Unique', 'Restriction', 'Range',
  'Independent', 'Expertise', 'Flaw',
] as const
export type TagCategory = typeof tagCategories[number]

export interface PackLock {
  packId: string
  contentVersion: string
  rulesRevision: string
}

export interface TagReference extends PackLock {
  definitionId: string
  snapshot: {
    label: string
    description: string
    section: string
    printedCost: string
    attribution: string
  }
}

export interface ManualTag {
  id: string
  label: string
  category: TagCategory | null
  variables: { name: string; value: string }[]
  whenTarget?: {kind:string; id?:string}
  nestedTag?: ManualTag
  cost?: number | null
  creditConfirmed?: boolean
  reference?: TagReference
}

interface SkillFields {
  id: string
  layoutList?: string
  name: string
  description: string
  buildPoints: number | null
  tags: ManualTag[]
  gmApprovedNegativeCost?: boolean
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
  layoutList?: string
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
  autonomousOverride?: boolean
  showStaticAddButtons?: boolean
  art?: string
}

export function emptyIndependentBuild(): IndependentBuild {
  return { skills: [], flaws: [], flawAllowance: null }
}

export const defaultFoundryToken = { actorLink: false, appendNumber: false }

export interface CharacterSheet {
  foundryToken?: typeof defaultFoundryToken
  layoutValues?: SavedLayoutValue[]
  sheetType?: SheetType
  enemyProfile?: EnemyProfile
  creationComplete?: true
  creationPackage?: CreationPackage
  description: string
  art?: string
  showStaticAddButtons?: boolean
  health: UniversalSkill
  stamina: UniversalSkill
  skills: Skill[]
  flaws: Flaw[]
}

export function packLockKey({ packId, contentVersion, rulesRevision }: PackLock): string {
  return `${packId}@${contentVersion}/${rulesRevision}`
}

export interface SheetTagUse {
  tag: ManualTag
  owner: Skill | Flaw
  independent?: IndependentSkill
  baneSlot: boolean
}

export function* sheetTagUses(sheet: CharacterSheet): Generator<SheetTagUse> {
  function* uses(build: CharacterSheet | IndependentBuild, independent?: IndependentSkill): Generator<SheetTagUse> {
    for (const skill of build.skills) {
      for (const tag of skill.tags) yield { tag, owner: skill, independent, baneSlot: false }
      if (skill.function === 'Independent' && skill.entity) yield* uses(skill.entity, skill)
    }
    for (const flaw of build.flaws) {
      for (const tag of flaw.tags) yield { tag, owner: flaw, independent, baneSlot: false }
      if (flaw.bane) yield { tag: flaw.bane, owner: flaw, independent, baneSlot: true }
    }
  }
  yield* uses(sheet)
}

export function sheetPackLocks(sheet: CharacterSheet): PackLock[] {
  const locks = new Map<string, PackLock>()
  for (const { tag } of sheetTagUses(sheet)) {
    for (let entry: ManualTag | undefined = tag; entry; entry = entry.nestedTag) {
      if (!entry.reference) continue
      const { packId, contentVersion, rulesRevision } = entry.reference
      locks.set(packLockKey(entry.reference), { packId, contentVersion, rulesRevision })
    }
  }
  return [...locks.values()]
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

export function orderTags(tags: readonly ManualTag[], order: readonly TagCategory[],
  categoryOf = (tag: ManualTag) => tag.category): ManualTag[] {
  function rank(category: TagCategory | null) {
    const index = category === null ? -1 : order.indexOf(category)
    return index === -1 ? order.length : index
  }
  return [...tags].sort((a, b) => rank(categoryOf(a)) - rank(categoryOf(b)))
}
