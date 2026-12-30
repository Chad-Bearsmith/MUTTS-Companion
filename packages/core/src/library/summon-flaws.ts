import { bareName } from '../domain/bound-name.ts'
import type { PlayState } from '../domain/play.ts'
import type { CharacterSheet, Flaw, ManualTag, Skill } from '../domain/sheet.ts'

export const summonRules = ['flaw.n-per-summon','flaw.n-when-summon','flaw.n-when-summon-x','flaw.n-while-summon-x']
const inheritance = ['flaw.inherited','flaw.inherited-only']
const rule = (tag: ManualTag) => tag.reference?.packId === 'mutts.core' ? tag.reference.definitionId : ''
const variable = (tag: ManualTag, name: string) => tag.variables.find(v => v.name === name)?.value ?? ''
export const summonBinding = (id?: string) => id === 'flaw.n-when-summon-x' || id === 'flaw.n-while-summon-x'
export const temporarySummon = (id?: string) => id === 'flaw.n-per-summon' || id === 'flaw.n-while-summon-x'

export function summonConflict(id: string, tags: readonly ManualTag[]) {
  const blocked = inheritance.includes(id) ? summonRules : summonRules.includes(id) ? inheritance : []
  return tags.some(tag => blocked.includes(rule(tag)))
}

export function isSummonSkill(skill: Skill) {
  return skill.function === 'Independent' && skill.tags.some(t =>
    rule(t) === 'independent.summon')
}

// Only migrate name-only bindings when the name identifies exactly one eligible Skill.
// A deleted ID must never silently start following a different Skill with the same name.
export function boundSummon(tag: ManualTag, skills: readonly Skill[]) {
  const id = tag.whenTarget?.id
  const x = bareName(variable(tag,'X')).toLowerCase()
  const matches = skills.filter(s => isSummonSkill(s) && (id ? s.id === id : x && bareName(s.name).toLowerCase() === x))
  return matches.length === 1 ? matches[0] : undefined
}

export function summonWarnings(flaw: Flaw, skills: readonly Skill[]) {
  const warnings = new Set<string>()
  const seen = new Set<string>()
  for (const tag of flaw.tags) {
    const id = rule(tag)
    if (!summonRules.includes(id)) continue
    const skill = summonBinding(id) && boundSummon(tag, skills)
    if (summonBinding(id)) {
      if (!skill) warnings.add('Choose a specific [Independent] [Summon] Skill for X. The selection is missing or ambiguous.')
    } else if (skills.filter(isSummonSkill).length < 2) {
      warnings.add('At least two [Independent] [Summon] Skills are required to earn Flaw Points.')
    }
    const key = skill ? id + '/' + skill.id : id
    if (seen.has(key)) warnings.add('Use each Summon Flaw Tag only once per distinct Skill. Changing N does not make a new choice.')
    seen.add(key)
  }
  return [...warnings]
}

export function temporaryMagnitude(flaw: Flaw, skills: readonly Skill[], deployed: readonly string[] = []) {
  const ids = new Set(skills.filter(s => isSummonSkill(s) && deployed.includes(s.id)).map(s => s.id))
  let total = 0
  for (const tag of flaw.tags) {
    const id = rule(tag)
    if (!temporarySummon(id)) continue
    const n = Number(variable(tag,'N'))
    if (!Number.isSafeInteger(n) || n <= 0) continue
    total += n * (summonBinding(id) ? Number(ids.has(boundSummon(tag,skills)?.id ?? '')) : ids.size)
  }
  return total
}

// A placement can include non-Summon Independents. Scene tokens are never deployments.
export function withSummons(play: PlayState, sheet: CharacterSheet,
  children?: Record<string, number | null>) {
  const ids = children ? sheet.skills.filter(s => isSummonSkill(s) && children[s.id] != null).map(s => s.id) : []
  if (!ids.length && !play.root.summons) return play
  const root = {...play.root}
  if (ids.length) root.summons = ids
  else delete root.summons
  return {...play,root}
}
