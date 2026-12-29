import { entityPlay } from '@mutts/core/domain/play'
import { linked } from '@mutts/core/library/skill-payment'
import type { IndependentSkill } from '@mutts/core/domain/sheet'
import type { PlayState } from '@mutts/core/domain/play'
import { paymentOptions, currentCooldown } from '../library/skill-use.ts'
import { canBypass, skillAvailability, previewIgnore } from '@mutts/core/library/skill-availability'
import { mayStunt } from '../library/stunting.ts'
import { skillsFor } from './turn-review.ts'
import { eligibility, reactionEvents, pendingReaction, relatedEvents } from './targets.ts'
import type { EnvironmentalZone } from '../library/environment.ts'
import type { Positioned } from './movement.ts'

export function reactionMode(actors: Positioned[]) {
  return actors.find((a) => a.review?.reactionMode)?.review?.reactionMode ?? 'Guided'
}

// Use the same preview in the queue and the dialog. Actual targeting and
// payment still use the declared Skill, including all unwaived restrictions.
export function responsePreview(event: ReturnType<typeof reactionEvents>[number], actors: Positioned[],
  self: string, zones: EnvironmentalZone[] | undefined, play: PlayState, owner: IndependentSkill | undefined,
  status: ReturnType<typeof skillAvailability>) {
  const targeted = previewIgnore(event.offer, skill => {
    const rules = eligibility(skill, actors, self, false, event.trigger, zones)
    const targets = Array.from(rules.reasons).flatMap(([key, reason]) => reason ? [] : [key])
    const gmRole=rules.automatic && rules.adjustment && event.trigger.recipients.length>1 &&
      targets.includes(event.trigger.source) && rules.roles(event.trigger.source).length===2
    return targets.length ? {targets,gmRole} : undefined
  })
  if (!targeted) return
  // Charges and Cooldown have their own explicit Ignore / Stunt Ignore
  // controls. A preview without them must still fund every remaining cost.
  const skill = targeted.skill
  const payable = status.blockers.length ? {...skill, tags: skill.tags.filter(t => !status.blockers.includes(t))} : skill
  const funding = previewIgnore(payable, candidate => {
    const {plan} = paymentOptions(candidate, play, owner, 'free', 'parent', true)
    return plan.available ? plan : undefined
  })
  return {...targeted.value, offer: funding?.skill ?? skill, plan: funding?.value}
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
      const events = reactionEvents(actors, round, skill, self, true)
      if (!events.length) return []
      const printedIgnore = linked(skill).some(t => t.id === 'unique.ignore')
      const automatic = linked(skill).some((t) => t.id === 'restriction.automatic')
      if (mode === 'Manual' && !automatic) return []
      const play = a.play!
      const state = entityPlay(play, owner?.id)
      const status = skillAvailability(skill, state, round, currentCooldown(state, skill.id))
      return events.flatMap((event) => {
        if (related && !related.has(event.id)) return []
        const preview = responsePreview(event, actors, self, zones, play, owner, status)
        if (!preview) return []
        const {targets, offer, plan: funded} = preview
        const blocked = status.expended
          ? 'Expended'
          : !canBypass(skill, status.blockers, mayStunt(skill))
            ? 'Unavailable'
            : !funded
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
            gmRole:preview.gmRole,
            requiresIgnore: offer !== skill && printedIgnore,
            requiresStuntIgnore: !blocked && status.blockers.length > 0 && !printedIgnore,
            event,
            stage,
            key,
            blocked,
            passed,
            ap: funded?.points ?? 0,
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
