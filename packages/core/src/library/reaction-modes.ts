// Optional response policy. [Automatic] is independent of this preference.
export const reactionModes = {
  Assisted: 'Show eligible Reactions. Replies are optional.',
  Guided: 'Pause resolution until eligible participants React or Pass.',
  Manual: 'Handle optional Reactions at the table.',
}
export type ReactionMode = keyof typeof reactionModes
export function isReactionMode(value: unknown): value is ReactionMode {
  return typeof value === 'string' && Object.hasOwn(reactionModes, value)
}
