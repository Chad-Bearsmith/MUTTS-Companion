import type { Improvement } from '../domain/play.ts'
import type { CharacterSheet } from '../domain/sheet.ts'
import { sheetUniversalTotal, universalTotal } from './skill-totals.ts'
import { trainingCost } from './training.ts'

// SRD 35 · Skill Advancement. Only the Character's own Universal Skills share a mark.
export const universalIds = ['health', 'stamina'] as const
export type UniversalId = typeof universalIds[number]
export function isUniversalId(id: string): id is UniversalId {
  return id === 'health' || id === 'stamina'
}

export function universalStatus(marks: readonly Improvement[]) {
  const pair = marks.filter(mark => isUniversalId(mark.skillId))
  // Older sheets may have a single mark or an award already recorded for one member.
  return pair.find(mark => mark.status === 'resolved')?.status ?? pair[0]?.status
}

function label(id: UniversalId) {
  return id === 'health' ? 'Health' : 'Stamina'
}

export function markUniversals(marks: Improvement[], marked: boolean): Improvement[] {
  if (universalStatus(marks) === 'resolved') return marks
  const other = marks.filter(mark => !isUniversalId(mark.skillId))
  if (marked) for (const skillId of universalIds) other.push({ skillId, name: label(skillId), status: 'pending' })
  return other
}

// A review row only. Keep both portable IDs and never store a third Skill.
export const universalRow = { key: 'universal', label: 'Universal Skills', skillId: 'universal' } as const

export function universalAdvancement(sheet: CharacterSheet) {
  const choices = universalIds.map(skillId => {
    const before = universalTotal(sheet[skillId])
    const target = sheetUniversalTotal(sheet, skillId)
    const problem = before === null || before < 0 || !Number.isSafeInteger(before + 5) || !Number.isSafeInteger(target)
    return { skillId, before, target, label: label(skillId), problem }
  })
  const [health, stamina] = choices
  const before = health.before === null || stamina.before === null ? null : health.before + stamina.before
  return { choices, before, price: trainingCost(before), problem: choices.every(row => row.problem) }
}

export function chooseUniversal(sheet: CharacterSheet, id: string) {
  const row = universalAdvancement(sheet).choices.find(choice => choice.skillId === id)
  if (!row || row.problem) throw new Error('Choose Health or Stamina with a valid Skill Total before Improvement.')
  return row
}
