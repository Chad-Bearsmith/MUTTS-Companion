import { emptySheet } from '@mutts/core/domain/sheet'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { flawCost, incomingSkill, skillCost } from '@mutts/core/library/build-cost'
import { coreReference } from './official-rules.ts'

const validPoints = (points: number) => Number.isSafeInteger(points) && points >= 0

// Creating Skills and Creating Flaws. Reconstruct only investments that the
// normal Build calculation can turn back into the printed base value.
export function deriveTextInvestments(sheet: CharacterSheet) {
  const notes: string[] = []
  for (const stat of [sheet.health, sheet.stamina]) {
    if (stat.buildPoints === null && stat.total !== null) {
      stat.buildPoints = stat.total
      stat.total = null
    }
  }
  for (const skill of sheet.skills) {
    if (skill.function === 'Independent' && skill.entity) {
      const { skills, flaws } = skill.entity
      notes.push(...deriveTextInvestments({ ...emptySheet(), skills, flaws }))
    }
    Object.assign(skill, incomingSkill(coreReference, skill))
    if (skill.buildPoints !== null) continue
    const printed = skill.function === 'Passive' ? skill.magnitude : skill.total
    if (printed === null) continue
    const cost = skillCost(coreReference, skill)
    const investment = skill.function === 'Passive' ? printed * 5 + (skill.remainder ?? 0) : printed
    if (cost.total !== null && validPoints(investment + cost.total)) {
      const candidate = { ...skill, buildPoints: investment + cost.total }
      const result = skillCost(coreReference, candidate)
      if ((skill.function === 'Passive' ? result.staticMagnitude : result.skillTotal) === printed) {
        skill.buildPoints = candidate.buildPoints
        if (skill.function === 'Passive') { skill.magnitude = null; skill.remainder = null }
        else skill.total = null
        continue
      }
    }
    const unresolved = cost.lines.filter(line => line.note).map(line => line.label).join(', ')
    notes.push(skill.name + ' keeps its printed value. ' + (unresolved ? 'Review Tag costs in Build: ' + unresolved + '.' :
      cost.message ?? 'Review the BP investment in Build.'))
  }
  for (const flaw of sheet.flaws) {
    if (flaw.flawPoints !== null || flaw.magnitude === null) continue
    const cost = flawCost(coreReference, flaw)
    const points = cost.total === null ? null : cost.total + flaw.magnitude * 5
    if (points !== null && validPoints(points) && flawCost(coreReference, { ...flaw, flawPoints: points }).staticMagnitude === flaw.magnitude) {
      flaw.flawPoints = points
      flaw.magnitude = null
    } else notes.push(flaw.name + ' keeps its printed Magnitude. Review the Flaw Point cost in Build.')
  }
  return notes
}
