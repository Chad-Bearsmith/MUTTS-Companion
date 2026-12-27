// Optional response policy. [Automatic] is independent of this preference.
export const reactionModes = {
  Guided: 'Prompt eligible players and wait for each to React or Pass.',
  Assisted: 'Prompt eligible players. Resolution can continue without a reply.',
  Manual: 'Skip optional prompts. Combat targets are still required.',
}
export type ReactionMode = keyof typeof reactionModes
export function isReactionMode(value: unknown): value is ReactionMode {
  return typeof value === 'string' && Object.hasOwn(reactionModes, value)
}
