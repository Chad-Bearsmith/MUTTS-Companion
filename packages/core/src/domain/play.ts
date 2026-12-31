import type { ConditionAutomation } from './condition-automation.ts'
import type { PackLock } from './sheet.ts'

export const resetScopes = ['Turn', 'Round', 'Combat or scene', 'Session', 'Persistent', 'Manual'] as const
export type ResetScope = typeof resetScopes[number]

export interface Effect {
  id: string
  layoutList?: string
  name: string
  kind: 'Bane' | 'Boon'
  source: string
  static: boolean
  baseline: number | null
  // Retain reductions that would otherwise disappear when a Summon leaves play.
  summonBonus?: number
  summonDebt?: number
  current: number
  active: boolean
  catalog?: PackLock & { definitionId: string }
  target?: string
  needsTarget?: true
  variable?: string
  manualModifier?: boolean
  keepAfterScene?: boolean
  automatic?: true
  inactivated?: true
  eligibility?: 'inactive' | 'table'
  conditionConfirmed?: true
  noReset?: true
  stackable?: true
  automation?: ConditionAutomation
  startingMagnitude?: number
  ruleText?: string
}

export interface SkillTracker {
  id: string
  layoutList?: string
  name: string
  skillId: string | null
  skillName: string
  count: number
  scope: ResetScope
  resetTo?: number
  automatic?: true
}

export interface Improvement {
  skillId: string
  name: string
  status: 'pending' | 'resolved'
}

export interface SkillResolution {
  title: string
  detail?: string
  recipient?: string
  magnitude?: number
}

// A paid use retains the available effects even if the build is edited before resolution.
export interface RollReceipt {
  weak?: true
  minimal?: true
  raw:number
  die:number
  degrees:number
  choice:string
  receipt:string
}

export interface CombatDeclaration {
  movement?: true
  modifiers?:{id:string;names:string[]}[]
  cumulative?:string[]
  delays?:{id:string;turns:number}[]
  scheduled?:{id:string;target:string;name:string;round:number;turnsLeft?:number;effect:Effect}[]
  delay?:{when:string;deferred:boolean;limit:number}
  recipientOrder?:string[]
  resolved?: {id:string;name:string;summary:string;opposing:number;support:number;fdos:number;mode:string;success?:boolean;failure?:boolean;link?:number;effects?:{keys:string[];failed:boolean}[]}[]
  lastFdos?: number
  recovery?: 'recover' | 'resuscitate'
  remaining: string[]
  damage?: string
  total: number | null
  tags: string[]
  unreducable: boolean
  history: string[]
}
export interface RemovalSelection {
  target: string
  group: string
  name: string
}
export interface PaidSkillUse {
  expertise?: true
  table?: 'single'|'multiple'
  redirectNames?: {id:string; name:string}[]
  redirects?: { reaction:string; from:string[]; to:string }[]
  removalOutcomes?: { target:string; group:string; failed:boolean; keys:string[] }[]
  eventTags?:string[]
  eventRound?:number
  reactionRole?:'Initiator'|'Recipient'
  triggerId?:string
  reactedTo?:string[]
  declared?:string[]
  reactionTrigger?: { targetlessFailure?:true; source:string; recipients:string[]; outcomes?: {success:string[]; failure:string[]} }
  deferredTags?:import('./sheet.ts').ManualTag[]
  // id remains the portable Skill id. Legacy records had one use per Skill.
  useId?: string
  sequence?: number
  round?: number
  cooldownRound?: number
  dueWhen?:string
  turnsLeft?:number
  roll?: RollReceipt
  rollMode?: string
  paymentReceipt?: string
  removal?: {
    label: string
    kind?: Effect['kind']
    binding?: string
    targets: string[]
    history: string[]
    pending?: RemovalSelection[]
    delay?: { when: string; deferred: boolean; mode: 'one' | 'many' | 'all'; limit: number }
  }
  combat?: CombatDeclaration
  id: string
  options: Effect[]
  deploymentSpent?: true
  range: 'self' | 'others' | 'any'
  result?: SkillResolution
}

export interface FlawEvent {
  receipt?: {name:string; before:number; after:number}
  signature?: string
  id: string
  tag: string
  trigger: string
  source: string
  waitFor?: string
  outcome?: 'success' | 'failure'
}

// Combat-only receipt for the separate Damage/Recovery event on application.
export type ApplicationEvent = {id:string; magnitude:number; damage?:string; success?:boolean}
export interface EntityPlay {
  compelTurn?: import('../library/compel-turn.ts').CompelTurn
  applications?: ApplicationEvent[]
  flawEvents?: FlawEvent[]
  summons?: string[]
  nextMode?: 'Advantage' | 'Disadvantage'
  recoveryLocked?: true
  stuntedFreeUses?: {skill:string; spent:number}[]
  skillUses?: PaidSkillUse[]
  damage: number
  defeated: boolean
  ap: number | null
  defeatThreshold: number | null
  apThreshold: number | null
  effects: Effect[]
  trackers: SkillTracker[]
  improvement: Improvement[]
}

