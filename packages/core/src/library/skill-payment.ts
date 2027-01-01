import { canActWhileDefeated, skillRestriction } from './passive-conditions.ts'
import type { IndependentSkill, Skill } from '../domain/sheet.ts'
import { editEntity, entityPlay, type Effect, type PlayState } from '../domain/play.ts'
import { findLinkedTag, tagVariableValue } from './reference.ts'
import { splitAPRange, independentPools } from './skill-trackers.ts'
import { coreReference } from './official-rules.ts'
import { groupMagnitude, isEffectActive } from './skill-totals.ts'
import { bareName, effectDisplayName, tagDisplayName } from '../domain/bound-name.ts'

export function linked(skill: Skill) {
  return skill.tags.map(tag => ({ tag, id: findLinkedTag(coreReference, tag)?.id }))
}

export function paymentPools(owner?: IndependentSkill) {
  if(!owner)return ['parent']
  const {own,parent}=independentPools(coreReference,owner)
  return [...(parent?['parent']:[]),...(own?['own']:[])]
}

// Banes · Disable X. This is a one-point action, so no split is needed.
export function disablePools(play: PlayState, owner?: IndependentSkill) {
  if (entityPlay(play, owner?.id).defeated) return []
  return paymentPools(owner).flatMap(id => {
    const payer = entityPlay(play, id === 'own' ? owner?.id : undefined)
    if (payer.defeated || !payer.ap || payer.ap < 1) return []
    return [{ id, ap: payer.ap, label: (id === 'own' ? 'Independent' : 'Parent') + ' · ' + payer.ap + ' AP' }]
  })
}

// SRD · Use N X and multiple Magnitudes. A source reduced to zero also
// stops contributing its bonus to the effective Magnitude, even if Static.
export function boonMagnitude(sources: readonly Effect[], cost = 0) {
  const active = (cost ? sources.map(e => ({ ...e, current: Math.max(0, e.current - cost) })) : sources)
    .filter(isEffectActive)
  return active[0]?.automation?.stacking === 'sum'
    ? active.reduce((sum, e) => sum + e.current, 0) : groupMagnitude(active)
}

