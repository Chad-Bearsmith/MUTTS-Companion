import { targeting, type TargetFacts } from '@mutts/core/library/targeting'
import type { Skill } from '@mutts/core/domain/sheet'
import { entityPlay } from '@mutts/core/domain/play'
import { availableTarget } from '../library/combat-targets.ts'
import { position, side, type Positioned } from './movement.ts'
export function eligibility(skill: Skill, actors: Positioned[], self: string, deployment = false) {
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
  return targeting(skill, rows.find((r) => r.key === self) ?? { key: self }, rows, deployment)
}
