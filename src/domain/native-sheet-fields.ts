import type { CalculationOverride } from './layout-calculation.ts'
import type { LayoutField, PlayControl, SheetMode, StandardSection, Visibility } from './sheet-layout.ts'

interface NativeField {
  id: string
  label: string
  required: boolean
}

function field(id: string, label: string, required = false): NativeField {
  return { id, label, required }
}

const conditionFields = [
  field('active', 'Active', true), field('name', 'Name', true), field('source', 'Source'),
  field('variable', 'Variable X', true), field('affected', 'Affected Skills'), field('confirmation', 'Applicability', true),
  field('modifier', 'Skill Total Adjustment', true), field('baseline', 'Static Magnitude', true),
  field('current', 'Current Magnitude', true), field('keep', 'Keep Current Magnitude', true),
]

export const nativeSheetFields: Record<StandardSection, readonly NativeField[]> = {
  identity: [field('name', 'Sheet Name', true)],
  'character:profile': [field('package', 'Character Creation Package', true), field('budget', 'Build Point Budget')],
  enemy: [field('tier', 'Enemy Tier', true), field('threat', 'Enemy Threat', true), field('budget', 'Build Point Budget')],
  art: [field('art', 'Character Art'), field('art-divider', 'Art & Description Divider'), field('description', 'Description')],
  universal: [field('health', 'Health', true), field('stamina', 'Stamina', true)],
  trackers: [
    field('damage', 'Damage Value', true), field('defeatThreshold', 'Defeat Threshold'), field('defeated', 'Defeated', true),
    field('ap', 'Action Points', true), field('apThreshold', 'Action Point Threshold'),
  ],
  wealth: [field('wealth', 'Wealth', true)],
  skills: [
    field('name', 'Skill Name', true), field('function', 'Function', true), field('bp', 'Build Points', true),
    field('total', 'Skill Total'), field('magnitude', 'Static Magnitude'), field('remainder', 'Remainder BP'),
    field('description', 'Description'), field('tags-divider', 'Skill Tags Divider'), field('tags', 'Skill Tags', true),
    field('review-divider', 'Build Review Divider'), field('review', 'Build Review & Cost Breakdown'),
    field('counters-divider', 'Skill Counters Divider'), field('counters', 'Skill Counters', true),
    field('remove-divider', 'Remove Skill Divider'),
  ],
  flaws: [
    field('name', 'Flaw Name', true), field('function', 'Function'), field('points', 'Flaw Points', true),
    field('magnitude', 'Static Magnitude'), field('description', 'Description'), field('tags-divider', 'Flaw Tags Divider'),
    field('tags', 'Flaw Tags', true), field('review-divider', 'Build Review Divider'), field('review', 'Build Review & Cost Breakdown'),
    field('remove-divider', 'Remove Flaw Divider'),
  ],
  banes: conditionFields,
  boons: conditionFields,
  counters: [
    field('name', 'Counter Name', true), field('scope', 'Reset Scope', true),
    field('reset', 'Reset Value', true), field('count', 'Count', true),
  ],
  cleanup: [],
  settings: [
    field('type', 'Sheet Type', true), field('packs', 'Content Packs', true), field('defeat', 'Defeat Threshold Override'),
    field('ap', 'Action Point Threshold Override'), field('static', 'Add Static Bane/Boon Buttons'),
  ],
}

export interface NativeFieldSetting {
  id: string
  label?: string
  visibility?: Visibility
  removed?: true
  calculation?: CalculationOverride
}

export function nativeFieldSettings(section: StandardSection, settings: readonly NativeFieldSetting[] = [],
  hidden: readonly PlayControl[] = []): NativeFieldSetting[] {
  const defaults = nativeSheetFields[section].map(({ id }): NativeFieldSetting =>
    ({ id, ...(section === 'trackers' && hidden.some((control) => control === id) && { visibility: 'build' }) }))
  return [
    ...settings.map((entry) => ({ ...defaults.find(({ id }) => id === entry.id), ...entry })),
    ...defaults.filter(({ id }) => !settings.some((entry) => entry.id === id)),
  ]
}

export function visibleNativeField(setting: NativeFieldSetting, mode: SheetMode) {
  return !setting.removed && (!setting.visibility || setting.visibility === 'both' || setting.visibility === mode)
}


interface OrderedLayoutField {
  id: string
  native?: NativeFieldSetting
  field?: LayoutField
}

export function orderedLayoutFields(native: NativeFieldSetting[], fields: LayoutField[], order: readonly string[] = []) {
  const items = new Map<string, OrderedLayoutField>()
  for (const setting of native) {
    const id = 'native:' + setting.id
    items.set(id, { id, native: setting })
  }
  for (const field of fields) {
    const id = 'field:' + field.id
    items.set(id, { id, field })
  }
  const ids = new Set([...order, ...items.keys()])
  return [...ids].flatMap((id) => items.get(id) ?? [])
}
