export const resetScopes = ['Turn', 'Round', 'Combat or scene', 'Session', 'Persistent', 'Manual'] as const
export type ResetScope = typeof resetScopes[number]

export interface Effect {
  id: string
  name: string
  kind: 'Bane' | 'Boon'
  source: string
  static: boolean
  baseline: number | null
  current: number
  active: boolean
}

export interface SkillTracker {
  id: string
  name: string
  skillId: string | null
  skillName: string
  count: number
  scope: ResetScope
}

export interface Improvement {
  skillId: string
  name: string
  status: 'pending' | 'resolved'
}

export interface EntityPlay {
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

export function startSession(play: PlayState, startedAt: string): PlayState {
  return {
    ...play,
    startedAt,
    root: { ...play.root, improvement: [] },
    independent: play.independent.map(({ id, state }) => ({ id, state: { ...state, improvement: [] } })),
  }
}

// docs/RULES.md → Action Point Threshold, Defeat Threshold, and Always Round Up.
export function baseThresholds(health: number | null, stamina: number | null) {
  const defeat = health === null ? null : health * 3
  return {
    defeat: Number.isSafeInteger(defeat) ? defeat : null,
    ap: stamina === null ? null : Math.ceil(stamina / 10),
  }
}
