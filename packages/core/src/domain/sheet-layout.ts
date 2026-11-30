import type { ConditionalOutput, NumericFormula } from './layout-calculation.ts'
import type { NativeFieldSetting } from './native-sheet-fields.ts'

export const standardSections = {
  identity: 'Sheet Name',
  enemy: 'Enemy Profile',
  'character:profile': 'Build Profile',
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
export const listKinds = ['skills', 'flaws', 'banes', 'boons', 'counters'] as const
export type ListKind = typeof listKinds[number]

export function isListKind(value: unknown): value is ListKind {
  return listKinds.some((kind) => kind === value)
}
export type PlayControl = keyof typeof playControls
export const visibilityChoices = ['both', 'build', 'play', 'hidden'] as const
export type Visibility = typeof visibilityChoices[number]
export type SheetMode = 'build' | 'play'
export const fieldKinds = ['text', 'textarea', 'number', 'checkbox', 'select', 'calculated', 'conditional', 'divider'] as const
export const summaryPositions = ['start', 'before-total', 'after-total', 'before-name', 'after-name', 'before-function',
  'after-function', 'before-tags', 'after-tags', 'before-magnitude', 'after-magnitude', 'end'] as const
export type SummaryPosition = typeof summaryPositions[number]

export type LayoutField = {
  id: string
  label: string
  kind: typeof fieldKinds[number]
  visibility: Visibility
  help: string
  options: string[]
  formula?: NumericFormula
  conditional?: ConditionalOutput
  summary?: { position: SummaryPosition; visibility: Visibility; label: boolean }
}
export type CustomSection = { kind: 'custom'; id: string; title: string; visibility: Visibility; fields: LayoutField[]; divider?: true }
export type BuiltinSection = {
  kind: 'standard'; id: StandardSection; showInPlay: boolean; visibility?: Visibility; fields?: LayoutField[]; entryFields?: LayoutField[]; nativeFields?: NativeFieldSetting[]; fieldOrder?: string[]
}
export type ListSection = {
  kind: 'list'; id: string; source: ListKind; title: string; showInPlay: boolean; visibility?: Visibility; fields: LayoutField[]; entryFields: LayoutField[]; nativeFields?: NativeFieldSetting[]; fieldOrder?: string[]
}
export type LayoutSection = BuiltinSection | CustomSection | ListSection
export type SheetLayout = { sections: LayoutSection[]; hiddenPlayControls: PlayControl[]; sectionDividers?: true }
export type LayoutValue = string | number | boolean
export type SavedLayoutValue = { scope: string; field: string; value: LayoutValue; entryId?: string }
export type LayoutEntry = { id: string; layoutList?: string }

const layoutScopeSyntax = '[a-z][a-z0-9-]+(?:\\.[a-z0-9-]+)+/[a-z][a-z0-9-]{0,63}'
export const layoutScopePattern = new RegExp(`^${layoutScopeSyntax}$`)
const layoutListPattern = new RegExp(`^${layoutScopeSyntax}/[a-z][a-z0-9-]{0,63}$`)
export function isListPlacement(value: unknown) {
  return typeof value === 'string' && layoutListPattern.test(value)
}

export function listKindOf(section: LayoutSection): ListKind | undefined {
  if (section.kind === 'list') return section.source
  if (section.kind === 'standard' && isListKind(section.id)) return section.id
}

export function listPlacement(scope: string, section: ListSection) {
  return `${scope}/${section.id}`
}

export function belongsToList(layout: SheetLayout | undefined, scope: string, kind: ListKind, entry: LayoutEntry, list?: string) {
  if (!entry.layoutList) return list === undefined
  if (list !== undefined) return entry.layoutList === list
  return !layout?.sections.some((section) =>
    section.kind === 'list' && section.source === kind && listPlacement(scope, section) === entry.layoutList)
}

export const layoutId = /^[a-z][a-z0-9-]{0,63}$/

export function standardLayout(): BuiltinSection[] {
  return (Object.keys(standardSections) as StandardSection[]).map((id) => ({ kind: 'standard', id, showInPlay: true }))
}

export function sectionVisibility(section: LayoutSection): Visibility {
  return section.visibility ?? (!section.showInPlay ? 'build' : 'both')
}

const sectionDividerTargets = ['universal', 'skills', 'flaws', 'banes', 'boons', 'counters']
function defaultSectionDividers(sections: LayoutSection[]): LayoutSection[] {
  return sections.flatMap((section) => section.kind === 'standard' && sectionDividerTargets.includes(section.id) && !sections.some(({ id }) => id === 'divider-before-' + section.id)
    ? [{ kind: 'custom', id: 'divider-before-' + section.id, title: 'Divider Before ' + standardSections[section.id],
      visibility: 'play', divider: true, fields: [] } satisfies CustomSection, section]
    : [section])
}

export function layoutSections(layout?: SheetLayout): LayoutSection[] {
  const sections = layout?.sections ?? []
  const complete = [...sections, ...standardLayout().filter(({ id }) => !sections.some((entry) => entry.kind === 'standard' && entry.id === id))]
  if (layout && !sections.some((entry) => entry.id === 'character:profile')) {
    const [profile] = complete.splice(complete.findIndex(({ id }) => id === 'character:profile'), 1)
    complete.splice(complete.findIndex(({ id }) => id === 'art'), 0, profile)
  }
  return layout?.sectionDividers ? complete : defaultSectionDividers(complete)
}

export function visibleIn(visibility: Visibility, mode: SheetMode) {
  return visibility === 'both' || visibility === mode
}

export function readLayoutValue(values: SavedLayoutValue[] | undefined, scope: string, field: LayoutField, entryId?: string): LayoutValue | undefined {
  const value = values?.find((entry) => entry.scope === scope && entry.field === field.id && entry.entryId === entryId)?.value
  if (field.kind === 'checkbox') return typeof value === 'boolean' ? value : undefined
  if (field.kind === 'number') return typeof value === 'number' ? value : undefined
  return typeof value === 'string' ? value : undefined
}

export function setLayoutValue(values: SavedLayoutValue[] = [], scope: string, field: string, value: LayoutValue, entryId?: string) {
  return [...values.filter((entry) => entry.scope !== scope || entry.field !== field || entry.entryId !== entryId),
    { scope, field, value, ...(entryId !== undefined && { entryId }) }]
}
