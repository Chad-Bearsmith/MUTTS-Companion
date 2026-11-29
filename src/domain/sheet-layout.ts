export const standardSections = {
  identity: 'Sheet Name',
  enemy: 'Enemy Profile',
  art: 'Character Art & Description',
  universal: 'Universal Skills',
  trackers: 'Damage & Action Points',
  wealth: 'Wealth',
  skills: 'Skills',
  flaws: 'Flaws',
  banes: 'Banes',
  boons: 'Boons',
  counters: 'General Counters',
  cleanup: 'Scene & Session Cleanup',
  settings: 'Settings',
} as const

export const playControls = {
  damage: 'Damage Value',
  defeatThreshold: 'Defeat Threshold',
  defeated: 'Defeated',
  ap: 'Action Points',
  apThreshold: 'Action Point Threshold',
} as const

export type StandardSection = keyof typeof standardSections
export type PlayControl = keyof typeof playControls
export const visibilityChoices = ['both', 'build', 'play', 'hidden'] as const
export type Visibility = typeof visibilityChoices[number]
export type SheetMode = 'build' | 'play'
export const fieldKinds = ['text', 'textarea', 'number', 'checkbox', 'select'] as const
export type LayoutField = {
  id: string
  label: string
  kind: typeof fieldKinds[number]
  visibility: Visibility
  help: string
  options: string[]
}
export type CustomSection = { kind: 'custom'; id: string; title: string; visibility: Visibility; fields: LayoutField[] }
export type BuiltinSection = { kind: 'standard'; id: StandardSection; showInPlay: boolean }
export type LayoutSection = BuiltinSection | CustomSection
export type SheetLayout = { sections: LayoutSection[]; hiddenPlayControls: PlayControl[] }
export type LayoutValue = string | number | boolean
export type SavedLayoutValue = { scope: string; field: string; value: LayoutValue }

export const layoutId = /^[a-z][a-z0-9-]{0,63}$/

export function standardLayout(): BuiltinSection[] {
  return (Object.keys(standardSections) as StandardSection[]).map((id) => ({ kind: 'standard', id, showInPlay: true }))
}

export function layoutSections(layout?: SheetLayout): LayoutSection[] {
  const sections = layout?.sections ?? []
  return [...sections, ...standardLayout().filter(({ id }) => !sections.some((entry) => entry.kind === 'standard' && entry.id === id))]
}

export function visibleIn(visibility: Visibility, mode: SheetMode) {
  return visibility === 'both' || visibility === mode
}

export function readLayoutValue(values: SavedLayoutValue[] | undefined, scope: string, field: LayoutField): LayoutValue | undefined {
  const value = values?.find((entry) => entry.scope === scope && entry.field === field.id)?.value
  if (field.kind === 'checkbox') return typeof value === 'boolean' ? value : undefined
  if (field.kind === 'number') return typeof value === 'number' ? value : undefined
  return typeof value === 'string' ? value : undefined
}

export function setLayoutValue(values: SavedLayoutValue[] = [], scope: string, field: string, value: LayoutValue) {
  return [...values.filter((entry) => entry.scope !== scope || entry.field !== field), { scope, field, value }]
}
