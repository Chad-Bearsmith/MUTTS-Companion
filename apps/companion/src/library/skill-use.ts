import {removalReceipt} from './removal.ts'
import type { IndependentSkill, Skill } from '@mutts/core/domain/sheet'
import { editEntity, entityPlay } from '@mutts/core/domain/play'
import type { CombatDeclaration, Effect, EntityPlay, PaidSkillUse, PlayState } from '@mutts/core/domain/play'
import { sourceCondition } from '@mutts/core/library/automatic-play'
import { findLinkedTag, tagVariableValue } from '@mutts/core/library/reference'
import { splitAPRange, independentPools } from '@mutts/core/library/skill-trackers'
import { conditionPin, coreConditions, coreReference } from '@mutts/core/library/official-rules'
import { groupMagnitude, isEffectActive } from '@mutts/core/library/skill-totals'
import { bareName, effectDisplayName, tagDisplayName } from '@mutts/core/domain/bound-name'

function linked(skill: Skill) {
  return skill.tags.map(tag => ({ tag, id: findLinkedTag(coreReference, tag)?.id }))
}

export function paymentPools(owner?: IndependentSkill) {
  if(!owner)return ['parent']
  const {own,parent}=independentPools(coreReference,owner)
  return [...(parent?['parent']:[]),...(own?['own']:[])]
}

// Action Points, Independent Skills, Unique Tags and Restriction Tags (docs/RULES.md).
export function skillCostPlan(skill: Skill, play: PlayState, owner: IndependentSkill | undefined, payment: string, pool: string) {
  const tags = linked(skill)
  const state = entityPlay(play, owner?.id)
  const has = (key: string) => tags.some(({ id }) => id === key)
  const automatic = has('restriction.automatic')
  const innate = skill.function === 'Reaction' && has('unique.innate')
  const free = has('unique.n-free')
  const deployment = skill.function === 'Action' && has('unique.deployment')
  const deploymentSpent = state.skillUses?.some(use => use.id === skill.id && use.deploymentSpent)
  const pools = paymentPools(owner)
  const poolId = pool === 'own' ? owner?.id : undefined
  const payer = entityPlay(play, poolId)
  const counters = []
  const manual = []
  const boons = new Map<string, { name: string; sources: Effect[]; magnitude: number; cost: number }>()
  let damage = 0
  let points = 1
  let valid = true
  for (const { tag, id } of tags) {
    if (id === 'restriction.exhausting-n' || id === 'restriction.draining-n') {
      const n = Number(tagVariableValue(tag, 'N'))
      if (!Number.isSafeInteger(n) || n < 1) valid = false
      if (id === 'restriction.exhausting-n') points = n
      else damage = n
    }
    if (id === 'restriction.charges' || id === 'reward.uses' || (id === 'unique.n-free' && payment === 'free')) {
      const tracker = state.trackers.find(t => t.automatic && t.id === 'auto:' + skill.id + '/' + tag.id)
      if (!tracker || tracker.count < 1) valid = false
      counters.push({ id: tracker?.id, label: tagDisplayName(tag), count: tracker?.count ?? 0 })
    }
    if (id === 'restriction.use-n-x') {
      const name = bareName(tagVariableValue(tag, 'X')).replace(/\s+Boon$/i, '')
      const key = name.toLowerCase()
      const sources = state.effects.filter(e => e.kind === 'Boon' && !e.id.startsWith('environment/') &&
        isEffectActive(e) && bareName(effectDisplayName(e)).toLowerCase() === key)
      const magnitude = sources[0]?.automation?.stacking === 'sum'
        ? sources.reduce((sum, e) => sum + e.current, 0) : groupMagnitude(sources)
      const amount = Number(tagVariableValue(tag, 'N'))
      const cost = (boons.get(key)?.cost ?? 0) + amount
      if (!key || !Number.isSafeInteger(amount) || amount < 1 || magnitude < cost) valid = false
      boons.set(key, { name, sources, magnitude, cost })
    }
    if (id?.includes('.cooldown-')) manual.push(tagDisplayName(tag))
  }
  if (innate || payment === 'free' || payment === 'deployment') points = 0
  const canAct = !state.defeated || (innate && automatic)
  const parentAvailable = !owner || !play.root.defeated || pool === 'own' || (innate && automatic)
  const split = points > 1 && pools.length === 2 && !play.root.defeated
    ? splitAPRange(points, state.ap ?? 0, play.root.ap ?? 0) : null
  const ownShare = pool.startsWith('split/') ? Number(pool.slice(6)) : null
  const funded = ownShare === null ? pools.includes(pool) && (payer.ap ?? 0) >= points
    : split && Number.isSafeInteger(ownShare) && ownShare >= split.min && ownShare <= split.max
  const available = valid && Number.isSafeInteger(state.damage + damage) && canAct && parentAvailable && !!funded &&
    (payment === 'ap' || payment === 'critical' || (payment === 'free' && free) || (payment === 'deployment' && deployment && !deploymentSpent))
  return { automatic, boons: [...boons.values()], poolId, split, ownShare, ap: payer.ap ?? 0, points: payment === 'critical' ? 0 : points, damage, counters, manual, free, deployment, deploymentSpent, available }
}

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
  let paid = plan.points ? editEntity(play, plan.poolId, state => ({ ...state, ap: (state.ap ?? 0) - (plan.points - (plan.ownShare ?? 0)) })) : play
  const ownShare = plan.points ? plan.ownShare ?? 0 : 0
  if (ownShare) paid = editEntity(paid, owner?.id, state => ({ ...state, ap: (state.ap ?? 0) - ownShare }))
  return editEntity(paid, owner?.id, state => replaceUse({ ...state, damage: state.damage + plan.damage,
    effects: state.effects.flatMap(effect => {
      const payment = plan.boons.find(b => b.sources.some(source => source.id === effect.id))
      if (!payment) return [effect]
      const current = Math.max(0, effect.current - payment.cost)
      return current || effect.static ? [{ ...effect, current }] : []
    }),
    trackers: state.trackers.map(t => plan.counters.some(c => c.id === t.id) ? { ...t, count: t.count - 1 } : t) }, use))
}
