import { skillAvailability } from '@mutts/core/library/skill-availability'
import {isId} from '@mutts/core/domain/sheet-validation'
import {removalReceipt} from './removal.ts'
import type { IndependentSkill, Skill } from '@mutts/core/domain/sheet'
import { editEntity, entityPlay } from '@mutts/core/domain/play'
import type { CombatDeclaration, Effect, EntityPlay, PaidSkillUse, PlayState } from '@mutts/core/domain/play'
import { sourceCondition } from '@mutts/core/library/automatic-play'
import { conditionPin, coreConditions, coreReference } from '@mutts/core/library/official-rules'
import { linked, skillCostPlan, spendPlan } from '@mutts/core/library/skill-payment'
export { paymentPools, skillCostPlan } from '@mutts/core/library/skill-payment'

export function replaceUse(state: EntityPlay, use: PaidSkillUse) {
  const prior = state.skillUses ?? []
  const same = (other: PaidSkillUse) => other.id === use.id && other.useId === use.useId
  const updated = prior.some(same) ? prior.map(row => same(row) ? use : row) : [use, ...prior]
  // Keep all unfinished uses and the latest receipt for this Skill.
  return { ...state, skillUses: updated.filter((row,i) => row.id !== use.id || !row.result ||
    i === updated.findIndex(candidate => candidate.id === use.id && candidate.result)) }
}

export function currentCooldown(state: EntityPlay, id: string) {
  return state.skillUses?.find(use => use.id === id)?.cooldownRound
}

export function pendingUse(state: EntityPlay, id: string, useId?: string) {
  // A legacy command with no use id must never resolve a newer payment.
  return state.skillUses?.find(use => use.id === id && !use.result && use.useId === useId)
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

export function paySkill(play: PlayState, skill: Skill, owner: IndependentSkill | undefined, payment: string, pool: string, combat?:CombatDeclaration, removal?:PaidSkillUse['removal'], useId?:string, round?:number, rollMode='Ordinary') {
  const plan = skillCostPlan(skill, play, owner, payment, pool)
  const state = entityPlay(play, owner?.id)
  const prior = state.skillUses?.find(use => use.id === skill.id)
  const status = skillAvailability(skill,state,round,currentCooldown(state, skill.id))
  if (useId !== undefined && (!isId(useId) || state.skillUses?.some(u => (u.useId ?? u.id) === useId)))
    throw new Error('This Skill use is already recorded.')
  if (status.locked) throw new Error('This Skill is on Cooldown until Round ' + status.ready + '.')
  if (!plan.available || (!useId && state.skillUses?.some(u => u.id === skill.id && !u.result))) throw new Error('This use cannot be paid. Review the current resources.')
  const options = skillEffectOptions(skill)
  const cooldownRound = status.cooldown && round ? round : prior?.cooldownRound
  if(!['Ordinary','Advantage','Disadvantage'].includes(rollMode)) throw new Error('Choose a valid Roll Mode.')
  const paymentReceipt=[plan.points+' AP paid',...plan.counters.map(c=>c.label+' '+c.count+' → '+(c.count-1)),
    ...plan.boons.map(b=>b.name+' −'+b.cost),plan.damage?'Damage +'+plan.damage:''].filter(Boolean).join(' · ')
  let use: PaidSkillUse = { id: skill.id, rollMode, paymentReceipt, ...(useId && {useId,sequence:(prior?.sequence ?? (prior ? 1 : 0))+1}),
    ...(round && {round}), ...(cooldownRound && {cooldownRound}), range: skillRange(skill), options,...(removal&&{removal}),
    ...((payment === 'deployment' || prior?.deploymentSpent) && { deploymentSpent: true }),
    ...(combat && {combat}),
    ...(!removal && !combat?.remaining.length && !options.length && { result: { title: 'Cost Paid', detail: 'Resolve this Skill at the table.' } }) }
  if(removal?.pending?.length===0 && !removal.delay)use=removalReceipt(use,'',true,removal.targets.length?'No conditions selected':'Handled at Table')
  return editEntity(spendPlan(play, owner, plan), owner?.id, state => replaceUse(state, use))
}
