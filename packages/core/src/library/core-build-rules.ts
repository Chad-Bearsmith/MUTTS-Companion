import { summonRules } from './summon-flaws.ts'
// Repository-curated checks for MUTTS Core 1.0.0. IDs refer to bundled definitions.
// Each group after its subject is a requirement with one or more acceptable Tags.
export const requiredTags: readonly (readonly [string, ...string[][]])[] = [
  // Skill Tags → Unique Tags.
  ['unique.undefendable', ['effect.attack']],
  ['unique.multiremoval', ['effect.remove', 'effect.remove-bane', 'effect.remove-boon']],
  ['unique.resuscitate', ['effect.recover']],
  // Skill Tags → Restriction Tags.
  ['restriction.self-destructive', ['effect.attack'], ['unique.explosive-n']],
  ['restriction.x-activation', ['unique.activated']],
  // Skill Tags → Independent Tags.
  ['independent.revive', ['independent.reset'], ['independent.summon']],
  ['independent.x-summon', ['independent.summon']],
  ['independent.self-directed', ['independent.autonomous-n']],
  // Wealth & Rewards → Unique Tags. Either No Improvement variant uses a distinct ID.
  ['reward-unique.attached-to-x', ['reward-restriction.no-improvement', 'reward-independent.no-improvement']],
  ['reward-unique.transferable', ['reward-restriction.no-improvement', 'reward-independent.no-improvement']],
]

// Explicit incompatibilities. Each pair appears once even if both definitions state it.
export const incompatibleTags: readonly (readonly [string, ...string[]])[] = [
  // Skill Tags → Unique Tags and Restriction Tags.
  ['restriction.automatic', 'trigger.on-all', 'trigger.on-other', 'unique.n-targets', 'unique.delay',
    'unique.dynamic', 'unique.explosive-n', 'unique.ignore', 'unique.multitarget-n', 'unique.multiremoval', 'unique.versatile'],
  ['unique.delay', 'restriction.delayed-n'],
  ['restriction.if-initial-success', 'restriction.if-initial-failure'],
  ['unique.innate', 'trigger.on-all', 'trigger.on-other', 'restriction.exhausting-n'],
  ['restriction.exhausting-n', 'unique.n-free', 'unique.deployment'],
  ['unique.dynamic', 'restriction.recipient-only', 'restriction.source-only'],
  ['restriction.others', 'effect.attack', 'range.self-only', 'restriction.self-destructive'],
  ['restriction.if-targeted', 'restriction.if-not-targeted'],
  ['restriction.self-active', 'restriction.reactive', 'restriction.source-only'],
  ['range.self-only', 'restriction.recipient-only', 'restriction.source-only'],
  ['restriction.if-target-defeated', 'unique.explosive-n', 'restriction.if-target-not-defeated',
    'restriction.if-target-wounded', 'restriction.if-target-not-wounded'],
  ['restriction.if-target-not-defeated', 'unique.explosive-n', 'restriction.if-target-not-wounded'],
  ['restriction.if-target-wounded', 'restriction.if-target-not-wounded'],
  // Skill Tags → Independent Tags.
  ['independent.anchored', 'independent.detached', 'independent.stationary'],
  // Flaw Tags → Flaw Tags and Bane Tags.
  ['flaw.inherited', ...summonRules],
  ['flaw.inherited-only', ...summonRules],
  ['flaw.permanent', 'flaw-bane.amplify-fatigue', 'flaw-bane.hinder-initiative'],
  // Wealth & Rewards → Unique Tags.
  ['reward-unique.attached-to-x', 'reward-unique.transferable'],
]

// Skill Tags → Restriction Tags and Flaw Tags → Flaw Tags state the same
// wound-condition pairs separately. The Over 100% condition also checks N.
export const woundConflicts: readonly (readonly [string, ...string[]])[] = [
  ['if-defeated', 'if-not-defeated', 'if-wounded', 'if-not-wounded'],
  ['if-not-defeated', 'if-not-wounded'],
  ['if-wounded', 'if-not-wounded', 'over-n-10-wounded'],
  ['if-not-wounded', 'over-n-10-wounded', 'under-n-10-wounded'],
]
