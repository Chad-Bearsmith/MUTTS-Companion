import { acceptsEvent, eventTags } from '@mutts/core/library/reactions'
import type { EnvironmentalZone } from '../library/environment.ts'
import { targeting, type Trigger, type TargetFacts } from '@mutts/core/library/targeting'
import type { Skill } from '@mutts/core/domain/sheet'
import { entityPlay } from '@mutts/core/domain/play'
import { availableTarget } from '../library/combat-targets.ts'
import { position, side, type Positioned } from './movement.ts'
export function eligibility(
  skill: Skill,
  actors: Positioned[],
  self: string,
  deployment = false,
  trigger?: Trigger,
  areas: EnvironmentalZone[] = [],
) {
  const rows = actors.flatMap((a) => {
    const fact = (id?: string): TargetFacts => ({
      key: a.id + (id ? '/' + id : ''),
      state: a.play && entityPlay(a.play, id),
      side: side(a),
      zone: position(a, id),
      removed: !availableTarget(a, id),
    })
    return [fact(), ...(a.sheet?.skills.flatMap((s) => (s.function === 'Independent' ? [fact(s.id)] : [])) ?? [])]
  })
  if (!deployment) for (const area of areas) {
    if (area.active && area.interactible) rows.push({key: area.id, coverage: area.coverage})
  }
  return targeting(skill, rows.find((r) => r.key === self) ?? { key: self }, rows, deployment, trigger)
}

// Reaction Skills · identify a specific event, never assume the most recent one.
export function reactionEvents(actors: Positioned[], round: number | undefined, skill: Skill, self: string) {
  const events: { id: string; label: string; trigger: Trigger }[] = []
  if (!round) return events
  const [actorId, ownerId] = self.split('/')
  const play = actors.find(a => a.id === actorId)?.play
  const used = new Set(play && entityPlay(play, ownerId).skillUses?.flatMap(u =>
    u.id === skill.id && u.round === round ? u.reactedTo ?? [] : []))
  for (const actor of actors) {
    if (!actor.play || !actor.sheet) continue
    for (const owner of [undefined, ...actor.sheet.skills.filter((s) => s.function === 'Independent')]) {
      const source = actor.id + (owner ? '/' + owner.id : '')
      const name = owner ? actor.name + ' · ' + owner.name : actor.name
      const move = actor.review?.lastMove
      if (move?.round === round && move.owner === owner?.id &&
          acceptsEvent(skill, self, {source, recipients:[source]}, undefined, ['move','other']))
        events.push({
          id: source + '/move/' + move.revision,
          label: name + ' · Move',
          trigger: { source, recipients: [source] },
        })
      const skills = owner?.entity?.skills ?? actor.sheet.skills
      for (const use of entityPlay(actor.play, owner?.id).skillUses ?? []) {
        if (!use.useId || use.round !== round || use.combat?.delay || use.removal?.delay) continue
        const recipients =
          use.declared ?? use.removal?.targets ?? use.combat?.recipientOrder ?? use.combat?.remaining
        if (!recipients?.length) continue
        const origin = skills.find((s) => s.id === use.id)
        const keys = use.eventTags ?? (origin ? eventTags(origin, use.combat?.damage) : [])
        if (!acceptsEvent(skill, self, {source, recipients}, use.id, keys)) continue
        events.push({
          id: use.useId,
          label: name + ' · ' + (origin?.name ?? 'Skill') + ' · Use ' + (use.sequence ?? 1),
          trigger: { source, recipients },
        })
      }
    }
  }
  return events.filter(e => !used.has(e.id))
}
