import type { Character } from '@mutts/core/domain/character'

export function awaitingDeployment(actor: Character) {
  return !!(actor as Character & {review?: {arriving?:boolean}}).review?.arriving
}

// Recovering from Defeated · Critical Failure removes the entity from combat.
// Keep its sheet for scene cleanup, but exclude it from declarations and effects.
export function availableTarget(actor: Character, child?: string) {
  const {review} = actor as Character & {review?: {arriving?: boolean; children?: Record<string,number|null>}}
  if (actor.play?.root.recoveryLocked || review?.arriving) return false
  if (!child) return true
  if (review?.children && review.children[child] == null) return false
  return (
    !!actor.sheet?.skills.some((s) => s.id === child && s.function === 'Independent') &&
    !actor.play?.independent.find((s) => s.id === child)?.state.recoveryLocked
  )
}
