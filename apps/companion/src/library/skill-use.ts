import {removalReceipt} from './removal.ts'
import type { IndependentSkill, Skill } from '@mutts/core/domain/sheet'
import { editEntity, entityPlay } from '@mutts/core/domain/play'
import type { CombatDeclaration, Effect, EntityPlay, PaidSkillUse, PlayState } from '@mutts/core/domain/play'
import { sourceCondition } from '@mutts/core/library/automatic-play'
import { conditionPin, coreConditions, coreReference } from '@mutts/core/library/official-rules'
import { linked, skillCostPlan, spendPlan } from '@mutts/core/library/skill-payment'
export { paymentPools, skillCostPlan } from '@mutts/core/library/skill-payment'

export function replaceUse(state: EntityPlay, use: PaidSkillUse) {
  return { ...state, skillUses: [...(state.skillUses ?? []).filter(prior => prior.id !== use.id), use] }
}

export function skillEffectOptions(skill: Skill): Effect[] {
  const options: Effect[] = []
  for (const { tag, id } of linked(skill)) {
    // Older TXT imports can retain an exact catalog name as an uncategorized manual Tag.
    const matches = tag.category === null && !tag.reference
      ? coreConditions.conditions.filter(condition => condition.label.toLowerCase() === tag.label.trim().toLowerCase()) : []
    const exact = matches.length === 1 ? matches[0] : undefined
    const kind = exact?.kind ?? tag.category
    if (kind !== 'Boon' && kind !== 'Bane') continue
    // Delayed effects have their own timing and stay under table control.
    if (id?.endsWith('.delayed-n-x')) continue
    const { name, definition, variable } = exact ? { name: exact.label, definition: exact, variable: undefined }
      : sourceCondition(tag, kind, coreReference, coreConditions)
    options.push({ id: tag.id, name, kind, source: skill.name, current: 0, baseline: null, active: true, static: false,
      ...(variable && { variable }), ...(definition && { catalog: { ...conditionPin, definitionId: definition.id },
        ...(definition.automation && { automation: definition.automation }) }) })
  }
  return options
}

export function skillRange(skill: Skill) {
  const tags = linked(skill)
  const ranges = tags.filter(({ tag }) => tag.category === 'Range')
  const self = ranges.length > 0 && ranges.every(({ id }) => id === 'range.self' || id === 'range.self-only')
  const others = tags.some(({ id }) => id === 'restriction.others') || (ranges.length > 0 && ranges.every(({ id }) => id?.startsWith('range.distance-')))
  return self ? 'self' : others ? 'others' : 'any'
}

export function paySkill(play: PlayState, skill: Skill, owner: IndependentSkill | undefined, payment: string, pool: string, combat?:CombatDeclaration, removal?:PaidSkillUse['removal']) {
  const plan = skillCostPlan(skill, play, owner, payment, pool)
  const prior = entityPlay(play, owner?.id).skillUses?.find(use => use.id === skill.id)
  if (!plan.available || (prior && !prior.result)) throw new Error('This use cannot be paid. Review the current resources.')
  const options = skillEffectOptions(skill)
  let use: PaidSkillUse = { id: skill.id, range: skillRange(skill), options,...(removal&&{removal}),
    ...((payment === 'deployment' || prior?.deploymentSpent) && { deploymentSpent: true }),
    ...(combat && {combat}),
    ...(!removal && !combat?.remaining.length && !options.length && { result: { title: 'Cost Paid', detail: 'Resolve this Skill at the table.' } }) }
  if(removal?.pending?.length===0 && !removal.delay)use=removalReceipt(use,'',true,removal.targets.length?'No conditions selected':'Handled at Table')
  return editEntity(spendPlan(play, owner, plan), owner?.id, state => replaceUse(state, use))
}
