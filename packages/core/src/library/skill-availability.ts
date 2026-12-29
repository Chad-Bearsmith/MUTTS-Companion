import type { EntityPlay } from '../domain/play.ts'
import { tagDisplayName } from '../domain/bound-name.ts'
import { coreReference } from './official-rules.ts'
import { skillCost } from './build-cost.ts'
import type { ManualTag, Skill } from '../domain/sheet.ts'
import { reactionOffer } from './passive-conditions.ts'
import { linked } from './skill-payment.ts'

// Restriction Tags — Cooldown 1/2, N Charges. Reward Uses are permanent.
export function skillAvailability(skill: Skill, state: EntityPlay, round?: number, last?: number) {
  const tags = linked(skill)
  const cooldown = tags.find(t => t.id === 'restriction.cooldown-2') ?? tags.find(t => t.id === 'restriction.cooldown-1')
  const ready = cooldown && last !== undefined ? last + (cooldown.id === 'restriction.cooldown-2' ? 2 : 1) : undefined
  const locked = ready !== undefined && round !== undefined && round < ready
  const empty = (id: string) => tags.filter(t => t.id === id && state.trackers.some(c =>
    c.automatic && c.id === 'auto:' + skill.id + '/' + t.tag.id && c.count === 0))
  const charges = empty('restriction.charges')
  const blockers = [...charges, ...(locked && cooldown ? [cooldown] : [])].map(t => t.tag)
  return { cooldown, last, ready, locked, depleted: !!charges.length, expended: !!empty('reward.uses').length, blockers }
}

export function ignoreRestrictions(skill: Skill, state: EntityPlay, threshold: () => number | null) {
  if (skill.function !== 'Reaction' || !skill.tags.some(t => t.reference?.definitionId === 'unique.ignore')) return []
  const offer = reactionOffer(skill, state, coreReference, threshold)
  return offer && offer !== skill ? skill.tags.filter(t => !offer.tags.includes(t)) : []
}

// R10 uses credited costs. Adding Ignore to an existing stunt only adds its Tag cost.
export function ignoreSummary(skill: Skill, blockers: ManualTag[], printedIgnore: boolean, alreadyStunting: boolean) {
  const lines = skillCost(coreReference, skill).lines
  const ignore = coreReference.tags.find(tag => tag.id === 'unique.ignore')
  const costs: string[] = []
  let total = 0
  if (!printedIgnore && ignore?.cost.kind === 'fixed') {
    total = ignore.cost.amount + (alreadyStunting ? 0 : 10)
    costs.push('Skill Stunting −' + total)
  }
  for (const tag of blockers) {
    const amount = lines.find(line => line.id === tag.id)?.amount
    if (amount == null) return 'Review the credited cost for ' + tagDisplayName(tag) + '.'
    const penalty = Math.max(0, -amount)
    total += penalty
    costs.push(tagDisplayName(tag) + ' −' + penalty)
  }
  if (costs.length > 1) costs.push('Total −' + total)
  return costs.join(' · ')
}
