import { isReactionMode, type ReactionMode } from '@mutts/core/library/reaction-modes'

const preference = 'mutts.combat.reactionMode'
export function preferredMode(): ReactionMode {
  try {
    const mode = localStorage.getItem(preference)
    if (isReactionMode(mode)) return mode
  } catch { /* Storage can be disabled. The encounter still has its own mode. */ }
  return 'Assisted'
}
export function rememberMode(mode: ReactionMode) {
  try { localStorage.setItem(preference, mode) } catch { /* Encounter-only preference. */ }
}
