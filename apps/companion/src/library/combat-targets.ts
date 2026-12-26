import type { Character } from '@mutts/core/domain/character'

// Recovering from Defeated · Critical Failure removes the entity from combat.
// Keep its sheet for scene cleanup, but exclude it from declarations and effects.
export function availableTarget(actor: Character, child?: string) {
  if (actor.play?.root.recoveryLocked) return false
  if (!child) return true
  if ((actor as Character & {review?:{children?:Record<string,number|null>}}).review?.children?.[child]===null)return false
  return (
    !!actor.sheet?.skills.some((s) => s.id === child && s.function === 'Independent') &&
    !actor.play?.independent.find((s) => s.id === child)?.state.recoveryLocked
  )
}