// Action Points, Independent Skills, Unique Tags and Restriction Tags (docs/RULES.md).
export function skillCostPlan(skill: Skill, play: PlayState, owner: IndependentSkill | undefined, payment: string, pool: string, activation = false, threshold?: () => number | null, outsideCombat = false) {
  const tags = linked(skill)
  const state = entityPlay(play, owner?.id)
  const has = (key: string) => tags.some(({ id }) => id === key)
  const automatic = has('restriction.automatic')
  const innate = skill.function === 'Reaction' && has('unique.innate')
  const free = has('unique.n-free')
  // [N Free] gained by Skill Stunting has no permanent tracker. A new stunt
  // instance on the same Skill draws from the same allowance this turn.
  const temporary = 'stuntedFreeId' in skill && tags.find(({tag,id}) =>
    id === 'unique.n-free' && tag.id === skill.stuntedFreeId)
  const spent = state.stuntedFreeUses?.find(row => row.skill === skill.id)?.spent ?? 0
  const allowance = temporary ? Number(tagVariableValue(temporary.tag,'N')) : 0
  const remaining = Number.isSafeInteger(allowance) ? allowance - spent : 0
  const stuntSpend = temporary && payment === 'free' ? {skill:skill.id,spent:spent+1} : undefined
  const deployment = skill.function === 'Action' && has('unique.deployment')
  const deploymentSpent = state.skillUses?.some(use => use.id === skill.id && use.deploymentSpent)
  const pools = paymentPools(owner)
  const poolId = pool === 'own' ? owner?.id : undefined
  const payer = entityPlay(play, poolId)
  const counters = []
  const manual = []
  const boons = new Map<string, { name: string; sources: Effect[]; magnitude: number; cost: number; after: number }>()
  let damage = 0
  let points = activation ? 0 : 1
  let valid = true
  for (const { tag, id } of tags) {
    if (id === 'restriction.exhausting-n' || id === 'restriction.draining-n') {
      const n = Number(tagVariableValue(tag, 'N'))
      if (!Number.isSafeInteger(n) || n < 1) valid = false
      if (id === 'restriction.exhausting-n') points = n
      else damage = n
    }
    if (id === 'restriction.charges' || id === 'reward.uses' || (id === 'unique.n-free' && payment === 'free')) {
      if (temporary && tag === temporary.tag) {
        if (remaining < 1) valid = false
        counters.push({id:undefined,label:tagDisplayName(tag),count:remaining})
        continue
      }
      const tracker = state.trackers.find(t => t.automatic && t.id === 'auto:' + skill.id + '/' + tag.id)
      if (!tracker || tracker.count < 1) valid = false
      counters.push({ id: tracker?.id, label: tagDisplayName(tag), count: tracker?.count ?? 0 })
    }
    if (id === 'restriction.use-n-x') {
      const name = bareName(tagVariableValue(tag, 'X')).replace(/\s+Boon$/i, '')
      const key = name.toLowerCase()
      const sources = state.effects.filter(e => e.kind === 'Boon' && !e.id.startsWith('environment/') &&
        isEffectActive(e) && bareName(effectDisplayName(e)).toLowerCase() === key)
      const magnitude = boonMagnitude(sources)
      const amount = Number(tagVariableValue(tag, 'N'))
      const cost = (boons.get(key)?.cost ?? 0) + amount
      if (!key || !Number.isSafeInteger(amount) || amount < 1 || magnitude < cost) valid = false
      boons.set(key, { name, sources, magnitude, cost, after: boonMagnitude(sources, cost) })
    }
    if (id?.includes('.cooldown-')) manual.push(tagDisplayName(tag))
  }
  // An Expertise task outside combat has no AP cost, including Exhausting.
  // Activated Passives still pay their own activation cost.
  if (outsideCombat || innate || payment === 'free' || payment === 'deployment' || (activation && skill.function==='Expertise')) points = 0
  const exception = (state.defeated || play.root.defeated) && canActWhileDefeated(skill, coreReference)
  const canAct = !state.defeated || exception
  const parentAvailable = !owner || !play.root.defeated || pool === 'own' || exception
  const split = points > 1 && pools.length === 2 && !play.root.defeated
    ? splitAPRange(points, state.ap ?? 0, play.root.ap ?? 0) : null
  const ownShare = pool.startsWith('split/') ? Number(pool.slice(6)) : null
  const funded = ownShare === null ? pools.includes(pool) && (payer.ap ?? 0) >= points
    : split && Number.isSafeInteger(ownShare) && ownShare >= split.min && ownShare <= split.max
  // Critical Success · No Effort waives AP only after verifying a legal
  // source of funding. An unspent Free use also qualifies at zero AP.
  const freeFunding = payment === 'critical' && free && pools.includes(pool) &&
    tags.filter(t => t.id === 'unique.n-free').every(({tag}) =>
      temporary && tag === temporary.tag ? remaining > 0 : state.trackers.some(t => t.automatic && t.id === 'auto:' + skill.id + '/' + tag.id && t.count > 0))
  const restriction = skillRestriction(skill, state, coreReference, threshold)
  const available = !restriction && valid && Number.isSafeInteger(state.damage + damage) && canAct && (((activation || outsideCombat) && !points) || (parentAvailable && (!!funded || freeFunding))) &&
    (payment === 'ap' || payment === 'critical' || (payment === 'free' && free) || (payment === 'deployment' && deployment && !deploymentSpent))
  // Using an Independent Skill · the extra Critical loss can use either
  // permitted balance after the full payment, including an AP split.
  // No Effort can also preserve an available Free use at zero AP.
  const combatPayment = !outsideCombat && payment !== 'deployment'
  const canWaive = combatPayment && !innate && !activation
  const ownCost = ownShare ?? (pool === 'own' ? points : 0)
  const lossPools = combatPayment ? pools.filter(id => {
    const source = id === 'own' ? state : play.root
    return !source.defeated && (source.ap ?? 0) > (id === 'own' ? ownCost : points - ownCost)
  }) : []
  return { canWaive, canLose:lossPools.length>0, lossPools, restriction, ...(stuntSpend && {stuntSpend}), automatic, boons: [...boons.values()], poolId, split, ownShare, ap: payer.ap ?? 0, points: payment === 'critical' ? 0 : points, damage, counters, manual, free, deployment, deploymentSpent, available }
}

// The tag price applies per source, which can also change the stacking bonus.
export function boonPaymentText(boon: ReturnType<typeof skillCostPlan>['boons'][number]) {
  return boon.name + ' ' + boon.magnitude + ' → ' + (boon.magnitude < boon.cost ? 'Insufficient' : boon.after)
}

export function spendPlan(play: PlayState, owner: IndependentSkill | undefined, plan: ReturnType<typeof skillCostPlan>) {
  if (!plan.available) throw new Error('Review the current resources before paying.')
  let paid = plan.points ? editEntity(play, plan.poolId, state => ({ ...state, ap: (state.ap ?? 0) - (plan.points - (plan.ownShare ?? 0)) })) : play
  const ownShare = plan.points ? plan.ownShare ?? 0 : 0
  if (ownShare) paid = editEntity(paid, owner?.id, state => ({ ...state, ap: (state.ap ?? 0) - ownShare }))
  return editEntity(paid, owner?.id, state => ({ ...state, damage: state.damage + plan.damage,
    ...(plan.stuntSpend && {stuntedFreeUses:[
      ...(state.stuntedFreeUses ?? []).filter(row => row.skill !== plan.stuntSpend!.skill), plan.stuntSpend,
    ]}),
    effects: state.effects.flatMap(effect => {
      const payment = plan.boons.find(b => b.sources.some(source => source.id === effect.id))
      if (!payment) return [effect]
      const current = Math.max(0, effect.current - payment.cost)
      return current || effect.static ? [{ ...effect, current }] : []
    }),
    trackers: state.trackers.map(t => plan.counters.some(c => c.id === t.id) ? { ...t, count: t.count - 1 } : t) }))
}