export interface PlayState {
  manualCombat?: boolean
  enemyDamageLocked?: boolean
  startedAt: string | null
  root: EntityPlay
  independent: { id: string; state: EntityPlay }[]
  wealth: number | null
  notes: string
}

export function emptyEntityPlay(ap: number | null): EntityPlay {
  return {
    damage: 0, defeated: false, ap, defeatThreshold: null, apThreshold: null,
    effects: [], trackers: [], improvement: [],
  }
}

export function emptyPlay(): PlayState {
  return { startedAt: null, root: emptyEntityPlay(0), independent: [], wealth: null, notes: '' }
}

export function entityPlay(play: PlayState, id?: string): EntityPlay {
  return id ? play.independent.find((entry) => entry.id === id)?.state ?? emptyEntityPlay(null) : play.root
}

export function editEntity(play: PlayState, id: string | undefined, change: (state: EntityPlay) => EntityPlay): PlayState {
  const state = change(entityPlay(play, id))
  return id
    ? { ...play, independent: [...play.independent.filter((entry) => entry.id !== id), { id, state }] }
    : { ...play, root: state }
}

// SRD edition 42 → Damage & Defeat, Enemy Defeat Threshold, Action Point Threshold and Always Round Up.
export function baseThresholds(health: number | null, stamina: number | null) {
  const defeat = health === null ? null : health * 5
  return {
    defeat: Number.isSafeInteger(defeat) ? defeat : null,
    ap: stamina === null ? null : Math.ceil(stamina / 10),
  }
}

// Damage & Defeat → Recovering from Defeated. The table still confirms the recovery.
export function recoveryBlock(damage: number, threshold: number | null, locked: boolean) {
  if (locked) return 'locked'
  return threshold !== null && damage >= threshold ? 'threshold' : null
}

// Damage Value, Defeat Threshold, and designer decisions R03/R14.
export function applyDefeatThreshold(state: EntityPlay, threshold: number | null, recoveryLocked = false): EntityPlay {
  // Damage & Defeat → Recovering from Defeated. A threshold change alone can restore eligibility.
  if(state.recoveryLocked)return {...state,defeated:true,ap:state.ap===null?null:0}
  if (threshold !== null && threshold > 0 && state.damage === 0 && state.defeated && !recoveryLocked)
    return { ...state, defeated: false }
  if (threshold === null || state.damage < threshold) return state
  return { ...state, damage: threshold, defeated: true, ap: state.ap === null ? null : 0 }
}

// Banes & Boons and the explicit [Reset] exception (designer decision R21).
export function conditionResets(effect: Effect, session: boolean) {
  return !effect.keepAfterScene && !effect.noReset && effect.automation?.cleanup !== 'manual' &&
    (effect.automation?.cleanup !== 'session' || session)
}

export function endScene(state: EntityPlay, hasReset: boolean, session = false, frozen?: ReadonlySet<string>): EntityPlay {
  const cleaned = { ...state }
  delete cleaned.stuntedFreeUses
  delete cleaned.compelTurn
  delete cleaned.applications
  delete cleaned.skillUses
  delete cleaned.flawEvents
  delete cleaned.summons
  delete cleaned.recoveryLocked
  delete cleaned.nextMode
  return {
    ...cleaned,
    ap: state.ap === null ? null : 0,
    ...(hasReset ? { damage: 0, defeated: false } : {}),
    effects: state.effects.flatMap((effect) => {
      if (frozen?.has(effect.id) || !conditionResets(effect, session)) return [effect]
      if (!effect.static) return []
      const reset = { ...effect, current: effect.baseline ?? effect.current }
      delete reset.summonDebt
      return [reset]
    }),
    trackers: state.trackers.map((tracker) => ['Turn', 'Round', 'Combat or scene'].includes(tracker.scope)
      ? { ...tracker, count: tracker.resetTo ?? 0 } : tracker),
  }
}

// Skill Improvement. End Session also ends the current scene, then resets session trackers.
export function endSession(state: EntityPlay, hasReset: boolean, frozen?: ReadonlySet<string>): EntityPlay {
  const scene = endScene(state, hasReset, true, frozen)
  return { ...scene, improvement: [], trackers: scene.trackers.map((tracker) => tracker.scope === 'Session'
    ? { ...tracker, count: tracker.resetTo ?? 0 } : tracker) }
}


export function playPackLocks(play?: PlayState): NonNullable<Effect['catalog']>[] {
  if (!play) return []
  return [play.root, ...play.independent.map(({ state }) => state)].flatMap(({ effects }) =>
    effects.flatMap(({ catalog }) => catalog ? [catalog] : []))
}
