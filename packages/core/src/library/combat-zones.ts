// Combat Rules → Movement, Effect Tags → Move, Banes → Immobile.
// Each ordinary step is a separate declaration and reaction event.
export const combatZones = [1, 2, 3, 4, 5]
export type MoveKind = 'step' | 'skill' | 'correction'
export function movementPlan(from: number, to: number, kind: MoveKind, immobile = 0, finalDoS = 0) {
  if (!combatZones.includes(from) || !combatZones.includes(to)) throw new Error('Choose a Combat Zone.')
  const distance = Math.abs(to - from)
  if (kind === 'step' && distance !== 1) throw new Error('Move one adjacent Combat Zone at a time.')
  if (kind === 'skill' && (!Number.isFinite(finalDoS) || distance > Math.ceil(Math.max(0, finalDoS) / 25)))
    throw new Error('Choose a destination within the movement allowance.')
  const prevented = kind === 'correction' ? 0 : Math.min(distance, Math.max(0, immobile))
  return {
    attempted: distance,
    prevented,
    moved: distance - prevented,
    end: to - Math.sign(to - from) * prevented,
    ap: kind === 'step' ? 1 : 0,
  }
}

import type { IndependentSkill } from '../domain/sheet.ts'
import type { PlayState } from '../domain/play.ts'
import { linked, skillCostPlan, spendPlan, boonPaymentText } from './skill-payment.ts'
import { boundRestriction } from './build-cost.ts'
import { coreReference } from './official-rules.ts'
import { tagDisplayName } from '../domain/bound-name.ts'

export function independentRules(s: IndependentSkill) {
  const tags = linked(s)
  const has = (name: string) => tags.some((t) => t.id === 'independent.' + name)
  return {
    summon: has('summon'),
    detached: has('detached'),
    fixed: has('anchored') || has('stationary'),
    anchored: has('anchored'),
    revive: has('revive'),
    costs: tags.filter((t) => t.id === 'independent.x-summon'),
  }
}

// Independent Tags · X Summon applies to deploying, never to removal.
export function summonPlan(skill: IndependentSkill, play: PlayState, threshold = play.root.defeatThreshold ?? null) {
  const { costs } = independentRules(skill)
  if (!costs.length) return { paid: play, costs: [], restrictions: [] }
  const tags = costs.map((t) => {
    const tag = boundRestriction(coreReference, t.tag)
    if (!tag) throw new Error('Complete the Summon restriction first.')
    return tag
  })
  const plan = skillCostPlan({ ...skill, tags }, play, undefined, 'ap', 'parent', true, () => threshold)
  if (plan.restriction) throw new Error(plan.restriction)
  if (plan.points > plan.ap) throw new Error('Requires ' + plan.points + ' AP · ' + plan.ap + ' available.')
  const paid = spendPlan(play, undefined, plan)
  const lines = [
    ...(plan.points ? ['Action Points ' + plan.ap + ' → ' + paid.root.ap] : []),
    ...(plan.damage ? ['Damage Value ' + play.root.damage + ' → ' + paid.root.damage] : []),
    ...plan.boons.map(boonPaymentText),
    ...plan.counters.map(c => c.label + ' ' + c.count + ' → ' + (c.count - 1)),
  ]
  return { paid, costs: lines, restrictions: tags.map(t => tagDisplayName(t)) }
}

export function paySummon(skill: IndependentSkill, play: PlayState) {
  return summonPlan(skill, play).paid
}
