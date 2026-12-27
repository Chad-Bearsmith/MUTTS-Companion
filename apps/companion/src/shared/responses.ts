import { entityPlay } from '@mutts/core/domain/play'
import { linked, paymentPools, skillCostPlan } from '@mutts/core/library/skill-payment'
import { skillAvailability } from '@mutts/core/library/skill-availability'
import { skillsFor } from './turn-review.ts'
import { eligibility, reactionEvents, pendingReaction, relatedEvents } from './targets.ts'
import type { EnvironmentalZone } from '../library/environment.ts'
import { removalRule } from '../library/removal.ts'
import type { Positioned } from './movement.ts'

export function reactionMode(actors: Positioned[]) {
  return actors.find((a) => a.review?.reactionMode)?.review?.reactionMode ?? 'Guided'
}

export function responses<T extends Positioned>(actors: T[], round: number, only?: string, zones?: EnvironmentalZone[], responder?: string) {
  const mode = reactionMode(actors)
  const related = only && relatedEvents(actors, only)

  return actors.flatMap((a) => {
    if ((responder && responder !== a.id) || !a.play || !a.sheet || a.play.root.recoveryLocked) return []
    return skillsFor(a, true).flatMap((row) => {
      const { skill, owner } = row
      if (skill.function !== 'Reaction') return []
      const self = a.id + (owner ? '/' + owner.id : '')
      const events = reactionEvents(actors, round, skill, self)
      const areas = events.length && zones?.length && removalRule(skill) ? zones : undefined
      return events.flatMap((event) => {
        if (related && !related.has(event.id)) return []
        const rules = eligibility(skill, actors, self, false, event.trigger, areas)
        const targets = Array.from(rules.reasons)
          .filter(([, reason]) => !reason)
          .map(([key]) => key)
        if (!targets.length) return []
        const automatic = linked(skill).some((t) => t.id === 'restriction.automatic')
        if (mode === 'Manual' && !automatic) return []
        const state = entityPlay(a.play!, owner?.id)
        const status = skillAvailability(
          skill,
          state,
          round,
          state.skillUses?.find((u) => u.id === skill.id)?.cooldownRound,
        )
        const plans = paymentPools(owner).flatMap((pool) =>
          ['free', 'ap'].map((method) => skillCostPlan(skill, a.play!, owner, method, pool)),
        )
        const split = plans.find((p) => p.split)?.split
        if (split) plans.push(skillCostPlan(skill, a.play!, owner, 'ap', 'split/' + split.min))
        const funded = plans.find((p) => p.available)
        const blocked = status.expended
          ? 'Expended'
          : automatic && status.blockers.length
            ? 'Unavailable'
            : !funded && !status.depleted
              ? 'Cost unavailable'
              : ''
        const stage = event.trigger.outcomes ? 'After Resolution' : 'Before Resolution'
        const key = [round, event.id, stage].join(':')
        const passed = !automatic && !!a.review?.reactionPasses?.includes(key)
        return [
          {
            actor: a,
            row,
            self,
            targets,
            automatic,
            event,
            stage,
            key,
            blocked,
            passed,
            ap: funded?.points ?? plans.find((p) => p.points)?.points ?? 0,
          },
        ]
      })
    })
  })
}

export function waitingOn(actors: Positioned[], round: number, id?: string, zones?: EnvironmentalZone[]) {
  const guided = reactionMode(actors) === 'Guided'
  return responses(actors, round, id, zones).find((r) => !r.blocked && (r.automatic || (guided && !r.passed)))
}
function awaitingChoice(actors: Positioned[], id?: string) {
  const related = id && relatedEvents(actors, id)
  return actors.some(a => a.review?.gmRoll && (!related || related.has(a.review.gmRoll.command.triggerId ?? '')))
}

export function requireResponses(actors: Positioned[], round: number, id?: string, zones?: EnvironmentalZone[]) {
  if (awaitingChoice(actors,id))
    throw new Error('Awaiting GM Choice')
  const pending = waitingOn(actors, round, id, zones)
  if (pending) throw new Error('Awaiting Reaction · ' + pending.actor.name)
}

export function committedResponse(actors: Positioned[], id: string) {
  return pendingReaction(actors, id) || awaitingChoice(actors, id)
}

export function heldEvent(actors: Positioned[], round: number, id: string, zones?: EnvironmentalZone[]) {
  return committedResponse(actors, id) || !!waitingOn(actors, round, id, zones)
}
